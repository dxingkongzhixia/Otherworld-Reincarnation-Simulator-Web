/**
 * Store mode resolver (v6 schema; v5 stores migrate in place; v1 and v4 storage are gone).
 *
 * The double-click entry (`file://`) defaults to `browser` (BrowserSqliteStore:
 * sql.js + IndexedDB); a served page (`http(s)`) defaults to `local` (same-origin
 * /api/v1/store/rpc mounted by tools/serve.py). `?store=browser|local|remote`
 * overrides; a remembered browser/local choice beats the protocol default.
 *
 * Legacy query/memory values (`v1`, `v4`, `dualwrite`) are ignored and fall
 * back to the protocol default. Classic script + IIFE so file:// works.
 */
(() => {
  const KEY = 'isekai.store.mode';
  const VALID = ['browser', 'local', 'remote'];
  const REMEMBERED = ['browser', 'local'];

  function readRemembered() {
    try { return localStorage.getItem(KEY); } catch (e) { return null; }
  }

  function defaultMode() {
    return location.protocol === 'file:' ? 'browser' : 'local';
  }

  function resolve(search, remembered) {
    const q = search === undefined ? location.search : search;
    const params = new URLSearchParams(q);
    const explicit = params.get('store');
    if (explicit && VALID.indexOf(explicit) >= 0) return explicit;
    const mode = remembered === undefined ? readRemembered() : remembered;
    if (REMEMBERED.indexOf(mode) >= 0) return mode;
    return defaultMode();
  }

  window.IsekaiStoreMode = {
    KEY,
    VALID,
    resolve,
    defaultMode,
    readRemembered,
  };
})();
