/**
 * Content-world browser E2E: build a synthetic world pack with an overlay
 * (add/patch/remove), serve the real web/ app with the generated data/worlds.js
 * override, and verify the data-driven world select + play flow without any
 * engine/page code changes for the new world.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { CHROME, E2E_DEPS } from './paths.mjs';
import { startLocalStore } from './lib/test-local-store.mjs';

const require = createRequire(path.join(E2E_DEPS, 'package.json'));
const puppeteer = require('puppeteer-core');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.dirname(HERE);
const TMP = path.join(PROJECT, '_tmp', 'content-world-browser');
const WEB = path.join(PROJECT, 'web');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ttf': 'font/ttf',
  '.wav': 'audio/wav',
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  fs.rmSync(TMP, { recursive: true, force: true });
  const content = path.join(TMP, 'content');
  const outDir = path.join(TMP, 'out');
  fs.mkdirSync(path.join(content, 'events'), { recursive: true });
  for (const name of ['magic.json', 'xiuxian.json', 'city.json']) {
    fs.copyFileSync(path.join(PROJECT, 'content', 'worlds', name), path.join(content, name));
  }
  const overlay = {
    format: 'isekai-events-overlay', version: 1, world: 'demo',
    add: [
      {
        id: '9000001', pid: '9000001', content: '演示世界根事件', weight: '100', years: '0',
        effects: { hp: 5, mana: -1 }, resourceEffects: { energy: 2 },
      },
      {
        id: '9000002', pid: '9000001', content: '演示世界第一年', weight: '100', years: '1', type: '1',
        effects: { str: 2 }, gates: { hp: { min: 20 } }, resourceGates: { energy: { min: 1 } },
      },
    ],
  };
  fs.writeFileSync(path.join(content, 'events', 'demo.events.json'), JSON.stringify(overlay), 'utf8');
  fs.writeFileSync(path.join(content, 'events', 'demo.talents.json'), JSON.stringify([
    { id: 901, name: '演示天赋', content: '内容世界天赋', weight: 1, hiddent: 0, wit: 1, mana: 2 },
  ]), 'utf8');
  fs.writeFileSync(path.join(content, 'demo.json'), JSON.stringify({
    format: 'isekai-world-pack', version: 1, id: 'demo', name: '演示世界',
    order: 40, playable: true, randomSelectable: true, defaultRootId: '9000001',
    events: { overlays: ['events/demo.events.json'] },
    talents: 'events/demo.talents.json',
    attributes: [
      { key: 'hp', label: '生命', initial: 20, min: 0, max: 99 },
      { key: 'mana', label: '魔力', initial: 5, min: 0, max: 20 },
      { key: 'str', label: '武力', initial: 0 },
    ],
    resources: [
      { key: 'energy', label: '能量', initial: 3, min: 0, max: 10 },
    ],
    property: { points: 10, attrs: [{ attr: 'str' }, { attr: 'mana' }] },
    hud: { attrs: ['str', 'hp'], resources: ['energy'] },
    mechanics: { id: 'demo_rules', config: { bonus: 2 }, script: 'mechanics/demo_rules.js', minVersion: 2 },
    theme: { worldCut: 'none', playBg: 'fantasy_bg' },
  }), 'utf8');
  // ADR-0114 E3：机制脚本由加载器按 web/mechanics/<name>.js 白名单插入并验证注册/版本
  const mechScript = `(function () {
  window.IsekaiCore.registerMechanics('demo_rules', {
    version: 2,
    description: 'E3 browser test mechanics',
    config: { bonus: 1 },
    hooks: {
      applyEvent: function (ctx, rec, base) {
        var text = base();
        if (rec.content === '演示世界根事件') {
          ctx.session.addResourceByKey('energy', ctx.config.bonus);
          return text + '，机制 能量+' + ctx.config.bonus;
        }
        return text;
      }
    }
  });
}());
`;

  const build = spawnSync('python', [
    path.join(PROJECT, 'tools', 'build_web_data.py'),
    path.join(PROJECT, 'data'), outDir, '--content-dir', content,
  ], { cwd: PROJECT, encoding: 'utf8' });
  assert.equal(build.status, 0, 'build_web_data failed: ' + (build.stderr || build.stdout));
  const worldsJs = fs.readFileSync(path.join(outDir, 'worlds.js'));
  const talentsJs = fs.readFileSync(path.join(outDir, 'talents.js'));
  let mechScriptRequests = 0;

  const server = await new Promise((resolve) => {
    const s = http.createServer((req, res) => {
      let rel = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
      if (rel === '/api/health') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true, backend: 'local' }));
        return;
      }
      if (rel === '/mechanics/demo_rules.js') {
        mechScriptRequests += 1;
        res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
        res.end(mechScript);
        return;
      }
      if (rel === '/data/worlds.js') {
        res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
        res.end(worldsJs);
        return;
      }
      if (rel === '/data/talents.js') {
        res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
        res.end(talentsJs);
        return;
      }
      if (rel === '/') rel = '/index.html';
      const file = path.normalize(path.join(WEB, rel));
      if (!file.startsWith(WEB) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404); res.end(); return;
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    });
    s.listen(0, '127.0.0.1', () => resolve(s));
  });
  const localStore = await startLocalStore({ name: 'content-world-browser' });
  const url = `http://127.0.0.1:${server.address().port}/index.html?${localStore.query('intro=0&fast=1')}`;
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: 'new',
    args: ['--no-sandbox', '--disable-gpu', '--autoplay-policy=no-user-gesture-required'],
  });
  const errors = [];
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 900, height: 900, deviceScaleFactor: 1 });
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    page.on('response', (r) => { if (r.status() >= 400) console.log('HTTP', r.status(), r.url()); });
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForFunction(() => window.IsekaiContent && window.__WORLDS__, { timeout: 20000 });
    await page.waitForFunction(() => document.querySelector('#btn-enter'), { timeout: 20000 });
    await sleep(150);
    const regInfo = await page.evaluate(() => ({
      order: window.IsekaiContent.list().map((w) => w.id),
      builtin: window.IsekaiContent.isBuiltinLayout(),
      random: window.IsekaiContent.randomCandidates().map((w) => w.id),
      root: window.IsekaiContent.defaultRootId('demo'),
      payload: !!(window.IsekaiContent.payload('demo') && window.IsekaiContent.payload('demo').events),
    }));
    assert.deepEqual(regInfo.order, ['xiuxian', 'magic', 'city', 'demo']);
    assert.equal(regInfo.builtin, false);
    assert.deepEqual(regInfo.random, ['xiuxian', 'magic', 'demo']);
    assert.equal(regInfo.root, 9000001);
    assert.equal(regInfo.payload, true);

    await page.click('#btn-enter');
    await sleep(150);
    const worldUi = await page.evaluate(() => {
      const panel = document.querySelector('#screen-world .world-panel');
      const cards = [...document.querySelectorAll('#screen-world .world-card')].map((el) => ({
        world: el.dataset.world || el.id || '',
        cls: el.className,
        text: (el.textContent || '').replace(/\s+/g, ' ').trim(),
        disabled: !!el.disabled,
      }));
      return { dynamic: !!(panel && panel.classList.contains('world-panel--dynamic')), cards };
    });
    assert.equal(worldUi.dynamic, true, 'extra world must switch to dynamic world panel layout');
    assert.equal(worldUi.cards.length, 5, JSON.stringify(worldUi.cards));
    const demoCard = worldUi.cards.find((c) => c.world === 'demo');
    assert.ok(demoCard, 'demo world card missing');
    assert.ok(/world-card--generic/.test(demoCard.cls));
    assert.ok(demoCard.text.includes('演示世界'));
    assert.ok(demoCard.text.includes('2 条事件'));

    await page.click('.world-card[data-world="demo"]');
    await page.waitForFunction(() => document.querySelector('#screen-talents.active'), { timeout: 10000 });
    await sleep(120);
    const talentInfo = await page.evaluate(() => ({
      cards: document.querySelectorAll('#talent-list .talent-card').length,
      submitDisabled: !!document.querySelector('#btn-talent-submit').disabled,
    }));
    assert.equal(talentInfo.cards, 1);
    assert.equal(talentInfo.submitDisabled, false);
    await page.click('#btn-talent-submit');
    await page.waitForFunction(() => document.querySelector('#screen-attrs.active'), { timeout: 10000 });
    await sleep(100);
    const attrPage = await page.evaluate(() => ({
      points: document.querySelector('#points') ? document.querySelector('#points').textContent.trim() : '',
      rows: [...document.querySelectorAll('#attr-list .attr-row')].map((el) => ({
        key: el.dataset.k,
        label: (el.querySelector('.name') || {}).textContent || '',
        value: (el.querySelector('.val') || {}).textContent || '',
      })),
    }));
    assert.equal(attrPage.points, '10');
    assert.deepEqual(attrPage.rows.map((r) => r.key), ['str', 'mana']);
    assert.deepEqual(attrPage.rows.map((r) => r.label), ['武力', '魔力']);
    assert.deepEqual(attrPage.rows.map((r) => r.value), ['0', '5']);
    assert.equal(await page.$eval('#btn-attrs-ok', (el) => el.disabled), true,
      'unspent attribute points must keep the enter button disabled');
    await page.click('#attr-list .attr-row[data-k="str"] button[data-d="1"]');
    await sleep(80);
    const attrAfterPlus = await page.evaluate(() => ({
      points: document.querySelector('#points') ? document.querySelector('#points').textContent.trim() : '',
      str: (document.querySelector('[data-val="str"]') || {}).textContent || '',
    }));
    assert.equal(attrAfterPlus.points, '9');
    assert.equal(attrAfterPlus.str, '1');
    assert.equal(await page.$eval('#btn-attrs-ok', (el) => el.disabled), true,
      'the enter button must stay disabled while points remain');
    for (let i = 0; i < 9; i++) {
      await page.click('#attr-list .attr-row[data-k="mana"] button[data-d="1"]');
    }
    await sleep(80);
    const attrReady = await page.evaluate(() => ({
      points: document.querySelector('#points') ? document.querySelector('#points').textContent.trim() : '',
      disabled: !!document.querySelector('#btn-attrs-ok').disabled,
    }));
    assert.equal(attrReady.points, '0');
    assert.equal(attrReady.disabled, false);
    await page.click('#btn-attrs-ok');
    await page.waitForFunction(() => document.querySelector('#screen-play.active'), { timeout: 10000 });
    await sleep(250);
    const playInfo = await page.evaluate(() => {
      const play = document.querySelector('#screen-play');
      return {
        world: document.querySelector('#app').dataset.world,
        sessionWorld: window.__isekai.session ? window.__isekai.session.world.name : '',
        rows: document.querySelectorAll('#log .event-row').length,
        logBg: getComputedStyle(play).backgroundImage,
        hudCells: document.querySelectorAll('#screen-play .hud .cell').length,
        hud: [...document.querySelectorAll('#screen-play .hud .cell')].map((el) => el.textContent.replace(/\s+/g, ' ').trim()),
        attrs: JSON.parse(JSON.stringify(window.__isekai.session.attrs)),
        resources: JSON.parse(JSON.stringify(window.__isekai.session.resources)),
        lastDelta: window.__isekai.session.lastDeltaText,
        saveExt: JSON.parse(JSON.stringify(window.__isekai.session.toSaveData())),
        mechanicsId: window.__isekai.session.mechanics ? window.__isekai.session.mechanics.id : '',
        mechanicsVersion: (window.IsekaiCore.getMechanics('demo_rules') || {}).version || 0,
        loaderScripts: !!window.IsekaiMechanicsLoader,
      };
    });
    assert.equal(playInfo.world, 'demo');
    assert.ok(playInfo.sessionWorld.includes('演示世界'), JSON.stringify(playInfo));
    assert.ok(playInfo.rows >= 1, JSON.stringify(playInfo));
    assert.equal(playInfo.hudCells, 3, JSON.stringify(playInfo));
    assert.deepEqual(playInfo.hud, ['武力1', '生命25', '能量7']);
    assert.equal(playInfo.attrs.hp, 25);
    assert.equal(playInfo.attrs.mana, 13);
    assert.equal(playInfo.attrs.str, 1);
    assert.equal(playInfo.resources.energy, 7);
    assert.equal(playInfo.mechanicsId, 'demo_rules');
    assert.equal(playInfo.mechanicsVersion, 2);
    assert.equal(playInfo.loaderScripts, true);
    assert.equal(mechScriptRequests, 1, 'mechanics script should be loaded once through the whitelist loader');
    assert.ok(playInfo.lastDelta.includes('生命+5') && playInfo.lastDelta.includes('魔力-1') &&
      playInfo.lastDelta.includes('资源 能量+2') && playInfo.lastDelta.includes('机制 能量+2'), playInfo.lastDelta);
    assert.equal(playInfo.saveExt.attrs.hp, 25);
    assert.equal(playInfo.saveExt.resources.energy, 7);
    assert.ok(playInfo.logBg.includes('fantasy_bg.png') || playInfo.logBg.includes('world-play-bg') || playInfo.logBg.includes('/assets/'),
      'generic play background fallback missing: ' + playInfo.logBg);

    await page.click('#btn-proceed');
    await sleep(200);
    const afterProceed = await page.evaluate(() => ({
      rows: document.querySelectorAll('#log .event-row').length,
      active: document.querySelector('.screen.active') ? document.querySelector('.screen.active').id : '',
      cur: window.__isekai.session && window.__isekai.session.current ? window.__isekai.session.current.id : '',
      str: window.__isekai.session ? window.__isekai.session.attrs.str : null,
    }));
    assert.ok(afterProceed.rows >= 2 || afterProceed.active === 'screen-death', JSON.stringify(afterProceed));
    assert.equal(afterProceed.cur, '9000002');
    assert.equal(afterProceed.str, 3);
    assert.deepEqual(errors, [], 'page errors: ' + errors.join(' | '));
    console.log(JSON.stringify({ worldUi: { cards: worldUi.cards.length, dynamic: worldUi.dynamic }, playInfo, afterProceed }, null, 2));
    console.log('CONTENT WORLD BROWSER TEST PASS');
  } finally {
    await browser.close();
    server.close();
    if (localStore.stop) localStore.stop();
  }
}

main().catch((err) => {
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
});
