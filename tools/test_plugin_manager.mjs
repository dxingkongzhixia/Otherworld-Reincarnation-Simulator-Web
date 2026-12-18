import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ctx = { window: {}, console, setTimeout, clearTimeout, URL, document: {} };
vm.createContext(ctx);
for (const f of ['web/plugins/plugin-host.js', 'web/plugins/plugin-manager.js']) {
  vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
}
const PluginManager = ctx.window.PluginManager;
assert.ok(PluginManager);

function validManifest() {
  return {
    id: 'example.plugin',
    name: 'Example',
    version: '1.0.0',
    apiVersion: 1,
    entry: 'plugin.js',
    permissions: ['read:session', 'write:ui', 'storage'],
    storage: { quotaBytes: 4096 },
  };
}

function fakeStore() {
  const states = {};
  return {
    states,
    saves: 0,
    async savePluginState(id, state) { states[id] = JSON.parse(JSON.stringify(state)); this.saves++; },
    async loadPluginState(id) { return states[id] || null; },
  };
}

const hosts = [];
function fakeHostFactory(options) {
  const host = {
    options,
    started: 0,
    stopped: 0,
    async start() { this.started++; return this; },
    stop() { this.stopped++; },
  };
  hosts.push(host);
  return host;
}

function fakeSourceStore() {
  const sources = {};
  return {
    sources,
    async put(id, source) { sources[id] = JSON.parse(JSON.stringify(source)); },
    async get(id) { return sources[id] || null; },
    async delete(id) { delete sources[id]; },
    async list() { return Object.keys(sources); },
  };
}

