/**
 * ADR-0115 E4：插件声明式事件包（EventPack，add-only）+ 校验 + 运行期注入。
 *
 * 安全边界：
 *   - 插件只能提交声明式 JSON（isekai-eventpack v1），不能注入钩子/脚本；
 *   - 只允许向已有世界追加事件（`add`），不允许 patch/remove 基础事件；
 *   - 新事件 id 必须在插件保留段 [900000000, 999999999]，pid 必须指向
 *     基础世界已有事件或本包内另一条新增事件（不能自造根事件）；
 *   - 不得与基础事件或其他启用插件的 id 冲突；同一插件再次 set 覆盖自己的包；
 *   - 只在下次选择世界/续玩构建 World 时合并（不修改原始 payload 对象）；
 *     禁用/卸载插件或 host.stop 时清除；存档结构不变。
 * 经典脚本 + IIFE，挂到 window.PluginEventPack。
 */
(() => {
  const FORMAT = 'isekai-eventpack';
  const VERSION = 1;
  const RESERVED_MIN = 900000000;
  const RESERVED_MAX = 999999999;
  const MAX_EVENTS = 100;
  const MAX_PACK_BYTES = 256 * 1024;
  const MAX_CONTENT_CHARS = 4000;
  const INT32_MAX = 2147483647;
  const INT32_MIN = -2147483648;
  const WORLD_ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
  const ATTR_KEY_RE = /^[a-z][a-z0-9_]{0,31}$/;
  const INT_RE = /^-?(0|[1-9][0-9]*)$/;
  const POS_INT_RE = /^[1-9][0-9]*$/;

  // 与 tools/build_web_data.py 的 FIELDS / EXTRA_EVENT_FIELDS 保持一致（0..44 + 45..48）
  const FIELDS = [
    'pid', 'content', 'weight', 'years', 'jump', 'yes', 'no', 'type', 'ismain',
    'site', 'issite', 'isprofession', 'profession', 'talent_id', 'istalent_id',
    'deltalent', 'branchyears',
    'str', 'wit', 'mag', 'fam', 'phy', 'lick', 'agi', 'charm',
    'lessstr', 'lesswit', 'lessmag', 'lessfam', 'lessphy', 'lesslick', 'lessagi', 'lesscharm',
    'isstr', 'iswit', 'ismag', 'isfam', 'isphy', 'islick', 'isagi', 'ischarm',
    'number', 'author', 'like', 'dislike',
  ];
  const LESS_FIELDS = new Set(['lessstr', 'lesswit', 'lessmag', 'lessfam', 'lessphy', 'lesslick', 'lessagi', 'lesscharm']);
  const IS_FIELDS = new Set(['isstr', 'iswit', 'ismag', 'isfam', 'isphy', 'islick', 'isagi', 'ischarm']);
  const LEGACY_FIELDS = ['picture', 'islike', 'isdislike', 'tag', 'create_time', 'update_time'];
  const EXTRA_FIELDS = ['effects', 'resourceEffects', 'gates', 'resourceGates'];
  const EVENT_FIELDS = new Set(FIELDS.concat(LEGACY_FIELDS, EXTRA_FIELDS, ['id']));
  const DEFAULT_ATTR_KEYS = ['str', 'wit', 'mag', 'fam', 'phy', 'lick', 'agi', 'charm'];

  const active = new Map(); // pluginId -> normalized pack

  function err(code, message, details) {
    const e = new Error(message || code);
    e.code = code;
    if (details) e.details = details;
    return e;
  }

  function isPlainObject(v) {
    return !!v && typeof v === 'object' && !Array.isArray(v);
  }

  function isIntValue(v) {
    if (typeof v === 'number') return Number.isInteger(v) && v >= INT32_MIN && v <= INT32_MAX;
    if (typeof v === 'string') {
      const s = v.trim();
      if (!INT_RE.test(s)) return false;
      const n = parseInt(s, 10);
      return Number.isFinite(n) && n >= INT32_MIN && n <= INT32_MAX;
    }
    return false;
  }

  function positiveIntString(v) {
    if (typeof v === 'number') {
      if (!Number.isInteger(v) || v < 1 || v > INT32_MAX) return null;
      return String(v);
    }
    if (typeof v === 'string') {
      const s = v.trim();
      if (!POS_INT_RE.test(s)) return null;
      const n = parseInt(s, 10);
      if (!Number.isFinite(n) || n > INT32_MAX) return null;
      return s;
    }
    return null;
  }

  function pushError(errors, path, message, conflict) {
    const item = { path, message };
    if (conflict) item.conflict = true;
    errors.push(item);
  }

  function validateIntMap(value, path, errors) {
    if (!isPlainObject(value)) {
      pushError(errors, path, 'must be an object of key -> int');
      return;
    }
    for (const key of Object.keys(value)) {
      if (!ATTR_KEY_RE.test(key)) pushError(errors, path + '/' + key, 'invalid key');
      if (!isIntValue(value[key])) pushError(errors, path + '/' + key, 'must be an int32');
    }
  }

  function validateGateMap(value, path, errors) {
    if (!isPlainObject(value)) {
      pushError(errors, path, 'must be an object of key -> {min?, max?}');
      return;
    }
    for (const key of Object.keys(value)) {
      const gate = value[key];
      if (!ATTR_KEY_RE.test(key)) pushError(errors, path + '/' + key, 'invalid key');
      if (!isPlainObject(gate)) {
        pushError(errors, path + '/' + key, 'must be an object with min/max');
        continue;
      }
      for (const gk of Object.keys(gate)) {
        if (gk !== 'min' && gk !== 'max') pushError(errors, path + '/' + key + '/' + gk, 'unknown field');
        else if (gate[gk] !== null && gate[gk] !== undefined && !isIntValue(gate[gk])) {
          pushError(errors, path + '/' + key + '/' + gk, 'must be an int32');
        }
      }
      if (!Object.prototype.hasOwnProperty.call(gate, 'min') && !Object.prototype.hasOwnProperty.call(gate, 'max')) {
        pushError(errors, path + '/' + key, 'needs min or max');
      }
      const hasMin = gate.min !== null && gate.min !== undefined && isIntValue(gate.min);
      const hasMax = gate.max !== null && gate.max !== undefined && isIntValue(gate.max);
      if (hasMin && hasMax && parseInt(gate.min, 10) > parseInt(gate.max, 10)) {
        pushError(errors, path + '/' + key, 'min must be <= max');
      }
    }
  }

  function validateEventShape(rec, path, errors) {
    if (!isPlainObject(rec)) {
      pushError(errors, path, 'event must be an object');
      return null;
    }
    for (const field of Object.keys(rec)) {
      if (!EVENT_FIELDS.has(field)) pushError(errors, path + '/' + field, 'unknown event field');
    }
    const id = positiveIntString(rec.id);
    if (!id) pushError(errors, path + '/id', 'id must be a positive int32');
    else if (parseInt(id, 10) < RESERVED_MIN || parseInt(id, 10) > RESERVED_MAX) {
      pushError(errors, path + '/id', 'plugin event id must be in reserved range ' + RESERVED_MIN + '..' + RESERVED_MAX);
    }
    const pid = positiveIntString(rec.pid);
    if (!pid) pushError(errors, path + '/pid', 'pid must be a positive int32');
    else if (parseInt(pid, 10) < RESERVED_MIN || parseInt(pid, 10) > RESERVED_MAX) {
      // pid may point at a base event (< reserved range) or a reserved plugin event
      // (validated against the world later); only reject > int32 already checked.
    }
    if (typeof rec.content !== 'string' || !rec.content.trim()) {
      pushError(errors, path + '/content', 'content must be a non-empty string');
    } else if (rec.content.length > MAX_CONTENT_CHARS) {
      pushError(errors, path + '/content', 'content is too long (max ' + MAX_CONTENT_CHARS + ' chars)');
    }
    for (const field of Object.keys(rec)) {
      if (field === 'id' || field === 'pid' || field === 'content') continue;
      if (EXTRA_FIELDS.includes(field)) continue;
      if (field === 'effects' || field === 'resourceEffects') continue;
      const v = rec[field];
      if (typeof v === 'string') {
        if (v.length > MAX_CONTENT_CHARS) pushError(errors, path + '/' + field, 'value is too long');
      } else if (typeof v === 'number') {
        if (!Number.isFinite(v)) pushError(errors, path + '/' + field, 'number must be finite');
      } else {
        pushError(errors, path + '/' + field, 'value must be a string or number');
      }
    }
    if (rec.effects !== undefined) validateIntMap(rec.effects, path + '/effects', errors);
    if (rec.resourceEffects !== undefined) validateIntMap(rec.resourceEffects, path + '/resourceEffects', errors);
    if (rec.gates !== undefined) validateGateMap(rec.gates, path + '/gates', errors);
    if (rec.resourceGates !== undefined) validateGateMap(rec.resourceGates, path + '/resourceGates', errors);
    return { id, pid };
  }

  /** 纯结构校验，不依赖世界上下文；返回 {ok, errors, pack: normalized} */
  function validateShape(pack) {
    const errors = [];
    if (!isPlainObject(pack)) {
      pushError(errors, '/', 'event pack must be an object');
      return { ok: false, errors, pack: pack };
    }
    for (const key of Object.keys(pack)) {
      if (key !== 'format' && key !== 'version' && key !== 'world' && key !== 'add') {
        pushError(errors, '/' + key, 'unknown field (plugin event packs are add-only: no patch/remove)');
      }
    }
    if (pack.format !== FORMAT) pushError(errors, '/format', 'format must be ' + FORMAT);
    if (pack.version === undefined ? false : String(pack.version) !== String(VERSION)) {
      pushError(errors, '/version', 'version must be ' + VERSION);
    }
    if (typeof pack.world !== 'string' || !WORLD_ID_RE.test(pack.world)) {
      pushError(errors, '/world', 'world must be a valid world id');
    }
    let compactBytes = 0;
    try { compactBytes = JSON.stringify(pack).length; } catch (e) { compactBytes = MAX_PACK_BYTES + 1; }
    if (compactBytes > MAX_PACK_BYTES) pushError(errors, '/', 'event pack exceeds ' + MAX_PACK_BYTES + ' bytes');
    if (!Array.isArray(pack.add) || !pack.add.length) {
      pushError(errors, '/add', 'add must be a non-empty array');
    } else if (pack.add.length > MAX_EVENTS) {
      pushError(errors, '/add', 'at most ' + MAX_EVENTS + ' events per plugin pack');
    }
    const normalizedEvents = [];
    if (Array.isArray(pack.add)) {
      const seen = new Set();
      pack.add.forEach((rec, i) => {
        const path = '/add/' + i;
        const ids = validateEventShape(rec, path, errors);
        if (!ids) return;
        if (seen.has(ids.id)) pushError(errors, path + '/id', 'duplicate event id in pack: ' + ids.id);
        seen.add(ids.id);
        if (ids.id === ids.pid) pushError(errors, path + '/pid', 'plugin event cannot be a root event (id == pid)');
        const copy = {};
        for (const key of Object.keys(rec)) copy[key] = rec[key];
        copy.id = ids.id;
        copy.pid = ids.pid;
        normalizedEvents.push(copy);
      });
    }
    if (errors.length) return { ok: false, errors, pack: pack };
    return {
      ok: true,
      errors: [],
      pack: { format: FORMAT, version: VERSION, world: pack.world, add: normalizedEvents },
    };
  }

  function attrKeysOf(basePayload) {
    if (basePayload && Array.isArray(basePayload.attributes) && basePayload.attributes.length) {
      return basePayload.attributes.map((a) => String(a && a.key));
    }
    // 引擎 World 在没有 payload.attributes 时使用 mechanics.attrs（E1/E3）。
    // 机制脚本是异步按世界加载的，未注册时 resolveMechanicsSpec 会抛错；
    // 此时退回旧八维，与未声明属性世界的默认行为一致。
    const spec = basePayload && basePayload.mechanics;
    const core = window.IsekaiCore;
    if (spec && core && typeof core.resolveMechanicsSpec === 'function') {
      try {
        const mech = core.resolveMechanicsSpec(spec);
        if (mech && Array.isArray(mech.attrs) && mech.attrs.length) {
          return mech.attrs.map((a) => String(a && a.key));
        }
      } catch (e) { /* mechanics script not loaded yet: fall back to legacy keys */ }
    }
    return DEFAULT_ATTR_KEYS.slice();
  }

  function resourceKeysOf(basePayload) {
    if (basePayload && Array.isArray(basePayload.resources)) {
      return basePayload.resources.map((r) => String(r && r.key));
    }
    return [];
  }

  /**
   * 对世界做语义校验：pid 引用、id 冲突、E2 effects/gates key 是否已声明。
   * otherPacks: [{ pluginId, pack }]（同一世界的其他启用插件包）。
   */
  function validateForWorld(pack, basePayload, otherPacks) {
    const errors = [];
    const baseEvents = basePayload && isPlainObject(basePayload.events) ? basePayload.events : {};
    const baseIds = new Set(Object.keys(baseEvents));
    const packIds = new Set((pack.add || []).map((e) => String(e.id)));
    const otherIds = new Map();
    for (const item of otherPacks || []) {
      if (!item || !item.pack || !Array.isArray(item.pack.add)) continue;
      for (const rec of item.pack.add) otherIds.set(String(rec.id), String(item.pluginId || ''));
    }
    const attrKeys = new Set(attrKeysOf(basePayload));
    const resKeys = new Set(resourceKeysOf(basePayload));
    (pack.add || []).forEach((rec, i) => {
      const path = '/add/' + i;
      const id = String(rec.id);
      const pid = String(rec.pid);
      if (baseIds.has(id)) pushError(errors, path + '/id', 'event id already exists in world: ' + id, true);
      else if (otherIds.has(id)) {
        pushError(errors, path + '/id', 'event id already used by plugin ' + otherIds.get(id) + ': ' + id, true);
      }
      if (!baseIds.has(pid) && !packIds.has(pid)) {
        pushError(errors, path + '/pid', 'pid must reference an existing world event or another event in this pack: ' + pid);
      }
      for (const field of ['effects', 'gates']) {
        const map = rec[field];
        if (!isPlainObject(map)) continue;
        for (const key of Object.keys(map)) {
          if (!attrKeys.has(key)) pushError(errors, path + '/' + field + '/' + key, 'undeclared attribute key');
        }
      }
      for (const field of ['resourceEffects', 'resourceGates']) {
        const map = rec[field];
        if (!isPlainObject(map)) continue;
        for (const key of Object.keys(map)) {
          if (!resKeys.has(key)) pushError(errors, path + '/' + field + '/' + key, 'undeclared resource key');
        }
      }
    });
    return { ok: errors.length === 0, errors };
  }

  function toRow(rec) {
    const row = [];
    for (const f of FIELDS) {
      const v = rec[f];
      if (f === 'content') row.push(v || '');
      else if (LESS_FIELDS.has(f)) row.push(v || '100000');
      else if (IS_FIELDS.has(f)) row.push(!v ? null : v);
      else row.push(v === null || v === undefined ? '' : String(v));
    }
    let hasExtra = false;
    for (const f of EXTRA_FIELDS) {
      if (Object.prototype.hasOwnProperty.call(rec, f)) { hasExtra = true; break; }
    }
    if (hasExtra) {
      for (const f of EXTRA_FIELDS) {
        const v = rec[f];
        if (v === null || v === undefined || (isPlainObject(v) && !Object.keys(v).length)) row.push('');
        else row.push(JSON.stringify(v));
      }
    }
    return row;
  }

  function resolveContent(options) {
    if (options && options.content) return options.content;
    return window.IsekaiContent || null;
  }

  function basePayloadFor(content, worldId) {
    if (!content) return null;
    if (typeof content.rawPayload === 'function') return content.rawPayload(worldId);
    if (typeof content.payload === 'function') return content.payload(worldId);
    if (typeof content.get === 'function') {
      const meta = content.get(worldId);
      if (meta && meta.payloadGlobal && window[meta.payloadGlobal]) return window[meta.payloadGlobal];
    }
    return null;
  }

  /** 插件注册/替换自己的事件包（需宿主在校验 manifest 权限后调用）。 */
  function setPluginPack(pluginId, pack, options) {
    const pid = String(pluginId || '');
    if (!pid) throw err('EVENTPACK_INVALID', 'plugin id is required');
    const shape = validateShape(pack);
    if (!shape.ok) {
      throw err('EVENTPACK_INVALID', 'invalid plugin event pack', { errors: shape.errors });
    }
    const content = resolveContent(options);
    if (!content || typeof content.get !== 'function') {
      throw err('EVENTPACK_UNAVAILABLE', 'content registry is unavailable');
    }
    const worldId = shape.pack.world;
    const meta = content.get(worldId);
    if (!meta) throw err('EVENTPACK_WORLD_NOT_FOUND', 'unknown world: ' + worldId);
    const base = basePayloadFor(content, worldId);
    if (!base || !base.events) throw err('EVENTPACK_WORLD_NOT_FOUND', 'world has no playable events: ' + worldId);
    const others = [];
    for (const [otherId, otherPack] of active) {
      if (otherId === pid) continue;
      if (otherPack.world !== worldId) continue;
      others.push({ pluginId: otherId, pack: otherPack });
    }
    const check = validateForWorld(shape.pack, base, others);
    if (!check.ok) {
      const conflict = check.errors.some((e) => e.conflict);
      throw err(conflict ? 'EVENTPACK_CONFLICT' : 'EVENTPACK_INVALID',
        conflict ? 'plugin event pack conflicts with existing events' : 'plugin event pack is invalid for world ' + worldId,
        { errors: check.errors });
    }
    active.set(pid, shape.pack);
    return { ok: true, pluginId: pid, world: worldId, events: shape.pack.add.length };
  }

  function clearPluginPack(pluginId) {
    return active.delete(String(pluginId || ''));
  }

  function getPluginPack(pluginId) {
    const pack = active.get(String(pluginId || ''));
    return pack ? JSON.parse(JSON.stringify(pack)) : null;
  }

  function listPluginPacks() {
    return Array.from(active.entries()).map(([pluginId, pack]) => ({
      pluginId, world: pack.world, events: pack.add.length,
    }));
  }

  /**
   * 把当前启用插件的有效事件包合并进世界 payload 的浅拷贝；不修改 base。
   * 没有生效插件包时返回原对象（保证无插件时与历史对象/性能一致）。
   */
  function injectPayload(worldId, basePayload) {
    if (!basePayload) return basePayload;
    const wid = String(worldId == null ? (basePayload.world || '') : worldId);
    const entries = [];
    for (const [pluginId, pack] of active) {
      if (pack.world === wid) entries.push({ pluginId, pack });
    }
    if (!entries.length) return basePayload;
    entries.sort((a, b) => a.pluginId.localeCompare(b.pluginId));
    const accepted = [];
    for (const entry of entries) {
      const check = validateForWorld(entry.pack, basePayload, accepted);
      if (!check.ok) {
        if (typeof console !== 'undefined' && console.warn) {
          console.warn('[event-pack] skipping invalid pack from plugin ' + entry.pluginId, check.errors);
        }
        continue;
      }
      accepted.push(entry);
    }
    if (!accepted.length) return basePayload;
    const events = Object.assign({}, basePayload.events);
    for (const entry of accepted) {
      for (const rec of entry.pack.add) events[String(rec.id)] = toRow(rec);
    }
    return Object.assign({}, basePayload, { events: events });
  }

  window.PluginEventPack = {
    FORMAT,
    VERSION,
    RESERVED_MIN,
    RESERVED_MAX,
    MAX_EVENTS,
    MAX_PACK_BYTES,
    validateShape,
    validateForWorld,
    setPluginPack,
    clearPluginPack,
    getPluginPack,
    listPluginPacks,
    injectPayload,
    // 测试/调试辅助
    _activeCount: () => active.size,
  };
})();
