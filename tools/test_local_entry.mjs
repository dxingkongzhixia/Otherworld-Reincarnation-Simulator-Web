import { CHROME, E2E_DEPS } from './paths.mjs';
/**
 * P5 local entry test + ADR-0061 http-default gate.
 *
 * Part A (`?store=local` + explicit localBase): tools/store_server.py is primary,
 * the existing v1 profile/run is imported, profile + award rain persist, and an
 * unreachable server falls back to legacy storage.
 *
 * Part B (http default): `python tools/serve.py` serves the page AND mounts the
 * v4 store RPC on the same origin, so a bare `http://127.0.0.1:PORT/` load lands
 * on `local` with no query parameter. Existing v1 data in the serve.py v3 database
 * is imported once into the v4 database; v4 writes are not mirrored back (M6);
 * `?store=v1` on the same origin still uses the v3 database without loading the
 * local adapter; an unreachable RPC falls back to v1 without a blank page.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(path.join(E2E_DEPS, 'package.json'));
const puppeteer = require('puppeteer-core');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.dirname(HERE);
const DEFAULT_PAGE = pathToFileURL(path.join(PROJECT, 'web', 'index.html')).href;
const PORT = 8896;
const RPC = `http://127.0.0.1:${PORT}/api/v1/store/rpc`;
const LOCAL_PAGE = DEFAULT_PAGE + '?store=local&localBase=' + encodeURIComponent(RPC);
async function pickFreePort() {
  const srv = net.createServer();
  await new Promise((resolve, reject) => {
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', resolve);
  });
  const port = srv.address().port;
  await new Promise((resolve) => srv.close(resolve));
  return port;
}
const SERVE_PORT = await pickFreePort(); // 避免与本机已占用端口（如 8900）冲突
const SERVE_BASE = `http://127.0.0.1:${SERVE_PORT}/`;
const SERVE_RPC = SERVE_BASE + 'api/v1/store/rpc';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ACTIVE = `document.querySelector('.screen.active') && document.querySelector('.screen.active').id`;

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

const tmp = path.join(PROJECT, '_tmp', 'local-entry');
fs.mkdirSync(tmp, { recursive: true });
const dbPath = path.join(tmp, 'local.db');
const serveV3 = path.join(tmp, 'serve-v3.db');
const serveV4 = path.join(tmp, 'serve-v4.db');
for (const file of [dbPath, serveV3, serveV4]) {
  if (fs.existsSync(file)) fs.unlinkSync(file);
}

const child = spawn('python', [path.join(PROJECT, 'tools', 'store_server.py'), '--db', dbPath, '--port', String(PORT)], {
  cwd: PROJECT,
  stdio: ['ignore', 'pipe', 'pipe'],
});
const serve = spawn('python', [
  path.join(PROJECT, 'tools', 'serve.py'),
  '--port', String(SERVE_PORT), '--no-open', '--db', serveV3, '--v4-db', serveV4,
], {
  cwd: PROJECT,
  stdio: ['ignore', 'pipe', 'pipe'],
});

let browser;
try {
  let ready = false;
  for (let i = 0; i < 80; i++) {
    try {
      const res = await fetch(RPC, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ method: 'status', params: {} }),
      });
      if (res.ok) { ready = true; break; }
    } catch (e) { /* retry */ }
    await sleep(100);
  }
  assert.equal(ready, true, 'local store server did not start');

  let serveReady = false;
  for (let i = 0; i < 80; i++) {
    try {
      const health = await fetch(SERVE_BASE + 'api/health');
      const rpc = await fetch(SERVE_RPC, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ method: 'status', params: {} }),
      });
      if (health.ok && rpc.ok) { serveReady = true; break; }
    } catch (e) { /* retry */ }
    await sleep(100);
  }
  assert.equal(serveReady, true, 'serve.py did not start with the same-origin v4 store RPC');

  browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: 'new',
    args: ['--allow-file-access-from-files', '--no-sandbox', '--disable-gpu'],
  });

  const page = await browser.newPage();
  await page.setViewport({ width: 480, height: 900, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

  // ===== Part A: explicit ?store=local against tools/store_server.py ========
  // Seed the v1 keys on the pinned legacy path (ADR-0057 makes a bare load v4).
  await page.goto(DEFAULT_PAGE + '?store=v1', { waitUntil: 'load' });
  await page.evaluate((meta, run) => {
    localStorage.setItem('isekai.meta.v1', JSON.stringify(meta));
    localStorage.setItem('isekai.run.v1', JSON.stringify(run));
  }, META, RUN);

  await page.goto(LOCAL_PAGE, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__dualWrite && window.Store && window.Store.getStatus().status === 'open', { timeout: 30000 });

  const imported = await page.evaluate(async () => {
    const snap = await window.__localStore.loadSnapshot();
    return {
      imported: window.__dualWrite.imported,
      fellBack: window.__dualWrite.fellBack,
      mirror: window.__dualWrite.mirror,
      secondaryReady: window.__dualWrite.secondaryReady,
      seedFrom: window.__dualWrite.seedFrom,
      observations: (window.__dualWriteObservations || []).map((o) => o.context),
      backend: window.Store.backend,
      hasBrowserStore: typeof window.BrowserSqliteStore !== 'undefined',
      lastError: window.__dualWrite.lastError,
      snapshot: snap,
      legacyMeta: JSON.parse(localStorage.getItem('isekai.meta.v1') || 'null'),
    };
  });
  assert.equal(imported.fellBack, false, JSON.stringify(imported));
  assert.equal(imported.imported, true, JSON.stringify({ imported: imported.imported, secondaryReady: imported.secondaryReady, seedFrom: imported.seedFrom, observations: imported.observations, snapshot: imported.snapshot, lastError: imported.lastError }));
  assert.equal(imported.mirror, false, 'M6: local primary must be import-only');
  assert.equal(imported.secondaryReady, false, 'M6: legacy secondary must be detached after the seed');
  assert.equal(imported.backend, 'sqlite');
  assert.equal(imported.hasBrowserStore, false, 'local mode must not load sql.js');
  assert.equal(imported.snapshot.profile.level, 5);
  assert.ok(imported.snapshot.profile.usedCodes.includes('SEED'));
  assert.equal(imported.snapshot.activeRun.world, 'magic');
  assert.equal(imported.legacyMeta.level, 5, 'the v1 copy is read as the import source');

  await page.evaluate(async () => {
    window.Meta.data.level = 6;
    window.Meta.data.usedCodes.push('NEXT');
    window.Meta.save();
    await window.Store.flush();
  });
  const afterWrite = await page.evaluate(async () => {
    const snap = await window.__localStore.loadSnapshot();
    return {
      level: snap.profile.level,
      usedCodes: snap.profile.usedCodes,
      metaLevel: window.Meta.data.level,
      legacyMeta: JSON.parse(localStorage.getItem('isekai.meta.v1') || 'null'),
    };
  });
  assert.equal(afterWrite.level, 6);
  assert.ok(afterWrite.usedCodes.includes('NEXT'));
  assert.equal(afterWrite.metaLevel, 6);
  assert.equal(afterWrite.legacyMeta.level, 5, 'M6: local write must not be mirrored to legacy localStorage');
  assert.ok(!afterWrite.legacyMeta.usedCodes.includes('NEXT'), 'M6: local usedCodes must not be mirrored');

  const rainWrite = await page.evaluate(async () => {
    const rain = window.Meta.beginAwardRain(300, { seed: 4242, count: 8 });
    window.Meta.startAwardRain();
    const firstId = rain.balls[0].id;
    const collected = window.Meta.collectAward(firstId);
    await window.Store.flush();
    const snap = await window.__localStore.loadSnapshot();
    return { rainId: rain.id, value: collected.value, rain: snap.awardRain };
  });
  assert.ok(rainWrite.rain, 'award rain missing from local store');
  assert.equal(rainWrite.rain.id, rainWrite.rainId);
  assert.equal(rainWrite.rain.collectedExp, rainWrite.value);
  assert.equal(rainWrite.rain.status, 'active');

  await page.goto(LOCAL_PAGE, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__dualWrite && window.Store && window.Store.getStatus().status === 'open', { timeout: 30000 });
  const reload = await page.evaluate(() => ({
    imported: window.__dualWrite.imported,
    mirror: window.__dualWrite.mirror,
    level: window.Meta.data.level,
    usedCodes: window.Meta.data.usedCodes,
    rain: window.Meta.awardRainState(),
    rainId: window.Meta.awardRain && window.Meta.awardRain.id,
    legacyLevel: JSON.parse(localStorage.getItem('isekai.meta.v1') || '{}').level,
  }));
  assert.equal(reload.imported, false, 'existing local profile was overwritten');
  assert.equal(reload.mirror, false);
  assert.equal(reload.level, 6);
  assert.ok(reload.usedCodes.includes('NEXT'));
  assert.ok(reload.rain, 'award rain did not restore');
  assert.equal(reload.rainId, rainWrite.rainId);
  assert.equal(reload.rain.collected, rainWrite.value);
  assert.equal(reload.rain.active, true);
  assert.equal(reload.legacyLevel, 5, 'M6: the v1 copy is still frozen at the pre-import snapshot');
  assert.equal(errors.length, 0, errors.join(' | '));

  // Server unreachable: the page must fall back to v1 instead of breaking.
  const fallbackPage = await browser.newPage();
  await fallbackPage.goto(DEFAULT_PAGE + '?store=local&localBase=http://127.0.0.1:1/api/v1/store/rpc', { waitUntil: 'load' });
  await fallbackPage.waitForFunction(() => window.__dualWrite && window.__dualWrite.fellBack === true, { timeout: 30000 });
  const fallback = await fallbackPage.evaluate(() => ({
    fellBack: window.__dualWrite.fellBack,
    mirror: window.__dualWrite.mirror,
    backend: window.Store.backend,
    screen: document.querySelector('.screen.active') && document.querySelector('.screen.active').id,
  }));
  assert.equal(fallback.fellBack, true);
  assert.equal(fallback.mirror, false);
  assert.equal(fallback.backend, 'local');
  assert.equal(fallback.screen, 'screen-home');
  await fallbackPage.close();

  // ===== Part B: http default local, served by tools/serve.py ===============
  const servePage = await browser.newPage();
  await servePage.setViewport({ width: 480, height: 900, deviceScaleFactor: 1 });
  const serveErrors = [];
  servePage.on('pageerror', (e) => serveErrors.push('pageerror: ' + e.message));
  servePage.on('console', (m) => { if (m.type() === 'error') serveErrors.push('console: ' + m.text()); });

  // Seed the v1/v3 serve.py database on the pinned legacy path: the v3 `/api/*`
  // endpoints stay the v1 backend. No localStorage is written on this origin.
  await servePage.goto(SERVE_BASE + '?store=v1', { waitUntil: 'load' });
  await servePage.waitForFunction(() => window.Store && window.Store.getStatus().status === 'open', { timeout: 30000 });
  const seededV3 = await servePage.evaluate(async (meta, run) => {
    const keys = ['level', 'unExperience', 'useProgressExp', 'attribute', 'resetUnmber',
      'powerAtt', 'wisdomAtt', 'physiqueAtt', 'familyAtt', 'giftTalents', 'giftsToday', 'giftDay'];
    const player = {};
    for (const k of keys) player[k] = meta[k];
    const json = { 'Content-Type': 'application/json' };
    const saveRes = await fetch('/api/save', { method: 'PUT', headers: json, body: JSON.stringify({ player, roles: meta.roles, usedCodes: meta.usedCodes }) });
    const runRes = await fetch('/api/run', { method: 'PUT', headers: json, body: JSON.stringify(run) });
    const health = await (await fetch('/api/health')).json();
    const saved = await (await fetch('/api/save')).json();
    return { saveOk: saveRes.ok, runOk: runRes.ok, health, level: saved.save && saved.save.player.level, hasRun: true };
  }, META, RUN);
  assert.equal(seededV3.saveOk, true);
  assert.equal(seededV3.runOk, true);
  assert.equal(seededV3.health.ok, true);
  assert.equal(seededV3.health.backend, 'sqlite');
  assert.equal(seededV3.level, 5);
  // The v1 page itself may leave a blank v1 meta in localStorage (Meta.load +
  // refreshDaily on the legacy path). Snapshot it: the local default must not
  // touch or advance it from here on (M6).
  const httpSeedLegacy = await servePage.evaluate(() => ({
    meta: localStorage.getItem('isekai.meta.v1'),
    run: localStorage.getItem('isekai.run.v1'),
    metaLevel: JSON.parse(localStorage.getItem('isekai.meta.v1') || '{}').level,
  }));
  assert.equal(httpSeedLegacy.metaLevel, 0, 'the v1 page must not have imported the v3 data into localStorage');

  // Bare http load: no `?store=` at all. ADR-0061 makes it the same-origin local store.
  await servePage.goto(SERVE_BASE, { waitUntil: 'load' });
  await servePage.waitForFunction(() => window.__localStore && window.Store && window.Store.getStatus().status === 'open', { timeout: 30000 });
  const serveBoot = await servePage.evaluate(async () => {
    const snap = await window.__localStore.loadSnapshot();
    return {
      mode: window.IsekaiStoreMode.resolve(),
      backend: window.Store.backend,
      detail: window.Store.detail,
      localBase: window.__localBase,
      imported: window.__dualWrite.imported,
      fellBack: window.__dualWrite.fellBack,
      mirror: window.__dualWrite.mirror,
      secondaryReady: window.__dualWrite.secondaryReady,
      seedFrom: window.__dualWrite.seedFrom,
      hasLocalAdapter: typeof window.LocalSqliteStore !== 'undefined',
      hasSqlJs: typeof window.initSqlJs !== 'undefined' || typeof window.BrowserSqliteStore !== 'undefined',
      snapshot: snap,
      legacyMeta: localStorage.getItem('isekai.meta.v1'),
      legacyRun: localStorage.getItem('isekai.run.v1'),
      screen: document.querySelector('.screen.active') && document.querySelector('.screen.active').id,
    };
  });
  assert.equal(serveBoot.mode, 'local', 'a bare http load must resolve to the local store');
  assert.equal(serveBoot.backend, 'sqlite', 'http default local must report the sqlite backend');
  assert.equal(serveBoot.localBase, SERVE_BASE + 'api/v1/store/rpc', 'http default local must use the same-origin RPC');
  assert.equal(serveBoot.hasLocalAdapter, true);
  assert.equal(serveBoot.hasSqlJs, false, 'http default local must not load sql.js');
  assert.equal(serveBoot.fellBack, false, 'same-origin RPC must be reachable');
  assert.equal(serveBoot.imported, true, 'the existing serve.py v3 save must be imported into local v4 once');
  assert.equal(serveBoot.mirror, false, 'M6: http default local must not mirror writes to legacy');
  assert.equal(serveBoot.secondaryReady, false, 'M6: legacy secondary is detached after the seed');
  assert.equal(serveBoot.snapshot.profile.level, 5);
  assert.ok(serveBoot.snapshot.profile.usedCodes.includes('SEED'));
  assert.equal(serveBoot.snapshot.activeRun.world, 'magic');
  assert.equal(serveBoot.snapshot.activeRun.save.year, 2);
  assert.equal(serveBoot.legacyMeta, httpSeedLegacy.meta, 'the import must not rewrite legacy localStorage');
  assert.equal(serveBoot.legacyRun, httpSeedLegacy.run, 'the import must not rewrite legacy localStorage');
  assert.equal(serveBoot.screen, 'screen-home');

  // A local v4 write lands in the v4 database only: the v3 save is untouched and
  // nothing is mirrored into localStorage.
  await servePage.evaluate(async () => {
    window.Meta.data.level = 7;
    window.Meta.data.usedCodes.push('LOCALONLY');
    window.Meta.save();
    await window.Store.flush();
  });
  const afterLocalWrite = await servePage.evaluate(async () => {
    const snap = await window.__localStore.loadSnapshot();
    const v3save = await (await fetch('/api/save')).json();
    const v3run = await (await fetch('/api/run')).json();
    return {
      localLevel: snap.profile.level,
      localCodes: snap.profile.usedCodes,
      v3Level: v3save.save && v3save.save.player.level,
      v3Codes: v3save.save && v3save.save.usedCodes,
      v3Run: v3run.run,
      legacyMeta: localStorage.getItem('isekai.meta.v1'),
      metaLevel: window.Meta.data.level,
    };
  });
  assert.equal(afterLocalWrite.localLevel, 7, 'http default local must persist to the v4 database');
  assert.ok(afterLocalWrite.localCodes.includes('LOCALONLY'));
  assert.equal(afterLocalWrite.metaLevel, 7);
  assert.equal(afterLocalWrite.v3Level, 5, 'M6: the v1/v3 serve.py database must not be written by the local default');
  assert.ok(!afterLocalWrite.v3Codes.includes('LOCALONLY'));
  assert.equal(afterLocalWrite.v3Run && afterLocalWrite.v3Run.save && afterLocalWrite.v3Run.save.year, 2, 'the v3 active run stays as the pre-migration copy');
  assert.equal(afterLocalWrite.legacyMeta, httpSeedLegacy.meta, 'M6: the local write must not be mirrored into legacy localStorage');
  assert.ok(!(afterLocalWrite.legacyMeta || '').includes('LOCALONLY'), 'M6: local usedCodes leaked into legacy localStorage');

  // Reload: v4 is authoritative, no second import.
  await servePage.goto(SERVE_BASE, { waitUntil: 'load' });
  await servePage.waitForFunction(() => window.__localStore && window.Store && window.Store.getStatus().status === 'open', { timeout: 30000 });
  const serveReload = await servePage.evaluate(async () => {
    const snap = await window.__localStore.loadSnapshot();
    return {
      imported: window.__dualWrite.imported,
      mirror: window.__dualWrite.mirror,
      level: window.Meta.data.level,
      codes: window.Meta.data.usedCodes,
      localLevel: snap.profile.level,
      legacyMeta: localStorage.getItem('isekai.meta.v1'),
    };
  });
  assert.equal(serveReload.imported, false, 'a second http load must not re-import');
  assert.equal(serveReload.mirror, false);
  assert.equal(serveReload.level, 7);
  assert.ok(serveReload.codes.includes('LOCALONLY'));
  assert.equal(serveReload.localLevel, 7);
  assert.equal(serveReload.legacyMeta, httpSeedLegacy.meta);

  // Unreachable RPC on the http default: fall back to the serve.py v1 backend,
  // still on the home screen and with no page error.
  const httpFallback = await browser.newPage();
  await httpFallback.goto(SERVE_BASE + '?localBase=http://127.0.0.1:1/api/v1/store/rpc', { waitUntil: 'load' });
  await httpFallback.waitForFunction(() => window.__dualWrite && window.__dualWrite.fellBack === true, { timeout: 30000 });
  const fallbackState = await httpFallback.evaluate(() => ({
    fellBack: window.__dualWrite.fellBack,
    backend: window.Store.backend,
    screen: document.querySelector('.screen.active') && document.querySelector('.screen.active').id,
    remembered: localStorage.getItem('isekai.store.mode'),
  }));
  assert.equal(fallbackState.fellBack, true, 'unreachable local RPC must fall back to legacy');
  assert.equal(fallbackState.backend, 'sqlite', 'the http fallback is the serve.py v1 SQLite backend');
  assert.equal(fallbackState.screen, 'screen-home');
  await httpFallback.close();

  // Explicit `?store=v1` on the same origin: legacy path only, no local adapter,
  // no dual-write port, and the v3 data written before the switch is still there.
  const v1Page = await browser.newPage();
  const v1Errors = [];
  v1Page.on('pageerror', (e) => v1Errors.push(e.message));
  await v1Page.goto(SERVE_BASE + '?store=v1', { waitUntil: 'load' });
  await v1Page.waitForFunction(() => window.Store && window.Store.getStatus().status === 'open', { timeout: 30000 });
  const v1State = await v1Page.evaluate(() => ({
    mode: window.IsekaiStoreMode.resolve(),
    backend: window.Store.backend,
    hasLocal: typeof window.LocalSqliteStore !== 'undefined',
    hasDual: typeof window.__dualWrite !== 'undefined',
    hasSqlJs: typeof window.initSqlJs !== 'undefined' || typeof window.BrowserSqliteStore !== 'undefined',
    level: window.Meta.data.level,
    codes: window.Meta.data.usedCodes,
  }));
  assert.equal(v1State.mode, 'v1');
  assert.equal(v1State.backend, 'sqlite');
  assert.equal(v1State.hasLocal, false, '?store=v1 must not load the local adapter');
  assert.equal(v1State.hasDual, false, '?store=v1 must not create a dual-write port');
  assert.equal(v1State.hasSqlJs, false, '?store=v1 must not load sql.js');
  assert.equal(v1State.level, 5, '?store=v1 still reads the untouched v3 database');
  assert.ok(v1State.codes.includes('SEED'));
  assert.equal(v1Errors.length, 0, v1Errors.join(' | '));
  await v1Page.close();

  assert.equal(serveErrors.length, 0, 'http default local page errors: ' + serveErrors.join(' | '));
  console.log('LOCAL ENTRY TEST PASS');
  console.log('HTTP DEFAULT LOCAL TEST PASS');
} finally {
  if (browser) await browser.close();
  for (const proc of [child, serve]) {
    try { proc.kill(); } catch (e) { /* ignore */ }
  }
  await sleep(200);
}
