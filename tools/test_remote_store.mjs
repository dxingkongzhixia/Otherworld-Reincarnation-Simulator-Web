import { API_LIBS } from './paths.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createCookieFetch } from './lib/fetch-cookie.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = path.join(ROOT, '_tmp', 'api-v1');
const DB = path.join(TMP, 'remote.db');
const PORT = 8897;
const BASE = `http://127.0.0.1:${PORT}/api/v1`;
const DEPS = API_LIBS;

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

// ADR-0058: the session is an HttpOnly cookie, so each account under test needs
// its own jar. One shared jar would let the second login silently replace the
// first session, and the adapter object itself must stay credential-free.
function loadRemote() {
  const jar = createCookieFetch({ origin: `http://127.0.0.1:${PORT}` });
  const ctx = {
    window: {},
    console,
    setTimeout,
    clearTimeout,
    fetch: jar,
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
  return { RemoteSqliteStore: ctx.window.RemoteSqliteStore, jar };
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

    const first = loadRemote();
    const RemoteSqliteStore = first.RemoteSqliteStore;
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
    assert.equal(bound.session.cookieAuth, true);
    assert.ok(bound.session.csrfToken, 'the adapter needs the CSRF token to mutate');
    assert.equal(JSON.stringify(bound).includes('accessToken'), false, 'no credential may reach the adapter');
    assert.equal(JSON.stringify(bound).includes('refreshToken'), false, 'no credential may reach the adapter');
    assert.equal(remote.accessToken, null, 'cookie mode must not hold an access token');
    assert.equal(remote.refreshToken, null, 'cookie mode must not hold a refresh token');
    await remote.open();
    assert.equal(remote.getStatus().mode, 'hosted');
    assert.equal(remote.getStatus().authenticated, true);
    assert.equal(remote.getStatus().authMode, 'cookie');
    assert.ok(first.jar.cookieHeader(BASE).includes('isekai_at='), 'the credential stays in the cookie jar');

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

    // A lapsed access cookie: drop only isekai_at, keep the refresh cookie, and
    // the adapter must renew itself and replay the call once.
    const host = new URL(BASE).host;
    const staleCsrf = remote.csrfToken;
    first.jar.jar.set(host, (first.jar.jar.get(host) || []).filter((entry) => entry.name !== 'isekai_at'));
    const renewedSnap = await remote.loadSnapshot();
    assert.equal(renewedSnap.profile.level, 2);
    assert.ok(remote.csrfToken && remote.csrfToken !== staleCsrf, 'the CSRF token must rotate with the session');
    assert.equal(remote.accessToken, null, 'self-healing must not fall back to a body token');
    assert.ok(renewed.length >= 1);
    assert.ok(renewed[renewed.length - 1].cookieAuth);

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

    // v6 event votes over the hosted HTTP API (adapter object-input shape).
    let voteStats = await remote.getEventStats({ world: 'xiuxian', eventIds: ['2000001', '2999999'] });
    assert.deepEqual(
      [voteStats['2000001'].likeDelta, voteStats['2000001'].dislikeDelta, voteStats['2000001'].myVote],
      [0, 0, 0], 'new hosted event vote starts at zero'
    );
    assert.deepEqual([voteStats['2999999'].likeDelta, voteStats['2999999'].myVote], [0, 0]);
    let voteResult = await remote.setEventVote({ world: 'xiuxian', eventId: '2000001', value: 1 });
    assert.deepEqual([voteResult.likeDelta, voteResult.dislikeDelta, voteResult.myVote, voteResult.value], [1, 0, 1, 1]);
    voteResult = await remote.setEventVote({ world: 'xiuxian', eventId: '2000001', value: -1 });
    assert.deepEqual([voteResult.likeDelta, voteResult.dislikeDelta, voteResult.myVote], [0, 1, -1]);
    voteStats = await remote.getEventStats({ world: 'xiuxian', eventIds: ['2000001'] });
    assert.deepEqual([voteStats['2000001'].likeDelta, voteStats['2000001'].dislikeDelta, voteStats['2000001'].myVote], [0, 1, -1]);
    voteResult = await remote.setEventVote({ world: 'xiuxian', eventId: '2000001', value: 0 });
    assert.deepEqual([voteResult.likeDelta, voteResult.dislikeDelta, voteResult.myVote], [0, 0, 0], 'remote cancel clears the vote');
    assert.equal((await remote.loadSnapshot()).revision, 4, 'voting must not touch save revision');

    await assert.rejects(
      remote.commitCheckpoint({ expectedRevision: 0, profile }),
      (e) => e.code === 'REVISION_CONFLICT'
    );
    const bundle = await remote.exportBundle();
    assert.ok(bundle.length > 1000);

    const isolate = loadRemote();
    const second = isolate.RemoteSqliteStore.create({ baseUrl: BASE });
    const logged = await second.login({ login: displayName, password });
    assert.equal(logged.session.cookieAuth, true);
    assert.notEqual(isolate.jar.cookieHeader(BASE), first.jar.cookieHeader(BASE), 'a second adapter must not ride the first cookie');
    await second.open();
    assert.equal((await second.loadSnapshot()).revision, 4);
    await second.refresh();
    await second.logout();
    await assert.rejects(second.loadSnapshot(), (e) => e.code === 'AUTH_REQUIRED');

    // ADR-0064: a freshly loaded adapter has no CSRF token in memory - which is
    // exactly what a page reload after the access cookie lapsed looks like. Its
    // first refresh must still work (the server's access-only bootstrap path)
    // and hand the adapter the session's current CSRF token, so the retried
    // call - and the next mutation - are authorised.
    const csrfBeforeBootstrap = remote.csrfToken;
    const rtBeforeBootstrap = first.jar.get(BASE + '/auth/refresh', 'isekai_rt').value;
    const reloaded = RemoteSqliteStore.create({ baseUrl: BASE });
    assert.equal(reloaded.csrfToken, null, 'a new adapter starts with no CSRF token');
    first.jar.jar.set(host, (first.jar.jar.get(host) || []).filter((entry) => entry.name !== 'isekai_at'));
    const bootSnap = await reloaded.loadSnapshot();
    assert.equal(bootSnap.revision, 4);
    assert.equal(bootSnap.profile.unExperience, 58);
    assert.equal(reloaded.csrfToken, csrfBeforeBootstrap,
      'a CSRF-less bootstrap refresh must not rotate the CSRF token');
    assert.equal(first.jar.get(BASE + '/auth/refresh', 'isekai_rt').value, rtBeforeBootstrap,
      'a CSRF-less bootstrap refresh must not rotate the refresh cookie');
    assert.equal(reloaded.accessToken, null, 'bootstrap must not fall back to a body token');
    const bootWrite = await reloaded.commitCheckpoint({
      expectedRevision: bootSnap.revision,
      profile: Object.assign({}, bootSnap.profile, { unExperience: 59 }),
      reason: 'bootstrap-write',
    });
    assert.equal(bootWrite.revision, 5, 'the bootstrapped CSRF token must authorise a mutation');

    // A stale in-memory CSRF token (another tab already rotated the session) must
    // not brick renewal: CSRF_FAILED on refresh triggers one CSRF-less retry,
    // which only swaps the access cookie and returns the current CSRF token.
    const staleHolder = RemoteSqliteStore.create({ baseUrl: BASE });
    staleHolder.csrfToken = 'rotated-away-by-another-tab';
    const csrfCurrent = remote.csrfToken;
    first.jar.jar.set(host, (first.jar.jar.get(host) || []).filter((entry) => entry.name !== 'isekai_at'));
    const staleSnap = await staleHolder.loadSnapshot();
    assert.equal(staleSnap.revision, 5);
    assert.equal(staleHolder.csrfToken, csrfCurrent, 'the fallback refresh must recover the current CSRF token');
    const recovered = await staleHolder.commitCheckpoint({
      expectedRevision: staleSnap.revision,
      profile: Object.assign({}, staleSnap.profile, { unExperience: 60 }),
      reason: 'stale-csrf-recovery',
    });
    assert.equal(recovered.revision, 6);

    // ADR-0131: the access cookie is still valid, but a sibling tab rotated the
    // session CSRF token. GET stays 200 (it needs no CSRF), while a write with
    // the stale in-memory token is refused before dispatch. The adapter must
    // read the current token from /auth/session without rotating either cookie,
    // replay the same write once, and surface the sibling tab's CSRF token.
    await reloaded.refresh();
    const siblingCsrf = reloaded.csrfToken;
    assert.notEqual(siblingCsrf, remote.csrfToken, 'the sibling refresh must rotate the session CSRF');
    assert.ok(first.jar.cookieHeader(BASE).includes('isekai_at='), 'the access cookie stays valid after sibling rotation');
    const rtBeforeRecovery = first.jar.get(BASE + '/auth/refresh', 'isekai_rt').value;
    const atBeforeRecovery = first.jar.get(BASE, 'isekai_at').value;
    const beforeStaleWrite = await remote.loadSnapshot();
    assert.equal(beforeStaleWrite.revision, 6, 'GET with the valid access cookie must keep working');
    const healedWrite = await remote.commitCheckpoint({
      expectedRevision: beforeStaleWrite.revision,
      profile: Object.assign({}, beforeStaleWrite.profile, { unExperience: 61 }),
      reason: 'stale-write-csrf-recovery',
    });
    assert.equal(healedWrite.revision, 7, 'the refused write is replayed exactly once');
    assert.equal(remote.csrfToken, siblingCsrf, 'the adapter must pick up the sibling tab\'s current CSRF token');
    assert.equal(first.jar.get(BASE + '/auth/refresh', 'isekai_rt').value, rtBeforeRecovery,
      'write recovery must leave the refresh cookie alone');
    assert.equal(first.jar.get(BASE, 'isekai_at').value, atBeforeRecovery,
      'a valid access cookie must be reused to read /auth/session, not rotated by recovery');
    const afterHealed = await remote.loadSnapshot();
    assert.equal(afterHealed.revision, 7, 'the CSRF-rejected attempt must not have landed a second revision');
    assert.equal(afterHealed.profile.unExperience, 61);

    // Raw binary POSTs (import preview) share the CSRF gate; a second sibling
    // rotation must heal that path too without losing the replayable body.
    await reloaded.refresh();
    const previewCsrf = reloaded.csrfToken;
    assert.notEqual(previewCsrf, remote.csrfToken, 'the second sibling refresh must stale the raw-POST adapter');
    const preview = await remote.previewImport(bundle);
    assert.ok(preview && typeof preview.importToken === 'string' && preview.importToken.length >= 16,
      'raw import preview must succeed after CSRF recovery');
    assert.equal(remote.csrfToken, previewCsrf, 'raw-POST recovery must pick up the current CSRF token');
    assert.equal((await remote.loadSnapshot()).revision, 7, 'import preview is read-only for the save revision');

    // If the access cookie also lapses before the CSRF recovery can read the
    // session, the same single-flight recovery falls back to the CSRF-less
    // access-only refresh and then the write succeeds with the returned token.
    await reloaded.refresh();
    const fallbackCsrf = reloaded.csrfToken;
    first.jar.jar.set(host, (first.jar.jar.get(host) || []).filter((entry) => entry.name !== 'isekai_at'));
    await remote._recoverCsrf();
    assert.equal(remote.csrfToken, fallbackCsrf, 'lapsed-access fallback must recover the current CSRF token');
    const fallbackWrite = await remote.commitCheckpoint({
      expectedRevision: 7,
      profile: Object.assign({}, afterHealed.profile, { unExperience: 62 }),
      reason: 'csrf-recovery-lapsed-access-fallback',
    });
    assert.equal(fallbackWrite.revision, 8);
    assert.equal((await remote.loadSnapshot()).profile.unExperience, 62);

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
