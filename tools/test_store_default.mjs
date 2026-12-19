/**
 * Store mode resolver gate (v6; only local + remote modes remain).
 *
 * Loopback http(s) defaults to local (the one-click launcher serves the page
 * over http and uses the same-origin store RPC). A bare entry on a non-loopback
 * http(s) host defaults to hosted remote, so deployments cannot accidentally
 * fall into local mode by opening /index.html without a query string.
 * `?store=remote` always selects remote; `?store=local` (or any unrecognised
 * explicit value) forces local. Browser/file:// and remembered-mode choices
 * are gone.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = fs.readFileSync(path.join(HERE, '..', 'web', 'runtime', 'store-default.js'), 'utf8');
const AUTH_SRC = fs.readFileSync(path.join(HERE, '..', 'web', 'remote-auth.js'), 'utf8');

function harness(search, protocol, hostname) {
  const sandbox = {};
  const site = protocol || 'file:';
  const location = {
    search: search || '',
    protocol: site,
    hostname: hostname !== undefined ? hostname : (site === 'file:' ? '' : '127.0.0.1'),
  };
  new Function('window', 'location', 'URLSearchParams', SRC)(sandbox, location, URLSearchParams);
  return sandbox.IsekaiStoreMode;
}

const ok = (name) => { console.log('PASS ' + name); };

const file = harness('', 'file:');
const http = harness('', 'http:');
const localhost = harness('', 'http:', 'localhost');
const httpsLoopback = harness('', 'https:', '127.0.0.1');
const ipv6Loopback = harness('', 'https:', '[::1]');
const httpsPublic = harness('', 'https:', 'relay.example.com');
const httpPublic = harness('', 'http:', 'relay.example.com');
const httpLan = harness('', 'http:', '192.168.1.20');
const ipv6Public = harness('', 'https:', '[2001:db8::1]');
assert.equal(file.resolve(''), 'local');
assert.equal(http.resolve(''), 'local');
assert.equal(localhost.resolve(''), 'local');
assert.equal(httpsLoopback.resolve(''), 'local');
assert.equal(ipv6Loopback.resolve(''), 'local');
assert.equal(httpsPublic.resolve(''), 'remote');
assert.equal(httpPublic.resolve(''), 'remote');
assert.equal(httpLan.resolve(''), 'remote');
assert.equal(ipv6Public.resolve(''), 'remote');
ok('bare entry defaults local on loopback, remote on non-loopback http(s) hosts');

assert.equal(http.resolve('?store=remote'), 'remote');
assert.equal(file.resolve('?store=remote'), 'remote');
assert.equal(httpsPublic.resolve('?store=remote'), 'remote');
assert.equal(httpsPublic.resolve('?store=remote&x=1'), 'remote');
ok('?store=remote selects hosted server mode');

assert.equal(httpsPublic.resolve('?store=local'), 'local');
assert.equal(httpLan.resolve('?store=local'), 'local');
assert.equal(httpsPublic.resolve('?store=bogus'), 'local');
ok('?store=local forces local, including a LAN-hosted local launcher');

for (const legacy of ['browser', 'local', 'v1', 'v4', 'dualwrite', 'bogus', '']) {
  assert.equal(http.resolve('?store=' + legacy), 'local', legacy + ' falls back to local');
  assert.equal(file.resolve('?store=' + legacy), 'local', legacy + ' falls back to local on file:// too');
  assert.equal(httpsPublic.resolve('?store=' + legacy), 'local', legacy + ' explicit value stays local on a public host');
}
assert.equal(file.resolve('?dualwrite=1'), 'local');
ok('browser/legacy/unknown values fall back to local');

assert.deepEqual(file.VALID, ['local', 'remote']);
assert.equal(http.defaultMode(), 'local');
assert.equal(httpsLoopback.defaultMode(), 'local');
assert.equal(httpsPublic.defaultMode(), 'remote');
assert.equal(file.defaultMode(), 'local');
assert.equal(file.KEY, undefined);
assert.equal(file.readRemembered, undefined);
ok('resolver contract exposes only local/remote');

assert.match(AUTH_SRC, /IsekaiStoreMode[\s\S]{0,160}\.resolve\(\)/,
  'remote-auth must use the shared mode resolver, not only a raw ?store=remote check');
assert.doesNotMatch(AUTH_SRC, /params\.get\(['"]store['"]\)\s*!==\s*['"]remote['"]/,
  'remote-auth must also load for auto-selected remote entries');
ok('remote auth overlay follows the shared resolver (bare hosted index shows the login form)');

console.log('\nSTORE DEFAULT TEST PASS');
