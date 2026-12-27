/**
 * tools/audit-lib/world.mjs
 *
 * Generic world loader for the audit tooling. Resolves any content world
 * (`content/worlds/<id>.json`) to its generated payload (`web/data/<id>.js` or `web/data/<id>.json`,
 * with `web/data/worlds.js` used as the registry for payload globals / metadata) and loads the real
 * engine core (`web/core/engine/engine-core.js`) plus an optional E3 mechanics script in a fresh vm
 * context. Never executes content JSON as code; only whitelisted `web/mechanics/*.js` scripts.
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const WORLD_ID_RE = /^[a-z0-9][a-z0-9_-]*$/;
const MECHANICS_SCRIPT_RE = /^mechanics\/[a-z0-9][a-z0-9_-]{0,63}\.js$/;

export function safeGlobalFor(worldId) {
  return '__WORLD_' + String(worldId).replace(/[^0-9A-Za-z]+/g, '_').toUpperCase() + '__';
}

export function readJson(file, label) {
  if (!fs.existsSync(file)) throw new Error(`${label} 不存在: ${file}`);
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`${label} JSON 解析失败: ${file}: ${e.message}`);
  }
}

export function readWorldRegistry(root) {
  const file = path.join(root, 'web', 'data', 'worlds.js');
  if (!fs.existsSync(file)) return null;
  try {
    const ctx = vm.createContext({ window: {} });
    vm.runInContext(fs.readFileSync(file, 'utf8'), ctx);
    return ctx.window.__WORLDS__ || null;
  } catch (e) {
    return null;
  }
}

/** Read content/worlds/<id>.json. Returns null when absent. */
export function readManifest(root, worldId) {
  const file = path.join(root, 'content', 'worlds', `${worldId}.json`);
  if (!fs.existsSync(file)) return null;
  return { file, rel: `content/worlds/${worldId}.json`, data: readJson(file, `${worldId} 世界 manifest`) };
}

function resolvePayloadFile(root, worldId, registry) {
  const regEntry = registry && registry.worlds ? registry.worlds[worldId] : null;
  const globalName = (regEntry && regEntry.payloadGlobal) || safeGlobalFor(worldId);
  const candidates = [
    { file: path.join(root, 'web', 'data', `${worldId}.js`), kind: 'js', rel: `web/data/${worldId}.js` },
    { file: path.join(root, 'web', 'data', `${worldId}.json`), kind: 'json', rel: `web/data/${worldId}.json` },
  ];
  for (const c of candidates) if (fs.existsSync(c.file)) return { ...c, globalName };
  return { file: null, kind: null, rel: null, globalName };
}

function parsePayloadText(text, kind, globalName, rel) {
  if (kind === 'json') {
    try { return JSON.parse(text); } catch (e) { throw new Error(`${rel} JSON 解析失败: ${e.message}`); }
  }
  const ctx = vm.createContext({ window: {} });
  try { vm.runInContext(text, ctx); } catch (e) { throw new Error(`${rel} 执行失败: ${e.message}`); }
  const payload = ctx.window[globalName];
  if (!payload) throw new Error(`${rel} 未导出 ${globalName}`);
  return payload;
}

/**
 * Load a world by id.
 * Returns {
 *   worldId, manifest, manifestRel, manifestError?, registry, payloadFile, payloadRel, payloadGlobal,
 *   payload, World, Session, world, rootId, attributes, resources, attrKeys, resourceKeys,
 *   mechanicsScript, available, reason?
 * }
 * Throws only on manifest-not-found / bad world id; data/engine load problems are returned via
 * `loadError` so the audit can report them as findings.
 */
