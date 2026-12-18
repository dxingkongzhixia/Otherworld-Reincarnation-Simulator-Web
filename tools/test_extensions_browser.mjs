#!/usr/bin/env node
/**
 * ADR-0125 M2 browser E2E: new extension panel + PluginLibrary + WorldDirectory.
 * - imports a v2 ZIP package through the real file input, shows permission confirmation
 * - installs (disabled by default), enables, plugin worlds appear as disabled "插件" cards
 * - persists across page reload (IndexedDB, independent of save state)
 * - bad package is rejected with a readable code and does not change the library
 * - disabling/uninstalling removes world cards; a plugin activeRun on the home screen
 *   reports 已禁用/未安装/M3-unavailable instead of being hidden
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { CHROME, E2E_DEPS } from './paths.mjs';
import { startLocalStore } from './lib/test-local-store.mjs';
import { basePluginManifest, makePluginZip } from './lib/plugin-fixture.mjs';

const require = createRequire(path.join(E2E_DEPS, 'package.json'));
const puppeteer = require('puppeteer-core');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.dirname(HERE);
const TMP = path.join(PROJECT, '_tmp', 'extensions-browser');
const WEB = path.join(PROJECT, 'web');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.svg': 'image/svg+xml', '.ttf': 'font/ttf', '.wav': 'audio/wav', '.ogg': 'audio/ogg',
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  fs.rmSync(TMP, { recursive: true, force: true });
  fs.mkdirSync(TMP, { recursive: true });
  const validManifest = basePluginManifest();
  const validZip = makePluginZip(validManifest);
  const badManifest = basePluginManifest();
  badManifest.worlds[0].runtime = '../evil.js';
  const badZip = makePluginZip(badManifest);
  const validPath = path.join(TMP, 'example-v1.isekai-plugin');
  const badPath = path.join(TMP, 'bad-traversal.isekai-plugin');
  fs.writeFileSync(validPath, validZip);
  fs.writeFileSync(badPath, badZip);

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
  const localStore = await startLocalStore({ name: 'extensions-browser' });
  const url = `http://127.0.0.1:${server.address().port}/index.html?${localStore.query('intro=0&fast=1')}`;
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: 'new',
    args: ['--no-sandbox', '--disable-gpu', '--autoplay-policy=no-user-gesture-required'],
  });
  const errors = [];
  const consoleLogs = [];
  const page = await browser.newPage();
  await page.setViewport({ width: 1200, height: 900, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('console', (m) => { if (m.type() === 'warning' || m.type() === 'warn') consoleLogs.push(m.text()); });

  async function waitExtensions() {
    try {
      await page.waitForFunction(() => window.__isekaiExtensions && window.__isekaiExtensions.initialized &&
        window.IsekaiWorldDirectory && typeof window.IsekaiWorldDirectory.list === 'function', { timeout: 25000 });
    } catch (error) {
      const debug = await page.evaluate(() => ({
        panel: typeof window.IsekaiExtensionPanel, library: typeof window.IsekaiPluginLibrary,
        dirFactory: typeof window.IsekaiWorldDirectoryFactory, contract: typeof window.IsekaiExtensionContract,
        zip: typeof window.IsekaiZip, loader: typeof window.IsekaiPackageLoader,
        ready: !!window.__isekaiExtensionsReady, container: !!window.__isekaiExtensions,
        init: window.IsekaiExtensionPanel && window.IsekaiExtensionPanel.initialized,
        scope: window.IsekaiExtensionPanel && window.IsekaiExtensionPanel.scope,
      }));
      const settle = await page.evaluate(async () => {
        try {
          const v = await Promise.race([
            window.__isekaiExtensionsReady.then((x) => 'resolved:' + (x === null ? 'null' : typeof x), (e) => 'rejected:' + (e && (e.stack || e.message || e))),
            new Promise((r) => setTimeout(() => r('pending'), 500)),
          ]);
          return { settle: v, container: !!window.__isekaiExtensions, keys: Object.keys(window).filter((k) => /isekaiExtensions/i.test(k)) };
        } catch (e) { return { err: String(e) }; }
      });
      console.log('DEBUG waitExtensions failed:', JSON.stringify(debug), JSON.stringify(settle), 'errors:', errors.slice(0, 8), 'warnings:', consoleLogs.slice(-8));
      throw error;
    }
  }
  async function openPanel() {
    const hidden = await page.$eval('#isekai-extension-panel', (el) => el.hidden);
    if (hidden) await page.click('#isekai-extension-toggle');
    await page.waitForFunction(() => !document.querySelector('#isekai-extension-panel').hidden, { timeout: 5000 });
  }
  async function waitConfirm() {
    await page.waitForFunction(() => {
      const el = document.querySelector('#isekai-extension-confirm');
      return el && !el.hidden && document.querySelector('#isekai-extension-confirm-accept');
    }, { timeout: 15000 });
  }
  async function uploadFile(file) {
    const input = await page.$('#isekai-extension-file');
    assert.ok(input, 'file input missing');
    await input.uploadFile(file);
  }
  async function waitPluginCount(n) {
    await page.waitForFunction((count) => window.IsekaiWorldDirectory.pluginEntries().length === count, { timeout: 10000 }, n);
  }
  try {
    await page.goto(url, { waitUntil: 'load' });
    await waitExtensions();
    const initial = await page.evaluate(() => ({
      scope: window.__isekaiExtensions.scope,
      libraryDb: window.__isekaiExtensions.library && window.__isekaiExtensions.library.dbName,
      toggle: !!document.querySelector('#isekai-extension-toggle'),
      builtin: window.IsekaiWorldDirectory.isBuiltinLayout(),
    }));
    assert.equal(initial.scope, 'local');
    assert.equal(initial.libraryDb, 'isekai-plugin-library-v2');
    assert.equal(initial.toggle, true);
    assert.equal(initial.builtin, true);
    console.log('PASS panel boots with local PluginLibrary and builtin world layout');

    // ---- import + permission confirmation + install (disabled) ----
    await openPanel();
    await uploadFile(validPath);
    await waitConfirm();
    const confirmText = await page.$eval('#isekai-extension-confirm', (el) => el.textContent);
    assert.match(confirmText, /允许安装此扩展/);
    assert.match(confirmText, /示例扩展/);
    assert.match(confirmText, /世界舞台/);
    assert.match(confirmText, /沙箱页面/);
    assert.match(confirmText, /仍不能访问宿主页面\/存档/);
    await page.click('#isekai-extension-confirm-accept');
    await page.waitForFunction(() => {
      const c = document.querySelector('.isekai-plugin-card[data-plugin-id="author.example"]');
      return c && /未启用/.test(c.textContent) && /阿尔法/.test(c.textContent) && /贝塔/.test(c.textContent);
    }, { timeout: 15000 });
    assert.equal(await page.evaluate(() => window.IsekaiWorldDirectory.pluginEntries().length), 0);
    console.log('PASS package import + permission dialog + install disabled by default');

    // ---- bad package rejected, no confirm, library unchanged ----
    await uploadFile(badPath);
    await page.waitForFunction(() => {
      const e = document.querySelector('#isekai-extension-error');
      return e && !e.hidden && /PLUGIN_MANIFEST_INVALID/.test(e.textContent);
    }, { timeout: 10000 });
    assert.equal(await page.$eval('#isekai-extension-confirm', (el) => el.hidden), true);
    assert.equal((await page.evaluate(() => window.__isekaiExtensions.library.listPlugins())).length, 1);
    console.log('PASS bad package rejected (PLUGIN_MANIFEST_INVALID) without library change');

    // ---- enable -> plugin worlds in directory + disabled badge cards ----
    await page.click('.isekai-plugin-card[data-plugin-id="author.example"] [data-action="enable"]');
    await waitPluginCount(2);
    await page.waitForFunction(() => {
      const c = document.querySelector('.isekai-plugin-card[data-plugin-id="author.example"]');
      return c && /已启用/.test(c.textContent);
    }, { timeout: 10000 });
    await page.click('#isekai-extension-close');
    await page.click('#btn-enter');
    await page.waitForFunction(() => document.querySelector('#screen-world.active'), { timeout: 10000 });
    await page.waitForFunction(() => document.querySelectorAll('#screen-world .world-card[data-kind="plugin"]').length === 2, { timeout: 10000 });
    const worldUi = await page.evaluate(() => {
      const panel = document.querySelector('#screen-world .world-panel');
      const cards = [...document.querySelectorAll('#screen-world .world-card')].map((el) => ({
        world: el.dataset.world || el.id || '', kind: el.dataset.kind || '', cls: el.className,
        text: (el.textContent || '').replace(/\s+/g, ' ').trim(), disabled: !!el.disabled, title: el.title || '',
      }));
      return { dynamic: !!(panel && panel.classList.contains('world-panel--dynamic')), cards };
    });
    assert.equal(worldUi.dynamic, true);
    const pluginCards = worldUi.cards.filter((c) => c.kind === 'plugin');
    assert.equal(pluginCards.length, 2);
    for (const c of pluginCards) {
      assert.equal(c.disabled, true, 'M2 plugin cards are visible but not launchable until M3');
      assert.match(c.cls, /world-card--plugin/);
      assert.match(c.text, /插件/);
      assert.match(c.title, /M3/);
    }
    assert.ok(pluginCards.some((c) => /阿尔法/.test(c.text)) && pluginCards.some((c) => /贝塔/.test(c.text)));
    assert.ok(worldUi.cards.some((c) => c.kind === 'core' && c.world === 'magic' && !c.disabled));
    console.log('PASS enabled plugin worlds appear as disabled plugin cards in WorldScreen');

    const alphaId = await page.evaluate(() => window.IsekaiExtensionContract.pluginWorldId('author.example', 'alpha'));

    // ---- reload persistence ----
    await page.reload({ waitUntil: 'load' });
    await waitExtensions();
    await waitPluginCount(2);
    const persisted = await page.evaluate(async () => {
      const plugins = await window.__isekaiExtensions.library.listPlugins();
      return { enabled: plugins[0] && plugins[0].enabled, versions: plugins[0] && Array.from(plugins[0].versions) };
    });
    assert.equal(persisted.enabled, true);
    assert.deepEqual(persisted.versions, ['1.0.0']);
    console.log('PASS install/enable persists across page reload');

    // ---- seed a plugin activeRun while the plugin is still enabled ----
    const pluginRun = {
      kind: 'plugin', world: alphaId, rootId: 0, seed: 123456, save: {},
      extras: { talentIds: [], consumed: [], eventsPlayed: 4, history: [] },
      pluginRun: {
        pluginId: 'author.example', pluginVersion: '1.0.0', apiVersion: 2, runtimeVersion: 'test-runtime',
        snapshotVersion: 1, snapshot: { chapter: 2 }, summary: { year: 3, eventsPlayed: 4, reason: '', label: '第 3 年' },
      },
    };
    await page.evaluate(async (run) => {
      await window.Store.saveRun(run);
      if (window.__isekai && window.__isekai.flushCheckpoint) await window.__isekai.flushCheckpoint();
    }, pluginRun);
    await page.reload({ waitUntil: 'load' });
    await waitExtensions();
    await waitPluginCount(2);
    await page.waitForFunction(() => {
      const b = document.querySelector('#btn-resume');
      return b && !b.hidden;
    }, { timeout: 10000 });
    let resume = await page.evaluate(() => {
      const b = document.querySelector('#btn-resume');
      return { hidden: b.hidden, text: b.textContent, title: b.title, unavailable: b.dataset.unavailable || '' };
    });
    assert.equal(resume.hidden, false);
    assert.equal(resume.unavailable, '1');
    assert.match(resume.text, /插件世界不可用/);
    assert.match(resume.text, /M3/);
    assert.match(resume.text, /示例扩展/);
    console.log('PASS enabled plugin run on home shows M3-unavailable resume state (not hidden)');

    // ---- disable -> world cards disappear, reload -> resume says 已禁用 ----
    await openPanel();
    await page.waitForSelector('.isekai-plugin-card[data-plugin-id="author.example"] [data-action="disable"]', { timeout: 10000 });
    await page.click('.isekai-plugin-card[data-plugin-id="author.example"] [data-action="disable"]');
    await waitPluginCount(0);
    await page.click('#isekai-extension-close');
    await page.waitForFunction(() => document.querySelectorAll('#screen-world .world-card[data-kind="plugin"]').length === 0, { timeout: 10000 });
    await page.reload({ waitUntil: 'load' });
    await waitExtensions();
    resume = await page.evaluate(() => {
      const b = document.querySelector('#btn-resume');
      return { hidden: b.hidden, text: b.textContent, title: b.title, unavailable: b.dataset.unavailable || '' };
    });
    assert.equal(resume.hidden, false);
    assert.equal(resume.unavailable, '1');
    assert.match(resume.text, /插件世界不可用/);
    assert.match(resume.text, /已禁用/);
    await page.click('#btn-resume');
    await page.waitForFunction(() => !document.querySelector('#isekai-extension-panel').hidden, { timeout: 5000 });
    console.log('PASS disabled plugin removes worlds and resume reports 已禁用 (opens panel)');

    // ---- enable again, then uninstall -> resume says 未安装; library empty after reload ----
    await page.waitForSelector('.isekai-plugin-card[data-plugin-id="author.example"] [data-action="enable"]', { timeout: 10000 });
    await page.click('.isekai-plugin-card[data-plugin-id="author.example"] [data-action="enable"]');
    await waitPluginCount(2);
    await page.waitForSelector('.isekai-plugin-card[data-plugin-id="author.example"] [data-action="uninstall"]', { timeout: 10000 });
    await page.click('.isekai-plugin-card[data-plugin-id="author.example"] [data-action="uninstall"]');
    await page.waitForFunction(async () => {
      const plugins = await window.__isekaiExtensions.library.listPlugins();
      return plugins.length === 0;
    }, { timeout: 10000 });
    await waitPluginCount(0);
    await page.reload({ waitUntil: 'load' });
    await waitExtensions();
    resume = await page.evaluate(() => {
      const b = document.querySelector('#btn-resume');
      return { hidden: b.hidden, text: b.textContent, title: b.title, unavailable: b.dataset.unavailable || '' };
    });
    assert.equal(resume.hidden, false);
    assert.match(resume.text, /插件世界不可用/);
    assert.match(resume.text, /未安装/);
    const afterUninstall = await page.evaluate(async () => ({
      plugins: (await window.__isekaiExtensions.library.listPlugins()).length,
      worlds: window.IsekaiWorldDirectory.pluginEntries().length,
      builtin: window.IsekaiWorldDirectory.isBuiltinLayout(),
    }));
    assert.equal(afterUninstall.plugins, 0);
    assert.equal(afterUninstall.worlds, 0);
    assert.equal(afterUninstall.builtin, true);
    console.log('PASS uninstall removes package/worlds; missing-plugin resume says 未安装');

    assert.deepEqual(errors, [], 'unexpected page errors: ' + errors.join(' | '));
    console.log('PASS M2 extensions browser E2E');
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
