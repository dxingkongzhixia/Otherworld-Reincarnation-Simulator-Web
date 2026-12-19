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
 * Declarative data worlds (sdk.flow.createEventFlow) are M4; M3 is Scripted Worlds only.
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
  function boot(config) {
    if (activeClient) return activeClient;
    activeClient = new WorldRuntimeClient(config || {});
    return activeClient;
  }

  const sdk = {
    version: SDK_VERSION,
    apiVersion: API_VERSION,
    defineWorld,
    __boot: boot,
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
    }),
    ui: Object.freeze({ el: uiEl, append: appendChildren }),
  };
  window.IsekaiWorldSDK = Object.freeze(sdk);
})();
