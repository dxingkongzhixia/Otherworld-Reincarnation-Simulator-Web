import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CHROME, E2E_DEPS } from './paths.mjs';
import { startLocalStore } from './lib/test-local-store.mjs';

const require = createRequire(path.join(E2E_DEPS, 'package.json'));
const puppeteer = require('puppeteer-core');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.dirname(HERE);
const PAGE = pathToFileURL(path.join(PROJECT, 'web', 'index.html')).href;
const localStore = await startLocalStore({ name: 'resource-chain' });
const LOGO = path.join(PROJECT, 'web', 'assets', 'Game_logo.png');
const LOGO_BYTES = fs.readFileSync(LOGO);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CORS = { 'Access-Control-Allow-Origin': '*' };

async function openCase(browser, opts) {
  const version = 'test-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
  const page = await browser.newPage();
  await page.setViewport({ width: 480, height: 900, deviceScaleFactor: 1 });
  await page.evaluateOnNewDocument(() => {
    window.__ISEKAI_ASSET_SOURCES__ = { relay: 'https://relay.test', server: 'https://server.test' };
  });
  await page.setRequestInterception(true);
  const seen = { relay: 0, server: 0 };
  const state = { relayOk: opts.relayOk, serverOk: opts.serverOk };
  page.on('request', (request) => {
    const url = request.url();
    if (/\/web\/assets\/Game_logo\.png$/.test(url) && url.startsWith('file:')) {
      request.abort();
      return;
    }
    if (url === 'https://relay.test/assets/Game_logo.png') {
      seen.relay++;
      if (state.relayOk) request.respond({ status: 200, contentType: 'image/png', headers: CORS, body: LOGO_BYTES });
      else request.abort();
      return;
    }
    if (url === 'https://server.test/assets/Game_logo.png') {
      seen.server++;
      if (state.serverOk) request.respond({ status: 200, contentType: 'image/png', headers: CORS, body: LOGO_BYTES });
      else request.abort();
      return;
    }
    request.continue();
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(PAGE + '?' + localStore.query('assetVersion=' + version), { waitUntil: 'load' });
  await page.waitForFunction(() => window.IsekaiResources, { timeout: 20000 });
  return { page, seen, state, errors };
}

async function waitLogo(page) {
  await page.waitForFunction(() => {
    const img = document.querySelector('.loading-logo');
    return img && (img.dataset.fallback === '1' || img.naturalWidth > 0);
  }, { timeout: 15000 });
  return page.evaluate(() => {
    const img = document.querySelector('.loading-logo');
    return {
      src: img.src,
      source: img.dataset.resourceSource || null,
      fallback: img.dataset.fallback || null,
      naturalWidth: img.naturalWidth,
      banner: !!document.getElementById('fallback-banner'),
    };
  });
}

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--allow-file-access-from-files', '--no-sandbox', '--disable-gpu'],
});
try {
  const relay = await openCase(browser, { relayOk: true, serverOk: true });
  let state = await waitLogo(relay.page);
  assert.ok(relay.seen.relay >= 1, JSON.stringify(relay.seen));
  assert.equal(relay.seen.server, 0, JSON.stringify(relay.seen));
  assert.equal(state.source, 'relay');
  assert.equal(state.naturalWidth > 0, true);
  assert.equal(relay.errors.length, 0, relay.errors.join(' | '));
  await relay.page.close();

  const server = await openCase(browser, { relayOk: false, serverOk: true });
  state = await waitLogo(server.page);
  assert.ok(server.seen.relay >= 1, JSON.stringify(server.seen));
  assert.ok(server.seen.server >= 1, JSON.stringify(server.seen));
  assert.equal(state.source, 'server');
  assert.equal(state.naturalWidth > 0, true);
  assert.equal(server.errors.length, 0, server.errors.join(' | '));
  await server.page.close();

  const fallback = await openCase(browser, { relayOk: false, serverOk: false });
  state = await waitLogo(fallback.page);
  assert.equal(state.fallback, '1');
  assert.ok(state.src.startsWith('data:image/svg'), state.src);
  assert.equal(state.banner, true);
  assert.equal(fallback.errors.length, 0, fallback.errors.join(' | '));
  await fallback.page.close();

  // Cache persistence: first load from relay, then reload with relay/server unavailable.
  const cacheCase = await openCase(browser, { relayOk: true, serverOk: true });
  state = await waitLogo(cacheCase.page);
  assert.equal(state.source, 'relay');
  const version = await cacheCase.page.evaluate(() => window.IsekaiResources.assetVersion);
  await cacheCase.page.close();

  const cachedPage = await browser.newPage();
  await cachedPage.setViewport({ width: 480, height: 900, deviceScaleFactor: 1 });
  await cachedPage.evaluateOnNewDocument(() => {
    window.__ISEKAI_ASSET_SOURCES__ = { relay: 'https://relay.test', server: 'https://server.test' };
  });
  await cachedPage.setRequestInterception(true);
  const cachedSeen = { relay: 0, server: 0 };
  cachedPage.on('request', (request) => {
    const url = request.url();
    if (/\/web\/assets\/Game_logo\.png$/.test(url) && url.startsWith('file:')) { request.abort(); return; }
    if (url === 'https://relay.test/assets/Game_logo.png') { cachedSeen.relay++; request.abort(); return; }
    if (url === 'https://server.test/assets/Game_logo.png') { cachedSeen.server++; request.abort(); return; }
    request.continue();
  });
  await cachedPage.goto(PAGE + '?' + localStore.query('assetVersion=' + version), { waitUntil: 'load' });
  await cachedPage.waitForFunction(() => window.IsekaiResources, { timeout: 20000 });
  const cachedState = await waitLogo(cachedPage);
  assert.equal(cachedSeen.relay, 0, JSON.stringify(cachedSeen));
  assert.equal(cachedSeen.server, 0, JSON.stringify(cachedSeen));
  assert.equal(cachedState.source, 'cache');
  assert.equal(cachedState.naturalWidth > 0, true);
  await cachedPage.close();

  console.log('RESOURCE CHAIN TEST PASS');
} finally {
  await browser.close();
}
