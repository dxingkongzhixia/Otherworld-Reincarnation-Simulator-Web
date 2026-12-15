import { SQL_DEPS } from './paths.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEPS = SQL_DEPS;
const req = createRequire(path.join(DEPS, 'package.json'));
const initSqlJs = req('sql.js').default || req('sql.js');
const fake = req('fake-indexeddb');
const indexedDB = fake.indexedDB || fake.default.indexedDB;

function u8(b64) { return Uint8Array.from(Buffer.from(b64, 'base64')); }
function wasmB64() {
  const c = { window: {} };
  vm.createContext(c);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'web', 'vendor', 'sql.js', 'sql-wasm-base64.js'), 'utf8'), c);
  return c.window.__ISEKAI_SQL_WASM_BASE64__;
}

async function main() {
  const SQL = await initSqlJs({ wasmBinary: u8(wasmB64()).buffer });
  const schemaSql = fs.readFileSync(path.join(ROOT, 'db', 'schema-v4.sql'), 'utf8');
  const profile = {
    level: 2, unExperience: 100, useProgressExp: 0, attribute: 0, resetUnmber: 1,
    powerAtt: 8, wisdomAtt: 0, physiqueAtt: 8, familyAtt: 4,
    giftTalents: 0, giftsToday: 0, giftDay: '', usedCodes: ['test'],
    roles: [{ id: 0, name: '白洛竹', rank: 'SR', level: 2, exp: 40, giftMax: 10, giftNumber: 5, giftNumberMax: 10 }],
  };
  const ctx = {
    window: { Meta: { data: JSON.parse(JSON.stringify(profile)) } },
    console, setTimeout, clearTimeout, atob, btoa, crypto: globalThis.crypto, indexedDB,
    Date, Math, JSON, Object, Array, Number, String, Boolean,
  };
  vm.createContext(ctx);
  for (const f of [
    'web/adapters/store/sqlite-core.js',
    'web/adapters/store/browser-sqlite-store.js',
    'web/compat/legacy-store-port.js',
    'web/compat/dual-write-store-port.js',
  ]) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });

  const legacy = {
    detail: 'fake legacy',
    run: null,
    async init() { return 'local'; },
    push(data) { ctx.window.Meta.data = data; },
    saveRun(run) { this.run = run; },
    async loadRun() { return this.run; },
    async clearRun() { this.run = null; },
    async recordLife() { return true; },
    async lives() { return []; },
  };
  const primary = ctx.window.LegacyStorePort.create({ legacy });
  const secondary = ctx.window.BrowserSqliteStore.create({ sqlJs: SQL, schemaSql, profileId: 'local:main' });
  const dual = ctx.window.DualWriteStorePort.create({ primary, secondary });
  await dual.open();
  const secondarySeed = await secondary.loadSnapshot();
  assert.equal(secondarySeed.profile.level, 2);
  assert.equal(secondarySeed.profile.unExperience, 100);
  assert.equal(JSON.stringify(secondarySeed.profile.usedCodes), '["test"]');

  await dual.commitCheckpoint({
    expectedRevision: 0,
    profile: Object.assign({}, profile, { level: 3, unExperience: 120 }),
    activeRun: { world: 'magic', rootId: '1000001', seed: 1, save: { version: 1, eventId: '1000001', year: 1, ended: false, str: 0, wit: 0, physique: 0, fam: 0, phy: 0, lick: 0, agi: 0, charm: 0, site: 0, profession: 0 }, extras: { talentIds: [], consumed: [], eventsPlayed: 1, history: [] } },
  });
  const primarySnap = await dual.loadSnapshot();
  const secondarySnap = await secondary.loadSnapshot();
  assert.equal(primarySnap.profile.level, 3);
  assert.equal(secondarySnap.profile.level, 3);
  assert.equal(secondarySnap.activeRun.world, 'magic');
  if (dual.observations[dual.observations.length - 1].diffs.length) {
    console.log(JSON.stringify(dual.observations[dual.observations.length - 1], null, 2));
  }
  assert.equal(dual.observations[dual.observations.length - 1].diffs.length, 0);
  await dual.close();

  // ADR-0061 (M6): a v4-primary port imports the legacy secondary once and then
  // detaches it; writes after the import must never reach the legacy store.
  const legacyProfile = {
    level: 2, unExperience: 60, useProgressExp: 0, attribute: 0, resetUnmber: 1,
    powerAtt: 8, wisdomAtt: 0, physiqueAtt: 8, familyAtt: 4,
    giftTalents: 0, giftsToday: 0, giftDay: '', usedCodes: ['legacy'],
    roles: [{ id: 0, name: '白洛竹', rank: 'SR', level: 1, exp: 5, giftMax: 10, giftNumber: 5, giftNumberMax: 10 }],
  };
  const legacyState = { profile: JSON.parse(JSON.stringify(legacyProfile)), run: null };
  const legacy2 = {
    detail: 'fake legacy 2',
    snapshot: { player: legacyProfile },
    async init() { return 'local'; },
    push(data) { legacyState.profile = data; },
    saveRun(run) { legacyState.run = run; },
    async loadRun() { return legacyState.run; },
    async clearRun() { legacyState.run = null; },
    async recordLife() { return true; },
    async lives() { return []; },
  };
  ctx.window.Meta.data = JSON.parse(JSON.stringify(legacyProfile));
  const legacyPort2 = ctx.window.LegacyStorePort.create({ legacy: legacy2 });
  // A distinct profileId: the fake IndexedDB is shared with the first pair, and
  // the import-only case needs a genuinely empty v4 primary.
  const primary2 = ctx.window.BrowserSqliteStore.create({ sqlJs: SQL, schemaSql, profileId: 'local:m6' });
  const importOnly = ctx.window.DualWriteStorePort.create({
    primary: primary2,
    secondary: legacyPort2,
    seedFrom: 'secondary',
    mirror: false,
  });
  await importOnly.open();
  assert.equal(importOnly.imported, true, 'legacy profile must be imported once');
  assert.equal(importOnly.mirror, false, 'import-only port must not mirror');
  assert.equal(importOnly.secondaryReady, false, 'secondary must be detached after the seed');
  assert.equal(importOnly.secondary, null, 'detached secondary must be dropped');
  let importedSnap = await primary2.loadSnapshot();
  assert.equal(importedSnap.profile.level, 2);
  assert.equal(JSON.stringify(importedSnap.profile.usedCodes), '["legacy"]');
  await importOnly.commitCheckpoint({
    expectedRevision: importedSnap.revision,
    reason: 'm6-no-mirror',
    profile: Object.assign({}, importedSnap.profile, { level: 4, unExperience: 80 }),
  });
  importedSnap = await primary2.loadSnapshot();
  assert.equal(importedSnap.profile.level, 4, 'v4 primary must persist the write');
  assert.equal(legacyState.profile.level, 2, 'M6: the v4 write must not be mirrored to legacy');
  assert.ok(!legacyState.profile.usedCodes.includes('NEXT'), 'M6: usedCodes must not be mirrored');
  await importOnly.close();
  console.log('DUAL WRITE BROWSER TEST PASS');
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
});
