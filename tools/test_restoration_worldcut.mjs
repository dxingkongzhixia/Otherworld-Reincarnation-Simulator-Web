import { CHROME, E2E_DEPS } from './paths.mjs';
import { startLocalStore } from './lib/test-local-store.mjs';
/**
 * M4: WorldCutTo 世界切换过渡（ADR-0081）。
 * 反汇编：PropertyController.enter_life 调 WorldCutTo.play(world, callback→SetState(5))；
 * 回调立即执行（先切到 Playing），同时覆盖过渡层：hold 0.12s，
 * world=0(magic) 旋转 Disk -360° / total 1.0s；world=1(xiuxian) 左右云层外移 / total 1.15s；
 * CanvasGroup alpha 线性 1→0。?fast=1 测试钩子跳过过渡层。
 *
 * 用法：node tools/test_restoration_worldcut.mjs
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(path.join(E2E_DEPS, 'package.json'));
const puppeteer = require('puppeteer-core');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.dirname(HERE);
const BASE = pathToFileURL(path.join(PROJECT, 'web', 'index.html')).href;
const localStore = await startLocalStore({ name: 'restoration-worldcut' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function enterPlay(page, world) {
  await page.goto(BASE + '?' + localStore.query('intro=0'), { waitUntil: 'load' });
  await page.waitForFunction(() => window.GameAudio && window.Meta && window.Store, { timeout: 20000 });
  await sleep(120);
  await page.click('#btn-enter');
  await page.waitForFunction((key) => { const card = document.querySelector(`.world-card[data-world="${key}"]`); if (!card || card.disabled) return false; const rect = card.getBoundingClientRect(); return rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < innerHeight; }, { timeout: 10000 }, world);
  await page.click(`.world-card[data-world="${world}"]`);
  await sleep(120);
  for (let i = 0; i < 3; i++) {
    const card = await page.$('#talent-list .talent-card:not(.selected)');
    assert.ok(card, 'talent card #' + i);
    await card.click();
    await sleep(20);
  }
  await page.click('#btn-talent-submit');
  await sleep(100);
  await page.click('#btn-roll');
  await sleep(30);
  await page.click('#btn-attrs-ok');
  await page.waitForFunction(() => document.querySelector('#screen-play.active'), { timeout: 10000 });
}

async function overlayState(page) {
  return page.evaluate(() => {
    const el = document.getElementById('world-cut-to');
    if (!el) return null;
    const st = el._wctState || null;
    const disk = el.querySelector('.wct-disk');
    const clouds = Array.from(el.querySelectorAll('.wct-cloud')).map((c) => ({
      cls: c.className,
      width: c.style.width,
      height: c.style.height,
      transform: c.style.transform,
      animation: getComputedStyle(c).animationName,
    }));
    return {
      cls: el.className,
      total: el.style.getPropertyValue('--wct-total'),
      screen: document.querySelector('.screen.active')?.id,
      disk: !!disk,
      clouds: clouds.length,
      left: !!el.querySelector('.wct-cloud.wct-left'),
      right: !!el.querySelector('.wct-cloud.wct-right'),
      opacity: parseFloat(el.style.opacity || getComputedStyle(el).opacity),
      animation: getComputedStyle(el).animationName,
      diskStyle: disk ? {
        width: disk.style.width,
        height: disk.style.height,
        transform: disk.style.transform,
        animation: getComputedStyle(disk).animationName,
      } : null,
      cloudStyles: clouds,
      wct: st ? {
        lastT: st.lastT, lastSmooth: st.lastSmooth, total: st.total,
        scale: st.scale, done: st.done, run: el.classList.contains('wct-run'),
      } : null,
    };
  });
}
function near(actual, expected, eps, msg) {
  assert.ok(Math.abs(actual - expected) <= eps,
    `${msg || 'value'}: expected ${expected} ± ${eps}, got ${actual}`);
}

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--allow-file-access-from-files', '--no-sandbox', '--disable-gpu'],
});
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 480, height: 900 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (message) => { if (message.type() === 'error' && !/Failed to load resource: net::ERR_FILE_NOT_FOUND/.test(message.text())) errors.push(message.text()); });

  // magic：立即切到 screen-play，同时黑色过渡层出现 Disk；0.12s 后开始 1.0s 旋转淡出
  await enterPlay(page, 'magic');
  let st = await overlayState(page);
  assert.ok(st, 'WorldCutTo overlay is created for magic');
  assert.equal(st.screen, 'screen-play', 'Playing callback/screen switch happens immediately');
  assert.match(st.cls, /is-magic/);
  assert.equal(st.total, '1000ms');
  assert.equal(st.disk, true, 'magic uses Disk');
  assert.equal(st.clouds, 0);
  assert.equal(st.opacity, 1, 'hold phase keeps overlay opaque');
  assert.equal(st.wct && st.wct.lastT, 0, 'hold phase keeps t=0');
  await sleep(220);
  st = await overlayState(page);
  assert.ok(st && /\bwct-run\b/.test(st.cls), 'after 0.12s hold overlay enters wct-run');
  assert.equal(st.animation, 'none', 'overlay uses rAF instead of CSS keyframes');
  assert.equal(st.diskStyle.animation, 'none', 'disk uses rAF instead of CSS keyframes');
  assert.ok(st.wct && st.wct.run, 'rAF state active after hold');
  assert.ok(st.wct.lastT > 0 && st.wct.lastT < 0.75, 'rAF progress advanced: ' + st.wct.lastT);
  const expectSmooth = 3 * st.wct.lastT * st.wct.lastT - 2 * st.wct.lastT ** 3;
  near(st.wct.lastSmooth, expectSmooth, 1e-9, 'smoothstep 3t²-2t³');
  near(st.wct.scale, Math.min(480 / 1080, 900 / 1920), 1e-6, 'CanvasScaler Expand scale');
  near(parseFloat(st.diskStyle.width), 1044 * st.wct.scale, 0.01, 'Disk sizeDelta.w = 1044');
  near(parseFloat(st.diskStyle.height), 1021.5 * st.wct.scale, 0.01, 'Disk sizeDelta.h = 1021.5');
  const rot = parseFloat((st.diskStyle.transform.match(/rotate\(([-0-9.]+)deg\)/) || [])[1]);
  near(rot, -360 * st.wct.lastSmooth, 0.01, 'Disk.localRotation.z = -360*smooth');
  near(st.opacity, 1 - st.wct.lastT, 0.01, 'CanvasGroup.alpha = 1 - t');
  await sleep(1150);
  assert.equal(await overlayState(page), null, 'magic overlay removed after hold+total');
  assert.equal(await page.$eval('.screen.active', (el) => el.id), 'screen-play');

  // xiuxian：1.15s，左右云层，无 Disk
  await enterPlay(page, 'xiuxian');
  st = await overlayState(page);
  assert.ok(st, 'WorldCutTo overlay is created for xiuxian');
  assert.equal(st.screen, 'screen-play');
  assert.match(st.cls, /is-xiuxian/);
  assert.equal(st.total, '1150ms');
  assert.equal(st.disk, false);
  assert.equal(st.clouds, 2);
  assert.equal(st.left && st.right, true);
  assert.equal(st.clouds, 2);
  await sleep(220);
  st = await overlayState(page);
  assert.ok(st && /\bwct-run\b/.test(st.cls));
  assert.ok(st.wct && st.wct.lastT > 0 && st.wct.lastT < 0.3, 'xiuxian rAF progress advanced');
  const xs = st.wct.lastSmooth;
  assert.equal(st.cloudStyles[0].animation, 'none', 'xiuxian cloud uses rAF, not CSS keyframes');
  assert.equal(st.cloudStyles[1].animation, 'none', 'xiuxian cloud uses rAF, not CSS keyframes');
  const scale = st.wct.scale;
  const parseX = (s) => parseFloat((s.match(/translateX\(([-0-9.]+)px\)/) || [])[1]);
  const leftEl = st.cloudStyles.find((c) => /wct-left/.test(c.cls));
  const rightEl = st.cloudStyles.find((c) => /wct-right/.test(c.cls));
  near(parseFloat(leftEl.width), 5476.5 * scale, 0.01, 'Left.sizeDelta.w');
  near(parseFloat(leftEl.height), 1920 * scale, 0.01, 'Left.sizeDelta.h');
  near(parseFloat(rightEl.width), 5476.5 * scale, 0.01, 'Right.sizeDelta.w');
  near(parseX(leftEl.transform), (-1368 - 1938 * xs) * scale, 0.05, 'Left.x = -1368 - 1938*smooth');
  near(parseX(rightEl.transform), (1125 + 2187 * xs) * scale, 0.05, 'Right.x = 1125 + 2187*smooth');
  near(st.opacity, 1 - st.wct.lastT, 0.01, 'CanvasGroup.alpha = 1 - t');
  await sleep(1300);
  assert.equal(await overlayState(page), null, 'xiuxian overlay removed after hold+total');

  // ?fast=1 跳过过渡层（既有浏览器测试钩子）
  await page.goto(BASE + '?' + localStore.query('intro=0&fast=1'), { waitUntil: 'load' });
  await page.waitForFunction(() => window.GameAudio && window.Meta && window.Store, { timeout: 20000 });
  await sleep(120);
  await page.click('#btn-enter');
  await page.click('.world-card[data-world="magic"]');
  await sleep(80);
  for (let i = 0; i < 3; i++) {
    const card = await page.$('#talent-list .talent-card:not(.selected)');
    if (card) { await card.click(); await sleep(15); }
  }
  await page.click('#btn-talent-submit');
  await sleep(60);
  await page.click('#btn-roll');
  await sleep(20);
  await page.click('#btn-attrs-ok');
  assert.equal(await overlayState(page), null, '?fast=1 skips WorldCutTo overlay');

  assert.deepEqual(errors, [], 'no page errors: ' + errors.join(' | '));
  console.log('RESTORATION WORLDCUT TEST PASS');
} finally {
  await browser.close();
}
