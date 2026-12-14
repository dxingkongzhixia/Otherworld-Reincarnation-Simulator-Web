/**
 * ADR-0057 / ADR-0061 resolver gate (no browser).
 *
 * web/runtime/store-default.js decides both whether web/index.html downloads
 * sql.js and which StorePort runtime-boot makes primary. A regression here is
 * invisible to every other fast-gate step, so pin the precedence table outright.
 *
 * ADR-0061 promoted `?store=local` to the http(s) default: file:// stays v4,
 * http(s) now resolves to local. Explicit `?store=` and a remembered v1/v4
 * choice keep their old precedence.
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
const https = harness(null, '', 'https:');

// ADR-0061: the double-click entry is v4; a served page is now local (the v4
// RPC that tools/serve.py mounts on the same origin). v1 is an explicit entry.
assert.equal(file.resolve(''), 'v4', 'a bare file:// load must be v4');
assert.equal(http.resolve(''), 'local', 'a bare http:// load must be the same-origin local store');
assert.equal(https.resolve(''), 'local', 'a bare https:// load must be the same-origin local store');
assert.equal(file.resolve('', null), 'v4');
assert.equal(http.resolve('', null), 'local');
assert.equal(file.resolve('', 'garbage'), 'v4', 'an unknown remembered value must not strand the page');
assert.equal(http.resolve('', 'garbage'), 'local', 'an unknown remembered value must fall back to the http default');
ok('protocol default: file:// v4, http(s) local');

// A remembered choice wins in both directions on both protocols.
assert.equal(file.resolve('', 'v1'), 'v1', 'a remembered rollback beats the file:// default');
assert.equal(file.resolve('', 'v4'), 'v4');
assert.equal(http.resolve('', 'v4'), 'v4', 'a remembered opt-in beats the served local default');
assert.equal(http.resolve('', 'v1'), 'v1', 'a remembered rollback beats the served local default');
assert.equal(https.resolve('', 'v1'), 'v1');
ok('a remembered choice beats the protocol default');

// Only v1/v4 are ever remembered; local/remote are explicit-entry or default only.
assert.equal(file.resolve('', 'local'), 'v4', 'a stale local memory value is not a remembered mode');
assert.equal(http.resolve('', 'remote'), 'local', 'a stale remote memory value is not a remembered mode');
ok('remembered modes stay limited to v1/v4');

assert.equal(file.resolve('?store=v1', 'v4'), 'v1', 'explicit query beats memory');
assert.equal(file.resolve('?store=v4', 'v1'), 'v4', 'explicit query beats memory');
assert.equal(file.resolve('?store=local'), 'local');
assert.equal(file.resolve('?store=remote'), 'remote');
assert.equal(http.resolve('?store=v4'), 'v4', '?store=v4 must work on a served page too');
assert.equal(http.resolve('?store=v1'), 'v1', '?store=v1 must pin the legacy path on a served page');
assert.equal(http.resolve('?store=bogus'), 'local', 'an unknown ?store= falls back to the protocol default');
assert.equal(file.resolve('?store=bogus'), 'v4', 'an unknown ?store= falls back to the file:// default');
ok('explicit ?store= overrides, unknown values fall back to the default');

assert.equal(file.resolve('?dualwrite=1'), 'dualwrite');
assert.equal(http.resolve('?dualwrite=1'), 'dualwrite');
assert.equal(file.resolve('?dualwrite=1', 'v1'), 'dualwrite', 'observation mode beats memory');
assert.equal(http.resolve('?dualwrite=1', 'v1'), 'dualwrite', 'observation mode beats the served default');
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
assert.equal(blockedHttp.resolve(''), 'local');
ok('a throwing localStorage degrades to the default');

assert.deepEqual(file.VALID, ['v1', 'v4', 'local', 'remote']);
assert.equal(file.KEY, 'isekai.store.mode');
assert.equal(http.defaultMode(), 'local');
assert.equal(https.defaultMode(), 'local');
assert.equal(file.defaultMode(), 'v4');
ok('resolver contract keys are stable');

console.log('\nSTORE DEFAULT TEST PASS');
