import { CHROME, E2E_DEPS } from './paths.mjs';
/**
 * P5 dual-write entry test: open web/index.html?dualwrite=1 in real Chrome,
 * start a run, and assert the opt-in observer mirrors the legacy store into
 * BrowserSqliteStore without snapshot diffs.
 *
 * ADR-0061 (M6): `?dualwrite=1` stays the explicit observation mode (mirror
 * on), while the bare v4 default is now import-only (mirror off, secondary
 * detached after the one-time seed).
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
    mirror: window.__dualWrite.mirror,
    observations: (window.__dualWriteObservations || []).length,
    lastError: window.__dualWrite.lastError,
  }));
  if (!wiring.storeIsDual) fail('Runtime store is not the dual-write port');
  if (wiring.mirror !== true) fail('?dualwrite=1 must keep the observation mirror on: ' + JSON.stringify(wiring));
  if (!wiring.secondaryReady) fail('secondary BrowserSqliteStore did not open: ' + JSON.stringify(wiring));
  if (wiring.observations < 1) fail('no seed observation recorded: ' + JSON.stringify(wiring));

  const active = async () => page.$eval('.screen.active', (el) => el.id).catch(() => 'none');
  if ((await active()) !== 'screen-home') fail('did not start on home screen');
  await page.click('#btn-enter');
  await page.click('.world-card[data-world="xiuxian"]');
  await new Promise((r) => setTimeout(r, 200));
  for (let i = 0; i < 3; i++) {
    const card = await page.$('#talent-list .talent-card:not(.selected)');
    if (!card) break;
    await card.click();
    await new Promise((r) => setTimeout(r, 30));
  }
  await page.click('#btn-talent-submit');
  await new Promise((r) => setTimeout(r, 200));
  await page.click('#btn-attrs-ok');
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

  // ADR-0057: v4 is now the page default. `?store=v1` must stay the cheap legacy
  // path (no sql.js download at all), and a bare load must land on v4.
  const pinned = await browser.newPage();
  await pinned.goto(DEFAULT_PAGE + '?store=v1', { waitUntil: 'load' });
  await pinned.waitForFunction(() => window.__isekaiRuntime && window.Store && window.Store.getStatus, { timeout: 20000 });
  const pinnedState = await pinned.evaluate(() => ({
    hasDual: typeof window.__dualWrite !== 'undefined',
    hasSql: typeof window.BrowserSqliteStore !== 'undefined' || typeof window.initSqlJs !== 'undefined',
    backend: window.Store.getStatus().backend,
    status: window.Store.getStatus().status,
  }));
  await pinned.close();
  if (pinnedState.hasDual) fail('?store=v1 enabled dual-write');
  if (pinnedState.hasSql) fail('?store=v1 loaded sql.js assets');
  if (pinnedState.backend !== 'local') fail('?store=v1 backend changed: ' + JSON.stringify(pinnedState));
  console.log('V1 PINNED ENTRY TEST PASS');

  const def = await browser.newPage();
  await def.goto(DEFAULT_PAGE, { waitUntil: 'load' });
  await def.waitForFunction(() => window.__dualWrite && window.Store && window.Store.getStatus().status === 'open', { timeout: 30000 });
  const defaultState = await def.evaluate(() => ({
    mode: window.IsekaiStoreMode.resolve(),
    backend: window.Store.backend,
    hasStore: typeof window.BrowserSqliteStore !== 'undefined',
    mirror: window.__dualWrite.mirror,
    secondaryReady: window.__dualWrite.secondaryReady,
    reported: window.__storageBackend,
  }));
  await def.close();
  if (defaultState.mode !== 'v4') fail('default mode is not v4: ' + JSON.stringify(defaultState));
  if (!defaultState.hasStore) fail('default path did not load the v4 adapter');
  if (defaultState.backend !== 'sqlite') fail('default backend is not sqlite: ' + JSON.stringify(defaultState));
  if (defaultState.mirror !== false) fail('M6: the v4 default must not mirror writes: ' + JSON.stringify(defaultState));
  if (defaultState.secondaryReady !== false) fail('M6: the v4 default must detach the legacy secondary: ' + JSON.stringify(defaultState));
  console.log('DEFAULT ENTRY V4 PASS');
} finally {
  await browser.close();
}
