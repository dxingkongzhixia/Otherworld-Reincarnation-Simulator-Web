/**
 * P5 app boot helper: probe the storage backend, hydrate Meta, load run.
 * No DOM; the app decides badge/labels after the result. A failed Store.init()
 * is returned as ok:false with a structured error so the app can show an
 * explicit retry state (the old silent offline fallback is gone).
 */
(() => {
  async function bootPersistence(input) {
    const store = input && input.store;
    const meta = input && input.meta;
    if (!store) {
      return {
        ok: false,
        backend: 'error',
        adopted: 0,
        livesPlayed: 0,
        run: null,
        loadRunSupported: false,
        detail: '',
        error: { code: 'NOT_OPEN', message: 'storage store is unavailable' },
      };
    }

    let backend = 'sqlite';
    try {
      backend = await store.init();
    } catch (e) {
      return {
        ok: false,
        backend: 'error',
        adopted: 0,
        livesPlayed: 0,
        run: null,
        loadRunSupported: false,
        detail: store.detail || '',
        error: {
          code: (e && e.code) || 'STORE_INIT_FAILED',
          message: (e && e.message) || String(e),
        },
      };
    }

    let adopted = 0;
    let livesPlayed = 0;
    if (backend === 'sqlite') {
      adopted = store.hydrate(meta.data) || 0;
      if (adopted) {
        meta.refreshDaily();
        if (store.snapshot && store.snapshot.livesPlayed) livesPlayed = store.snapshot.livesPlayed;
      }
    }

    const loadRunSupported = typeof store.loadRun === 'function';
    let run = null;
    if (loadRunSupported) {
      try { run = await store.loadRun(); } catch (e) { run = null; }
    }

    return {
      ok: true,
      backend,
      adopted,
      livesPlayed,
      run,
      awardRain: store.snapshot ? store.snapshot.awardRain || null : null,
      loadRunSupported,
      detail: store.detail || '',
    };
  }

  window.AppBoot = { bootPersistence };
})();
