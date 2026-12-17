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
};

const GATE_MIN = -2147483648;
const GATE_MAX = 2147483647;

/**
 * describe_delta 的两个字面量（前缀 / 分隔符）。
 * 结构已按反汇编逐句还原（见 REVERSE.md §2.12），但这两处是游戏里的**字面量**，
 * 静态拿不到（metadata usage 槽是运行时填的），只能按游戏内既有的「属性 」+ 中文逗号拼。
 */
const DELTA_PREFIX = '属性 ';
const DELTA_SEP = '，';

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
    this.row = row;
  }
  get pid() { return String(this.row[F.pid] || ''); }
  get content() { return String(this.row[F.content] || ''); }
  get weight() { return toInt(this.row[F.weight], 0); }
  get years() { return toInt(this.row[F.years], 0); }
  get branchyears() { return String(this.row[F.branchyears] || '').trim(); }
  get number() { return toInt(this.row[F.number], 0); }
  get jump() { return String(this.row[F.jump] || '').trim(); }
  get yes() { return String(this.row[F.yes] || ''); }
  get no() { return String(this.row[F.no] || ''); }
  get type() { return toInt(this.row[F.type], 0); }
  get ismain() { return toInt(this.row[F.ismain], 0); }
  get deltalent() { return toInt(this.row[F.deltalent], 0); }
  get talentId() { return toInt(this.row[F.talent_id], 0); }
  /** istalent_id 是「获得天赋」（talent_id 才是前置要求），见 apply_effects */
  get isTalentId() { return toInt(this.row[F.istalent_id], 0); }
  get isProfession() { return toInt(this.row[F.isprofession], 0); }
  get profession() { return toInt(this.row[F.profession], 0); }
  get site() { return toInt(this.row[F.site], 0); }
  get issite() { return toInt(this.row[F.issite], 0); }
  get hasChoice() {
    return String(this.yes || '').trim() !== '' || String(this.no || '').trim() !== '';
  }
  get hasJump() { return !!this.jump; }
  /** type 1/2 = 这一世结束（game_session.proceed 里直接置 finished） */
  get isEnd() { return this.type === 1 || this.type === 2; }
  /** PlayingController 作者面板：event_record.author / like / dislike */
  get author() { return String(this.row[F.author] || '').trim(); }
  get like() { return toInt(this.row[F.like], 0); }
  get dislike() { return toInt(this.row[F.dislike], 0); }

  delta(i) { return toInt(this.row[F[ATTR_KEYS[i]]], 0); }
  /**
   * 下限：属性必须 >= isX。
   * 反汇编 event_record.is_for（0xA78D50）：字段为空/空白时返回 int.MinValue，
   * 否则 parse_int；不能把缺失当成 0（属性可为负）。
   */
  isFor(i) {
    const raw = this.row[F['is' + ATTR_KEYS[i]]];
    if (raw === null || raw === undefined || String(raw).trim() === '') return GATE_MIN;
    return toInt(raw, 0);
  }
  /**
   * 上限：属性必须 < lessX。
   * 反汇编 event_record.less_for（0xA78E4C）：字段为空/空白时返回 int.MaxValue，
   * 否则 parse_int；原数据里显式写着的 100000 / 100001 / 250000 都是真实门槛，
   * 不能把 >=100000 一律裁成“无门槛”。
   */
  lessFor(i) {
    const raw = this.row[F['less' + ATTR_KEYS[i]]];
    if (raw === null || raw === undefined || String(raw).trim() === '') return GATE_MAX;
    return toInt(raw, 0);
  }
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
    this.name = payload.name;
    this.events = new Map();
    this.pools = new Map(); // pid -> [Rec]
    for (const [id, row] of Object.entries(payload.events)) {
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
    return (this.pools.get(root.id) || []).filter((r) => r.id !== root.id);
  }
}

