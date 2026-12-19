#!/usr/bin/env node
/**
 * ADR-0125 M5 fast gate (no browser): SlotHost ↔ WRP slot surface over an in-process
 * VM loopback, plus heartbeat/crash detection and network redirect hardening.
 *
 * Covers: contribution gating (enabled/permission/sdk), srcdoc hardening (host-owned
 * bootstrap + CSP before any author script), handshake, run.update height clamp,
 * storage scoped per plugin, notify, network gates (https/method/cookie/redirect),
 * disallowed message kinds (run.checkpoint never persists on a slot surface),
 * runtime.pong liveness + missed-pong degrade to placeholder, dispose cleanup, and the
 * shared world-runtime proxy redirect policy (per-hop allowlist: fetch is pinned to
 * redirect:'error', so a declared origin can never bounce through an undeclared one).
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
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
function canonicalWorldId(pluginId, localId) {
  const hash8 = crypto.createHash('sha256').update(pluginId, 'utf8').digest('hex').slice(0, 8);
  return ('px-' + hash8 + '-' + localId).slice(0, 64);
}

/* ---------------- fake DOM ---------------- */

class FakeNode {
  constructor(tag, doc) {
    this.tagName = String(tag).toUpperCase(); this.nodeType = 1; this.ownerDocument = doc;
    this.children = []; this.parentNode = null; this.style = {}; this.dataset = {}; this.attributes = {};
    this.listeners = {}; this._text = ''; this.disabled = false; this.hidden = false; this.id = '';
    this.classList = { _set: new Set(), contains(c) { return this._set.has(c); }, add(c) { this._set.add(c); }, toggle(c, on) { if (on) this._set.add(c); else this._set.delete(c); } };
  }
  set textContent(v) { this._text = String(v == null ? '' : v); this.children = []; }
  get textContent() { return this.children.length ? this._text + this.children.map((c) => c.textContent).join('') : this._text; }
  set innerHTML(v) { this._text = ''; this.children = []; }
  appendChild(child) { if (child.parentNode && child.parentNode.removeChild) child.parentNode.removeChild(child); child.parentNode = this; this.children.push(child); return child; }
  insertBefore(node, ref) { const i = this.children.indexOf(ref); if (i < 0) return this.appendChild(node); node.parentNode = this; this.children.splice(i, 0, node); return node; }
  removeChild(child) { const i = this.children.indexOf(child); if (i >= 0) this.children.splice(i, 1); child.parentNode = null; return child; }
  setAttribute(k, v) { this.attributes[k] = String(v); if (k === 'id') this.id = String(v); if (k === 'class') String(v).split(/\s+/).forEach((c) => c && this.classList.add(c)); }
  getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attributes, k) ? this.attributes[k] : null; }
  addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); }
  removeEventListener(type, fn) { const a = this.listeners[type] || []; const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); }
  fireLoad() { for (const fn of (this.listeners.load || []).slice()) fn(); }
  querySelector(sel) {
    const m = /^\[data-isekai-slot="([^"]+)"\]$/.exec(sel);
    const walk = (n) => {
      for (const c of n.children || []) {
        if (m && c.getAttribute && c.getAttribute('data-isekai-slot') === m[1]) return c;
        const hit = walk(c); if (hit) return hit;
      }
      return null;
    };
    return walk(this);
  }
  closest(sel) { let n = this; while (n) { if (sel === '.screen' && n.classList && n.classList.contains('screen')) return n; n = n.parentNode; } return null; }
}

function makeFakeDoc() {
  const body = new FakeNode('body');
  const anchors = {};
  for (const slot of ['home.panel', 'world.afterList', 'play.sidebar', 'death.afterSummary']) {
    const screen = new FakeNode('section');
    screen.setAttribute('class', 'screen active');
    const anchor = new FakeNode('div');
    anchor.setAttribute('data-isekai-slot', slot);
    screen.appendChild(anchor);
    body.appendChild(screen);
    anchors[slot] = anchor;
  }
  return {
    body, anchors, hidden: false, baseURI: BASE,
    createElement(tag) { return new FakeNode(tag, this); },
    createTextNode(text) { return { nodeType: 3, textContent: String(text), parentNode: null }; },
    getElementById(id) { return id === 'isekai-world-root' ? body : null; },
    querySelector(sel) { return body.querySelector(sel); },
  };
}

