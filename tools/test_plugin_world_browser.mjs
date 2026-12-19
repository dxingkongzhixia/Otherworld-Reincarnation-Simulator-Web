#!/usr/bin/env node
/**
 * ADR-0125 M3 browser E2E (real Chrome + real local Store + sandboxed iframes):
 *   1. standard example: import → enable → plugin card → host standard UI play →
 *      every step checkpointed → reload → resume → finish → life record + cleared run.
 *   2. custom example: self-drawn sandbox iframe stage → run.update/checkpoint →
 *      reload/resume same snapshot → home keeps run → give-up needs host confirm →
 *      run.finish records life; host notify/storage work; undeclared permissions denied;
 *      cross-origin parent DOM/localStorage access is blocked by the browser.
 *   3. disable → resume shows 已禁用 + opens panel; re-enable restores; uninstall →
 *      未安装; the activeRun is never auto-deleted; reinstall + enable restores again.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { CHROME, E2E_DEPS } from './paths.mjs';
import { startLocalStore } from './lib/test-local-store.mjs';
import { makePluginZipFromDir } from './lib/plugin-fixture.mjs';

const require = createRequire(path.join(E2E_DEPS, 'package.json'));
const puppeteer = require('puppeteer-core');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.dirname(HERE);
const TMP = path.join(PROJECT, '_tmp', 'plugin-world-browser');
const WEB = path.join(PROJECT, 'web');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.webm': 'audio/webm', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav',
  '.svg': 'image/svg+xml', '.ttf': 'font/ttf', '.woff': 'font/woff', '.woff2': 'font/woff2',
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  fs.rmSync(TMP, { recursive: true, force: true });
  fs.mkdirSync(TMP, { recursive: true });
  const clockDir = path.join(PROJECT, 'examples', 'plugins', 'clockwork-standard');
  const lanternDir = path.join(PROJECT, 'examples', 'plugins', 'lantern-inn-custom');
  const clockZip = makePluginZipFromDir(clockDir);
  const lanternZip = makePluginZipFromDir(lanternDir);
  const clockPath = path.join(TMP, 'clockwork-standard.isekai-plugin');
  const lanternPath = path.join(TMP, 'lantern-inn-custom.isekai-plugin');
  fs.writeFileSync(clockPath, clockZip);
  fs.writeFileSync(lanternPath, lanternZip);

  const server = await new Promise((resolve) => {
    const s = http.createServer((req, res) => {
      let rel = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
      if (rel === '/api/health') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true, backend: 'local' }));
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
  const localStore = await startLocalStore({ name: 'plugin-world-browser' });
  const url = `http://127.0.0.1:${server.address().port}/index.html?${localStore.query('intro=0&fast=1')}`;
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: 'new',
    args: ['--no-sandbox', '--disable-gpu', '--autoplay-policy=no-user-gesture-required'],
  });
  const errors = [];
  const warnings = [];
  const page = await browser.newPage();
  await page.setViewport({ width: 1200, height: 900, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => errors.push('pageerror: ' + String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push('console: ' + m.text());
    if (m.type() === 'warning' || m.type() === 'warn') warnings.push(m.text());
  });

  async function waitUntil(fn, label, timeoutMs = 20000, intervalMs = 80) {
    const deadline = Date.now() + timeoutMs;
    let last;
    for (;;) {
      try { last = await fn(); if (last) return last; } catch (e) { last = e; }
      if (Date.now() > deadline) throw new Error('waitUntil timeout: ' + label + (last ? ' (' + (last.message || last) + ')' : ''));
      await sleep(intervalMs);
    }
  }
  async function waitExtensions() {
    await page.waitForFunction(() => window.__isekaiExtensions && window.__isekaiExtensions.initialized &&
      window.IsekaiWorldDirectory && typeof window.IsekaiWorldDirectory.list === 'function', { timeout: 25000 });
  }
  async function openPanel() {
    const hidden = await page.$eval('#isekai-extension-panel', (el) => el.hidden);
    if (hidden) await page.click('#isekai-extension-toggle');
    await page.waitForFunction(() => !document.querySelector('#isekai-extension-panel').hidden, { timeout: 5000 });
  }
  async function closePanelIfOpen() {
    const hidden = await page.$eval('#isekai-extension-panel', (el) => el.hidden);
    if (!hidden) await page.click('#isekai-extension-close');
  }
  async function waitConfirm() {
    await page.waitForFunction(() => {
      const el = document.querySelector('#isekai-extension-confirm');
      return el && !el.hidden && document.querySelector('#isekai-extension-confirm-accept');
    }, { timeout: 15000 });
  }
  async function importAndEnable(file, pluginId) {
    await openPanel();
    const input = await page.$('#isekai-extension-file');
    assert.ok(input, 'file input missing');
    await input.uploadFile(file);
    await waitConfirm();
    const confirmText = await page.$eval('#isekai-extension-confirm', (el) => el.textContent);
    assert.match(confirmText, /允许安装此扩展/);
    assert.match(confirmText, /沙箱页面/);
    await page.click('#isekai-extension-confirm-accept');
    await page.waitForFunction((pid) => {
      const c = document.querySelector(`.isekai-plugin-card[data-plugin-id="${pid}"]`);
      return c && /未启用/.test(c.textContent);
    }, { timeout: 15000 }, pluginId);
    await page.click(`.isekai-plugin-card[data-plugin-id="${pluginId}"] [data-action="enable"]`);
    await page.waitForFunction((pid) => {
      const c = document.querySelector(`.isekai-plugin-card[data-plugin-id="${pid}"]`);
      return c && /已启用/.test(c.textContent);
    }, { timeout: 15000 }, pluginId);
    await closePanelIfOpen();
  }
  async function getActiveRun() {
    return page.evaluate(() => window.Store && window.Store.snapshot ? window.Store.snapshot.activeRun : undefined);
  }
  async function waitActiveRun(pred, label) {
    return waitUntil(async () => {
      const run = await getActiveRun();
      return run && pred(run) ? run : false;
    }, label || 'activeRun predicate');
  }
  async function getLives() {
    return page.evaluate(async () => {
      const list = await window.Store.listLives();
      const out = [];
      for (const item of list) {
        const life = await window.Store.adapter.loadLife(item.id);
        out.push(life || item);
      }
      return out;
    });
  }
  async function enterWorldScreen() {
    await page.waitForFunction(() => document.querySelector('#screen-home.active') && !document.querySelector('#btn-enter').disabled, { timeout: 10000 });
    await page.click('#btn-enter');
    await page.waitForFunction(() => document.querySelector('#screen-world.active'), { timeout: 10000 });
  }
  async function getStageFrame() {
    await page.waitForSelector('#plugin-stage-frame iframe', { timeout: 15000 });
    const handle = await page.$('#plugin-stage-frame iframe');
    const frame = await handle.contentFrame();
    assert.ok(frame, 'stage iframe contentFrame missing');
    return frame;
  }
  async function frameReady(frame, selector) {
    await waitUntil(async () => !!(await frame.$(selector)), 'frame DOM ' + selector);
  }
  async function frameText(frame, selector) {
    return frame.$eval(selector, (el) => el.textContent.replace(/\s+/g, ' ').trim());
  }
  async function waitFrameText(frame, selector, regex, label) {
    return waitUntil(async () => {
      const text = await frameText(frame, selector);
      return regex.test(text) ? text : false;
    }, label || ('frame text ' + selector + ' ' + regex));
  }

  try {
    await page.goto(url, { waitUntil: 'load' });
    await waitExtensions();
    const clockId = await page.evaluate(() => window.IsekaiExtensionContract.pluginWorldId('example.clockwork', 'clockwork'));
    const lanternId = await page.evaluate(() => window.IsekaiExtensionContract.pluginWorldId('example.lantern', 'lantern'));
    assert.match(clockId, /^px-[0-9a-f]{8}-clockwork$/);
    assert.match(lanternId, /^px-[0-9a-f]{8}-lantern$/);
    assert.equal(await page.evaluate(() => window.IsekaiWorldDirectory.isBuiltinLayout()), true);

    /* ================= 1. standard example ================= */
    await importAndEnable(clockPath, 'example.clockwork');
    await page.waitForFunction(() => window.IsekaiWorldDirectory.pluginEntries().length === 1, { timeout: 10000 });
    await enterWorldScreen();
    await page.waitForSelector(`#screen-world .world-card[data-kind="plugin"][data-world="${clockId}"]`, { timeout: 10000 });
    const clockCard = await page.$eval(`#screen-world .world-card[data-world="${clockId}"]`, (el) => ({
      disabled: !!el.disabled, title: el.title || '', text: el.textContent.replace(/\s+/g, ' ').trim(), badge: (el.querySelector('.world-card-badge') || {}).textContent || '',
    }));
    assert.equal(clockCard.disabled, false);
    assert.equal(clockCard.badge, '插件');
    assert.match(clockCard.text, /钟楼纪事/);
    assert.doesNotMatch(clockCard.title, /M3/);
    const cands = await page.evaluate(() => window.IsekaiWorldDirectory.randomCandidates().map((e) => e.id));
    assert.ok(cands.includes(clockId), 'randomCandidates includes enabled runtime plugin world');
    await page.click(`#screen-world .world-card[data-world="${clockId}"]`);
    await page.waitForFunction((id) => window.__isekai.runtimeKind === 'sandbox' && window.__isekai.view && window.__isekai.view.world.id === id && document.querySelector('#screen-play.active'), { timeout: 20000 }, clockId);
    const hiddenFrame = await page.$eval('#isekai-plugin-runtime-sandbox iframe', (el) => ({ sandbox: el.getAttribute('sandbox'), outsideStage: !document.querySelector('#plugin-stage-frame iframe') }));
    assert.equal(hiddenFrame.sandbox, 'allow-scripts');
    assert.equal(hiddenFrame.outsideStage, true, 'uiMode host keeps the runtime iframe hidden, not in the custom stage');
    assert.equal(await page.evaluate(() => document.querySelector('#screen-plugin-world.active') === null), true);
    const startView = await page.evaluate(() => window.__isekai.view);
    assert.equal(startView.year, 16);
    assert.equal(startView.log.length, 1);
    assert.match(startView.log[0].content, /灵魂等级 0/);
    const screenStart = await page.evaluate(() => ({
      hud: (document.querySelector('#hud') || {}).textContent.replace(/\s+/g, ' ').trim(),
      log: (document.querySelector('#log') || {}).textContent.replace(/\s+/g, ' ').trim(),
      proceedDisabled: document.querySelector('#btn-proceed').disabled,
    }));
    assert.match(screenStart.hud, /洞见/);
    assert.match(screenStart.hud, /金币/);
    assert.match(screenStart.log, /钟楼下醒来/);
    assert.equal(screenStart.proceedDisabled, false);
    let run = await waitActiveRun((r) => r.kind === 'plugin' && r.world === clockId && r.pluginRun && r.pluginRun.snapshot && r.pluginRun.snapshot.stage === 0, 'initial plugin checkpoint');
    assert.deepEqual(Object.keys(run).sort(), ['extras', 'kind', 'pluginRun', 'rootId', 'save', 'seed', 'world']);
    assert.equal(run.rootId, 0);
    assert.deepEqual(run.save, {});
    assert.deepEqual(Object.keys(run.extras).sort(), ['consumed', 'eventsPlayed', 'history', 'talentIds']);
    assert.equal(run.pluginRun.pluginId, 'example.clockwork');
    assert.equal(run.pluginRun.pluginVersion, '1.0.0');
    assert.equal(run.pluginRun.apiVersion, 2);
    assert.equal(run.pluginRun.runtimeVersion, 'clockwork-1.0.0');
    assert.equal(run.pluginRun.snapshotVersion, 1);
    assert.equal(run.pluginRun.summary.year, 16);
    assert.equal(run.pluginRun.summary.eventsPlayed, 1);
    assert.equal(run.pluginRun.snapshot.stage, 0);
    console.log('PASS standard: plugin world card launches sandbox runtime (hidden iframe, sandbox=allow-scripts) into host standard UI + initial checkpoint');

    await page.click('#btn-proceed');
    await waitUntil(async () => page.evaluate(() => window.__isekai.view && window.__isekai.view.year === 17 && window.__isekai.view.controls.choices.length === 2), 'standard proceed to choice');
    run = await waitActiveRun((r) => r.pluginRun && r.pluginRun.snapshot && r.pluginRun.snapshot.stage === 1, 'checkpoint after proceed');
    assert.equal(run.pluginRun.summary.year, 17);
    // choose "接过钥匙" via the real rendered host choice button
    await page.waitForSelector('#choices button', { timeout: 10000 });
    const choiceButtons = await page.$$('#choices button');
    assert.equal(choiceButtons.length, 2);
    assert.match(await page.evaluate(() => document.querySelector('#choices').textContent), /接过钥匙/);
    await choiceButtons[0].click();
    await waitUntil(async () => page.evaluate(() => window.__isekai.view && window.__isekai.view.resources[0].value === 1 && window.__isekai.view.eventsPlayed === 3), 'standard choose outcome');
    run = await waitActiveRun((r) => r.pluginRun && r.pluginRun.snapshot && r.pluginRun.snapshot.stage === 2, 'checkpoint after choose');
    assert.equal(run.pluginRun.snapshot.coins, 1);
    assert.equal(run.pluginRun.snapshot.courage, 1);
    console.log('PASS standard: proceed + in-row choice drive host UI and commit the pluginRun checkpoint after every step');

    // ---- reload and resume from the saved snapshot ----
    await page.reload({ waitUntil: 'load' });
    await waitExtensions();
    await page.waitForFunction((id) => {
      const d = window.IsekaiWorldDirectory;
      return d && d.pluginEntries().some((e) => e.id === id);
    }, { timeout: 15000 }, clockId);
    await page.waitForFunction(() => {
      const b = document.querySelector('#btn-resume');
      return b && !b.hidden && /钟楼纪事/.test(b.textContent);
    }, { timeout: 10000 });
    const clockResume = await page.$eval('#btn-resume', (b) => ({ hidden: b.hidden, disabled: b.disabled, unavailable: b.dataset.unavailable || '', text: b.textContent.replace(/\s+/g, ' ').trim() }));
    assert.equal(clockResume.hidden, false);
    assert.equal(clockResume.disabled, false);
    assert.equal(clockResume.unavailable, '');
    assert.match(clockResume.text, /继续上一世/);
    assert.match(clockResume.text, /钟楼纪事扩展/);
    assert.match(clockResume.text, /17 岁/);
    await page.click('#btn-resume');
    await page.waitForFunction((id) => window.__isekai.runtimeKind === 'sandbox' && window.__isekai.view && window.__isekai.view.world.id === id && window.__isekai.view.year === 17, { timeout: 20000 }, clockId);
    let resumed = await page.evaluate(() => ({ view: window.__isekai.view }));
    assert.equal(resumed.view.resources[0].value, 1, 'resumed runtime is on the same snapshot');
    assert.equal(resumed.view.eventsPlayed, 3);
    // continue from restored state: proceed -> choice year 18 -> choose wind -> proceed -> ended
    await page.click('#btn-proceed');
    await waitUntil(async () => page.evaluate(() => window.__isekai.view && window.__isekai.view.year === 18 && window.__isekai.view.controls.choices.length === 2), 'resume proceed');
    await page.waitForSelector('#choices button', { timeout: 10000 });
    await (await page.$$('#choices button'))[0].click();
    await waitUntil(async () => page.evaluate(() => window.__isekai.view && window.__isekai.view.attrs[0].value === 2 && window.__isekai.view.eventsPlayed === 5), 'resume choose');
    await waitActiveRun((r) => r.pluginRun && r.pluginRun.snapshot && r.pluginRun.snapshot.stage === 4, 'checkpoint stage 4');
    await page.click('#btn-proceed');
    await page.waitForSelector('#screen-death.active', { timeout: 15000 });
    await waitUntil(async () => page.evaluate(async () => {
      const run = window.Store && window.Store.snapshot ? window.Store.snapshot.activeRun : undefined;
      if (run) return false;
      const lives = await window.Store.listLives();
      return lives.length >= 1;
    }), 'standard finish recordLife + clear activeRun');
    const deathText = await page.$eval('#death-summary', (el) => el.textContent.replace(/\s+/g, ' ').trim());
    assert.match(deathText, /享年 19 岁/);
    assert.match(deathText, /钟声远去/);
    let lives = await getLives();
    assert.equal(lives.length, 1);
    assert.equal(lives[0].world, clockId);
    assert.equal(lives[0].years, 19);
    assert.equal(lives[0].eventsPlayed, 6);
    assert.equal(lives[0].reason, '钟声远去');
    assert.equal(lives[0].attrs.wit, 2);
    assert.equal(lives[0].attrs.courage, 1);
    assert.equal(lives[0].events.length, 6);
    assert.equal(await getActiveRun(), null);
    await page.waitForFunction(() => !document.querySelector('#death-anim'), { timeout: 8000 });
    await page.click('#btn-again');
    await page.waitForFunction(() => document.querySelector('#screen-home.active'), { timeout: 10000 });
    assert.equal(await page.evaluate(() => document.querySelector('#btn-resume').hidden), true);
    console.log('PASS standard: refresh → home resume → same snapshot → continue → finish → death screen + life record + activeRun cleared');

    /* ================= 2. custom example ================= */
    await importAndEnable(lanternPath, 'example.lantern');
    await page.waitForFunction(() => window.IsekaiWorldDirectory.pluginEntries().length === 2, { timeout: 10000 });
    // ---- M5 UI slot: home.panel renders the package's ui/*.html widget ----
    await page.waitForFunction(() => document.querySelector('#screen-home.active'), { timeout: 10000 });
    const homeSlot = await waitUntil(async () => {
      const handle = await page.$('#screen-home.active [data-isekai-slot="home.panel"] iframe[data-plugin-id="example.lantern"]');
      if (!handle) return false;
      const candidate = await handle.contentFrame();
      if (!candidate) return false;
      try {
        const text = await candidate.$eval('#inn-note', (el) => el.textContent);
        return /客栈还没有记账/.test(text) ? candidate : false;
      } catch (e) { return false; }
    }, 'home slot rendered package HTML');
    await page.evaluate(() => {
      const anchor = document.querySelector('#screen-home.active [data-isekai-slot="home.panel"]');
      if (anchor && anchor.scrollIntoView) anchor.scrollIntoView({ block: 'center' });
    });
    const slotBox = await page.evaluate(() => {
      const anchor = document.querySelector('#screen-home.active [data-isekai-slot="home.panel"]');
      const iframe = anchor.querySelector('iframe[data-plugin-id="example.lantern"]');
      const a = anchor.getBoundingClientRect(), f = iframe.getBoundingClientRect();
      const toggle = document.querySelector('#isekai-extension-toggle');
      return {
        sandbox: iframe.getAttribute('sandbox'),
        top: f.top, bottom: f.bottom, left: f.left, right: f.right,
        aw: a.width, ah: a.height, fw: f.width, fh: f.height,
        vw: window.innerWidth, vh: window.innerHeight,
        insideAnchor: f.left >= a.left - 1 && f.right <= a.right + 1 && f.top >= a.top - 1 && f.bottom <= a.bottom + 1,
        toggleZ: toggle ? Number(getComputedStyle(toggle).zIndex) || 0 : 0,
      };
    });
    assert.equal(slotBox.sandbox, 'allow-scripts', 'slot iframe uses the same opaque-origin sandbox');
    assert.equal(slotBox.insideAnchor, true, 'slot iframe is constrained to its host anchor');
    assert.ok(slotBox.fw > 200 && slotBox.fh >= 120, 'slot iframe has visible host-owned geometry');
    assert.ok(slotBox.top >= 0 && slotBox.bottom <= slotBox.vh + 1, 'scrolled home.panel widget stays within the viewport');
    assert.ok(slotBox.toggleZ > 5, 'extension chrome sits above slot widget layers');
    // The slot runtime is a real opaque-origin iframe; parent DOM/localStorage/Store stay unreachable.
    const slotIso = await homeSlot.evaluate(() => {
      const probe = (fn) => { try { return 'value:' + String(fn()); } catch (e) { return 'blocked:' + e.name; } };
      return {
        origin: String(window.origin),
        parentDocument: probe(() => window.parent.document.body.innerHTML),
        parentStore: probe(() => window.parent.Store),
        parentLocalStorage: probe(() => window.parent.localStorage),
        ownLocalStorage: probe(() => { window.localStorage.setItem('slotProbe', '1'); return 'OPEN'; }),
      };
    });
    assert.equal(slotIso.origin, 'null');
    assert.match(slotIso.parentDocument, /blocked|undefined/);
    assert.match(slotIso.parentStore, /blocked|undefined/);
    assert.match(slotIso.parentLocalStorage, /blocked|undefined/);
    assert.notEqual(slotIso.ownLocalStorage, 'value:OPEN');
    await page.click('#isekai-extension-toggle');
    await page.waitForFunction(() => !document.querySelector('#isekai-extension-panel').hidden, { timeout: 5000 });
    const panelOverSlot = await page.evaluate(() => {
      const panel = document.querySelector('#isekai-extension-panel');
      const r = panel.getBoundingClientRect();
      const hit = document.elementFromPoint(Math.min(innerWidth - 2, r.left + 20), Math.min(innerHeight - 2, r.top + 20));
      return { panelZ: Number(getComputedStyle(panel).zIndex) || 0, hitInsidePanel: !!(hit && panel.contains(hit)) };
    });
    assert.ok(panelOverSlot.panelZ > 5 && panelOverSlot.hitInsidePanel, 'host extension panel covers the slot, never the reverse');
    await closePanelIfOpen();
    console.log('PASS M5 slot: home.panel widget renders sandboxed package HTML inside the host anchor; opaque origin + host chrome isolation');
    await enterWorldScreen();
    await page.waitForSelector(`#screen-world .world-card[data-world="${lanternId}"]`, { timeout: 10000 });
    await page.click(`#screen-world .world-card[data-world="${lanternId}"]`);
    await page.waitForFunction((id) => document.querySelector('#screen-plugin-world.active') && window.__isekai.runtimeKind === 'sandbox' && window.__isekai.view && window.__isekai.view.world.id === id && window.__isekai.view.uiMode === 'custom', { timeout: 20000 }, lanternId);
    const stageInfo = await page.evaluate(() => {
      const iframe = document.querySelector('#plugin-stage-frame iframe');
      return {
        sandbox: iframe ? iframe.getAttribute('sandbox') : null,
        hidden: !!document.querySelector('#isekai-plugin-runtime-sandbox iframe'),
        title: (document.querySelector('#plugin-stage-title') || {}).textContent || '',
        badge: (document.querySelector('.plugin-stage-badge') || {}).textContent || '',
        hostHome: !!document.querySelector('#btn-plugin-home'),
        hostGiveUp: !!document.querySelector('#btn-plugin-giveup'),
      };
    });
    assert.equal(stageInfo.sandbox, 'allow-scripts');
    assert.equal(stageInfo.hidden, false, 'custom stage iframe is visible in #plugin-stage-frame, not hidden');
    assert.equal(stageInfo.badge, '插件');
    assert.match(stageInfo.title, /纸灯客栈/);
    assert.equal(stageInfo.hostHome, true);
    assert.equal(stageInfo.hostGiveUp, true);
    let frame = await getStageFrame();
    await frameReady(frame, '#inn-stats');
    assert.match(await frameText(frame, '#inn-stats'), /第 1 天 · 金币 8 · 纸灯 1/);
    // real browser isolation: opaque-origin sandbox cannot read host DOM/localStorage/Store/IsekaiCore
    const iso = await frame.evaluate(() => {
      const r = { origin: String(window.origin) };
      const probe = (fn) => { try { return 'value:' + String(fn()); } catch (e) { return 'blocked:' + e.name; } };
      r.parentDocument = probe(() => window.parent.document.body.innerHTML);
      r.parentStore = probe(() => window.parent.Store);
      r.parentCore = probe(() => window.parent.IsekaiCore);
      r.parentLocalStorage = probe(() => window.parent.localStorage);
      r.ownLocalStorage = probe(() => { window.localStorage.setItem('probe', '1'); return 'OPEN'; });
      r.ownCookie = probe(() => document.cookie);
      r.ownIndexedDB = probe(() => window.indexedDB);
      return r;
    });
    assert.equal(iso.origin, 'null');
    for (const key of ['parentDocument', 'parentStore', 'parentCore', 'parentLocalStorage']) {
      assert.match(iso[key], /blocked|undefined/, key + ' must not be reachable from the sandbox');
    }
    assert.notEqual(iso.ownLocalStorage, 'value:OPEN');
    assert.doesNotMatch(iso.ownCookie, /isekai|session|token/i);
    console.log('PASS custom: #screen-plugin-world shows the sandboxed self-drawn iframe; opaque origin blocks parent DOM/Store/localStorage/IndexedDB');

    // work: run.update + run.checkpoint (host-acked) + host storage/notify
    await frame.click('#act-work');
    await waitFrameText(frame, '#inn-stats', /第 2 天 · 金币 11 · 纸灯 1/, 'custom work result');
    run = await waitActiveRun((r) => r.kind === 'plugin' && r.world === lanternId && r.pluginRun && r.pluginRun.snapshot && r.pluginRun.snapshot.day === 2, 'custom checkpoint');
    assert.equal(run.pluginRun.snapshot.coins, 11);
    assert.equal(run.pluginRun.runtimeVersion, 'lantern-1.0.0');
    assert.equal(run.pluginRun.summary.year, 2);
    assert.equal(run.pluginRun.summary.reason, '经营中');
    await waitUntil(async () => page.evaluate(() => {
      const n = document.querySelector('#isekai-plugin-notify-region');
      return n && !n.hidden && /纸灯客栈：第 2 天，金币 11/.test(n.textContent);
    }), 'host notify region');
    const storedBest = await page.evaluate(async () => {
      const lib = window.__isekaiExtensions.library;
      return lib.storageGet('example.lantern', 'bestDay');
    });
    assert.deepEqual(storedBest, { day: 2, coins: 11 });
    await waitFrameText(frame, '#inn-status', /已保存（宿主已确认落盘）/, 'custom checkpoint ack UI');
    // undeclared host capabilities are denied
    await frame.click('#probe-net');
    await waitFrameText(frame, '#inn-perm-result', /PLUGIN_PERMISSION_DENIED/, 'network denied');
    await frame.click('#probe-meta');
    await waitFrameText(frame, '#inn-perm-result', /PLUGIN_PERMISSION_DENIED/, 'meta denied');
    console.log('PASS custom: run.update/checkpoint/ack + host storage/notify work; undeclared network/read:session requests are denied');

    // ---- refresh → home resume → restore exact day-2 snapshot ----
    await page.reload({ waitUntil: 'load' });
    await waitExtensions();
    await page.waitForFunction((id) => window.IsekaiWorldDirectory.pluginEntries().some((e) => e.id === id), { timeout: 15000 }, lanternId);
    await page.waitForFunction(() => {
      const b = document.querySelector('#btn-resume');
      return b && !b.hidden && /纸灯客栈/.test(b.textContent) && !b.disabled;
    }, { timeout: 10000 });
    const customResume = await page.$eval('#btn-resume', (b) => ({ unavailable: b.dataset.unavailable || '', text: b.textContent.replace(/\s+/g, ' ').trim() }));
    assert.equal(customResume.unavailable, '');
    assert.match(customResume.text, /继续上一世/);
    assert.match(customResume.text, /纸灯客栈扩展/);
    assert.match(customResume.text, /2 岁/);
    await page.click('#btn-resume');
    await page.waitForFunction((id) => document.querySelector('#screen-plugin-world.active') && window.__isekai.view && window.__isekai.view.world.id === id, { timeout: 20000 }, lanternId);
    frame = await getStageFrame();
    await frameReady(frame, '#inn-stats');
    await waitFrameText(frame, '#inn-stats', /第 2 天 · 金币 11 · 纸灯 1/, 'restored custom DOM');
    await waitFrameText(frame, '#inn-status', /已从未完成的存档恢复/, 'restored custom status');
    run = await getActiveRun();
    assert.equal(run.pluginRun.snapshot.day, 2);
    await frame.click('#act-rest');
    await waitFrameText(frame, '#inn-stats', /第 3 天 · 金币 10 · 纸灯 2/, 'custom rest');
    run = await waitActiveRun((r) => r.pluginRun && r.pluginRun.snapshot && r.pluginRun.snapshot.day === 3, 'custom day 3 checkpoint');
    assert.equal(run.pluginRun.snapshot.coins, 10);
    assert.equal(run.pluginRun.snapshot.lamps, 2);
    console.log('PASS custom: refresh → home resume → #screen-plugin-world restores day-2 state → continue to day 3 checkpoint');

    // ---- run.exit("home") keeps the run; give-up needs the host confirm ----
    await frame.click('#act-home');
    await page.waitForFunction(() => document.querySelector('#screen-home.active'), { timeout: 15000 });
    assert.equal((await getActiveRun()).pluginRun.snapshot.day, 3, 'home exit keeps the activeRun');
    await page.waitForFunction(() => {
      const b = document.querySelector('#btn-resume');
      return b && !b.hidden && /继续上一世/.test(b.textContent);
    }, { timeout: 10000 });
    await page.click('#btn-resume');
    await page.waitForFunction((id) => document.querySelector('#screen-plugin-world.active') && window.__isekai.view && window.__isekai.view.world.id === id, { timeout: 20000 }, lanternId);
    frame = await getStageFrame();
    await frameReady(frame, '#inn-stats');
    await waitFrameText(frame, '#inn-stats', /第 3 天 · 金币 10 · 纸灯 2/, 'second restore');
    await frame.click('#act-giveup');
    await page.waitForFunction(() => !document.querySelector('#isekai-plugin-confirm').hidden, { timeout: 10000 });
    assert.match(await page.$eval('#isekai-plugin-confirm-body', (el) => el.textContent), /放弃后本局进度会被清除/);
    assert.notEqual(await getActiveRun(), null, 'run is kept until the host confirm is accepted');
    await page.click('#isekai-plugin-confirm-cancel');
    await page.waitForFunction(() => document.querySelector('#isekai-plugin-confirm').hidden, { timeout: 5000 });
    await waitFrameText(frame, '#inn-status', /已取消放弃，继续经营/, 'give-up cancelled');
    assert.equal((await getActiveRun()).pluginRun.snapshot.day, 3, 'cancel keeps the run');
    await frame.click('#act-giveup');
    await page.waitForFunction(() => !document.querySelector('#isekai-plugin-confirm').hidden, { timeout: 10000 });
    await page.click('#isekai-plugin-confirm-accept');
    await page.waitForFunction(() => document.querySelector('#screen-home.active'), { timeout: 15000 });
    await waitUntil(async () => (await getActiveRun()) === null, 'give-up clears activeRun');
    assert.equal((await getLives()).length, 1, 'give-up does not add a life record');
    assert.equal(await page.evaluate(() => document.querySelector('#btn-resume').hidden), true);
    console.log('PASS custom: exit(home) keeps run; exit(give-up) cancel keeps run; host-confirmed give-up clears activeRun');

    // ---- finish the custom world from a fresh run: run.finish → life record ----
    await enterWorldScreen();
    await page.waitForSelector(`#screen-world .world-card[data-world="${lanternId}"]`, { timeout: 10000 });
    await page.click(`#screen-world .world-card[data-world="${lanternId}"]`);
    await page.waitForFunction((id) => document.querySelector('#screen-plugin-world.active') && window.__isekai.view && window.__isekai.view.world.id === id, { timeout: 20000 }, lanternId);
    frame = await getStageFrame();
    await frameReady(frame, '#act-finish');
    await waitFrameText(frame, '#inn-stats', /第 1 天 · 金币 8 · 纸灯 1/, 'fresh custom run');
    await frame.click('#act-finish');
    await page.waitForSelector('#screen-death.active', { timeout: 20000 });
    await waitUntil(async () => {
      if (await getActiveRun()) return false;
      return (await page.evaluate(async () => (await window.Store.listLives()).length)) === 2;
    }, 'custom finish recordLife');
    const customDeath = await page.$eval('#death-summary', (el) => el.textContent.replace(/\s+/g, ' ').trim());
    assert.match(customDeath, /客栈打烊，旅程告一段落/);
    assert.match(customDeath, /享年 1 岁/);
    lives = await getLives();
    const customLife = lives.find((l) => l.world === lanternId);
    assert.ok(customLife, 'custom life record uses the canonical world id');
    assert.equal(customLife.years, 1);
    assert.equal(customLife.eventsPlayed, 1);
    assert.equal(customLife.reason, '客栈打烊，旅程告一段落');
    assert.equal(customLife.attrs.coins, 8);
    assert.equal(customLife.attrs.lamps, 1);
    assert.equal(customLife.events.length, 1);
    await page.click('#btn-again');
    await page.waitForFunction(() => document.querySelector('#screen-home.active'), { timeout: 10000 });
    assert.equal(await page.evaluate(() => document.querySelector('#btn-resume').hidden), true);
    console.log('PASS custom: run.finish ack → death screen + plugin life record (canonical world id, clamped summary) + activeRun cleared');

    /* ================= 3. disable / re-enable / uninstall / reinstall ================= */
    await enterWorldScreen();
    await page.waitForSelector(`#screen-world .world-card[data-world="${lanternId}"]`, { timeout: 10000 });
    await page.click(`#screen-world .world-card[data-world="${lanternId}"]`);
    await page.waitForFunction((id) => document.querySelector('#screen-plugin-world.active') && window.__isekai.view && window.__isekai.view.world.id === id, { timeout: 20000 }, lanternId);
    frame = await getStageFrame();
    await frameReady(frame, '#act-work');
    await frame.click('#act-work');
    await waitFrameText(frame, '#inn-stats', /第 2 天 · 金币 11 · 纸灯 1/, 'run before disable');
    await waitActiveRun((r) => r.world === lanternId && r.pluginRun && r.pluginRun.snapshot && r.pluginRun.snapshot.day === 2, 'checkpoint before disable');
    await page.click('#btn-plugin-home');
    await page.waitForFunction(() => document.querySelector('#screen-home.active'), { timeout: 10000 });
    // disable lantern
    await openPanel();
    await page.waitForSelector('.isekai-plugin-card[data-plugin-id="example.lantern"] [data-action="disable"]', { timeout: 10000 });
    await page.click('.isekai-plugin-card[data-plugin-id="example.lantern"] [data-action="disable"]');
    await page.waitForFunction(() => window.IsekaiWorldDirectory.pluginEntries().length === 1, { timeout: 10000 });
    await closePanelIfOpen();
    await page.waitForFunction(() => {
      const b = document.querySelector('#btn-resume');
      return b && !b.hidden && b.dataset.unavailable === '1' && /插件世界不可用/.test(b.textContent) && /已禁用/.test(b.textContent);
    }, { timeout: 10000 });
    let badResume = await page.$eval('#btn-resume', (b) => b.textContent.replace(/\s+/g, ' ').trim());
    assert.match(badResume, /纸灯客栈扩展/);
    assert.notEqual(await getActiveRun(), null, 'disabling the plugin never deletes the saved run');
    await page.click('#btn-resume');
    await page.waitForFunction(() => !document.querySelector('#isekai-extension-panel').hidden, { timeout: 5000 });
    assert.notEqual(await getActiveRun(), null, 'clicking the unavailable resume opens the panel and keeps the run');
    // re-enable → available again → restores day 2
    await page.waitForSelector('.isekai-plugin-card[data-plugin-id="example.lantern"] [data-action="enable"]', { timeout: 10000 });
    await page.click('.isekai-plugin-card[data-plugin-id="example.lantern"] [data-action="enable"]');
    await page.waitForFunction(() => window.IsekaiWorldDirectory.pluginEntries().length === 2, { timeout: 10000 });
    await closePanelIfOpen();
    await page.waitForFunction(() => {
      const b = document.querySelector('#btn-resume');
      return b && !b.hidden && b.dataset.unavailable === '' && /继续上一世/.test(b.textContent) && /纸灯客栈/.test(b.textContent);
    }, { timeout: 10000 });
    await page.click('#btn-resume');
    await page.waitForFunction((id) => document.querySelector('#screen-plugin-world.active') && window.__isekai.view && window.__isekai.view.world.id === id, { timeout: 20000 }, lanternId);
    frame = await getStageFrame();
    await frameReady(frame, '#inn-stats');
    await waitFrameText(frame, '#inn-stats', /第 2 天 · 金币 11 · 纸灯 1/, 'restored after re-enable');
    console.log('PASS disable: world card disappears, resume shows 已禁用 (opens panel), run preserved; re-enable restores the same snapshot');

    // uninstall lantern while a run is active
    await page.click('#btn-plugin-home');
    await page.waitForFunction(() => document.querySelector('#screen-home.active'), { timeout: 10000 });
    await openPanel();
    await page.waitForSelector('.isekai-plugin-card[data-plugin-id="example.lantern"] [data-action="uninstall"]', { timeout: 10000 });
    await page.click('.isekai-plugin-card[data-plugin-id="example.lantern"] [data-action="uninstall"]');
    await waitUntil(async () => page.evaluate(async () => (await window.__isekaiExtensions.library.listPlugins()).every((p) => p.pluginId !== 'example.lantern')), 'lantern uninstalled');
    await page.waitForFunction(() => window.IsekaiWorldDirectory.pluginEntries().length === 1, { timeout: 10000 });
    await closePanelIfOpen();
    await page.waitForFunction(() => {
      const b = document.querySelector('#btn-resume');
      return b && !b.hidden && b.dataset.unavailable === '1' && /插件世界不可用/.test(b.textContent) && /未安装/.test(b.textContent);
    }, { timeout: 10000 });
    assert.notEqual(await getActiveRun(), null, 'uninstalling the plugin keeps the saved run');
    const afterUninstall = await page.evaluate(async () => ({
      worlds: window.IsekaiWorldDirectory.pluginEntries().length,
      installed: (await window.__isekaiExtensions.library.listPlugins()).map((p) => p.pluginId),
    }));
    assert.deepEqual(afterUninstall.installed, ['example.clockwork']);
    assert.equal(afterUninstall.worlds, 1);
    // reinstall the same package + enable → the missing-plugin run can be resumed again
    await importAndEnable(lanternPath, 'example.lantern');
    await page.waitForFunction(() => window.IsekaiWorldDirectory.pluginEntries().length === 2, { timeout: 10000 });
    await page.waitForFunction(() => {
      const b = document.querySelector('#btn-resume');
      return b && !b.hidden && b.dataset.unavailable === '' && /继续上一世/.test(b.textContent) && /纸灯客栈/.test(b.textContent);
    }, { timeout: 10000 });
    await page.click('#btn-resume');
    await page.waitForFunction((id) => document.querySelector('#screen-plugin-world.active') && window.__isekai.view && window.__isekai.view.world.id === id, { timeout: 20000 }, lanternId);
    frame = await getStageFrame();
    await frameReady(frame, '#inn-stats');
    await waitFrameText(frame, '#inn-stats', /第 2 天 · 金币 11 · 纸灯 1/, 'restored after reinstall');
    console.log('PASS uninstall/reinstall: 未安装 resume state shown, run preserved, reinstall + enable restores the same snapshot');

    // M5: revoking ui:slots removes only the widgets; the plugin world remains enabled/playable.
    await page.evaluate(async () => {
      const lib = window.__isekaiExtensions.library;
      const plugin = await lib.getPlugin('example.lantern');
      await lib.grantPermissions('example.lantern', (plugin.grantedPermissions || []).filter((p) => p !== 'ui:slots'));
    });
    await waitUntil(async () => page.evaluate(() =>
      !document.querySelector('iframe[data-plugin-id="example.lantern"][data-isekai-slot]')), 'slot widgets removed after ui:slots revoke');
    const afterRevoke = await page.evaluate(() => ({
      slots: document.querySelectorAll('iframe[data-plugin-id="example.lantern"][data-isekai-slot]').length,
      enabled: window.IsekaiWorldDirectory.pluginEntries().some((e) => e.pluginId === 'example.lantern' && e.available),
      run: !!(window.Store && window.Store.snapshot && window.Store.snapshot.activeRun),
    }));
    assert.equal(afterRevoke.slots, 0, 'no slot iframe mounts without granted ui:slots');
    assert.equal(afterRevoke.enabled, true, 'revoking ui:slots does not disable the plugin world');
    assert.equal(afterRevoke.run, true, 'revoking ui:slots does not delete the active run');
    console.log('PASS M5 slot permission: revoking ui:slots removes widgets while the plugin world and activeRun stay intact');

    assert.deepEqual(errors, [], 'unexpected page errors: ' + errors.join(' | '));
    console.log('PASS M3 plugin world browser E2E');
    if (warnings.length) console.log('WARNINGS (non-fatal): ' + warnings.slice(0, 5).join(' | '));
  } catch (error) {
    try { console.log('PAGE ERRORS SO FAR:', JSON.stringify(errors.slice(0, 10))); console.log('WARNINGS SO FAR:', JSON.stringify(warnings.slice(-10))); } catch (e) { /* ignore */ }
    try {
      const dbg = await page.evaluate(() => {
        const rt = window.__isekai && window.__isekai.runtime;
        const modal = document.getElementById('isekai-plugin-error');
        const active = document.querySelector('.screen.active');
        return {
          runtimeKind: window.__isekai && window.__isekai.runtimeKind,
          hasRuntime: !!rt, runtimeErrors: rt && rt.errors ? rt.errors.slice(-5) : null,
          ready: rt && rt.ready, disposed: rt && rt.disposed,
          view: window.__isekai && window.__isekai.view ? { phase: window.__isekai.view.phase, year: window.__isekai.view.year, world: window.__isekai.view.world, uiMode: window.__isekai.view.uiMode } : null,
          active: active && active.id,
          errorModalHidden: modal ? modal.hidden : null,
          errorMessage: modal ? modal.textContent.replace(/\s+/g, ' ').trim().slice(0, 300) : null,
          iframes: Array.from(document.querySelectorAll('iframe')).map((f) => ({ id: f.id, sandbox: f.getAttribute('sandbox'), world: f.getAttribute('data-world-id'), parent: f.parentNode && f.parentNode.id })),
          dir: window.IsekaiWorldDirectory ? window.IsekaiWorldDirectory.pluginEntries().map((e) => ({ id: e.id, available: e.available, flow: e.flow, uiMode: e.uiMode, reason: e.unavailableReason })) : null,
          notice: (document.getElementById('isekai-plugin-notify-region') || {}).textContent || '',
          slotHost: !!window.__isekaiSlotHost,
          slotSurfaces: window.__isekaiSlotHost ? window.__isekaiSlotHost.surfaces().map((s) => ({ sid: s.surfaceId, state: s.state, errors: s.errors.slice(-3) })) : null,
          slotAnchors: window.__isekaiSlotHost ? Array.from(window.__isekaiSlotHost.anchors.keys()) : null,
          slotResolved: window.__isekaiSlotHost ? !!window.__isekaiSlotHost.resolveAnchor('home.panel') : null,
        };
      });
      console.log('DEBUG STATE:', JSON.stringify(dbg));
    } catch (e) { /* ignore */ }
    throw error;
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
    localStore.stop();
  }
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
});
