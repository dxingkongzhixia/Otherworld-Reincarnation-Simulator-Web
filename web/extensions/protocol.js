/**
 * ADR-0125 M3: WRP v2 wire protocol validators / builders (pure classic-script IIFE).
 *
 * No DOM, storage or network. The host adapter uses these functions as its security
 * boundary for every message received from a sandboxed iframe; the official SDK and
 * fast protocol tests reuse the same constant tables from IsekaiRuntimeContract.
 * Validation is intentionally strict (additionalProperties:false mirroring
 * contracts/wrp-message.schema.json and contracts/world-runtime.schema.json).
 */
(() => {
  const contract = (typeof window !== 'undefined' && window.IsekaiRuntimeContract) ||
    (typeof globalThis !== 'undefined' && globalThis.IsekaiRuntimeContract) || null;
  if (!contract) throw new Error('runtime-contract.js must load before protocol.js');

  const ERROR_CODES = contract.errorCodes;
  const WRP_TYPES = contract.wrpTypes;
  const LIMITS = contract.limits;
  const API_VERSION = contract.apiVersion;
  // Mirrors world-entry.schema.json#/definitions/permission (runtime-contract.js does
  // not carry the permission enum; extension contract.js is not loaded in the sandbox).
  const PERMISSIONS = Object.freeze(['read:session', 'read:history', 'write:ui', 'storage', 'network',
    'content:events', 'content:worlds', 'world:runtime', 'ui:slots']);
  const SEMVER_RE = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
  const PLUGIN_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{1,127}$/;
  const WORLD_ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
  const PLUGIN_WORLD_ID_RE = /^px-[0-9a-f]{8}-[a-z0-9][a-z0-9_-]{0,51}$/;
  const ATTR_KEY_RE = /^[a-z][a-z0-9_]{0,31}$/;
  const SLOT_KEY_RE = /^[A-Za-z][A-Za-z0-9_]{0,31}$/;
  const NONCE_RE = /^[A-Za-z0-9_-]+$/;
  const REQUEST_ID_RE = /^[A-Za-z0-9._:-]+$/;
  const SURFACE_RE = /^(world|slot):[A-Za-z0-9._:-]+$/;
  // WRP types include camelCase segments (host.metaSummary / host.talentPool /
  // host.bondTalentIds); the M0 schema pattern accidentally rejected those. Fixed in M3.
  const TYPE_RE = /^[a-z][A-Za-z0-9]*(\.[a-z][A-Za-z0-9]*)+$/;
  const STORAGE_KEY_RE = /^[A-Za-z0-9._-]+$/;
  const RUNTIME_VERSION_RE = /^[A-Za-z0-9][A-Za-z0-9._:+-]{0,63}$/;
  const COMMAND_NAME_RE = /^[A-Za-z][A-Za-z0-9._:-]{0,63}$/;
  const HEADER_RE = /^[A-Za-z-]+$/;
  const HTTPS_URL_RE = /^https:\/\/[^\s]+$/;
  const ORIGIN_RE = /^https:\/\/[^/?#@\s]+$/;

  function isPlainObject(v) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
    const proto = Object.getPrototypeOf(v);
    // Realm-agnostic plain-object check: accepts cross-realm Object.prototype
    // (structured clone / VM tests) and rejects class instances, arrays, dates…
    return proto === null || Object.getPrototypeOf(proto) === null;
  }
  function isInt(v) { return typeof v === 'number' && Number.isInteger(v); }
  function isStr(v) { return typeof v === 'string'; }
  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function isJsonValue(v, depth) {
    if (depth > 64) return false;
    if (v === null || typeof v === 'string' || typeof v === 'boolean') return true;
    if (typeof v === 'number') return Number.isFinite(v);
    if (Array.isArray(v)) return v.every((x) => isJsonValue(x, depth + 1));
    if (isPlainObject(v)) return Object.keys(v).every((k) => isJsonValue(v[k], depth + 1));
    return false;
  }
  function utf8Length(text) {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(String(text)).length;
    return unescape(encodeURIComponent(String(text))).length;
  }
  function byteLengthOfJson(value) {
    try { return utf8Length(JSON.stringify(value)); } catch (e) { return Infinity; }
  }
  function runtimeError(code, message, retryable, details) {
    const e = new Error(message || code);
    e.code = ERROR_CODES.indexOf(code) >= 0 ? code : 'RUNTIME_PROTOCOL_ERROR';
    e.retryable = !!retryable;
    if (details && typeof details === 'object') e.details = details;
    return e;
  }
  function wireError(error) {
    const code = error && ERROR_CODES.indexOf(error.code) >= 0 ? error.code : 'RUNTIME_PROTOCOL_ERROR';
    let message = error && error.message ? String(error.message) : code;
    if (!message) message = code;
    if (message.length > 1000) message = message.slice(0, 1000);
    const out = { code, message, retryable: !!(error && error.retryable) };
    if (error && error.details && isPlainObject(error.details)) {
      try { if (byteLengthOfJson(error.details) <= 8192) out.details = JSON.parse(JSON.stringify(error.details)); } catch (e) { /* drop */ }
    }
    return out;
  }

  /* ---------------- field validators: return error string or null ---------------- */

  function checkKeys(obj, allowed, required, at) {
    if (!isPlainObject(obj)) return at + ' must be an object';
    for (const k of Object.keys(obj)) if (allowed.indexOf(k) < 0) return at + ': unknown field "' + k + '"';
    for (const k of required || []) if (!has(obj, k)) return at + ': missing required field "' + k + '"';
    return null;
  }
  function checkString(v, at, min, max, pattern) {
    if (!isStr(v)) return at + ' must be a string';
    if (v.length < min || v.length > max) return at + ' length out of range';
    if (pattern && !pattern.test(v)) return at + ' has invalid format';
    return null;
  }
  function checkOptionalString(obj, key, at, min, max, pattern) {
    if (!has(obj, key)) return null;
    return checkString(obj[key], at + '.' + key, min, max, pattern);
  }
  function checkBool(v, at) {
    return typeof v === 'boolean' ? null : at + ' must be a boolean';
  }
  function checkInt(v, at, min, max) {
    if (!isInt(v)) return at + ' must be an integer';
    if (min !== undefined && min !== null && v < min) return at + ' is below minimum';
    if (max !== undefined && max !== null && v > max) return at + ' is above maximum';
    return null;
  }
  function checkEnum(v, list, at) {
    return list.indexOf(v) >= 0 ? null : at + ' is not an allowed value';
  }
  function checkArray(v, at, min, max) {
    if (!Array.isArray(v)) return at + ' must be an array';
    if (v.length < min || v.length > max) return at + ' has invalid length';
    return null;
  }
  function checkUniqueStrings(arr, at, max, pattern) {
    const seen = new Set();
    for (let i = 0; i < arr.length; i++) {
      const e = checkString(arr[i], at + '[' + i + ']', 1, 256, pattern);
      if (e) return e;
      if (seen.has(arr[i])) return at + ' must contain unique items';
      seen.add(arr[i]);
    }
    return null;
  }

  function checkRuntimeError(err, at) {
    let e = checkKeys(err, ['code', 'message', 'retryable', 'details'], ['code', 'message', 'retryable'], at);
    if (e) return e;
    e = checkEnum(err.code, ERROR_CODES, at + '.code'); if (e) return e;
    e = checkString(err.message, at + '.message', 1, 1000); if (e) return e;
    e = checkBool(err.retryable, at + '.retryable'); if (e) return e;
    if (has(err, 'details') && !isPlainObject(err.details)) return at + '.details must be an object';
    return null;
  }
  function checkChoice(c, at) {
    let e = checkKeys(c, ['id', 'label', 'yes'], ['id', 'label'], at); if (e) return e;
    e = checkString(c.id, at + '.id', 1, 64); if (e) return e;
    e = checkString(c.label, at + '.label', 1, 400); if (e) return e;
    if (has(c, 'yes')) e = checkBool(c.yes, at + '.yes');
    return e || null;
  }
  function checkAttr(v, at, kind) {
    const allowed = kind === 'attr' ? ['key', 'label', 'value', 'initial', 'min', 'max', 'generic'] : ['key', 'label', 'value', 'initial', 'min', 'max'];
    const required = ['key', 'label', 'value'];
    let e = checkKeys(v, allowed, required, at); if (e) return e;
    e = checkString(v.key, at + '.key', 1, 32, ATTR_KEY_RE); if (e) return e;
    e = checkString(v.label, at + '.label', 0, 64); if (e) return e;
    if (!isInt(v.value)) return at + '.value must be an integer';
    if (has(v, 'initial') && !isInt(v.initial)) return at + '.initial must be an integer';
    if (has(v, 'min') && v.min !== null && !isInt(v.min)) return at + '.min must be an integer or null';
    if (has(v, 'max') && v.max !== null && !isInt(v.max)) return at + '.max must be an integer or null';
    if (has(v, 'generic') && typeof v.generic !== 'boolean') return at + '.generic must be a boolean';
    return null;
  }
  function checkHud(hud, at) {
    let e = checkKeys(hud, ['attrs', 'resources'], [], at); if (e) return e;
    for (const k of ['attrs', 'resources']) {
      if (!has(hud, k)) continue;
      e = checkArray(hud[k], at + '.' + k, 0, 64); if (e) return e;
      e = checkUniqueStrings(hud[k], at + '.' + k, 64, ATTR_KEY_RE); if (e) return e;
    }
    return null;
  }
  function checkLogEntry(item, at) {
    let e = checkKeys(item, ['seq', 'year', 'eventId', 'content', 'delta', 'current', 'choices'], ['content'], at); if (e) return e;
    if (has(item, 'seq')) { e = checkInt(item.seq, at + '.seq', 0, Number.MAX_SAFE_INTEGER); if (e) return e; }
    if (has(item, 'year') && !isInt(item.year)) return at + '.year must be an integer';
    if (has(item, 'eventId') && !isInt(item.eventId) && !(isStr(item.eventId) && item.eventId.length <= 64)) return at + '.eventId must be an id string or integer';
    e = checkString(item.content, at + '.content', 0, 20000); if (e) return e;
    e = checkOptionalString(item, 'delta', at, 0, 2000); if (e) return e;
    if (has(item, 'current')) { e = checkBool(item.current, at + '.current'); if (e) return e; }
    if (has(item, 'choices')) {
      e = checkArray(item.choices, at + '.choices', 0, LIMITS.maxChoices); if (e) return e;
      for (let i = 0; i < item.choices.length; i++) { e = checkChoice(item.choices[i], at + '.choices[' + i + ']'); if (e) return e; }
    }
    return null;
  }
  function checkSetupTalent(t, at) {
    let e = checkKeys(t, ['id', 'name', 'content', 'rarity'], ['id', 'name'], at); if (e) return e;
    e = checkInt(t.id, at + '.id', 0, Number.MAX_SAFE_INTEGER); if (e) return e;
    e = checkString(t.name, at + '.name', 0, 128); if (e) return e;
    e = checkOptionalString(t, 'content', at, 0, 1000); if (e) return e;
    if (has(t, 'rarity')) { e = checkInt(t.rarity, at + '.rarity', 0, 3); if (e) return e; }
    return null;
  }
  function checkSetupView(setup, at) {
    let e = checkKeys(setup, ['step', 'statusText', 'talents', 'attrs', 'custom'], ['step'], at); if (e) return e;
    e = checkEnum(setup.step, ['talents', 'attrs', 'custom'], at + '.step'); if (e) return e;
    e = checkOptionalString(setup, 'statusText', at, 0, 500); if (e) return e;
    if (has(setup, 'talents')) {
      const t = setup.talents;
      e = checkKeys(t, ['shown', 'chosenIds', 'canSubmit', 'canRefresh', 'canSelectAll'], ['shown', 'chosenIds', 'canSubmit'], at + '.talents'); if (e) return e;
      e = checkArray(t.shown, at + '.talents.shown', 0, 32); if (e) return e;
      for (let i = 0; i < t.shown.length; i++) { e = checkSetupTalent(t.shown[i], at + '.talents.shown[' + i + ']'); if (e) return e; }
      e = checkArray(t.chosenIds, at + '.talents.chosenIds', 0, 32); if (e) return e;
      for (let i = 0; i < t.chosenIds.length; i++) { e = checkInt(t.chosenIds[i], at + '.talents.chosenIds[' + i + ']', 0, Number.MAX_SAFE_INTEGER); if (e) return e; }
      for (const k of ['canSubmit', 'canRefresh', 'canSelectAll']) if (has(t, k)) { e = checkBool(t[k], at + '.talents.' + k); if (e) return e; }
    }
    if (has(setup, 'attrs')) {
      const a = setup.attrs;
      e = checkKeys(a, ['points', 'rows', 'chosenTalents', 'canRoll', 'canSubmit'], ['points', 'rows'], at + '.attrs'); if (e) return e;
      e = checkInt(a.points, at + '.attrs.points', 0, Number.MAX_SAFE_INTEGER); if (e) return e;
      e = checkArray(a.rows, at + '.attrs.rows', 0, 64); if (e) return e;
      for (let i = 0; i < a.rows.length; i++) {
        const r = a.rows[i]; const at2 = at + '.attrs.rows[' + i + ']';
        e = checkKeys(r, ['key', 'label', 'value', 'generic', 'minusDisabled', 'plusDisabled'], ['key', 'label', 'value'], at2); if (e) return e;
        e = checkString(r.key, at2 + '.key', 1, 32, SLOT_KEY_RE); if (e) return e;
        e = checkString(r.label, at2 + '.label', 0, 64); if (e) return e;
        if (!isInt(r.value)) return at2 + '.value must be an integer';
        for (const k of ['generic', 'minusDisabled', 'plusDisabled']) if (has(r, k)) { e = checkBool(r[k], at2 + '.' + k); if (e) return e; }
      }
      if (has(a, 'chosenTalents')) {
        e = checkArray(a.chosenTalents, at + '.attrs.chosenTalents', 0, 32); if (e) return e;
        for (let i = 0; i < a.chosenTalents.length; i++) { e = checkSetupTalent(a.chosenTalents[i], at + '.attrs.chosenTalents[' + i + ']'); if (e) return e; }
      }
      for (const k of ['canRoll', 'canSubmit']) if (has(a, k)) { e = checkBool(a[k], at + '.attrs.' + k); if (e) return e; }
    }
    if (has(setup, 'custom') && !isPlainObject(setup.custom)) return at + '.custom must be an object';
    return null;
  }
  function checkWorldRef(w, at) {
    let e = checkKeys(w, ['id', 'name'], ['id', 'name'], at); if (e) return e;
    e = checkString(w.id, at + '.id', 1, 64, WORLD_ID_RE); if (e) return e;
    return checkString(w.name, at + '.name', 0, 128);
  }
  function checkStateView(view, at) {
    at = at || 'view';
    let e = checkKeys(view, ['phase', 'world', 'year', 'eventsPlayed', 'finished', 'reason', 'attrs', 'resources', 'hud', 'log', 'controls', 'setup', 'uiMode', 'error'], ['phase', 'world', 'year', 'eventsPlayed', 'finished', 'reason', 'attrs', 'resources', 'log', 'controls', 'uiMode'], at);
    if (e) return e;
    e = checkEnum(view.phase, contract.phases, at + '.phase'); if (e) return e;
    e = checkWorldRef(view.world, at + '.world'); if (e) return e;
    e = checkInt(view.year, at + '.year', 0, Number.MAX_SAFE_INTEGER); if (e) return e;
    e = checkInt(view.eventsPlayed, at + '.eventsPlayed', 0, Number.MAX_SAFE_INTEGER); if (e) return e;
    if (typeof view.finished !== 'boolean') return at + '.finished must be a boolean';
    if (view.finished !== (view.phase === 'ended')) return at + '.finished must equal (phase === "ended")';
    e = checkString(view.reason, at + '.reason', 0, 500); if (e) return e;
    e = checkArray(view.attrs, at + '.attrs', 0, 64); if (e) return e;
    for (let i = 0; i < view.attrs.length; i++) { e = checkAttr(view.attrs[i], at + '.attrs[' + i + ']', 'attr'); if (e) return e; }
    e = checkArray(view.resources, at + '.resources', 0, 64); if (e) return e;
    for (let i = 0; i < view.resources.length; i++) { e = checkAttr(view.resources[i], at + '.resources[' + i + ']', 'resource'); if (e) return e; }
    if (has(view, 'hud')) { e = checkHud(view.hud, at + '.hud'); if (e) return e; }
    e = checkArray(view.log, at + '.log', 0, LIMITS.maxLogEntries); if (e) return e;
    let currentCount = 0;
    for (let i = 0; i < view.log.length; i++) {
      e = checkLogEntry(view.log[i], at + '.log[' + i + ']'); if (e) return e;
      if (view.log[i].current === true) currentCount++;
    }
    if (currentCount > 1) return at + '.log must contain at most one current entry';
    const c = view.controls;
    e = checkKeys(c, ['canProceed', 'choices', 'canGiveUp'], ['canProceed', 'choices', 'canGiveUp'], at + '.controls'); if (e) return e;
    e = checkBool(c.canProceed, at + '.controls.canProceed'); if (e) return e;
    e = checkArray(c.choices, at + '.controls.choices', 0, LIMITS.maxChoices); if (e) return e;
    for (let i = 0; i < c.choices.length; i++) { e = checkChoice(c.choices[i], at + '.controls.choices[' + i + ']'); if (e) return e; }
    e = checkBool(c.canGiveUp, at + '.controls.canGiveUp'); if (e) return e;
    if (has(view, 'setup')) { e = checkSetupView(view.setup, at + '.setup'); if (e) return e; }
    e = checkEnum(view.uiMode, contract.uiModes, at + '.uiMode'); if (e) return e;
    if (has(view, 'error')) {
      const err = view.error;
      e = checkKeys(err, ['code', 'message'], ['code', 'message'], at + '.error'); if (e) return e;
      e = checkEnum(err.code, ERROR_CODES, at + '.error.code'); if (e) return e;
      e = checkString(err.message, at + '.error.message', 0, 1000); if (e) return e;
    }
    return null;
  }
  function checkIntMap(obj, at, max) {
    if (!isPlainObject(obj)) return at + ' must be an object';
    const keys = Object.keys(obj);
    if (keys.length > max) return at + ' has too many keys';
    for (const k of keys) {
      if (!ATTR_KEY_RE.test(k)) return at + '.' + k + ' has an invalid key';
      if (!isInt(obj[k])) return at + '.' + k + ' must be an integer';
    }
    return null;
  }
  function checkFinishSummary(s, at) {
    at = at || 'summary';
    let e = checkKeys(s, ['worldId', 'label', 'year', 'eventsPlayed', 'reason', 'seed', 'attrs', 'resources', 'talents', 'lastContent', 'summaryText'], ['worldId', 'year', 'eventsPlayed', 'reason'], at);
    if (e) return e;
    e = checkString(s.worldId, at + '.worldId', 1, 64, WORLD_ID_RE); if (e) return e;
    e = checkOptionalString(s, 'label', at, 0, 200); if (e) return e;
    e = checkInt(s.year, at + '.year', 0, Number.MAX_SAFE_INTEGER); if (e) return e;
    e = checkInt(s.eventsPlayed, at + '.eventsPlayed', 0, Number.MAX_SAFE_INTEGER); if (e) return e;
    e = checkString(s.reason, at + '.reason', 0, 200); if (e) return e;
    if (has(s, 'seed') && !isInt(s.seed)) return at + '.seed must be an integer';
    if (has(s, 'attrs')) { e = checkIntMap(s.attrs, at + '.attrs', 64); if (e) return e; }
    if (has(s, 'resources')) { e = checkIntMap(s.resources, at + '.resources', 64); if (e) return e; }
    if (has(s, 'talents')) {
      e = checkArray(s.talents, at + '.talents', 0, 32); if (e) return e;
      for (let i = 0; i < s.talents.length; i++) { e = checkString(s.talents[i], at + '.talents[' + i + ']', 0, 128); if (e) return e; }
    }
    e = checkOptionalString(s, 'lastContent', at, 0, 20000); if (e) return e;
    e = checkOptionalString(s, 'summaryText', at, 0, 40000); if (e) return e;
    return null;
  }
  function checkCheckpointSummary(s, at) {
    at = at || 'summary';
    let e = checkKeys(s, ['year', 'eventsPlayed', 'reason', 'label'], ['year', 'eventsPlayed', 'reason'], at); if (e) return e;
    e = checkInt(s.year, at + '.year', 0, Number.MAX_SAFE_INTEGER); if (e) return e;
    e = checkInt(s.eventsPlayed, at + '.eventsPlayed', 0, Number.MAX_SAFE_INTEGER); if (e) return e;
    e = checkString(s.reason, at + '.reason', 0, 200); if (e) return e;
    return checkOptionalString(s, 'label', at, 0, 200);
  }
  function checkWireResult(result, at) {
    at = at || 'result';
    let e = checkKeys(result, ['view', 'snapshot', 'terminal', 'summary'], [], at); if (e) return e;
    if (!has(result, 'view') && !has(result, 'snapshot')) return at + ' requires view or snapshot';
    if (has(result, 'view')) {
      e = checkStateView(result.view, at + '.view'); if (e) return e;
    }
    if (has(result, 'snapshot')) {
      if (!isPlainObject(result.snapshot)) return at + '.snapshot must be a JSON object';
      if (!isJsonValue(result.snapshot, 0)) return at + '.snapshot must be JSON-serializable';
    }
    if (has(result, 'terminal')) {
      e = checkFinishSummary(result.terminal, at + '.terminal'); if (e) return e;
      if (has(result, 'view')) {
        if (result.view.phase !== 'ended') return at + '.terminal is only allowed with an ended view';
        if (result.terminal.worldId !== result.view.world.id) return at + '.terminal.worldId must equal view.world.id';
      }
    }
    if (has(result, 'summary')) { e = checkCheckpointSummary(result.summary, at + '.summary'); if (e) return e; }
    return null;
  }
  function checkRuntimeCommand(cmd, at) {
    at = at || 'command';
    if (!isPlainObject(cmd)) return at + ' must be an object';
    const type = cmd.type;
    if (type === 'choose') {
      let e = checkKeys(cmd, ['type', 'yes'], ['type', 'yes'], at); if (e) return e;
      return checkBool(cmd.yes, at + '.yes');
    }
    if (type === 'proceed' || type === 'giveUp') return checkKeys(cmd, ['type'], ['type'], at);
    if (type === 'setup') {
      let e = checkKeys(cmd, ['type', 'step', 'action', 'payload'], ['type', 'step', 'action'], at); if (e) return e;
      e = checkEnum(cmd.step, ['talents', 'attrs', 'custom'], at + '.step'); if (e) return e;
      e = checkString(cmd.action, at + '.action', 1, 64); if (e) return e;
      if (has(cmd, 'payload') && !isPlainObject(cmd.payload)) return at + '.payload must be an object';
      return null;
    }
    if (type === 'custom') {
      let e = checkKeys(cmd, ['type', 'name', 'args'], ['type', 'name'], at); if (e) return e;
      e = checkString(cmd.name, at + '.name', 1, 64, COMMAND_NAME_RE); if (e) return e;
      if (has(cmd, 'args') && !isPlainObject(cmd.args)) return at + '.args must be an object';
      return null;
    }
    return at + '.type is not a valid runtime command';
  }
  function checkRunContext(c, at) {
    let e = checkKeys(c, ['locale', 'themeTokens', 'host'], [], at); if (e) return e;
    e = checkOptionalString(c, 'locale', at, 0, 32); if (e) return e;
    if (has(c, 'themeTokens') && !isPlainObject(c.themeTokens)) return at + '.themeTokens must be an object';
    if (has(c, 'host')) {
      const h = c.host;
      e = checkKeys(h, ['metaSummary', 'talentPool', 'bondTalentIds'], [], at + '.host'); if (e) return e;
      if (has(h, 'metaSummary') && !isPlainObject(h.metaSummary)) return at + '.host.metaSummary must be an object';
      if (has(h, 'talentPool')) {
        e = checkArray(h.talentPool, at + '.host.talentPool', 0, 32); if (e) return e;
        for (let i = 0; i < h.talentPool.length; i++) { e = checkSetupTalent(h.talentPool[i], at + '.host.talentPool[' + i + ']'); if (e) return e; }
      }
      if (has(h, 'bondTalentIds')) {
        e = checkArray(h.bondTalentIds, at + '.host.bondTalentIds', 0, 64); if (e) return e;
        for (let i = 0; i < h.bondTalentIds.length; i++) { e = checkInt(h.bondTalentIds[i], at + '.host.bondTalentIds[' + i + ']', 1, Number.MAX_SAFE_INTEGER); if (e) return e; }
      }
    }
    return null;
  }

  /* ---------------- envelope & message validation ---------------- */

  function checkEnvelope(msg) {
    let e = checkKeys(msg, ['v', 'channel', 'type', 'surfaceId', 'nonce', 'payload', 'id', 'replyTo'], ['v', 'channel', 'type', 'surfaceId', 'nonce', 'payload'], 'message');
    if (e) return e;
    if (msg.v !== 2) return 'message.v must be 2';
    if (msg.channel !== 'isekai-wrp') return 'message.channel must be isekai-wrp';
    e = checkString(msg.type, 'message.type', 1, 64, TYPE_RE); if (e) return e;
    if (WRP_TYPES.indexOf(msg.type) < 0) return 'unknown WRP message type: ' + msg.type;
    e = checkString(msg.surfaceId, 'message.surfaceId', 1, 160, SURFACE_RE); if (e) return e;
    e = checkString(msg.nonce, 'message.nonce', 16, 128, NONCE_RE); if (e) return e;
    if (!isPlainObject(msg.payload)) return 'message.payload must be an object';
    if (has(msg, 'id')) { e = checkString(msg.id, 'message.id', 1, 64, REQUEST_ID_RE); if (e) return e; }
    if (has(msg, 'replyTo')) { e = checkString(msg.replyTo, 'message.replyTo', 1, 64, REQUEST_ID_RE); if (e) return e; }
    return null;
  }
  function checkInitPayload(p) {
    let e = checkKeys(p, ['apiVersion', 'sdkVersion', 'worldId', 'pluginId', 'pluginVersion', 'flow', 'uiMode', 'permissions', 'locale', 'themeTokens', 'storageQuotaBytes', 'network'], ['apiVersion', 'sdkVersion', 'worldId', 'pluginId', 'pluginVersion', 'flow', 'uiMode', 'permissions', 'locale', 'themeTokens'], 'init.payload');
    if (e) return e;
    if (p.apiVersion !== API_VERSION) return 'init.payload.apiVersion must be 2';
    e = checkString(p.sdkVersion, 'init.payload.sdkVersion', 1, 64, SEMVER_RE); if (e) return e;
    e = checkString(p.worldId, 'init.payload.worldId', 1, 64, WORLD_ID_RE); if (e) return e;
    e = checkString(p.pluginId, 'init.payload.pluginId', 2, 128, PLUGIN_ID_RE); if (e) return e;
    e = checkString(p.pluginVersion, 'init.payload.pluginVersion', 1, 64, SEMVER_RE); if (e) return e;
    e = checkEnum(p.flow, contract.flows, 'init.payload.flow'); if (e) return e;
    e = checkEnum(p.uiMode, contract.uiModes, 'init.payload.uiMode'); if (e) return e;
    e = checkArray(p.permissions, 'init.payload.permissions', 0, 9); if (e) return e;
    for (let i = 0; i < p.permissions.length; i++) { e = checkEnum(p.permissions[i], PERMISSIONS, 'init.payload.permissions[' + i + ']'); if (e) return e; }
    if (new Set(p.permissions).size !== p.permissions.length) return 'init.payload.permissions must be unique';
    e = checkString(p.locale, 'init.payload.locale', 0, 32); if (e) return e;
    if (!isPlainObject(p.themeTokens)) return 'init.payload.themeTokens must be an object';
    if (has(p, 'storageQuotaBytes')) { e = checkInt(p.storageQuotaBytes, 'init.payload.storageQuotaBytes', 0, 10485760); if (e) return e; }
    if (has(p, 'network')) {
      const n = p.network;
      e = checkKeys(n, ['domains', 'methods'], [], 'init.payload.network'); if (e) return e;
      if (has(n, 'domains')) {
        e = checkArray(n.domains, 'init.payload.network.domains', 0, 32); if (e) return e;
        for (let i = 0; i < n.domains.length; i++) { e = checkString(n.domains[i], 'init.payload.network.domains[' + i + ']', 1, 256, ORIGIN_RE); if (e) return e; }
      }
      if (has(n, 'methods')) {
        e = checkArray(n.methods, 'init.payload.network.methods', 0, 2); if (e) return e;
        for (let i = 0; i < n.methods.length; i++) { e = checkEnum(n.methods[i], ['GET', 'POST'], 'init.payload.network.methods[' + i + ']'); if (e) return e; }
      }
    }
    return null;
  }
  function checkReadyPayload(p) {
    let e = checkKeys(p, ['worldId', 'runtimeVersion', 'saveSchemaVersion', 'capabilities'], ['worldId', 'runtimeVersion', 'saveSchemaVersion', 'capabilities'], 'ready.payload'); if (e) return e;
    // Shape check only: host.runtime.init and sandbox runtime.ready must carry the same
    // worldId, enforced by SandboxWorldRuntime._route (a mismatch fails the handshake).
    e = checkString(p.worldId, 'ready.payload.worldId', 1, 64, WORLD_ID_RE); if (e) return e;
    e = checkString(p.runtimeVersion, 'ready.payload.runtimeVersion', 1, 64, RUNTIME_VERSION_RE); if (e) return e;
    e = checkInt(p.saveSchemaVersion, 'ready.payload.saveSchemaVersion', 0, Number.MAX_SAFE_INTEGER); if (e) return e;
    const c = p.capabilities;
    e = checkKeys(c, ['standard', 'custom', 'checkpoint', 'storage', 'network', 'commands'], [], 'ready.payload.capabilities'); if (e) return e;
    for (const k of ['standard', 'custom', 'checkpoint', 'storage', 'network']) if (has(c, k)) { e = checkBool(c[k], 'ready.payload.capabilities.' + k); if (e) return e; }
    if (has(c, 'commands')) {
      e = checkArray(c.commands, 'ready.payload.capabilities.commands', 0, 32); if (e) return e;
      for (let i = 0; i < c.commands.length; i++) { e = checkString(c.commands[i], 'ready.payload.capabilities.commands[' + i + ']', 1, 64, COMMAND_NAME_RE); if (e) return e; }
      if (new Set(c.commands).size !== c.commands.length) return 'ready.payload.capabilities.commands must be unique';
    }
    return null;
  }
  function checkStartPayload(p) {
    let e = checkKeys(p, ['seed', 'context'], ['seed'], 'start.payload'); if (e) return e;
    if (!isInt(p.seed)) return 'start.payload.seed must be an integer';
    if (has(p, 'context')) { e = checkRunContext(p.context, 'start.payload.context'); if (e) return e; }
    return null;
  }
  function checkRestorePayload(p) {
    let e = checkKeys(p, ['snapshot', 'summary', 'pluginVersion', 'snapshotVersion'], ['snapshot', 'summary', 'pluginVersion'], 'restore.payload'); if (e) return e;
    if (!isPlainObject(p.snapshot)) return 'restore.payload.snapshot must be an object';
    e = checkCheckpointSummary(p.summary, 'restore.payload.summary'); if (e) return e;
    e = checkString(p.pluginVersion, 'restore.payload.pluginVersion', 1, 64, SEMVER_RE); if (e) return e;
    if (has(p, 'snapshotVersion')) { e = checkInt(p.snapshotVersion, 'restore.payload.snapshotVersion', 0, Number.MAX_SAFE_INTEGER); if (e) return e; }
    return null;
  }
  function checkHostResultPayload(p) {
    if (!isPlainObject(p) || typeof p.ok !== 'boolean') return 'host.result payload must be an object with boolean ok';
    if (p.ok) {
      const e = checkKeys(p, ['ok', 'result'], ['ok'], 'host.result.payload'); if (e) return e;
      if (has(p, 'result') && !isJsonValue(p.result, 0)) return 'host.result.payload.result must be JSON-serializable';
      return null;
    }
    const e = checkKeys(p, ['ok', 'error'], ['ok', 'error'], 'host.result.payload'); if (e) return e;
    return checkRuntimeError(p.error, 'host.result.payload.error');
  }
  function checkRuntimeResultPayload(p) {
    if (!isPlainObject(p) || typeof p.ok !== 'boolean') return 'runtime.result payload must be an object with boolean ok';
    if (p.ok) {
      const e = checkKeys(p, ['ok', 'result'], ['ok', 'result'], 'runtime.result.payload'); if (e) return e;
      return checkWireResult(p.result, 'runtime.result.payload.result');
    }
    const e = checkKeys(p, ['ok', 'error'], ['ok', 'error'], 'runtime.result.payload'); if (e) return e;
    return checkRuntimeError(p.error, 'runtime.result.payload.error');
  }

  /** Validate a message expected to come FROM the sandbox runtime TO the host. */
  function checkInbound(msg) {
    let e = checkEnvelope(msg); if (e) return e;
    const t = msg.type, p = msg.payload;
    if (t === 'runtime.ready') {
      if (!has(msg, 'replyTo')) return 'runtime.ready requires replyTo';
      return checkReadyPayload(p);
    }
    if (t === 'runtime.result') {
      if (!has(msg, 'replyTo')) return 'runtime.result requires replyTo';
      return checkRuntimeResultPayload(p);
    }
    if (t === 'run.update') {
      if (has(msg, 'id')) return 'run.update is a notification and must not carry id';
      e = checkKeys(p, ['view', 'summary', 'snapshot'], [], 'run.update.payload'); if (e) return e;
      if (!has(p, 'view') && !has(p, 'summary') && !has(p, 'snapshot')) return 'run.update.payload requires view, summary or snapshot';
      if (has(p, 'view')) { e = checkStateView(p.view, 'run.update.payload.view'); if (e) return e; }
      if (has(p, 'summary')) { e = checkCheckpointSummary(p.summary, 'run.update.payload.summary'); if (e) return e; }
      if (has(p, 'snapshot') && (!isPlainObject(p.snapshot) || !isJsonValue(p.snapshot, 0))) return 'run.update.payload.snapshot must be a JSON object';
      return null;
    }
    if (t === 'run.checkpoint') {
      if (!has(msg, 'id')) return 'run.checkpoint requires id';
      e = checkKeys(p, ['snapshot', 'summary'], ['snapshot'], 'run.checkpoint.payload'); if (e) return e;
      if (!isPlainObject(p.snapshot) || !isJsonValue(p.snapshot, 0)) return 'run.checkpoint.payload.snapshot must be a JSON object';
      if (has(p, 'summary')) { e = checkCheckpointSummary(p.summary, 'run.checkpoint.payload.summary'); if (e) return e; }
      return null;
    }
    if (t === 'run.finish') {
      if (!has(msg, 'id')) return 'run.finish requires id';
      e = checkKeys(p, ['summary'], ['summary'], 'run.finish.payload'); if (e) return e;
      return checkFinishSummary(p.summary, 'run.finish.payload.summary');
    }
    if (t === 'run.exit') {
      if (!has(msg, 'id')) return 'run.exit requires id';
      e = checkKeys(p, ['reason', 'message'], ['reason'], 'run.exit.payload'); if (e) return e;
      e = checkEnum(p.reason, ['home', 'give-up', 'error'], 'run.exit.payload.reason'); if (e) return e;
      return checkOptionalString(p, 'message', 'run.exit.payload', 0, 500);
    }
    if (t === 'host.storage.get') {
      if (!has(msg, 'id')) return 'host.storage.get requires id';
      e = checkKeys(p, ['key'], ['key'], 'host.storage.get.payload'); if (e) return e;
      return checkString(p.key, 'host.storage.get.payload.key', 1, 64, STORAGE_KEY_RE);
    }
    if (t === 'host.storage.set') {
      if (!has(msg, 'id')) return 'host.storage.set requires id';
      e = checkKeys(p, ['key', 'value'], ['key', 'value'], 'host.storage.set.payload'); if (e) return e;
      e = checkString(p.key, 'host.storage.set.payload.key', 1, 64, STORAGE_KEY_RE); if (e) return e;
      if (!isJsonValue(p.value, 0)) return 'host.storage.set.payload.value must be JSON-serializable';
      return null;
    }
    if (t === 'host.net.request') {
      if (!has(msg, 'id')) return 'host.net.request requires id';
      e = checkKeys(p, ['url', 'method', 'headers', 'body', 'timeoutMs'], ['url', 'method'], 'host.net.request.payload'); if (e) return e;
      e = checkString(p.url, 'host.net.request.payload.url', 1, 2048, HTTPS_URL_RE); if (e) return e;
      e = checkEnum(p.method, ['GET', 'POST'], 'host.net.request.payload.method'); if (e) return e;
      if (has(p, 'headers')) {
        if (!isPlainObject(p.headers)) return 'host.net.request.payload.headers must be an object';
        for (const k of Object.keys(p.headers)) {
          if (!HEADER_RE.test(k)) return 'host.net.request.payload.headers has an invalid header name';
          e = checkString(p.headers[k], 'host.net.request.payload.headers.' + k, 0, 1024); if (e) return e;
        }
      }
      e = checkOptionalString(p, 'body', 'host.net.request.payload', 0, 262144); if (e) return e;
      if (has(p, 'timeoutMs')) { e = checkInt(p.timeoutMs, 'host.net.request.payload.timeoutMs', 1000, 10000); if (e) return e; }
      return null;
    }
    if (t === 'host.notify') {
      if (!has(msg, 'id')) return 'host.notify requires id';
      e = checkKeys(p, ['text'], ['text'], 'host.notify.payload'); if (e) return e;
      return checkString(p.text, 'host.notify.payload.text', 0, 500);
    }
    if (t === 'host.metaSummary' || t === 'host.talentPool' || t === 'host.bondTalentIds') {
      if (!has(msg, 'id')) return t + ' requires id';
      return checkKeys(p, [], [], t + '.payload');
    }
    if (t === 'runtime.pong') {
      if (has(msg, 'id') || has(msg, 'replyTo')) return 'runtime.pong is a liveness notification and must not carry id/replyTo';
      return checkKeys(p, [], [], 'runtime.pong.payload');
    }
    if (t === 'slot.metrics') {
      if (has(msg, 'id') || has(msg, 'replyTo')) return 'slot.metrics is a geometry notification and must not carry id/replyTo';
      let e = checkKeys(p, ['height', 'width'], ['height'], 'slot.metrics.payload'); if (e) return e;
      e = checkInt(p.height, 'slot.metrics.payload.height', 1, 4096); if (e) return e;
      if (has(p, 'width')) { e = checkInt(p.width, 'slot.metrics.payload.width', 1, 8192); if (e) return e; }
      return null;
    }
    return 'message type is not valid from the runtime: ' + t;
  }

  /** Validate a message expected to go FROM the host TO the sandbox runtime. */
  function checkOutbound(msg) {
    let e = checkEnvelope(msg); if (e) return e;
    const t = msg.type, p = msg.payload;
    if (t === 'runtime.init') {
      if (!has(msg, 'id')) return 'runtime.init requires id';
      return checkInitPayload(p);
    }
    if (t === 'runtime.start') {
      if (!has(msg, 'id')) return 'runtime.start requires id';
      return checkStartPayload(p);
    }
    if (t === 'runtime.restore') {
      if (!has(msg, 'id')) return 'runtime.restore requires id';
      return checkRestorePayload(p);
    }
    if (t === 'runtime.dispatch') {
      if (!has(msg, 'id')) return 'runtime.dispatch requires id';
      e = checkKeys(p, ['command'], ['command'], 'runtime.dispatch.payload'); if (e) return e;
      return checkRuntimeCommand(p.command, 'runtime.dispatch.payload.command');
    }
    if (t === 'runtime.serialize') {
      if (!has(msg, 'id')) return 'runtime.serialize requires id';
      return checkKeys(p, [], [], 'runtime.serialize.payload');
    }
    if (t === 'runtime.dispose') {
      if (has(msg, 'id')) return 'runtime.dispose must not carry id';
      e = checkKeys(p, ['reason'], [], 'runtime.dispose.payload'); if (e) return e;
      return checkOptionalString(p, 'reason', 'runtime.dispose.payload', 0, 64);
    }
    if (t === 'host.result') {
      if (!has(msg, 'replyTo')) return 'host.result requires replyTo';
      if (has(msg, 'id')) return 'host.result must not carry id';
      return checkHostResultPayload(p);
    }
    if (t === 'host.resize') {
      if (has(msg, 'id')) return 'host.resize must not carry id';
      e = checkKeys(p, ['width', 'height', 'dpr'], ['width', 'height'], 'host.resize.payload'); if (e) return e;
      e = checkInt(p.width, 'host.resize.payload.width', 1, 16384); if (e) return e;
      e = checkInt(p.height, 'host.resize.payload.height', 1, 16384); if (e) return e;
      if (has(p, 'dpr') && (typeof p.dpr !== 'number' || !Number.isFinite(p.dpr) || p.dpr < 0.1 || p.dpr > 10)) return 'host.resize.payload.dpr out of range';
      return null;
    }
    if (t === 'host.visibility') {
      if (has(msg, 'id')) return 'host.visibility must not carry id';
      e = checkKeys(p, ['visible'], ['visible'], 'host.visibility.payload'); if (e) return e;
      return checkBool(p.visible, 'host.visibility.payload.visible');
    }
    if (t === 'runtime.ping') {
      if (has(msg, 'id') || has(msg, 'replyTo')) return 'runtime.ping is a liveness notification and must not carry id/replyTo';
      return checkKeys(p, [], [], 'runtime.ping.payload');
    }
    return 'message type is not valid from the host: ' + t;
  }

  function validateInbound(msg) {
    const e = checkInbound(msg);
    return e ? { ok: false, error: { code: 'RUNTIME_PROTOCOL_ERROR', message: e.slice(0, 1000), retryable: false } } : { ok: true };
  }
  function validateOutbound(msg) {
    const e = checkOutbound(msg);
    return e ? { ok: false, error: { code: 'RUNTIME_PROTOCOL_ERROR', message: e.slice(0, 1000), retryable: false } } : { ok: true };
  }

  function makeEnvelope(parts) {
    const msg = {
      v: 2, channel: 'isekai-wrp', type: parts.type, surfaceId: parts.surfaceId,
      nonce: parts.nonce, payload: parts.payload || {},
    };
    if (parts.id !== undefined && parts.id !== null) msg.id = String(parts.id);
    if (parts.replyTo !== undefined && parts.replyTo !== null) msg.replyTo = String(parts.replyTo);
    return msg;
  }

  const api = {
    version: 1,
    limits: LIMITS,
    errorCodes: ERROR_CODES,
    wrpTypes: WRP_TYPES,
    runtimeError,
    wireError,
    byteLengthOfJson,
    utf8Length,
    isPlainObject,
    checkEnvelope,
    checkInbound,
    checkOutbound,
    validateInbound,
    validateOutbound,
    validateStateView: (view, at) => { const e = checkStateView(view, at || 'view'); return e ? { ok: false, error: { code: 'RUNTIME_PROTOCOL_ERROR', message: e } } : { ok: true }; },
    validateFinishSummary: (s, at) => { const e = checkFinishSummary(s, at || 'summary'); return e ? { ok: false, error: { code: 'RUNTIME_PROTOCOL_ERROR', message: e } } : { ok: true }; },
    validateCheckpointSummary: (s, at) => { const e = checkCheckpointSummary(s, at || 'summary'); return e ? { ok: false, error: { code: 'RUNTIME_PROTOCOL_ERROR', message: e } } : { ok: true }; },
    validateRuntimeCommand: (cmd, at) => { const e = checkRuntimeCommand(cmd, at || 'command'); return e ? { ok: false, error: { code: 'RUNTIME_PROTOCOL_ERROR', message: e } } : { ok: true }; },
    validateRunContext: (c, at) => { const e = checkRunContext(c, at || 'context'); return e ? { ok: false, error: { code: 'RUNTIME_PROTOCOL_ERROR', message: e } } : { ok: true }; },
    validateWireResult: (r, at) => { const e = checkWireResult(r, at || 'result'); return e ? { ok: false, error: { code: 'RUNTIME_PROTOCOL_ERROR', message: e } } : { ok: true }; },
    checkInitPayload,
    checkReadyPayload,
    checkStartPayload,
    checkRestorePayload,
    checkRuntimeResultPayload,
    checkHostResultPayload,
    checkWireResult,
    checkStateView,
    checkFinishSummary,
    checkCheckpointSummary,
    checkRuntimeCommand,
    checkRunContext,
    checkRuntimeError,
    makeEnvelope,
  };

  if (typeof window !== 'undefined') window.IsekaiWRPProtocol = Object.freeze(api);
  if (typeof globalThis !== 'undefined') globalThis.IsekaiWRPProtocol = Object.freeze(api);
})();