/** 一世 */
class Session {
  constructor(world, skills = null, seed = 0) {
    this.world = world;
    const rawSeed = toInt(seed, 0) | 0;
    this.seed = rawSeed !== 0 ? rawSeed : generateSeed();
    this.rng = systemRandom(this.seed);
    this.skills = skills || {};
    this.year = 0;
    this.attrs = Object.fromEntries(ATTR_KEYS.map((k) => [k, 0]));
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
  }

  getAttr(i) { return this.attrs[ATTR_KEYS[i]] || 0; }

  addAttr(i, delta) {
    const k = ATTR_KEYS[i];
    // game_state.add_attr（0xA7C0EC）：直接相加，原版不把属性下限钳到 0。
    this.attrs[k] = (this.attrs[k] || 0) + delta;
  }

  /** game_state.can_use 的 JS 版 */
  canUse(rec) {
    for (let i = 0; i < ATTR_KEYS.length; i++) {
      const v = this.getAttr(i);
      if (v < rec.isFor(i)) return false;
      if (v >= rec.lessFor(i)) return false;
    }
    if (rec.talentId >= 1 && !this.hasTalent(rec.talentId)) return false;
    if (rec.isProfession >= 1 && this.profession !== rec.isProfession) return false;
    if (rec.site >= 1 && this.site !== rec.site) return false;
    return true;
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

  /** event_database.branch_year_ok */
  branchYearOk(rec, year) {
    const s = rec.branchyears;
    if (!s) return false;
    const parts = s.split('-');
    if (parts.length < 2) return false;
    const a = parseInt(parts[0], 10);
    const b = parseInt(parts[1], 10);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
    if (a > year) return false;
    if (b < year) return false;
    // rng.Next(0, 100) → [0,99]，再与 number 比较（0xA78780）
    return Math.floor(this.rng() * 100) < rec.number;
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
    for (const r of list) total += r.weight;
    if (total <= 0) {
      const idx = Math.floor(this.rng() * list.length);
      return list[idx] || list[list.length - 1];
    }
    // 反汇编：total > 0x7ffffffe 时 max=int.MaxValue，否则为 total+1（csinc）
    const max = total > 0x7ffffffe ? 0x7fffffff : total + 1;
    const roll = Math.floor(this.rng() * max);
    let acc = 0;
    for (const r of list) {
      acc += r.weight;
      if (acc >= roll) return r;
    }
    return list[list.length - 1];
  }

  /** event_database.pick_father_event */
  pickFatherEvent(year) {
    const cands = [];
    for (const rec of this.pool) {
      if (rec.weight < 1) continue;
      if (!this.isAvailable(rec)) continue;
      if (rec.years !== year && !this.branchYearOk(rec, year)) continue;
      if (!this.canUse(rec)) continue;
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
    if (!src || !src.jump) return null;
    const ids = src.jump.split(',').map((s) => toInt(s.trim(), 0)).filter((id) => id >= 1);
    const cands = ids
      .map((id) => this.world.get(String(id)))
      .filter((r) => r && this.isAvailable(r) && this.canUse(r) && r.weight >= 1);
    if (!cands.length) return null;
    return this.pickWeighted(cands);
  }

  /** 八维快照（game_session.snapshot_attrs） */
  snapshotAttrs() { return ATTR_KEYS.map((k) => this.attrs[k] || 0); }

  /**
   * game_session.describe_delta：
   *   for i in 0..7: d = attr_now(i) - before[i]; d == 0 跳过;
   *                  parts.Add(ATTR_NAMES[i] + (d > 0 ? "+" : "") + d.ToString())
   *   返回 parts.Count > 0 ? 前缀 + String.Join(分隔符, parts) : ""
   */
  describeDelta(before) {
    const parts = [];
    for (let i = 0; i < ATTRS.length; i++) {
      const d = this.getAttr(i) - (before[i] || 0);
      if (!d) continue;
      parts.push(ATTRS[i].label + (d > 0 ? '+' : '') + d);
    }
    return parts.length ? DELTA_PREFIX + parts.join(DELTA_SEP) : '';
  }

  /** game_state.apply（属性）+ apply_effects（天赋 / 职业 / 地点） */
  applyEvent(rec) {
    const before = this.snapshotAttrs();
    for (let i = 0; i < ATTR_KEYS.length; i++) this.addAttr(i, rec.delta(i));
    // apply_effects：istalent_id 是「获得」，deltalent 是「移除」
    if (rec.isTalentId >= 1 && this.addTalentId(rec.isTalentId)) this.gainedTalents.add(rec.isTalentId);
    if (rec.deltalent >= 1) {
      this.removeTalentId(rec.deltalent);
      this.gainedTalents.delete(rec.deltalent);
    }
    if (rec.profession >= 1) this.profession = rec.profession;
    if (rec.issite >= 1) this.site = rec.issite;
    // apply_event：ismain == 1 的事件进「已消耗」集合，之后不再出现
    if (rec.ismain === 1) this.consumed.add(rec.id);
    this.lastDeltaText = this.describeDelta(before);
  }

  /** game_session.year_change */
  yearChange(rec, lastYear) {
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

  /** game_session.proceed（0xA7B128） */
  proceed() {
    if (this.finished || !this.current) return false;
    if (this.current.isEnd) { this.finish('寿终'); return false; }
    if (this.current.hasChoice) return false;
    if (this.current.jump && this.current.jump.trim()) {
      const jumpNext = this.pickJumpTarget(this.current);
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
  }

  /**
   * save_system.save 的等价物：只有原版 save_data 的 14 个字段。
   * （version=1 / event_id / year / ended / 八维 / site / profession）
   * 注意原版这个文件其实**从来没被写过**（save_system.save 全库没有调用者，见 REVERSE.md §6），
   * 网页版把它接上，字段语义严格照抄。
   */
  toSaveData() {
    const a = this.attrs;
    return {
      version: 1,
      eventId: toInt(this.current ? this.current.id : 0, 0),
      year: toInt(this.year, 0),
      ended: !!this.finished,
      str: a.str, wit: a.wit, physique: a.mag, fam: a.fam,
      phy: a.phy, lick: a.lick, agi: a.agi, charm: a.charm,
      site: toInt(this.site, 0), profession: toInt(this.profession, 0),
    };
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
    for (const k of ATTR_KEYS) this.attrs[k] = toInt(src[k], 0);
    this.site = toInt(save.site, 0);
    this.profession = toInt(save.profession, 0);
    this.finished = false;
    this.reason = '';
    this.lastDeltaText = '';
    this.consumed = new Set((extras.consumed || []).map(String));
    this.current = this.world.get(save.eventId);
    if (!this.current) { this.finish('存档事件已不存在'); return false; }
    // restore 里 life_year = state.year + 1，下一条事件按这个年龄推进
    this.year = toInt(save.year, 0) + 1;
    const restoredSeed = toInt(extras.seed, this.seed) | 0;
    this.seed = restoredSeed !== 0 ? restoredSeed : (this.seed !== 0 ? this.seed : generateSeed());
    this.rng = systemRandom(this.seed);
    this.talentIds = new Set();
    this.talents = [];
    for (const id of extras.talentIds || []) this.addTalentId(toInt(id, 0));
    this.history = Array.isArray(extras.history) ? extras.history.slice() : [];
    this.eventsPlayed = toInt(extras.eventsPlayed, this.history.length);
    return true;
  }
}

/* 经典脚本形式挂到独立全局，供 P5 等价性测试使用。 */
window.IsekaiCore = {
  ATTRS, ATTR_KEYS, F, mulberry32, systemRandom, generateSeed, toInt, rollTalents, Rec, World, Session,
  DELTA_PREFIX, DELTA_SEP,
};
})();
