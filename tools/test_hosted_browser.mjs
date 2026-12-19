import { CHROME, E2E_DEPS, API_LIBS } from './paths.mjs';
/**
 * P7 hosted browser E2E: real Chrome + server/api_v1.py on ADR-0058 cookie auth.
 * A file:// harness page binds an account, reloads, and the *HttpOnly cookie
 * alone* must restore the session (no token in any page-readable storage, no
 * login call). Then the security gates are asserted explicitly:
 *   - cookie mutation without X-CSRF-Token  -> 403 CSRF_FAILED;
 *   - wrong Content-Type                    -> 415 CONTENT_TYPE_DENIED;
 *   - foreign Bearer riding the cookie      -> 401 AUTH_CONFLICT;
 *   - a CSRF-bearing refresh rotates the cookie session without returning tokens
 *     in the body; a CSRF-less bootstrap refresh (the reload path) only swaps the
 *     access cookie and keeps the CSRF token/session (ADR-0064);
 *   - a sibling tab rotates the session while our access cookie is still valid:
 *     the 403 CSRF_FAILED write re-reads the current token from /auth/session
 *     without rotating cookies and is replayed once; two concurrent stale writes
 *     in one tab share one recovery (ADR-0131);
 *   - logout kills the session, login() re-establishes it from credentials;
 *   - localStorage holds no accessToken/refreshToken (name- or shape-wise) and
 *     document.cookie cannot see isekai_at;
 *   - cookie jar: isekai_at/isekai_rt are HttpOnly + Secure + SameSite=None
 *     plain host cookies (partitionKey null) with the documented Path scoping.
 *     page.cookies() only matches when the queried URL's path falls under the
 *     cookie's Path (/api/v1), so the origin root query is empty by design —
 *     not third-party partitioning; CDP getAllCookies sees both cookies.
 * Chrome mirrors every non-2xx response as a "Failed to load resource" console
 * line; those lines are collected by status. The main flow's multiset must match
 * exactly, so an unexpected 401/403 also fails the test; the ADR-0064 bootstrap
 * probe after it is allowed exactly one additional 401 (the lapsed-access
 * session probe).
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = path.join(ROOT, '_tmp', 'p7-hosted');
const DB = path.join(TMP, 'hosted.db');
const PORT = 8898;
const BASE = `http://127.0.0.1:${PORT}/api/v1`;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const DEPS = E2E_DEPS;
const PYLIBS = API_LIBS;
const req = createRequire(path.join(DEPS, 'package.json'));
const puppeteer = req('puppeteer-core');

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

function harnessHtml(remoteCode, baseUrl) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>P7 hosted browser</title></head>
<body><pre id="out">running</pre>
<script>${remoteCode}</script>
<script>
(() => {
  const API = ${JSON.stringify(baseUrl)};
  const run = new URLSearchParams(location.search).get('run') || 'default';
  const KEY = 'p7.hosted.' + run;
  const out = document.getElementById('out');
  function check(name, cond, detail) {
    if (!cond) throw new Error(name + ' failed: ' + JSON.stringify(detail));
  }
  function storageScan() {
    const dump = Object.keys(localStorage).map((k) => k + '=' + (localStorage.getItem(k) || '')).join('\\n');
    return {
      dump,
      sessionKey: localStorage.getItem('isekai.remote.session.v1'),
      docCookie: document.cookie,
    };
  }
  (async () => {
    try {
      const phase = localStorage.getItem(KEY + '.phase');
      if (phase !== 'written') {
        const suffix = Date.now().toString(36);
        const displayName = 'browser-' + suffix;
        const password = 'correct horse battery staple';
        const guestId = 'guest-browser-' + suffix;
        const remote = RemoteSqliteStore.create({ baseUrl: API });
        const bound = await remote.bind({ guestId, displayName, password, confirm: 'bind-and-upload', uploadLocalSave: false });
        const session = bound && bound.session;
        check('bind returns a session', session && session.sessionId, bound);
        check('bind defaults to cookie mode', session.cookieAuth === true, session);
        check('bind body carries no accessToken', !('accessToken' in session), session);
        check('bind body carries no refreshToken', !('refreshToken' in session), session);
        check('bind hands out a CSRF token', typeof session.csrfToken === 'string' && session.csrfToken.length >= 16, session);
        const st0 = remote.getStatus();
        check('store is in cookie auth mode', st0.authMode === 'cookie' && st0.authenticated === true, st0);
        await remote.open();
        const snap = await remote.loadSnapshot();
        check('initial revision', snap.revision === 0, snap.revision);
        const profile = Object.assign({}, snap.profile, { unExperience: 77, level: 3 });
        await remote.commitCheckpoint({
          expectedRevision: 0,
          profile,
          activeRun: {
            world: 'magic', rootId: '1000001', seed: 42,
            save: { version: 1, eventId: '1000042', year: 5, ended: false, str: 9 },
            extras: { talentIds: [89], consumed: ['1000001'], eventsPlayed: 3, history: [] },
          },
          pluginState: { 'example.plugin': { version: 1, state: { theme: 'dark' } } },
          reason: 'browser-bind',
        });
        // Nothing credential-shaped may have been stored to survive the reload;
        // only the HttpOnly cookie may.
        const scan = storageScan();
        check('phase1 drops legacy session key', scan.sessionKey === null, scan.sessionKey);
        check('phase1 storage has no token names', !/accessToken|refreshToken/i.test(scan.dump), scan.dump);
        check('phase1 storage has no token-shaped values', !/[A-Za-z0-9_-]{40,}/.test(scan.dump), scan.dump);
        check('phase1 document.cookie is blind to isekai_at', scan.docCookie.indexOf('isekai_at') === -1, scan.docCookie);
        localStorage.setItem(KEY + '.cred', JSON.stringify({ displayName, password }));
        localStorage.setItem(KEY + '.phase', 'written');
        location.reload();
        return;
      }

      const cred = JSON.parse(localStorage.getItem(KEY + '.cred'));
      const remote = RemoteSqliteStore.create({ baseUrl: API });
      // No login() anywhere: after the reload only the HttpOnly cookie exists,
      // so a successful open() is itself the persistence proof.
      await remote.open();
      const st = remote.getStatus();
      check('cookie restores session across reload', st.authenticated === true && st.status === 'open', st);
      check('cookie auth mode', st.authMode === 'cookie', st);
      check('session id exposed', typeof st.sessionId === 'string' && st.sessionId.length > 0, st);
      let snap = await remote.loadSnapshot();
      check('persisted revision', snap.revision === 1, snap.revision);
      check('persisted profile', snap.profile.level === 3 && snap.profile.unExperience === 77, snap.profile);
      check('persisted run', snap.activeRun && snap.activeRun.world === 'magic', snap.activeRun);
      check('persisted plugin', snap.pluginState['example.plugin'].state.theme === 'dark', snap.pluginState);

      const life = {
        life: {
          world: 'magic', seed: 42, rootId: '1000001', years: 20, eventsPlayed: 2,
          reason: '寿终', expGain: 20, attrs: { str: 9 }, talents: ['测试'],
        },
        events: [
          { seq: 0, year: 0, eventId: '1000001', content: '开始', delta: '' },
          { seq: 1, year: 1, eventId: '1000002', content: '结束', delta: '属性 力量+1' },
        ],
        awardRain: {
          id: 'rain-browser-1', seed: 7, level: 2, totalExp: 20, collectedExp: 0, status: 'active',
          balls: [
            { id: 0, value: 8, kind: 'white', side: 'left', collectedAt: null },
            { id: 1, value: 12, kind: 'gold', side: 'right', collectedAt: null },
          ],
        },
      };
      const lifeResult = await remote.recordLife({
        expectedRevision: 1,
        profile: Object.assign({}, snap.profile),
        life: life.life,
        events: life.events,
        awardRain: life.awardRain,
        reason: 'browser-life',
      });
      check('life revision', lifeResult.revision === 2, lifeResult.revision);
      snap = await remote.loadSnapshot();
      check('run cleared', snap.activeRun === null, snap.activeRun);
      check('award rain', snap.awardRain && snap.awardRain.id === 'rain-browser-1', snap.awardRain);
      const collect = await remote.collectAwardBall({ expectedRevision: 2, rainId: 'rain-browser-1', ballId: 0 });
      check('collect revision', collect.revision === 3, collect.revision);
      check('collect exp', collect.unExperience === 85, collect.unExperience);
      const lives = await remote.listLives();
      check('lives', lives.length === 1, lives.length);
      const lifeDetail = await remote.loadLife(lifeResult.lifeId);
      check('life events', lifeDetail.events.length === 2, lifeDetail.events.length);
      const plugin = await remote.loadPluginState('example.plugin');
      check('plugin state', plugin.state.theme === 'dark', plugin);

      // --- security gates, exercised against the live cookie session ---
      const json = { 'Content-Type': 'application/json' };

      // 1) Cookie mutation WITHOUT X-CSRF-Token must be refused (403 CSRF_FAILED).
      const noCsrf = await fetch(API + '/checkpoint', {
        method: 'PUT', headers: json, credentials: 'include',
        body: JSON.stringify({ requestId: 'p7-no-csrf-' + run, clientVersion: '0.2.0', expectedRevision: 3, profile: snap.profile }),
      });
      check('mutation without CSRF is 403', noCsrf.status === 403, noCsrf.status);
      const noCsrfCode = ((await noCsrf.json()) || {}).error || {};
      check('CSRF gate code', noCsrfCode.code === 'CSRF_FAILED', noCsrfCode);

      // 2) Non-JSON Content-Type must be refused (415 CONTENT_TYPE_DENIED) even with CSRF.
      const badType = await fetch(API + '/checkpoint', {
        method: 'PUT', credentials: 'include',
        headers: { 'Content-Type': 'text/plain', 'X-CSRF-Token': remote.csrfToken },
        body: '{}',
      });
      check('wrong content type is 415', badType.status === 415, badType.status);
      const badTypeCode = ((await badType.json()) || {}).error || {};
      check('content-type gate code', badTypeCode.code === 'CONTENT_TYPE_DENIED', badTypeCode);

      // 3) A forged Bearer riding the real cookie must fail closed (401 AUTH_CONFLICT).
      const conflict = await fetch(API + '/auth/logout', {
        method: 'POST', credentials: 'include',
        headers: Object.assign({}, json, { Authorization: 'Bearer ' + 'forged'.repeat(12) }),
        body: JSON.stringify({ requestId: 'p7-conflict-' + run, clientVersion: '0.2.0' }),
      });
      check('mixed credentials is 401', conflict.status === 401, conflict.status);
      const conflictCode = ((await conflict.json()) || {}).error || {};
      check('conflict gate code', conflictCode.code === 'AUTH_CONFLICT', conflictCode);
      // The conflict must not have revoked anything: the session still works.
      const stillAlive = await remote.loadSnapshot();
      check('session survived conflict', stillAlive.revision === 3, stillAlive.revision);

      // 4) Refresh in cookie mode: no refreshToken in the body, no tokens back;
      //    the rotated CSRF token keeps working on the next mutation.
      const csrfBeforeRefresh = remote.csrfToken;
      const refreshed = await remote.refresh();
      const rsession = refreshed && refreshed.session;
      check('refresh stays cookie mode', rsession && rsession.cookieAuth === true, refreshed);
      check('refresh leaks no accessToken', rsession && !('accessToken' in rsession), rsession);
      check('refresh leaks no refreshToken', rsession && !('refreshToken' in rsession), rsession);
      check('refresh keeps sessionId', rsession.sessionId === st.sessionId, rsession);
      check('CSRF-bearing refresh rotates the CSRF token',
        Boolean(remote.csrfToken) && remote.csrfToken !== csrfBeforeRefresh,
        { before: csrfBeforeRefresh, after: remote.csrfToken });
      // ADR-0064: the CSRF-less bootstrap refresh a reloaded page uses only swaps
      // the access cookie. The CSRF token stays put (still matches what the page
      // holds from /auth/session), and the mutation below proves it still works.
      const bootRefresh = await fetch(API + '/auth/refresh', {
        method: 'POST', credentials: 'include', headers: json,
        body: JSON.stringify({ requestId: 'p7-bootstrap-refresh-' + run, clientVersion: '0.2.0' }),
      });
      check('CSRF-less refresh is allowed', bootRefresh.status === 200, bootRefresh.status);
      const bootBody = await bootRefresh.json();
      const bootSession = (bootBody.data || {}).session || {};
      check('CSRF-less refresh keeps cookie mode', bootSession.cookieAuth === true, bootSession);
      check('CSRF-less refresh leaks no tokens',
        !('accessToken' in bootSession) && !('refreshToken' in bootSession), bootSession);
      check('CSRF-less refresh keeps the CSRF token', bootSession.csrfToken === remote.csrfToken, bootSession);
      check('CSRF-less refresh keeps the session', bootSession.sessionId === st.sessionId, bootSession);
      const afterBoot = await fetch(API + '/auth/session', { credentials: 'include' });
      const afterBootBody = await afterBoot.json();
      check('session still reports the same CSRF token after bootstrap',
        (afterBootBody.data || {}).csrfToken === remote.csrfToken, afterBootBody);
      await remote.savePluginState('example.plugin', { version: 2, state: { theme: 'light' } }, { expectedRevision: 3 });
      const plugin2 = await remote.loadPluginState('example.plugin');
      check('rotated CSRF works', plugin2.state.theme === 'light', plugin2);
      snap = await remote.loadSnapshot();
      check('revision after plugin write', snap.revision === 4, snap.revision);

      // 5) Page-readable storage must hold nothing credential-shaped.
      const scan = storageScan();
      check('no legacy session key', scan.sessionKey === null, scan.sessionKey);
      check('no accessToken/refreshToken names in storage', !/accessToken|refreshToken/i.test(scan.dump), 'dump');
      check('no token-shaped values in storage', !/[A-Za-z0-9_-]{40,}/.test(scan.dump), 'dump');
      check('isekai_at invisible to document.cookie', scan.docCookie.indexOf('isekai_at') === -1, scan.docCookie);
      check('isekai_rt invisible to document.cookie', scan.docCookie.indexOf('isekai_rt') === -1, scan.docCookie);

      // 6) logout revokes the session; login() re-establishes from credentials only.
      await remote.logout();
      let orphanErr = null;
      try {
        await RemoteSqliteStore.create({ baseUrl: API }).open();
      } catch (e) { orphanErr = e; }
      check('session is dead after logout', orphanErr && orphanErr.code === 'AUTH_REQUIRED', orphanErr && orphanErr.code);
      const again = RemoteSqliteStore.create({ baseUrl: API });
      const relogged = await again.login({ login: cred.displayName, password: cred.password });
      check('relogin is cookie mode', relogged.session.cookieAuth === true && !('accessToken' in relogged.session), relogged.session);
      await again.open();
      const againSt = again.getStatus();
      check('relogin authMode', againSt.authMode === 'cookie' && againSt.authenticated === true, againSt);
      snap = await again.loadSnapshot();
      check('data survives logout+login', snap.revision === 4 && snap.pluginState['example.plugin'].state.theme === 'light', snap.revision);

      const result = {
        ok: true,
        revision: snap.revision,
        level: snap.profile.level,
        unExperience: collect.unExperience,
        lives: lives.length,
        lifeEvents: lifeDetail.events.length,
        mode: againSt.mode,
        backend: againSt.backend,
        authMode: againSt.authMode,
        sessionId: againSt.sessionId,
        csrfGate: 'CSRF_FAILED',
        conflictGate: 'AUTH_CONFLICT',
        docCookie: scan.docCookie,
      };
      window.__RESULT__ = result;
      window.__DONE__ = true;
      localStorage.removeItem(KEY + '.phase');
      localStorage.removeItem(KEY + '.cred');
      out.textContent = JSON.stringify(result, null, 2);
    } catch (e) {
      window.__RESULT__ = { ok: false, error: e && e.message ? e.message : String(e) };
      window.__DONE__ = true;
      out.textContent = JSON.stringify(window.__RESULT__, null, 2);
    }
  })();
})();
</script></body></html>`;
}

// ADR-0064: a fresh page/context after the access cookie lapsed. The adapter has
// no CSRF token in memory, so GET /auth/session answers 401 and open() must renew
// through the CSRF-less access-only refresh, take the CSRF token from that
// response, and still be able to write.
function bootstrapHarnessHtml(remoteCode, baseUrl) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>ADR-0064 bootstrap probe</title></head>
<body><pre id="out">running</pre>
<script>${remoteCode}</script>
<script>
(() => {
  const API = ${JSON.stringify(baseUrl)};
  const out = document.getElementById('out');
  (async () => {
    try {
      const remote = RemoteSqliteStore.create({ baseUrl: API });
      if (remote.csrfToken !== null) throw new Error('probe adapter must start with no CSRF token');
      const status = await remote.open();
      if (!status || status.authenticated !== true) throw new Error('bootstrap open failed: ' + JSON.stringify(status));
      if (!remote.csrfToken) throw new Error('bootstrap refresh did not hand back a CSRF token');
      const snap = await remote.loadSnapshot();
      const nextExp = snap.profile.unExperience + 1;
      const written = await remote.commitCheckpoint({
        expectedRevision: snap.revision,
        profile: Object.assign({}, snap.profile, { unExperience: nextExp }),
        reason: 'bootstrap-probe',
      });
      window.__BOOTSTRAP__ = {
        ok: true,
        revision: written.revision,
        unExperience: nextExp,
        csrfTokenReturned: typeof remote.csrfToken === 'string' && remote.csrfToken.length >= 16,
        authMode: remote.getStatus().authMode,
      };
      out.textContent = JSON.stringify(window.__BOOTSTRAP__, null, 2);
    } catch (e) {
      window.__BOOTSTRAP__ = { ok: false, error: e && e.message ? e.message : String(e) };
      out.textContent = JSON.stringify(window.__BOOTSTRAP__, null, 2);
    }
  })();
})();
</script></body></html>`;
}

// ADR-0131: two adapters in one browser share the HttpOnly cookie jar like two
// tabs. A full refresh in one rotates the CSRF token; the other still has a
// valid access cookie but a stale in-memory token. Its write must re-read the
// token from /auth/session without rotating cookies and replay once. Later, two
// stale writes in the same adapter must share that one recovery. Session reads
// and refresh responses are held briefly so concurrent 403 handlers overlap
// deterministically.
function csrfHarnessHtml(remoteCode, baseUrl) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>ADR-0131 sibling CSRF probe</title></head>
<body><pre id="out">running</pre>
<script>${remoteCode}</script>
<script>
(() => {
  const API = ${JSON.stringify(baseUrl)};
  const out = document.getElementById('out');
  const realFetch = window.fetch.bind(window);
  const refreshStatuses = [];
  const trace = [];
  window.fetch = async function(input, init) {
    const pending = realFetch(input, init);
    const method = (init && init.method) || 'GET';
    const path = String(input || '').replace(API, '');
    const record = {
      path,
      method,
      csrf: Boolean(init && init.headers && init.headers['X-CSRF-Token']),
      status: null,
    };
    trace.push(record);
    const response = await pending;
    record.status = response.status;
    const isRefresh = path === '/auth/refresh' && method === 'POST';
    const isSessionRead = path === '/auth/session' && method === 'GET';
    if (isRefresh) refreshStatuses.push(response.status);
    if (isRefresh || isSessionRead) {
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    return response;
  };
  function check(name, cond, detail) {
    if (!cond) throw new Error(name + ' failed: ' + JSON.stringify(detail));
  }
  (async () => {
    try {
      const tabA = RemoteSqliteStore.create({ baseUrl: API });
      const tabB = RemoteSqliteStore.create({ baseUrl: API });
      await tabA.open();
      await tabB.open();
      const token0 = tabA.csrfToken;
      check('both tabs start on the same session token', Boolean(token0) && tabB.csrfToken === token0, { a: tabA.csrfToken, b: tabB.csrfToken });

      const snap0 = await tabB.loadSnapshot();
      await tabA.refresh();
      const token1 = tabA.csrfToken;
      check('tab A refresh rotates the CSRF token', Boolean(token1) && token1 !== token0, { token0, token1 });
      check('tab B still holds the stale token', tabB.csrfToken === token0, tabB.csrfToken);
      check('tab A refresh was the only refresh so far', refreshStatuses.length === 1, refreshStatuses);
      const sessionReadsBeforeB = trace.filter((r) => r.path === '/auth/session').length;

      const written = await tabB.commitCheckpoint({
        expectedRevision: snap0.revision,
        profile: Object.assign({}, snap0.profile, { unExperience: snap0.profile.unExperience + 1 }),
        reason: 'sibling-tab-csrf-probe',
      });
      check('stale write replayed once', written.revision === snap0.revision + 1, { before: snap0.revision, after: written.revision });
      check('tab B recovered the rotated token', tabB.csrfToken === token1, { b: tabB.csrfToken, a: token1 });
      check('recovery reads /auth/session without a rotating refresh',
        refreshStatuses.length === 1 && trace.filter((r) => r.path === '/auth/session').length === sessionReadsBeforeB + 1,
        trace);

      const tabC = RemoteSqliteStore.create({ baseUrl: API });
      await tabC.open();
      check('fresh tab sees the rotated token', tabC.csrfToken === token1, { c: tabC.csrfToken, a: token1 });
      await tabC.refresh();
      const token2 = tabC.csrfToken;
      check('tab C rotates the token again', Boolean(token2) && token2 !== token1, { token1, token2 });
      check('tab A now holds a stale token again', tabA.csrfToken === token1, tabA.csrfToken);
      const beforeConcurrent = refreshStatuses.length;
      const sessionReadsBeforeConcurrent = trace.filter((r) => r.path === '/auth/session').length;

      const votes = await Promise.all([
        tabA.setEventVote({ world: 'xiuxian', eventId: '2000001', value: 1 }),
        tabA.setEventVote({ world: 'xiuxian', eventId: '2000002', value: 1 }),
      ]);
      check('both concurrent stale writes succeed', votes.every((v) => v && v.myVote === 1), votes);
      check('concurrent stale writes share one /auth/session recovery',
        refreshStatuses.length === beforeConcurrent
          && trace.filter((r) => r.path === '/auth/session').length === sessionReadsBeforeConcurrent + 1,
        trace);
      check('tab A recovered the newest token', tabA.csrfToken === token2, { a: tabA.csrfToken, c: token2 });

      const finalSnap = await tabA.loadSnapshot();
      check('replayed write landed exactly once', finalSnap.revision === written.revision, { written: written.revision, final: finalSnap.revision });
      check('replayed write kept the sibling profile value',
        finalSnap.profile.unExperience === snap0.profile.unExperience + 1, finalSnap.profile.unExperience);

      window.__CSRF__ = {
        ok: true,
        revision: finalSnap.revision,
        unExperience: finalSnap.profile.unExperience,
        refreshStatuses,
        trace,
        recoveredToken: tabA.csrfToken === tabC.csrfToken,
        votes: votes.map((v) => v.myVote),
      };
      out.textContent = JSON.stringify(window.__CSRF__, null, 2);
    } catch (e) {
      window.__CSRF__ = { ok: false, error: e && e.message ? e.message : String(e), refreshStatuses, trace };
      out.textContent = JSON.stringify(window.__CSRF__, null, 2);
    }
  })();
})();
</script></body></html>`;
}

async function main() {
  fs.mkdirSync(TMP, { recursive: true });
  for (const suffix of ['', '-wal', '-shm']) {
    try { fs.unlinkSync(DB + suffix); } catch (e) { /* ignore */ }
  }
  const env = Object.assign({}, process.env);
  env.PYTHONPATH = PYLIBS + (env.PYTHONPATH ? ';' + env.PYTHONPATH : '');
  const server = spawn('python', [path.join(ROOT, 'server', 'api_v1.py'), '--db', DB, '--port', String(PORT)], {
    cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'],
  });
  const stderr = [];
  server.stderr.on('data', (d) => stderr.push(d.toString()));
  let browser;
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

    const remoteCode = fs.readFileSync(path.join(ROOT, 'web', 'adapters', 'store', 'remote-sqlite-store.js'), 'utf8');
    const run = Date.now().toString(36);
    const harness = path.join(TMP, `harness-${run}.html`);
    fs.writeFileSync(harness, harnessHtml(remoteCode, BASE), 'utf8');

    browser = await puppeteer.launch({
      executablePath: CHROME,
      headless: 'new',
      args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'],
    });
    const page = await browser.newPage();
    // Chrome mirrors non-2xx responses as "Failed to load resource" console
    // lines. They are collected separately and their status multiset must
    // match the deliberate gate probes below — nothing else, no duplicates.
    const errors = [];
    const noise = [];
    const STATUS_NOISE = /^Failed to load resource: the server responded with a status of (\d{3}) /;
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() !== 'error') return;
      const match = STATUS_NOISE.exec(m.text());
      if (match) { noise.push(Number(match[1])); return; }
      errors.push(m.text());
    });
    const corsProbe = {};
    page.on('response', (res) => {
      const url = res.url();
      if (url === BASE + '/auth/bind' && res.status() === 201) {
        const h = res.headers();
        corsProbe.bind = { origin: h['access-control-allow-origin'], creds: h['access-control-allow-credentials'] };
      }
      if (url === BASE + '/auth/session' && res.status() === 200) {
        const h = res.headers();
        corsProbe.session = { origin: h['access-control-allow-origin'], creds: h['access-control-allow-credentials'] };
      }
    });
    await page.goto(pathToFileURL(harness).href + '?run=' + run, { waitUntil: 'load', timeout: 60000 });
    await page.waitForFunction('window.__DONE__ === true', { timeout: 90000 });
    const result = await page.evaluate(() => window.__RESULT__);
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.authMode, 'cookie');
    assert.ok(result.sessionId, 'getStatus must expose the restored sessionId');
    assert.equal(result.revision, 4, 'final snapshot revision after life/collect/plugin writes');
    // Credentialed CORS: exact origin echo + Allow-Credentials under file://.
    assert.ok(corsProbe.bind, 'bind response was not observed');
    assert.ok(corsProbe.bind.origin === 'file://' || corsProbe.bind.origin === 'null', 'CORS echoes file origin: ' + corsProbe.bind.origin);
    assert.equal(corsProbe.bind.creds, 'true');
    assert.ok(corsProbe.session, 'session probe response was not observed');
    assert.ok(corsProbe.session.origin === 'file://' || corsProbe.session.origin === 'null', 'CORS echoes file origin: ' + corsProbe.session.origin);
    assert.equal(corsProbe.session.creds, 'true');
    // Deliberate negative probes: 403 CSRF, 415 content-type, 401 conflict,
    // and the two 401s of the post-logout orphan probe. No other statuses.
    assert.deepEqual(noise.slice().sort((a, b) => a - b), [401, 401, 401, 403, 415], 'network status noise: ' + JSON.stringify(noise));

    const client = await page.createCDPSession();
    // The root-origin query misses them because both cookies carry Path=/api/v1
    // (isekai_rt deeper still); a path-scoped query does see isekai_at. CDP is
    // used to see BOTH cookies (the page URL never enters the refresh subtree)
    // and to assert partitionKey is absent — these are plain host cookies.
    const { cookies } = await client.send('Network.getAllCookies');
    console.log('cookie names in jar:', JSON.stringify(cookies.map((c) => c.name)));
    const at = cookies.find((c) => c.name === 'isekai_at');
    const rt = cookies.find((c) => c.name === 'isekai_rt');
    assert.ok(at, 'server must set the isekai_at cookie; names=' + JSON.stringify(cookies.map((c) => c.name)));
    assert.equal(at.httpOnly, true, 'isekai_at must be HttpOnly');
    assert.equal(at.secure, true, 'isekai_at must be Secure (loopback counts as trustworthy)');
    assert.equal(at.sameSite, 'None', 'isekai_at must be SameSite=None to ride file:// -> loopback');
    assert.equal(at.path, '/api/v1');
    assert.equal(at.domain, '127.0.0.1');
    assert.equal(at.partitionKey ?? null, null, 'no cookie partitioning involved');
    assert.ok(rt, 'server must set the isekai_rt cookie');
    assert.equal(rt.httpOnly, true, 'isekai_rt must be HttpOnly');
    assert.equal(rt.secure, true, 'isekai_rt must be Secure');
    assert.equal(rt.sameSite, 'None', 'isekai_rt must be SameSite=None');
    assert.equal(rt.path, '/api/v1/auth/refresh', 'isekai_rt must be scoped to the refresh path');
    assert.equal(rt.partitionKey ?? null, null, 'no cookie partitioning involved');
    assert.notEqual(at.value, rt.value, 'access and refresh are distinct credentials');
    // Positive control: with a URL under the cookie's Path, page.cookies() sees
    // them too, and agrees with CDP — Path scoping, not partitioning, explains
    // the empty root-origin query.
    const scopedAt = (await page.cookies(BASE + '/auth/session')).find((c) => c.name === 'isekai_at');
    assert.ok(scopedAt, 'page.cookies(path-scoped url) must see isekai_at');
    assert.equal(scopedAt.value, at.value, 'page.cookies and CDP must agree');
    const scopedBoth = await page.cookies(BASE + '/auth/refresh');
    assert.ok(scopedBoth.some((c) => c.name === 'isekai_rt'), 'page.cookies(refresh url) must see isekai_rt');
    assert.ok(scopedBoth.some((c) => c.name === 'isekai_at'), 'path /api/v1 also covers the refresh url');

    // ADR-0064: the browser-side bootstrap path. Drop ONLY the access cookie (the
    // 15-minute lapse) with CDP, then load the app again in a fresh page/context.
    // The new adapter has no CSRF token in memory, so GET /auth/session answers
    // 401 and it must renew through the CSRF-less access-only refresh, pick the
    // CSRF token up from that response, and keep writing. The one 401 it produces
    // is the only extra network noise allowed from here on.
    const mainNoise = noise.length;
    await client.send('Network.deleteCookies', { name: 'isekai_at', url: BASE + '/auth/session' });
    const { cookies: afterLapse } = await client.send('Network.getAllCookies');
    assert.equal(afterLapse.some((c) => c.name === 'isekai_at'), false,
      'the access cookie must be gone for the bootstrap probe; names=' + JSON.stringify(afterLapse.map((c) => c.name)));
    assert.ok(afterLapse.some((c) => c.name === 'isekai_rt'),
      'the refresh cookie must survive the access lapse');
    const bootstrapHarness = path.join(TMP, `bootstrap-${run}.html`);
    fs.writeFileSync(bootstrapHarness, bootstrapHarnessHtml(remoteCode, BASE), 'utf8');
    await page.goto(pathToFileURL(bootstrapHarness).href, { waitUntil: 'load', timeout: 60000 });
    await page.waitForFunction('window.__BOOTSTRAP__ !== undefined', { timeout: 60000 });
    const bootstrap = await page.evaluate(() => window.__BOOTSTRAP__);
    assert.equal(bootstrap.ok, true, JSON.stringify(bootstrap));
    assert.equal(bootstrap.authMode, 'cookie');
    assert.equal(bootstrap.csrfTokenReturned, true, 'the bootstrap refresh must return a usable CSRF token');
    assert.equal(bootstrap.revision, 5, 'the bootstrapped write must land on top of revision 4');
    assert.equal(bootstrap.unExperience, 86, 'the bootstrapped write must persist the profile it sent');
    assert.deepEqual(noise.slice(mainNoise).sort((a, b) => a - b), [401],
      'the bootstrap probe must add exactly one 401 (the lapsed-access session probe): ' + JSON.stringify(noise.slice(mainNoise)));

    // ADR-0131: after the bootstrap write (revision 5), two tabs share the same
    // cookie jar. A sibling rotation makes B's in-memory CSRF stale while its
    // access cookie still works; B's write must self-heal and land once. A
    // second rotation plus two concurrent stale votes proves shared recovery.
    const beforeCsrfProbe = noise.length;
    const csrfHarness = path.join(TMP, `csrf-${run}.html`);
    fs.writeFileSync(csrfHarness, csrfHarnessHtml(remoteCode, BASE), 'utf8');
    await page.goto(pathToFileURL(csrfHarness).href, { waitUntil: 'load', timeout: 60000 });
    await page.waitForFunction('window.__CSRF__ !== undefined', { timeout: 60000 });
    const csrfProbe = await page.evaluate(() => window.__CSRF__);
    assert.equal(csrfProbe.ok, true, JSON.stringify(csrfProbe));
    assert.equal(csrfProbe.revision, 6, 'the recovered write lands once on top of the bootstrap revision');
    assert.equal(csrfProbe.unExperience, 87, 'the recovered write persists the profile it sent');
    assert.equal(csrfProbe.recoveredToken, true, 'the stale tab ends on the session-wide current CSRF token');
    assert.deepEqual(csrfProbe.refreshStatuses, [200, 200],
      'only the two deliberate rotating refreshes; CSRF recovery reads /auth/session instead');
    const csrfSessionReads = csrfProbe.trace.filter((r) => r.path === '/auth/session');
    assert.ok(csrfSessionReads.length >= 5 && csrfSessionReads.every((r) => r.status === 200),
      'every /auth/session read during the probe must succeed: ' + JSON.stringify(csrfSessionReads));
    assert.deepEqual(csrfProbe.votes, [1, 1], 'both concurrent stale votes were replayed after recovery');
    assert.deepEqual(noise.slice(beforeCsrfProbe).sort((a, b) => a - b), [403, 403, 403],
      'the probe adds one 403 for B\'s stale checkpoint write and one per concurrent stale vote: ' + JSON.stringify(noise.slice(beforeCsrfProbe)));

    assert.equal(errors.length, 0, errors.join(' | '));
    console.log(JSON.stringify({ result, bootstrap, csrfProbe, errors, noise, cookieFlags: { httpOnly: at.httpOnly, secure: at.secure, sameSite: at.sameSite, path: at.path }, fileProtocol: 'file://', allowFileAccessFlag: false }, null, 2));
    console.log('HOSTED BROWSER E2E PASS');
  } finally {
    if (browser) await browser.close();
    server.kill();
    await sleep(200);
  }
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
});