/* ---------------- host context ---------------- */

function loadHostContext(options) {
  const opts = options || {};
  const listeners = new Set();
  const hostWindow = {
    postMessage: () => {},
    addEventListener(type, fn) { if (type === 'message') listeners.add(fn); },
    removeEventListener(type, fn) { if (type === 'message') listeners.delete(fn); },
    emit(event) { for (const fn of Array.from(listeners)) fn(event); },
  };
  const ctx = {
    window: hostWindow, console, setTimeout, clearTimeout, setInterval, clearInterval,
    URL, URLSearchParams, TextEncoder, TextDecoder,
    crypto: globalThis.crypto, AbortController,
    fetch: opts.fetchImpl || ((...args) => fetch(...args)),
  };
  vm.createContext(ctx);
  for (const rel of [
    'web/core/engine/runtime-contract.js',
    'web/extensions/contract.js',
    'web/extensions/protocol.js',
    'web/extensions/world-runtime-host.js',
    'web/extensions/slot-host.js',
  ]) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), ctx, { filename: rel });
  }
  return { ctx, hostWindow };
}

/* ============================ 1. pure helpers ============================ */
{
  const HOST = loadHostContext();
  const SlotHost = HOST.hostWindow.IsekaiSlotHost;
  const C = HOST.hostWindow.IsekaiExtensionContract;
  assert.ok(SlotHost && typeof SlotHost.create === 'function');
  assert.deepEqual(Array.from(C.slots), ['home.panel', 'world.afterList', 'play.sidebar', 'death.afterSummary']);
  assert.deepEqual(Array.from(C.slotModes), ['inline', 'card', 'drawer']);

  const srcdoc = SlotHost.buildSlotSrcdoc({
    html: '<!doctype html><html lang="zh-CN"><head><title>t</title></head><body><p>hi</p><script>parent.pwn=1<\/script></body></html>',
    mode: 'card', baseUrl: BASE, bootInfo: { surfaceId: 'slot:x:y', nonce: 'n'.repeat(20), apiVersion: 2, sdkVersion: '2.0.0', mode: 'slot' },
    slotSdkUrl: 'http://127.0.0.1:8787/extensions/sdk/isekai-world-sdk.js',
  });
  const injectAt = srcdoc.indexOf('__ISEKAI_SLOT_BOOT__');
  const authorAt = srcdoc.indexOf('parent.pwn=1');
  assert.ok(injectAt >= 0 && authorAt > injectAt, 'host bootstrap must precede author script');
  assert.ok(srcdoc.includes("connect-src 'none'"), 'slot CSP blocks direct network from widgets');
  assert.ok(srcdoc.includes("frame-src 'none'") && srcdoc.includes("object-src 'none'"), 'slot CSP blocks nested frames/objects');
  assert.ok(srcdoc.includes('extensions/sdk/isekai-world-sdk.js'), 'slot loads official SDK bundle same-origin');
  assert.ok(!/<base /.test(srcdoc), 'srcdoc must not widen base URI');
  const frag = SlotHost.buildSlotSrcdoc({ html: '<p>plain</p>', mode: 'inline', baseUrl: BASE, bootInfo: { surfaceId: 'slot:a:b', nonce: 'x'.repeat(20) } });
  assert.ok(frag.includes('isekai-slot-root') && frag.includes('<p>plain</p>'));

  const pkgOf = (manifest) => ({ version: '1.0.0', descriptor: { manifest } });
  const baseManifest = {
    format: 'isekai-plugin', apiVersion: 2, id: 'author.slots', name: 'S', version: '1.0.0',
    permissions: ['ui:slots'], ui: [{ id: 'w1', slot: 'home.panel', entry: 'ui/w1.html', mode: 'card', title: 'W1' }],
  };
  const lib = {
    async listPlugins() {
      return [
        { pluginId: 'author.off', enabled: false, activeVersion: '1.0.0', grantedPermissions: ['ui:slots'] },
        { pluginId: 'author.noperm', enabled: true, activeVersion: '1.0.0', grantedPermissions: [] },
        { pluginId: 'author.newsdk', enabled: true, activeVersion: '1.0.0', grantedPermissions: ['ui:slots'] },
        { pluginId: 'author.slots', enabled: true, activeVersion: '1.0.0', grantedPermissions: ['ui:slots'] },
      ];
    },
    async getPackage(pluginId) {
      if (pluginId === 'author.newsdk') return pkgOf({ ...baseManifest, ui: [{ ...baseManifest.ui[0], minSdkVersion: '99.0.0' }] });
      if (pluginId === 'author.slots') return pkgOf(baseManifest);
      return null;
    },
  };
  const contributions = await SlotHost.listSlotContributions(lib, { list: () => [] });
  assert.equal(contributions.length, 2, 'disabled and ungranted plugins are excluded');
  const newsdk = contributions.find((c) => c.pluginId === 'author.newsdk');
  assert.equal(newsdk.unavailable, '需要 SDK ≥ 99.0.0', 'sdk-gated contribution degrades with reason');
  console.log('PASS M5 slot helpers: srcdoc hardening order/CSP + contribution gating (enabled/permission/sdk)');
}

