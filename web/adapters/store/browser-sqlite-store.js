/**
 * BrowserSqliteStore: StorePort over sql.js + IndexedDB.
 * Classic script; loaded by web/index.html only for `?dualwrite=1` observation.
 *
 * WASM must be supplied as embedded bytes:
 *   window.__ISEKAI_SQL_WASM_BASE64__ (from web/vendor/sql.js/sql-wasm-base64.js)
 * or options.wasmBinary / options.sqlJs.
 *
 * This store never fetches sql-wasm.wasm from file://; P0-2 proved that fails.
 */
(() => {
  const DB_NAME = 'isekai-wasm-v2';
  const DB_VERSION = 1;
  const DATABASES = 'databases';
  const META = 'meta';
  const CORE = window.IsekaiSqliteCore;

  function err(code, message, details) {
    const e = new Error(message || code);
    e.code = code;
    if (details) e.details = details;
    return e;
  }

  function now() {
    return new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  }

  function base64ToU8(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function asU8(value) {
    if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    if (value instanceof ArrayBuffer) return new Uint8Array(value);
    if (Array.isArray(value)) return Uint8Array.from(value);
    return new Uint8Array(0);
  }

  async function hashBytes(bytes) {
    const u8 = asU8(bytes);
    if (globalThis.crypto && crypto.subtle) {
      try {
        const digest = await crypto.subtle.digest('SHA-256', u8);
        return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
      } catch (e) { /* fallback */ }
    }
    let h = 2166136261;
    for (let i = 0; i < u8.length; i++) {
      h ^= u8[i];
      h = Math.imul(h, 16777619) >>> 0;
    }
    return 'fnv1a:' + h.toString(16) + ':' + u8.length;
  }

  function openIdb() {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(err('NOT_OPEN', 'IndexedDB is unavailable'));
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(DATABASES)) db.createObjectStore(DATABASES);
        if (!db.objectStoreNames.contains(META)) db.createObjectStore(META);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(mapIdbError(req.error));
    });
  }

  function mapIdbError(error) {
    if (!error) return err('IO_ERROR', 'IndexedDB error');
    if (error.name === 'QuotaExceededError') return err('QUOTA_EXCEEDED', 'IndexedDB quota exceeded');
    return err('IO_ERROR', error.message || String(error));
  }

  function idbGet(db, store, key) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, 'readonly');
      const req = tx.objectStore(store).get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(mapIdbError(req.error));
    });
  }

  function idbDelete(db, store, key) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(mapIdbError(tx.error));
    });
  }

  function BrowserSqliteStore(options) {
    this.options = options || {};
    this.profileId = this.options.profileId || 'local:main';
    this.guestId = this.options.guestId || 'local-guest:main';
    this.status = 'closed';
    this.db = null;
    this.idb = null;
    this.SQL = null;
    this.revision = 0;
    this.lastMeta = null;
  }

  BrowserSqliteStore.prototype._initSql = async function _initSql() {
    if (this.SQL) return this.SQL;
    if (this.options.sqlJs) {
      this.SQL = this.options.sqlJs;
      return this.SQL;
    }
    if (typeof globalThis.initSqlJs !== 'function') {
      throw err('NOT_OPEN', 'initSqlJs is not loaded (include sql-wasm.js)');
    }
    let wasmBinary = this.options.wasmBinary;
    if (!wasmBinary) {
      const b64 = this.options.wasmBase64 ||
        (typeof window !== 'undefined' && typeof window.__ISEKAI_SQL_WASM_BASE64__ === 'string'
          ? window.__ISEKAI_SQL_WASM_BASE64__
          : null);
      if (!b64) throw err('NOT_OPEN', 'embedded SQLite WASM bytes are missing');
      wasmBinary = base64ToU8(b64).buffer;
    }
    this.SQL = await globalThis.initSqlJs({ wasmBinary });
    return this.SQL;
  };

  BrowserSqliteStore.prototype._schemaSql = function _schemaSql() {
    const sql = this.options.schemaSql ||
      (typeof window !== 'undefined' ? window.__ISEKAI_SCHEMA_V4__ : null);
    if (!sql) throw err('NOT_OPEN', 'schema-v4 SQL is missing');
    return sql;
  };

  BrowserSqliteStore.prototype._metaKey = function _metaKey() {
    return this.profileId;
  };

  BrowserSqliteStore.prototype._pendingKey = function _pendingKey() {
    return 'pending:' + this.profileId;
  };

  BrowserSqliteStore.prototype._loadStored = async function _loadStored() {
    this.idb = this.idb || await openIdb();
    const pendingKey = this._pendingKey();
    const pending = await idbGet(this.idb, DATABASES, pendingKey);
    const pendingMeta = await idbGet(this.idb, META, pendingKey);
    if (pending) {
      const u8 = asU8(pending);
      const hash = await hashBytes(u8);
      if (pendingMeta && pendingMeta.byteLength === u8.length && pendingMeta.sha256 === hash) {
        await new Promise((resolve, reject) => {
          const tx = this.idb.transaction([DATABASES, META], 'readwrite');
          tx.objectStore(DATABASES).put(u8, this.profileId);
          tx.objectStore(META).put(Object.assign({}, pendingMeta, { promotedAt: now() }), this.profileId);
          tx.objectStore(DATABASES).delete(pendingKey);
          tx.objectStore(META).delete(pendingKey);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(mapIdbError(tx.error));
        });
      } else {
        await idbDelete(this.idb, DATABASES, pendingKey);
        await idbDelete(this.idb, META, pendingKey);
      }
    }
    const bytes = await idbGet(this.idb, DATABASES, this.profileId);
    const meta = await idbGet(this.idb, META, this.profileId);
    return { bytes: bytes ? asU8(bytes) : null, meta: meta || null };
  };

  BrowserSqliteStore.prototype._persist = async function _persist() {
    this.idb = this.idb || await openIdb();
    const bytes = this.db.export();
    const revision = CORE.getStatus(this.db, this.profileId).revision;
    const meta = {
      schemaVersion: 4,
      revision,
      byteLength: bytes.length,
      sha256: await hashBytes(bytes),
      updatedAt: now(),
    };
    this.revision = revision;
    this.lastMeta = meta;
    const pendingKey = this._pendingKey();
    await new Promise((resolve, reject) => {
      const tx = this.idb.transaction([DATABASES, META], 'readwrite');
      tx.objectStore(DATABASES).put(bytes, pendingKey);
      tx.objectStore(META).put(meta, pendingKey);
      tx.objectStore(DATABASES).put(bytes, this.profileId);
      tx.objectStore(META).put(meta, this.profileId);
      tx.objectStore(DATABASES).delete(pendingKey);
      tx.objectStore(META).delete(pendingKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(mapIdbError(tx.error));
    });
    return meta;
  };

  BrowserSqliteStore.prototype._checkSchema = function _checkSchema(db) {
    const row = CORE.q1(db, "SELECT value FROM schema_meta WHERE key = 'schema_version'");
    if (!row) throw err('MIGRATION_REQUIRED', 'database has no schema_version');
    if (row.value !== '4') throw err('MIGRATION_REQUIRED', 'database schema is not v4: ' + row.value);
  };

  BrowserSqliteStore.prototype.open = async function open(options) {
    if (this.status === 'open') return this.getStatus();
    this.options = Object.assign({}, this.options, options || {});
    if (this.options.profileId) this.profileId = this.options.profileId;
    if (this.options.guestId) this.guestId = this.options.guestId;
    this.status = 'opening';
    try {
      await this._initSql();
      const stored = await this._loadStored();
      let created = false;
      if (stored.bytes && stored.bytes.length) {
        try {
          this.db = new this.SQL.Database(stored.bytes);
        } catch (e) {
          throw err('CORRUPT_DATABASE', 'cannot open stored database: ' + e.message);
        }
        this._checkSchema(this.db);
        this._migrateColumns();
      } else {
        this.db = new this.SQL.Database();
        this.db.exec('PRAGMA foreign_keys = ON');
        this.db.exec(this._schemaSql());
        CORE.run(this.db, "INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('schema_version', '4')");
        CORE.run(this.db, "INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('store_kind', 'browser')");
        CORE.run(this.db, "INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('created_at', ?)", [now()]);
        CORE.run(this.db, "INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('updated_at', ?)", [now()]);
        created = true;
      }
      CORE.ensureProfile(this.db, this.profileId, this.guestId, this.options.displayName || 'local');
      this.revision = CORE.getStatus(this.db, this.profileId).revision;
      if (created) await this._persist();
      this.status = 'open';
      return this.getStatus();
    } catch (e) {
      this.status = 'error';
      this.lastError = e;
      throw e;
    }
  };

  BrowserSqliteStore.prototype._migrateColumns = function _migrateColumns() {
    // Older IndexedDB saves were created before bond_roles.gift_number existed.
    try {
      const info = this.db.exec("PRAGMA table_info('bond_roles')");
      const cols = info[0] ? info[0].values.map((v) => String(v[1])) : [];
      if (cols.length && cols.indexOf('gift_number') < 0) {
        this.db.exec('ALTER TABLE bond_roles ADD COLUMN gift_number INTEGER NOT NULL DEFAULT 5');
      }
      const pinfo = this.db.exec("PRAGMA table_info('profile_state')");
      const pcols = pinfo[0] ? pinfo[0].values.map((v) => String(v[1])) : [];
      if (pcols.length && pcols.indexOf('un_used_time') < 0) {
        this.db.exec("ALTER TABLE profile_state ADD COLUMN un_used_time TEXT NOT NULL DEFAULT ''");
      }
      if (pcols.length && pcols.indexOf('event_votes_json') < 0) {
        this.db.exec("ALTER TABLE profile_state ADD COLUMN event_votes_json TEXT NOT NULL DEFAULT '{}'");
      }
    } catch (e) { /* schema already migrated or table missing */ }
  };

  BrowserSqliteStore.prototype._core = function _core() {
    if (this.status !== 'open' || !this.db) throw err('NOT_OPEN', 'BrowserSqliteStore is not open');
    return CORE;
  };

  BrowserSqliteStore.prototype.loadSnapshot = async function loadSnapshot() {
    this._core();
    return CORE.snapshot(this.db, this.profileId);
  };

  BrowserSqliteStore.prototype.commitCheckpoint = async function commitCheckpoint(input) {
    this._core();
    const result = CORE.commitCheckpoint(this.db, Object.assign({ profileId: this.profileId }, input || {}));
    await this._persist();
    return result;
  };

  BrowserSqliteStore.prototype.recordLife = async function recordLife(input) {
    this._core();
    const result = CORE.recordLife(this.db, Object.assign({ profileId: this.profileId }, input || {}));
    await this._persist();
    return result;
  };

  BrowserSqliteStore.prototype.collectAwardBall = async function collectAwardBall(input) {
    this._core();
    const result = CORE.collectAwardBall(this.db, Object.assign({ profileId: this.profileId }, input || {}));
    await this._persist();
    return result;
  };

  BrowserSqliteStore.prototype.clearRun = async function clearRun(input) {
    this._core();
    const result = CORE.clearRun(this.db, Object.assign({ profileId: this.profileId }, input || {}));
    await this._persist();
    return result;
  };

  BrowserSqliteStore.prototype.listLives = async function listLives(options) {
    this._core();
    return CORE.listLives(this.db, this.profileId, options || {});
  };

  BrowserSqliteStore.prototype.loadLife = async function loadLife(lifeId) {
    this._core();
    return CORE.loadLife(this.db, lifeId);
  };

  BrowserSqliteStore.prototype.loadPluginState = async function loadPluginState(pluginId) {
    this._core();
    return CORE.loadPluginState(this.db, this.profileId, pluginId);
  };

  BrowserSqliteStore.prototype.savePluginState = async function savePluginState(pluginId, state, options) {
    this._core();
    const result = CORE.savePluginState(this.db, this.profileId, pluginId, state, options || {});
    await this._persist();
    return result;
  };

  BrowserSqliteStore.prototype.exportBundle = async function exportBundle() {
    this._core();
    return this.db.export();
  };

  BrowserSqliteStore.prototype.importBundle = async function importBundle(bundle) {
    await this._initSql();
    const bytes = asU8(bundle);
    if (!bytes.length) throw err('VALIDATION_FAILED', 'empty import bundle');
    let next;
    try {
      next = new this.SQL.Database(bytes);
    } catch (e) {
      throw err('CORRUPT_DATABASE', 'cannot open import bundle: ' + e.message);
    }
    try {
      this._checkSchema(next);
      const integrity = CORE.q1(next, 'PRAGMA integrity_check');
      const value = integrity ? Object.values(integrity)[0] : null;
      if (value !== 'ok') throw err('CORRUPT_DATABASE', 'import integrity_check failed');
      CORE.ensureProfile(next, this.profileId, this.guestId, this.options.displayName || 'local');
    } catch (e) {
      try { next.close(); } catch (closeError) { /* ignore */ }
      throw e;
    }
    if (this.db) {
      try { this.db.close(); } catch (closeError) { /* ignore */ }
    }
    this.db = next;
    this.status = 'open';
    await this._persist();
    return { ok: true, snapshot: CORE.snapshot(this.db, this.profileId) };
  };

  BrowserSqliteStore.prototype.getStatus = function getStatus() {
    let revision = this.revision;
    if (this.db && this.status === 'open') {
      try { revision = CORE.getStatus(this.db, this.profileId).revision; } catch (e) { /* ignore */ }
    }
    return {
      status: this.status,
      backend: 'browser-sqlite',
      profileId: this.profileId,
      revision,
      persistence: 'indexeddb',
      lastMeta: this.lastMeta,
    };
  };

  BrowserSqliteStore.prototype.capabilities = function capabilities() {
    return {
      persistentStore: true,
      remoteStore: false,
      account: false,
      importExport: true,
      plugins: true,
      ai: false,
    };
  };

  BrowserSqliteStore.prototype.flush = async function flush() {
    if (this.status === 'open' && this.db) return this._persist();
    return null;
  };

  BrowserSqliteStore.prototype.close = async function close() {
    if (this.db) {
      try { this.db.close(); } catch (e) { /* ignore */ }
    }
    this.db = null;
    this.status = 'closed';
  };

  BrowserSqliteStore.create = function create(options) {
    return new BrowserSqliteStore(options);
  };

  window.BrowserSqliteStore = BrowserSqliteStore;
})();
