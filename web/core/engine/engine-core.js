/**
 * P5 extracted engine core: the single engine implementation.
 *
 * Loaded by web/index.html through core/engine/engine-entry.js (which maps
 * window.IsekaiCore → window.Isekai) and by tools/simulate.mjs. The old
 * web/engine.js compatibility copy was removed in ADR-0062.
 */
(() => {
/**
 * 异世界转生模拟器 · 网页复刻版 —— 核心引擎（纯逻辑，不碰 DOM）
 *
 * 规则出处：libil2cpp.so 反汇编（tools/a64dis.py），对应方法：
 *   event_database.pick_father_event / branch_year_ok / is_available / pick_jump_target
 *   game_state.can_use / apply / get_attr
 *   game_session.start / proceed / enter / year_change
 *
 * 关键结论（全部来自机器码，不是猜的）：
 *   1) 事件池 = 所有 pid 等于「人生根事件 id」的记录（pick_father_event 里 pid==world_id 的过滤）
 *   2) 每年只抽 years 等于当前年龄的事件；years 不等时由 branchyears="a-b" 区间 + number% 概率决定
 *   3) 属性门槛：isX 是下限（attr >= isX），lessX 是上限（attr < lessX）
 *   4) type 为 1 或 2 的事件 → 立刻结束这一世
 *   5) ismain 为 2 的事件 → 不用点击，自动连播下一条
 *   6) 每进入一条属于当前人生的事件，年龄 +1
 *   7) weight < 1 的事件永不参与抽取
 */

const ATTRS = [
  { key: 'str', label: '力量' },
  { key: 'wit', label: '智慧' },
  { key: 'mag', label: '体质' },   // 逆向确认：字段 mag 在文案里就是「体质」
  { key: 'fam', label: '家境' },
  { key: 'phy', label: '修为' },   // 逆向确认：字段 phy 在文案里就是「修为」
  { key: 'lick', label: '运气' },
  { key: 'agi', label: '敏捷' },
  { key: 'charm', label: '魅力' },
];

const ATTR_KEYS = ATTRS.map((a) => a.key);
const ATTR_INDEX = Object.create(null);
for (let i = 0; i < ATTR_KEYS.length; i++) ATTR_INDEX[ATTR_KEYS[i]] = i;

function parseBranchRange(s) {
  if (!s) return null;
  const parts = s.split('-');
  if (parts.length < 2) return null;
  const a = parseInt(parts[0], 10);
  const b = parseInt(parts[1], 10);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return { a, b };
}

/** 事件数组下标（与 tools/build_web_data.py 的 FIELDS 顺序严格一致） */
const F = {
  pid: 0, content: 1, weight: 2, years: 3, jump: 4, yes: 5, no: 6, type: 7, ismain: 8,
  site: 9, issite: 10, isprofession: 11, profession: 12, talent_id: 13, istalent_id: 14,
  deltalent: 15, branchyears: 16,
  str: 17, wit: 18, mag: 19, fam: 20, phy: 21, lick: 22, agi: 23, charm: 24,
  lessstr: 25, lesswit: 26, lessmag: 27, lessfam: 28, lessphy: 29, lesslick: 30, lessagi: 31, lesscharm: 32,
  isstr: 33, iswit: 34, ismag: 35, isfam: 36, isphy: 37, islick: 38, isagi: 39, ischarm: 40,
  // number 追加在最后（branchyears 的百分比概率，见 event_database.branch_year_ok）
  number: 41,
  // PlayingController 作者面板字段（ADR-0072）：原始表字段顺序按生成器追加
  author: 42, like: 43, dislike: 44,
  // ADR-0113 E2：可选通用属性/资源字段（JSON 对象字符串；构建只在事件包含这些字段时追加列，
  // 历史世界行数组保持 45 列字节不变）
  effects: 45, resourceEffects: 46, gates: 47, resourceGates: 48,
};

const GATE_MIN = -2147483648;
const GATE_MAX = 2147483647;
const RESOURCE_DELTA_PREFIX = '资源 ';
const ATTR_KEY_RE = /^[a-z][a-z0-9_]{0,31}$/;
const META_ATTR_KEYS = ['powerAtt', 'wisdomAtt', 'physiqueAtt', 'familyAtt'];
const LEGACY_ATTR_KEY_SET = new Set(ATTR_KEYS);
const EMPTY_MAP = Object.freeze({});

function parseJsonMapCell(raw) {
  if (raw === undefined || raw === null || raw === '') return EMPTY_MAP;
  if (typeof raw === 'object') return Array.isArray(raw) ? EMPTY_MAP : raw;
  try {
    const v = JSON.parse(String(raw));
    return v && typeof v === 'object' && !Array.isArray(v) ? v : EMPTY_MAP;
  } catch (e) {
    return EMPTY_MAP;
  }
}

function readOptionalInt(raw) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return null;
  const n = parseInt(raw, 10);
  return Number.isFinite(n) ? n : null;
}

function clampDefValue(value, def) {
  let n = toInt(value, 0);
  if (def && def.min !== null && def.min !== undefined && n < def.min) n = def.min;
  if (def && def.max !== null && def.max !== undefined && n > def.max) n = def.max;
  return n;
}

/**
 * describe_delta 的两个字面量（前缀 / 分隔符）。
 * 结构已按反汇编逐句还原（见 REVERSE.md §2.12），但这两处是游戏里的**字面量**，
 * 静态拿不到（metadata usage 槽是运行时填的），只能按游戏内既有的「属性 」+ 中文逗号拼。
 */
const DELTA_PREFIX = '属性 ';
const DELTA_SEP = '，';

/*
 * E1 内核接口化（ADR-0112）：机制注册表与钩子层。
 * 默认的 'base' 机制不注册任何钩子，所有既有世界按原逻辑运行（digest 不变）。
 * 机制型世界可通过 registerMechanics(id, { attrs?, config?, hooks }) 注册
 * 自定义条件/效果/结局/演出钩子，并让 world payload 的 mechanics 引用它。
 */
const BASE_MECHANICS_ID = 'base';
const MECHANICS_VERSION = 1;
const MECHANICS_HOOKS = [
  'canUse', 'branchYearOk', 'applyEvent', 'yearChange', 'isEnd',
  'describeDelta', 'onStart', 'onEnter', 'onChoose', 'onFinish', 'onRestore',
];
const MECHANICS_ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const mechanicsRegistry = new Map();

function normalizeKeyValDef(a, where, seen) {
  if (!a || typeof a !== 'object' || Array.isArray(a)) throw new Error(where + ' must be an object');
  const key = String(a.key || '');
  if (!ATTR_KEY_RE.test(key)) {
    throw new Error(where + ': invalid key "' + key + '" (lowercase letters/digits/_, starts with a letter, max 32)');
  }
  if (seen.has(key)) throw new Error(where.replace(/\[\d+\]$/, '') + ': duplicate key "' + key + '"');
  seen.add(key);
  const fallback = ATTRS.find((x) => x.key === key);
  const rawLabel = a.label === undefined || a.label === null ? '' : String(a.label).trim();
  const label = rawLabel || (fallback ? fallback.label : key);
  const initial = toInt(a.initial, 0);
  const min = readOptionalInt(a.min);
  const max = readOptionalInt(a.max);
  if (min !== null && max !== null && min > max) {
    throw new Error(where + ': min must be <= max');
  }
  return Object.freeze({ key, label, initial, min, max });
}

function normalizeAttrDefs(attrs) {
  if (attrs === undefined || attrs === null) {
    return normalizeAttrDefs(ATTRS.map((a) => ({ key: a.key, label: a.label, initial: 0, min: null, max: null })));
  }
  if (!Array.isArray(attrs) || !attrs.length) {
    throw new Error('attributes/mechanics.attrs must be a non-empty array');
  }
  const seen = new Set();
  const out = attrs.map((a, i) => normalizeKeyValDef(a, 'attributes[' + i + ']', seen));
  return Object.freeze(out);
}

function normalizeResourceDefs(resources) {
  if (resources === undefined || resources === null) return Object.freeze([]);
  if (!Array.isArray(resources)) throw new Error('resources must be an array');
  const seen = new Set();
  const out = resources.map((r, i) => normalizeKeyValDef(r, 'resources[' + i + ']', seen));
  return Object.freeze(out);
}

function normalizePropertySpec(spec, attrDefs, attrKeys) {
  let points = 20;
  let rows;
  if (spec !== undefined && spec !== null) {
    if (typeof spec !== 'object' || Array.isArray(spec)) throw new Error('property must be an object');
    const unknown = Object.keys(spec).filter((k) => k !== 'points' && k !== 'attrs');
    if (unknown.length) throw new Error('property: unknown field(s): ' + unknown.join(', '));
    if (spec.points !== undefined && spec.points !== null) {
      points = toInt(spec.points, 20);
      if (points < 0) throw new Error('property.points must be >= 0');
    }
    if (!Array.isArray(spec.attrs) || !spec.attrs.length) {
      throw new Error('property.attrs must be a non-empty array');
    }
    rows = spec.attrs.map((r, i) => {
      if (!r || typeof r !== 'object' || Array.isArray(r)) {
        throw new Error('property.attrs[' + i + '] must be an object');
      }
      const unknownRow = Object.keys(r).filter((k) => k !== 'attr' && k !== 'metaKey');
      if (unknownRow.length) throw new Error('property.attrs[' + i + ']: unknown field(s): ' + unknownRow.join(', '));
      const attr = String(r.attr || '');
      const def = attrDefs.find((a) => a.key === attr);
      if (!def) throw new Error('property.attrs[' + i + ']: unknown attribute "' + attr + '"');
      const rawMeta = r.metaKey === undefined || r.metaKey === null || r.metaKey === '' ? null : String(r.metaKey);
      if (rawMeta !== null && META_ATTR_KEYS.indexOf(rawMeta) < 0) {
        throw new Error('property.attrs[' + i + ']: invalid metaKey "' + rawMeta + '"');
      }
      const key = rawMeta || attr;
      return { key, attr, metaKey: rawMeta, label: def.label };
    });
  } else {
    const legacyPairs = [['str', 'powerAtt'], ['wit', 'wisdomAtt'], ['mag', 'physiqueAtt'], ['fam', 'familyAtt']];
    rows = [];
    for (const pair of legacyPairs) {
      const def = attrDefs.find((a) => a.key === pair[0]);
      if (def) rows.push({ key: pair[1], attr: pair[0], metaKey: pair[1], label: def.label });
    }
    if (!rows.length) {
      for (const def of attrDefs.slice(0, 4)) {
        rows.push({ key: def.key, attr: def.key, metaKey: null, label: def.label });
      }
    }
  }
  const seen = new Set();
  for (const row of rows) {
    if (seen.has(row.key)) throw new Error('property: duplicate slot key "' + row.key + '"');
    seen.add(row.key);
  }
  return Object.freeze({
    points,
    slots: Object.freeze(rows.map((r) => Object.freeze(r))),
  });
}

function normalizeHudSpec(hud, attrKeys, resourceKeys) {
  if (hud === undefined || hud === null) {
    return Object.freeze({
      attrs: Object.freeze(attrKeys.slice()),
      resources: Object.freeze(resourceKeys.slice()),
    });
  }
  if (typeof hud !== 'object' || Array.isArray(hud)) throw new Error('hud must be an object');
  const unknown = Object.keys(hud).filter((k) => k !== 'attrs' && k !== 'resources');
  if (unknown.length) throw new Error('hud: unknown field(s): ' + unknown.join(', '));
  const pick = (name, keys) => {
    const raw = hud[name];
    if (raw === undefined || raw === null) return Object.freeze(keys.slice());
    if (!Array.isArray(raw)) throw new Error('hud.' + name + ' must be an array');
    const seen = new Set();
    const out = [];
    for (const item of raw) {
      const key = String(item);
      if (keys.indexOf(key) < 0) throw new Error('hud.' + name + ': unknown key "' + key + '"');
      if (seen.has(key)) throw new Error('hud.' + name + ': duplicate key "' + key + '"');
      seen.add(key);
      out.push(key);
    }
    return Object.freeze(out);
  };
  return Object.freeze({ attrs: pick('attrs', attrKeys), resources: pick('resources', resourceKeys) });
}

function normalizeMechanics(def, fallbackId) {
  if (!def || typeof def !== 'object') throw new Error('mechanics definition must be an object');
  const id = String(def.id || fallbackId || '');
  if (!id) throw new Error('mechanics id is required');
  if (!MECHANICS_ID_RE.test(id)) throw new Error('invalid mechanics id: ' + id + ' (lowercase letters/digits/_/-)');
  if (def.config !== undefined && def.config !== null &&
      (typeof def.config !== 'object' || Array.isArray(def.config))) {
    throw new Error('mechanics "' + id + '": config must be an object');
  }
  if (def.hooks !== undefined && def.hooks !== null &&
      (typeof def.hooks !== 'object' || Array.isArray(def.hooks))) {
    throw new Error('mechanics "' + id + '": hooks must be an object');
  }
  const srcHooks = def.hooks && typeof def.hooks === 'object' ? def.hooks : {};
  for (const name of Object.keys(srcHooks)) {
    if (MECHANICS_HOOKS.indexOf(name) < 0) {
      throw new Error('mechanics "' + id + '": unknown hook "' + name + '"');
    }
  }
  const hooks = {};
  for (const name of MECHANICS_HOOKS) {
    if (srcHooks[name] === undefined) continue;
    if (typeof srcHooks[name] !== 'function') {
      throw new Error('mechanics "' + id + '" hook "' + name + '" must be a function');
    }
    hooks[name] = srcHooks[name];
  }
  return Object.freeze({
    id,
    version: Number(def.version) || MECHANICS_VERSION,
    description: String(def.description || ''),
    attrs: normalizeAttrDefs(def.attrs),
    attrsExplicit: !!(def.attrs !== undefined && def.attrs !== null),
    hooks: Object.freeze(hooks),
    config: def.config && typeof def.config === 'object' ? Object.freeze(Object.assign({}, def.config)) : Object.freeze({}),
  });
}

function registerMechanics(id, def, options) {
  const key = String(id || (def && def.id) || '');
  if (!key) throw new Error('mechanics id is required');
  if (!MECHANICS_ID_RE.test(key)) throw new Error('invalid mechanics id: ' + key + ' (lowercase letters/digits/_/-)');
  const opts = options || {};
  if (key === BASE_MECHANICS_ID) throw new Error('base mechanics is built-in and cannot be replaced');
  if (mechanicsRegistry.has(key) && !opts.replace) {
    throw new Error('mechanics already registered: ' + key);
  }
  const normalized = normalizeMechanics(Object.assign({}, def || {}, { id: key }));
  mechanicsRegistry.set(key, normalized);
  return normalized;
}

function getMechanics(id) {
  const key = String(id == null ? '' : id);
  return mechanicsRegistry.get(key) || null;
}

function listMechanics() {
  return Array.from(mechanicsRegistry.values());
}

function unregisterMechanics(id) {
  const key = String(id || '');
  if (key === BASE_MECHANICS_ID) return false;
  return mechanicsRegistry.delete(key);
}

function resolveMechanicsSpec(spec) {
  if (spec === undefined || spec === null || spec === '') return getMechanics(BASE_MECHANICS_ID);
  if (typeof spec === 'string') {
    const found = getMechanics(spec);
    if (!found) throw new Error('unknown mechanics: ' + spec);
    return found;
  }
  if (typeof spec === 'object') {
    if (spec.hooks || spec.attrs || spec.version) {
      // 已注册/内联的机制定义对象：保持 id，重新规范化为只读定义
      return normalizeMechanics(spec, spec.id);
    }
    const found = getMechanics(spec.id);
    if (!found) throw new Error('unknown mechanics: ' + String(spec.id == null ? '' : spec.id));
    return found;
  }
  throw new Error('invalid mechanics spec');
}

function mechanicsConfigFor(spec) {
  if (spec && typeof spec === 'object' && spec.config && typeof spec.config === 'object') {
    return spec.config;
  }
  return {};
}

const Mechanics = Object.freeze({
  BASE_ID: BASE_MECHANICS_ID,
  VERSION: MECHANICS_VERSION,
  HOOKS: Object.freeze(MECHANICS_HOOKS.slice()),
  register: registerMechanics,
  get: getMechanics,
  list: listMechanics,
  unregister: unregisterMechanics,
  resolve: resolveMechanicsSpec,
});

mechanicsRegistry.set(BASE_MECHANICS_ID, normalizeMechanics({
  id: BASE_MECHANICS_ID,
  version: MECHANICS_VERSION,
  description: '原版默认规则（无扩展钩子）',
}));

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Unity/Mono `System.Random(seed)` 的等价实现（ADR-0098）。
 * 反汇编依据：System.Random..ctor(int) 0x11D23E8、InternalSample 0x11D25C8、
 * Sample/Next 0x11D25A8/0x11D2678（Mono BCL Knuth 减法生成器，MBIG=0x7FFFFFFF、
 * MSEED=161803398，Seed==int.MinValue 特判）。`game_session.start` 0xA7A86C 使用
 * `new System.Random(seed)`，因此引擎 RNG 改为与该序列逐位一致。
 * 返回 [0, 1) 的 Sample()，`Math.floor(rng() * n)` 等价于 `Next(0, n)`。
 */
function systemRandom(seed) {
  const MBIG = 0x7fffffff;
  const MSEED = 161803398;
  const s = toInt(seed, 0) | 0;
  const subtraction = (s === -2147483648) ? 2147483647 : Math.abs(s);
  let mj = (MSEED - subtraction) | 0;
  const seedArray = new Array(56).fill(0);
  seedArray[55] = mj;
  let mk = 1;
  for (let i = 1; i < 55; i++) {
    const ii = (21 * i) % 55;
    seedArray[ii] = mk;
    mk = (mj - mk) | 0;
    if (mk < 0) mk += MBIG;
    mj = seedArray[ii];
  }
  for (let k = 1; k < 5; k++) {
    for (let i = 1; i < 56; i++) {
      // 与 ARM64 `sub w17,w0,w17` 的 32 位有符号回绕一致（MinValue 分支会越过 MBIG）。
      seedArray[i] = (seedArray[i] - seedArray[1 + (i + 30) % 55]) | 0;
      if (seedArray[i] < 0) seedArray[i] += MBIG;
    }
  }
  let inext = 0;
  let inextp = 21;
  return function () {
    if (++inext >= 56) inext = 1;
    if (++inextp >= 56) inextp = 1;
    let retVal = (seedArray[inext] - seedArray[inextp]) | 0;
    if (retVal === MBIG) retVal--;
    if (retVal < 0) retVal += MBIG;
    seedArray[inext] = retVal;
    return retVal * (1.0 / MBIG);
  };
}

/** seed == 0 时原版用 Guid.NewGuid().GetHashCode()（任意 int32）；网页用时间/随机生成非零 int32。 */
function generateSeed() {
  let s = ((Date.now() ^ Math.floor(Math.random() * 0x100000000)) | 0);
  if (s === 0) s = 1;
  return s;
}

function toInt(v, def = 0) {
  if (v === null || v === undefined || v === '') return def;
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : def;
}

/**
 * TalentRepository.roll(count) / get_pool(world) 的等价实现。
 *
 * 反汇编依据（tools/a64dis.py）：
 *   - 池只过滤 hiddent == 1，不看 weight（weight=0 的天赋仍会进入池）；
 *   - 先对整个池做 Fisher-Yates（Random.Range(0, i) 的整数上界排他，j ∈ [0, i-1]），
 *     再取前 min(count, pool.Length) 个；
 *   - TalentController.roll_talents 固定传 10。
 */
function rollTalents(pool, count, rng) {
  const rand = typeof rng === 'function' ? rng : Math.random;
  const list = [];
  for (const t of (pool || [])) {
    if (!t) continue;
    const hidden = t.hiddent !== undefined ? t.hiddent : t.hidden;
    if (Number(hidden) === 1) continue;
    list.push(t);
  }
  for (let i = list.length - 1; i >= 1; i--) {
    const j = Math.floor(rand() * i);
    const tmp = list[i];
    list[i] = list[j];
    list[j] = tmp;
  }
  const n = Math.max(0, Math.min(toInt(count, 0), list.length));
  return list.slice(0, n);
}

/** 单条事件 */
class Rec {
  constructor(id, row) {
    this.id = id;
    // 原始紧凑行只读：构造后不要再修改 row（测试/插件需要不同数据请重建 World）。
    this.row = row;
    // E2 通用属性/资源扩展列（历史行没有 45..48 列 -> 空映射，不产生任何开销差异）
    this._effects = parseJsonMapCell(row[F.effects]);
    this._resourceEffects = parseJsonMapCell(row[F.resourceEffects]);
    this._gates = parseJsonMapCell(row[F.gates]);
    this._resourceGates = parseJsonMapCell(row[F.resourceGates]);
    this._hasEffects = this._effects !== EMPTY_MAP;
    this._hasResourceEffects = this._resourceEffects !== EMPTY_MAP;
    this._hasGates = this._gates !== EMPTY_MAP;
    this._hasResourceGates = this._resourceGates !== EMPTY_MAP;
    // 构造时一次解析不可变字段，候选判定/事件应用直接读缓存，避免每候选重复转型与 split。
    this._pid = String(row[F.pid] || '');
    this._content = String(row[F.content] || '');
    this._weight = toInt(row[F.weight], 0);
    this._years = toInt(row[F.years], 0);
    this._number = toInt(row[F.number], 0);
    this._branchyears = String(row[F.branchyears] || '').trim();
    this._branchRange = parseBranchRange(this._branchyears);
    const jumpRaw = String(row[F.jump] || '').trim();
    this._jump = jumpRaw;
    this._jumpIds = jumpRaw
      ? jumpRaw.split(',').map((s) => {
        const n = toInt(s.trim(), 0);
        return n >= 1 ? String(n) : '';
      }).filter((s) => s !== '')
      : null;
    this._yes = String(row[F.yes] || '');
    this._no = String(row[F.no] || '');
    this._hasChoice = String(this._yes || '').trim() !== '' || String(this._no || '').trim() !== '';
    this._type = toInt(row[F.type], 0);
    this._ismain = toInt(row[F.ismain], 0);
    this._deltalent = toInt(row[F.deltalent], 0);
    this._talentId = toInt(row[F.talent_id], 0);
    this._isTalentId = toInt(row[F.istalent_id], 0);
    this._isProfession = toInt(row[F.isprofession], 0);
    this._profession = toInt(row[F.profession], 0);
    this._site = toInt(row[F.site], 0);
    this._issite = toInt(row[F.issite], 0);
    this._author = String(row[F.author] || '').trim();
    this._like = toInt(row[F.like], 0);
    this._dislike = toInt(row[F.dislike], 0);
    this._deltaArr = new Array(ATTR_KEYS.length);
    this._isForArr = new Array(ATTR_KEYS.length);
    this._lessForArr = new Array(ATTR_KEYS.length);
    for (let i = 0; i < ATTR_KEYS.length; i++) {
      const k = ATTR_KEYS[i];
      this._deltaArr[i] = toInt(row[F[k]], 0);
      const rawI = row[F['is' + k]];
      this._isForArr[i] = (rawI === null || rawI === undefined || String(rawI).trim() === '')
        ? GATE_MIN : toInt(rawI, 0);
      const rawL = row[F['less' + k]];
      this._lessForArr[i] = (rawL === null || rawL === undefined || String(rawL).trim() === '')
        ? GATE_MAX : toInt(rawL, 0);
    }
  }
  get effects() { return this._effects; }
  get resourceEffects() { return this._resourceEffects; }
  get gates() { return this._gates; }
  get resourceGates() { return this._resourceGates; }
  attrEffectFor(key) { return toInt(this._effects[key], 0); }
  resourceEffectFor(key) { return toInt(this._resourceEffects[key], 0); }
  _gateBound(map, key, which) {
    const gate = map[key];
    if (!gate || typeof gate !== 'object' || Array.isArray(gate)) return null;
    const raw = gate[which];
    if (raw === undefined || raw === null || String(raw).trim() === '') return null;
    const n = parseInt(raw, 10);
    return Number.isFinite(n) ? n : null;
  }
  attrGateMin(key) { return this._gateBound(this._gates, key, 'min'); }
  attrGateMax(key) { return this._gateBound(this._gates, key, 'max'); }
  resourceGateMin(key) { return this._gateBound(this._resourceGates, key, 'min'); }
  resourceGateMax(key) { return this._gateBound(this._resourceGates, key, 'max'); }
  get pid() { return this._pid; }
  get content() { return this._content; }
  get weight() { return this._weight; }
  get years() { return this._years; }
  get branchyears() { return this._branchyears; }
  get number() { return this._number; }
  get jump() { return this._jump; }
  get yes() { return this._yes; }
  get no() { return this._no; }
  get type() { return this._type; }
  get ismain() { return this._ismain; }
  get deltalent() { return this._deltalent; }
  get talentId() { return this._talentId; }
  /** istalent_id 是「获得天赋」（talent_id 才是前置要求），见 apply_effects */
  get isTalentId() { return this._isTalentId; }
  get isProfession() { return this._isProfession; }
  get profession() { return this._profession; }
  get site() { return this._site; }
  get issite() { return this._issite; }
  get hasChoice() { return this._hasChoice; }
  get hasJump() { return !!this._jump; }
  /** type 1/2 = 这一世结束（game_session.proceed 里直接置 finished） */
  get isEnd() { return this._type === 1 || this._type === 2; }
  /** PlayingController 作者面板：event_record.author / like / dislike */
  get author() { return this._author; }
  get like() { return this._like; }
  get dislike() { return this._dislike; }

  deltaByKey(key) {
    const i = ATTR_INDEX[key];
    return i === undefined ? toInt(this.row[F[key]], 0) : this._deltaArr[i];
  }
  delta(i) { return this.deltaByKey(ATTR_KEYS[i]); }
  /**
   * 下限：属性必须 >= isX。
   * 反汇编 event_record.is_for（0xA78D50）：字段为空/空白时返回 int.MinValue，
   * 否则 parse_int；不能把缺失当成 0（属性可为负）。
   */
  isForByKey(key) {
    const i = ATTR_INDEX[key];
    if (i !== undefined) return this._isForArr[i];
    const raw = this.row[F['is' + key]];
    if (raw === null || raw === undefined || String(raw).trim() === '') return GATE_MIN;
    return toInt(raw, 0);
  }
  isFor(i) { return this.isForByKey(ATTR_KEYS[i]); }
  /**
   * 上限：属性必须 < lessX。
   * 反汇编 event_record.less_for（0xA78E4C）：字段为空/空白时返回 int.MaxValue，
   * 否则 parse_int；原数据里显式写着的 100000 / 100001 / 250000 都是真实门槛，
   * 不能把 >=100000 一律裁成“无门槛”。
   */
  lessForByKey(key) {
    const i = ATTR_INDEX[key];
    if (i !== undefined) return this._lessForArr[i];
    const raw = this.row[F['less' + key]];
    if (raw === null || raw === undefined || String(raw).trim() === '') return GATE_MAX;
    return toInt(raw, 0);
  }
  lessFor(i) { return this.lessForByKey(ATTR_KEYS[i]); }
  optionText(raw) {
    const s = String(raw === null || raw === undefined ? '' : raw);
    if (s.trim() === '') return '';
    const t = s.trim();
    const i = t.lastIndexOf('-');
    if (i < 1) return t;
    return t.slice(0, i).trim();
  }
  optionId(raw) {
    const s = String(raw === null || raw === undefined ? '' : raw);
    if (s.trim() === '') return '';
    const t = s.trim();
    const i = t.lastIndexOf('-');
    if (i < 0) return '';
    const tail = t.slice(i + 1).trim();
    const n = parseInt(tail, 10);
    return Number.isFinite(n) && n >= 1 ? String(n) : '';
  }
}

/** 世界事件库 */
class World {
  constructor(payload) {
    const p = payload || {};
    this.name = p.name;
    // E1 机制解析：payload.mechanics 可省略（默认 base=原版规则）、字符串 id 或
    // {id, config} / 内联机制定义。未知机制/非法属性定义在这里直接抛错。
    this.mechanics = resolveMechanicsSpec(p.mechanics);
    this.mechanicsConfig = Object.freeze(Object.assign(
      {}, this.mechanics.config || {}, mechanicsConfigFor(p.mechanics)));
    // E2 数据驱动属性/资源：世界包 attributes 优先；否则用机制的 attrs（默认八维）。
    this.attributes = (p.attributes !== undefined && p.attributes !== null)
      ? normalizeAttrDefs(p.attributes)
      : this.mechanics.attrs;
    this.attrKeys = this.attributes.map((a) => a.key);
    this.resources = normalizeResourceDefs(p.resources);
    this.resourceKeys = this.resources.map((r) => r.key);
    for (const rk of this.resourceKeys) {
      if (this.attrKeys.indexOf(rk) >= 0) {
        throw new Error('resource key "' + rk + '" collides with an attribute key');
      }
    }
    this.property = normalizePropertySpec(p.property, this.attributes, this.attrKeys);
    this.hud = normalizeHudSpec(p.hud, this.attrKeys, this.resourceKeys);
    this.events = new Map();
    this.pools = new Map(); // pid -> [Rec]
    this._poolCache = new Map(); // pid -> [Rec]（去掉根自己后的只读池，供 Session 复用）
    for (const [id, row] of Object.entries(p.events || {})) {
      const rec = new Rec(id, row);
      this.events.set(id, rec);
      if (!this.pools.has(rec.pid)) this.pools.set(rec.pid, []);
      this.pools.get(rec.pid).push(rec);
    }
    this.roots = [];
    for (const rec of this.events.values()) {
      if (rec.pid === rec.id) this.roots.push(rec);
    }
  }
  get(id) { return this.events.get(String(id)) || null; }
  /** 某个人生根对应的事件池（同 pid） */
  poolOf(root) {
    const key = root.id;
    let pool = this._poolCache.get(key);
    if (!pool) {
      pool = (this.pools.get(key) || []).filter((r) => r.id !== key);
      this._poolCache.set(key, pool);
    }
    return pool;
  }
}

/** 一世 */
class Session {
  constructor(world, skills = null, seed = 0) {
    this.world = world;
    const mech = (world && world.mechanics) || getMechanics(BASE_MECHANICS_ID);
    this.mechanics = mech;
    this._hooks = (mech && mech.hooks) || EMPTY_MAP;
    this.attrDefs = (world && world.attributes) || mech.attrs;
    this.attrKeys = this.attrDefs.map((a) => a.key);
    this.resourceDefs = (world && world.resources) || Object.freeze([]);
    this.resourceKeys = this.resourceDefs.map((r) => r.key);
    this.mechanicsConfig = Object.freeze(Object.assign(
      {}, mech.config || {}, (world && world.mechanicsConfig) || {}));
    const rawSeed = toInt(seed, 0) | 0;
    this.seed = rawSeed !== 0 ? rawSeed : generateSeed();
    this.rng = systemRandom(this.seed);
    this.skills = skills || {};
    this.year = 0;
    this.attrs = {};
    for (const def of this.attrDefs) this.attrs[def.key] = clampDefValue(def.initial, def);
    this.resources = {};
    for (const def of this.resourceDefs) this.resources[def.key] = clampDefValue(def.initial, def);
    this.talents = [];
    /**
     * 天赋 id 集合（对应原版 PlayerMod.talentId，一个 List<int>）。
     * 事件前置条件 can_use 判的是 id；talents 数组只是同 id 的 TalentData 记录，
     * 用来显示名字和加成 —— 羁绊解锁的 89–93 在天赋表里**没有记录**，只有 id。
     */
    this.talentIds = new Set();
    this.gainedTalents = new Set();
    this.profession = 0;
    this.site = 0;
    this.consumed = new Set();
    this.current = null;
    this.lifeRoot = null;
    this.pool = [];
    this.history = [];
    this.finished = false;
    this.reason = '';
    this.eventsPlayed = 0;
    /** 最近一条事件造成的属性变化文案（game_session.describe_delta） */
    this.lastDeltaText = '';
    /**
     * 机制私有运行态（ADR-0122）：必须可 JSON 序列化。
     * 随 activeRun.extras.mechanicsState 持久化；默认世界为空对象且不写入 run JSON。
     */
    this.mechanicsState = {};
  }

  getAttr(i) { return this.attrs[ATTR_KEYS[i]] || 0; }
  getAttrByKey(key) { return this.attrs[key] || 0; }
  getResource(key) { return this.resources[key] || 0; }

  addAttr(i, delta) {
    const k = ATTR_KEYS[i];
    // game_state.add_attr（0xA7C0EC）：直接相加，原版不把属性下限钳到 0。
    this.attrs[k] = (this.attrs[k] || 0) + delta;
  }

  addAttrByKey(key, delta) {
    const def = this.attrDefs.find((a) => a.key === key);
    if (!def) return;
    this.attrs[key] = clampDefValue((this.attrs[key] || 0) + toInt(delta, 0), def);
  }

  addResourceByKey(key, delta) {
    const def = this.resourceDefs.find((r) => r.key === key);
    if (!def) return;
    this.resources[key] = clampDefValue((this.resources[key] || 0) + toInt(delta, 0), def);
  }

  hookContext() {
    return {
      session: this,
      world: this.world,
      mechanics: this.mechanics,
      config: this.mechanicsConfig || {},
    };
  }

  hookFn(name) {
    const hooks = this.mechanics && this.mechanics.hooks;
    return hooks && typeof hooks[name] === 'function' ? hooks[name] : null;
  }

  /**
   * 取值/判定型钩子：hook(ctx, ...args, base) 可返回新值覆盖默认；
   * 返回 undefined/null 时执行（或复用已执行的）base()。base 结果做记忆化，
   * 因此 hook 里调用 base() 后再返回 undefined 不会重复执行默认逻辑。
   */
  runHook(name, args, baseFn) {
    const fn = this.hookFn(name);
    if (!fn) return baseFn();
    const list = args || [];
    let called = false;
    let value;
    const base = () => {
      if (!called) { called = true; value = baseFn(); }
      return value;
    };
    const out = fn.call(this.mechanics, this.hookContext(), ...list, base);
    if (out !== undefined && out !== null) return out;
    return base();
  }

  /** 通知型钩子：返回值忽略（E1 生命周期只观察，不改变主流程）。 */
  notifyHook(name, ...args) {
    const fn = this._hooks[name];
    if (!fn) return;
    fn.call(this.mechanics, this.hookContext(), ...args);
  }

  /** 默认规则：game_state.can_use 的 JS 版（E2：内核门槛 + 通用 gates + 资源门槛） */
  baseCanUse(rec) {
    const attrDefs = this.attrDefs;
    const attrs = this.attrs;
    const hasGates = rec._hasGates;
    for (let i = 0; i < attrDefs.length; i++) {
      const def = attrDefs[i];
      const key = def.key;
      const v = attrs[key] || 0;
      const idx = ATTR_INDEX[key];
      if (idx !== undefined) {
        if (v < rec._isForArr[idx]) return false;
        if (v >= rec._lessForArr[idx]) return false;
      }
      if (hasGates) {
        const gmin = rec.attrGateMin(key);
        if (gmin !== null && v < gmin) return false;
        const gmax = rec.attrGateMax(key);
        if (gmax !== null && v >= gmax) return false;
      }
    }
    if (rec._hasResourceGates) {
      const resourceDefs = this.resourceDefs;
      const resources = this.resources;
      for (let i = 0; i < resourceDefs.length; i++) {
        const key = resourceDefs[i].key;
        const v = resources[key] || 0;
        const gmin = rec.resourceGateMin(key);
        if (gmin !== null && v < gmin) return false;
        const gmax = rec.resourceGateMax(key);
        if (gmax !== null && v >= gmax) return false;
      }
    }
    if (rec._talentId >= 1 && !this.hasTalent(rec._talentId)) return false;
    if (rec._isProfession >= 1 && this.profession !== rec._isProfession) return false;
    if (rec._site >= 1 && this.site !== rec._site) return false;
    return true;
  }

  /** game_state.can_use：机制可通过 canUse 钩子追加/改写条件。 */
  canUse(rec) {
    if (!this._hooks.canUse) return !!this.baseCanUse(rec);
    const out = this.runHook('canUse', [rec], () => this.baseCanUse(rec));
    return typeof out === 'boolean' ? out : !!out;
  }

  /** 是否已拥有某天赋 id（PlayerMod.talentId.Contains） */
  hasTalent(id) {
    if (id < 1) return false;
    if (this.talentIds.has(id)) return true;
    return this.talents.some((t) => t.id === id);
  }

  /**
   * 按 id 授予天赋。天赋表里没有记录的 id（事件发放的 98/99… 与羁绊解锁的 89–93）
   * 只登记 id，不进 talents 数组 —— 原版 PlayerMod.talentId 也是这样纯 id 列表。
   */
  addTalentId(id) {
    if (id < 1 || this.talentIds.has(id)) return false;
    this.talentIds.add(id);
    const t = (this.skills.talents || []).find((x) => x.id === id);
    if (t && !this.talents.some((x) => x.id === id)) this.talents.push(t);
    return true;
  }

  removeTalentId(id) {
    this.talentIds.delete(id);
    this.talents = this.talents.filter((t) => t.id !== id);
  }

  /** event_database.is_available */
  isAvailable(rec) { return !this.consumed.has(rec.id); }

  baseBranchYearOk(rec, year) {
    const range = rec._branchRange;
    if (!range) return false;
    if (range.a > year) return false;
    if (range.b < year) return false;
    // rng.Next(0, 100) → [0,99]，再与 number 比较（0xA78780）
    return Math.floor(this.rng() * 100) < rec._number;
  }

  /** event_database.branch_year_ok（可用 branchYearOk 钩子改写；不调用 base 则不消耗 RNG） */
  branchYearOk(rec, year) {
    if (!this._hooks.branchYearOk) return !!this.baseBranchYearOk(rec, year);
    const out = this.runHook('branchYearOk', [rec, year], () => this.baseBranchYearOk(rec, year));
    return typeof out === 'boolean' ? out : !!out;
  }

  /**
   * event_database.pick_weighted（0xA7825C）：
   *   roll = rng.Next(0, max)，max = total>0x7ffffffe ? 2147483647 : total+1；
   *   acc += weight; if (acc >= roll) return record；
   * total<=0 时从候选列表中随机取一个。保持与原版相同的边界。
   */
  pickWeighted(list) {
    if (!list || !list.length) return null;
    let total = 0;
    for (const r of list) total += r._weight;
    if (total <= 0) {
      const idx = Math.floor(this.rng() * list.length);
      return list[idx] || list[list.length - 1];
    }
    // 反汇编：total > 0x7ffffffe 时 max=int.MaxValue，否则为 total+1（csinc）
    const max = total > 0x7ffffffe ? 0x7fffffff : total + 1;
    const roll = Math.floor(this.rng() * max);
    let acc = 0;
    for (const r of list) {
      acc += r._weight;
      if (acc >= roll) return r;
    }
    return list[list.length - 1];
  }

  /** event_database.pick_father_event */
  pickFatherEvent(year) {
    const cands = [];
    const hooks = this._hooks;
    const hasBranchHook = !!hooks.branchYearOk;
    const hasCanUseHook = !!hooks.canUse;
    for (const rec of this.pool) {
      if (rec._weight < 1) continue;
      if (this.consumed.has(rec.id)) continue;
      if (rec._years !== year) {
        if (hasBranchHook) {
          if (!this.branchYearOk(rec, year)) continue;
        } else {
          const range = rec._branchRange;
          if (!range || range.a > year || range.b < year) continue;
          if (Math.floor(this.rng() * 100) >= rec._number) continue;
        }
      }
      if (hasCanUseHook) {
        if (!this.canUse(rec)) continue;
      } else if (!this.baseCanUse(rec)) continue;
      cands.push(rec);
    }
    return this.pickWeighted(cands);
  }

  /**
   * event_database.pick_jump_target（0xA77E54）：
   * jump 逗号分隔；只保留 id>=1、存在、is_available、can_use、weight>=1 的候选，
   * 然后按权重抽；没有候选返回 null（不直接拿 weight=0 的候选兜底）。
   */
  pickJumpTarget(src) {
    if (!src || !src._jumpIds || !src._jumpIds.length) return null;
    const hooks = this._hooks;
    const hasCanUseHook = !!hooks.canUse;
    const cands = [];
    for (const key of src._jumpIds) {
      const r = this.world.events.get(key);
      if (!r || !this.isAvailable(r)) continue;
      if (hasCanUseHook ? !this.canUse(r) : !this.baseCanUse(r)) continue;
      if (r._weight >= 1) cands.push(r);
    }
    if (!cands.length) return null;
    return this.pickWeighted(cands);
  }

  /** 属性快照（game_session.snapshot_attrs；顺序由世界属性/机制 attrs 定义决定，默认八维） */
  snapshotAttrs() { return this.attrKeys.map((k) => this.attrs[k] || 0); }
  snapshotResources() { return this.resourceKeys.map((k) => this.resources[k] || 0); }

  baseDescribeResourceDelta(before) {
    const parts = [];
    for (let i = 0; i < this.resourceDefs.length; i++) {
      const def = this.resourceDefs[i];
      const d = (this.resources[def.key] || 0) - (before[i] || 0);
      if (!d) continue;
      parts.push(def.label + (d > 0 ? '+' : '') + d);
    }
    return parts.length ? RESOURCE_DELTA_PREFIX + parts.join(DELTA_SEP) : '';
  }

  baseDescribeDelta(before) {
    const parts = [];
    for (let i = 0; i < this.attrDefs.length; i++) {
      const def = this.attrDefs[i];
      const d = (this.attrs[def.key] || 0) - (before[i] || 0);
      if (!d) continue;
      parts.push(def.label + (d > 0 ? '+' : '') + d);
    }
    return parts.length ? DELTA_PREFIX + parts.join(DELTA_SEP) : '';
  }

  /**
   * game_session.describe_delta：
   *   for i in 0..7: d = attr_now(i) - before[i]; d == 0 跳过;
   *                  parts.Add(ATTR_NAMES[i] + (d > 0 ? "+" : "") + d.ToString())
   *   返回 parts.Count > 0 ? 前缀 + String.Join(分隔符, parts) : ""
   */
  describeDelta(before) {
    if (!this._hooks.describeDelta) return this.baseDescribeDelta(before);
    const out = this.runHook('describeDelta', [before], () => this.baseDescribeDelta(before));
    return typeof out === 'string' ? out : this.baseDescribeDelta(before);
  }

  /** 默认规则：game_state.apply（属性/资源）+ apply_effects（天赋 / 职业 / 地点） */
  baseApplyEvent(rec) {
    const before = this.snapshotAttrs();
    const beforeResources = this.snapshotResources();
    const hasEffects = rec._hasEffects;
    for (let i = 0; i < this.attrDefs.length; i++) {
      const def = this.attrDefs[i];
      const key = def.key;
      let delta = hasEffects ? rec.attrEffectFor(key) : 0;
      const idx = ATTR_INDEX[key];
      if (idx !== undefined) delta += rec._deltaArr[idx];
      if (delta) this.attrs[key] = clampDefValue((this.attrs[key] || 0) + delta, def);
    }
    if (rec._hasResourceEffects) {
      for (const def of this.resourceDefs) {
        const key = def.key;
        const delta = rec.resourceEffectFor(key);
        if (delta) this.resources[key] = clampDefValue((this.resources[key] || 0) + delta, def);
      }
    }
    // apply_effects：istalent_id 是「获得」，deltalent 是「移除」
    if (rec._isTalentId >= 1 && this.addTalentId(rec._isTalentId)) this.gainedTalents.add(rec._isTalentId);
    if (rec._deltalent >= 1) {
      this.removeTalentId(rec._deltalent);
      this.gainedTalents.delete(rec._deltalent);
    }
    if (rec._profession >= 1) this.profession = rec._profession;
    if (rec._issite >= 1) this.site = rec._issite;
    // apply_event：ismain == 1 的事件进「已消耗」集合，之后不再出现
    if (rec._ismain === 1) this.consumed.add(rec.id);
    const attrDeltaText = this.describeDelta(before);
    const resDeltaText = this.baseDescribeResourceDelta(beforeResources);
    const deltaText = resDeltaText
      ? (attrDeltaText ? attrDeltaText + DELTA_SEP + resDeltaText : resDeltaText)
      : attrDeltaText;
    this.lastDeltaText = deltaText;
    return deltaText;
  }

  /**
   * game_state.apply（属性）+ apply_effects。
   * applyEvent 钩子接管本步骤：hook(ctx, rec, base) 可先调用 base() 执行默认效果，
   * 返回的字符串覆盖 lastDeltaText；未注册钩子时等价于原实现。
   */
  applyEvent(rec) {
    const fn = this._hooks.applyEvent;
    if (!fn) {
      this.baseApplyEvent(rec);
      return;
    }
    const out = fn.call(this.mechanics, this.hookContext(), rec, () => this.baseApplyEvent(rec));
    if (typeof out === 'string') this.lastDeltaText = out;
  }

  /** 默认规则：game_session.year_change */
  baseYearChange(rec, lastYear) {
    if (rec.pid === this.lifeRoot?.id) {
      if (rec.branchyears) {
        this.year += 1;
      } else if (this.year === lastYear) {
        this.year = lastYear + 1;
      } else {
        this.year += lastYear;
      }
    } else if (rec.years < 0) {
      this.year += lastYear;
    }
  }

  /** game_session.year_change：yearChange 钩子接管，调用 base() 执行默认推进 */
  yearChange(rec, lastYear) {
    const fn = this._hooks.yearChange;
    if (!fn) {
      this.baseYearChange(rec, lastYear);
      return;
    }
    fn.call(this.mechanics, this.hookContext(), rec, lastYear, () => this.baseYearChange(rec, lastYear));
  }

  /** game_session.enter：进入事件，并自动连播 ismain==2 */
  enter(rec, lastYear) {
    let guard = 0;
    let cur = rec;
    let ly = lastYear;
    while (cur && guard++ < 1000) {
      this.applyEvent(cur);
      this.current = cur;
      this.eventsPlayed += 1;
      // Keep the per-event delta alongside the event.  `enter` may consume a
      // whole ismain==2 chain in one call, so the UI must not rely on the
      // session-level lastDeltaText (which only describes the final event).
      this.history.push({ year: this.year, id: cur.id, content: cur.content, delta: this.lastDeltaText });
      this.yearChange(cur, ly);
      this.notifyHook('onEnter', cur);
      if (cur.ismain !== 2) return true;
      if (cur.hasJump) {
        const jumpNext = this.pickJumpTarget(cur);
        if (jumpNext) {
          cur = jumpNext;
          ly = cur.years;
          continue;
        }
      }
      // 反汇编：auto 链 jump 失败不会直接结束，而是回退到同年的
      // pick_father_event；只有事件池为空才 finish（0xA7AFB8）。
      ly = this.year;
      const next = this.pickFatherEvent(ly);
      if (!next) { this.finish('事件池耗尽'); return false; }
      cur = next;
    }
    return true;
  }

  /** game_session.start */
  start(rootId = 0) {
    // 原版：load_from_file(path, root_id) 指定人生根；root_id 为 0 时才由 find_life_root 自动挑
    let root = rootId ? this.world.get(rootId) : null;
    if (!root) {
      // find_life_root 的等价实现：pid 出现次数最多、且自身 years==0 的事件
      const counts = new Map();
      for (const rec of this.world.events.values()) {
        if (rec.years === 0) counts.set(rec.pid, (counts.get(rec.pid) || 0) + 1);
      }
      let best = null;
      for (const rec of this.world.events.values()) {
        if (rec.years !== 0) continue;
        const c = counts.get(rec.id) || 0;
        if (!best || c > best.c || (c === best.c && Number(rec.id) < Number(best.rec.id))) best = { c, rec };
      }
      root = best ? best.rec : null;
    }
    if (!root) { this.finish('没有人生根事件'); return false; }
    this.lifeRoot = root;
    this.consumed = new Set();
    this.pool = this.world.poolOf(root);
    this.year = 0;
    this.finished = false;
    this.reason = '';
    this.mechanicsState = {};
    this.notifyHook('onStart', root);
    return this.enter(root, 0);
  }

  /** 让界面能列出「可玩的人生」（池里有按年份推进的事件） */
  static playableRoots(world) {
    const out = [];
    for (const r of world.roots) {
      const pool = world.poolOf(r);
      const years = pool.filter((x) => x.years > 0);
      if (years.length >= 3) out.push({ root: r, pool: pool.length, maxYear: Math.max(...years.map((x) => x.years)) });
    }
    return out.sort((a, b) => b.maxYear - a.maxYear);
  }

  /** 构造 game_session.make_error_event 的等价伪事件（目标缺失/已消耗） */
  makeErrorEvent(source, target) {
    const row = new Array(45).fill('');
    row[F.pid] = source ? source.pid : '';
    row[F.weight] = '1';
    row[F.content] = '事件目标不可用：' + String(target || '');
    row[F.type] = '0';
    row[F.ismain] = '0';
    row[F.author] = '';
    row[F.like] = '0';
    row[F.dislike] = '0';
    for (const k of ATTR_KEYS) {
      row[F['less' + k]] = '100000';
      row[F['is' + k]] = null;
      row[F[k]] = '0';
    }
    row[F.years] = '';
    row[F.branchyears] = '';
    row[F.number] = '0';
    row[F.site] = '0';
    row[F.issite] = '0';
    row[F.profession] = '0';
    row[F.isprofession] = '0';
    row[F.talent_id] = '0';
    row[F.istalent_id] = '0';
    row[F.deltalent] = '0';
    row[F.jump] = '';
    row[F.yes] = '';
    row[F.no] = '';
    row[F.type] = '0';
    row[F.ismain] = '0';
    return new Rec(String(target || 0), row);
  }

  /**
   * game_session.choose（0xA7ADB8）：
   * choice_target 只接受存在且 is_available 的目标；成功时 last_year = 目标.years。
   * 目标缺失/已消耗时进入 make_error_event 伪事件（type 0），而不是直接结束。
   */
  choose(yes) {
    if (!this.current || this.finished) return false;
    if (!this.current.hasChoice) return false;
    this.notifyHook('onChoose', yes, this.current);
    const raw = yes ? this.current.yes : this.current.no;
    const optionId = this.current.optionId(raw);
    const targetId = toInt(optionId, 0);
    let next = targetId >= 1 ? this.world.get(String(targetId)) : null;
    if (next && !this.isAvailable(next)) next = null;
    if (!next) {
      const err = this.makeErrorEvent(this.current, optionId);
      return this.enter(err, 0);
    }
    return this.enter(next, next.years);
  }

  /** 默认规则：type 1/2 为结局事件 */
  baseIsEnd(rec) { return rec.isEnd; }

  /** 结局判定：isEnd 钩子可返回布尔值改写（如自定义结局标记） */
  isEnd(rec) {
    if (!this._hooks.isEnd) return !!this.baseIsEnd(rec);
    const out = this.runHook('isEnd', [rec], () => this.baseIsEnd(rec));
    return typeof out === 'boolean' ? out : !!out;
  }

  /** game_session.proceed（0xA7B128） */
  proceed() {
    if (this.finished || !this.current) return false;
    const cur = this.current;
    const ended = this._hooks.isEnd ? this.isEnd(cur) : (cur._type === 1 || cur._type === 2);
    if (ended) { this.finish('寿终'); return false; }
    if (cur._hasChoice) return false;
    if (cur._jump) {
      const jumpNext = this.pickJumpTarget(cur);
      if (jumpNext) return this.enter(jumpNext, jumpNext.years);
      // 反汇编：jump 失败回退到同年 pick_father_event（0xA7B21C）
    }
    const next = this.pickFatherEvent(this.year);
    if (!next) { this.finish('事件池耗尽'); return false; }
    return this.enter(next, this.year);
  }

  finish(reason) {
    this.finished = true;
    this.reason = reason || '';
    // Declarative custom endings map the final event's text onto `reason`; keep it even
    // if a later checkpoint re-enters finish() without an argument.
    this.notifyHook('onFinish', this.reason);
  }

  /**
   * 把整包进行中一世序列化为 activeRun（ADR-0122）：
   * 引擎负责 save + extras 的完整约定，应用层不再自行拼装 extras。
   * 默认世界（无机制状态）输出结构与旧 AppRunState.buildRun 完全一致。
   */
  toRunState(worldKey, rootId, opts) {
    const options = opts || {};
    const save = this.toSaveData();
    const extras = {
      talentIds: Array.from(this.talentIds),
      consumed: Array.from(this.consumed),
      eventsPlayed: this.eventsPlayed,
      history: this.history.slice(-80),
    };
    // Magic's multi-decade jumps must resume at the age from which they were saved.
    if (worldKey === 'magic') extras.exactYear = true;
    // ADR-0125 M5 terminal checkpoint: only a caller that explicitly asks for a finished
    // snapshot (LocalCoreRuntime.serializeTerminal / SDK declarative serialize after an
    // ended event) gets extras.reason recorded. Normal in-progress saves never see it —
    // the classic engine ends via proceed() without persisting — so old runs, behaviour
    // and all baseline digests stay byte-for-byte identical.
    if (options.finished) {
      extras.finished = true;
      extras.reason = String(this.reason || '');
      // Host-facing snapshot keeps PlayerSaveData semantics truthful: an ended life is
      // stored with ended=true even though Session.finish() itself stays unchanged.
      save.ended = true;
    }
    if (this.mechanicsState && Object.keys(this.mechanicsState).length) {
      extras.mechanicsState = JSON.parse(JSON.stringify(this.mechanicsState));
    }
    return {
      world: worldKey,
      rootId,
      seed: this.seed,
      save,
      extras,
    };
  }

  /** 从 activeRun（旧版缺 mechanicsState 也可）恢复；语义等价于 AppRunState.restoreSession。 */
  restoreRunState(run) {
    if (!run || !run.save) return false;
    const extras = run.extras || {};
    const next = {
      rootId: Number(run.rootId || 0),
      seed: run.seed,
      talentIds: extras.talentIds || [],
      consumed: extras.consumed || [],
      history: extras.history || [],
      eventsPlayed: extras.eventsPlayed || 0,
    };
    if (extras.finished === true) next.finished = true;
    if (extras.exactYear === true) next.exactYear = true;
    if (typeof extras.reason === 'string') next.reason = extras.reason;
    if (extras.mechanicsState && typeof extras.mechanicsState === 'object' && !Array.isArray(extras.mechanicsState)) {
      next.mechanicsState = extras.mechanicsState;
    }
    return this.restore(run.save, next);
  }

  /**
   * save_system.save 的等价物：只有原版 save_data 的 14 个字段。
   * （version=1 / event_id / year / ended / 八维 / site / profession）
   * 注意原版这个文件其实**从来没被写过**（save_system.save 全库没有调用者，见 REVERSE.md §6），
   * 网页版把它接上，字段语义严格照抄。
   */
  toSaveData() {
    const a = this.attrs;
    const legacyVal = (key) => (a[key] === undefined ? 0 : a[key]);
    const save = {
      version: 1,
      eventId: toInt(this.current ? this.current.id : 0, 0),
      year: toInt(this.year, 0),
      ended: !!this.finished,
      str: legacyVal('str'), wit: legacyVal('wit'), physique: legacyVal('mag'), fam: legacyVal('fam'),
      phy: legacyVal('phy'), lick: legacyVal('lick'), agi: legacyVal('agi'), charm: legacyVal('charm'),
      site: toInt(this.site, 0), profession: toInt(this.profession, 0),
    };
    // E2：只有含自定义属性 key / 资源的世界才追加扩展字段；历史世界输出与 digest 不变。
    const hasCustomAttrs = this.attrKeys.some((k) => !LEGACY_ATTR_KEY_SET.has(k));
    if (hasCustomAttrs) {
      save.attrs = {};
      for (const k of this.attrKeys) save.attrs[k] = this.attrs[k] || 0;
    }
    if (this.resourceKeys.length) {
      save.resources = {};
      for (const k of this.resourceKeys) save.resources[k] = this.resources[k] || 0;
    }
    return save;
  }

  /**
   * game_session.restore 的等价物：
   *   state.copy_from(save) → current = db.get(save.event_id)
   *   → life_year = state.year + 1 → state.ended = save.ended
   * 原版 restore 只吃 save_data；消耗集合与天赋 id 列表都活在静态字段里，重启后丢失。
   * 网页版为了真的能续玩，用 extras 额外带上世界/种子/消耗集合/天赋 id/日志。
   */
  restore(save, extras = {}) {
    if (!save) return false;
    const root = extras.rootId ? this.world.get(extras.rootId) : null;
    if (!root) return false;
    this.lifeRoot = root;
    this.pool = this.world.poolOf(root);

    const src = {
      str: save.str, wit: save.wit, mag: save.physique, fam: save.fam,
      phy: save.phy, lick: save.lick, agi: save.agi, charm: save.charm,
    };
    const savedAttrs = (save.attrs && typeof save.attrs === 'object' && !Array.isArray(save.attrs)) ? save.attrs : null;
    for (const def of this.attrDefs) {
      let v;
      if (savedAttrs && Object.prototype.hasOwnProperty.call(savedAttrs, def.key)) {
        v = toInt(savedAttrs[def.key], 0);
      } else if (LEGACY_ATTR_KEY_SET.has(def.key)) {
        v = toInt(src[def.key], 0);
      } else {
        v = def.initial;
      }
      this.attrs[def.key] = clampDefValue(v, def);
    }
    const savedResources = (save.resources && typeof save.resources === 'object' && !Array.isArray(save.resources)) ? save.resources : null;
    for (const def of this.resourceDefs) {
      const v = savedResources && Object.prototype.hasOwnProperty.call(savedResources, def.key)
        ? toInt(savedResources[def.key], 0)
        : def.initial;
      this.resources[def.key] = clampDefValue(v, def);
    }
    this.site = toInt(save.site, 0);
    this.profession = toInt(save.profession, 0);
    // ADR-0125 M5 terminal checkpoint: only snapshots the host explicitly wrote as
    // finished (serializeTerminal / declarative custom endings) restore into an ended
    // Session with their reason text. Every historical save — including old activeRuns
    // whose current event happens to be type 1/2 — restores exactly like before, so
    // baseline digests and legacy behaviour stay untouched.
    this.finished = extras.finished === true;
    this.reason = this.finished && typeof extras.reason === 'string' ? extras.reason : '';
    this.lastDeltaText = '';
    this.consumed = new Set((extras.consumed || []).map(String));
    this.current = this.world.get(save.eventId);
    if (!this.current) { this.finish('存档事件已不存在'); return false; }
    // Old checkpoints use the original life_year = state.year + 1 convention.
    this.year = toInt(save.year, 0) + (extras.exactYear ? 0 : 1);
    const restoredSeed = toInt(extras.seed, this.seed) | 0;
    this.seed = restoredSeed !== 0 ? restoredSeed : (this.seed !== 0 ? this.seed : generateSeed());
    this.rng = systemRandom(this.seed);
    this.talentIds = new Set();
    this.talents = [];
    for (const id of extras.talentIds || []) this.addTalentId(toInt(id, 0));
    this.history = Array.isArray(extras.history) ? extras.history.slice() : [];
    this.eventsPlayed = toInt(extras.eventsPlayed, this.history.length);
    this.mechanicsState = {};
    if (extras.mechanicsState && typeof extras.mechanicsState === 'object' && !Array.isArray(extras.mechanicsState)) {
      try {
        this.mechanicsState = JSON.parse(JSON.stringify(extras.mechanicsState));
      } catch (e) {
        this.mechanicsState = {};
      }
    }
    this.notifyHook('onRestore', save, extras);
    return true;
  }
}

/* 经典脚本形式挂到独立全局，供 P5 等价性测试使用。 */
window.IsekaiCore = {
  ATTRS, ATTR_KEYS, F, mulberry32, systemRandom, generateSeed, toInt, rollTalents, Rec, World, Session,
  DELTA_PREFIX, DELTA_SEP, RESOURCE_DELTA_PREFIX,
  Mechanics, registerMechanics, getMechanics, listMechanics, unregisterMechanics, resolveMechanicsSpec,
  MECHANICS_HOOKS, BASE_MECHANICS_ID,
  normalizeAttrDefs, normalizeResourceDefs, normalizePropertySpec, normalizeHudSpec,
};
})();
