/**
 * v5 local entry test:
 *   Part A: explicit `?store=local&localBase=...` targets tools/store_server.py,
 *           persists profile/run in v5 SQLite, and an unreachable local RPC falls
 *           back to BrowserSqliteStore (offline IndexedDB), not removed v1.
 *   Part B: `python tools/serve.py` serves the page and mounts the same v5
 *           StorePort RPC on the same origin; bare http:// loads with `local`
 *           and writes only to the v5 database (v1 /api/* endpoints are gone).
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CHROME, E2E_DEPS } from './paths.mjs';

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
const SERVE_PORT = await pickFreePort();
const SERVE_BASE = `http://127.0.0.1:${SERVE_PORT}/`;
const SERVE_RPC = SERVE_BASE + 'api/v1/store/rpc';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const tmp = path.join(PROJECT, '_tmp', 'local-entry');
fs.mkdirSync(tmp, { recursive: true });
const dbPath = path.join(tmp, 'store-server-v5.db');
const serveV5 = path.join(tmp, 'serve-v5.db');
for (const file of [dbPath, serveV5]) {
  for (const suffix of ['', '-wal', '-shm']) {
    try { fs.unlinkSync(file + suffix); } catch (e) { /* ignore */ }
  }
}

const child = spawn('python', [
  path.join(PROJECT, 'tools', 'store_server.py'), '--db', dbPath, '--port', String(PORT),
], { cwd: PROJECT, stdio: ['ignore', 'pipe', 'pipe'] });
const serve = spawn('python', [
  path.join(PROJECT, 'tools', 'serve.py'),
  '--port', String(SERVE_PORT), '--no-open', '--db', serveV5,
], { cwd: PROJECT, stdio: ['ignore', 'pipe', 'pipe'] });

let browser;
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

async function waitServer(url) {
  for (let i = 0; i < 80; i++) {
    try {
      const res = await fetch(url, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ method: 'status', params: {} }),
      });
      if (res.ok) return true;
    } catch (e) { /* retry */ }
    await sleep(100);
  }
  return false;
}

