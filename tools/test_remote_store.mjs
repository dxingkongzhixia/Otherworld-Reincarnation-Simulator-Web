import { API_LIBS } from './paths.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = path.join(ROOT, '_tmp', 'api-v1');
const DB = path.join(TMP, 'remote.db');
const PORT = 8897;
const BASE = `http://127.0.0.1:${PORT}/api/v1`;
const DEPS = API_LIBS;

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

function loadRemote() {
  const ctx = {
    window: {},
    console,
    setTimeout,
    clearTimeout,
    fetch,
    Date,
    Math,
    JSON,
    Object,
    Array,
    Number,
    String,
    Boolean,
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'web', 'adapters', 'store', 'remote-sqlite-store.js'), 'utf8'), ctx, { filename: 'remote-sqlite-store.js' });
  return ctx.window.RemoteSqliteStore;
}

function lifePayload(profile) {
  return {
    profile,
    life: {
      world: 'magic', seed: 42, rootId: '1000001', years: 20, eventsPlayed: 2,
      reason: '寿终', expGain: 20, attrs: { str: 9 }, talents: ['测试'],
    },
    events: [
      { seq: 0, year: 0, eventId: '1000001', content: '开始', delta: '' },
      { seq: 1, year: 1, eventId: '1000002', content: '结束', delta: '属性 力量+1' },
    ],
    awardRain: {
      id: 'rain-remote-1', seed: 7, level: 2, totalExp: 20, collectedExp: 0, status: 'active',
      balls: [
        { id: 0, value: 8, kind: 'white', side: 'left', collectedAt: null },
        { id: 1, value: 12, kind: 'gold', side: 'right', collectedAt: null },
      ],
    },
  };
}

async function main() {
  fs.mkdirSync(TMP, { recursive: true });
  for (const suffix of ['', '-wal', '-shm']) {
    try { fs.unlinkSync(DB + suffix); } catch (e) { /* ignore */ }
  }
  const env = Object.assign({}, process.env);
  env.PYTHONPATH = DEPS + (env.PYTHONPATH ? ';' + env.PYTHONPATH : '');
  const child = spawn('python', [path.join(ROOT, 'server', 'api_v1.py'), '--db', DB, '--port', String(PORT)], {
    cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'],
  });
  const stderr = [];
  child.stderr.on('data', (d) => stderr.push(d.toString()));
  try {
    let ready = false;
    for (let i = 0; i < 80; i++) {
      try {
        const res = await fetch(`http://127.0.0.1:${PORT}/health`);
        if (res.ok) { ready = true; break; }
      } catch (e) { /* retry */ }
      await sleep(100);
    }
    assert.equal(ready, true, 'server did not start: ' + stderr.join(''));

    const RemoteSqliteStore = loadRemote();
    const renewed = [];
    const remote = RemoteSqliteStore.create({ baseUrl: BASE, onSession: (s) => renewed.push(s) });
    const suffix = Date.now();
    const displayName = 'remote-' + suffix;
    const password = 'correct horse battery staple';
    const bound = await remote.bind({
      guestId: 'guest-remote-' + suffix,
      displayName,
      password,
      confirm: 'bind-and-upload',
      uploadLocalSave: false,
    });
    assert.ok(bound.session.accessToken);
    await remote.open();
    assert.equal(remote.getStatus().mode, 'hosted');
    assert.equal(remote.getStatus().authenticated, true);

    let snap = await remote.loadSnapshot();
    assert.equal(snap.revision, 0);
    const profile = Object.assign({}, snap.profile, { unExperience: 50, level: 2 });
    await remote.commitCheckpoint({
      expectedRevision: 0,
      profile,
      activeRun: {
        world: 'magic', rootId: '1000001', seed: 42,
        save: { version: 1, eventId: '1000042', year: 5, ended: false, str: 9 },
        extras: { talentIds: [89], consumed: ['1000001'], eventsPlayed: 3, history: [] },
      },
      pluginState: { 'example.plugin': { version: 1, state: { theme: 'dark' } } },
      awardRain: {
        id: 'rain-remote-cp', seed: 5, level: 2, totalExp: 30, collectedExp: 0, status: 'pending',
        balls: [{ id: 1, value: 10, kind: 'white', side: 'left' }, { id: 2, value: 20, kind: 'gold', side: 'right' }],
      },
      reason: 'remote-checkpoint',
    });
    snap = await remote.loadSnapshot();
    assert.equal(snap.revision, 1);
    assert.equal(snap.profile.unExperience, 50);
    assert.equal(snap.activeRun.world, 'magic');
    assert.equal(snap.pluginState['example.plugin'].state.theme, 'dark');
    assert.equal(snap.awardRain.id, 'rain-remote-cp');
    assert.equal(snap.awardRain.balls.length, 2);

    // Expired/invalid access token: refresh automatically and retry once.
    const oldAccess = remote.accessToken;
    remote.accessToken = 'invalid-access-token';
    const renewedSnap = await remote.loadSnapshot();
    assert.equal(renewedSnap.profile.level, 2);
    assert.notEqual(remote.accessToken, oldAccess);
    assert.ok(remote.accessToken && remote.accessToken !== 'invalid-access-token');
    assert.ok(renewed.length >= 1);
    assert.ok(renewed[renewed.length - 1].accessToken);

    const life = lifePayload(Object.assign({}, snap.profile));
    const result = await remote.recordLife({
      expectedRevision: snap.revision,
      profile: life.profile,
      life: life.life,
      events: life.events,
      awardRain: life.awardRain,
      reason: 'remote-life',
    });
    assert.equal(result.revision, 2);
    snap = await remote.loadSnapshot();
    assert.equal(snap.activeRun, null);
    assert.equal(snap.awardRain.id, 'rain-remote-1');
    assert.equal(await remote.listLives().then((x) => x.length), 1);
    assert.equal(await remote.loadLife(result.lifeId).then((x) => x.events.length), 2);

    const collect = await remote.collectAwardBall({ expectedRevision: 2, rainId: 'rain-remote-1', ballId: 0 });
    assert.equal(collect.revision, 3);
    assert.equal(collect.unExperience, 58);
    const plugin = await remote.savePluginState('example.plugin', { version: 1, state: { theme: 'light' } }, { expectedRevision: 3 });
    assert.equal(plugin.revision, 4);
    assert.equal((await remote.loadPluginState('example.plugin')).state.theme, 'light');

    await assert.rejects(
      remote.commitCheckpoint({ expectedRevision: 0, profile }),
      (e) => e.code === 'REVISION_CONFLICT'
    );
    const bundle = await remote.exportBundle();
    assert.ok(bundle.length > 1000);

    const second = RemoteSqliteStore.create({ baseUrl: BASE });
    const logged = await second.login({ login: displayName, password });
    assert.ok(logged.session.accessToken);
    await second.open();
    assert.equal((await second.loadSnapshot()).revision, 4);
    await second.refresh();
    await second.logout();
    await assert.rejects(second.loadSnapshot(), (e) => e.code === 'AUTH_REQUIRED');

    assert.equal(remote.capabilities().remoteStore, true);
    console.log('REMOTE STORE TEST PASS');
  } finally {
    child.kill();
    await sleep(200);
  }
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
});
