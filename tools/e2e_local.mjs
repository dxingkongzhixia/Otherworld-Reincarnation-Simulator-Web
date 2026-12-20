import { CHROME, E2E_DEPS } from './paths.mjs';
/**
 * P5 local entry E2E + ADR-0061 http default: play one full life through a bare
 * `http://127.0.0.1:PORT/` served by `tools/serve.py` (no `?store=` and no
 * `?localBase=`). The page must resolve to `local`, use the same-origin v5 store
 * RPC that serve.py now mounts, and land run/lives/award rain in the v5 SQLite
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
const v5Db = path.join(tmp, 'e2e-local-v5.db');
if (fs.existsSync(v5Db)) fs.unlinkSync(v5Db);

const child = spawn('python', [
  path.join(PROJECT, 'tools', 'serve.py'),
  '--port', String(PORT), '--no-open', '--db', v5Db,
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
  assert.equal(ready, true, 'serve.py did not start with the v5 store RPC mounted');

  browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: 'new',
    args: ['--allow-file-access-from-files', '--no-sandbox', '--disable-gpu'],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    // The removed v1 /api/save|run probes below intentionally return 404.
    if (/Failed to load resource: the server responded with a status of 404/.test(m.text())) return;
    errors.push('console: ' + m.text());
  });

  // Bare URL: no store parameter, no localBase. This is the default path.
  await page.goto(BASE + '?fast=1', { waitUntil: 'load' });
  await page.waitForFunction(() => window.__localStore && window.Store && window.Store.getStatus().status === 'open', { timeout: 30000 });

  const boot = await page.evaluate(() => ({
    mode: window.IsekaiStoreMode.resolve(),
    base: window.__localBase,
    backend: window.Store.backend,
    hasLocal: typeof window.LocalSqliteStore !== 'undefined',
    hasFallback: typeof window.BrowserSqliteStore !== 'undefined',
    screen: document.querySelector('.screen.active') && document.querySelector('.screen.active').id,
  }));
  assert.equal(boot.mode, 'local', 'a bare served page must default to local');
  assert.equal(boot.base, RPC, 'http default local must target the same-origin RPC');
  assert.equal(boot.backend, 'sqlite');
  assert.equal(boot.hasLocal, true);
  assert.equal(boot.hasFallback, false, 'offline browser/fallback adapters must stay removed');
  assert.equal(boot.screen, 'screen-home');

  const active = async () => page.$eval('.screen.active', (el) => el.id).catch(() => 'none');
  await page.click('#btn-enter');
  await page.click(`.world-card[data-world="${world}"]`);
  await sleep(250);
  assert.match(await page.$eval('#talent-status', (el) => el.innerText), /还可选 3 个/);
  assert.ok(await page.$eval('#btn-talent-submit', (el) => el.getBoundingClientRect().bottom <= innerHeight));
  for (let i = 0; i < 3; i++) {
    const card = await page.$('#talent-list .talent-card:not(.selected)');
    if (!card) break;
    await card.click();
    await sleep(30);
  }
  await page.click('#btn-talent-submit');
  await sleep(250);
  assert.ok(await page.$eval('#btn-attrs-ok', (el) => el.getBoundingClientRect().bottom <= innerHeight));
  await page.click('#btn-roll');
  await sleep(100);
  await page.click('#btn-attrs-ok');
  await sleep(300);
  const startBalance = await page.evaluate(() => window.Meta.data.unExperience);
  assert.equal(startBalance, 100, 'entering the first life tops up a zero balance to 100 (PropertyController.enter_life)');

  const playArt = await page.evaluate(() => {
    const log = document.querySelector('#log');
    const mask = log.querySelector('.simplebar-mask');
    const bounds = log.getBoundingClientRect();
    const clip = mask.getBoundingClientRect();
    const art = (id) => getComputedStyle(document.getElementById(id)).backgroundImage;
    return { framed: clip.top > bounds.top && clip.bottom < bounds.bottom, proceed: art('btn-proceed'), exit: art('btn-exit-world') };
  });
  if (world === 'xiuxian' || world === 'magic') assert.ok(playArt.framed, 'scroll mask must sit inside the frame');
  assert.equal(playArt.exit, playArt.proceed, 'save and exit should use the same button art as proceed');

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

  // 正式版 1.0+ 的结算灵元：按本局经历事件数回馈，随 recordLife 原子入账并显示在死亡页。
  await page.waitForFunction(() => {
    const el = document.getElementById('death-reward');
    return el && /已入账/.test(el.textContent || '');
  }, { timeout: 15000 });
  await page.waitForSelector('#death-anim', { hidden: true });
  const settled = await page.evaluate(async () => {
    const snap = await window.__localStore.loadSnapshot();
    const lives = await window.__localStore.listLives();
    const summary = document.getElementById('death-summary').innerText;
    const m = summary.match(/经历事件\s*(\d+)\s*条/);
    return {
      rewardText: (document.getElementById('death-reward').textContent || '').trim(),
      events: Number(m && m[1]) || 0,
      profileUnExperience: snap.profile.unExperience,
      memoryUnExperience: window.Meta.data.unExperience,
      lifeExpGain: lives[0] && lives[0].expGain,
      lifeEventsPlayed: lives[0] && lives[0].eventsPlayed,
      activeRun: snap.activeRun,
    };
  });
  assert.ok(settled.events >= 8, 'test life should have enough events to reach soul level 2');
  assert.equal(settled.rewardText, `获得灵元 +${settled.events}（已入账）`);
  assert.equal(settled.profileUnExperience, startBalance + settled.events,
    'settlement reward is persisted into profile.unExperience together with recordLife');
  assert.equal(settled.memoryUnExperience, startBalance + settled.events);
  assert.equal(settled.lifeExpGain, settled.events, 'life history expGain records the same reward');
  assert.equal(settled.lifeEventsPlayed, settled.events);
  assert.equal(settled.activeRun, null);

  await page.click('#btn-again');
  await page.waitForSelector('#screen-home.active');
  await page.click('#btn-strengthen');
  await page.waitForSelector('#screen-strengthen.active');
  assert.equal(await page.$eval('#st-level', (el) => Number(el.textContent)), 1);

  // The reward must make soul strengthening progress: hold/click absorbs 1 per call at Lv1;
  // reaching Lv2 grants one permanent attribute point and it can be allocated and saved.
  const soul = await page.evaluate(async () => {
    const before = {
      level: window.Meta.data.level,
      unExperience: window.Meta.data.unExperience,
      useProgressExp: window.Meta.data.useProgressExp,
      attribute: window.Meta.data.attribute,
      powerAtt: window.Meta.data.powerAtt,
    };
    let ups = 0;
    for (let i = 0; i < 500 && window.Meta.data.attribute < 1; i++) ups += window.Meta.upgradeOnce();
    const earned = window.Meta.data.attribute;
    const allocated = window.Meta.addPoint('powerAtt');
    await window.Store.flush();
    const snap = await window.__localStore.loadSnapshot();
    return {
      before, ups, earned, allocated,
      after: {
        level: window.Meta.data.level, attribute: window.Meta.data.attribute,
        powerAtt: window.Meta.data.powerAtt, unExperience: window.Meta.data.unExperience,
      },
      saved: {
        level: snap.profile.level, attribute: snap.profile.attribute,
        powerAtt: snap.profile.powerAtt, unExperience: snap.profile.unExperience,
      },
    };
  });
  assert.ok(soul.ups >= 1 && soul.earned === 1, 'settlement reward must allow at least one soul level-up');
  assert.equal(soul.allocated, true);
  assert.equal(soul.after.level, 2);
  assert.equal(soul.after.powerAtt, soul.before.powerAtt + 1);
  assert.equal(soul.after.attribute, 0);
  assert.equal(soul.saved.level, soul.after.level);
  assert.equal(soul.saved.powerAtt, soul.after.powerAtt);
  assert.equal(soul.saved.attribute, 0);
  assert.equal(soul.saved.unExperience, soul.after.unExperience);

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
    const v1SaveRes = await fetch('/api/save');
    const v1RunRes = await fetch('/api/run');
    return {
      backend: window.Store.backend,
      formatVersion: snap.formatVersion,
      activeRun: snap.activeRun,
      lives: lives.length,
      lifeWorld: lives[0] && lives[0].world,
      awardRain: snap.awardRain,
      legacyMeta: localStorage.getItem('isekai.meta.v1'),
      legacyRun: localStorage.getItem('isekai.run.v1'),
      v1SaveStatus: v1SaveRes.status,
      v1RunStatus: v1RunRes.status,
    };
  });
  assert.equal(result.backend, 'sqlite');
  assert.equal(result.formatVersion, 6);
  assert.equal(result.activeRun, null);
  assert.equal(result.lives, 1, 'returning to the gate must not record the same life twice');
  assert.equal(result.lifeWorld, world);
  assert.ok(result.awardRain, 'award rain missing from the v5 database');
  assert.equal(result.awardRain.status, 'pending');
  assert.equal(result.legacyMeta, null, 'v1 legacy meta localStorage must not be written');
  assert.equal(result.legacyRun, null, 'v1 legacy run localStorage must not be written');
  assert.equal(result.v1SaveStatus, 404, 'removed v1 /api/save endpoint must be 404');
  assert.equal(result.v1RunStatus, 404, 'removed v1 /api/run endpoint must be 404');
  await page.click('#btn-st-back');
  await page.waitForSelector('#screen-home.active');
  await page.click('#btn-enter');
  await page.waitForSelector('#screen-world.active');
  assert.equal(errors.length, 0, errors.join(' | '));

  console.log(`events=${clicks} choices=${choices} lives=${result.lives} reward=${settled.events} soulLevel=${soul.after.level} powerAtt=${soul.after.powerAtt}`);
  console.log('LOCAL E2E PASS');
} finally {
  if (browser) await browser.close();
  try { child.kill(); } catch (e) { /* ignore */ }
  await sleep(200);
}
