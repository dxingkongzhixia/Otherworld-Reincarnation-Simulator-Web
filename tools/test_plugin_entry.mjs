/**
 * P8 plugin formal entry E2E (browser, file:// + real Chrome + puppeteer-core).
 *
 * Phase A — entry harness: loads the real storage stack (v6 local stack:
 *   LocalSqliteStore via temp store_server + ?localBase= + StoreCompat +
 *   RuntimeContext/runtime-boot) and the four plugin scripts in the order
 *   index.html loads them. Drives the panel UI:
 *   bad manifest / malformed JSON rejected, permission refusal, install → enable →
 *   disable → uninstall, live capabilities (session/history/storage/notify/net
 *   whitelist) and reload persistence (plugin_state in local v6 SQLite +
 *   plugin source in IndexedDB + auto-resume of an enabled plugin).
 *   A final stale `?store=v1` page resolves to the default `local` mode (ADR-0109)
 *   and confirms plugin_state persistence has no legacy fallback path.
 *
 * Phase B — real entry: copies the ACTUAL web/index.html into _tmp, adds a
 *   <base href> so relative assets/scripts resolve to web/, and injects the same
 *   four plugin <script> tags before </body> (unless index.html already has
 *   them). Proves the formal entry auto-mounts on the real page, installs +
 *   enables a plugin, survives reload with the plugin running, and uninstalls,
 *   without breaking the game's own screen navigation.
 *
 * Temporary artifacts live under web/_tmp/p8-plugin-entry (git-ignored).
 */
import { CHROME, E2E_DEPS } from './paths.mjs';
import { startLocalStore } from './lib/test-local-store.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WEB = path.join(ROOT, 'web');
const TMP = path.join(ROOT, '_tmp', 'p8-plugin-entry');
const FIX = path.join(TMP, 'fixtures');
const WEB_BASE = pathToFileURL(WEB + path.sep).href;
const DEPS = E2E_DEPS;
const req = createRequire(path.join(DEPS, 'package.json'));
const puppeteer = req('puppeteer-core');

const PLUGIN_SCRIPTS = [
  'plugins/plugin-source-store.js',
  'plugins/plugin-host.js',
  'plugins/plugin-manager.js',
  'plugins/plugin-entry.js',
];

const VALID_MANIFEST = {
  id: 'example.plugin',
  name: '示例插件',
  version: '1.0.0',
  apiVersion: 1,
  entry: 'plugin.js',
  permissions: ['read:session', 'read:history', 'write:ui', 'storage', 'network'],
  network: { domains: ['https://example.com'], methods: ['GET'] },
  storage: { quotaBytes: 4096 },
};

const BAD_MANIFEST = {
  id: '../evil',
  name: '坏插件',
  version: '1.0.0',
  apiVersion: 1,
  entry: 'plugin.js',
  permissions: ['read:account'],
};

const REAL_MANIFEST = {
  id: 'real.entry.plugin',
  name: '真实入口示例',
  version: '1.0.0',
  apiVersion: 1,
  entry: 'plugin.js',
  permissions: ['read:session', 'write:ui'],
};

/**
 * Plugin run under the harness: exercises every capability that plugin-entry
 * wires from the host page, then reports the results as a host event.
 * The network call targets an origin not declared in the manifest, so it must
 * be denied by the host proxy BEFORE any real request is made.
 */
const HARNESS_PLUGIN_CODE = `(async () => {
  const api = window.isekaiPlugin;
  const out = {};
  try {
    out.ctx = await api.request('runtime.getContext');
    out.session = await api.request('session.get');
    out.history = await api.request('history.list', { limit: 2, offset: 0 });
    out.storageBefore = await api.request('storage.get', { key: 'counter' });
    await api.request('storage.set', { key: 'counter', value: { n: 1 } });
    out.storage = await api.request('storage.get', { key: 'counter' });
    try {
      await api.request('net.request', { url: 'https://evil.example/steal', method: 'GET' });
      out.netDenied = null;
    } catch (e) { out.netDenied = e && e.code; }
    await api.request('ui.notify', { text: '示例插件已就绪' });
    parent.postMessage({ v: 1, channel: 'isekai-plugin', type: 'event', method: 'plugin.result', payload: out }, '*');
  } catch (e) {
    parent.postMessage({ v: 1, channel: 'isekai-plugin', type: 'event', method: 'plugin.error', payload: { code: e && e.code, message: e && e.message } }, '*');
  }
})();`;

const REAL_PLUGIN_CODE = `(async () => {
  const api = window.isekaiPlugin;
  try {
    const ctx = await api.request('runtime.getContext');
    const session = await api.request('session.get');
    await api.request('ui.notify', { text: '真实入口插件已就绪' });
    parent.postMessage({ v: 1, channel: 'isekai-plugin', type: 'event', method: 'plugin.result', payload: { ctx, session } }, '*');
  } catch (e) {
    parent.postMessage({ v: 1, channel: 'isekai-plugin', type: 'event', method: 'plugin.error', payload: { code: e && e.code, message: e && e.message } }, '*');
  }
})();`;

/* --------------------------------------------------------------- fixtures */

