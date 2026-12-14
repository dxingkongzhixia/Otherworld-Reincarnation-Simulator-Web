import { CHROME, E2E_DEPS } from './paths.mjs';
/**
 * ADR-0057 default-store gate.
 *
 * v4 (sql.js + IndexedDB) is the page default. This test pins the four contracts
 * the switch depends on:
 *   1. a bare load lands on v4 and never claims a migration it did not do;
 *   2. an existing v1 save is imported automatically, with the v1 state captured
 *      as a backup and a one-time report;
 *   3. `?store=v1` and a remembered rollback both stay on the legacy path;
 *   4. an explicit `?store=v4` beats a remembered `v1`.
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(path.join(E2E_DEPS, 'package.json'));
const puppeteer = require('puppeteer-core');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.dirname(HERE);
const PAGE = pathToFileURL(path.join(PROJECT, 'web', 'index.html')).href;
const V1_PAGE = PAGE + '?store=v1';
const IDB_NAME = 'isekai-wasm-v2';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const META = {
  level: 4, unExperience: 40, useProgressExp: 10, attribute: 1, resetUnmber: 1,
  powerAtt: 9, wisdomAtt: 2, physiqueAtt: 8, familyAtt: 4,
  giftTalents: 0, giftsToday: 0, giftDay: '', usedCodes: ['MODE'],
  roles: [
    { id: 0, name: '白洛竹', rank: 'SR', level: 1, exp: 5, giftMax: 10 },
    { id: 1, name: '白洛竹', rank: 'SSR', level: 0, exp: 0, giftMax: 10 },
  ],
};
const RUN = {
  world: 'xiuxian', rootId: 2000001, seed: 7,
  save: { version: 1, eventId: 2000002, year: 3, ended: false, str: 8, wit: 7 },
  extras: { talentIds: [], consumed: [], eventsPlayed: 2, history: [] },
};

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--allow-file-access-from-files', '--no-sandbox', '--disable-gpu'],
});
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 480, height: 900, deviceScaleFactor: 1 });
  page.on('dialog', (dialog) => dialog.accept());
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

  const waitOpen = () => page.waitForFunction(
    () => window.__isekaiRuntime && window.Store && window.Store.getStatus && window.Store.getStatus().status === 'open',
    { timeout: 30000 },
  );

  // --- 1. bare load is v4, and an empty machine reports no migration ---------
  await page.goto(PAGE, { waitUntil: 'load' });
  await waitOpen();
  const fresh = await page.evaluate(() => ({
    mode: window.IsekaiStoreMode.resolve(),
    backend: window.Store.backend,
    remembered: localStorage.getItem('isekai.store.mode'),
    loaded: typeof window.BrowserSqliteStore !== 'undefined',
    imported: Boolean(window.__dualWrite && window.__dualWrite.imported),
    modalHidden: document.getElementById('store-migrate').hidden,
    button: document.getElementById('btn-store-mode').textContent,
  }));
  assert.equal(fresh.mode, 'v4');
  assert.equal(fresh.loaded, true, 'default path must load the v4 adapter');
  assert.equal(fresh.backend, 'sqlite', 'default backend must be sqlite: ' + JSON.stringify(fresh));
  assert.equal(fresh.remembered, null, 'the default must not be persisted as a choice');
  assert.equal(fresh.imported, false, 'nothing to import on an empty machine');
  assert.equal(fresh.modalHidden, true, 'no migration report without a migration');
  assert.ok(fresh.button.indexOf('回到 v1') >= 0, fresh.button);

  // Resolver precedence, exercised in page against the shipped script.
  const precedence = await page.evaluate(() => ({
    bare: window.IsekaiStoreMode.resolve('', null),
    rememberedV1: window.IsekaiStoreMode.resolve('', 'v1'),
    rememberedV4: window.IsekaiStoreMode.resolve('', 'v4'),
    queryV1: window.IsekaiStoreMode.resolve('?store=v1', 'v4'),
    queryV4: window.IsekaiStoreMode.resolve('?store=v4', 'v1'),
    queryLocal: window.IsekaiStoreMode.resolve('?store=local', null),
    dualwrite: window.IsekaiStoreMode.resolve('?dualwrite=1', null),
    unknown: window.IsekaiStoreMode.resolve('?store=bogus', null),
  }));
  assert.deepEqual(precedence, {
    bare: 'v4',
    rememberedV1: 'v1',
    rememberedV4: 'v4',
    queryV1: 'v1',
    queryV4: 'v4',
    queryLocal: 'local',
    dualwrite: 'dualwrite',
    unknown: 'v4',
  });

  // --- 2. an existing v1 save is imported automatically ---------------------
  // Wipe both backends, then write the v1 keys on the pinned legacy path so the
  // mirror cannot overwrite them before the import runs.
  await page.evaluate(async (name) => {
    localStorage.clear();
    await new Promise((resolve) => {
      const req = indexedDB.deleteDatabase(name);
      req.onsuccess = req.onerror = req.onblocked = () => resolve();
    });
  }, IDB_NAME);
  await page.goto(V1_PAGE, { waitUntil: 'load' });
  await waitOpen();
  await page.evaluate((meta, run) => {
    localStorage.setItem('isekai.meta.v1', JSON.stringify(meta));
    localStorage.setItem('isekai.run.v1', JSON.stringify(run));
  }, META, RUN);
  const seeded = await page.evaluate(() => ({
    mode: window.IsekaiStoreMode.resolve(),
    backend: window.Store.backend,
  }));
  assert.equal(seeded.mode, 'v1');
  assert.equal(seeded.backend, 'local', '?store=v1 must stay on localStorage');

  await page.goto(PAGE, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__dualWrite && window.Store && window.Store.getStatus().status === 'open', { timeout: 30000 });
  await page.waitForFunction(() => !document.getElementById('store-migrate').hidden, { timeout: 20000 });
  const migrated = await page.evaluate(() => ({
    backend: window.Store.backend,
    imported: window.__dualWrite.imported,
    remembered: localStorage.getItem('isekai.store.mode'),
    title: document.getElementById('store-migrate-title').textContent,
    body: document.getElementById('store-migrate-body').textContent,
    backup: JSON.parse(localStorage.getItem('isekai.store.backup.v1') || 'null'),
    report: JSON.parse(localStorage.getItem('isekai.store.migration.report.v1') || 'null'),
    auto: JSON.parse(localStorage.getItem('isekai.store.autoimport.v1') || 'null'),
    button: document.getElementById('btn-store-mode').textContent,
    v4level: null,
  }));
  await page.evaluate(async () => {
    const snap = await window.__v4Store.loadSnapshot();
    window.__probe = { level: snap.profile.level, world: snap.activeRun && snap.activeRun.world };
  });
  const probe = await page.evaluate(() => window.__probe);

  assert.equal(migrated.backend, 'sqlite');
  assert.equal(migrated.imported, true, 'existing v1 data must import automatically');
  assert.equal(migrated.remembered, null, 'auto import must not fake a user choice');
  assert.ok(migrated.title.indexOf('迁移完成') >= 0, migrated.title);
  assert.ok(migrated.body.indexOf('首次从 v1 导入') >= 0, migrated.body);
  assert.ok(migrated.body.indexOf('等级：4') >= 0, migrated.body);
  assert.equal(probe.level, 4, JSON.stringify(probe));
  assert.equal(probe.world, 'xiuxian', JSON.stringify(probe));
  assert.ok(migrated.backup && migrated.backup.backup.meta.level === 4, 'v1 backup must be captured');
  assert.equal(migrated.backup.backup.run.world, 'xiuxian');
  assert.ok(migrated.report && migrated.report.format === 'isekai-migration-report', JSON.stringify(migrated.report));
  assert.equal(migrated.report.imported, true);
  assert.equal(migrated.report.ok, true);
  assert.ok(migrated.report.revision >= 1, String(migrated.report.revision));
  assert.ok(migrated.auto, 'the one-time marker must be written');
  assert.ok(migrated.button.indexOf('回到 v1') >= 0, migrated.button);
  await page.click('#store-migrate-close');

  // A second bare load must not repeat the import or re-show the report.
  await page.goto(PAGE, { waitUntil: 'load' });
  await waitOpen();
  await sleep(600);
  const rerun = await page.evaluate(() => ({
    imported: Boolean(window.__dualWrite && window.__dualWrite.imported),
    modalHidden: document.getElementById('store-migrate').hidden,
    level: window.Meta.data.level,
  }));
  assert.equal(rerun.imported, false, 'must not re-import on an already migrated machine');
  assert.equal(rerun.modalHidden, true, 'report must show once');
  assert.equal(rerun.level, 4, 'v4 must survive the reload');

  // --- 3. rollback, and the remembered rollback wins over the default -------
  await Promise.all([
    page.waitForNavigation({ waitUntil: 'load', timeout: 30000 }),
    page.click('#btn-store-mode'),
  ]);
  await waitOpen();
  const rolledBack = await page.evaluate(() => ({
    remembered: localStorage.getItem('isekai.store.mode'),
    backend: window.Store.backend,
    level: JSON.parse(localStorage.getItem('isekai.meta.v1') || '{}').level,
    button: document.getElementById('btn-store-mode').textContent,
  }));
  assert.equal(rolledBack.remembered, 'v1');
  assert.equal(rolledBack.backend, 'local', 'rollback must return to localStorage');
  assert.equal(rolledBack.level, 4, 'the localStorage mirror must be usable');
  assert.ok(rolledBack.button.indexOf('启用 v4') >= 0, rolledBack.button);

  await page.goto(PAGE, { waitUntil: 'load' });
  await waitOpen();
  const remembered = await page.evaluate(() => ({
    mode: window.IsekaiStoreMode.resolve(),
    backend: window.Store.backend,
    sqlLoaded: typeof window.BrowserSqliteStore !== 'undefined',
  }));
  assert.equal(remembered.mode, 'v1', 'a remembered rollback must beat the default');
  assert.equal(remembered.backend, 'local');
  assert.equal(remembered.sqlLoaded, false, '?store=v1 path must not download sql.js');

  // --- 4. an explicit ?store=v4 beats the remembered v1 ---------------------
  await page.goto(PAGE + '?store=v4', { waitUntil: 'load' });
  await waitOpen();
  const forced = await page.evaluate(() => ({
    mode: window.IsekaiStoreMode.resolve(),
    backend: window.Store.backend,
  }));
  assert.equal(forced.mode, 'v4');
  assert.equal(forced.backend, 'sqlite');
  assert.equal(errors.length, 0, errors.join(' | '));

  console.log('STORE MODE TEST PASS');
} finally {
  await browser.close();
}
