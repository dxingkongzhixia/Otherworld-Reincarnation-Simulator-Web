#!/usr/bin/env node
/**
 * ADR-0125 M2: plugin v2 package parser (ZIP/limits/manifest) + PluginLibrary
 * (fake-indexeddb persistence/scopes/permissions/storage/versions) + WorldDirectory.
 * Fast, no browser. Real browser panel E2E lives in test_extensions_browser.mjs.
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WORKSPACE_TMP = process.env.ISEKAI_DEPS_ROOT || path.resolve(ROOT, '..', '_tmp');
const STORE_DEPS = process.env.STORE_DEPS || path.join(WORKSPACE_TMP, 'sqlite-wasm-validation');
const req = createRequire(path.join(STORE_DEPS, 'package.json'));
const fakeIDB = req('fake-indexeddb');

function normalize(v) { return JSON.parse(JSON.stringify(v)); }

function makeContext(factory) {
  const ctx = {
    window: {}, console, setTimeout, clearTimeout, Date, Math, JSON, Object, Array, Number, String,
    Boolean, Set, Map, Promise, Error, parseInt, parseFloat, isNaN,
    Uint8Array, Uint32Array, ArrayBuffer, DataView, TextEncoder, TextDecoder, Blob, Response,
    DecompressionStream, crypto: globalThis.crypto, URL: globalThis.URL,
    indexedDB: factory || new fakeIDB.IDBFactory(),
  };
  vm.createContext(ctx);
  for (const file of [
    'web/extensions/contract.js', 'web/extensions/zip.js', 'web/extensions/package-loader.js',
    'web/extensions/library.js', 'web/extensions/directory.js',
  ]) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), ctx, { filename: file });
  }
  return ctx;
}

async function expectCode(fn, code, label) {
  await assert.rejects(async () => fn(), (err) => {
    assert.equal(err.code, code, `${label || ''}: expected ${code}, got ${err.code} (${err.message})`);
    return true;
  });
}

function expectSyncCode(fn, code, label) {
  assert.throws(fn, (err) => {
    assert.equal(err.code, code, `${label || ''}: expected ${code}, got ${err.code} (${err.message})`);
    return true;
  });
}

function makeZip(ctx, entries) {
  const crc32 = ctx.window.IsekaiZip.crc32;
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.path, 'utf8');
    const data = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(String(entry.data), 'utf8');
    const method = entry.method !== undefined ? entry.method : (entry.store ? 0 : 8);
    let comp = method === 8 ? zlib.deflateRawSync(data) : data;
    if (entry.corrupt) { comp = Buffer.from(comp); comp[comp.length - 1] ^= 0xFF; }
    const crc = entry.badCrc ? ((crc32(data) ^ 1) >>> 0) : crc32(data);
    const flags = entry.flags || 0;
    const external = entry.externalAttrs || 0;
    const declaredUncomp = entry.declaredUncomp !== undefined ? entry.declaredUncomp : data.length;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comp.length, 18);
    local.writeUInt32LE(declaredUncomp, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, name, comp);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(flags, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(comp.length, 20);
    central.writeUInt32LE(declaredUncomp, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(external >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, name);
    offset += local.length + name.length + comp.length;
  }
  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);
  return Buffer.concat([...localParts, centralBuf, eocd]);
}

function clone(v) { return JSON.parse(JSON.stringify(v)); }

function baseManifest(overrides) {
  const m = {
    format: 'isekai-plugin',
    apiVersion: 2,
    id: 'author.example',
    name: '示例扩展',
    version: '1.0.0',
    permissions: ['content:worlds', 'world:runtime', 'storage', 'ui:slots'],
    storage: { quotaBytes: 4096 },
    worlds: [
      { id: 'alpha', name: '阿尔法', description: '自绘世界', icon: 'assets/alpha.png', runtime: 'runtime/alpha.js', flow: 'custom', uiMode: 'custom' },
      { id: 'beta', name: '贝塔', runtime: 'runtime/beta.js', flow: 'standard', uiMode: 'host' },
    ],
    ui: [{ id: 'bar', slot: 'play.sidebar', entry: 'ui/bar.html', mode: 'card', title: '侧栏' }],
  };
  return Object.assign(m, overrides || {});
}

function packageFiles(manifest, extras) {
  const files = [
    { path: 'manifest.json', data: JSON.stringify(manifest) },
    { path: 'runtime/alpha.js', data: '/* alpha runtime */\n' },
    { path: 'runtime/beta.js', data: '/* beta runtime */\n' },
    { path: 'assets/alpha.png', data: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]) },
    { path: 'ui/bar.html', data: '<!doctype html><p>slot</p>\n' },
  ];
  return files.concat(extras || []);
}

