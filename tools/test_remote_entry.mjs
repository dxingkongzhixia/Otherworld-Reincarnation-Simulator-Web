import { CHROME, E2E_DEPS, API_LIBS } from './paths.mjs';
/**
 * P5 remote entry test: `?store=remote` shows the auth overlay, binds a new
 * hosted account, imports the local v1 save, and keeps profile + award rain in
 * the hosted API after reload/login.
 *
 * ADR-0058: the session credential is an HttpOnly cookie (isekai_at / isekai_rt)
 * that the page can neither read nor store. These tests therefore bind and log
 * in through the real overlay (never by writing a token into localStorage) and
 * assert the security posture directly:
 *   - boot is hint-gated: with no prior session the page still exists as an
 *     optimistic __remoteStore (cookie mode, closed) and __remoteAuthRequired
 *     flips synchronously, so the overlay does not wait on an async 401;
 *   - the bind/login wire response carries cookieAuth:true and NO token;
 *   - no credential ever appears in localStorage or document.cookie;
 *   - the cookie jar holds isekai_at with HttpOnly + Secure + SameSite=None;
 *   - a live cookie restores the session across reload with NO AUTH_REQUIRED
 *     probe (0 new 401s); a stale hint + dead cookie re-raises the overlay.
 *
 * Chrome mirrors every non-2xx fetch response as a "Failed to load resource"
 * console line. Those status lines are counted separately from real errors:
 * an unexpected CORS block, script exception, or console error still fails the
 * test through realErrors.length === 0, while the AUTH_REQUIRED probe 401s and
 * the deliberate CSRF-gate 403 are scoped/asserted by phase.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(path.join(E2E_DEPS, 'package.json'));
const puppeteer = require('puppeteer-core');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.dirname(HERE);
const DEFAULT_PAGE = pathToFileURL(path.join(PROJECT, 'web', 'index.html')).href;
const PORT = 8899;
const API = `http://127.0.0.1:${PORT}/api/v1`;
const REMOTE_PAGE = DEFAULT_PAGE + '?store=remote&remoteBase=' + encodeURIComponent(API);
const PYLIBS = API_LIBS;
const tmp = path.join(PROJECT, '_tmp', 'remote-entry');
fs.mkdirSync(tmp, { recursive: true });
const dbPath = path.join(tmp, 'remote.db');
for (const suffix of ['', '-wal', '-shm']) {
  try { fs.unlinkSync(dbPath + suffix); } catch (e) { /* ignore */ }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const META = {
  level: 5,
  unExperience: 50,
  useProgressExp: 20,
  attribute: 2,
  resetUnmber: 2,
  powerAtt: 12,
  wisdomAtt: 3,
  physiqueAtt: 9,
  familyAtt: 5,
  giftTalents: 1,
  giftsToday: 0,
  giftDay: '',
  usedCodes: ['SEED'],
  roles: [
    { id: 0, name: '白洛竹', rank: 'SR', level: 3, exp: 20, giftMax: 10 },
    { id: 1, name: '白洛竹', rank: 'SSR', level: 0, exp: 0, giftMax: 10 },
  ],
};

const RUN = {
  world: 'magic',
  rootId: 1000001,
  seed: 42,
  save: {
    version: 1, eventId: 1000001, year: 2, ended: false,
    str: 10, wit: 8, physique: 9, fam: 5, phy: 3, lick: 1, agi: 2, charm: 1, site: 4, profession: 2,
  },
  extras: { talentIds: [], consumed: [], eventsPlayed: 3, history: [] },
};

const env = Object.assign({}, process.env);
env.PYTHONPATH = PYLIBS + (env.PYTHONPATH ? ';' + env.PYTHONPATH : '');
const child = spawn('python', [path.join(PROJECT, 'server', 'api_v1.py'), '--db', dbPath, '--port', String(PORT)], {
  cwd: PROJECT,
  env,
  stdio: ['ignore', 'pipe', 'pipe'],
});

// ADR-0058 security scan, run inside the page while a session is live: the
// credential must be unreachable from page-readable storage.
const PAGE_SECURITY_SCAN = () => {
  const dump = Object.keys(localStorage)
    .map((k) => k + '=' + (localStorage.getItem(k) || ''))
    .join('\n');
  return {
    dump,
    sessionKey: localStorage.getItem('isekai.remote.session.v1'),
    docCookie: document.cookie,
    ui: JSON.parse(localStorage.getItem('isekai.remote.ui.v1') || 'null'),
  };
};

