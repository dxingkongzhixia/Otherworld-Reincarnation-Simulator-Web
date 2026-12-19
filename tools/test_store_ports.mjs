import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

function loadSandbox(files, extra = {}) {
  const context = { window: {}, console, setTimeout, clearTimeout, atob, btoa, fetch, ...extra };
  vm.createContext(context);
  for (const file of files) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), context, { filename: file });
  }
  return context;
}

function fullProfile(snapshot, overrides = {}) {
  return Object.assign({}, snapshot.profile, overrides);
}

function lifePayload() {
  return {
    life: {
      world: 'magic', seed: 42, rootId: '1000001', years: 20, eventsPlayed: 2,
      reason: '寿终', expGain: 20, attrs: { str: 9 }, talents: ['测试'],
    },
    events: [
      { seq: 0, year: 0, eventId: '1000001', content: '开始', delta: '' },
      { seq: 1, year: 1, eventId: '1000002', content: '结束', delta: '属性 力量+1' },
    ],
    awardRain: {
      id: 'rain-1', seed: 7, level: 2, totalExp: 20, collectedExp: 0, status: 'active',
      balls: [
        { id: 0, value: 8, kind: 'white', side: 'left', collectedAt: null },
        { id: 1, value: 12, kind: 'gold', side: 'right', collectedAt: null },
      ],
    },
  };
}

async function main() {
  // LocalSqliteStore against tools/store_server.py (the only JS StorePort client).
  const tmp = path.join(ROOT, '_tmp', 'storeport-p4');
  fs.mkdirSync(tmp, { recursive: true });
  const dbPath = path.join(tmp, 'local.db');
  for (const suffix of ['', '-wal', '-shm']) {
    try { fs.unlinkSync(dbPath + suffix); } catch (e) { /* ignore */ }
  }
  let url = '';
  let serverError = '';
  const child = spawn('python', [path.join(ROOT, 'tools', 'store_server.py'), '--db', dbPath, '--port', '0'], {
    cwd: ROOT, env: Object.assign({}, process.env, { PYTHONUNBUFFERED: '1' }), stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    for (const line of chunk.split(/\r?\n/)) {
      if (!line.trim()) continue;
      try { url = JSON.parse(line).url || url; } catch (e) { /* ignore non-json log */ }
    }
  });
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => { serverError += String(chunk); if (serverError.length > 4000) serverError = serverError.slice(-4000); });
  try {
    let ready = false;
    for (let i = 0; i < 60; i++) {
      try {
        if (!url) throw new Error('server url not ready');
        const res = await fetch(url, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ method: 'status', params: {} }),
        });
        if (res.ok) { ready = true; break; }
      } catch (e) { /* retry */ }
      await sleep(100);
    }
    assert.equal(ready, true, 'local store server did not start: ' + serverError);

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
        id: 'rain-cp', seed: 7, level: 2, totalExp: 20, collectedExp: 0, status: 'active',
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

    // v6 event votes over the local RPC (object params, aggregate delta).
    let lvote = await local.getEventStats({ world: 'xiuxian', eventIds: ['2000001'] });
    assert.deepEqual([lvote['2000001'].likeDelta, lvote['2000001'].myVote], [0, 0]);
    lvote = await local.setEventVote({ world: 'xiuxian', eventId: '2000001', value: 1 });
    assert.deepEqual([lvote.value, lvote.myVote, lvote.likeDelta, lvote.dislikeDelta], [1, 1, 1, 0]);
    lvote = await local.setEventVote({ world: 'xiuxian', eventId: '2000001', value: 1 });
    assert.deepEqual([lvote.likeDelta, lvote.dislikeDelta], [1, 0], 'local repeat vote is idempotent');
    lvote = await local.setEventVote({ world: 'xiuxian', eventId: '2000001', value: -1 });
    assert.deepEqual([lvote.myVote, lvote.likeDelta, lvote.dislikeDelta], [-1, 0, 1], 'local like -> dislike moves delta');
    lvote = await local.setEventVote({ world: 'magic', eventId: '2000001', value: 1 });
    assert.deepEqual([lvote.likeDelta, lvote.dislikeDelta], [1, 0], 'same id in another world is separate');
    lvote = await local.setEventVote({ world: 'xiuxian', eventId: '2000001', value: 0 });
    assert.deepEqual([lvote.myVote, lvote.likeDelta, lvote.dislikeDelta], [0, 0, 0], 'local cancel removes delta');
    lvote = await local.setEventVote({ world: 'xiuxian', eventId: '2000001', value: 1 });
    let lstats = await local.getEventStats({ world: 'xiuxian', eventIds: ['2000001', '2999999', 'missing'] });
    assert.deepEqual([lstats['2000001'].likeDelta, lstats['2000001'].myVote], [1, 1]);
    assert.deepEqual([lstats['2999999'].likeDelta, lstats['2999999'].myVote], [0, 0]);
    assert.deepEqual([lstats.missing.likeDelta, lstats.missing.myVote], [0, 0]);
    await assert.rejects(local.setEventVote({ world: 'invalid world!', eventId: '1', value: 1 }), (e) => e.code === 'VALIDATION_FAILED');
    // ADR-0111: well-formed content-world ids are accepted by storage/votes
    const cwvote = await local.setEventVote({ world: 'demo_world', eventId: '9000001', value: 1 });
    assert.deepEqual([cwvote.likeDelta, cwvote.myVote], [1, 1]);
    await local.setEventVote({ world: 'demo_world', eventId: '9000001', value: 0 });
    await assert.rejects(local.setEventVote({ world: 'xiuxian', eventId: '1', value: 2 }), (e) => e.code === 'VALIDATION_FAILED');

    lsnap = await local.loadSnapshot();
    assert.equal(lsnap.revision, 3, 'voting does not bump profile revision');
    assert.equal(Object.prototype.hasOwnProperty.call(lsnap.profile, 'eventVotes'), false, 'local profile JSON stays clean');

    const lbundle = await local.exportBundle();
    assert.ok(lbundle.length > 1000);
    const limported = await local.importBundle(lbundle);
    assert.equal(limported.snapshot.revision, 3);
    lvote = await local.getEventStats({ world: 'xiuxian', eventIds: ['2000001'] });
    assert.deepEqual([lvote['2000001'].likeDelta, lvote['2000001'].myVote], [1, 1], 'local export/import keeps votes');
    await local.close();
    console.log('PASS LocalSqliteStore (tools/store_server.py) + v6 votes/export-import');

    console.log('\nSTORE PORT TEST PASS');
  } finally {
    child.kill();
    await sleep(200);
  }
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
});
