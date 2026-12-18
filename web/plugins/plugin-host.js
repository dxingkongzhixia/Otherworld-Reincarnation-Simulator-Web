/**
 * P8 plugin host: manifest validation + sandbox iframe + postMessage capability
 * API. Classic script + IIFE; wired into the page by plugin-entry.js (via
 * plugin-manager.js), together with plugin-source-store.js and plugin-manager.js.
 * The AI facade (web/ai/) is deliberately not exposed here.
 */
(() => {
  const CHANNEL = 'isekai-plugin';
  const VERSION = 1;
  const PERMISSIONS = ['read:session', 'read:history', 'write:ui', 'storage', 'network', 'content:events'];
  const MANIFEST_KEYS = ['id', 'name', 'version', 'apiVersion', 'entry', 'permissions', 'network', 'storage'];
  const MAX_QUOTA = 10 * 1024 * 1024;

  function err(code, message, details) {
    const e = new Error(message || code);
    e.code = code;
    if (details) e.details = details;
    return e;
  }

  function storageToPlain(map) {
    const out = Object.create(null);
    for (const [key, value] of map) out[key] = value;
    return out;
  }

  function seedStorage(initial) {
    const map = new Map();
    let bytes = 0;
    if (!initial || typeof initial !== 'object' || Array.isArray(initial)) return { map, bytes };
    for (const key of Object.keys(initial)) {
      let encoded;
      try { encoded = JSON.stringify(initial[key] === undefined ? null : initial[key]); } catch (e) { continue; }
      if (encoded === undefined) encoded = 'null';
      let value;
      try { value = JSON.parse(encoded); } catch (e) { continue; }
      map.set(String(key), value);
      bytes += encoded.length;
    }
    return { map, bytes };
  }

  function isHttpsOrigin(value) {
    try {
      const u = new URL(value);
      if (u.protocol !== 'https:') return false;
      if (u.origin !== value) return false;
      if (u.username || u.password) return false;
      if (u.pathname !== '/' || u.search || u.hash) return false;
      if (value.includes('*')) return false;
      if (/^\d{1,3}(\.\d{1,3}){3}$/.test(u.hostname) || u.hostname.includes(':')) return false;
      return true;
    } catch (e) {
      return false;
    }
  }

  function validateManifest(input) {
    const errors = [];
    const m = input || {};
    if (typeof m !== 'object' || Array.isArray(m)) {
      return { ok: false, errors: [{ path: '/', message: 'manifest must be an object' }], manifest: m };
    }
    for (const key of Object.keys(m)) {
      if (!MANIFEST_KEYS.includes(key)) errors.push({ path: '/' + key, message: 'unknown field' });
    }
    for (const key of ['id', 'name', 'version', 'apiVersion', 'entry', 'permissions']) {
      if (m[key] === undefined || m[key] === null || m[key] === '') errors.push({ path: '/' + key, message: 'required' });
    }
    if (m.id !== undefined && (typeof m.id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{1,127}$/.test(m.id))) {
      errors.push({ path: '/id', message: 'invalid id' });
    }
    if (m.name !== undefined && (typeof m.name !== 'string' || !m.name.trim() || m.name.length > 128)) {
      errors.push({ path: '/name', message: 'must be 1..128 chars' });
    }
    if (m.version !== undefined && (typeof m.version !== 'string' || !/^[0-9]+\.[0-9]+\.[0-9]+([+-][A-Za-z0-9.-]+)?$/.test(m.version))) {
      errors.push({ path: '/version', message: 'invalid semver' });
    }
    if (m.apiVersion !== undefined && m.apiVersion !== 1) errors.push({ path: '/apiVersion', message: 'must be 1' });
    if (m.entry !== undefined && (typeof m.entry !== 'string' || m.entry.length > 256 || !/^[A-Za-z0-9][A-Za-z0-9._-]*\.js$/.test(m.entry))) {
      errors.push({ path: '/entry', message: 'entry must be a root basename .js' });
    }
    const perms = Array.isArray(m.permissions) ? m.permissions : [];
    if (m.permissions !== undefined && !Array.isArray(m.permissions)) errors.push({ path: '/permissions', message: 'must be array' });
    if (new Set(perms).size !== perms.length) errors.push({ path: '/permissions', message: 'duplicate permission' });
    for (const p of perms) {
      if (!PERMISSIONS.includes(p)) errors.push({ path: '/permissions', message: 'unknown permission: ' + p });
    }
    const hasNetwork = perms.includes('network');
    const hasStorage = perms.includes('storage');
    if (hasNetwork && !m.network) errors.push({ path: '/network', message: 'network permission requires network object' });
    if (m.network && !hasNetwork) errors.push({ path: '/network', message: 'network object requires network permission' });
    if (m.network) {
      if (typeof m.network !== 'object' || Array.isArray(m.network)) {
        errors.push({ path: '/network', message: 'must be object' });
      } else {
        for (const key of Object.keys(m.network)) {
          if (key !== 'domains' && key !== 'methods') errors.push({ path: '/network/' + key, message: 'unknown field' });
        }
        const domains = Array.isArray(m.network.domains) ? m.network.domains : [];
        if (!domains.length) errors.push({ path: '/network/domains', message: 'domains required' });
        if (domains.length > 32) errors.push({ path: '/network/domains', message: 'at most 32 domains' });
        if (new Set(domains.map((d) => String(d))).size !== domains.length) {
          errors.push({ path: '/network/domains', message: 'duplicate domain' });
        }
        for (const d of domains) {
          if (!isHttpsOrigin(String(d))) errors.push({ path: '/network/domains', message: 'not an exact HTTPS origin: ' + d });
        }
        if (m.network.methods !== undefined) {
          if (!Array.isArray(m.network.methods) || !m.network.methods.length) {
            errors.push({ path: '/network/methods', message: 'methods must be non-empty' });
          } else {
            if (m.network.methods.length > 2) errors.push({ path: '/network/methods', message: 'at most 2 methods' });
            if (new Set(m.network.methods).size !== m.network.methods.length) {
              errors.push({ path: '/network/methods', message: 'duplicate method' });
            }
            for (const method of m.network.methods) {
              if (method !== 'GET' && method !== 'POST') errors.push({ path: '/network/methods', message: 'only GET/POST' });
            }
          }
        }
      }
    }
    if (hasStorage && !m.storage) errors.push({ path: '/storage', message: 'storage permission requires storage object' });
    if (m.storage && !hasStorage) errors.push({ path: '/storage', message: 'storage object requires storage permission' });
    if (m.storage) {
      if (typeof m.storage !== 'object' || Array.isArray(m.storage)) {
        errors.push({ path: '/storage', message: 'must be object' });
      } else {
        for (const key of Object.keys(m.storage)) {
          if (key !== 'quotaBytes') errors.push({ path: '/storage/' + key, message: 'unknown field' });
        }
        const quota = Number(m.storage.quotaBytes);
        if (!Number.isFinite(quota) || quota < 0 || quota > MAX_QUOTA || Math.floor(quota) !== quota) {
          errors.push({ path: '/storage/quotaBytes', message: 'quota 0..10 MiB' });
        }
      }
    }
    return { ok: errors.length === 0, errors, manifest: m };
  }

  function bootstrapSource() {
    return `
(function(){
  const CHANNEL='isekai-plugin', V=1;
  let nonce=null, seq=0, readyQueue=[];
  const pending=new Map();
  function post(msg){ parent.postMessage(msg,'*'); }
  function send(method,payload){
    const id='m_'+(++seq)+'_'+Math.random().toString(36).slice(2,8);
    const msg={v:V,channel:CHANNEL,type:'request',id:id,method:method,payload:payload||{}};
    if(nonce){ msg.nonce=nonce; post(msg); } else readyQueue.push(msg);
    return new Promise(function(resolve,reject){ pending.set(id,{resolve:resolve,reject:reject}); });
  }
  window.isekaiPlugin={
    request:send,
    onEvent:null,
    get nonce(){ return nonce; }
  };
  window.addEventListener('message',function(event){
    const d=event.data;
    if(!d||d.channel!==CHANNEL) return;
    if(d.type==='host.hello'){
      nonce=d.nonce;
      parent.postMessage({v:V,channel:CHANNEL,type:'event',method:'plugin.ready',nonce:nonce,pluginId:d.pluginId,payload:{}},'*');
      const q=readyQueue; readyQueue=[];
      q.forEach(function(msg){ msg.nonce=nonce; post(msg); });
      return;
    }
    if(d.type==='response'){
      const p=pending.get(d.id);
      if(!p) return;
      pending.delete(d.id);
      if(d.ok) p.resolve(d.result); else p.reject(d.error);
      return;
    }
    if(d.type==='event' && window.isekaiPlugin.onEvent) window.isekaiPlugin.onEvent(d);
  });
})();
`;
  }

  function PluginHost(options) {
    const opts = options || {};
    this.manifestResult = validateManifest(opts.manifest);
    this.manifest = this.manifestResult.manifest;
    this.code = opts.code || '';
    this.container = opts.container || null;
    this.context = opts.context || {};
    this.getSession = opts.getSession || (() => null);
    this.listHistory = opts.listHistory || (() => []);
    this.fetchImpl = opts.fetchImpl || (typeof fetch !== 'undefined' ? fetch : null);
    const seededStorage = seedStorage(opts.initialStorage);
    this.storage = seededStorage.map;
    this.storageBytes = seededStorage.bytes;
    this.onEventPackChange = typeof opts.onEventPackChange === 'function' ? opts.onEventPackChange : null;
    this.onStorageChange = typeof opts.onStorageChange === 'function' ? opts.onStorageChange : null;
    this.onEvent = opts.onEvent || null;
    this.iframe = null;
    this.nonce = null;
    this.ready = false;
    this._readyResolve = null;
    this._readyReject = null;
    this._readyPromise = null;
    this._listener = null;
    this._timeout = null;
    this._eventPackActive = false;
  }

  /**
   * E3 mechanics scripts can define mechanics.attrs (custom attribute keys).
   * Before validating an EventPack for a world, give the whitelisted loader a
   * chance to register that world's mechanics so attribute keys match what
   * World will actually resolve. Failure is ignored: EventPack validation then
   * falls back to payload.attributes / legacy eight keys.
   */
  async function ensureWorldMechanics(worldId) {
    const loader = window.IsekaiMechanicsLoader;
    const content = window.IsekaiContent;
    if (!loader || typeof loader.ensureForPayload !== 'function' ||
        !content || typeof content.rawPayload !== 'function') return;
    const basePayload = content.rawPayload(worldId);
    if (!basePayload) return;
    try { await loader.ensureForPayload(basePayload); } catch (e) { /* fall back */ }
  }

  PluginHost.prototype.start = async function start() {
    if (!this.manifestResult.ok) throw err('VALIDATION_FAILED', 'invalid plugin manifest', { errors: this.manifestResult.errors });
    if (this.iframe) return this;
    this.nonce = 'nonce_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
    this._readyPromise = new Promise((resolve, reject) => {
      this._readyResolve = resolve;
      this._readyReject = reject;
    });
    const iframe = document.createElement('iframe');
    iframe.setAttribute('sandbox', 'allow-scripts');
    iframe.setAttribute('allow', '');
    iframe.style.width = '1px';
    iframe.style.height = '1px';
    iframe.style.opacity = '0.01';
    // The plugin source is embedded in an inline <script>; escape any literal
    // "</script" so it cannot terminate that script element early.
    const safeCode = String(this.code || '').replace(/<\/script/gi, '<\\/script');
    iframe.srcdoc = '<!doctype html><meta charset="utf-8"><script>' + bootstrapSource() + '</script><script>' + safeCode + '</script>';
    this.iframe = iframe;
    this._listener = (event) => this._onMessage(event);
    window.addEventListener('message', this._listener);
    if (this.container) this.container.appendChild(iframe);
    else document.body.appendChild(iframe);
    iframe.addEventListener('load', () => {
      this._send({
        v: VERSION, channel: CHANNEL, type: 'host.hello', pluginId: this.manifest.id,
        nonce: this.nonce, apiVersion: 1, payload: { allowedOrigin: 'null' },
      });
    });
    this._timeout = setTimeout(() => {
      if (!this.ready) {
        const e = err('PLUGIN_TIMEOUT', 'plugin handshake timed out');
        if (this._readyReject) this._readyReject(e);
        this.stop();
      }
    }, 10000);
    await this._readyPromise;
    clearTimeout(this._timeout);
    this.ready = true;
    return this;
  };

  PluginHost.prototype._send = function _send(message) {
    if (this.iframe && this.iframe.contentWindow) this.iframe.contentWindow.postMessage(message, '*');
  };

  PluginHost.prototype._onMessage = function _onMessage(event) {
    const data = event.data;
    if (!data || data.channel !== CHANNEL || data.v !== VERSION) return;
    if (this.iframe && event.source !== this.iframe.contentWindow) return;
    if (event.origin && event.origin !== 'null') return;
    if (data.pluginId && data.pluginId !== this.manifest.id) return;
    if (data.nonce && data.nonce !== this.nonce) return;

    if (data.type === 'event' && data.method === 'plugin.ready') {
      if (data.nonce === this.nonce && this._readyResolve) this._readyResolve(this);
      return;
    }
    if (data.type === 'event') {
      if (this.onEvent) this.onEvent(data);
      return;
    }
    if (data.type === 'request') {
      this._handleRequest(data).then((result) => {
        this._send({ v: VERSION, channel: CHANNEL, type: 'response', id: data.id, ok: true, result });
      }).catch((error) => {
        this._send({
          v: VERSION, channel: CHANNEL, type: 'response', id: data.id, ok: false,
          error: { code: error.code || 'PLUGIN_ERROR', message: error.message || String(error), retryable: false },
        });
      });
    }
  };

  PluginHost.prototype._handleRequest = async function _handleRequest(data) {
    const method = data.method;
    const payload = data.payload || {};
    if (method === 'runtime.getContext') {
      return {
        mode: this.context.mode || 'local',
        apiVersion: this.context.apiVersion || 1,
        clientVersion: this.context.clientVersion || '0.2.0',
        capabilities: Object.assign({}, this.context.capabilities || {}),
      };
    }
    if (method === 'session.get') {
      this._require('read:session');
      return await this.getSession();
    }
    if (method === 'history.list') {
      this._require('read:history');
      return await this.listHistory(payload);
    }
    if (method === 'ui.notify') {
      this._require('write:ui');
      const text = String(payload.text || '').slice(0, 500);
      if (this.container) {
        // One notice node per plugin so several enabled plugins do not overwrite
        // each other's notifications.
        let node = null;
        const existing = this.container.querySelectorAll('.plugin-notice');
        for (const candidate of existing) {
          if (candidate.dataset && candidate.dataset.pluginId === this.manifest.id) { node = candidate; break; }
        }
        if (!node) {
          node = document.createElement('div');
          node.className = 'plugin-notice';
          node.dataset.pluginId = this.manifest.id;
          this.container.appendChild(node);
        }
        node.textContent = text;
      }
      return { ok: true };
    }
    if (method === 'ui.register') {
      this._require('write:ui');
      return { ok: true, slot: String(payload.slot || 'default').slice(0, 64) };
    }
    if (method === 'storage.get') {
      this._require('storage');
      const key = String(payload.key || '');
      return { key, value: this.storage.has(key) ? this.storage.get(key) : null };
    }
    if (method === 'storage.set') {
      this._require('storage');
      const key = String(payload.key || '');
      let value = payload.value === undefined ? null : payload.value;
      let encoded;
      try { encoded = JSON.stringify(value); } catch (e) {
        throw err('PLUGIN_STORAGE_INVALID', 'storage value must be JSON-serializable');
      }
      if (encoded === undefined) { value = null; encoded = 'null'; }
      try { value = JSON.parse(encoded); } catch (e) {
        throw err('PLUGIN_STORAGE_INVALID', 'storage value must be JSON-serializable');
      }
      const old = this.storage.has(key) ? JSON.stringify(this.storage.get(key)).length : 0;
      const next = this.storageBytes - old + encoded.length;
      if (next > Number(this.manifest.storage.quotaBytes || 0)) throw err('PLUGIN_QUOTA_EXCEEDED', 'plugin storage quota exceeded');
      const nextMap = new Map(this.storage);
      nextMap.set(key, value);
      if (this.onStorageChange) {
        await this.onStorageChange(this.manifest.id, storageToPlain(nextMap));
      }
      this.storage = nextMap;
      this.storageBytes = next;
      return { ok: true, key };
    }
    if (method === 'storage.delete') {
      this._require('storage');
      const key = String(payload.key || '');
      if (this.storage.has(key)) {
        const old = JSON.stringify(this.storage.get(key)).length;
        const nextMap = new Map(this.storage);
        nextMap.delete(key);
        if (this.onStorageChange) {
          await this.onStorageChange(this.manifest.id, storageToPlain(nextMap));
        }
        this.storage = nextMap;
        this.storageBytes -= old;
      }
      return { ok: true, key };
    }
    if (method === 'net.request') {
      this._require('network');
      return await this._network(payload);
    }
    if (method === 'eventpack.set') {
      this._require('content:events');
      const packs = window.PluginEventPack;
      if (!packs || typeof packs.setPluginPack !== 'function') {
        throw err('EVENTPACK_UNAVAILABLE', 'plugin event pack module is not loaded');
      }
      if (payload && payload.world) await ensureWorldMechanics(payload.world);
      const result = packs.setPluginPack(this.manifest.id, payload);
      this._eventPackActive = true;
      if (this.onEventPackChange) {
        const normalized = typeof packs.getPluginPack === 'function' ? packs.getPluginPack(this.manifest.id) : null;
        await this.onEventPackChange(this.manifest.id, normalized);
      }
      return result;
    }
    if (method === 'eventpack.clear') {
      this._require('content:events');
      const packs = window.PluginEventPack;
      if (packs && typeof packs.clearPluginPack === 'function') packs.clearPluginPack(this.manifest.id);
      this._eventPackActive = false;
      if (this.onEventPackChange) await this.onEventPackChange(this.manifest.id, null);
      return { ok: true };
    }
    throw err('PLUGIN_METHOD_UNSUPPORTED', 'unsupported method: ' + method);
  };

  PluginHost.prototype._require = function _require(permission) {
    if (!(this.manifest.permissions || []).includes(permission)) {
      throw err('PERMISSION_DENIED', 'missing permission: ' + permission);
    }
  };

  PluginHost.prototype._network = async function _network(payload) {
    const url = String(payload.url || '');
    let parsed;
    try { parsed = new URL(url); } catch (e) { throw err('PLUGIN_NETWORK_DENIED', 'invalid URL'); }
    const domains = (this.manifest.network && this.manifest.network.domains) || [];
    if (!domains.includes(parsed.origin)) throw err('PLUGIN_NETWORK_DENIED', 'origin not declared');
    const method = String(payload.method || 'GET').toUpperCase();
    const methods = (this.manifest.network && this.manifest.network.methods) || ['GET'];
    if (!methods.includes(method)) throw err('PLUGIN_NETWORK_DENIED', 'method not declared');
    const body = payload.body == null ? undefined : String(payload.body);
    if (body && body.length > 256 * 1024) throw err('PLUGIN_QUOTA_EXCEEDED', 'request body too large');
    if (!this.fetchImpl) throw err('PLUGIN_NETWORK_TIMEOUT', 'no fetch implementation');
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 10000) : null;
    try {
      const res = await this.fetchImpl(url, {
        method,
        headers: { 'Content-Type': 'text/plain' },
        body,
        signal: controller ? controller.signal : undefined,
      });
      if (timer) clearTimeout(timer);
      const text = await res.text();
      if (text.length > 1024 * 1024) throw err('PLUGIN_QUOTA_EXCEEDED', 'response too large');
      return { status: res.status, body: text };
    } catch (e) {
      if (timer) clearTimeout(timer);
      if (e && e.code) throw e;
      throw err('PLUGIN_NETWORK_TIMEOUT', e && e.message ? e.message : 'network failed');
    }
  };

  PluginHost.prototype.stop = function stop() {
    if (this._timeout) clearTimeout(this._timeout);
    if (this._listener) window.removeEventListener('message', this._listener);
    if (this.iframe && this.iframe.parentNode) this.iframe.parentNode.removeChild(this.iframe);
    // Always clear this plugin's pack: manager restore may have re-registered a
    // persisted pack before this host was started, so the local flag alone is
    // not a reliable indicator.
    if (window.PluginEventPack && typeof window.PluginEventPack.clearPluginPack === 'function') {
      try { window.PluginEventPack.clearPluginPack(this.manifest.id); } catch (e) { /* ignore */ }
    }
    this._eventPackActive = false;
    this.iframe = null;
    this.ready = false;
    return this;
  };

  PluginHost.validateManifest = validateManifest;
  PluginHost.PERMISSIONS = PERMISSIONS;
  window.PluginHost = PluginHost;
})();