function assertNoPageCredentials(scan, stage) {
  assert.equal(scan.sessionKey, null, stage + ': legacy isekai.remote.session.v1 key must be gone');
  assert.ok(!/accessToken|refreshToken/i.test(scan.dump), stage + ': localStorage must not name accessToken/refreshToken');
  // server tokens are secrets.token_urlsafe(32/48) -> 43/64 base64url chars;
  // nothing page-stored may look like one.
  assert.ok(!/[A-Za-z0-9_-]{40,}/.test(scan.dump), stage + ': localStorage holds a token-shaped value');
  assert.ok(scan.docCookie.indexOf('isekai_at') === -1, stage + ': isekai_at must be invisible to the page (HttpOnly)');
  assert.ok(scan.docCookie.indexOf('isekai_rt') === -1, stage + ': isekai_rt must be invisible to the page (HttpOnly)');
  if (scan.ui) {
    assert.ok(!('accessToken' in scan.ui) && !('refreshToken' in scan.ui), stage + ': ui state must not grow a credential back');
  }
}

async function assertSessionCookieFlags(client, page, stage) {
  // ADR-0058 cookies are plain host-only (partitionKey null). page.cookies(url)
  // returns nothing for the API *origin root* because both cookies carry
  // Path=/api/v1 (and isekai_rt is scoped deeper to /api/v1/auth/refresh), so
  // the query URL's path must fall under /api/v1 to match — not cookie
  // partitioning. CDP Network.getAllCookies is used to see both cookies plus
  // their exact flags; a path-scoped page.cookies() query is also checked to
  // confirm the two views agree.
  const { cookies } = await client.send('Network.getAllCookies');
  const names = cookies.map((c) => c.name);
  const at = cookies.find((c) => c.name === 'isekai_at');
  const rt = cookies.find((c) => c.name === 'isekai_rt');
  assert.ok(at, stage + ': server must have set the isekai_at cookie; names=' + JSON.stringify(names));
  assert.equal(at.httpOnly, true, stage + ': isekai_at must be HttpOnly');
  assert.equal(at.secure, true, stage + ': isekai_at must be Secure');
  assert.equal(at.sameSite, 'None', stage + ': isekai_at must be SameSite=None');
  assert.equal(at.path, '/api/v1', stage + ': isekai_at must be scoped to /api/v1');
  assert.equal(at.domain, '127.0.0.1', stage + ': isekai_at must stay on the API host');
  assert.equal(at.partitionKey ?? null, null, stage + ': no cookie partitioning involved');
  assert.ok(rt, stage + ': server must have set the isekai_rt cookie');
  assert.equal(rt.httpOnly, true, stage + ': isekai_rt must be HttpOnly');
  assert.equal(rt.secure, true, stage + ': isekai_rt must be Secure');
  assert.equal(rt.sameSite, 'None', stage + ': isekai_rt must be SameSite=None');
  assert.equal(rt.path, '/api/v1/auth/refresh', stage + ': isekai_rt must be scoped to the refresh path');
  assert.equal(rt.partitionKey ?? null, null, stage + ': no cookie partitioning involved');
  assert.notEqual(at.value, rt.value, stage + ': access and refresh are distinct credentials');
  // Positive control: a path-scoped page.cookies() query does see isekai_at,
  // matching the CDP view, confirming Path (not partitioning) explains the root miss.
  const scoped = await page.cookies(API + '/auth/session');
  const scopedAt = scoped.find((c) => c.name === 'isekai_at');
  assert.ok(scopedAt, stage + ': page.cookies(/api/v1/...) must see isekai_at');
  assert.equal(scopedAt.sameSite, 'None');
  assert.equal(scopedAt.httpOnly, true);
  assert.equal(scopedAt.value, at.value, stage + ': page.cookies and CDP must agree');
  return { at, rt, names };
}

async function waitForSessionCookieGone(client, stage, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const { cookies } = await client.send('Network.getAllCookies');
    if (!cookies.some((c) => c.name === 'isekai_at' || c.name === 'isekai_rt')) return;
    if (Date.now() > deadline) assert.fail(stage + ': session cookies survived logout');
    await sleep(200);
  }
}

