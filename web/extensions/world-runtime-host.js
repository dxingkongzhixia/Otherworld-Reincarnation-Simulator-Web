/**
 * ADR-0125 M3: SandboxWorldRuntime — host-side WorldRuntime adapter for plugin worlds.
 *
 * One opaque-origin iframe per running world (`sandbox="allow-scripts"` ONLY). The
 * iframe document is a host-generated srcdoc bootstrap that loads the same-origin
 * official SDK kernel + SDK alpha and then the plugin's runtime/*.js source as text.
 * The host main world never evals/imports plugin code.
 *
 * WRP v2 host duties implemented here: init/ready handshake, request/response
 * correlation, source/origin/nonce/channel checks, schema validation, message byte
 * limit, token-bucket rate limit, request/handshake/checkpoint timeouts, checkpoint
 * backpressure + durable ack via onCheckpoint, critical finish via onFinish, exit
 * confirmation, permission-gated host services (storage/network/notify/meta/talents)
 * and runtime.dispose. Classic script + IIFE; injectable window/document/fetch so
 * the fast gate can drive a real SDK inside a Node VM loopback.
 */
(() => {
  const Contract = (typeof window !== 'undefined' && window.IsekaiRuntimeContract) ||
    (typeof globalThis !== 'undefined' && globalThis.IsekaiRuntimeContract) || null;
  const Protocol = (typeof window !== 'undefined' && window.IsekaiWRPProtocol) ||
    (typeof globalThis !== 'undefined' && globalThis.IsekaiWRPProtocol) || null;
  if (!Contract || !Protocol) throw new Error('runtime-contract.js and protocol.js must load before world-runtime-host.js');

  const RAW_LIMITS = Contract.limits;
  const NET_LIMITS = Object.freeze({ requestBodyMaxBytes: 262144, responseMaxBytes: 1048576, timeoutMs: 10000 });
  const RUNTIME_REQUEST_TYPES = Object.freeze(['run.checkpoint', 'run.finish', 'run.exit',
    'host.storage.get', 'host.storage.set', 'host.net.request', 'host.notify',
    'host.metaSummary', 'host.talentPool', 'host.bondTalentIds']);
  const FORBIDDEN_HEADERS = Object.freeze(['cookie', 'host', 'origin', 'referer', 'content-length',
    'connection', 'proxy-authorization', 'proxy-authenticate', 'te', 'trailer', 'transfer-encoding', 'upgrade']);

  function cloneJson(value) {
    return JSON.parse(JSON.stringify(value));
  }
  function isPlainObject(v) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
    const proto = Object.getPrototypeOf(v);
    return proto === null || Object.getPrototypeOf(proto) === null;
  }
  function makeError(code, message, retryable, details) {
    return Protocol.runtimeError(code, message, retryable, details);
  }
  function randomNonce(length) {
    const len = length || 32;
    const bytes = new Uint8Array(Math.ceil(len / 2));
    let filled = false;
    try {
      const c = (typeof crypto !== 'undefined' && crypto) || null;
      if (c && typeof c.getRandomValues === 'function') { c.getRandomValues(bytes); filled = true; }
    } catch (e) { /* fall back below */ }
    if (!filled) {
      for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    }
    let out = '';
    for (let i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, '0');
    return out.slice(0, len);
  }
  function escapeHtmlAttr(text) {
    return String(text).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  function escapeScriptSource(text) {
    return String(text == null ? '' : text).replace(/<\/(script)/gi, '<\\/$1');
  }
  function jsJson(value) {
    return JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  }
  function cspFor(baseHref) {
    try {
      const u = new URL(baseHref);
      if (u.protocol === 'http:' || u.protocol === 'https:') {
        return "default-src 'none'; script-src " + u.origin + " 'unsafe-inline'; style-src 'unsafe-inline'; " +
          "img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'none'; " +
          "form-action 'none'; base-uri 'none'; frame-src 'none'; object-src 'none'";
      }
      if (u.protocol === 'file:') {
        return "default-src 'none'; script-src 'unsafe-inline' file:; style-src 'unsafe-inline'; " +
          "img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'none'; " +
          "form-action 'none'; base-uri 'none'; frame-src 'none'; object-src 'none'";
      }
    } catch (e) { /* no CSP when base is unknown */ }
    return '';
  }
  function resolveBase(options) {
    const opts = options || {};
    if (opts.sdkBaseUrl) return String(opts.sdkBaseUrl);
    const doc = opts.document || (typeof document !== 'undefined' ? document : null);
    if (doc && doc.baseURI) return doc.baseURI;
    const win = opts.window || (typeof window !== 'undefined' ? window : null);
    if (win && win.location && win.location.href) return win.location.href;
    return '';
  }
  function resolveSdkUrls(options) {
    const opts = options || {};
    const base = resolveBase(opts);
    if (!base) throw new Error('SandboxWorldRuntime requires sdkBaseUrl or a document.baseURI');
    return {
      kernelUrl: opts.kernelUrl || new URL('extensions/sdk/isekai-engine-v1.js', base).href,
      sdkUrl: opts.sdkUrl || new URL('extensions/sdk/isekai-world-sdk.js', base).href,
      origin: new URL(base).origin,
      base,
    };
  }
  function buildBootConfig(options) {
    const opts = options || {};
    const declarative = isPlainObject(opts.declarativeWorld);
    return {
      worldId: opts.worldId,
      localId: opts.localId,
      nonce: opts.nonce,
      surfaceId: opts.surfaceId || ('world:' + opts.worldId),
      apiVersion: Contract.apiVersion,
      sdkVersion: Contract.sdkVersion,
      mode: declarative ? 'declarative' : 'scripted',
      worldData: declarative ? cloneJson(opts.declarativeWorld) : undefined,
      worldName: opts.title || opts.localId,
      flow: opts.flow || 'standard',
      uiMode: opts.uiMode || 'host',
    };
  }
  function declarativeBootstrapSource() {
    return [
      '(() => {',
      '  const sdk = window.IsekaiWorldSDK;',
      '  if (!sdk || typeof sdk.defineDeclarativeWorld !== "function") throw new Error("IsekaiWorldSDK declarative bootstrap is unavailable");',
      '  sdk.__declarativeBootstrap = (config) => sdk.defineDeclarativeWorld(config);',
      '})();',
    ].join('\n');
  }
  function buildSrcdoc(options) {
    const urls = options.urls || resolveSdkUrls(options);
    const csp = options.csp === false ? '' : cspFor(urls.base);
    const boot = jsJson(options.bootConfig || buildBootConfig(options));
    const declarative = !!(options.bootConfig && options.bootConfig.mode === 'declarative');
    return [
      '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">',
      csp ? '<meta http-equiv="Content-Security-Policy" content="' + escapeHtmlAttr(csp) + '">' : '',
      '<meta name="viewport" content="width=device-width,initial-scale=1">',
      '<title>Isekai Plugin World</title>',
      '<style>html,body{margin:0;padding:0;min-height:100%;background:transparent}#isekai-world-root{min-height:100vh;box-sizing:border-box}</style>',
      '</head><body><div id="isekai-world-root"></div>',
      '<script src="' + escapeHtmlAttr(urls.kernelUrl) + '"><\/script>',
      '<script src="' + escapeHtmlAttr(urls.sdkUrl) + '"><\/script>',
      declarative ? '<script>' + escapeScriptSource(declarativeBootstrapSource()) + '<\/script>'
        : '<script>/* ---- sandboxed plugin runtime ---- */\n' + escapeScriptSource(options.runtimeSource) + '\n<\/script>',
      '<script>window.IsekaiWorldSDK.__boot(' + boot + ');<\/script>',
      '</body></html>',
    ].join('');
  }

  class SandboxWorldRuntime {
    constructor(options) {
      const opts = options || {};
      if (!opts.worldId || !opts.localId) throw makeError('WORLD_UNAVAILABLE', 'SandboxWorldRuntime requires worldId and localId', false);
      if (!opts.pluginId || !opts.pluginVersion) throw makeError('WORLD_UNAVAILABLE', 'SandboxWorldRuntime requires pluginId and pluginVersion', false);
      if (typeof opts.runtimeSource !== 'string' && !isPlainObject(opts.declarativeWorld)) throw makeError('WORLD_UNAVAILABLE', 'SandboxWorldRuntime requires plugin runtime source or declarative world data', false);
      this.kind = 'sandbox';
      this.isPlugin = true;
      this.options = opts;
      this.worldMode = isPlainObject(opts.declarativeWorld) ? 'declarative' : 'scripted';
      this.worldId = String(opts.worldId);
      this.worldKey = this.worldId;
      this.localId = String(opts.localId);
      this.pluginId = String(opts.pluginId);
      this.pluginVersion = String(opts.pluginVersion);
      this.flow = opts.flow === 'custom' ? 'custom' : 'standard';
      this.uiMode = opts.uiMode === 'custom' ? 'custom' : 'host';
      this.manifest = isPlainObject(opts.manifest) ? opts.manifest : {};
      this.declaredPermissions = Array.isArray(this.manifest.permissions) ? this.manifest.permissions.slice() : [];
      const requested = Array.isArray(opts.grantedPermissions) ? opts.grantedPermissions.slice() : [];
      // content:events is an enum reserved for the retired EventPack platform; no M3
      // host service consumes it, so never advertise or honor it inside a sandbox.
      this.permissions = new Set(requested.filter((p) => p !== 'content:events'));
      for (const p of Array.from(this.permissions)) {
        if (this.declaredPermissions.indexOf(p) < 0) this.permissions.delete(p);
      }
      this.hostServices = opts.hostServices || {};
      this.limits = Object.assign({}, RAW_LIMITS, opts.limits || {});
      this.win = opts.window || (typeof window !== 'undefined' ? window : null);
      this.doc = opts.document || (this.win && this.win.document) || (typeof document !== 'undefined' ? document : null);
      this.cryptoObj = opts.crypto || (typeof crypto !== 'undefined' ? crypto : null);
      this.disposed = false;
      this.ready = false;
      this.readyInfo = null;
      this.errors = [];
      this.lastUpdate = null;
      this.lastCheckpoint = null;
      this.finished = false;
      this.crashed = false;
      this._visible = true;
      this._heartbeatTimer = null;
      this._alive = false;
      this._misses = 0;
      this._nextId = 0;
      this._pending = new Map();
      this._tokens = this.limits.rateBurst;
      this._lastRefill = Date.now();
      this._checkpointInFlight = false;
      this._finishInFlight = false;
      this._initSent = false;
      this._initId = null;
      this._handshakeTimer = null;
      this.surfaceId = opts.surfaceId || ('world:' + this.worldId);
      this.nonce = randomNonce(32);
      this.urls = resolveSdkUrls(opts);
      this.bootConfig = buildBootConfig({
        worldId: this.worldId, localId: this.localId, nonce: this.nonce, surfaceId: this.surfaceId,
        title: opts.title || this.localId, flow: this.flow, uiMode: this.uiMode,
        declarativeWorld: isPlainObject(opts.declarativeWorld) ? opts.declarativeWorld : null,
      });
      this._handshake = new Promise((resolve, reject) => {
        this._handshakeResolve = resolve;
        this._handshakeReject = reject;
      });
      // Avoid unhandled rejection if the caller never awaits ensureReady before dispose.
      this._handshake.catch(() => {});
      this._boundMessage = (event) => this._onMessage(event);
      if (this.win && typeof this.win.addEventListener === 'function') {
        this.win.addEventListener('message', this._boundMessage);
      }
      this._createFrame();
      this._handshakeTimer = setTimeout(() => {
        this._failHandshake(makeError('RUNTIME_HANDSHAKE_TIMEOUT',
          `插件世界握手超时（${Math.round(this.limits.handshakeTimeoutMs / 1000)}s）：${this.pluginId}/${this.localId}`, true));
      }, this.limits.handshakeTimeoutMs);
    }

    _createFrame() {
      const opts = this.options;
      const frame = typeof opts.createFrame === 'function'
        ? opts.createFrame({ document: this.doc })
        : this.doc.createElement('iframe');
      this.iframe = frame;
      frame.setAttribute('sandbox', 'allow-scripts');
      frame.setAttribute('title', (opts.title || this.localId) + '（插件世界沙箱）');
      frame.setAttribute('data-isekai-wrp', '1');
      frame.setAttribute('data-world-id', this.worldId);
      frame.setAttribute('data-world-mode', this.worldMode);
      if (opts.mount && typeof opts.mount.appendChild === 'function') {
        frame.style.border = '0';
        frame.style.width = '100%';
        frame.style.height = '100%';
        frame.style.display = 'block';
        frame.style.background = 'transparent';
        opts.mount.appendChild(frame);
      } else if (this.doc && this.doc.body && typeof this.doc.body.appendChild === 'function') {
        let holder = this.doc.getElementById ? this.doc.getElementById('isekai-plugin-runtime-sandbox') : null;
        if (!holder) {
          holder = this.doc.createElement('div');
          holder.id = 'isekai-plugin-runtime-sandbox';
          holder.setAttribute('aria-hidden', 'true');
          holder.style.cssText = 'position:fixed;left:-10000px;top:0;width:2px;height:2px;overflow:hidden;opacity:0;pointer-events:none;border:0';
          this.doc.body.appendChild(holder);
        }
        frame.style.border = '0';
        frame.style.width = '2px';
        frame.style.height = '2px';
        holder.appendChild(frame);
      }
      frame.addEventListener('load', () => this._onFrameLoad());
      frame.srcdoc = buildSrcdoc({ urls: this.urls, bootConfig: this.bootConfig, runtimeSource: opts.runtimeSource, csp: opts.csp });
    }

    _onFrameLoad() {
      if (this.disposed || this._initSent) return;
      this._sendInit();
    }

    _sendInit() {
      if (this._initSent || this.disposed) return;
      const opts = this.options;
      const payload = {
        apiVersion: Contract.apiVersion,
        sdkVersion: opts.sdkVersion || Contract.sdkVersion,
        worldId: this.worldId,
        pluginId: this.pluginId,
        pluginVersion: this.pluginVersion,
        flow: this.flow,
        uiMode: this.uiMode,
        permissions: Contract.permissions ? Contract.permissions.filter((p) => this.permissions.has(p)) : Array.from(this.permissions),
        locale: typeof opts.locale === 'string' ? opts.locale.slice(0, 32) : 'zh-CN',
        themeTokens: isPlainObject(opts.themeTokens) ? cloneJson(opts.themeTokens) : {},
      };
      if (this.manifest.storage && Number.isInteger(this.manifest.storage.quotaBytes)) payload.storageQuotaBytes = this.manifest.storage.quotaBytes;
      if (this.permissions.has('network') && this.manifest.network && Array.isArray(this.manifest.network.domains)) {
        payload.network = {
          domains: this.manifest.network.domains.slice(0, 32),
          methods: (this.manifest.network.methods && this.manifest.network.methods.length ? this.manifest.network.methods : ['GET', 'POST']).slice(0, 2),
        };
      }
      this._initId = 'h' + (++this._nextId);
      this._initSent = true;
      try {
        this._post(Protocol.makeEnvelope({ type: 'runtime.init', surfaceId: this.surfaceId, nonce: this.nonce, id: this._initId, payload }));
      } catch (error) {
        this._failHandshake(error);
      }
    }

    _post(msg) {
      const check = Protocol.validateOutbound(msg);
      if (!check.ok) throw makeError('RUNTIME_PROTOCOL_ERROR', 'host produced an invalid WRP message: ' + check.error.message, false);
      const target = this.iframe && this.iframe.contentWindow;
      if (!target || typeof target.postMessage !== 'function') throw makeError('RUNTIME_CRASHED', 'plugin iframe is not available', true);
      target.postMessage(msg, '*');
    }

    _reply(replyTo, ok, valueOrError) {
      if (this.disposed) return;
      const payload = ok ? { ok: true } : { ok: false, error: Protocol.wireError(valueOrError) };
      if (ok && valueOrError !== undefined) payload.result = valueOrError;
      try {
        this._post(Protocol.makeEnvelope({ type: 'host.result', surfaceId: this.surfaceId, nonce: this.nonce, replyTo, payload }));
      } catch (error) {
        this._recordError(error && error.code || 'RUNTIME_PROTOCOL_ERROR', error && error.message || 'host.result failed');
      }
    }

    _failHandshake(error) {
      if (this.ready || this.disposed) return;
      if (this._handshakeTimer) { clearTimeout(this._handshakeTimer); this._handshakeTimer = null; }
      this._recordError(error.code || 'RUNTIME_HANDSHAKE_TIMEOUT', error.message || 'handshake failed');
      if (this._handshakeReject) this._handshakeReject(error);
    }

    _ensureReady() {
      this._assertAlive();
      return this._handshake;
    }

    _assertAlive() {
      if (this.disposed) throw makeError('RUNTIME_DISPOSED', 'plugin world runtime has been disposed', false);
      if (this.crashed) throw makeError('RUNTIME_CRASHED', 'plugin world runtime stopped responding to heartbeats', true);
    }

    _recordError(code, message, type) {
      const normalized = {
        code: Contract.errorCodes.indexOf(code) >= 0 ? code : 'RUNTIME_PROTOCOL_ERROR',
        message: String(message || code).slice(0, 1000),
      };
      if (type) normalized.type = type;
      this.errors.push(normalized);
      if (this.errors.length > 100) this.errors.shift();
      if (typeof this.options.onError === 'function') {
        try {
          const err = makeError(normalized.code, normalized.message, false);
          this.options.onError(err);
        } catch (e) { /* observer errors must not break the host */ }
      }
    }

    _allowRate() {
      const now = Date.now();
      const elapsed = Math.max(0, now - this._lastRefill) / 1000;
      this._lastRefill = now;
      this._tokens = Math.min(this.limits.rateBurst, this._tokens + elapsed * this.limits.rateLimitPerSecond);
      if (this._tokens < 1) return false;
      this._tokens -= 1;
      return true;
    }

    _onMessage(event) {
      if (this.disposed) return;
      if (!event || event.source !== this.iframe.contentWindow) return;
      // sandbox="allow-scripts" without allow-same-origin => serialized origin is always "null".
      if (event.origin !== 'null') {
        this._recordError('RUNTIME_PROTOCOL_ERROR', 'message from a non-opaque origin was rejected');
        return;
      }
      const data = event.data;
      if (!data || typeof data !== 'object' || Array.isArray(data)) return;
      const bytes = Protocol.byteLengthOfJson(data);
      if (!Number.isFinite(bytes) || bytes > this.limits.messageMaxBytes) {
        this._recordError('RUNTIME_MESSAGE_TOO_LARGE', `WRP message ${Number.isFinite(bytes) ? bytes : '??'} bytes exceeds ${this.limits.messageMaxBytes}`, data.type);
        if (typeof data.replyTo === 'string') {
          const pending = this._pending.get(data.replyTo);
          if (pending) { this._pending.delete(data.replyTo); clearTimeout(pending.timer); pending.reject(makeError('RUNTIME_MESSAGE_TOO_LARGE', 'runtime.result exceeds the WRP message limit', false)); }
        } else if (typeof data.id === 'string' && RUNTIME_REQUEST_TYPES.indexOf(data.type) >= 0) {
          this._reply(data.id, false, makeError('RUNTIME_MESSAGE_TOO_LARGE', 'runtime request exceeds the WRP message limit', false));
        }
        return;
      }
      if (!this._allowRate()) {
        this._recordError('RUNTIME_RATE_LIMITED', 'plugin runtime exceeded the WRP message rate limit', data.type);
        return;
      }
      // Cheap anti-forgery checks before schema validation.
      if (data.v !== 2 || data.channel !== 'isekai-wrp' || data.nonce !== this.nonce || data.surfaceId !== this.surfaceId) {
        this._recordError('RUNTIME_PROTOCOL_ERROR', 'WRP message failed channel/version/nonce/surface checks', data.type);
        return;
      }
      const valid = Protocol.validateInbound(data);
      if (!valid.ok) {
        const error = makeError(valid.error.code, valid.error.message, false);
        this._recordError(error.code, error.message, data.type);
        if (typeof data.replyTo === 'string') {
          const pending = this._pending.get(data.replyTo);
          if (pending) { this._pending.delete(data.replyTo); clearTimeout(pending.timer); pending.reject(error); }
        } else if (typeof data.id === 'string' && RUNTIME_REQUEST_TYPES.indexOf(data.type) >= 0) {
          this._reply(data.id, false, error);
        }
        return;
      }
      // Any valid inbound message proves the iframe event loop is still alive.
      // Heartbeat liveness then only needs an explicit runtime.pong for ping.
      this._markAlive();
      try {
        const out = this._route(data);
        if (out && typeof out.catch === 'function') out.catch((error) => this._recordError(error && error.code || 'RUNTIME_PROTOCOL_ERROR', error && error.message || 'handler failed', data.type));
      } catch (error) {
        this._recordError(error && error.code || 'RUNTIME_PROTOCOL_ERROR', error && error.message || 'handler failed', data.type);
      }
    }

    _route(data) {
      const t = data.type;
      if (t === 'runtime.ready') {
        if (this.ready) { this._recordError('RUNTIME_PROTOCOL_ERROR', 'duplicate runtime.ready'); return; }
        if (!data.replyTo || data.replyTo !== this._initId) { this._failHandshake(makeError('RUNTIME_PROTOCOL_ERROR', 'runtime.ready does not reply to runtime.init', false)); return; }
        const p = data.payload;
        if (p.worldId !== this.worldId) { this._failHandshake(makeError('RUNTIME_PROTOCOL_ERROR', 'runtime.ready worldId mismatch', false)); return; }
        if (!p.capabilities || p.capabilities[this.flow] !== true) {
          this._failHandshake(makeError('RUNTIME_PROTOCOL_ERROR', `runtime does not declare the ${this.flow} flow capability`, false));
          return;
        }
        this.readyInfo = cloneJson(p);
        this.ready = true;
        if (this._handshakeTimer) { clearTimeout(this._handshakeTimer); this._handshakeTimer = null; }
        if (this._handshakeResolve) this._handshakeResolve(this.readyInfo);
        this._startHeartbeat();
        return;
      }
      if (t === 'runtime.pong') return;
      if (t === 'runtime.result') {
        const pending = this._pending.get(data.replyTo);
        if (!pending) { this._recordError('RUNTIME_PROTOCOL_ERROR', 'unexpected runtime.result replyTo=' + data.replyTo); return; }
        this._pending.delete(data.replyTo);
        clearTimeout(pending.timer);
        if (!data.payload.ok) {
          const err = data.payload.error;
          pending.reject(makeError(err.code, err.message, err.retryable, err.details));
          return;
        }
        try {
          pending.resolve(this._normalizeWireResult(data.payload.result, pending.expected));
        } catch (error) {
          pending.reject(error);
        }
        return;
      }
      if (t === 'run.update') {
        this.lastUpdate = cloneJson(data.payload);
        if (typeof this.options.onUpdate === 'function') return Promise.resolve().then(() => this.options.onUpdate(cloneJson(data.payload)));
        return;
      }
      if (t === 'run.checkpoint') return this._handleCheckpoint(data);
      if (t === 'run.finish') return this._handleFinish(data);
      if (t === 'run.exit') return this._handleExit(data);
      if (t.indexOf('host.') === 0) return this._handleHostRequest(data);
      this._recordError('RUNTIME_PROTOCOL_ERROR', 'runtime sent a host-only message type: ' + t, t);
      return;
    }

    _normalizeWireResult(result, expected) {
      if (!isPlainObject(result)) throw makeError('RUNTIME_PROTOCOL_ERROR', 'runtime.result payload is not an object', false);
      const check = Protocol.validateWireResult(result);
      if (!check.ok) throw makeError('RUNTIME_PROTOCOL_ERROR', 'runtime.result: ' + check.error.message, false);
      const out = cloneJson(result);
      if (out.terminal && !out.view) throw makeError('RUNTIME_PROTOCOL_ERROR', 'runtime.result terminal requires an ended view', false);
      if (out.view && out.view.uiMode !== this.uiMode) {
        throw makeError('RUNTIME_PROTOCOL_ERROR', `view.uiMode=${out.view.uiMode} does not match world uiMode=${this.uiMode}`, false);
      }
      if (out.snapshot !== undefined) {
        const bytes = Protocol.byteLengthOfJson(out.snapshot);
        if (bytes > this.limits.snapshotMaxBytes) {
          throw makeError('RUN_SNAPSHOT_TOO_LARGE', `run snapshot ${bytes} bytes exceeds ${this.limits.snapshotMaxBytes}`, false);
        }
      }
      if (expected === 'serialize' && out.snapshot === undefined) throw makeError('RUNTIME_PROTOCOL_ERROR', 'runtime.serialize result must contain snapshot', false);
      if ((expected === 'start' || expected === 'restore' || expected === 'dispatch') && !out.view) {
        throw makeError('RUNTIME_PROTOCOL_ERROR', `runtime.${expected} result must contain view`, false);
      }
      if (out.terminal && out.view && out.view.phase !== 'ended') throw makeError('RUNTIME_PROTOCOL_ERROR', 'terminal is only allowed with an ended view', false);
      return out;
    }

    _request(type, payload, timeoutMs, expected) {
      this._assertAlive();
      return new Promise((resolve, reject) => {
        const id = 'h' + (++this._nextId);
        const waitMs = timeoutMs || this.limits.requestTimeoutMs;
        const timer = setTimeout(() => {
          this._pending.delete(id);
          this._recordError('RUNTIME_TIMEOUT', `${type} timed out after ${waitMs}ms`, type);
          reject(makeError('RUNTIME_TIMEOUT', `${type} timed out after ${waitMs}ms`, true));
        }, waitMs);
        this._pending.set(id, { resolve, reject, timer, type, expected });
        try {
          this._post(Protocol.makeEnvelope({ type, surfaceId: this.surfaceId, nonce: this.nonce, id, payload }));
        } catch (error) {
          this._pending.delete(id);
          clearTimeout(timer);
          reject(error);
        }
      });
    }

    start(options) {
      return this._runStart(options);
    }
    async _runStart(options) {
      this._assertAlive();
      await this._ensureReady();
      const opts = options || {};
      if (!Number.isInteger(opts.seed)) throw makeError('RUNTIME_PROTOCOL_ERROR', 'runtime.start requires an integer seed', false);
      const payload = { seed: opts.seed };
      const context = opts.context !== undefined && opts.context !== null ? opts.context : await this._buildRunContext();
      if (context) {
        const check = Protocol.validateRunContext(context);
        if (!check.ok) throw makeError('RUNTIME_PROTOCOL_ERROR', 'invalid start context: ' + check.error.message, false);
        payload.context = context;
      }
      return this._request('runtime.start', payload, this.limits.requestTimeoutMs, 'start');
    }

    async _buildRunContext() {
      const opts = this.options;
      const context = { locale: typeof opts.locale === 'string' ? opts.locale.slice(0, 32) : 'zh-CN', themeTokens: isPlainObject(opts.themeTokens) ? cloneJson(opts.themeTokens) : {} };
      if (!this.permissions.has('read:session')) return context;
      const services = this.hostServices;
      const host = {};
      try {
        if (typeof services.metaSummary === 'function') {
          const v = await services.metaSummary();
          if (isPlainObject(v)) host.metaSummary = cloneJson(v);
        }
        if (typeof services.talentPool === 'function') {
          const v = await services.talentPool();
          if (Array.isArray(v)) {
            host.talentPool = v.slice(0, 32).map((t) => {
              const item = { id: Math.max(0, Math.trunc(Number(t && t.id) || 0)), name: String(t && t.name || '').slice(0, 128) };
              if (t && t.content !== undefined) item.content = String(t.content).slice(0, 1000);
              if (t && Number.isInteger(t.rarity)) item.rarity = Math.max(0, Math.min(3, t.rarity));
              return item;
            });
          }
        }
        if (typeof services.bondTalentIds === 'function') {
          const v = await services.bondTalentIds();
          if (Array.isArray(v)) {
            const seen = new Set();
            host.bondTalentIds = [];
            for (const id of v) {
              const n = Number(id);
              if (!Number.isInteger(n) || n < 1 || seen.has(n)) continue;
              seen.add(n); host.bondTalentIds.push(n);
              if (host.bondTalentIds.length >= 64) break;
            }
          }
        }
      } catch (e) { /* a failing optional bridge just omits that field */ }
      if (Object.keys(host).length) context.host = host;
      return context;
    }

    async restore(run, options) {
      this._assertAlive();
      await this._ensureReady();
      if (!isPlainObject(run) || run.kind !== 'plugin' || !isPlainObject(run.pluginRun)) {
        throw makeError('RUN_RESTORE_FAILED', 'activeRun is not a plugin run', false);
      }
      const pr = run.pluginRun;
      if (pr.pluginId && pr.pluginId !== this.pluginId) throw makeError('RUN_RESTORE_FAILED', 'plugin run belongs to another plugin', false);
      if (!isPlainObject(pr.snapshot)) throw makeError('RUN_SNAPSHOT_INVALID', 'pluginRun.snapshot must be a JSON object', false);
      if (!pr.summary) throw makeError('RUN_SNAPSHOT_INVALID', 'pluginRun.summary is missing', false);
      const payload = {
        snapshot: pr.snapshot,
        summary: pr.summary,
        pluginVersion: pr.pluginVersion || this.pluginVersion,
        snapshotVersion: Number.isInteger(pr.snapshotVersion) && pr.snapshotVersion >= 0 ? pr.snapshotVersion : 0,
      };
      const check = Protocol.checkRestorePayload(payload);
      if (check) throw makeError('RUN_SNAPSHOT_INVALID', 'pluginRun is invalid: ' + check, false);
      const bytes = Protocol.byteLengthOfJson(payload.snapshot);
      if (bytes > this.limits.snapshotMaxBytes) throw makeError('RUN_SNAPSHOT_TOO_LARGE', `pluginRun.snapshot ${bytes} bytes exceeds ${this.limits.snapshotMaxBytes}`, false);
      return this._request('runtime.restore', payload, this.limits.requestTimeoutMs, 'restore');
    }

    async dispatch(command) {
      this._assertAlive();
      await this._ensureReady();
      const check = Protocol.validateRuntimeCommand(command);
      if (!check.ok) throw makeError('RUNTIME_PROTOCOL_ERROR', 'invalid runtime command: ' + check.error.message, false);
      return this._request('runtime.dispatch', { command }, this.limits.requestTimeoutMs, 'dispatch');
    }

    async serialize() {
      this._assertAlive();
      await this._ensureReady();
      const out = await this._request('runtime.serialize', {}, this.limits.requestTimeoutMs, 'serialize');
      return out.snapshot;
    }

    async _handleCheckpoint(msg) {
      if (this._checkpointInFlight) {
        this._reply(msg.id, false, makeError('CHECKPOINT_REJECTED', 'another checkpoint is already in flight', true));
        return;
      }
      const p = msg.payload;
      const bytes = Protocol.byteLengthOfJson(p.snapshot);
      if (bytes > this.limits.snapshotMaxBytes) {
        this._recordError('RUN_SNAPSHOT_TOO_LARGE', `checkpoint snapshot ${bytes} bytes exceeds ${this.limits.snapshotMaxBytes}`, 'run.checkpoint');
        this._reply(msg.id, false, makeError('RUN_SNAPSHOT_TOO_LARGE', `run snapshot ${bytes} bytes exceeds ${this.limits.snapshotMaxBytes}`, false));
        return;
      }
      if (typeof this.options.onCheckpoint !== 'function') {
        this._reply(msg.id, false, makeError('CHECKPOINT_REJECTED', 'this host cannot persist checkpoints', true));
        return;
      }
      this._checkpointInFlight = true;
      let timer = null;
      try {
        const payload = { snapshot: cloneJson(p.snapshot) };
        if (p.summary !== undefined) payload.summary = cloneJson(p.summary);
        const timeout = new Promise((_, reject) => {
          timer = setTimeout(() => reject(makeError('CHECKPOINT_REJECTED', 'checkpoint persistence timed out', true)), this.limits.checkpointTimeoutMs);
        });
        await Promise.race([Promise.resolve().then(() => this.options.onCheckpoint(payload)), timeout]);
        this.lastCheckpoint = payload;
        this._reply(msg.id, true, { saved: true });
      } catch (error) {
        const code = error && error.code === 'RUN_SNAPSHOT_TOO_LARGE' ? error.code : 'CHECKPOINT_REJECTED';
        this._recordError(code, error && error.message || 'checkpoint rejected', 'run.checkpoint');
        this._reply(msg.id, false, makeError(code, error && error.message || 'checkpoint was not persisted', true));
      } finally {
        if (timer) clearTimeout(timer);
        this._checkpointInFlight = false;
      }
    }

    async _handleFinish(msg) {
      if (this._finishInFlight || this.finished) {
        this._reply(msg.id, false, makeError('CHECKPOINT_REJECTED', 'a finish is already in flight or already recorded', false));
        return;
      }
      if (typeof this.options.onFinish !== 'function') {
        this._reply(msg.id, false, makeError('CHECKPOINT_REJECTED', 'this host cannot record lives', true));
        return;
      }
      this._finishInFlight = true;
      let timer = null;
      try {
        const timeout = new Promise((_, reject) => {
          timer = setTimeout(() => reject(makeError('CHECKPOINT_REJECTED', 'finish persistence timed out', true)), this.limits.checkpointTimeoutMs);
        });
        const summary = cloneJson(msg.payload.summary);
        await Promise.race([Promise.resolve().then(() => this.options.onFinish(summary)), timeout]);
        this.finished = true;
        this._reply(msg.id, true, { recorded: true });
      } catch (error) {
        const code = error && Contract.errorCodes.indexOf(error.code) >= 0 ? error.code : 'CHECKPOINT_REJECTED';
        this._recordError(code, error && error.message || 'finish rejected', 'run.finish');
        this._reply(msg.id, false, makeError(code, error && error.message || 'life was not recorded', true));
      } finally {
        if (timer) clearTimeout(timer);
        this._finishInFlight = false;
      }
    }

    async _handleExit(msg) {
      const p = msg.payload;
      if (p.reason === 'give-up') {
        let confirmed = false;
        if (typeof this.options.confirmGiveUp === 'function') {
          try { confirmed = !!(await this.options.confirmGiveUp({ message: p.message || '' })); } catch (e) { confirmed = false; }
        }
        if (!confirmed) { this._reply(msg.id, true, { confirmed: false }); return; }
        try {
          if (typeof this.options.onGiveUpClear === 'function') await Promise.resolve(this.options.onGiveUpClear());
        } catch (error) {
          this._reply(msg.id, false, makeError(error && Contract.errorCodes.indexOf(error.code) >= 0 ? error.code : 'CHECKPOINT_REJECTED', error && error.message || 'giving up failed', true));
          return;
        }
      }
      // home/error keep the latest confirmed checkpoint; give-up has already cleared it above.
      this._reply(msg.id, true, p.reason === 'give-up' ? { accepted: true, confirmed: true } : { accepted: true });
      if (typeof this.options.onExit === 'function') {
        Promise.resolve()
          .then(() => this.options.onExit({ reason: p.reason, message: p.message || '', confirmed: true }))
          .catch((error) => this._recordError(error && error.code || 'RUNTIME_PROTOCOL_ERROR', error && error.message || 'exit handler failed', 'run.exit'));
      }
    }

    _requireDeclaration(permission, opts) {
      const soft = opts && opts.capability;
      if (this.declaredPermissions.indexOf(permission) < 0) {
        throw makeError('PLUGIN_PERMISSION_DENIED', `plugin did not declare permission ${permission}`, false);
      }
      if (!this.permissions.has(permission)) {
        throw makeError(soft ? 'CAPABILITY_NOT_GRANTED' : 'PLUGIN_PERMISSION_DENIED', `permission ${permission} has not been granted`, false);
      }
    }

    _storageService() {
      const s = this.hostServices;
      if (s && s.storage && typeof s.storage.get === 'function' && typeof s.storage.set === 'function') return s.storage;
      if (this.options.library && typeof this.options.library.storageGet === 'function' && typeof this.options.library.storageSet === 'function') {
        const lib = this.options.library; const pid = this.pluginId;
        return {
          get: (key) => lib.storageGet(pid, key),
          set: (key, value) => lib.storageSet(pid, key, value),
        };
      }
      return null;
    }

    async _handleHostRequest(msg) {
      try {
        const result = await this._dispatchHost(msg);
        this._reply(msg.id, true, result);
      } catch (error) {
        const code = error && Contract.errorCodes.indexOf(error.code) >= 0 ? error.code : 'RUNTIME_PROTOCOL_ERROR';
        this._recordError(code, error && error.message || 'host request failed', msg.type);
        this._reply(msg.id, false, makeError(code, error && error.message || 'host request failed', !!(error && error.retryable)));
      }
    }

    async _dispatchHost(msg) {
      const t = msg.type, p = msg.payload, svc = this.hostServices || {};
      if (t === 'host.storage.get' || t === 'host.storage.set') {
        this._requireDeclaration('storage');
        const storage = this._storageService();
        if (!storage) throw makeError('CAPABILITY_NOT_GRANTED', 'host storage is unavailable', false);
        try {
          if (t === 'host.storage.get') {
            const value = await storage.get(p.key);
            return { value: value === undefined ? null : value };
          }
          await storage.set(p.key, p.value);
          return { saved: true };
        } catch (error) {
          if (error && Contract.errorCodes.indexOf(error.code) >= 0) throw error;
          throw makeError('PLUGIN_STORAGE_ERROR', error && error.message || 'plugin storage error', true);
        }
      }
      if (t === 'host.net.request') {
        this._requireDeclaration('network');
        return this._networkRequest(p);
      }
      if (t === 'host.notify') {
        this._requireDeclaration('write:ui');
        if (typeof svc.notify !== 'function' && typeof this.options.onNotification !== 'function') {
          throw makeError('CAPABILITY_NOT_GRANTED', 'host notification is unavailable', false);
        }
        if (typeof svc.notify === 'function') await svc.notify(String(p.text));
        if (typeof this.options.onNotification === 'function') await this.options.onNotification(String(p.text));
        return { shown: true };
      }
      if (t === 'host.metaSummary') {
        this._requireDeclaration('read:session', { capability: true });
        if (typeof svc.metaSummary !== 'function') throw makeError('CAPABILITY_NOT_GRANTED', 'host.metaSummary capability is not granted', false);
        const value = await svc.metaSummary();
        return isPlainObject(value) ? cloneJson(value) : {};
      }
      if (t === 'host.talentPool') {
        this._requireDeclaration('read:session', { capability: true });
        if (typeof svc.talentPool !== 'function') throw makeError('CAPABILITY_NOT_GRANTED', 'host.talentPool capability is not granted', false);
        const value = await svc.talentPool();
        if (!Array.isArray(value)) return [];
        return value.slice(0, 32).map((t) => {
          const item = { id: Math.max(0, Math.trunc(Number(t && t.id) || 0)), name: String(t && t.name || '').slice(0, 128) };
          if (t && t.content !== undefined) item.content = String(t.content).slice(0, 1000);
          if (t && Number.isInteger(t.rarity)) item.rarity = Math.max(0, Math.min(3, t.rarity));
          return item;
        });
      }
      if (t === 'host.bondTalentIds') {
        this._requireDeclaration('read:session', { capability: true });
        if (typeof svc.bondTalentIds !== 'function') throw makeError('CAPABILITY_NOT_GRANTED', 'host.bondTalentIds capability is not granted', false);
        const value = await svc.bondTalentIds();
        if (!Array.isArray(value)) return [];
        const seen = new Set();
        const out = [];
        for (const id of value) {
          const n = Number(id);
          if (!Number.isInteger(n) || n < 1 || seen.has(n)) continue;
          seen.add(n); out.push(n);
          if (out.length >= 64) break;
        }
        return out;
      }
      throw makeError('UNKNOWN_METHOD', 'unknown host method: ' + t, false);
    }

    async _networkRequest(p) {
      const net = this.manifest.network;
      if (!net || !Array.isArray(net.domains) || !net.domains.length) throw makeError('PLUGIN_NETWORK_DENIED', 'plugin manifest does not declare network.domains', false);
      let url;
      try { url = new URL(p.url); } catch (e) { throw makeError('PLUGIN_NETWORK_DENIED', 'invalid request URL', false); }
      if (url.protocol !== 'https:' || url.username || url.password) throw makeError('PLUGIN_NETWORK_DENIED', 'only plain HTTPS URLs are allowed', false);
      if (net.domains.indexOf(url.origin) < 0) throw makeError('PLUGIN_NETWORK_DENIED', `origin ${url.origin} is not declared`, false);
      const methods = Array.isArray(net.methods) && net.methods.length ? net.methods : ['GET', 'POST'];
      if (methods.indexOf(p.method) < 0) throw makeError('PLUGIN_NETWORK_DENIED', `method ${p.method} is not allowed`, false);
      if (p.body !== undefined && Protocol.utf8Length(p.body) > NET_LIMITS.requestBodyMaxBytes) throw makeError('PLUGIN_NETWORK_DENIED', 'request body exceeds 256 KiB', false);
      const headers = {};
      for (const k of Object.keys(p.headers || {})) {
        const lower = k.toLowerCase();
        if (FORBIDDEN_HEADERS.indexOf(lower) >= 0 || lower.indexOf('proxy-') === 0 || lower.indexOf('sec-') === 0) continue;
        headers[k] = p.headers[k];
      }
      const timeoutMs = Math.max(1000, Math.min(NET_LIMITS.timeoutMs, Number(p.timeoutMs) || NET_LIMITS.timeoutMs));
      const fetchImpl = this.options.fetchImpl || (this.win && this.win.fetch) || (typeof fetch !== 'undefined' ? fetch : null);
      if (typeof fetchImpl !== 'function') throw makeError('PLUGIN_NETWORK_ERROR', 'fetch is unavailable', false);
      const AbortCtor = this.options.AbortController || (typeof AbortController !== 'undefined' ? AbortController : null);
      const controller = AbortCtor ? new AbortCtor() : null;
      let timedOut = false;
      const timer = setTimeout(() => { timedOut = true; try { if (controller) controller.abort(); } catch (e) { /* ignore */ } }, timeoutMs);
      try {
        const init = { method: p.method, headers, credentials: 'omit', redirect: 'error', cache: 'no-store' };
        if (controller) init.signal = controller.signal;
        if (p.method === 'POST') init.body = p.body === undefined ? '' : p.body;
        const res = await fetchImpl(url.href, init);
        if (res.status >= 300 && res.status < 400) throw makeError('PLUGIN_NETWORK_DENIED', 'redirects are not followed', false);
        const max = NET_LIMITS.responseMaxBytes;
        const lenHeader = res.headers && typeof res.headers.get === 'function' ? res.headers.get('content-length') : null;
        if (lenHeader && Number(lenHeader) > max) throw makeError('PLUGIN_NETWORK_ERROR', 'response exceeds 1 MiB', false);
        let text = '';
        if (res.body && typeof res.body.getReader === 'function') {
          const reader = res.body.getReader();
          const chunks = [];
          let total = 0;
          for (;;) {
            const step = await reader.read();
            if (step.done) break;
            const chunk = step.value instanceof Uint8Array ? step.value : new Uint8Array(step.value);
            total += chunk.byteLength;
            if (total > max) { try { await reader.cancel(); } catch (e) { /* ignore */ } throw makeError('PLUGIN_NETWORK_ERROR', 'response exceeds 1 MiB', false); }
            chunks.push(chunk);
          }
          const merged = new Uint8Array(total);
          let offset = 0;
          for (const c of chunks) { merged.set(c, offset); offset += c.byteLength; }
          text = typeof TextDecoder !== 'undefined' ? new TextDecoder().decode(merged) : '';
        } else if (typeof res.text === 'function') {
          text = await res.text();
          if (Protocol.utf8Length(text) > max) throw makeError('PLUGIN_NETWORK_ERROR', 'response exceeds 1 MiB', false);
        }
        const contentType = res.headers && typeof res.headers.get === 'function' ? (res.headers.get('content-type') || '') : '';
        return { status: Number(res.status) || 0, ok: !!res.ok, contentType: String(contentType), body: String(text) };
      } catch (error) {
        if (error && (error.code === 'PLUGIN_NETWORK_DENIED' || error.code === 'PLUGIN_NETWORK_ERROR' || error.code === 'PLUGIN_NETWORK_TIMEOUT')) throw error;
        if (timedOut || (error && error.name === 'AbortError')) throw makeError('PLUGIN_NETWORK_TIMEOUT', `network request timed out after ${timeoutMs}ms`, true);
        throw makeError('PLUGIN_NETWORK_ERROR', error && error.message || 'network request failed', true);
      } finally {
        clearTimeout(timer);
      }
    }

    async sendResize(width, height, dpr) {
      if (this.disposed || !this.ready) return;
      this._post(Protocol.makeEnvelope({ type: 'host.resize', surfaceId: this.surfaceId, nonce: this.nonce, payload: { width: Math.max(1, Math.min(16384, Math.trunc(width) || 1)), height: Math.max(1, Math.min(16384, Math.trunc(height) || 1)), dpr: dpr || 1 } }));
    }

    async sendVisibility(visible) {
      this._visible = !!visible;
      if (this.disposed || !this.ready) return;
      this._post(Protocol.makeEnvelope({ type: 'host.visibility', surfaceId: this.surfaceId, nonce: this.nonce, payload: { visible: !!visible } }));
    }

    /* ---------------- heartbeat / crash detection (M5) ---------------- */

    _markAlive() { this._alive = true; }

    _startHeartbeat() {
      if (this._heartbeatTimer || this.disposed) return;
      const interval = Math.max(200, Number(this.limits.heartbeatIntervalMs) || 2000);
      const maxMisses = Math.max(1, Number(this.limits.heartbeatMisses) || 3);
      this._misses = 0;
      this._alive = true;
      this._heartbeatTimer = setInterval(() => {
        if (this.disposed || this.crashed) return;
        // Hidden tabs throttle timers by design; hidden worlds are not crashed.
        if (!this._visible || (this.doc && this.doc.hidden)) { this._alive = true; return; }
        if (this._alive) {
          this._misses = 0;
          this._alive = false;
        } else {
          this._misses += 1;
          if (this._misses >= maxMisses) {
            this._handleHeartbeatCrash();
            return;
          }
        }
        try {
          this._post({
            v: 2, channel: 'isekai-wrp', type: 'runtime.ping',
            surfaceId: this.surfaceId, nonce: this.nonce, payload: {},
          });
        } catch (e) {
          this._handleHeartbeatCrash();
        }
      }, interval);
      if (this._heartbeatTimer && typeof this._heartbeatTimer.unref === 'function') this._heartbeatTimer.unref();
    }

    _stopHeartbeat() {
      if (this._heartbeatTimer) { clearInterval(this._heartbeatTimer); this._heartbeatTimer = null; }
    }

    _handleHeartbeatCrash() {
      if (this.disposed || this.crashed) return;
      this.crashed = true;
      this._stopHeartbeat();
      const error = makeError('RUNTIME_CRASHED', 'plugin world stopped responding to heartbeats', true);
      this._recordError(error.code, error.message, 'runtime.ping');
      // Wake every pending caller with the real cause instead of waiting for its
      // request timeout. The host page, iframe and last confirmed run stay intact so
      // the user can retry; nothing here deletes activeRun.
      for (const [, pending] of this._pending) {
        clearTimeout(pending.timer);
        pending.reject(makeError('RUNTIME_CRASHED', error.message, true));
      }
      this._pending.clear();
    }

    async dispose() {
      if (this.disposed) return;
      this.disposed = true;
      this.ready = false;
      this._stopHeartbeat();
      if (this._handshakeTimer) { clearTimeout(this._handshakeTimer); this._handshakeTimer = null; }
      const rejectAll = makeError('RUNTIME_DISPOSED', 'plugin world runtime was disposed', false);
      for (const [id, pending] of this._pending) {
        clearTimeout(pending.timer);
        pending.reject(rejectAll);
        this._pending.delete(id);
      }
      if (this._handshakeReject) {
        try { this._handshakeReject(rejectAll); } catch (e) { /* ignored by design */ }
      }
      if (this.win && typeof this.win.removeEventListener === 'function') this.win.removeEventListener('message', this._boundMessage);
      try {
        if (this.iframe && this.iframe.contentWindow) {
          this.iframe.contentWindow.postMessage(Protocol.makeEnvelope({
            type: 'runtime.dispose', surfaceId: this.surfaceId, nonce: this.nonce,
            payload: { reason: String(this.options.disposeReason || 'host-dispose').slice(0, 64) },
          }), '*');
        }
      } catch (e) { /* iframe may already be gone */ }
      const frame = this.iframe;
      this.iframe = null;
      const remove = () => { try { if (frame && frame.parentNode) frame.parentNode.removeChild(frame); } catch (e) { /* ignore */ } };
      const timer = setTimeout(remove, 30);
      if (timer && typeof timer.unref === 'function') timer.unref();
    }
  }

  const factory = Object.freeze({
    SandboxWorldRuntime,
    create: (options) => new SandboxWorldRuntime(options),
    buildSrcdoc,
    buildBootConfig,
    resolveSdkUrls,
    escapeScriptSource,
    cspFor,
    NET_LIMITS,
  });
  if (typeof window !== 'undefined') {
    window.IsekaiSandboxWorldRuntime = SandboxWorldRuntime;
    window.IsekaiSandboxWorldRuntimeFactory = factory;
  }
  if (typeof globalThis !== 'undefined') {
    globalThis.IsekaiSandboxWorldRuntime = SandboxWorldRuntime;
    globalThis.IsekaiSandboxWorldRuntimeFactory = factory;
  }
})();
