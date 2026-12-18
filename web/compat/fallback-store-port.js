/**
 * FallbackStorePort: primary StorePort with a single offline fallback.
 *
 * Used by local/remote modes so an unreachable local RPC (or a broken hosted
 * session) degrades to BrowserSqliteStore instead of a blank page. There is no
 * legacy v1 store and no mirroring: after a fallback the primary is replaced
 * by the browser port and all later operations go there.
 *
 * Classic script + IIFE; no DOM, no localStorage, no SQL here.
 */
(() => {
  function FallbackStorePort(options) {
    const opts = options || {};
    this.primary = opts.primary;
    this.fallback = opts.fallback || null;
    this.onFallback = typeof opts.onFallback === 'function' ? opts.onFallback : null;
    this.fellBack = false;
    this.lastError = null;
    this.status = 'closed';
  }

  FallbackStorePort.prototype.open = async function open(options) {
    if (!this.primary) throw { code: 'NOT_OPEN', message: 'FallbackStorePort requires a primary port' };
    try {
      const status = await this.primary.open(options || {});
      this.status = 'open';
      return status;
    } catch (error) {
      if (!this.fallback) throw error;
      this.lastError = {
        code: (error && error.code) || 'PRIMARY_OPEN_FAILED',
        message: (error && error.message) || String(error),
      };
      const status = await this.fallback.open(options || {});
      this.primary = this.fallback;
      this.fallback = null;
      this.fellBack = true;
      this.status = 'open';
      if (this.onFallback) {
        try { this.onFallback(this.lastError); } catch (e) { /* callback must not break boot */ }
      }
      return Object.assign({}, status || {}, { fallback: true });
    }
  };

  FallbackStorePort.prototype.loadSnapshot = function loadSnapshot() { return this.primary.loadSnapshot(); };
  FallbackStorePort.prototype.commitCheckpoint = function commitCheckpoint(input) { return this.primary.commitCheckpoint(input); };
  FallbackStorePort.prototype.recordLife = function recordLife(input) { return this.primary.recordLife(input); };
  FallbackStorePort.prototype.collectAwardBall = function collectAwardBall(input) { return this.primary.collectAwardBall(input); };
  FallbackStorePort.prototype.clearRun = function clearRun(input) { return this.primary.clearRun(input); };
  FallbackStorePort.prototype.listLives = function listLives(options) { return this.primary.listLives(options); };
  FallbackStorePort.prototype.loadLife = function loadLife(lifeId) { return this.primary.loadLife(lifeId); };
  FallbackStorePort.prototype.loadPluginState = function loadPluginState(pluginId) { return this.primary.loadPluginState(pluginId); };
  FallbackStorePort.prototype.savePluginState = function savePluginState(pluginId, state, options) { return this.primary.savePluginState(pluginId, state, options); };
  FallbackStorePort.prototype.getEventStats = function getEventStats(input) {
    return this.primary.getEventStats(input || {});
  };
  FallbackStorePort.prototype.setEventVote = function setEventVote(input) {
    return this.primary.setEventVote(input || {});
  };
  FallbackStorePort.prototype.exportBundle = function exportBundle(options) { return this.primary.exportBundle(options); };
  FallbackStorePort.prototype.previewImport = function previewImport(bundle) {
    if (typeof this.primary.previewImport === 'function') return this.primary.previewImport(bundle);
    return Promise.resolve({ preview: false, bytes: bundle && bundle.length ? bundle.length : 0 });
  };
  FallbackStorePort.prototype.importBundle = function importBundle(bundle, options) { return this.primary.importBundle(bundle, options); };
  FallbackStorePort.prototype.flush = function flush() {
    if (this.primary && typeof this.primary.flush === 'function') return this.primary.flush();
    return Promise.resolve(null);
  };
  FallbackStorePort.prototype.close = function close() { return this.primary && this.primary.close ? this.primary.close() : Promise.resolve(); };

  FallbackStorePort.prototype.getStatus = function getStatus() {
    const base = this.primary && typeof this.primary.getStatus === 'function' ? this.primary.getStatus() : {};
    return Object.assign({ fallback: this.fellBack, lastError: this.lastError }, base || {});
  };

  FallbackStorePort.prototype.capabilities = function capabilities() {
    return this.primary && typeof this.primary.capabilities === 'function' ? this.primary.capabilities() : {};
  };

  FallbackStorePort.create = function create(options) {
    return new FallbackStorePort(options);
  };

  window.FallbackStorePort = FallbackStorePort;
})();
