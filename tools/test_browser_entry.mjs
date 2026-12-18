/**
 * browser offline entry test (file://): BrowserSqliteStore (sql.js + IndexedDB)
 * creates a schema v6 snapshot, persists profile + activeRun + event votes across
 * reloads, and never writes the removed v1 localStorage save keys. `?store=v1`
 * falls back to the protocol default (browser) instead of a legacy backend.
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CHROME, E2E_DEPS } from './paths.mjs';

const require = createRequire(path.join(E2E_DEPS, 'package.json'));
const puppeteer = require('puppeteer-core');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.dirname(HERE);
const DEFAULT_PAGE = pathToFileURL(path.join(PROJECT, 'web', 'index.html')).href;
const BROWSER_PAGE = DEFAULT_PAGE + '?store=browser&fast=1';

const RUN = {
  world: 'magic',
  rootId: 1000001,
  seed: 42,
  save: {
    version: 1, eventId: 1000001, year: 2, ended: false,
    str: 10, wit: 8, physique: 9, fam: 5, phy: 3, lick: 1, agi: 2, charm: 1, site: 4, profession: 2,
  },
  extras: { talentIds: [], consumed: [], eventsPlayed: 3, history: [] },
};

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

  await page.goto(BROWSER_PAGE, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__browserStore && window.Store && window.Store.getStatus().status === 'open', { timeout: 30000 });
  const initial = await page.evaluate(async () => {
    const snap = await window.__browserStore.loadSnapshot();
    return {
      mode: window.IsekaiStoreMode.resolve(),
      backend: window.Store.backend,
      formatVersion: snap.formatVersion,
      revision: snap.revision,
      level: snap.profile.level,
      reset: snap.profile.resetUnmber,
      screen: document.querySelector('.screen.active') && document.querySelector('.screen.active').id,
      legacyMeta: localStorage.getItem('isekai.meta.v1'),
      legacyRun: localStorage.getItem('isekai.run.v1'),
    };
  });
  assert.equal(initial.mode, 'browser');
  assert.equal(initial.backend, 'sqlite');
  assert.equal(initial.formatVersion, 6);
  assert.ok(Number.isInteger(initial.revision) && initial.revision >= 0);
  assert.equal(initial.level, 0);
  assert.equal(initial.reset, 1);
  assert.equal(initial.screen, 'screen-home');
  assert.equal(initial.legacyMeta, null, 'v1 meta localStorage must stay untouched');
  assert.equal(initial.legacyRun, null, 'v1 run localStorage must stay untouched');

  // Write profile + activeRun through the StoreCompat facade, then reload.
  await page.evaluate(async (run) => {
    const M = window.Meta;
    M.data.level = 5;
    M.data.unExperience = 50;
    M.data.useProgressExp = 20;
    M.data.attribute = 2;
    M.data.powerAtt = 12;
    M.data.roles[0].level = 3;
    M.data.roles[0].exp = 20;
    M.data.usedCodes.push('SEED');
    M.save();
    await window.Store.saveRun(run);
    await window.Store.flush();
    await window.Store.setEventVote('xiuxian', '2000001', 1);
  }, RUN);
  const written = await page.evaluate(async () => {
    const snap = await window.__browserStore.loadSnapshot();
    const stats = await window.Store.getEventStats('xiuxian', ['2000001']);
    return {
      level: snap.profile.level,
      codes: snap.profile.usedCodes,
      hasProfileVotes: Object.prototype.hasOwnProperty.call(snap.profile, 'eventVotes'),
      stats,
      activeWorld: snap.activeRun && snap.activeRun.world,
      revision: snap.revision,
      legacyMeta: localStorage.getItem('isekai.meta.v1'),
      legacyRun: localStorage.getItem('isekai.run.v1'),
    };
  });
  assert.equal(written.level, 5);
  assert.ok(written.codes.includes('SEED'));
  assert.equal(written.hasProfileVotes, false, 'v6 profile JSON must not contain eventVotes');
  assert.equal(written.stats['2000001'].myVote, 1);
  assert.equal(written.stats['2000001'].likeDelta, 1);
  assert.equal(written.activeWorld, 'magic');
  assert.ok(written.revision >= 2);
  assert.equal(written.legacyMeta, null);
  assert.equal(written.legacyRun, null);

  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => window.__browserStore && window.Store && window.Store.getStatus().status === 'open', { timeout: 30000 });
  await page.waitForFunction(() => {
    const b = document.querySelector('#btn-resume');
    return b && !b.hidden;
  }, { timeout: 8000 });
  const reloaded = await page.evaluate(async () => {
    const snap = await window.__browserStore.loadSnapshot();
    const stats = await window.Store.getEventStats('xiuxian', ['2000001']);
    return {
      level: window.Meta.data.level,
      unExperience: window.Meta.data.unExperience,
      hasProfileVotes: Object.prototype.hasOwnProperty.call(window.Meta.data, 'eventVotes'),
      stats,
      codes: window.Meta.data.usedCodes,
      activeWorld: snap.activeRun && snap.activeRun.world,
      activeYear: snap.activeRun && snap.activeRun.save && snap.activeRun.save.year,
      snapLevel: snap.profile.level,
      revision: snap.revision,
      legacyMeta: localStorage.getItem('isekai.meta.v1'),
      legacyRun: localStorage.getItem('isekai.run.v1'),
    };
  });
  assert.equal(reloaded.level, 5);
  assert.equal(reloaded.snapLevel, 5);
  assert.equal(reloaded.unExperience, 50);
  assert.equal(reloaded.hasProfileVotes, false);
  assert.equal(reloaded.stats['2000001'].myVote, 1, 'vote survives browser reload');
  assert.equal(reloaded.stats['2000001'].likeDelta, 1, 'aggregate delta survives browser reload');
  assert.ok(reloaded.codes.includes('SEED'));
  assert.equal(reloaded.activeWorld, 'magic');
  assert.equal(reloaded.activeYear, 2);
  assert.equal(reloaded.legacyMeta, null);
  assert.equal(reloaded.legacyRun, null);

  // Removed ?store=v1 query falls back to the protocol default (browser), reading
  // the same v5 browser save and still refusing to create legacy keys.
  await page.goto(DEFAULT_PAGE + '?store=v1&fast=1', { waitUntil: 'load' });
  await page.waitForFunction(() => window.__browserStore && window.Store && window.Store.getStatus().status === 'open', { timeout: 30000 });
  const pinned = await page.evaluate(async () => {
    const snap = await window.__browserStore.loadSnapshot();
    return {
      resolved: window.IsekaiStoreMode.resolve(),
      valid: window.IsekaiStoreMode.VALID,
      storageMode: window.__storageMode,
      level: snap.profile.level,
      hasLegacy: typeof window.LegacyStorePort !== 'undefined' || typeof window.DualWriteStorePort !== 'undefined',
      legacyMeta: localStorage.getItem('isekai.meta.v1'),
      legacyRun: localStorage.getItem('isekai.run.v1'),
    };
  });
  assert.equal(pinned.resolved, 'browser', 'removed ?store=v1 must resolve to the protocol default');
  assert.deepEqual(pinned.valid, ['browser', 'local', 'remote']);
  assert.equal(pinned.storageMode, 'browser');
  assert.equal(pinned.level, 5);
  assert.equal(pinned.hasLegacy, false, 'legacy v1/dualwrite ports must not exist');
  assert.equal(pinned.legacyMeta, null);
  assert.equal(pinned.legacyRun, null);
  assert.equal(errors.length, 0, errors.join(' | '));

  console.log('BROWSER ENTRY TEST PASS');
} finally {
  await browser.close();
}
