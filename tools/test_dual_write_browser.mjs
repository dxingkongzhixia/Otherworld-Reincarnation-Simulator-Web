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
    roles: [{ id: 0, name: '白洛竹', rank: 'SR', level: 2, exp: 40, giftMax: 10 }],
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
  console.log('DUAL WRITE BROWSER TEST PASS');
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
});