/* ============================ 2. slot surface loopback ============================ */
{
  const SLOT_CONTRIB = {
    pluginId: 'author.slots', pluginVersion: '1.0.0', pluginName: 'Slots',
    manifest: { permissions: ['ui:slots', 'storage', 'write:ui', 'network'], storage: { quotaBytes: 4096 }, network: { domains: ['https://api.example.test'], methods: ['GET'] } },
    grantedPermissions: ['ui:slots', 'storage', 'write:ui', 'network'],
    id: 'w1', slot: 'home.panel', entry: 'ui/w1.html', mode: 'card', title: '小部件', unavailable: '',
  };
  const netLog = [];
  const record = { storage: {}, notifications: [], netCalls: netLog };
  const HOST = loadHostContext({
    fetchImpl: async (url, init) => { netLog.push({ url, init }); return { status: 200, ok: true, headers: { get: () => null }, text: async () => '{"ok":1}', body: null }; },
  });
  // ---- widget realm: run the REAL SDK (window.IsekaiWorldSDK.mountSlot path) ----
  // The fake window must behave like a browser event target for BOTH realms: handlers
  // added from the module side (the test's widget inline script) and from inside the vm
  // (the SDK slot client) all live in one set, and each receives a host-window-source
  // event with realm-correct payloads.
  const widgetMessageHandlers = new Set();
  const widgetWin = {
    parent: HOST.hostWindow,
    addEventListener(type, fn) { if (type === 'message') widgetMessageHandlers.add(fn); },
    removeEventListener(type, fn) { if (type === 'message') widgetMessageHandlers.delete(fn); },
    postMessage(msg) {
      // host → widget (host calls iframe.contentWindow.postMessage): deliver into the
      // widget realm listeners with a clone in that realm.
      const text = JSON.stringify(msg);
      const cloned = vm.runInContext('JSON.parse(' + JSON.stringify(text) + ')', widgetCtx);
      setTimeout(() => { for (const fn of Array.from(widgetMessageHandlers)) fn({ source: HOST.hostWindow, data: cloned }); }, 0);
    },
  };
  if (process.env.M5_DEBUG) {
    const origPm = widgetWin.postMessage.bind(widgetWin);
    widgetWin.postMessage = (m) => { console.log('host->widget', m && m.type); origPm(m); };
  }
  HOST.hostWindow.postMessage = (msg) => {
    // widget → host (widget calls parent.postMessage): opaque-origin delivery with a
    // clone in the HOST realm (protocol.js rejects foreign-realm objects).
    const text = JSON.stringify(msg);
    const cloned = vm.runInContext('JSON.parse(' + JSON.stringify(text) + ')', HOST.ctx);
    setTimeout(() => { HOST.hostWindow.emit({ source: widgetWin, origin: 'null', data: cloned }); }, 0);
  };
  const doc = makeFakeDoc();
  const sdkSource = fs.readFileSync(path.join(ROOT, 'web/extensions/sdk/isekai-world-sdk.js'), 'utf8');
  const widgetDoc = { body: { scrollHeight: 99999, offsetHeight: 0 }, documentElement: { scrollHeight: 0 }, readyState: 'complete', addEventListener() {} };
  const widgetCtx = vm.createContext({
    window: widgetWin, document: widgetDoc, console: { log() {}, warn() {}, error() {} },
    setTimeout, clearTimeout, JSON, Math, Number, String, Boolean, Object, Array, Map, Set, Promise, Error, Date,
  });
  const contractSource = fs.readFileSync(path.join(ROOT, 'web/core/engine/runtime-contract.js'), 'utf8');
  vm.runInContext(contractSource, widgetCtx, { filename: 'runtime-contract.js' });
  vm.runInContext(sdkSource, widgetCtx, { filename: 'isekai-world-sdk.js' });
  const SlotSurface = HOST.hostWindow.IsekaiSlotHost.SlotSurface;
  const surface = new SlotSurface(SLOT_CONTRIB, {
    html: '<!doctype html><html><head><title>w</title></head><body><p>hello slot</p></body></html>',
    baseUrl: BASE, document: doc, window: HOST.hostWindow, csp: true,
    limits: { heartbeatIntervalMs: 250, heartbeatMisses: 3, handshakeTimeoutMs: 10000, requestTimeoutMs: 5000, rateBurst: 120, rateLimitPerSecond: 60 },
    hostServices: {
      storage: {
        get: async (key, pluginId) => (record.storage[pluginId] && record.storage[pluginId][key] !== undefined ? record.storage[pluginId][key] : null),
        set: async (key, value, pluginId) => { (record.storage[pluginId] = record.storage[pluginId] || {})[key] = normalize(value); return true; },
      },
      notify: async (text) => { record.notifications.push(text); },
    },
    createFrame: () => {
      const node = doc.createElement('iframe');
      node.contentWindow = widgetWin;
      return node;
    },
  });
  doc.anchors['home.panel'].appendChild(surface.iframe);

  // Browser order: srcdoc scripts (boot marker + SDK + host mount + widget inline script)
  // all run while parsing; the load event fires afterwards and THEN the host sends init.
  vm.runInContext('window.__ISEKAI_SLOT_BOOT__=' + JSON.stringify({
    surfaceId: surface.surfaceId, worldId: 'w1', nonce: surface.nonce, apiVersion: 2, sdkVersion: '2.0.0', mode: 'slot',
  }) + '; window.__SLOT_CTX__ = window.IsekaiWorldSDK.mountSlot();', widgetCtx, { filename: 'widget-document.js' });
  const slotClient = vm.runInContext('window.__SLOT_CTX__', widgetCtx);
  assert.ok(slotClient && slotClient.surfaceId === surface.surfaceId, 'real SDK mounted the slot client');
  vm.runInContext('window.__SLOT_CTX__.resize();', widgetCtx);
  surface.iframe.fireLoad();
  await waitFor(() => surface.ready, 'slot handshake', 2000);
  assert.equal(surface.state, 'ready');
  // Height reporting flows through the real SDK client (clamped host-side to card bounds).
  await waitFor(() => surface.lastHeight > 0, 'height apply via SDK resize report', 1500);
  assert.equal(surface.lastHeight, 720, 'card mode height clamps to 720 max');
  // Storage / notify / network flow through the real SDK bridge calls.
  vm.runInContext('window.__SLOT_CTX__.storageSet("innCorner", { day: 3, coins: 14 })', widgetCtx);
  await waitFor(() => record.storage['author.slots'] && record.storage['author.slots'].innCorner, 'storage set');
  assert.deepEqual(normalize(record.storage['author.slots'].innCorner), { day: 3, coins: 14 });
  vm.runInContext('window.__SLOT_CTX__.notify("greet")', widgetCtx);
  await waitFor(() => record.notifications.length === 1, 'notify');
  // The SDK client exposes no network bridge on purpose (slots use storage/notify only);
  // the host-side gate still enforces the shared proxy policy for any declared request.
  const surfaceNet = await surface._dispatchHost({ type: 'host.net.request', id: 'q3', payload: { url: 'https://api.example.test/x', method: 'GET' } });
  assert.equal(surfaceNet.status, 200);
  assert.equal(netLog[netLog.length - 1].init.credentials, 'omit');
  assert.equal(netLog[netLog.length - 1].init.redirect, 'error');
  await assert.rejects(() => surface._dispatchHost({ type: 'host.net.request', id: 'q4', payload: { url: 'https://evil.test/x', method: 'GET' } }), (e) => e.code === 'PLUGIN_NETWORK_DENIED');
  // Disallowed kinds never reach the host persistence layer:
  HOST.hostWindow.postMessage({ v: 2, channel: 'isekai-wrp', type: 'run.checkpoint', id: 'q5', surfaceId: surface.surfaceId, nonce: surface.nonce, payload: { snapshot: { a: 1 } } });
  await waitFor(() => surface.errors.some((e) => e.code === 'RUNTIME_PROTOCOL_ERROR'), 'checkpoint refused on slot surface');
  assert.equal(record.checkpoints === undefined, true, 'slot host never persists checkpoints');
  // Heartbeat: the SDK client answers pongs; silence degrades after misses.
  const firstPongSeen = { hit: false };
  const origEmit = HOST.hostWindow.emit.bind(HOST.hostWindow);
  HOST.hostWindow.emit = (ev) => { if (ev.data && ev.data.type === 'runtime.pong') firstPongSeen.hit = true; origEmit(ev); };
  await waitFor(() => firstPongSeen.hit, 'heartbeat pong from SDK', 1500);
  HOST.hostWindow.emit = origEmit;
  // Silence the widget: drop its listeners so pongs stop flowing.
  widgetMessageHandlers.clear();
  await waitFor(() => surface.failed, 'heartbeat degrade', 2500);
  assert.equal(surface.state, 'degraded');
  assert.ok(surface.errors.some((e) => e.code === 'RUNTIME_CRASHED'), 'crash recorded as RUNTIME_CRASHED');
  await surface.dispose();
  // A silent widget must also fail the handshake (no runtime.ready within timeout).
  const ghost = new SlotSurface({ ...SLOT_CONTRIB, id: 'ghost', title: 'Ghost' }, {
    html: '<p>x</p>', baseUrl: BASE, document: doc, window: HOST.hostWindow, csp: true,
    limits: { heartbeatIntervalMs: 250, heartbeatMisses: 3, handshakeTimeoutMs: 400, requestTimeoutMs: 5000, rateBurst: 120, rateLimitPerSecond: 60 },
    hostServices: {}, createFrame: () => { const node = doc.createElement('iframe'); node.contentWindow = { postMessage() {} }; return node; },
  });
  ghost._onFrameLoad();
  await waitFor(() => ghost.failed, 'handshake timeout degrade', 2000);
  assert.ok(ghost.errors.some((e) => e.code === 'RUNTIME_HANDSHAKE_TIMEOUT'), 'a dead slot degrades with RUNTIME_HANDSHAKE_TIMEOUT');
  await ghost.dispose();
  console.log('PASS M5 slot surface: real SDK bootstrap handshake/metrics/storage/notify/network gates/checkpoint refusal/heartbeat crash→degrade + handshake timeout');
}