function writeFixtures() {
  fs.mkdirSync(FIX, { recursive: true });
  fs.writeFileSync(path.join(FIX, 'valid.manifest.json'), JSON.stringify(VALID_MANIFEST, null, 2), 'utf8');
  fs.writeFileSync(path.join(FIX, 'bad.manifest.json'), JSON.stringify(BAD_MANIFEST, null, 2), 'utf8');
  fs.writeFileSync(path.join(FIX, 'not-json.manifest.json'), '{ this is not json', 'utf8');
  fs.writeFileSync(path.join(FIX, 'plugin.js'), HARNESS_PLUGIN_CODE, 'utf8');
  fs.writeFileSync(path.join(FIX, 'real.manifest.json'), JSON.stringify(REAL_MANIFEST, null, 2), 'utf8');
  fs.writeFileSync(path.join(FIX, 'real.plugin.js'), REAL_PLUGIN_CODE, 'utf8');
}

/* --------------------------------------------------------- harness / entry */

function harnessHtml() {
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<base href="${WEB_BASE}">
<title>P8 plugin entry harness</title>
<link rel="icon" href="data:,">
<link rel="stylesheet" href="style.css">
</head><body>
<div id="app"><section class="screen active" id="screen-home"><div class="menu"></div></section></div>
<script src="runtime/store-default.js"></script>
<script src="adapters/store/local-sqlite-store.js"></script>
<script src="compat/store-compat.js"></script>
<script src="runtime/runtime-context.js"></script>
<script src="runtime/runtime-boot.js"></script>
<script>
// Stand-in for app.js's read-only e2e hook (window.__isekai); the real entry
// phase below covers the real app.js.
window.__isekai = {
  worldKey: 'magic',
  rootId: 1000001,
  runSave: { world: 'magic', rootId: 1000001 },
  session: {
    year: 7,
    eventsPlayed: 12,
    finished: false,
    attrs: { str: 11, wit: 7, mag: 9, fam: 5, phy: 1, lick: 2, agi: 3, charm: 4 },
    resources: { energy: 4, corrupted: { nested: true } },
    history: [
      { year: 3, id: 1001, content: '初入异世界', delta: '力量+1' },
      { year: 5, id: 1002, content: '遇到白洛竹', delta: '魅力+2' },
      { year: 7, id: 1003, content: '在酒馆听到传闻', delta: null }
    ]
  }
};
</script>
${PLUGIN_SCRIPTS.map((src) => `<script src="${src}"></script>`).join('\n')}
</body></html>`;
}

/**
 * Copy the real index.html and inject the plugin scripts the same way Lead
 * will: right before </body>, after the store/runtime/app scripts. If the
 * plugin tags are already there (post-integration), inject nothing and only add
 * the <base> for the _tmp location.
 */
function buildRealEntryHtml() {
  const source = fs.readFileSync(path.join(WEB, 'index.html'), 'utf8');
  let html = source;
  if (!/<base\b/i.test(html)) {
    html = html.replace(/<head(\s[^>]*)?>/i, (match) => match + '\n<base href="' + WEB_BASE + '">');
  }
  if (html.indexOf('plugins/plugin-entry.js') < 0) {
    const tags = PLUGIN_SCRIPTS.map((src) => `<script src="${src}"></script>`).join('\n');
    assert.ok(/<\/body>/i.test(html), 'index.html must contain </body>');
    html = html.replace(/<\/body>/i, `${tags}\n</body>`);
  }
  return html;
}

/* ----------------------------------------------------------- page helpers */

function collectErrors(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  return errors;
}

async function waitEntry(page, timeout = 60000) {
  await page.waitForFunction(
    () => window.PluginEntry && window.PluginEntry.__booted === true && window.PluginEntry.initialized === true,
    { timeout }
  );
}

async function openPanel(page) {
  await page.click('#isekai-plugin-toggle');
  await page.waitForFunction(() => {
    const panel = document.getElementById('isekai-plugin-panel');
    return Boolean(panel && panel.hidden === false);
  }, { timeout: 5000 });
}

async function closePanel(page) {
  await page.click('#isekai-plugin-close');
  await page.waitForFunction(() => {
    const panel = document.getElementById('isekai-plugin-panel');
    return Boolean(panel && panel.hidden === true);
  }, { timeout: 5000 });
}

async function importFiles(page, manifestName, codeName) {
  const manifestInput = await page.waitForSelector('#isekai-plugin-body input[data-role="manifest"]', { timeout: 5000 });
  const codeInput = await page.waitForSelector('#isekai-plugin-body input[data-role="code"]', { timeout: 5000 });
  await manifestInput.uploadFile(path.join(FIX, manifestName));
  await codeInput.uploadFile(path.join(FIX, codeName));
  await page.click('#isekai-plugin-body .plugin-import button');
}

async function waitConfirm(page) {
  await page.waitForSelector('#isekai-plugin-confirm', { visible: true, timeout: 5000 });
}

async function settleConfirm(page, action) {
  await page.click(`#isekai-plugin-confirm [data-action="${action}"]`);
  await page.waitForFunction(() => !document.getElementById('isekai-plugin-confirm'), { timeout: 5000 });
}

async function waitConfirmGone(page) {
  await page.waitForFunction(() => !document.getElementById('isekai-plugin-confirm'), { timeout: 5000 });
}

async function waitError(page, needle) {
  await page.waitForFunction((text) => {
    const node = document.querySelector('#isekai-plugin-body .plugin-error');
    return Boolean(node && node.textContent.indexOf(text) >= 0);
  }, { timeout: 10000 }, needle);
}

