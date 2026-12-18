import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CODE = fs.readFileSync(path.join(ROOT, 'web', 'compat', 'store-compat.js'), 'utf8');

const sandbox = {
  window: {},
  console: { warn() {} },
  setTimeout,
  clearTimeout,
  Promise,
};
vm.createContext(sandbox);
vm.runInContext(CODE, sandbox, { filename: 'store-compat.js' });
const StoreCompat = sandbox.window.StoreCompat;

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function baseSnapshot() {
  return {
    format: 'isekai-save-snapshot',
    formatVersion: 6,
    revision: 5,
    updatedAt: '2026-12-14T00:00:00Z',
    profile: {
      level: 2,
      unExperience: 100,
      useProgressExp: 30,
      attribute: 1,
      resetUnmber: 1,
      powerAtt: 8,
      wisdomAtt: 0,
      physiqueAtt: 8,
      familyAtt: 4,
      giftTalents: 0,
      giftsToday: 0,
      giftDay: '2026-12-13',
      usedCodes: ['test'],
      roles: [
        { id: 0, name: '白洛竹', rank: 'SR', level: 2, exp: 40, giftMax: 10 },
        { id: 1, name: '白洛竹', rank: 'SSR', level: 0, exp: 0, giftMax: 10 },
      ],
    },
    activeRun: null,
    awardRain: null,
    pluginState: {},
    livesPlayed: 2,
  };
}

class MockPort {
  constructor() {
    this.snapshot = baseSnapshot();
    this.log = [];
    this.conflictOnce = false;
    this.failOnce = null;
    this.openError = null;
    this.loadCount = 0;
  }

  async open() {
    this.log.push(['open']);
    if (this.openError) throw this.openError;
    return { mode: 'standalone', detail: 'mock' };
  }

  async close() { this.log.push(['close']); }
  async capabilities() { return { persistentStore: true, remoteStore: false }; }
  async getStatus() { return { status: 'open' }; }
  async loadSnapshot() { this.loadCount++; return { ok: true, snapshot: clone(this.snapshot) }; }

  async commitCheckpoint(input) {
    this.log.push(['commit', clone(input)]);
    if (this.conflictOnce) {
      this.conflictOnce = false;
      throw { error: { code: 'REVISION_CONFLICT', message: 'server revision changed', retryable: false } };
    }
    if (this.failOnce) {
      const error = this.failOnce;
      this.failOnce = null;
      throw error;
    }
    if (input.profile) this.snapshot.profile = clone(input.profile);
    if (input.activeRun !== undefined) this.snapshot.activeRun = clone(input.activeRun);
    if (input.awardRain) this.snapshot.awardRain = clone(input.awardRain);
    this.snapshot.revision += 1;
    return { ok: true, revision: this.snapshot.revision };
  }

  async recordLife(input) {
    this.log.push(['recordLife', clone(input)]);
    this.snapshot.activeRun = null;
    this.snapshot.revision += 1;
    return { ok: true, revision: this.snapshot.revision, lifeId: 'life-' + this.snapshot.revision };
  }

  async clearRun(input) {
    this.log.push(['clearRun', clone(input || {})]);
    this.snapshot.activeRun = null;
    this.snapshot.revision += 1;
    return { ok: true, revision: this.snapshot.revision };
  }

  async listLives() { return [{ id: 'life-1' }, { id: 'life-2' }]; }
  async loadLife(id) { return { id }; }
  async loadPluginState(id) { return { pluginId: id, version: 1, state: { theme: 'dark' } }; }

  async savePluginState(id, state) {
    this.log.push(['savePluginState', id, clone(state)]);
    this.snapshot.revision += 1;
    return { ok: true, revision: this.snapshot.revision };
  }

  async collectAwardBall(input) {
    this.log.push(['collectAwardBall', clone(input)]);
    this.snapshot.revision += 1;
    return { ok: true, revision: this.snapshot.revision, collectedExp: 8 };
  }

