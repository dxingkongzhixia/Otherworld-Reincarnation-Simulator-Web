import { SQL_DEPS } from './paths.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const req = createRequire(path.join(SQL_DEPS, 'package.json'));
const initSqlJs = req('sql.js').default || req('sql.js');

function loadCore() {
  const ctx = { window: {}, console };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'web', 'adapters', 'store', 'sqlite-core.js'), 'utf8'), ctx, { filename: 'sqlite-core.js' });
  return ctx.window.IsekaiSqliteCore;
}

async function main() {
  const SQL = await initSqlJs();
  const CORE = loadCore();
  const schemaV4 = fs.readFileSync(path.join(ROOT, 'tools', 'fixtures', 'schema-v4.sql'), 'utf8');
  const schemaV5 = fs.readFileSync(path.join(ROOT, 'db', 'schema-v5.sql'), 'utf8');
  const db = new SQL.Database();
  db.exec(schemaV4);
  const ts = '2026-01-02T03:04:05Z';
  CORE.run(db, "INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('schema_version', '4')");
  CORE.run(db, "INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('store_kind', 'browser')");
  CORE.run(db, "INSERT INTO profiles(id, account_id, guest_id, kind, display_name, revision, created_at, updated_at) VALUES (?, NULL, ?, 'local-guest', 'local', 7, ?, ?)", ['local:main', 'local-guest:main', ts, ts]);
  CORE.run(db,
    'INSERT INTO profile_state(profile_id, level, un_experience, use_progress_exp, attribute, reset_unmber, power_att, wisdom_att, physique_att, family_att, gift_talents, gifts_today, gift_day, un_used_time, event_votes_json, play_event_number, local_award_number, award_frequency, updated_at) ' +
    'VALUES (?, 12, 340, 80, 3, 2, 15, 8, 12, 6, 2, 1, ?, ?, ?, 0, 0, 0, ?)',
    ['local:main', '2026-01-02', 'today', JSON.stringify({ 'xiuxian:2000001': 1 }), ts]);
  CORE.run(db, 'INSERT INTO bond_roles(profile_id, role_id, name, rank, level, exp, gift_max, gift_number) VALUES (?, 0, ?, ?, 5, 40, 10, 3)', ['local:main', '白洛竹', 'SR']);
  CORE.run(db, 'INSERT INTO bond_roles(profile_id, role_id, name, rank, level, exp, gift_max, gift_number) VALUES (?, 1, ?, ?, 0, 0, 10, 5)', ['local:main', '白洛竹', 'SSR']);
  CORE.run(db, 'INSERT INTO used_codes(profile_id, code, redeemed_at) VALUES (?, ?, ?)', ['local:main', 'SEED', ts]);
  CORE.run(db,
    'INSERT INTO active_runs(profile_id, version, world, root_id, seed, event_id, year, ended, str, wit, physique, fam, phy, lick, agi, charm, site, profession, talent_ids_json, consumed_json, history_json, events_played, award_rain_id, updated_at) ' +
    'VALUES (?, 1, ?, ?, ?, ?, ?, 0, 9, 8, 7, 6, 5, 4, 3, 2, 1, 2, ?, ?, ?, 4, NULL, ?)',
    ['local:main', 'xiuxian', '1000001', 42, '2000001', 3, '[89]', '["2000001"]', '[{"year":1,"content":"开始"}]', ts]);
  CORE.run(db, 'INSERT INTO award_rains(id, profile_id, life_id, seed, level, total_exp, collected_exp, status, created_at) VALUES (?, ?, NULL, 7, 2, 20, 0, ?, ?)', ['rain-1', 'local:main', 'active', ts]);
  CORE.run(db, 'INSERT INTO award_balls(rain_id, ball_id, value, kind, side, collected_at) VALUES (?, 0, 8, ?, ?, NULL)', ['rain-1', 'white', 'left']);
  CORE.run(db, 'INSERT INTO award_balls(rain_id, ball_id, value, kind, side, collected_at) VALUES (?, 1, 12, ?, ?, NULL)', ['rain-1', 'gold', 'right']);
  CORE.run(db, "INSERT INTO plugin_state(profile_id, plugin_id, version, state_json, updated_at) VALUES (?, ?, 1, ?, ?)", ['local:main', 'example.plugin', JSON.stringify({ theme: 'dark' }), ts]);
  CORE.run(db, "INSERT INTO lives(id, profile_id, world, seed, root_id, years, events_played, reason, exp_gain, attrs_json, talents_json, award_rain_id, created_at) VALUES ('life-1', ?, 'magic', 42, '1000001', 20, 2, '寿终', 20, '{}', '[]', NULL, ?)", ['local:main', ts]);
  CORE.run(db, "INSERT INTO life_events(profile_id, life_id, seq, year, event_id, content, delta) VALUES (?, 'life-1', 0, 0, '1000001', '开始', '')", ['local:main']);

  assert.equal(CORE.ensureSchema(db, schemaV5), '5');
  assert.equal(CORE.q1(db, "SELECT value FROM schema_meta WHERE key = 'schema_version'").value, '5');
  const tables = CORE.q(db, "SELECT name FROM sqlite_master WHERE type='table'").map((r) => r.name);
  for (const oldTable of ['profile_state', 'bond_roles', 'used_codes', 'active_runs', 'award_rains', 'award_balls', 'plugin_state']) {
    assert.equal(tables.includes(oldTable), false, oldTable + ' must be dropped after migration');
  }
  assert.ok(tables.includes('save_state'), 'save_state table must exist');
  const snap = JSON.parse(JSON.stringify(CORE.snapshot(db, 'local:main')));
  assert.equal(snap.formatVersion, 5);
  assert.equal(snap.revision, 7);
  assert.equal(snap.profile.level, 12);
  assert.equal(snap.profile.unExperience, 340);
  assert.equal(snap.profile.powerAtt, 15);
  assert.equal(snap.profile.giftDay, '2026-01-02');
  assert.equal(snap.profile.unUsedTime, 'today');
  assert.deepEqual(snap.profile.eventVotes, { 'xiuxian:2000001': 1 });
  assert.deepEqual(snap.profile.usedCodes, ['SEED']);
  assert.equal(snap.profile.roles.length, 2);
  assert.equal(snap.profile.roles[0].giftNumber, 3);
  assert.equal(snap.profile.roles[0].giftMax, 10);
  assert.equal(snap.activeRun.world, 'xiuxian');
  assert.equal(snap.activeRun.rootId, '1000001');
  assert.equal(snap.activeRun.save.eventId, '2000001');
  assert.deepEqual(snap.activeRun.extras.talentIds, [89]);
  assert.deepEqual(snap.activeRun.extras.consumed, ['2000001']);
  assert.equal(snap.activeRun.extras.eventsPlayed, 4);
  assert.equal(snap.awardRain.id, 'rain-1');
  assert.equal(snap.awardRain.totalExp, 20);
  assert.equal(snap.awardRain.balls.length, 2);
  assert.equal(snap.awardRain.balls[1].kind, 'gold');
  assert.equal(snap.pluginState['example.plugin'].state.theme, 'dark');
  assert.equal(CORE.listLives(db, 'local:main').length, 1);
  assert.equal(CORE.loadLife(db, 'life-1').events.length, 1);
  // Idempotent second ensure.
  assert.equal(CORE.ensureSchema(db, schemaV5), '5');

  // Fresh v5 database: initSchema + ensureProfile gives a complete blank profile.
  const fresh = new SQL.Database();
  CORE.initSchema(fresh, schemaV5, 'browser');
  CORE.ensureProfile(fresh, 'local:main', 'local-guest:main', 'local');
  const blank = JSON.parse(JSON.stringify(CORE.snapshot(fresh, 'local:main')));
  assert.equal(blank.revision, 0);
  assert.equal(blank.formatVersion, 5);
  assert.equal(blank.profile.resetUnmber, 1);
  assert.deepEqual(blank.profile.roles.map((r) => r.rank), ['SR', 'SSR']);
  assert.deepEqual(blank.profile.eventVotes, {});
  console.log('MIGRATE V4->V5 JS TEST PASS');
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
});
