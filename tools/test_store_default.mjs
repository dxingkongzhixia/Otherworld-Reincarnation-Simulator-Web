/**
 * Store mode resolver gate (v6; only local + remote modes remain).
 *
 * local is the default for every URL/protocol (the one-click launcher serves
 * the page over http and uses the same-origin store RPC). `?store=remote`
 * selects hosted server mode. Browser/file:// and remembered-mode choices are
 * gone; every other value falls back to local.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = fs.readFileSync(path.join(HERE, '..', 'web', 'runtime', 'store-default.js'), 'utf8');

function harness(search, protocol) {
  const sandbox = {};
  const location = { search: search || '', protocol: protocol || 'file:' };
  new Function('window', 'location', 'URLSearchParams', SRC)(sandbox, location, URLSearchParams);
  return sandbox.IsekaiStoreMode;
}

const ok = (name) => { console.log('PASS ' + name); };

const file = harness('', 'file:');
const http = harness('', 'http:');
const https = harness('', 'https:');
assert.equal(file.resolve(''), 'local');
assert.equal(http.resolve(''), 'local');
assert.equal(https.resolve(''), 'local');
ok('default mode is local for every protocol (no browser mode)');

assert.equal(http.resolve('?store=remote'), 'remote');
assert.equal(file.resolve('?store=remote'), 'remote');
assert.equal(https.resolve('?store=remote&x=1'), 'remote');
ok('?store=remote selects hosted server mode');

for (const legacy of ['browser', 'local', 'v1', 'v4', 'dualwrite', 'bogus', '']) {
  assert.equal(http.resolve('?store=' + legacy), 'local', legacy + ' falls back to local');
  assert.equal(file.resolve('?store=' + legacy), 'local', legacy + ' falls back to local on file:// too');
}
assert.equal(http.resolve('?dualwrite=1'), 'local');
ok('browser/legacy/unknown values fall back to local');

assert.deepEqual(file.VALID, ['local', 'remote']);
assert.equal(http.defaultMode(), 'local');
assert.equal(https.defaultMode(), 'local');
assert.equal(file.defaultMode(), 'local');
assert.equal(file.KEY, undefined);
assert.equal(file.readRemembered, undefined);
ok('resolver contract exposes only local/remote');

console.log('\nSTORE DEFAULT TEST PASS');
