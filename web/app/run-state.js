/**
 * P5 app flow helper: active-run serialization / restore and life record.
 * Pure functions only; no DOM, no Store, no localStorage.
 */
(() => {
  function buildRun(session, worldKey, rootId) {
    if (!session) return null;
    // ADR-0122：整包运行态与 mechanicsState 约定收口到引擎 Session。
    return session.toRunState(worldKey, rootId);
  }

  function restoreSession(session, run) {
    if (!session || !run || !run.save) return false;
    return session.restoreRunState(run);
  }

  function lifeRecord(session, worldKey, rootId, expGain) {
    if (!session) return null;
    const rec = {
      world: worldKey,
      seed: session.seed,
      rootId: rootId,
      years: session.year,
      eventsPlayed: session.eventsPlayed,
      reason: session.reason || '终',
      expGain: expGain || 0,
      attrs: Object.assign({}, session.attrs),
      talents: session.talents.map((t) => t.name),
      events: session.history.map((h) => ({
        year: h.year,
        id: h.id,
        eventId: h.id,
        content: h.content,
        delta: h.delta,
      })),
    };
    // E2：自定义资源只在其世界存在时附加，历史世界人生流水保持原字段。
    if (session.resourceDefs && session.resourceDefs.length) {
      rec.resources = Object.assign({}, session.resources);
    }
    return rec;
  }

  /**
   * ADR-0125 E5: life record built from a StateView (+ optional FinishSummary).
   * Used by the play controller after the runtime reports a finished life; keeps
   * the same columns/fields as lifeRecord for core/content worlds.
   */
  function lifeRecordFromView(view, terminal, worldKey, rootId, expGain) {
    if (!view) return null;
    const attrs = {};
    for (const a of view.attrs || []) attrs[a.key] = Number(a.value) || 0;
    const resources = {};
    for (const r of view.resources || []) resources[r.key] = Number(r.value) || 0;
    const rec = {
      world: worldKey || (view.world && view.world.id) || '',
      seed: terminal && terminal.seed !== undefined ? terminal.seed : undefined,
      rootId: rootId,
      years: Number(view.year) || 0,
      eventsPlayed: Number(view.eventsPlayed) || 0,
      reason: view.reason || (terminal && terminal.reason) || '终',
      expGain: expGain || 0,
      attrs: attrs,
      talents: terminal && Array.isArray(terminal.talents) ? terminal.talents.slice() : [],
      events: (view.log || []).map((h) => ({
        year: h.year,
        id: String(h.eventId),
        eventId: String(h.eventId),
        content: h.content == null ? '' : h.content,
        delta: h.delta == null ? '' : h.delta,
      })),
    };
    if ((view.resources || []).length) rec.resources = resources;
    return rec;
  }

  window.AppRunState = {
    buildRun,
    restoreSession,
    lifeRecord,
    lifeRecordFromView,
  };
})();
