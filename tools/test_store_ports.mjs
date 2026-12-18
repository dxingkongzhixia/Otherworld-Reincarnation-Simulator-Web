import { SQL_DEPS } from './paths.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEPS = SQL_DEPS;
const req = createRequire(path.join(DEPS, 'package.json'));
const initSqlJs = req('sql.js').default || req('sql.js');
const fake = req('fake-indexeddb');
const indexedDB = fake.indexedDB || fake.default.indexedDB;

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

function loadSandbox(files, extra = {}) {
  const context = {
    window: {},
    console,
    setTimeout,
    clearTimeout,
    atob,
    btoa,
    crypto: globalThis.crypto,
    indexedDB,
    fetch,
    ...extra,
  };
  vm.createContext(context);
  for (const file of files) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), context, { filename: file });
  }
  return context;
}

function base64ToU8(b64) {
  return Uint8Array.from(Buffer.from(b64, 'base64'));
}

function loadWasmBase64() {
  const context = { window: {} };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'web', 'vendor', 'sql.js', 'sql-wasm-base64.js'), 'utf8'), context);
  return context.window.__ISEKAI_SQL_WASM_BASE64__;
}

function fullProfile(snapshot, overrides = {}) {
  return Object.assign({}, snapshot.profile, overrides);
}

function lifePayload() {
  return {
    life: {
      world: 'magic',
      seed: 42,
      rootId: '1000001',
      years: 20,
      eventsPlayed: 2,
      reason: '寿终',
      expGain: 20,
      attrs: { str: 9 },
      talents: ['测试'],
    },
    events: [
      { seq: 0, year: 0, eventId: '1000001', content: '开始', delta: '' },
      { seq: 1, year: 1, eventId: '1000002', content: '结束', delta: '属性 力量+1' },
    ],
    awardRain: {
      id: 'rain-1',
      seed: 7,
      level: 2,
      totalExp: 20,
      collectedExp: 0,
      status: 'active',
      balls: [
        { id: 0, value: 8, kind: 'white', side: 'left', collectedAt: null },
        { id: 1, value: 12, kind: 'gold', side: 'right', collectedAt: null },
      ],
    },
  };
}

