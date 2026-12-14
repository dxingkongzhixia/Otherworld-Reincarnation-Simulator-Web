import { CHROME, E2E_DEPS, API_LIBS } from './paths.mjs';
/**
 * P5 remote entry test: `?store=remote` shows the auth overlay, binds a new
 * hosted account, imports the local v1 save, and keeps profile + award rain in
 * the hosted API after reload/login.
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
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

  // Seed the v1 keys on the pinned legacy path (ADR-0057 makes a bare load v4).
  await page.goto(DEFAULT_PAGE + '?store=v1', { waitUntil: 'load' });
  await page.evaluate((meta, run) => {
    localStorage.setItem('isekai.meta.v1', JSON.stringify(meta));
    localStorage.setItem('isekai.run.v1', JSON.stringify(run));
    localStorage.removeItem('isekai.remote.session.v1');
  }, META, RUN);

  await page.goto(REMOTE_PAGE, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__remoteAuthRequired === true, { timeout: 20000 });
  await page.waitForFunction(() => {
    const el = document.getElementById('remote-auth');
    return el && !el.hidden;
  }, { timeout: 10000 });
  const beforeBind = await page.evaluate(() => ({
    backend: window.Store.backend,
    hasRemoteStore: typeof window.__remoteStore !== 'undefined',
  }));
  assert.equal(beforeBind.backend, 'local');
  assert.equal(beforeBind.hasRemoteStore, false);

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
  const imported = await page.evaluate(async () => {
    const snap = await window.__remoteStore.loadSnapshot();
    return {
      imported: window.__dualWrite.imported,
      fellBack: window.__dualWrite.fellBack,
      backend: window.Store.backend,
      snapshot: snap,
    };
  });
  assert.equal(imported.fellBack, false);
  assert.equal(imported.imported, true);
  assert.equal(imported.backend, 'sqlite');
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

  await page.goto(REMOTE_PAGE, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__remoteStore && window.Store && window.Store.getStatus().status === 'open', { timeout: 30000 });
  const reload = await page.evaluate(() => ({
    imported: window.__dualWrite.imported,
    level: window.Meta.data.level,
    usedCodes: window.Meta.data.usedCodes,
    rain: window.Meta.awardRainState(),
    rainId: window.Meta.awardRain && window.Meta.awardRain.id,
  }));
  assert.equal(reload.imported, false);
  assert.equal(reload.level, 6);
  assert.ok(reload.usedCodes.includes('NEXT'));
  assert.ok(reload.rain);
  assert.equal(reload.rainId, rainWrite.rainId);
  assert.equal(reload.rain.collected, rainWrite.value);

  // Login path: remove the token, reload, log in through the same overlay.
  await page.evaluate(() => localStorage.removeItem('isekai.remote.session.v1'));
  await page.goto(REMOTE_PAGE, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__remoteAuthRequired === true, { timeout: 20000 });
  await page.waitForFunction(() => {
    const el = document.getElementById('remote-auth');
    return el && !el.hidden;
  }, { timeout: 10000 });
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
    revision: (await window.__remoteStore.loadSnapshot()).revision,
  }));
  assert.equal(loggedIn.level, 6);
  assert.ok(loggedIn.rain);
  assert.equal(errors.length, 0, errors.join(' | '));

  console.log('REMOTE ENTRY TEST PASS');
} finally {
  if (browser) await browser.close();
  child.kill();
  await sleep(200);
}
