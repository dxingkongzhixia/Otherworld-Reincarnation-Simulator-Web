import { CHROME, E2E_DEPS } from './paths.mjs';
import { startLocalStore } from './lib/test-local-store.mjs';
/**
 * M4: 原版启动流程（AdvicePage 3.0s → LoadingPage 0.4s + 2.0s + 0.3s → StartPage）
 * 浏览器回归。适龄提示（12+ 按钮/弹层）已按用户要求移除（ADR-0085）。
 *
 * 用法：node tools/test_restoration_intro_ui.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(path.join(E2E_DEPS, 'package.json'));
const puppeteer = require('puppeteer-core');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.dirname(HERE);
const BASE = pathToFileURL(path.join(PROJECT, 'web', 'index.html')).href;
const localStore = await startLocalStore({ name: 'restoration-intro-ui' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--allow-file-access-from-files', '--no-sandbox', '--disable-gpu'],
});
try {
  // 1. Default headless/webdriver skips intro so existing e2e stay fast.
  const fastPage = await browser.newPage();
  await fastPage.setViewport({ width: 480, height: 900 });
  await fastPage.goto(BASE + '?' + localStore.query(''), { waitUntil: 'load' });
  await sleep(250);
  assert.equal(await fastPage.$eval('.screen.active', (el) => el.id), 'screen-home',
    'default webdriver run should skip boot intro');
  const timings = await fastPage.evaluate(() => window.AppUI.INTRO_TIMINGS);
  assert.deepEqual(timings, { adviceMs: 3000, loadingDelayMs: 400, loadingDurationMs: 2000, loadingEndMs: 300 },
    'intro timing constants from AdvicePage/LoadingPage ctors');
  await fastPage.close();

  // 2. ?intro=0 explicitly skips.
  const skipPage = await browser.newPage();
  await skipPage.setViewport({ width: 480, height: 900 });
  await skipPage.goto(BASE + '?' + localStore.query('intro=0'), { waitUntil: 'load' });
  await sleep(200);
  assert.equal(await skipPage.$eval('.screen.active', (el) => el.id), 'screen-home', '?intro=0 skips intro');
  await skipPage.close();

  // 3. ?intro=1 forces the original Advice → Loading → Start flow even under webdriver.
  const page = await browser.newPage();
  await page.setViewport({ width: 480, height: 900 });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(BASE + '?' + localStore.query('intro=1'), { waitUntil: 'load' });
  const t0 = Date.now();
  await page.waitForFunction(() => document.querySelector('.screen.active')?.id === 'screen-advice', { timeout: 2000 });
  const advice = await page.evaluate(() => {
    const art = document.querySelector('#advice-art');
    return {
      screen: document.querySelector('.screen.active')?.id,
      src: art.getAttribute('src'),
      loadingHidden: !document.querySelector('#screen-loading').classList.contains('active'),
      muteHidden: getComputedStyle(document.querySelector('#btn-mute')).display === 'none',
    };
  });
  assert.equal(advice.screen, 'screen-advice');
  assert.match(advice.src, /健康游戏文案\.png$/);
  assert.equal(advice.loadingHidden, true);
  assert.equal(advice.muteHidden, true, 'mute button hidden during intro');

  // After ~3.0s AdvicePage sets GameStates.Loading (1)
  await page.waitForFunction(() => document.querySelector('.screen.active')?.id === 'screen-loading', { timeout: 4500 });
  const loadingElapsed = Date.now() - t0;
  assert.ok(loadingElapsed >= 2700 && loadingElapsed <= 4200, 'Advice duration ~3.0s: ' + loadingElapsed);
  const loadingText = await page.$eval('#loading-status', (el) => el.textContent);
  assert.ok(loadingText.includes('事件库更新中') && loadingText.includes('请勿频繁更新'), loadingText);
  assert.ok(fs.existsSync(path.join(PROJECT, 'web', 'assets', 'audio', 'LaadingAuido.wav')),
    'loading SFX asset should exist after resource restore');

  // Progress starts after 0.4s and runs for 2.0s; sample mid-way.
  await sleep(900);
  const mid = await page.evaluate(() => ({
    percent: document.querySelector('#loading-percent').textContent,
    value: Number(document.querySelector('#loading-progress').getAttribute('aria-valuenow')),
    fillWidth: parseFloat(document.querySelector('#loading-fill').style.width) || 0,
    screen: document.querySelector('.screen.active')?.id,
  }));
  assert.equal(mid.screen, 'screen-loading');
  assert.ok(mid.value > 0 && mid.value < 100, 'progress mid value: ' + JSON.stringify(mid));
  assert.ok(mid.fillWidth > 0 && mid.fillWidth < 100, 'progress mid width: ' + JSON.stringify(mid));
  assert.equal(mid.percent, mid.value + '%');

  // Finish: 2.0s progress + 0.3s completion → GameStates.Start (2)
  await page.waitForFunction(() => document.querySelector('.screen.active')?.id === 'screen-home', { timeout: 4000 });
  const totalElapsed = Date.now() - t0;
  assert.ok(totalElapsed >= 5200 && totalElapsed <= 7200, 'total intro duration ~5.7s: ' + totalElapsed);
  const done = await page.evaluate(() => ({
    percent: document.querySelector('#loading-percent').textContent,
    value: document.querySelector('#loading-progress').getAttribute('aria-valuenow'),
    appIntro: document.getElementById('app').classList.contains('intro-mode'),
    muteVisible: getComputedStyle(document.querySelector('#btn-mute')).display !== 'none',
  }));
  assert.equal(done.percent, '100%');
  assert.equal(done.value, '100');
  assert.equal(done.appIntro, false);
  assert.equal(done.muteVisible, true);

  // 4. 适龄提示入口/弹层已按用户要求移除（ADR-0085）。
  const ageTips = await page.evaluate(() => ({
    btn: !!document.querySelector('#btn-age-tips'),
    panel: !!document.querySelector('#age-tips-panel'),
  }));
  assert.equal(ageTips.btn, false, '12+ age-tips button removed');
  assert.equal(ageTips.panel, false, 'age-tips panel removed');
  await page.close();

  assert.deepEqual(errors, [], 'no page errors: ' + errors.join(' | '));
  console.log('RESTORATION INTRO UI TEST PASS');
} finally {
  await browser.close();
}