  async exportBundle() {
    this.log.push(['exportBundle']);
    return new Uint8Array([1, 2, 3, 4]);
  }

  async previewImport(bundle) {
    this.log.push(['previewImport', bundle.length]);
    return { preview: true, bytes: bundle.length, summary: { lives: 2 } };
  }

  async importBundle(bundle) {
    this.log.push(['importBundle', bundle.length]);
    this.snapshot.profile.level = 42;
    this.snapshot.revision += 1;
    return { ok: true, revision: this.snapshot.revision, snapshot: clone(this.snapshot) };
  }

  async getEventStats(input) {
    this.log.push(['getEventStats', clone(input)]);
    const eventId = (input.eventIds || [])[0] || '';
    return { [eventId]: { world: input.world, eventId, likeDelta: 2, dislikeDelta: 1, myVote: 1 } };
  }

  async setEventVote(input) {
    this.log.push(['setEventVote', clone(input)]);
    return {
      ok: true, world: input.world, eventId: input.eventId, value: input.value,
      myVote: input.value, likeDelta: input.value === 1 ? 3 : 2, dislikeDelta: input.value === -1 ? 2 : 1,
    };
  }
}

const tests = [];
function test(name, fn) { tests.push({ name, fn }); }
function pass(name) { console.log('PASS ' + name); }

test('open/load/hydrate', async () => {
  const port = new MockPort();
  const adapter = StoreCompat.create(port);
  await adapter.open();
  assert.equal(adapter.status, 'open');
  assert.equal(adapter.expectedRevision, 5);
  const data = {};
  assert.equal(adapter.hydrate(data), 14);
  assert.equal(data.level, 2);
  assert.equal(data.unExperience, 100);
  assert.equal(data.roles.length, 2);
  assert.deepEqual(data.usedCodes, ['test']);
  pass('open/load/hydrate');
});

test('save merges dirty profile and run into one checkpoint', async () => {
  const port = new MockPort();
  const adapter = StoreCompat.create(port);
  await adapter.open();
  const p1 = adapter.save({ level: 3, unExperience: 90 });
  const p2 = adapter.save({ level: 4, unExperience: 80 });
  const p3 = adapter.saveRun({ world: 'magic', rootId: '1000001', seed: 1, save: {}, extras: {} });
  await Promise.all([p1, p2, p3]);
  await adapter.flush();
  const commits = port.log.filter((x) => x[0] === 'commit');
  assert.equal(commits.length, 1);
  assert.equal(commits[0][1].profile.level, 4);
  assert.equal(commits[0][1].activeRun.world, 'magic');
  assert.equal(commits[0][1].expectedRevision, 5);
  assert.equal(port.snapshot.revision, 6);
  assert.equal(await adapter.loadRun().then((r) => r.world), 'magic');
  pass('save merges dirty profile and run into one checkpoint');
});

test('save carries award rain into the same checkpoint', async () => {
  const port = new MockPort();
  const adapter = StoreCompat.create(port);
  await adapter.open();
  const rain = { id: 'rain-1', total: 10, collected: 0, active: false, status: 'pending', balls: [{ id: 1, value: 10 }] };
  await adapter.save({ level: 3 }, rain);
  await adapter.flush();
  const commit = port.log.find((x) => x[0] === 'commit');
  assert.equal(commit[1].awardRain.id, 'rain-1');
  assert.equal(commit[1].awardRain.status, 'pending');
  assert.equal(adapter.snapshot.awardRain.id, 'rain-1');
  pass('save carries award rain into the same checkpoint');
});

test('addLife flushes profile first, then recordLife', async () => {
  const port = new MockPort();
  const adapter = StoreCompat.create(port);
  await adapter.open();
  adapter.save({ level: 7 });
  await adapter.addLife({ world: 'magic', events: [] });
  const names = port.log.map((x) => x[0]).filter((x) => x !== 'open');
  assert.deepEqual(names, ['commit', 'recordLife']);
  assert.equal(port.log.find((x) => x[0] === 'commit')[1].profile.level, 7);
  assert.equal(port.snapshot.activeRun, null);
  pass('addLife flushes profile first, then recordLife');
});

