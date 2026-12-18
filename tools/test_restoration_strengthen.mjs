import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CHROME, E2E_DEPS } from './paths.mjs';
import { startLocalStore } from './lib/test-local-store.mjs';

/**
 * 灵魂强化 UI 专项（ADR-0073）：ButtonLongPress 600ms + 0.04s 连发、
 * 单次点击只吸收一次、进度条、重置提示，以及经验雨按 1–3s 计时逐颗出现。
 * ADR-0076 追加：absorb_anim 4s 三通道吸收层、play_fly 1.0s/1.2s 经验球飞行
 * （3 层 ExpBallTrail）、start_float 四属性按钮浮动、AwardExpBezierObj +
 * AwardPulse 经验雨球贝塞尔飞行与脉动。
 *
 * 用法：node tools/test_restoration_strengthen.mjs
 */
const require = createRequire(path.join(E2E_DEPS, 'package.json'));
const puppeteer = require('puppeteer-core');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.dirname(HERE);
const localStore = await startLocalStore({ name: 'restoration-strengthen' });
const PAGE = pathToFileURL(path.join(PROJECT, 'web', 'index.html')).href + '?' + localStore.query('fast=1');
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
  await page.waitForFunction(() => window.__storageBackend === 'sqlite' && !!window.Meta, { timeout: 15000 });

  /* 0. start_float：四属性「＋」字形线性浮动（幅度 45/60/30/45 按 32/252 缩到字形上） */
  await page.click('#btn-strengthen');
  const float = await page.evaluate(() => [...document.querySelectorAll('#st-attrs .attr-plus')].map((el) => {
    const cs = getComputedStyle(el);
    return {
      name: cs.animationName,
      dur: cs.animationDuration,
      amp: el.style.getPropertyValue('--st-float-amp'),
    };
  }));
  assert.equal(float.length, 4, 'four attribute float glyphs');
  assert.deepEqual(float.map((f) => f.name), ['st-attr-float', 'st-attr-float', 'st-attr-float', 'st-attr-float']);
  assert.deepEqual(float.map((f) => f.dur), ['2.8s', '3.2s', '2.4s', '2.6s'], 'float cycle = 2×duration (1.4/1.6/1.2/1.3s)');
  assert.deepEqual(float.map((f) => f.amp), ['5.7px', '7.6px', '3.8px', '5.7px'], 'design amplitudes 45/60/30/45');
  await page.click('#btn-st-back');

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

  /* 1b. 单点 → play_absorb（4.0s、3 通道）+ play_fly（1.0s 贝塞尔、3 层拖尾） */
  const fx1 = await page.evaluate(() => {
    const FX = window.StrengthenFx;
    const st = FX.debugState();
    const screen = document.querySelector('#screen-strengthen');
    const sr = screen.getBoundingClientRect();
    const layer = document.querySelector('#st-fly-layer');
    const orbs = layer ? [...layer.querySelectorAll('.st-fly-orb')] : [];
    const trails = layer ? [...layer.querySelectorAll('.st-fly-trail')] : [];
    const orb = orbs[0];
    const r = orb ? orb.getBoundingClientRect() : null;
    const orbLocal = r ? { x: r.left + r.width / 2 - sr.left, y: r.top + r.height / 2 - sr.top } : null;
    const unexp = document.querySelector('#st-unexp');
    const row = unexp.closest('.meta-row') || unexp;
    const rr = row.getBoundingClientRect();
    const barRect = document.querySelector('#st-progress-bar').getBoundingClientRect();
    const f = st.flights[0] || null;
    let expectedAt = null;
    if (f) {
      const t = Math.max(0, Math.min(1, f.elapsed / f.duration));
      const u = 1 - t;
      expectedAt = {
        x: u * u * f.start.x + 2 * u * t * f.curve.x + t * t * f.end.x,
        y: u * u * f.start.y + 2 * u * t * f.curve.y + t * t * f.end.y,
      };
    }
    const a = st.absorb;
    const rays = [...document.querySelectorAll('#st-absorb .st-absorb-ray')].map((el) => {
      const m = /scale\(([-\d.]+)\)/.exec(el.style.transform || '');
      return { opacity: Number(el.style.opacity), scale: m ? Number(m[1]) : NaN };
    });
    const absorbExpected = a ? [0, 1, 2].map((i) => FX.absorbFrame(i, a.elapsed)) : [];
    return {
      absorb: !!document.querySelector('#st-absorb'),
      absorbState: a,
      rays,
      absorbExpected,
      orbs: orbs.length,
      trails: trails.length,
      flights: st.flights.length,
      orbFx: orb && orb._fxFlight ? orb._fxFlight : null,
      orbLocal,
      expectedAt,
      screen: { w: sr.width, h: sr.height },
      rowLocal: { x: rr.left + rr.width / 2 - sr.left, y: rr.top + rr.height / 2 - sr.top },
      barLocal: { x: barRect.left + barRect.width / 2 - sr.left, y: barRect.top + barRect.height / 2 - sr.top },
    };
  });
  assert.equal(fx1.absorb, true, 'single click must start play_absorb');
  assert.equal(fx1.rays.length, 3, 'AbsorbTemplate has 3 channels');
  assert.ok(fx1.absorbState, 'absorb_anim state should be active');
  assert.equal(fx1.absorbState.duration, 4.0, 'absorb_anim duration = 4.0s');
  for (let i = 0; i < 3; i++) {
    assert.ok(Math.abs(fx1.rays[i].opacity - fx1.absorbExpected[i].alpha) <= 0.12,
      `absorb channel ${i} opacity tracks piecewise alpha (${fx1.rays[i].opacity} vs ${fx1.absorbExpected[i].alpha})`);
    assert.ok(Math.abs(fx1.rays[i].scale - fx1.absorbExpected[i].scale) <= 0.35,
      `absorb channel ${i} scale tracks piecewise scale (${fx1.rays[i].scale} vs ${fx1.absorbExpected[i].scale})`);
  }
  assert.ok(fx1.orbs >= 1, 'single click must spawn a flying exp_ball');
  assert.equal(fx1.trails, fx1.orbs * 3, 'each flying exp_ball has 3 ExpBallTrail layers');
  assert.ok(fx1.flights >= 1, 'StrengthenFx should track the flight');
  assert.ok(fx1.orbFx, 'orb should expose its bezier params');
  assert.equal(fx1.orbFx.duration, 1.0, 'ExperienceBezierObj.time = 1.0s');
  assert.ok(Math.abs(fx1.orbFx.start.x - fx1.rowLocal.x) <= 2 && Math.abs(fx1.orbFx.start.y - fx1.rowLocal.y) <= 2,
    `fly starts at 灵元 row center: ${JSON.stringify({ start: fx1.orbFx.start, row: fx1.rowLocal })}`);
  assert.ok(Math.abs(fx1.orbFx.end.x - fx1.barLocal.x) <= 2 && Math.abs(fx1.orbFx.end.y - fx1.barLocal.y) <= 2,
    `fly ends at progress bar center: ${JSON.stringify({ end: fx1.orbFx.end, bar: fx1.barLocal })}`);
  assert.ok(Math.abs(fx1.orbFx.curve.x - fx1.screen.w / 2) <= 0.75 * fx1.screen.w + 1e-6,
    'fly control x within ±0.75*pageWidth');
  assert.ok(fx1.orbFx.curve.y >= fx1.screen.h / 2 - 0.25 * fx1.screen.h - 1e-6 && fx1.orbFx.curve.y <= fx1.screen.h / 2 + 1e-6,
    'fly control y within [center, center+0.25*pageHeight] (Unity y up → CSS up)');
  assert.ok(fx1.orbLocal && fx1.expectedAt, 'flying orb should be in the DOM');
  assert.ok(Math.hypot(fx1.orbLocal.x - fx1.expectedAt.x, fx1.orbLocal.y - fx1.expectedAt.y) <= 10,
    `orb position should follow quadratic bezier at elapsed t: ${JSON.stringify({ at: fx1.orbLocal, expected: fx1.expectedAt })}`);

  // 1.0s 隐藏、1.2s 移除；4.0s 后 absorb 层移除。
  const flyGone = await waitFor(() => page.evaluate(() =>
    document.querySelectorAll('#st-fly-layer .st-fly-orb').length === 0 &&
    document.querySelectorAll('#st-fly-layer .st-fly-trail').length === 0), 3000);
  assert.ok(flyGone, 'fly object should be removed after Destroy(clone, 1.2f)');
  const absorbGone = await waitFor(() => page.evaluate(() => !document.querySelector('#st-absorb')), 5500);
  assert.ok(absorbGone, 'absorb effect should be removed after 4.0s');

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
  await sleep(800);
  /* 长按期间 UpgradeButton.onPress != 0 → 不触发 play_absorb；每次 upgrade_once 都 play_fly */
  const duringHold = await page.evaluate(() => ({
    absorb: !!document.querySelector('#st-absorb'),
    orbs: document.querySelectorAll('#st-fly-layer .st-fly-orb').length,
    trails: document.querySelectorAll('#st-fly-layer .st-fly-trail').length,
    flights: window.StrengthenFx.debugState().flights.length,
  }));
  assert.equal(duringHold.absorb, false, 'long press must not call play_absorb (onPress != 0)');
  assert.ok(duringHold.orbs >= 1, 'long press should spawn fly balls every 0.04s');
  assert.equal(duringHold.trails, duringHold.orbs * 3, 'each long-press fly ball has 3 trails');
  assert.equal(duringHold.flights, duringHold.orbs, 'debug state matches DOM');
  await sleep(100);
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
    window.__awardFlightBefore = null;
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
  /* 4b. AwardExpBezierObj：1.0s 贝塞尔从舞台外飞到落点；AwardImage 以 0.08/0.7s 脉动 */
  const awardFlight = await page.evaluate(() => {
    const el = document.querySelector('#award-stage .award-drop');
    if (!el || !el._fxFlight) return null;
    const orb = el.querySelector('.award-orb');
    const cs = orb ? getComputedStyle(orb) : null;
    const stage = document.querySelector('#award-stage').getBoundingClientRect();
    const f = el._fxFlight;
    return {
      start: f.start, curve: f.curve, end: f.end, duration: f.duration, side: f.side,
      stage: { w: stage.width, h: stage.height },
      pulse: cs ? { name: cs.animationName, dur: cs.animationDuration, scale: cs.animationName } : null,
    };
  });
  assert.ok(awardFlight, 'award ball should register an AwardExpBezierObj flight');
  assert.equal(awardFlight.duration, 1.0, 'AwardExpBezierObj.time = 1.0s');
  assert.ok(awardFlight.pulse, 'award ball should have an AwardImage pulse layer');
  assert.equal(awardFlight.pulse.name, 'award-pulse', 'AwardPulse animation name');
  assert.equal(awardFlight.pulse.dur, '0.7s', 'AwardPulse duration = 0.7s');
  assert.ok(awardFlight.start.x < 0 || awardFlight.start.x > awardFlight.stage.w,
    `award ball starts outside the stage: ${JSON.stringify(awardFlight.start)}`);
  assert.ok(awardFlight.end.x >= 18 && awardFlight.end.x <= awardFlight.stage.w - 18,
    `award landing x inside stage: ${awardFlight.end.x}`);
  assert.ok(awardFlight.end.y >= 18 && awardFlight.end.y <= awardFlight.stage.h - 18,
    `award landing y inside stage: ${awardFlight.end.y}`);
  assert.ok(Math.abs(awardFlight.curve.x - awardFlight.stage.w / 2) <= 0.75 * awardFlight.stage.w + 1e-6,
    'award control x within ±0.75*stageWidth');
  assert.ok(awardFlight.curve.y >= awardFlight.stage.h / 2 - 0.125 * awardFlight.stage.h - 1e-6 &&
    awardFlight.curve.y <= awardFlight.stage.h / 2 + 1e-6, 'award control y within [center, center+0.125H]');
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
  const allHaveFlight = await page.evaluate(() =>
    [...document.querySelectorAll('#award-stage .award-drop')].every((el) => !!(el._fxFlight && el._fxFlight.end && el._fxFlight.curve)));
  assert.equal(allHaveFlight, true, 'every spawned award ball carries a bezier flight');
  const landed = await waitFor(() => page.evaluate(() => {
    const el = document.querySelector('#award-stage .award-drop');
    if (!el || !el._fxFlight || !el._fxFlight.done) return null;
    const stage = document.querySelector('#award-stage').getBoundingClientRect();
    const r = el.getBoundingClientRect();
    return { cx: r.left + r.width / 2 - stage.left, cy: r.top + r.height / 2 - stage.top };
  }), 3000);
  assert.ok(landed, 'award ball should finish its 1.0s flight and stay clickable at the landing point');
  assert.ok(Math.abs(landed.cx - awardFlight.end.x) <= 2 && Math.abs(landed.cy - awardFlight.end.y) <= 2,
    `award ball lands on its end point: ${JSON.stringify({ landed, end: awardFlight.end })}`);
  assert.equal(errors.length, 0, errors.join(' | '));

  console.log('RESTORATION STRENGTHEN TEST PASS');
} finally {
  await browser.close();
}
