/**
 * ADR-0057 resolver gate (no browser).
 *
 * web/runtime/store-default.js decides both whether web/index.html downloads
 * sql.js and which StorePort runtime-boot makes primary. A regression here is
 * invisible to every other fast-gate step, so pin the precedence table outright.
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
  // The shipped file is a classic-script IIFE; give it the globals it expects.
  new Function('window', 'localStorage', 'location', 'URLSearchParams', SRC)(
    sandbox, store, location, URLSearchParams,
  );
  return sandbox.IsekaiStoreMode;
}

const ok = (name) => { console.log('PASS ' + name); };

const file = harness(null, '', 'file:');
const http = harness(null, '', 'http:');

// ADR-0057: the double-click entry is v4; a served page keeps the native SQLite
// backend behind tools/serve.py until ?store=local is promoted separately.
assert.equal(file.resolve(''), 'v4', 'a bare file:// load must be v4');
assert.equal(http.resolve(''), 'v1', 'a bare http:// load must keep the serve.py path');
assert.equal(file.resolve('', null), 'v4');
assert.equal(http.resolve('', null), 'v1');
assert.equal(file.resolve('', 'garbage'), 'v4', 'an unknown remembered value must not strand the page');
ok('protocol default: file:// v4, served v1');

// A remembered choice wins in both directions on both protocols.
assert.equal(file.resolve('', 'v1'), 'v1', 'a remembered rollback beats the file:// default');
assert.equal(file.resolve('', 'v4'), 'v4');
assert.equal(http.resolve('', 'v4'), 'v4', 'a remembered opt-in beats the served default');
assert.equal(http.resolve('', 'v1'), 'v1');
ok('a remembered choice beats the protocol default');

assert.equal(file.resolve('?store=v1', 'v4'), 'v1', 'explicit query beats memory');
assert.equal(file.resolve('?store=v4', 'v1'), 'v4', 'explicit query beats memory');
assert.equal(file.resolve('?store=local'), 'local');
assert.equal(file.resolve('?store=remote'), 'remote');
assert.equal(http.resolve('?store=v4'), 'v4', '?store=v4 must work on a served page too');
assert.equal(http.resolve('?store=bogus'), 'v1', 'an unknown ?store= falls back to the protocol default');
ok('explicit ?store= overrides, unknown values fall back to the default');

assert.equal(file.resolve('?dualwrite=1'), 'dualwrite');
assert.equal(http.resolve('?dualwrite=1'), 'dualwrite');
assert.equal(file.resolve('?dualwrite=1', 'v1'), 'dualwrite', 'observation mode beats memory');
assert.equal(file.resolve('?store=v1&dualwrite=1'), 'v1', 'explicit store beats dualwrite');
assert.equal(file.resolve('?store=remote&x=1'), 'remote');
ok('?dualwrite=1 stays an opt-in observation mode');

// A blocked localStorage (private mode) must still resolve to the protocol default
// and must never throw out of the <script> that decides the sql.js download.
const blocked = harness({
  getItem() { throw new Error('SecurityError'); },
  setItem() { throw new Error('SecurityError'); },
}, '', 'file:');
const blockedHttp = harness({
  getItem() { throw new Error('SecurityError'); },
  setItem() { throw new Error('SecurityError'); },
}, '', 'http:');
assert.equal(blocked.resolve(''), 'v4');
assert.equal(blockedHttp.resolve(''), 'v1');
ok('a throwing localStorage degrades to the default');

assert.deepEqual(file.VALID, ['v1', 'v4', 'local', 'remote']);
assert.equal(file.KEY, 'isekai.store.mode');
assert.equal(http.defaultMode(), 'v1');
assert.equal(file.defaultMode(), 'v4');
ok('resolver contract keys are stable');

console.log('\nSTORE DEFAULT TEST PASS');
