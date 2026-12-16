import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CHROME, E2E_DEPS } from './paths.mjs';

const require = createRequire(path.join(E2E_DEPS, 'package.json'));
const puppeteer = require('puppeteer-core');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.dirname(HERE);
const PAGE = pathToFileURL(path.join(PROJECT, 'web', 'index.html')).href;
const PAGE_FAST = PAGE + '?fast=1';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--allow-file-access-from-files', '--no-sandbox', '--disable-gpu'],
});
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 480, height: 900, deviceScaleFactor: 1 });
  await page.setRequestInterception(true);
  page.on('request', (request) => {
    if (/\/web\/(data|assets)\//.test(request.url())) request.abort();
    else request.continue();
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));

  await page.goto(PAGE_FAST, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__ISEKAI_FALLBACK_MODE__, { timeout: 20000 });
  await page.waitForFunction(() => {
    const img = document.querySelector('.logo-img');
    return img && (img.dataset.fallback === '1' || img.naturalWidth > 0);
  }, { timeout: 15000 });
  const fallback = await page.evaluate(() => ({
    data: window.__ISEKAI_FALLBACK_MODE__.data,
    hasMagic: !!window.__WORLD_MAGIC__,
    hasXiuxian: !!window.__WORLD_XIUXIAN__,
    hasTalents: !!window.__TALENTS__,
    hasMeta: !!window.__META_DATA__,
    banner: !!document.getElementById('fallback-banner'),
    logoFallback: (() => {
      const img = document.querySelector('.logo-img');
      return img && img.dataset.fallback === '1' && img.src.indexOf('data:image/svg') === 0;
    })(),
  }));
  assert.ok(fallback.data.includes('magic'));
  assert.ok(fallback.data.includes('xiuxian'));
  assert.ok(fallback.hasMagic && fallback.hasXiuxian && fallback.hasTalents && fallback.hasMeta);
  assert.equal(fallback.banner, true);
  assert.equal(fallback.logoFallback, true);
  const fallbackTheme = await page.evaluate(() => {
    const html = document.documentElement;
    const btn = document.querySelector('#btn-enter');
    return {
      artReady: html.classList.contains('ui-art-ready'),
      homeTitle: getComputedStyle(document.querySelector('#screen-home'), '::before').content,
      enterLabel: getComputedStyle(btn, '::before').content,
      enterBox: (() => { const r = btn.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; })(),
    };
  });
  assert.equal(fallbackTheme.artReady, false, 'fallback mode must not set ui-art-ready (no font/texture requests)');
  assert.ok(fallbackTheme.homeTitle.includes('异世界转生模拟器'), JSON.stringify(fallbackTheme));
  assert.ok(fallbackTheme.enterLabel.includes('进入转生'), JSON.stringify(fallbackTheme));
  assert.ok(fallbackTheme.enterBox.w >= 200 && fallbackTheme.enterBox.h >= 46,
    'fallback menu button must be visible/clickable: ' + JSON.stringify(fallbackTheme.enterBox));

  const active = async () => page.$eval('.screen.active', (el) => el.id).catch(() => 'none');
  assert.equal(await active(), 'screen-home');
  await page.click('#btn-enter');
  await page.click('.world-card[data-world="magic"]');
  await sleep(200);
  assert.equal(await active(), 'screen-talents');
  const talent = await page.$('.talent-card');
  assert.ok(talent, 'fallback talents should render');
  await talent.click();
  await page.click('#btn-talent-submit');
  await sleep(200);
  assert.equal(await active(), 'screen-attrs');
  await page.click('#btn-attrs-ok');
  await sleep(250);
  assert.equal(await active(), 'screen-play');

  for (let i = 0; i < 20; i++) {
    const choice = await page.$('#choices button');
    if (choice) {
      await choice.click();
      await sleep(80);
      continue;
    }
    const disabled = await page.$eval('#btn-proceed', (b) => b.disabled).catch(() => true);
    if (disabled) break;
    await page.click('#btn-proceed');
    await sleep(80);
    if ((await active()) === 'screen-death') break;
  }
  await sleep(800);
  assert.equal(await active(), 'screen-death');
  assert.equal(errors.length, 0, errors.join(' | '));

  // ADR-0061: the v4 default must degrade to legacy v1 when its store cannot
  // open (IndexedDB unavailable), instead of leaving the page on a dead port.
  const noIdb = await browser.newPage();
  await noIdb.setViewport({ width: 480, height: 900, deviceScaleFactor: 1 });
  await noIdb.evaluateOnNewDocument(() => {
    try {
      Object.defineProperty(window, 'indexedDB', { configurable: true, get() { return undefined; } });
    } catch (e) { /* ignore: fallback assertion below will fail if this does not stick */ }
  });
  const noIdbErrors = [];
  noIdb.on('pageerror', (e) => noIdbErrors.push('pageerror: ' + e.message));
  await noIdb.goto(PAGE, { waitUntil: 'load' });
  await noIdb.waitForFunction(() => window.__dualWrite && window.__dualWrite.fellBack === true, { timeout: 30000 });
  // store-mode.js polls every 200ms and then remembers v1; wait for that write.
  await noIdb.waitForFunction(() => localStorage.getItem('isekai.store.mode') === 'v1', { timeout: 10000 });
  const v4Fallback = await noIdb.evaluate(() => ({
    mode: window.IsekaiStoreMode.resolve(),
    fellBack: window.__dualWrite.fellBack,
    mirror: window.__dualWrite.mirror,
    backend: window.Store.backend,
    screen: document.querySelector('.screen.active') && document.querySelector('.screen.active').id,
    remembered: localStorage.getItem('isekai.store.mode'),
  }));
  // The fallback remembered v1, so by the time the poller has written that the
  // resolver now reports v1; the v4 default was what got it into this path.
  assert.equal(v4Fallback.mode, 'v1', 'after the fallback the resolved mode is the remembered v1');
  assert.equal(v4Fallback.fellBack, true, 'unavailable IndexedDB must fall back to legacy');
  assert.equal(v4Fallback.mirror, false);
  assert.equal(v4Fallback.backend, 'local', 'the fallback runs on the legacy localStorage store');
  assert.equal(v4Fallback.screen, 'screen-home');
  assert.equal(v4Fallback.remembered, 'v1', 'the fallback must remember v1 so the next boot does not retry v4 forever');
  // The next bare boot must go straight to v1: no sql.js, no dual-write port.
  await noIdb.goto(PAGE, { waitUntil: 'load' });
  await noIdb.waitForFunction(() => window.Store && window.Store.getStatus().status === 'open', { timeout: 30000 });
  const secondBoot = await noIdb.evaluate(() => ({
    mode: window.IsekaiStoreMode.resolve(),
    backend: window.Store.backend,
    dual: typeof window.__dualWrite,
    hasSql: typeof window.initSqlJs !== 'undefined' || typeof window.BrowserSqliteStore !== 'undefined',
  }));
  assert.equal(secondBoot.mode, 'v1', 'the remembered rollback must win the next bare boot');
  assert.equal(secondBoot.backend, 'local');
  assert.equal(secondBoot.dual, 'undefined', 'no v4 port should be created after the fallback');
  assert.equal(secondBoot.hasSql, false, 'the next boot must not load sql.js');
  await noIdb.click('#btn-enter');
  await noIdb.click('.world-card[data-world="magic"]');
  await sleep(200);
  assert.equal(await noIdb.evaluate(() => document.querySelector('.screen.active').id), 'screen-talents');
  assert.equal(noIdbErrors.length, 0, noIdbErrors.join(' | '));
  await noIdb.close();

  console.log('FALLBACK MODE TEST PASS');
} finally {
  await browser.close();
}
