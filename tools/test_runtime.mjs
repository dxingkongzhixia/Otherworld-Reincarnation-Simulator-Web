import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function makeLocalStorage() {
  const data = new Map();
  return {
    getItem(key) { return data.has(key) ? data.get(key) : null; },
    setItem(key, value) { data.set(key, String(value)); },
    removeItem(key) { data.delete(key); },
    clear() { data.clear(); },
  };
}

function loadSandbox() {
  const localStorage = makeLocalStorage();
  const context = {
    window: {},
    console,
    setTimeout,
    clearTimeout,
    atob,
    btoa,
    fetch,
    AbortController,
    crypto: globalThis.crypto,
    localStorage,
    Date,
    Math,
    JSON,
    Object,
    Array,
    Number,
    String,
    Boolean,
    parseInt,
    parseFloat,
    isNaN,
  };
  context.window.localStorage = localStorage;
  vm.createContext(context);
  const files = [
    'web/data/magic.js',
    'web/core/engine/engine-core.js',
    'web/core/engine/engine-entry.js',
    'web/core/meta/meta-core.js',
    'web/core/meta/meta-entry.js',
    'web/adapters/store/local-sqlite-store.js',
    'web/compat/store-compat.js',
    'web/runtime/runtime-context.js',
    'web/app/checkpoint-coordinator.js',
  ];
  for (const file of files) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), context, { filename: file });
  }
  return context;
}

function runPayload(session, world, seed) {
  return {
    world,
    rootId: '1000001',
    seed,
    save: session.toSaveData(),
    extras: {
      talentIds: Array.from(session.talentIds),
      consumed: Array.from(session.consumed).map(String),
      eventsPlayed: session.eventsPlayed,
      history: session.history.slice(),
    },
  };
}

