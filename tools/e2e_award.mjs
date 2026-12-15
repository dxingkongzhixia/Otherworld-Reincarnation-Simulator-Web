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
    const saved = await waitFor(async () => page.evaluate(async () => {
      const save = (await (await fetch('/api/save')).json()).save;
      return save && save.player ? save : null;
    }), 6000);
    check('sqlite 账本经验已同步', saved && saved.player && saved.player.unExperience === expected,
      JSON.stringify(saved && saved.player));
  } else {
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('isekai.meta.v1')));
    check('localStorage 账本经验已同步', saved && saved.unExperience === expected, JSON.stringify(saved));
  }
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