test('clearRun is idempotent and preserves revision tracking', async () => {
  const port = new MockPort();
  const adapter = StoreCompat.create(port);
  await adapter.open();
  await adapter.saveRun({ world: 'magic' });
  await adapter.clearRun();
  await adapter.clearRun();
  assert.equal(port.log.filter((x) => x[0] === 'clearRun').length, 2);
  assert.equal(await adapter.loadRun(), null);
  pass('clearRun is idempotent and preserves revision tracking');
});

test('revision conflict stops queue and can be reset', async () => {
  const port = new MockPort();
  let notified = null;
  const adapter = StoreCompat.create(port, { onConflict: (conflict) => { notified = conflict; } });
  await adapter.open();
  port.conflictOnce = true;
  await assert.rejects(
    adapter.save({ level: 9 }),
    (err) => err && err.error && err.error.code === 'REVISION_CONFLICT'
  );
  assert.equal(adapter.blocked, true);
  assert.equal(adapter.conflict.code, 'REVISION_CONFLICT');
  assert.equal(notified.code, 'REVISION_CONFLICT');
  await assert.rejects(adapter.save({ level: 10 }), (err) => (err.code || (err.error && err.error.code)) === 'REVISION_CONFLICT');
  assert.equal(port.log.filter((x) => x[0] === 'commit').length, 1);
  await adapter.resetAfterConflict();
  assert.equal(adapter.blocked, false);
  assert.equal(adapter.conflict, null);
  pass('revision conflict stops queue and can be reset');
});

test('event vote facade methods convert positional calls for the StorePort', async () => {
  const port = new MockPort();
  const { store } = StoreCompat.installLegacy(port, { replace: false });
  await store.init();
  assert.equal(typeof store.getEventStats, 'function');
  assert.equal(typeof store.setEventVote, 'function');
  const stats = await store.getEventStats('xiuxian', ['2000001']);
  assert.deepEqual(stats['2000001'], { world: 'xiuxian', eventId: '2000001', likeDelta: 2, dislikeDelta: 1, myVote: 1 });
  assert.deepEqual(port.log.find((x) => x[0] === 'getEventStats')[1], { world: 'xiuxian', eventIds: ['2000001'] });
  const result = await store.setEventVote('xiuxian', '2000001', -1);
  assert.deepEqual([result.likeDelta, result.dislikeDelta, result.myVote], [2, 2, -1]);
  assert.deepEqual(port.log.find((x) => x[0] === 'setEventVote')[1], { world: 'xiuxian', eventId: '2000001', value: -1 });
  const noVotePort = new MockPort();
  noVotePort.getEventStats = null;
  noVotePort.setEventVote = null;
  const noVotes = StoreCompat.create(noVotePort);
  await noVotes.open();
  await assert.rejects(noVotes.getEventStats('xiuxian', ['1']), (e) => e.code === 'SCHEMA_UNSUPPORTED');
  await assert.rejects(noVotes.setEventVote('xiuxian', '1', 1), (e) => e.code === 'SCHEMA_UNSUPPORTED');
  pass('event vote facade methods convert positional calls for the StorePort');
});

test('export/import bundle delegates to the StorePort', async () => {
  const port = new MockPort();
  const adapter = StoreCompat.create(port);
  await adapter.open();
  const bytes = await adapter.exportBundle();
  assert.deepEqual(Array.from(bytes), [1, 2, 3, 4]);
  const preview = await adapter.previewImport(new Uint8Array([9, 9]));
  assert.equal(preview.preview, true);
  assert.equal(preview.bytes, 2);
  const imported = await adapter.importBundle(new Uint8Array([9, 9]));
  assert.equal(imported.snapshot.profile.level, 42);
  assert.equal(adapter.snapshot.profile.level, 42);
  pass('export/import bundle delegates to the StorePort');
});