async function waitCardStatus(page, pluginId, status) {
  await page.waitForFunction((id, expected) => {
    const card = document.querySelector('#isekai-plugin-body .plugin-card[data-plugin-id="' + id + '"]');
    if (!card) return false;
    const node = card.querySelector('.plugin-status');
    return Boolean(node && node.textContent === expected);
  }, { timeout: 30000 }, pluginId, status);
}

async function waitCardGone(page, pluginId) {
  await page.waitForFunction((id) => !document.querySelector('#isekai-plugin-body .plugin-card[data-plugin-id="' + id + '"]'), { timeout: 15000 }, pluginId);
}

async function clickCardAction(page, pluginId, index) {
  await page.click(`#isekai-plugin-body .plugin-card[data-plugin-id="${pluginId}"] .plugin-actions button:nth-of-type(${index + 1})`);
}

async function waitPluginResult(page, pluginId) {
  await page.waitForFunction((id) => {
    const plugin = window.PluginEntry && window.PluginEntry.manager ? window.PluginEntry.manager.get(id) : null;
    if (plugin && plugin.lastEvent && plugin.lastEvent.method === 'plugin.error') {
      return true;
    }
    return Boolean(plugin && plugin.lastEvent && plugin.lastEvent.method === 'plugin.result');
  }, { timeout: 30000 }, pluginId);
}

async function waitNotice(page, expectedText) {
  await page.waitForFunction((text) => {
    const node = document.querySelector('#isekai-plugin-host .plugin-notice');
    return Boolean(node && node.textContent === text);
  }, { timeout: 20000 }, expectedText);
}

async function readEntryState(page) {
  return page.evaluate(async () => {
    const api = window.PluginEntry;
    const state = api.stateStore ? await api.stateStore.loadPluginState('isekai.plugin-manager') : null;
    const sources = api.sourceStore ? await api.sourceStore.list() : [];
    const cards = Array.from(document.querySelectorAll('#isekai-plugin-body .plugin-card')).map((card) => ({
      id: card.dataset.pluginId,
      status: (card.querySelector('.plugin-status') || {}).textContent || '',
      buttons: Array.from(card.querySelectorAll('.plugin-actions button')).map((b) => b.textContent),
    }));
    const errorNode = document.querySelector('#isekai-plugin-body .plugin-error');
    const hintNode = document.getElementById('isekai-plugin-store-hint');
    return {
      state,
      sourceCount: sources.length,
      cards,
      error: errorNode ? { text: errorNode.textContent, code: errorNode.dataset.code || '' } : null,
      hint: hintNode && !hintNode.hidden ? hintNode.textContent : null,
      list: api.manager.list(),
      iframes: document.querySelectorAll('#isekai-plugin-host iframe').length,
      notice: (() => { const n = document.querySelector('#isekai-plugin-host .plugin-notice'); return n ? n.textContent : null; })(),
      persistence: api.persistence,
    };
  });
}

async function lastEventPayload(page, pluginId) {
  return page.evaluate((id) => {
    const plugin = window.PluginEntry.manager.get(id);
    return plugin && plugin.lastEvent ? plugin.lastEvent : null;
  }, pluginId);
}

/* ---------------------------------------------------------------- phase A */

