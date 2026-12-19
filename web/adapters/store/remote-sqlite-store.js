/**
 * RemoteSqliteStore: StorePort client for server/api_v1.py (hosted API v1).
 * Classic script.
 *
 * ADR-0058: the session credential is an HttpOnly cookie, not a value this
 * script can hold. `cookieAuth` (the default) sends `credentials: 'include'`,
 * keeps no token anywhere, and echoes the session CSRF token on every mutating
 * request. Passing an explicit `accessToken` switches the adapter to bearer
 * mode for non-browser hosts; a bearer token lives in this object's memory and
 * is never persisted, so a page reload means logging in again.
 *
 * ADR-0064: a cookie-mode refresh that presents the held CSRF token rotates the
 * long-lived credentials; a refresh refused with CSRF_FAILED (a sibling tab
 * rotated the session) is retried once without the token, taking the server's
 * access-only bootstrap path and picking up the current CSRF token from it.
 *
 * ADR-0131: the same sibling-tab rotation can stale the CSRF token of an
 * otherwise valid access cookie. A mutating request refused with CSRF_FAILED
 * was stopped before any write, so the client reads the current token from
 * GET /auth/session (no credential rotation) and replays that request with the
 * same body. If the access cookie lapsed in the meantime it falls back to the
 * CSRF-less access-only refresh.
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
    this.cookieAuth = this.options.cookieAuth !== false && !this.accessToken;
    this.csrfToken = this.options.csrfToken || null;
    this.authenticated = false;
    this.onSession = this.options.onSession || null;
    this.status = 'closed';
    this.revision = 0;
    this.lastError = null;
    this.account = null;
  }

  RemoteSqliteStore.prototype._mode = function _mode() {
    return this.cookieAuth ? 'cookie' : 'bearer';
  };

  RemoteSqliteStore.prototype._setSession = function _setSession(payload) {
    const session = payload && payload.session ? payload.session : (payload || {});
    if (session.accessToken) this.accessToken = session.accessToken;
    if (session.refreshToken) this.refreshToken = session.refreshToken;
    if (session.csrfToken) this.csrfToken = session.csrfToken;
    if (typeof session.cookieAuth === 'boolean') this.cookieAuth = session.cookieAuth;
    if (!this.cookieAuth && !this.accessToken) this.cookieAuth = true;
    this.authenticated = true;
    this.session = session;
    this.status = 'open';
    if (this.onSession) {
      try { this.onSession(session); } catch (e) { /* ignore */ }
    }
    return session;
  };

  RemoteSqliteStore.prototype._headers = function _headers(method, contentType, omitCsrf) {
    const headers = { 'Content-Type': contentType || 'application/json' };
    if (this.accessToken) headers.Authorization = 'Bearer ' + this.accessToken;
    // The server only demands this when the credential rode a cookie, but
    // sending it whenever we have one keeps both modes on one code path.
    if (!omitCsrf && this.csrfToken && method !== 'GET' && method !== 'HEAD') {
      headers['X-CSRF-Token'] = this.csrfToken;
    }
    return headers;
  };

  RemoteSqliteStore.prototype._clearSession = function _clearSession() {
    this.accessToken = null;
    this.refreshToken = null;
    this.csrfToken = null;
    this.authenticated = false;
    this.status = 'closed';
  };

  RemoteSqliteStore.prototype._request = async function _request(method, path, body, allowRefresh, internal) {
    const omitCsrf = Boolean(internal && internal.omitCsrf);
    const csrfState = (internal && internal.csrfState) || { recoveries: 0 };
    const headers = this._headers(method, undefined, omitCsrf);
    let res;
    try {
      res = await fetch(this.baseUrl + path, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        credentials: this.cookieAuth ? 'include' : 'omit',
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
      const isMutation = method !== 'GET' && method !== 'HEAD';
      // ADR-0131: another tab may have rotated the session CSRF token while our
      // access cookie is still valid. PUT/POST/DELETE are refused before the
      // store dispatch, so a token re-read + replay cannot duplicate a write;
      // the request id also makes the replay idempotent server-side.
      if (code === 'CSRF_FAILED' && this.cookieAuth && isMutation
          && allowRefresh !== false && csrfState.recoveries < 2) {
        csrfState.recoveries += 1;
        try {
          await this._recoverCsrf();
        } catch (recoveryError) {
          this._clearSession();
          throw recoveryError;
        }
        return this._request(method, path, body, allowRefresh, { csrfState });
      }
      const canRefresh = allowRefresh !== false
        && (code === 'AUTH_REQUIRED' || code === 'AUTH_EXPIRED')
        && (this.cookieAuth || this.refreshToken);
      if (canRefresh) {
        try {
          await this.refresh();
          return this._request(method, path, body, false);
        } catch (refreshError) {
          this._clearSession();
          throw refreshError;
        }
      }
      throw err(code, info.message || ('HTTP ' + res.status), info.details);
    }
    if (typeof payload.revision === 'number') this.revision = payload.revision;
    return payload;
  };

  // ADR-0131: while the access cookie is valid, GET /auth/session returns the
  // session's current CSRF token without rotating any credential, so sibling
  // tabs and simultaneous requests are not disturbed. Only a lapsed access
  // cookie falls back to the CSRF-less access-only refresh. Concurrent failed
  // writes in this tab share one recovery.
  RemoteSqliteStore.prototype._recoverCsrf = function _recoverCsrf() {
    if (this._csrfRecovery) return this._csrfRecovery;
    const run = (async () => {
      try {
        const payload = await this._request('GET', '/auth/session', undefined, false);
        const data = payload && payload.data ? payload.data : {};
        if (!data.csrfToken) throw err('CSRF_FAILED', 'session response did not carry a CSRF token');
        this._setSession(data);
        return data;
      } catch (sessionError) {
        if (!sessionError || (sessionError.code !== 'AUTH_REQUIRED' && sessionError.code !== 'AUTH_EXPIRED')) {
          throw sessionError;
        }
      }
      const body = { requestId: requestId(), clientVersion: this.clientVersion };
      const payload = await this._request('POST', '/auth/refresh', body, false, { omitCsrf: true });
      const data = payload && payload.data ? payload.data : {};
      this._setSession(data);
      return data;
    })();
    this._csrfRecovery = run;
    const clear = () => { if (this._csrfRecovery === run) this._csrfRecovery = null; };
    run.then(clear, clear);
    return run;
  };

  RemoteSqliteStore.prototype._requestRaw = async function _requestRaw(method, path, body, contentType, internal) {
    const csrfState = (internal && internal.csrfState) || { recoveries: 0 };
    const headers = this._headers(method, contentType || 'application/octet-stream');
    let res;
    try {
      res = await fetch(this.baseUrl + path, {
        method, headers, body, credentials: this.cookieAuth ? 'include' : 'omit',
      });
    } catch (e) {
      throw err('NETWORK_ERROR', e && e.message ? e.message : 'hosted API unreachable');
    }
    if (!res.ok) {
      let info = {};
      try { info = (await res.json()).error || {}; } catch (e) { /* ignore */ }
      const code = info.code || 'SERVER_UNAVAILABLE';
      const isMutation = method !== 'GET' && method !== 'HEAD';
      // ADR-0131: import preview is a raw POST and goes through the same CSRF
      // gate; recover a stale sibling-tab token before surfacing the failure.
      if (code === 'CSRF_FAILED' && this.cookieAuth && isMutation && csrfState.recoveries < 2) {
        csrfState.recoveries += 1;
        try {
          await this._recoverCsrf();
        } catch (recoveryError) {
          this._clearSession();
          throw recoveryError;
        }
        return this._requestRaw(method, path, body, contentType, { csrfState });
      }
      throw err(code, info.message || ('HTTP ' + res.status), info.details);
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
    if (!this.cookieAuth) body.sessionMode = 'bearer';
    const payload = await this._request('POST', '/auth/bind', body);
    this._setSession(payload.data);
    this.account = payload.data && payload.data.account;
    return payload.data;
  };

  RemoteSqliteStore.prototype.login = async function login(input) {
    const body = Object.assign({ requestId: requestId(), clientVersion: this.clientVersion }, input || {});
    if (!this.cookieAuth) body.sessionMode = 'bearer';
    const payload = await this._request('POST', '/auth/login', body);
    this._setSession(payload.data);
    this.account = payload.data && payload.data.account;
    return payload.data;
  };

  RemoteSqliteStore.prototype.refresh = async function refresh() {
    if (!this.cookieAuth && !this.refreshToken) throw err('AUTH_REQUIRED', 'refresh token is missing');
    const body = { requestId: requestId(), clientVersion: this.clientVersion };
    // Cookie mode lets the HttpOnly refresh cookie do the work; only a bearer
    // client has to hand the token over itself.
    if (!this.cookieAuth) body.refreshToken = this.refreshToken;
    let payload;
    try {
      payload = await this._request('POST', '/auth/refresh', body, false);
    } catch (e) {
      // ADR-0064: a cookie-mode refresh with the session CSRF token rotates the
      // long-lived credentials. A stale in-memory token (another tab already
      // rotated the session) is refused with CSRF_FAILED rather than silently
      // downgraded; retrying once without the token takes the access-only
      // bootstrap path, which also hands back the session's current CSRF token,
      // so a rotated sibling tab does not brick renewal here.
      if (!this.cookieAuth || !e || e.code !== 'CSRF_FAILED') throw e;
      const stale = this.csrfToken;
      this.csrfToken = null;
      try {
        payload = await this._request('POST', '/auth/refresh', body, false);
      } catch (retryError) {
        this.csrfToken = stale;
        throw retryError;
      }
    }
    this._setSession(payload.data);
    return payload.data;
  };

  RemoteSqliteStore.prototype.logout = async function logout() {
    const payload = await this._request('POST', '/auth/logout', {
      requestId: requestId(), clientVersion: this.clientVersion,
    });
    this.accessToken = null;
    this.refreshToken = null;
    this.csrfToken = null;
    this.authenticated = false;
    this.status = 'closed';
    return payload.data;
  };

  RemoteSqliteStore.prototype.open = async function open(options) {
    this.options = Object.assign({}, this.options, options || {});
    if (this.options.baseUrl) this.baseUrl = this.options.baseUrl.replace(/\/$/, '');
    if (this.options.accessToken) this.accessToken = this.options.accessToken;
    if (this.options.refreshToken) this.refreshToken = this.options.refreshToken;
    if (typeof this.options.cookieAuth === 'boolean') this.cookieAuth = this.options.cookieAuth;
    if (!this.cookieAuth && !this.accessToken) {
      throw err('AUTH_REQUIRED', 'a cookie session or an access token is required');
    }
    // runtime-boot probes the session and StoreCompat opens it too; one live
    // lookup keeps the AUTH_REQUIRED signal honest instead of racing two calls.
    if (this._opening) return this._opening;
    this._opening = this._openSession().then((status) => {
      this._opening = null;
      return status;
    }, (e) => {
      this._opening = null;
      throw e;
    });
    return this._opening;
  };

  RemoteSqliteStore.prototype._openSession = async function _openSession() {
    const payload = await this._request('GET', '/auth/session');
    const data = payload.data || {};
    this.session = data;
    if (data.csrfToken) this.csrfToken = data.csrfToken;
    this.account = data.account || this.account;
    this.authenticated = data.authenticated !== false;
    this.status = 'open';
    if (this.onSession) {
      try { this.onSession(data); } catch (e) { /* ignore */ }
    }
    return this.getStatus();
  };

  RemoteSqliteStore.prototype.loadSnapshot = async function loadSnapshot() {
    const payload = await this._request('GET', '/profile');
    const data = payload.data || {};
    const snapshot = {
      format: 'isekai-save-snapshot',
      formatVersion: 6,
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

  RemoteSqliteStore.prototype.getEventStats = async function getEventStats(input) {
    const params = input || {};
    const ids = Array.isArray(params.eventIds) ? params.eventIds.map((id) => String(id)) : [];
    if (!ids.length) return {};
    const query = '?world=' + encodeURIComponent(params.world || '') + '&ids=' + encodeURIComponent(ids.join(','));
    const payload = await this._request('GET', '/event-stats' + query);
    const data = payload.data || {};
    return data.stats || {};
  };

  RemoteSqliteStore.prototype.setEventVote = async function setEventVote(input) {
    const params = input || {};
    const payload = await this._request('PUT', '/event-votes', {
      requestId: requestId(),
      clientVersion: this.clientVersion,
      world: params.world,
      eventId: String(params.eventId == null ? '' : params.eventId),
      value: Number(params.value),
    });
    return payload.data || {};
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
      authenticated: this.authenticated,
      authMode: this._mode(),
      sessionId: this.session && this.session.sessionId ? this.session.sessionId : null,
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
