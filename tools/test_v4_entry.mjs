import { CHROME, E2E_DEPS } from './paths.mjs';
/**
 * P5/P4 v4 entry test: `?store=v4` imports an existing v1 localStorage
 * profile + active run into BrowserSqliteStore, then keeps writing there.
 * ADR-0061 (M6): the import is one-time; v4 writes are no longer mirrored back
 * to legacy localStorage, so the v1 copy stays frozen at the imported snapshot.
 */
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(path.join(E2E_DEPS, 'package.json'));
const puppeteer = require('puppeteer-core');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.dirname(HERE);
const DEFAULT_PAGE = pathToFileURL(path.join(PROJECT, 'web', 'index.html')).href;
const V4_PAGE = DEFAULT_PAGE + '?store=v4';

function fail(message) {
  throw new Error(message);
}

const META = {
  level: 5,
  unExperience: 50,
  useProgressExp: 20,
  attribute: 2,
  resetUnmber: 2,
  powerAtt: 12,
  wisdomAtt: 3,
  physiqueAtt: 9,
  familyAtt: 5,
  giftTalents: 1,
  giftsToday: 0,
  giftDay: '',
  usedCodes: ['SEED'],
  roles: [
    { id: 0, name: '白洛竹', rank: 'SR', level: 3, exp: 20, giftMax: 10 },
    { id: 1, name: '白洛竹', rank: 'SSR', level: 0, exp: 0, giftMax: 10 },
  ],
};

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

  // Seed the v1 keys on the pinned legacy path: since ADR-0057 a bare load is
  // already v4 and would mirror over the values being written.
  await page.goto(DEFAULT_PAGE + '?store=v1', { waitUntil: 'load' });
  await page.evaluate((meta, run) => {
    localStorage.setItem('isekai.meta.v1', JSON.stringify(meta));
    localStorage.setItem('isekai.run.v1', JSON.stringify(run));
  }, META, RUN);

  await page.goto(V4_PAGE, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__dualWrite && window.Store && window.Store.getStatus && window.Store.getStatus().status === 'open', { timeout: 20000 });

  const imported = await page.evaluate(async () => {
    const snap = await window.__v4Store.loadSnapshot();
    const meta = JSON.parse(localStorage.getItem('isekai.meta.v1') || '{}');
    const run = JSON.parse(localStorage.getItem('isekai.run.v1') || '{}');
    return {
      imported: window.__dualWrite.imported,
      seedFrom: window.__dualWrite.seedFrom,
      mirror: window.__dualWrite.mirror,
      secondaryReady: window.__dualWrite.secondaryReady,
      backend: window.Store.backend,
      statusBackend: window.Store.getStatus().backend,
      detail: window.Store.detail,
      snapshot: snap,
      legacyMeta: meta,
      legacyRun: run,
      lastError: window.__dualWrite.lastError,
    };
  });

  if (!imported.imported) fail('v1 profile was not imported: ' + JSON.stringify(imported.lastError));
  if (imported.seedFrom !== 'secondary') fail('wrong seed direction');
  if (imported.mirror !== false) fail('M6: v4 primary must not mirror writes: ' + imported.mirror);
  if (imported.secondaryReady !== false) fail('M6: legacy secondary must be detached after the seed');
  if (imported.backend !== 'sqlite') fail('backend not sqlite: ' + imported.backend);
  if (imported.snapshot.profile.level !== 5) fail('profile level not imported: ' + imported.snapshot.profile.level);
  if (!imported.snapshot.profile.usedCodes.includes('SEED')) fail('usedCodes not imported');
  if (imported.snapshot.profile.roles[0].level !== 3) fail('roles not imported');
  if (!imported.snapshot.activeRun || imported.snapshot.activeRun.world !== 'magic') fail('active run not imported');
  if (imported.snapshot.activeRun.save.year !== 2) fail('run year not imported');
  if (imported.legacyMeta.level !== 5) fail('legacy mirror lost meta');
  if (!imported.legacyRun.save || imported.legacyRun.save.year !== 2) fail('legacy mirror lost run');

  const entry = await page.evaluate(() => ({
    checkpoint: typeof (window.__isekai && window.__isekai.flushCheckpoint),
    transfer: typeof window.SaveTransfer,
    conflict: typeof window.StoreConflict,
  }));
  if (entry.checkpoint !== 'function') fail('app checkpoint flush hook missing');
  if (entry.transfer !== 'object') fail('SaveTransfer was not loaded');
  if (entry.conflict !== 'object') fail('StoreConflict was not loaded');

  const transfer = await page.evaluate(async () => {
    const bytes = await window.Store.exportBundle();
    const preview = await window.SaveTransfer.previewImport(bytes);
    const importedBundle = await window.Store.importBundle(bytes);
    window.Store.adapter.onConflict({ code: 'REVISION_CONFLICT' });
    const conflictVisible = !document.getElementById('store-conflict').hidden;
    window.StoreConflict.hide();
    return {
      bytes: bytes.length,
      kind: preview.kind,
      imported: importedBundle.ok,
      level: importedBundle.snapshot && importedBundle.snapshot.profile ? importedBundle.snapshot.profile.level : null,
      supported: window.SaveTransfer.supportsBundle(),
      conflictVisible,
    };
  });
  if (transfer.bytes < 1000) fail('SQLite export bundle too small: ' + transfer.bytes);
  if (transfer.kind !== 'local') fail('v4 import preview kind changed: ' + transfer.kind);
  if (!transfer.imported) fail('v4 importBundle did not return ok');
  if (transfer.level !== 5) fail('v4 importBundle did not restore profile level: ' + transfer.level);
  if (!transfer.supported) fail('v4 SaveTransfer should support bundle import/export');
  if (!transfer.conflictVisible) fail('StoreConflict modal did not open');

  const transferUi = await page.evaluate(() => {
    document.getElementById('btn-save-transfer').click();
    const panel = document.getElementById('save-transfer');
    const result = {
      visible: !panel.hidden,
      body: document.getElementById('save-transfer-body').textContent,
      exportDisabled: document.getElementById('save-export').disabled,
      confirmHidden: document.getElementById('save-import-confirm').hidden,
    };
    document.getElementById('save-transfer-close').click();
    result.closed = panel.hidden;
    return result;
  });
  if (!transferUi.visible) fail('save transfer panel did not open');
  if (!transferUi.closed) fail('save transfer panel did not close');
  if (transferUi.exportDisabled) fail('save export should be enabled for v4');
  if (!transferUi.confirmHidden) fail('import confirm should stay hidden before a file is chosen');
  if (!transferUi.body.includes('浏览器 v4')) fail('save transfer panel did not show v4 backend: ' + transferUi.body);

  await page.evaluate(async () => {
    window.Meta.data.level = 6;
    window.Meta.data.usedCodes.push('NEXT');
    window.Meta.save();
    await window.Store.flush();
  });
  const afterWrite = await page.evaluate(async () => {
    const snap = await window.__v4Store.loadSnapshot();
    return {
      level: snap.profile.level,
      usedCodes: snap.profile.usedCodes,
      metaLevel: window.Meta.data.level,
      legacyMeta: JSON.parse(localStorage.getItem('isekai.meta.v1') || 'null'),
    };
  });
  if (afterWrite.level !== 6) fail('v4 primary did not persist profile write: ' + afterWrite.level);
  if (!afterWrite.usedCodes.includes('NEXT')) fail('v4 primary lost usedCodes write');
  if (afterWrite.legacyMeta.level !== 5) fail('M6: v4 write leaked into legacy localStorage: ' + afterWrite.legacyMeta.level);
  if (afterWrite.legacyMeta.usedCodes.includes('NEXT')) fail('M6: v4 usedCodes leaked into legacy localStorage');

  await page.goto(V4_PAGE, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__dualWrite && window.Store && window.Store.getStatus && window.Store.getStatus().status === 'open', { timeout: 20000 });
  const reload = await page.evaluate(async () => {
    const snap = await window.__v4Store.loadSnapshot();
    return {
      imported: window.__dualWrite.imported,
      mirror: window.__dualWrite.mirror,
      level: snap.profile.level,
      usedCodes: snap.profile.usedCodes,
      metaLevel: window.Meta.data.level,
      legacyLevel: JSON.parse(localStorage.getItem('isekai.meta.v1') || '{}').level,
    };
  });
  if (reload.imported) fail('existing v4 profile was overwritten by import');
  if (reload.mirror !== false) fail('M6: reload changed the mirror contract');
  if (reload.level !== 6) fail('v4 profile did not survive reload: ' + reload.level);
  if (!reload.usedCodes.includes('NEXT')) fail('usedCodes did not survive reload');
  if (reload.metaLevel !== 6) fail('Meta did not hydrate from v4: ' + reload.metaLevel);
  if (reload.legacyLevel !== 5) fail('M6: legacy localStorage changed across a v4 reload: ' + reload.legacyLevel);

  const rainWrite = await page.evaluate(async () => {
    const rain = window.Meta.beginAwardRain(300, { seed: 4242, count: 8 });
    window.Meta.startAwardRain();
    const firstId = rain.balls[0].id;
    const collected = window.Meta.collectAward(firstId);
    await window.Store.flush();
    const snap = await window.__v4Store.loadSnapshot();
    return {
      rainId: rain.id,
      firstId,
      value: collected.value,
      unExperience: window.Meta.data.unExperience,
      snapshotRain: snap.awardRain,
    };
  });
  if (!rainWrite.snapshotRain) fail('award rain was not written to v4');
  if (rainWrite.snapshotRain.id !== rainWrite.rainId) fail('award rain id mismatch');
  if (rainWrite.snapshotRain.collectedExp !== rainWrite.value) fail('award collectedExp mismatch: ' + rainWrite.snapshotRain.collectedExp);
  if (rainWrite.snapshotRain.status !== 'active') fail('award status mismatch: ' + rainWrite.snapshotRain.status);
  if (!rainWrite.snapshotRain.balls.some((b) => b.collectedAt)) fail('collected ball timestamp missing');

  await page.goto(V4_PAGE, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__dualWrite && window.Store && window.Store.getStatus && window.Store.getStatus().status === 'open', { timeout: 20000 });
  const rainReload = await page.evaluate(() => {
    const state = window.Meta.awardRainState();
    return {
      rain: state,
      rainId: window.Meta.awardRain && window.Meta.awardRain.id,
      unExperience: window.Meta.data.unExperience,
    };
  });
  if (!rainReload.rain) fail('award rain did not restore after reload');
  if (rainReload.rainId !== rainWrite.rainId) fail('restored award rain id mismatch');
  if (rainReload.rain.collected !== rainWrite.value) fail('restored collectedExp mismatch: ' + rainReload.rain.collected);
  if (!rainReload.rain.active) fail('restored award rain lost active state');
  if (!rainReload.rain.balls.some((b) => b.collected)) fail('restored award rain lost collected ball');
  if (rainReload.unExperience !== rainWrite.unExperience) fail('restored unExperience mismatch');
  if (errors.length) fail('page errors: ' + errors.join(' | '));

  console.log('V4 ENTRY TEST PASS');
} finally {
  await browser.close();
}
