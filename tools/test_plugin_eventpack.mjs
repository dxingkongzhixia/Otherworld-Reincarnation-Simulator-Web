/**
 * ADR-0115 E4 plugin EventPack test (fast gate step `plugin-eventpack`).
 * Pure Node VM: validates declarative add-only event packs, reserved ID range,
 * pid/world/E2-key checks, conflict/replace/clear lifecycle, registry payload
 * injection + engine World compatibility, and PluginHost permission wiring.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function row(api, fields) {
  const out = new Array(45).fill('');
  out[api.F.pid] = fields.pid;
  out[api.F.content] = fields.content;
  out[api.F.weight] = fields.weight || '100';
  out[api.F.years] = fields.years || '0';
  out[api.F.type] = fields.type || '0';
  out[api.F.ismain] = fields.ismain || '0';
  for (const k of api.ATTR_KEYS) {
    out[api.F[k]] = ifSet(fields[k]);
    out[api.F['less' + k]] = '100000';
    out[api.F['is' + k]] = null;
  }
  return out;
}
function ifSet(v) { return v === undefined || v === null ? '' : String(v); }

function createEnv(basePayload) {
  const ctx = {
    window: {
      addEventListener() {},
      removeEventListener() {},
      __WORLDS__: {
        format: 'isekai-world-registry', version: 1, order: ['demo'],
        worlds: {
          demo: {
            id: 'demo', name: 'Demo', order: 10, playable: true, randomSelectable: true,
            defaultRootId: '100', rootIds: ['100'], eventCount: 2, payloadGlobal: '__WORLD_DEMO__',
            cardAria: 'Demo', cardDescription: '2 events', audio: {}, theme: {},
          },
        },
      },
    },
    console: { log() {}, warn() {}, error() {} },
    Math, JSON, Object, Array, Number, String, Boolean, Set, Map, Promise, Error, Date,
    parseInt, parseFloat, isNaN, setTimeout, clearTimeout,
  };
  ctx.window.window = ctx.window;
  vm.createContext(ctx);
  const files = [
    'web/core/engine/engine-core.js',
    'web/core/content/registry.js',
    'web/plugins/event-pack.js',
    'web/plugins/plugin-host.js',
  ];
  for (const f of files) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  }
  ctx.window.__WORLD_DEMO__ = basePayload;
  return {
    ctx,
    api: ctx.window.IsekaiCore,
    packs: ctx.window.PluginEventPack,
    content: ctx.window.IsekaiContent,
    Host: ctx.window.PluginHost,
  };
}

async function rejectsWithCode(fn, code) {
  let error = null;
  try { await fn(); } catch (e) { error = e; }
  assert.ok(error, 'expected rejection with ' + code);
  assert.equal(error.code, code, 'got ' + error.code + ': ' + error.message);
  return error;
}

async function main() {
  const api = {
    F: null, ATTR_KEYS: null,
  };
  // first load engine to construct compact base rows, then build env
  const probe = { window: {}, console, Math, JSON, Object, Array, Number, String, Boolean, Set, Map, Date, parseInt, parseFloat, isNaN };
  vm.createContext(probe);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'web/core/engine/engine-core.js'), 'utf8'), probe);
  const probeApi = probe.window.IsekaiCore;
  const basePayload = {
    name: 'Demo', world: 'demo', roots: ['100'],
    attributes: [{ key: 'hp', label: '生命', initial: 10 }, { key: 'str', label: '武力', initial: 0 }],
    resources: [{ key: 'energy', label: '能量', initial: 2 }],
    events: {
      100: row(probeApi, { pid: '100', content: 'root', weight: '100', years: '0' }),
      101: row(probeApi, { pid: '100', content: 'year1', weight: '100', years: '1' }),
    },
  };
  const env = createEnv(basePayload);
  const { packs, content, api: core, Host } = env;

  // Constants / permission manifest
  assert.equal(packs.FORMAT, 'isekai-eventpack');
  assert.equal(packs.VERSION, 1);
  assert.equal(packs.RESERVED_MIN, 900000000);
  assert.equal(packs.RESERVED_MAX, 999999999);
  const manifestBase = {
    id: 'example.plugin', name: 'Example', version: '1.0.0', apiVersion: 1, entry: 'plugin.js',
    permissions: ['content:events'],
  };
  assert.equal(Host.validateManifest(manifestBase).ok, true, JSON.stringify(Host.validateManifest(manifestBase).errors));
  assert.equal(Host.validateManifest({ ...manifestBase, permissions: ['read:account'] }).ok, false);

  function validPack(extra) {
    return Object.assign({
      format: 'isekai-eventpack', version: 1, world: 'demo',
      add: [
        {
          id: '900000001', pid: '100', content: '插件事件', weight: '100', years: '1',
          str: '2', author: 'plugin', effects: { hp: 1 }, resourceEffects: { energy: 1 },
          gates: { hp: { min: 1, max: 50 } }, resourceGates: { energy: { min: 0 } },
        },
      ],
    }, extra || {});
  }

  /* 1. Shape validation errors */
  const badShapes = [
    ['not object', null],
    ['bad format', validPack({ format: 'isekai-events-overlay' })],
    ['bad version', validPack({ version: 2 })],
    ['bad world', validPack({ world: 'Bad World' })],
    ['unknown top field', validPack({ patch: [] })],
    ['empty add', validPack({ add: [] })],
    ['missing content', validPack({ add: [{ id: '900000001', pid: '100' }] })],
    ['blank content', validPack({ add: [{ id: '900000001', pid: '100', content: '  ' }] })],
    ['unknown event field', validPack({ add: [{ id: '900000001', pid: '100', content: 'x', typo: '1' }] })],
    ['id below range', validPack({ add: [{ id: '899999999', pid: '100', content: 'x' }] })],
    ['id above range', validPack({ add: [{ id: '1000000000', pid: '100', content: 'x' }] })],
    ['non numeric id', validPack({ add: [{ id: 'abc', pid: '100', content: 'x' }] })],
    ['root event', validPack({ add: [{ id: '900000001', pid: '900000001', content: 'x' }] })],
    ['duplicate ids', validPack({ add: [
      { id: '900000001', pid: '100', content: 'a' }, { id: '900000001', pid: '100', content: 'b' }] })],
    ['bad effects', validPack({ add: [{ id: '900000001', pid: '100', content: 'x', effects: { hp: 'abc' } }] })],
    ['bad gates field', validPack({ add: [{ id: '900000001', pid: '100', content: 'x', gates: { hp: { gte: 1 } } }] })],
    ['bad gates minmax', validPack({ add: [{ id: '900000001', pid: '100', content: 'x', gates: { hp: { min: 5, max: 1 } } }] })],
    ['bad gates empty', validPack({ add: [{ id: '900000001', pid: '100', content: 'x', gates: { hp: {} } }] })],
    ['object scalar', validPack({ add: [{ id: '900000001', pid: '100', content: 'x', str: { a: 1 } }] })],
    ['too long content', validPack({ add: [{ id: '900000001', pid: '100', content: 'x'.repeat(4001) }] })],
    ['too many events', validPack({ add: Array.from({ length: 101 }, (_, i) => ({
      id: String(900000000 + i), pid: '100', content: 'e' + i })) })],
  ];
  for (const [label, pack] of badShapes) {
    const res = packs.validateShape(pack);
    assert.equal(res.ok, false, label);
    assert.ok(res.errors.length > 0, label);
  }
  // valid shape normalized
  const shape = packs.validateShape(validPack());
  assert.equal(shape.ok, true);
  assert.equal(shape.pack.version, 1);
  assert.equal(shape.pack.add[0].id, '900000001');
  // version omitted defaults valid (format requirement is explicit)
  const noVersion = validPack();
  delete noVersion.version;
  assert.equal(packs.validateShape(noVersion).ok, true);

  /* 2. Semantic validation against world */
  assert.equal(packs.validateForWorld(shape.pack, basePayload, []).ok, true);
  const badRef = validPack({ add: [{ id: '900000001', pid: '555555', content: 'x' }] });
  const badRefCheck = packs.validateForWorld(packs.validateShape(badRef).pack, basePayload, []);
  assert.equal(badRefCheck.ok, false);
  assert.ok(badRefCheck.errors.some((e) => e.path === '/add/0/pid'));
  // same-pack parent is allowed
  const chain = validPack({ add: [
    { id: '900000001', pid: '100', content: 'a' },
    { id: '900000002', pid: '900000001', content: 'b' },
  ] });
  assert.equal(packs.validateForWorld(packs.validateShape(chain).pack, basePayload, []).ok, true);
  // undeclared E2 keys
  const badE2 = validPack({ add: [{ id: '900000001', pid: '100', content: 'x',
    effects: { missing: 1 }, resourceEffects: { nope: 1 } }] });
  const badE2Check = packs.validateForWorld(packs.validateShape(badE2).pack, basePayload, []);
  assert.equal(badE2Check.ok, false);
  assert.ok(badE2Check.errors.some((e) => e.path === '/add/0/effects/missing'));
  assert.ok(badE2Check.errors.some((e) => e.path === '/add/0/resourceEffects/nope'));
  // base conflict (simulate reserved id already in base)
  const baseConflict = { ...basePayload, events: { ...basePayload.events, 900000001: basePayload.events[101] } };
  const conflictCheck = packs.validateForWorld(shape.pack, baseConflict, []);
  assert.equal(conflictCheck.ok, false);
  assert.ok(conflictCheck.errors[0].conflict);

  // mechanics.attrs (E1/E3) are the engine's attribute definitions when
  // payload.attributes is omitted. EventPack validation must follow that.
  const mechPayload = {
    name: 'Demo', world: 'demo', roots: ['100'], mechanics: { id: 'demo_mech' },
    events: {
      100: row(probeApi, { pid: '100', content: 'root', weight: '100', years: '0' }),
      101: row(probeApi, { pid: '100', content: 'year1', weight: '100', years: '1' }),
    },
  };
  const mechEnv = createEnv(mechPayload);
  mechEnv.api.registerMechanics('demo_mech', {
    attrs: [{ key: 'hp', label: '生命', initial: 10 }, { key: 'str', label: '武力', initial: 0 }],
  });
  const mechPack = {
    format: 'isekai-eventpack', version: 1, world: 'demo',
    add: [{
      id: '900000010', pid: '100', content: '机制属性事件', weight: '100', years: '1',
      effects: { hp: 2 }, gates: { str: { min: 1 } },
    }],
  };
  const mechShape = mechEnv.packs.validateShape(mechPack);
  assert.equal(mechShape.ok, true, JSON.stringify(mechShape.errors));
  assert.equal(mechEnv.packs.validateForWorld(mechShape.pack, mechPayload, []).ok, true);
  const mechBad = JSON.parse(JSON.stringify(mechPack));
  mechBad.add[0].effects = { not_declared: 1 };
  const mechBadShape = mechEnv.packs.validateShape(mechBad);
  const mechBadCheck = mechEnv.packs.validateForWorld(mechBadShape.pack, mechPayload, []);
  assert.equal(mechBadCheck.ok, false);
  assert.ok(mechBadCheck.errors.some((e) => e.path === '/add/0/effects/not_declared'));
  assert.equal(mechEnv.packs.setPluginPack('pm', mechPack).ok, true);
  const mechWorld = new mechEnv.api.World(mechEnv.content.payload('demo'));
  assert.deepEqual(Array.from(mechWorld.attrKeys), ['hp', 'str']);
  const mechRec = mechWorld.get('900000010');
  assert.equal(mechRec.attrEffectFor('hp'), 2);
  assert.equal(mechRec.attrGateMin('str'), 1);
  assert.equal(mechEnv.packs.clearPluginPack('pm'), true);

  // Host eventpack.set asks the E3 loader to register the world's mechanics
  // before validation, so mechanics-only attribute keys resolve even before
  // the player selects that world.
  const latePayload = { ...mechPayload, mechanics: { id: 'late_mech' } };
  const lateEnv = createEnv(latePayload);
  let loadedMechanics = 0;
  lateEnv.ctx.window.IsekaiMechanicsLoader = {
    async ensureForPayload(payload) {
      loadedMechanics += 1;
      assert.equal(payload, latePayload);
      lateEnv.api.registerMechanics('late_mech', {
        attrs: [{ key: 'mana', label: '魔力', initial: 3 }],
      });
      return true;
    },
  };
  const latePack = {
    format: 'isekai-eventpack', version: 1, world: 'demo',
    add: [{ id: '900000011', pid: '100', content: '晚加载机制事件', weight: '100', years: '1', effects: { mana: 1 } }],
  };
  const lateHost = new lateEnv.Host({
    manifest: { ...manifestBase, id: 'late.plugin', permissions: ['content:events'] }, code: '', context: {},
  });
  const lateSet = await lateHost._handleRequest({ method: 'eventpack.set', payload: latePack });
  assert.equal(lateSet.ok, true);
  assert.equal(lateSet.pluginId, 'late.plugin');
  assert.equal(loadedMechanics, 1);
  assert.equal(lateEnv.packs.getPluginPack('late.plugin').add[0].effects.mana, 1);
  lateHost.stop();
  assert.equal(lateEnv.packs.getPluginPack('late.plugin'), null);

  /* 3. set / replace / conflict / clear lifecycle + registry injection */
  assert.equal(content.rawPayload('demo'), basePayload);
  assert.equal(content.payload('demo'), basePayload, 'no packs: payload returns raw object');
  const set1 = packs.setPluginPack('p1', validPack());
  assert.equal(set1.ok, true);
  assert.equal(set1.events, 1);
  assert.equal(packs._activeCount(), 1);
  assert.equal(packs.getPluginPack('p1').add[0].id, '900000001');
  const merged = content.payload('demo');
  assert.notEqual(merged, basePayload);
  assert.equal(Object.keys(basePayload.events).length, 2, 'base payload must not be mutated');
  assert.ok(merged.events['900000001']);
  assert.equal(merged.events['900000001'].length, 49, 'E2 extras append 45..48 columns');
  assert.equal(core.toInt(JSON.parse(merged.events['900000001'][45]).hp), 1);
  assert.equal(core.toInt(JSON.parse(merged.events['900000001'][46]).energy), 1);
  // engine World can parse merged payload and expose plugin event + E2 maps
  const world = new core.World(merged);
  assert.equal(world.events.size, 3);
  const pluginRec = world.get('900000001');
  assert.equal(pluginRec.content, '插件事件');
  assert.equal(pluginRec.str, undefined); // Rec.str doesn't exist; deltaByKey is the API
  assert.equal(pluginRec.deltaByKey('str'), 2);
  assert.equal(pluginRec.attrEffectFor('hp'), 1);
  assert.equal(pluginRec.resourceEffectFor('energy'), 1);
  assert.equal(pluginRec.attrGateMin('hp'), 1);
  assert.equal(pluginRec.attrGateMax('hp'), 50);
  assert.equal(pluginRec.resourceGateMin('energy'), 0);
  assert.equal(pluginRec.lessForByKey('str'), 100000);
  assert.equal(pluginRec.isForByKey('str'), -2147483648);
  assert.equal(pluginRec.author, 'plugin');

  // conflict with another plugin
  const conflictErr = await rejectsWithCode(async () => {
    packs.setPluginPack('p2', validPack({ add: [{ id: '900000001', pid: '100', content: 'overlap' }] }));
  }, 'EVENTPACK_CONFLICT');
  assert.ok(conflictErr.details.errors.some((e) => e.conflict === true));
  assert.equal(packs._activeCount(), 1);
  // p2 with distinct id works; order deterministic
  packs.setPluginPack('p2', validPack({ add: [{ id: '900000002', pid: '101', content: 'p2 event' }] }));
  assert.equal(packs._activeCount(), 2);
  const merged2 = content.payload('demo');
  assert.ok(merged2.events['900000001'] && merged2.events['900000002']);
  assert.deepEqual(packs.listPluginPacks().map((p) => p.pluginId).sort(), ['p1', 'p2']);
  // p1 can replace its own pack with same id (not treated as conflict with itself)
  assert.equal(packs.setPluginPack('p1', validPack({ add: [{ id: '900000001', pid: '101', content: 'p1 replaced' }] })).ok, true);
  assert.equal(world.events.size > 0, true);
  // p1 replacing with p2's id conflicts
  await rejectsWithCode(async () => {
    packs.setPluginPack('p1', validPack({ add: [{ id: '900000002', pid: '100', content: 'steal' }] }));
  }, 'EVENTPACK_CONFLICT');
  // original p1 pack remains after failed replace
  assert.equal(packs.getPluginPack('p1').add[0].content, 'p1 replaced');

  // invalid pack errors
  await rejectsWithCode(() => packs.setPluginPack('bad', validPack({ add: [{ id: '900000003', pid: '555555', content: 'x' }] })), 'EVENTPACK_INVALID');
  await rejectsWithCode(() => packs.setPluginPack('bad', validPack({ world: 'missing' })), 'EVENTPACK_WORLD_NOT_FOUND');
  assert.equal(packs._activeCount(), 2);

  // clear
  assert.equal(packs.clearPluginPack('p1'), true);
  assert.equal(packs.clearPluginPack('p1'), false);
  assert.ok(content.payload('demo').events['900000002']);
  assert.equal(content.payload('demo').events['900000001'], undefined);
  assert.equal(packs.clearPluginPack('p2'), true);
  assert.equal(content.payload('demo'), basePayload, 'cleared all: payload returns raw object again');

  // no content registry -> EVENTPACK_UNAVAILABLE (use isolated env)
  const isolated = createEnv(basePayload);
  delete isolated.content;
  delete isolated.ctx.window.IsekaiContent;
  await rejectsWithCode(() => isolated.packs.setPluginPack('p', validPack()), 'EVENTPACK_UNAVAILABLE');

  /* 4. PluginHost request wiring + permission + stop clears pack */
  const hostNoPerm = new Host({
    manifest: { ...manifestBase, permissions: [] }, code: '', context: {},
  });
  assert.equal(Host.validateManifest({ ...manifestBase, permissions: [] }).ok, true);
  const denied = await rejectsWithCode(
    () => hostNoPerm._handleRequest({ method: 'eventpack.set', payload: validPack() }),
    'PERMISSION_DENIED');
  assert.ok(/content:events/.test(denied.message));
  assert.equal(packs._activeCount(), 0);

  const host = new Host({
    manifest: { ...manifestBase, permissions: ['content:events'] }, code: '', context: {},
  });
  const hostSet = await host._handleRequest({ method: 'eventpack.set', payload: validPack() });
  assert.equal(hostSet.ok, true);
  assert.equal(hostSet.world, 'demo');
  assert.equal(packs._activeCount(), 1);
  assert.equal(host._eventPackActive, true);
  const hostClear = await host._handleRequest({ method: 'eventpack.clear', payload: {} });
  assert.deepEqual(JSON.parse(JSON.stringify(hostClear)), { ok: true });
  assert.equal(packs._activeCount(), 0);
  assert.equal(host._eventPackActive, false);
  await host._handleRequest({ method: 'eventpack.set', payload: validPack() });
  assert.equal(packs._activeCount(), 1);
  host.stop();
  assert.equal(packs._activeCount(), 0, 'host.stop() must clear the plugin event pack');
  assert.equal(host._eventPackActive, false);
  // unsupported method still rejected
  await rejectsWithCode(() => host._handleRequest({ method: 'eventpack.patch', payload: {} }), 'PLUGIN_METHOD_UNSUPPORTED');

  // Plugin storage initial snapshot + persistence callbacks + quota check.
  const storageChanges = [];
  const storageHost = new Host({
    manifest: {
      ...manifestBase, id: 'storage.plugin', permissions: ['storage'],
      storage: { quotaBytes: 100 },
    },
    code: '',
    context: {},
    initialStorage: { counter: { n: 2 } },
    onStorageChange: async (id, data) => {
      storageChanges.push({ id, data: JSON.parse(JSON.stringify(data)) });
    },
  });
  const seededGet = await storageHost._handleRequest({ method: 'storage.get', payload: { key: 'counter' } });
  assert.equal(JSON.stringify(seededGet), '{"key":"counter","value":{"n":2}}');
  await storageHost._handleRequest({ method: 'storage.set', payload: { key: 'counter', value: { n: 3 } } });
  assert.equal(storageChanges[0].id, 'storage.plugin');
  assert.equal(JSON.stringify(storageChanges[0].data), '{"counter":{"n":3}}');
  await storageHost._handleRequest({ method: 'storage.delete', payload: { key: 'counter' } });
  assert.equal(JSON.stringify(storageChanges[1].data), '{}');
  assert.equal((await storageHost._handleRequest({ method: 'storage.get', payload: { key: 'counter' } })).value, null);
  const changeCount = storageChanges.length;
  await rejectsWithCode(
    () => storageHost._handleRequest({ method: 'storage.set', payload: { key: 'big', value: 'x'.repeat(200) } }),
    'PLUGIN_QUOTA_EXCEEDED');
  assert.equal(storageChanges.length, changeCount, 'quota rejection must not persist or mutate');

  /* 5. ADR-0123: EventPack persists in plugin_state, survives reload, and is
     re-registered before packsReady / plugin iframe startup. */
  const mgrEnv = createEnv(basePayload);
  vm.runInContext(
    fs.readFileSync(path.join(ROOT, 'web/plugins/plugin-manager.js'), 'utf8'),
    mgrEnv.ctx,
    { filename: 'plugin-manager.js' }
  );
  const PluginManager = mgrEnv.ctx.window.PluginManager;
  assert.ok(PluginManager);
  const managerStore = {
    states: {},
    async loadPluginState(id) { return this.states[id] || null; },
    async savePluginState(id, state) { this.states[id] = JSON.parse(JSON.stringify(state)); },
  };
  const sourceMap = {};
  const managerSources = {
    async put(id, source) { sourceMap[id] = JSON.parse(JSON.stringify(source)); },
    async get(id) { return sourceMap[id] ? JSON.parse(JSON.stringify(sourceMap[id])) : null; },
    async delete(id) { delete sourceMap[id]; },
  };
  let registerOnStart = true;
  const managerHosts = [];
  const managerHostFactory = (options) => {
    const fakeHost = {
      options,
      started: 0,
      stopped: 0,
      async start() {
        this.started += 1;
        if (registerOnStart && typeof options.onEventPackChange === 'function') {
          const pack = {
            format: 'isekai-eventpack', version: 1, world: 'demo',
            add: [{ id: '900000020', pid: '100', content: 'persisted event', weight: '100', years: '1' }],
          };
          mgrEnv.packs.setPluginPack(options.manifest.id, pack);
          await options.onEventPackChange(options.manifest.id, mgrEnv.packs.getPluginPack(options.manifest.id));
        }
        return this;
      },
      stop() { this.stopped += 1; },
    };
    managerHosts.push(fakeHost);
    return fakeHost;
  };
  const managerManifest = { ...manifestBase, id: 'persist.plugin', permissions: ['content:events'] };
  const managerA = PluginManager.create({
    store: managerStore, sourceStore: managerSources, hostFactory: managerHostFactory,
  });
  await managerA.install({ manifest: managerManifest, code: '/* persist */' });
  await managerA.enable('persist.plugin');
  assert.equal(mgrEnv.packs._activeCount(), 1);
  const savedPackState = managerStore.states['isekai.plugin-manager'].state.plugins[0];
  assert.equal(savedPackState.eventPack.add[0].id, '900000020');
  assert.equal(savedPackState.eventPack.add[0].content, 'persisted event');

  // Reload simulation: no code registers the pack this time; restore must bring
  // the persisted pack back before signalling packsReady.
  mgrEnv.packs.clearPluginPack('persist.plugin');
  assert.equal(mgrEnv.packs._activeCount(), 0);
  registerOnStart = false;
  let packsReadyCalls = 0;
  const managerB = PluginManager.create({
    store: managerStore, sourceStore: managerSources, hostFactory: managerHostFactory,
    onPacksReady: () => { packsReadyCalls += 1; },
  });
  await managerB.restore();
  assert.equal(packsReadyCalls, 1);
  assert.equal(mgrEnv.packs.getPluginPack('persist.plugin').add[0].content, 'persisted event');
  assert.equal(managerB.get('persist.plugin').enabled, true);
  const mergedPersisted = mgrEnv.content.payload('demo');
  assert.ok(mergedPersisted.events['900000020']);
  assert.equal(managerStore.states['isekai.plugin-manager'].state.plugins[0].eventPack.add[0].id, '900000020');

  await managerB.disable('persist.plugin');
  assert.equal(mgrEnv.packs.getPluginPack('persist.plugin'), null);
  const disabledState = managerStore.states['isekai.plugin-manager'].state.plugins[0];
  assert.equal(disabledState.enabled, false);
  assert.equal(disabledState.eventPack, undefined, 'disable clears the persisted event pack');
  assert.equal(mgrEnv.content.payload('demo'), basePayload);

  console.log('PLUGIN EVENTPACK TEST PASS');
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
});
