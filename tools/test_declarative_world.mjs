#!/usr/bin/env node
/**
 * ADR-0125 M4 fast gate: Declarative World package → SDK event flow inside the WRP sandbox.
 * No browser is required; this exercises the real package loader, example JSON and VM loopback.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { makeZipFromFiles } from './lib/plugin-fixture.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXAMPLE_DIR = path.join(ROOT, 'examples/plugins/tidal-harbor-declarative');
const kernelSource = fs.readFileSync(path.join(ROOT, 'web/extensions/sdk/isekai-engine-v1.js'), 'utf8');
const sdkSource = fs.readFileSync(path.join(ROOT, 'web/extensions/sdk/isekai-world-sdk.js'), 'utf8');
const BASE = 'http://127.0.0.1:8787/index.html';

function normalize(v) { return JSON.parse(JSON.stringify(v)); }
function canonicalWorldId(pluginId, localId) {
  const hash8 = crypto.createHash('sha256').update(pluginId, 'utf8').digest('hex').slice(0, 8);
  return ('px-' + hash8 + '-' + localId).slice(0, 64);
}
function loadHost() {
  const hostWindow = {
    _listeners: new Set(),
    addEventListener(type, fn) { if (type === 'message') this._listeners.add(fn); },
    removeEventListener(type, fn) { if (type === 'message') this._listeners.delete(fn); },
    _emit(ev) { for (const fn of Array.from(this._listeners)) fn(ev); },
  };
  const ctx = { window: hostWindow, console, setTimeout, clearTimeout, URL, TextEncoder, TextDecoder, crypto: globalThis.crypto, Blob, ReadableStream, Response, DecompressionStream };
  vm.createContext(ctx);
  for (const rel of [
    'web/core/engine/runtime-contract.js', 'web/extensions/contract.js', 'web/extensions/zip.js',
    'web/extensions/package-loader.js', 'web/extensions/protocol.js', 'web/extensions/world-runtime-host.js',
  ]) vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), ctx, { filename: rel });
  return hostWindow;
}
const HOST = loadHost();
const Loader = HOST.IsekaiPackageLoader;
const Factory = HOST.IsekaiSandboxWorldRuntimeFactory;
const WORLD_ID = canonicalWorldId('example.tidal-harbor', 'harbor');

function createMessageTarget() {
  const listeners = new Set();
  return {
    addEventListener(type, fn) { if (type === 'message') listeners.add(fn); },
    removeEventListener(type, fn) { if (type === 'message') listeners.delete(fn); },
    _emit(ev) { for (const fn of Array.from(listeners)) fn(ev); },
  };
}
function fakeDocument() {
  class Node {
    constructor(tag) { this.tagName = tag.toUpperCase(); this.children = []; this.style = {}; this.attributes = {}; this.parentNode = null; }
    setAttribute(k, v) { this.attributes[k] = String(v); }
    getAttribute(k) { return this.attributes[k]; }
    appendChild(c) { c.parentNode = this; this.children.push(c); return c; }
    removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); c.parentNode = null; return c; }
    addEventListener(t, f) { if (t === 'load') this._loads.push(f); }
    _loads = [];
    fireLoad() { for (const f of this._loads.slice()) f(); }
  }
  const root = new Node('div'); root.id = 'isekai-world-root';
  return { body: new Node('body'), root, createElement(tag) { return new Node(tag); }, getElementById(id) { return id === root.id ? root : null; } };
}
function makeLoopback(worldData, options) {
  const o = options || {};
  const hostWindow = createMessageTarget();
  let sbxRef = null;
  const frameListeners = new Set();
  const frameWindow = {
    parent: hostWindow,
    addEventListener(type, fn) { if (type === 'message') frameListeners.add(fn); },
    removeEventListener(type, fn) { if (type === 'message') frameListeners.delete(fn); },
    postMessage(msg) { deliver(msg); },
  };
  function deliver(msg) {
    const text = JSON.stringify(msg);
    const cloned = sbxRef ? vm.runInContext('JSON.parse(' + JSON.stringify(text) + ')', sbxRef) : JSON.parse(text);
    setTimeout(() => { for (const fn of Array.from(frameListeners)) fn({ source: hostWindow, origin: 'http://127.0.0.1:8787', data: cloned }); }, 0);
  }
  hostWindow.postMessage = (msg) => setTimeout(() => hostWindow._emit({ source: frameWindow, origin: 'null', data: normalize(msg) }), 0);
  const attributes = {};
  const frame = {
    style: {}, parentNode: null, srcdoc: '', setAttribute(k, v) { attributes[k] = String(v); }, getAttribute(k) { return attributes[k]; },
    addEventListener(t, f) { if (t === 'load') this._loads.push(f); }, _loads: [], fireLoad() { for (const f of this._loads.slice()) f(); },
    get contentWindow() { return frameWindow; }, remove() { this.parentNode = null; },
  };
  const record = { checkpoints: [], finishes: [] };
  const runtime = new HOST.IsekaiSandboxWorldRuntime({
    worldId: WORLD_ID, localId: 'harbor', pluginId: 'example.tidal-harbor', pluginVersion: '1.0.0',
    flow: 'standard', uiMode: 'host', manifest: { format: 'isekai-plugin', apiVersion: 2, id: 'example.tidal-harbor', version: '1.0.0', permissions: ['content:worlds'] },
    grantedPermissions: ['content:worlds'], runtimeSource: '', declarativeWorld: worldData,
    createFrame: () => frame, sdkBaseUrl: BASE, window: hostWindow, limits: o.limits,
    onCheckpoint: async (payload) => { record.checkpoints.push(payload); return { saved: true }; },
    onFinish: async (summary) => { record.finishes.push(summary); return true; },
    onError: () => {},
  });
  const doc = fakeDocument();
  const sandboxConsole = { log() {}, info() {}, warn(...a) { throw new Error('sandbox warn: ' + a.join(' ')); }, error(...a) { throw new Error('sandbox error: ' + a.join(' ')); } };
  const sbx = vm.createContext({ window: frameWindow, document: doc, console: sandboxConsole, setTimeout, clearTimeout, TextEncoder, TextDecoder });
  sbxRef = sbx;
  vm.runInContext(kernelSource, sbx, { filename: 'kernel.js' });
  vm.runInContext(sdkSource, sbx, { filename: 'sdk.js' });
  vm.runInContext(`window.IsekaiWorldSDK.__boot(${JSON.stringify(runtime.bootConfig)});`, sbx, { filename: 'bootstrap.js' });
  frame.fireLoad();
  return { runtime, frame, attributes, record, sbx, doc };
}

async function main() {
  const files = [
    { path: 'manifest.json', data: fs.readFileSync(path.join(EXAMPLE_DIR, 'manifest.json')) },
    { path: 'worlds/harbor.json', data: fs.readFileSync(path.join(EXAMPLE_DIR, 'worlds/harbor.json')) },
  ];
  const zip = new Uint8Array(await makeZipFromFiles(files.map((f) => ({ path: f.path, data: new Uint8Array(f.data) }))));
  const parsed = await Loader.parsePackage(zip);
  assert.equal(parsed.descriptor.manifest.worlds[0].data, 'worlds/harbor.json');
  assert.equal(parsed.worlds[0].declarative, true);
  console.log('PASS M4 declarative package parses with no runtime JS and passes world semantics validation');

  const bad = structuredClone(JSON.parse(new TextDecoder().decode(files[1].data)));
  bad.events[1].yes = '缺少目标-999';
  const badZip = new Uint8Array(await makeZipFromFiles([
    { path: 'manifest.json', data: new TextEncoder().encode(JSON.stringify(parsed.descriptor.manifest)) },
    { path: 'worlds/harbor.json', data: new TextEncoder().encode(JSON.stringify(bad)) },
  ]));
  await assert.rejects(() => Loader.parsePackage(badZip), (e) => e.code === 'PLUGIN_PACKAGE_INVALID' && /unknown event/.test(e.message));
  console.log('PASS M4 rejects undeclared choice target before install/enable');

  const noRoot = structuredClone(JSON.parse(new TextDecoder().decode(files[1].data)));
  noRoot.events.forEach((event) => { event.pid = 2; });
  const noRootZip = new Uint8Array(await makeZipFromFiles([
    { path: 'manifest.json', data: new TextEncoder().encode(JSON.stringify(parsed.descriptor.manifest)) },
    { path: 'worlds/harbor.json', data: new TextEncoder().encode(JSON.stringify(noRoot)) },
  ]));
  await assert.rejects(() => Loader.parsePackage(noRootZip), (e) => e.code === 'PLUGIN_PACKAGE_INVALID' && /root|default/i.test(e.message));

  const duplicate = structuredClone(JSON.parse(new TextDecoder().decode(files[1].data)));
  duplicate.events.push({ ...duplicate.events[0], id: 9, pid: 1 });
  duplicate.events[1].id = 1;
  const duplicateZip = new Uint8Array(await makeZipFromFiles([
    { path: 'manifest.json', data: new TextEncoder().encode(JSON.stringify(parsed.descriptor.manifest)) },
    { path: 'worlds/harbor.json', data: new TextEncoder().encode(JSON.stringify(duplicate)) },
  ]));
  await assert.rejects(() => Loader.parsePackage(duplicateZip), (e) => e.code === 'PLUGIN_PACKAGE_INVALID' && /duplicates event id/.test(e.message));
  console.log('PASS M4 rejects packages without a playable root or with duplicate event ids');

  const worldData = JSON.parse(new TextDecoder().decode(files[1].data));
  const loop = makeLoopback(worldData);
  assert.equal(loop.attributes.sandbox, 'allow-scripts');
  assert.ok(!loop.frame.srcdoc.includes('sandboxed plugin runtime'), 'declarative bootstrap must not inject author JS');
  assert.ok(loop.frame.srcdoc.includes('isekai-declarative-world') || loop.frame.srcdoc.includes('worldData'), 'declarative bootstrap carries validated JSON only');
  const setup = await loop.runtime.start({ seed: 42 });
  assert.equal(setup.view.phase, 'setup');
  assert.equal(setup.view.uiMode, 'host');
  assert.equal(setup.view.world.id, WORLD_ID);
  assert.equal(setup.view.world.name, '潮汐港');
  assert.equal(setup.snapshot.stage, 'setup');
  assert.equal(setup.snapshot.rootId, 1);
  assert.deepEqual(normalize(setup.view.attrs.map((a) => a.key)), ['courage', 'insight']);
  assert.deepEqual(normalize(setup.view.resources.map((r) => r.key)), ['coins', 'lamps']);
  assert.equal(setup.view.setup.step, 'talents');
  assert.equal(setup.view.setup.talents.shown.length, 3);
  assert.deepEqual(normalize(setup.view.setup.talents.shown.map((t) => t.id).sort()), [1001, 1002, 1003]);
  assert.equal(setup.view.setup.talents.canSubmit, false);
  assert.equal(setup.view.controls.canGiveUp, true);
  console.log('PASS declarative start returns host-standard StateView without loading any plugin runtime script');

  const started = await loop.runtime.dispatch({ type: 'setup', step: 'attrs', action: 'submitAttrs', payload: { rootId: 1, attrBonuses: { courage: 2, insight: 1 }, talentIds: [1001] } });
  assert.equal(started.view.phase, 'playing');
  assert.equal(started.view.year, 1);
  assert.equal(started.view.eventsPlayed, 1);
  assert.match(started.view.log[0].content, /退潮后的潮汐港/);
  assert.equal(started.view.controls.canProceed, true);
  assert.equal(started.view.attrs.find((a) => a.key === 'courage').value, 3);
  assert.equal(started.snapshot.stage, 'run');
  assert.equal(started.snapshot.seed, 42);
  assert.deepEqual(normalize(started.snapshot.extras.talentIds), [1001]);
  console.log('PASS official SDK runs declarative events through the same-source engine kernel and preserves setup bonuses');

  const next = await loop.runtime.dispatch({ type: 'proceed' });
  assert.equal(next.view.controls.choices.length, 2);
  const chosen = await loop.runtime.dispatch({ type: 'choose', yes: true });
  assert.equal(chosen.view.eventsPlayed >= 2, true);
  assert.match(chosen.view.log[chosen.view.log.length - 1].content, /登上甲板|无星之夜|失落的航灯/);
  assert.equal(chosen.view.attrs.find((a) => a.key === 'courage').value >= 4, true);
  let ended = chosen;
  for (let i = 0; i < 5 && ended.view.phase !== 'ended'; i++) ended = await loop.runtime.dispatch({ type: 'proceed' });
  assert.equal(ended.view.phase, 'ended');
  assert.ok(ended.terminal && ended.terminal.worldId === WORLD_ID);
  assert.ok(['远航成名', '灯塔守望者'].includes(ended.terminal.reason), 'declarative end reason maps to FinishSummary');
  console.log('PASS declarative choices/jumps finish with standard terminal summary');

  const midSnapshot = normalize(await loop.runtime.serialize());
  await loop.runtime.dispose();
  const restored = makeLoopback(worldData);
  const rr = await restored.runtime.restore({
    kind: 'plugin', world: WORLD_ID, rootId: 1, seed: 42, save: {},
    extras: { talentIds: [1001], consumed: [], eventsPlayed: 2, history: [] },
    pluginRun: { pluginId: 'example.tidal-harbor', pluginVersion: '1.0.0', apiVersion: 2, snapshotVersion: 1, snapshot: midSnapshot, summary: { year: 2, eventsPlayed: 2, reason: '' } },
  });
  assert.equal(rr.view.world.id, WORLD_ID);
  assert.equal(rr.view.year >= 2, true);
  assert.equal(restored.record.checkpoints.length, 0, 'restore does not rewrite checkpoint automatically');
  await restored.runtime.dispatch({ type: 'proceed' }).catch(() => {});
  await restored.runtime.dispose();
  console.log('PASS declarative run snapshot restores in a fresh iframe after refresh');

  // M5 terminal snapshot: a run checkpointed after its custom ending event must come
  // back as an ended view (same reason text) instead of silently replaying the life.
  const terminalLoop = makeLoopback(worldData);
  await terminalLoop.runtime.start({ seed: 42 });
  await terminalLoop.runtime.dispatch({ type: 'setup', step: 'attrs', action: 'submitAttrs', payload: { rootId: 1, attrBonuses: {}, talentIds: [1001] } });
  let last = null;
  for (let i = 0; i < 8 && !(last && last.view.phase === 'ended'); i++) {
    const choiceList = last && Array.isArray(last.view.controls.choices) ? last.view.controls.choices : [];
    if (choiceList.length) last = await terminalLoop.runtime.dispatch({ type: 'choose', yes: choiceList[0].yes !== false });
    else last = await terminalLoop.runtime.dispatch({ type: 'proceed' });
  }
  assert.ok(last && last.view.phase === 'ended', 'declarative life reaches a custom ending');
  const terminalReason = last.terminal.reason;
  const terminalSnapshot = normalize(last.snapshot || await terminalLoop.runtime.serialize());
  assert.equal(terminalSnapshot.extras.finished, true, 'terminal snapshot keeps finished marker');
  assert.ok(terminalSnapshot.extras.reason, 'terminal snapshot carries the ending reason');
  await terminalLoop.runtime.dispose();
  const terminalRestored = makeLoopback(worldData);
  const trr = await terminalRestored.runtime.restore({
    kind: 'plugin', world: WORLD_ID, rootId: 1, seed: 42, save: {},
    extras: { talentIds: [1001], consumed: [], eventsPlayed: last.view.eventsPlayed, history: [] },
    pluginRun: { pluginId: 'example.tidal-harbor', pluginVersion: '1.0.0', apiVersion: 2, snapshotVersion: 1, snapshot: terminalSnapshot, summary: { year: last.view.year, eventsPlayed: last.view.eventsPlayed, reason: terminalReason } },
  });
  assert.equal(trr.view.phase, 'ended', 'terminal declarative snapshot restores as ended');
  assert.equal(trr.view.finished, true);
  assert.equal(trr.view.reason, terminalReason, 'custom ending reason survives refresh restore');
  assert.ok(trr.terminal && trr.terminal.reason === terminalReason, 'terminal summary rebuilds from restored session');
  await terminalRestored.runtime.dispose();
  console.log('PASS declarative terminal snapshot restores ended view + custom ending reason (M5)');

  console.log('PASS M4 declarative world fast tests');
}

main().catch((error) => { console.error(error && error.stack ? error.stack : error); process.exit(1); });
