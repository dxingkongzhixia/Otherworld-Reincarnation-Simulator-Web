import { CHROME, E2E_DEPS } from './paths.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = path.join(ROOT, '_tmp', 'p8-plugin');
const DEPS = E2E_DEPS;
const req = createRequire(path.join(DEPS, 'package.json'));
const puppeteer = req('puppeteer-core');

function harnessHtml(hostCode, managerCode) {
  const safeHost = hostCode.replace(/<\/script>/gi, '<\\/script>');
  const safeManager = managerCode.replace(/<\/script>/gi, '<\\/script>');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>P8 plugin manager UI</title></head>
<body><div id="plugin-list"></div><pre id="out">running</pre>
<script>${safeHost}</script>
<script>${safeManager}</script>
<script>
(() => {
  const manifest = {
    id: 'example.plugin', name: 'Example', version: '1.0.0', apiVersion: 1,
    entry: 'plugin.js', permissions: ['read:session', 'write:ui'],
  };
  const states = {};
  const store = {
    async savePluginState(id, state) { states[id] = JSON.parse(JSON.stringify(state)); },
    async loadPluginState(id) { return states[id] || null; },
  };
  const hosts = [];
  const manager = PluginManager.create({
    store,
    container: document.getElementById('plugin-list'),
    hostFactory: () => {
      const host = { started: 0, stopped: 0, async start() { this.started++; return this; }, stop() { this.stopped++; } };
      hosts.push(host);
      return host;
    },
  });
  (async () => {
    await manager.install({ manifest, code: '/* plugin */' });
    manager.mount(document.getElementById('plugin-list'));
    const card = () => document.querySelector('#plugin-list .plugin-card');
    const buttons = () => document.querySelectorAll('#plugin-list .plugin-actions button');
    buttons()[0].click();
    await new Promise((r) => setTimeout(r, 50));
    const enabledText = document.querySelector('.plugin-status').textContent;
    buttons()[0].click();
    await new Promise((r) => setTimeout(r, 50));
    const disabledText = document.querySelector('.plugin-status').textContent;
    buttons()[1].click();
    await new Promise((r) => setTimeout(r, 50));
    const result = {
      ok: enabledText === '已启用' && disabledText === '未启用' && document.querySelectorAll('.plugin-card').length === 0,
      enabledText, disabledText, cards: document.querySelectorAll('.plugin-card').length,
      started: hosts[0] && hosts[0].started, stopped: hosts[0] && hosts[0].stopped,
      saved: Object.keys(states).length,
    };
    window.__RESULT__ = result;
    window.__DONE__ = true;
    document.getElementById('out').textContent = JSON.stringify(result, null, 2);
  })().catch((e) => {
    window.__RESULT__ = { ok: false, error: e.message };
    window.__DONE__ = true;
    document.getElementById('out').textContent = JSON.stringify(window.__RESULT__, null, 2);
  });
})();
</script></body></html>`;
}

async function main() {
  fs.mkdirSync(TMP, { recursive: true });
  const hostCode = fs.readFileSync(path.join(ROOT, 'web', 'plugins', 'plugin-host.js'), 'utf8');
  const managerCode = fs.readFileSync(path.join(ROOT, 'web', 'plugins', 'plugin-manager.js'), 'utf8');
  const harness = path.join(TMP, 'manager-ui.html');
  fs.writeFileSync(harness, harnessHtml(hostCode, managerCode), 'utf8');
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: 'new',
    args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'],
  });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(pathToFileURL(harness).href, { waitUntil: 'load', timeout: 60000 });
    await page.waitForFunction('window.__DONE__ === true', { timeout: 60000 });
    const result = await page.evaluate(() => window.__RESULT__);
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.started, 1);
    assert.equal(result.stopped, 1);
    assert.ok(result.saved >= 1);
    assert.equal(errors.length, 0, errors.join(' | '));
    console.log(JSON.stringify({ result, errors, fileProtocol: 'file://' }, null, 2));
    console.log('PLUGIN MANAGER UI TEST PASS');
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
});
