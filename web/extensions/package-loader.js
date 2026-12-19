/**
 * ADR-0125 M2: v2 plugin package parser/validator.
 * Uses IsekaiExtensionContract + IsekaiZip; never evaluates package code.
 * Classic script + IIFE; browser + Node vm (crypto.subtle, TextEncoder).
 */
(() => {
  const C = (typeof window !== 'undefined' && window.IsekaiExtensionContract) || null;
  const Zip = (typeof window !== 'undefined' && window.IsekaiZip) || null;
  if (!C || !Zip) throw new Error('extension contract.js and zip.js must load before package-loader.js');

  const SEMVER_RE = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
  const PLUGIN_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{1,127}$/;
  const SLOT_ID_RE = /^[a-z0-9][a-z0-9_-]{0,47}$/;
  const RUNTIME_PATH_RE = /^runtime\/[A-Za-z0-9_](?:[A-Za-z0-9._-]|\/(?=[A-Za-z0-9_]))*\.js$/;
  const DATA_PATH_RE = /^worlds\/[A-Za-z0-9_](?:[A-Za-z0-9._-]|\/(?=[A-Za-z0-9_]))*\.json$/;
  const ICON_PATH_RE = /^assets\/[A-Za-z0-9_](?:[A-Za-z0-9._-]|\/(?=[A-Za-z0-9_]))*\.(png|jpg|jpeg|webp|gif)$/;
  const UI_ENTRY_RE = /^ui\/[A-Za-z0-9_](?:[A-Za-z0-9._-]|\/(?=[A-Za-z0-9_]))*\.html$/;
  const LOCAL_WORLD_ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
  const DECLARED_EVENT_ID_RE = /^[1-9][0-9]{0,9}$/;
  const DECLARED_ATTR_KEY_RE = /^[a-z][a-z0-9_]{0,31}$/;
  const DECLARED_META_ATTR_KEYS = ['powerAtt', 'wisdomAtt', 'physiqueAtt', 'familyAtt'];
  const DECLARED_LIMITS = Object.freeze({
    maxEvents: 5000, maxTextBytes: 2048 * 1024, minPlayableRootEvents: 2,
  });
  const WORLD_PERMISSIONS = C.permissions;
  const FLOWS = C.flows;
  const UI_MODES = C.uiModes;
  const SLOTS = C.slots;
  const SLOT_MODES = C.slotModes;

  function fail(code, message, path) {
    const err = new Error(message || code);
    err.code = code || 'PLUGIN_MANIFEST_INVALID';
    if (path) err.details = { path };
    return err;
  }

  function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function isStr(v) { return typeof v === 'string'; }
  function isInt(v) { return typeof v === 'number' && Number.isInteger(v); }

  function onlyKeys(obj, allowed, base) {
    for (const key of Object.keys(obj)) {
      if (allowed.indexOf(key) < 0) throw fail('PLUGIN_MANIFEST_INVALID', `${base || 'object'}: unknown field "${key}"`, `${base || ''}/${key}`);
    }
  }

  function checkNetwork(manifest) {
    const perms = manifest.permissions || [];
    const hasPerm = perms.indexOf('network') >= 0;
    if (hasPerm !== has(manifest, 'network')) {
      throw fail('PLUGIN_MANIFEST_INVALID', 'permissions/network object must exist together', '/network');
    }
    if (!manifest.network) return;
    const net = manifest.network;
    if (!isObj(net)) throw fail('PLUGIN_MANIFEST_INVALID', 'network must be an object', '/network');
    onlyKeys(net, ['domains', 'methods'], '/network');
    if (!Array.isArray(net.domains) || net.domains.length < 1 || net.domains.length > 32) {
      throw fail('PLUGIN_MANIFEST_INVALID', 'network.domains must be 1..32 entries', '/network/domains');
    }
    const seen = new Set();
    for (const domain of net.domains) {
      if (!isStr(domain) || domain.length > 256 || seen.has(domain)) {
        throw fail('PLUGIN_MANIFEST_INVALID', 'network.domains must contain unique strings', '/network/domains');
      }
      seen.add(domain);
      if (!/^https:\/\/[^/?#@\s]+$/.test(domain) || domain.includes('*')) {
        throw fail('PLUGIN_MANIFEST_INVALID', `invalid HTTPS origin: ${domain}`, '/network/domains');
      }
      let u;
      try { u = new URL(domain); } catch (e) { throw fail('PLUGIN_MANIFEST_INVALID', `invalid origin: ${domain}`, '/network/domains'); }
      if (u.protocol !== 'https:' || u.origin !== domain || u.pathname !== '/' || u.username || u.password) {
        throw fail('PLUGIN_MANIFEST_INVALID', `domain must be an exact HTTPS origin: ${domain}`, '/network/domains');
      }
      if (/^\d{1,3}(\.\d{1,3}){3}$/.test(u.hostname) || u.hostname.includes(':')) {
        throw fail('PLUGIN_MANIFEST_INVALID', `IP literal is not allowed: ${domain}`, '/network/domains');
      }
    }
    if (net.methods !== undefined) {
      if (!Array.isArray(net.methods) || net.methods.length < 1 || net.methods.length > 2 || new Set(net.methods).size !== net.methods.length ||
          !net.methods.every((m) => m === 'GET' || m === 'POST')) {
        throw fail('PLUGIN_MANIFEST_INVALID', 'network.methods only allows unique GET/POST', '/network/methods');
      }
    }
  }

  function checkStorage(manifest) {
    const perms = manifest.permissions || [];
    const hasPerm = perms.indexOf('storage') >= 0;
    if (hasPerm !== has(manifest, 'storage')) {
      throw fail('PLUGIN_MANIFEST_INVALID', 'permissions/storage object must exist together', '/storage');
    }
    if (!manifest.storage) return;
    const st = manifest.storage;
    if (!isObj(st)) throw fail('PLUGIN_MANIFEST_INVALID', 'storage must be an object', '/storage');
    onlyKeys(st, ['quotaBytes'], '/storage');
    if (st.quotaBytes !== undefined) {
      if (!isInt(st.quotaBytes) || st.quotaBytes < 0 || st.quotaBytes > C.limits.manifest.maxStorageQuotaBytes) {
        throw fail('PLUGIN_MANIFEST_INVALID', 'storage.quotaBytes must be an integer within 0..10 MiB', '/storage/quotaBytes');
      }
    }
  }

  function checkWorld(w, i) {
    const at = `/worlds/${i}`;
    if (!isObj(w)) throw fail('PLUGIN_MANIFEST_INVALID', `${at} must be an object`, at);
    onlyKeys(w, ['id', 'name', 'description', 'icon', 'runtime', 'data', 'flow', 'uiMode', 'minSdkVersion', 'minApiVersion', 'randomSelectable', 'order'], at);
    if (!isStr(w.id) || !LOCAL_WORLD_ID_RE.test(w.id)) throw fail('PLUGIN_MANIFEST_INVALID', `${at}.id must be a lowercase world id`, `${at}/id`);
    if (!isStr(w.name) || !w.name.trim() || w.name.length > 128) throw fail('PLUGIN_MANIFEST_INVALID', `${at}.name must be 1..128 chars`, `${at}/name`);
    if (w.description !== undefined && (!isStr(w.description) || w.description.length > 500)) throw fail('PLUGIN_MANIFEST_INVALID', `${at}.description too long`, `${at}/description`);
    if (w.icon !== undefined && (!isStr(w.icon) || w.icon.length > 200 || !ICON_PATH_RE.test(w.icon))) throw fail('PLUGIN_MANIFEST_INVALID', `${at}.icon must be assets/*.(png|jpg|jpeg|webp|gif)`, `${at}/icon`);
    const hasRuntime = has(w, 'runtime');
    const hasData = has(w, 'data');
    if (hasRuntime === hasData) throw fail('PLUGIN_MANIFEST_INVALID', `${at} must declare exactly one of runtime/data`, at);
    if (hasRuntime) {
      if (!isStr(w.runtime) || w.runtime.length > 200 || !RUNTIME_PATH_RE.test(w.runtime)) throw fail('PLUGIN_MANIFEST_INVALID', `${at}.runtime must be runtime/*.js`, `${at}/runtime`);
    }
    if (hasData) {
      if (!isStr(w.data) || w.data.length > 200 || !DATA_PATH_RE.test(w.data)) throw fail('PLUGIN_MANIFEST_INVALID', `${at}.data must be worlds/*.json`, `${at}/data`);
    }
    if (w.flow !== undefined && (typeof w.flow !== 'string' || FLOWS.indexOf(w.flow) < 0)) throw fail('PLUGIN_MANIFEST_INVALID', `${at}.flow must be standard|custom`, `${at}/flow`);
    if (w.uiMode !== undefined && (typeof w.uiMode !== 'string' || UI_MODES.indexOf(w.uiMode) < 0)) throw fail('PLUGIN_MANIFEST_INVALID', `${at}.uiMode must be host|custom`, `${at}/uiMode`);
    if (hasData) {
      if (w.flow !== undefined && w.flow !== 'standard') throw fail('PLUGIN_MANIFEST_INVALID', `${at}: declarative worlds must use flow=standard`, `${at}/flow`);
      if (w.uiMode !== undefined && w.uiMode !== 'host') throw fail('PLUGIN_MANIFEST_INVALID', `${at}: declarative worlds must use uiMode=host`, `${at}/uiMode`);
    }
    if (w.minSdkVersion !== undefined && (!isStr(w.minSdkVersion) || !SEMVER_RE.test(w.minSdkVersion))) throw fail('PLUGIN_MANIFEST_INVALID', `${at}.minSdkVersion must be SemVer`, `${at}/minSdkVersion`);
    if (w.minApiVersion !== undefined && (!isInt(w.minApiVersion) || w.minApiVersion < 2 || w.minApiVersion > 999)) throw fail('PLUGIN_MANIFEST_INVALID', `${at}.minApiVersion must be an integer >= 2`, `${at}/minApiVersion`);
    if (w.randomSelectable !== undefined && typeof w.randomSelectable !== 'boolean') throw fail('PLUGIN_MANIFEST_INVALID', `${at}.randomSelectable must be boolean`, `${at}/randomSelectable`);
    if (w.order !== undefined && (!isInt(w.order) || w.order < -10000 || w.order > 10000)) throw fail('PLUGIN_MANIFEST_INVALID', `${at}.order must be an integer`, `${at}/order`);
    return w;
  }

  function checkUiItem(item, i) {
    const at = `/ui/${i}`;
    if (!isObj(item)) throw fail('PLUGIN_MANIFEST_INVALID', `${at} must be an object`, at);
    onlyKeys(item, ['id', 'slot', 'entry', 'mode', 'title', 'minSdkVersion'], at);
    if (!isStr(item.id) || !SLOT_ID_RE.test(item.id)) throw fail('PLUGIN_MANIFEST_INVALID', `${at}.id must be a local slot id`, `${at}/id`);
    if (typeof item.slot !== 'string' || SLOTS.indexOf(item.slot) < 0) throw fail('PLUGIN_MANIFEST_INVALID', `${at}.slot is not a known slot`, `${at}/slot`);
    if (!isStr(item.entry) || item.entry.length > 200 || !UI_ENTRY_RE.test(item.entry)) throw fail('PLUGIN_MANIFEST_INVALID', `${at}.entry must be ui/*.html`, `${at}/entry`);
    if (typeof item.mode !== 'string' || SLOT_MODES.indexOf(item.mode) < 0) throw fail('PLUGIN_MANIFEST_INVALID', `${at}.mode must be inline|card|drawer`, `${at}/mode`);
    if (!isStr(item.title) || !item.title.trim() || item.title.length > 80) throw fail('PLUGIN_MANIFEST_INVALID', `${at}.title must be 1..80 chars`, `${at}/title`);
    if (item.minSdkVersion !== undefined && (!isStr(item.minSdkVersion) || !SEMVER_RE.test(item.minSdkVersion))) throw fail('PLUGIN_MANIFEST_INVALID', `${at}.minSdkVersion must be SemVer`, `${at}/minSdkVersion`);
    return item;
  }

  function eventIdString(value, where, field) {
    if (isInt(value) && value >= 1 && value <= 2147483647) return String(value);
    if (isStr(value) && DECLARED_EVENT_ID_RE.test(value) && Number(value) <= 2147483647) return value;
    throw fail('PLUGIN_PACKAGE_INVALID', `${where}.${field} must be a positive int32 event id`, where + '/' + field);
  }

  function int32Value(value, where, field) {
    if (!isInt(value) || value < -2147483648 || value > 2147483647) {
      throw fail('PLUGIN_PACKAGE_INVALID', `${where}.${field} must be an int32 integer`, where + '/' + field);
    }
    return value;
  }

  function checkDeclaredKeyMap(map, where, field, keys) {
    if (map === undefined || map === null) return;
    if (!isObj(map)) throw fail('PLUGIN_PACKAGE_INVALID', `${where}.${field} must be an object`, where + '/' + field);
    for (const key of Object.keys(map)) {
      if (!DECLARED_ATTR_KEY_RE.test(key) || !keys.has(key)) {
        throw fail('PLUGIN_PACKAGE_INVALID', `${where}.${field}: undeclared key "${key}"`, where + '/' + field + '/' + key);
      }
      int32Value(map[key], `${where}.${field}`, key);
    }
  }

  function checkDeclaredGateMap(map, where, field, keys) {
    if (map === undefined || map === null) return;
    if (!isObj(map)) throw fail('PLUGIN_PACKAGE_INVALID', `${where}.${field} must be an object`, where + '/' + field);
    for (const key of Object.keys(map)) {
      const gate = map[key];
      const at = `${where}.${field}.${key}`;
      if (!DECLARED_ATTR_KEY_RE.test(key) || !keys.has(key)) {
        throw fail('PLUGIN_PACKAGE_INVALID', `${where}.${field}: undeclared key "${key}"`, where + '/' + field + '/' + key);
      }
      if (!isObj(gate)) throw fail('PLUGIN_PACKAGE_INVALID', `${at} must be an object`, at.replace(/\./g, '/'));
      onlyKeys(gate, ['min', 'max'], at);
      const min = gate.min === undefined ? null : int32Value(gate.min, at, 'min');
      const max = gate.max === undefined ? null : int32Value(gate.max, at, 'max');
      if (min === null && max === null) throw fail('PLUGIN_PACKAGE_INVALID', `${at} needs min or max`, at.replace(/\./g, '/'));
      if (min !== null && max !== null && min > max) throw fail('PLUGIN_PACKAGE_INVALID', `${at}: min must be <= max`, at.replace(/\./g, '/'));
    }
  }

  function checkDefList(list, where, field, keys, allowEmpty) {
    if (list === undefined) return [];
    if (!Array.isArray(list) || (!allowEmpty && !list.length) || list.length > 64) {
      throw fail('PLUGIN_PACKAGE_INVALID', `${where}.${field} must be ${allowEmpty ? 'an array of at most 64' : 'a non-empty array of at most 64'} entries`, where + '/' + field);
    }
    const out = [];
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      const at = `${where}.${field}[${i}]`;
      if (!isObj(item)) throw fail('PLUGIN_PACKAGE_INVALID', `${at} must be an object`, `${where}/${field}/${i}`);
      onlyKeys(item, ['key', 'label', 'initial', 'min', 'max'], at);
      if (!isStr(item.key) || !DECLARED_ATTR_KEY_RE.test(item.key)) throw fail('PLUGIN_PACKAGE_INVALID', `${at}.key is invalid`, `${where}/${field}/${i}/key`);
      if (keys.has(item.key)) throw fail('PLUGIN_PACKAGE_INVALID', `${at}: duplicate key "${item.key}"`, `${where}/${field}/${i}/key`);
      keys.add(item.key);
      if (!isStr(item.label) || !item.label.trim() || item.label.length > 64) throw fail('PLUGIN_PACKAGE_INVALID', `${at}.label must be 1..64 chars`, `${where}/${field}/${i}/label`);
      if (item.initial !== undefined) int32Value(item.initial, at, 'initial');
      const min = item.min === undefined ? null : int32Value(item.min, at, 'min');
      const max = item.max === undefined ? null : int32Value(item.max, at, 'max');
      if (min !== null && max !== null && min > max) throw fail('PLUGIN_PACKAGE_INVALID', `${at}: min must be <= max`, `${where}/${field}/${i}`);
      out.push(item);
    }
    return out;
  }

  function optionTarget(raw, where, field) {
    if (!isStr(raw)) throw fail('PLUGIN_PACKAGE_INVALID', `${where}.${field} must be "text-id"`, where + '/' + field);
    const match = /^(.+)-([1-9][0-9]{0,9})$/.exec(raw);
    if (!match || match[1].length < 1 || match[1].length > 395 || Number(match[2]) > 2147483647) {
      throw fail('PLUGIN_PACKAGE_INVALID', `${where}.${field} has an invalid target`, where + '/' + field);
    }
    return match[2];
  }

  function validateDeclarativeWorld(world, expectedLocalId, sourcePath) {
    const at = sourcePath || '/world.json';
    if (!isObj(world)) throw fail('PLUGIN_PACKAGE_INVALID', `${at} must be an object`, at);
    onlyKeys(world, ['format', 'version', 'id', 'name', 'description', 'runtimeVersion', 'saveSchemaVersion',
      'defaultRootId', 'attributes', 'resources', 'property', 'hud', 'events', 'talents'], at);
    if (world.format !== 'isekai-declarative-world') throw fail('PLUGIN_PACKAGE_INVALID', `${at}.format must be isekai-declarative-world`, at + '/format');
    if (world.version !== 1) throw fail('PLUGIN_PACKAGE_INVALID', `${at}.version must be 1`, at + '/version');
    if (!isStr(world.id) || !LOCAL_WORLD_ID_RE.test(world.id)) throw fail('PLUGIN_PACKAGE_INVALID', `${at}.id must match the manifest local world id`, at + '/id');
    if (expectedLocalId && world.id !== expectedLocalId) throw fail('PLUGIN_PACKAGE_INVALID', `${at}.id must equal manifest world id "${expectedLocalId}"`, at + '/id');
    if (!isStr(world.name) || !world.name.trim() || world.name.length > 128) throw fail('PLUGIN_PACKAGE_INVALID', `${at}.name must be 1..128 chars`, at + '/name');
    if (world.description !== undefined && (!isStr(world.description) || world.description.length > 500)) throw fail('PLUGIN_PACKAGE_INVALID', `${at}.description too long`, at + '/description');
    if (world.runtimeVersion !== undefined && (!isStr(world.runtimeVersion) || !SEMVER_RE.test(world.runtimeVersion))) throw fail('PLUGIN_PACKAGE_INVALID', `${at}.runtimeVersion must be SemVer`, at + '/runtimeVersion');
    if (world.saveSchemaVersion !== undefined && (!isInt(world.saveSchemaVersion) || world.saveSchemaVersion < 1 || world.saveSchemaVersion > 2147483647)) throw fail('PLUGIN_PACKAGE_INVALID', `${at}.saveSchemaVersion must be positive int32`, at + '/saveSchemaVersion');

    const attrKeys = new Set();
    checkDefList(world.attributes, at, 'attributes', attrKeys, false);
    const resourceKeys = new Set();
    checkDefList(world.resources, at, 'resources', resourceKeys, true);
    for (const key of resourceKeys) if (attrKeys.has(key)) throw fail('PLUGIN_PACKAGE_INVALID', `${at}: resource key "${key}" collides with attribute`, at + '/resources');

    if (world.property !== undefined) {
      const prop = world.property;
      const pAt = at + '.property';
      if (!isObj(prop)) throw fail('PLUGIN_PACKAGE_INVALID', `${pAt} must be an object`, pAt.replace(/\./g, '/'));
      onlyKeys(prop, ['points', 'attrs'], pAt);
      if (prop.points !== undefined && (!isInt(prop.points) || prop.points < 0 || prop.points > 1000)) throw fail('PLUGIN_PACKAGE_INVALID', `${pAt}.points must be 0..1000`, pAt + '/points');
      if (!Array.isArray(prop.attrs) || prop.attrs.length < 1 || prop.attrs.length > 64) throw fail('PLUGIN_PACKAGE_INVALID', `${pAt}.attrs must contain 1..64 rows`, pAt + '/attrs');
      const seenSlots = new Set();
      for (let i = 0; i < prop.attrs.length; i++) {
        const row = prop.attrs[i];
        const rAt = `${pAt}.attrs[${i}]`;
        if (!isObj(row)) throw fail('PLUGIN_PACKAGE_INVALID', `${rAt} must be an object`, `${pAt}/attrs/${i}`);
        onlyKeys(row, ['attr', 'metaKey'], rAt);
        if (!isStr(row.attr) || !attrKeys.has(row.attr)) throw fail('PLUGIN_PACKAGE_INVALID', `${rAt}.attr references undeclared attribute`, `${pAt}/attrs/${i}/attr`);
        if (row.metaKey !== undefined && (!isStr(row.metaKey) || DECLARED_META_ATTR_KEYS.indexOf(row.metaKey) < 0)) throw fail('PLUGIN_PACKAGE_INVALID', `${rAt}.metaKey is invalid`, `${pAt}/attrs/${i}/metaKey`);
        const slot = row.metaKey || row.attr;
        if (seenSlots.has(slot)) throw fail('PLUGIN_PACKAGE_INVALID', `${rAt}: duplicate slot key "${slot}"`, `${pAt}/attrs/${i}`);
        seenSlots.add(slot);
      }
    }
    if (world.hud !== undefined) {
      const hud = world.hud;
      const hAt = at + '.hud';
      if (!isObj(hud)) throw fail('PLUGIN_PACKAGE_INVALID', `${hAt} must be an object`, hAt.replace(/\./g, '/'));
      onlyKeys(hud, ['attrs', 'resources'], hAt);
      for (const field of ['attrs', 'resources']) {
        const list = hud[field];
        if (list === undefined) continue;
        if (!Array.isArray(list) || list.length > 64 || new Set(list).size !== list.length) throw fail('PLUGIN_PACKAGE_INVALID', `${hAt}.${field} must be unique and at most 64`, `${hAt}/${field}`);
        const allowed = field === 'attrs' ? attrKeys : resourceKeys;
        for (const key of list) if (!allowed.has(key)) throw fail('PLUGIN_PACKAGE_INVALID', `${hAt}.${field}: undeclared key "${key}"`, `${hAt}/${field}/${key}`);
      }
    }

    if (!Array.isArray(world.events) || world.events.length < 2 || world.events.length > DECLARED_LIMITS.maxEvents) {
      throw fail('PLUGIN_PACKAGE_INVALID', `${at}.events must contain 2..5000 entries`, at + '/events');
    }
    const ids = new Map();
    let totalTextBytes = 0;
    const roots = new Map();
    for (let i = 0; i < world.events.length; i++) {
      const event = world.events[i];
      const eAt = `${at}.events[${i}]`;
      const path = `${at}/events/${i}`;
      if (!isObj(event)) throw fail('PLUGIN_PACKAGE_INVALID', `${eAt} must be an object`, path);
      onlyKeys(event, ['id', 'pid', 'content', 'weight', 'years', 'number', 'branchyears', 'jump', 'yes', 'no',
        'type', 'reason', 'ismain', 'site', 'issite', 'profession', 'isprofession', 'talent_id', 'istalent_id', 'deltalent',
        'effects', 'resourceEffects', 'gates', 'resourceGates'], eAt);
      const id = eventIdString(event.id, eAt, 'id');
      const pid = eventIdString(event.pid, eAt, 'pid');
      if (ids.has(id)) throw fail('PLUGIN_PACKAGE_INVALID', `${eAt}.id duplicates event id ${id}`, path + '/id');
      if (!isStr(event.content) || !event.content.trim()) throw fail('PLUGIN_PACKAGE_INVALID', `${eAt}.content must not be empty`, path + '/content');
      totalTextBytes += new TextEncoder().encode(event.content).byteLength;
      if (totalTextBytes > DECLARED_LIMITS.maxTextBytes) throw fail('PLUGIN_PACKAGE_TOO_LARGE', `${at}.events exceed 2 MiB of text`, path + '/content');
      if (!isInt(event.weight) || event.weight < 0 || event.weight > 2147483647) throw fail('PLUGIN_PACKAGE_INVALID', `${eAt}.weight must be non-negative int32`, path + '/weight');
      int32Value(event.years, eAt, 'years');
      if (event.number !== undefined && (!isInt(event.number) || event.number < 0 || event.number > 100)) throw fail('PLUGIN_PACKAGE_INVALID', `${eAt}.number must be 0..100`, path + '/number');
      if (event.branchyears !== undefined && !/^(?:0|[1-9][0-9]{0,8})-(?:0|[1-9][0-9]{0,8})$/.test(event.branchyears)) throw fail('PLUGIN_PACKAGE_INVALID', `${eAt}.branchyears must be min-max`, path + '/branchyears');
      for (const field of ['type', 'ismain']) if (event[field] !== undefined && (!isInt(event[field]) || event[field] < 0 || event[field] > 2)) throw fail('PLUGIN_PACKAGE_INVALID', `${eAt}.${field} must be 0..2`, path + '/' + field);
      for (const field of ['site', 'issite', 'profession', 'isprofession', 'talent_id', 'istalent_id', 'deltalent']) {
        if (event[field] !== undefined && (!isInt(event[field]) || event[field] < 0 || event[field] > 2147483647)) throw fail('PLUGIN_PACKAGE_INVALID', `${eAt}.${field} must be non-negative int32`, path + '/' + field);
      }
      checkDeclaredKeyMap(event.effects, eAt, 'effects', attrKeys);
      checkDeclaredKeyMap(event.resourceEffects, eAt, 'resourceEffects', resourceKeys);
      checkDeclaredGateMap(event.gates, eAt, 'gates', attrKeys);
      checkDeclaredGateMap(event.resourceGates, eAt, 'resourceGates', resourceKeys);
      ids.set(id, event);
      if (id === pid) roots.set(id, (roots.get(id) || 0) + 1);
    }

    // References may point forward, so resolve after the first pass.
    for (let i = 0; i < world.events.length; i++) {
      const event = world.events[i];
      const eAt = `${at}.events[${i}]`;
      if (!ids.has(String(event.pid))) throw fail('PLUGIN_PACKAGE_INVALID', `${eAt}.pid references unknown event ${event.pid}`, `${eAt}/pid`.replace(/\./g, '/'));
      if (event.jump !== undefined) {
        if (!isStr(event.jump) || !/^[1-9][0-9]{0,9}(?:,[1-9][0-9]{0,9})*$/.test(event.jump) || event.jump.length > 4096) throw fail('PLUGIN_PACKAGE_INVALID', `${eAt}.jump must be comma-separated positive ids`, `${eAt}/jump`.replace(/\./g, '/'));
        for (const target of event.jump.split(',')) if (!ids.has(target)) throw fail('PLUGIN_PACKAGE_INVALID', `${eAt}.jump references unknown event ${target}`, `${eAt}/jump`.replace(/\./g, '/'));
      }
      for (const field of ['yes', 'no']) {
        if (event[field] === undefined) continue;
        const target = optionTarget(event[field], eAt, field);
        if (!ids.has(target)) throw fail('PLUGIN_PACKAGE_INVALID', `${eAt}.${field} references unknown event ${target}`, `${eAt}/${field}`.replace(/\./g, '/'));
      }
    }

    if (!roots.size) throw fail('PLUGIN_PACKAGE_INVALID', `${at}: no life root event where id equals pid`, at + '/events');
    const defaultRoot = world.defaultRootId === undefined ? null : eventIdString(world.defaultRootId, at, 'defaultRootId');
    if (defaultRoot !== null) {
      if (!ids.has(defaultRoot)) throw fail('PLUGIN_PACKAGE_INVALID', `${at}.defaultRootId references unknown event`, at + '/defaultRootId');
      if (String(ids.get(defaultRoot).pid) !== defaultRoot) throw fail('PLUGIN_PACKAGE_INVALID', `${at}.defaultRootId must reference a root event`, at + '/defaultRootId');
    }
    const playable = Array.from(roots.keys()).filter((rootId) => {
      const pool = world.events.filter((event) => String(event.pid) === rootId && String(event.id) !== rootId && event.weight >= 1 && Number(event.years) > 0);
      return pool.length >= DECLARED_LIMITS.minPlayableRootEvents;
    });
    if (!playable.length) throw fail('PLUGIN_PACKAGE_INVALID', `${at}: no playable root with at least two future events`, at + '/events');

    if (world.talents !== undefined) {
      if (!Array.isArray(world.talents) || world.talents.length > 256) throw fail('PLUGIN_PACKAGE_INVALID', `${at}.talents must contain at most 256 entries`, at + '/talents');
      const talentIds = new Set();
      for (let i = 0; i < world.talents.length; i++) {
        const talent = world.talents[i];
        const tAt = `${at}.talents[${i}]`;
        const path = `${at}/talents/${i}`;
        if (!isObj(talent)) throw fail('PLUGIN_PACKAGE_INVALID', `${tAt} must be an object`, path);
        const allowedTalentKeys = new Set(['id', 'name', 'content', 'weight', 'hidden', 'str', 'wit', 'mag', 'fam', 'phy', 'lick', 'agi', 'charm']);
        for (const key of Object.keys(talent)) {
          if (!allowedTalentKeys.has(key) && !attrKeys.has(key)) throw fail('PLUGIN_PACKAGE_INVALID', `${tAt}: unknown field "${key}"`, path + '/' + key);
          if (key !== 'id' && key !== 'name' && key !== 'content' && key !== 'weight' && key !== 'hidden') int32Value(talent[key], tAt, key);
        }
        if (!isInt(talent.id) || talent.id < 1 || talent.id > 2147483647) throw fail('PLUGIN_PACKAGE_INVALID', `${tAt}.id must be positive int32`, path + '/id');
        if (talentIds.has(talent.id)) throw fail('PLUGIN_PACKAGE_INVALID', `${tAt}.id duplicates talent id ${talent.id}`, path + '/id');
        talentIds.add(talent.id);
        if (!isStr(talent.name) || !talent.name.trim() || talent.name.length > 128) throw fail('PLUGIN_PACKAGE_INVALID', `${tAt}.name must be 1..128 chars`, path + '/name');
        if (!isStr(talent.content) || talent.content.length > 1000) throw fail('PLUGIN_PACKAGE_INVALID', `${tAt}.content must be at most 1000 chars`, path + '/content');
        if (talent.weight !== undefined && (!isInt(talent.weight) || talent.weight < 0 || talent.weight > 3)) throw fail('PLUGIN_PACKAGE_INVALID', `${tAt}.weight must be 0..3`, path + '/weight');
        if (talent.hidden !== undefined && talent.hidden !== 0) throw fail('PLUGIN_PACKAGE_INVALID', `${tAt}.hidden must be 0 in M4 declarative worlds`, path + '/hidden');
        for (const key of attrKeys) if (talent[key] !== undefined) int32Value(talent[key], tAt, key);
      }
    }
    return {
      localId: world.id, name: world.name, description: world.description || '',
      runtimeVersion: world.runtimeVersion || '1.0.0', saveSchemaVersion: world.saveSchemaVersion || 1,
      defaultRootId: defaultRoot || playable[0] || null, playableRoots: playable, eventCount: world.events.length,
      attrKeys: Array.from(attrKeys), resourceKeys: Array.from(resourceKeys),
    };
  }

  function validateManifest(manifest) {
    if (!isObj(manifest)) throw fail('PLUGIN_MANIFEST_INVALID', 'manifest must be a JSON object', '/');
    onlyKeys(manifest, ['format', 'apiVersion', 'id', 'name', 'description', 'version', 'minSdkVersion', 'permissions', 'network', 'storage', 'worlds', 'ui'], '/');
    if (manifest.format !== C.manifestFormat) throw fail('PLUGIN_MANIFEST_INVALID', 'manifest.format must be "isekai-plugin"', '/format');
    if (manifest.apiVersion !== 2) throw fail('PLUGIN_MANIFEST_INVALID', 'manifest.apiVersion must be 2', '/apiVersion');
    if (!isStr(manifest.id) || !PLUGIN_ID_RE.test(manifest.id)) throw fail('PLUGIN_MANIFEST_INVALID', 'manifest.id is invalid', '/id');
    if (!isStr(manifest.name) || !manifest.name.trim() || manifest.name.length > 128) throw fail('PLUGIN_MANIFEST_INVALID', 'manifest.name must be 1..128 chars', '/name');
    if (manifest.description !== undefined && (!isStr(manifest.description) || manifest.description.length > 500)) throw fail('PLUGIN_MANIFEST_INVALID', 'manifest.description too long', '/description');
    if (!isStr(manifest.version) || !SEMVER_RE.test(manifest.version)) throw fail('PLUGIN_MANIFEST_INVALID', 'manifest.version must be SemVer', '/version');
    if (manifest.minSdkVersion !== undefined && (!isStr(manifest.minSdkVersion) || !SEMVER_RE.test(manifest.minSdkVersion))) throw fail('PLUGIN_MANIFEST_INVALID', 'manifest.minSdkVersion must be SemVer', '/minSdkVersion');
    if (!Array.isArray(manifest.permissions) || new Set(manifest.permissions).size !== manifest.permissions.length) {
      throw fail('PLUGIN_MANIFEST_INVALID', 'manifest.permissions must be a unique array', '/permissions');
    }
    for (const p of manifest.permissions) {
      if (typeof p !== 'string' || WORLD_PERMISSIONS.indexOf(p) < 0) throw fail('PLUGIN_MANIFEST_INVALID', `unknown permission: ${p}`, '/permissions');
    }
    if (manifest.permissions.length > 9) throw fail('PLUGIN_MANIFEST_INVALID', 'too many permissions', '/permissions');
    checkNetwork(manifest);
    checkStorage(manifest);

    const perms = manifest.permissions;
    const hasWorlds = has(manifest, 'worlds');
    const hasUi = has(manifest, 'ui');
    if (hasWorlds !== (perms.indexOf('content:worlds') >= 0)) {
      throw fail('PLUGIN_MANIFEST_INVALID', 'permissions/content:worlds and worlds must exist together', '/permissions');
    }
    if (hasUi !== (perms.indexOf('ui:slots') >= 0)) {
      throw fail('PLUGIN_MANIFEST_INVALID', 'permissions/ui:slots and ui must exist together', '/permissions');
    }
    let worlds = [];
    if (hasWorlds) {
      if (!Array.isArray(manifest.worlds) || manifest.worlds.length < 1 || manifest.worlds.length > C.limits.manifest.maxWorlds) {
        throw fail('PLUGIN_MANIFEST_INVALID', 'worlds must be 1..32 entries', '/worlds');
      }
      const seenLocal = new Set();
      worlds = manifest.worlds.map((w, i) => {
        checkWorld(w, i);
        if (seenLocal.has(w.id)) throw fail('PLUGIN_MANIFEST_INVALID', `duplicate world id: ${w.id}`, `/worlds/${i}/id`);
        seenLocal.add(w.id);
        return w;
      });
      const hasRuntimeWorld = worlds.some((w) => has(w, 'runtime'));
      if (hasRuntimeWorld !== (perms.indexOf('world:runtime') >= 0)) {
        throw fail('PLUGIN_MANIFEST_INVALID', 'world:runtime permission must match runtime worlds', '/permissions');
      }
    } else if (perms.indexOf('world:runtime') >= 0) {
      throw fail('PLUGIN_MANIFEST_INVALID', 'world:runtime requires at least one runtime world', '/permissions');
    }
    if (hasUi) {
      if (!Array.isArray(manifest.ui) || manifest.ui.length < 1 || manifest.ui.length > C.limits.manifest.maxUiContributions) {
        throw fail('PLUGIN_MANIFEST_INVALID', 'ui must be 1..32 entries', '/ui');
      }
      const seenUi = new Set();
      manifest.ui.forEach((item, i) => {
        checkUiItem(item, i);
        if (seenUi.has(item.id)) throw fail('PLUGIN_MANIFEST_INVALID', `duplicate ui id: ${item.id}`, `/ui/${i}/id`);
        seenUi.add(item.id);
      });
    }
    return manifest;
  }

  async function sha256Hex(data) {
    const subtle = (typeof crypto !== 'undefined' && crypto && crypto.subtle) ||
      (typeof globalThis !== 'undefined' && globalThis.crypto && globalThis.crypto.subtle);
    if (!subtle) throw fail('PLUGIN_LIBRARY_ERROR', 'WebCrypto SHA-256 is unavailable');
    const digest = await subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  function bytesOf(input) {
    if (input instanceof Uint8Array) return input;
    if (typeof ArrayBuffer !== 'undefined' && ArrayBuffer.isView(input) && !(input instanceof DataView)) {
      return new Uint8Array(input.buffer, input.byteOffset || 0, input.byteLength);
    }
    if (input instanceof ArrayBuffer) return new Uint8Array(input);
    if (input && typeof ArrayBuffer !== 'undefined' && (input instanceof ArrayBuffer || Object.prototype.toString.call(input) === '[object ArrayBuffer]')) return new Uint8Array(input);
    if (input && input.buffer && (input.buffer instanceof ArrayBuffer || Object.prototype.toString.call(input.buffer) === '[object ArrayBuffer]')) return new Uint8Array(input.buffer, input.byteOffset || 0, input.byteLength);
    throw fail('PLUGIN_PACKAGE_INVALID', 'package input must be bytes');
  }

  function referencedPaths(manifest) {
    const refs = [];
    for (const w of manifest.worlds || []) {
      if (w.runtime) refs.push(w.runtime);
      if (w.data) refs.push(w.data);
      if (w.icon) refs.push(w.icon);
    }
    for (const item of manifest.ui || []) refs.push(item.entry);
    return refs;
  }

  /**
   * Parse + validate a ZIP plugin package fully in memory.
   * @returns {Promise<{descriptor, contents: Map<string, Uint8Array>, worlds: Array<object>}>}
   */
  async function parsePackage(input) {
    const bytes = bytesOf(input);
    if (bytes.length > C.limits.package.maxPackageBytes) {
      throw fail('PLUGIN_PACKAGE_TOO_LARGE', `package is ${bytes.length} bytes; limit is ${C.limits.package.maxPackageBytes}`);
    }
    const unpacked = await Zip.unpack(bytes);
    const contents = new Map();
    const hostBytes = (value) => ArrayBuffer.isView(value) && !(value instanceof DataView)
      ? new Uint8Array(value.buffer, value.byteOffset || 0, value.byteLength) : value;
    for (const entry of unpacked.entries) contents.set(entry.path, hostBytes(entry.data));
    if (!contents.has('manifest.json')) throw fail('PLUGIN_PACKAGE_ENTRY_MISSING', 'root manifest.json is required');
    const manifestBytes = contents.get('manifest.json');
    let manifest;
    try {
      manifest = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(manifestBytes));
    } catch (e) {
      throw fail('PLUGIN_MANIFEST_INVALID', 'manifest.json is not valid UTF-8 JSON');
    }
    validateManifest(manifest);

    const files = [];
    let totalBytes = 0;
    for (const entry of unpacked.entries) {
      const data = contents.get(entry.path);
      const mime = C.mimeForPath(entry.path);
      if (!mime) throw fail('PLUGIN_PACKAGE_TYPE_DENIED', `file type is not allowed: ${entry.path}`, entry.path);
      if (mime === 'text/html' && !UI_ENTRY_RE.test(entry.path)) {
        throw fail('PLUGIN_PACKAGE_TYPE_DENIED', `HTML files are only allowed as ui/*.html entries: ${entry.path}`, entry.path);
      }
      const sha = await sha256Hex(data);
      files.push({ path: entry.path, bytes: data.length, sha256: sha, mime });
      totalBytes += data.length;
    }
    if (totalBytes > C.limits.package.maxTotalBytes) throw fail('PLUGIN_PACKAGE_TOO_LARGE', 'uncompressed total exceeds limit');
    if (files.length > C.limits.package.maxFiles) throw fail('PLUGIN_PACKAGE_TOO_MANY_FILES', 'too many files in package');
    const fileByPath = new Map(files.map((f) => [f.path, f]));
    for (const ref of referencedPaths(manifest)) {
      if (!fileByPath.has(ref)) throw fail('PLUGIN_PACKAGE_ENTRY_MISSING', `manifest references missing file: ${ref}`, ref);
    }
    const declaredWorldIds = new Set();
    for (const w of manifest.worlds || []) {
      if (!w.data) continue;
      let parsedWorld;
      try {
        const raw = contents.get(w.data);
        parsedWorld = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw));
      }
      catch (e) { throw fail('PLUGIN_PACKAGE_INVALID', `${w.data} is not valid UTF-8 JSON`, w.data); }
      const info = validateDeclarativeWorld(parsedWorld, w.id, '/' + w.data);
      declaredWorldIds.add(info.localId);
    }
    if (files.length > 1 && totalBytes > bytes.length * C.limits.package.maxCompressionRatio) {
      throw fail('PLUGIN_PACKAGE_RATIO_EXCEEDED', 'compression ratio exceeds limit');
    }

    const pluginHash = (await sha256Hex(new TextEncoder().encode(manifest.id))).slice(0, 8);
    const canonicalSeen = new Set();
    const worlds = (manifest.worlds || []).map((w) => {
      const worldId = C.canonicalWorldId(pluginHash, w.id);
      if (canonicalSeen.has(worldId)) throw fail('PLUGIN_WORLD_CONFLICT', `canonical world id collision: ${worldId}`);
      canonicalSeen.add(worldId);
      return { worldId, localId: w.id, entry: w, declarative: !!w.data };
    });

    const packageSha256 = await sha256Hex(bytes);
    const descriptor = {
      format: 'isekai-plugin-package',
      formatVersion: 1,
      apiVersion: 2,
      manifest,
      files,
      packageBytes: bytes.length,
      totalBytes,
      packageSha256,
    };
    return { descriptor, contents, worlds, filesByPath: fileByPath, declaredWorldIds };
  }

  const api = Object.freeze({ validateManifest, parsePackage, validateDeclarativeWorld, sha256Hex, referencedPaths });
  if (typeof window !== 'undefined') window.IsekaiPackageLoader = api;
  if (typeof globalThis !== 'undefined') globalThis.IsekaiPackageLoader = api;
})();
