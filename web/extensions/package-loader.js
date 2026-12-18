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
    if (input instanceof ArrayBuffer) return new Uint8Array(input);
    if (input && input.buffer instanceof ArrayBuffer) return new Uint8Array(input.buffer, input.byteOffset || 0, input.byteLength);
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
    for (const entry of unpacked.entries) contents.set(entry.path, entry.data);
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
      const mime = C.mimeForPath(entry.path);
      if (!mime) throw fail('PLUGIN_PACKAGE_TYPE_DENIED', `file type is not allowed: ${entry.path}`, entry.path);
      if (mime === 'text/html' && !UI_ENTRY_RE.test(entry.path)) {
        throw fail('PLUGIN_PACKAGE_TYPE_DENIED', `HTML files are only allowed as ui/*.html entries: ${entry.path}`, entry.path);
      }
      const sha = await sha256Hex(entry.data);
      files.push({ path: entry.path, bytes: entry.data.length, sha256: sha, mime });
      totalBytes += entry.data.length;
    }
    if (totalBytes > C.limits.package.maxTotalBytes) throw fail('PLUGIN_PACKAGE_TOO_LARGE', 'uncompressed total exceeds limit');
    if (files.length > C.limits.package.maxFiles) throw fail('PLUGIN_PACKAGE_TOO_MANY_FILES', 'too many files in package');
    const fileByPath = new Map(files.map((f) => [f.path, f]));
    for (const ref of referencedPaths(manifest)) {
      if (!fileByPath.has(ref)) throw fail('PLUGIN_PACKAGE_ENTRY_MISSING', `manifest references missing file: ${ref}`, ref);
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
      return { worldId, localId: w.id, entry: w };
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
    return { descriptor, contents, worlds, filesByPath: fileByPath };
  }

  const api = Object.freeze({ validateManifest, parsePackage, sha256Hex, referencedPaths });
  if (typeof window !== 'undefined') window.IsekaiPackageLoader = api;
  if (typeof globalThis !== 'undefined') globalThis.IsekaiPackageLoader = api;
})();
