/**
 * Store mode resolver (v5; v1 legacy storage removed).
 *
 * The double-click entry (`file://`) defaults to v4 browser storage (sql.js +
 * IndexedDB); a served page (`http(s)`) defaults to `local` (same-origin
 * /api/v1/store/rpc mounted by tools/serve.py). `?store=v4|local|remote`
 * overrides; a remembered v4/local choice beats the protocol default.
 *
 * This single resolver is used by runtime-boot.js and tests. Legacy values
 * (`v1`, `dualwrite`) are ignored and fall back to the protocol default.
 * Classic script + IIFE so the page still works from file://.
 */
(() => {
  const KEY = 'isekai.store.mode';
  const VALID = ['v4', 'local', 'remote'];
  const REMEMBERED = ['v4', 'local'];

  function readRemembered() {
    try { return localStorage.getItem(KEY); } catch (e) { return null; }
  }

  function defaultMode() {
    return location.protocol === 'file:' ? 'v4' : 'local';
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
