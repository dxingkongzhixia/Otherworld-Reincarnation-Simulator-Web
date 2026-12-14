/**
 * P8 plugin source store: IndexedDB-only plugin code/manifest storage.
 * Not game save data; wired into the page by plugin-entry.js (via
 * plugin-manager.js) and independent of the game save / StorePort.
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
    this.dbPromise = null;
  }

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
    return new Promise((resolve, reject) => {
      const tx = db.transaction(this.storeName, 'readwrite');
      tx.objectStore(this.storeName).put({
        manifest: source.manifest,
        code: source.code || '',
        updatedAt: new Date().toISOString(),
      }, pluginId);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error || new Error('plugin source put failed'));
    });
  };

  PluginSourceStore.prototype.get = async function get(pluginId) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(this.storeName, 'readonly');
      const req = tx.objectStore(this.storeName).get(pluginId);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error || new Error('plugin source get failed'));
    });
  };

  PluginSourceStore.prototype.delete = async function del(pluginId) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(this.storeName, 'readwrite');
      tx.objectStore(this.storeName).delete(pluginId);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error || new Error('plugin source delete failed'));
    });
  };

  PluginSourceStore.prototype.list = async function list() {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(this.storeName, 'readonly');
      const req = tx.objectStore(this.storeName).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error || new Error('plugin source list failed'));
    });
  };

  PluginSourceStore.prototype.clear = async function clear() {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(this.storeName, 'readwrite');
      tx.objectStore(this.storeName).clear();
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error || new Error('plugin source clear failed'));
    });
  };

  PluginSourceStore.create = function create(options) {
    return new PluginSourceStore(options);
  };

  window.PluginSourceStore = PluginSourceStore;
})();
