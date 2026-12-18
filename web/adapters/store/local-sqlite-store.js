/**
 * LocalSqliteStore: StorePort client for tools/store_server.py (v6 JSON-RPC).
 * Classic script; local mode is served same-origin by tools/serve.py.
 */
(() => {
  function err(code, message, details) {
    const e = new Error(message || code);
    e.code = code;
    if (details) e.details = details;
    return e;
  }

  function asU8(value) {
    if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    if (value instanceof ArrayBuffer) return new Uint8Array(value);
    if (Array.isArray(value)) return Uint8Array.from(value);
    return new Uint8Array(0);
  }

  function bytesToBase64(bytes) {
    const u8 = asU8(bytes);
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < u8.length; i += chunk) {
      binary += String.fromCharCode.apply(null, u8.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function base64ToBytes(text) {
    const binary = atob(text || '');
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
    return out;
  }

  function LocalSqliteStore(options) {
    this.options = options || {};
    this.baseUrl = this.options.baseUrl || 'http://127.0.0.1:8794/api/v1/store/rpc';
    this.status = 'closed';
    this.lastError = null;
    this._capabilities = null;
  }

  LocalSqliteStore.prototype._rpc = async function _rpc(method, params) {
    let response;
    try {
      response = await fetch(this.baseUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ method, params: params || {} }),
      });
    } catch (e) {
      throw err('NETWORK_ERROR', e && e.message ? e.message : 'local store unreachable');
    }
    let body;
    try {
      body = await response.json();
    } catch (e) {
      throw err('SERVER_UNAVAILABLE', 'local store returned invalid JSON');
    }
    if (!response.ok || !body.ok) {
      const info = (body && body.error) || {};
      throw err(info.code || 'SERVER_UNAVAILABLE', info.message || ('HTTP ' + response.status), info.details);
    }
    const data = body.data;
    if (typeof body.revision === 'number') this.revision = body.revision;
    else if (data && data.snapshot && typeof data.snapshot.revision === 'number') this.revision = data.snapshot.revision;
    else if (data && typeof data.revision === 'number') this.revision = data.revision;
    return data;
  };

  LocalSqliteStore.prototype.open = async function open() {
    try {
      const status = await this._rpc('status', {});
      this.status = 'open';
      this.statusInfo = status;
      this.detail = status.backend || 'local-sqlite';
      this.revision = status.revision;
      return status;
    } catch (e) {
      this.status = 'error';
      this.lastError = e;
      throw e;
    }
  };

  LocalSqliteStore.prototype.loadSnapshot = async function loadSnapshot() {
    return this._rpc('snapshot', {});
  };

  LocalSqliteStore.prototype.commitCheckpoint = function commitCheckpoint(input) {
    return this._rpc('checkpoint', input || {});
  };

  LocalSqliteStore.prototype.recordLife = function recordLife(input) {
    return this._rpc('recordLife', input || {});
  };

  LocalSqliteStore.prototype.collectAwardBall = function collectAwardBall(input) {
    return this._rpc('collectAwardBall', input || {});
  };

  LocalSqliteStore.prototype.clearRun = function clearRun(input) {
    return this._rpc('clearRun', input || {});
  };

  LocalSqliteStore.prototype.listLives = function listLives(options) {
    return this._rpc('listLives', options || {});
  };

  LocalSqliteStore.prototype.loadLife = function loadLife(lifeId) {
    return this._rpc('loadLife', { lifeId });
  };

  LocalSqliteStore.prototype.loadPluginState = function loadPluginState(pluginId) {
    return this._rpc('loadPluginState', { pluginId });
  };

  LocalSqliteStore.prototype.savePluginState = function savePluginState(pluginId, state, options) {
    return this._rpc('savePluginState', Object.assign({ pluginId, state }, options || {}));
  };

  LocalSqliteStore.prototype.getEventStats = function getEventStats(input) {
    const params = input || {};
    return this._rpc('getEventStats', { world: params.world, eventIds: params.eventIds || [] });
  };

  LocalSqliteStore.prototype.setEventVote = function setEventVote(input) {
    const params = input || {};
    return this._rpc('setEventVote', { world: params.world, eventId: params.eventId, value: params.value });
  };

  LocalSqliteStore.prototype.exportBundle = async function exportBundle() {
    const result = await this._rpc('exportBundle', {});
    return base64ToBytes(result.bytesBase64);
  };

  LocalSqliteStore.prototype.importBundle = async function importBundle(bundle) {
    return this._rpc('importBundle', { bytesBase64: bytesToBase64(bundle) });
  };

  LocalSqliteStore.prototype.getStatus = function getStatus() {
    return Object.assign({
      status: this.status,
      backend: this.detail || 'local-sqlite',
    }, this.statusInfo || {}, {
      status: this.status,
      backend: this.detail || 'local-sqlite',
      revision: this.revision,
    });
  };

  LocalSqliteStore.prototype.capabilities = async function capabilities() {
    if (!this._capabilities) this._capabilities = await this._rpc('capabilities', {});
    return this._capabilities;
  };

  LocalSqliteStore.prototype.close = function close() {
    this.status = 'closed';
  };

  LocalSqliteStore.create = function create(options) {
    return new LocalSqliteStore(options);
  };

  window.LocalSqliteStore = LocalSqliteStore;
})();
