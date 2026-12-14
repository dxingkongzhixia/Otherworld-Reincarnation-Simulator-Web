import { CHROME, E2E_DEPS } from './paths.mjs';
/**
 * P5 default-store migration test: default stays v1 until the user confirms,
 * then v4 becomes the remembered default; rollback returns to v1.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(path.join(E2E_DEPS, 'package.json'));
const puppeteer = require('puppeteer-core');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.dirname(HERE);
const PAGE = pathToFileURL(path.join(PROJECT, 'web', 'index.html')).href;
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

  await page.goto(PAGE, { waitUntil: 'load' });
  await page.evaluate((meta, run) => {
    localStorage.clear();
    localStorage.setItem('isekai.meta.v1', JSON.stringify(meta));
    localStorage.setItem('isekai.run.v1', JSON.stringify(run));
  }, META, RUN);
  await page.waitForFunction(() => {
    const b = document.getElementById('btn-store-mode');
    return b && !b.hidden && b.textContent.indexOf('启用 v4') >= 0;
  }, { timeout: 15000 });

  // Default is still v1 before confirmation.
  let state = await page.evaluate(() => ({
    mode: localStorage.getItem('isekai.store.mode'),
    backend: window.__storageBackend || null,
  }));
  assert.equal(state.mode, null);
  assert.equal(state.backend, 'local');

  await page.click('#btn-store-mode');
  await page.waitForFunction(() => {
    const el = document.getElementById('store-migrate');
    return el && !el.hidden;
  }, { timeout: 10000 });
  const preview = await page.evaluate(() => ({
    title: document.getElementById('store-migrate-title').textContent,
    body: document.getElementById('store-migrate-body').textContent,
    canDownload: !document.getElementById('store-migrate-download').hidden,
  }));
  assert.ok(preview.title.indexOf('迁移到 v4') >= 0);
  assert.ok(preview.body.indexOf('等级：4') >= 0, preview.body);
  assert.ok(preview.body.indexOf('修仙世界') >= 0, preview.body);
  assert.equal(preview.canDownload, true);

  await Promise.all([
    page.waitForNavigation({ waitUntil: 'load', timeout: 30000 }),
    page.click('#store-migrate-confirm'),
  ]);
  await page.waitForFunction(() => window.__dualWrite && window.Store && window.Store.getStatus().status === 'open', { timeout: 30000 });
  await page.waitForFunction(() => {
    const el = document.getElementById('store-migrate');
    return el && !el.hidden && document.getElementById('store-migrate-title').textContent.indexOf('迁移完成') >= 0;
  }, { timeout: 15000 });
  const report = await page.evaluate(() => ({
    title: document.getElementById('store-migrate-title').textContent,
    body: document.getElementById('store-migrate-body').textContent,
    canDownload: !document.getElementById('store-migrate-report').hidden,
    backup: JSON.parse(localStorage.getItem('isekai.store.backup.v1') || 'null'),
    migrationReport: JSON.parse(localStorage.getItem('isekai.store.migration.report.v1') || 'null'),
  }));
  assert.ok(report.body.indexOf('v4 revision') >= 0, report.body);
  assert.equal(report.canDownload, true);
  assert.ok(report.backup && report.backup.backup.meta.level === 4, JSON.stringify(report.backup));
  assert.ok(report.migrationReport && report.migrationReport.format === 'isekai-migration-report');
  assert.equal(report.migrationReport.imported, true);
  assert.ok(report.migrationReport.revision >= 1, report.migrationReport.revision);
  await page.click('#store-migrate-close');

  let migrated = await page.evaluate(async () => {
    const snap = await window.__v4Store.loadSnapshot();
    return {
      mode: localStorage.getItem('isekai.store.mode'),
      backend: window.Store.backend,
      imported: window.__dualWrite.imported,
      level: snap.profile.level,
      world: snap.activeRun && snap.activeRun.world,
      button: document.getElementById('btn-store-mode').textContent,
    };
  });
  assert.equal(migrated.mode, 'v4');
  assert.equal(migrated.backend, 'sqlite');
  assert.equal(migrated.imported, true);
  assert.equal(migrated.level, 4);
  assert.equal(migrated.world, 'xiuxian');
  assert.ok(migrated.button.indexOf('回到 v1') >= 0);

  // No query parameter: remembered mode should still use v4.
  await page.goto(PAGE, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__dualWrite && window.Store && window.Store.getStatus().status === 'open', { timeout: 30000 });
  migrated = await page.evaluate(() => ({
    mode: localStorage.getItem('isekai.store.mode'),
    backend: window.Store.backend,
    imported: window.__dualWrite.imported,
    level: window.Meta.data.level,
  }));
  assert.equal(migrated.mode, 'v4');
  assert.equal(migrated.backend, 'sqlite');
  assert.equal(migrated.imported, false);
  assert.equal(migrated.level, 4);

  // Roll back to v1 and confirm the localStorage mirror is usable.
  await Promise.all([
    page.waitForNavigation({ waitUntil: 'load', timeout: 30000 }),
    page.click('#btn-store-mode'),
  ]);
  await page.waitForFunction(() => window.__storageBackend === 'local', { timeout: 20000 });
  const rolledBack = await page.evaluate(() => ({
    mode: localStorage.getItem('isekai.store.mode'),
    backend: window.__storageBackend,
    level: JSON.parse(localStorage.getItem('isekai.meta.v1') || '{}').level,
    button: document.getElementById('btn-store-mode').textContent,
  }));
  assert.equal(rolledBack.mode, 'v1');
  assert.equal(rolledBack.backend, 'local');
  assert.equal(rolledBack.level, 4);
  assert.ok(rolledBack.button.indexOf('启用 v4') >= 0);
  assert.equal(errors.length, 0, errors.join(' | '));

  console.log('STORE MODE TEST PASS');
} finally {
  await browser.close();
}