/* ============================ 3. SlotHost registry + anchors ============================ */
{
  const HOST = loadHostContext();
  const SlotHost = HOST.hostWindow.IsekaiSlotHost;
  const doc = makeFakeDoc();
  const lib = {
    async listPlugins() { return [{ pluginId: 'author.slots', enabled: true, activeVersion: '1.0.0', grantedPermissions: ['ui:slots'] }]; },
    async getPackage() { return { version: '1.0.0', descriptor: { manifest: { permissions: ['ui:slots'], ui: [{ id: 'w1', slot: 'home.panel', entry: 'ui/w1.html', mode: 'card', title: 'W1' }] } } }; },
    async getFile() { return null; }, // missing entry → degrade placeholder, never throw
  };
  const host = SlotHost.create({
    library: lib, directory: { list: () => [] }, document: doc, window: HOST.hostWindow,
    baseUrl: BASE, anchors: doc.anchors,
  });
  const created = await host.refresh();
  assert.equal(created.length, 0, 'a missing package entry does not mount');
  const anchorText = doc.anchors['home.panel'].textContent;
  assert.match(anchorText, /暂时不可用/, 'failed slot downgrades to a placeholder inside its anchor only');
  // other anchors stay untouched (no cross-slot damage)
  assert.equal(doc.anchors['play.sidebar'].children.length, 0);
  await host.dispose();
  console.log('PASS M5 SlotHost registry: per-slot failure isolation + placeholder downgrade');
}

