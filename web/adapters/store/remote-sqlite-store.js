/**
 * RemoteSqliteStore: StorePort client for server/api_v1.py (hosted API v1).
 * Classic script; not loaded by web/index.html yet.
 */
(() => {
  function err(code, message, details) {
    const e = new Error(message || code);
    e.code = code;
    if (details) e.details = details;
    return e;
  }

  function requestId() {
    return 'req-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  function RemoteSqliteStore(options) {
    this.options = options || {};
    this.baseUrl = (this.options.baseUrl || 'http://127.0.0.1:8896/api/v1').replace(/\/$/, '');
    this.clientVersion = this.options.clientVersion || '0.2.0';
    this.accessToken = this.options.accessToken || null;
    this.refreshToken = this.options.refreshToken || null;
    this.onSession = this.options.onSession || null;
    this.status = 'closed';
    this.revision = 0;
    this.lastError = null;
    this.account = null;
  }

  RemoteSqliteStore.prototype._setSession = function _setSession(payload) {
    const session = payload && payload.session ? payload.session : (payload || {});
    if (session.accessToken) this.accessToken = session.accessToken;
    if (session.refreshToken) this.refreshToken = session.refreshToken;
    this.session = session;
    this.status = 'open';
    if (this.onSession) {
      try { this.onSession(session); } catch (e) { /* ignore */ }
    }
    return session;
  };

  RemoteSqliteStore.prototype._request = async function _request(method, path, body, allowRefresh) {
    const headers = { 'Content-Type': 'application/json' };
    if (this.accessToken) headers.Authorization = 'Bearer ' + this.accessToken;
    let res;
    try {
      res = await fetch(this.baseUrl + path, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (e) {
      throw err('NETWORK_ERROR', e && e.message ? e.message : 'hosted API unreachable');
    }
    let payload;
    try {
      payload = await res.json();
    } catch (e) {
      throw err('SERVER_UNAVAILABLE', 'hosted API returned invalid JSON');
    }
    if (!res.ok || !payload.ok) {
      const info = payload && payload.error ? payload.error : {};
      const code = info.code || 'SERVER_UNAVAILABLE';
      if (allowRefresh !== false && (code === 'AUTH_REQUIRED' || code === 'AUTH_EXPIRED') && this.refreshToken) {
        try {
          await this.refresh();
          return this._request(method, path, body, false);
        } catch (refreshError) {
          this.accessToken = null;
          this.refreshToken = null;
          this.status = 'closed';
          throw refreshError;
        }
      }
      throw err(code, info.message || ('HTTP ' + res.status), info.details);
    }
    if (typeof payload.revision === 'number') this.revision = payload.revision;
    return payload;
  };

  RemoteSqliteStore.prototype._requestRaw = async function _requestRaw(method, path, body, contentType) {
    const headers = {};
    if (contentType) headers['Content-Type'] = contentType;
    if (this.accessToken) headers.Authorization = 'Bearer ' + this.accessToken;
    let res;
    try {
      res = await fetch(this.baseUrl + path, { method, headers, body });
    } catch (e) {
      throw err('NETWORK_ERROR', e && e.message ? e.message : 'hosted API unreachable');
    }
    if (!res.ok) {
      let info = {};
      try { info = (await res.json()).error || {}; } catch (e) { /* ignore */ }
      throw err(info.code || 'SERVER_UNAVAILABLE', info.message || ('HTTP ' + res.status), info.details);
    }
    return res;
  };

  RemoteSqliteStore.prototype.bind = async function bind(input) {
    const body = Object.assign({
      requestId: requestId(),
      clientVersion: this.clientVersion,
      confirm: 'bind-and-upload',
      uploadLocalSave: false,
    }, input || {});
    const payload = await this._request('POST', '/auth/bind', body);
    this._setSession(payload.data);
    this.account = payload.data && payload.data.account;
    return payload.data;
  };

  RemoteSqliteStore.prototype.login = async function login(input) {
    const body = Object.assign({ requestId: requestId(), clientVersion: this.clientVersion }, input || {});
    const payload = await this._request('POST', '/auth/login', body);
    this._setSession(payload.data);
    this.account = payload.data && payload.data.account;
    return payload.data;
  };

  RemoteSqliteStore.prototype.refresh = async function refresh() {
    if (!this.refreshToken) throw err('AUTH_REQUIRED', 'refresh token is missing');
    const payload = await this._request('POST', '/auth/refresh', {
      requestId: requestId(), clientVersion: this.clientVersion, refreshToken: this.refreshToken,
    }, false);
    this._setSession(payload.data);
    return payload.data;
  };

  RemoteSqliteStore.prototype.logout = async function logout() {
    const payload = await this._request('POST', '/auth/logout', {
      requestId: requestId(), clientVersion: this.clientVersion,
    });
    this.accessToken = null;
    this.refreshToken = null;
    this.status = 'closed';
    return payload.data;
  };

  RemoteSqliteStore.prototype.open = async function open(options) {
    this.options = Object.assign({}, this.options, options || {});
    if (this.options.baseUrl) this.baseUrl = this.options.baseUrl.replace(/\/$/, '');
    if (this.options.accessToken) this.accessToken = this.options.accessToken;
    if (this.options.refreshToken) this.refreshToken = this.options.refreshToken;
    if (!this.accessToken) throw err('AUTH_REQUIRED', 'access token is required');
    const payload = await this._request('GET', '/auth/session');
    this.session = payload.data;
    this.status = 'open';
    return this.getStatus();
  };

  RemoteSqliteStore.prototype.loadSnapshot = async function loadSnapshot() {
    const payload = await this._request('GET', '/profile');
    const data = payload.data || {};
    const snapshot = {
      format: 'isekai-save-snapshot',
      formatVersion: 4,
      revision: typeof payload.revision === 'number' ? payload.revision : (data.revision || this.revision),
      updatedAt: new Date().toISOString(),
      profile: data.profile,
      activeRun: data.activeRun === undefined ? null : data.activeRun,
      awardRain: data.awardRain === undefined ? null : data.awardRain,
      pluginState: data.pluginState || {},
    };
    this.revision = snapshot.revision;
    this.snapshot = snapshot;
    return snapshot;
  };

  RemoteSqliteStore.prototype.commitCheckpoint = async function commitCheckpoint(input) {
    const body = Object.assign({
      requestId: requestId(),
      clientVersion: this.clientVersion,
      reason: 'checkpoint',
    }, input || {});
    const payload = await this._request('PUT', '/checkpoint', body);
    this.revision = typeof payload.revision === 'number' ? payload.revision : this.revision;
    const data = payload.data || {};
    if (data.snapshot) this.snapshot = data.snapshot;
    return { ok: true, revision: this.revision, snapshot: data.snapshot };
  };

  RemoteSqliteStore.prototype.recordLife = async function recordLife(input) {
    const body = Object.assign({ requestId: requestId(), clientVersion: this.clientVersion }, input || {});
    const payload = await this._request('POST', '/lives/complete', body);
    this.revision = typeof payload.revision === 'number' ? payload.revision : this.revision;
    const data = payload.data || {};
    if (data.snapshot) this.snapshot = data.snapshot;
    return Object.assign({ ok: true, revision: this.revision }, data);
  };

  RemoteSqliteStore.prototype.collectAwardBall = async function collectAwardBall(input) {
    const body = Object.assign({ requestId: requestId(), clientVersion: this.clientVersion }, input || {});
    const payload = await this._request('POST', '/awards/collect', body);
    this.revision = typeof payload.revision === 'number' ? payload.revision : this.revision;
    return Object.assign({ ok: true, revision: this.revision }, payload.data || {});
  };

  RemoteSqliteStore.prototype.clearRun = async function clearRun(input) {
    const body = Object.assign({ requestId: requestId(), clientVersion: this.clientVersion }, input || {});
    const payload = await this._request('DELETE', '/run', body);
    this.revision = typeof payload.revision === 'number' ? payload.revision : this.revision;
    return { ok: true, revision: this.revision, snapshot: (payload.data || {}).snapshot };
  };

  RemoteSqliteStore.prototype.listLives = async function listLives(options) {
    const query = options && options.limit ? ('?limit=' + encodeURIComponent(options.limit)) : '';
    const payload = await this._request('GET', '/lives' + query);
    return (payload.data && payload.data.lives) || [];
  };

  RemoteSqliteStore.prototype.loadLife = async function loadLife(lifeId) {
    const payload = await this._request('GET', '/lives/' + encodeURIComponent(lifeId));
    return payload.data && payload.data.life;
  };

  RemoteSqliteStore.prototype.loadPluginState = async function loadPluginState(pluginId) {
    const payload = await this._request('GET', '/plugins/state/' + encodeURIComponent(pluginId));
    return payload.data && payload.data.pluginState;
  };

  RemoteSqliteStore.prototype.savePluginState = async function savePluginState(pluginId, state, options) {
    const body = Object.assign({
      requestId: requestId(),
      clientVersion: this.clientVersion,
      pluginId,
      version: state && state.version ? state.version : 1,
      state: state && state.state ? state.state : (state || {}),
    }, options || {});
    const payload = await this._request('PUT', '/plugins/state/' + encodeURIComponent(pluginId), body);
    this.revision = typeof payload.revision === 'number' ? payload.revision : this.revision;
    return Object.assign({ ok: true, revision: this.revision }, payload.data || {});
  };

  RemoteSqliteStore.prototype.exportBundle = async function exportBundle() {
    const res = await this._requestRaw('GET', '/save/export');
    return new Uint8Array(await res.arrayBuffer());
  };

  RemoteSqliteStore.prototype.previewImport = async function previewImport(bundle) {
    const res = await this._requestRaw('POST', '/save/import/preview', bundle, 'application/vnd.isekai.save+sqlite');
    const payload = await res.json();
    if (!payload.ok) throw err(payload.error ? payload.error.code : 'VALIDATION_FAILED', payload.error ? payload.error.message : 'preview failed');
    return payload.data;
  };

  RemoteSqliteStore.prototype.commitImport = async function commitImport(importToken, expectedRevision) {
    const payload = await this._request('POST', '/save/import/commit', {
      requestId: requestId(),
      clientVersion: this.clientVersion,
      expectedRevision,
      importToken,
      confirm: 'replace',
    });
    if (typeof payload.revision === 'number') this.revision = payload.revision;
    return payload.data;
  };

  RemoteSqliteStore.prototype.importBundle = async function importBundle(bundle, options) {
    const preview = await this.previewImport(bundle);
    if (options && options.previewOnly) return preview;
    const expected = options && options.expectedRevision !== undefined ? options.expectedRevision : this.revision;
    return this.commitImport(preview.importToken, expected);
  };

  RemoteSqliteStore.prototype.getStatus = function getStatus() {
    return {
      status: this.status,
      backend: 'remote-sqlite',
      mode: 'hosted',
      revision: this.revision,
      account: this.account,
      authenticated: Boolean(this.accessToken),
    };
  };

  RemoteSqliteStore.prototype.capabilities = function capabilities() {
    return {
      persistentStore: true,
      remoteStore: true,
      account: true,
      importExport: false,
      plugins: true,
      ai: false,
    };
  };

  RemoteSqliteStore.prototype.close = function close() {
    this.status = 'closed';
  };

  RemoteSqliteStore.create = function create(options) {
    return new RemoteSqliteStore(options);
  };

  window.RemoteSqliteStore = RemoteSqliteStore;
})();