export function loadWorldById(root, worldId, opts = {}) {
  if (!WORLD_ID_RE.test(String(worldId || ''))) throw new Error(`非法世界 id: ${worldId}`);
  const manifestInfo = readManifest(root, worldId);
  if (!manifestInfo) throw new Error(`找不到世界 manifest: content/worlds/${worldId}.json`);
  const manifest = manifestInfo.data;
  const registry = readWorldRegistry(root);
  const regEntry = registry && registry.worlds ? registry.worlds[worldId] || null : null;
  const payloadInfo = resolvePayloadFile(root, worldId, registry);
  const out = {
    worldId,
    manifest,
    manifestRel: manifestInfo.rel,
    manifestPath: manifestInfo.file,
    manifestError: null,
    registry,
    registryEntry: regEntry,
    payloadFile: payloadInfo.file,
    payloadRel: payloadInfo.rel,
    payloadGlobal: payloadInfo.globalName,
    payload: null,
    World: null, Session: null, world: null,
    rootId: null,
    attributes: [], resources: [], attrKeys: [], resourceKeys: [],
    mechanicsScript: null,
    available: false,
    reason: '',
    loadError: null,
  };

  const hasEventsDecl = !!(manifest && manifest.events && typeof manifest.events.base === 'string');
  const registrySaysEmpty = regEntry && regEntry.eventCount === 0 && !regEntry.payloadGlobal;
  if (!hasEventsDecl && (manifest.playable === false || registrySaysEmpty || !regEntry || !regEntry.payloadGlobal)) {
    out.reason = `world "${worldId}" 没有事件 payload（playable=${manifest.playable === false ? 'false' : 'n/a'}），跳过事件审查`;
    return out;
  }
  if (!payloadInfo.file) {
    out.loadError = `缺少生成数据 web/data/${worldId}.js 或 web/data/${worldId}.json（先运行 python tools/build_web_data.py data web/data）`;
    return out;
  }
  try {
    const payload = parsePayloadText(fs.readFileSync(payloadInfo.file, 'utf8'), payloadInfo.kind, payloadInfo.globalName, payloadInfo.rel);
    out.payload = payload;

    const ctx = vm.createContext({ window: {} });
    const engineFile = path.join(root, 'web', 'core', 'engine', 'engine-core.js');
    if (!fs.existsSync(engineFile)) throw new Error('缺少引擎文件: web/core/engine/engine-core.js');
    vm.runInContext(fs.readFileSync(engineFile, 'utf8'), ctx);
    const core = ctx.window.IsekaiCore || {};
    if (!core.World || !core.Session) throw new Error('engine-core.js 未导出 World/Session');

    // E3 mechanics script (whitelisted path under web/mechanics/, same rule as mechanics-loader.js).
    const payloadMech = payload && payload.mechanics && typeof payload.mechanics === 'object' ? payload.mechanics : null;
    const manifestMech = manifest && manifest.mechanics && typeof manifest.mechanics === 'object' ? manifest.mechanics : null;
    const spec = payloadMech && payloadMech.script ? payloadMech : (manifestMech && manifestMech.script ? manifestMech : null);
    if (spec) {
      const script = String(spec.script || '');
      const id = String(spec.id || '');
      if (!MECHANICS_SCRIPT_RE.test(script)) throw new Error(`非法 mechanics script 路径: ${script}`);
      if (!id) throw new Error('mechanics.script 需要 mechanics.id');
      const scriptFile = path.join(root, 'web', ...script.split('/'));
      if (!fs.existsSync(scriptFile)) throw new Error(`缺少 mechanics script: web/${script}`);
      vm.runInContext(fs.readFileSync(scriptFile, 'utf8'), ctx);
      const mech = typeof core.getMechanics === 'function' ? core.getMechanics(id) : null;
      if (!mech) throw new Error(`mechanics script ${script} 未注册 "${id}"`);
      const need = Number(spec.minVersion) || 0;
      if (need > 0 && (Number(mech.version) || 0) < need) {
        throw new Error(`mechanics "${id}" version ${mech.version || 0} 低于 minVersion ${need}`);
      }
      out.mechanicsScript = script;
    }

    out.World = core.World;
    out.Session = core.Session;
    const world = new core.World(payload);
    out.world = world;
    out.attributes = Array.isArray(world.attributes) ? world.attributes.map((a) => ({ key: a.key, label: a.label, initial: a.initial, min: a.min, max: a.max })) : [];
    out.resources = Array.isArray(world.resources) ? world.resources.map((r) => ({ key: r.key, label: r.label, initial: r.initial, min: r.min, max: r.max })) : [];
    out.attrKeys = Array.isArray(world.attrKeys) ? world.attrKeys.slice() : [];
    out.resourceKeys = Array.isArray(world.resourceKeys) ? world.resourceKeys.slice() : [];
    const defaultRoot = Number(manifest && manifest.defaultRootId);
    if (opts.rootId != null) out.rootId = Number(opts.rootId);
    else if (Number.isFinite(defaultRoot) && defaultRoot >= 1) out.rootId = defaultRoot;
    else if (Array.isArray(payload.roots) && payload.roots.length) out.rootId = Number(payload.roots[0]);
    else out.rootId = 1000001;
    out.available = true;
  } catch (e) {
    out.loadError = e.message;
  }
  return out;
}
