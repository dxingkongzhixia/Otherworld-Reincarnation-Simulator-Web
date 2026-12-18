/**
 * Event vote service (v6): per-device/profile votes + aggregate statistics.
 *
 * UI components call through the StoreCompat facade (window.Store):
 *     Store.getEventStats(world, eventIds) -> { [eventId]: { likeDelta, dislikeDelta, myVote } }
 *     Store.setEventVote(world, eventId, value) -> same shape for one event
 * (the StorePort adapters underneath take one params object each).
 *
 * - UI subscribes per "world:eventId"; ensure() batches reads for newly visible rows.
 * - toggle() applies an optimistic delta, queues network writes per key so rapid
 *   clicks reach the server in order, then replaces with the authoritative result
 *   (or rolls back on failure).
 * Classic script + IIFE; file:// safe.
 */
(() => {
  const cache = new Map();
  const listeners = new Map();
  const loadQueues = new Map();
  const sequences = new Map();
  const chains = new Map();

  function keyOf(world, eventId) {
    return String(world || '') + ':' + String(eventId == null ? '' : eventId);
  }

  function cloneState(state) {
    return {
      world: state.world,
      eventId: state.eventId,
      likeDelta: Number(state.likeDelta) || 0,
      dislikeDelta: Number(state.dislikeDelta) || 0,
      myVote: state.myVote === 1 || state.myVote === -1 ? state.myVote : 0,
      loaded: !!state.loaded,
    };
  }

  function defaults(world, eventId) {
    return {
      world: String(world || ''),
      eventId: String(eventId == null ? '' : eventId),
      likeDelta: 0,
      dislikeDelta: 0,
      myVote: 0,
      loaded: false,
    };
  }

  function storeFacade() {
    const store = window.Store;
    if (store && typeof store.getEventStats === 'function' && typeof store.setEventVote === 'function') {
      return store;
    }
    return null;
  }

  function seqOf(key) {
    return sequences.get(key) || 0;
  }

  function bumpSeq(key) {
    const next = seqOf(key) + 1;
    sequences.set(key, next);
    return next;
  }

  function notify(key) {
    const set = listeners.get(key);
    if (!set) return;
    const state = cache.get(key);
    if (!state) return;
    Array.from(set).forEach((fn) => {
      try { fn(cloneState(state)); } catch (e) { /* ignore subscriber errors */ }
    });
  }

  function putState(world, eventId, state, shouldNotify) {
    const key = keyOf(world, eventId);
    const next = {
      world: String(world || ''),
      eventId: String(eventId == null ? '' : eventId),
      likeDelta: Math.max(0, Math.trunc(Number(state.likeDelta) || 0)),
      dislikeDelta: Math.max(0, Math.trunc(Number(state.dislikeDelta) || 0)),
      myVote: state.myVote === 1 || state.myVote === -1 ? state.myVote : 0,
      loaded: !!state.loaded,
    };
    cache.set(key, next);
    if (shouldNotify !== false) notify(key);
    return cloneState(next);
  }

  function get(world, eventId) {
    const key = keyOf(world, eventId);
    const item = cache.get(key);
    return item ? cloneState(item) : defaults(world, eventId);
  }

  function subscribe(world, eventId, fn) {
    if (typeof fn !== 'function') return () => {};
    const key = keyOf(world, eventId);
    if (!listeners.has(key)) listeners.set(key, new Set());
    listeners.get(key).add(fn);
    return () => {
      const set = listeners.get(key);
      if (!set) return;
      set.delete(fn);
      if (!set.size) listeners.delete(key);
    };
  }

  async function loadBatch(world, ids) {
    const store = storeFacade();
    const missing = [];
    const seen = new Set();
    ids.forEach((raw) => {
      const id = String(raw == null ? '' : raw).trim();
      if (!id || seen.has(id)) return;
      seen.add(id);
      const key = keyOf(world, id);
      const cur = cache.get(key);
      if (!cur || !cur.loaded) missing.push(id);
    });
    if (!missing.length) return;
    if (!store) return;
    const seqAtStart = {};
    missing.forEach((id) => { seqAtStart[id] = seqOf(keyOf(world, id)); });
    try {
      const result = await store.getEventStats(world, missing);
      const map = result || {};
      missing.forEach((id) => {
        const key = keyOf(world, id);
        if (chains.has(key) || seqOf(key) !== seqAtStart[id]) return;
        const item = map[id] || map[String(id)] || {};
        const cur = get(world, id);
        putState(world, id, {
          world,
          eventId: id,
          likeDelta: item.likeDelta !== undefined ? item.likeDelta : cur.likeDelta,
          dislikeDelta: item.dislikeDelta !== undefined ? item.dislikeDelta : cur.dislikeDelta,
          myVote: item.myVote !== undefined ? item.myVote : cur.myVote,
          loaded: true,
        });
      });
    } catch (e) {
      if (typeof console !== 'undefined' && console.warn) {
        console.warn('[event-votes] load failed:', e && (e.message || e));
      }
    }
  }

  function ensure(world, eventId) {
    const w = String(world || '').trim();
    const id = String(eventId == null ? '' : eventId).trim();
    if (!w || !id) return;
    const cur = cache.get(keyOf(w, id));
    if (cur && cur.loaded) return;
    let queue = loadQueues.get(w);
    if (!queue) {
      queue = { ids: new Set(), scheduled: false };
      loadQueues.set(w, queue);
    }
    queue.ids.add(id);
    if (queue.scheduled) return;
    queue.scheduled = true;
    Promise.resolve().then(() => {
      queue.scheduled = false;
      const batch = Array.from(queue.ids);
      queue.ids.clear();
      loadQueues.delete(w);
      loadBatch(w, batch);
    });
  }

  function toggle(world, eventId, kind) {
    const w = String(world || '').trim();
    const id = String(eventId == null ? '' : eventId).trim();
    if (!w || !id) return Promise.reject({ code: 'VALIDATION_FAILED', message: 'invalid event' });
    const key = keyOf(w, id);
    const wanted = kind === 'dislike' ? -1 : 1;
    const cur = get(w, id);
    const next = cur.myVote === wanted ? 0 : wanted;
    const prev = cloneState(cur);
    // Keep already-known deltas when voted before the first stats load (0 -> next).
    const likeDelta = Math.max(0, cur.likeDelta + (next === 1 ? 1 : 0) - (cur.myVote === 1 ? 1 : 0));
    const dislikeDelta = Math.max(0, cur.dislikeDelta + (next === -1 ? 1 : 0) - (cur.myVote === -1 ? 1 : 0));
    putState(w, id, { world: w, eventId: id, likeDelta, dislikeDelta, myVote: next, loaded: cur.loaded });
    const store = storeFacade();
    if (!store) {
      return Promise.resolve({ ok: true, world: w, eventId: id, value: next, myVote: next, likeDelta, dislikeDelta });
    }
    const seq = bumpSeq(key);
    const run = (chains.get(key) || Promise.resolve())
      .catch(() => undefined)
      .then(() => store.setEventVote(w, id, next));
    chains.set(key, run);
    return run.then((res) => {
      if (seq === seqOf(key)) {
        if (res && (res.likeDelta !== undefined || res.myVote !== undefined)) {
          putState(w, id, {
            world: w,
            eventId: id,
            likeDelta: res.likeDelta !== undefined ? res.likeDelta : likeDelta,
            dislikeDelta: res.dislikeDelta !== undefined ? res.dislikeDelta : dislikeDelta,
            myVote: res.myVote !== undefined ? res.myVote : next,
            loaded: true,
          });
        }
      }
      if (chains.get(key) === run) chains.delete(key);
      return res;
    }, (error) => {
      if (chains.get(key) === run) chains.delete(key);
      if (seq === seqOf(key)) {
        const current = cache.get(key);
        if (current && current.myVote === next) putState(w, id, prev);
      }
      throw error;
    });
  }

  window.EventVotes = {
    keyOf,
    get,
    subscribe,
    ensure,
    toggle,
    load: (world, ids) => loadBatch(world, Array.isArray(ids) ? ids.map(String) : []),
    _clearCache() {
      cache.clear();
      loadQueues.clear();
      sequences.clear();
      chains.clear();
    },
  };
})();
