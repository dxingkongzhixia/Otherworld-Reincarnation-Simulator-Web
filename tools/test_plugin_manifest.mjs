import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ctx = { window: {}, console, setTimeout, clearTimeout, URL, document: {} };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'web', 'plugins', 'plugin-host.js'), 'utf8'), ctx, { filename: 'plugin-host.js' });
const Host = ctx.window.PluginHost;
assert.ok(Host);

const valid = {
  id: 'example.plugin',
  name: 'Example',
  version: '1.0.0',
  apiVersion: 1,
  entry: 'plugin.js',
  permissions: ['read:session', 'write:ui', 'storage', 'network'],
  network: { domains: ['https://example.com'], methods: ['GET', 'POST'] },
  storage: { quotaBytes: 262144 },
};
assert.equal(Host.validateManifest(valid).ok, true);

const bad = [
  [{ ...valid, id: '../bad' }, '/id'],
  [{ ...valid, version: '1.0' }, '/version'],
  [{ ...valid, entry: '../plugin.js' }, '/entry'],
  [{ ...valid, permissions: ['network'], network: undefined, storage: undefined }, '/network'],
  [{ ...valid, permissions: ['storage'], storage: undefined, network: undefined }, '/storage'],
  [{ ...valid, network: { domains: ['http://example.com'] } }, '/network/domains'],
  [{ ...valid, network: { domains: ['https://*.example.com'] } }, '/network/domains'],
  [{ ...valid, network: { domains: ['https://127.0.0.1'] } }, '/network/domains'],
  [{ ...valid, network: { domains: ['https://example.com/path'] } }, '/network/domains'],
  [{ ...valid, network: { domains: ['https://example.com'], methods: ['DELETE'] } }, '/network/methods'],
  [{ ...valid, storage: { quotaBytes: 11 * 1024 * 1024 } }, '/storage/quotaBytes'],
  [{ ...valid, extra: true }, '/extra'],
  [{ ...valid, permissions: ['read:session', 'read:session'] }, '/permissions'],
  [{ ...valid, permissions: ['read:account'] }, '/permissions'],
];
for (const [manifest, expected] of bad) {
  const result = Host.validateManifest(manifest);
  assert.equal(result.ok, false, JSON.stringify(manifest));
  assert.ok(result.errors.some((e) => e.path === expected), JSON.stringify({ expected, errors: result.errors }));
}
console.log('PLUGIN MANIFEST TEST PASS');
