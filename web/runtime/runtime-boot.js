/**
 * P5 entry bridge: wrap the existing v1 window.Store in LegacyStorePort and
 * install RuntimeContext + StoreCompat before app.js captures window.Store.
 * Since ADR-0057 the double-click file:// entry defaults to BrowserSqliteStore
 * (sql.js + IndexedDB), still mirrored into the legacy localStorage store so a
 * rollback stays possible. A served page keeps the tools/serve.py path by default;
 * `?store=v1` pins the legacy path on either.
 *
 * Modes:
 *   (file://)     BrowserSqliteStore primary, legacy compatibility mirror
 *   (http)        legacy primary (tools/serve.py native SQLite)
 *   ?store=v1     legacy primary only, no sql.js/WASM loaded at all
 *   ?store=v4     v4 primary, forced on a page that defaults or remembers v1
 *   ?store=local  LocalSqliteStore primary (store_server.py), legacy fallback
 *   ?store=remote RemoteSqliteStore primary (hosted API), login overlay
 *   ?dualwrite=1  legacy primary, BrowserSqliteStore observation mirror only
 */
(() => {
  if (!window.Store || !window.LegacyStorePort || !window.IsekaiRuntime || !window.StoreCompat) {
    if (typeof console !== 'undefined' && console.warn) {
      console.warn('[runtime-boot] bridge prerequisites missing; keeping v1 Store');
    }
    return;
  }
  const legacy = window.Store;
  const primary = window.LegacyStorePort.create({ legacy, profileId: 'local:main' });
  const mode = location.protocol === 'http:' || location.protocol === 'https:' ? 'local' : 'standalone';
  const params = new URLSearchParams(location.search);
  const storeMode = window.IsekaiStoreMode
    ? window.IsekaiStoreMode.resolve(location.search)
    : (params.get('store') || (location.protocol === 'file:' ? 'v4' : 'v1'));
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
  let port = primary;
  let detail = 'legacy bridge';
  const observe = (item) => {
    window.__dualWriteObservations = window.__dualWriteObservations || [];
    window.__dualWriteObservations.push(item);
    if (item.valueDiffs && item.valueDiffs.length && typeof console !== 'undefined' && console.warn) {
      console.warn('[dual-write] snapshot diff:', item.context, item.valueDiffs.length);
    }
  };
  if (storeMode === 'remote' && window.RemoteSqliteStore && window.DualWriteStorePort) {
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
    // whether a session lives. Asking it costs a request, and on a profile that
    // has never logged in that probe answers 401 twice (session, then the refresh
    // attempt) - which Chrome mirrors into the console as failed resource loads.
    // So a non-secret hint decides whether hosted is promoted at all: sessionId is
    // written on a successful login and nulled by logout. It authenticates nothing;
    // it only records "this profile has hosted state worth asking about". Without
    // it the page stays on legacy storage and the overlay asks for credentials,
    // which is also what the old synchronous token check used to mean. With a
    // stale hint the probe still falls back and reopens the overlay.
    if (ui.sessionId) {
      port = window.DualWriteStorePort.create({
        primary: target,
        secondary: primary,
        seedFrom: 'secondary',
        fallback: primary,
        onObservation: observe,
      });
      window.__dualWrite = port;
      detail = 'remote v4';
      target.open().catch((e) => {
        const code = e && e.code;
        if (code === 'AUTH_REQUIRED' || code === 'AUTH_EXPIRED' || code === 'ORIGIN_DENIED') {
          window.__remoteAuthRequired = true;
        }
      });
    } else {
      window.__remoteAuthRequired = true;
    }
  } else if (storeMode === 'local' && window.LocalSqliteStore && window.DualWriteStorePort) {
    const localOptions = {};
    const localBase = params.get('localBase');
    if (localBase) localOptions.baseUrl = localBase;
    const target = window.LocalSqliteStore.create(localOptions);
    window.__localStore = target;
    port = window.DualWriteStorePort.create({
      primary: target,
      secondary: primary,
      seedFrom: 'secondary',
      fallback: primary,
      onObservation: observe,
    });
    window.__dualWrite = port;
    detail = 'local v4';
  } else if (storeMode === 'v4' && window.BrowserSqliteStore && window.DualWriteStorePort) {
    const target = window.BrowserSqliteStore.create({ profileId: 'local:main' });
    window.__v4Store = target;
    port = window.DualWriteStorePort.create({
      primary: target,
      secondary: primary,
      seedFrom: 'secondary',
      onObservation: observe,
    });
    window.__dualWrite = port;
    detail = 'v4 IndexedDB';
  } else if (storeMode === 'dualwrite' && window.BrowserSqliteStore && window.DualWriteStorePort) {
    const secondary = window.BrowserSqliteStore.create({ profileId: 'local:main' });
    port = window.DualWriteStorePort.create({
      primary,
      secondary,
      onObservation: observe,
    });
    window.__dualWrite = port;
  }
  const runtime = window.IsekaiRuntime.create({
    store: port,
    mode,
    identity: { kind: mode === 'local' ? 'remote-guest' : 'local-guest', guestId: 'local-guest:main' },
    capabilities: {
      persistentStore: true,
      remoteStore: false,
      account: mode === 'local',
      importExport: false,
      plugins: false,
      ai: false,
    },
  });
  runtime.installLegacy({ replace: true, detail });
  window.__isekaiRuntime = runtime;
})();
