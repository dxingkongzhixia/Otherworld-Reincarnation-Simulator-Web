/**
 * Store mode resolver (v6; two supported modes only).
 *
 * - `local`: served by the local one-click launcher (`serve.py`) using the
 *   same-origin `/api/v1/store/rpc` (LocalSqliteStore). Loopback hosts stay
 *   local even without a query parameter.
 * - `remote`: hosted server mode (RemoteSqliteStore + login overlay), selected
 *   explicitly with `?store=remote`, or automatically when the page is reached
 *   through a non-loopback http(s) host (so a bare `/index.html` in a hosted
 *   deployment does not fall into local mode). `?store=local` forces local
 *   (for example when the local launcher is intentionally reached via a LAN IP).
 *
 * The old `browser` (file:// IndexedDB) mode and remembered `isekai.store.mode`
 * choices are gone. Any unknown/legacy `?store=` value falls back to `local`.
 * Classic script + IIFE so the file stays a plain script.
 */
(() => {
  const VALID = ['local', 'remote'];

  function isLoopbackHost(hostname) {
    const host = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
    if (host === 'localhost' || host.endsWith('.localhost') || host === '::1'
      || host === '0:0:0:0:0:0:0:1') return true;
    const match = /^127\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
    return !!match && match.slice(1).every((part) => Number(part) <= 255);
  }

  function automaticMode() {
    if (location.protocol !== 'http:' && location.protocol !== 'https:') return 'local';
    return isLoopbackHost(location.hostname) ? 'local' : 'remote';
  }

  function resolve(search) {
    const q = search === undefined ? location.search : search;
    const params = new URLSearchParams(q);
    const explicit = params.get('store');
    if (explicit === 'remote') return 'remote';
    if (explicit !== null) return 'local';
    return automaticMode();
  }

  function defaultMode() {
    return automaticMode();
  }

  window.IsekaiStoreMode = {
    VALID,
    resolve,
    defaultMode,
  };
})();
