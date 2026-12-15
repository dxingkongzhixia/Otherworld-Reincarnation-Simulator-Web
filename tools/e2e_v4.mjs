import { CHROME, E2E_DEPS } from './paths.mjs';
/**
 * P5 v4 entry E2E: play one full life through `index.html?store=v4`.
 * Asserts the run and life history land in BrowserSqliteStore (IndexedDB) and
 * that ADR-0061 (M6) stops mirroring anything back into legacy localStorage.
 */
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(path.join(E2E_DEPS, 'package.json'));
const puppeteer = require('puppeteer-core');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.dirname(HERE);
const PAGE = pathToFileURL(path.join(PROJECT, 'web', 'index.html')).href + '?store=v4&fast=1';
const world = process.argv[2] || 'xiuxian';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function fail(message) {
  throw new Error(message);
}

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--allow-file-access-from-files', '--no-sandbox', '--disable-gpu'],
});

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 480, height: 900, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

  await page.goto(PAGE, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__v4Store && window.Store && window.Store.getStatus().status === 'open', { timeout: 30000 });

  const active = async () => page.$eval('.screen.active', (el) => el.id).catch(() => 'none');
  if ((await active()) !== 'screen-home') fail('did not start on home');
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
  if ((await active()) !== 'screen-death') fail('did not reach death screen');
  if (clicks < 5) fail('too few events played: ' + clicks);

  // 原版一世结束不发经验雨；这里显式创建一条待收集记录来覆盖 v4 持久化。
  await page.evaluate(() => {
    window.Meta.beginAwardRain(100, { seed: 7, count: 4 });
    return window.Store.flush();
  });
  await page.waitForFunction(async () => {
    const lives = await window.__v4Store.listLives();
    return lives.length >= 1;
  }, { timeout: 15000 });

  const result = await page.evaluate(async () => {
    const snap = await window.__v4Store.loadSnapshot();
    const lives = await window.__v4Store.listLives();
    return {
      backend: window.Store.backend,
      imported: window.__dualWrite.imported,
      mirror: window.__dualWrite.mirror,
      secondaryReady: window.__dualWrite.secondaryReady,
      activeRun: snap.activeRun,
      level: snap.profile.level,
      lives: lives.length,
      lifeWorld: lives[0] && lives[0].world,
      awardRain: snap.awardRain,
      lastError: window.__dualWrite.lastError,
      legacyMeta: localStorage.getItem('isekai.meta.v1'),
      legacyRun: localStorage.getItem('isekai.run.v1'),
    };
  });
  if (result.backend !== 'sqlite') fail('backend not sqlite: ' + result.backend);
  if (result.imported) fail('fresh v4 entry should not import');
  if (result.mirror !== false) fail('M6: v4 entry must not mirror writes: ' + result.mirror);
  if (result.secondaryReady !== false) fail('M6: legacy secondary must be detached');
  if (result.activeRun) fail('active run was not cleared after death');
  if (result.lives < 1) fail('life history was not written to v4');
  if (!result.awardRain) fail('award rain was not written to v4');
  if (result.awardRain.status !== 'pending') fail('award rain status mismatch: ' + result.awardRain.status);
  if (result.lifeWorld !== world) fail('life world mismatch: ' + result.lifeWorld);
  if (result.lastError) fail('dual-write error: ' + JSON.stringify(result.lastError));
  if (result.legacyMeta !== null) fail('M6: v4 writes leaked into legacy meta localStorage');
  if (result.legacyRun !== null) fail('M6: v4 run writes leaked into legacy run localStorage');
  if (errors.length) fail('page errors: ' + errors.join(' | '));

  console.log(`events=${clicks} choices=${choices} lives=${result.lives} level=${result.level}`);
  console.log('V4 E2E PASS');
} finally {
  await browser.close();
}
