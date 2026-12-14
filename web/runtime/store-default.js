/**
 * Store mode resolver (ADR-0057, extended by ADR-0061).
 *
 * The double-click entry (`file://`) defaults to v4 (sql.js + IndexedDB), the
 * frozen v2 target storage for standalone mode. A served page (`http(s)://`)
 * defaults to `local`: LocalSqliteStore against the v4 store RPC, which
 * tools/serve.py now mounts on the same origin (ADR-0061) so `python
 * tools/serve.py` is still a one-command local start. The v1 native SQLite path
 * behind that server stays reachable through the explicit `?store=v1` entry.
 *
 * This single resolver is used by both web/index.html (which decides whether to
 * load the sql.js adapters) and web/runtime/runtime-boot.js (which decides which
 * StorePort is primary), so the two can never drift apart.
 *
 * Precedence: explicit ?store= > ?dualwrite=1 > remembered choice > protocol default.
 *
 * Classic script + IIFE: the page must keep working from file://.
 */
(() => {
  const KEY = 'isekai.store.mode';
  const VALID = ['v1', 'v4', 'local', 'remote'];

  function readRemembered() {
    try { return localStorage.getItem(KEY); } catch (e) { return null; }
  }

  // resolve() has already consumed any explicit or observation mode; this is only
  // the untouched-page default. http(s) has had `local` promoted from an explicit
  // entry to the default (ADR-0061); keep `file://` on v4.
  function defaultMode() {
    return location.protocol === 'file:' ? 'v4' : 'local';
  }

  function resolve(search, remembered) {
    const q = search === undefined ? location.search : search;
    const params = new URLSearchParams(q);
    const explicit = params.get('store');
    if (explicit && VALID.indexOf(explicit) >= 0) return explicit;
    if (params.get('dualwrite') === '1') return 'dualwrite';
    const mode = remembered === undefined ? readRemembered() : remembered;
    // A remembered choice — either direction — beats the protocol default.
    if (mode === 'v1' || mode === 'v4') return mode;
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
