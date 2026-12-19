/**
 * ADR-0125 M3: official Isekai World SDK alpha (runs ONLY inside the opaque-origin
 * sandbox iframe, or in a Node VM loopback for fast tests).
 *
 * Load order in the host-generated bootstrap:
 *   isekai-engine-v1.js  -> window.IsekaiSDKKernel (same-source engine kernel)
 *   isekai-world-sdk.js  -> window.IsekaiWorldSDK (this file)
 *   plugin runtime/*.js  -> calls IsekaiWorldSDK.defineWorld(localId, definition)
 *   __boot(config)       -> WRP v2 client handshake + command dispatch
 *
 * Public surface (alpha):
 *   IsekaiWorldSDK.defineWorld(localId, definition)
 *     standard flow: { flow:'standard', uiMode:'host'|'custom', runtimeVersion?,
 *                      saveSchemaVersion?, commands?, init?(ctx),
 *                      onCommand(command, ctx) -> { view, snapshot?, terminal? }, snapshot?(ctx), dispose?(ctx) }
 *     custom flow:   { flow:'custom', uiMode:'custom'|'host', runtimeVersion?,
 *                      saveSchemaVersion?, restore?(snapshot, ctx), mount(root, ctx),
 *                      view?(ctx), snapshot?(ctx), onCommand?(command, ctx), dispose?(ctx) }
 *     restore(snapshot, ctx) is also honored for standard worlds before onCommand('restore').
 *   ctx.run.update({view|summary|snapshot}) / checkpoint(snapshot, summary?) /
 *           finish(summary) / exit(reason, message?)   (host acks persist before resolve)
 *   ctx.host.storageGet/storageSet/request/notify/metaSummary/talentPool/bondTalentIds
 *   sdk.engine / sdk.runtime (sandbox copy of the official kernel), sdk.flow, sdk.ui
 *
 * Declarative data worlds use sdk.flow.createEventFlow / defineDeclarativeWorld (M4).
 * The official same-source kernel runs World/Session entirely inside this iframe.
 * Classic script + IIFE. No eval/new Function; plugin code was already loaded by the
 * host bootstrap as its own <script> text inside the sandbox.
 */
