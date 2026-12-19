/**
 * v6 entry bridge: install RuntimeContext + StoreCompat over a StorePort.
 *
 * Two supported modes only (v6 schema; v5 databases auto-migrate in place):
 *   local   local one-click launcher (`serve.py`) -> LocalSqliteStore over the
 *           same-origin /api/v1/store/rpc. `?localBase=` remains a test hook.
 *   remote  hosted server mode (`?store=remote`, or a bare http(s) entry on a
 *           non-loopback host) -> RemoteSqliteStore + login overlay; loopback
 *           hosts remain local and the hosted Caddy template redirects `/`.
 *
 * The old offline `browser` mode, IndexedDB fallback and `FallbackStorePort`
 * are gone: a failed local RPC shows an explicit error/retry state, and an
 * unauthenticated remote session stays at the login overlay instead of silently
 * writing local guest saves. Classic script + IIFE.
 */
(() => {
  if (window.__ISEKAI_FILE_BLOCKED__) return;
  if (!window.IsekaiRuntime || !window.StoreCompat) {
    if (typeof console !== 'undefined' && console.warn) {
      console.warn('[runtime-boot] bridge prerequisites missing');
    }
    return;
  }
  const params = new URLSearchParams(location.search);
  const storeMode = window.IsekaiStoreMode
    ? window.IsekaiStoreMode.resolve(location.search)
    : (params.get('store') === 'remote' ? 'remote' : 'local');

  const UI_KEY = 'isekai.remote.ui.v1';
  const readRemoteUi = () => {
    try {
      const raw = localStorage.getItem(UI_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  };
  const writeRemoteUi = (patch) => {
    try {
      const next = Object.assign({}, readRemoteUi() || {}, patch);
      // Belt and braces: this key must never grow a credential back.
      delete next.accessToken;
      delete next.refreshToken;
      localStorage.setItem(UI_KEY, JSON.stringify(next));
      return next;
    } catch (e) { return null; }
  };
  // ADR-0043 left the hosted session token in localStorage; ADR-0058 moved it
  // into an HttpOnly cookie. Anything still sitting there is a loose credential,
  // so boot drops it instead of reading it, whatever mode the page is in.
  try { localStorage.removeItem('isekai.remote.session.v1'); } catch (e) { /* ignore */ }

  const defaultRemoteBase = (location.protocol === 'http:' || location.protocol === 'https:')
    ? location.origin + '/api/v1'
    : 'http://127.0.0.1:8896/api/v1';

  let port = null;
  let detail = '';
  let runtimeMode = storeMode === 'remote' ? 'hosted' : 'local';
  let suspended = false;

  if (storeMode === 'remote' && window.RemoteSqliteStore) {
    const ui = readRemoteUi() || {};
    const baseUrl = params.get('remoteBase') || ui.baseUrl || defaultRemoteBase;
    const target = window.RemoteSqliteStore.create({
      baseUrl,
      onSession: (next) => writeRemoteUi({
        baseUrl,
        sessionId: next.sessionId || null,
        expiresAt: next.expiresAt || null,
      }),
    });
    window.__remoteStore = target;
    window.__remoteAuthConfig = { baseUrl };
    port = target;
    detail = 'remote v6';
    // ADR-0058: the credential is an HttpOnly cookie, so only the server can say
    // whether a session lives. The non-secret UI hint gates the probe so a page
    // with no session never fires an unauthenticated request on first paint.
    if (ui.sessionId) {
      target.open().catch((e) => {
        const code = e && e.code;
        if (code === 'AUTH_REQUIRED' || code === 'AUTH_EXPIRED' || code === 'ORIGIN_DENIED') {
          window.__remoteAuthRequired = true;
        }
      });
    } else {
      window.__remoteAuthRequired = true;
      suspended = true;
    }
  } else if (storeMode === 'local' && window.LocalSqliteStore) {
    const localOptions = {};
    const localBase = params.get('localBase');
    if (localBase) {
      localOptions.baseUrl = localBase;
    } else if (location.protocol === 'http:' || location.protocol === 'https:') {
      localOptions.baseUrl = location.origin + '/api/v1/store/rpc';
    }
    const target = window.LocalSqliteStore.create(localOptions);
    window.__localStore = target;
    window.__localBase = target.baseUrl;
    port = target;
    detail = 'local v6';
  }
  if (!port) {
    window.__storeBootMissing = true;
    if (typeof console !== 'undefined' && console.warn) console.warn('[runtime-boot] no storage adapter available');
    return;
  }
  window.__storePort = port;
  window.__storageMode = storeMode;

  const runtime = window.IsekaiRuntime.create({
    store: port,
    mode: runtimeMode,
    identity: {
      kind: runtimeMode === 'hosted' ? 'remote-guest' : 'local-guest',
      guestId: runtimeMode === 'hosted' ? 'remote-guest:main' : 'local-guest:main',
    },
    capabilities: {
      persistentStore: true,
      remoteStore: runtimeMode === 'hosted',
      importExport: true,
      plugins: true,
      account: runtimeMode === 'hosted',
      ai: false,
    },
  });
  runtime.installLegacy({ replace: true, detail, suspended });
  window.__isekaiRuntime = runtime;
})();
