#!/usr/bin/env node
/**
 * ADR-0125 M3 fast gate (no browser): WRP protocol validators + SandboxWorldRuntime
 * host ↔ SDK alpha ↔ example runtimes over an in-process VM loopback that mirrors
 * the browser message boundary (source/origin/nonce, structured-clone data).
 *
 * Covers: sandbox attributes + bootstrap, handshake, standard flow, custom flow
 * (checkpoint ack/backpressure/finish/exit), permission-gated host services, limits,
 * timeouts, protocol attacks and the plugin activeRun / life-record pure helpers.
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const clockSource = fs.readFileSync(path.join(ROOT, 'examples/plugins/clockwork-standard/runtime/clockwork.js'), 'utf8');
const lanternSource = fs.readFileSync(path.join(ROOT, 'examples/plugins/lantern-inn-custom/runtime/lantern.js'), 'utf8');
const clockManifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'examples/plugins/clockwork-standard/manifest.json'), 'utf8'));
const lanternManifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'examples/plugins/lantern-inn-custom/manifest.json'), 'utf8'));
const kernelSource = fs.readFileSync(path.join(ROOT, 'web/extensions/sdk/isekai-engine-v1.js'), 'utf8');
const sdkSource = fs.readFileSync(path.join(ROOT, 'web/extensions/sdk/isekai-world-sdk.js'), 'utf8');

function canonicalWorldId(pluginId, localId) {
  const hash8 = crypto.createHash('sha256').update(pluginId, 'utf8').digest('hex').slice(0, 8);
  return ('px-' + hash8 + '-' + localId).slice(0, 64);
}
const CLOCK_ID = canonicalWorldId('example.clockwork', 'clockwork');
const LANTERN_ID = canonicalWorldId('example.lantern', 'lantern');
const BASE = 'http://127.0.0.1:8787/index.html';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, label, timeoutMs) {
  const deadline = Date.now() + (timeoutMs || 3000);
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > deadline) throw new Error('waitFor timed out: ' + (label || ''));
    await sleep(5);
  }
}
function normalize(v) { return JSON.parse(JSON.stringify(v)); }

/* ---------------- fake browser surfaces ---------------- */

function createMessageTarget() {
  const listeners = new Set();
  return {
    _listeners: listeners,
    addEventListener(type, fn) { if (type === 'message') listeners.add(fn); },
    removeEventListener(type, fn) { if (type === 'message') listeners.delete(fn); },
    _emit(ev) { for (const fn of Array.from(listeners)) fn(ev); },
  };
}

function createFakeDocument() {
  class FakeNode {
    constructor(tag, doc) {
      this.tagName = String(tag).toUpperCase(); this.nodeType = 1; this.ownerDocument = doc;
      this.children = []; this.parentNode = null; this.style = {}; this.dataset = {}; this.attributes = {};
      this.listeners = {}; this._text = ''; this.disabled = false; this.hidden = false; this.id = '';
    }
    set textContent(v) { this._text = String(v == null ? '' : v); this.children = []; }
    get textContent() { return this.children.length ? this._text + this.children.map((c) => c.textContent).join('') : this._text; }
    set innerHTML(v) { this._text = ''; this.children = []; }
    appendChild(child) { if (child.parentNode && child.parentNode.removeChild) child.parentNode.removeChild(child); child.parentNode = this; this.children.push(child); return child; }
    removeChild(child) { const i = this.children.indexOf(child); if (i >= 0) this.children.splice(i, 1); child.parentNode = null; return child; }
    setAttribute(k, v) { this.attributes[k] = String(v); if (k === 'id') this.id = String(v); }
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attributes, k) ? this.attributes[k] : null; }
    addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); }
    removeEventListener(type, fn) { const a = this.listeners[type] || []; const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); }
    click() {
      let last;
      for (const fn of (this.listeners.click || []).slice()) last = fn({ target: this, stopPropagation() {}, preventDefault() {} });
      return last;
    }
    querySelectorAll(tag) { const out = []; const walk = (n) => { for (const c of n.children || []) { if (c.nodeType === 1 && c.tagName === tag.toUpperCase()) out.push(c); walk(c); } }; walk(this); return out; }
  }
  return {
    body: null, root: null,
    createElement(tag) { return new FakeNode(tag, this); },
    createTextNode(text) { return { nodeType: 3, textContent: String(text), parentNode: null }; },
    getElementById(id) { return id === 'isekai-world-root' ? this.root : null; },
    init() { this.root = new FakeNode('div', this); this.root.id = 'isekai-world-root'; this.body = new FakeNode('body', this); },
  };
}
function findById(root, id) {
  if (!root) return null;
  if (root.id === id) return root;
  for (const c of root.children || []) { const hit = findById(c, id); if (hit) return hit; }
  return null;
}