/* ============================ 3b. SlotHost refresh stability + anchor re-resolution ============================ */
{
  const HOST = loadHostContext();
  const SlotHost = HOST.hostWindow.IsekaiSlotHost;
  const doc = makeFakeDoc();
  const manifest = {
    permissions: ['ui:slots'], ui: [{ id: 'w1', slot: 'home.panel', entry: 'ui/w1.html', mode: 'card', title: 'W1' }],
  };
  const lib = {
    async listPlugins() { return [{ pluginId: 'author.slots', enabled: true, activeVersion: '1.0.0', grantedPermissions: ['ui:slots'] }]; },
    async getPackage() { return { version: '1.0.0', descriptor: { manifest } }; },
    async getFile() { return { data: new TextEncoder().encode('<!doctype html><html><body><p>stable</p></body></html>') }; },
  };
  const host = SlotHost.create({
    library: lib, directory: { list: () => [] }, document: doc, window: HOST.hostWindow, baseUrl: BASE, anchors: doc.anchors,
    createFrame: () => { const node = doc.createElement('iframe'); node.contentWindow = { postMessage() {} }; return node; },
  });
  const first = await host.refresh();
  assert.equal(first.length, 1);
  const second = await host.refresh();
  assert.equal(second.length, 1);
  assert.equal(second[0], first[0], 'unchanged contribution set keeps the live iframe (storage events do not remount widgets)');
  assert.equal(doc.anchors['home.panel'].children.length, 1);
  // A Preact rerender replaces the anchor node; the next refresh must mount into the new node.
  const oldAnchor = doc.anchors['home.panel'];
  const newAnchor = doc.createElement('div');
  newAnchor.setAttribute('data-isekai-slot', 'home.panel');
  doc.body.appendChild(newAnchor);
  oldAnchor.parentNode.removeChild(oldAnchor);
  doc.anchors['home.panel'] = newAnchor;
  assert.equal(host.anchors.get('home.panel').anchor, oldAnchor, 'precondition: host cached the old anchor');
  assert.equal(host.resolveAnchor('home.panel'), newAnchor, 'resolver sees the replacement anchor');
  const third = await host.refresh();
  assert.equal(host.anchors.get('home.panel').anchor, newAnchor, 'refresh adopts the replacement anchor');
  assert.equal(third.length, 1);
  assert.notEqual(third[0], first[0], 'replaced anchor remounts the widget');
  assert.equal(newAnchor.children.length, 1, 'widget mounts into the current anchor, not a stale detached node');
  await host.dispose();
  console.log('PASS M5 SlotHost refresh: stable iframe across storage-driven directory refreshes; re-resolves replaced anchors');
}

