/**
 * P5 RuntimeContext: mode + StorePort + StoreCompat bootstrap.
 * Classic script; loaded by web/index.html through runtime-boot.js.
 */
(() => {
  const API_VERSION = 1;
  const CLIENT_VERSION = '0.2.0';
  const SAVE_FORMAT_VERSION = 6;

  function err(code, message) {
    const e = new Error(message || code);
    e.code = code;
    return e;
  }

  function detectMode(store, fallback) {
    if (fallback) return fallback;
    if (typeof window !== 'undefined') {
      if (window.RemoteSqliteStore && store instanceof window.RemoteSqliteStore) return 'hosted';
      if (window.LocalSqliteStore && store instanceof window.LocalSqliteStore) return 'local';
      if (window.BrowserSqliteStore && store instanceof window.BrowserSqliteStore) return 'standalone';
    }
    if (store && store.constructor && /Remote/i.test(store.constructor.name)) return 'hosted';
    if (store && store.constructor && /Local/i.test(store.constructor.name)) return 'local';
    if (store && store.constructor && /Browser/i.test(store.constructor.name)) return 'standalone';
    return 'standalone';
  }

  function defaultCapabilities(mode) {
    return {
      persistentStore: true,
      remoteStore: mode === 'hosted',
      account: mode !== 'standalone',
      importExport: true,
      plugins: true,
      ai: false,
    };
  }

  function RuntimeContext(options) {
    const opts = options || {};
    if (!opts.store) throw err('NOT_OPEN', 'RuntimeContext requires a store');
    this.store = opts.store;
    this.options = opts;
    this.mode = detectMode(opts.store, opts.mode);
    this.apiVersion = API_VERSION;
    this.clientVersion = opts.clientVersion || CLIENT_VERSION;
    this.saveFormatVersion = SAVE_FORMAT_VERSION;
    this.capabilities = Object.assign(defaultCapabilities(this.mode), opts.capabilities || {});
    this.identity = Object.assign({
      kind: this.mode === 'standalone' ? 'local-guest' : 'remote-guest',
      guestId: 'local-guest:main',
    }, opts.identity || {});
    this.logger = opts.logger || { info() {}, warn() {}, error() {} };
    this.status = 'closed';
    this.legacy = null;
    this.compat = null;
  }

  RuntimeContext.prototype.open = async function open() {
    const status = await this.store.open(this.options && this.options.openOptions);
    this.status = 'open';
    this.storeStatus = status;
    return this.toJSON();
  };
  RuntimeContext.prototype.attachCompat = function attachCompat(options) {
    if (this.compat) return this.compat;
    if (!window.StoreCompat) throw err('NOT_OPEN', 'StoreCompat is not loaded');
    this.compat = window.StoreCompat.create(this.store, options || {});
    return this.compat;
  };

  RuntimeContext.prototype.installLegacy = function installLegacy(options) {
    if (this.legacy) return this.legacy;
    if (!window.StoreCompat) throw err('NOT_OPEN', 'StoreCompat is not loaded');
    this.legacy = window.StoreCompat.installLegacy(this.store, Object.assign({
      replace: false,
      detail: this.mode === 'local' ? 'local StorePort' : 'browser StorePort',
    }, options || {}));
    return this.legacy;
  };

  RuntimeContext.prototype.boot = async function boot(options) {
    await this.open();
    this.installLegacy(options);
    this.status = 'open';
    return { context: this.toJSON(), legacy: this.legacy };
  };

  RuntimeContext.prototype.toJSON = function toJSON() {
    return {
      mode: this.mode,
      apiVersion: this.apiVersion,
      clientVersion: this.clientVersion,
      saveFormatVersion: this.saveFormatVersion,
      capabilities: Object.assign({}, this.capabilities),
      identity: Object.assign({}, this.identity),
    };
  };

  RuntimeContext.prototype.flush = async function flush() {
    if (this.legacy && this.legacy.adapter) await this.legacy.adapter.flush();
  };

  RuntimeContext.prototype.close = async function close() {
    await this.flush();
    if (this.store && typeof this.store.close === 'function') await this.store.close();
    this.status = 'closed';
  };

  function create(options) {
    return new RuntimeContext(options);
  }

  function selectStore(mode, options) {
    if (mode === 'standalone') {
      if (!window.BrowserSqliteStore) throw err('NOT_OPEN', 'BrowserSqliteStore is not loaded');
      return window.BrowserSqliteStore.create(options || {});
    }
    if (mode === 'local') {
      if (!window.LocalSqliteStore) throw err('NOT_OPEN', 'LocalSqliteStore is not loaded');
      return window.LocalSqliteStore.create(options || {});
    }
    if (mode === 'hosted') {
      if (!window.RemoteSqliteStore) throw err('NOT_OPEN', 'RemoteSqliteStore is not loaded');
      return window.RemoteSqliteStore.create(options || {});
    }
    throw err('SCHEMA_UNSUPPORTED', 'unsupported runtime mode: ' + mode);
  }

  window.IsekaiRuntime = {
    version: 1,
    API_VERSION,
    CLIENT_VERSION,
    SAVE_FORMAT_VERSION,
    RuntimeContext,
    create,
    selectStore,
    detectMode,
    defaultCapabilities,
  };
})();
