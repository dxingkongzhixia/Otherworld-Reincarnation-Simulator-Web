/**
 * P5 app-level CheckpointCoordinator.
 * Classic script IIFE (file:// safe); loaded by web/index.html before app.js
 * and by tools/test_runtime.mjs.
 *
 * Owns app-level debounce, pagehide/visibilitychange flush and the
 * flush-before-critical ordering; StoreCompat owns the serial async queue.
 * Critical operations flush first and are never merged.
 *
 * Two kinds of marks, two debounce rules:
 *   - run checkpoints (`markRun`) are EAGER (0 ms) on every backend. The active
 *     run is the user's current progress and must survive an immediate
 *     refresh/close. Measured on v4 BrowserSqliteStore: one checkpoint takes
 *     ~2-4 ms; a 400 ms window loses the last event on refresh (pagehide's
 *     async flush cannot finish an IndexedDB write before unload), which is a
 *     behavior regression against the pre-coordinator per-event commit. So the
 *     run mark goes through the same Coordinator/StoreCompat commit path, just
 *     on the next macrotask; pagehide/visibilitychange flush covers the
 *     same-tick race where the timer has not fired yet.
 *   - ordinary profile / plugin checkpoints (`markProfile` / `markPlugin`) are
 *     backend-aware:
 *       v1 legacy (`local` / `sqlite`): 0 ms — store.js already writes
 *         localStorage synchronously and debounces its own SQLite push (400 ms);
 *         a second app-level window would only delay the mirror (e2e_run reads
 *         `isekai.run.v1` 80 ms after an event) and stack 400 ms + 400 ms on the
 *         HTTP run_save path.
 *       v4 / local / remote (`browser-sqlite` / `local-sqlite` /
 *         `remote-sqlite`): 400 ms — these do real SQLite / IndexedDB / network
 *         work per checkpoint, so ordinary checkpoints are coalesced.
 *       unknown (adapter not open yet): 0 ms, i.e. eager like before, so a
 *         click before boot never waits on a debounce timer.
 * Explicit `options.debounceMs` (number/function) overrides both windows;
 * explicit `options.runDebounceMs` overrides only the run window (tests use it
 * to force a pending run mark).
 */
(() => {
  const DEFAULT_DEBOUNCE_MS = 400;
  const LEGACY_BACKENDS = ['local', 'sqlite'];
  const DEBOUNCED_BACKENDS = ['browser-sqlite', 'local-sqlite', 'remote-sqlite'];

  /** App-level debounce window for an ordinary checkpoint on a backend, in ms. */
  function debounceFor(backend) {
    if (LEGACY_BACKENDS.indexOf(backend) !== -1) return 0;
    if (DEBOUNCED_BACKENDS.indexOf(backend) !== -1) return DEFAULT_DEBOUNCE_MS;
    return 0;
  }

  function Coordinator(adapter, options) {
    if (!adapter) throw new Error('CheckpointCoordinator requires a StoreCompatAdapter');
    this.adapter = adapter;
    this.options = options || {};
    // null/undefined -> backend-aware policy (debounceFor); an explicit
    // number/function overrides it (tests / special hosts).
    this.debounceMs = this.options.debounceMs == null ? null : this.options.debounceMs;
    // Run checkpoints are eager by default on every backend (see header).
    this.runDebounceMs = this.options.runDebounceMs == null ? null : this.options.runDebounceMs;
    this.timer = null;
    this.dirty = {};
    this.bound = false;
    this._pagehide = null;
    this._visibility = null;
  }

  Coordinator.prototype._backend = function _backend() {
    try {
      const status = this.adapter && typeof this.adapter.getStatus === 'function' ? this.adapter.getStatus() : null;
      return status ? status.backend : '';
    } catch (error) {
      return '';
    }
  };

  /** Resolve a configured window: number, function(backend), or null -> fallback. */
  Coordinator.prototype._window = function _window(value, fallback) {
    let resolved = value;
    if (typeof resolved === 'function') resolved = resolved(this._backend());
    if (resolved == null) return fallback;
    resolved = Number(resolved);
    return resolved > 0 ? resolved : 0;
  };

  /** Effective debounce window for an ordinary profile/plugin mark, in ms. */
  Coordinator.prototype.debounceWindow = function debounceWindow() {
    return this._window(this.debounceMs, debounceFor(this._backend()));
  };

  /**
   * Effective debounce window for a run checkpoint, in ms. Eager (0) by
   * default on every backend; explicit runDebounceMs / debounceMs override it.
   */
  Coordinator.prototype.runWindow = function runWindow() {
    const configured = this.runDebounceMs != null ? this.runDebounceMs : this.debounceMs;
    return this._window(configured, 0);
  };

  Coordinator.prototype.markProfile = function markProfile(profile, reason) {
    this.dirty.profile = profile;
    if (reason) this.dirty.reason = reason;
    this.schedule(this.debounceWindow());
    return this;
  };

  Coordinator.prototype.markRun = function markRun(run, reason) {
    this.dirty.activeRun = run;
    if (reason) this.dirty.reason = reason;
    this.schedule(this.runWindow());
    return this;
  };

  Coordinator.prototype.markPlugin = function markPlugin(pluginState, reason) {
    this.dirty.pluginState = pluginState;
    if (reason) this.dirty.reason = reason;
    this.schedule(this.debounceWindow());
    return this;
  };

  Coordinator.prototype.schedule = function schedule(delayMs) {
    if (this.timer) clearTimeout(this.timer);
    const delay = delayMs == null ? this.debounceWindow() : delayMs;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.flush().catch((error) => {
        if (typeof console !== 'undefined' && console.warn) {
          console.warn('[CheckpointCoordinator] flush failed:', error && (error.code || error.message));
        }
      });
    }, delay > 0 ? delay : 0);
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

  /**
   * Critical operation: flush StoreCompat's dirty sections and any pending
   * debounced mark first, then run `fn`. `fn` receives the operation name and
   * its return value is passed through. Ordering matters for end-of-life and
   * resume-failure cleanup: clearRun must happen AFTER the pending run
   * checkpoint is committed, otherwise a timer firing later would resurrect
   * the finished run.
   */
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
  window.CheckpointCoordinator.debounceFor = debounceFor;
  window.CheckpointCoordinator.DEFAULT_DEBOUNCE_MS = DEFAULT_DEBOUNCE_MS;
})();
