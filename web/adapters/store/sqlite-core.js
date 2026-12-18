/**
 * StorePort SQLite core for browser sql.js handles.
 * Classic script, no DOM, no network, no localStorage.
 *
 * The caller owns the SQLite handle and persistence. All mutating methods run
 * in BEGIN IMMEDIATE and update profiles.revision + save_revisions together.
 */
(() => {
  const PROFILE_FIELDS = {
    level: 'level',
    unExperience: 'un_experience',
    useProgressExp: 'use_progress_exp',
    attribute: 'attribute',
    resetUnmber: 'reset_unmber',
    powerAtt: 'power_att',
    wisdomAtt: 'wisdom_att',
    physiqueAtt: 'physique_att',
    familyAtt: 'family_att',
    giftTalents: 'gift_talents',
    giftsToday: 'gifts_today',
    giftDay: 'gift_day',
    unUsedTime: 'un_used_time',
  };
  const RUN_SAVE_FIELDS = {
    version: 'version',
    eventId: 'event_id',
    year: 'year',
    ended: 'ended',
    str: 'str',
    wit: 'wit',
    physique: 'physique',
    fam: 'fam',
    phy: 'phy',
    lick: 'lick',
    agi: 'agi',
    charm: 'charm',
    site: 'site',
    profession: 'profession',
  };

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

  function ensureProfile(db, profileId, guestId, displayName) {
    const id = profileId || 'local:main';
    const row = q1(db, 'SELECT id FROM profiles WHERE id = ?', [id]);
    if (row) return;
    const ts = now();
    run(db,
      'INSERT INTO profiles(id, account_id, guest_id, kind, display_name, revision, created_at, updated_at) VALUES (?, NULL, ?, ?, ?, 0, ?, ?)',
      [id, guestId || 'local-guest:main', 'local-guest', displayName || 'local', ts, ts]);
    run(db,
      'INSERT INTO profile_state(profile_id, level, un_experience, use_progress_exp, attribute, reset_unmber, power_att, wisdom_att, physique_att, family_att, gift_talents, gifts_today, gift_day, un_used_time, play_event_number, local_award_number, award_frequency, updated_at) ' +
      'VALUES (?, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, \'\', \'\', 0, 0, 0, ?)',
      [id, ts]);
  }

  function profileObject(db, profileId) {
    const row = q1(db,
      'SELECT p.id, p.revision, p.updated_at, s.* FROM profiles p JOIN profile_state s ON s.profile_id = p.id WHERE p.id = ?',
      [profileId]);
    if (!row) throw err('NOT_FOUND', 'profile not found: ' + profileId);
    const roles = q(db, 'SELECT role_id, name, rank, level, exp, gift_max, gift_number FROM bond_roles WHERE profile_id = ? ORDER BY role_id', [profileId])
      .map((r) => ({
        id: toInt(r.role_id), name: r.name, rank: r.rank, level: toInt(r.level), exp: toInt(r.exp),
        giftMax: toInt(r.gift_max), giftNumberMax: toInt(r.gift_max), giftNumber: toInt(r.gift_number),
      }));
    const usedCodes = q(db, 'SELECT code FROM used_codes WHERE profile_id = ? ORDER BY code', [profileId]).map((r) => r.code);
    return {
      profile: {
        level: toInt(row.level),
        unExperience: toInt(row.un_experience),
        useProgressExp: toInt(row.use_progress_exp),
        attribute: toInt(row.attribute),
        resetUnmber: toInt(row.reset_unmber),
        powerAtt: toInt(row.power_att),
        wisdomAtt: toInt(row.wisdom_att),
        physiqueAtt: toInt(row.physique_att),
        familyAtt: toInt(row.family_att),
        giftTalents: toInt(row.gift_talents),
        giftsToday: toInt(row.gifts_today),
        giftDay: row.gift_day == null ? '' : String(row.gift_day),
        unUsedTime: row.un_used_time == null ? '' : String(row.un_used_time),
        eventVotes: parseJson(row.event_votes_json, {}),
        usedCodes,
        roles,
      },
      revision: toInt(row.revision),
      updatedAt: row.updated_at,
    };
  }

  function activeRunObject(db, profileId) {
    const row = q1(db, 'SELECT * FROM active_runs WHERE profile_id = ?', [profileId]);
    if (!row) return null;
    return {
      world: row.world,
      rootId: row.root_id == null ? null : String(row.root_id),
      seed: row.seed == null ? null : toInt(row.seed),
      save: {
        version: toInt(row.version, 1),
        eventId: row.event_id == null ? null : String(row.event_id),
        year: toInt(row.year),
        ended: Boolean(row.ended),
        str: toInt(row.str), wit: toInt(row.wit), physique: toInt(row.physique), fam: toInt(row.fam),
        phy: toInt(row.phy), lick: toInt(row.lick), agi: toInt(row.agi), charm: toInt(row.charm),
        site: toInt(row.site), profession: toInt(row.profession),
      },
      extras: {
        talentIds: parseJson(row.talent_ids_json, []),
        consumed: parseJson(row.consumed_json, []),
        eventsPlayed: toInt(row.events_played),
        history: parseJson(row.history_json, []),
      },
    };
  }

  function awardRainObject(db, profileId) {
    const rain = q1(db, 'SELECT * FROM award_rains WHERE profile_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1', [profileId]);
    if (!rain) return null;
    const balls = q(db, 'SELECT ball_id, value, kind, side, collected_at FROM award_balls WHERE rain_id = ? ORDER BY ball_id', [rain.id]);
    return {
      id: rain.id,
      seed: rain.seed == null ? null : toInt(rain.seed),
      level: toInt(rain.level),
      totalExp: toInt(rain.total_exp),
      collectedExp: toInt(rain.collected_exp),
      status: rain.status,
      balls: balls.map((b) => ({
        id: toInt(b.ball_id), value: toInt(b.value), kind: b.kind, side: b.side,
        collectedAt: b.collected_at == null ? null : b.collected_at,
      })),
    };
  }

  function pluginStateObject(db, profileId) {
    const out = {};
    for (const row of q(db, 'SELECT plugin_id, version, state_json FROM plugin_state WHERE profile_id = ? ORDER BY plugin_id', [profileId])) {
      out[row.plugin_id] = { version: toInt(row.version, 1), state: parseJson(row.state_json, {}) };
    }
    return out;
  }

  function snapshot(db, profileId) {
    const base = profileObject(db, profileId);
    return {
      format: 'isekai-save-snapshot',
      formatVersion: 4,
      revision: base.revision,
      updatedAt: base.updatedAt || now(),
      profile: base.profile,
      activeRun: activeRunObject(db, profileId),
      awardRain: awardRainObject(db, profileId),
      pluginState: pluginStateObject(db, profileId),
    };
  }

  function applyProfile(db, profileId, profile) {
    if (!profile) return;
    const current = q1(db, 'SELECT * FROM profile_state WHERE profile_id = ?', [profileId]);
    if (!current) throw err('NOT_FOUND', 'profile state not found: ' + profileId);
    const merged = {};
    for (const [key, column] of Object.entries(PROFILE_FIELDS)) {
      merged[key] = profile[key] !== undefined ? profile[key] : current[column];
    }
    const votes = profile.eventVotes !== undefined
      ? profile.eventVotes
      : parseJson(current.event_votes_json, {});
    run(db,
      'UPDATE profile_state SET level=?, un_experience=?, use_progress_exp=?, attribute=?, reset_unmber=?, power_att=?, wisdom_att=?, physique_att=?, family_att=?, gift_talents=?, gifts_today=?, gift_day=?, un_used_time=?, event_votes_json=?, updated_at=? WHERE profile_id=?',
      [
        toInt(merged.level), toInt(merged.unExperience), toInt(merged.useProgressExp), toInt(merged.attribute),
        toInt(merged.resetUnmber, 1), toInt(merged.powerAtt), toInt(merged.wisdomAtt), toInt(merged.physiqueAtt),
        toInt(merged.familyAtt), toInt(merged.giftTalents), toInt(merged.giftsToday), String(merged.giftDay || ''),
        String(merged.unUsedTime || ''), toJson(votes, {}), now(), profileId,
      ]);
    if (Array.isArray(profile.roles)) {
      run(db, 'DELETE FROM bond_roles WHERE profile_id = ?', [profileId]);
      for (const role of profile.roles) {
        run(db, 'INSERT INTO bond_roles(profile_id, role_id, name, rank, level, exp, gift_max, gift_number) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          [profileId, toInt(role.id), String(role.name || ''), String(role.rank || ''), toInt(role.level), toInt(role.exp),
            toInt(role.giftNumberMax !== undefined ? role.giftNumberMax : role.giftMax, 10), toInt(role.giftNumber, 5)]);
      }
    }
    if (Array.isArray(profile.usedCodes)) {
      run(db, 'DELETE FROM used_codes WHERE profile_id = ?', [profileId]);
      const seen = new Set();
      for (const code of profile.usedCodes) {
        const text = String(code || '');
        if (!text || seen.has(text)) continue;
        seen.add(text);
        run(db, 'INSERT INTO used_codes(profile_id, code, redeemed_at) VALUES (?, ?, ?)', [profileId, text, now()]);
      }
    }
  }

  function applyActiveRun(db, profileId, activeRun) {
    if (activeRun === null || activeRun === undefined) {
      run(db, 'DELETE FROM active_runs WHERE profile_id = ?', [profileId]);
      return;
    }
    const save = activeRun.save || {};
    const extras = activeRun.extras || {};
    const ts = now();
    run(db,
      'INSERT INTO active_runs(profile_id, version, world, root_id, seed, event_id, year, ended, str, wit, physique, fam, phy, lick, agi, charm, site, profession, talent_ids_json, consumed_json, history_json, events_played, award_rain_id, updated_at) ' +
      'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ' +
      'ON CONFLICT(profile_id) DO UPDATE SET version=excluded.version, world=excluded.world, root_id=excluded.root_id, seed=excluded.seed, event_id=excluded.event_id, year=excluded.year, ended=excluded.ended, str=excluded.str, wit=excluded.wit, physique=excluded.physique, fam=excluded.fam, phy=excluded.phy, lick=excluded.lick, agi=excluded.agi, charm=excluded.charm, site=excluded.site, profession=excluded.profession, talent_ids_json=excluded.talent_ids_json, consumed_json=excluded.consumed_json, history_json=excluded.history_json, events_played=excluded.events_played, award_rain_id=excluded.award_rain_id, updated_at=excluded.updated_at',
      [
        profileId, toInt(save.version, 1), String(activeRun.world || ''),
        activeRun.rootId == null ? null : String(activeRun.rootId),
        activeRun.seed == null ? null : toInt(activeRun.seed),
        save.eventId == null ? null : String(save.eventId),
        toInt(save.year), save.ended ? 1 : 0,
        toInt(save.str), toInt(save.wit), toInt(save.physique), toInt(save.fam), toInt(save.phy),
        toInt(save.lick), toInt(save.agi), toInt(save.charm), toInt(save.site), toInt(save.profession),
        toJson(extras.talentIds, []), toJson(extras.consumed, []), toJson(extras.history, []),
        toInt(extras.eventsPlayed), activeRun.awardRainId || null, ts,
      ]);
  }

  function applyAwardRain(db, profileId, rain, lifeId) {
    if (!rain) return;
    const totalExp = rain.totalExp !== undefined ? rain.totalExp : rain.total;
    const collectedExp = rain.collectedExp !== undefined ? rain.collectedExp : rain.collected;
    const ts = now();
    run(db,
      'INSERT INTO award_rains(id, profile_id, life_id, seed, level, total_exp, collected_exp, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ' +
      'ON CONFLICT(id) DO UPDATE SET profile_id=excluded.profile_id, life_id=excluded.life_id, seed=excluded.seed, level=excluded.level, total_exp=excluded.total_exp, collected_exp=excluded.collected_exp, status=excluded.status',
      [rain.id, profileId, lifeId || rain.lifeId || null, rain.seed == null ? null : toInt(rain.seed), toInt(rain.level),
        toInt(totalExp), toInt(collectedExp), rain.status || 'pending', ts]);
    for (const ball of rain.balls || []) {
      const kind = ball.kind || (ball.gold ? 'gold' : 'white');
      const collectedAt = ball.collectedAt || (ball.collected ? ts : null);
      run(db,
        'INSERT INTO award_balls(rain_id, ball_id, value, kind, side, collected_at) VALUES (?, ?, ?, ?, ?, ?) ' +
        'ON CONFLICT(rain_id, ball_id) DO UPDATE SET value=excluded.value, kind=excluded.kind, side=excluded.side, collected_at=excluded.collected_at',
        [rain.id, toInt(ball.id), toInt(ball.value), kind, ball.side || 'left', collectedAt]);
    }
  }

  function commitCheckpoint(db, input) {
    const profileId = input.profileId || 'local:main';
    return tx(db, () => {
      checkRevision(db, profileId, input.expectedRevision);
      if (input.profile) applyProfile(db, profileId, input.profile);
      if (Object.prototype.hasOwnProperty.call(input, 'activeRun')) applyActiveRun(db, profileId, input.activeRun);
      if (input.awardRain) applyAwardRain(db, profileId, input.awardRain);
      if (input.pluginState) {
        for (const [pluginId, state] of Object.entries(input.pluginState)) {
          run(db,
            'INSERT INTO plugin_state(profile_id, plugin_id, version, state_json, updated_at) VALUES (?, ?, ?, ?, ?) ' +
            'ON CONFLICT(profile_id, plugin_id) DO UPDATE SET version=excluded.version, state_json=excluded.state_json, updated_at=excluded.updated_at',
            [profileId, pluginId, toInt(state.version, 1), toJson(state.state, {}), now()]);
        }
      }
      const revision = bumpRevision(db, profileId, input.reason || 'checkpoint');
      return { ok: true, revision, snapshot: snapshot(db, profileId) };
    });
  }

  function recordLife(db, input) {
    const profileId = input.profileId || 'local:main';
    return tx(db, () => {
      checkRevision(db, profileId, input.expectedRevision);
      if (input.profile) applyProfile(db, profileId, input.profile);
      const life = input.life || input;
      const events = Array.isArray(input.events) ? input.events : (Array.isArray(life.events) ? life.events : []);
      const lifeId = input.lifeId || life.id || ('life-' + Date.now());
      const created = now();
      run(db,
        'INSERT INTO lives(id, profile_id, world, seed, root_id, years, events_played, reason, exp_gain, attrs_json, talents_json, award_rain_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [lifeId, profileId, String(life.world || 'magic'), life.seed == null ? null : toInt(life.seed),
          life.rootId == null ? null : String(life.rootId), toInt(life.years), toInt(life.eventsPlayed),
          String(life.reason || ''), toInt(life.expGain), toJson(life.attrs, {}), toJson(life.talents, []),
          life.awardRainId || (input.awardRain && input.awardRain.id) || null, created]);
      events.forEach((event, index) => {
        run(db,
          'INSERT INTO life_events(profile_id, life_id, seq, year, event_id, content, delta) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [profileId, lifeId, toInt(event.seq, index), event.year == null ? null : toInt(event.year),
            event.eventId == null ? null : String(event.eventId), String(event.content || ''), String(event.delta || '')]);
      });
      run(db, 'DELETE FROM active_runs WHERE profile_id = ?', [profileId]);
      applyAwardRain(db, profileId, input.awardRain, lifeId);
      const revision = bumpRevision(db, profileId, input.reason || 'record-life');
      return { ok: true, revision, lifeId, snapshot: snapshot(db, profileId) };
    });
  }

  function collectAwardBall(db, input) {
    const profileId = input.profileId || 'local:main';
    return tx(db, () => {
      checkRevision(db, profileId, input.expectedRevision);
      const rain = q1(db, 'SELECT * FROM award_rains WHERE id = ? AND profile_id = ?', [input.rainId, profileId]);
      if (!rain) throw err('NOT_FOUND', 'award rain not found');
      const ball = q1(db, 'SELECT * FROM award_balls WHERE rain_id = ? AND ball_id = ?', [input.rainId, toInt(input.ballId)]);
      if (!ball) throw err('NOT_FOUND', 'award ball not found');
      const revision = revisionOf(db, profileId);
      const state = q1(db, 'SELECT un_experience FROM profile_state WHERE profile_id = ?', [profileId]);
      if (ball.collected_at) {
        return { ok: true, revision, collectedExp: toInt(rain.collected_exp), unExperience: toInt(state && state.un_experience), rainStatus: rain.status, idempotent: true };
      }
      const collectedExp = toInt(rain.collected_exp) + toInt(ball.value);
      const unExperience = toInt(state && state.un_experience) + toInt(ball.value);
      const status = collectedExp >= toInt(rain.total_exp) ? 'completed' : rain.status;
      run(db, 'UPDATE award_balls SET collected_at = ? WHERE rain_id = ? AND ball_id = ?', [now(), input.rainId, toInt(input.ballId)]);
      run(db, 'UPDATE award_rains SET collected_exp = ?, status = ? WHERE id = ?', [collectedExp, status, input.rainId]);
      run(db, 'UPDATE profile_state SET un_experience = ?, updated_at = ? WHERE profile_id = ?', [unExperience, now(), profileId]);
      const next = bumpRevision(db, profileId, input.reason || 'award-collect');
      return { ok: true, revision: next, collectedExp, unExperience, rainStatus: status };
    });
  }

  function clearRun(db, input) {
    const profileId = input.profileId || 'local:main';
    return tx(db, () => {
      checkRevision(db, profileId, input.expectedRevision);
      run(db, 'DELETE FROM active_runs WHERE profile_id = ?', [profileId]);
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
    const row = q1(db, 'SELECT version, state_json, updated_at FROM plugin_state WHERE profile_id = ? AND plugin_id = ?', [profileId || 'local:main', pluginId]);
    if (!row) return null;
    return { pluginId, version: toInt(row.version, 1), state: parseJson(row.state_json, {}), updatedAt: row.updated_at };
  }

  function savePluginState(db, profileId, pluginId, state, input) {
    return tx(db, () => {
      checkRevision(db, profileId, input && input.expectedRevision);
      run(db,
        'INSERT INTO plugin_state(profile_id, plugin_id, version, state_json, updated_at) VALUES (?, ?, ?, ?, ?) ' +
        'ON CONFLICT(profile_id, plugin_id) DO UPDATE SET version=excluded.version, state_json=excluded.state_json, updated_at=excluded.updated_at',
        [profileId, pluginId, toInt(state && state.version, 1), toJson(state && state.state, {}), now()]);
      const revision = bumpRevision(db, profileId, 'plugin-state');
      return { ok: true, revision, pluginState: loadPluginState(db, profileId, pluginId) };
    });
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

  window.IsekaiSqliteCore = {
    now,
    err,
    q,
    q1,
    run,
    tx,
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
    getStatus,
  };
})();
