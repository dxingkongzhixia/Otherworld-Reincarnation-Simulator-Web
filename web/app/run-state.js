/**
 * P5 app flow helper: active-run serialization / restore and life record.
 * Pure functions only; no DOM, no Store, no localStorage.
 */
(() => {
  function buildRun(session, worldKey, rootId) {
    if (!session) return null;
    return {
      world: worldKey,
      rootId: rootId,
      seed: session.seed,
      save: session.toSaveData(),
      extras: {
        talentIds: Array.from(session.talentIds),
        consumed: Array.from(session.consumed),
        eventsPlayed: session.eventsPlayed,
        history: session.history.slice(-80),
      },
    };
  }

  function restoreSession(session, run) {
    if (!session || !run || !run.save) return false;
    const extras = run.extras || {};
    return session.restore(run.save, {
      rootId: Number(run.rootId || 0),
      seed: run.seed,
      talentIds: extras.talentIds || [],
      consumed: extras.consumed || [],
      history: extras.history || [],
      eventsPlayed: extras.eventsPlayed || 0,
    });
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

  window.AppRunState = {
    buildRun,
    restoreSession,
    lifeRecord,
  };
})();
