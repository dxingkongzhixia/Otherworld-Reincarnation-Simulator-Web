import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CODE = fs.readFileSync(path.join(ROOT, 'web', 'app', 'save-transfer.js'), 'utf8');

const ctx = {
  window: {},
  console,
  setTimeout,
  clearTimeout,
  Date,
  Math,
  Uint8Array,
  ArrayBuffer,
  Blob,
  URL,
};
vm.createContext(ctx);
vm.runInContext(CODE, ctx, { filename: 'save-transfer.js' });
const Transfer = ctx.window.SaveTransfer;
assert.ok(Transfer, 'SaveTransfer missing');

const port = {
  exportBundle: async () => new Uint8Array([1, 2, 3, 4]),
  previewImport: async (bytes) => ({ importToken: 'token-1', sourceRevision: 3, summary: { lives: 1 }, bytes: bytes.length }),
  importBundle: async (bytes, options) => ({ ok: true, bytes: bytes.length, options }),
};
ctx.window.Store = {
  adapter: { port },
  getStatus: () => ({ backend: 'remote-sqlite', mode: 'hosted', revision: 3, expectedRevision: 3 }),
  exportBundle: () => port.exportBundle(),
  previewImport: (bytes) => port.previewImport(bytes),
  importBundle: (bytes, options) => port.importBundle(bytes, options),
};

assert.equal(Transfer.supportsBundle(), true);
assert.equal(Transfer.modeLabel(), '云端 SQLite');
assert.match(Transfer.fileName('x'), /^x-\d{8}-\d{6}\.sqlite$/);
assert.match(Transfer.timestamp(new Date(2026, 0, 2, 3, 4, 5)), /^20260102-030405$/);

const bytes = await Transfer.exportCurrent();
assert.deepEqual(Array.from(bytes), [1, 2, 3, 4]);

const preview = await Transfer.previewImport(new Uint8Array([9, 9]));
assert.equal(preview.kind, 'remote');
assert.equal(preview.bytes, 2);
assert.equal(preview.preview.importToken, 'token-1');
assert.equal(Transfer.summaryLines(preview).some((line) => line.includes('lives：1')), true);

const imported = await Transfer.commitImport(new Uint8Array([7]), { expectedRevision: 3 });
assert.equal(imported.ok, true);
assert.equal(imported.bytes, 1);
assert.equal(imported.options.expectedRevision, 3);

await assert.rejects(Transfer.previewImport(new Uint8Array(0)), (error) => error.code === 'VALIDATION_FAILED');
await assert.rejects(Transfer.previewImport(new Uint8Array(Transfer.MAX_BYTES + 1)), (error) => error.code === 'VALIDATION_FAILED');

ctx.window.Store.adapter.port = { exportBundle() {}, importBundle() {} };
assert.equal(Transfer.supportsBundle(), true);
ctx.window.Store.adapter.port = { constructor: { name: 'LegacyStorePort' }, exportBundle() {}, importBundle() {} };
assert.equal(Transfer.supportsBundle(), false);
assert.equal(Transfer.modeLabel(), 'localStorage / 旧版存档');

console.log('SAVE TRANSFER TEST PASS');
