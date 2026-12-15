import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CHROME, E2E_DEPS } from './paths.mjs';

/**
 * 灵魂强化 UI 专项（ADR-0073）：ButtonLongPress 600ms + 0.04s 连发、
 * 单次点击只吸收一次、进度条、重置提示，以及经验雨按 1–3s 计时逐颗出现。
 *
 * 用法：node tools/test_restoration_strengthen.mjs
 */
const require = createRequire(path.join(E2E_DEPS, 'package.json'));
const puppeteer = require('puppeteer-core');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.dirname(HERE);
const PAGE = pathToFileURL(path.join(PROJECT, 'web', 'index.html')).href + '?store=v1&fast=1';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(fn, timeout = 6000, step = 40) {
  const started = Date.now();
  for (;;) {
    const v = await fn().catch(() => null);
    if (v) return v;
    if (Date.now() - started > timeout) return null;
    await sleep(step);
  }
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
  await page.waitForFunction(() => window.__storageBackend === 'local' && !!window.Meta, { timeout: 15000 });

  /* 1. 单次点击只吸收一次（level 0 level_exp=100 -> gain=1） */
  await page.evaluate(() => {
    const d = window.Meta.data;
    d.level = 0; d.unExperience = 10; d.useProgressExp = 0; d.attribute = 0; d.resetUnmber = 0;
    window.Meta.save();
  });
  await page.click('#btn-strengthen');
  await page.click('#btn-upgrade');
  await sleep(80);
  const single = await page.evaluate(() => ({
    un: window.Meta.data.unExperience,
    progress: window.Meta.data.useProgressExp,
    barValue: Number(document.querySelector('#st-progress-bar').value),
    barMax: Number(document.querySelector('#st-progress-bar').max),
  }));
  assert.equal(single.un, 9, 'single click must absorb exactly one gain');
  assert.equal(single.progress, 1);
  assert.equal(single.barValue, 1);
  assert.equal(single.barMax, 100);

  /* 2. 长按：600ms 后每 0.04s 连发一次，松手停止 */
  await page.evaluate(() => {
    const d = window.Meta.data;
    d.level = 0; d.unExperience = 200; d.useProgressExp = 0;
    window.Meta.save();
  });
  const box = await page.$eval('#btn-upgrade', (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await page.mouse.move(box.x, box.y);
  await page.mouse.down();
  await sleep(900);
  await page.mouse.up();
  await sleep(120);
  const held = await page.evaluate(() => window.Meta.data.unExperience);
  assert.ok(held <= 194, 'long press should repeat after 600ms (unExperience=' + held + ')');
  assert.ok(held >= 170, 'long press must stop after release (unExperience=' + held + ')');
  const stopped = await page.evaluate(() => window.Meta.data.unExperience);
  await sleep(160);
  assert.equal(await page.evaluate(() => window.Meta.data.unExperience), stopped,
    'release must stop the repeat timer');

  /* 3. 重置次数为 0：显示原版提示，1.5s 后恢复「每天回复一点」 */
  await page.click('#btn-st-reset');
  assert.equal(await page.$eval('#st-reset-tip', (el) => el.textContent), '今日重置次数已用完');
  await sleep(1650);
  assert.equal(await page.$eval('#st-reset-tip', (el) => el.textContent), '每天回复一点');

  /* 4. 经验雨：debugTriggerRain 生成 20–29 颗，先出现第一颗，再由 1–3s 计时器逐颗出现 */
  const rainCount = await page.evaluate(() => {
    window.Meta.data.level = 5;
    window.Meta.data.unExperience = 0;
    const rain = window.Meta.debugTriggerRain({ seed: 42 });
    return rain.balls.length;
  });
  assert.ok(rainCount >= 20 && rainCount <= 29, 'debug rain count=' + rainCount);
  await page.click('#btn-st-back');
  await page.click('#btn-strengthen');
  const initial = await page.evaluate(() => ({
    panelHidden: document.querySelector('#award-panel').hidden,
    drops: document.querySelectorAll('#award-stage .award-drop').length,
    spawned: window.__isekai.awardRain.balls.filter((b) => b.spawned).length,
  }));
  assert.equal(initial.panelHidden, false);
  assert.ok(initial.drops >= 1, 'debugTriggerRain spawns the first ball immediately');
  assert.ok(initial.spawned >= 1);
  const grown = await waitFor(() => page.evaluate(() => {
    const n = document.querySelectorAll('#award-stage .award-drop').length;
    return n >= 2 ? n : 0;
  }), 3000);
  assert.ok(grown, 'spawn_award timer should reveal the next ball');
  const all = await waitFor(() => page.evaluate(() => {
    const r = window.__isekai.awardRain;
    return r.balls.every((b) => b.spawned) ? document.querySelectorAll('#award-stage .award-drop').length : 0;
  }), 5000);
  assert.equal(all, rainCount);
  assert.equal(errors.length, 0, errors.join(' | '));

  console.log('RESTORATION STRENGTHEN TEST PASS');
} finally {
  await browser.close();
}
