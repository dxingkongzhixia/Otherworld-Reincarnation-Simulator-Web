import { CHROME, E2E_DEPS } from './paths.mjs';
/**
 * P5 local entry E2E + ADR-0061 http default: play one full life through a bare
 * `http://127.0.0.1:PORT/` served by `tools/serve.py` (no `?store=` and no
 * `?localBase=`). The page must resolve to `local`, use the same-origin v4 store
 * RPC that serve.py now mounts, and land run/lives/award rain in the v4 SQLite
 * database only — nothing mirrored to legacy localStorage or the v3 database.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(path.join(E2E_DEPS, 'package.json'));
const puppeteer = require('puppeteer-core');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.dirname(HERE);
const PORT = 8897;
const BASE = `http://127.0.0.1:${PORT}/`;
const RPC = BASE + 'api/v1/store/rpc';
const world = process.argv[2] || 'xiuxian';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const tmp = path.join(PROJECT, '_tmp', 'local-entry');
fs.mkdirSync(tmp, { recursive: true });
const v3Db = path.join(tmp, 'e2e-local-v3.db');
const v4Db = path.join(tmp, 'e2e-local-v4.db');
for (const file of [v3Db, v4Db]) {
  if (fs.existsSync(file)) fs.unlinkSync(file);
}

const child = spawn('python', [
  path.join(PROJECT, 'tools', 'serve.py'),
  '--port', String(PORT), '--no-open', '--db', v3Db, '--v4-db', v4Db,
], {
  cwd: PROJECT,
  stdio: ['ignore', 'pipe', 'pipe'],
});

let browser;
try {
  let ready = false;
  for (let i = 0; i < 80; i++) {
    try {
      const health = await fetch(BASE + 'api/health');
      const rpc = await fetch(RPC, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ method: 'status', params: {} }),
      });
      if (health.ok && rpc.ok) { ready = true; break; }
    } catch (e) { /* retry */ }
    await sleep(100);
  }
  assert.equal(ready, true, 'serve.py did not start with the v4 store RPC mounted');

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

  // Bare URL: no store parameter, no localBase. This is the default path.
  await page.goto(BASE + '?fast=1', { waitUntil: 'load' });
  await page.waitForFunction(() => window.__localStore && window.Store && window.Store.getStatus().status === 'open', { timeout: 30000 });

  const boot = await page.evaluate(() => ({
    mode: window.IsekaiStoreMode.resolve(),
    base: window.__localBase,
    backend: window.Store.backend,
    mirror: window.__dualWrite && window.__dualWrite.mirror,
    fellBack: window.__dualWrite && window.__dualWrite.fellBack,
    hasLocal: typeof window.LocalSqliteStore !== 'undefined',
    hasSqlJs: typeof window.initSqlJs !== 'undefined' || typeof window.BrowserSqliteStore !== 'undefined',
    screen: document.querySelector('.screen.active') && document.querySelector('.screen.active').id,
  }));
  assert.equal(boot.mode, 'local', 'a bare served page must default to local');
  assert.equal(boot.base, RPC, 'http default local must target the same-origin RPC');
  assert.equal(boot.backend, 'sqlite');
  assert.equal(boot.mirror, false, 'M6: the http default local port is import-only');
  assert.equal(boot.fellBack, false);
  assert.equal(boot.hasLocal, true);
  assert.equal(boot.hasSqlJs, false, 'http default local must not download sql.js');
  assert.equal(boot.screen, 'screen-home');

  const active = async () => page.$eval('.screen.active', (el) => el.id).catch(() => 'none');
  await page.click('#btn-enter');
  await page.click(`.world-card[data-world="${world}"]`);
  await sleep(250);
  for (let i = 0; i < 3; i++) {
    const card = await page.$('#talent-list .talent-card:not(.selected)');
    if (!card) break;
    await card.click();
    await sleep(30);
  }
  await page.click('#btn-talent-submit');
  await sleep(250);
  await page.click('#btn-attrs-ok');
  await sleep(300);

  const deadline = Date.now() + 90000;
  let clicks = 0;
  let choices = 0;
  while (Date.now() < deadline && clicks < 1200) {
    if ((await active()) === 'screen-death') break;
    const choice = await page.$('#choices button');
    if (choice) {
      await choice.click();
      choices++;
      await sleep(30);
      continue;
    }
    const disabled = await page.$eval('#btn-proceed', (b) => b.disabled).catch(() => true);
    if (disabled) {
      await sleep(40);
      continue;
    }
    await page.click('#btn-proceed');
    clicks++;
    await sleep(30);
  }
  if ((await active()) !== 'screen-death') throw new Error('did not reach death screen');

  // 原版一世结束不发经验雨；这里显式创建一条待收集记录来覆盖 v4 持久化。
  await page.evaluate(() => {
    window.Meta.beginAwardRain(100, { seed: 7, count: 4 });
    return window.Store.flush();
  });
  await page.waitForFunction(async () => {
    const lives = await window.__localStore.listLives();
    return lives.length >= 1;
  }, { timeout: 15000 });

  const result = await page.evaluate(async () => {
    const snap = await window.__localStore.loadSnapshot();
    const lives = await window.__localStore.listLives();
    const v3save = await (await fetch('/api/save')).json();
    const v3run = await (await fetch('/api/run')).json();
    return {
      backend: window.Store.backend,
      fellBack: window.__dualWrite.fellBack,
      mirror: window.__dualWrite.mirror,
      secondaryReady: window.__dualWrite.secondaryReady,
      imported: window.__dualWrite.imported,
      activeRun: snap.activeRun,
      lives: lives.length,
      lifeWorld: lives[0] && lives[0].world,
      awardRain: snap.awardRain,
      lastError: window.__dualWrite.lastError,
      legacyMeta: localStorage.getItem('isekai.meta.v1'),
      legacyRun: localStorage.getItem('isekai.run.v1'),
      v3Save: v3save.save,
      v3Run: v3run.run,
    };
  });
  assert.equal(result.backend, 'sqlite');
  assert.equal(result.fellBack, false);
  assert.equal(result.mirror, false);
  assert.equal(result.secondaryReady, false, 'M6: legacy secondary must be detached');
  assert.equal(result.imported, false, 'a fresh v4 database has nothing to import');
  assert.equal(result.activeRun, null);
  assert.ok(result.lives >= 1, 'life history missing from the v4 database');
  assert.equal(result.lifeWorld, world);
  assert.ok(result.awardRain, 'award rain missing from the v4 database');
  assert.equal(result.awardRain.status, 'pending');
  assert.equal(result.lastError, null, JSON.stringify(result.lastError));
  assert.equal(result.legacyMeta, null, 'M6: default local must not write legacy meta localStorage');
  assert.equal(result.legacyRun, null, 'M6: default local must not write legacy run localStorage');
  assert.equal(result.v3Save, null, 'M6: default local must not write the serve.py v3 save');
  assert.equal(result.v3Run, null, 'M6: default local must not write the serve.py v3 run');
  assert.equal(errors.length, 0, errors.join(' | '));

  console.log(`events=${clicks} choices=${choices} lives=${result.lives}`);
  console.log('LOCAL E2E PASS');
} finally {
  if (browser) await browser.close();
  try { child.kill(); } catch (e) { /* ignore */ }
  await sleep(200);
}
