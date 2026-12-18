/**
 * Store mode resolver (v6; two supported modes only).
 *
 * - `local`: served by the local one-click launcher (`serve.py`) using the
 *   same-origin `/api/v1/store/rpc` (LocalSqliteStore).
 * - `remote`: hosted server mode, explicitly selected with `?store=remote`
 *   (RemoteSqliteStore + login overlay). The deployed Caddy template redirects
 *   `/` to `/index.html?store=remote`.
 *
 * The old `browser` (file:// IndexedDB) mode and remembered `isekai.store.mode`
 * choices are gone. Any unknown/legacy `?store=` value falls back to `local`.
 * Classic script + IIFE so the file stays a plain script.
 */
(() => {
  const VALID = ['local', 'remote'];

  function resolve(search) {
    const q = search === undefined ? location.search : search;
    const params = new URLSearchParams(q);
    const explicit = params.get('store');
    return explicit === 'remote' ? 'remote' : 'local';
  }

  function defaultMode() {
    return 'local';
  }

  window.IsekaiStoreMode = {
    VALID,
    resolve,
    defaultMode,
  };
})();
