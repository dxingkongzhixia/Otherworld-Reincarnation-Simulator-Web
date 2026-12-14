import { CHROME, E2E_DEPS } from './paths.mjs';
/**
 * P5 local entry E2E: play one full life through
 * `index.html?store=local&localBase=http://127.0.0.1:PORT/...`.
 * Asserts run/lives/award rain land in tools/store_server.py (v4 SQLite).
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
const PORT = 8897;
const RPC = `http://127.0.0.1:${PORT}/api/v1/store/rpc`;
const PAGE = pathToFileURL(path.join(PROJECT, 'web', 'index.html')).href + '?store=local&localBase=' + encodeURIComponent(RPC);
const world = process.argv[2] || 'xiuxian';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const tmp = path.join(PROJECT, '_tmp', 'local-entry');
fs.mkdirSync(tmp, { recursive: true });
const dbPath = path.join(tmp, 'e2e.db');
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

  await page.goto(PAGE, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__localStore && window.Store && window.Store.getStatus().status === 'open', { timeout: 30000 });

  const active = async () => page.$eval('.screen.active', (el) => el.id).catch(() => 'none');
  if ((await active()) !== 'screen-home') throw new Error('did not start on home');
  await page.click('#btn-enter');
  await page.click(`.world-card[data-world="${world}"]`);
  await sleep(250);
  await page.click('#btn-attrs-ok');
  await sleep(250);
  await page.click('.talent-card');
  await sleep(350);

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

  await page.evaluate(() => window.Store.flush());
  await page.waitForFunction(async () => {
    const lives = await window.__localStore.listLives();
    return lives.length >= 1;
  }, { timeout: 15000 });

  const result = await page.evaluate(async () => {
    const snap = await window.__localStore.loadSnapshot();
    const lives = await window.__localStore.listLives();
    return {
      backend: window.Store.backend,
      fellBack: window.__dualWrite.fellBack,
      activeRun: snap.activeRun,
      lives: lives.length,
      lifeWorld: lives[0] && lives[0].world,
      awardRain: snap.awardRain,
      lastError: window.__dualWrite.lastError,
    };
  });
  assert.equal(result.backend, 'sqlite');
  assert.equal(result.fellBack, false);
  assert.equal(result.activeRun, null);
  assert.ok(result.lives >= 1);
  assert.equal(result.lifeWorld, world);
  assert.ok(result.awardRain, 'award rain missing');
  assert.equal(result.awardRain.status, 'pending');
  assert.equal(result.lastError, null, JSON.stringify(result.lastError));
  assert.equal(errors.length, 0, errors.join(' | '));

  console.log(`events=${clicks} choices=${choices} lives=${result.lives}`);
  console.log('LOCAL E2E PASS');
} finally {
  if (browser) await browser.close();
  child.kill();
  await sleep(200);
}
