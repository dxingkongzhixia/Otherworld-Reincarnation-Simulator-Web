/**
 * ADR-0115 E4 browser E2E: real index.html + plugin entry + sandbox iframe
 * plugin registers a declarative EventPack with `content:events` permission,
 * registry injects the added event into the target world, a real life starts
 * with the injected event present, reload auto-resumes the plugin and
 * re-injects, and disabling the plugin removes the injected event.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { CHROME, E2E_DEPS } from './paths.mjs';
import { startLocalStore } from './lib/test-local-store.mjs';

const require = createRequire(path.join(E2E_DEPS, 'package.json'));
const puppeteer = require('puppeteer-core');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.dirname(HERE);
const WEB = path.join(PROJECT, 'web');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ttf': 'font/ttf',
  '.wav': 'audio/wav',
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MANIFEST = {
  id: 'example.eventpack',
  name: '事件包示例',
  version: '1.0.0',
  apiVersion: 1,
  entry: 'plugin.js',
  permissions: ['content:events'],
};
const PLUGIN_CODE = `
(async () => {
  const api = window.isekaiPlugin;
  const pack = {
    format: 'isekai-eventpack', version: 1, world: 'magic',
    add: [{
      id: '900000001', pid: '1000001', content: '插件事件：来自沙箱的额外一年',
      weight: '100', years: '1', str: '1'
    }]
  };
  // Simulate a slow plugin: persisted packs must already be active after reload.
  await new Promise(function (resolve) { setTimeout(resolve, 1200); });
  const set = await api.request('eventpack.set', pack);
  parent.postMessage({
    v: 1, channel: 'isekai-plugin', type: 'event', method: 'plugin.result',
    payload: { set }
  }, '*');
})().catch((e) => {
  parent.postMessage({
    v: 1, channel: 'isekai-plugin', type: 'event', method: 'plugin.error',
    payload: { code: e && e.code, message: e && e.message }
  }, '*');
});
`;
const NO_PERM_MANIFEST = {
  id: 'example.noevents', name: '无权限插件', version: '1.0.0', apiVersion: 1,
  entry: 'plugin.js', permissions: ['read:session'],
};
const NO_PERM_CODE = `
(async () => {
  const api = window.isekaiPlugin;
  try {
    await api.request('eventpack.set', {
      format: 'isekai-eventpack', version: 1, world: 'magic',
      add: [{ id: '900000009', pid: '1000001', content: '不应注入', weight: '100', years: '1' }]
    });
    parent.postMessage({ v: 1, channel: 'isekai-plugin', type: 'event', method: 'bad.result', payload: { ok: true } }, '*');
  } catch (e) {
    parent.postMessage({
      v: 1, channel: 'isekai-plugin', type: 'event', method: 'denied.result',
      payload: { code: e && e.code, message: e && e.message }
    }, '*');
  }
})();
`;

async function main() {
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
  const localStore = await startLocalStore({ name: 'plugin-eventpack-browser' });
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
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForFunction(() => window.PluginEntry && window.PluginEntry.initialized === true, { timeout: 20000 });
    await page.waitForFunction(() => window.IsekaiContent && window.IsekaiCore && window.PluginEventPack, { timeout: 20000 });
    await sleep(150);

    // 1. baseline: no injected event in raw or merged magic payload
    const before = await page.evaluate(() => ({
      rawHas: Boolean(window.IsekaiContent.rawPayload('magic').events['900000001']),
      mergedHas: Boolean(window.IsekaiContent.payload('magic').events['900000001']),
      rawCount: Object.keys(window.IsekaiContent.rawPayload('magic').events).length,
    }));
    assert.deepEqual(before, { rawHas: false, mergedHas: false, rawCount: 6188 });

    // 2. install plugin via manager (approve permission dialog), enable it
    await page.evaluate((manifest, code) => {
      window.__installPromise = window.PluginEntry.manager.install({ manifest, code })
        .then((p) => ({ ok: true, id: p.manifest.id }))
        .catch((e) => ({ ok: false, code: e && e.code, message: e && e.message }));
    }, MANIFEST, PLUGIN_CODE);
    await page.waitForSelector('#isekai-plugin-confirm', { timeout: 10000 });
    const confirmText = await page.$eval('#isekai-plugin-confirm', (el) => el.textContent || '');
    assert.ok(confirmText.includes('content:events'), 'confirm dialog must list content:events permission');
    assert.ok(confirmText.includes('900000000'), 'confirm dialog must explain reserved event id range');
    await page.click('#isekai-plugin-confirm [data-action="approve"]');
    const installRes = await page.evaluate(() => window.__installPromise);
    assert.equal(installRes.ok, true, JSON.stringify(installRes));
    await page.evaluate(() => window.PluginEntry.manager.enable('example.eventpack'));
    await page.waitForFunction(() => {
      const p = window.PluginEntry.manager.get('example.eventpack');
      return p && p.lastEvent && (p.lastEvent.method === 'plugin.result' || p.lastEvent.method === 'plugin.error');
    }, { timeout: 10000 });
    const pluginEvent = await page.evaluate(() => {
      const p = window.PluginEntry.manager.get('example.eventpack');
      return { method: p.lastEvent.method, payload: p.lastEvent.payload, active: window.PluginEventPack.listPluginPacks() };
    });
    assert.equal(pluginEvent.method, 'plugin.result', JSON.stringify(pluginEvent));
    assert.equal(pluginEvent.payload.set.ok, true);
    assert.equal(pluginEvent.payload.set.events, 1);
    assert.deepEqual(pluginEvent.active, [{ pluginId: 'example.eventpack', world: 'magic', events: 1 }]);

    // 3. merged payload has the plugin event; raw payload untouched
    const mergedInfo = await page.evaluate(() => {
      const raw = window.IsekaiContent.rawPayload('magic');
      const merged = window.IsekaiContent.payload('magic');
      const rec = merged.events['900000001'];
      const world = new window.Isekai.World(merged);
      const prec = world.get('900000001');
      return {
        rawHas: Boolean(raw.events['900000001']),
        mergedHas: Boolean(rec),
        rawCount: Object.keys(raw.events).length,
        mergedCount: Object.keys(merged.events).length,
        content: prec ? prec.content : '',
        weight: prec ? prec.weight : 0,
        years: prec ? prec.years : 0,
        rootPoolHas: world.poolOf(world.get('1000001')).some((r) => r.id === '900000001'),
      };
    });
    assert.deepEqual(mergedInfo, {
      rawHas: false, mergedHas: true, rawCount: 6188, mergedCount: 6189,
      content: '插件事件：来自沙箱的额外一年', weight: 100, years: 1, rootPoolHas: true,
    });

    // 4. permission denial: plugin without content:events cannot register
    await page.evaluate((manifest, code) => {
      window.__installNoPerm = window.PluginEntry.manager.install({ manifest, code })
        .then((p) => ({ ok: true, id: p.manifest.id }))
        .catch((e) => ({ ok: false, code: e && e.code, message: e && e.message }));
    }, NO_PERM_MANIFEST, NO_PERM_CODE);
    await page.waitForSelector('#isekai-plugin-confirm', { timeout: 10000 });
    await page.click('#isekai-plugin-confirm [data-action="approve"]');
    const noPermInstall = await page.evaluate(() => window.__installNoPerm);
    assert.equal(noPermInstall.ok, true);
    await page.evaluate(() => window.PluginEntry.manager.enable('example.noevents'));
    await page.waitForFunction(() => {
      const p = window.PluginEntry.manager.get('example.noevents');
      return p && p.lastEvent && (p.lastEvent.method === 'denied.result' || p.lastEvent.method === 'bad.result');
    }, { timeout: 10000 });
    const denied = await page.evaluate(() => {
      const p = window.PluginEntry.manager.get('example.noevents');
      return {
        method: p.lastEvent.method,
        code: p.lastEvent.payload && p.lastEvent.payload.code,
        mergedHas: Boolean(window.IsekaiContent.payload('magic').events['900000009']),
      };
    });
    assert.equal(denied.method, 'denied.result', JSON.stringify(denied));
    assert.equal(denied.code, 'PERMISSION_DENIED');
    assert.equal(denied.mergedHas, false);
    await page.evaluate(() => window.PluginEntry.manager.uninstall('example.noevents'));

    // 5. real app flow: play magic world with plugin event present in World
    await page.click('#btn-enter');
    await page.waitForFunction(() => document.querySelector('#screen-world.active'), { timeout: 10000 });
    await sleep(120);
    await page.click('.world-card[data-world="magic"]');
    await page.waitForFunction(() => document.querySelector('#screen-talents.active'), { timeout: 10000 });
    await sleep(100);
    await page.evaluate(() => {
      const all = document.querySelector('#btn-talent-all');
      if (all) all.click();
    });
    await page.waitForFunction(() => document.querySelector('#screen-attrs.active'), { timeout: 10000 });
    await sleep(80);
    await page.click('#btn-attrs-ok');
    await page.waitForFunction(() => document.querySelector('#screen-play.active'), { timeout: 10000 });
    await sleep(200);
    const playInfo = await page.evaluate(() => {
      const s = window.__isekai.session;
      const rec = s && s.world ? s.world.get('900000001') : null;
      return {
        world: window.__isekai.worldKey,
        hasPluginEvent: Boolean(rec),
        content: rec ? rec.content : '',
        eventCount: s && s.world ? s.world.events.size : 0,
      };
    });
    assert.equal(playInfo.world, 'magic');
    assert.equal(playInfo.hasPluginEvent, true, JSON.stringify(playInfo));
    assert.equal(playInfo.content, '插件事件：来自沙箱的额外一年');
    assert.equal(playInfo.eventCount, 6189);

    // 6. reload: persisted pack is active before the slow plugin code registers
    // again, so a quick "continue/resume" can never miss plugin events.
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => Boolean(window.PluginEntry && window.PluginEntry.packsReady), { timeout: 20000 });
    const earlyPack = await page.evaluate(async () => {
      await window.PluginEntry.packsReady;
      const p = window.PluginEntry.manager.get('example.eventpack');
      return {
        mergedHas: Boolean(window.IsekaiContent.payload('magic').events['900000001']),
        active: Boolean(window.PluginEventPack.getPluginPack('example.eventpack')),
        lastEventSeen: Boolean(p && p.lastEvent),
      };
    });
    assert.equal(earlyPack.mergedHas, true, 'persisted EventPack must be merged before packsReady resolves');
    assert.equal(earlyPack.active, true, 'persisted EventPack must be active before packsReady resolves');
    assert.equal(earlyPack.lastEventSeen, false, 'plugin code is still delayed; the pack came from plugin_state');
    await page.waitForFunction(() => window.PluginEntry && window.PluginEntry.initialized === true, { timeout: 20000 });
    await page.waitForFunction(() => {
      const p = window.PluginEntry.manager.get('example.eventpack');
      return p && p.enabled && p.lastEvent && p.lastEvent.method === 'plugin.result';
    }, { timeout: 10000 });
    const afterReload = await page.evaluate(() => ({
      enabled: window.PluginEntry.manager.get('example.eventpack').enabled,
      mergedHas: Boolean(window.IsekaiContent.payload('magic').events['900000001']),
      rawHas: Boolean(window.IsekaiContent.rawPayload('magic').events['900000001']),
    }));
    assert.deepEqual(afterReload, { enabled: true, mergedHas: true, rawHas: false });

    // 7. disable plugin: pack removed from new World payloads; raw untouched
    await page.evaluate(() => window.PluginEntry.manager.disable('example.eventpack'));
    const afterDisable = await page.evaluate(async () => {
      const stored = await window.PluginEntry.stateStore.loadPluginState('isekai.plugin-manager');
      const item = stored && stored.state && stored.state.plugins && stored.state.plugins[0];
      return {
        enabled: window.PluginEntry.manager.get('example.eventpack').enabled,
        mergedHas: Boolean(window.IsekaiContent.payload('magic').events['900000001']),
        active: window.PluginEventPack.listPluginPacks().length,
        rawCount: Object.keys(window.IsekaiContent.rawPayload('magic').events).length,
        storedEnabled: item ? item.enabled : null,
        storedHasEventPack: Boolean(item && item.eventPack),
      };
    });
    assert.deepEqual(afterDisable, {
      enabled: false, mergedHas: false, active: 0, rawCount: 6188,
      storedEnabled: false, storedHasEventPack: false,
    });

    assert.deepEqual(errors, [], 'page errors: ' + errors.join(' | '));
    console.log(JSON.stringify({ before, pluginEvent, mergedInfo, denied, playInfo, afterReload, afterDisable }, null, 2));
    console.log('PLUGIN EVENTPACK BROWSER TEST PASS');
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