async function main() {
  const store = fakeStore();
  const sourceStore = fakeSourceStore();
  let approved = true;
  const manager = PluginManager.create({
    store,
    sourceStore,
    hostFactory: fakeHostFactory,
    confirmInstall: () => approved,
  });

  await assert.rejects(manager.install({ manifest: { ...validManifest(), id: '../bad' }, code: '' }), (e) => e.code === 'VALIDATION_FAILED');
  approved = false;
  await assert.rejects(manager.install({ manifest: validManifest(), code: '' }), (e) => e.code === 'PERMISSION_DENIED');
  approved = true;

  await manager.install({ manifest: validManifest(), code: '/* plugin */' });
  assert.equal(manager.list().length, 1);
  assert.equal(store.saves, 1);
  assert.equal(manager.get('example.plugin').enabled, false);
  assert.equal(sourceStore.sources['example.plugin'].code, '/* plugin */');
  assert.equal(store.states['isekai.plugin-manager'].state.plugins[0].code, undefined);

  await manager.enable('example.plugin');
  assert.equal(manager.get('example.plugin').enabled, true);
  assert.equal(hosts[0].started, 1);
  assert.equal(store.saves, 2);

  await manager.disable('example.plugin');
  assert.equal(manager.get('example.plugin').enabled, false);
  assert.equal(hosts[0].stopped, 1);

  const restored = PluginManager.create({ store, sourceStore, hostFactory: fakeHostFactory });
  await restored.restore();
  assert.equal(restored.list().length, 1);
  assert.equal(restored.get('example.plugin').code, '/* plugin */');
  await restored.enable('example.plugin');
  assert.equal(restored.get('example.plugin').enabled, true);
  assert.equal(hosts[1].started, 1);

  await restored.uninstall('example.plugin');
  assert.equal(restored.list().length, 0);
  assert.equal(hosts[1].stopped, 1);
  assert.equal(store.states['isekai.plugin-manager'].state.plugins.length, 0);
  assert.equal(sourceStore.sources['example.plugin'], undefined);

  await assert.rejects(restored.enable('missing'), (e) => e.code === 'NOT_FOUND');
  await restored.install({ manifest: validManifest(), code: '/* again */' });
  await assert.rejects(
    restored.install({ manifest: validManifest(), code: '/* again */' }),
    (e) => e.code === 'VALIDATION_FAILED'
  );

  await restored.uninstall('example.plugin');
  await restored.installFromFiles([
    { name: 'manifest.json', text: async () => JSON.stringify(validManifest()) },
    { name: 'plugin.js', text: async () => '/* from files */' },
  ]);
  assert.equal(restored.get('example.plugin').code, '/* from files */');
  assert.equal(sourceStore.sources['example.plugin'].code, '/* from files */');

  // Auto-resume: plugins enabled before reload come back enabled with a host.
  {
    const resumeStore = fakeStore();
    const resumeSources = fakeSourceStore();
    const resumeHosts = [];
    const resumeFactory = (options) => {
      const host = {
        options,
        started: 0,
        stopped: 0,
        async start() { this.started++; return this; },
        stop() { this.stopped++; },
      };
      resumeHosts.push(host);
      return host;
    };
    const first = PluginManager.create({ store: resumeStore, sourceStore: resumeSources, hostFactory: resumeFactory });
    await first.install({ manifest: validManifest(), code: '/* resume */' });
    await first.enable('example.plugin');
    assert.equal(resumeHosts.length, 1);
    assert.equal(resumeStore.states['isekai.plugin-manager'].state.plugins[0].enabled, true);

    const second = PluginManager.create({ store: resumeStore, sourceStore: resumeSources, hostFactory: resumeFactory });
    await second.restore();
    assert.equal(second.get('example.plugin').enabled, true, 'enabled plugin should auto-resume on restore');
    assert.equal(resumeHosts.length, 2);
    assert.equal(resumeHosts[1].started, 1);
    assert.equal(resumeHosts[1].options.manifest.id, 'example.plugin');
    assert.equal(resumeHosts[1].options.code, '/* resume */');
    assert.equal(second.get('example.plugin').host, resumeHosts[1]);

    const third = PluginManager.create({ store: resumeStore, sourceStore: resumeSources, hostFactory: resumeFactory, autoResume: false });
    await third.restore();
    assert.equal(third.get('example.plugin').enabled, false, 'autoResume:false must not start a host');
    assert.equal(resumeHosts.length, 2);

    await second.uninstall('example.plugin');
    assert.equal(resumeHosts[1].stopped, 1);
  }

  // File-import edge cases: no crash from missing files; coded errors + lastError.
  {
    const emptyManager = PluginManager.create({ store: fakeStore(), sourceStore: fakeSourceStore(), hostFactory: fakeHostFactory });
    await assert.rejects(emptyManager.installFromFiles([]), (e) => e.code === 'VALIDATION_FAILED');
    assert.equal(emptyManager.lastError.code, 'VALIDATION_FAILED');
    await assert.rejects(emptyManager.installFromFiles([undefined, undefined]), (e) => e.code === 'VALIDATION_FAILED');
    await assert.rejects(emptyManager.installFromJson('{bad json', '/* x */'), (e) => e.code === 'VALIDATION_FAILED');
    assert.equal(emptyManager.lastError.code, 'VALIDATION_FAILED');
    assert.equal(emptyManager.list().length, 0);
  }

  // Invalid manifests record structured errors so the panel can show the paths.
  {
    const badManager = PluginManager.create({ store: fakeStore(), hostFactory: fakeHostFactory });
    await assert.rejects(badManager.install({ manifest: { ...validManifest(), id: '../bad' }, code: '' }), (e) => e.code === 'VALIDATION_FAILED');
    assert.equal(badManager.lastError.code, 'VALIDATION_FAILED');
    assert.ok(Array.isArray(badManager.lastError.errors) && badManager.lastError.errors.some((e) => e.path === '/id'));
    assert.equal(badManager.list().length, 0);
  }

  // ADR-0123: plugin storage persists in plugin_state and is handed back to
  // the host on restore (initialStorage), keeping the quota/state contract.
  {
    const storageStore = fakeStore();
    const storageSources = fakeSourceStore();
    const storageHosts = [];
    const storageFactory = (options) => {
      const host = {
        options,
        started: 0,
        stopped: 0,
        async start() {
          this.started++;
          if (typeof options.onStorageChange === 'function') {
            await options.onStorageChange('example.plugin', { counter: { n: 7 } });
          }
          return this;
        },
        stop() { this.stopped++; },
      };
      storageHosts.push(host);
      return host;
    };
    const first = PluginManager.create({ store: storageStore, sourceStore: storageSources, hostFactory: storageFactory });
    await first.install({ manifest: validManifest(), code: '/* storage */' });
    await first.enable('example.plugin');
    assert.equal(storageHosts.length, 1);
    assert.deepEqual(storageStore.states['isekai.plugin-manager'].state.plugins[0].storage, { counter: { n: 7 } });

    const secondHosts = [];
    const secondFactory = (options) => {
      const host = {
        options,
        started: 0,
        stopped: 0,
        async start() { this.started++; return this; },
        stop() { this.stopped++; },
      };
      secondHosts.push(host);
      return host;
    };
    const second = PluginManager.create({ store: storageStore, sourceStore: storageSources, hostFactory: secondFactory });
    await second.restore();
    assert.equal(secondHosts.length, 1);
    assert.equal(secondHosts[0].started, 1);
    assert.equal(JSON.stringify(secondHosts[0].options.initialStorage), '{"counter":{"n":7}}');
    assert.equal(JSON.stringify(second.get('example.plugin').storage), '{"counter":{"n":7}}');
  }

  // ADR-0123: a source record whose manifest no longer matches the persisted
  // install manifest is refused before any host starts.
  {
    const mismatchStore = fakeStore();
    const mismatchSources = fakeSourceStore();
    const managerA = PluginManager.create({ store: mismatchStore, sourceStore: mismatchSources, hostFactory: fakeHostFactory });
    await managerA.install({ manifest: validManifest(), code: '/* trusted */' });
    mismatchSources.sources['example.plugin'].manifest = { ...validManifest(), name: 'Tampered' };
    const mismatchHosts = [];
    const managerB = PluginManager.create({
      store: mismatchStore,
      sourceStore: mismatchSources,
      hostFactory: (options) => {
        mismatchHosts.push(options);
        return { options, async start() { return this; }, stop() {} };
      },
    });
    await managerB.restore();
    assert.equal(managerB.get('example.plugin').enabled, false);
    assert.equal(managerB.get('example.plugin').error.code, 'PLUGIN_MANIFEST_MISMATCH');
    await assert.rejects(managerB.enable('example.plugin'), (e) => e.code === 'PLUGIN_MANIFEST_MISMATCH');
    assert.equal(mismatchHosts.length, 0, 'manifest-mismatched source must never start a host');
  }

  console.log('PLUGIN MANAGER TEST PASS');
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
});
