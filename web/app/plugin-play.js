(() => {
  function create(options) {
    const opts = options || {};
    const state = opts.state || {};
    const Store = opts.store;
    const checkpoint = opts.checkpoint || null;
    const AppRunState = opts.appRunState;
    const runtimeErrorText = opts.runtimeErrorText || ((error) => (error && (error.code || error.message)) || String(error));

    function isPluginRuntime(runtime) {
      return !!(runtime && runtime.kind === 'sandbox');
    }

    function summaryFor(view, explicit) {
      const previous = state.pluginSummary || null;
      if (explicit !== undefined && explicit !== null) {
        return AppRunState && AppRunState.normalizeCheckpointSummary
          ? AppRunState.normalizeCheckpointSummary(explicit, view, previous)
          : explicit;
      }
      if (AppRunState && AppRunState.checkpointSummaryFromView) {
        return AppRunState.checkpointSummaryFromView(view || state.view, previous);
      }
      const source = view || state.view || {};
      return {
        year: Math.max(0, Math.trunc(Number(source.year) || 0)),
        eventsPlayed: Math.max(0, Math.trunc(Number(source.eventsPlayed) || 0)),
        reason: String(source.reason || '').slice(0, 200),
      };
    }

    function buildActiveRun(runtime, snapshot, summary) {
      if (!runtime || !AppRunState || !AppRunState.buildPluginRun) return null;
      const info = runtime.readyInfo || {};
      return AppRunState.buildPluginRun({
        worldId: runtime.worldId,
        pluginId: runtime.pluginId,
        pluginVersion: runtime.pluginVersion,
        runtimeVersion: info.runtimeVersion || '1.0.0',
        snapshotVersion: Number.isInteger(info.saveSchemaVersion) ? info.saveSchemaVersion : 0,
        snapshot,
        summary,
        previousSummary: state.pluginSummary,
        seed: Number.isFinite(Number(state.pluginSeed)) ? Number(state.pluginSeed) : 0,
        view: state.view,
      });
    }

    function persistRun(runtime, snapshot, summary) {
      if (!isPluginRuntime(runtime) || runtime.disposed) return Promise.resolve(false);
      const run = buildActiveRun(runtime, snapshot, summary);
      if (!run) return Promise.resolve(false);
      state.runSave = run;
      if (!Store) return Promise.resolve(false);
      let commit;
      if (checkpoint && typeof checkpoint.markRun === 'function') {
        checkpoint.markRun(run, 'plugin-run');
        commit = typeof checkpoint.flush === 'function' ? checkpoint.flush() : Promise.resolve(true);
      } else if (typeof Store.saveRun === 'function') {
        commit = Promise.resolve(Store.saveRun(run)).then(() => (Store.flush ? Store.flush() : true));
      } else {
        return Promise.resolve(false);
      }
      return Promise.resolve(commit).then((result) => result !== false).catch((error) => {
        if (window.console && console.warn) console.warn('[app] plugin checkpoint failed:', runtimeErrorText(error));
        return false;
      });
    }

    async function snapshotFromResult(runtime, result) {
      if (result && result.snapshot && typeof result.snapshot === 'object') return result.snapshot;
      return runtime.serialize();
    }

    async function commitResult(runtime, result) {
      if (!isPluginRuntime(runtime)) return true;
      const view = (result && result.view) || state.view;
      if (view && (view.finished || view.phase === 'ended')) return true;
      try {
        const snapshot = await snapshotFromResult(runtime, result);
        const summary = summaryFor(view, result && result.summary);
        state.pluginSummary = summary;
        return await persistRun(runtime, snapshot, summary);
      } catch (error) {
        if (window.console && console.warn) console.warn('[app] plugin snapshot failed:', runtimeErrorText(error));
        return false;
      }
    }

    async function handleCheckpoint(runtime, payload, isCurrent) {
      if (!isPluginRuntime(runtime) || (typeof isCurrent === 'function' && !isCurrent())) {
        const error = new Error('checkpoint belongs to a stale plugin runtime');
        error.code = 'CHECKPOINT_REJECTED';
        error.retryable = true;
        throw error;
      }
      const summary = summaryFor(state.view, payload && payload.summary);
      state.pluginSummary = summary;
      const saved = await persistRun(runtime, payload && payload.snapshot, summary);
      if (!saved) {
        const error = new Error('checkpoint was not persisted by the host');
        error.code = 'CHECKPOINT_REJECTED';
        error.retryable = true;
        throw error;
      }
      return { saved: true };
    }

    async function clearRunForGiveUp() {
      const clear = async () => { if (Store && typeof Store.clearRun === 'function') await Store.clearRun(); };
      if (checkpoint && typeof checkpoint.critical === 'function') await checkpoint.critical('plugin-give-up', clear);
      else await clear();
      state.runSave = null;
      state.pluginSummary = null;
    }

    function callbacks(handlers) {
      const h = handlers || {};
      return {
        onUpdate: h.onUpdate || (() => {}),
        onCheckpoint: h.onCheckpoint || (() => {}),
        onFinish: h.onFinish || (() => {}),
        onExit: h.onExit || (() => {}),
        confirmGiveUp: h.confirmGiveUp || (() => Promise.resolve(false)),
        onGiveUpClear: clearRunForGiveUp,
        onNotification: h.onNotification || (() => {}),
        onError: h.onError || (() => {}),
      };
    }

    return { isPluginRuntime, summaryFor, buildActiveRun, persistRun, commitResult, handleCheckpoint, clearRunForGiveUp, callbacks };
  }

  window.PluginPlay = Object.freeze({ create });
})();