async function runPhaseA(localStore) {
  const harness = path.join(TMP, 'entry-harness.html');
  fs.writeFileSync(harness, harnessHtml(), 'utf8');

  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: 'new',
    args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 480, height: 900, deviceScaleFactor: 1 });
  const errors = collectErrors(page);
  try {
    await page.goto(pathToFileURL(harness).href + '?' + localStore.query(''), { waitUntil: 'load', timeout: 60000 });
    await waitEntry(page);

    /* 1. auto-mount + closed-by-default panel */
    const mount = await page.evaluate(() => {
      const root = document.getElementById('isekai-plugin-entry');
      const toggle = document.getElementById('isekai-plugin-toggle');
      const panel = document.getElementById('isekai-plugin-panel');
      const api = window.PluginEntry;
      return {
        hasRoot: Boolean(root),
        rootParent: root && root.parentNode ? root.parentNode.tagName : null,
        hasToggle: Boolean(toggle),
        toggleText: toggle ? toggle.textContent : '',
        hasPanel: Boolean(panel),
        panelHidden: panel ? panel.hidden : null,
        booted: Boolean(api && api.__booted),
        initialized: Boolean(api && api.initialized),
        stateStore: Boolean(api && api.stateStore && typeof api.stateStore.loadPluginState === 'function' && typeof api.stateStore.savePluginState === 'function'),
        stateStoreIsCompatAdapter: Boolean(window.Store && window.Store.adapter === api.stateStore),
        sourceStore: Boolean(api && api.sourceStore && typeof api.sourceStore.get === 'function'),
        persistence: api ? api.persistence : null,
        contextAi: api ? api.context.capabilities.ai : null,
        contextPlugins: api ? api.context.capabilities.plugins : null,
        runtimeMode: api ? api.context.mode : null,
        runtimePlugins: window.__isekaiRuntime ? window.__isekaiRuntime.capabilities.plugins : null,
        hintHidden: (() => { const h = document.getElementById('isekai-plugin-store-hint'); return h ? h.hidden : null; })(),
        cardCount: document.querySelectorAll('#isekai-plugin-body .plugin-card').length,
      };
    });
    assert.equal(mount.hasRoot, true, 'plugin panel root missing');
    assert.equal(mount.rootParent, 'BODY', 'panel root should be mounted on body');
    assert.equal(mount.hasToggle, true, 'plugin toggle missing');
    assert.equal(mount.hasPanel, true, 'plugin panel missing');
    assert.equal(mount.panelHidden, true, 'panel should start hidden');
    assert.equal(mount.booted, true);
    assert.equal(mount.initialized, true);
    assert.equal(mount.stateStore, true, 'plugin_state store not resolved');
    assert.equal(mount.stateStoreIsCompatAdapter, true, 'plugin_state should go through window.Store.adapter');
    assert.equal(mount.sourceStore, true);
    assert.equal(mount.persistence.persistent, true, JSON.stringify(mount.persistence));
    assert.equal(mount.hintHidden, true, 'no non-persistent hint expected on v6 local mode');
    assert.equal(mount.contextAi, false, 'AI must stay off for plugins');
    assert.equal(mount.contextPlugins, true);
    assert.equal(mount.runtimeMode, 'local');
    assert.equal(mount.runtimePlugins, true, 'runtime capabilities.plugins should reflect the loaded entry');

    await openPanel(page);

    /* 2. bad manifest: rejected before any confirm dialog / persistence */
    await importFiles(page, 'bad.manifest.json', 'plugin.js');
    await waitError(page, 'VALIDATION_FAILED');
    await waitConfirmGone(page);
    let snap = await readEntryState(page);
    assert.equal(snap.error.code, 'VALIDATION_FAILED');
    assert.ok(snap.error.text.indexOf('/id') >= 0, 'bad manifest error should name /id: ' + snap.error.text);
    assert.ok(snap.error.text.indexOf('/permissions') >= 0, 'bad manifest error should name /permissions: ' + snap.error.text);
    assert.equal(snap.cards.length, 0);
    assert.equal(snap.list.length, 0);
    assert.equal(snap.sourceCount, 0, 'bad manifest must not be written to the source store');
    assert.equal(snap.state, null, 'bad manifest must not write plugin_state');

    /* 3. malformed JSON: also rejected, no dialog */
    await importFiles(page, 'not-json.manifest.json', 'plugin.js');
    await waitError(page, 'manifest is not valid JSON');
    await waitConfirmGone(page);
    snap = await readEntryState(page);
    assert.equal(snap.error.code, 'VALIDATION_FAILED');
    assert.equal(snap.cards.length, 0);
    assert.equal(snap.list.length, 0);
    assert.equal(snap.sourceCount, 0);

    /* 4. permission refusal: dialog lists permissions, cancel refuses install */
    await importFiles(page, 'valid.manifest.json', 'plugin.js');
    await waitConfirm(page);
    const confirmInfo = await page.evaluate(() => {
      const dialog = document.getElementById('isekai-plugin-confirm');
      const text = dialog ? dialog.textContent : '';
      const approve = dialog ? dialog.querySelector('[data-action="approve"]') : null;
      return {
        text,
        approveText: approve ? approve.textContent : '',
        focused: Boolean(approve && document.activeElement === approve),
      };
    });
    assert.equal(confirmInfo.approveText, '允许并安装');
    assert.equal(confirmInfo.focused, true, 'approve button should receive focus');
    for (const needle of ['示例插件', 'example.plugin', 'read:session', 'read:history', 'write:ui', 'storage', 'network', 'https://example.com', 'GET', '4.0 KiB', 'sandbox iframe', 'AI']) {
      assert.ok(confirmInfo.text.indexOf(needle) >= 0, 'confirm dialog should mention ' + needle + ': ' + confirmInfo.text);
    }
    await settleConfirm(page, 'cancel');
    await waitError(page, 'PERMISSION_DENIED');
    snap = await readEntryState(page);
    assert.equal(snap.error.code, 'PERMISSION_DENIED');
    assert.equal(snap.cards.length, 0, 'refused plugin must not be installed');
    assert.equal(snap.list.length, 0);
    assert.equal(snap.sourceCount, 0, 'refused plugin must not be written to the source store');
    assert.equal(snap.state, null, 'refused plugin must not write plugin_state');

    /* 5. install: approve -> card installed but not yet running */
    await importFiles(page, 'valid.manifest.json', 'plugin.js');
    await waitConfirm(page);
    await settleConfirm(page, 'approve');
    await waitCardStatus(page, 'example.plugin', '未启用');
    snap = await readEntryState(page);
    assert.equal(snap.cards.length, 1);
    assert.deepEqual(snap.cards[0].buttons, ['启用', '卸载']);
    assert.equal(snap.error, null, 'successful install should clear the error');
    assert.equal(snap.iframes, 0, 'installing must not start the plugin');
    assert.equal(snap.state.state.plugins.length, 1);
    assert.equal(snap.state.state.plugins[0].manifest.id, 'example.plugin');
    assert.equal(snap.state.state.plugins[0].enabled, false);
    assert.equal(snap.state.state.plugins[0].code, undefined, 'plugin_state must not contain plugin source');
    const sourceAfterInstall = await page.evaluate(async () => {
      const source = await window.PluginEntry.sourceStore.get('example.plugin');
      return { code: source ? source.code : null, manifest: source ? source.manifest : null };
    });
    assert.ok(sourceAfterInstall.code && sourceAfterInstall.code.indexOf('isekaiPlugin') >= 0, 'source store should hold the plugin code');
    assert.equal(sourceAfterInstall.manifest.id, 'example.plugin');
    assert.equal(await page.evaluate(() => window.PluginEntry.sourceScope()), 'local',
      'local mode should scope plugin sources to the local profile');

    /* 6. enable: sandbox iframe starts and every capability goes through the host */
    await clickCardAction(page, 'example.plugin', 0);
    await waitCardStatus(page, 'example.plugin', '已启用');
    await waitPluginResult(page, 'example.plugin');
    await waitNotice(page, '示例插件已就绪');
    const resultEvent = await lastEventPayload(page, 'example.plugin');
    assert.equal(resultEvent.method, 'plugin.result', 'plugin failed: ' + JSON.stringify(resultEvent));
    const payload = resultEvent.payload;
    assert.equal(payload.ctx.mode, 'local');
    assert.equal(payload.ctx.capabilities.plugins, true);
    assert.equal(payload.ctx.capabilities.ai, false, 'plugins must not get the AI facade');
    assert.equal(payload.ctx.apiVersion, 1);
    assert.equal(payload.session.active, true);
    assert.equal(payload.session.world, 'magic');
    assert.equal(payload.session.year, 7);
    assert.equal(payload.session.eventsPlayed, 12);
    assert.equal(payload.session.rootId, 1000001);
    assert.equal(payload.session.finished, false);
    assert.equal(payload.session.attrs.str, 11);
    assert.deepEqual(payload.session.resources, { energy: 4 },
      'session.get should expose a sanitized copy of E2 resources');
    assert.equal(payload.session.hasSavedRun, true);
    assert.equal(payload.history.total, 3);
    assert.equal(payload.history.offset, 0);
    assert.equal(payload.history.limit, 2);
    assert.equal(payload.history.items.length, 2);
    assert.equal(payload.history.items[0].eventId, 1001);
    assert.equal(payload.history.items[0].year, 3);
    assert.equal(payload.history.items[0].content, '初入异世界');
    assert.equal(payload.history.items[0].delta, '力量+1');
    assert.equal(payload.history.items[1].eventId, 1002);
    assert.equal(payload.storageBefore.value, null, 'fresh plugin storage starts empty');
    assert.deepEqual(payload.storage, { key: 'counter', value: { n: 1 } });
    assert.equal(payload.netDenied, 'PLUGIN_NETWORK_DENIED', 'undeclared origin must be denied before any fetch');
    snap = await readEntryState(page);
    assert.equal(snap.iframes, 1, 'enabled plugin should run in exactly one sandbox iframe');
    assert.equal(snap.notice, '示例插件已就绪');
    assert.equal(snap.cards[0].status, '已启用');
    assert.equal(snap.state.state.plugins[0].enabled, true, 'enabled flag should persist to plugin_state');
    assert.deepEqual(snap.state.state.plugins[0].storage, { counter: { n: 1 } },
      'plugin storage should persist into plugin_state');

    const iframeInfo = await page.evaluate(() => {
      const iframe = document.querySelector('#isekai-plugin-host iframe');
      if (!iframe) return null;
      const style = iframe.getAttribute('style') || '';
      return {
        sandbox: iframe.getAttribute('sandbox'),
        allow: iframe.getAttribute('allow'),
        srcdoc: Boolean(iframe.getAttribute('srcdoc')),
        style,
      };
    });
    assert.equal(iframeInfo.sandbox, 'allow-scripts', 'plugin iframe must only get allow-scripts');
    assert.equal(iframeInfo.allow, '');
    assert.equal(iframeInfo.srcdoc, true);

    /* 7. disable: iframe stops, notice clears, plugin_state records disabled */
    await clickCardAction(page, 'example.plugin', 0);
    await waitCardStatus(page, 'example.plugin', '未启用');
    snap = await readEntryState(page);
    assert.equal(snap.iframes, 0, 'disable must remove the plugin iframe');
    assert.equal(snap.notice, null, 'disable should clear plugin notices');
    assert.equal(snap.cards[0].status, '未启用');
    assert.equal(snap.state.state.plugins[0].enabled, false);

    /* 8. re-enable, then reload: plugin_state + source store + auto-resume */
    await clickCardAction(page, 'example.plugin', 0);
    await waitCardStatus(page, 'example.plugin', '已启用');
    await waitNotice(page, '示例插件已就绪');
    assert.equal((await readEntryState(page)).iframes, 1);

    await page.reload({ waitUntil: 'load', timeout: 60000 });
    await waitEntry(page);
    await waitCardStatus(page, 'example.plugin', '已启用');
    await waitPluginResult(page, 'example.plugin');
    await waitNotice(page, '示例插件已就绪');
    const reloadResult = await lastEventPayload(page, 'example.plugin');
    assert.deepEqual(reloadResult.payload.storageBefore, { key: 'counter', value: { n: 1 } },
      'plugin storage should survive reload/auto-resume');
    snap = await readEntryState(page);
    assert.equal(snap.cards.length, 1, 'installed plugin should be restored after reload');
    assert.equal(snap.cards[0].status, '已启用', 'enabled plugin should auto-resume after reload');
    assert.equal(snap.iframes, 1, 'auto-resumed plugin should have a running iframe');
    assert.equal(snap.notice, '示例插件已就绪');
    assert.equal(snap.list[0].enabled, true);
    assert.equal(snap.error, null);
    const codeAfterReload = await page.evaluate(async () => {
      const plugin = window.PluginEntry.manager.get('example.plugin');
      const source = await window.PluginEntry.sourceStore.get('example.plugin');
      return { code: plugin ? plugin.code : null, sourceCode: source ? source.code : null };
    });
    assert.ok(codeAfterReload.code && codeAfterReload.code.indexOf('isekaiPlugin') >= 0, 'restore should reload code from the source store');
    assert.equal(codeAfterReload.code, codeAfterReload.sourceCode);

    /* 9. uninstall: state + source + iframe all cleared, survives reload */
    await openPanel(page);
    await clickCardAction(page, 'example.plugin', 1);
    await waitCardGone(page, 'example.plugin');
    snap = await readEntryState(page);
    assert.equal(snap.cards.length, 0);
    assert.equal(snap.list.length, 0);
    assert.equal(snap.sourceCount, 0, 'uninstall should delete the plugin source');
    assert.equal(snap.iframes, 0);
    assert.equal(snap.notice, null);
    assert.deepEqual(snap.state.state.plugins, []);

    await page.reload({ waitUntil: 'load', timeout: 60000 });
    await waitEntry(page);
    snap = await readEntryState(page);
    assert.equal(snap.cards.length, 0, 'uninstall should persist across reload');
    assert.equal(snap.list.length, 0);
    assert.equal(snap.sourceCount, 0);

    /* 10. stale ?store=v1 resolves to local; plugin_state has no legacy fallback */
    const v1Page = await browser.newPage();
    const v1Errors = collectErrors(v1Page);
    await v1Page.goto(pathToFileURL(harness).href + '?' + localStore.query('store=v1'), { waitUntil: 'load', timeout: 60000 });
    await waitEntry(v1Page);
    const v1State = await v1Page.evaluate(() => {
      const hint = document.getElementById('isekai-plugin-store-hint');
      return {
        persistent: window.PluginEntry.persistence.persistent,
        reason: window.PluginEntry.persistence.reason,
        hint: hint && !hint.hidden ? hint.textContent : null,
        cards: document.querySelectorAll('#isekai-plugin-body .plugin-card').length,
        mode: window.PluginEntry.context.mode,
        resolved: window.IsekaiStoreMode.resolve(),
      };
    });
    assert.equal(v1State.resolved, 'local', '?store=v1 must resolve to local mode');
    assert.equal(v1State.mode, 'local', 'stale v1 harness runs on the local v6 runtime');
    assert.equal(v1State.persistent, true, 'v6 LocalSqliteStore persists plugin_state');
    assert.equal(v1State.hint, null, 'no legacy non-persistent hint should appear');
    assert.equal(v1State.cards, 0, 'uninstalled plugin_state remains empty');
    assert.equal(v1Errors.length, 0, 'Phase A (?store=v1) page errors: ' + v1Errors.join(' | '));
    await v1Page.close();

    assert.equal(errors.length, 0, 'Phase A page errors: ' + errors.join(' | '));
    console.log(JSON.stringify({
      phase: 'entry-harness',
      fileProtocol: 'file://',
      mount,
      confirm: { focused: confirmInfo.focused, approveText: confirmInfo.approveText },
      v1Resolved: v1State.resolved,
      v1PersistenceHint: v1State.hint,
      pluginResult: {
        mode: payload.ctx.mode,
        session: payload.session,
        history: payload.history,
        storage: payload.storage,
        netDenied: payload.netDenied,
      },
      errors,
    }, null, 2));
    console.log('PLUGIN ENTRY HARNESS PASS');
  } catch (e) {
    console.error('PHASE A DEBUG errors:', errors);
    try { console.error('PHASE A DEBUG body:', await page.evaluate(() => document.body.innerText)); } catch (inner) { /* ignore */ }
    throw e;
  } finally {
    await browser.close();
  }
}