/* ============================ 4. world-runtime heartbeat ============================ */
{
  const HOST = loadHostContext();
  const Runtime = HOST.hostWindow.IsekaiSandboxWorldRuntime;
  let messageHandler = null;
  let loadHandler = null;
  let respond = true;
  const posted = [];
  const observedErrors = [];
  const win = {
    addEventListener(type, fn) { if (type === 'message') messageHandler = fn; },
    removeEventListener(type, fn) { if (type === 'message' && messageHandler === fn) messageHandler = null; },
  };
  const frame = {
    style: {}, parentNode: null, setAttribute() {},
    addEventListener(type, fn) { if (type === 'load') loadHandler = fn; },
    contentWindow: {
      postMessage(msg) {
        posted.push(msg);
        if (msg.type === 'runtime.ping' && respond) {
          setTimeout(() => {
            if (!messageHandler) return;
            messageHandler({
              source: frame.contentWindow, origin: 'null',
              data: { v: 2, channel: 'isekai-wrp', type: 'runtime.pong', surfaceId: msg.surfaceId, nonce: msg.nonce, payload: {} },
            });
          }, 10);
        }
      },
    },
  };
  const WORLD_ID = canonicalWorldId('test.heartbeat', 'probe');
  const runtime = new Runtime({
    worldId: WORLD_ID, localId: 'probe', pluginId: 'test.heartbeat', pluginVersion: '1.0.0',
    flow: 'standard', uiMode: 'host', runtimeSource: '/* never loaded */', sdkBaseUrl: BASE,
    manifest: { permissions: [], worlds: [] }, grantedPermissions: [],
    window: win, createFrame: () => frame,
    limits: { heartbeatIntervalMs: 200, heartbeatMisses: 2, requestTimeoutMs: 5000, handshakeTimeoutMs: 5000, rateBurst: 120, rateLimitPerSecond: 60 },
    onError: (e) => observedErrors.push(e && e.code),
    onCheckpoint: async () => {}, onFinish: async () => {},
  });
  loadHandler();
  const init = posted.find((m) => m.type === 'runtime.init');
  assert.ok(init && init.id, 'world runtime sends runtime.init');
  messageHandler({
    source: frame.contentWindow, origin: 'null',
    data: {
      v: 2, channel: 'isekai-wrp', type: 'runtime.ready', surfaceId: init.surfaceId, nonce: init.nonce, replyTo: init.id,
      payload: { worldId: WORLD_ID, runtimeVersion: '1.0.0', saveSchemaVersion: 1, capabilities: { standard: true } },
    },
  });
  await waitFor(() => runtime.ready, 'world runtime ready');
  // Pongs keep the world alive across several heartbeat intervals.
  await sleep(520);
  assert.equal(runtime.crashed, false, 'pong replies keep the sandbox world alive');
  assert.ok(posted.filter((m) => m.type === 'runtime.ping').length >= 2, 'world runtime sends periodic runtime.ping');
  // A pending command must fail fast with the real crash cause when pongs stop.
  respond = false;
  const pending = runtime.dispatch({ type: 'proceed' });
  pending.catch(() => {});
  await waitFor(() => runtime.crashed, 'world runtime heartbeat crash', 2200);
  await assert.rejects(pending, (e) => e.code === 'RUNTIME_CRASHED');
  assert.ok(observedErrors.includes('RUNTIME_CRASHED'), 'onError receives RUNTIME_CRASHED');
  assert.ok(runtime.errors.some((e) => e.code === 'RUNTIME_CRASHED'));
  assert.equal(runtime.disposed, false, 'heartbeat crash does not dispose the host or remove the iframe');
  assert.equal(runtime.iframe, frame);
  await assert.rejects(() => runtime.dispatch({ type: 'proceed' }), (e) => e.code === 'RUNTIME_CRASHED');
  await runtime.dispose();
  console.log('PASS M5 world runtime heartbeat: pongs keep alive; missed pongs crash→RUNTIME_CRASHED, reject pending fast, keep iframe/run for retry');
}

