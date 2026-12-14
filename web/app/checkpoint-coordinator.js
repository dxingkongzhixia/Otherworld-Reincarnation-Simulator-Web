/**
 * P5 CheckpointCoordinator prototype.
 * Classic script; not loaded by web/index.html yet.
 *
 * Owns app-level debounce and page lifecycle flush; StoreCompat owns the
 * serial async queue. Critical operations flush first and are never merged.
 */
(() => {
  function Coordinator(adapter, options) {
    if (!adapter) throw new Error('CheckpointCoordinator requires a StoreCompatAdapter');
    this.adapter = adapter;
    this.options = options || {};
    this.debounceMs = this.options.debounceMs == null ? 400 : this.options.debounceMs;
    this.timer = null;
    this.dirty = {};
    this.bound = false;
    this._pagehide = null;
    this._visibility = null;
  }

  Coordinator.prototype.markProfile = function markProfile(profile, reason) {
    this.dirty.profile = profile;
    if (reason) this.dirty.reason = reason;
    this.schedule();
    return this;
  };

  Coordinator.prototype.markRun = function markRun(run, reason) {
    this.dirty.activeRun = run;
    if (reason) this.dirty.reason = reason;
    this.schedule();
    return this;
  };

  Coordinator.prototype.markPlugin = function markPlugin(pluginState, reason) {
    this.dirty.pluginState = pluginState;
    if (reason) this.dirty.reason = reason;
    this.schedule();
    return this;
  };

  Coordinator.prototype.schedule = function schedule() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.flush().catch((error) => {
        if (typeof console !== 'undefined' && console.warn) {
          console.warn('[CheckpointCoordinator] flush failed:', error && (error.code || error.message));
        }
      });
    }, this.debounceMs);
    return this;
  };

  Coordinator.prototype.flush = async function flush() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const dirty = this.dirty;
    this.dirty = {};
    if (!dirty.profile && !dirty.activeRun && !dirty.pluginState) return null;
    const input = { reason: dirty.reason || 'app-checkpoint' };
    if (dirty.profile) input.profile = dirty.profile;
    if (dirty.activeRun !== undefined) input.activeRun = dirty.activeRun;
    if (dirty.pluginState) input.pluginState = dirty.pluginState;
    return this.adapter.commitCheckpoint(input);
  };

  Coordinator.prototype.critical = async function critical(name, fn) {
    await this.adapter.flush();
    await this.flush();
    return fn(name);
  };

  Coordinator.prototype.bindPageLifecycle = function bindPageLifecycle(win) {
    if (this.bound) return this;
    this.bound = true;
    const target = win || (typeof window !== 'undefined' ? window : null);
    if (!target) return this;
    this._pagehide = () => {
      // pagehide cannot await; best-effort bounded flush.
      this.flush().catch(() => {});
    };
    this._visibility = () => {
      if (target.document && target.document.visibilityState === 'hidden') {
        this.flush().catch(() => {});
      }
    };
    target.addEventListener('pagehide', this._pagehide);
    if (target.document) target.document.addEventListener('visibilitychange', this._visibility);
    return this;
  };

  Coordinator.prototype.unbindPageLifecycle = function unbindPageLifecycle(win) {
    const target = win || (typeof window !== 'undefined' ? window : null);
    if (!target || !this.bound) return this;
    if (this._pagehide) target.removeEventListener('pagehide', this._pagehide);
    if (this._visibility && target.document) target.document.removeEventListener('visibilitychange', this._visibility);
    this.bound = false;
    return this;
  };

  window.CheckpointCoordinator = Coordinator;
  window.CheckpointCoordinator.create = function create(adapter, options) {
    return new Coordinator(adapter, options);
  };
})();