/* ---------------------------------------------------------------- phase B */

async function runPhaseB(localStore) {
  const realDir = path.join(TMP, 'real-entry');
  fs.mkdirSync(realDir, { recursive: true });
  const realEntry = path.join(realDir, 'index.html');
  const indexSource = fs.readFileSync(path.join(WEB, 'index.html'), 'utf8');
  const indexHasPluginTags = indexSource.indexOf('plugins/plugin-entry.js') >= 0;
  if (process.env.PLUGIN_ENTRY_REQUIRE_INDEX === '1' && !indexHasPluginTags) {
    throw new Error('web/index.html does not include the plugin scripts; add the four <script> tags before </body> (see web/plugins/README.md)');
  }
  fs.writeFileSync(realEntry, buildRealEntryHtml(), 'utf8');

  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: 'new',
    args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 480, height: 900, deviceScaleFactor: 1 });
  const errors = collectErrors(page);
  try {
    await page.goto(pathToFileURL(realEntry).href + '?' + localStore.query(''), { waitUntil: 'load', timeout: 60000 });
    await waitEntry(page, 90000);

    /* 1. auto-mount on the real page, without blocking the existing UI */
    const mount = await page.evaluate(() => {
      const rect = (node) => {
        if (!node) return null;
        const r = node.getBoundingClientRect();
        return { top: r.top, left: r.left, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
      };
      const root = document.getElementById('isekai-plugin-entry');
      const toggle = document.getElementById('isekai-plugin-toggle');
      const panel = document.getElementById('isekai-plugin-panel');
      const mute = document.getElementById('btn-mute');
      const t = rect(toggle);
      const m = rect(mute);
      const overlap = Boolean(t && m && t.left < m.right && t.right > m.left && t.top < m.bottom && t.bottom > m.top);
      const api = window.PluginEntry;
      return {
        hasRoot: Boolean(root),
        rootParent: root && root.parentNode ? root.parentNode.tagName : null,
        inApp: Boolean(root && document.getElementById('app') && document.getElementById('app').contains(root)),
        hasToggle: Boolean(toggle),
        toggleRect: t,
        muteRect: m,
        overlap,
        viewport: { w: window.innerWidth, h: window.innerHeight },
        panelHidden: panel ? panel.hidden : null,
        appPresent: Boolean(document.getElementById('app')),
        homeActive: Boolean(document.querySelector('#screen-home.active')),
        storeOpen: Boolean(window.Store && window.Store.getStatus && window.Store.getStatus().status === 'open'),
        stateStore: Boolean(api && api.stateStore && typeof api.stateStore.loadPluginState === 'function' && typeof api.stateStore.savePluginState === 'function'),
        persistence: api ? api.persistence : null,
        restoreError: api ? api.restoreError : 'missing',
        contextAi: api ? api.context.capabilities.ai : null,
        contextPlugins: api ? api.context.capabilities.plugins : null,
        runtimeAi: window.__isekaiRuntime ? window.__isekaiRuntime.capabilities.ai : null,
        runtimePlugins: window.__isekaiRuntime ? window.__isekaiRuntime.capabilities.plugins : null,
        appHook: Boolean(window.__isekai),
      };
    });
    assert.equal(mount.hasRoot, true, 'plugin root missing on the real entry');
    assert.equal(mount.rootParent, 'BODY');
    assert.equal(mount.inApp, false, 'plugin root should live outside #app');
    assert.equal(mount.hasToggle, true);
    assert.equal(mount.panelHidden, true);
    assert.equal(mount.overlap, false, 'plugin toggle must not overlap the mute button');
    assert.ok(mount.toggleRect && mount.toggleRect.left >= 0 && mount.toggleRect.top >= 0, 'toggle rect should be on screen');
    assert.ok(mount.toggleRect.right <= mount.viewport.w && mount.toggleRect.bottom <= mount.viewport.h, 'toggle rect should be inside the viewport');
    assert.equal(mount.appPresent, true);
    assert.equal(mount.homeActive, true, 'home screen should still be the active screen');
    assert.equal(mount.storeOpen, true, 'StorePort should be open on the real entry');
    assert.equal(mount.stateStore, true, 'plugin_state store missing on the real entry');
    assert.equal(mount.persistence.persistent, true, JSON.stringify(mount.persistence));
    assert.equal(mount.restoreError, null, 'restore should not fail on first load');
    assert.equal(mount.contextAi, false, 'AI must stay off for plugins');
    assert.equal(mount.contextPlugins, true);
    assert.equal(mount.runtimeAi, false);
    assert.equal(mount.runtimePlugins, true, 'runtime capabilities.plugins should reflect the loaded entry');
    assert.equal(mount.appHook, true, 'app e2e hook window.__isekai missing');

    /* 2. install + enable through the real page UI */
    await openPanel(page);
    await importFiles(page, 'real.manifest.json', 'real.plugin.js');
    await waitConfirm(page);
    const dialogText = await page.evaluate(() => {
      const dialog = document.getElementById('isekai-plugin-confirm');
      return dialog ? dialog.textContent : '';
    });
    assert.ok(dialogText.indexOf('真实入口示例') >= 0, 'confirm dialog should show the plugin name');
    assert.ok(dialogText.indexOf('read:session') >= 0, 'confirm dialog should list read:session');
    await settleConfirm(page, 'approve');
    await waitCardStatus(page, 'real.entry.plugin', '未启用');
    await clickCardAction(page, 'real.entry.plugin', 0);
    await waitCardStatus(page, 'real.entry.plugin', '已启用');
    await waitPluginResult(page, 'real.entry.plugin');
    await waitNotice(page, '真实入口插件已就绪');
    const realResult = await lastEventPayload(page, 'real.entry.plugin');
    assert.equal(realResult.method, 'plugin.result', 'real-entry plugin failed: ' + JSON.stringify(realResult));
    assert.equal(realResult.payload.ctx.mode, 'local');
    assert.equal(realResult.payload.ctx.capabilities.plugins, true);
    assert.equal(realResult.payload.ctx.capabilities.ai, false);
    assert.equal(realResult.payload.session.active, false, 'no life is active before starting a game');
    assert.equal(realResult.payload.session.world, null);
    let snap = await readEntryState(page);
    assert.equal(snap.cards.length, 1);
    assert.equal(snap.iframes, 1, 'plugin should run in a sandbox iframe inside the real page');
    assert.equal(snap.state.state.plugins[0].enabled, true);

    /* 3. the game UI still works with the plugin panel mounted */
    await closePanel(page);
    await page.click('#btn-enter');
    await page.waitForFunction(() => Boolean(document.querySelector('#screen-world.active')), { timeout: 5000 });
    await page.click('#screen-world [data-back="home"]');
    await page.waitForFunction(() => Boolean(document.querySelector('#screen-home.active')), { timeout: 5000 });

    /* 3b. start a real life: session.get now returns the live, sanitized snapshot */
    await page.click('#btn-enter');
    await page.click('.world-card[data-world="magic"]');
    await page.waitForSelector('.talent-card', { timeout: 5000 });
    for (let i = 0; i < 3; i++) {
      const card = await page.$('#talent-list .talent-card:not(.selected)');
      if (!card) break;
      await card.click();
    }
    await page.click('#btn-talent-submit');
    await page.waitForFunction(() => Boolean(document.querySelector('#screen-attrs.active')), { timeout: 5000 });
    await page.click('#btn-attrs-ok');
    await page.waitForFunction(() => Boolean(document.querySelector('#screen-play.active')), { timeout: 5000 });
    await openPanel(page);
    await clickCardAction(page, 'real.entry.plugin', 0); // disable
    await waitCardStatus(page, 'real.entry.plugin', '未启用');
    await clickCardAction(page, 'real.entry.plugin', 0); // re-enable while a life is active
    await waitCardStatus(page, 'real.entry.plugin', '已启用');
    await page.waitForFunction(() => {
      const plugin = window.PluginEntry.manager.get('real.entry.plugin');
      return Boolean(plugin && plugin.lastEvent && plugin.lastEvent.method === 'plugin.result' &&
        plugin.lastEvent.payload && plugin.lastEvent.payload.session &&
        plugin.lastEvent.payload.session.active === true);
    }, { timeout: 30000 });
    const activeResult = await lastEventPayload(page, 'real.entry.plugin');
    assert.equal(activeResult.method, 'plugin.result');
    assert.equal(activeResult.payload.session.active, true, 'active life should be visible through session.get');
    assert.equal(activeResult.payload.session.world, 'magic');
    assert.equal(typeof activeResult.payload.session.year, 'number');
    assert.ok(activeResult.payload.session.eventsPlayed >= 1, 'eventsPlayed should be a positive number');
    assert.ok(activeResult.payload.session.attrs && typeof activeResult.payload.session.attrs.str === 'number', 'attrs should be a sanitized numeric copy');
    assert.equal(activeResult.payload.session.hasSavedRun, true, 'an active run should be saved after starting a life');
    await closePanel(page);

    /* 4. reload the real entry: installed + enabled plugin auto-resumes */
    await page.reload({ waitUntil: 'load', timeout: 60000 });
    await waitEntry(page, 90000);
    await waitCardStatus(page, 'real.entry.plugin', '已启用');
    await waitPluginResult(page, 'real.entry.plugin');
    await waitNotice(page, '真实入口插件已就绪');
    snap = await readEntryState(page);
    assert.equal(snap.cards.length, 1, 'plugin should be restored on the real entry after reload');
    assert.equal(snap.cards[0].status, '已启用');
    assert.equal(snap.iframes, 1, 'auto-resumed plugin should be running after reload');
    assert.equal(snap.state.state.plugins[0].enabled, true);
    assert.equal(snap.error, null);

    /* 5. uninstall on the real entry, then confirm the list stays empty */
    await openPanel(page);
    await clickCardAction(page, 'real.entry.plugin', 1);
    await waitCardGone(page, 'real.entry.plugin');
    snap = await readEntryState(page);
    assert.equal(snap.cards.length, 0);
    assert.equal(snap.sourceCount, 0);
    assert.equal(snap.iframes, 0);
    assert.deepEqual(snap.state.state.plugins, []);

    await page.reload({ waitUntil: 'load', timeout: 60000 });
    await waitEntry(page, 90000);
    snap = await readEntryState(page);
    assert.equal(snap.cards.length, 0, 'uninstall should persist on the real entry');
    assert.equal(snap.list.length, 0);
    assert.equal(snap.sourceCount, 0);

    assert.equal(errors.length, 0, 'Phase B page errors: ' + errors.join(' | '));
    console.log(JSON.stringify({
      phase: 'real-entry',
      fileProtocol: 'file://',
      indexHasPluginTags,
      mount,
      pluginResult: {
        mode: realResult.payload.ctx.mode,
        session: realResult.payload.session,
      },
      activeSession: activeResult.payload.session,
      errors,
    }, null, 2));
    if (!indexHasPluginTags) {
      console.log('NOTE: web/index.html has no plugin scripts yet; this phase injected the four tags into the _tmp copy. Add them to index.html before </body> (see web/plugins/README.md).');
    }
    console.log('PLUGIN ENTRY REAL PAGE PASS');
  } catch (e) {
    console.error('PHASE B DEBUG errors:', errors);
    try { console.error('PHASE B DEBUG body:', await page.evaluate(() => document.body.innerText)); } catch (inner) { /* ignore */ }
    throw e;
  } finally {
    await browser.close();
  }
}

/* -------------------------------------------------------------------- main */

async function main() {
  fs.mkdirSync(TMP, { recursive: true });
  writeFixtures();
  const localStore = await startLocalStore({ name: 'plugin-entry' });
  await runPhaseA(localStore);
  await runPhaseB(localStore);
  console.log('PLUGIN ENTRY TEST PASS');
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
});
