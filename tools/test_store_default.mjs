/**
 * Store mode resolver gate (v5 only; v1/v4 storage removed).
 *
 * web/runtime/store-default.js decides which StorePort runtime-boot makes
 * primary. file:// defaults to `browser` (BrowserSqliteStore); http(s) defaults
 * to `local` (same-origin /api/v1/store/rpc mounted by tools/serve.py).
 * Explicit ?store=browser|local|remote overrides; remembered browser/local
 * choices beat the protocol default. Legacy v1/v4/dualwrite values are ignored.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = fs.readFileSync(path.join(HERE, '..', 'web', 'runtime', 'store-default.js'), 'utf8');

function harness(storage, search, protocol) {
  const sandbox = {};
  const store = storage || {
    getItem: () => null,
    setItem: () => {},
  };
  const location = { search: search || '', protocol: protocol || 'file:' };
  new Function('window', 'localStorage', 'location', 'URLSearchParams', SRC)(
    sandbox, store, location, URLSearchParams,
  );
  return sandbox.IsekaiStoreMode;
}

const ok = (name) => { console.log('PASS ' + name); };

const file = harness(null, '', 'file:');
const http = harness(null, '', 'http:');
const https = harness(null, '', 'https:');

assert.equal(file.resolve(''), 'browser', 'a bare file:// load must be browser');
assert.equal(http.resolve(''), 'local', 'a bare http:// load must be the same-origin local store');
assert.equal(https.resolve(''), 'local', 'a bare https:// load must be the same-origin local store');
assert.equal(file.resolve('', null), 'browser');
assert.equal(http.resolve('', null), 'local');
assert.equal(file.resolve('', 'garbage'), 'browser', 'an unknown remembered value must not strand the page');
assert.equal(http.resolve('', 'garbage'), 'local', 'an unknown remembered value must fall back to the http default');
ok('protocol default: file:// browser, http(s) local');

assert.equal(file.resolve('', 'browser'), 'browser');
assert.equal(http.resolve('', 'browser'), 'browser', 'a remembered browser opt-in beats the served local default');
assert.equal(file.resolve('', 'local'), 'local', 'a remembered local choice is honoured');
assert.equal(http.resolve('', 'local'), 'local');
for (const legacy of ['v1', 'v4', 'dualwrite']) {
  assert.equal(file.resolve('', legacy), 'browser', 'legacy remembered ' + legacy + ' is ignored');
  assert.equal(http.resolve('', legacy), 'local', 'legacy remembered ' + legacy + ' falls back to local');
}
ok('remembered choices: browser/local only, legacy values ignored');

assert.equal(file.resolve('?store=v1', 'browser'), 'browser', 'removed ?store=v1 falls back to the protocol default');
assert.equal(http.resolve('?store=v1'), 'local', 'removed ?store=v1 on http falls back to local');
assert.equal(http.resolve('?store=v4'), 'local', 'removed ?store=v4 on http falls back to local');
assert.equal(file.resolve('?store=browser', 'local'), 'browser', 'explicit query beats memory');
assert.equal(file.resolve('?store=local'), 'local');
assert.equal(file.resolve('?store=remote'), 'remote');
assert.equal(http.resolve('?store=browser'), 'browser', '?store=browser must work on a served page too');
assert.equal(http.resolve('?store=bogus'), 'local', 'an unknown ?store= falls back to the protocol default');
assert.equal(file.resolve('?store=bogus'), 'browser', 'an unknown ?store= falls back to the file:// default');
assert.equal(http.resolve('?store=remote&x=1'), 'remote');
ok('explicit ?store= overrides; unknown/removed values fall back');

assert.equal(file.resolve('?dualwrite=1'), 'browser', 'removed dualwrite mode is ignored');
assert.equal(http.resolve('?dualwrite=1'), 'local', 'removed dualwrite mode falls back on http');
ok('dualwrite mode removed');

const blocked = harness({
  getItem() { throw new Error('SecurityError'); },
  setItem() { throw new Error('SecurityError'); },
}, '', 'file:');
const blockedHttp = harness({
  getItem() { throw new Error('SecurityError'); },
  setItem() { throw new Error('SecurityError'); },
}, '', 'http:');
assert.equal(blocked.resolve(''), 'browser');
assert.equal(blockedHttp.resolve(''), 'local');
ok('a throwing localStorage degrades to the default');

assert.deepEqual(file.VALID, ['browser', 'local', 'remote']);
assert.equal(file.KEY, 'isekai.store.mode');
assert.equal(http.defaultMode(), 'local');
assert.equal(https.defaultMode(), 'local');
assert.equal(file.defaultMode(), 'browser');
ok('resolver contract keys are stable');

console.log('\nSTORE DEFAULT TEST PASS');
