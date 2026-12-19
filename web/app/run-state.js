/**
 * P5 app flow helper: active-run serialization / restore and life record.
 * Pure functions only; no DOM, no Store, no localStorage.
 *
 * ADR-0125 M3 adds the independent plugin activeRun branch (kind:"plugin",
 * pluginRun.snapshot opaque JSON). Core/content runs are untouched.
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

  function nonNegInt(value, fallback) {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(0, Math.trunc(n));
  }
  function textOf(value, max) {
    if (value === undefined || value === null) return '';
    return String(value).slice(0, max);
  }
  function isPlain(v) {
    return !!v && typeof v === 'object' && !Array.isArray(v);
  }

  /**
   * ADR-0125 M3: derive a checkpoint summary ({year, eventsPlayed, reason, label?})
   * from a StateView (used when a standard result did not include summary or when a
   * custom run.checkpoint omits it). Values are clamped to the untrusted-display limits.
   */
  function checkpointSummaryFromView(view, previous) {
    const v = isPlain(view) ? view : {};
    const p = isPlain(previous) ? previous : {};
    const summary = {
      year: nonNegInt(v.year !== undefined ? v.year : p.year, 0),
      eventsPlayed: nonNegInt(v.eventsPlayed !== undefined ? v.eventsPlayed : p.eventsPlayed, 0),
      reason: textOf(v.reason !== undefined ? v.reason : p.reason, 200),
    };
    const label = textOf((v.world && v.world.name) || p.label || '', 200);
    if (label) summary.label = label;
    return summary;
  }

  /** Validate/normalize an untrusted checkpoint summary from the plugin runtime. */
  function normalizeCheckpointSummary(summary, view, previous) {
    const s = isPlain(summary) ? summary : checkpointSummaryFromView(view, previous);
    const out = {
      year: nonNegInt(s.year, 0),
      eventsPlayed: nonNegInt(s.eventsPlayed, 0),
      reason: textOf(s.reason, 200),
    };
    if (s.label !== undefined) out.label = textOf(s.label, 200);
    return out;
  }

  /**
   * Build the activeRun plugin branch frozen by contracts/save-snapshot.schema.json.
   * `snapshot` is opaque to the host (JSON round-trip only) and must already have
   * passed the host size check.
   */
  function buildPluginRun(input) {
    const o = input || {};
    let snapshot = {};
    if (isPlain(o.snapshot)) {
      try { snapshot = JSON.parse(JSON.stringify(o.snapshot)); } catch (e) { snapshot = {}; }
    }
    const summary = normalizeCheckpointSummary(o.summary, o.view, o.previousSummary);
    const seedNumber = Number(o.seed);
    return {
      kind: 'plugin',
      world: String(o.worldId || ''),
      rootId: 0,
      seed: Number.isFinite(seedNumber) ? Math.trunc(seedNumber) : 0,
      save: {},
      extras: { talentIds: [], consumed: [], eventsPlayed: summary.eventsPlayed, history: [] },
      pluginRun: {
        pluginId: String(o.pluginId || ''),
        pluginVersion: String(o.pluginVersion || ''),
        apiVersion: 2,
        runtimeVersion: String(o.runtimeVersion || '1.0.0'),
        snapshotVersion: nonNegInt(o.snapshotVersion, 0),
        snapshot,
        summary,
      },
    };
  }

  /**
   * ADR-0125 E5/M3: life record built from a StateView (+ optional FinishSummary).
   * Used by the play controller after the runtime reports a finished life; keeps
   * the same columns/fields as lifeRecord for core/content worlds.
   *
   * For plugin worlds the FinishSummary is untrusted display data submitted by the
   * sandbox runtime: every numeric/text field is clamped/truncated here, `world` is
   * the canonical world id and event rows are bounded before Store.recordLife.
   */
  function lifeRecordFromView(view, terminal, worldKey, rootId, expGain) {
    if (!view && !terminal) return null;
    const v = isPlain(view) ? view : {};
    const t = isPlain(terminal) ? terminal : {};
    const attrs = {};
    if (isPlain(t.attrs)) {
      const keys = Object.keys(t.attrs).slice(0, 64);
      for (const key of keys) {
        if (!/^[a-z][a-z0-9_]{0,31}$/.test(key)) continue;
        const n = Number(t.attrs[key]);
        if (Number.isFinite(n)) attrs[key] = Math.trunc(n);
      }
    } else {
      for (const a of (Array.isArray(v.attrs) ? v.attrs : []).slice(0, 64)) {
        if (!a || typeof a.key !== 'string') continue;
        attrs[a.key] = Math.trunc(Number(a.value) || 0);
      }
    }
    const resources = {};
    if (isPlain(t.resources)) {
      const keys = Object.keys(t.resources).slice(0, 64);
      for (const key of keys) {
        if (!/^[a-z][a-z0-9_]{0,31}$/.test(key)) continue;
        const n = Number(t.resources[key]);
        if (Number.isFinite(n)) resources[key] = Math.trunc(n);
      }
    } else {
      for (const r of (Array.isArray(v.resources) ? v.resources : []).slice(0, 64)) {
        if (!r || typeof r.key !== 'string') continue;
        resources[r.key] = Math.trunc(Number(r.value) || 0);
      }
    }
    const log = Array.isArray(v.log) ? v.log.slice(-300) : [];
    const events = log.map((h) => {
      const entry = h && typeof h === 'object' ? h : {};
      const eventId = entry.eventId === undefined || entry.eventId === null ? '' : textOf(entry.eventId, 64);
      const event = {
        id: eventId,
        eventId,
        content: textOf(entry.content, 20000),
        delta: textOf(entry.delta, 2000),
      };
      const year = Number(entry.year);
      if (Number.isFinite(year)) event.year = Math.trunc(year);
      return event;
    });
    const talents = Array.isArray(t.talents)
      ? t.talents.slice(0, 32).map((name) => textOf(name, 128))
      : [];
    const seedNumber = Number(t.seed);
    const rec = {
      world: String(worldKey || t.worldId || (v.world && v.world.id) || ''),
      seed: t.seed !== undefined && Number.isFinite(seedNumber) ? Math.trunc(seedNumber) : undefined,
      rootId: rootId,
      years: nonNegInt(t.year !== undefined ? t.year : v.year, 0),
      eventsPlayed: nonNegInt(t.eventsPlayed !== undefined ? t.eventsPlayed : v.eventsPlayed, 0),
      reason: textOf(t.reason !== undefined ? t.reason : (v.reason || '终'), 500) || '终',
      expGain: nonNegInt(expGain, 0),
      attrs,
      talents,
      events,
    };
    if (Object.keys(resources).length) rec.resources = resources;
    return rec;
  }

  window.AppRunState = {
    buildRun,
    restoreSession,
    lifeRecord,
    lifeRecordFromView,
    checkpointSummaryFromView,
    normalizeCheckpointSummary,
    buildPluginRun,
  };
})();