/** Minimal window/document target for bindPageLifecycle(). */
function fakeWindow() {
  const winOn = {};
  const docOn = {};
  const doc = {
    visibilityState: 'visible',
    addEventListener(type, fn) { (docOn[type] = docOn[type] || []).push(fn); },
    removeEventListener(type, fn) { docOn[type] = (docOn[type] || []).filter((f) => f !== fn); },
    dispatch(type) { (docOn[type] || []).slice().forEach((fn) => fn({ type })); },
  };
  return {
    document: doc,
    addEventListener(type, fn) { (winOn[type] = winOn[type] || []).push(fn); },
    removeEventListener(type, fn) { winOn[type] = (winOn[type] || []).filter((f) => f !== fn); },
    dispatch(type) { (winOn[type] || []).slice().forEach((fn) => fn({ type })); },
  };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  const tmp = path.join(ROOT, '_tmp', 'runtime-test');
  fs.mkdirSync(tmp, { recursive: true });
  const dbPath = path.join(tmp, 'runtime.db');
  for (const suffix of ['', '-wal', '-shm']) {
    try { fs.unlinkSync(dbPath + suffix); } catch (e) { /* ignore */ }
  }
  const port = 8892;
  const url = `http://127.0.0.1:${port}/api/v1/store/rpc`;
  const child = spawn('python', [path.join(ROOT, 'tools', 'store_server.py'), '--db', dbPath, '--port', String(port)], {
    cwd: ROOT, stdio: 'ignore',
  });
  child.unref();
  process.on('exit', () => { try { child.kill(); } catch (e) { /* ignore */ } });
  let ready = false;
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(url, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ method: 'status', params: {} }),
      });
      if (res.ok) { ready = true; break; }
    } catch (e) { /* retry */ }
    await sleep(100);
  }
  assert.equal(ready, true, 'runtime local store server did not start');

  const ctx = loadSandbox();
  const window = ctx.window;
  const Runtime = window.IsekaiRuntime;
  const LocalSqliteStore = window.LocalSqliteStore;
  const CheckpointCoordinator = window.CheckpointCoordinator;
  const Meta = window.Meta;
  const { World, Session } = window.Isekai;

  assert.ok(Runtime, 'Runtime missing');
  assert.ok(LocalSqliteStore, 'LocalSqliteStore missing');
  assert.ok(CheckpointCoordinator, 'CheckpointCoordinator missing');
  assert.ok(Meta && World && Session, 'core globals missing');

  const store = LocalSqliteStore.create({ baseUrl: url });
  const runtime = Runtime.create({
    store,
    mode: 'local',
    identity: { kind: 'local-guest', guestId: 'local-guest:main' },
  });
  const booted = await runtime.boot({ replace: true });
  assert.equal(booted.context.mode, 'local');
  assert.equal(booted.context.saveFormatVersion, 6);
  assert.equal(booted.context.capabilities.persistentStore, true);
  assert.equal(booted.context.identity.guestId, 'local-guest:main');
  assert.equal(window.Store, booted.legacy.store);

  const legacy = booted.legacy.store;
  assert.equal(await legacy.init(), 'sqlite');
  Meta.load();
  const adopted = legacy.hydrate(Meta.data);
  assert.ok(adopted > 0);
  assert.equal(Meta.data.unExperience, 0);
  Meta.refreshDaily();

  const world = new World(window.__WORLD_MAGIC__);
  const session = new Session(world, { talents: [] }, 12345);
  assert.equal(session.start(1000001), true);
  const run = runPayload(session, 'magic', 12345);
  await legacy.saveRun(run);
  await legacy.flush();
  const loadedRun = await legacy.loadRun();
  assert.equal(loadedRun.save.eventId, run.save.eventId);
  assert.equal(loadedRun.world, 'magic');
  assert.equal(legacy.snapshot.activeRun.world, 'magic');

  const profile = legacy.snapshot.profile;
  await legacy.recordLife({
    world: 'magic',
    seed: 12345,
    rootId: '1000001',
    years: session.year,
    eventsPlayed: session.eventsPlayed,
    reason: session.reason || '测试结束',
    expGain: 10,
    attrs: session.attrs,
    talents: session.talents.map((t) => t.name),
    events: session.history.map((h) => ({ year: h.year, eventId: h.id, content: h.content, delta: h.delta })),
    profile,
  });
  await legacy.flush();
  assert.equal(await legacy.loadRun(), null);
  const lives = await legacy.lives();
  assert.equal(lives.length, 1);
  assert.equal(lives[0].world, 'magic');

  const adapter = booted.legacy.adapter;
  const coordinator = CheckpointCoordinator.create(adapter, { debounceMs: 5 });
  coordinator.markProfile(Object.assign({}, legacy.snapshot.profile, { level: 2 }), 'coordinator-profile');
  await coordinator.flush();
  assert.equal(legacy.snapshot.profile.level, 2);
  coordinator.markRun(run, 'coordinator-run');
  await coordinator.flush();
  assert.equal((await legacy.loadRun()).world, 'magic');

  /* ---------------- debounce policy + eager run checkpoints ---------------- */
  const debounceFor = CheckpointCoordinator.debounceFor;
  assert.equal(debounceFor('local-sqlite'), 400, 'v6 local backend debounces ordinary checkpoints');
  assert.equal(debounceFor('remote-sqlite'), 400, 'v6 remote backend debounces ordinary checkpoints');
  assert.equal(debounceFor(''), 0, 'unknown backend (not open yet) stays eager');
  assert.equal(CheckpointCoordinator.DEFAULT_DEBOUNCE_MS, 400);

  // Real LocalSqliteStore adapter: ordinary checkpoints get 400ms, but run
  // checkpoints stay eager and land well inside 60ms (refresh-safe).
  const v6Default = CheckpointCoordinator.create(adapter);
  assert.equal(v6Default.debounceWindow(), 400, 'v6 local backend must debounce ordinary checkpoints at 400ms');
  assert.equal(v6Default.runWindow(), 0, 'v6 run checkpoints must stay eager');
  const eagerRun = {
    world: 'magic',
    rootId: 1000001,
    seed: 12345,
    save: Object.assign({}, run.save, { eventId: 1000002, year: 3 }),
    extras: run.extras,
  };
  v6Default.markRun(eagerRun, 'event');
  await sleep(60);
  assert.equal((await legacy.loadRun()).save.eventId, 1000002, 'v6 run must be committed eagerly (no flush call, <60ms)');
  assert.equal(legacy.snapshot.activeRun.save.eventId, 1000002);
  assert.equal(CheckpointCoordinator.create(adapter, { runDebounceMs: 25 }).runWindow(), 25);
  assert.equal(CheckpointCoordinator.create(adapter, { debounceMs: 30 }).runWindow(), 30);
  assert.equal(CheckpointCoordinator.create(adapter, { debounceMs: 30, runDebounceMs: 25 }).runWindow(), 25);

  /* ---------------- pagehide / visibilitychange flush ---------------- */
  const lifeCoordinator = CheckpointCoordinator.create(adapter, { debounceMs: 400 });
  const target = fakeWindow();
  lifeCoordinator.bindPageLifecycle(target);
  const hiddenRun = Object.assign({}, eagerRun, { save: Object.assign({}, eagerRun.save, { eventId: 1000003, year: 4 }) });
  lifeCoordinator.markRun(hiddenRun, 'event');
  await sleep(30);
  assert.equal(legacy.snapshot.activeRun.save.eventId, 1000002, 'debounced run mark must wait while the page stays visible');
  target.dispatch('pagehide');
  await sleep(100);
  assert.equal(legacy.snapshot.activeRun.save.eventId, 1000003, 'pagehide must flush the pending run checkpoint');

  const hiddenRun2 = Object.assign({}, eagerRun, { save: Object.assign({}, eagerRun.save, { eventId: 1000004, year: 5 }) });
  lifeCoordinator.markRun(hiddenRun2, 'event');
  target.document.visibilityState = 'visible';
  target.document.dispatch('visibilitychange');
  await sleep(30);
  assert.equal(legacy.snapshot.activeRun.save.eventId, 1000003, 'becoming visible must not flush');
  target.document.visibilityState = 'hidden';
  target.document.dispatch('visibilitychange');
  await sleep(100);
  assert.equal(legacy.snapshot.activeRun.save.eventId, 1000004, 'visibilitychange -> hidden must flush the pending run checkpoint');
  lifeCoordinator.unbindPageLifecycle(target);

  /* ---------------- endLife ordering: flush before clearRun ---------------- */
  const endRun = Object.assign({}, run, { save: Object.assign({}, run.save, { eventId: 1000001, year: 9 }) });
  const endCoordinator = CheckpointCoordinator.create(adapter, { debounceMs: 30 });
  endCoordinator.markRun(endRun, 'end-life-pending');
  const order = [];
  await endCoordinator.critical('end-life', async () => {
    order.push('clear');
    await legacy.clearRun();
    order.push('clear-done');
  });
  order.push('after');
  await sleep(80);
  assert.deepEqual(order, ['clear', 'clear-done', 'after']);
  assert.equal(legacy.snapshot.activeRun, null, 'activeRun snapshot must stay cleared');
  assert.equal(await legacy.loadRun(), null, 'pending run must be flushed before clearRun and never resurrected after it');

  const status = store.getStatus();
  assert.equal(status.backend, 'local-sqlite');
  assert.ok(status.revision >= 3);
  await runtime.close();
  assert.equal(store.status, 'closed');
  console.log('PASS CheckpointCoordinator eager run + profile debounce (v6 400ms) + pagehide/visibilitychange + endLife order');
  console.log('PASS RuntimeContext + CheckpointCoordinator + v6 engine/meta/Store bridge');
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
});
