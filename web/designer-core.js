/**
 * 事件设计器核心（ADR-0116）：纯逻辑、无 DOM，经典脚本 + IIFE。
 * 供 web/designer.js（界面）与 tools/test_designer_core.mjs（fast 门禁）共用。
 *
 * 约束：
 *   - 世界数据来自已有引擎 payload（紧凑行）→ 转成可读事件对象供编辑；
 *   - 导出 overlay 必须是 build_web_data.py 接受的 isekai-events-overlay v1：
 *     remove → add → patch，新增事件优先使用内容保留段 9,000,000+；
 *   - 预览直接用 window.Isekai.World / Session 构造紧凑 payload；
 *   - 不修改原始 payload / 基线事件对象。
 */
(() => {
  const FIELDS = [
    'pid', 'content', 'weight', 'years', 'jump', 'yes', 'no', 'type', 'ismain',
    'site', 'issite', 'isprofession', 'profession', 'talent_id', 'istalent_id',
    'deltalent', 'branchyears',
    'str', 'wit', 'mag', 'fam', 'phy', 'lick', 'agi', 'charm',
    'lessstr', 'lesswit', 'lessmag', 'lessfam', 'lessphy', 'lesslick', 'lessagi', 'lesscharm',
    'isstr', 'iswit', 'ismag', 'isfam', 'isphy', 'islick', 'isagi', 'ischarm',
    'number', 'author', 'like', 'dislike',
  ];
  const LEGACY_ATTR_KEYS = ['str', 'wit', 'mag', 'fam', 'phy', 'lick', 'agi', 'charm'];
  const ATTR_LABELS = {
    str: '力量', wit: '智慧', mag: '体质', fam: '家境',
    phy: '修为', lick: '运气', agi: '敏捷', charm: '魅力',
  };
  const EXTRA_FIELDS = ['effects', 'resourceEffects', 'gates', 'resourceGates'];
  const IS_FIELD_RE = /^is(str|wit|mag|fam|phy|lick|agi|charm)$/;
  const OVERLAY_FORMAT = 'isekai-events-overlay';
  const OVERLAY_VERSION = 1;
  const POS_INT_RE = /^[1-9][0-9]*$/;
  const INT_RE = /^-?(0|[1-9][0-9]*)$/;
  const DEFAULT_LESS = '100000';
  const MAX_INT32 = 2147483647;

  function str(v) { return v === null || v === undefined ? '' : String(v); }
  function isPlainObject(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
  function isIntString(v) { return INT_RE.test(str(v).trim()); }
  function toPosIntString(v) {
    if (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= MAX_INT32) return String(v);
    const s = str(v).trim();
    if (!POS_INT_RE.test(s)) return '';
    const n = Number(s);
    if (!Number.isSafeInteger(n) || n > MAX_INT32) return '';
    return s;
  }
  function clone(v) {
    if (v === undefined) return undefined;
    return JSON.parse(JSON.stringify(v));
  }

  function canonicalIntMap(obj) {
    if (!isPlainObject(obj)) return undefined;
    const keys = Object.keys(obj).sort();
    const out = {};
    for (const k of keys) {
      const raw = obj[k];
      if (raw === undefined || raw === null || String(raw).trim() === '') continue;
      const n = parseInt(raw, 10);
      out[k] = Number.isFinite(n) ? n : raw;
    }
    return Object.keys(out).length ? out : undefined;
  }

  function canonicalGateMap(obj) {
    if (!isPlainObject(obj)) return undefined;
    const keys = Object.keys(obj).sort();
    const out = {};
    for (const k of keys) {
      const gate = obj[k];
      if (!isPlainObject(gate)) continue;
      const item = {};
      if (gate.min !== undefined && gate.min !== null && String(gate.min).trim() !== '') {
        const n = parseInt(gate.min, 10);
        if (Number.isFinite(n)) item.min = n;
      }
      if (gate.max !== undefined && gate.max !== null && String(gate.max).trim() !== '') {
        const n = parseInt(gate.max, 10);
        if (Number.isFinite(n)) item.max = n;
      }
      if (Object.keys(item).length) out[k] = item;
    }
    return Object.keys(out).length ? out : undefined;
  }

  function canonicalField(field, v) {
    if (field === 'content') return str(v);
    if (field.indexOf('less') === 0 && field.length > 4) {
      const s = str(v).trim();
      return s === '' ? DEFAULT_LESS : s;
    }
    if (IS_FIELD_RE.test(field)) {
      const s = str(v).trim();
      return s === '' ? null : s;
    }
    return str(v).trim();
  }

  /** 紧凑行 → 可读事件对象（全部 45 字段 + E2 扩展 map）。 */
  function rowToEvent(api, id, row) {
    const ev = { id: String(id) };
    for (const field of FIELDS) {
      const idx = api && api.F ? api.F[field] : undefined;
      const v = idx === undefined ? undefined : row[idx];
      if (field === 'content') ev.content = v === null || v === undefined ? '' : String(v);
      else if (field.indexOf('less') === 0 && field.length > 4) {
        ev[field] = v === null || v === undefined || String(v).trim() === '' ? DEFAULT_LESS : String(v);
      } else if (IS_FIELD_RE.test(field)) {
        ev[field] = v === null || v === undefined || String(v).trim() === '' ? null : String(v);
      } else ev[field] = v === null || v === undefined ? '' : String(v);
    }
    ev.id = String(id);
    if (ev.pid === '') ev.pid = ev.id;
    const extraOrder = [['effects', 45], ['resourceEffects', 46], ['gates', 47], ['resourceGates', 48]];
    for (const item of extraOrder) {
      const cell = row[item[1]];
      if (cell === null || cell === undefined || cell === '') continue;
      try {
        const parsed = typeof cell === 'string' ? JSON.parse(cell) : cell;
        if (isPlainObject(parsed) && Object.keys(parsed).length) ev[item[0]] = parsed;
      } catch (e) { /* malformed cell ignored like engine */ }
    }
    return ev;
  }

  /** 归一化事件（全部字段 + 规范化 E2 maps）。 */
  function canonicalEvent(ev) {
    const src = ev || {};
    const out = { id: toPosIntString(src.id) || str(src.id) };
    for (const field of FIELDS) out[field] = canonicalField(field, src[field]);
    const fx = canonicalIntMap(src.effects); if (fx) out.effects = fx;
    const rfx = canonicalIntMap(src.resourceEffects); if (rfx) out.resourceEffects = rfx;
    const gt = canonicalGateMap(src.gates); if (gt) out.gates = gt;
    const rgt = canonicalGateMap(src.resourceGates); if (rgt) out.resourceGates = rgt;
    return out;
  }

  /** 构建器同款紧凑行（45 列；有 E2 字段时追加 45..48 列）。 */
  function eventToRow(ev) {
    const c = canonicalEvent(ev);
    const row = [];
    for (const field of FIELDS) {
      if (field === 'content') row.push(c.content || '');
      else if (field.indexOf('less') === 0 && field.length > 4) row.push(c[field] || DEFAULT_LESS);
      else if (IS_FIELD_RE.test(field)) row.push(c[field] === null ? null : c[field]);
      else row.push(c[field] === null || c[field] === undefined ? '' : String(c[field]));
    }
    let hasExtra = false;
    for (const f of EXTRA_FIELDS) if (c[f] && Object.keys(c[f]).length) { hasExtra = true; break; }
    if (hasExtra) {
      for (const f of EXTRA_FIELDS) row.push(c[f] && Object.keys(c[f]).length ? JSON.stringify(c[f]) : '');
    }
    return row;
  }

  /** overlay add 使用的精简可读对象。 */
  function cleanEventForExport(ev) {
    const c = canonicalEvent(ev);
    const out = { id: c.id, pid: c.pid, content: c.content };
    for (const field of FIELDS) {
      if (field === 'pid' || field === 'content') continue;
      const v = c[field];
      if (v === '' || v === null || v === undefined) continue;
      if (field.indexOf('less') === 0 && field.length > 4 && v === DEFAULT_LESS) continue;
      if (IS_FIELD_RE.test(field) && (v === null || v === '')) continue;
      out[field] = v;
    }
    for (const f of EXTRA_FIELDS) {
      if (c[f] && Object.keys(c[f]).length) out[f] = clone(c[f]);
    }
    return out;
  }

  function mapOf(input) {
    if (input instanceof Map) return input;
    const out = new Map();
    if (input && typeof input === 'object') {
      for (const k of Object.keys(input)) out.set(String(k), input[k]);
    }
    return out;
  }

  function fieldValueForCompare(c, field) {
    if (EXTRA_FIELDS.includes(field)) return JSON.stringify(c[field] || null);
    if (IS_FIELD_RE.test(field)) return c[field] === null ? null : String(c[field]);
    if (field.indexOf('less') === 0 && field.length > 4) return c[field] === '' ? DEFAULT_LESS : c[field];
    return c[field] === undefined ? '' : c[field];
  }

  /** diff 基线 vs 编辑 → isekai-events-overlay v1。 */
  function buildOverlay(baseInput, workingInput, worldId) {
    const base = mapOf(baseInput);
    const work = mapOf(workingInput);
    const baseCanon = new Map();
    const workCanon = new Map();
    for (const pair of base) baseCanon.set(String(pair[0]), canonicalEvent(pair[1]));
    for (const pair of work) workCanon.set(String(pair[0]), canonicalEvent(pair[1]));
    const add = [];
    const patch = [];
    const remove = [];
    for (const pair of workCanon) {
      if (!baseCanon.has(pair[0])) add.push(cleanEventForExport(pair[1]));
    }
    for (const pair of baseCanon) {
      if (!workCanon.has(pair[0])) remove.push(pair[0]);
    }
    add.sort((a, b) => Number(a.id) - Number(b.id));
    remove.sort((a, b) => Number(a) - Number(b));
    for (const pair of baseCanon) {
      const id = pair[0];
      const bc = pair[1];
      const wc = workCanon.get(id);
      if (!wc) continue;
      const set = {};
      for (const field of FIELDS.concat(EXTRA_FIELDS)) {
        const a = fieldValueForCompare(bc, field);
        const b = fieldValueForCompare(wc, field);
        if (a === b) continue;
        if (EXTRA_FIELDS.includes(field)) set[field] = clone(wc[field] || {});
        else if (IS_FIELD_RE.test(field)) set[field] = wc[field] === null || wc[field] === '' ? null : wc[field];
        else set[field] = wc[field];
      }
      if (Object.keys(set).length) patch.push({ id, set });
    }
    patch.sort((a, b) => Number(a.id) - Number(b.id));
    return {
      format: OVERLAY_FORMAT, version: OVERLAY_VERSION,
      world: worldId ? String(worldId) : '',
      add, patch, remove,
    };
  }

  function normalizeImportedEvent(raw, expectedId) {
    if (!isPlainObject(raw)) throw new Error('事件必须是 JSON 对象');
    const id = toPosIntString(raw.id !== undefined ? raw.id : expectedId);
    if (!id) throw new Error('事件 id 无效：' + str(raw.id));
    const base = {};
    for (const field of FIELDS) base[field] = raw[field];
    base.id = id;
    if (base.pid === undefined || base.pid === null || String(base.pid).trim() === '') base.pid = id;
    base.pid = toPosIntString(base.pid) || String(base.pid);
    for (const f of EXTRA_FIELDS) if (raw[f] !== undefined) base[f] = raw[f];
    return canonicalEvent(base);
  }

  /** 在可读事件 Map 上应用 overlay / 事件数组，返回新 Map。 */
  function applyOverlay(baseInput, overlay, options) {
    const out = new Map();
    for (const pair of mapOf(baseInput)) out.set(String(pair[0]), canonicalEvent(pair[1]));
    if (Array.isArray(overlay)) {
      for (const raw of overlay) {
        const ev = normalizeImportedEvent(raw, raw && raw.id);
        out.set(ev.id, ev);
      }
      return out;
    }
    if (!isPlainObject(overlay) || overlay.format !== OVERLAY_FORMAT) {
      throw new Error('JSON 不是 isekai-events-overlay 或事件数组');
    }
    if (String(overlay.version === undefined ? 1 : overlay.version) !== String(OVERLAY_VERSION)) {
      throw new Error('不支持的 overlay version：' + str(overlay.version));
    }
    const opts = options || {};
    if (overlay.world && opts.worldId && String(overlay.world) !== String(opts.worldId)) {
      throw new Error('overlay 的 world=' + overlay.world + ' 与当前世界 ' + opts.worldId + ' 不一致');
    }
    const removes = Array.isArray(overlay.remove) ? overlay.remove : [];
    for (const item of removes) {
      const id = toPosIntString(typeof item === 'object' && item ? item.id : item) || str(item);
      if (!out.has(id)) throw new Error('remove 目标不存在：' + id);
      out.delete(id);
    }
    const adds = Array.isArray(overlay.add) ? overlay.add : [];
    for (let i = 0; i < adds.length; i++) {
      const raw = adds[i];
      if (!isPlainObject(raw) || raw.id === undefined) throw new Error('add[' + i + '] 缺少 id');
      const ev = normalizeImportedEvent(raw, raw.id);
      if (!ev.content.trim()) throw new Error('add[' + i + '] content 不能为空');
      if (out.has(ev.id)) throw new Error('add 重复事件 id：' + ev.id);
      out.set(ev.id, ev);
    }
    const patches = Array.isArray(overlay.patch) ? overlay.patch : [];
    for (let i = 0; i < patches.length; i++) {
      const entry = patches[i];
      if (!isPlainObject(entry) || entry.id === undefined || !isPlainObject(entry.set)) {
        throw new Error('patch[' + i + '] 需要 {id, set:{...}}');
      }
      const id = toPosIntString(entry.id) || str(entry.id);
      if (!out.has(id)) throw new Error('patch 目标不存在：' + id);
      if (entry.set.id !== undefined && String(entry.set.id) !== id) throw new Error('patch 不能修改事件 id：' + id);
      const merged = Object.assign({}, out.get(id), entry.set, { id });
      out.set(id, canonicalEvent(merged));
    }
    return out;
  }

  function parseChoice(raw) {
    const s = str(raw);
    const t = s.trim();
    if (!t) return { text: '', target: '', raw: s };
    const i = t.lastIndexOf('-');
    if (i < 1) return { text: t, target: '', raw: s };
    const tail = t.slice(i + 1).trim();
    const n = parseInt(tail, 10);
    if (!Number.isFinite(n) || n < 1) return { text: t, target: '', raw: s };
    return { text: t.slice(0, i).trim(), target: String(n), raw: s };
  }

  function formatChoice(text, target) {
    const t = str(text).trim();
    const id = toPosIntString(target);
    if (!t && !id) return '';
    if (!id) return t;
    return (t || '选项') + '-' + id;
  }

  function jumpTargets(raw) {
    return str(raw).split(',').map((s) => s.trim()).filter(Boolean);
  }

  function nextEventId(eventsInput) {
    const events = mapOf(eventsInput);
    let max = 0;
    for (const id of events.keys()) {
      const n = Number(id);
      if (Number.isFinite(n) && n > max) max = n;
    }
    let candidate = Math.max(9000000, max + 1);
    while (events.has(String(candidate))) candidate += 1;
    if (candidate > MAX_INT32) candidate = 9000000;
    while (events.has(String(candidate))) candidate += 1;
    return String(candidate);
  }

  function eventLabel(ev) {
    if (!ev) return '';
    const c = str(ev.content).replace(/\s+/g, ' ').trim();
    if (!c) return '（空正文）';
    return c.length > 46 ? c.slice(0, 46) + '…' : c;
  }

  function attrKeysOf(payload) {
    if (payload && Array.isArray(payload.attributes) && payload.attributes.length) {
      return payload.attributes.map((a) => ({ key: String(a.key), label: String(a.label || a.key), initial: a.initial }));
    }
    return LEGACY_ATTR_KEYS.map((k) => ({ key: k, label: ATTR_LABELS[k], initial: 0 }));
  }

  function resourceDefsOf(payload) {
    if (payload && Array.isArray(payload.resources)) {
      return payload.resources.map((r) => ({ key: String(r.key), label: String(r.label || r.key), initial: r.initial }));
    }
    return [];
  }

  function lintEvents(eventsInput, options) {
    const events = mapOf(eventsInput);
    const opts = options || {};
    const issues = [];
    const add = (eventId, severity, code, message) => {
      issues.push({ eventId: String(eventId || ''), severity, code, message });
    };
    const attrSet = new Set((opts.attrKeys || LEGACY_ATTR_KEYS).map(String));
    const resSet = new Set((opts.resourceKeys || []).map(String));
    let rootCount = 0;
    for (const pair of events) {
      const id = pair[0];
      const ev = pair[1];
      const pid = str(ev.pid).trim();
      if (!toPosIntString(id)) add(id, 'error', 'invalid_id', '事件 id 必须是正整数：' + id);
      if (!toPosIntString(pid)) add(id, 'error', 'invalid_pid', 'pid 必须是正整数：' + (pid || '（空）'));
      else if (pid === id) rootCount += 1;
      else if (!events.has(pid)) add(id, 'error', 'orphan_pid', '父事件不存在：pid=' + pid);
      if (!str(ev.content).trim()) add(id, 'warning', 'empty_content', '正文为空');
      const weight = parseInt(ev.weight, 10);
      // 原版数据有 2000+ 条 weight=0 的保留/停用事件，作为提示信息而不是警告刷屏。
      if (!Number.isFinite(weight) || weight < 1) add(id, 'info', 'weight_zero', 'weight < 1（停用/保留事件，不参与抽取）');
      const yr = str(ev.years).trim();
      if (yr !== '' && !isIntString(yr)) add(id, 'error', 'bad_years', 'years 不是整数：' + yr);
      const branch = str(ev.branchyears).trim();
      if (branch) {
        const parts = branch.split('-');
        if (parts.length < 2 || !isIntString(parts[0]) || !isIntString(parts[1])) {
          add(id, 'error', 'bad_branchyears', 'branchyears 需要 "a-b"：' + branch);
        }
      }
      for (const target of jumpTargets(ev.jump)) {
        if (!events.has(target)) add(id, 'error', 'bad_jump', 'jump 目标不存在：' + target);
      }
      for (const key of ['yes', 'no']) {
        const raw = str(ev[key]).trim();
        if (!raw) continue;
        const parsed = parseChoice(raw);
        if (!parsed.target) add(id, 'error', 'bad_choice', key + ' 选项缺少 -目标id 后缀：' + raw);
        else if (!events.has(parsed.target)) add(id, 'error', 'bad_choice_target', key + ' 选项目标不存在：' + parsed.target);
      }
      if (isPlainObject(ev.effects)) {
        for (const k of Object.keys(ev.effects)) {
          if (!attrSet.has(k)) add(id, 'error', 'undeclared_effect', 'effects 引用未声明属性：' + k);
          if (!isIntString(ev.effects[k])) add(id, 'error', 'bad_effect', 'effects.' + k + ' 不是整数');
        }
      }
      if (isPlainObject(ev.gates)) {
        for (const k of Object.keys(ev.gates)) {
          if (!attrSet.has(k)) add(id, 'error', 'undeclared_gate', 'gates 引用未声明属性：' + k);
          const g = ev.gates[k];
          if (!isPlainObject(g)) { add(id, 'error', 'bad_gate', 'gates.' + k + ' 必须是对象'); continue; }
          if (g.min !== undefined && !isIntString(g.min)) add(id, 'error', 'bad_gate', 'gates.' + k + '.min 不是整数');
          if (g.max !== undefined && !isIntString(g.max)) add(id, 'error', 'bad_gate', 'gates.' + k + '.max 不是整数');
          if (g.min !== undefined && g.max !== undefined && Number(g.min) > Number(g.max)) {
            add(id, 'error', 'bad_gate', 'gates.' + k + ' min > max');
          }
        }
      }
      if (isPlainObject(ev.resourceEffects)) {
        for (const k of Object.keys(ev.resourceEffects)) {
          if (!resSet.has(k)) add(id, 'error', 'undeclared_resource_effect', 'resourceEffects 引用未声明资源：' + k);
          if (!isIntString(ev.resourceEffects[k])) add(id, 'error', 'bad_resource_effect', 'resourceEffects.' + k + ' 不是整数');
        }
      }
      if (isPlainObject(ev.resourceGates)) {
        for (const k of Object.keys(ev.resourceGates)) {
          if (!resSet.has(k)) add(id, 'error', 'undeclared_resource_gate', 'resourceGates 引用未声明资源：' + k);
          const g = ev.resourceGates[k];
          if (!isPlainObject(g)) { add(id, 'error', 'bad_resource_gate', 'resourceGates.' + k + ' 必须是对象'); continue; }
          if (g.min !== undefined && g.max !== undefined && Number(g.min) > Number(g.max)) {
            add(id, 'error', 'bad_resource_gate', 'resourceGates.' + k + ' min > max');
          }
        }
      }
    }
    if (!rootCount) add('', 'warning', 'no_roots', '世界中没有任何根事件（pid == id）');
    if (opts.defaultRootId) {
      const dr = String(opts.defaultRootId);
      if (!events.has(dr)) add(dr, 'error', 'missing_default_root', 'defaultRootId 指向不存在的事件：' + dr);
      else if (str(events.get(dr).pid) !== dr) add(dr, 'warning', 'default_root_not_root', 'defaultRootId 不是根事件：' + dr);
    }
    return issues;
  }

  /**
   * 事件「归属年龄 / 支线剧情」分组（不是直接按原始 years 字段）：
   *  - years>0：直接使用 years（真实年份事件）；
   *  - 主根/默认根事件（pid==id 且是 defaultRootId）：0 岁；
   *  - 其它根事件（pid==id，原版独立剧情线，如魔幻的 159 个冒险根）：归入 'branch'（支线剧情）；
   *  - 支线事件（years==0 且非根，靠 jump/yes/no 进入）：继承父事件或来源事件的归属；
   *    若来源属于独立剧情根，则同样归入 'branch'。
   * 这样避免原版数据中数千条 years=0 的 jump/choice 支线全部堆进「0 岁」。
   */
  function effectiveAges(eventsInput, options) {
    const events = mapOf(eventsInput);
    const opts = options && typeof options === 'object' ? options : {};
    const defaultRootId = opts.defaultRootId !== undefined && opts.defaultRootId !== null
      ? String(opts.defaultRootId) : '';
    const incoming = new Map();
    function link(target, src) {
      const t = String(target);
      if (!t || t === src) return;
      if (!incoming.has(t)) incoming.set(t, []);
      incoming.get(t).push(src);
    }
    for (const pair of events) {
      const src = String(pair[0]);
      const ev = pair[1] || {};
      for (const t of jumpTargets(ev.jump)) link(t, src);
      for (const key of ['yes', 'no']) {
        const ch = parseChoice(ev[key]);
        if (ch.target) link(ch.target, src);
      }
    }
    const memo = new Map();
    const visiting = new Set();
    function resolve(id, depth) {
      const key = String(id);
      if (memo.has(key)) return memo.get(key);
      const ev = events.get(key);
      if (!ev) return null;
      const raw = parseInt(ev.years, 10);
      if (Number.isFinite(raw) && raw > 0) { memo.set(key, raw); return raw; }
      const pid = String(ev.pid || '');
      if (pid === key) {
        // 独立剧情根 ≠ 默认主根：归入支线剧情；默认主根为 0 岁
        const out = (defaultRootId && key !== defaultRootId) ? 'branch' : 0;
        memo.set(key, out);
        return out;
      }
      if (depth > 40 || visiting.has(key)) return null;
      visiting.add(key);
      let age = null;
      if (pid && pid !== key && events.has(pid)) age = resolve(pid, depth + 1);
      if (age === null || age === undefined) {
        for (const src of (incoming.get(key) || [])) {
          const a = resolve(src, depth + 1);
          if (a !== null && a !== undefined) { age = a; break; }
        }
      }
      visiting.delete(key);
      // 既没有父事件也没有来源引用的断链/独立支线：归入支线剧情，不能算成 0 岁。
      if (age === null || age === undefined) age = 'branch';
      memo.set(key, age);
      return age;
    }
    for (const pair of events) resolve(pair[0], 0);
    return memo;
  }

  function autoLayout(eventsInput, idsInput, options) {
    const events = mapOf(eventsInput);
    const ids = Array.from(new Set((idsInput || []).map(String))).filter((id) => events.has(id));
    const opts = (options && typeof options === 'object') ? options : {};
    const maxDepth = Math.max(1, Math.min(24, parseInt(opts.maxDepth, 10) || 24));
    const visible = new Set(ids);
    const depthCache = new Map();
    function depthOf(id, stack) {
      if (depthCache.has(id)) return depthCache.get(id);
      if (stack.has(id)) return 0;
      const ev = events.get(id);
      const pid = ev ? str(ev.pid) : '';
      let depth = 0;
      if (pid && pid !== id && visible.has(pid)) {
        stack.add(id);
        depth = depthOf(pid, stack) + 1;
        stack.delete(id);
      }
      depthCache.set(id, depth);
      return depth;
    }
    const depthMap = new Map();
    for (const id of ids) depthMap.set(id, Math.min(depthOf(id, new Set()), 24));
    // 显式 jump/choice 边也参与列推进（最多 4 列），避免孤立/断链小节全挤在同一列。
    const explicit = [];
    for (const id of ids) {
      const ev = events.get(id);
      if (!ev) continue;
      for (const key of ['yes', 'no']) {
        const ch = parseChoice(ev[key]);
        if (ch.target && visible.has(ch.target) && ch.target !== id) explicit.push([id, ch.target]);
      }
      for (const t of jumpTargets(ev.jump)) {
        if (visible.has(t) && t !== id) explicit.push([id, t]);
      }
    }
    for (let pass = 0; pass < 2; pass++) {
      let changed = false;
      for (const edge of explicit) {
        const a = depthMap.get(edge[0]);
        const b = depthMap.get(edge[1]);
        if (a === undefined || b === undefined) continue;
        if (b <= a && a < maxDepth) {
          depthMap.set(edge[1], a + 1);
          changed = true;
        }
      }
      if (!changed) break;
    }
    const groups = new Map();
    for (const id of ids.sort((a, b) => Number(a) - Number(b) || a.localeCompare(b))) {
      const d = Math.min(depthMap.get(id) || 0, maxDepth);
      if (!groups.has(d)) groups.set(d, []);
      groups.get(d).push(id);
    }
    const out = new Map();
    const rowsPerColumn = 5;
    let cursorX = 72;
    const depths = Array.from(groups.keys()).sort((a, b) => a - b);
    for (const depth of depths) {
      const list = groups.get(depth);
      const cols = Math.max(1, Math.ceil(list.length / rowsPerColumn));
      list.forEach((id, i) => {
        const col = Math.floor(i / rowsPerColumn);
        const row = i % rowsPerColumn;
        out.set(id, { x: cursorX + col * 308, y: 64 + row * 144 });
      });
      cursorX += cols * 308 + 24;
    }
    return out;
  }

  /* ------------------------------------------------------- AI 助手（本地语义解析） */

  const SEARCH_FLAGS = [
    ['ending', /结局|\bending\b/i, '结局'],
    ['ending_win', /胜利|\bwin\b/i, '胜利'],
    ['choice', /选项|分支|\bchoice\b/i, '有选项'],
    ['jump', /跳转|\bjump\b/i, '有跳转'],
    ['root', /根事件|\broot\b/i, '根事件'],
    ['auto', /自动连播|自动|ismain\s*[:=]?\s*2/i, '自动连播'],
    ['consume', /消耗|ismain\s*[:=]?\s*1/i, '消耗事件'],
    ['issues', /有问题|错误|异常|\bissue\b/i, '有问题'],
    ['any_effect', /属性变化|有变化|改变属性/, '有属性变化'],
    ['empty_content', /空正文|空内容/, '空正文'],
  ];

  function escapeReg(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function attrMatchers(options) {
    const defs = (options && Array.isArray(options.attrDefs) && options.attrDefs.length)
      ? options.attrDefs
      : LEGACY_ATTR_KEYS.map((k) => ({ key: k, label: ATTR_LABELS[k] }));
    return defs.map((d) => ({
      key: String(d.key),
      labels: Array.from(new Set([
        String(d.label || ''), String(d.key), ATTR_LABELS[String(d.key)] || '',
      ].filter(Boolean))),
    }));
  }

  function resourceMatchers(options) {
    const defs = options && Array.isArray(options.resourceDefs) ? options.resourceDefs : [];
    return defs.map((d) => ({
      key: String(d.key),
      labels: Array.from(new Set([String(d.label || ''), String(d.key)].filter(Boolean))),
    }));
  }

  function extractEffects(text, matchers, outList) {
    let rest = text;
    let changed = true;
    while (changed) {
      changed = false;
      for (const m of matchers) {
        const labelAlt = m.labels.map(escapeReg).join('|');
        const re = new RegExp('(' + labelAlt + ')\\s*(?:([+＋\\-]|加|增加|减|减少|降低)\\s*)?(\\d+)\\s*(?:点)?');
        const hit = re.exec(rest);
        if (!hit) continue;
        const op = hit[2] || '+';
        const num = parseInt(hit[3], 10);
        const value = (op === '-' || op === '减' || op === '减少' || op === '降低') ? -num : num;
        outList.push({ key: m.key, value });
        rest = rest.slice(0, hit.index) + ' ' + rest.slice(hit.index + hit[0].length);
        changed = true;
        break;
      }
    }
    return rest;
  }

  function extractGates(text, matchers, outList) {
    let rest = text;
    const all = matchers.slice();
    for (const m of all) {
      const labelAlt = m.labels.map(escapeReg).join('|');
      const re = new RegExp('(?:需要|要求|门槛)\\s*(?:属性\\s*)?(' + labelAlt + ')\\s*(>=|≥|>|<=|≤|<)\\s*(-?\\d+)');
      const hit = re.exec(rest);
      if (!hit) continue;
      const op = hit[2];
      const n = parseInt(hit[3], 10);
      const gate = m.key;
      const item = { key: gate, min: undefined, max: undefined };
      if (op === '>=' || op === '≥') item.min = n;
      else if (op === '>') item.min = n + 1;
      else if (op === '<') item.max = n;
      else item.max = n + 1; // <= / ≤ -> exclusive upper bound
      outList.push(item);
      rest = rest.slice(0, hit.index) + ' ' + rest.slice(hit.index + hit[0].length);
    }
    return rest;
  }

  function cleanupQueryText(text) {
    let s = String(text || '')
      .replace(/[，。,.!?！？:：;；、"'“”‘’()（）\[\]【】]/g, ' ')
      .replace(/(?:请|帮我|帮忙|查找|搜索|检索|找出|寻找|显示|列出|给我|一下|那些|哪些|所有|事件|一条|一个|并且|而且|同时|然后|以及|包含|有关|关于|写着|提到|正文|内容|标题|带有|找|的|和|与|且|或者|世界|里面|其中)/g, ' ')
      .replace(/(?:^|\s)(?:找|有|在)(?=\s|$)/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return s;
  }

  /** 自然语言检索解析（纯本地、无外部 AI）：id/年龄/作者/权重/属性/资源/标志/关键词。 */
  function parseAiSearch(text, options) {
    const raw = String(text || '').trim();
    const parsed = { id: '', year: null, author: '', weight: null, keywords: [], flags: [], effects: [], resources: [], gates: [], resourceGates: [] };
    if (!raw) return { ok: false, error: '请输入检索描述', raw: '', parsed, explanation: '' };
    let rest = raw;
    let m;
    // id：显式 id / #123456 / 6 位以上数字
    m = /(?:事件\s*)?(?:id|ID|编号|#)\s*[:：#]?\s*(\d{3,})/.exec(rest) || /\b(\d{6,})\b/.exec(rest);
    if (m) { parsed.id = m[1]; rest = rest.replace(m[0], ' '); }
    // 年龄：第 N 年 / N 岁 / 年龄 N / years=N
    m = /第\s*(\d+)\s*年/.exec(rest) || /(\d+)\s*岁/.exec(rest) || /(?:年龄|年份|years?)\s*[:：=]?\s*(\d+)/i.exec(rest);
    if (m) { parsed.year = parseInt(m[1], 10); rest = rest.replace(m[0], ' '); }
    // 作者
    m = /作者\s*[:：]?\s*([A-Za-z0-9_\u4e00-\u9fa5-]+)/.exec(rest);
    if (m) { parsed.author = m[1]; rest = rest.replace(m[0], ' '); }
    // 权重
    m = /权重\s*[:：=]?\s*(\d+)/.exec(rest);
    if (m) { parsed.weight = parseInt(m[1], 10); rest = rest.replace(m[0], ' '); }
    // 标志
    for (const item of SEARCH_FLAGS) {
      if (item[1].test(rest)) {
        parsed.flags.push(item[0]);
        rest = rest.replace(item[1], ' ');
      }
    }
    // 属性/资源效果与门槛
    const attrs = attrMatchers(options);
    const resources = resourceMatchers(options);
    rest = extractGates(rest, attrs, parsed.gates);
    rest = extractGates(rest, resources, parsed.resourceGates);
    rest = extractEffects(rest, attrs, parsed.effects);
    rest = extractEffects(rest, resources, parsed.resources);
    // 剩余关键词
    const clean = cleanupQueryText(rest);
    parsed.keywords = clean ? clean.split(/\s+/).filter(Boolean) : [];
    const explain = [];
    if (parsed.id) explain.push('id 含 ' + parsed.id);
    if (parsed.year !== null) explain.push('年龄 = ' + parsed.year);
    if (parsed.author) explain.push('作者含 ' + parsed.author);
    if (parsed.weight !== null) explain.push('权重 = ' + parsed.weight);
    const attrLabel = {};
    attrs.forEach((a) => { attrLabel[a.key] = a.labels[0]; });
    const resLabel = {};
    resources.forEach((r) => { resLabel[r.key] = r.labels[0]; });
    for (const e of parsed.effects) explain.push((attrLabel[e.key] || e.key) + (e.value >= 0 ? '+' : '') + e.value);
    for (const e of parsed.resources) explain.push('资源 ' + (resLabel[e.key] || e.key) + (e.value >= 0 ? '+' : '') + e.value);
    for (const g of parsed.gates) explain.push((attrLabel[g.key] || g.key) + (g.min !== undefined ? '≥' + g.min : '≤' + (g.max - 1)));
    for (const flag of parsed.flags) {
      const item = SEARCH_FLAGS.find((f) => f[0] === flag);
      explain.push(item ? item[2] : flag);
    }
    if (parsed.keywords.length) explain.push('正文/作者含 “' + parsed.keywords.join(' ') + '”');
    const explanation = explain.length ? '理解为：' + explain.join(' · ') : '未识别到明确条件';
    return { ok: true, raw, parsed, explanation };
  }

  /** 按解析后的条件筛选事件并返回匹配列表。 */
  function aiSearchEvents(eventsInput, text, options) {
    const events = mapOf(eventsInput);
    const opts = options || {};
    const res = parseAiSearch(text, opts);
    if (!res.ok) return { ok: false, error: res.error, items: [], total: 0, parsed: res.parsed, explanation: res.explanation };
    const p = res.parsed;
    const flags = new Set(p.flags);
    const issueIds = flags.has('issues') ? (opts.issueIds || null) : null;
    const attrKeys = (opts.attrDefs && opts.attrDefs.length ? opts.attrDefs.map((d) => d.key) : LEGACY_ATTR_KEYS);
    const items = [];
    for (const pair of events) {
      const id = String(pair[0]);
      const ev = pair[1];
      let ok = true;
      if (p.id && id.indexOf(p.id) < 0) ok = false;
      if (ok && p.year !== null && String(ev.years).trim() !== String(p.year)) ok = false;
      if (ok && p.author && String(ev.author || '').toLowerCase().indexOf(p.author.toLowerCase()) < 0) ok = false;
      if (ok && p.weight !== null && parseInt(ev.weight, 10) !== p.weight) ok = false;
      if (ok && flags.has('ending') && String(ev.type) !== '1' && String(ev.type) !== '2') ok = false;
      if (ok && flags.has('ending_win') && String(ev.type) !== '2') ok = false;
      if (ok && flags.has('choice') && !String(ev.yes || '').trim() && !String(ev.no || '').trim()) ok = false;
      if (ok && flags.has('jump') && !jumpTargets(ev.jump).length) ok = false;
      if (ok && flags.has('root') && String(ev.pid) !== id) ok = false;
      if (ok && flags.has('auto') && String(ev.ismain) !== '2') ok = false;
      if (ok && flags.has('consume') && String(ev.ismain) !== '1') ok = false;
      if (ok && flags.has('empty_content') && String(ev.content || '').trim() !== '') ok = false;
      if (ok && flags.has('any_effect')) {
        let any = false;
        for (const k of attrKeys) if (parseInt(ev[k], 10)) { any = true; break; }
        if (!any && isPlainObject(ev.effects) && Object.keys(ev.effects).length) any = true;
        if (!any) ok = false;
      }
      if (ok && flags.has('issues')) {
        if (issueIds) { if (!issueIds.has(id)) ok = false; }
        else {
          const found = lintEvents(events, opts).some((iss) => iss.eventId === id && iss.severity !== 'info');
          if (!found) ok = false;
        }
      }
      if (ok) {
        for (const e of p.effects) {
          let v = NaN;
          if (LEGACY_ATTR_KEYS.indexOf(e.key) >= 0) v = parseInt(ev[e.key], 10);
          if ((!Number.isFinite(v)) && isPlainObject(ev.effects) && ev.effects[e.key] !== undefined) v = parseInt(ev.effects[e.key], 10);
          if (!Number.isFinite(v) || v !== e.value) { ok = false; break; }
        }
      }
      if (ok) {
        for (const e of p.resources) {
          const v = isPlainObject(ev.resourceEffects) && ev.resourceEffects[e.key] !== undefined
            ? parseInt(ev.resourceEffects[e.key], 10) : 0;
          if (!Number.isFinite(v) || v !== e.value) { ok = false; break; }
        }
      }
      if (ok) {
        for (const g of p.gates) {
          const v = parseInt(ev[g.key], 10);
          const val = Number.isFinite(v) ? v : (isPlainObject(ev.effects) && ev.effects[g.key] !== undefined ? parseInt(ev.effects[g.key], 10) : 0);
          if (g.min !== undefined && !(val >= g.min)) { ok = false; break; }
          if (g.max !== undefined && !(val < g.max)) { ok = false; break; }
        }
      }
      if (ok && p.keywords.length) {
        const hay = (id + ' ' + (ev.content || '') + ' ' + (ev.author || '')).toLowerCase();
        for (const term of p.keywords) {
          if (hay.indexOf(term.toLowerCase()) < 0) { ok = false; break; }
        }
      }
      if (ok) {
        let score = 1;
        if (p.id) score += id === p.id ? 100 : 20;
        if (p.keywords.length) score += p.keywords.length * 5;
        if (p.year !== null) score += 3;
        items.push({ id, score });
      }
    }
    items.sort((a, b) => b.score - a.score || numId(a.id) - numId(b.id));
    const limit = opts.limit || 50;
    return {
      ok: true, raw: res.raw, parsed: p, explanation: res.explanation,
      total: items.length, items: items.slice(0, limit),
    };
  }

  /** 自然语言生成事件草稿（不写库，由界面预览确认后添加）。 */
  function planAiEvent(text, options) {
    const opts = options || {};
    const raw = String(text || '').trim();
    if (!raw) return { ok: false, error: '请输入想添加的事件描述', warnings: [], summary: [], event: null };
    const warnings = [];
    let rest = raw;
    const events = opts.events instanceof Map ? opts.events : mapOf(opts.events || {});
    const rootRequested = /根事件|新根/.test(rest);
    let parentId = '';
    let m;
    m = /(?:父事件|parent|pid)\s*[:：=#]?\s*(\d+)/i.exec(rest);
    if (m) parentId = m[1];
    if (!parentId) {
      m = /在\s*#?(\d{3,})\s*(?:下|下面|下新增|之下)/.exec(rest);
      if (m) parentId = m[1];
    }
    if (m) rest = rest.replace(m[0], ' ');
    if (rootRequested) rest = rest.replace(/根事件|新根/g, ' ');
    if (!parentId && opts.parentId) parentId = String(opts.parentId);
    if (!parentId && opts.selectedId) parentId = String(opts.selectedId);
    if (!rootRequested) {
      if (!parentId) return { ok: false, error: '请先选中一个父事件，或在描述里写“在 #事件id 下新增”', warnings, summary: [], event: null };
      if (events.size && !events.has(parentId)) {
        return { ok: false, error: '父事件不存在：#' + parentId, warnings, summary: [], event: null };
      }
    }
    const parent = (!rootRequested && events.get(parentId)) || null;
    let year = null;
    m = /第\s*(\d+)\s*年/.exec(rest) || /(\d+)\s*岁/.exec(rest) || /(?:年龄|年份|years?)\s*[:：=]?\s*(\d+)/i.exec(rest);
    if (m) { year = parseInt(m[1], 10); rest = rest.replace(m[0], ' '); }
    if (year === null) year = parent ? ((String(parent.pid) === String(parent.id) ? 0 : parseInt(parent.years, 10) || 0) + 1) : 1;
    let type = '0';
    if (/胜利/.test(rest)) type = '2';
    else if (/结局|结束|终局/.test(rest)) type = '1';
    rest = rest.replace(/胜利|结局|结束|终局/g, ' ');
    let ismain = '0';
    if (/自动连播|自动/.test(rest)) { ismain = '2'; rest = rest.replace(/自动连播|自动/g, ' '); }
    else if (/消耗|一次性/.test(rest)) { ismain = '1'; rest = rest.replace(/消耗|一次性/g, ' '); }
    let weight = 100;
    m = /权重\s*[:：=]?\s*(\d+)/.exec(rest);
    if (m) { weight = parseInt(m[1], 10); rest = rest.replace(m[0], ' '); }
    // 选项：提取 yes/no 或 选项：a-id / b-id
    const event = {
      pid: rootRequested ? '' : parentId,
      content: '', weight: String(weight), years: String(year), type, ismain, jump: '',
    };
    function parseChoiceSegment(seg) {
      const t = String(seg || '').trim();
      if (!t) return null;
      let mm = /^(.*?)\s*(?:->|→|>|-)\s*(\d+)\s*$/.exec(t) || /^(.*?)\s+(\d+)\s*$/.exec(t);
      if (!mm) return { text: t, target: '' };
      return { text: mm[1].trim(), target: mm[2].trim() };
    }
    m = /(?:^|[\s，。;；])yes\s*[:：]\s*([^；;\n]+)/i.exec(rest);
    const noM = /(?:^|[\s，。;；])no\s*[:：]\s*([^；;\n]+)/i.exec(rest);
    if (m) {
      const c = parseChoiceSegment(m[1]);
      if (c && c.text) event.yes = formatChoice(c.text, c.target);
      rest = rest.replace(m[0], ' ');
    }
    if (noM) {
      const c = parseChoiceSegment(noM[1]);
      if (c && c.text) event.no = formatChoice(c.text, c.target);
      rest = rest.replace(noM[0], ' ');
    }
    m = /选项\s*[:：]\s*([^\n]+)/.exec(rest);
    if (m) {
      const rawOpts = m[1].trim().replace(/[。.]\s*$/, '');
      const segs = rawOpts.split(/\s*(?:\/|；|;|\|)\s*/).filter(Boolean);
      if (!event.yes && segs[0]) {
        const c = parseChoiceSegment(segs[0]);
        if (c && c.text) event.yes = formatChoice(c.text, c.target);
      }
      if (!event.no && segs[1]) {
        const c = parseChoiceSegment(segs[1]);
        if (c && c.text) event.no = formatChoice(c.text, c.target);
      }
      if (segs.length > 2) warnings.push('选项超过 2 个，仅取前两个（Yes/No）');
      rest = rest.replace(m[0], ' ');
    }
    m = /跳转\s*[:：]?\s*([0-9,，\s]+)/.exec(rest);
    if (m) { event.jump = jumpTargets(m[1].replace(/，/g, ',')).join(','); rest = rest.replace(m[0], ' '); }
    // 属性/资源 effects & gates
    const attrs = attrMatchers(opts);
    const resources = resourceMatchers(opts);
    const legacyMap = {};
    attrs.forEach((a) => { legacyMap[a.key] = a; });
    const resMap = {};
    resources.forEach((r) => { resMap[r.key] = r; });
    const gateList = [];
    rest = extractGates(rest, attrs, gateList);
    const resGateList = [];
    rest = extractGates(rest, resources, resGateList);
    const fxList = [];
    rest = extractEffects(rest, attrs, fxList);
    const resFxList = [];
    rest = extractEffects(rest, resources, resFxList);
    for (const fx of fxList) {
      if (LEGACY_ATTR_KEYS.indexOf(fx.key) >= 0) event[fx.key] = String(fx.value);
      else {
        if (!event.effects) event.effects = {};
        event.effects[fx.key] = fx.value;
      }
    }
    for (const fx of resFxList) {
      if (!event.resourceEffects) event.resourceEffects = {};
      event.resourceEffects[fx.key] = fx.value;
    }
    for (const g of gateList) {
      if (LEGACY_ATTR_KEYS.indexOf(g.key) >= 0) {
        if (g.min !== undefined) event['is' + g.key] = String(g.min);
        if (g.max !== undefined) event['less' + g.key] = String(g.max);
      } else {
        if (!event.gates) event.gates = {};
        event.gates[g.key] = {};
        if (g.min !== undefined) event.gates[g.key].min = g.min;
        if (g.max !== undefined) event.gates[g.key].max = g.max;
      }
    }
    for (const g of resGateList) {
      if (!event.resourceGates) event.resourceGates = {};
      event.resourceGates[g.key] = {};
      if (g.min !== undefined) event.resourceGates[g.key].min = g.min;
      if (g.max !== undefined) event.resourceGates[g.key].max = g.max;
    }
    // 正文：显式标记优先；否则用剩余文字清理
    let content = '';
    const marker = /(?:正文|内容|说明|描述|剧情)\s*[:：]\s*([\s\S]+)$/.exec(rest);
    if (marker) {
      content = marker[1].trim();
    } else {
      content = rest
        .replace(/(?:请|帮我|帮忙|新增|添加|创建|生成|写|加|一个|一条|事件|在|下|下面|父事件|于)/g, ' ')
        .replace(/[，。,.!?！？:：;；、]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    }
    content = content.replace(/^["“”'‘’]|["“”'‘’]$/g, '').replace(/[，,。.；;：:\s]+$/g, '').trim();
    if (!content) {
      content = 'AI 新事件';
      warnings.push('未识别到正文，已填入默认正文“AI 新事件”');
    }
    event.content = content;
    // 校验选项目标是否存在（只警告，不阻止；事件仍可在编辑器里改）
    if (events.size) {
      for (const key of ['yes', 'no']) {
        const ch = parseChoice(event[key]);
        if (ch.target && !events.has(ch.target)) warnings.push(key + ' 选项目标 #' + ch.target + ' 目前不存在（新增后检查面板会标出）');
      }
    }
    const summary = [];
    summary.push(rootRequested ? '根事件' : '父事件 #' + parentId);
    summary.push('年龄 ' + year);
    summary.push('权重 ' + weight);
    if (type === '1') summary.push('结局');
    if (type === '2') summary.push('胜利结局');
    if (ismain === '1') summary.push('消耗');
    if (ismain === '2') summary.push('自动连播');
    for (const fx of fxList) summary.push((attrs.find((a) => a.key === fx.key) || { labels: [fx.key] }).labels[0] + (fx.value >= 0 ? '+' : '') + fx.value);
    for (const fx of resFxList) summary.push('资源 ' + (resources.find((r) => r.key === fx.key) || { labels: [fx.key] }).labels[0] + (fx.value >= 0 ? '+' : '') + fx.value);
    for (const g of gateList) summary.push((attrs.find((a) => a.key === g.key) || { labels: [g.key] }).labels[0] + (g.min !== undefined ? '≥' + g.min : '≤' + (g.max - 1)));
    if (event.yes) summary.push('Yes：' + event.yes);
    if (event.no) summary.push('No：' + event.no);
    if (event.jump) summary.push('Jump：' + event.jump);
    return { ok: true, event, root: rootRequested, parentId, warnings, summary, raw };
  }

  function buildPreviewPayload(basePayload, eventsInput) {
    const events = mapOf(eventsInput);
    const compact = {};
    const roots = [];
    for (const pair of events) {
      compact[String(pair[0])] = eventToRow(pair[1]);
      if (str(pair[1].pid) === String(pair[0])) roots.push(String(pair[0]));
    }
    return Object.assign({}, basePayload || {}, { events: compact, roots });
  }

  function overlaySummary(overlay) {
    const o = overlay || {};
    return {
      add: Array.isArray(o.add) ? o.add.length : 0,
      patch: Array.isArray(o.patch) ? o.patch.length : 0,
      remove: Array.isArray(o.remove) ? o.remove.length : 0,
    };
  }

  window.DesignerCore = {
    FIELDS, LEGACY_ATTR_KEYS, ATTR_LABELS, EXTRA_FIELDS,
    OVERLAY_FORMAT, OVERLAY_VERSION, DEFAULT_LESS,
    rowToEvent, canonicalEvent, eventToRow, cleanEventForExport,
    buildOverlay, applyOverlay, parseChoice, formatChoice, jumpTargets,
    nextEventId, eventLabel, attrKeysOf, resourceDefsOf, lintEvents,
    effectiveAges, autoLayout, buildPreviewPayload, overlaySummary,
    parseAiSearch, aiSearchEvents, planAiEvent,
  };
})();
