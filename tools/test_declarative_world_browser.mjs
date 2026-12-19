#!/usr/bin/env node
/**
 * ADR-0125 M4 browser E2E: import a JSON-only Declarative World, launch it through the
 * official SDK in an opaque-origin sandbox, use the host standard setup/play/death screens,
 * reload/resume from activeRun.pluginRun, record life, and prove no plugin runtime script loads.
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
const TMP = path.join(PROJECT, '_tmp', 'declarative-world-browser');
const WEB = path.join(PROJECT, 'web');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  fs.rmSync(TMP, { recursive: true, force: true });
  fs.mkdirSync(TMP, { recursive: true });
  const zip = makePluginZipFromDir(path.join(PROJECT, 'examples/plugins/tidal-harbor-declarative'));
  const zipPath = path.join(TMP, 'tidal-harbor-declarative.isekai-plugin');
  fs.writeFileSync(zipPath, zip);

  const server = await new Promise((resolve) => {
    const s = http.createServer((req, res) => {
      let rel = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
      if (rel === '/api/health') { res.writeHead(200, { 'Content-Type': MIME['.json'] }); res.end('{"ok":true}'); return; }
      if (rel === '/') rel = '/index.html';
      const file = path.normalize(path.join(WEB, rel));
      if (!file.startsWith(WEB) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    });
    s.listen(0, '127.0.0.1', () => resolve(s));
  });
  const localStore = await startLocalStore({ name: 'declarative-world-browser' });
  const url = `http://127.0.0.1:${server.address().port}/index.html?${localStore.query('intro=0&fast=1')}`;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
  const page = await browser.newPage();
  const errors = [];
  await page.setViewport({ width: 1200, height: 900 });
  page.on('pageerror', (e) => errors.push('pageerror: ' + String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

  async function waitUntil(fn, label, timeoutMs = 25000) {
    const deadline = Date.now() + timeoutMs;
    let last;
    for (;;) {
      try { last = await fn(); if (last) return last; } catch (e) { last = e; }
      if (Date.now() > deadline) throw new Error('waitUntil timeout: ' + label + ' (' + (last && last.message || last) + ')');
      await sleep(80);
    }
  }
  async function waitExtensions() {
    await page.waitForFunction(() => window.__isekaiExtensions && window.__isekaiExtensions.initialized &&
      window.IsekaiWorldDirectory && typeof window.IsekaiWorldDirectory.list === 'function', { timeout: 25000 });
  }
  async function openPanel() {
    if (await page.$eval('#isekai-extension-panel', (el) => el.hidden)) await page.click('#isekai-extension-toggle');
    await page.waitForFunction(() => !document.querySelector('#isekai-extension-panel').hidden, { timeout: 5000 });
  }
  async function closePanelIfOpen() {
    if (!(await page.$eval('#isekai-extension-panel', (el) => el.hidden))) await page.click('#isekai-extension-close');
  }
  async function getActiveRun() { return page.evaluate(() => window.Store && window.Store.snapshot ? window.Store.snapshot.activeRun : undefined); }
  async function getLives() {
    return page.evaluate(async () => {
      const out = [];
      for (const item of await window.Store.listLives()) out.push((await window.Store.adapter.loadLife(item.id)) || item);
      return out;
    });
  }
  async function enterWorldScreen() {
    await page.waitForFunction(() => document.querySelector('#screen-home.active') && !document.querySelector('#btn-enter').disabled, { timeout: 15000 });
    await page.click('#btn-enter');
    await page.waitForFunction(() => document.querySelector('#screen-world.active'), { timeout: 15000 });
  }

  try {
    await page.goto(url, { waitUntil: 'load' });
    await waitExtensions();
    const worldId = await page.evaluate(() => window.IsekaiExtensionContract.pluginWorldId('example.tidal-harbor', 'harbor'));
    await openPanel();
    const input = await page.$('#isekai-extension-file');
    await input.uploadFile(zipPath);
    await page.waitForFunction(() => { const x = document.querySelector('#isekai-extension-confirm'); return x && !x.hidden; }, { timeout: 15000 });
    await page.click('#isekai-extension-confirm-accept');
    await page.waitForSelector('.isekai-plugin-card[data-plugin-id="example.tidal-harbor"] [data-action="enable"]', { timeout: 15000 });
    await page.click('.isekai-plugin-card[data-plugin-id="example.tidal-harbor"] [data-action="enable"]');
    await page.waitForFunction(() => { const c = document.querySelector('.isekai-plugin-card[data-plugin-id="example.tidal-harbor"]'); return c && /已启用/.test(c.textContent); }, { timeout: 15000 });
    await closePanelIfOpen();
    await page.waitForFunction((id) => window.IsekaiWorldDirectory.pluginEntries().some((e) => e.id === id), { timeout: 15000 }, worldId);
    await enterWorldScreen();
    const card = await page.waitForSelector(`#screen-world .world-card[data-world="${worldId}"]`, { timeout: 15000 });
    assert.equal(await page.$eval(`#screen-world .world-card[data-world="${worldId}"]`, (el) => !!el.disabled), false);
    await page.click(`#screen-world .world-card[data-world="${worldId}"]`);
    await page.waitForFunction(() => document.querySelector('#screen-talents.active'), { timeout: 25000 });
    const frameHandle = await page.$('#isekai-plugin-runtime-sandbox iframe');
    assert.ok(frameHandle, 'declarative sandbox iframe missing');
    const frameInfo = await page.evaluate((el) => ({
      sandbox: el.getAttribute('sandbox'), mode: el.getAttribute('data-world-mode'),
    }), frameHandle);
    assert.equal(frameInfo.sandbox, 'allow-scripts');
    assert.equal(frameInfo.mode, 'declarative');
    const frame = await frameHandle.contentFrame();
    assert.ok(frame, 'declarative iframe content frame unavailable');
    const sandboxScripts = await frame.evaluate(() => Array.from(document.querySelectorAll('script')).map((x) => x.textContent.slice(0, 80)));
    assert.ok(sandboxScripts.every((text) => !/sandboxed plugin runtime/.test(text)), 'declarative bootstrap must not inject author JS');
    console.log('PASS M4 browser: declarative ZIP installs/enables as playable plugin world and enters host talent setup with sandbox=allow-scripts only');

    await page.waitForSelector('#talent-list .talent-card', { timeout: 20000 });
    await page.click('#talent-list .talent-card');
    await page.waitForFunction(() => !document.querySelector('#btn-talent-submit').disabled, { timeout: 10000 });
    await page.click('#btn-talent-submit');
    await page.waitForFunction(() => document.querySelector('#screen-attrs.active'), { timeout: 15000 });
    const plus = await page.$('#attr-list button[data-d="1"]');
    await plus.click();
    await page.click('#btn-roll');
    await sleep(80);
    await page.click('#btn-attrs-ok');
    await page.waitForFunction((id) => document.querySelector('#screen-play.active') && window.__isekai.runtimeKind === 'sandbox' &&
      window.__isekai.view && window.__isekai.view.world.id === id, { timeout: 25000 }, worldId);
    const runAfterStart = await waitUntil(async () => {
      const r = await getActiveRun();
      return r && r.kind === 'plugin' && r.pluginRun ? r : false;
    }, 'initial declarative checkpoint');
    const startedView = await page.evaluate(() => window.__isekai.view);
    assert.match(startedView.log[0].content, /退潮后的潮汐港/);
    assert.equal(runAfterStart.kind, 'plugin');
    assert.equal(runAfterStart.pluginRun.pluginId, 'example.tidal-harbor');
    assert.equal(runAfterStart.pluginRun.snapshot.stage, 'run');
    console.log('PASS M4 browser: host talent/property flow starts the declarative SDK Session and persists pluginRun checkpoint');

    await page.reload({ waitUntil: 'load' });
    await waitExtensions();
    await page.waitForFunction(() => { const b = document.querySelector('#btn-resume'); return b && !b.hidden && /潮汐港/.test(b.textContent); }, { timeout: 20000 });
    await page.click('#btn-resume');
    await page.waitForFunction((id) => document.querySelector('#screen-play.active') && window.__isekai.view && window.__isekai.view.world.id === id, { timeout: 25000 }, worldId);
    const resumed = await page.evaluate(() => window.__isekai.view);
    assert.equal(resumed.world.id, worldId);
    assert.match(resumed.log[0].content, /退潮后的潮汐港/);
    console.log('PASS M4 browser: reload shows resume and restores the same declarative snapshot');

    await waitUntil(async () => {
      const v = await page.evaluate(() => window.__isekai.view);
      return v && v.controls.canProceed;
    }, 'proceed enabled');
    let sawChoice = false;
    for (let i = 0; i < 8; i++) {
      const done = await page.evaluate(() => document.querySelector('#screen-death.active') !== null);
      if (done) break;
      const choices = await page.$$('#choices button');
      if (choices.length) {
        sawChoice = true;
        await choices[0].click();
        await sleep(120);
        continue;
      }
      const canProceed = await page.evaluate(() => window.__isekai.view && window.__isekai.view.controls.canProceed);
      if (canProceed) await page.click('#btn-proceed');
      await sleep(120);
    }
    assert.ok(sawChoice || await page.evaluate(() => document.querySelector('#screen-death.active') !== null), 'declarative world should reach a choice or ending');
    await page.waitForFunction(() => document.querySelector('#screen-death.active'), { timeout: 25000 });
    await waitUntil(async () => (await getActiveRun()) === null && (await getLives()).length >= 1, 'life recorded and run cleared');
    const lives = await getLives();
    const life = lives.find((x) => x.world === worldId);
    assert.ok(life, 'life record uses canonical declarative plugin world id');
    assert.equal(typeof life.reason, 'string');
    console.log('PASS M4 browser: choices proceed to terminal, death screen records life and clears activeRun');
    assert.deepEqual(errors, [], 'unexpected page errors: ' + errors.join(' | '));
    console.log('PASS M4 declarative world browser E2E');
  } catch (error) {
    try { console.log('PAGE ERRORS:', JSON.stringify(errors.slice(0, 8))); } catch (e) {}
    try { console.log('DEBUG:', JSON.stringify(await page.evaluate(() => ({
      kind: window.__isekai && window.__isekai.runtimeKind,
      view: window.__isekai && window.__isekai.view ? { phase: window.__isekai.view.phase, year: window.__isekai.view.year, controls: window.__isekai.view.controls } : null,
      run: window.Store && window.Store.snapshot ? window.Store.snapshot.activeRun : null,
      active: (document.querySelector('.screen.active') || {}).id,
      error: (document.getElementById('isekai-plugin-error') || {}).textContent || '',
      runtimeErrors: window.__isekai && window.__isekai.runtime && window.__isekai.runtime.errors ? window.__isekai.runtime.errors.slice(-5) : [],
    })))); } catch (e) {}
    throw error;
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
    localStore.stop();
  }
}

main().catch((error) => { console.error(error && error.stack ? error.stack : error); process.exit(1); });
