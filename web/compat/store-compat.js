/**
 * P0-4 StorePort compat facade (classic script, file:// safe).
 *
 * This file IS loaded by web/index.html. It is the bridge facade:
 * legacy window.Store / Meta / app.js keep their synchronous shape while
 * every write goes through the async StorePort.
 *
 * Rules:
 *   - read from the last in-memory snapshot only;
 *   - writes are serialized, ordinary dirty sections may merge;
 *   - recordLife / award collection / plugin state are critical and not merged;
 *   - REVISION_CONFLICT stops the queue; never auto-merge or overwrite;
 *   - no localStorage, no SQL, no DOM here.
 */
(() => {
  function cloneValue(value) {
    if (Array.isArray(value)) return value.map(cloneValue);
    if (value && typeof value === 'object') {
      const out = {};
      for (const key of Object.keys(value)) out[key] = cloneValue(value[key]);
      return out;
    }
    return value;
  }

  function errorInfo(error) {
    if (!error) return { code: 'UNKNOWN', message: 'unknown error' };
    if (error.error && error.error.code) return error.error;
    if (error.code) return error;
    return { code: 'UNKNOWN', message: error.message || String(error) };
  }

  function isRevisionConflict(error) {
    return errorInfo(error).code === 'REVISION_CONFLICT';
  }

  function warnOnce(adapter, name) {
    if (adapter._warned[name]) return;
    adapter._warned[name] = true;
    if (typeof console !== 'undefined' && console.warn) {
      console.warn(`[StoreCompat] ${name} is deprecated; migrate to StorePort.`);
    }
  }

  function legacySafe(promise, label) {
    if (promise && typeof promise.catch === 'function') {
      promise.catch((error) => {
        if (typeof console !== 'undefined' && console.warn) {
          const info = errorInfo(error);
          console.warn(`[StoreCompat] legacy ${label} failed: ${info.code} ${info.message || ''}`);
        }
      });
    }
    return promise;
  }

  function StoreCompatAdapter(port, options = {}) {
    this.port = port;
    this.options = options;
    this.status = 'closed'; // closed | opening | open | error
    this.snapshot = null;
    this.expectedRevision = 0;
    this.lastError = null;
    this.conflict = null;
    this.blocked = false;
    // Remote mode with no session hint: do not let init-time Meta.save() auto-open
    // the hosted store before the user logs in (that would fire 401 probes and
    // mark the adapter as errored behind the auth overlay).
    this.suspended = !!this.options.suspended;
    this.queue = [];
    this.running = false;
    this.dirty = {};
    this._flushPromise = null;
    this._opening = null;
    this._warned = {};
    this.onConflict = typeof this.options.onConflict === 'function' ? this.options.onConflict : null;
  }

  StoreCompatAdapter.prototype._setSnapshot = function _setSnapshot(snapshot) {
    if (!snapshot) return;
    this.snapshot = snapshot;
    if (typeof snapshot.revision === 'number') this.expectedRevision = snapshot.revision;
  };

  StoreCompatAdapter.prototype._normalizeSnapshot = function _normalizeSnapshot(result) {
    if (!result) return null;
    if (result.snapshot) return result.snapshot;
    if (result.format === 'isekai-save-snapshot') return result;
    return null;
  };

  StoreCompatAdapter.prototype._applyResult = function _applyResult(result) {
    if (!result) return result;
    if (typeof result.revision === 'number') this.expectedRevision = result.revision;
    if (result.snapshot) this._setSnapshot(result.snapshot);
    else if (this.snapshot && typeof result.revision === 'number') this.snapshot.revision = result.revision;
    return result;
  };

  StoreCompatAdapter.prototype.open = async function open(options) {
    if (this.status === 'open') return this.getStatus();
    if (this.status === 'opening') return this._opening;
    this.status = 'opening';
    this._opening = (async () => {
      try {
        const status = options ? await this.port.open(options) : await this.port.open({});
        this.portStatus = status || {};
        const snapshot = this._normalizeSnapshot(await this.port.loadSnapshot());
        if (snapshot) this._setSnapshot(snapshot);
        this.status = 'open';
        this.lastError = null;
        if (status && this.options.onStatus) this.options.onStatus(status);
        return this.getStatus();
      } catch (error) {
        this.status = 'error';
        this.lastError = errorInfo(error);
        throw error;
      }
    })();
    return this._opening;
  };

  StoreCompatAdapter.prototype.ready = async function ready() {
    if (this.suspended) throw { code: 'AUTH_REQUIRED', message: 'login is required before opening the remote store' };
    if (this.status === 'open') return this.snapshot;
    await this.open(this.options.openOptions);
    return this.snapshot;
  };

  StoreCompatAdapter.prototype.loadSnapshot = async function loadSnapshot() {
    await this.ready();
    const snapshot = this._normalizeSnapshot(await this.port.loadSnapshot());
    if (snapshot) this._setSnapshot(snapshot);
    return snapshot;
  };

  StoreCompatAdapter.prototype.load = function load() {
    warnOnce(this, 'Store.load');
    if (this.snapshot) return this.snapshot;
    // First call before open: return a Promise-backed facade; callers that
    // need the old synchronous shape should await ready() first.
    return this.ready().then(() => this.snapshot);
  };

  StoreCompatAdapter.prototype.getStatus = function getStatus() {
    return {
      status: this.status,
      backend: this.portStatus ? this.portStatus.backend : undefined,
      detail: this.portStatus ? this.portStatus.detail : undefined,
      mode: this.portStatus ? this.portStatus.mode : undefined,
      expectedRevision: this.expectedRevision,
      blocked: this.blocked,
      conflict: this.conflict,
      lastError: this.lastError,
      snapshotRevision: this.snapshot ? this.snapshot.revision : null,
      pendingWrites: this.queue.length,
      hasDirty: Boolean(this.dirty.profile || this.dirty.activeRun !== undefined || this.dirty.awardRain !== undefined || this.dirty.pluginState),
    };
  };

  StoreCompatAdapter.prototype.capabilities = function capabilities() {
    if (this.port && typeof this.port.capabilities === 'function') return this.port.capabilities();
    return {};
  };

  StoreCompatAdapter.prototype._enqueue = function _enqueue(task) {
    if (this.blocked) return Promise.reject(this.conflict || { code: 'REVISION_CONFLICT' });
    return new Promise((resolve, reject) => {
      this.queue.push({ task, resolve, reject });
      this._drain();
    });
  };

  StoreCompatAdapter.prototype._drain = function _drain() {
    if (this.running) return;
    this.running = true;
    Promise.resolve().then(async () => {
      try {
        while (this.queue.length) {
          const item = this.queue.shift();
          if (this.blocked) {
            item.reject(this.conflict || { code: 'REVISION_CONFLICT' });
            continue;
          }
          try {
            const result = await item.task();
            item.resolve(result);
          } catch (error) {
            if (isRevisionConflict(error)) {
              this.conflict = errorInfo(error);
              this.blocked = true;
              if (typeof this.onConflict === 'function') {
                try { this.onConflict(this.conflict); } catch (callbackError) { /* UI callback must not break the queue */ }
              }
              item.reject(error);
              while (this.queue.length) this.queue.shift().reject(this.conflict);
            } else {
              this.lastError = errorInfo(error);
              item.reject(error);
            }
          }
        }
      } finally {
        this.running = false;
        if (this.queue.length && !this.blocked) this._drain();
      }
    });
  };

  StoreCompatAdapter.prototype._commit = function _commit(input) {
    return this._enqueue(async () => {
      await this.ready();
      const payload = Object.assign({}, input);
      if (payload.expectedRevision === undefined) payload.expectedRevision = this.expectedRevision;
      const result = await this.port.commitCheckpoint(payload);
      this._applyResult(result);
      if (this.snapshot) {
        if (payload.profile) this.snapshot.profile = payload.profile;
        if (payload.activeRun !== undefined) this.snapshot.activeRun = payload.activeRun;
        if (payload.awardRain !== undefined) this.snapshot.awardRain = payload.awardRain;
        if (payload.pluginState) this.snapshot.pluginState = payload.pluginState;
      }
      return result;
    });
  };

  StoreCompatAdapter.prototype._flushDirty = function _flushDirty() {
    if (this.blocked) return Promise.reject(this.conflict || { code: 'REVISION_CONFLICT' });
    const dirty = this.dirty;
    this.dirty = {};
    if (this.suspended) return Promise.resolve(null);
    if (!dirty.profile && dirty.activeRun === undefined && dirty.awardRain === undefined && !dirty.pluginState) return Promise.resolve(null);
    const input = {
      reason: dirty.reason || 'compat-checkpoint',
    };
    if (dirty.profile) input.profile = dirty.profile;
    if (dirty.activeRun !== undefined) input.activeRun = dirty.activeRun;
    if (dirty.awardRain !== undefined) input.awardRain = dirty.awardRain;
    if (dirty.pluginState) input.pluginState = dirty.pluginState;
    return this._commit(input).catch((error) => {
      // Keep ordinary dirty sections for a later retry; a revision conflict
      // is terminal until the UI chooses reload/overwrite.
      if (!isRevisionConflict(error)) this.dirty = Object.assign({}, dirty, this.dirty);
      throw error;
    });
  };

  StoreCompatAdapter.prototype._scheduleFlush = function _scheduleFlush() {
    if (this._flushPromise) return this._flushPromise;
    this._flushPromise = Promise.resolve().then(() => {
      this._flushPromise = null;
      return this._flushDirty();
    });
    return this._flushPromise;
  };

  StoreCompatAdapter.prototype.flush = async function flush() {
    if (this._flushPromise) await this._flushPromise;
    await this._flushDirty();
    // Wait for queued tasks (including ones enqueued by _flushDirty).
    while (this.running || this.queue.length) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  };

  StoreCompatAdapter.prototype.commitCheckpoint = function commitCheckpoint(input) {
    return this._commit(input || {});
  };

  StoreCompatAdapter.prototype.save = function save(state, awardRain) {
    warnOnce(this, 'Store.save/push');
    this.dirty.profile = state;
    if (awardRain !== undefined) this.dirty.awardRain = awardRain;
    this.dirty.reason = 'compat-save';
    return this._scheduleFlush();
  };

  StoreCompatAdapter.prototype.saveRun = function saveRun(run) {
    warnOnce(this, 'Store.saveRun');
    this.dirty.activeRun = run;
    this.dirty.reason = 'compat-run';
    if (this.snapshot) this.snapshot.activeRun = run;
    return this._scheduleFlush();
  };

  StoreCompatAdapter.prototype.loadRun = async function loadRun() {
    await this.ready();
    if (!this.snapshot) await this.loadSnapshot();
    return this.snapshot ? this.snapshot.activeRun : null;
  };

  StoreCompatAdapter.prototype.clearRun = async function clearRun() {
    warnOnce(this, 'Store.clearRun');
    await this.ready();
    if (this.snapshot) this.snapshot.activeRun = null;
    await this.flush();
    return this._enqueue(async () => {
      const result = await this.port.clearRun({ expectedRevision: this.expectedRevision });
      this._applyResult(result);
      return result;
    });
  };

  StoreCompatAdapter.prototype.addLife = async function addLife(life) {
    warnOnce(this, 'Store.addLife/recordLife');
    await this.ready();
    await this.flush();
    return this._enqueue(async () => {
      const result = await this.port.recordLife(Object.assign({
        expectedRevision: this.expectedRevision,
      }, life));
      this._applyResult(result);
      if (this.snapshot) this.snapshot.activeRun = null;
      return result;
    });
  };

  StoreCompatAdapter.prototype.recordLife = function recordLife(life) {
    return this.addLife(life);
  };

  StoreCompatAdapter.prototype.listLives = async function listLives(options) {
    warnOnce(this, 'Store.listLives/lives');
    await this.ready();
    return this.port.listLives(options || {});
  };

  StoreCompatAdapter.prototype.loadLife = async function loadLife(lifeId) {
    await this.ready();
    return this.port.loadLife(lifeId);
  };

  StoreCompatAdapter.prototype.loadPluginState = async function loadPluginState(pluginId) {
    await this.ready();
    return this.port.loadPluginState(pluginId);
  };

  StoreCompatAdapter.prototype.savePluginState = async function savePluginState(pluginId, state, options) {
    await this.ready();
    await this.flush();
    return this._enqueue(async () => {
      const result = await this.port.savePluginState(pluginId, state, Object.assign({
        expectedRevision: this.expectedRevision,
      }, options || {}));
      this._applyResult(result);
      return result;
    });
  };

  StoreCompatAdapter.prototype.collectAwardBall = async function collectAwardBall(input) {
    await this.ready();
    await this.flush();
    return this._enqueue(async () => {
      const result = await this.port.collectAwardBall(Object.assign({
        expectedRevision: this.expectedRevision,
      }, input || {}));
      this._applyResult(result);
      return result;
    });
  };

  StoreCompatAdapter.prototype.getEventStats = async function getEventStats(world, eventIds) {
    await this.ready();
    if (!this.port || typeof this.port.getEventStats !== 'function') {
      throw { code: 'SCHEMA_UNSUPPORTED', message: 'current store has no event vote statistics' };
    }
    return this.port.getEventStats({ world, eventIds: Array.isArray(eventIds) ? eventIds : [] });
  };

  StoreCompatAdapter.prototype.setEventVote = async function setEventVote(world, eventId, value) {
    await this.ready();
    if (!this.port || typeof this.port.setEventVote !== 'function') {
      throw { code: 'SCHEMA_UNSUPPORTED', message: 'current store cannot persist event votes' };
    }
    return this.port.setEventVote({ world, eventId, value });
  };

  StoreCompatAdapter.prototype.exportBundle = async function exportBundle(options) {
    await this.ready();
    await this.flush();
    if (!this.port || typeof this.port.exportBundle !== 'function') {
      throw { code: 'SCHEMA_UNSUPPORTED', message: 'current store has no SQLite bundle export' };
    }
    return this.port.exportBundle(options || {});
  };

  StoreCompatAdapter.prototype.previewImport = async function previewImport(bundle) {
    await this.ready();
    await this.flush();
    if (this.port && typeof this.port.previewImport === 'function') {
      return this.port.previewImport(bundle);
    }
    return { preview: false, bytes: bundle && bundle.length ? bundle.length : 0 };
  };

  StoreCompatAdapter.prototype.importBundle = async function importBundle(bundle, options) {
    await this.ready();
    await this.flush();
    if (!this.port || typeof this.port.importBundle !== 'function') {
      throw { code: 'SCHEMA_UNSUPPORTED', message: 'current store has no SQLite bundle import' };
    }
    const result = await this.port.importBundle(bundle, options || {});
    if (result && result.snapshot) {
      this._setSnapshot(result.snapshot);
    } else {
      try {
        const snapshot = this._normalizeSnapshot(await this.port.loadSnapshot());
        if (snapshot) this._setSnapshot(snapshot);
      } catch (error) { /* keep current snapshot; caller can reload */ }
    }
    return result;
  };

  StoreCompatAdapter.prototype.hydrate = function hydrate(data) {
    const snapshot = this.snapshot;
    if (!snapshot || !snapshot.profile || !data) return 0;
    let adopted = 0;
    // v5: adopt the whole profile document generically; no per-field key list.
    for (const key of Object.keys(snapshot.profile)) {
      if (snapshot.profile[key] !== undefined && snapshot.profile[key] !== null) {
        data[key] = cloneValue(snapshot.profile[key]);
        adopted++;
      }
    }
    return adopted;
  };

  StoreCompatAdapter.prototype.resetAfterConflict = async function resetAfterConflict() {
    this.blocked = false;
    this.conflict = null;
    await this.loadSnapshot();
    return this.getStatus();
  };

  StoreCompatAdapter.prototype.close = async function close() {
    await this.flush();
    if (this.port && typeof this.port.close === 'function') await this.port.close();
    this.status = 'closed';
  };

  function create(port, options) {
    if (!port) throw new Error('StoreCompat.create requires a StorePort');
    return new StoreCompatAdapter(port, options || {});
  }

  function installLegacy(port, options = {}) {
    const adapter = create(port, options);
    const Store = {
      backend: 'sqlite',
      detail: options.detail || 'StorePort',
      livesRecorded: 0,
      get snapshot() { return adapter.snapshot; },
      get label() {
        return adapter.status === 'open'
          ? 'StorePort 存档（' + Store.detail + '）'
          : 'StorePort 未打开';
      },
      get adapter() { return adapter; },
      async init() {
        const status = await adapter.open(options.openOptions);
        Store.backend = status && status.backend === 'local' ? 'local' : 'sqlite';
        if (status && status.detail) Store.detail = status.detail;
        return Store.backend;
      },
      hydrate(data) { return adapter.hydrate(data); },
      push(data, awardRain) { return legacySafe(adapter.save(data, awardRain), 'push'); },
      save(data, awardRain) { return legacySafe(adapter.save(data, awardRain), 'save'); },
      recordLife(run) {
        return legacySafe(adapter.recordLife(run).then((result) => {
          Store.livesRecorded += 1;
          return result;
        }), 'recordLife');
      },
      addLife(life) { return legacySafe(adapter.addLife(life), 'addLife'); },
      lives(options) { return adapter.listLives(options); },
      listLives(options) { return adapter.listLives(options); },
      loadRun() { return adapter.loadRun(); },
      saveRun(run) { return legacySafe(adapter.saveRun(run), 'saveRun'); },
      clearRun() { return legacySafe(adapter.clearRun(), 'clearRun'); },
      load() { return adapter.load(); },
      flush() { return adapter.flush(); },
      getEventStats(world, eventIds) { return adapter.getEventStats(world, eventIds); },
      setEventVote(world, eventId, value) { return adapter.setEventVote(world, eventId, value); },
      exportBundle(options) { return adapter.exportBundle(options); },
      previewImport(bundle) { return adapter.previewImport(bundle); },
      importBundle(bundle, options) { return adapter.importBundle(bundle, options); },
      close() { return adapter.close(); },
      getStatus() { return adapter.getStatus(); },
    };
    if (options.replace !== false && typeof window !== 'undefined') window.Store = Store;
    return { adapter, store: Store };
  }

  window.StoreCompat = {
    version: 1,
    create,
    installLegacy,
    StoreCompatAdapter,
  };
})();
