import { CHROME, E2E_DEPS } from './paths.mjs';
/**
 * P5 dual-write entry test: open web/index.html?dualwrite=1 in real Chrome,
 * start a run, and assert the opt-in observer mirrors the legacy store into
 * BrowserSqliteStore without snapshot diffs.
 */
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(path.join(E2E_DEPS, 'package.json'));
const puppeteer = require('puppeteer-core');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.dirname(HERE);
const PAGE = pathToFileURL(path.join(PROJECT, 'web', 'index.html')).href + '?dualwrite=1';
const DEFAULT_PAGE = pathToFileURL(path.join(PROJECT, 'web', 'index.html')).href;

function fail(message) {
  throw new Error(message);
}

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--allow-file-access-from-files', '--no-sandbox', '--disable-gpu'],
});

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 480, height: 900, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

  await page.goto(PAGE, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__dualWrite && window.__isekaiRuntime, { timeout: 20000 });
  await page.waitForFunction(() => window.Store && window.Store.getStatus && window.Store.getStatus().status === 'open', { timeout: 20000 }).catch(() => {});

  const wiring = await page.evaluate(() => ({
    storeIsDual: window.__isekaiRuntime.store === window.__dualWrite,
    storeStatus: window.Store && window.Store.getStatus ? window.Store.getStatus() : null,
    secondaryReady: window.__dualWrite.secondaryReady,
    observations: (window.__dualWriteObservations || []).length,
    lastError: window.__dualWrite.lastError,
  }));
  if (!wiring.storeIsDual) fail('Runtime store is not the dual-write port');
  if (!wiring.secondaryReady) fail('secondary BrowserSqliteStore did not open: ' + JSON.stringify(wiring));
  if (wiring.observations < 1) fail('no seed observation recorded: ' + JSON.stringify(wiring));

  const active = async () => page.$eval('.screen.active', (el) => el.id).catch(() => 'none');
  if ((await active()) !== 'screen-home') fail('did not start on home screen');
  await page.click('#btn-enter');
  await page.click('.world-card[data-world="xiuxian"]');
  await new Promise((r) => setTimeout(r, 200));
  await page.click('#btn-attrs-ok');
  await new Promise((r) => setTimeout(r, 200));
  await page.click('.talent-card');
  await new Promise((r) => setTimeout(r, 600));
  if ((await active()) !== 'screen-play') fail('did not reach screen-play');

  // Let queued compat writes flush.
  await page.evaluate(() => window.Store && window.Store.flush && window.Store.flush());
  await new Promise((r) => setTimeout(r, 500));

  const result = await page.evaluate(() => {
    const observations = window.__dualWriteObservations || [];
    const withDiffs = observations.filter((item) => item.valueDiffs && item.valueDiffs.length);
    return {
      total: observations.length,
      contexts: observations.map((item) => item.context),
      withDiffs: withDiffs.map((item) => ({ context: item.context, diffs: item.valueDiffs.slice(0, 5) })),
      coercions: observations.reduce((n, item) => n + (item.diffs || []).filter((d) => d.coercion).length, 0),
      secondaryReady: window.__dualWrite.secondaryReady,
      lastError: window.__dualWrite.lastError,
    };
  });

  if (!result.contexts.includes('checkpoint')) fail('no checkpoint observation: ' + JSON.stringify(result.contexts));
  if (result.withDiffs.length) fail('dual-write snapshot diffs: ' + JSON.stringify(result.withDiffs));
  if (!result.secondaryReady) fail('secondary became unavailable');
  if (result.lastError) fail('dual-write error: ' + JSON.stringify(result.lastError));
  if (errors.length) fail('page errors: ' + errors.join(' | '));

  console.log('contexts: ' + result.contexts.join(', ') + ' · coercions: ' + result.coercions);
  console.log('DUAL WRITE ENTRY TEST PASS');

  const normal = await browser.newPage();
  await normal.goto(DEFAULT_PAGE, { waitUntil: 'load' });
  await normal.waitForFunction(() => window.__isekaiRuntime && window.Store && window.Store.getStatus, { timeout: 20000 });
  const normalState = await normal.evaluate(() => ({
    hasDual: typeof window.__dualWrite !== 'undefined',
    hasSql: typeof window.BrowserSqliteStore !== 'undefined' || typeof window.initSqlJs !== 'undefined',
    backend: window.Store.getStatus().backend,
    status: window.Store.getStatus().status,
  }));
  await normal.close();
  if (normalState.hasDual) fail('default path enabled dual-write');
  if (normalState.hasSql) fail('default path loaded sql.js assets');
  if (normalState.backend !== 'local') fail('default path backend changed: ' + JSON.stringify(normalState));
  console.log('DEFAULT ENTRY TEST PASS');
} finally {
  await browser.close();
}