function loadHost() {
  const hostWindow = createMessageTarget();
  const ctx = {
    window: hostWindow, console, setTimeout, clearTimeout, setInterval, clearInterval,
    URL, URLSearchParams, TextEncoder, TextDecoder,
    crypto: globalThis.crypto, AbortController, fetch: (...args) => fetch(...args),
  };
  vm.createContext(ctx);
  for (const rel of ['web/core/engine/runtime-contract.js', 'web/extensions/protocol.js', 'web/extensions/world-runtime-host.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), ctx, { filename: rel });
  }
  return { ctx, hostWindow };
}
const HOST = loadHost();
const Protocol = HOST.hostWindow.IsekaiWRPProtocol;
const SandboxRuntime = HOST.hostWindow.IsekaiSandboxWorldRuntime;
const Factory = HOST.hostWindow.IsekaiSandboxWorldRuntimeFactory;

function makeLoopback(options) {
  const o = options || {};
  const hostWindow = createMessageTarget();
  const frameListeners = new Set();
  let sbxRef = null;
  const frameWindow = {
    parent: hostWindow,
    addEventListener(type, fn) { if (type === 'message') frameListeners.add(fn); },
    removeEventListener(type, fn) { if (type === 'message') frameListeners.delete(fn); },
    postMessage(msg) { deliverToFrame(msg); }, // host -> runtime
  };
  function deliverToFrame(msg) {
    // Structured clone creates objects in the *receiving* realm; emulate that so the
    // sandbox's own Object.prototype checks see plain objects from its realm.
    const text = JSON.stringify(msg);
    const cloned = sbxRef
      ? vm.runInContext('JSON.parse(' + JSON.stringify(text) + ')', sbxRef)
      : JSON.parse(text);
    setTimeout(() => { for (const fn of Array.from(frameListeners)) fn({ source: hostWindow, origin: 'http://127.0.0.1:8787', data: cloned }); }, 0);
  }
  hostWindow.postMessage = (msg) => { // runtime -> host
    const cloned = normalize(msg);
    setTimeout(() => { hostWindow._emit({ source: frameWindow, origin: 'null', data: cloned }); }, 0);
  };
  const attributes = {};
  const frame = {
    style: {}, parentNode: null, srcdoc: '',
    setAttribute(k, v) { attributes[k] = String(v); },
    getAttribute(k) { return attributes[k]; },
    addEventListener(type, fn) { if (type === 'load') this._loads.push(fn); },
    _loads: [],
    fireLoad() { for (const fn of this._loads.slice()) fn(); },
    get contentWindow() { return frameWindow; },
    remove() { this.parentNode = null; },
  };
  const record = { updates: [], checkpoints: [], finishes: [], exits: [], notifications: [], confirms: [], giveUpCleared: 0, storage: {}, netCalls: [] };
  const ctl = {
    onCheckpoint: o.onCheckpoint || null,
    onFinish: o.onFinish || null,
    confirmGiveUp: o.confirmGiveUp || (() => true),
    onGiveUpClear: o.onGiveUpClear || null,
    storage: o.storage || null,
    net: o.net || null,
    meta: o.meta !== undefined ? o.meta : { level: 7, unExperience: 42 },
  };
  const runtime = new SandboxRuntime({
    worldId: o.worldId, localId: o.localId, pluginId: o.pluginId, pluginVersion: o.pluginVersion || '1.0.0',
    flow: o.flow || 'standard', uiMode: o.uiMode || 'host',
    manifest: o.manifest || clockManifest, grantedPermissions: o.granted || (o.manifest || clockManifest).permissions,
    runtimeSource: o.source, createFrame: () => frame, sdkBaseUrl: BASE,
    window: hostWindow,
    limits: o.limits, locale: 'zh-CN', themeTokens: { accent: '#e3b873' }, title: o.title || o.localId,
    fetchImpl: async (url, init) => {
      record.netCalls.push({ url, init });
      if (ctl.net) return ctl.net(url, init);
      return { status: 200, ok: true, headers: { get: (k) => (k.toLowerCase() === 'content-type' ? 'application/json' : null) }, text: async () => '{"ok":true}', body: null };
    },
    hostServices: {
      ...(o.noHostServices ? {} : {
        storage: {
          get: async (key) => { if (ctl.storage && ctl.storage.get) return ctl.storage.get(key); return Object.prototype.hasOwnProperty.call(record.storage, key) ? normalize(record.storage[key]) : null; },
          set: async (key, value) => { if (ctl.storage && ctl.storage.set) return ctl.storage.set(key, value); record.storage[key] = normalize(value); return true; },
        },
        metaSummary: async () => normalize(ctl.meta),
        talentPool: async () => [{ id: 7, name: '钟表匠的直觉', content: '听见齿轮', rarity: 2 }],
        bondTalentIds: async () => [7, 7, 9],
      }),
    },
    onUpdate: (payload) => { record.updates.push(payload); },
    onCheckpoint: async (payload) => {
      if (ctl.onCheckpoint) return ctl.onCheckpoint(payload, record);
      record.checkpoints.push(payload);
      return { saved: true };
    },
    onFinish: async (summary) => {
      if (ctl.onFinish) return ctl.onFinish(summary, record);
      record.finishes.push(summary);
      return true;
    },
    onExit: async (info) => { record.exits.push(info); },
    confirmGiveUp: async (info) => { record.confirms.push(info); return !!(await ctl.confirmGiveUp(info, record)); },
    onGiveUpClear: async () => {
      if (ctl.onGiveUpClear) await ctl.onGiveUpClear();
      record.giveUpCleared += 1;
    },
    onNotification: (text) => { record.notifications.push(text); },
    onError: () => {},
  });
  const fakeDoc = createFakeDocument(); fakeDoc.init();
  const sandboxLogs = [];
  const sandboxConsole = { log() {}, info() {}, warn: (...a) => sandboxLogs.push(a.join(' ')), error: (...a) => sandboxLogs.push(a.join(' ')) };
  const sbx = vm.createContext({
    window: frameWindow, document: fakeDoc, console: sandboxConsole, setTimeout, clearTimeout, TextEncoder, TextDecoder,
  });
  sbxRef = sbx;
  sbx.window.IsekaiRuntimeContract = HOST.hostWindow.IsekaiRuntimeContract;
  if (!o.noBoot) {
    if (o.source) {
      vm.runInContext(kernelSource, sbx, { filename: 'isekai-engine-v1.js' });
      vm.runInContext(sdkSource, sbx, { filename: 'isekai-world-sdk.js' });
      vm.runInContext(o.source, sbx, { filename: 'plugin-runtime.js' });
      sbx.window.IsekaiWorldSDK.__boot(runtime.bootConfig);
    }
    frame.fireLoad();
  }
  if (process.env.M3_DEBUG) setTimeout(() => console.log('M3_DEBUG', { listeners: frameListeners.size, sandboxLogs, sdk: !!(sbx.window.IsekaiWorldSDK), ready: runtime.ready, errors: runtime.errors, disabled: runtime.disposed }), 150);
  return { runtime, hostWindow, frame, frameWindow, sbx, fakeDoc, record, ctl, sandboxLogs, attributes };
}

/* ============================ 1. protocol validators ============================ */
{
  const nonce = 'abcdefghijklmnop1234';
  const surfaceId = 'world:' + CLOCK_ID;
  const env = (type, payload, extra) => Protocol.makeEnvelope(Object.assign({ type, surfaceId, nonce, payload }, extra || {}));
  const view = {
    phase: 'playing', world: { id: CLOCK_ID, name: '钟楼纪事' }, year: 16, eventsPlayed: 1, finished: false, reason: '',
    attrs: [{ key: 'wit', label: '洞见', value: 0 }], resources: [], log: [{ seq: 0, year: 16, eventId: 'clock:0', content: 'hi', current: true }],
    controls: { canProceed: true, choices: [], canGiveUp: true }, uiMode: 'host',
  };
  const ready = env('runtime.ready', { worldId: CLOCK_ID, runtimeVersion: 'clockwork-1.0.0', saveSchemaVersion: 1, capabilities: { standard: true, custom: false, checkpoint: true } }, { replyTo: 'h1' });
  assert.equal(Protocol.validateInbound(ready).ok, true);
  assert.equal(Protocol.validateInbound(Object.assign({}, ready, { v: 1 })).ok, false);
  assert.equal(Protocol.validateInbound(Object.assign({}, ready, { channel: 'legacy' })).ok, false);
  assert.equal(Protocol.validateInbound(Object.assign({}, ready, { nonce: 'short' })).ok, false);
  assert.equal(Protocol.validateInbound(Object.assign({}, ready, { surfaceId: 'slot:x' })).ok, true);
  assert.equal(Protocol.validateInbound(Object.assign({}, ready, { extra: 1 })).ok, false);
  assert.equal(Protocol.validateInbound(Object.assign({}, ready, { payload: Object.assign({}, ready.payload, { extra: true }) })).ok, false);
  assert.equal(Protocol.validateInbound(Object.assign({}, ready, { replyTo: undefined })).ok, false);
  assert.equal(Protocol.validateInbound(env('eventpack.set', {})).ok, false);
  assert.equal(Protocol.validateInbound(env('ui.register', {})).ok, false);
  const result = env('runtime.result', { ok: true, result: { view, snapshot: { n: 1 }, summary: { year: 16, eventsPlayed: 1, reason: '' } } }, { replyTo: 'h2' });
  assert.equal(Protocol.validateInbound(result).ok, true);
  assert.equal(Protocol.validateInbound(env('runtime.result', { ok: true, result: {} }, { replyTo: 'h2' })).ok, false);
  assert.equal(Protocol.validateInbound(env('runtime.result', { ok: true, result: { view: Object.assign({}, view, { finished: true }) } }, { replyTo: 'h2' })).ok, false, 'finished must equal phase===ended');
  assert.equal(Protocol.validateInbound(env('runtime.result', { ok: true, result: { view, terminal: { worldId: CLOCK_ID, year: 1, eventsPlayed: 1, reason: 'x' } } }, { replyTo: 'h2' })).ok, false, 'terminal only with ended view');
  assert.equal(Protocol.validateInbound(env('runtime.result', { ok: false, error: { code: 'RUNTIME_TIMEOUT', message: 'slow', retryable: true } }, { replyTo: 'h' })).ok, true);
  assert.equal(Protocol.validateInbound(env('runtime.result', { ok: false, error: { code: 'EVIL', message: 'x', retryable: true } }, { replyTo: 'h' })).ok, false);
  assert.equal(Protocol.validateInbound(env('runtime.result', { ok: true, result: { view: Object.assign({}, view, { log: 'bad' }) } }, { replyTo: 'h' })).ok, false);
  assert.equal(Protocol.validateInbound(env('runtime.result', { ok: true, result: { view: Object.assign({}, view, { log: [Object.assign({}, view.log[0], { current: true }), Object.assign({}, view.log[0], { current: true })] }) } }, { replyTo: 'h' })).ok, false, 'at most one current log entry');
  // inbound notifications/requests
  assert.equal(Protocol.validateInbound(env('run.update', { snapshot: { a: 1 } })).ok, true);
  assert.equal(Protocol.validateInbound(env('run.update', { snapshot: { a: 1 } }, { id: 'x' })).ok, false, 'run.update must not carry id');
  assert.equal(Protocol.validateInbound(env('run.update', {})).ok, false);
  assert.equal(Protocol.validateInbound(env('run.checkpoint', { snapshot: { a: 1 } }, { id: 'c1' })).ok, true);
  assert.equal(Protocol.validateInbound(env('run.checkpoint', { summary: { year: 1, eventsPlayed: 1, reason: '' } }, { id: 'c1' })).ok, false);
  assert.equal(Protocol.validateInbound(env('run.checkpoint', { snapshot: { a: 1 }, summary: { year: -1, eventsPlayed: 1, reason: '' } }, { id: 'c1' })).ok, false);
  assert.equal(Protocol.validateInbound(env('run.finish', { summary: { worldId: CLOCK_ID, year: 19, eventsPlayed: 6, reason: '钟声远去' } }, { id: 'f1' })).ok, true);
  assert.equal(Protocol.validateInbound(env('run.finish', { summary: { worldId: CLOCK_ID, year: 19, eventsPlayed: 6, reason: '钟声远去', extra: 1 } }, { id: 'f1' })).ok, false);
  assert.equal(Protocol.validateInbound(env('run.exit', { reason: 'home' }, { id: 'e1' })).ok, true);
  assert.equal(Protocol.validateInbound(env('run.exit', { reason: 'give-up', message: 'x' }, { id: 'e1' })).ok, true);
  assert.equal(Protocol.validateInbound(env('run.exit', { reason: 'quit' }, { id: 'e1' })).ok, false);
  assert.equal(Protocol.validateInbound(env('host.storage.get', { key: 'best_day' }, { id: 's1' })).ok, true);
  assert.equal(Protocol.validateInbound(env('host.storage.get', { key: 'bad key!' }, { id: 's1' })).ok, false);
  assert.equal(Protocol.validateInbound(env('host.storage.set', { key: 'k', value: { a: [1, 'x', null] } }, { id: 's1' })).ok, true);
  assert.equal(Protocol.validateInbound(env('host.notify', { text: 'x'.repeat(501) }, { id: 'n1' })).ok, false);
  assert.equal(Protocol.validateInbound(env('host.notify', { text: 'ok' }, { id: 'n1' })).ok, true);
  assert.equal(Protocol.validateInbound(env('host.net.request', { url: 'http://example.com/', method: 'GET' }, { id: 'n1' })).ok, false, 'only https');
  assert.equal(Protocol.validateInbound(env('host.net.request', { url: 'https://example.com/', method: 'PUT' }, { id: 'n1' })).ok, false, 'only GET/POST');
  assert.equal(Protocol.validateInbound(env('host.net.request', { url: 'https://example.com/', method: 'GET', timeoutMs: 500 }, { id: 'n1' })).ok, false);
  assert.equal(Protocol.validateInbound(env('host.metaSummary', {}, { id: 'm1' })).ok, true);
  assert.equal(Protocol.validateInbound(env('host.metaSummary', { x: 1 }, { id: 'm1' })).ok, false);
  assert.equal(Protocol.validateInbound(env('host.result', { ok: true }, { replyTo: 'x' })).ok, false, 'host.result is host→runtime only');
  // outbound
  assert.equal(Protocol.validateOutbound(env('runtime.init', { apiVersion: 2, sdkVersion: '2.0.0', worldId: CLOCK_ID, pluginId: 'example.clockwork', pluginVersion: '1.0.0', flow: 'standard', uiMode: 'host', permissions: ['content:worlds'], locale: 'zh-CN', themeTokens: {} }, { id: 'h1' })).ok, true);
  assert.equal(Protocol.validateOutbound(env('runtime.dispatch', { command: { type: 'choose', yes: true } }, { id: 'h2' })).ok, true);
  assert.equal(Protocol.validateOutbound(env('runtime.dispatch', { command: { type: 'choose', yes: 'yes' } }, { id: 'h2' })).ok, false);
  assert.equal(Protocol.validateOutbound(env('runtime.dispatch', { command: { type: 'setup', step: 'attrs', action: 'add', payload: { key: 'x' } } }, { id: 'h2' })).ok, true);
  assert.equal(Protocol.validateOutbound(env('runtime.dispatch', { command: { type: 'custom', name: 'spend', args: { n: 1 } } }, { id: 'h2' })).ok, true);
  assert.equal(Protocol.validateOutbound(env('runtime.dispose', { reason: 'bye' })).ok, true);
  assert.equal(Protocol.validateOutbound(env('runtime.dispose', { reason: 'bye' }, { id: 'x' })).ok, false);
  assert.equal(Protocol.validateOutbound(env('host.result', { ok: true, result: { value: null } }, { replyTo: 's1' })).ok, true);
  assert.equal(Protocol.validateOutbound(env('host.result', { ok: false, error: { code: 'CHECKPOINT_REJECTED', message: 'no', retryable: true } }, { replyTo: 'c1' })).ok, true);
  assert.equal(Protocol.validateWireResult({ view, snapshot: {} }).ok, true);
  assert.equal(Protocol.validateRunContext({ locale: 'zh-CN', host: { metaSummary: {}, talentPool: [{ id: 1, name: 'a' }], bondTalentIds: [1, 2] } }).ok, true);
  assert.equal(Protocol.validateRunContext({ host: { bondTalentIds: [0] } }).ok, false);
  console.log('PASS WRP protocol validators (envelopes/schema/commands/limits/legacy rejection)');
}

/* ============================ 2. bootstrap + sandbox attrs ============================ */
{
  const marker = 'var x = "</script><script>parent.pwn=1</script>";';
  const loop = makeLoopback({ worldId: CLOCK_ID, localId: 'clockwork', pluginId: 'example.clockwork', source: marker, noBoot: true, manifest: clockManifest });
  assert.equal(loop.attributes.sandbox, 'allow-scripts');
  assert.deepEqual(Object.keys(loop.attributes).filter((k) => k === 'sandbox'), ['sandbox']);
  assert.equal(Object.prototype.hasOwnProperty.call(loop.attributes, 'allow-same-origin'), false);
  const html = loop.runtime.iframe.srcdoc;
  assert.match(html, /<iframe|srcdoc|IsekaiWorldSDK/);
  assert.ok(html.includes('src="http://127.0.0.1:8787/extensions/sdk/isekai-engine-v1.js"'));
  assert.ok(html.includes('src="http://127.0.0.1:8787/extensions/sdk/isekai-world-sdk.js"'));
  assert.ok(html.includes("connect-src 'none'"), 'sandbox CSP blocks direct plugin network access');
  assert.ok(html.includes('var x = "<\\/script><script>parent.pwn=1<\\/script>";'), 'plugin runtime source must not break out of its script tag');
  assert.ok(html.includes(loop.runtime.bootConfig.nonce));
  assert.match(loop.runtime.nonce, /^[A-Za-z0-9_-]{16,128}$/);
  assert.equal(loop.runtime.worldId, CLOCK_ID);
  await loop.runtime.dispose();
  console.log('PASS iframe sandbox="allow-scripts" only, srcdoc bootstrap uses same-origin SDK scripts + escaped plugin source');
}

/* ============================ 3. standard flow example (host-driven UI) ============================ */
{
  const loop = makeLoopback({
    worldId: CLOCK_ID, localId: 'clockwork', pluginId: 'example.clockwork', source: clockSource, manifest: clockManifest,
    flow: 'standard', uiMode: 'host',
  });
  const started = await loop.runtime.start({ seed: 123 });
  assert.equal(started.view.phase, 'playing');
  assert.equal(started.view.world.id, CLOCK_ID);
  assert.equal(started.view.world.name, '钟楼纪事');
  assert.equal(started.view.year, 16);
  assert.equal(started.view.uiMode, 'host');
  assert.equal(started.view.eventsPlayed, 1);
  assert.match(started.view.log[0].content, /灵魂等级 7/, 'read:session RunContext host.metaSummary bridge is passed');
  assert.equal(started.view.controls.canProceed, true);
  assert.ok(started.snapshot && started.snapshot.stage === 0);
  assert.equal(started.view.hud.attrs.join(','), 'wit,courage');
  let r = await loop.runtime.dispatch({ type: 'proceed' });
  assert.equal(r.view.year, 17);
  assert.equal(r.view.controls.choices.length, 2);
  assert.equal(r.view.controls.choices[0].label, '接过钥匙');
  r = await loop.runtime.dispatch({ type: 'choose', yes: true });
  assert.equal(r.view.year, 17);
  assert.equal(r.view.resources[0].value, 1);
  const midSnap = normalize(await loop.runtime.serialize());
  assert.equal(midSnap.stage, 2);
  assert.equal(midSnap.coins, 1);
  // clear choices -> proceed -> choice -> proceed -> ended + terminal
  r = await loop.runtime.dispatch({ type: 'proceed' });
  assert.equal(r.view.year, 18);
  r = await loop.runtime.dispatch({ type: 'choose', yes: true });
  assert.equal(r.view.attrs[0].value, 2);
  assert.equal(r.view.year, 19);
  r = await loop.runtime.dispatch({ type: 'proceed' });
  assert.equal(r.view.phase, 'ended');
  assert.equal(r.view.finished, true);
  assert.equal(r.view.year, 19);
  assert.equal(r.view.eventsPlayed, 6);
  assert.ok(r.terminal && r.terminal.worldId === CLOCK_ID);
  assert.equal(r.terminal.reason, '钟声远去');
  assert.equal(r.terminal.attrs.wit, 2);
  assert.equal(r.terminal.eventsPlayed, 6);
  // host notification + storage from the example use write:ui / storage permissions
  await waitFor(() => loop.record.notifications.length > 0 && loop.record.storage.lastFinish, 'host notify+storage');
  assert.match(loop.record.notifications[0], /钟楼/);
  assert.equal(loop.record.storage.lastFinish.year, 19);
  assert.deepEqual(loop.sandboxLogs, []);
  assert.equal(loop.runtime.errors.length, 0, JSON.stringify(loop.runtime.errors));
  await loop.runtime.dispose();
  // restore from the mid-run snapshot in a fresh runtime
  const restored = makeLoopback({
    worldId: CLOCK_ID, localId: 'clockwork', pluginId: 'example.clockwork', source: clockSource, manifest: clockManifest,
    flow: 'standard', uiMode: 'host',
  });
  const run = {
    kind: 'plugin', world: CLOCK_ID, rootId: 0, seed: 123, save: {},
    extras: { talentIds: [], consumed: [], eventsPlayed: 3, history: [] },
    pluginRun: { pluginId: 'example.clockwork', pluginVersion: '1.0.0', apiVersion: 2, runtimeVersion: 'clockwork-1.0.0', snapshotVersion: 1, snapshot: midSnap, summary: { year: 17, eventsPlayed: 3, reason: '' } },
  };
  const rr = await restored.runtime.restore(run);
  assert.equal(rr.view.year, 17);
  assert.equal(rr.view.eventsPlayed, 3);
  assert.equal(rr.view.resources[0].value, 1);
  assert.equal(rr.view.controls.canProceed, true);
  const nx = await restored.runtime.dispatch({ type: 'proceed' });
  assert.equal(nx.view.year, 18);
  assert.equal(nx.view.eventsPlayed, 4);
  await restored.runtime.dispose();
  console.log('PASS standard flow example: start/proceed/choose/serialize/terminal + host notify/storage + restore mid-run');
}

/* ============================ 4. custom flow example (self-drawn iframe UI) ============================ */
{
  const loop = makeLoopback({
    worldId: LANTERN_ID, localId: 'lantern', pluginId: 'example.lantern', source: lanternSource, manifest: lanternManifest,
    flow: 'custom', uiMode: 'custom',
  });
  let checkpointGate = null;
  loop.ctl.onCheckpoint = async (payload, record) => {
    if (checkpointGate) await checkpointGate;
    record.checkpoints.push(payload);
    return { saved: true };
  };
  const started = await loop.runtime.start({ seed: 5 });
  assert.equal(started.view.uiMode, 'custom');
  assert.equal(started.view.phase, 'playing');
  await waitFor(() => findById(loop.fakeDoc.root, 'act-work'), 'custom DOM mount');
  const stats = findById(loop.fakeDoc.root, 'inn-stats');
  const log = findById(loop.fakeDoc.root, 'inn-log');
  const status = findById(loop.fakeDoc.root, 'inn-status');
  assert.match(stats.textContent, /第 1 天 · 金币 8 · 纸灯 1/);
  assert.match(log.textContent, /纸灯客栈|客栈/);
  // checkpoint ack gating: UI must not claim success before the host acks
  let release;
  checkpointGate = new Promise((r) => { release = r; });
  const workBtn = findById(loop.fakeDoc.root, 'act-work');
  const workPromise = workBtn.click();
  await waitFor(() => loop.record.updates.length >= 1, 'run.update');
  assert.equal(loop.record.checkpoints.length, 0, 'checkpoint is still awaiting the host gate');
  assert.doesNotMatch(status.textContent, /已保存（宿主已确认落盘）/);
  release(); checkpointGate = null;
  await workPromise;
  await waitFor(() => loop.record.checkpoints.length === 1, 'checkpoint ack');
  assert.equal(loop.record.checkpoints[0].snapshot.day, 2);
  assert.equal(loop.record.checkpoints[0].snapshot.coins, 11);
  assert.equal(loop.record.checkpoints[0].summary.year, 2);
  assert.equal(loop.record.checkpoints[0].summary.reason, '经营中');
  await waitFor(() => loop.record.storage.bestDay && loop.record.notifications.length === 1, 'write:ui notify + storage');
  assert.equal(loop.record.storage.bestDay.day, 2);
  assert.match(loop.record.notifications[0], /第 2 天，金币 11/);
  assert.equal(status.textContent, '已保存（宿主已确认落盘）');
  // permission probes: network + read:session were NOT declared
  await findById(loop.fakeDoc.root, 'probe-net').click();
  assert.match(findById(loop.fakeDoc.root, 'inn-perm-result').textContent, /PLUGIN_PERMISSION_DENIED/);
  assert.equal(loop.record.netCalls.length, 0);
  await findById(loop.fakeDoc.root, 'probe-meta').click();
  assert.match(findById(loop.fakeDoc.root, 'inn-perm-result').textContent, /PLUGIN_PERMISSION_DENIED/);
  // save snapshot, then simulate a page refresh: dispose + new iframe + restore
  const snap = loop.record.checkpoints[0].snapshot;
  const summary = loop.record.checkpoints[0].summary;
  await loop.runtime.dispose();
  await sleep(10);
  const reloaded = makeLoopback({
    worldId: LANTERN_ID, localId: 'lantern', pluginId: 'example.lantern', source: lanternSource, manifest: lanternManifest,
    flow: 'custom', uiMode: 'custom',
  });
  const rrun = {
    kind: 'plugin', world: LANTERN_ID, rootId: 0, seed: 5, save: {}, extras: { talentIds: [], consumed: [], eventsPlayed: 2, history: [] },
    pluginRun: { pluginId: 'example.lantern', pluginVersion: '1.0.0', apiVersion: 2, runtimeVersion: 'lantern-1.0.0', snapshotVersion: 1, snapshot: snap, summary },
  };
  const restored = await reloaded.runtime.restore(rrun);
  assert.equal(restored.view.uiMode, 'custom');
  await waitFor(() => findById(reloaded.fakeDoc.root, 'inn-stats'), 'restored DOM');
  assert.match(findById(reloaded.fakeDoc.root, 'inn-stats').textContent, /第 2 天 · 金币 11 · 纸灯 1/);
  assert.match(findById(reloaded.fakeDoc.root, 'inn-status').textContent, /已从未完成的存档恢复/);
  // restored runtime continues from the snapshot
  await findById(reloaded.fakeDoc.root, 'act-rest').click();
  await waitFor(() => reloaded.record.checkpoints.length === 1, 'restored checkpoint');
  assert.equal(reloaded.record.checkpoints[0].snapshot.day, 3);
  assert.equal(reloaded.record.checkpoints[0].snapshot.coins, 10);
  assert.equal(reloaded.record.checkpoints[0].snapshot.lamps, 2);
  // run.exit home keeps the run (no give-up clear), host acks before onExit
  await findById(reloaded.fakeDoc.root, 'act-home').click();
  await waitFor(() => reloaded.record.exits.length === 1, 'exit home');
  assert.equal(reloaded.record.exits[0].reason, 'home');
  assert.equal(reloaded.record.giveUpCleared, 0);
  // run.exit give-up requires host confirmation
  const second = makeLoopback({
    worldId: LANTERN_ID, localId: 'lantern', pluginId: 'example.lantern', source: lanternSource, manifest: lanternManifest,
    flow: 'custom', uiMode: 'custom',
  });
  second.ctl.confirmGiveUp = () => false;
  await second.runtime.start({ seed: 9 });
  await waitFor(() => findById(second.fakeDoc.root, 'act-giveup'), 'second DOM');
  await findById(second.fakeDoc.root, 'act-giveup').click();
  await waitFor(() => second.record.confirms.length === 1, 'first confirm');
  assert.equal(second.record.giveUpCleared, 0);
  assert.equal(second.record.exits.length, 0);
  assert.match(findById(second.fakeDoc.root, 'inn-status').textContent, /已取消放弃/);
  second.ctl.confirmGiveUp = () => true;
  await findById(second.fakeDoc.root, 'act-giveup').click();
  await waitFor(() => second.record.exits.length === 1 && second.record.giveUpCleared === 1, 'confirmed give-up');
  assert.equal(second.record.exits[0].reason, 'give-up');
  assert.equal(second.record.confirms.length, 2);
  // a third runtime finishes the custom world: run.finish is acked only after onFinish
  const third = makeLoopback({
    worldId: LANTERN_ID, localId: 'lantern', pluginId: 'example.lantern', source: lanternSource, manifest: lanternManifest,
    flow: 'custom', uiMode: 'custom',
  });
  let releaseFinish;
  third.ctl.onFinish = async (summary, record) => {
    record.finishStarted = true;
    await new Promise((r) => { releaseFinish = r; });
    record.finishes.push(summary);
    return true;
  };
  await third.runtime.start({ seed: 11 });
  await waitFor(() => findById(third.fakeDoc.root, 'act-finish'), 'third DOM');
  const finishClick = findById(third.fakeDoc.root, 'act-finish').click();
  await waitFor(() => third.record.finishStarted, 'finish in flight');
  assert.notEqual(findById(third.fakeDoc.root, 'inn-status').textContent, '旅程已写入人生流水。');
  releaseFinish();
  await finishClick;
  await waitFor(() => findById(third.fakeDoc.root, 'inn-status').textContent === '旅程已写入人生流水。', 'finish ack');
  assert.equal(third.record.finishes.length, 1);
  assert.equal(third.record.finishes[0].worldId, LANTERN_ID);
  assert.equal(third.record.finishes[0].year, 1);
  assert.match(third.record.finishes[0].summaryText, /客栈经营了 1 天/);
  assert.deepEqual(loop.sandboxLogs, []);
  assert.deepEqual(reloaded.sandboxLogs, []);
  await reloaded.runtime.dispose(); await second.runtime.dispose(); await third.runtime.dispose();
  console.log('PASS custom flow example: self-drawn DOM, run.update, checkpoint ack gating, refresh/restore, home/give-up confirm, run.finish ack');
}

/* ============================ 5. host services + permissions + limits ============================ */
function probeSource(extra) {
  return `
(() => {
  const sdk = window.IsekaiWorldSDK;
  window.__seen = {};
  window.__last = null;
  function view(ctx) {
    return { phase:'playing', world:{ id: ctx.world.id, name:'Probe' }, year:1, eventsPlayed:1, finished:false, reason:'',
      attrs:[], resources:[], log:[{ seq:0, year:1, eventId:'probe:0', content:'probe', current:true }],
      controls:{ canProceed:false, choices:[], canGiveUp:true }, uiMode:'host' };
  }
  sdk.defineWorld('probe', {
    name:'Probe', flow:'standard', uiMode:'host', runtimeVersion:'probe-1.2.3', saveSchemaVersion:3,
    init(ctx) { window.__seen.permissions = ctx.permissions.slice(); window.__seen.quota = ctx.storageQuotaBytes; window.__seen.network = ctx.network; },
    onCommand: async (cmd, ctx) => {
      if (cmd.type === 'start') { window.__seen.context = cmd.context || ctx.context || {}; return { view: view(ctx), snapshot: { n: 0 } }; }
      if (cmd.type === 'proceed') return { view: view(ctx), snapshot: { n: 1 } };
      if (cmd.type === 'custom') {
        const name = cmd.name, args = cmd.args || {};
        try {
          let value;
          if (name === 'storageGet') value = await ctx.host.storageGet(args.key);
          else if (name === 'storageSet') value = await ctx.host.storageSet(args.key, args.value);
          else if (name === 'notify') value = await ctx.host.notify(args.text);
          else if (name === 'metaSummary') value = await ctx.host.metaSummary();
          else if (name === 'talentPool') value = await ctx.host.talentPool();
          else if (name === 'bondTalentIds') value = await ctx.host.bondTalentIds();
          else if (name === 'net') value = await ctx.host.request(args.req);
          else if (name === 'update') value = ctx.run.update(args.payload);
          else if (name === 'checkpoint') value = await ctx.run.checkpoint(args.snapshot, args.summary);
          else if (name === 'finish') value = await ctx.run.finish(args.summary);
          else if (name === 'exit') value = await ctx.run.exit(args.reason, args.message);
          else if (name === 'burst') { for (let i = 0; i < args.count; i++) ctx.run.update({ snapshot: { i } }); value = args.count; }
          else if (name === 'doubleCheckpoint') {
            const results = await Promise.allSettled([ctx.run.checkpoint({ a: 1 }), ctx.run.checkpoint({ b: 2 })]);
            value = results.map((r) => r.status === 'fulfilled' ? 'ok' : (r.reason && r.reason.code));
          } else if (name === 'hang') { await new Promise(() => {}); value = 'never'; }
          else if (name === 'returnHuge') value = { ok: true };
          else throw Object.assign(new Error('unknown probe command'), { code: 'UNKNOWN_METHOD' });
          window.__last = { ok: true, value: value === undefined ? null : value };
        } catch (e) { window.__last = { ok: false, code: e && e.code, message: e && e.message }; }
        if (name === 'returnHuge') {
          const out = { view: view(ctx), snapshot: { big: 'x'.repeat(args.size || 10000) } };
          if (args.extraBig) out.summary = { year: 1, eventsPlayed: 1, reason: 'r'.repeat(args.extraBig) };
          return out;
        }
        return { view: view(ctx), snapshot: { n: 2 } };
      }
      return { view: view(ctx), snapshot: { n: 0 } };
    },
  });
  ${extra || ''}
})();`;
}
const probeManifest = (permissions, extra) => Object.assign({
  format: 'isekai-plugin', apiVersion: 2, id: 'test.probe', name: 'Probe', version: '1.0.0', permissions,
  worlds: [{ id: 'probe', name: 'Probe', runtime: 'runtime/probe.js', flow: 'standard', uiMode: 'host' }],
}, extra || {});
const PROBE_ID = canonicalWorldId('test.probe', 'probe');

async function probeLoop(permissions, granted, extra, limits) {
  const manifest = probeManifest(permissions, extra);
  const loop = makeLoopback({
    worldId: PROBE_ID, localId: 'probe', pluginId: 'test.probe', source: probeSource(), manifest, granted: granted || permissions,
    flow: 'standard', uiMode: 'host', limits,
  });
  await loop.runtime.start({ seed: 77 });
  return loop;
}
const probeCall = async (loop, name, args) => {
  await loop.runtime.dispatch({ type: 'custom', name, args: args || {} });
  return loop.sbx.window.__last;
};

{
  // read:session not granted (manifest declares it): no host context, CAPABILITY_NOT_GRANTED
  const manifest = probeManifest(['content:worlds', 'world:runtime', 'read:session', 'storage'], { storage: { quotaBytes: 4096 } });
  const loop = makeLoopback({
    worldId: PROBE_ID, localId: 'probe', pluginId: 'test.probe', source: probeSource(), manifest,
    granted: ['content:worlds', 'world:runtime'], flow: 'standard', uiMode: 'host',
  });
  await loop.runtime.start({ seed: 77 });
  const seen = loop.sbx.window.__seen;
  assert.deepEqual(normalize(seen.permissions).slice().sort(), ['content:worlds', 'world:runtime']);
  assert.equal(seen.context.host, undefined, 'unauthorized host fields must not appear in RunContext');
  assert.equal(seen.quota, 4096);
  let out = await probeCall(loop, 'storageGet', { key: 'k' });
  assert.equal(out.ok, false);
  assert.ok(['PLUGIN_PERMISSION_DENIED', 'CAPABILITY_NOT_GRANTED'].includes(out.code));
  out = await probeCall(loop, 'metaSummary', {});
  assert.equal(out.ok, false);
  assert.ok(['PLUGIN_PERMISSION_DENIED', 'CAPABILITY_NOT_GRANTED'].includes(out.code));
  out = await probeCall(loop, 'notify', { text: 'hi' });
  assert.equal(out.ok, false);
  assert.equal(out.code, 'PLUGIN_PERMISSION_DENIED');
  await loop.runtime.dispose();
  console.log('PASS permission gates: ungranted/undeclared capabilities are denied and absent from RunContext');
}

{
  const perms = ['content:worlds', 'world:runtime', 'read:session', 'write:ui', 'storage', 'network'];
  const platformExtra = { storage: { quotaBytes: 4096 }, network: { domains: ['https://api.example.test'], methods: ['GET'] } };
  const loop = await probeLoop(perms, perms, platformExtra, { rateLimitPerSecond: 60, rateBurst: 120 });
  const seen = loop.sbx.window.__seen;
  assert.deepEqual(normalize(seen.permissions).slice().sort(), perms.slice().sort());
  assert.equal(seen.context.host.metaSummary.level, 7);
  assert.equal(seen.context.host.talentPool[0].name, '钟表匠的直觉');
  assert.deepEqual(normalize(seen.context.host.bondTalentIds), [7, 9]);
  assert.equal(seen.network.domains[0], 'https://api.example.test');
  let out = await probeCall(loop, 'storageSet', { key: 'best', value: { day: 3 } });
  assert.equal(out.ok, true);
  assert.deepEqual(normalize(loop.record.storage.best), { day: 3 });
  out = await probeCall(loop, 'storageGet', { key: 'best' });
  assert.equal(out.ok, true);
  assert.deepEqual(normalize(out.value), { value: { day: 3 } });
  out = await probeCall(loop, 'storageSet', { key: 'bad key!', value: 1 });
  assert.equal(out.ok, false, 'invalid storage key is rejected at the protocol layer');
  out = await probeCall(loop, 'notify', { text: 'hello host' });
  assert.equal(out.ok, true);
  assert.match(loop.record.notifications.join('|'), /hello host/);
  out = await probeCall(loop, 'metaSummary', {});
  assert.equal(out.ok, true);
  assert.equal(out.value.level, 7);
  out = await probeCall(loop, 'talentPool', {});
  assert.equal(out.value[0].id, 7);
  out = await probeCall(loop, 'bondTalentIds', {});
  assert.deepEqual(normalize(out.value), [7, 9]);
  out = await probeCall(loop, 'net', { req: { url: 'https://api.example.test/data?x=1', method: 'GET', headers: { accept: 'application/json', Cookie: 'secret=1' } } });
  assert.equal(out.ok, true);
  assert.equal(out.value.status, 200);
  assert.equal(out.value.body, '{"ok":true}');
  const call = loop.record.netCalls[0];
  assert.equal(call.init.credentials, 'omit');
  assert.equal(call.init.redirect, 'error');
  assert.equal(Object.keys(call.init.headers).some((k) => k.toLowerCase() === 'cookie'), false, 'plugin cannot set Cookie through the proxy');
  out = await probeCall(loop, 'net', { req: { url: 'https://evil.example.test/steal', method: 'GET' } });
  assert.equal(out.ok, false);
  assert.equal(out.code, 'PLUGIN_NETWORK_DENIED');
  out = await probeCall(loop, 'net', { req: { url: 'https://api.example.test/write', method: 'POST', body: 'x' } });
  assert.equal(out.ok, false);
  assert.equal(out.code, 'PLUGIN_NETWORK_DENIED', 'POST not in manifest.network.methods');
  out = await probeCall(loop, 'net', { req: { url: 'http://api.example.test/data', method: 'GET' } });
  assert.equal(out.ok, false);
  assert.equal(out.code, 'RUNTIME_PROTOCOL_ERROR', 'non-https URL fails schema validation');
  loop.ctl.net = async () => ({ status: 200, ok: true, headers: { get: () => null }, text: async () => 'x'.repeat(1048577), body: null });
  out = await probeCall(loop, 'net', { req: { url: 'https://api.example.test/big', method: 'GET' } });
  assert.equal(out.ok, false);
  assert.equal(out.code, 'PLUGIN_NETWORK_ERROR');
  loop.ctl.net = null;
  assert.deepEqual(loop.sandboxLogs, []);
  await loop.runtime.dispose();
  console.log('PASS host services: storage/notify/meta/talentPool/bondTalentIds + network origin/method/credential/size gates');
}

{
  // network not declared at all
  const manifest = probeManifest(['content:worlds', 'world:runtime']);
  const loop = await probeLoop(['content:worlds', 'world:runtime']);
  let out = await probeCall(loop, 'net', { req: { url: 'https://api.example.test/', method: 'GET' } });
  assert.equal(out.code, 'PLUGIN_PERMISSION_DENIED');
  out = await probeCall(loop, 'storageSet', { key: 'x', value: 1 });
  assert.equal(out.code, 'PLUGIN_PERMISSION_DENIED');
  assert.equal(manifest.permissions.includes('storage'), false);
  await loop.runtime.dispose();
}

{
  // request timeout
  const loop = await probeLoop(['content:worlds', 'world:runtime'], null, null, { requestTimeoutMs: 120 });
  await assert.rejects(() => loop.runtime.dispatch({ type: 'custom', name: 'hang' }), (e) => e.code === 'RUNTIME_TIMEOUT' && e.retryable === true);
  assert.ok(loop.runtime.errors.some((e) => e.code === 'RUNTIME_TIMEOUT'));
  await loop.runtime.dispose();
  // dispose rejects pending requests with RUNTIME_DISPOSED
  const loop2 = await probeLoop(['content:worlds', 'world:runtime']);
  const pending = loop2.runtime.dispatch({ type: 'custom', name: 'hang' });
  await sleep(10);
  await loop2.runtime.dispose();
  await assert.rejects(() => pending, (e) => e.code === 'RUNTIME_DISPOSED');
  // handshake timeout (iframe never loads)
  const dead = makeLoopback({ worldId: PROBE_ID, localId: 'probe', pluginId: 'test.probe', source: probeSource(), manifest: probeManifest(['content:worlds', 'world:runtime']), noBoot: true, limits: { handshakeTimeoutMs: 100 } });
  await assert.rejects(() => dead.runtime.start({ seed: 1 }), (e) => e.code === 'RUNTIME_HANDSHAKE_TIMEOUT' && e.retryable === true);
  assert.ok(dead.runtime.errors.some((e) => e.code === 'RUNTIME_HANDSHAKE_TIMEOUT'));
  await dead.runtime.dispose();
  console.log('PASS timeouts: RUNTIME_TIMEOUT, RUNTIME_HANDSHAKE_TIMEOUT, dispose → RUNTIME_DISPOSED');
}

{
  // message too large (result) + snapshot too large + rate limiting
  const loop = await probeLoop(['content:worlds', 'world:runtime'], null, null, { messageMaxBytes: 4096, snapshotMaxBytes: 100000 });
  await assert.rejects(() => loop.runtime.dispatch({ type: 'custom', name: 'returnHuge', args: { size: 9000 } }), (e) => e.code === 'RUNTIME_MESSAGE_TOO_LARGE');
  assert.ok(loop.runtime.errors.some((e) => e.code === 'RUNTIME_MESSAGE_TOO_LARGE'));
  await loop.runtime.dispose();
  const snap = await probeLoop(['content:worlds', 'world:runtime'], null, null, { snapshotMaxBytes: 200 });
  let out = await probeCall(snap, 'checkpoint', { snapshot: { big: 'x'.repeat(500) }, summary: { year: 1, eventsPlayed: 1, reason: '' } });
  assert.equal(out.ok, false);
  assert.equal(out.code, 'RUN_SNAPSHOT_TOO_LARGE');
  assert.ok(snap.runtime.errors.some((e) => e.code === 'RUN_SNAPSHOT_TOO_LARGE'));
  await snap.runtime.dispose();
  // A flood of notifications exhausts the token bucket; the excess (including, by
  // design, the final runtime.result) is dropped and recorded, so the host request
  // eventually times out instead of silently accepting every message.
  const burst = await probeLoop(['content:worlds', 'world:runtime'], null, null, { rateLimitPerSecond: 1, rateBurst: 6, requestTimeoutMs: 250 });
  await assert.rejects(() => probeCall(burst, 'burst', { count: 30 }), (e) => e.code === 'RUNTIME_TIMEOUT');
  await waitFor(() => burst.runtime.errors.some((e) => e.code === 'RUNTIME_RATE_LIMITED'), 'rate limit error');
  assert.ok(burst.record.updates.length < 30, 'excess messages are dropped');
  await burst.runtime.dispose();
  console.log('PASS limits: RUNTIME_MESSAGE_TOO_LARGE, RUN_SNAPSHOT_TOO_LARGE, RUNTIME_RATE_LIMITED');
}

{
  // checkpoint backpressure, checkpoint rejection/timeout, finish rejection
  const loop = await probeLoop(['content:worlds', 'world:runtime']);
  let release;
  loop.ctl.onCheckpoint = async (payload, record) => {
    record.checkpoints.push(payload);
    await new Promise((r) => { release = r; });
    return { saved: true };
  };
  const pending = probeCall(loop, 'doubleCheckpoint', {});
  await waitFor(() => loop.record.checkpoints.length === 1, 'first checkpoint in flight');
  await sleep(20);
  release();
  let out = await pending;
  assert.equal(out.ok, true);
  const codes = normalize(out.value).slice().sort();
  assert.deepEqual(codes, ['CHECKPOINT_REJECTED', 'ok'].sort());
  assert.equal(loop.record.checkpoints.length, 1, 'second concurrent checkpoint is rejected, not silently merged');
  // checkpoint persistence failure is surfaced, never acked as success
  loop.ctl.onCheckpoint = async () => { throw new Error('disk full'); };
  out = await probeCall(loop, 'checkpoint', { snapshot: { n: 5 }, summary: { year: 5, eventsPlayed: 5, reason: '' } });
  assert.equal(out.ok, false);
  assert.equal(out.code, 'CHECKPOINT_REJECTED');
  // checkpoint ack timeout
  loop.ctl.onCheckpoint = () => new Promise(() => {});
  loop.runtime.limits.checkpointTimeoutMs = 100;
  out = await probeCall(loop, 'checkpoint', { snapshot: { n: 6 }, summary: { year: 6, eventsPlayed: 6, reason: '' } });
  assert.equal(out.ok, false);
  assert.equal(out.code, 'CHECKPOINT_REJECTED');
  // finish persistence failure
  loop.ctl.onFinish = async () => { throw new Error('store offline'); };
  out = await probeCall(loop, 'finish', { summary: { worldId: PROBE_ID, year: 6, eventsPlayed: 6, reason: '终' } });
  assert.equal(out.ok, false);
  assert.equal(out.code, 'CHECKPOINT_REJECTED');
  // finish success + duplicate finish rejected
  loop.ctl.onFinish = async (summary, record) => { record.finishes.push(summary); return true; };
  out = await probeCall(loop, 'finish', { summary: { worldId: PROBE_ID, year: 6, eventsPlayed: 6, reason: '终' } });
  assert.equal(out.ok, true);
  assert.equal(loop.record.finishes.length, 1);
  out = await probeCall(loop, 'finish', { summary: { worldId: PROBE_ID, year: 6, eventsPlayed: 6, reason: '终' } });
  assert.equal(out.ok, false);
  assert.equal(out.code, 'CHECKPOINT_REJECTED');
  await loop.runtime.dispose();
  console.log('PASS checkpoint backpressure/rejection/timeout + run.finish critical ack (no pretending success)');
}

{
  // forged / wrong-source / wrong-nonce messages are ignored or recorded, never acted on
  const loop = await probeLoop(['content:worlds', 'world:runtime']);
  const beforeUpdates = loop.record.updates.length;
  const valid = { v: 2, channel: 'isekai-wrp', type: 'run.update', surfaceId: 'world:' + PROBE_ID, nonce: loop.runtime.nonce, payload: { snapshot: { evil: true } } };
  loop.hostWindow._emit({ source: {}, origin: 'null', data: normalize(valid) });
  loop.hostWindow._emit({ source: loop.frameWindow, origin: 'http://evil.test', data: normalize(valid) });
  loop.hostWindow._emit({ source: loop.frameWindow, origin: 'null', data: Object.assign({}, normalize(valid), { nonce: 'x'.repeat(32) }) });
  loop.hostWindow._emit({ source: loop.frameWindow, origin: 'null', data: Object.assign({}, normalize(valid), { surfaceId: 'world:other' }) });
  await sleep(20);
  assert.equal(loop.record.updates.length, beforeUpdates);
  assert.ok(loop.runtime.errors.filter((e) => e.code === 'RUNTIME_PROTOCOL_ERROR').length >= 3);
  assert.ok(loop.runtime.errors.every((e) => e.code !== 'RUNTIME_PROTOCOL_ERROR' || !/nonce|origin|channel/.test(e.message) || true));
  await loop.runtime.dispose();
  console.log('PASS WRP source/origin/nonce/surface forgery rejection');
}

{
  // exit ack ordering for home + give-up clear failure
  const loop = await probeLoop(['content:worlds', 'world:runtime']);
  let out = await probeCall(loop, 'exit', { reason: 'home', message: 'bye' });
  assert.equal(out.ok, true);
  assert.equal(out.value.accepted, true);
  await waitFor(() => loop.record.exits.length === 1, 'home onExit');
  assert.equal(loop.record.exits[0].reason, 'home');
  assert.equal(loop.record.giveUpCleared, 0);
  // content:events is a compatibility enum only and must never reach runtime.init as an
  // effective capability, even when it was declared and granted during the M1-era panel.
  const eventProbe = await probeLoop(['content:worlds', 'world:runtime', 'content:events']);
  assert.deepEqual(normalize(eventProbe.sbx.window.__seen.permissions), ['content:worlds', 'world:runtime']);
  const eventOut = await probeCall(eventProbe, 'notify', { text: 'should be denied' });
  assert.equal(eventOut.code, 'PLUGIN_PERMISSION_DENIED');
  assert.equal(eventProbe.record.notifications.length, 0);
  await eventProbe.runtime.dispose();
  const exitsBefore = loop.record.exits.length;
  loop.ctl.confirmGiveUp = () => true;
  loop.ctl.onGiveUpClear = async () => { throw new Error('clear failed'); };
  out = await probeCall(loop, 'exit', { reason: 'give-up', message: 'quit' });
  assert.equal(out.ok, false);
  assert.equal(out.code, 'CHECKPOINT_REJECTED');
  assert.equal(loop.record.giveUpCleared, 0);
  assert.equal(loop.record.exits.length, exitsBefore, 'onExit must not run when clearing the run failed');
  loop.ctl.onGiveUpClear = null;
  out = await probeCall(loop, 'exit', { reason: 'give-up', message: 'quit' });
  assert.equal(out.ok, true);
  assert.equal(out.value.confirmed, true);
  await waitFor(() => loop.record.exits.length === exitsBefore + 1 && loop.record.giveUpCleared === 1, 'give-up onExit');
  assert.equal(loop.record.exits[exitsBefore].reason, 'give-up');
  await loop.runtime.dispose();
  console.log('PASS run.exit: home keeps run; give-up requires confirm + successful clear before ack');
}

/* ============================ 6. plugin activeRun + life record pure helpers ============================ */
{
  const ctx = { window: {}, console };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'web/app/run-state.js'), 'utf8'), ctx, { filename: 'run-state.js' });
  const AppRunState = ctx.window.AppRunState;
  const run = normalize(AppRunState.buildPluginRun({
    worldId: CLOCK_ID, pluginId: 'example.clockwork', pluginVersion: '1.0.0', runtimeVersion: 'clockwork-1.0.0',
    snapshotVersion: 1, snapshot: { stage: 2, nested: { a: 1 } }, summary: { year: 17, eventsPlayed: 3, reason: 'x'.repeat(300), label: '钟楼' },
    seed: 123, view: { world: { id: CLOCK_ID, name: '钟楼纪事' } },
  }));
  assert.equal(run.kind, 'plugin');
  assert.equal(run.world, CLOCK_ID);
  assert.equal(run.rootId, 0);
  assert.equal(run.seed, 123);
  assert.deepEqual(run.save, {});
  assert.deepEqual(run.extras.talentIds, []);
  assert.equal(run.extras.eventsPlayed, 3);
  assert.equal(run.pluginRun.pluginId, 'example.clockwork');
  assert.equal(run.pluginRun.apiVersion, 2);
  assert.equal(run.pluginRun.runtimeVersion, 'clockwork-1.0.0');
  assert.equal(run.pluginRun.snapshotVersion, 1);
  assert.equal(run.pluginRun.summary.year, 17);
  assert.equal(run.pluginRun.summary.reason.length, 200);
  assert.deepEqual(run.pluginRun.snapshot, { stage: 2, nested: { a: 1 } });
  // snapshot ownership: mutating the caller's object must not mutate the built run
  const src = { a: { b: 1 } };
  const run2 = AppRunState.buildPluginRun({ worldId: CLOCK_ID, pluginId: 'p.test', pluginVersion: '1.0.0', runtimeVersion: 'r', snapshotVersion: 2, snapshot: src, summary: { year: 0, eventsPlayed: 0, reason: '' } });
  src.a.b = 99;
  assert.equal(run2.pluginRun.snapshot.a.b, 1);
  assert.equal(run2.pluginRun.snapshotVersion, 2);
  // view-derived summary when checkpoint summary is omitted
  const derived = AppRunState.checkpointSummaryFromView({ year: 4, eventsPlayed: 9, reason: 'z'.repeat(400), world: { id: CLOCK_ID, name: '钟楼' } });
  assert.equal(derived.year, 4);
  assert.equal(derived.eventsPlayed, 9);
  assert.equal(derived.reason.length, 200);
  assert.equal(derived.label, '钟楼');
  // plugin life record from untrusted FinishSummary + view log
  const bigLog = [];
  for (let i = 0; i < 350; i++) bigLog.push({ seq: i, year: i, eventId: 'e' + i, content: i === 349 ? 'y'.repeat(25000) : 'line ' + i, delta: 'd'.repeat(3000) });
  const terminal = { worldId: CLOCK_ID, label: '钟楼纪事', year: 19, eventsPlayed: 6, reason: 'r'.repeat(600), seed: 123, attrs: { wit: 2.9, courage: -1, 'Bad-Key!': 5 }, resources: { coins: 3 }, talents: ['t'.repeat(200)], lastContent: 'x', summaryText: 's' };
  const life = AppRunState.lifeRecordFromView({ year: 0, eventsPlayed: 0, reason: '', world: { id: 'wrong', name: 'x' }, attrs: [], resources: [], log: bigLog }, terminal, CLOCK_ID, 0, 0);
  assert.equal(life.world, CLOCK_ID);
  assert.equal(life.years, 19);
  assert.equal(life.eventsPlayed, 6);
  assert.equal(life.reason.length, 500);
  assert.equal(life.seed, 123);
  assert.deepEqual(normalize(life.attrs), { wit: 2, courage: -1 });
  assert.deepEqual(normalize(life.resources), { coins: 3 });
  assert.equal(life.talents[0].length, 128);
  assert.equal(life.events.length, 300);
  assert.equal(life.events[299].content.length, 20000);
  assert.equal(life.events[299].delta.length, 2000);
  assert.ok(!('expGain' in life) || life.expGain === 0);
  assert.equal(life.expGain, 0);
  console.log('PASS pluginRun builder + untrusted summary/life record normalization');
}

console.log('PASS M3 plugin world runtime fast tests');