try {
  assert.equal(await waitServer(RPC), true, 'store_server.py did not start');
  assert.equal(await waitServer(SERVE_RPC), true, 'serve.py did not start');

  browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: 'new',
    args: ['--allow-file-access-from-files', '--no-sandbox', '--disable-gpu'],
  });

  /* ---------------- Part A: explicit local + fallback ---------------- */
  const page = await browser.newPage();
  await page.setViewport({ width: 480, height: 900, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

  await page.goto(LOCAL_PAGE + '&fast=1', { waitUntil: 'load' });
  await page.waitForFunction(() => window.__localStore && window.Store && window.Store.getStatus().status === 'open', { timeout: 30000 });
  const initial = await page.evaluate(async () => {
    const snap = await window.__localStore.loadSnapshot();
    return {
      mode: window.IsekaiStoreMode.resolve(),
      base: window.__localBase,
      backend: window.Store.backend,
      fellBack: window.__storePort.fellBack,
      formatVersion: snap.formatVersion,
      revision: snap.revision,
      screen: document.querySelector('.screen.active') && document.querySelector('.screen.active').id,
    };
  });
  assert.equal(initial.mode, 'local');
  assert.equal(initial.base, RPC);
  assert.equal(initial.backend, 'sqlite');
  assert.equal(initial.fellBack, false);
  assert.equal(initial.formatVersion, 5);
  assert.ok(Number.isInteger(initial.revision) && initial.revision >= 0);
  assert.equal(initial.screen, 'screen-home');

  await page.evaluate(async (run) => {
    const M = window.Meta;
    M.data.level = 5;
    M.data.unExperience = 50;
    M.data.usedCodes.push('SEED');
    M.save();
    await window.Store.saveRun(run);
    await window.Store.flush();
  }, RUN);
  const stored = await page.evaluate(async () => {
    const snap = await window.__localStore.loadSnapshot();
    return {
      level: snap.profile.level,
      codes: snap.profile.usedCodes,
      activeWorld: snap.activeRun && snap.activeRun.world,
      activeYear: snap.activeRun && snap.activeRun.save && snap.activeRun.save.year,
      legacyMeta: localStorage.getItem('isekai.meta.v1'),
      legacyRun: localStorage.getItem('isekai.run.v1'),
    };
  });
  assert.equal(stored.level, 5);
  assert.ok(stored.codes.includes('SEED'));
  assert.equal(stored.activeWorld, 'magic');
  assert.equal(stored.activeYear, 2);
  assert.equal(stored.legacyMeta, null);
  assert.equal(stored.legacyRun, null);

  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => window.__localStore && window.Store && window.Store.getStatus().status === 'open', { timeout: 30000 });
  await page.waitForFunction(() => window.Meta.data.level === 5, { timeout: 8000 });
  const reloaded = await page.evaluate(async () => {
    const snap = await window.__localStore.loadSnapshot();
    return {
      level: window.Meta.data.level,
      codes: window.Meta.data.usedCodes,
      snapLevel: snap.profile.level,
      activeWorld: snap.activeRun && snap.activeRun.world,
      formatVersion: snap.formatVersion,
      legacyMeta: localStorage.getItem('isekai.meta.v1'),
    };
  });
  assert.equal(reloaded.level, 5);
  assert.equal(reloaded.snapLevel, 5);
  assert.ok(reloaded.codes.includes('SEED'));
  assert.equal(reloaded.activeWorld, 'magic');
  assert.equal(reloaded.formatVersion, 5);
  assert.equal(reloaded.legacyMeta, null);
  assert.equal(errors.length, 0, errors.join(' | '));

  // Unreachable local RPC falls back to BrowserSqliteStore (offline v5).
  const fallbackPage = await browser.newPage();
  await fallbackPage.setViewport({ width: 480, height: 900, deviceScaleFactor: 1 });
  const fallbackErrors = [];
  fallbackPage.on('pageerror', (e) => fallbackErrors.push('pageerror: ' + e.message));
  await fallbackPage.goto(DEFAULT_PAGE + '?store=local&localBase=' + encodeURIComponent('http://127.0.0.1:1/api/v1/store/rpc') + '&fast=1', { waitUntil: 'load' });
  await fallbackPage.waitForFunction(() => window.__storePort && window.__storePort.fellBack === true && window.Store && window.Store.getStatus().status === 'open', { timeout: 30000 });
  const fallback = await fallbackPage.evaluate(async () => {
    const snap = await window.Store.adapter.port.loadSnapshot();
    return {
      fellBack: window.__storePort.fellBack,
      lastErrorCode: window.__storePort.lastError && window.__storePort.lastError.code,
      backend: window.Store.getStatus().backend,
      formatVersion: snap.formatVersion,
      screen: document.querySelector('.screen.active') && document.querySelector('.screen.active').id,
      legacyMeta: localStorage.getItem('isekai.meta.v1'),
    };
  });
  assert.equal(fallback.fellBack, true, 'unreachable local RPC must fall back to browser storage');
  assert.equal(fallback.backend, 'browser-sqlite');
  assert.equal(fallback.formatVersion, 5);
  assert.equal(fallback.screen, 'screen-home');
  assert.equal(fallback.legacyMeta, null);
  assert.equal(fallbackErrors.length, 0, fallbackErrors.join(' | '));
  await fallbackPage.close();
  await page.close();

  /* ---------------- Part B: bare http default via serve.py ---------------- */
  const servePage = await browser.newPage();
  await servePage.setViewport({ width: 480, height: 900, deviceScaleFactor: 1 });
  const serveErrors = [];
  servePage.on('pageerror', (e) => serveErrors.push('pageerror: ' + e.message));
  servePage.on('console', (m) => {
    if (m.type() !== 'error') return;
    // Deliberate /api/save|run|life 404 probes below are expected status noise.
    if (/Failed to load resource: the server responded with a status of 404/.test(m.text())) return;
    serveErrors.push('console: ' + m.text());
  });

  await servePage.goto(SERVE_BASE + '?fast=1', { waitUntil: 'load' });
  await servePage.waitForFunction(() => window.__localStore && window.Store && window.Store.getStatus().status === 'open', { timeout: 30000 });
  const serveBoot = await servePage.evaluate(async () => {
    const snap = await window.__localStore.loadSnapshot();
    return {
      mode: window.IsekaiStoreMode.resolve(),
      base: window.__localBase,
      backend: window.Store.backend,
      fellBack: window.__storePort.fellBack,
      formatVersion: snap.formatVersion,
      screen: document.querySelector('.screen.active') && document.querySelector('.screen.active').id,
      legacyMeta: localStorage.getItem('isekai.meta.v1'),
    };
  });
  assert.equal(serveBoot.mode, 'local');
  assert.equal(serveBoot.base, SERVE_RPC);
  assert.equal(serveBoot.backend, 'sqlite');
  assert.equal(serveBoot.fellBack, false);
  assert.equal(serveBoot.formatVersion, 5);
  assert.equal(serveBoot.screen, 'screen-home');
  assert.equal(serveBoot.legacyMeta, null);

  await servePage.evaluate(async () => {
    window.Meta.data.level = 7;
    window.Meta.data.usedCodes.push('LOCALONLY');
    window.Meta.save();
    await window.Store.flush();
  });
  const afterWrite = await servePage.evaluate(async () => {
    const snap = await window.__localStore.loadSnapshot();
    return {
      localLevel: snap.profile.level,
      localCodes: snap.profile.usedCodes,
      metaLevel: window.Meta.data.level,
      v1SaveStatus: (await fetch('/api/save')).status,
      v1RunStatus: (await fetch('/api/run')).status,
      v1LifeStatus: (await fetch('/api/life')).status,
      legacyMeta: localStorage.getItem('isekai.meta.v1'),
      legacyRun: localStorage.getItem('isekai.run.v1'),
    };
  });
  assert.equal(afterWrite.localLevel, 7);
  assert.ok(afterWrite.localCodes.includes('LOCALONLY'));
  assert.equal(afterWrite.metaLevel, 7);
  assert.equal(afterWrite.v1SaveStatus, 404, 'v1 /api/save must be removed');
  assert.equal(afterWrite.v1RunStatus, 404, 'v1 /api/run must be removed');
  assert.equal(afterWrite.v1LifeStatus, 404, 'v1 /api/life must be removed');
  assert.equal(afterWrite.legacyMeta, null);
  assert.equal(afterWrite.legacyRun, null);

  await servePage.reload({ waitUntil: 'load' });
  await servePage.waitForFunction(() => window.__localStore && window.Store && window.Store.getStatus().status === 'open', { timeout: 30000 });
  await servePage.waitForFunction(() => window.Meta.data.level === 7, { timeout: 8000 });
  const serveReload = await servePage.evaluate(async () => {
    const snap = await window.__localStore.loadSnapshot();
    return {
      level: window.Meta.data.level,
      codes: window.Meta.data.usedCodes,
      localLevel: snap.profile.level,
      formatVersion: snap.formatVersion,
      legacyMeta: localStorage.getItem('isekai.meta.v1'),
    };
  });
  assert.equal(serveReload.level, 7);
  assert.ok(serveReload.codes.includes('LOCALONLY'));
  assert.equal(serveReload.localLevel, 7);
  assert.equal(serveReload.formatVersion, 5);
  assert.equal(serveReload.legacyMeta, null);
  assert.equal(serveErrors.length, 0, serveErrors.join(' | '));
  await servePage.close();

  console.log('LOCAL ENTRY TEST PASS');
  console.log('HTTP DEFAULT LOCAL TEST PASS');
} finally {
  if (browser) await browser.close();
  for (const proc of [child, serve]) {
    try { proc.kill(); } catch (e) { /* ignore */ }
  }
  await sleep(200);
}
