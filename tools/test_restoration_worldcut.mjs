import { CHROME, E2E_DEPS } from './paths.mjs';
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function enterPlay(page, world) {
  await page.goto(BASE + '?store=v1&intro=0', { waitUntil: 'load' });
  await page.waitForFunction(() => window.GameAudio && window.Meta && window.Store, { timeout: 20000 });
  await sleep(120);
  await page.click('#btn-enter');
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
  await page.click('#btn-attrs-ok');
}

async function overlayState(page) {
  return page.evaluate(() => {
    const el = document.getElementById('world-cut-to');
    if (!el) return null;
    return {
      cls: el.className,
      total: el.style.getPropertyValue('--wct-total'),
      screen: document.querySelector('.screen.active')?.id,
      disk: !!el.querySelector('.wct-disk'),
      clouds: el.querySelectorAll('.wct-cloud').length,
      left: !!el.querySelector('.wct-cloud.wct-left'),
      right: !!el.querySelector('.wct-cloud.wct-right'),
      opacity: getComputedStyle(el).opacity,
    };
  });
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

  // magic：立即切到 screen-play，同时黑色过渡层出现 Disk；0.12s 后开始 1.0s 旋转淡出
  await enterPlay(page, 'magic');
  let st = await overlayState(page);
  assert.ok(st, 'WorldCutTo overlay is created for magic');
  assert.equal(st.screen, 'screen-play', 'Playing callback/screen switch happens immediately');
  assert.match(st.cls, /is-magic/);
  assert.equal(st.total, '1000ms');
  assert.equal(st.disk, true, 'magic uses Disk');
  assert.equal(st.clouds, 0);
  assert.equal(st.opacity, '1', 'hold phase keeps overlay opaque');
  await sleep(220);
  st = await overlayState(page);
  assert.ok(st && /\bwct-run\b/.test(st.cls), 'after 0.12s hold overlay enters wct-run');
  const anims = await page.evaluate(() => {
    const el = document.getElementById('world-cut-to');
    const disk = el && el.querySelector('.wct-disk');
    return {
      overlay: el ? getComputedStyle(el).animationName : '',
      disk: disk ? getComputedStyle(disk).animationName : '',
      diskTiming: disk ? getComputedStyle(disk).animationTimingFunction : '',
    };
  });
  assert.equal(anims.overlay, 'world-cut-fade');
  assert.equal(anims.disk, 'world-cut-disk-spin');
  assert.ok(anims.diskTiming.includes('cubic-bezier'), 'disk rotation uses smoothstep-like easing: ' + anims.diskTiming);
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
  await sleep(220);
  st = await overlayState(page);
  assert.ok(st && /\bwct-run\b/.test(st.cls));
  const cloudAnims = await page.evaluate(() => Array.from(document.querySelectorAll('#world-cut-to .wct-cloud')).map((el) => getComputedStyle(el).animationName));
  assert.deepEqual(cloudAnims.sort(), ['world-cut-left-out', 'world-cut-right-out']);
  await sleep(1300);
  assert.equal(await overlayState(page), null, 'xiuxian overlay removed after hold+total');

  // ?fast=1 跳过过渡层（既有浏览器测试钩子）
  await page.goto(BASE + '?store=v1&intro=0&fast=1', { waitUntil: 'load' });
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
  await page.click('#btn-attrs-ok');
  assert.equal(await overlayState(page), null, '?fast=1 skips WorldCutTo overlay');

  assert.deepEqual(errors, [], 'no page errors: ' + errors.join(' | '));
  console.log('RESTORATION WORLDCUT TEST PASS');
} finally {
  await browser.close();
}
