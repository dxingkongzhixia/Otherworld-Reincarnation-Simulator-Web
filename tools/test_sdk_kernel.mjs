#!/usr/bin/env node
/**
 * ADR-0125 M1: same-source SDK kernel bundle.
 * Verifies the generated bundle/manifest are current, exposes the frozen
 * version facade, and runs LocalCoreRuntime from inside an isolated VM window.
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SDK_DIR = path.join(ROOT, 'web', 'extensions', 'sdk');

function sha(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function normalize(value) {
  return JSON.parse(JSON.stringify(value));
}

const check = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'build_sdk_kernel.mjs'), '--check'], {
  cwd: ROOT, encoding: 'utf8', timeout: 60000,
});
assert.equal(check.status, 0, 'SDK kernel bundle is stale: ' + (check.stderr || check.stdout));
console.log((check.stdout || '').trim());

const manifest = JSON.parse(fs.readFileSync(path.join(SDK_DIR, 'kernel-manifest.json'), 'utf8'));
assert.equal(manifest.format, 'isekai-sdk-kernel');
assert.equal(manifest.kernelVersion, 1);
assert.equal(manifest.sdkVersion, '2.0.0');
assert.equal(manifest.apiVersion, 2);
assert.equal(manifest.entry, 'isekai-engine-v1.js');
assert.ok(Array.isArray(manifest.sources) && manifest.sources.length === 4);
for (const source of manifest.sources) {
  const raw = fs.readFileSync(path.join(ROOT, source.path), 'utf8').replace(/\r\n/g, '\n');
  const buf = Buffer.from(raw.endsWith('\n') ? raw : raw + '\n', 'utf8');
  assert.equal(buf.length, source.bytes, `${source.path} byte size drifted`);
  assert.equal(sha(buf), source.sha256, `${source.path} hash drifted`);
}
const bundleBuf = fs.readFileSync(path.join(SDK_DIR, manifest.entry));
assert.equal(bundleBuf.length, manifest.bundleBytes);
assert.equal(sha(bundleBuf), manifest.bundleSha256);

// Run the concatenated bundle in a fresh window: exactly what an iframe kernel gets.
const ctx = {
  window: {}, console, setTimeout, clearTimeout, Date, Math, JSON, Object, Array,
  Number, String, Boolean, Set, Map, Promise, Error, parseInt, parseFloat, isNaN,
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'web', 'data', 'magic.js'), 'utf8'), ctx, { filename: 'web/data/magic.js' });
vm.runInContext(bundleBuf.toString('utf8'), ctx, { filename: 'web/extensions/sdk/isekai-engine-v1.js' });
const kernel = ctx.window.IsekaiSDKKernel;
assert.ok(kernel, 'bundle must expose window.IsekaiSDKKernel');
assert.equal(kernel.kernelVersion, manifest.kernelVersion);
assert.equal(kernel.sdkVersion, '2.0.0');
assert.equal(kernel.apiVersion, 2);
assert.equal(kernel.engine, ctx.window.IsekaiCore);
assert.equal(kernel.runtime, ctx.window.IsekaiWorldRuntime);
assert.equal(kernel.contract.apiVersion, 2);
assert.equal(Object.isFrozen(kernel), true);

const runtime = new kernel.runtime.LocalCoreRuntime({
  worldKey: 'magic', payload: ctx.window.__WORLD_MAGIC__, talents: [],
});
const started = await runtime.start({ seed: 20261219, rootId: 1000001 });
assert.equal(started.view.world.id, 'magic');
assert.ok(started.view.log.length >= 1);
let guard = 0;
while (!runtime.session.finished && guard++ < 5000) {
  if (runtime.session.current && runtime.session.current.hasChoice) {
    await runtime.dispatch({ type: 'choose', yes: (guard % 3) !== 0 });
  } else {
    await runtime.dispatch({ type: 'proceed' });
  }
}
const ended = await runtime.dispatch({ type: 'proceed' });
assert.equal(ended.view.phase, 'ended');
assert.ok(ended.terminal && ended.terminal.worldId === 'magic');
assert.deepEqual(normalize(ended.view), normalize(kernel.runtime.buildStateView(
  runtime.session, runtime.world, 'magic', {})));
assert.deepEqual(normalize(await runtime.serialize()), normalize(runtime.session.toRunState('magic', 1000001)));
await runtime.dispose();

console.log('PASS SDK kernel bundle (same-source engine + LocalCoreRuntime in isolated window)');