function coreContent() {
  const core = [
    { id: 'magic', name: '魔幻世界', order: 20, playable: true, randomSelectable: true, cardClass: 'w-magic', cardDescription: '魔幻', payloadGlobal: '__WORLD_MAGIC__' },
    { id: 'xiuxian', name: '修仙世界', order: 10, playable: true, randomSelectable: true, cardClass: 'w-xiuxian', cardDescription: '修仙', payloadGlobal: '__WORLD_XIUXIAN__' },
    { id: 'city', name: '都市世界', order: 30, playable: false, randomSelectable: false, cardClass: 'w-city', cardDescription: '敬请期待', payloadGlobal: null },
  ];
  return {
    list: () => core,
    payload: (id) => (id === 'magic' || id === 'xiuxian') ? { id } : null,
    isBuiltinLayout: () => true,
    randomCandidates: () => core.filter((w) => w.playable && w.randomSelectable),
    randomDescription: () => '随机进入魔幻 / 修仙',
  };
}

async function main() {
  const factory = new fakeIDB.IDBFactory();
  const ctx = makeContext(factory);
  const Contract = ctx.window.IsekaiExtensionContract;
  const Zip = ctx.window.IsekaiZip;
  const Loader = ctx.window.IsekaiPackageLoader;
  const Library = ctx.window.IsekaiPluginLibrary;
  const DirectoryFactory = ctx.window.IsekaiWorldDirectoryFactory;
  assert.ok(Contract && Zip && Loader && Library && DirectoryFactory);

  const manifest = baseManifest();
  const zipBuf = makeZip(ctx, packageFiles(manifest));
  const parsed = await Loader.parsePackage(zipBuf);
  assert.equal(parsed.descriptor.format, 'isekai-plugin-package');
  assert.equal(parsed.descriptor.apiVersion, 2);
  assert.equal(parsed.descriptor.packageBytes, zipBuf.length);
  assert.equal(parsed.descriptor.packageSha256, crypto.createHash('sha256').update(zipBuf).digest('hex'));
  assert.equal(parsed.descriptor.files.length, 5);
  for (const f of parsed.descriptor.files) {
    const bytes = parsed.contents.get(f.path);
    assert.equal(f.bytes, bytes.length);
    assert.equal(f.sha256, crypto.createHash('sha256').update(bytes).digest('hex'));
  }
  assert.equal(parsed.worlds.length, 2);
  const alphaId = await Contract.pluginWorldId('author.example', 'alpha');
  const betaId = await Contract.pluginWorldId('author.example', 'beta');
  assert.equal(parsed.worlds.find((w) => w.localId === 'alpha').worldId, alphaId);
  assert.equal(parsed.worlds.find((w) => w.localId === 'beta').worldId, betaId);
  assert.ok(Contract.isPluginWorldId(alphaId));
  console.log('PASS package parse (deflate ZIP, manifest v2, canonical worlds, hashes)');

  // ---- manifest validation negatives ----
  for (const [label, mutate] of [
    ['v1 manifest', (m) => { m.apiVersion = 1; m.entry = 'plugin.js'; }],
    ['bad format', (m) => { m.format = 'isekai-eventpack'; }],
    ['world without permission', (m) => { m.permissions = ['storage']; }],
    ['runtime world without permission', (m) => { m.permissions = ['content:worlds', 'storage', 'ui:slots']; }],
    ['network permission without object', (m) => { m.permissions.push('network'); }],
    ['network object without permission', (m) => { m.network = { domains: ['https://example.com'] }; }],
    ['http network origin', (m) => { m.permissions.push('network'); m.network = { domains: ['http://example.com'] }; }],
    ['wildcard network', (m) => { m.permissions.push('network'); m.network = { domains: ['https://*.example.com'] }; }],
    ['storage quota > 10MiB', (m) => { m.storage.quotaBytes = 10485761; }],
    ['traversal runtime', (m) => { m.worlds[0].runtime = '../evil.js'; }],
    ['both runtime and data', (m) => { m.worlds[0].data = 'worlds/x.json'; }],
    ['data world custom ui', (m) => { delete m.worlds[0].runtime; delete m.worlds[0].icon; m.worlds[0].data = 'worlds/a.json'; m.worlds[0].flow = 'custom'; }],
    ['unknown permission', (m) => { m.permissions.push('root:everything'); }],
    ['duplicate world id', (m) => { m.worlds[1].id = 'alpha'; }],
    ['bad slot', (m) => { m.ui[0].slot = 'host.overlay'; }],
    ['unknown manifest field', (m) => { m.entry = 'plugin.js'; }],
  ]) {
    const m = clone(manifest);
    mutate(m);
    expectSyncCode(() => Loader.validateManifest(m), 'PLUGIN_MANIFEST_INVALID', label);
  }
  assert.doesNotThrow(() => Loader.validateManifest(clone(manifest)));
  console.log('PASS manifest v2 validation matrix');

  // ---- package/MIME/entry negatives ----
  await expectCode(() => Loader.parsePackage(makeZip(ctx, packageFiles(manifest).filter((f) => f.path !== 'manifest.json'))),
    'PLUGIN_PACKAGE_ENTRY_MISSING', 'missing manifest.json');
  const missingRef = makeZip(ctx, packageFiles(manifest).filter((f) => f.path !== 'runtime/alpha.js'));
  await expectCode(() => Loader.parsePackage(missingRef), 'PLUGIN_PACKAGE_ENTRY_MISSING', 'missing referenced runtime');
  await expectCode(() => Loader.parsePackage(makeZip(ctx, packageFiles(manifest, [{ path: 'x/evil.html', data: 'x' }]))),
    'PLUGIN_PACKAGE_TYPE_DENIED', 'html file denied');
  await expectCode(() => Loader.parsePackage(makeZip(ctx, packageFiles(manifest, [{ path: 'evil.exe', data: 'x' }]))),
    'PLUGIN_PACKAGE_TYPE_DENIED', 'exe file denied');
  await expectCode(() => Loader.parsePackage(makeZip(ctx, packageFiles(manifest, [{ path: 'x.html', data: 'x' }]))),
    'PLUGIN_PACKAGE_TYPE_DENIED', 'top-level html denied');
  await expectCode(() => Loader.parsePackage(makeZip(ctx, packageFiles(manifest).map((f) => f.path === 'manifest.json' ? { path: f.path, data: '{broken' } : f))),
    'PLUGIN_MANIFEST_INVALID', 'invalid manifest JSON');
  await expectCode(() => Loader.parsePackage(Buffer.alloc(8388609)), 'PLUGIN_PACKAGE_TOO_LARGE', 'package > 8MiB');
  console.log('PASS package negative matrix (missing refs/MIME/size)');

  // ---- ZIP safety ----
  await expectCode(() => Zip.unpack(makeZip(ctx, [{ path: '../evil.js', data: 'x' }])), 'PLUGIN_PACKAGE_PATH_INVALID', 'zip traversal');
  await expectCode(() => Zip.unpack(makeZip(ctx, [{ path: '/abs.js', data: 'x' }])), 'PLUGIN_PACKAGE_PATH_INVALID', 'zip absolute');
  await expectCode(() => Zip.unpack(makeZip(ctx, [{ path: 'a\\b.js', data: 'x' }])), 'PLUGIN_PACKAGE_PATH_INVALID', 'zip backslash');
  await expectCode(() => Zip.unpack(makeZip(ctx, [{ path: 'a/../b.js', data: 'x' }])), 'PLUGIN_PACKAGE_PATH_INVALID', 'zip dotdot segment');
  await expectCode(() => Zip.unpack(makeZip(ctx, [{ path: 'dup.js', data: 'a' }, { path: 'dup.js', data: 'b' }])), 'PLUGIN_PACKAGE_DUPLICATE_ENTRY', 'zip duplicate');
  await expectCode(() => Zip.unpack(makeZip(ctx, [{ path: 'link.js', data: 'x', externalAttrs: (0o120777 << 16) >>> 0 }])), 'PLUGIN_PACKAGE_PATH_INVALID', 'zip symlink');
  await expectCode(() => Zip.unpack(makeZip(ctx, [{ path: 'enc.js', data: 'x', flags: 1 }])), 'PLUGIN_PACKAGE_INVALID', 'zip encrypted');
  await expectCode(() => Zip.unpack(makeZip(ctx, [{ path: 'st.js', data: 'x', method: 12 }])), 'PLUGIN_PACKAGE_INVALID', 'zip method');
  await expectCode(() => Zip.unpack(makeZip(ctx, [{ path: 'crc.js', data: 'hello', badCrc: true }])), 'PLUGIN_PACKAGE_INVALID', 'zip crc');
  await expectCode(() => Zip.unpack(makeZip(ctx, [{ path: 'corrupt.js', data: 'hello hello hello', corrupt: true }])), 'PLUGIN_PACKAGE_INVALID', 'zip corrupt deflate');
  await expectCode(() => Zip.unpack(makeZip(ctx, [{ path: 'big.txt', data: 'x'.repeat(2048), method: 0 }]), { limits: { maxFileBytes: 100 } }), 'PLUGIN_PACKAGE_TOO_LARGE', 'zip entry limit');
  await expectCode(() => Zip.unpack(makeZip(ctx, [{ path: 'a.txt', data: 'a' }, { path: 'b.txt', data: 'b' }]), { limits: { maxFiles: 1 } }), 'PLUGIN_PACKAGE_TOO_MANY_FILES', 'zip file count');
  await expectCode(() => Zip.unpack(makeZip(ctx, [{ path: 'bomb.txt', data: 'a'.repeat(60000) }, { path: 'pad.txt', data: crypto.randomBytes(20) }]), { limits: { maxCompressionRatio: 5 } }), 'PLUGIN_PACKAGE_RATIO_EXCEEDED', 'zip ratio');
  const badHeader = Buffer.from(zipBuf); badHeader.fill(0, 0, 4);
  await expectCode(() => Zip.unpack(badHeader), 'PLUGIN_PACKAGE_INVALID', 'zip bad signature');
  console.log('PASS ZIP safety matrix (paths/symlink/encryption/CRC/limits/ratio)');

  // ---- PluginLibrary + scopes + permissions + storage + persistence ----
  const lib = new Library({ scope: 'local', indexedDB: factory });
  await lib.open();
  assert.deepEqual(normalize(await lib.listPlugins()), []);
  const inst = await lib.install(zipBuf);
  assert.equal(inst.pluginId, 'author.example');
  assert.equal(inst.version, '1.0.0');
  assert.equal(inst.created, true);
  const again = await lib.install(zipBuf);
  assert.equal(again.idempotent, true);
  assert.equal(again.created, false);
  let plugin = await lib.getPlugin('author.example');
  assert.equal(plugin.enabled, false);
  assert.equal(plugin.activeVersion, '1.0.0');
  assert.deepEqual(Array.from(plugin.versions), ['1.0.0']);
  assert.equal((await lib.listPlugins()).length, 1);
  assert.deepEqual(normalize(await lib.listWorlds()), []);
  await expectCode(() => lib.enable('author.example'), 'PLUGIN_PERMISSION_DENIED', 'enable without permissions');
  await expectCode(() => lib.grantPermissions('author.example', ['root:everything']), 'PLUGIN_PERMISSION_DENIED', 'grant undeclared permission');
  await lib.grantPermissions('author.example', manifest.permissions);
  plugin = await lib.enable('author.example');
  assert.equal(plugin.enabled, true);
  const worlds = await lib.listWorlds();
  assert.equal(worlds.length, 2);
  assert.deepEqual(normalize(worlds.map((w) => w.id)).sort(), [alphaId, betaId].sort());
  assert.equal(worlds[0].pluginName, '示例扩展');
  assert.equal(worlds[0].entry.runtime, 'runtime/alpha.js');
  const pkg = await lib.getPackage('author.example');
  assert.equal(pkg.packageSha256, parsed.descriptor.packageSha256);
  assert.equal(pkg.files.length, 5);
  const alphaFile = await lib.getFile('author.example', 'runtime/alpha.js');
  assert.equal(Buffer.from(alphaFile.data).toString('utf8'), '/* alpha runtime */\n');
  // conflict same version + changed manifest content
  const conflictBuf = makeZip(ctx, packageFiles(baseManifest({ version: '1.0.0', name: '示例扩展改名' })));
  await expectCode(() => lib.install(conflictBuf), 'PLUGIN_PACKAGE_CONFLICT', 'same version different content');
  // new version install + activate (rollback possible)
  const v11 = baseManifest({ version: '1.1.0', name: '示例扩展 v1.1' });
  await lib.install(makeZip(ctx, packageFiles(v11)));
  plugin = await lib.getPlugin('author.example');
  assert.deepEqual(Array.from(plugin.versions), ['1.1.0', '1.0.0']);
  assert.equal(plugin.activeVersion, '1.0.0', 'install must not silently switch an active version');
  await lib.activate('author.example', '1.1.0');
  assert.equal((await lib.getPlugin('author.example')).activeVersion, '1.1.0');
  await lib.activate('author.example', '1.0.0');
  // storage quota & isolation
  await lib.storageSet('author.example', 'prefs', { theme: 'dark', n: 1 });
  const got = await lib.storageGet('author.example', 'prefs');
  assert.deepEqual(normalize(got), { theme: 'dark', n: 1 });
  got.theme = 'mutated';
  assert.equal((await lib.storageGet('author.example', 'prefs')).theme, 'dark');
  await expectCode(() => lib.storageSet('author.example', 'huge', 'x'.repeat(5000)), 'PLUGIN_STORAGE_QUOTA_EXCEEDED', 'storage quota');
  assert.equal(await lib.storageDelete('author.example', 'prefs'), true);
  assert.equal(await lib.storageGet('author.example', 'prefs'), null);
  // scopes: remote accounts are isolated from local and each other
  const alice = new Library({ scope: 'remote:alice', indexedDB: factory });
  const bob = new Library({ scope: 'remote:bob', indexedDB: factory });
  await alice.install(zipBuf);
  await alice.grantPermissions('author.example', manifest.permissions);
  await alice.enable('author.example');
  assert.equal((await alice.listPlugins()).length, 1);
  assert.equal((await bob.listPlugins()).length, 0);
  assert.equal((await lib.listPlugins()).length, 1);
  assert.equal((await lib.getPlugin('author.example')).name, '示例扩展');
  await alice.uninstall('author.example');
  assert.equal((await alice.listPlugins()).length, 0);
  assert.equal((await lib.listPlugins()).length, 1, 'uninstalling another scope must not touch local');
  assert.equal(Library.resolveScope({ mode: 'hosted' }, { account: { displayName: 'alice' }, authenticated: true }), 'remote:alice');
  assert.equal(Library.resolveScope({ mode: 'hosted' }, { account: null, authenticated: false }), null);
  assert.equal(Library.resolveScope({ mode: 'local' }, null), 'local');
  // persistence across close/reopen (same fake-idb factory)
  await lib.close();
  const lib2 = new Library({ scope: 'local', indexedDB: factory });
  await lib2.open();
  const persisted = await lib2.getPlugin('author.example');
  assert.equal(persisted.enabled, true);
  assert.equal(persisted.activeVersion, '1.0.0');
  assert.deepEqual(Array.from(persisted.versions), ['1.1.0', '1.0.0']);
  assert.deepEqual(normalize(await lib2.storageGet('author.example', 'prefs')), null);
  assert.equal((await lib2.listWorlds()).length, 2);
  console.log('PASS PluginLibrary (install/idempotent/conflict/versions/permissions/storage/scopes/persistence)');

  // ---- M5 upgrade / rollback / downgrade security matrix ----
  {
    const matrix = new Library({ scope: 'matrix-upgrade', indexedDB: factory });
    await matrix.open();
    const pid = 'author.matrix';
    const v10 = baseManifest({ id: pid, name: '升级矩阵 v1.0', version: '1.0.0' });
    await matrix.install(makeZip(ctx, packageFiles(v10)));
    await matrix.grantPermissions(pid, v10.permissions);
    await matrix.enable(pid);
    const v12 = baseManifest({
      id: pid, name: '升级矩阵 v1.2', version: '1.2.0',
      permissions: v10.permissions.concat(['network']),
      network: { domains: ['https://api.example.test'], methods: ['GET'] },
    });
    await matrix.install(makeZip(ctx, packageFiles(v12)));
    let mp = await matrix.getPlugin(pid);
    assert.equal(mp.enabled, true);
    assert.equal(mp.activeVersion, '1.0.0', 'installing a newer version never switches the live version');
    // Direct version switch with an ungranted new permission fails atomically.
    await expectCode(() => matrix.activate(pid, '1.2.0'), 'PLUGIN_PERMISSION_DENIED', 'activation with ungranted permission');
    mp = await matrix.getPlugin(pid);
    assert.equal(mp.enabled, true);
    assert.equal(mp.activeVersion, '1.0.0', 'failed activation keeps the previous active version and enabled state');
    // The consenting enable(version, permissions) path records the new grant atomically enough
    // for the switch, then rollback back to 1.0.0 remains allowed (grants are a superset).
    await matrix.enable(pid, { version: '1.2.0', permissions: v12.permissions });
    mp = await matrix.getPlugin(pid);
    assert.equal(mp.activeVersion, '1.2.0');
    assert.equal(mp.enabled, true);
    await matrix.activate(pid, '1.0.0');
    mp = await matrix.getPlugin(pid);
    assert.equal(mp.activeVersion, '1.0.0', 'rollback to the previous version succeeds');
    assert.equal(mp.enabled, true);
    // A downgrade/auto-switch caused by uninstalling the active version must not run a
    // version that declares permissions the user never granted.
    const v13 = baseManifest({ id: pid, name: '升级矩阵 v1.3', version: '1.3.0', permissions: v10.permissions.concat(['read:session']) });
    await matrix.install(makeZip(ctx, packageFiles(v13)));
    await matrix.uninstall(pid, '1.0.0');
    mp = await matrix.getPlugin(pid);
    assert.equal(mp.activeVersion, '1.3.0', 'removing the active version auto-selects the highest remaining one');
    assert.equal(mp.enabled, false, 'auto-switch to a version with ungranted permissions disables the plugin instead of running it');
    // Re-consent through enable and remove a non-active version; the live version survives.
    await matrix.enable(pid, { version: '1.3.0', permissions: v13.permissions });
    await matrix.uninstall(pid, '1.2.0');
    mp = await matrix.getPlugin(pid);
    assert.equal(mp.enabled, true);
    assert.equal(mp.activeVersion, '1.3.0');
    assert.deepEqual(Array.from(mp.versions), ['1.3.0']);
    await matrix.close();
  }
  console.log('PASS M5 upgrade/rollback matrix (no silent switch, ungranted activation rejected atomically, consent path, rollback, unsafe auto-downgrade disables)');

  // ---- WorldDirectory + resume/missing-plugin states ----
  const content = coreContent();
  const dir = DirectoryFactory.create({ content, library: lib2 });
  await dir.ready;
  assert.equal(dir.isBuiltinLayout(), false);
  const entries = dir.list();
  assert.ok(entries.find((e) => e.id === 'magic' && e.kind === 'core' && e.playable));
  assert.ok(entries.find((e) => e.id === 'city' && e.kind === 'core' && !e.playable));
  const alphaEntry = entries.find((e) => e.id === alphaId);
  assert.ok(alphaEntry && alphaEntry.kind === 'plugin');
  assert.equal(alphaEntry.badge, '插件');
  assert.equal(alphaEntry.playable, true, 'M3: enabled runtime worlds are launchable');
  assert.equal(alphaEntry.available, true);
  assert.equal(alphaEntry.unavailableReason, null);
  assert.equal(alphaEntry.flow, 'custom');
  assert.equal(alphaEntry.uiMode, 'custom');
  assert.equal(alphaEntry.runtimePath, 'runtime/alpha.js');
  assert.equal(alphaEntry.randomSelectable, true);
  assert.deepEqual(normalize(dir.randomCandidates().map((e) => e.id)).sort(), ['magic', 'xiuxian', alphaId, betaId].sort());
  // M4: data-only declarative worlds launch through the official SDK event flow.
  const dataAvail = DirectoryFactory.pluginWorldAvailability(
    { id: 'tiny', name: '纸片小镇', data: 'worlds/tiny.json', flow: 'standard', uiMode: 'host' },
    { permissions: ['content:worlds'] }, 2);
  assert.equal(dataAvail.available, true);
  assert.equal(dataAvail.code, '');
  assert.equal(dataAvail.message, '');
  const pluginRun = {
    kind: 'plugin', world: alphaId, pluginId: 'author.example', pluginVersion: '1.0.0', apiVersion: 2,
    pluginRun: { pluginId: 'author.example', pluginVersion: '1.0.0', apiVersion: 2, snapshotVersion: 1, snapshot: {}, summary: { year: 3, eventsPlayed: 4, reason: '' } },
  };
  let desc = dir.describeRun(pluginRun);
  assert.equal(desc.kind, 'plugin');
  assert.equal(desc.available, true);
  assert.equal(desc.code, '');
  assert.match(desc.label, /示例扩展/);
  assert.equal(desc.code, '');
  assert.equal(dir.describeRun({ kind: 'plugin', world: alphaId, pluginRun: { pluginId: 'author.example', pluginVersion: '9.9.9', apiVersion: 2 } }).code, 'PLUGIN_VERSION_INCOMPATIBLE');
  assert.equal(dir.describeRun({ kind: 'plugin', world: alphaId, pluginRun: { pluginId: 'author.example', pluginVersion: '1.0.0', apiVersion: 1 } }).code, 'PLUGIN_API_INCOMPATIBLE');
  assert.equal(dir.describeRun({ world: 'magic', save: {} }).available, true);
  assert.equal(dir.describeRun({ world: 'nowhere', save: {} }).available, false);
  // empty library: uninstalled plugin is reported explicitly
  const emptyLib = new Library({ scope: 'scope-empty', indexedDB: factory });
  const dirEmpty = DirectoryFactory.create({ content, library: emptyLib });
  await dirEmpty.ready;
  desc = dirEmpty.describeRun(pluginRun);
  assert.equal(desc.code, 'PLUGIN_NOT_INSTALLED');
  assert.match(desc.message, /未安装/);
  // disabled plugin: world disappears from directory, resume reports disabled, not hidden
  await lib2.disable('author.example');
  await dir.refresh();
  assert.equal(dir.list().some((e) => e.kind === 'plugin'), false);
  assert.equal(dir.isBuiltinLayout(), true);
  desc = dir.describeRun(pluginRun);
  assert.equal(desc.code, 'PLUGIN_DISABLED');
  assert.match(desc.message, /已禁用/);
  await lib2.enable('author.example');
  await dir.refresh();
  assert.equal(dir.list().filter((e) => e.kind === 'plugin').length, 2);
  // uninstall removes worlds; re-add active world version falls back to remaining version
  await lib2.uninstall('author.example', '1.0.0');
  assert.equal((await lib2.getPlugin('author.example')).activeVersion, '1.1.0');
  await dir.refresh();
  assert.equal(dir.list().filter((e) => e.kind === 'plugin').length, 2);
  await lib2.uninstall('author.example', '1.1.0');
  await dir.refresh();
  assert.equal((await lib2.getPlugin('author.example')), null);
  assert.equal(dir.list().some((e) => e.kind === 'plugin'), false);
  assert.equal(dir.isBuiltinLayout(), true);
  console.log('PASS WorldDirectory (merge/builtin layout/random/resume available/missing+disabled/data playable/uninstall)');

  console.log('PASS M2 plugin package/library/directory tests');
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
});
