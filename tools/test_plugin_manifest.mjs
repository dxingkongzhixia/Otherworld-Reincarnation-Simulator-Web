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

const EXAMPLES = path.join(ROOT, 'contracts', 'examples');
const validExample = JSON.parse(fs.readFileSync(path.join(EXAMPLES, 'plugin-manifest-network.valid.json'), 'utf8'));
assert.equal(Host.validateManifest(validExample).ok, true, 'contracts valid example must pass');
assert.ok(Host.validateManifest(JSON.parse(fs.readFileSync(path.join(EXAMPLES, 'plugin-manifest.invalid-entry.json'), 'utf8')))
  .errors.some((e) => e.path === '/entry'), 'contracts invalid-entry example must fail on /entry');
assert.ok(Host.validateManifest(JSON.parse(fs.readFileSync(path.join(EXAMPLES, 'plugin-manifest.invalid-network.json'), 'utf8')))
  .errors.some((e) => e.path === '/network'), 'contracts invalid-network example must fail on /network');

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
  // Contract alignment (contracts/plugin-manifest.schema.json): types, lengths,
  // nested-object shape and duplicate/oversized lists.
  [{ ...valid, id: 123 }, '/id'],
  [{ ...valid, name: 123 }, '/name'],
  [{ ...valid, name: '   ' }, '/name'],
  [{ ...valid, name: 'x'.repeat(129) }, '/name'],
  [{ ...valid, version: 1 }, '/version'],
  [{ ...valid, entry: 123 }, '/entry'],
  [{ ...valid, entry: 'p'.repeat(260) + '.js' }, '/entry'],
  [{ ...valid, network: 'https://example.com' }, '/network'],
  [{ ...valid, network: { domains: ['https://example.com'], methods: ['GET'], extra: true } }, '/network/extra'],
  [{ ...valid, network: { domains: ['https://example.com', 'https://example.com'] } }, '/network/domains'],
  [{ ...valid, network: { domains: Array.from({ length: 33 }, (_, i) => 'https://d' + i + '.example') } }, '/network/domains'],
  [{ ...valid, network: { domains: ['https://example.com'], methods: ['GET', 'POST', 'GET'] } }, '/network/methods'],
  [{ ...valid, storage: 'x' }, '/storage'],
  [{ ...valid, storage: { quotaBytes: 100, extra: 1 } }, '/storage/extra'],
  [{ ...valid, storage: { quotaBytes: 1.5 } }, '/storage/quotaBytes'],
];
for (const [manifest, expected] of bad) {
  const result = Host.validateManifest(manifest);
  assert.equal(result.ok, false, JSON.stringify(manifest));
  assert.ok(result.errors.some((e) => e.path === expected), JSON.stringify({ expected, errors: result.errors }));
}
console.log('PLUGIN MANIFEST TEST PASS');
