import { CHROME, E2E_DEPS, TMP_ROOT } from './paths.mjs';
/**
 * 经验雨端到端测试：逐球收集、账本守恒、重复点击幂等。
 * 用法：node tools/e2e_award.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const require = createRequire(path.join(E2E_DEPS, 'package.json'));
const puppeteer = require('puppeteer-core');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.dirname(HERE);
const INDEX = path.join(PROJECT, 'web', 'index.html');
const PORT = 8794;
const BASE = `http://127.0.0.1:${PORT}/`;
// ADR-0057 made v4 the page default; this gate covers the v1 localStorage and
// serve.py SQLite backends, so pin the mode explicitly.
// fast=1 also compresses the original 1–3s spawn_award timer for this test.
const V1 = '?store=v1&fast=1';
const DB = path.join(TMP_ROOT, 'isekai_e2e_award.db');
let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`  ${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ' -> ' + detail}`);
  if (!ok) failures++;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (fn, timeout = 12000) => {
  const t = Date.now();
  while (Date.now() - t < timeout) {
    const v = await fn().catch(() => null);
    if (v) return v;
    await wait(100);
  }
  return null;
};

async function runPage(browser, url, backend) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.setViewport({ width: 480, height: 900 });
  await page.goto(url, { waitUntil: 'load' });
  if (backend === 'local') {
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: 'load' });
  } else {
    await page.evaluate(async () => { await fetch('/api/save', { method: 'DELETE' }); localStorage.clear(); });
    await page.reload({ waitUntil: 'load' });
    await waitFor(() => page.evaluate(() => window.__storageBackend === 'sqlite'));
  }
  await waitFor(() => page.evaluate(() => !!window.Meta));
  const before = await page.evaluate(() => {
    window.Meta.beginAwardRain(1234, { seed: 7, count: 6 });
    return window.Meta.data.unExperience;
  });
  await page.click('#btn-strengthen');
  await page.click('#btn-award-start');
  const expected = await page.evaluate(() => window.__isekai.awardRain.balls.reduce((s, b) => s + b.value, 0));
  /* 经验雨球（ADR-0076）：AwardExpBezierObj 贝塞尔 1.0s + AwardPulse 0.7s 脉动。 */
  const flight1 = await waitFor(() => page.evaluate(() => {
    const el = document.querySelector('#award-stage .award-drop');
    if (!el || !el._fxFlight) return null;
    const stage = document.querySelector('#award-stage');
    const sr = stage.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const orb = el.querySelector('.award-orb');
    const cs = orb ? getComputedStyle(orb) : null;
    return {
      fx: el._fxFlight,
      stage: { w: sr.width, h: sr.height },
      current: { x: r.left + r.width / 2 - sr.left, y: r.top + r.height / 2 - sr.top },
      orb: cs ? { name: cs.animationName, dur: cs.animationDuration } : null,
    };
  }), 4500);
  check(`${backend} 经验雨球带 AwardExpBezierObj 路径`, !!(flight1 && flight1.fx && flight1.fx.start && flight1.fx.curve && flight1.fx.end),
    JSON.stringify(flight1 && flight1.fx));
  if (flight1 && flight1.fx) {
    const f = flight1.fx;
    const sr = flight1.stage;
    check(`${backend} 经验雨球 1.0s 贝塞尔参数`, f.duration === 1.0 &&
      (f.start.x < 0 || f.start.x > sr.w) && f.start.y >= 0 && f.start.y <= sr.h &&
      f.end.x >= 18 && f.end.x <= sr.w - 18 && f.end.y >= 18 && f.end.y <= sr.h - 18 &&
      Math.abs(f.curve.x - sr.w / 2) <= 0.75 * sr.w + 1e-6 &&
      f.curve.y >= sr.h / 2 - 0.125 * sr.h - 1e-6 && f.curve.y <= sr.h / 2 + 1e-6,
      JSON.stringify({ f, stage: sr }));
    check(`${backend} 经验雨球带 AwardPulse 脉动层`, !!(flight1.orb && flight1.orb.name === 'award-pulse' && flight1.orb.dur === '0.7s'),
      JSON.stringify(flight1.orb));
    // 位置应落在二次贝塞尔上（用页面内同一时刻的 elapsed 计算；rAF 最多差一帧）。
    const at = await page.evaluate(() => {
      const el = document.querySelector('#award-stage .award-drop');
      const stage = document.querySelector('#award-stage');
      const sr = stage.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      return {
        current: { x: r.left + r.width / 2 - sr.left, y: r.top + r.height / 2 - sr.top },
        elapsed: Math.max(0, Math.min(1, (performance.now() - el._fxFlight.startedAt) / 1000)),
        fx: el._fxFlight,
      };
    });
    const u = 1 - at.elapsed;
    const exp = {
      x: u * u * at.fx.start.x + 2 * u * at.elapsed * at.fx.curve.x + at.elapsed * at.elapsed * at.fx.end.x,
      y: u * u * at.fx.start.y + 2 * u * at.elapsed * at.fx.curve.y + at.elapsed * at.elapsed * at.fx.end.y,
    };
    const err = Math.hypot(at.current.x - exp.x, at.current.y - exp.y);
    check(`${backend} 经验雨球沿贝塞尔飞行`, err <= 12, JSON.stringify({ current: at.current, exp, err }));
    const pos1 = at.current;
    await wait(300);
    const moved = await page.evaluate(() => {
      const el = document.querySelector('#award-stage .award-drop');
      if (!el || !el.isConnected) return null;
      const stage = document.querySelector('#award-stage');
      const sr = stage.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2 - sr.left, y: r.top + r.height / 2 - sr.top };
    });
    check(`${backend} 经验雨球飞行中发生位移`, !!(moved && Math.hypot(moved.x - pos1.x, moved.y - pos1.y) > 8),
      JSON.stringify({ before: pos1, moved }));
  }
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    const remaining = await page.evaluate(() => window.__isekai.awardRain
      ? window.__isekai.awardRain.balls.filter((b) => !b.collected).length : 0);
    if (!remaining) break;
    const clicked = await page.evaluate(() => {
      const ball = document.querySelector('#award-stage .award-drop');
      if (!ball) return false;
      ball.click();
      return true;
    });
    if (!clicked) { await wait(30); continue; }
    await wait(10);
  }
  // ADR-0101：award_exp_flow 先 wait 1.0s，再分 5 段 step + rem（?fast=1 下页面计时器压缩 100 倍）。
  await waitFor(() => page.evaluate(() => {
    const st = window.Meta.awardFlowState ? window.Meta.awardFlowState() : null;
    return !!(st && !st.flowing);
  }), 8000);
  const result = await page.evaluate(() => ({
    after: window.Meta.data.unExperience,
    state: window.__isekai.awardRain,
    duplicate: window.__isekai.collectAward(1),
  }));
  check(`${backend} 全收集经验守恒`, result.after - before === expected && expected === result.state.total,
    JSON.stringify({ before, after: result.after, expected }));
  check(`${backend} 所有奖励球均已收集`, result.state && result.state.remaining === 0 && result.state.active === false,
    JSON.stringify(result.state));
  check(`${backend} 重复收集不重复入账`, result.duplicate && result.duplicate.ok === false,
    JSON.stringify(result.duplicate));
  if (backend === 'sqlite') {
    // ADR-0101：award_exp_flow 最后一帧 save 才写入完整经验；等待账本追平。
    const saved = await waitFor(async () => page.evaluate(async () => {
      const save = (await (await fetch('/api/save')).json()).save;
      return save && save.player && save.player.unExperience > 0 ? save : null;
    }), 8000);
    check('sqlite 账本经验已同步', saved && saved.player && saved.player.unExperience === expected,
      JSON.stringify(saved && saved.player));
  } else {
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('isekai.meta.v1')));
    check('localStorage 账本经验已同步', saved && saved.unExperience === expected, JSON.stringify(saved));
  }
  /* 升级：play_absorb（4.0s 三通道吸收）+ play_fly（exp_ball 从「灵元」飞到进度条，1.0s/1.2s）。 */
  await page.click('#btn-upgrade');
  await wait(140);
  const upgradeFx = await page.evaluate(() => {
    const FX = window.StrengthenFx;
    const st = FX.debugState();
    const screen = document.querySelector('#screen-strengthen');
    const sr = screen.getBoundingClientRect();
    const layer = document.querySelector('#st-fly-layer');
    const orbs = layer ? [...layer.querySelectorAll('.st-fly-orb')] : [];
    const trails = layer ? [...layer.querySelectorAll('.st-fly-trail')] : [];
    const orb = orbs[0];
    const r = orb ? orb.getBoundingClientRect() : null;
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
    return {
      absorb: !!document.querySelector('#st-absorb'),
      rays: document.querySelectorAll('#st-absorb .st-absorb-ray').length,
      orbs: orbs.length,
      trails: trails.length,
      flights: st.flights.length,
      orbFx: orb && orb._fxFlight ? orb._fxFlight : null,
      orbLocal: r ? { x: r.left + r.width / 2 - sr.left, y: r.top + r.height / 2 - sr.top } : null,
      expectedAt,
      unexp: { x: rr.left + rr.width / 2 - sr.left, y: rr.top + rr.height / 2 - sr.top },
      bar: { x: barRect.left + barRect.width / 2 - sr.left, y: barRect.top + barRect.height / 2 - sr.top },
    };
  });
  check(`${backend} 单点升级触发 play_absorb（3 通道）`, upgradeFx.absorb === true && upgradeFx.rays === 3,
    JSON.stringify({ absorb: upgradeFx.absorb, rays: upgradeFx.rays }));
  check(`${backend} 单点升级触发 play_fly（exp_ball + 3 层拖尾）`, upgradeFx.orbs >= 1 && upgradeFx.trails === upgradeFx.orbs * 3 &&
    upgradeFx.flights === upgradeFx.orbs, JSON.stringify({ orbs: upgradeFx.orbs, trails: upgradeFx.trails, flights: upgradeFx.flights }));
  const orbFx = upgradeFx.orbFx;
  check(`${backend} 飞行起点=灵元行、终点=进度条、1.0s`, !!(orbFx &&
    orbFx.duration === 1.0 &&
    Math.abs(orbFx.start.x - upgradeFx.unexp.x) <= 2 && Math.abs(orbFx.start.y - upgradeFx.unexp.y) <= 2 &&
    Math.abs(orbFx.end.x - upgradeFx.bar.x) <= 2 && Math.abs(orbFx.end.y - upgradeFx.bar.y) <= 2),
    JSON.stringify({ start: orbFx && orbFx.start, unexp: upgradeFx.unexp, end: orbFx && orbFx.end, bar: upgradeFx.bar }));
  let flyErr = null;
  if (orbFx && upgradeFx.orbLocal && upgradeFx.expectedAt) {
    flyErr = Math.hypot(upgradeFx.orbLocal.x - upgradeFx.expectedAt.x, upgradeFx.orbLocal.y - upgradeFx.expectedAt.y);
  }
  check(`${backend} 经验球沿贝塞尔飞行`, flyErr !== null && flyErr <= 12,
    JSON.stringify({ at: upgradeFx.orbLocal, expected: upgradeFx.expectedAt, flyErr }));
  const flyGone = await waitFor(() => page.evaluate(() =>
    document.querySelectorAll('#st-fly-layer .st-fly-orb').length === 0 &&
    document.querySelectorAll('#st-fly-layer .st-fly-trail').length === 0), 3500);
  check(`${backend} 经验球 1.2s 后销毁（含拖尾）`, !!flyGone);
  const absorbGone = await waitFor(() => page.evaluate(() => !document.querySelector('#st-absorb')), 6000);
  check(`${backend} 吸收特效 4.0s 后消失`, !!absorbGone);
  check(`${backend} 无页面脚本错误`, errors.length === 0, errors.join(' | '));
  await page.close();
}

const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--allow-file-access-from-files', '--no-sandbox', '--disable-gpu'] });
try {
  await runPage(browser, 'file:///' + INDEX.replace(/\\/g, '/') + V1, 'local');
  if (fs.existsSync(DB)) fs.unlinkSync(DB);
  const server = spawn('python', [path.join(PROJECT, 'tools', 'serve.py'), '--port', String(PORT), '--no-open', '--db', DB], { cwd: PROJECT, stdio: 'ignore' });
  try {
    const ready = await waitFor(async () => { const r = await fetch(BASE + 'api/health').catch(() => null); return r && r.ok; }, 20000);
    if (!ready) throw new Error('serve.py 未启动');
    await runPage(browser, BASE + V1, 'sqlite');
  } finally { server.kill(); }
} finally { await browser.close(); }
console.log(failures ? `AWARD E2E FAIL (${failures})` : 'AWARD E2E PASS');
process.exit(failures ? 1 : 0);