/* ============================ 5. world runtime redirect hardening ============================ */
{
  const HOST = loadHostContext();
  const calls = [];
  const runtime = new HOST.hostWindow.IsekaiSandboxWorldRuntime({
    worldId: canonicalWorldId('test.probe', 'probe'), localId: 'probe', pluginId: 'test.probe', pluginVersion: '1.0.0',
    flow: 'standard', uiMode: 'host',
    manifest: { permissions: ['network'], network: { domains: ['https://api.example.test'], methods: ['GET'] } },
    grantedPermissions: ['network'],
    runtimeSource: '/*never loaded*/',
    sdkBaseUrl: BASE,
    window: { addEventListener() {}, removeEventListener() {} },
    createFrame: () => ({ style: {}, setAttribute() {}, getAttribute() { return null; }, addEventListener() {}, contentWindow: { postMessage() {} } }),
    fetchImpl: async (url, init) => { calls.push({ url, init }); return { status: 200, ok: true, headers: { get: () => null }, text: async () => '{}', body: null }; },
  });
  const out = await runtime._networkRequest({ url: 'https://api.example.test/data', method: 'GET' });
  assert.equal(out.status, 200);
  assert.equal(calls[0].init.redirect, 'error', 'redirects never auto-followed: every hop re-hits the allowlist');
  assert.equal(calls[0].init.credentials, 'omit', 'no host cookies leak through the proxy');
  await assert.rejects(() => runtime._networkRequest({ url: 'https://evil.test/data', method: 'GET' }), (e) => e.code === 'PLUGIN_NETWORK_DENIED');
  await assert.rejects(() => runtime._networkRequest({ url: 'https://api.example.test/data', method: 'POST' }), (e) => e.code === 'PLUGIN_NETWORK_DENIED');
  runtime.options.fetchImpl = async () => ({ status: 302, ok: false, headers: { get: () => null }, text: async () => '', body: null });
  await assert.rejects(() => runtime._networkRequest({ url: 'https://api.example.test/redir', method: 'GET' }), (e) => e.code === 'PLUGIN_NETWORK_DENIED');
  await runtime.dispose();
  console.log('PASS M5 network hardening: per-hop allowlist via redirect:error + cookie-less proxy (slot + world runtime share the policy)');
}

console.log('PASS ADR-0125 M5 slot host / heartbeat / network fast tests');
