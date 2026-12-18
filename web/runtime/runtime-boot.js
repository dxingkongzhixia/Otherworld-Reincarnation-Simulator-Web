/**
 * v6 entry bridge: install RuntimeContext + StoreCompat over a StorePort.
 *
 * Modes (v6 schema; v5 databases auto-migrate in place; v1 and v4 storage are gone):
 *   (file://)       BrowserSqliteStore (sql.js + IndexedDB), v6 schema
 *   (http(s))       LocalSqliteStore (same-origin /api/v1/store/rpc)
 *   ?store=browser  BrowserSqliteStore forced
 *   ?store=local    LocalSqliteStore forced (file:// defaults to store_server.py 8794)
 *   ?store=remote   RemoteSqliteStore (hosted API), login overlay
 *
 * Local/remote open failures fall back to BrowserSqliteStore (offline
 * IndexedDB), never to removed legacy storage. Old v1 localStorage keys
 * (isekai.meta.v1 / isekai.run.v1) and old v4 IndexedDB (isekai-wasm-v2)
 * are neither read nor written. Classic script + IIFE.
 */
(() => {
  if (!window.IsekaiRuntime || !window.StoreCompat) {
    if (typeof console !== 'undefined' && console.warn) {
      console.warn('[runtime-boot] bridge prerequisites missing');
    }
    return;
  }
  const mode = location.protocol === 'http:' || location.protocol === 'https:' ? 'local' : 'standalone';
  const params = new URLSearchParams(location.search);
  const storeMode = window.IsekaiStoreMode
    ? window.IsekaiStoreMode.resolve(location.search)
    : ((params.get('store') === 'remote') ? 'remote'
      : ((params.get('store') === 'browser') ? 'browser'
        : (location.protocol === 'file:' ? 'browser' : 'local')));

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

  function browserPort() {
    if (!window.BrowserSqliteStore) return null;
    return window.BrowserSqliteStore.create({ profileId: 'local:main' });
  }

  let port = null;
  let detail = '';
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
    // ADR-0058: the credential is an HttpOnly cookie, so only the server can say
    // whether a session lives. The non-secret UI hint gates the probe so a page
    // with no session never fires an unauthenticated request on first paint.
    if (ui.sessionId) {
      port = window.FallbackStorePort
        ? window.FallbackStorePort.create({
          primary: target,
          fallback: browserPort(),
          onFallback: () => { window.__storeFallback = true; },
        })
        : target;
      detail = 'remote v6';
      target.open().catch((e) => {
        const code = e && e.code;
        if (code === 'AUTH_REQUIRED' || code === 'AUTH_EXPIRED' || code === 'ORIGIN_DENIED') {
          window.__remoteAuthRequired = true;
        }
      });
    } else {
      window.__remoteAuthRequired = true;
      port = browserPort();
      detail = 'browser v6 (remote guest)';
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
    port = window.FallbackStorePort
      ? window.FallbackStorePort.create({
        primary: target,
        fallback: browserPort(),
        onFallback: () => { window.__storeFallback = true; },
      })
      : target;
    detail = 'local v6';
  } else if (storeMode === 'browser' && window.BrowserSqliteStore) {
    const target = browserPort();
    window.__browserStore = target;
    port = target;
    detail = 'v6 IndexedDB (isekai-wasm-v5)';
  } else if (window.BrowserSqliteStore) {
    const target = browserPort();
    window.__browserStore = target;
    port = target;
    detail = 'v6 IndexedDB (isekai-wasm-v5)';
  }
  if (!port) {
    if (typeof console !== 'undefined' && console.warn) console.warn('[runtime-boot] no storage adapter available');
    return;
  }
  window.__storePort = port;
  window.__storageMode = storeMode;

  const runtime = window.IsekaiRuntime.create({
    store: port,
    mode,
    identity: { kind: mode === 'local' ? 'remote-guest' : 'local-guest', guestId: 'local-guest:main' },
    capabilities: {
      persistentStore: true,
      remoteStore: false,
      importExport: true,
      plugins: true,
      account: mode === 'local',
      ai: false,
    },
  });
  runtime.installLegacy({ replace: true, detail });
  window.__isekaiRuntime = runtime;
})();
