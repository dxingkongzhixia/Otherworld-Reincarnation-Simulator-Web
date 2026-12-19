/**
 * ADR-0125 M2: PluginLibrary — account/mode-scoped immutable plugin package store.
 *
 * Independent IndexedDB database (isekai-plugin-library-v2); never reads/writes the
 * legacy plugin_state or isekai-plugin-sources. Packages are stored by
 * (scope, pluginId, version) with immutable file blobs; enablement/permissions/storage
 * live in a separate plugin record so switching saves never changes installed plugins.
 *
 * Classic script + IIFE. IndexedDB can be injected for tests.
 */
(() => {
  const C = (typeof window !== 'undefined' && window.IsekaiExtensionContract) || null;
  const Loader = (typeof window !== 'undefined' && window.IsekaiPackageLoader) || null;
  if (!C || !Loader) throw new Error('extension contract.js and package-loader.js must load before library.js');

  const DB_NAME = 'isekai-plugin-library-v2';
  const DB_VERSION = 1;

  function libError(code, message, details) {
    const err = new Error(message || code);
    err.code = code || 'PLUGIN_LIBRARY_ERROR';
    if (details && typeof details === 'object') err.details = details;
    return err;
  }

  function requestPromise(req) {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('IndexedDB request failed'));
    });
  }

  function txDone(tx) {
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed'));
      tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
    });
  }

  function isQuotaError(error) {
    return !!error && (error.name === 'QuotaExceededError' || error.code === 22 ||
      String(error.message || '').toLowerCase().includes('quota'));
  }

  function bytesOfUtf8(text) {
    return new TextEncoder().encode(text).length;
  }

  function recordKey(scope, pluginId, version) {
    return `${scope}|${pluginId}${version === undefined ? '' : '|' + version}`;
  }

  function toArrayBuffer(u8) {
    if (u8 instanceof ArrayBuffer) return u8.slice(0);
    return u8.buffer.slice(u8.byteOffset || 0, (u8.byteOffset || 0) + u8.byteLength);
  }

  function highestVersion(versions) {
    const list = (versions || []).slice();
    list.sort((a, b) => {
      try { return C.compareSemver(b, a); } catch (e) { return String(b).localeCompare(String(a)); }
    });
    return list[0] || null;
  }

  /**
   * Resolve the canonical library scope. local mode -> 'local'; hosted only after a
   * remote account exists -> 'remote:<guestId|displayName>'; hosted unauthenticated -> null
   * (must not write a guest plugin library).
   */
  function resolveScope(runtime, remoteStore) {
    const remote = remoteStore || (typeof window !== 'undefined' && window.__remoteStore) || null;
    if (remote && remote.account && remote.authenticated !== false) {
      const who = remote.account.guestId || remote.account.displayName || '';
      if (who) return 'remote:' + String(who);
    }
    const rt = runtime || (typeof window !== 'undefined' && window.__isekaiRuntime) || null;
    if (rt && (rt.mode === 'hosted' || rt.mode === 'remote')) return null;
    return 'local';
  }

  class PluginLibrary {
    constructor(options) {
      const opts = options || {};
      this.scope = String(opts.scope || '').trim();
      if (!this.scope) throw libError('PLUGIN_LIBRARY_ERROR', 'PluginLibrary requires a scope');
      this.dbName = opts.dbName || DB_NAME;
      this.idbFactory = opts.indexedDB || null;
      this._db = null;
      this._opening = null;
      this._listeners = new Set();
      this._scopePrefix = this.scope + '|';
    }

    _factory() {
      const f = this.idbFactory || (typeof indexedDB !== 'undefined' ? indexedDB : (typeof window !== 'undefined' ? window.indexedDB : null));
      if (!f) throw libError('PLUGIN_LIBRARY_ERROR', 'IndexedDB is unavailable');
      return f;
    }

    async open() {
      if (this._db) return this;
      if (!this._opening) {
        const factory = this._factory();
        this._opening = new Promise((resolve, reject) => {
          let req;
          try {
            req = factory.open(this.dbName, DB_VERSION);
          } catch (error) {
            reject(error);
            return;
          }
          req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains('packages')) db.createObjectStore('packages', { keyPath: 'key' });
            if (!db.objectStoreNames.contains('plugins')) db.createObjectStore('plugins', { keyPath: 'key' });
          };
          req.onsuccess = () => {
            const db = req.result;
            this._db = db;
            db.onversionchange = () => { try { db.close(); } catch (e) { /* ignore */ } this._db = null; };
            resolve(this);
          };
          req.onerror = () => reject(libError('PLUGIN_LIBRARY_ERROR', 'could not open PluginLibrary database: ' + (req.error && req.error.message || 'unknown')));
          req.onblocked = () => reject(libError('PLUGIN_LIBRARY_ERROR', 'PluginLibrary database is blocked'));
        }).catch((error) => {
          this._opening = null;
          if (isQuotaError(error)) throw libError('PLUGIN_STORAGE_QUOTA_EXCEEDED', 'PluginLibrary open hit the browser storage quota');
          if (error && error.code) throw error;
          throw libError('PLUGIN_LIBRARY_ERROR', error && error.message ? error.message : 'PluginLibrary open failed');
        });
      }
      await this._opening;
      return this;
    }

    async _withStore(storeNames, mode, fn) {
      await this.open();
      const db = this._db;
      if (!db) throw libError('PLUGIN_LIBRARY_ERROR', 'PluginLibrary database is closed');
      return new Promise((resolve, reject) => {
        let tx;
        try {
          tx = db.transaction(storeNames, mode);
        } catch (error) {
          reject(error);
          return;
        }
        let result;
        let fnError = null;
        try {
          result = fn(tx);
        } catch (error) {
          fnError = error;
          try { tx.abort(); } catch (e) { /* ignore */ }
        }
        if (fnError) {
          reject(fnError);
          return;
        }
        tx.oncomplete = () => resolve(result);
        tx.onerror = () => {
          const error = tx.error;
          if (isQuotaError(error)) reject(libError('PLUGIN_STORAGE_QUOTA_EXCEEDED', 'plugin library storage quota exceeded'));
          else reject(libError('PLUGIN_LIBRARY_ERROR', error && error.message ? error.message : 'PluginLibrary transaction failed'));
        };
        tx.onabort = () => {
          const error = tx.error;
          if (isQuotaError(error)) reject(libError('PLUGIN_STORAGE_QUOTA_EXCEEDED', 'plugin library storage quota exceeded'));
          else reject(fnError || libError('PLUGIN_LIBRARY_ERROR', error && error.message ? error.message : 'PluginLibrary transaction aborted'));
        };
      });
    }

    _emit(event) {
      for (const listener of Array.from(this._listeners)) {
        try { listener(Object.assign({ scope: this.scope }, event)); } catch (e) { /* listeners must not break storage */ }
      }
    }

    subscribe(listener) {
      if (typeof listener !== 'function') return () => {};
      this._listeners.add(listener);
      return () => this._listeners.delete(listener);
    }

    async _readAll(storeName, predicate) {
      return this._withStore([storeName], 'readonly', (tx) => {
        const req = tx.objectStore(storeName).getAll();
        const out = [];
        req.onsuccess = () => {
          for (const value of req.result || []) {
            if (!value || value.scope !== this.scope) continue;
            if (!predicate || predicate(value)) out.push(value);
          }
        };
        return out;
      });
    }

    async _getOne(storeName, key) {
      return this._withStore([storeName], 'readonly', (tx) => {
        const box = { value: null };
        const req = tx.objectStore(storeName).get(key);
        req.onsuccess = () => { box.value = req.result || null; };
        return box;
      }).then((box) => box.value);
    }

    async listPlugins() {
      const list = await this._readAll('plugins');
      list.sort((a, b) => String(a.pluginId).localeCompare(String(b.pluginId)));
      return list.map((p) => Object.assign({}, p, { versions: (p.versions || []).slice().sort((a, b) => C.compareSemver(b, a)) }));
    }

    async getPlugin(pluginId) {
      return this._getOne('plugins', recordKey(this.scope, String(pluginId)));
    }

    async getPackage(pluginId, version) {
      const plugin = await this.getPlugin(pluginId);
      const ver = version || (plugin && plugin.activeVersion);
      if (!ver) return null;
      return this._getOne('packages', recordKey(this.scope, String(pluginId), ver));
    }

    /** Descriptor + worlds for the active version (no blobs). */
    async getSummary(pluginId) {
      const plugin = await this.getPlugin(pluginId);
      if (!plugin) return null;
      const pkg = await this.getPackage(pluginId, plugin.activeVersion);
      return {
        plugin,
        package: pkg ? {
          manifest: pkg.descriptor.manifest,
          files: pkg.descriptor.files,
          packageSha256: pkg.packageSha256,
          packageBytes: pkg.packageBytes,
          totalBytes: pkg.totalBytes,
          version: pkg.version,
          worlds: pkg.worlds,
        } : null,
      };
    }

    async listWorlds() {
      const plugins = await this.listPlugins();
      const out = [];
      for (const plugin of plugins) {
        if (!plugin.enabled || !plugin.activeVersion) continue;
        const pkg = await this.getPackage(plugin.pluginId, plugin.activeVersion);
        if (!pkg) continue;
        for (const w of pkg.worlds || []) {
          out.push({
            kind: 'plugin',
            id: w.worldId,
            localId: w.localId,
            entry: w.entry,
            pluginId: plugin.pluginId,
            pluginName: plugin.name || pkg.descriptor.manifest.name,
            pluginVersion: pkg.version,
            apiVersion: pkg.apiVersion,
            manifest: pkg.descriptor.manifest,
            randomSelectable: w.entry.randomSelectable !== false,
            order: typeof w.entry.order === 'number' ? w.entry.order : 1000,
          });
        }
      }
      out.sort((a, b) => (a.order - b.order) || String(a.id).localeCompare(String(b.id)));
      return out;
    }

    async install(input, options) {
      const opts = options || {};
      const parsed = await Loader.parsePackage(input);
      const manifest = parsed.descriptor.manifest;
      const pluginId = manifest.id;
      const version = manifest.version;
      const pluginKey = recordKey(this.scope, pluginId);
      const pkgKey = recordKey(this.scope, pluginId, version);
      const now = new Date().toISOString();
      let outcome;
      try {
        outcome = await this._withStore(['packages', 'plugins'], 'readwrite', (tx) => {
          const packages = tx.objectStore('packages');
          const plugins = tx.objectStore('plugins');
          const box = { value: null, existingHash: null, created: false, idempotent: false, error: null };
          const getReq = packages.get(pkgKey);
          getReq.onsuccess = () => {
            const existing = getReq.result || null;
            if (existing) {
              if (existing.packageSha256 !== parsed.descriptor.packageSha256) {
                box.error = libError('PLUGIN_PACKAGE_CONFLICT',
                  `version ${version} of ${pluginId} is already installed with different content; publish a new version instead`);
                return;
              }
              box.idempotent = true;
              box.value = existing;
              return;
            }
            const blobs = parsed.descriptor.files.map((f) => ({
              path: f.path, mime: f.mime, data: toArrayBuffer(parsed.contents.get(f.path)),
            }));
            const record = {
              key: pkgKey,
              scope: this.scope,
              pluginId,
              version,
              apiVersion: parsed.descriptor.apiVersion,
              packageSha256: parsed.descriptor.packageSha256,
              packageBytes: parsed.descriptor.packageBytes,
              totalBytes: parsed.descriptor.totalBytes,
              descriptor: parsed.descriptor,
              worlds: parsed.worlds,
              files: blobs,
              installedAt: now,
            };
            packages.put(record);
            const pluginReq = plugins.get(pluginKey);
            pluginReq.onsuccess = () => {
              const existingPlugin = pluginReq.result || null;
              const versions = existingPlugin ? (existingPlugin.versions || []).slice() : [];
              if (versions.indexOf(version) < 0) versions.push(version);
              versions.sort((a, b) => C.compareSemver(b, a));
              const recordPlugin = existingPlugin ? Object.assign({}, existingPlugin) : {
                key: pluginKey,
                scope: this.scope,
                pluginId,
                enabled: false,
                activeVersion: version,
                grantedPermissions: [],
                storage: {},
                createdAt: now,
                  versions: [],
              };
              recordPlugin.versions = versions;
              if (!recordPlugin.activeVersion) recordPlugin.activeVersion = version;
              if (!existingPlugin || recordPlugin.activeVersion === version) recordPlugin.name = manifest.name;
              recordPlugin.version = recordPlugin.activeVersion;
              recordPlugin.apiVersion = 2;
              recordPlugin.updatedAt = now;
              plugins.put(recordPlugin);
              box.created = !existingPlugin;
              box.value = record;
            };
            pluginReq.onerror = () => { box.error = pluginReq.error; };
          };
          getReq.onerror = () => { box.error = getReq.error; };
          return box;
        });
      } catch (error) {
        if (error && error.code) throw error;
        throw libError(isQuotaError(error) ? 'PLUGIN_STORAGE_QUOTA_EXCEEDED' : 'PLUGIN_LIBRARY_ERROR', error && error.message ? error.message : 'install failed');
      }
      if (outcome.error) {
        if (outcome.error.code) throw outcome.error;
        throw libError('PLUGIN_LIBRARY_ERROR', outcome.error.message || 'install failed');
      }
      if (!outcome.idempotent) this._emit({ type: outcome.created ? 'installed' : 'version-installed', pluginId, version });
      return { pluginId, version, idempotent: !!outcome.idempotent, created: !!outcome.created };
    }

    async _updatePlugin(pluginId, updater) {
      const key = recordKey(this.scope, String(pluginId));
      let event = null;
      await this._withStore(['plugins'], 'readwrite', (tx) => {
        const store = tx.objectStore('plugins');
        const req = store.get(key);
        req.onsuccess = () => {
          const current = req.result || null;
          if (!current) { event = { error: libError('PLUGIN_NOT_INSTALLED', 'plugin is not installed: ' + pluginId) }; return; }
          const next = Object.assign({}, current);
          const result = updater(next);
          if (result && result.error) { event = result; return; }
          next.updatedAt = new Date().toISOString();
          store.put(next);
          event = { type: result && result.event ? result.event : 'changed', plugin: next };
        };
      });
      if (event && event.error) throw event.error;
      if (event && event.type) this._emit({ type: event.type, pluginId: String(pluginId) });
      return event ? event.plugin : null;
    }

    async grantPermissions(pluginId, permissions) {
      const plugin = await this.getPlugin(pluginId);
      if (!plugin) throw libError('PLUGIN_NOT_INSTALLED', 'plugin is not installed: ' + pluginId);
      const pkg = await this.getPackage(pluginId, plugin.activeVersion);
      if (!pkg) throw libError('PLUGIN_WORLD_NOT_FOUND', 'plugin package is missing');
      const declared = pkg.descriptor.manifest.permissions || [];
      if (!Array.isArray(permissions) || new Set(permissions).size !== permissions.length) {
        throw libError('PLUGIN_PERMISSION_DENIED', 'permissions must be a unique array');
      }
      for (const p of permissions) {
        if (declared.indexOf(p) < 0) throw libError('PLUGIN_PERMISSION_DENIED', `permission was not declared: ${p}`);
      }
      return this._updatePlugin(pluginId, (next) => {
        next.grantedPermissions = permissions.slice();
        return { event: 'permissions-changed' };
      });
    }

    async enable(pluginId, options) {
      const opts = options || {};
      const plugin = await this.getPlugin(pluginId);
      if (!plugin) throw libError('PLUGIN_NOT_INSTALLED', 'plugin is not installed: ' + pluginId);
      const version = opts.version || plugin.activeVersion || highestVersion(plugin.versions);
      const pkg = await this.getPackage(pluginId, version);
      if (!pkg) throw libError('PLUGIN_VERSION_INCOMPATIBLE', 'package version is missing: ' + String(version));
      const declared = pkg.descriptor.manifest.permissions || [];
      let requestedGrants = null;
      if (opts.permissions !== undefined) {
        if (!Array.isArray(opts.permissions) || new Set(opts.permissions).size !== opts.permissions.length) {
          throw libError('PLUGIN_PERMISSION_DENIED', 'permissions must be a unique array');
        }
        for (const p of opts.permissions) {
          if (declared.indexOf(p) < 0) throw libError('PLUGIN_PERMISSION_DENIED', `permission was not declared by version ${version}: ${p}`);
        }
        requestedGrants = opts.permissions.slice();
      }
      // Validate against the TARGET version's manifest, not the currently active one:
      // enabling/switching to v1.2 with its newly declared permission is a single
      // consenting operation that never runs v1.2 with the old v1.0 grant set.
      const granted = requestedGrants || (plugin.grantedPermissions || []).slice();
      for (const p of declared) {
        if (granted.indexOf(p) < 0) throw libError('PLUGIN_PERMISSION_DENIED', `permission has not been granted: ${p}`);
      }
      return this._updatePlugin(pluginId, (next) => {
        if (requestedGrants) next.grantedPermissions = requestedGrants.slice();
        next.enabled = true;
        next.activeVersion = version;
        next.name = pkg.descriptor.manifest.name || next.name;
        return { event: 'enabled' };
      });
    }

    async disable(pluginId) {
      return this._updatePlugin(pluginId, (next) => {
        next.enabled = false;
        return { event: 'disabled' };
      });
    }

    async activate(pluginId, version) {
      const plugin = await this.getPlugin(pluginId);
      if (!plugin) throw libError('PLUGIN_NOT_INSTALLED', 'plugin is not installed: ' + pluginId);
      if (!(plugin.versions || []).includes(version)) throw libError('PLUGIN_VERSION_INCOMPATIBLE', 'version is not installed: ' + String(version));
      const pkg = await this.getPackage(pluginId, version);
      if (!pkg) throw libError('PLUGIN_VERSION_INCOMPATIBLE', 'package version is missing');
      // Switching an enabled plugin to a version with newly declared permissions must
      // not silently inherit the old grants. Fail before the atomic update: the old
      // activeVersion stays live and the user can re-consent via enable(version).
      const declared = pkg.descriptor.manifest.permissions || [];
      const granted = plugin.grantedPermissions || [];
      if (plugin.enabled) {
        for (const p of declared) {
          if (granted.indexOf(p) < 0) {
            throw libError('PLUGIN_PERMISSION_DENIED', `new version ${version} requires ungranted permission ${p}; grant permissions by enabling that version`);
          }
        }
      }
      return this._updatePlugin(pluginId, (next) => {
        next.activeVersion = version;
        next.name = pkg.descriptor.manifest.name || next.name;
        return { event: 'activated' };
      });
    }

    async uninstall(pluginId, version) {
      const key = recordKey(this.scope, String(pluginId));
      const pkgKey = version ? recordKey(this.scope, String(pluginId), version) : null;
      const current = await this.getPlugin(pluginId);
      if (!current) return false;
      if (version && !(current.versions || []).includes(version)) return false;
      const remainingBefore = (current.versions || []).filter((v) => v !== version);
      const nextActive = remainingBefore.includes(current.activeVersion)
        ? current.activeVersion : (remainingBefore.length ? highestVersion(remainingBefore) : null);
      let disableForPermissions = false;
      if (current.enabled && nextActive) {
        const nextPkg = await this.getPackage(pluginId, nextActive);
        const declared = nextPkg ? (nextPkg.descriptor.manifest.permissions || []) : null;
        const granted = current.grantedPermissions || [];
        disableForPermissions = !declared || declared.some((p) => granted.indexOf(p) < 0);
      }
      let changed = false;
      await this._withStore(['packages', 'plugins'], 'readwrite', (tx) => {
        const packages = tx.objectStore('packages');
        const plugins = tx.objectStore('plugins');
        const req = plugins.get(key);
        req.onsuccess = () => {
          const latest = req.result || null;
          if (!latest) return;
          const removeVersions = version ? [version] : (latest.versions || []).slice();
          const remaining = (latest.versions || []).filter((v) => removeVersions.indexOf(v) < 0);
          // Verify requested version exists before changing anything.
          if (version && !(latest.versions || []).includes(version)) return;
          for (const v of removeVersions) packages.delete(recordKey(this.scope, String(pluginId), v));
          changed = true;
          if (!remaining.length) {
            plugins.delete(key);
          } else {
            const next = Object.assign({}, latest, { versions: remaining });
            if (remaining.indexOf(next.activeVersion) < 0) next.activeVersion = highestVersion(remaining);
            // An auto-switched version may declare permissions the user never granted.
            // Disable instead of running it with a mismatched grant set.
            if (disableForPermissions) next.enabled = false;
            next.updatedAt = new Date().toISOString();
            plugins.put(next);
          }
        };
      });
      if (changed) this._emit({ type: 'uninstalled', pluginId: String(pluginId), version: version || null });
      return changed;
    }

    async getFile(pluginId, path, version) {
      const pkg = await this.getPackage(pluginId, version);
      if (!pkg) return null;
      const file = (pkg.files || []).find((f) => f.path === path);
      if (!file) return null;
      return { path: file.path, mime: file.mime, data: new Uint8Array(file.data) };
    }

    _storageQuota(manifest) {
      const st = manifest && manifest.storage;
      if (st && typeof st.quotaBytes === 'number') return st.quotaBytes;
      return C.limits.manifest.defaultStorageQuotaBytes;
    }

    async storageGet(pluginId, key) {
      const plugin = await this.getPlugin(pluginId);
      if (!plugin) throw libError('PLUGIN_NOT_INSTALLED', 'plugin is not installed: ' + pluginId);
      const storage = plugin.storage || {};
      return Object.prototype.hasOwnProperty.call(storage, key) ? JSON.parse(JSON.stringify(storage[key])) : null;
    }

    async storageSet(pluginId, key, value) {
      const plugin = await this.getPlugin(pluginId);
      if (!plugin) throw libError('PLUGIN_NOT_INSTALLED', 'plugin is not installed: ' + pluginId);
      const pkg = await this.getPackage(pluginId, plugin.activeVersion);
      if (!pkg) throw libError('PLUGIN_WORLD_NOT_FOUND', 'plugin package is missing');
      const manifest = pkg.descriptor.manifest;
      if ((manifest.permissions || []).indexOf('storage') < 0) throw libError('PLUGIN_PERMISSION_DENIED', 'storage permission is not declared');
      let copy;
      try { copy = JSON.parse(JSON.stringify(value)); } catch (e) { throw libError('PLUGIN_STORAGE_INVALID', 'storage value must be JSON serializable'); }
      if (copy === undefined) throw libError('PLUGIN_STORAGE_INVALID', 'storage value must be JSON serializable');
      const nextStorage = Object.assign({}, plugin.storage || {});
      nextStorage[String(key)] = copy;
      const bytes = bytesOfUtf8(JSON.stringify(nextStorage));
      if (bytes > this._storageQuota(manifest)) {
        throw libError('PLUGIN_STORAGE_QUOTA_EXCEEDED', `plugin storage ${bytes} bytes exceeds quota ${this._storageQuota(manifest)}`);
      }
      await this._updatePlugin(pluginId, (next) => {
        next.storage = nextStorage;
        return { event: 'storage-changed' };
      });
      return true;
    }

    async storageDelete(pluginId, key) {
      const plugin = await this.getPlugin(pluginId);
      if (!plugin) throw libError('PLUGIN_NOT_INSTALLED', 'plugin is not installed: ' + pluginId);
      if (!plugin.storage || !Object.prototype.hasOwnProperty.call(plugin.storage, key)) return false;
      await this._updatePlugin(pluginId, (next) => {
        const storage = Object.assign({}, next.storage || {});
        delete storage[key];
        next.storage = storage;
        return { event: 'storage-changed' };
      });
      return true;
    }

    async listPackageVersions(pluginId) {
      const all = await this._readAll('packages', (p) => p.pluginId === pluginId);
      return all.map((p) => ({ version: p.version, packageSha256: p.packageSha256, packageBytes: p.packageBytes,
        worlds: p.worlds.map((w) => ({ worldId: w.worldId, localId: w.localId, name: w.entry.name })) }))
        .sort((a, b) => C.compareSemver(b.version, a.version));
    }

    /** Test/administration helper: delete all records in this scope only. */
    async clearScope() {
      await this._withStore(['packages', 'plugins'], 'readwrite', (tx) => {
        const packages = tx.objectStore('packages');
        const plugins = tx.objectStore('plugins');
        const p = packages.getAll();
        p.onsuccess = () => { for (const rec of p.result || []) if (rec.scope === this.scope) packages.delete(rec.key); };
        const g = plugins.getAll();
        g.onsuccess = () => { for (const rec of g.result || []) if (rec.scope === this.scope) plugins.delete(rec.key); };
      });
      this._emit({ type: 'cleared' });
    }

    async close() {
      if (this._db) { try { this._db.close(); } catch (e) { /* ignore */ } }
      this._db = null;
      this._opening = null;
      this._listeners.clear();
    }
  }

  PluginLibrary.DB_NAME = DB_NAME;
  PluginLibrary.DB_VERSION = DB_VERSION;
  PluginLibrary.resolveScope = resolveScope;
  if (typeof window !== 'undefined') window.IsekaiPluginLibrary = PluginLibrary;
  if (typeof globalThis !== 'undefined') globalThis.IsekaiPluginLibrary = PluginLibrary;
  if (typeof window !== 'undefined') window.IsekaiPluginLibraryFactory = Object.freeze({ create: (opts) => new PluginLibrary(opts), resolveScope });
})();
