/**
 * Store mode resolver gate (v5; v1 legacy removed).
 *
 * web/runtime/store-default.js decides which StorePort runtime-boot makes
 * primary. file:// defaults to v4 (BrowserSqliteStore); http(s) defaults to
 * local (same-origin /api/v1/store/rpc mounted by tools/serve.py). Explicit
 * ?store=v4|local|remote overrides; remembered v4/local choices beat the
 * protocol default. Legacy v1/dualwrite values are ignored.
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

assert.equal(file.resolve(''), 'v4', 'a bare file:// load must be v4');
assert.equal(http.resolve(''), 'local', 'a bare http:// load must be the same-origin local store');
assert.equal(https.resolve(''), 'local', 'a bare https:// load must be the same-origin local store');
assert.equal(file.resolve('', null), 'v4');
assert.equal(http.resolve('', null), 'local');
assert.equal(file.resolve('', 'garbage'), 'v4', 'an unknown remembered value must not strand the page');
assert.equal(http.resolve('', 'garbage'), 'local', 'an unknown remembered value must fall back to the http default');
ok('protocol default: file:// v4, http(s) local');

assert.equal(file.resolve('', 'v4'), 'v4');
assert.equal(http.resolve('', 'v4'), 'v4', 'a remembered v4 opt-in beats the served local default');
assert.equal(file.resolve('', 'local'), 'local', 'a remembered local choice is honoured');
assert.equal(http.resolve('', 'local'), 'local');
assert.equal(file.resolve('', 'v1'), 'v4', 'legacy remembered v1 is ignored');
assert.equal(http.resolve('', 'v1'), 'local', 'legacy remembered v1 falls back to the protocol default');
assert.equal(http.resolve('', 'dualwrite'), 'local', 'legacy dualwrite memory is ignored');
ok('remembered choices: v4/local only, legacy values ignored');

assert.equal(file.resolve('?store=v1', 'v4'), 'v4', 'removed ?store=v1 falls back to the protocol default');
assert.equal(http.resolve('?store=v1'), 'local', 'removed ?store=v1 on http falls back to local');
assert.equal(file.resolve('?store=v4', 'local'), 'v4', 'explicit query beats memory');
assert.equal(file.resolve('?store=local'), 'local');
assert.equal(file.resolve('?store=remote'), 'remote');
assert.equal(http.resolve('?store=v4'), 'v4', '?store=v4 must work on a served page too');
assert.equal(http.resolve('?store=bogus'), 'local', 'an unknown ?store= falls back to the protocol default');
assert.equal(file.resolve('?store=bogus'), 'v4', 'an unknown ?store= falls back to the file:// default');
assert.equal(http.resolve('?store=remote&x=1'), 'remote');
ok('explicit ?store= overrides; unknown/removed values fall back');

assert.equal(file.resolve('?dualwrite=1'), 'v4', 'removed dualwrite mode is ignored');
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
assert.equal(blocked.resolve(''), 'v4');
assert.equal(blockedHttp.resolve(''), 'local');
ok('a throwing localStorage degrades to the default');

assert.deepEqual(file.VALID, ['v4', 'local', 'remote']);
assert.equal(file.KEY, 'isekai.store.mode');
assert.equal(http.defaultMode(), 'local');
assert.equal(https.defaultMode(), 'local');
assert.equal(file.defaultMode(), 'v4');
ok('resolver contract keys are stable');

console.log('\nSTORE DEFAULT TEST PASS');
