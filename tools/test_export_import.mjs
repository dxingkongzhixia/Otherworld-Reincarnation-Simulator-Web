import { API_LIBS } from './paths.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createCookieFetch } from './lib/fetch-cookie.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = path.join(ROOT, '_tmp', 'api-v1');
const DB = path.join(TMP, 'export.db');
const PORT = 8899;
const BASE = `http://127.0.0.1:${PORT}/api/v1`;
const DEPS = API_LIBS;

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

// One ADR-0058 session lives in an HttpOnly cookie, so every account under test
// needs its own jar; sharing one would let the second bind silently replace the
// first account's session and the isolation assertions would mean nothing.
function loadRemote() {
  const jar = createCookieFetch({ origin: `http://127.0.0.1:${PORT}` });
  const ctx = {
    window: {}, console, setTimeout, clearTimeout, fetch: jar,
    Date, Math, JSON, Object, Array, Number, String, Boolean,
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'web', 'adapters', 'store', 'remote-sqlite-store.js'), 'utf8'), ctx, { filename: 'remote-sqlite-store.js' });
  return { RemoteSqliteStore: ctx.window.RemoteSqliteStore, jar };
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

    const first = loadRemote();
    const RemoteSqliteStore = first.RemoteSqliteStore;
    const remote = RemoteSqliteStore.create({ baseUrl: BASE });
    const suffix = Date.now();
    const displayName = 'export-' + suffix;
    const password = 'correct horse battery staple';
    await remote.bind({ guestId: 'guest-export-' + suffix, displayName, password, confirm: 'bind-and-upload', uploadLocalSave: false });
    await remote.open();
    let snap = await remote.loadSnapshot();
    const profile = Object.assign({}, snap.profile, { unExperience: 100, level: 2 });
    await remote.commitCheckpoint({
      expectedRevision: 0,
      profile,
      activeRun: {
        world: 'magic', rootId: '1000001', seed: 42,
        save: { version: 1, eventId: '1000042', year: 5, ended: false, str: 9 },
        extras: { talentIds: [89], consumed: ['1000001'], eventsPlayed: 3, history: [] },
      },
      pluginState: { 'example.plugin': { version: 1, state: { theme: 'dark' } } },
      reason: 'export-seed',
    });
    snap = await remote.loadSnapshot();
    const life = await remote.recordLife({
      expectedRevision: snap.revision,
      profile: Object.assign({}, snap.profile),
      life: {
        world: 'magic', seed: 42, rootId: '1000001', years: 20, eventsPlayed: 2,
        reason: '寿终', expGain: 20, attrs: { str: 9 }, talents: ['测试'],
      },
      events: [
        { seq: 0, year: 0, eventId: '1000001', content: '开始', delta: '' },
        { seq: 1, year: 1, eventId: '1000002', content: '结束', delta: '属性 力量+1' },
      ],
      awardRain: {
        id: 'rain-export-1', seed: 7, level: 2, totalExp: 20, collectedExp: 0, status: 'active',
        balls: [
          { id: 0, value: 8, kind: 'white', side: 'left', collectedAt: null },
          { id: 1, value: 12, kind: 'gold', side: 'right', collectedAt: null },
        ],
      },
      reason: 'export-life',
    });
    await remote.collectAwardBall({ expectedRevision: life.revision, rainId: 'rain-export-1', ballId: 0 });
    snap = await remote.loadSnapshot();
    assert.equal(snap.revision, 3);
    assert.equal(snap.profile.unExperience, 108);

    const bundle = await remote.exportBundle();
    assert.ok(bundle.length > 1000);
    assert.equal(Buffer.from(bundle).includes('$argon2'), false);
    assert.equal(Buffer.from(bundle).includes('accessToken'), false);

    const preview = await remote.previewImport(bundle);
    assert.ok(preview.importToken);
    assert.equal(preview.sourceRevision, 3);
    assert.equal(preview.summary.lives, 1);
    assert.equal(preview.summary.life_events, 2);
    assert.equal(preview.summary.award_balls, 2);

    // Change current profile, then replace it with the previewed bundle.
    const changed = Object.assign({}, snap.profile, { unExperience: 999, level: 9 });
    await remote.commitCheckpoint({ expectedRevision: snap.revision, profile: changed, reason: 'mutate-before-import' });
    snap = await remote.loadSnapshot();
    assert.equal(snap.profile.unExperience, 999);
    const imported = await remote.commitImport(preview.importToken, snap.revision);
    assert.ok(imported.revision > snap.revision);
    snap = await remote.loadSnapshot();
    assert.equal(snap.profile.unExperience, 108);
    assert.equal(snap.profile.level, 2);
    assert.equal(snap.activeRun, null);
    assert.equal((await remote.listLives()).length, 1);
    const plugin = await remote.loadPluginState('example.plugin');
    assert.equal(plugin.state.theme, 'dark');

    // Prove per-user mapping: another account can import the same bundle
    // without touching the first account.
    const isolate = loadRemote();
    const second = isolate.RemoteSqliteStore.create({ baseUrl: BASE });
    await second.bind({ guestId: 'guest-second-' + suffix, displayName: 'second-' + suffix, password, confirm: 'bind-and-upload', uploadLocalSave: false });
    await second.open();
    assert.ok(first.jar.cookieHeader(BASE), 'the first account must still hold a cookie session');
    assert.ok(isolate.jar.cookieHeader(BASE), 'the second account must hold a cookie session');
    assert.notEqual(isolate.jar.cookieHeader(BASE), first.jar.cookieHeader(BASE), 'two accounts must not share a session cookie');
    const bundle2 = await remote.exportBundle();

    // ADR-0064: preview_import sweeps expired import tokens and removes their temp
    // files, so a failed or abandoned preview cannot leave .sqlite files behind.
    const staleFile = path.join(TMP, 'abandoned-preview.sqlite');
    fs.writeFileSync(staleFile, 'abandoned bundle');
    const seedStale = spawnSync('python', ['-c', [
      'import sqlite3, sys',
      'con = sqlite3.connect(sys.argv[1])',
      'con.execute("INSERT OR REPLACE INTO import_tokens(token, account_id, profile_id, file_path, file_hash, source_revision, created_at, expires_at) VALUES (?,?,?,?,?,?,?,?)", ("stale-token", "acct_x", "prof_x", sys.argv[2], "h", 0, "2020-01-01T00:00:00Z", "2020-01-01T00:00:00Z"))',
      'con.commit()',
    ].join('\n'), DB, staleFile], { encoding: 'utf8', env });
    assert.equal(seedStale.status, 0, seedStale.stderr);
    const preview2 = await second.previewImport(bundle2);
    assert.equal(fs.existsSync(staleFile), false, 'preview_import must delete the file of an expired import token');
    const staleRow = spawnSync('python', ['-c', [
      'import sqlite3, sys',
      'con = sqlite3.connect(sys.argv[1])',
      'row = con.execute("SELECT 1 FROM import_tokens WHERE token = ?", ("stale-token",)).fetchone()',
      'print("stale" if row else "clean")',
    ].join('\n'), DB], { encoding: 'utf8' });
    assert.match(staleRow.stdout, /clean/, 'preview_import must delete expired import token rows');
    const secondBefore = await second.loadSnapshot();
    assert.equal(secondBefore.revision, 0);
    await second.commitImport(preview2.importToken, secondBefore.revision);
    const secondAfter = await second.loadSnapshot();
    assert.equal(secondAfter.profile.unExperience, 108);
    assert.equal((await second.listLives()).length, 1);
    const firstAfter = await remote.loadSnapshot();
    assert.equal(firstAfter.profile.unExperience, 108);
    assert.equal((await remote.listLives()).length, 1);

    console.log('EXPORT IMPORT TEST PASS');
  } finally {
    child.kill();
    await sleep(200);
  }
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
});
