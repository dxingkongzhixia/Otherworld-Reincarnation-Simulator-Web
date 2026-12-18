/**
 * StorePort SQLite core (schema v6).
 * Classic script, no DOM, no network, no localStorage.
 *
 * All mutable player state (profile / activeRun / awardRain / pluginState) is
 * stored as one JSON document in save_state.data_json. lives and life_events
 * stay relational for history queries. The caller owns the SQLite handle and
 * persistence; mutating functions bump profiles.revision in the same tx.
 */
(() => {
  const SCHEMA_VERSION = '6';
  const SAVE_FORMAT_VERSION = 6;

  function now() {
    return new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  }

  function toInt(value, fallback) {
    const n = Number(value);
    return Number.isFinite(n) ? Math.trunc(n) : (fallback === undefined ? 0 : fallback);
  }

  function toJson(value, fallback) {
    if (value === undefined) return JSON.stringify(fallback);
    if (typeof value === 'string') {
      try { JSON.parse(value); return value; } catch (e) { return JSON.stringify(fallback); }
    }
    return JSON.stringify(value === null ? fallback : value);
  }

  function parseJson(value, fallback) {
    if (value === null || value === undefined || value === '') return fallback;
    try { return JSON.parse(value); } catch (e) { return fallback; }
  }

  function err(code, message, details) {
    const e = new Error(message || code);
    e.code = code;
    if (details) e.details = details;
    return e;
  }

  function q(db, sql, params) {
    const stmt = db.prepare(sql);
    if (params && params.length) stmt.bind(params);
    const out = [];
    while (stmt.step()) out.push(stmt.getAsObject());
    stmt.free();
    return out;
  }

  function q1(db, sql, params) {
    return q(db, sql, params)[0] || null;
  }

  function run(db, sql, params) {
    db.run(sql, params || []);
  }

  function tx(db, fn) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (e) {
      try { db.exec('ROLLBACK'); } catch (rollbackError) { /* ignore */ }
      throw e;
    }
  }

  function blankRole(id, rank) {
    return {
      id, name: '白洛竹', rank, level: 0, exp: 0,
      giftNumber: 5, giftNumberMax: 10, giftMax: 10,
    };
  }

  function blankProfile() {
    return {
      level: 0,
      unExperience: 0,
      useProgressExp: 0,
      attribute: 0,
      resetUnmber: 1,
      powerAtt: 0,
      wisdomAtt: 0,
      physiqueAtt: 0,
      familyAtt: 0,
      giftTalents: 0,
      giftsToday: 0,
      giftDay: '',
      unUsedTime: '',
      usedCodes: [],
      roles: [blankRole(0, 'SR'), blankRole(1, 'SSR')],
    };
  }

  function blankState() {
    return { profile: blankProfile(), activeRun: null, awardRain: null, pluginState: {} };
  }

  function isObject(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
  }

  function normalizeState(value) {
    const state = isObject(value) ? value : {};
    if (!isObject(state.profile)) state.profile = blankProfile();
    if (!Array.isArray(state.profile.roles)) state.profile.roles = blankProfile().roles;
    if (!Array.isArray(state.profile.usedCodes)) state.profile.usedCodes = [];
    state.activeRun = isObject(state.activeRun) ? state.activeRun : null;
    state.awardRain = isObject(state.awardRain) ? state.awardRain : null;
    if (!isObject(state.pluginState)) state.pluginState = {};
    return state;
  }

  function mergeProfile(current, incoming) {
    if (!isObject(incoming)) return current;
    const out = Object.assign({}, current, incoming);
    if (!Array.isArray(out.roles)) out.roles = blankProfile().roles;
    if (!Array.isArray(out.usedCodes)) out.usedCodes = [];
    return out;
  }

  function normalizeAwardRain(rain) {
    if (!isObject(rain)) return null;
    const ts = now();
    const total = rain.totalExp !== undefined && rain.totalExp !== null
      ? rain.totalExp : (rain.total !== undefined ? rain.total : 0);
    const collected = rain.collectedExp !== undefined && rain.collectedExp !== null
      ? rain.collectedExp : (rain.collected !== undefined ? rain.collected : 0);
    const balls = (Array.isArray(rain.balls) ? rain.balls : []).map((b, index) => {
      const ball = isObject(b) ? b : {};
      return {
        id: toInt(ball.id === undefined || ball.id === null ? index + 1 : ball.id),
        value: toInt(ball.value),
        kind: ball.kind || (ball.gold ? 'gold' : 'white'),
        side: ball.side === 'right' ? 'right' : 'left',
        collectedAt: ball.collectedAt || (ball.collected ? ts : null),
      };
    });
    const allCollected = balls.length > 0 && balls.every((b) => !!b.collectedAt);
    return {
      id: rain.id === undefined || rain.id === null ? null : String(rain.id),
      seed: rain.seed === undefined || rain.seed === null ? null : toInt(rain.seed),
      level: toInt(rain.level),
      totalExp: toInt(total),
      collectedExp: toInt(collected),
      status: rain.status || (allCollected ? 'completed' : 'pending'),
      balls,
    };
  }

  function revisionOf(db, profileId) {
    const row = q1(db, 'SELECT revision FROM profiles WHERE id = ?', [profileId]);
    if (!row) throw err('NOT_FOUND', 'profile not found: ' + profileId);
    return toInt(row.revision, 0);
  }

  function checkRevision(db, profileId, expectedRevision) {
    const revision = revisionOf(db, profileId);
    if (expectedRevision !== undefined && expectedRevision !== null && toInt(expectedRevision, -1) !== revision) {
      throw err('REVISION_CONFLICT', 'profile revision changed', {
        serverRevision: revision,
        clientRevision: toInt(expectedRevision, 0),
        userAction: 'review-and-choose',
      });
    }
    return revision;
  }

  function bumpRevision(db, profileId, reason, snapshotHash) {
    const ts = now();
    const next = revisionOf(db, profileId) + 1;
    run(db, 'UPDATE profiles SET revision = ?, updated_at = ? WHERE id = ?', [next, ts, profileId]);
    run(db,
      'INSERT INTO save_revisions(profile_id, revision, reason, snapshot_hash, source, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      [profileId, next, reason || 'storeport', snapshotHash || ('js:' + next), 'standalone', ts]);
    return next;
  }

  function ensureSaveState(db, profileId, ts) {
    const stamp = ts || now();
    const row = q1(db, 'SELECT profile_id FROM save_state WHERE profile_id = ?', [profileId]);
    if (row) return;
    run(db,
      'INSERT INTO save_state(profile_id, data_json, updated_at) VALUES (?, ?, ?)',
      [profileId, JSON.stringify(blankState()), stamp]);
  }

  function ensureProfile(db, profileId, guestId, displayName) {
    const id = profileId || 'local:main';
    const row = q1(db, 'SELECT id FROM profiles WHERE id = ?', [id]);
    if (!row) {
      const ts = now();
      run(db,
        'INSERT INTO profiles(id, account_id, guest_id, kind, display_name, revision, created_at, updated_at) VALUES (?, NULL, ?, ?, ?, 0, ?, ?)',
        [id, guestId || 'local-guest:main', 'local-guest', displayName || 'local', ts, ts]);
      run(db,
        'INSERT INTO save_state(profile_id, data_json, updated_at) VALUES (?, ?, ?)',
        [id, JSON.stringify(blankState()), ts]);
      return;
    }
    ensureSaveState(db, id);
  }

  function readState(db, profileId) {
    const row = q1(db,
      'SELECT p.revision, p.updated_at, s.data_json FROM profiles p LEFT JOIN save_state s ON s.profile_id = p.id WHERE p.id = ?',
      [profileId]);
    if (!row) throw err('NOT_FOUND', 'profile not found: ' + profileId);
    return {
      revision: toInt(row.revision),
      updatedAt: row.updated_at || now(),
      state: normalizeState(parseJson(row.data_json, null)),
    };
  }

  function writeState(db, profileId, state, ts) {
    const stamp = ts || now();
    run(db,
      'INSERT INTO save_state(profile_id, data_json, updated_at) VALUES (?, ?, ?) ' +
      'ON CONFLICT(profile_id) DO UPDATE SET data_json=excluded.data_json, updated_at=excluded.updated_at',
      [profileId, JSON.stringify(state), stamp]);
  }

  function snapshot(db, profileId) {
    const current = readState(db, profileId);
    const state = current.state;
    return {
      format: 'isekai-save-snapshot',
      formatVersion: SAVE_FORMAT_VERSION,
      revision: current.revision,
      updatedAt: current.updatedAt,
      profile: state.profile,
      activeRun: state.activeRun,
      awardRain: state.awardRain,
      pluginState: state.pluginState,
    };
  }

  function commitCheckpoint(db, input) {
    const profileId = input.profileId || 'local:main';
    return tx(db, () => {
      checkRevision(db, profileId, input.expectedRevision);
      const current = readState(db, profileId);
      const state = current.state;
      if (input.profile) state.profile = mergeProfile(state.profile, input.profile);
      if (Object.prototype.hasOwnProperty.call(input, 'activeRun')) {
        if (input.activeRun === null || input.activeRun === undefined) state.activeRun = null;
        else if (isObject(input.activeRun)) state.activeRun = input.activeRun;
        else throw err('VALIDATION_FAILED', 'activeRun must be an object or null');
      }
      if (input.awardRain) state.awardRain = normalizeAwardRain(input.awardRain);
      if (isObject(input.pluginState)) {
        for (const [pluginId, value] of Object.entries(input.pluginState)) {
          const item = isObject(value) ? value : {};
          state.pluginState[pluginId] = {
            version: toInt(item.version, 1),
            state: isObject(item.state) ? item.state : (item.state || {}),
          };
        }
      }
      writeState(db, profileId, state);
      const revision = bumpRevision(db, profileId, input.reason || 'checkpoint');
      return { ok: true, revision, snapshot: snapshot(db, profileId) };
    });
  }

  function recordLife(db, input) {
    const profileId = input.profileId || 'local:main';
    return tx(db, () => {
      checkRevision(db, profileId, input.expectedRevision);
      const current = readState(db, profileId);
      const state = current.state;
      if (input.profile) state.profile = mergeProfile(state.profile, input.profile);
      const life = input.life || input;
      const events = Array.isArray(input.events) ? input.events : (Array.isArray(life.events) ? life.events : []);
      const lifeId = input.lifeId || life.id || ('life-' + Date.now());
      const created = now();
      const rain = input.awardRain ? normalizeAwardRain(input.awardRain) : state.awardRain;
      if (input.awardRain) state.awardRain = rain;
      run(db,
        'INSERT INTO lives(id, profile_id, world, seed, root_id, years, events_played, reason, exp_gain, attrs_json, talents_json, award_rain_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [lifeId, profileId, String(life.world || 'magic'), life.seed == null ? null : toInt(life.seed),
          life.rootId == null ? null : String(life.rootId), toInt(life.years), toInt(life.eventsPlayed),
          String(life.reason || ''), toInt(life.expGain), toJson(life.attrs, {}), toJson(life.talents, []),
          life.awardRainId || (rain && rain.id) || null, created]);
      events.forEach((event, index) => {
        run(db,
          'INSERT INTO life_events(profile_id, life_id, seq, year, event_id, content, delta) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [profileId, lifeId, toInt(event.seq, index), event.year == null ? null : toInt(event.year),
            event.eventId == null ? (event.id == null ? null : String(event.id)) : String(event.eventId),
            String(event.content || ''), String(event.delta || '')]);
      });
      state.activeRun = null;
      writeState(db, profileId, state);
      const revision = bumpRevision(db, profileId, input.reason || 'record-life');
      return { ok: true, revision, lifeId, snapshot: snapshot(db, profileId) };
    });
  }

  function collectAwardBall(db, input) {
    const profileId = input.profileId || 'local:main';
    return tx(db, () => {
      checkRevision(db, profileId, input.expectedRevision);
      const current = readState(db, profileId);
      const state = current.state;
      const rain = state.awardRain;
      if (!rain || String(rain.id) !== String(input.rainId)) {
        throw err('NOT_FOUND', 'award rain not found');
      }
      const ballId = toInt(input.ballId);
      const ball = (rain.balls || []).find((b) => toInt(b.id) === ballId);
      if (!ball) throw err('NOT_FOUND', 'award ball not found');
      if (ball.collectedAt || ball.collected) {
        return {
          ok: true, revision: current.revision, collectedExp: toInt(rain.collectedExp),
          unExperience: toInt(state.profile.unExperience), rainStatus: rain.status, idempotent: true,
        };
      }
      const ts = now();
      const value = toInt(ball.value);
      ball.collectedAt = ts;
      ball.collected = true;
      const collectedExp = toInt(rain.collectedExp) + value;
      const unExperience = toInt(state.profile.unExperience) + value;
      rain.collectedExp = collectedExp;
      rain.status = collectedExp >= toInt(rain.totalExp) ? 'completed' : rain.status;
      state.profile.unExperience = unExperience;
      writeState(db, profileId, state, ts);
      const next = bumpRevision(db, profileId, input.reason || 'award-collect');
      return { ok: true, revision: next, collectedExp, unExperience, rainStatus: rain.status };
    });
  }

  function clearRun(db, input) {
    const profileId = input.profileId || 'local:main';
    return tx(db, () => {
      checkRevision(db, profileId, input.expectedRevision);
      const current = readState(db, profileId);
      current.state.activeRun = null;
      writeState(db, profileId, current.state);
      const revision = bumpRevision(db, profileId, input.reason || 'clear-run');
      return { ok: true, revision, snapshot: snapshot(db, profileId) };
    });
  }

  function listLives(db, profileId, options) {
    const limit = Math.max(1, Math.min(100, toInt(options && options.limit, 30)));
    return q(db,
      'SELECT id, world, years, events_played, reason, exp_gain, created_at FROM lives WHERE profile_id = ? ORDER BY created_at DESC, id DESC LIMIT ?',
      [profileId || 'local:main', limit]).map((r) => ({
        id: r.id, world: r.world, years: toInt(r.years), eventsPlayed: toInt(r.events_played),
        reason: r.reason, expGain: toInt(r.exp_gain), createdAt: r.created_at,
      }));
  }

  function loadLife(db, lifeId) {
    const life = q1(db, 'SELECT * FROM lives WHERE id = ?', [lifeId]);
    if (!life) throw err('NOT_FOUND', 'life not found');
    const events = q(db, 'SELECT seq, year, event_id, content, delta FROM life_events WHERE life_id = ? ORDER BY seq', [lifeId])
      .map((e) => ({ seq: toInt(e.seq), year: e.year == null ? null : toInt(e.year), eventId: e.event_id, content: e.content, delta: e.delta }));
    return {
      id: life.id, world: life.world, seed: life.seed, rootId: life.root_id, years: toInt(life.years),
      eventsPlayed: toInt(life.events_played), reason: life.reason, expGain: toInt(life.exp_gain),
      attrs: parseJson(life.attrs_json, {}), talents: parseJson(life.talents_json, []), createdAt: life.created_at, events,
    };
  }

  function loadPluginState(db, profileId, pluginId) {
    const current = readState(db, profileId || 'local:main');
    const item = current.state.pluginState[pluginId];
    if (!item) return null;
    return {
      pluginId, version: toInt(item.version, 1),
      state: isObject(item.state) ? item.state : {}, updatedAt: current.updatedAt,
    };
  }

  function savePluginState(db, profileId, pluginId, state, input) {
    const id = profileId || 'local:main';
    return tx(db, () => {
      checkRevision(db, id, input && input.expectedRevision);
      const current = readState(db, id);
      const item = isObject(state) ? state : {};
      current.state.pluginState[pluginId] = {
        version: toInt(item.version, 1),
        state: isObject(item.state) ? item.state : (item.state || {}),
      };
      writeState(db, id, current.state);
      const revision = bumpRevision(db, id, 'plugin-state');
      return { ok: true, revision, pluginState: loadPluginState(db, id, pluginId) };
    });
  }

  /* ---------- v6: per-event votes and aggregate statistics ---------- */
  const VOTE_WORLDS = { magic: true, xiuxian: true, city: true };

  function voteVoterKey(profileId) {
    return 'profile:' + String(profileId || 'local:main');
  }

  function normalizeVoteWorld(world) {
    const w = String(world || '').trim();
    if (!VOTE_WORLDS[w]) throw err('VALIDATION_FAILED', 'invalid event world: ' + w);
    return w;
  }

  function normalizeEventId(eventId) {
    const id = String(eventId == null ? '' : eventId).trim();
    if (!id || id.length > 128) throw err('VALIDATION_FAILED', 'invalid eventId');
    return id;
  }

  function normalizeVoterKey(voterKey) {
    const key = String(voterKey || '').trim();
    if (!key) throw err('VALIDATION_FAILED', 'voterKey is required');
    return key;
  }

  function normalizeVoteValue(value) {
    const v = Number(value);
    if (v === 1 || v === -1) return v;
    if (v === 0) return 0;
    throw err('VALIDATION_FAILED', 'vote value must be 1, -1 or 0');
  }

  function getEventStats(db, world, eventIds, voterKey) {
    const w = normalizeVoteWorld(world);
    const voter = normalizeVoterKey(voterKey);
    const ids = [];
    const seen = {};
    for (const raw of (Array.isArray(eventIds) ? eventIds : [])) {
      const id = String(raw == null ? '' : raw).trim();
      if (!id || seen[id]) continue;
      seen[id] = true;
      ids.push(id);
      if (ids.length >= 500) break;
    }
    const out = {};
    for (const id of ids) out[id] = { world: w, eventId: id, likeDelta: 0, dislikeDelta: 0, myVote: 0 };
    if (!ids.length) return out;
    const placeholders = ids.map(() => '?').join(',');
    const statRows = q(db,
      'SELECT event_id, like_delta, dislike_delta FROM event_stats WHERE world = ? AND event_id IN (' + placeholders + ')',
      [w].concat(ids));
    for (const row of statRows) {
      const id = String(row.event_id);
      if (out[id]) {
        out[id].likeDelta = toInt(row.like_delta);
        out[id].dislikeDelta = toInt(row.dislike_delta);
      }
    }
    const voteRows = q(db,
      'SELECT event_id, value FROM event_votes WHERE voter_key = ? AND world = ? AND event_id IN (' + placeholders + ')',
      [voter, w].concat(ids));
    for (const row of voteRows) {
      const id = String(row.event_id);
      const v = toInt(row.value);
      if (out[id] && (v === 1 || v === -1)) out[id].myVote = v;
    }
    return out;
  }

  function applyEventVote(db, voterKey, world, eventId, value) {
    const w = normalizeVoteWorld(world);
    const id = normalizeEventId(eventId);
    const voter = normalizeVoterKey(voterKey);
    const next = normalizeVoteValue(value);
    const oldRow = q1(db,
      'SELECT value FROM event_votes WHERE voter_key = ? AND world = ? AND event_id = ?',
      [voter, w, id]);
    const old = oldRow && (toInt(oldRow.value) === 1 || toInt(oldRow.value) === -1) ? toInt(oldRow.value) : 0;
    const stat = q1(db, 'SELECT like_delta, dislike_delta FROM event_stats WHERE world = ? AND event_id = ?', [w, id]);
    let like = stat ? toInt(stat.like_delta) : 0;
    let dislike = stat ? toInt(stat.dislike_delta) : 0;
    if (old !== next) {
      like = Math.max(0, like + (next === 1 ? 1 : 0) - (old === 1 ? 1 : 0));
      dislike = Math.max(0, dislike + (next === -1 ? 1 : 0) - (old === -1 ? 1 : 0));
      const ts = now();
      if (next === 0) {
        run(db, 'DELETE FROM event_votes WHERE voter_key = ? AND world = ? AND event_id = ?', [voter, w, id]);
      } else {
        run(db,
          'INSERT INTO event_votes(voter_key, world, event_id, value, updated_at) VALUES (?, ?, ?, ?, ?) ' +
          'ON CONFLICT(voter_key, world, event_id) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at',
          [voter, w, id, next, ts]);
      }
      run(db,
        'INSERT INTO event_stats(world, event_id, like_delta, dislike_delta, updated_at) VALUES (?, ?, ?, ?, ?) ' +
        'ON CONFLICT(world, event_id) DO UPDATE SET like_delta=excluded.like_delta, dislike_delta=excluded.dislike_delta, updated_at=excluded.updated_at',
        [w, id, like, dislike, ts]);
    }
    return { ok: true, world: w, eventId: id, value: next, myVote: next, likeDelta: like, dislikeDelta: dislike };
  }

  function setEventVote(db, world, eventId, value, voterKey) {
    return tx(db, () => applyEventVote(db, voterKey, world, eventId, value));
  }

  function getStatus(db, profileId) {
    const version = q1(db, "SELECT value FROM schema_meta WHERE key = 'schema_version'");
    return {
      status: 'open',
      schemaVersion: version ? version.value : null,
      revision: revisionOf(db, profileId || 'local:main'),
      profileId: profileId || 'local:main',
    };
  }

  function initSchema(db, schemaSql, storeKind) {
    db.exec(schemaSql);
    const ts = now();
    run(db, "INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('schema_version', ?)", [SCHEMA_VERSION]);
    run(db, "INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('store_kind', ?)", [storeKind || 'browser']);
    run(db, "INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('created_at', ?)", [ts]);
    run(db, "INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('updated_at', ?)", [ts]);
    run(db, "INSERT OR REPLACE INTO schema_migrations(version, name, checksum, applied_at) VALUES (6, 'schema-v6', 'inline', ?)", [ts]);
  }

  function migrateV5(db) {
    tx(db, () => {
      run(db,
        'CREATE TABLE IF NOT EXISTS event_votes (voter_key TEXT NOT NULL, world TEXT NOT NULL, event_id TEXT NOT NULL, value INTEGER NOT NULL CHECK (value IN (-1, 1)), updated_at TEXT NOT NULL, PRIMARY KEY (voter_key, world, event_id))');
      run(db, 'CREATE INDEX IF NOT EXISTS idx_event_votes_event ON event_votes(world, event_id, value)');
      run(db,
        'CREATE TABLE IF NOT EXISTS event_stats (world TEXT NOT NULL, event_id TEXT NOT NULL, like_delta INTEGER NOT NULL DEFAULT 0, dislike_delta INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL, PRIMARY KEY (world, event_id))');
      const ts = now();
      for (const row of q(db, 'SELECT profile_id, data_json FROM save_state ORDER BY profile_id')) {
        const state = normalizeState(parseJson(row.data_json, null));
        const votes = isObject(state.profile.eventVotes) ? state.profile.eventVotes : {};
        const voter = voteVoterKey(row.profile_id);
        for (const key of Object.keys(votes)) {
          const value = Number(votes[key]);
          if (value !== 1 && value !== -1) continue;
          const idx = String(key).indexOf(':');
          if (idx <= 0 || idx >= String(key).length - 1) continue;
          const world = String(key).slice(0, idx);
          const eventId = String(key).slice(idx + 1);
          if (!VOTE_WORLDS[world] || !eventId || eventId.length > 128) continue;
          applyEventVote(db, voter, world, eventId, value);
        }
        delete state.profile.eventVotes;
        run(db, 'UPDATE save_state SET data_json = ?, updated_at = ? WHERE profile_id = ?', [JSON.stringify(state), ts, row.profile_id]);
      }
      run(db, "INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('schema_version', ?)", [SCHEMA_VERSION]);
      run(db, "INSERT OR REPLACE INTO schema_migrations(version, name, checksum, applied_at) VALUES (6, 'v5-to-v6-event-votes', 'inline', ?)", [ts]);
    });
  }

  function ensureSchema(db) {
    const version = q1(db, "SELECT value FROM schema_meta WHERE key = 'schema_version'");
    if (!version) throw err('MIGRATION_REQUIRED', 'database has no schema_version');
    if (version.value === SCHEMA_VERSION) return SCHEMA_VERSION;
    if (version.value === '5') {
      migrateV5(db);
      return SCHEMA_VERSION;
    }
    throw err('MIGRATION_REQUIRED', 'database schema is not v6: ' + version.value + ' (v4 and older saves are discarded)');
  }

  window.IsekaiSqliteCore = {
    SCHEMA_VERSION,
    SAVE_FORMAT_VERSION,
    now,
    toInt,
    toJson,
    parseJson,
    err,
    q,
    q1,
    run,
    tx,
    blankProfile,
    blankState,
    normalizeState,
    ensureSchema,
    initSchema,
    ensureProfile,
    snapshot,
    commitCheckpoint,
    recordLife,
    collectAwardBall,
    clearRun,
    listLives,
    loadLife,
    loadPluginState,
    savePluginState,
    getEventStats,
    setEventVote,
    voteVoterKey,
    getStatus,
  };
})();
