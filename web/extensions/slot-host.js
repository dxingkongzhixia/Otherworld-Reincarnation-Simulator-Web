/**
 * ADR-0125 M5: SlotHost — host-side UI slot surfaces for plugin contributions.
 *
 * One opaque-origin iframe (`sandbox="allow-scripts"` ONLY) per slot contribution of
 * an enabled+granted plugin. The host owns the anchor geometry and CSS; the package's
 * ui/*.html document is served verbatim as srcdoc with a CSP that allows same-origin
 * script/img plus the package's own inline widget script/style (no fetch/XHR/form-action/
 * frames). Inline code runs only in the opaque-origin iframe, never in the host world.
 *
 * WRP v2 slot surface (`slot:<pluginId>:<contributionId>`):
 *   host→slot  runtime.init (id, flow:"custom", uiMode:"custom") / runtime.dispose
 *              host.resize / host.visibility (notifications, no id)
 *   slot→host  runtime.ready (replyTo init) / run.update {height?} notifications,
 *              run.exit {reason:"home"} notification,
 *              host.storage.get/set / host.net.request / host.notify requests
 * Nothing here persists a run or records a life: slots are display widgets only.
 * Host duties mirror SandboxWorldRuntime: source/opaque-origin/nonce/surface checks,
 * schema validation (protocol.js), byte limit, token-bucket rate limit, handshake +
 * request timeouts, heartbeat liveness (2s interval, 3 misses = crashed), permission
 * gates (ui:slots required to mount; storage/network/write:ui for host services), and
 * failure downgrade to a placeholder without blocking the host page.
 *
 * Classic script + IIFE; window/document/fetch injectable for Node VM loopback tests.
 */