// The auth wire contract (cookie mode, no leaked tokens, credentialed CORS echo)
// is probed with raw in-page fetches against a throwaway account so it is
// checked from the real response, not a body Chrome drops on reload.
function assertCookieModeSession(session, kind) {
  assert.ok(session, kind + ': missing session in auth response');
  assert.equal(session.cookieAuth, true, kind + ': must default to cookie mode');
  assert.ok(session.sessionId, kind + ': must return a sessionId');
  assert.ok(!('accessToken' in session), kind + ': cookie-mode response must not leak an accessToken');
  assert.ok(!('refreshToken' in session), kind + ': cookie-mode response must not leak a refreshToken');
  assert.equal(typeof session.csrfToken, 'string', kind + ': must return a CSRF token');
}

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
  assert.equal(ready, true, 'hosted API did not start');

  browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: 'new',
    args: ['--allow-file-access-from-files', '--no-sandbox', '--disable-gpu'],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 480, height: 900, deviceScaleFactor: 1 });

  // realErrors = anything a correct cookie implementation should never produce
  // (CORS blocks, script exceptions, unhandled rejections). Must stay empty.
  const realErrors = [];
  // statusNoise = Chrome's per-status "Failed to load resource" lines for the
  // AUTH_REQUIRED probes and the deliberate CSRF gate. Counted per phase.
  const statusNoise = [];
  const STATUS_LINE = /Failed to load resource: the server responded with a status of (\d{3})/;
  page.on('pageerror', (e) => realErrors.push('pageerror: ' + e.message));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const text = m.text();
    const st = STATUS_LINE.exec(text);
    if (st) { statusNoise.push(Number(st[1])); return; }
    realErrors.push('console: ' + text);
  });
  const count401 = () => statusNoise.filter((c) => c === 401).length;
  const client = await page.createCDPSession();

  // Fresh Puppeteer profile has no localStorage/cookies; no browser guest store exists.
  const boot401Before = count401();
  await page.goto(REMOTE_PAGE, { waitUntil: 'load' });
  // The hint gate means a fresh profile has NO prior session, so boot sets the
  // flag synchronously during script parse — the overlay must not depend on an
  // async 401 round-trip. Assert it immediately after load, before any waitFor.
  const syncBoot = await page.evaluate(() => ({
    required: window.__remoteAuthRequired,
    hasStore: typeof window.__remoteStore !== 'undefined',
    status: window.__remoteStore && window.__remoteStore.getStatus(),
    authConfig: window.__remoteAuthConfig,
    sessionKey: localStorage.getItem('isekai.remote.session.v1'),
    docCookie: document.cookie,
  }));
  assert.equal(syncBoot.required, true, 'clean boot must set __remoteAuthRequired synchronously (hint gate)');
  assert.equal(syncBoot.hasStore, true, 'remote store must exist before bind (optimistic boot)');
  assert.equal(syncBoot.status.authMode, 'cookie');
  assert.equal(syncBoot.status.authenticated, false);
  assert.equal(syncBoot.status.status, 'closed');
  assert.equal(syncBoot.authConfig && syncBoot.authConfig.baseUrl, API);
  assert.equal(syncBoot.sessionKey, null);
  assert.ok(syncBoot.docCookie.indexOf('isekai_at') === -1);

  await page.waitForFunction(() => {
    const el = document.getElementById('remote-auth');
    return el && !el.hidden;
  }, { timeout: 10000 });
  // ADR-0058 hint gate: with no sessionId hint the page never promotes hosted at
  // all, so there is no DualWriteStorePort and nothing ever asks the API whether a
  // session exists. (An earlier core revision promoted hosted and let the open fail
  // into a fallback, which proved the same end state but burned a 401 pair and wrote
  // two console errors on every fresh profile.)
  const guestBoot = await page.evaluate(() => ({
    dual: typeof window.__dualWrite,
    storeBackend: window.__storePort && window.__storePort.getStatus ? window.__storePort.getStatus().backend : null,
    storeStatus: window.Store && window.Store.getStatus ? window.Store.getStatus().status : null,
    hasBrowserStore: typeof window.BrowserSqliteStore !== 'undefined' || typeof window.__browserStore !== 'undefined',
    localButton: Boolean(document.getElementById('remote-local')),
    legacyMeta: localStorage.getItem('isekai.meta.v1'),
    legacyRun: localStorage.getItem('isekai.run.v1'),
  }));
  assert.equal(guestBoot.dual, 'undefined', 'dual-write port must be removed');
  assert.equal(guestBoot.storeBackend, 'remote-sqlite', 'unauthenticated remote mode stays on RemoteSqliteStore (no browser guest fallback)');
  assert.equal(guestBoot.storeStatus, 'closed', 'remote store stays closed until login/bind');
  assert.equal(guestBoot.hasBrowserStore, false, 'browser/IndexedDB fallback store must be removed');
  assert.equal(guestBoot.localButton, false, 'the old "use local" escape hatch must be removed');
  assert.equal(guestBoot.legacyMeta, null, 'v1 meta localStorage must not be written');
  assert.equal(guestBoot.legacyRun, null, 'v1 run localStorage must not be written');
  {
    const { cookies } = await client.send('Network.getAllCookies');
    assert.ok(!cookies.some((c) => c.name === 'isekai_at'), 'no session cookie before bind');
  }
  // A fresh profile must not touch the API for credentials at all: zero 401s, and
  // no CORS error anywhere. This pins the hint gate; relaxing it back to an eager
  // probe makes this red instead of quietly logging errors into the user console.
  const boot401 = count401() - boot401Before;
  assert.equal(boot401, 0, 'clean boot fired ' + boot401 + ' AUTH_REQUIRED 401s (expected none)');

  const suffix = Date.now().toString(36);
  const displayName = 'web-' + suffix;
  const password = 'correct horse battery staple';
  await page.type('#remote-display', displayName);
  await page.type('#remote-password', password);
  await Promise.all([
    page.waitForNavigation({ waitUntil: 'load', timeout: 30000 }),
    page.click('#remote-bind'),
  ]);
  await page.waitForFunction(() => window.__remoteStore && window.Store && window.Store.getStatus().status === 'open', { timeout: 30000 });
  const afterBind = await page.evaluate(async () => {
    const snap = await window.__remoteStore.loadSnapshot();
    return {
      fellBack: window.__storePort && window.__storePort.fellBack,
      backend: window.Store.backend,
      portBackend: window.Store.getStatus().backend,
      auth: window.__remoteStore.getStatus(),
      formatVersion: snap.formatVersion,
      level: snap.profile.level,
      activeRun: snap.activeRun,
      legacyMeta: localStorage.getItem('isekai.meta.v1'),
      legacyRun: localStorage.getItem('isekai.run.v1'),
    };
  });
  assert.equal(afterBind.fellBack, undefined, 'no FallbackStorePort wrapper remains');
  assert.equal(afterBind.backend, 'sqlite');
  assert.equal(afterBind.portBackend, 'remote-sqlite');
  assert.equal(afterBind.auth.authMode, 'cookie');
  assert.equal(afterBind.auth.authenticated, true);
  assert.ok(afterBind.auth.sessionId, 'open session must expose a sessionId');
  assert.equal(afterBind.formatVersion, 6, 'hosted snapshot uses v6');
  assert.equal(afterBind.level, 0, 'new hosted account starts from a blank v5 profile');
  assert.equal(afterBind.activeRun, null);
  assert.equal(afterBind.legacyMeta, null);
  assert.equal(afterBind.legacyRun, null);

  await page.evaluate(async ({ meta, run }) => {
    Object.assign(window.Meta.data, meta);
    window.Meta.save();
    await window.Store.saveRun(run);
    await window.Store.flush();
  }, { meta: META, run: RUN });
  const seedCheck = await page.evaluate(async () => {
    const snap = await window.__remoteStore.loadSnapshot();
    return {
      level: snap.profile.level,
      usedCodes: snap.profile.usedCodes,
      activeWorld: snap.activeRun && snap.activeRun.world,
      activeYear: snap.activeRun && snap.activeRun.save && snap.activeRun.save.year,
    };
  });
  assert.equal(seedCheck.level, 5);
  assert.ok(seedCheck.usedCodes.includes('SEED'));
  assert.equal(seedCheck.activeWorld, 'magic');
  assert.equal(seedCheck.activeYear, 2);

  await page.evaluate(async () => {
    window.Meta.data.level = 6;
    window.Meta.data.usedCodes.push('NEXT');
    window.Meta.save();
    await window.Store.flush();
  });
  const afterWrite = await page.evaluate(async () => {
    const snap = await window.__remoteStore.loadSnapshot();
    return { level: snap.profile.level, usedCodes: snap.profile.usedCodes };
  });
  assert.equal(afterWrite.level, 6);
  assert.ok(afterWrite.usedCodes.includes('NEXT'));

  const rainWrite = await page.evaluate(async () => {
    const rain = window.Meta.beginAwardRain(300, { seed: 4242, count: 8 });
    window.Meta.startAwardRain();
    const collected = window.Meta.collectAward(rain.balls[0].id);
    await window.Store.flush();
    const snap = await window.__remoteStore.loadSnapshot();
    return { rainId: rain.id, value: collected.value, rain: snap.awardRain };
  });
  assert.ok(rainWrite.rain);
  assert.equal(rainWrite.rain.id, rainWrite.rainId);
  assert.equal(rainWrite.rain.collectedExp, rainWrite.value);
  assert.equal(rainWrite.rain.status, 'active');

  // Security posture while the session is live: nothing credential-shaped in
  // page storage, the cookie HttpOnly to the page but real in the jar.
  assertNoPageCredentials(await page.evaluate(PAGE_SECURITY_SCAN), 'after bind');
  await assertSessionCookieFlags(client, page, 'after bind');

  // Live-cookie reload: the session must come back from the cookie alone, with
  // NO new AUTH_REQUIRED probe (0 new 401s). This proves the cookie path works.
  const reload401Before = count401();
  await page.goto(REMOTE_PAGE, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__remoteStore && window.Store && window.Store.getStatus().status === 'open', { timeout: 30000 });
  const reload401 = count401() - reload401Before;
  assert.equal(reload401, 0, 'live cookie must restore the session without an AUTH_REQUIRED probe (' + reload401 + ' new 401s)');
  const reload = await page.evaluate(() => ({
    fellBack: window.__storePort && window.__storePort.fellBack,
    level: window.Meta.data.level,
    usedCodes: window.Meta.data.usedCodes,
    rain: window.Meta.awardRainState(),
    rainId: window.Meta.awardRain && window.Meta.awardRain.id,
  }));
  assert.equal(reload.fellBack, undefined, 'no FallbackStorePort wrapper remains');
  assert.equal(reload.level, 6);
  assert.ok(reload.usedCodes.includes('NEXT'));
  assert.ok(reload.rain);
  assert.equal(reload.rainId, rainWrite.rainId);
  assert.equal(reload.rain.collected, rainWrite.value);
  assertNoPageCredentials(await page.evaluate(PAGE_SECURITY_SCAN), 'after reload');

  // Stale hint + dead cookie: log out via the store (server revokes + clears the
  // cookie, but the non-secret UI hint still names the old sessionId), then reload.
  // Boot must probe -> 401 -> re-raise the overlay -> re-login restores the data.
  await page.evaluate(async () => { await window.__remoteStore.logout(); });
  await waitForSessionCookieGone(client, 'after logout');
  const dead401Before = count401();
  await page.goto(REMOTE_PAGE, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__remoteAuthRequired === true, { timeout: 20000 });
  await page.waitForFunction(() => {
    const el = document.getElementById('remote-auth');
    return el && !el.hidden;
  }, { timeout: 10000 });
  const dead401 = count401() - dead401Before;
  assert.ok(dead401 >= 2, 'stale hint with dead cookie must fire an AUTH_REQUIRED probe (' + dead401 + ' 401s)');
  assert.ok(dead401 <= 4, 'stale-hint probe must stay bounded (' + dead401 + ' 401s)');
  assertNoPageCredentials(await page.evaluate(PAGE_SECURITY_SCAN), 'after logout');
  // remote-auth prefills the display name from the non-secret UI state.
  await page.$eval('#remote-display', (el) => { el.value = ''; });
  await page.type('#remote-display', displayName);
  await page.type('#remote-password', password);
  await Promise.all([
    page.waitForNavigation({ waitUntil: 'load', timeout: 30000 }),
    page.click('#remote-login'),
  ]);
  await page.waitForFunction(() => window.__remoteStore && window.Store && window.Store.getStatus().status === 'open', { timeout: 30000 });
  const loggedIn = await page.evaluate(async () => ({
    level: window.Meta.data.level,
    rain: window.Meta.awardRainState(),
    auth: window.__remoteStore.getStatus(),
    revision: (await window.__remoteStore.loadSnapshot()).revision,
  }));
  assert.equal(loggedIn.level, 6);
  assert.ok(loggedIn.rain);
  assert.equal(loggedIn.auth.authMode, 'cookie');
  assert.equal(loggedIn.auth.authenticated, true);
  assert.ok(loggedIn.revision > 0);
  assertNoPageCredentials(await page.evaluate(PAGE_SECURITY_SCAN), 'after re-login');
  await assertSessionCookieFlags(client, page, 'after re-login');

  // ADR-0059: the session survives a reload now, so signing out has to be
  // reachable *while logged in*. The overlay hides itself the moment a session
  // answers, which made the old in-overlay logout button unreachable in exactly
  // the case it existed for; the home-screen chip is the real affordance, so this
  // clicks it instead of calling the store behind the UI's back.
  await page.waitForFunction(() => {
    const chip = document.getElementById('remote-account');
    return Boolean(chip) && !chip.hidden;
  }, { timeout: 5000 });
  const chipState = await page.evaluate(() => {
    const chip = document.getElementById('remote-account');
    const name = document.getElementById('remote-account-name');
    return { exists: Boolean(chip), hidden: chip ? chip.hidden : null, name: name ? name.textContent : null };
  });
  assert.equal(chipState.exists, true, 'home screen must carry a hosted account chip');
  assert.equal(chipState.hidden, false, 'the chip must be visible while a session is live');
  assert.equal(chipState.name, displayName, 'the chip shows the bound display name');

  const chip401Before = count401();
  await Promise.all([
    page.waitForNavigation({ waitUntil: 'load', timeout: 30000 }),
    page.click('#remote-account-logout'),
  ]);
  await waitForSessionCookieGone(client, 'after chip logout');
  // A proper logout also clears the non-secret hint, so the next boot never asks:
  // the overlay is up synchronously and not one credential request is fired.
  const chipBoot = await page.evaluate(() => ({
    required: window.__remoteAuthRequired,
    ui: JSON.parse(localStorage.getItem('isekai.remote.ui.v1') || 'null'),
    dual: typeof window.__dualWrite,
    storeBackend: window.__storePort && window.__storePort.getStatus ? window.__storePort.getStatus().backend : null,
    storeStatus: window.Store && window.Store.getStatus ? window.Store.getStatus().status : null,
    chipHidden: document.getElementById('remote-account').hidden,
  }));
  assert.equal(chipBoot.required, true, 'chip logout must bring the overlay back');
  assert.equal(chipBoot.dual, 'undefined', 'legacy dual-write port remains removed');
  assert.equal(chipBoot.storeBackend, 'remote-sqlite', 'signed-out remote mode stays on RemoteSqliteStore');
  assert.equal(chipBoot.storeStatus, 'closed', 'signed-out remote store stays closed at the login overlay');
  assert.equal(chipBoot.ui && chipBoot.ui.sessionId, null, 'logout must clear the sessionId hint');
  assert.equal(chipBoot.chipHidden, true, 'the chip must hide again once signed out');
  assert.equal(count401() - chip401Before, 0, 'boot after a proper logout must fire no credential probes');
  assertNoPageCredentials(await page.evaluate(PAGE_SECURITY_SCAN), 'after chip logout');

  // Wire contract: bind/login default to cookie mode, never leak a token in the
  // body, credentialed CORS echoes the exact file:// origin, and the CSRF gate
  // refuses a cookie mutation with no X-CSRF-Token. Raw fetches on a throwaway
  // account, run last, so the live game session and its cookie are untouched.
  const wireNoiseBefore = statusNoise.length;
  // CORS response headers are invisible to page fetch (not safelisted); read
  // the raw headers from the CDP-side response captured the moment it arrives.
  const wireBindHeaders = page
    .waitForResponse((r) => r.url() === API + '/auth/bind' && r.status() === 201, { timeout: 30000 })
    .then((r) => r.headers())
    .catch(() => null);
  const wire = await page.evaluate(async (api, pw) => {
    const rnd = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
    const json = { 'Content-Type': 'application/json' };
    const bind = await fetch(api + '/auth/bind', {
      method: 'POST', headers: json, credentials: 'include',
      body: JSON.stringify({
        requestId: 'req-wire-bind-' + rnd, clientVersion: '0.2.0',
        guestId: 'guest-wire-' + rnd, displayName: 'wire-' + rnd,
        password: pw, confirm: 'bind-and-upload', uploadLocalSave: false,
      }),
    });
    const bindBody = await bind.json();
    const login = await fetch(api + '/auth/login', {
      method: 'POST', headers: json, credentials: 'include',
      body: JSON.stringify({ requestId: 'req-wire-login-' + rnd, clientVersion: '0.2.0', login: 'wire-' + rnd, password: pw }),
    });
    const loginBody = await login.json();
    const bearer = await fetch(api + '/auth/login', {
      method: 'POST', headers: json, credentials: 'include',
      body: JSON.stringify({ requestId: 'req-wire-bearer-' + rnd, clientVersion: '0.2.0', login: 'wire-' + rnd, password: pw, sessionMode: 'bearer' }),
    });
    const bearerBody = await bearer.json();
    const noCsrf = await fetch(api + '/profile', {
      method: 'PUT', headers: json, credentials: 'include',
      body: JSON.stringify({ requestId: 'req-wire-csrf-' + rnd, clientVersion: '0.2.0', expectedRevision: 0, profile: { level: 1 } }),
    });
    const noCsrfBody = await noCsrf.json().catch(() => ({}));
    // Top-level identity fields are rejected outright (400), even with a valid
    // CSRF token — the client never gets to name accounts/profiles itself.
    const identity = await fetch(api + '/profile', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': (loginBody.data && loginBody.data.session || {}).csrfToken || '' },
      credentials: 'include',
      body: JSON.stringify({ requestId: 'req-wire-identity-' + rnd, clientVersion: '0.2.0', expectedRevision: 0, userId: 'acct_x', profile: { level: 1 } }),
    });
    const identityBody = await identity.json().catch(() => ({}));
    return {
      bind: { status: bind.status, session: bindBody.data && bindBody.data.session },
      login: { status: login.status, session: loginBody.data && loginBody.data.session },
      bearer: { status: bearer.status, session: bearerBody.data && bearerBody.data.session },
      noCsrf: { status: noCsrf.status, code: (noCsrfBody.error || {}).code },
      identity: { status: identity.status, code: (identityBody.error || {}).code, message: (identityBody.error || {}).message },
    };
  }, API, password);
  // The two negative gates emit exactly one 403 and one 400 status line each.
  assert.deepEqual(statusNoise.slice(wireNoiseBefore).sort(), [400, 403], 'wire probe must add only the expected 403 + 400 status lines');
  assert.equal(wire.bind.status, 201);
  assertCookieModeSession(wire.bind.session, 'bind');
  assert.equal(wire.login.status, 200);
  assertCookieModeSession(wire.login.session, 'login');
  // Bearer mode is the explicit opt-out: only sessionMode:'bearer' returns tokens.
  assert.equal(wire.bearer.status, 200);
  assert.equal(wire.bearer.session.cookieAuth, false);
  assert.ok(wire.bearer.session.accessToken, 'bearer mode must return an accessToken');
  assert.ok(wire.bearer.session.refreshToken, 'bearer mode must return a refreshToken');
  // CSRF gate: a cookie-auth mutation without X-CSRF-Token is refused.
  assert.equal(wire.noCsrf.status, 403);
  assert.equal(wire.noCsrf.code, 'CSRF_FAILED');
  // Identity-field gate: a top-level userId is refused before any write.
  assert.equal(wire.identity.status, 400);
  assert.equal(wire.identity.code, 'VALIDATION_FAILED');
  assert.ok(/userId/.test(wire.identity.message || ''), 'rejection must name the offending field');

  // Credentialed CORS: exact origin echo + Allow-Credentials on the wire bind.
  const wireHeaders = await wireBindHeaders;
  assert.ok(wireHeaders, 'wire bind CORS response was not captured');
  const allowOrigin = wireHeaders['access-control-allow-origin'];
  assert.ok(allowOrigin === 'file://' || allowOrigin === 'null', 'credentialed CORS echoes exact origin, got ' + allowOrigin);
  assert.equal(wireHeaders['access-control-allow-credentials'], 'true');

  assert.equal(realErrors.length, 0, realErrors.join(' | '));
  console.log(JSON.stringify({ boot401, reload401, dead401, statusNoise, realErrors: realErrors.length }, null, 2));
  console.log('REMOTE ENTRY TEST PASS');
} finally {
  if (browser) await browser.close();
  child.kill();
  await sleep(200);
}
