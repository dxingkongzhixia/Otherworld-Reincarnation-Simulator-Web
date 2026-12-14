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

  await page.goto(PAGE, { waitUntil: 'load' });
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

  const active = async () => page.$eval('.screen.active', (el) => el.id).catch(() => 'none');
  assert.equal(await active(), 'screen-home');
  await page.click('#btn-enter');
  await page.click('.world-card[data-world="magic"]');
  await sleep(200);
  await page.click('#btn-attrs-ok');
  await sleep(200);
  const talent = await page.$('.talent-card');
  assert.ok(talent, 'fallback talents should render');
  await talent.click();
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
  console.log('FALLBACK MODE TEST PASS');
} finally {
  await browser.close();
}