test('open failure is surfaced', async () => {
  const port = new MockPort();
  port.openError = { code: 'NETWORK_ERROR', message: 'offline' };
  const adapter = StoreCompat.create(port);
  await assert.rejects(adapter.open(), (err) => err.code === 'NETWORK_ERROR');
  assert.equal(adapter.status, 'error');
  await assert.rejects(adapter.load(), (err) => err.code === 'NETWORK_ERROR');
  pass('open failure is surfaced');
});

test('plugin state and award collection are critical and ordered', async () => {
  const port = new MockPort();
  const adapter = StoreCompat.create(port);
  await adapter.open();
  adapter.save({ level: 6 });
  await adapter.savePluginState('example.plugin', { theme: 'dark' });
  await adapter.collectAwardBall({ rainId: 'rain-1', ballId: 0 });
  const names = port.log.map((x) => x[0]).filter((x) => x !== 'open');
  assert.deepEqual(names, ['commit', 'savePluginState', 'collectAwardBall']);
  assert.equal(port.log.find((x) => x[0] === 'savePluginState')[1], 'example.plugin');
  assert.equal(port.log.find((x) => x[0] === 'collectAwardBall')[1].ballId, 0);
  pass('plugin state and award collection are critical and ordered');
});

test('installLegacy keeps the v1 Store shape', async () => {
  const port = new MockPort();
  const installed = StoreCompat.installLegacy(port, { replace: false, detail: 'mock' });
  const store = installed.store;
  assert.equal(await store.init(), 'sqlite');
  assert.equal(store.backend, 'sqlite');
  const data = {};
  assert.ok(store.hydrate(data) > 0);
  assert.equal(data.level, 2);
  await store.push({ level: 11 });
  await store.flush();
  assert.equal(store.snapshot.profile.level, 11);
  await store.saveRun({ world: 'xiuxian' });
  assert.equal((await store.loadRun()).world, 'xiuxian');
  await store.recordLife({ world: 'xiuxian', events: [] });
  assert.equal(store.snapshot.activeRun, null);
  assert.equal(store.livesRecorded, 1);
  assert.equal((await store.lives()).length, 2);
  await store.clearRun();
  assert.equal(await store.loadRun(), null);
  assert.deepEqual(Array.from(await store.exportBundle()), [1, 2, 3, 4]);
  const imported = await store.importBundle(new Uint8Array([5]));
  assert.equal(imported.ok, true);
  assert.equal(store.snapshot.profile.level, 42);
  pass('installLegacy keeps the v1 Store shape');
});

test('retryable failure keeps dirty sections', async () => {
  const port = new MockPort();
  const adapter = StoreCompat.create(port);
  await adapter.open();
  port.failOnce = { code: 'NETWORK_ERROR', message: 'offline', retryable: true };
  await assert.rejects(adapter.save({ level: 21 }), (err) => err.code === 'NETWORK_ERROR');
  assert.equal(adapter.dirty.profile.level, 21);
  adapter.save({ level: 22 });
  await adapter.flush();
  const commits = port.log.filter((x) => x[0] === 'commit');
  assert.equal(commits.length, 2);
  assert.equal(commits[1][1].profile.level, 22);
  pass('retryable failure keeps dirty sections');
});

test('close flushes pending writes', async () => {
  const port = new MockPort();
  const adapter = StoreCompat.create(port);
  await adapter.open();
  adapter.save({ level: 12 });
  await adapter.close();
  assert.equal(port.snapshot.profile.level, 12);
  assert.equal(port.log[port.log.length - 1][0], 'close');
  pass('close flushes pending writes');
});

let failures = 0;
for (const t of tests) {
  try {
    await t.fn();
  } catch (error) {
    failures++;
    console.log('FAIL ' + t.name);
    console.log(error && error.stack ? error.stack : error);
  }
}

console.log(failures ? `\nSTORE COMPAT TEST FAIL (${failures})` : '\nSTORE COMPAT TEST PASS');
process.exitCode = failures ? 1 : 0;
