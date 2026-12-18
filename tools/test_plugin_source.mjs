import { SQL_DEPS } from './paths.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEPS = SQL_DEPS;
const req = createRequire(path.join(DEPS, 'package.json'));
const fake = req('fake-indexeddb');
const indexedDB = fake.indexedDB || fake.default.indexedDB;

async function main() {
  const ctx = { window: {}, console, indexedDB, Date, JSON };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'web', 'plugins', 'plugin-source-store.js'), 'utf8'), ctx, { filename: 'plugin-source-store.js' });
  const Store = ctx.window.PluginSourceStore;
  assert.ok(Store);
  const store = Store.create({ indexedDB, dbName: 'plugin-source-test-' + Date.now() });
  const manifest = { id: 'example.plugin', version: '1.0.0' };
  await store.put('example.plugin', { manifest, code: 'console.log(1)' });
  const got = await store.get('example.plugin');
  assert.equal(got.code, 'console.log(1)');
  assert.deepEqual(got.manifest, manifest);
  const list = await store.list();
  assert.equal(list.length, 1);
  await store.delete('example.plugin');
  assert.equal(await store.get('example.plugin'), null);
  await store.put('a', { manifest, code: 'a' });
  await store.put('b', { manifest, code: 'b' });
  assert.equal((await store.list()).length, 2);
  await store.clear();
  assert.equal((await store.list()).length, 0);

  // ADR-0123: same-origin accounts are isolated by the source scope, so an
  // account installing the same plugin id cannot overwrite another's code.
  const scopeDb = 'plugin-source-scope-' + Date.now();
  let dynamicScope = 'remote:alice';
  const alice = Store.create({ indexedDB, dbName: scopeDb, scope: 'remote:alice' });
  const bob = Store.create({ indexedDB, dbName: scopeDb, scope: 'remote:bob' });
  const local = Store.create({ indexedDB, dbName: scopeDb, scope: 'local' });
  const dynamic = Store.create({ indexedDB, dbName: scopeDb, scope: () => dynamicScope });
  await alice.put('same.plugin', { manifest: { id: 'same.plugin', owner: 'alice' }, code: 'alice-code' });
  await bob.put('same.plugin', { manifest: { id: 'same.plugin', owner: 'bob' }, code: 'bob-code' });
  await local.put('same.plugin', { manifest: { id: 'same.plugin', owner: 'local' }, code: 'local-code' });
  assert.equal((await alice.get('same.plugin')).code, 'alice-code');
  assert.equal((await bob.get('same.plugin')).code, 'bob-code');
  assert.equal((await local.get('same.plugin')).code, 'local-code');
  assert.equal((await alice.get('same.plugin')).manifest.owner, 'alice');
  assert.equal((await alice.list()).length, 1, 'scoped list must only include its own scope');
  assert.equal((await bob.list()).length, 1);
  assert.equal((await local.list()).length, 1);
  assert.equal((await dynamic.get('same.plugin')).code, 'alice-code');
  dynamicScope = 'remote:bob';
  assert.equal((await dynamic.get('same.plugin')).code, 'bob-code', 'scope function is resolved per call');

  // Pre-scoping local records stored under the bare plugin id remain readable
  // for the local scope and are cleaned up by the next scoped write.
  const legacy = Store.create({ indexedDB, dbName: scopeDb });
  await legacy.put('legacy.plugin', { manifest: { id: 'legacy.plugin' }, code: 'legacy-code' });
  assert.equal((await local.get('legacy.plugin')).code, 'legacy-code');
  await local.put('legacy.plugin', { manifest: { id: 'legacy.plugin' }, code: 'new-code' });
  assert.equal((await local.get('legacy.plugin')).code, 'new-code');
  assert.equal(await legacy.get('legacy.plugin'), null, 'scoped local put removes the legacy bare record');

  await alice.delete('same.plugin');
  assert.equal(await alice.get('same.plugin'), null);
  assert.equal((await bob.get('same.plugin')).code, 'bob-code', 'deleting in one scope must not touch another');
  await alice.put('same.plugin', { manifest: { id: 'same.plugin' }, code: 'alice-2' });
  await bob.clear();
  assert.equal((await bob.list()).length, 0);
  assert.equal((await alice.get('same.plugin')).code, 'alice-2', 'clearing one scope must not touch another');
  assert.equal((await local.get('same.plugin')).code, 'local-code');

  console.log('PLUGIN SOURCE STORE TEST PASS');
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
});
