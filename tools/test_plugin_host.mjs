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

function pluginCode() {
  return `(async () => {
    const api = window.isekaiPlugin;
    const ctx = await api.request('runtime.getContext');
    const session = await api.request('session.get');
    const history = await api.request('history.list', { limit: 1 });
    const set = await api.request('storage.set', { key: 'k', value: { a: 1 } });
    const get = await api.request('storage.get', { key: 'k' });
    const scriptTag = '</script>';
    let quota = null;
    try { await api.request('storage.set', { key: 'big', value: 'x'.repeat(20000) }); }
    catch (e) { quota = e.code; }
    let unknown = null;
    try { await api.request('no.such.method', {}); }
    catch (e) { unknown = e.code; }
    const net = await api.request('net.request', { url: 'https://example.com/data', method: 'GET' });
    let denied = null;
    try { await api.request('net.request', { url: 'https://evil.example/x', method: 'GET' }); }
    catch (e) { denied = e.code; }
    await api.request('ui.notify', { text: 'hello from plugin' });
    parent.postMessage({ v: 1, channel: 'isekai-plugin', type: 'event', method: 'plugin.result', payload: { ctx, session, history, set, get, quota, unknown, net, denied, scriptTag } }, '*');
  })().catch((e) => {
    parent.postMessage({ v: 1, channel: 'isekai-plugin', type: 'event', method: 'plugin.error', payload: { message: e.message, code: e.code } }, '*');
  });`;
}

function harnessHtml(hostCode) {
  const safeHost = hostCode.replace(/<\/script>/gi, '<\\/script>');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>P8 plugin host</title></head>
<body><div id="plugin-container"></div><pre id="out">running</pre>
<script>${safeHost}</script>
<script>
(() => {
  const manifest = {
    id: 'example.plugin', name: 'Example', version: '1.0.0', apiVersion: 1,
    entry: 'plugin.js',
    permissions: ['read:session', 'read:history', 'write:ui', 'storage', 'network'],
    network: { domains: ['https://example.com'], methods: ['GET'] },
    storage: { quotaBytes: 10000 },
  };
  const code = ${JSON.stringify(pluginCode()).replace(/<\/script/gi, '<\\/script')};
  const host = new PluginHost({
    manifest,
    code,
    container: document.getElementById('plugin-container'),
    context: {
      mode: 'standalone', apiVersion: 1, clientVersion: '0.2.0',
      capabilities: { plugins: true, remoteStore: false },
    },
    getSession: async () => ({ world: 'magic', year: 5 }),
    listHistory: async () => [{ id: 'event-1' }],
    fetchImpl: async (url) => ({ status: 200, text: async () => 'net:' + url }),
    onEvent: (event) => {
      if (event.method === 'plugin.result') {
        const result = {
          ok: true,
          ctx: event.payload.ctx,
          session: event.payload.session,
          history: event.payload.history,
          storage: event.payload.get,
          quota: event.payload.quota,
          unknown: event.payload.unknown,
          net: event.payload.net,
          denied: event.payload.denied,
          scriptTag: event.payload.scriptTag,
          notice: document.querySelector('#plugin-container .plugin-notice')?.textContent || '',
        };
        window.__RESULT__ = result;
        window.__DONE__ = true;
        document.getElementById('out').textContent = JSON.stringify(result, null, 2);
      }
      if (event.method === 'plugin.error') {
        window.__RESULT__ = { ok: false, error: event.payload };
        window.__DONE__ = true;
        document.getElementById('out').textContent = JSON.stringify(window.__RESULT__, null, 2);
      }
    },
  });
  host.start().catch((e) => {
    window.__RESULT__ = { ok: false, error: e.message, code: e.code };
    window.__DONE__ = true;
    document.getElementById('out').textContent = JSON.stringify(window.__RESULT__, null, 2);
  });
})();
</script></body></html>`;
}

async function main() {
  fs.mkdirSync(TMP, { recursive: true });
  const hostCode = fs.readFileSync(path.join(ROOT, 'web', 'plugins', 'plugin-host.js'), 'utf8');
  const harness = path.join(TMP, 'harness.html');
  fs.writeFileSync(harness, harnessHtml(hostCode), 'utf8');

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
    try {
      await page.waitForFunction('window.__DONE__ === true', { timeout: 20000 });
    } catch (e) {
      console.log('DEBUG body:', await page.evaluate(() => document.body.innerText));
      console.log('DEBUG result:', await page.evaluate(() => window.__RESULT__));
      console.log('DEBUG errors:', errors);
      throw e;
    }
    const result = await page.evaluate(() => window.__RESULT__);
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.ctx.mode, 'standalone');
    assert.equal(result.ctx.capabilities.plugins, true);
    assert.equal(result.session.world, 'magic');
    assert.equal(result.history.length, 1);
    assert.deepEqual(result.storage.value, { a: 1 });
    assert.equal(result.quota, 'PLUGIN_QUOTA_EXCEEDED');
    assert.equal(result.unknown, 'PLUGIN_METHOD_UNSUPPORTED');
    assert.equal(result.net.status, 200);
    assert.equal(result.net.body, 'net:https://example.com/data');
    assert.equal(result.denied, 'PLUGIN_NETWORK_DENIED');
    assert.equal(result.scriptTag, '</script>', 'plugin source containing </script> must still load (srcdoc escaping)');
    assert.equal(result.notice, 'hello from plugin');
    assert.equal(errors.length, 0, errors.join(' | '));
    console.log(JSON.stringify({ result, errors, fileProtocol: 'file://' }, null, 2));
    console.log('PLUGIN HOST TEST PASS');
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
});