async function main() {
  const SQL = await initSqlJs({ wasmBinary: base64ToU8(loadWasmBase64()).buffer });
  const schemaSql = fs.readFileSync(path.join(ROOT, 'db', 'schema-v6.sql'), 'utf8');
  const browserCtx = loadSandbox([
    'web/adapters/store/sqlite-core.js',
    'web/adapters/store/browser-sqlite-store.js',
  ], { initSqlJs });
  const BrowserSqliteStore = browserCtx.window.BrowserSqliteStore;

  // BrowserSqliteStore: sql.js + fake IndexedDB, including persistence across
  // a close/open cycle.
  const browser = BrowserSqliteStore.create({ sqlJs: SQL, schemaSql, profileId: 'local:main' });
  await browser.open();
  let snap = await browser.loadSnapshot();
  assert.equal(snap.revision, 0);
  assert.equal(snap.profile.unExperience, 0);
  await browser.commitCheckpoint({
    expectedRevision: snap.revision,
    reason: 'test-profile',
    profile: fullProfile(snap, { level: 1, unExperience: 100, powerAtt: 8, physiqueAtt: 8, familyAtt: 4 }),
    activeRun: {
      world: 'magic',
      rootId: '1000001',
      seed: 42,
      save: { version: 1, eventId: '1000042', year: 5, ended: false, str: 9 },
      extras: { talentIds: [89], consumed: ['1000001'], eventsPlayed: 3, history: [] },
    },
    pluginState: { 'example.plugin': { version: 1, state: { theme: 'dark' } } },
    awardRain: {
      id: 'rain-cp',
      seed: 7,
      level: 1,
      totalExp: 20,
      collectedExp: 0,
      status: 'active',
      balls: [
        { id: 1, value: 8, kind: 'white', side: 'left' },
        { id: 2, value: 12, kind: 'gold', side: 'right', collectedAt: '2026-01-01T00:00:00Z' },
      ],
    },
  });
  snap = await browser.loadSnapshot();
  assert.equal(snap.revision, 1);
  assert.equal(snap.profile.level, 1);
  assert.equal(snap.activeRun.world, 'magic');
  assert.equal(snap.pluginState['example.plugin'].state.theme, 'dark');
  assert.equal(snap.awardRain.id, 'rain-cp');
  assert.equal(snap.awardRain.balls.length, 2);
  assert.equal(snap.awardRain.balls[1].collectedAt, '2026-01-01T00:00:00Z');

  const life = lifePayload();
  const lifeResult = await browser.recordLife({
    expectedRevision: snap.revision,
    reason: 'test-life',
    profile: fullProfile(snap),
    life: life.life,
    events: life.events,
    awardRain: life.awardRain,
  });
  snap = await browser.loadSnapshot();
  assert.equal(snap.revision, 2);
  assert.equal(snap.activeRun, null);
  assert.equal(snap.awardRain.id, 'rain-1');
  assert.equal((await browser.listLives()).length, 1);
  assert.equal((await browser.loadLife(lifeResult.lifeId)).events.length, 2);

  const collect = await browser.collectAwardBall({ expectedRevision: snap.revision, rainId: 'rain-1', ballId: 0 });
  assert.equal(collect.collectedExp, 8);
  assert.equal(collect.unExperience, 108);
  const again = await browser.collectAwardBall({ expectedRevision: collect.revision, rainId: 'rain-1', ballId: 0 });
  assert.equal(again.idempotent, true);
  assert.equal(again.unExperience, 108);

  // v6 event votes: one vote per profile/event, aggregate deltas in event_stats.
  let vstats = await browser.getEventStats({ world: 'xiuxian', eventIds: ['2000001', '2000002'] });
  assert.deepEqual(
    [vstats['2000001'].world, vstats['2000001'].eventId, vstats['2000001'].likeDelta, vstats['2000001'].dislikeDelta, vstats['2000001'].myVote],
    ['xiuxian', '2000001', 0, 0, 0]
  );
  let vote = await browser.setEventVote({ world: 'xiuxian', eventId: '2000001', value: 1 });
  assert.deepEqual([vote.value, vote.myVote, vote.likeDelta, vote.dislikeDelta], [1, 1, 1, 0]);
  vote = await browser.setEventVote({ world: 'xiuxian', eventId: '2000001', value: 1 });
  assert.deepEqual([vote.likeDelta, vote.dislikeDelta], [1, 0], 'same-direction repeat must be idempotent');
  vote = await browser.setEventVote({ world: 'xiuxian', eventId: '2000001', value: -1 });
  assert.deepEqual([vote.myVote, vote.likeDelta, vote.dislikeDelta], [-1, 0, 1], 'like -> dislike moves the delta');
  vote = await browser.setEventVote({ world: 'magic', eventId: '2000001', value: 1 });
  assert.deepEqual([vote.likeDelta, vote.dislikeDelta], [1, 0], 'same event id in another world is separate');
  vote = await browser.setEventVote({ world: 'xiuxian', eventId: '2000002', value: 1 });
  assert.deepEqual([vote.likeDelta, vote.dislikeDelta], [1, 0], 'another event in the same world is separate');
  vote = await browser.setEventVote({ world: 'xiuxian', eventId: '2000001', value: 0 });
  assert.deepEqual([vote.myVote, vote.likeDelta, vote.dislikeDelta], [0, 0, 0], 'cancel removes the vote and delta');
  vote = await browser.setEventVote({ world: 'xiuxian', eventId: '2000001', value: 1 });
  vstats = await browser.getEventStats({ world: 'xiuxian', eventIds: ['2000001', '2000002', 'missing'] });
  assert.deepEqual([vstats['2000001'].likeDelta, vstats['2000001'].myVote], [1, 1]);
  assert.deepEqual([vstats['2000002'].likeDelta, vstats['2000002'].myVote], [1, 1]);
  assert.deepEqual([vstats.missing.likeDelta, vstats.missing.myVote], [0, 0]);
  await assert.rejects(browser.setEventVote({ world: 'invalid', eventId: '1', value: 1 }), (e) => e.code === 'VALIDATION_FAILED');
  await assert.rejects(browser.setEventVote({ world: 'xiuxian', eventId: '1', value: 2 }), (e) => e.code === 'VALIDATION_FAILED');
  snap = await browser.loadSnapshot();
  assert.equal(Object.prototype.hasOwnProperty.call(snap.profile, 'eventVotes'), false, 'votes must stay out of profile JSON');

  const bundle = await browser.exportBundle();
  assert.ok(bundle.length > 1000);
  await browser.close();

  const browser2 = BrowserSqliteStore.create({ sqlJs: SQL, schemaSql, profileId: 'local:main' });
  await browser2.open();
  const persisted = await browser2.loadSnapshot();
  assert.equal(persisted.revision, 3);
  assert.equal(persisted.profile.unExperience, 108);
  assert.equal(persisted.awardRain.collectedExp, 8);
  const persistedVotes = await browser2.getEventStats({ world: 'xiuxian', eventIds: ['2000001', '2000002'] });
  assert.deepEqual([persistedVotes['2000001'].likeDelta, persistedVotes['2000001'].myVote], [1, 1], 'browser votes survive reopen');
  assert.deepEqual([persistedVotes['2000002'].likeDelta, persistedVotes['2000002'].myVote], [1, 1]);
  const imported = await browser2.importBundle(bundle);
  assert.equal(imported.snapshot.revision, 3);
  assert.equal(imported.snapshot.profile.unExperience, 108);

  // StoreCompat still hands recordLife a flat payload; the v5 core must
  // accept both {life, events} and the legacy flat shape.
  const flatLife = await browser2.recordLife(Object.assign({}, life.life, {
    events: life.events,
    reason: 'flat-shape',
  }));
  const flatLoaded = await browser2.loadLife(flatLife.lifeId);
  assert.equal(flatLoaded.world, life.life.world);
  assert.equal(flatLoaded.events.length, 2);
  await browser2.close();
  console.log('PASS BrowserSqliteStore (sql.js + fake IndexedDB)');

  // v5 -> v6 migration: profile.eventVotes is moved into event_votes / event_stats.
  {
    const CORE = browserCtx.window.IsekaiSqliteCore;
    const db = new SQL.Database();
    db.exec(fs.readFileSync(path.join(ROOT, 'tools', 'fixtures', 'schema-v5.sql'), 'utf8'));
    db.run("INSERT INTO schema_meta(key, value) VALUES ('schema_version', '5')");
    db.run("INSERT INTO schema_meta(key, value) VALUES ('store_kind', 'browser')");
    const ts = '2026-01-01T00:00:00Z';
    db.run("INSERT INTO profiles(id, account_id, guest_id, kind, display_name, revision, created_at, updated_at) VALUES ('local:main', NULL, 'local-guest:main', 'local-guest', 'local', 4, ?, ?)", [ts, ts]);
    const legacyState = {
      profile: { level: 2, eventVotes: { 'xiuxian:2000001': 1, 'magic:1000002': -1, 'badworld:1': 1, 'xiuxian:': 1 } },
      activeRun: null, awardRain: null, pluginState: {},
    };
    db.run('INSERT INTO save_state(profile_id, data_json, updated_at) VALUES (?, ?, ?)', ['local:main', JSON.stringify(legacyState), ts]);
    assert.equal(CORE.ensureSchema(db), '6');
    const row = CORE.q1(db, "SELECT value FROM schema_meta WHERE key = 'schema_version'");
    assert.equal(row.value, '6');
    const migratedState = JSON.parse(CORE.q1(db, 'SELECT data_json FROM save_state WHERE profile_id = ?', ['local:main']).data_json);
    assert.equal('eventVotes' in migratedState.profile, false, 'migration strips legacy eventVotes');
    assert.equal(migratedState.profile.level, 2, 'migration keeps other profile fields');
    const xiuxian = CORE.getEventStats(db, 'xiuxian', ['2000001'], 'profile:local:main');
    assert.deepEqual([xiuxian['2000001'].likeDelta, xiuxian['2000001'].myVote], [1, 1]);
    const magic = CORE.getEventStats(db, 'magic', ['1000002'], 'profile:local:main');
    assert.deepEqual([magic['1000002'].dislikeDelta, magic['1000002'].myVote], [1, -1]);
    const otherVoter = CORE.getEventStats(db, 'xiuxian', ['2000001'], 'profile:someone-else');
    assert.deepEqual([otherVoter['2000001'].likeDelta, otherVoter['2000001'].myVote], [1, 0], 'another voter sees aggregate but no personal vote');
    const badCount = CORE.q1(db, 'SELECT count(*) AS c FROM event_votes');
    assert.equal(badCount.c, 2, 'malformed keys are skipped during migration');
    db.close();
    console.log('PASS v5 -> v6 event vote migration');
  }

  // LocalSqliteStore against tools/store_server.py.
  const tmp = path.join(ROOT, '_tmp', 'storeport-p4');
  fs.mkdirSync(tmp, { recursive: true });
  const dbPath = path.join(tmp, 'local.db');
  if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);
  const port = 8895;
  const url = `http://127.0.0.1:${port}/api/v1/store/rpc`;
  const child = spawn('python', [path.join(ROOT, 'tools', 'store_server.py'), '--db', dbPath, '--port', String(port)], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  try {
    let ready = false;
    for (let i = 0; i < 60; i++) {
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ method: 'status', params: {} }),
        });
        if (res.ok) { ready = true; break; }
      } catch (e) { /* retry */ }
      await sleep(100);
    }
    assert.equal(ready, true, 'local store server did not start');

    const localCtx = loadSandbox(['web/adapters/store/local-sqlite-store.js']);
    const LocalSqliteStore = localCtx.window.LocalSqliteStore;
    const local = LocalSqliteStore.create({ baseUrl: url });
    const status = await local.open();
    assert.equal(status.backend, 'local-sqlite');
    let lsnap = await local.loadSnapshot();
    assert.equal(lsnap.revision, 0);
    await local.commitCheckpoint({
      expectedRevision: lsnap.revision,
      reason: 'local-test',
      profile: fullProfile(lsnap, { level: 2, unExperience: 50 }),
      activeRun: {
        world: 'xiuxian', rootId: '2000001', seed: 9,
        save: { version: 1, eventId: '2000002', year: 3, ended: false },
        extras: { talentIds: [], consumed: [], eventsPlayed: 2, history: [] },
      },
      pluginState: { 'example.plugin': { version: 1, state: { theme: 'dark' } } },
      awardRain: {
        id: 'rain-cp',
        seed: 7,
        level: 2,
        totalExp: 20,
        collectedExp: 0,
        status: 'active',
        balls: [
          { id: 1, value: 8, kind: 'white', side: 'left' },
          { id: 2, value: 12, kind: 'gold', side: 'right' },
        ],
      },
    });
    lsnap = await local.loadSnapshot();
    assert.equal(lsnap.revision, 1);
    assert.equal(lsnap.profile.level, 2);
    assert.equal(lsnap.activeRun.world, 'xiuxian');
    assert.equal(lsnap.awardRain.id, 'rain-cp');

    const ll = lifePayload();
    await local.recordLife({
      expectedRevision: lsnap.revision,
      reason: 'local-life',
      profile: fullProfile(lsnap),
      life: ll.life,
      events: ll.events,
      awardRain: ll.awardRain,
    });
    lsnap = await local.loadSnapshot();
    assert.equal(lsnap.activeRun, null);
    assert.equal(lsnap.awardRain.id, 'rain-1');
    const lcollect = await local.collectAwardBall({ expectedRevision: lsnap.revision, rainId: 'rain-1', ballId: 0 });
    assert.equal(lcollect.collectedExp, 8);
    assert.equal(lcollect.unExperience, 58);
    assert.equal((await local.listLives()).length, 1);
    assert.equal((await local.loadPluginState('example.plugin')).state.theme, 'dark');

    let lvote = await local.getEventStats({ world: 'xiuxian', eventIds: ['2000001'] });
    assert.deepEqual([lvote['2000001'].likeDelta, lvote['2000001'].myVote], [0, 0]);
    lvote = await local.setEventVote({ world: 'xiuxian', eventId: '2000001', value: 1 });
    assert.deepEqual([lvote.value, lvote.myVote, lvote.likeDelta, lvote.dislikeDelta], [1, 1, 1, 0]);
    lvote = await local.setEventVote({ world: 'xiuxian', eventId: '2000001', value: 1 });
    assert.deepEqual([lvote.likeDelta, lvote.dislikeDelta], [1, 0], 'local repeat vote is idempotent');
    lvote = await local.setEventVote({ world: 'xiuxian', eventId: '2000001', value: 0 });
    assert.deepEqual([lvote.myVote, lvote.likeDelta, lvote.dislikeDelta], [0, 0, 0], 'local cancel removes delta');
    lvote = await local.setEventVote({ world: 'xiuxian', eventId: '2000001', value: 1 });
    lsnap = await local.loadSnapshot();
    assert.equal(Object.prototype.hasOwnProperty.call(lsnap.profile, 'eventVotes'), false, 'local profile JSON stays clean');
    assert.equal(lsnap.revision, 3, 'voting does not bump profile revision');

    const lbundle = await local.exportBundle();
    assert.ok(lbundle.length > 1000);
    const limported = await local.importBundle(lbundle);
    assert.equal(limported.snapshot.revision, 3);
    lvote = await local.getEventStats({ world: 'xiuxian', eventIds: ['2000001'] });
    assert.deepEqual([lvote['2000001'].likeDelta, lvote['2000001'].myVote], [1, 1], 'local export/import keeps votes');
    await local.close();
    console.log('PASS LocalSqliteStore (tools/store_server.py)');
  } finally {
    child.kill();
    await sleep(200);
  }

  console.log('\nSTORE PORT TEST PASS');
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
});
