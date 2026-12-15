import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ctx = { window: {}, console, setTimeout, clearTimeout, Date, JSON };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'web', 'compat', 'dual-write-store-port.js'), 'utf8'), ctx, { filename: 'dual-write-store-port.js' });
const DualWriteStorePort = ctx.window.DualWriteStorePort;
assert.ok(DualWriteStorePort);

function snapshot(profile, activeRun = null, revision = 0) {
  return {
    format: 'isekai-save-snapshot', formatVersion: 4, revision, updatedAt: new Date().toISOString(),
    profile: Object.assign({
      level: 0, unExperience: 0, useProgressExp: 0, attribute: 0, resetUnmber: 1,
      powerAtt: 8, wisdomAtt: 0, physiqueAtt: 8, familyAtt: 4,
      giftTalents: 0, giftsToday: 0, giftDay: '', usedCodes: [], roles: [],
    }, profile),
    activeRun, awardRain: null, pluginState: {},
  };
}

class MemoryPort {
  constructor(snap) {
    this.snap = JSON.parse(JSON.stringify(snap));
    this.failNext = false;
    this.calls = [];
  }
  async open() { this.calls.push('open'); return { backend: 'memory' }; }
  async loadSnapshot() { return JSON.parse(JSON.stringify(this.snap)); }
  async commitCheckpoint(input) {
    this.calls.push('checkpoint');
    if (this.failNext) { this.failNext = false; throw { code: 'NETWORK_ERROR', message: 'simulated' }; }
    if (input.profile) this.snap.profile = JSON.parse(JSON.stringify(input.profile));
    if (input.activeRun !== undefined) this.snap.activeRun = JSON.parse(JSON.stringify(input.activeRun));
    this.snap.revision += 1;
    return { ok: true, revision: this.snap.revision };
  }
  async recordLife() { this.calls.push('recordLife'); this.snap.activeRun = null; this.snap.revision += 1; return { ok: true, revision: this.snap.revision }; }
  async clearRun() { this.calls.push('clearRun'); this.snap.activeRun = null; this.snap.revision += 1; return { ok: true, revision: this.snap.revision }; }
  async listLives() { return []; }
  async loadLife() { return null; }
  async loadPluginState() { return null; }
  async savePluginState() { return { ok: true, revision: this.snap.revision }; }
  async collectAwardBall() { throw { code: 'SCHEMA_UNSUPPORTED' }; }
  async exportBundle() { throw { code: 'SCHEMA_UNSUPPORTED' }; }
  async importBundle() { throw { code: 'SCHEMA_UNSUPPORTED' }; }
  getStatus() { return { status: 'open', backend: 'memory' }; }
  capabilities() { return {}; }
  async close() { this.calls.push('close'); }
}

async function main() {
  const observations = [];
  const primary = new MemoryPort(snapshot({ level: 2, unExperience: 100 }, { world: 'magic' }, 3));
  const secondary = new MemoryPort(snapshot({}, null, 0));
  const dual = DualWriteStorePort.create({ primary, secondary, onObservation: (o) => observations.push(o) });
  await dual.open();
  assert.equal(secondary.snap.profile.level, 2);
  assert.equal(secondary.snap.profile.unExperience, 100);
  assert.equal(secondary.snap.activeRun.world, 'magic');
  assert.ok(observations.length >= 1);
  assert.equal(observations[0].context, 'seed');
  assert.equal(observations[0].diffs.length, 0);

  await dual.commitCheckpoint({ profile: snapshot({ level: 3, unExperience: 120 }).profile, activeRun: { world: 'xiuxian' } });
  assert.equal(primary.snap.profile.level, 3);
  assert.equal(secondary.snap.profile.level, 3);
  assert.equal(secondary.snap.activeRun.world, 'xiuxian');
  assert.equal(observations[observations.length - 1].diffs.length, 0);

  secondary.failNext = true;
  await dual.commitCheckpoint({ profile: snapshot({ level: 4 }).profile });
  assert.equal(primary.snap.profile.level, 4);
  assert.equal(secondary.snap.profile.level, 3);
  assert.ok(observations.some((o) => o.context === 'checkpoint-error'));

  secondary.failNext = false;
  await dual.recordLife({});
  assert.equal(primary.snap.activeRun, null);
  assert.equal(secondary.snap.activeRun, null);
  await dual.clearRun();
  await dual.close();
  assert.ok(primary.calls.includes('close'));
  assert.ok(secondary.calls.includes('close'));

  // Migration direction: new primary (Browser-like) seeded from legacy secondary.
  const legacyData = new MemoryPort(snapshot({
    level: 5, unExperience: 50, usedCodes: ['SEED'],
    roles: [{ id: 0, name: '白洛竹', rank: 'SR', level: 3, exp: 20, giftMax: 10, giftNumber: 5, giftNumberMax: 10 }],
  }, { world: 'magic', rootId: 1000001, save: { version: 1, eventId: 1000001, year: 2 }, extras: { talentIds: [], consumed: [], eventsPlayed: 3, history: [] } }, 7));
  const fresh = new MemoryPort(snapshot({}, null, 0));
  const migrated = DualWriteStorePort.create({ primary: fresh, secondary: legacyData, seedFrom: 'secondary' });
  await migrated.open();
  assert.equal(migrated.imported, true);
  assert.equal(fresh.snap.profile.level, 5);
  assert.equal(fresh.snap.profile.usedCodes[0], 'SEED');
  assert.equal(fresh.snap.activeRun.world, 'magic');
  await migrated.commitCheckpoint({ profile: snapshot({ level: 6 }).profile });
  assert.equal(fresh.snap.profile.level, 6);
  assert.equal(legacyData.snap.profile.level, 6);
  await migrated.close();

  // Local store unavailable: fall back to legacy instead of breaking boot.
  const dead = new MemoryPort(snapshot({}, null, 0));
  dead.open = async () => { throw { code: 'NETWORK_ERROR', message: 'unreachable' }; };
  const legacyFallback = new MemoryPort(snapshot({ level: 2, unExperience: 10 }, null, 4));
  const fb = DualWriteStorePort.create({
    primary: dead,
    secondary: new MemoryPort(snapshot({}, null, 0)),
    fallback: legacyFallback,
  });
  const fbStatus = await fb.open();
  assert.equal(fb.fellBack, true);
  assert.equal(fbStatus.fallback, true);
  assert.equal(fb.primary, legacyFallback);
  await fb.commitCheckpoint({ profile: snapshot({ level: 3 }).profile });
  assert.equal(legacyFallback.snap.profile.level, 3);
  await fb.close();
  console.log('DUAL WRITE TEST PASS');
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
});
