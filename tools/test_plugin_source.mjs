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
  console.log('PLUGIN SOURCE STORE TEST PASS');
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
});
