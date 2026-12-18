/**
 * P8 plugin source store: IndexedDB-only plugin code/manifest storage.
 * Not game save data; wired into the page by plugin-entry.js (via
 * plugin-manager.js) and independent of the game save / StorePort.
 *
 * ADR-0124: sources are namespaced by an optional scope (the login/account or
 * local profile) so two accounts in the same browser origin cannot overwrite
 * each other's plugin code for the same plugin id. Records created before
 * scoping remain readable only for the local scope and are removed on the next
 * scoped put/delete.
 */
(() => {
  const DB_NAME = 'isekai-plugin-sources';
  const STORE = 'sources';
  const VERSION = 1;

  function PluginSourceStore(options) {
    const opts = options || {};
    this.dbName = opts.dbName || DB_NAME;
    this.storeName = opts.storeName || STORE;
    this.version = opts.version || VERSION;
    this.indexedDB = opts.indexedDB || (typeof indexedDB !== 'undefined' ? indexedDB : null);
    this.scope = opts.scope === undefined ? null : opts.scope;
    this.dbPromise = null;
  }

  PluginSourceStore.prototype._scopeValue = function _scopeValue() {
    let value = this.scope;
    if (typeof value === 'function') {
      try { value = value(); } catch (e) { value = ''; }
    }
    return value === null || value === undefined ? '' : String(value);
  };

  PluginSourceStore.prototype._scopePrefix = function _scopePrefix(scopeValue) {
    const value = scopeValue === undefined ? this._scopeValue() : scopeValue;
    return value ? ('scope:' + encodeURIComponent(value) + ':') : '';
  };

  PluginSourceStore.prototype._key = function _key(pluginId) {
    return this._scopePrefix() + String(pluginId);
  };

  PluginSourceStore.prototype.open = function open() {
    if (this.dbPromise) return this.dbPromise;
    if (!this.indexedDB) return Promise.reject(new Error('IndexedDB is unavailable'));
    this.dbPromise = new Promise((resolve, reject) => {
      const req = this.indexedDB.open(this.dbName, this.version);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(this.storeName)) db.createObjectStore(this.storeName);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('plugin source DB open failed'));
    });
    return this.dbPromise;
  };

  PluginSourceStore.prototype.put = async function put(pluginId, source) {
    const db = await this.open();
    const scope = this._scopeValue();
    const key = this._key(pluginId);
    const legacy = scope === 'local' ? String(pluginId) : null;
    return new Promise((resolve, reject) => {
      const tx = db.transaction(this.storeName, 'readwrite');
      const store = tx.objectStore(this.storeName);
      store.put({
        manifest: source.manifest,
        code: source.code || '',
        updatedAt: new Date().toISOString(),
      }, key);
      if (legacy && legacy !== key) store.delete(legacy);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error || new Error('plugin source put failed'));
    });
  };

  PluginSourceStore.prototype.get = async function get(pluginId) {
    const db = await this.open();
    const scope = this._scopeValue();
    const key = this._key(pluginId);
    const legacy = scope === 'local' ? String(pluginId) : null;
    const read = (k) => new Promise((resolve, reject) => {
      const tx = db.transaction(this.storeName, 'readonly');
      const req = tx.objectStore(this.storeName).get(k);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error || new Error('plugin source get failed'));
    });
    const scoped = await read(key);
    if (scoped || !legacy || legacy === key) return scoped;
    return await read(legacy);
  };

  PluginSourceStore.prototype.delete = async function del(pluginId) {
    const db = await this.open();
    const scope = this._scopeValue();
    const key = this._key(pluginId);
    const legacy = scope === 'local' ? String(pluginId) : null;
    return new Promise((resolve, reject) => {
      const tx = db.transaction(this.storeName, 'readwrite');
      const store = tx.objectStore(this.storeName);
      store.delete(key);
      if (legacy && legacy !== key) store.delete(legacy);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error || new Error('plugin source delete failed'));
    });
  };

  PluginSourceStore.prototype.list = async function list() {
    const db = await this.open();
    const prefix = this._scopePrefix();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(this.storeName, 'readonly');
      const out = [];
      const req = tx.objectStore(this.storeName).openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) { resolve(out); return; }
        const key = String(cursor.key);
        if (!prefix || key.indexOf(prefix) === 0) out.push(cursor.value);
        cursor.continue();
      };
      req.onerror = () => reject(req.error || new Error('plugin source list failed'));
    });
  };

  PluginSourceStore.prototype.clear = async function clear() {
    const db = await this.open();
    const prefix = this._scopePrefix();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(this.storeName, 'readwrite');
      const store = tx.objectStore(this.storeName);
      if (!prefix) {
        store.clear();
      } else {
        const req = store.openCursor();
        req.onsuccess = () => {
          const cursor = req.result;
          if (!cursor) return;
          if (String(cursor.key).indexOf(prefix) === 0) cursor.delete();
          cursor.continue();
        };
        req.onerror = () => reject(req.error || new Error('plugin source clear failed'));
      }
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error || new Error('plugin source clear failed'));
    });
  };

  PluginSourceStore.create = function create(options) {
    return new PluginSourceStore(options);
  };

  window.PluginSourceStore = PluginSourceStore;
})();