(() => {
  const kernel = window.IsekaiSDKKernel || null;
  const contract = (kernel && kernel.contract) || window.IsekaiRuntimeContract || {};
  const ERROR_CODES = Array.isArray(contract.errorCodes) ? contract.errorCodes : [];
  const LIMITS = contract.limits || {};
  const API_VERSION = contract.apiVersion || 2;
  const SDK_VERSION = contract.sdkVersion || '2.0.0';
  const definitions = new Map();
  let activeClient = null;

  function sdkError(code, message, retryable) {
    const err = new Error(message || code || 'RUNTIME_PROTOCOL_ERROR');
    err.code = ERROR_CODES.indexOf(code) >= 0 ? code : 'RUNTIME_PROTOCOL_ERROR';
    err.retryable = !!retryable;
    return err;
  }
  function wireError(error) {
    const code = error && ERROR_CODES.indexOf(error.code) >= 0 ? error.code : 'RUNTIME_CRASHED';
    let message = error && error.message ? String(error.message) : code;
    if (!message) message = code;
    if (message.length > 1000) message = message.slice(0, 1000);
    return { code, message, retryable: error && typeof error.retryable === 'boolean' ? error.retryable : code === 'RUNTIME_CRASHED' };
  }
  function isPlainObject(v) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
    const proto = Object.getPrototypeOf(v);
    return proto === null || Object.getPrototypeOf(proto) === null;
  }
  function cloneJson(v) { return JSON.parse(JSON.stringify(v)); }
  function slice(str, n) { return String(str == null ? '' : str).slice(0, n); }
  function safeInt(n, min, max, fallback) {
    const v = Number(n);
    if (!Number.isFinite(v)) return fallback;
    return Math.max(min, Math.min(max, Math.trunc(v)));
  }

  /* ---------------- sdk.flow helpers (standard StateView builders) ---------------- */

  function coerceView(partial, uiMode) {
    if (!isPlainObject(partial)) return partial;
    const v = cloneJson(partial);
    if (v.uiMode === undefined) v.uiMode = uiMode || 'host';
    if (v.year === undefined) v.year = 0;
    if (v.eventsPlayed === undefined) v.eventsPlayed = 0;
    if (v.phase === undefined) v.phase = v.finished === true ? 'ended' : 'playing';
    if (v.finished === undefined) v.finished = v.phase === 'ended';
    if (v.reason === undefined) v.reason = '';
    if (v.attrs === undefined) v.attrs = [];
    if (v.resources === undefined) v.resources = [];
    if (v.log === undefined) v.log = [];
    if (v.controls === undefined) v.controls = { canProceed: false, choices: [], canGiveUp: v.phase !== 'ended' };
    return v;
  }
  function makeStateView(partial) {
    const v = coerceView(partial || {}, (partial && partial.uiMode) || 'host');
    return v;
  }
  function checkpointSummaryFromView(view) {
    const v = view || {};
    const s = {
      year: safeInt(v.year, 0, Number.MAX_SAFE_INTEGER, 0),
      eventsPlayed: safeInt(v.eventsPlayed, 0, Number.MAX_SAFE_INTEGER, 0),
      reason: slice(v.reason || '', 200),
    };
    const label = v.world && v.world.name ? slice(v.world.name, 200) : '';
    if (label) s.label = label;
    return s;
  }
  function finishSummaryFromView(view, extra) {
    const v = view || {};
    const ex = extra || {};
    const attrs = {};
    for (const a of v.attrs || []) attrs[a.key] = Math.trunc(Number(a.value) || 0);
    const resources = {};
    for (const r of v.resources || []) resources[r.key] = Math.trunc(Number(r.value) || 0);
    const last = v.log && v.log.length ? slice(v.log[v.log.length - 1].content, 20000) : '';
    const out = {
      worldId: v.world && v.world.id || '',
      year: safeInt(v.year, 0, Number.MAX_SAFE_INTEGER, 0),
      eventsPlayed: safeInt(v.eventsPlayed, 0, Number.MAX_SAFE_INTEGER, 0),
      reason: slice(v.reason || '终', 200),
    };
    if (v.world && v.world.name) out.label = slice(v.world.name, 200);
    if (Number.isInteger(ex.seed)) out.seed = ex.seed;
    out.attrs = attrs;
    if (Object.keys(resources).length) out.resources = resources;
    out.talents = Array.isArray(ex.talents) ? ex.talents.slice(0, 32).map((t) => slice(t, 128)) : [];
    out.lastContent = last;
    out.summaryText = slice(ex.summaryText || buildSummaryText(v, out), 40000);
    return out;
  }
  function buildSummaryText(view, terminal) {
    const attrs = (view.attrs || []).map((a) => `${a.label} ${a.value}`).join('　');
    const lines = [];
    if (terminal.lastContent) lines.push(terminal.lastContent);
    lines.push(`享年 ${terminal.year} 岁（${terminal.reason}）`);
    if (attrs) lines.push(attrs);
    lines.push(`天赋：${terminal.talents.length ? terminal.talents.join('、') : '无'}`);
    lines.push(`经历事件 ${terminal.eventsPlayed} 条`);
    return lines.join('\n');
  }

  /* ---------------- sdk.ui helpers ---------------- */

  function uiEl(tag, attrs, children) {
    if (typeof document === 'undefined') throw sdkError('WORLD_UNAVAILABLE', 'sdk.ui.el is only available inside the sandbox iframe', false);
    const node = document.createElement(tag);
    if (attrs) {
      for (const k of Object.keys(attrs)) {
        const v = attrs[k];
        if (v === undefined || v === null || v === false) continue;
        if (k === 'style' && typeof v === 'object') Object.assign(node.style, v);
        else if (k === 'dataset' && typeof v === 'object') Object.assign(node.dataset, v);
        else if (k.indexOf('on') === 0 && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
        else if (k === 'className' || k === 'textContent' || k === 'id' || k === 'type' || k === 'value' || k === 'disabled' || k === 'title' || k === 'hidden') node[k] = v;
        else if (k === 'html') node.innerHTML = String(v);
        else node.setAttribute(k, v === true ? '' : String(v));
      }
    }
    appendChildren(node, children);
    return node;
  }
  function appendChildren(node, children) {
    if (children === undefined || children === null) return;
    if (Array.isArray(children)) { for (const c of children) appendChildren(node, c); return; }
    if (typeof children === 'string' || typeof children === 'number') { node.appendChild(document.createTextNode(String(children))); return; }
    if (typeof children === 'object' && children.nodeType) node.appendChild(children);
  }

  /* ---------------- WRP v2 sandbox client ---------------- */

  /* ---------------- slot surface (M5 UI slots) ---------------- */

  const SLOT_STORAGE_KEY_RE = /^[A-Za-z0-9._-]{1,64}$/;
  const SLOT_TEXT_LIMITS = { title: 80, body: 2000, button: 64 };

  function safeSlotText(value, max) {
    return slice(value == null ? '' : value, max);
  }

  /**
   * Host-generated bootstrap for package ui/*.html slot documents. It posts a strict
   * runtime.pong notification back to the host on every heartbeat ping (same surface,
   * nonce and channel), so a wedged widget can be detected and downgraded. The small
   * window.IsekaiSlot bridge gives plain HTML widgets resize()/storage access without
   * any author script entering the host main world.
   */
  function slotBootstrapSource() {
    return [
      '(function () {',
      '  var boot = window.__ISEKAI_SLOT_BOOT__ || {};',
      '  if (!boot.surfaceId || !boot.nonce) return;',
      '  var root = document.documentElement;',
      '  function measure() {',
      '    var b = document.body;',
      '    if (!b) return 0;',
      '    return Math.max(b.scrollHeight, b.offsetHeight, root ? root.scrollHeight : 0);',
      '  }',
      '  function post(type, payload, extra) {',
      '    try {',
      '      var msg = { v: 2, channel: "isekai-wrp", type: type, surfaceId: boot.surfaceId, nonce: boot.nonce, payload: payload || {} };',
      '      if (extra && extra.id) msg.id = extra.id;',
      '      if (extra && extra.replyTo) msg.replyTo = extra.replyTo;',
      '      parent.postMessage(msg, "*");',
      '    } catch (e) { /* detached frame */ }',
      '  }',
      '  function reportSize() {',
      '    var h = measure();',
      '    if (h > 0) post("slot.metrics", { height: Math.min(h + 24, 4096) });',
      '  }',
      '  var seq = 0;',
      '  var pending = new Map();',
      '  function request(type, payload, timeoutMs) {',
      '    return new Promise(function (resolve, reject) {',
      '      var id = "s" + (++seq);',
      '      var timer = setTimeout(function () { pending.delete(id); reject(new Error("slot host request timed out")); }, timeoutMs || 15000);',
      '      pending.set(id, { resolve: resolve, reject: reject, timer: timer });',
      '      post(type, payload, { id: id });',
      '    });',
      '  }',
      '  window.addEventListener("message", function (event) {',
      '    if (event.source !== parent) return;',
      '    var d = event.data;',
      '    if (!d || d.v !== 2 || d.channel !== "isekai-wrp" || d.surfaceId !== boot.surfaceId || d.nonce !== boot.nonce) return;',
      '    if (d.type === "runtime.ping") { post("runtime.pong", {}); return; }',
      '    if (d.type === "host.result") {',
      '      var p = pending.get(d.replyTo);',
      '      if (!p) return;',
      '      pending.delete(d.replyTo);',
      '      clearTimeout(p.timer);',
      '      var pl = d.payload || {};',
      '      if (pl.ok) p.resolve(pl.result); else p.reject(Object.assign(new Error((pl.error && pl.error.message) || "slot host request failed"), { code: pl.error && pl.error.code }));',
      '      return;',
      '    }',
      '    if (d.type === "runtime.dispose") {',
      '      pending.forEach(function (p) { clearTimeout(p.timer); p.reject(new Error("slot disposed")); });',
      '      pending.clear();',
      '      return;',
      '    }',
      '  });',
      '  window.IsekaiSlot = Object.freeze({',
      '    surfaceId: boot.surfaceId,',
      '    resize: reportSize,',
      '    storageGet: function (key) { return request("host.storage.get", { key: String(key) }).then(function (r) { return r && r.value; }); },',
      '    storageSet: function (key, value) { return request("host.storage.set", { key: String(key), value: value }); }',
      '  });',
      '  function observe() {',
      '    reportSize();',
      '    try {',
      '      if (window.ResizeObserver) new ResizeObserver(reportSize).observe(document.body);',
      '      if (window.MutationObserver) new MutationObserver(reportSize).observe(document.body, { subtree: true, childList: true, characterData: true });',
      '    } catch (e) { /* size reporting is best effort */ }',
      '  }',
      '  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", observe);',
      '  else observe();',
      '})();',
    ].join('\n');
  }

  function mountSlot(sdk) {
    if (typeof document === 'undefined') return null;
    const boot = window.__ISEKAI_SLOT_BOOT__;
    if (!isPlainObject(boot) || !boot.surfaceId || !boot.nonce) return null;
    let seq = 0;
    const pending = new Map();
    const post = (type, payload, extra) => {
      const msg = { v: 2, channel: 'isekai-wrp', type, surfaceId: boot.surfaceId, nonce: boot.nonce, payload: payload || {} };
      if (extra && extra.id) msg.id = extra.id;
      if (extra && extra.replyTo) msg.replyTo = extra.replyTo;
      try { window.parent.postMessage(msg, '*'); } catch (e) { /* detached */ }
    };
    const request = (type, payload, timeoutMs) => new Promise((resolve, reject) => {
      const id = 'r' + (++seq);
      const timer = setTimeout(() => { pending.delete(id); reject(sdkError('RUNTIME_TIMEOUT', `${type} timed out`, true)); }, timeoutMs || LIMITS.requestTimeoutMs || 15000);
      pending.set(id, { resolve, reject, timer });
      post(type, payload, { id });
    });
    window.addEventListener('message', (event) => {
      if (event.source !== window.parent) return;
      const d = event.data;
      if (!d || d.v !== 2 || d.channel !== 'isekai-wrp' || d.surfaceId !== boot.surfaceId || d.nonce !== boot.nonce) return;
      if (d.type === 'runtime.init') {
        // Plain ui/*.html widgets should not have to implement WRP handshake plumbing.
        // The host-provided SDK client acknowledges init, then the widget only renders.
        if (d.id && boot.worldId) post('runtime.ready', {
          worldId: boot.worldId, runtimeVersion: 'slot-1.0.0', saveSchemaVersion: 1,
          capabilities: { custom: true, checkpoint: false, storage: false, network: false },
        }, { replyTo: d.id });
        return;
      }
      if (d.type === 'runtime.ping') { post('runtime.pong', {}); return; }
      if (d.type === 'host.result') {
        const p = pending.get(d.replyTo);
        if (!p) return;
        pending.delete(d.replyTo);
        clearTimeout(p.timer);
        const pl = d.payload || {};
        if (pl.ok) p.resolve(pl.result);
        else p.reject(sdkError((pl.error && pl.error.code) || 'RUNTIME_PROTOCOL_ERROR', (pl.error && pl.error.message) || 'slot host request failed', !!(pl.error && pl.error.retryable)));
        return;
      }
      if (d.type === 'runtime.dispose') {
        for (const [, p] of pending) { clearTimeout(p.timer); try { p.reject(sdkError('RUNTIME_DISPOSED', 'slot was disposed', false)); } catch (e) { /* ignore */ } }
        pending.clear();
      }
    });
    const ctx = {
      info: cloneJson(boot),
      surfaceId: boot.surfaceId,
      nonce: boot.nonce,
      resize: () => {
        const b = document.body;
        const h = b ? Math.max(b.scrollHeight, b.offsetHeight, document.documentElement.scrollHeight || 0) : 0;
        if (h > 0) post('slot.metrics', { height: Math.min(h + 24, 4096) });
        return h;
      },
      storageGet: async (key) => {
        if (!SLOT_STORAGE_KEY_RE.test(String(key))) throw sdkError('PLUGIN_STORAGE_INVALID', 'invalid slot storage key', false);
        const r = await request('host.storage.get', { key: String(key) });
        return r ? r.value : null;
      },
      storageSet: async (key, value) => {
        if (!SLOT_STORAGE_KEY_RE.test(String(key))) throw sdkError('PLUGIN_STORAGE_INVALID', 'invalid slot storage key', false);
        return request('host.storage.set', { key: String(key), value: value === undefined ? null : value });
      },
      notify: (text) => request('host.notify', { text: safeSlotText(text, SLOT_TEXT_LIMITS.body) }),
      close: () => { post('run.exit', { reason: 'home' }); return true; },
    };
    // Plain package HTML widgets use this small host-owned bridge (the same shape as
    // slotBootstrapSource) for geometry updates, scoped storage and host notifications.
    try {
      window.IsekaiSlot = Object.freeze({
        surfaceId: ctx.surfaceId,
        resize: ctx.resize,
        storageGet: ctx.storageGet,
        storageSet: ctx.storageSet,
        notify: ctx.notify,
        close: ctx.close,
      });
    } catch (e) { /* frozen window in a hostile widget: SDK ctx still works */ }
    return ctx;
  }

  class WorldRuntimeClient {
    constructor(config) {
      this.config = config || {};
      this.parent = (typeof window !== 'undefined' && window.parent) || window;
      this.definition = definitions.get(this.config.localId) || null;
      this.definitionFlow = this.definition ? (this.definition.flow || this.config.flow || null) : null;
      this.flow = this.definitionFlow;
      this.uiMode = (this.definition && this.definition.uiMode) || this.config.uiMode || 'host';
      this.initialized = false;
      this.disposed = false;
      this.seq = 0;
      this.pending = new Map();
      this.chain = Promise.resolve();
      this.permissions = new Set();
      this.lastSnapshot = undefined;
      this.lastView = null;
      this.lastSummary = null;
      this.lastInit = null;
      this.viewport = { width: 0, height: 0, dpr: 1 };
      this.visible = true;
      this._bound = (event) => this._onMessage(event);
      if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        window.addEventListener('message', this._bound);
      }
    }

    _post(type, payload, extra) {
      const msg = { v: 2, channel: 'isekai-wrp', type, surfaceId: this.config.surfaceId, nonce: this.config.nonce, payload: payload || {} };
      if (extra && extra.id) msg.id = extra.id;
      if (extra && extra.replyTo) msg.replyTo = extra.replyTo;
      this.parent.postMessage(msg, '*');
    }

    _onMessage(event) {
      if (!event || event.source !== this.parent) return;
      const d = event.data;
      if (!d || typeof d !== 'object' || d.v !== 2 || d.channel !== 'isekai-wrp' ||
          d.surfaceId !== this.config.surfaceId || d.nonce !== this.config.nonce) return;
      if (d.type === 'runtime.dispose') { this._onDispose(d); return; }
      if (this.disposed) return;
      if (d.type === 'runtime.init') { this._onInit(d); return; }
      if (!this.initialized) return;
      if (d.type === 'runtime.ping') { this._post('runtime.pong', {}); return; }
      if (d.type === 'host.result') { this._onHostResult(d); return; }
      if (d.type === 'host.resize') {
        const p = d.payload || {};
        this.viewport = { width: Number(p.width) || 0, height: Number(p.height) || 0, dpr: Number(p.dpr) || 1 };
        if (this.ctx && typeof this.definition.onResize === 'function') { try { this.definition.onResize(this.viewport, this.ctx); } catch (e) { /* ignore */ } }
        return;
      }
      if (d.type === 'host.visibility') {
        this.visible = !!(d.payload && d.payload.visible);
        if (this.ctx && typeof this.definition.onVisibility === 'function') { try { this.definition.onVisibility(this.visible, this.ctx); } catch (e) { /* ignore */ } }
        return;
      }
      if (d.type === 'runtime.start') { this._handleRequest(d, () => this._handleStart(d.payload || {})); return; }
      if (d.type === 'runtime.restore') { this._handleRequest(d, () => this._handleRestore(d.payload || {})); return; }
      if (d.type === 'runtime.dispatch') { this._handleRequest(d, () => this._handleDispatch(d.payload && d.payload.command)); return; }
      if (d.type === 'runtime.serialize') { this._handleRequest(d, () => this._handleSerialize()); return; }
    }

    _onInit(d) {
      if (this.initialized || !d.id) return;
      const p = d.payload || {};
      if (p.apiVersion !== API_VERSION || p.worldId !== this.config.worldId) return;
      if (!this.definition) {
        if (typeof console !== 'undefined' && console.warn) console.warn('[IsekaiWorldSDK] no world was defined for local id ' + this.config.localId);
        return;
      }
      if (!this.definitionFlow) {
        if (typeof console !== 'undefined' && console.warn) console.warn('[IsekaiWorldSDK] defineWorld requires definition.flow');
        return;
      }
      if (this.definitionFlow !== p.flow) {
        if (typeof console !== 'undefined' && console.warn) console.warn('[IsekaiWorldSDK] definition.flow does not match runtime.init.flow');
        return;
      }
      this.flow = this.definitionFlow;
      this.uiMode = p.uiMode === 'custom' ? 'custom' : 'host';
      this.permissions = new Set(Array.isArray(p.permissions) ? p.permissions : []);
      this.lastInit = cloneJson(p);
      this.initialized = true;
      this.ctx = this._createContext();
      const def = this.definition;
      const cap = {
        standard: this.flow === 'standard',
        custom: this.flow === 'custom',
        checkpoint: true,
        storage: this.permissions.has('storage'),
        network: this.permissions.has('network'),
      };
      if (Array.isArray(def.commands)) cap.commands = def.commands.slice(0, 32).map((c) => slice(c, 64));
      const runtimeVersion = typeof def.runtimeVersion === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:+-]{0,63}$/.test(def.runtimeVersion)
        ? def.runtimeVersion : '1.0.0';
      this._post('runtime.ready', {
        worldId: this.config.worldId,
        runtimeVersion,
        saveSchemaVersion: Number.isInteger(def.saveSchemaVersion) && def.saveSchemaVersion >= 0 ? def.saveSchemaVersion : 1,
        capabilities: cap,
      }, { replyTo: d.id });
    }

    _rootElement() {
      if (typeof document === 'undefined') return null;
      return document.getElementById('isekai-world-root') || document.body || null;
    }

    _createContext() {
      const self = this;
      const def = this.definition;
      const info = this.lastInit || {};
      const ctx = {
        world: { id: this.config.worldId, localId: this.config.localId, name: def.name || this.config.worldName || this.config.localId },
        plugin: { id: info.pluginId, version: info.pluginVersion },
        flow: this.flow,
        uiMode: this.uiMode,
        permissions: Array.from(this.permissions),
        locale: info.locale || 'zh-CN',
        themeTokens: isPlainObject(info.themeTokens) ? cloneJson(info.themeTokens) : {},
        storageQuotaBytes: info.storageQuotaBytes,
        network: info.network || null,
        root: this._rootElement(),
        restored: false,
        seed: 0,
        context: {},
        initialSnapshot: null,
        snapshotVersion: 0,
        restoreSummary: null,
        run: {
          update: (payload) => self._runUpdate(payload),
          checkpoint: (snapshot, summary) => self._runCheckpoint(snapshot, summary),
          finish: (summary) => self._runFinish(summary),
          exit: (reason, message) => self._runExit(reason, message),
        },
        host: {
          storageGet: (key) => self._hostRequest('host.storage.get', { key: String(key) }),
          storageSet: (key, value) => self._hostRequest('host.storage.set', { key: String(key), value: value === undefined ? null : value }),
          request: (req) => self._hostRequest('host.net.request', req),
          notify: (text) => self._hostRequest('host.notify', { text: slice(text, 500) }),
          metaSummary: () => self._hostRequest('host.metaSummary', {}),
          talentPool: () => self._hostRequest('host.talentPool', {}),
          bondTalentIds: () => self._hostRequest('host.bondTalentIds', {}),
        },
        getSnapshot: () => self.lastSnapshot,
        setSnapshot: (snapshot) => { self.lastSnapshot = snapshot; return snapshot; },
        checkpointSummary: () => checkpointSummaryFromView(self.lastView || (ctx&&ctx.view)),
      };
      return ctx;
    }

    _handleRequest(d, fn) {
      if (!d.id) return;
      const run = () => Promise.resolve().then(fn).then((result) => {
        if (!this.disposed) this._post('runtime.result', { ok: true, result }, { replyTo: d.id });
      }, (error) => {
        if (!this.disposed) this._post('runtime.result', { ok: false, error: wireError(error) }, { replyTo: d.id });
      });
      this.chain = this.chain.then(run, run);
    }

    async _handleStart(p) {
      const def = this.definition, ctx = this.ctx;
      ctx.seed = p.seed;
      ctx.context = p.context || {};
      ctx.restored = false;
      ctx.initialSnapshot = null;
      if (typeof def.init === 'function') await def.init(ctx);
      if (this.flow === 'standard') {
        if (typeof def.onCommand !== 'function') throw sdkError('WORLD_UNAVAILABLE', 'standard world must implement onCommand(command, ctx)', false);
        const res = await def.onCommand({ type: 'start', seed: p.seed, context: p.context || {} }, ctx);
        return this._normalizeResult(res, 'start', p);
      }
      if (typeof def.start === 'function') await def.start(ctx);
      if (typeof def.mount === 'function') await def.mount(ctx.root, ctx);
      const res = await this._customResult();
      return this._normalizeResult(res, 'start', p);
    }

    async _handleRestore(p) {
      const def = this.definition, ctx = this.ctx;
      ctx.restored = true;
      ctx.initialSnapshot = p.snapshot;
      ctx.snapshotVersion = p.snapshotVersion;
      ctx.restoreSummary = p.summary;
      ctx.restorePluginVersion = p.pluginVersion;
      this.lastSnapshot = p.snapshot;
      if (typeof def.restore === 'function') await def.restore(p.snapshot, ctx);
      if (typeof def.init === 'function') await def.init(ctx);
      if (this.flow === 'standard') {
        if (typeof def.onCommand !== 'function') throw sdkError('WORLD_UNAVAILABLE', 'standard world must implement onCommand(command, ctx)', false);
        const res = await def.onCommand({ type: 'restore', snapshot: p.snapshot, summary: p.summary, pluginVersion: p.pluginVersion, snapshotVersion: p.snapshotVersion }, ctx);
        return this._normalizeResult(res, 'restore', p);
      }
      if (typeof def.mount === 'function') await def.mount(ctx.root, ctx);
      const res = await this._customResult();
      return this._normalizeResult(res, 'restore', p);
    }

    async _handleDispatch(command) {
      const def = this.definition, ctx = this.ctx;
      if (typeof def.onCommand !== 'function') throw sdkError('UNKNOWN_METHOD', 'this world does not handle host commands', false);
      const res = await def.onCommand(command, ctx);
      return this._normalizeResult(res, 'dispatch', {});
    }

    async _customResult() {
      const def = this.definition, ctx = this.ctx;
      let view = null;
      if (typeof def.getView === 'function') view = await def.getView(ctx);
      else if (typeof def.view === 'function') view = await def.view(ctx);
      if (!view) {
        view = {
          phase: 'playing', world: { id: ctx.world.id, name: ctx.world.name }, year: 0, eventsPlayed: 0,
          finished: false, reason: '', attrs: [], resources: [], log: [],
          controls: { canProceed: false, choices: [], canGiveUp: true }, uiMode: this.uiMode,
        };
      }
      let snapshot = this.lastSnapshot;
      if (!isPlainObject(snapshot) && typeof def.snapshot === 'function') snapshot = await def.snapshot(ctx);
      if (!isPlainObject(snapshot)) snapshot = {};
      this.lastSnapshot = snapshot;
      return { view: coerceView(view, this.uiMode), snapshot };
    }

    async _handleSerialize() {
      const def = this.definition, ctx = this.ctx;
      let snapshot;
      if (typeof def.snapshot === 'function') snapshot = await def.snapshot(ctx);
      if (!isPlainObject(snapshot)) snapshot = isPlainObject(this.lastSnapshot) ? this.lastSnapshot : {};
      this.lastSnapshot = snapshot;
      return { snapshot };
    }

    async _normalizeResult(res, kind, _payload) {
      if (!isPlainObject(res)) throw sdkError('RUNTIME_PROTOCOL_ERROR', 'world handler must return an object with view/snapshot', false);
      const def = this.definition, ctx = this.ctx;
      const out = {};
      if (res.view !== undefined) {
        out.view = coerceView(res.view, this.uiMode);
        this.lastView = cloneJson(out.view);
      }
      if (res.snapshot !== undefined) {
        if (!isPlainObject(res.snapshot)) throw sdkError('RUN_SNAPSHOT_INVALID', 'snapshot must be a JSON object', false);
        out.snapshot = res.snapshot;
        this.lastSnapshot = res.snapshot;
      }
      if (res.terminal !== undefined) {
        if (!isPlainObject(res.terminal)) throw sdkError('RUNTIME_PROTOCOL_ERROR', 'terminal must be a FinishSummary object', false);
        out.terminal = res.terminal;
      }
      if (res.summary !== undefined) {
        if (!isPlainObject(res.summary)) throw sdkError('RUNTIME_PROTOCOL_ERROR', 'summary must be a checkpoint summary object', false);
        out.summary = res.summary;
        this.lastSummary = res.summary;
      }
      if (kind === 'serialize') return { snapshot: out.snapshot || {} };
      // Forward-looking convenience: if a standard world did not return a checkpoint snapshot,
      // try its snapshot(ctx) hook; otherwise the host falls back to runtime.serialize().
      if (out.snapshot === undefined && (kind === 'start' || kind === 'restore' || kind === 'dispatch')) {
        if (typeof def.snapshot === 'function') {
          try {
            const s = await def.snapshot(ctx);
            if (isPlainObject(s)) { out.snapshot = s; this.lastSnapshot = s; }
          } catch (e) { /* optional hook; host serialize() will report the failure */ }
        } else if (isPlainObject(this.lastSnapshot)) {
          out.snapshot = this.lastSnapshot;
        }
      }
      if (out.view === undefined) throw sdkError('RUNTIME_PROTOCOL_ERROR', `runtime.${kind} result requires view`, false);
      if (out.view.phase === 'ended' && out.terminal === undefined && out.summary === undefined) {
        // Allowed by the wire contract (terminal is optional); the host builds the life
        // record from the ended view. Keep the result untouched.
      }
      return out;
    }

    _runUpdate(payload) {
      if (this.disposed) throw sdkError('RUNTIME_DISPOSED', 'runtime was disposed', false);
      if (!isPlainObject(payload)) throw sdkError('RUNTIME_PROTOCOL_ERROR', 'run.update requires an object', false);
      const p = {};
      if (payload.view !== undefined) { p.view = coerceView(payload.view, this.uiMode); this.lastView = cloneJson(p.view); }
      if (payload.summary !== undefined) { p.summary = payload.summary; this.lastSummary = payload.summary; }
      if (payload.snapshot !== undefined) {
        if (!isPlainObject(payload.snapshot)) throw sdkError('RUN_SNAPSHOT_INVALID', 'snapshot must be a JSON object', false);
        p.snapshot = payload.snapshot; this.lastSnapshot = payload.snapshot;
      }
      if (!('view' in p) && !('summary' in p) && !('snapshot' in p)) throw sdkError('RUNTIME_PROTOCOL_ERROR', 'run.update requires view, summary or snapshot', false);
      this._post('run.update', p);
      return true;
    }

    _runCheckpoint(snapshot, summary) {
      if (this.disposed) throw sdkError('RUNTIME_DISPOSED', 'runtime was disposed', false);
      if (!isPlainObject(snapshot)) return Promise.reject(sdkError('RUN_SNAPSHOT_INVALID', 'checkpoint snapshot must be a JSON object', false));
      const payload = { snapshot };
      if (summary !== undefined) {
        if (!isPlainObject(summary)) return Promise.reject(sdkError('RUNTIME_PROTOCOL_ERROR', 'checkpoint summary must be an object', false));
        payload.summary = summary;
      }
      this.lastSnapshot = snapshot;
      if (summary !== undefined) this.lastSummary = summary;
      const waitMs = typeof LIMITS.checkpointTimeoutMs === 'number' ? LIMITS.checkpointTimeoutMs : 15000;
      return this._hostRequest('run.checkpoint', payload, waitMs);
    }

    _runFinish(summary) {
      if (this.disposed) throw sdkError('RUNTIME_DISPOSED', 'runtime was disposed', false);
      if (!isPlainObject(summary)) return Promise.reject(sdkError('RUNTIME_PROTOCOL_ERROR', 'finish requires a FinishSummary object', false));
      this.lastSummary = summary;
      const waitMs = typeof LIMITS.checkpointTimeoutMs === 'number' ? LIMITS.checkpointTimeoutMs : 15000;
      return this._hostRequest('run.finish', { summary }, waitMs);
    }

    _runExit(reason, message) {
      if (this.disposed) throw sdkError('RUNTIME_DISPOSED', 'runtime was disposed', false);
      const payload = { reason };
      if (message !== undefined) payload.message = slice(message, 500);
      const waitMs = typeof LIMITS.requestTimeoutMs === 'number' ? LIMITS.requestTimeoutMs : 15000;
      return this._hostRequest('run.exit', payload, waitMs);
    }

    _hostRequest(type, payload, timeoutMs) {
      if (this.disposed) return Promise.reject(sdkError('RUNTIME_DISPOSED', 'runtime was disposed', false));
      return new Promise((resolve, reject) => {
        const id = 'r' + (++this.seq);
        const waitMs = timeoutMs || (typeof LIMITS.requestTimeoutMs === 'number' ? LIMITS.requestTimeoutMs : 15000);
        const isCheckpoint = type === 'run.checkpoint' || type === 'run.finish';
        const timer = setTimeout(() => {
          if (!this.pending.has(id)) return;
          this.pending.delete(id);
          reject(sdkError(isCheckpoint ? 'CHECKPOINT_REJECTED' : 'RUNTIME_TIMEOUT', `${type} timed out after ${waitMs}ms`, true));
        }, waitMs);
        this.pending.set(id, { resolve, reject, timer, type });
        try {
          this._post(type, payload, { id });
        } catch (error) {
          clearTimeout(timer); this.pending.delete(id); reject(error);
        }
      });
    }

    _onHostResult(d) {
      const pending = this.pending.get(d.replyTo);
      if (!pending) return;
      this.pending.delete(d.replyTo);
      clearTimeout(pending.timer);
      const p = d.payload || {};
      if (p.ok) { pending.resolve(p.result); return; }
      const err = p.error || {};
      pending.reject(sdkError(err.code || 'RUNTIME_PROTOCOL_ERROR', err.message || 'host request failed', !!err.retryable));
    }

    _onDispose() {
      if (this.disposed) return;
      this.disposed = true;
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') window.removeEventListener('message', this._bound);
      for (const [id, pending] of this.pending) {
        clearTimeout(pending.timer);
        try { pending.reject(sdkError('RUNTIME_DISPOSED', 'runtime was disposed', false)); } catch (e) { /* ignore */ }
        this.pending.delete(id);
      }
      if (this.definition && typeof this.definition.dispose === 'function') {
        try { this.definition.dispose(this.ctx); } catch (e) { /* plugin dispose errors must not break the host */ }
      }
    }
  }

  function defineWorld(localId, definition) {
    if (typeof localId !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(localId)) throw new Error('defineWorld: invalid local world id');
    if (!isPlainObject(definition)) throw new Error('defineWorld: definition must be an object');
    if (definition.flow !== 'standard' && definition.flow !== 'custom') throw new Error('defineWorld: definition.flow must be standard|custom');
    definitions.set(localId, definition);
    return definition;
  }
  function createEventFlow(config, options) {
    if (!isPlainObject(config) || !isPlainObject(config.worldData)) throw sdkError('PLUGIN_PACKAGE_INVALID', 'createEventFlow requires {worldData}', false);
    const EngineCore = kernel && kernel.engine || window.Isekai || null;
    const RuntimeAdapter = kernel && kernel.runtime || window.IsekaiWorldRuntime || null;
    if (!EngineCore || !EngineCore.World || !EngineCore.Session) throw sdkError('WORLD_UNAVAILABLE', 'same-source engine kernel is unavailable', false);
    if (!RuntimeAdapter || typeof RuntimeAdapter.buildStateView !== 'function' || typeof RuntimeAdapter.buildFinishSummary !== 'function') throw sdkError('WORLD_UNAVAILABLE', 'same-source runtime adapter is unavailable', false);
    const payload = cloneJson(config.worldData);
    const worldName = config.name || payload.name || config.localId || 'plugin world';
    const eventReasons = new Map();
    for (const ev of Array.isArray(payload.events) ? payload.events : []) {
      if (typeof ev.reason === 'string' && ev.reason.trim()) eventReasons.set(String(ev.id), slice(ev.reason, 500));
      delete ev.reason;
    }
    const EVENT_FIELDS = ['pid', 'content', 'weight', 'years', 'jump', 'yes', 'no', 'type', 'ismain',
      'site', 'issite', 'isprofession', 'profession', 'talent_id', 'istalent_id', 'deltalent', 'branchyears',
      'str', 'wit', 'mag', 'fam', 'phy', 'lick', 'agi', 'charm',
      'lessstr', 'lesswit', 'lessmag', 'lessfam', 'lessphy', 'lesslick', 'lessagi', 'lesscharm',
      'isstr', 'iswit', 'ismag', 'isfam', 'isphy', 'islick', 'isagi', 'ischarm',
      'number', 'author', 'like', 'dislike'];
    function toKernelEventRow(event) {
      const hasExtra = event.effects !== undefined || event.resourceEffects !== undefined || event.gates !== undefined || event.resourceGates !== undefined;
      const row = new Array(hasExtra ? 49 : 45).fill('');
      const put = (i, v) => { row[i] = v === undefined || v === null ? '' : String(v); };
      put(0, event.pid); put(1, event.content); put(2, event.weight); put(3, event.years); put(4, event.jump);
      put(5, event.yes); put(6, event.no); put(7, event.type === undefined ? 0 : event.type); put(8, event.ismain === undefined ? 0 : event.ismain);
      put(9, event.site === undefined ? 0 : event.site); put(10, event.issite === undefined ? 0 : event.issite);
      put(11, event.isprofession === undefined ? 0 : event.isprofession); put(12, event.profession === undefined ? 0 : event.profession);
      put(13, event.talent_id === undefined ? 0 : event.talent_id); put(14, event.istalent_id === undefined ? 0 : event.istalent_id);
      put(15, event.deltalent === undefined ? 0 : event.deltalent); put(16, event.branchyears);
      const legacy = { str: 17, wit: 18, mag: 19, fam: 20, phy: 21, lick: 22, agi: 23, charm: 24 };
      for (const key of Object.keys(legacy)) put(legacy[key], event[key] === undefined ? 0 : event[key]);
      for (let i = 0; i < 8; i++) put(25 + i, '100000');
      put(41, event.number === undefined ? 0 : event.number);
      put(42, ''); put(43, 0); put(44, 0);
      if (hasExtra) {
        put(45, event.effects === undefined ? '' : JSON.stringify(event.effects));
        put(46, event.resourceEffects === undefined ? '' : JSON.stringify(event.resourceEffects));
        put(47, event.gates === undefined ? '' : JSON.stringify(event.gates));
        put(48, event.resourceGates === undefined ? '' : JSON.stringify(event.resourceGates));
      }
      return row;
    }
    payload.events = Object.fromEntries((Array.isArray(payload.events) ? payload.events : []).map((event) => [String(event.id), toKernelEventRow(event)]));
    let world = null;
    let session = null;
    let rootId = Number(payload.defaultRootId || 0) || 0;
    let seed = 0;
    let selectedTalentIds = [];
    let attrBonuses = {};
    let setupStep = 'talents';
    let setupTalents = [];
    let chosenTalents = [];
    let points = 20;
    let propertyRows = [];

    function ensureWorld() {
      if (world) return world;
      try { world = new EngineCore.World(payload); }
      catch (error) { throw sdkError('RUNTIME_PROTOCOL_ERROR', error && error.message || 'invalid declarative world', false); }
      rootId = Number(payload.defaultRootId || (world.roots[0] && world.roots[0].id) || 0) || 0;
      points = Number(world.property && world.property.points) || 0;
      propertyRows = ((world.property && world.property.slots) || []).map((slot) => ({ key: slot.key, attr: slot.attr, metaKey: slot.metaKey, label: slot.label, value: 0 }));
      return world;
    }
    function talentPool(ctx) {
      const pool = Array.isArray(payload.talents) ? payload.talents : [];
      const context = cmdContext || (ctx && ctx.context) || {};
      const hostPool = context.host && Array.isArray(context.host.talentPool) ? context.host.talentPool : null;
      const combined = pool.concat(hostPool || []);
      const seen = new Set();
      return combined.filter((t) => t && Number.isFinite(Number(t.id)) && !seen.has(String(t.id)) && seen.add(String(t.id))).slice(0, 32);
    }
    let cmdContext = {};
    function refreshTalents(ctx) {
      const rng = EngineCore.systemRandom ? EngineCore.systemRandom(seed || ctx.seed || 1) : Math.random;
      setupTalents = (EngineCore.rollTalents ? EngineCore.rollTalents(talentPool(ctx), 10, rng) : talentPool(ctx).slice(0, 10)).map(normalizeTalent);
    }
    function normalizeTalent(t) {
      return { id: Math.trunc(Number(t.id) || 0), name: slice(t.name, 128), content: slice(t.content, 1000), rarity: Math.max(0, Math.min(3, Math.trunc(Number(t.weight) || 0))) };
    }
    function setupView(ctx) {
      const rows = propertyRows.map((r) => Object.assign({}, r, { generic: !/^(str|wit|mag|fam|phy|lick|agi|charm)$/.test(r.attr) }));
      const setup = { step: setupStep, statusText: setupStep === 'talents' ? '选择天赋' : '属性分配' };
      if (setupStep === 'talents') setup.talents = { shown: setupTalents.slice(), chosenIds: chosenTalents.map((t) => t.id), canSubmit: chosenTalents.length > 0, canRefresh: true, canSelectAll: true };
      else setup.attrs = { points: Math.max(0, points - rows.reduce((sum, r) => sum + r.value, 0)), rows, chosenTalents: chosenTalents.slice(), canRoll: true, canSubmit: true };
      const base = RuntimeAdapter.buildSetupStateView({ world: { name: worldName }, worldKey: config.worldId || '', setup, uiMode: 'host' });
      if (world) {
        base.attrs = (world.attributes || []).map((a) => ({ key: a.key, label: a.label, value: Number(a.initial) || 0, initial: Number(a.initial) || 0, min: a.min == null ? null : a.min, max: a.max == null ? null : a.max, generic: !/^(str|wit|mag|fam|phy|lick|agi|charm)$/.test(a.key) }));
        base.resources = (world.resources || []).map((r) => ({ key: r.key, label: r.label, value: Number(r.initial) || 0, initial: Number(r.initial) || 0, min: r.min == null ? null : r.min, max: r.max == null ? null : r.max }));
        base.hud = world.hud || { attrs: base.attrs.map((x) => x.key), resources: base.resources.map((x) => x.key) };
      }
      return base;
    }
    function applySetup() {
      for (const row of propertyRows) {
        if (row.metaKey) continue;
        if (session && Object.prototype.hasOwnProperty.call(session.attrs, row.attr)) session.attrs[row.attr] = Math.trunc(Number(session.attrs[row.attr]) || 0) + Math.trunc(Number(row.value) || 0);
      }
      for (const key of Object.keys(attrBonuses)) if (session && Object.prototype.hasOwnProperty.call(session.attrs, key)) session.attrs[key] = Math.trunc(Number(session.attrs[key]) || 0) + Math.trunc(Number(attrBonuses[key]) || 0);
      for (const id of selectedTalentIds) if (session && typeof session.addTalentId === 'function') session.addTalentId(id);
    }
    /**
     * Declarative talent records: package talents resolve by id; host/bond ids keep the
     * chosen display name. The compact kernel's addTalentId only matches skills.talents,
     * so this map restores real names in FinishSummary after refresh as well.
     */
    function declarativeTalentRecords() {
      const pool = Array.isArray(payload.talents) ? payload.talents : [];
      const byId = new Map(pool.filter((t) => t && Number.isFinite(Number(t.id))).map((t) => [Number(t.id), t]));
      const out = [];
      const seen = new Set();
      for (const id of selectedTalentIds) {
        const n = Number(id);
        if (!Number.isFinite(n) || n < 1 || seen.has(n)) continue;
        seen.add(n);
        const hit = byId.get(n);
        if (hit) { out.push(Object.assign({}, hit)); continue; }
        const chosen = chosenTalents.find((t) => Number(t.id) === n);
        if (chosen) out.push({ id: n, name: chosen.name });
      }
      return out;
    }
    function view(ctx, phase) {
      const currentReason = session && session.current && eventReasons.get(String(session.current.id));
      if (session && session.finished && currentReason) session.reason = currentReason;
      return RuntimeAdapter.buildStateView(session, world, config.worldId || '', { phase: phase || (session.finished ? 'ended' : 'playing'), uiMode: 'host', worldName });
    }
    function terminal(ctx) {
      const currentReason = session && session.current && eventReasons.get(String(session.current.id));
      if (session && session.finished && currentReason) session.reason = currentReason;
      return RuntimeAdapter.buildFinishSummary(session, world, config.worldId || '', { worldName });
    }
    function result(ctx, phase) {
      const out = { view: view(ctx, phase || (session && session.finished ? 'ended' : 'playing')), snapshot: serialize() };
      if (session && session.finished) out.terminal = terminal(ctx);
      return out;
    }
    function serialize() {
      if (!session) return { version: 1, stage: 'setup', seed, rootId, setupStep, setupTalents: setupTalents.slice(), chosenTalents: chosenTalents.slice(), propertyRows: propertyRows.map((r) => Object.assign({}, r)), attrBonuses: Object.assign({}, attrBonuses) };
      // Declarative custom endings live in the package's event rows; ask the kernel for a
      // terminal snapshot only when this Session has actually ended, so mid-run saves and
      // the compact-row restore path stay byte-for-byte unchanged.
      const run = session.toRunState(config.worldId || '', rootId,
        session.finished ? { finished: true } : undefined);
      // The compact kernel restore only rebuilds `reason` from extras; declarative
      // worlds carry per-event custom ending texts, so map the final event's text.
      const currentReason = session.finished && session.current ? eventReasons.get(String(session.current.id)) : null;
      if (currentReason && run.extras) run.extras.reason = currentReason;
      return Object.assign({ version: 1, stage: 'run', seed, rootId }, run);
    }
    function restoreSnapshot(snapshot, ctx) {
      if (!isPlainObject(snapshot) || snapshot.version !== 1) throw sdkError('RUN_SNAPSHOT_VERSION_UNSUPPORTED', 'unsupported declarative world snapshot', false);
      seed = Number(snapshot.seed) || 0;
      rootId = Number(snapshot.rootId) || rootId;
      selectedTalentIds = Array.isArray(snapshot.extras && snapshot.extras.talentIds) ? snapshot.extras.talentIds.map(Number).filter(Boolean) : [];
      if (snapshot.stage === 'setup') {
        session = null;
        setupStep = snapshot.setupStep === 'attrs' ? 'attrs' : 'talents';
        setupTalents = Array.isArray(snapshot.setupTalents) ? snapshot.setupTalents.map(normalizeTalent) : [];
        chosenTalents = Array.isArray(snapshot.chosenTalents) ? snapshot.chosenTalents.map(normalizeTalent) : [];
        propertyRows = Array.isArray(snapshot.propertyRows) ? snapshot.propertyRows.slice(0, 64).map((r) => ({ key: slice(r.key, 32), attr: slice(r.attr, 32), metaKey: r.metaKey || null, label: slice(r.label, 64), value: Math.trunc(Number(r.value) || 0) })) : propertyRows;
        attrBonuses = isPlainObject(snapshot.attrBonuses) ? snapshot.attrBonuses : {};
        return;
      }
      ensureWorld();
      // Declarative sessions keep the selected talent records so the terminal summary and
      // resumed death screen still show names (the compact kernel's restore re-adds ids
      // against skills.talents only).
      session = new EngineCore.Session(world, { talents: declarativeTalentRecords() }, seed || 1);
      const restored = session.restoreRunState(Object.assign({}, snapshot, { kind: 'plugin', world: config.worldId || '' }));
      if (!restored) throw sdkError('RUN_RESTORE_FAILED', 'declarative world could not restore this snapshot', false);
      ctx.restored = true;
    }
    async function onCommand(command, ctx) {
      const cmd = command || {};
      if (cmd.type === 'start') {
        seed = Number(cmd.seed) || 0;
        const startContext = isPlainObject(cmd.context) ? cmd.context : {};
        const setup = isPlainObject(startContext.setup) ? startContext.setup : {};
        rootId = Number(setup.rootId || cmd.rootId) || rootId;
        selectedTalentIds = Array.isArray(setup.talentIds || cmd.talentIds) ? (setup.talentIds || cmd.talentIds).map(Number).filter((id) => Number.isFinite(id) && id >= 1) : [];
        attrBonuses = isPlainObject(setup.attrBonuses || cmd.attrBonuses) ? (setup.attrBonuses || cmd.attrBonuses) : {};
        if (Array.isArray(setup.talents || cmd.talents)) chosenTalents = (setup.talents || cmd.talents).slice(0, 32).map(normalizeTalent);
        cmdContext = isPlainObject(cmd.context) ? cmd.context : cmdContext;
        ensureWorld();
        if (config.mode === 'declarative' && !session && !ctx.restored) {
          if (!setupTalents.length) refreshTalents(ctx);
          return { view: setupView(ctx), snapshot: serialize() };
        }
        if (!chosenTalents.length) refreshTalents(ctx);
        // Declarative sessions keep the package's talent records so custom-ending runs
        // report real names in FinishSummary both live and after a refresh restore.
        session = new EngineCore.Session(world, { talents: declarativeTalentRecords() }, seed || 1);
        applySetup();
        session.start(rootId);
        return result(ctx);
      }
      if (cmd.type === 'restore') { restoreSnapshot(cmd.snapshot, ctx); return result(ctx, session && session.finished ? 'ended' : setupStep && !session ? 'setup' : 'playing'); }
      if (!session) {
        if (cmd.type === 'setup') {
          const action = cmd.action;
          const payload = cmd.payload || {};
          if (action === 'toggleTalent') {
            const id = Math.trunc(Number(payload.id) || 0);
            const idx = chosenTalents.findIndex((x) => x.id === id);
            if (idx >= 0) chosenTalents.splice(idx, 1);
            else { const next = setupTalents.find((x) => x.id === id); if (next && chosenTalents.length < 32) chosenTalents.push(next); }
          } else if (action === 'refreshTalents') refreshTalents(ctx);
          else if (action === 'selectAllTalents') chosenTalents = setupTalents.slice(0, 32);
          else if (action === 'next') setupStep = 'attrs';
          else if (action === 'back') setupStep = 'talents';
          else if (action === 'submitAttrs') {
            ensureWorld();
            rootId = Number(payload.rootId) || rootId;
            attrBonuses = isPlainObject(payload.attrBonuses) ? payload.attrBonuses : attrBonuses;
            selectedTalentIds = Array.from(new Set([...(Array.isArray(payload.talentIds) ? payload.talentIds.map(Number).filter((id) => Number.isFinite(id) && id >= 1) : []), ...chosenTalents.map((t) => t.id)]));
            session = new EngineCore.Session(world, { talents: chosenTalents.slice() }, seed || 1);
            applySetup();
            session.start(rootId);
            return result(ctx);
          } else if (action === 'add' || action === 'remove') {
            const row = propertyRows.find((x) => x.key === String(payload.key || ''));
            if (row) {
              const delta = action === 'add' ? 1 : -1;
              const remaining = points - propertyRows.reduce((sum, x) => sum + x.value, 0);
              if (delta > 0 && remaining <= 0) return { view: setupView(ctx), snapshot: serialize() };
              const next = Math.trunc(Number(row.value) || 0) + delta;
              const def = (world.attributes || []).find((x) => x.key === row.attr);
              const initial = Number(def && def.initial) || 0;
              const min = def && def.min != null ? Number(def.min) : -2147483648;
              const max = def && def.max != null ? Number(def.max) : 2147483647;
              if (next >= 0 && initial + next >= min && initial + next <= max) row.value = next;
            }
          } else if (action === 'roll') {
            let left = points;
            for (const row of propertyRows) row.value = 0;
            const rand = EngineCore.systemRandom ? EngineCore.systemRandom(seed + 17) : Math.random;
            while (left-- > 0 && propertyRows.length) propertyRows[Math.floor(rand() * propertyRows.length)].value++;
          }
          return { view: setupView(ctx), snapshot: serialize() };
        }
        return { view: setupView(ctx), snapshot: serialize() };
      }
      if (cmd.type === 'proceed') { session.proceed(); return result(ctx); }
      if (cmd.type === 'choose') { session.choose(cmd.yes === true); return result(ctx); }
      if (cmd.type === 'giveUp') { session.finish(typeof cmd.reason === 'string' && cmd.reason ? cmd.reason : '主动重开'); return result(ctx); }
      return result(ctx);
    }
    return Object.freeze({
      flow: 'standard', uiMode: 'host', name: worldName, runtimeVersion: config.runtimeVersion || 'declarative-1.0.0', saveSchemaVersion: config.saveSchemaVersion || 1,
      commands: ['start', 'restore', 'setup', 'proceed', 'choose', 'giveUp'],
      onCommand, snapshot: () => serialize(), dispose() { session = null; world = null; },
    });
  }
  function defineDeclarativeWorld(config) {
    if (!isPlainObject(config)) throw new Error('defineDeclarativeWorld: config must be an object');
    const flow = createEventFlow(config);
    definitions.set(String(config.localId || ''), flow);
    return flow;
  }

  function boot(config) {
    if (activeClient) return activeClient;
    if (config && config.mode === 'declarative') {
      const prepared = Object.assign({}, config, { flow: 'standard', uiMode: 'host' });
      prepared.worldData = isPlainObject(prepared.worldData) ? prepared.worldData : {};
      definitions.set(String(prepared.localId || prepared.worldData.id || ''), createEventFlow(prepared));
    }
    activeClient = new WorldRuntimeClient(config || {});
    return activeClient;
  }

  const sdk = {
    version: SDK_VERSION,
    apiVersion: API_VERSION,
    defineWorld,
    defineDeclarativeWorld,
    __boot: boot,
    __slotBootstrapSource: slotBootstrapSource,
    /** M5 UI-slot surface helper (host srcdoc loads this SDK then runs it). */
    mountSlot: () => mountSlot(sdk),
    engine: kernel && kernel.engine || window.Isekai || null,
    runtime: kernel && kernel.runtime || window.IsekaiWorldRuntime || null,
    kernel: kernel || null,
    contract: contract || null,
    flow: Object.freeze({
      makeStateView,
      stateView: makeStateView,
      checkpointSummary: checkpointSummaryFromView,
      finishSummary: finishSummaryFromView,
      buildSummaryText,
      createEventFlow,
    }),
    ui: Object.freeze({ el: uiEl, append: appendChildren }),
  };
  window.IsekaiWorldSDK = Object.freeze(sdk);
})();