(() => {
  const Contract = (typeof window !== 'undefined' && window.IsekaiRuntimeContract) ||
    (typeof globalThis !== 'undefined' && globalThis.IsekaiRuntimeContract) || null;
  const Protocol = (typeof window !== 'undefined' && window.IsekaiWRPProtocol) ||
    (typeof globalThis !== 'undefined' && globalThis.IsekaiWRPProtocol) || null;
  const Extension = (typeof window !== 'undefined' && window.IsekaiExtensionContract) ||
    (typeof globalThis !== 'undefined' && globalThis.IsekaiExtensionContract) || null;
  if (!Contract || !Protocol) throw new Error('runtime-contract.js and protocol.js must load before slot-host.js');
  const SLOT_NAMES = (Extension && Array.isArray(Extension.slots)) ? Extension.slots : Object.freeze(['home.panel', 'world.afterList', 'play.sidebar', 'death.afterSummary']);

  const RAW_LIMITS = Contract.limits;
  const SLOT_MODES = ['inline', 'card', 'drawer'];
  const SLOT_HEIGHTS = Object.freeze({ inline: [80, 480], card: [120, 720], drawer: [160, 900] });
  const FORBIDDEN_HEADERS = Object.freeze(['cookie', 'host', 'origin', 'referer', 'content-length',
    'connection', 'proxy-authorization', 'proxy-authenticate', 'te', 'trailer', 'transfer-encoding', 'upgrade']);
  const NET_LIMITS = Object.freeze({ requestBodyMaxBytes: 262144, responseMaxBytes: 1048576, timeoutMs: 10000 });

  function cloneJson(value) { return JSON.parse(JSON.stringify(value)); }
  function isPlainObject(v) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
    const proto = Object.getPrototypeOf(v);
    return proto === null || Object.getPrototypeOf(proto) === null;
  }
  function makeError(code, message, retryable, details) {
    return Protocol.runtimeError(code, message, retryable, details);
  }
  function escapeHtmlAttr(text) {
    return String(text).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  function jsJson(value) {
    return JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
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
  function resolveBase(options) {
    const opts = options || {};
    if (opts.sdkBaseUrl) return String(opts.sdkBaseUrl);
    const doc = opts.document || (typeof document !== 'undefined' ? document : null);
    if (doc && doc.baseURI) return doc.baseURI;
    const win = opts.window || (typeof window !== 'undefined' ? window : null);
    if (win && win.location && win.location.href) return win.location.href;
    return '';
  }
  function cspFor(baseHref) {
    try {
      const u = new URL(baseHref);
      if (u.protocol === 'http:' || u.protocol === 'https:') {
        return "default-src 'none'; script-src " + u.origin + " 'unsafe-inline'; style-src " + u.origin + " 'unsafe-inline'; " +
          "img-src " + u.origin + " data: blob:; media-src " + u.origin + " data: blob:; font-src " + u.origin + " data:; " +
          "connect-src 'none'; form-action 'none'; base-uri 'none'; frame-src 'none'; object-src 'none'";
      }
      if (u.protocol === 'file:') {
        return "default-src 'none'; script-src file: 'unsafe-inline'; style-src file: 'unsafe-inline'; img-src file: data: blob:; " +
          "media-src file: data: blob:; font-src file: data:; connect-src 'none'; form-action 'none'; " +
          "base-uri 'none'; frame-src 'none'; object-src 'none'";
      }
    } catch (e) { /* no CSP when base is unknown */ }
    return '';
  }
  function slotStyle(mode) {
    const m = SLOT_MODES.indexOf(mode) >= 0 ? mode : 'card';
    return [
      'html,body{margin:0;padding:0;background:transparent;color-scheme:dark}',
      '.isekai-slot-root{box-sizing:border-box;width:100%;padding:10px 12px;font:13px/1.6 system-ui,"PingFang SC","Microsoft YaHei",sans-serif}',
      m === 'card' ? '.isekai-slot-root{border:1px solid rgba(227,184,115,.35);border-radius:10px;background:rgba(255,255,255,.04)}' : '',
      m === 'drawer' ? '.isekai-slot-root{border-top:1px solid rgba(227,184,115,.35);padding-top:12px}' : '',
    ].join('');
  }
  /** Build the srcdoc: package ui/*.html verbatim + host-owned CSP/style/wrapper/boot. */
  function buildSlotSrcdoc(options) {
    const htmlText = String(options.html == null ? '' : options.html);
    const base = options.baseUrl || '';
    const csp = options.csp === false ? '' : cspFor(base);
    // Host-owned parts run BEFORE any author script: the __ISEKAI_SLOT_BOOT__ marker and
    // the SDK slot bootstrap are injected into <head>. Author HTML bodies stay wrapped in
    // a host-provided root div; the host never rewrites/evaluates author JS itself.
    const boot = jsJson(options.bootInfo || {
      surfaceId: options.surfaceId, nonce: options.nonce, apiVersion: Contract.apiVersion,
      sdkVersion: options.sdkVersion || Contract.sdkVersion, mode: 'slot',
    });
    const inject = '<script>window.__ISEKAI_SLOT_BOOT__=' + boot + ';<\/script>' +
      (options.slotSdkUrl ? '<script src="' + escapeHtmlAttr(options.slotSdkUrl) + '"><\/script>' : '') +
      '<script>window.IsekaiWorldSDK && IsekaiWorldSDK.mountSlot && IsekaiWorldSDK.mountSlot();<\/script>' +
      (csp ? '<meta http-equiv="Content-Security-Policy" content="' + escapeHtmlAttr(csp) + '">' : '') +
      '<meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<style>' + slotStyle(options.mode) + '</style>';
    const bodyOpen = htmlText.search(/<body(\s[^>]*)?>/i);
    const hasBody = bodyOpen >= 0;
    let out = htmlText;
    if (hasBody) {
      const bc = out.indexOf('>', bodyOpen);
      const tail = out.slice(bc + 1);
      const closer = tail.search(/<\/body>/i);
      if (closer >= 0) out = out.slice(0, bc + 1) + '<div class="isekai-slot-root">' + tail.slice(0, closer) + '</div>' + tail.slice(closer);
      else out = out.slice(0, bc + 1) + '<div class="isekai-slot-root">' + tail + '</div></body>';
    } else {
      out = '<div class="isekai-slot-root">' + out + '</div>';
    }
    const headOpen = out.search(/<head(\s[^>]*)?>/i);
    if (headOpen >= 0) {
      const hc = out.indexOf('>', headOpen);
      return out.slice(0, hc + 1) + inject + out.slice(hc + 1);
    }
    const htmlOpen = out.search(/<html(\s[^>]*)?>/i);
    if (htmlOpen >= 0) {
      const xc = out.indexOf('>', htmlOpen) + 1;
      return out.slice(0, xc) + '<head>' + inject + '</head>' + out.slice(xc);
    }
    return '<!doctype html><html lang="zh-CN"><head>' + inject + '</head><body>' + out + '</body></html>';
  }

  class SlotSurface {
    constructor(contribution, options) {
      const c = contribution || {};
      const opts = options || {};
      this.options = opts;
      this.kind = 'slot';
      this.contribution = {
        id: String(c.id || ''),
        slot: String(c.slot || ''),
        entry: String(c.entry || ''),
        mode: SLOT_MODES.indexOf(c.mode) >= 0 ? c.mode : 'card',
        title: String(c.title || '').slice(0, 80),
      };
      this.pluginId = String(c.pluginId || '');
      this.pluginVersion = String(c.pluginVersion || '');
      this.manifest = isPlainObject(c.manifest) ? c.manifest : {};
      this.declaredPermissions = Array.isArray(this.manifest.permissions) ? this.manifest.permissions.slice() : [];
      const requested = Array.isArray(c.grantedPermissions) ? c.grantedPermissions.slice() : [];
      this.permissions = new Set(requested.filter((p) => p !== 'content:events' && this.declaredPermissions.indexOf(p) >= 0));
      this.hostServices = opts.hostServices || {};
      this.limits = Object.assign({}, RAW_LIMITS, opts.limits || {});
      this.win = opts.window || (typeof window !== 'undefined' ? window : null);
      this.doc = opts.document || (this.win && this.win.document) || (typeof document !== 'undefined' ? document : null);
      this.disposed = false;
      this.ready = false;
      this.failed = false;
      this.state = 'loading'; // loading | ready | degraded
      this.lastHeight = 0;
      this.errors = [];
      this._nextId = 0;
      this._pending = new Map();
      this._tokens = this.limits.rateBurst;
      this._lastRefill = Date.now();
      this._initSent = false;
      this._initId = null;
      this.surfaceId = 'slot:' + this.pluginId + ':' + this.contribution.id;
      this.nonce = randomNonce(32);
      this.baseUrl = opts.baseUrl || '';
      this.onStateChange = typeof opts.onStateChange === 'function' ? opts.onStateChange : null;
      this.pluginName = String(c.pluginName || c.pluginId || '');
      this.pluginTitle = String(c.pluginTitle || this.pluginName);
      this._handshake = new Promise((resolve, reject) => {
        this._handshakeResolve = resolve;
        this._handshakeReject = reject;
      });
      this._handshake.catch(() => {});
      this._boundMessage = (event) => this._onMessage(event);
      if (this.win && typeof this.win.addEventListener === 'function') {
        this.win.addEventListener('message', this._boundMessage);
      }
      this._createFrame(opts);
      this._handshakeTimer = setTimeout(() => {
        this._degrade(makeError('RUNTIME_HANDSHAKE_TIMEOUT',
          `槽位握手超时（${Math.round(this.limits.handshakeTimeoutMs / 1000)}s）：${this.pluginId}/${this.contribution.id}`, true));
      }, this.limits.handshakeTimeoutMs);
    }

    _setState(state, detail) {
      this.state = state;
      if (this.onStateChange) {
        try { this.onStateChange(state, this, detail || null); } catch (e) { /* observer must not break the slot */ }
      }
    }

    _createFrame(opts) {
      const frame = typeof opts.createFrame === 'function'
        ? opts.createFrame({ document: this.doc })
        : (this.doc && this.doc.createElement ? this.doc.createElement('iframe') : null);
      if (!frame) throw makeError('WORLD_UNAVAILABLE', 'slot host requires a document/iframe factory', false);
      this.iframe = frame;
      frame.setAttribute('sandbox', 'allow-scripts');
      frame.setAttribute('title', this.contribution.title + '（扩展槽位）');
      frame.setAttribute('data-isekai-slot', this.contribution.slot);
      frame.setAttribute('data-plugin-id', this.pluginId);
      frame.style.border = '0';
      frame.style.width = '100%';
      frame.style.display = 'block';
      frame.style.background = 'transparent';
      frame.style.height = (SLOT_HEIGHTS[this.contribution.mode][0]) + 'px';
      frame.addEventListener('load', () => this._onFrameLoad());
      const srcdoc = buildSlotSrcdoc({
        html: opts.html, mode: this.contribution.mode, baseUrl: this.baseUrl, csp: opts.csp,
        bootInfo: {
          surfaceId: this.surfaceId, worldId: this.contribution.id, nonce: this.nonce, mode: 'slot',
          apiVersion: Contract.apiVersion, sdkVersion: opts.sdkVersion || Contract.sdkVersion,
        },
        slotSdkUrl: opts.slotSdkUrl,
      });
      frame.srcdoc = srcdoc;
    }

    _onFrameLoad() {
      if (this.disposed || this._initSent) return;
      this._sendInit();
    }

    _sendInit() {
      if (this._initSent || this.disposed) return;
      const payload = {
        apiVersion: Contract.apiVersion,
        sdkVersion: Contract.sdkVersion,
        worldId: this.contribution.id,
        pluginId: this.pluginId,
        pluginVersion: this.pluginVersion,
        flow: 'custom',
        uiMode: 'custom',
        permissions: Contract.permissions ? Contract.permissions.filter((p) => this.permissions.has(p)) : Array.from(this.permissions),
        locale: 'zh-CN',
        themeTokens: {},
      };
      if (this.manifest.storage && Number.isInteger(this.manifest.storage.quotaBytes)) payload.storageQuotaBytes = this.manifest.storage.quotaBytes;
      if (this.permissions.has('network') && this.manifest.network && Array.isArray(this.manifest.network.domains)) {
        payload.network = {
          domains: this.manifest.network.domains.slice(0, 32),
          methods: (this.manifest.network.methods && this.manifest.network.methods.length ? this.manifest.network.methods : ['GET']).slice(0, 2),
        };
      }
      this._initId = 'h' + (++this._nextId);
      this._initSent = true;
      try {
        this._post(Protocol.makeEnvelope({ type: 'runtime.init', surfaceId: this.surfaceId, nonce: this.nonce, id: this._initId, payload }));
      } catch (error) {
        this._degrade(error);
      }
    }

    _post(msg) {
      const check = Protocol.validateOutbound(msg);
      if (!check.ok) throw makeError('RUNTIME_PROTOCOL_ERROR', 'host produced an invalid WRP message: ' + check.error.message, false);
      const target = this.iframe && this.iframe.contentWindow;
      if (!target || typeof target.postMessage !== 'function') throw makeError('RUNTIME_CRASHED', 'slot iframe is not available', true);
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

    _failHandshake(error) { this._degrade(error); }

    _degrade(error) {
      if (this.disposed || this.failed) return;
      this.failed = true;
      this.ready = false;
      if (this._handshakeTimer) { clearTimeout(this._handshakeTimer); this._handshakeTimer = null; }
      this._stopHeartbeat();
      this._recordError(error && error.code || 'RUNTIME_CRASHED', error && error.message || 'slot surface failed');
      const pendingError = makeError('RUNTIME_DISPOSED', 'slot surface degraded', false);
      for (const [, pending] of this._pending) { clearTimeout(pending.timer); pending.reject(pendingError); }
      this._pending.clear();
      this._setState('degraded', error || null);
      if (this._handshakeReject) {
        try { this._handshakeReject(error || makeError('RUNTIME_CRASHED', 'slot surface failed', true)); } catch (e) { /* ignored by design */ }
      }
    }

    _recordError(code, message, type) {
      const normalized = {
        code: Contract.errorCodes.indexOf(code) >= 0 ? code : 'RUNTIME_PROTOCOL_ERROR',
        message: String(message || code).slice(0, 1000),
      };
      if (type) normalized.type = type;
      this.errors.push(normalized);
      if (this.errors.length > 50) this.errors.shift();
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
      if (this.disposed || this.failed) return;
      if (!event || !this.iframe || event.source !== this.iframe.contentWindow) return;
      if (event.origin !== 'null') {
        this._recordError('RUNTIME_PROTOCOL_ERROR', 'slot message from a non-opaque origin was rejected');
        return;
      }
      const data = event.data;
      if (!data || typeof data !== 'object' || Array.isArray(data)) return;
      const bytes = Protocol.byteLengthOfJson(data);
      if (!Number.isFinite(bytes) || bytes > this.limits.messageMaxBytes) {
        this._recordError('RUNTIME_MESSAGE_TOO_LARGE', `slot message ${Number.isFinite(bytes) ? bytes : '??'} bytes exceeds limit`, data.type);
        return;
      }
      if (!this._allowRate()) {
        this._recordError('RUNTIME_RATE_LIMITED', 'slot surface exceeded the WRP message rate limit', data.type);
        return;
      }
      if (data.v !== 2 || data.channel !== 'isekai-wrp' || data.nonce !== this.nonce || data.surfaceId !== this.surfaceId) {
        this._recordError('RUNTIME_PROTOCOL_ERROR', 'slot WRP message failed channel/version/nonce/surface checks', data.type);
        return;
      }
      const valid = Protocol.validateInbound(data);
      if (!valid.ok) {
        this._recordError(valid.error.code, valid.error.message, data.type);
        return;
      }
      this._markAlive();
      try {
        const out = this._route(data);
        if (out && typeof out.catch === 'function') out.catch((error) => this._recordError(error && error.code || 'RUNTIME_PROTOCOL_ERROR', error && error.message || 'slot handler failed', data.type));
      } catch (error) {
        this._recordError(error && error.code || 'RUNTIME_PROTOCOL_ERROR', error && error.message || 'slot handler failed', data.type);
      }
    }

    _route(data) {
      const t = data.type;
      if (t === 'runtime.ready') {
        if (this.ready) { this._recordError('RUNTIME_PROTOCOL_ERROR', 'duplicate runtime.ready'); return; }
        if (!data.replyTo || data.replyTo !== this._initId) { this._degrade(makeError('RUNTIME_PROTOCOL_ERROR', 'slot runtime.ready does not reply to runtime.init', false)); return; }
        if (data.payload.worldId !== this.contribution.id) { this._degrade(makeError('RUNTIME_PROTOCOL_ERROR', 'slot runtime.ready worldId mismatch', false)); return; }
        this.ready = true;
        this._readyInfo = cloneJson(data.payload);
        if (this._handshakeTimer) { clearTimeout(this._handshakeTimer); this._handshakeTimer = null; }
        if (this._handshakeResolve) this._handshakeResolve(cloneJson(data.payload));
        this._setState('ready');
        this._startHeartbeat();
        return;
      }
      if (t === 'runtime.result') {
        const pending = this._pending.get(data.replyTo);
        if (!pending) { this._recordError('RUNTIME_PROTOCOL_ERROR', 'unexpected slot runtime.result replyTo=' + data.replyTo); return; }
        this._pending.delete(data.replyTo);
        clearTimeout(pending.timer);
        if (!data.payload.ok) {
          const err = data.payload.error;
          pending.reject(makeError(err.code, err.message, err.retryable, err.details));
          return;
        }
        pending.resolve(isPlainObject(data.payload.result) ? cloneJson(data.payload.result) : data.payload.result);
        return;
      }
      if (t === 'slot.metrics') {
        const p = data.payload;
        const height = Number(p.height);
        if (Number.isFinite(height) && height >= 1 && height <= 4096) {
          const bounds = SLOT_HEIGHTS[this.contribution.mode];
          this.lastHeight = Math.trunc(Math.max(bounds[0], Math.min(bounds[1], height)));
          if (this.iframe && this.iframe.style) this.iframe.style.height = this.lastHeight + 'px';
        }
        return;
      }
      if (t === 'run.exit') {
        // A slot widget may ask to be dismissed; degrade it like any other failure.
        this._degrade(makeError('RUNTIME_DISPOSED', 'slot widget requested exit: ' + String((data.payload && data.payload.message) || data.payload.reason || ''), false));
        return;
      }
      if (t === 'runtime.pong') {
        // Liveness reply for host heartbeat pings (host-only message kind on the slot
        // surface, same envelope checks as every other inbound message).
        this._markAlive();
        return;
      }
      if (t === 'host.storage.get' || t === 'host.storage.set' || t === 'host.net.request' || t === 'host.notify') {
        return this._handleHostRequest(data);
      }
      this._recordError('RUNTIME_PROTOCOL_ERROR', 'slot sent a disallowed message type: ' + t, t);
      return;
    }

    async _handleHostRequest(msg) {
      try {
        const result = await this._dispatchHost(msg);
        this._reply(msg.id, true, result);
      } catch (error) {
        const code = error && Contract.errorCodes.indexOf(error.code) >= 0 ? error.code : 'RUNTIME_PROTOCOL_ERROR';
        this._recordError(code, error && error.message || 'slot host request failed', msg.type);
        this._reply(msg.id, false, makeError(code, error && error.message || 'slot host request failed', !!(error && error.retryable)));
      }
    }

    _requireDeclaration(permission) {
      if (this.declaredPermissions.indexOf(permission) < 0) {
        throw makeError('PLUGIN_PERMISSION_DENIED', `plugin did not declare permission ${permission}`, false);
      }
      if (!this.permissions.has(permission)) {
        throw makeError('PLUGIN_PERMISSION_DENIED', `permission ${permission} has not been granted`, false);
      }
    }

    _storageService() {
      const s = this.hostServices;
      if (s && s.storage && typeof s.storage.get === 'function' && typeof s.storage.set === 'function') return s.storage;
      return null;
    }

    async _dispatchHost(msg) {
      const t = msg.type, p = msg.payload, svc = this.hostServices || {};
      if (t === 'host.storage.get' || t === 'host.storage.set') {
        this._requireDeclaration('storage');
        const storage = this._storageService();
        if (!storage) throw makeError('CAPABILITY_NOT_GRANTED', 'host storage is unavailable', false);
        try {
          if (t === 'host.storage.get') {
            const value = await storage.get(p.key, this.pluginId);
            return { value: value === undefined ? null : value };
          }
          await storage.set(p.key, p.value, this.pluginId);
          return { saved: true };
        } catch (error) {
          if (error && Contract.errorCodes.indexOf(error.code) >= 0) throw error;
          throw makeError('PLUGIN_STORAGE_ERROR', error && error.message || 'plugin storage error', true);
        }
      }
      if (t === 'host.net.request') {
        this._requireDeclaration('network');
        return netRequest(this.manifest, p, this._fetchImpl(), this._abortCtor());
      }
      if (t === 'host.notify') {
        this._requireDeclaration('write:ui');
        if (typeof svc.notify === 'function') await svc.notify(String(p.text));
        return { shown: true };
      }
      throw makeError('UNKNOWN_METHOD', 'unknown slot host method: ' + t, false);
    }

    _fetchImpl() {
      return this.options.fetchImpl || (this.win && this.win.fetch) || (typeof fetch !== 'undefined' ? fetch : null);
    }
    _abortCtor() {
      return this.options.AbortController || (typeof AbortController !== 'undefined' ? AbortController : null);
    }

    /* ---------------- heartbeat / liveness (M5 hardening) ---------------- */

    _startHeartbeat() {
      if (this._heartbeatTimer || this.disposed || this.failed) return;
      const interval = Math.max(200, Number(this.limits.heartbeatIntervalMs) || 2000);
      const maxMisses = Math.max(1, Number(this.limits.heartbeatMisses) || 3);
      this._misses = 0;
      this._alive = true;
      this._heartbeatTimer = setInterval(() => {
        if (this.disposed || this.failed) return;
        // Background tabs throttle timers; do not turn that into a false crash.
        if (this.doc && this.doc.hidden) { this._alive = true; return; }
        if (this._alive) { this._misses = 0; this._alive = false; } else {
          this._misses += 1;
          if (this._misses >= maxMisses) {
            this._degrade(makeError('RUNTIME_CRASHED', 'slot widget stopped responding to heartbeats', true));
            return;
          }
        }
        try {
          this.iframe.contentWindow.postMessage({
            v: 2, channel: 'isekai-wrp', type: 'runtime.ping', surfaceId: this.surfaceId, nonce: this.nonce, payload: {},
          }, '*');
        } catch (e) {
          this._degrade(makeError('RUNTIME_CRASHED', 'slot iframe is gone', true));
        }
      }, interval);
      if (this._heartbeatTimer && typeof this._heartbeatTimer.unref === 'function') this._heartbeatTimer.unref();
    }

    _stopHeartbeat() {
      if (this._heartbeatTimer) { clearInterval(this._heartbeatTimer); this._heartbeatTimer = null; }
    }

    _markAlive() { this._alive = true; }

    /** Handle a runtime.pong arriving on the window listener (called by SlotHost routing). */
    handlePong() { this._markAlive(); }

    sendVisibility(visible) {
      if (this.disposed || this.failed || !this.ready) return;
      try {
        this._post(Protocol.makeEnvelope({ type: 'host.visibility', surfaceId: this.surfaceId, nonce: this.nonce, payload: { visible: !!visible } }));
      } catch (e) { /* frame gone; heartbeat/degrade will notice */ }
    }

    async dispose() {
      if (this.disposed) return;
      this.disposed = true;
      this.ready = false;
      if (this._handshakeTimer) { clearTimeout(this._handshakeTimer); this._handshakeTimer = null; }
      this._stopHeartbeat();
      const rejectAll = makeError('RUNTIME_DISPOSED', 'slot surface was disposed', false);
      for (const [, pending] of this._pending) { clearTimeout(pending.timer); pending.reject(rejectAll); }
      this._pending.clear();
      try { this._handshakeReject && this._handshakeReject(rejectAll); } catch (e) { /* ignored by design */ }
      if (this.win && typeof this.win.removeEventListener === 'function') this.win.removeEventListener('message', this._boundMessage);
      try {
        if (this.iframe && this.iframe.contentWindow) {
          this.iframe.contentWindow.postMessage(Protocol.makeEnvelope({
            type: 'runtime.dispose', surfaceId: this.surfaceId, nonce: this.nonce, payload: { reason: 'host-dispose' },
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

  /* ---------------- shared network proxy (same policy as world runtime) ---------------- */

  async function netRequest(manifest, p, fetchImpl, AbortCtor) {
    const net = manifest && manifest.network;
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
    if (typeof fetchImpl !== 'function') throw makeError('PLUGIN_NETWORK_ERROR', 'fetch is unavailable', false);
    const controller = AbortCtor ? new AbortCtor() : null;
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; try { if (controller) controller.abort(); } catch (e) { /* ignore */ } }, timeoutMs);
    try {
      const init = { method: p.method, headers, credentials: 'omit', redirect: 'error', cache: 'no-store' };
      if (controller) init.signal = controller.signal;
      if (p.method === 'POST') init.body = p.body === undefined ? '' : p.body;
      const res = await fetchImpl(url.href, init);
      // M5 per-hop note: fetch is pinned to redirect:'error', so every hop the browser
      // would follow is refused instead of silently re-checked; a 3xx therefore fails
      // closed here and at the world runtime. Declared origins are the allowlist.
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

  /* ---------------- SlotHost registry ---------------- */

  const PLACEHOLDER_TEXT = {
    loading: '扩展小部件加载中…',
    degraded: '扩展小部件暂时不可用',
  };

  /** Pure helper (Node-testable): resolve the four host anchors from a document. */
  function findAnchors(doc) {
    const out = {};
    if (!doc || typeof doc.querySelectorAll !== 'function') return out;
    for (const slot of SLOT_NAMES) {
      const el = doc.querySelector('[data-isekai-slot="' + slot + '"]');
      if (el) out[slot] = el;
    }
    return out;
  }

  function create(options) {
    const opts = options || {};
    const getDirectory = typeof opts.directory === 'function' ? opts.directory : () => opts.directory;
    const library = opts.library || null;
    const hostServices = opts.hostServices || {};
    const win = opts.window || (typeof window !== 'undefined' ? window : null);
    const doc = opts.document || (win && win.document) || (typeof document !== 'undefined' ? document : null);
    const anchors = new Map(); // slot key -> { anchor, mounted:Set<SlotSurface> }
    const external = opts.anchors && typeof opts.anchors === 'object' && !Array.isArray(opts.anchors) ? opts.anchors : null;
    const surfaces = new Set();
    let disposed = false;
    let refreshSeq = 0;
    let mountedSignature = null;

    function findAnchor(slot) {
      return (external && external[slot]) ||
        (doc && doc.querySelector ? doc.querySelector('[data-isekai-slot="' + slot + '"]') : null);
    }

    /** Re-resolve anchors after a Preact screen rerender replaced the anchor nodes. */
    function syncAnchors() {
      let changed = false;
      for (const slot of SLOT_NAMES) {
        const anchor = findAnchor(slot);
        const current = anchors.get(slot);
        if (!anchor) {
          if (current && current.anchor) { current.anchor = null; changed = true; }
          continue;
        }
        if (!current || current.anchor !== anchor) {
          anchors.set(slot, { anchor, mounted: [] });
          changed = true;
        }
      }
      return changed;
    }

    function holderFor(slot) {
      const anchor = findAnchor(slot);
      if (!anchor) return null;
      const current = anchors.get(slot);
      if (!current || current.anchor !== anchor) anchors.set(slot, { anchor, mounted: [] });
      return anchors.get(slot);
    }

    async function disposeMounted() {
      for (const s of Array.from(surfaces)) {
        try { await s.dispose(); } catch (e) { /* ignore */ }
        surfaces.delete(s);
      }
      for (const [, entry] of anchors) {
        while (entry.anchor && entry.anchor.firstChild) entry.anchor.removeChild(entry.anchor.firstChild);
        entry.mounted = [];
      }
    }

    function signatureOf(items) {
      return items.map((c) => [
        c.pluginId, c.pluginVersion, c.id, c.slot, c.entry, c.mode, c.title, c.unavailable || '',
        (c.grantedPermissions || []).slice().sort().join(','),
      ].join('\u0001')).join('\u0002');
    }

    function placeholderNode(surface, text) {
      const node = doc.createElement('div');
      node.className = 'isekai-slot-placeholder';
      node.setAttribute('role', 'status');
      node.textContent = text;
      return node;
    }

    function mountContribution(c, htmlText, baseUrl, slotSdkUrl) {
      const surface = new SlotSurface(c, {
        html: htmlText, baseUrl, slotSdkUrl, document: doc, window: win,
        hostServices: scopedHostServices(hostServices, c), limits: opts.limits, csp: opts.csp,
        onStateChange: (state) => {
          const entry = anchors.get(c.slot);
          if (!entry) return;
          if (state === 'degraded') {
            try {
              if (surface.iframe && surface.iframe.parentNode) surface.iframe.parentNode.removeChild(surface.iframe);
            } catch (e) { /* ignore */ }
            const idx = entry.mounted.indexOf(surface);
            if (idx >= 0) {
              const ph = entry.anchor.children[idx];
              if (ph && ph !== surface.lastNode) entry.anchor.insertBefore(placeholderNode(surface, PLACEHOLDER_TEXT.degraded), ph);
            }
          }
        },
      });
      surfaces.add(surface);
      const entry = anchors.get(c.slot);
      if (entry) {
        entry.mounted.push(surface);
        entry.anchor.appendChild(surface.iframe);
      }
      return surface;
    }

    /**
     * Mount all slot contributions of enabled plugins into the four host anchors.
     * Idempotent-ish: clears previously mounted surfaces first. Failures degrade
     * one slot only; they never block or throw into the host page.
     */
    async function refresh() {
      if (disposed) return [];
      const seq = ++refreshSeq;
      const anchorChanged = syncAnchors();
      const directory = getDirectory();
      if (!library || !directory || typeof directory.list !== 'function') return [];
      let contributions;
      try {
        contributions = await listSlotContributions(library, directory);
      } catch (e) {
        if (typeof console !== 'undefined' && console.warn) console.warn('[slot-host] contribution scan failed:', e && (e.code || e.message));
        return [];
      }
      if (seq !== refreshSeq || disposed) return [];
      const signature = signatureOf(contributions);
      if (!anchorChanged && signature === mountedSignature) {
        // Storage writes also refresh the directory. The contribution set did not
        // change, so keep the live widgets instead of reloading every iframe.
        refreshVisibility();
        return Array.from(surfaces);
      }
      await disposeMounted();
      mountedSignature = signature;
      const created = [];
      for (const c of contributions) {
        if (seq !== refreshSeq || disposed) break;
        if (!holderFor(c.slot)) continue; // unknown/absent anchor: skip, never throw
        if (c.unavailable) {
          const entrySkip = anchors.get(c.slot);
          if (entrySkip && entrySkip.anchor) entrySkip.anchor.appendChild(placeholderNode(null, PLACEHOLDER_TEXT.degraded + '（' + c.unavailable + '）'));
          continue;
        }
        try {
          const file = await library.getFile(c.pluginId, c.entry, c.pluginVersion);
          if (!file || !file.data) throw makeError('PLUGIN_PACKAGE_ENTRY_MISSING', 'slot entry missing: ' + c.entry, false);
          const htmlText = typeof TextDecoder !== 'undefined'
            ? new TextDecoder('utf-8', { fatal: false }).decode(file.data)
            : String.fromCharCode.apply(null, Array.from(file.data));
          const baseUrl = opts.getBaseUrl ? String(opts.getBaseUrl() || '') :
            ((typeof document !== 'undefined' && document.baseURI) || '');
          let slotSdkUrl = '';
          try { if (baseUrl) slotSdkUrl = new URL('extensions/sdk/isekai-world-sdk.js', baseUrl).href; } catch (e) { slotSdkUrl = ''; }
          created.push(mountContribution(Object.assign({}, c), htmlText, baseUrl, slotSdkUrl));
        } catch (e) {
          // Degrade this slot only: placeholder, no blocking.
          const entry = anchors.get(c.slot);
          if (entry && entry.anchor) entry.anchor.appendChild(placeholderNode(null, PLACEHOLDER_TEXT.degraded + '（' + (e && e.code ? e.code : 'error') + '）'));
        }
      }
      return created;
    }

    function visibleTick() {
      const hidden = !!(typeof document !== 'undefined' && document.hidden);
      for (const s of surfaces) s.sendVisibility(!hidden);
    }

    /** Screen-scoped visibility: anchors inside inactive .screen are hidden from widgets. */
    function activeScreenId() {
      if (!doc || typeof doc.querySelector !== 'function') return '';
      const active = doc.querySelector('.screen.active');
      return (active && active.id) || '';
    }

    function isVisibleFor(surface) {
      const entry = anchors.get(surface.contribution.slot);
      if (!entry || !entry.anchor || !entry.anchor.closest) return true;
      const screen = entry.anchor.closest('.screen');
      if (screen && typeof screen.classList !== 'undefined' && !screen.classList.contains('active')) return false;
      return !(typeof document !== 'undefined' && document.hidden);
    }

    function refreshVisibility() {
      for (const s of surfaces) s.sendVisibility(isVisibleFor(s));
    }

    function dispose() {
      disposed = true;
      for (const s of Array.from(surfaces)) {
        try { s.dispose(); } catch (e) { /* ignore */ }
      }
      surfaces.clear();
      for (const [, entry] of anchors) {
        while (entry.anchor && entry.anchor.firstChild) entry.anchor.removeChild(entry.anchor.firstChild);
        entry.mounted = [];
      }
    }

    return {
      kind: 'SlotHost',
      refresh,
      dispose,
      visibleTick,
      refreshVisibility,
      activeScreenId,
      surfaces: () => Array.from(surfaces),
      anchors,
      resolveAnchor: findAnchor,
    };
  }

  /** Per-contribution service scope: storage keys stay inside the owning plugin. */
  function scopedHostServices(base, c) {
    const out = Object.assign({}, base || {});
    if (base && base.storage) {
      out.storage = {
        get: (key) => base.storage.get(key, c.pluginId),
        set: (key, value) => base.storage.set(key, value, c.pluginId),
      };
    }
    return out;
  }

  /**
   * Pure helper (Node-testable): enabled+granted plugin slot contributions with
   * canonical ids. A contribution needs ui:slots granted AND its plugin enabled.
   */
  async function listSlotContributions(library, directory) {
    const out = [];
    if (!library || typeof library.listPlugins !== 'function') return out;
    const plugins = await library.listPlugins();
    for (const plugin of plugins) {
      if (!plugin.enabled || !plugin.activeVersion) continue;
      const pkg = await library.getPackage(plugin.pluginId, plugin.activeVersion);
      if (!pkg) continue;
      const manifest = pkg.descriptor.manifest || {};
      const ui = Array.isArray(manifest.ui) ? manifest.ui : [];
      if (!ui.length) continue;
      const granted = Array.isArray(plugin.grantedPermissions) ? plugin.grantedPermissions : [];
      if (granted.indexOf('ui:slots') < 0 || (manifest.permissions || []).indexOf('ui:slots') < 0) continue;
      // Upgrade/rollback gate (ADR-0125 M5): contributions may pin a newer SDK than the
      // host ships. The slot degrades with a reason instead of mounting incompatible UI.
      let sdkBlocked = '';
      try {
        const C = Extension;
        const sdkVersion = (C && C.defaultSdkVersion) || '2.0.0';
        for (const item of ui) {
          if (item.minSdkVersion && C && typeof C.compareSemver === 'function' && C.compareSemver(item.minSdkVersion, sdkVersion) > 0) {
            sdkBlocked = `需要 SDK ≥ ${item.minSdkVersion}`;
            break;
          }
        }
      } catch (e) { sdkBlocked = '版本声明无效'; }
      // Only show contributions for worlds the directory considers available (enabled
      // plugin ⇒ all its declarations qualify; keep it simple and deterministic).
      const seen = new Set();
      for (const item of ui) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        out.push({
          pluginId: plugin.pluginId,
          pluginVersion: pkg.version || plugin.activeVersion,
          manifest,
          grantedPermissions: granted,
          pluginName: plugin.name || manifest.name || plugin.pluginId,
          id: item.id,
          slot: item.slot,
          entry: item.entry,
          mode: item.mode,
          title: item.title,
          unavailable: sdkBlocked || '',
        });
      }
    }
    out.sort((a, b) => String(a.pluginId).localeCompare(String(b.pluginId)) || String(a.id).localeCompare(String(b.id)));
    return out;
  }

  const api = Object.freeze({
    version: 1,
    SlotSurface,
    create,
    listSlotContributions,
    buildSlotSrcdoc,
    netRequest,
    findAnchors,
    SLOT_MODES,
    SLOT_HEIGHTS,
    PLACEHOLDER_TEXT,
  });
  if (typeof window !== 'undefined') window.IsekaiSlotHost = api;
  if (typeof globalThis !== 'undefined') globalThis.IsekaiSlotHost = api;
})();
