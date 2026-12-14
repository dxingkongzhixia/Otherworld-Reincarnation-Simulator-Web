import { CHROME, E2E_DEPS } from './paths.mjs';
/**
 * P5 local entry test: `?store=local` uses tools/store_server.py as primary,
 * imports the existing v1 profile/run, persists profile + award rain, and
 * falls back to legacy storage when the server is unreachable.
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
const PORT = 8896;
const RPC = `http://127.0.0.1:${PORT}/api/v1/store/rpc`;
const LOCAL_PAGE = DEFAULT_PAGE + '?store=local&localBase=' + encodeURIComponent(RPC);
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

const tmp = path.join(PROJECT, '_tmp', 'local-entry');
fs.mkdirSync(tmp, { recursive: true });
const dbPath = path.join(tmp, 'local.db');
if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);

const child = spawn('python', [path.join(PROJECT, 'tools', 'store_server.py'), '--db', dbPath, '--port', String(PORT)], {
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
      secondaryReady: window.__dualWrite.secondaryReady,
      seedFrom: window.__dualWrite.seedFrom,
      observations: (window.__dualWriteObservations || []).map((o) => o.context),
      backend: window.Store.backend,
      hasBrowserStore: typeof window.BrowserSqliteStore !== 'undefined',
      lastError: window.__dualWrite.lastError,
      snapshot: snap,
    };
  });
  assert.equal(imported.fellBack, false, JSON.stringify(imported));
  assert.equal(imported.imported, true, JSON.stringify({ imported: imported.imported, secondaryReady: imported.secondaryReady, seedFrom: imported.seedFrom, observations: imported.observations, snapshot: imported.snapshot, lastError: imported.lastError }));
  assert.equal(imported.backend, 'sqlite');
  assert.equal(imported.hasBrowserStore, false, 'local mode must not load sql.js');
  assert.equal(imported.snapshot.profile.level, 5);
  assert.ok(imported.snapshot.profile.usedCodes.includes('SEED'));
  assert.equal(imported.snapshot.activeRun.world, 'magic');

  await page.evaluate(async () => {
    window.Meta.data.level = 6;
    window.Meta.data.usedCodes.push('NEXT');
    window.Meta.save();
    await window.Store.flush();
  });
  const afterWrite = await page.evaluate(async () => {
    const snap = await window.__localStore.loadSnapshot();
    return { level: snap.profile.level, usedCodes: snap.profile.usedCodes };
  });
  assert.equal(afterWrite.level, 6);
  assert.ok(afterWrite.usedCodes.includes('NEXT'));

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
    level: window.Meta.data.level,
    usedCodes: window.Meta.data.usedCodes,
    rain: window.Meta.awardRainState(),
    rainId: window.Meta.awardRain && window.Meta.awardRain.id,
  }));
  assert.equal(reload.imported, false, 'existing local profile was overwritten');
  assert.equal(reload.level, 6);
  assert.ok(reload.usedCodes.includes('NEXT'));
  assert.ok(reload.rain, 'award rain did not restore');
  assert.equal(reload.rainId, rainWrite.rainId);
  assert.equal(reload.rain.collected, rainWrite.value);
  assert.equal(reload.rain.active, true);
  assert.equal(errors.length, 0, errors.join(' | '));

  // Server unreachable: the page must fall back to v1 instead of breaking.
  const fallbackPage = await browser.newPage();
  await fallbackPage.goto(DEFAULT_PAGE + '?store=local&localBase=http://127.0.0.1:1/api/v1/store/rpc', { waitUntil: 'load' });
  await fallbackPage.waitForFunction(() => window.__dualWrite && window.__dualWrite.fellBack === true, { timeout: 30000 });
  const fallback = await fallbackPage.evaluate(() => ({
    fellBack: window.__dualWrite.fellBack,
    backend: window.Store.backend,
    screen: document.querySelector('.screen.active') && document.querySelector('.screen.active').id,
  }));
  assert.equal(fallback.fellBack, true);
  assert.equal(fallback.backend, 'local');
  assert.equal(fallback.screen, 'screen-home');
  await fallbackPage.close();

  console.log('LOCAL ENTRY TEST PASS');
} finally {
  if (browser) await browser.close();
  child.kill();
  await sleep(200);
}
