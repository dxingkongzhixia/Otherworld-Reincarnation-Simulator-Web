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
  const readRemoteSession = () => {
    try {
      const raw = localStorage.getItem('isekai.remote.session.v1');
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  };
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
    const session = readRemoteSession();
    const remoteBase = params.get('remoteBase') || (session && session.baseUrl) || undefined;
    if (!session || !session.accessToken) {
      window.__remoteAuthRequired = true;
      window.__remoteAuthConfig = { baseUrl: remoteBase || defaultRemoteBase };
    } else {
      const target = window.RemoteSqliteStore.create({
        baseUrl: remoteBase || session.baseUrl,
        accessToken: session.accessToken,
        refreshToken: session.refreshToken,
        onSession: (next) => {
          try {
            const current = readRemoteSession() || {};
            localStorage.setItem('isekai.remote.session.v1', JSON.stringify(Object.assign({}, current, {
              baseUrl: remoteBase || current.baseUrl,
              accessToken: next.accessToken || current.accessToken || null,
              refreshToken: next.refreshToken || current.refreshToken || null,
            })));
          } catch (e) { /* ignore */ }
        },
      });
      window.__remoteStore = target;
      port = window.DualWriteStorePort.create({
        primary: target,
        secondary: primary,
        seedFrom: 'secondary',
        fallback: primary,
        onObservation: observe,
      });
      window.__dualWrite = port;
      detail = 'remote v4';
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
