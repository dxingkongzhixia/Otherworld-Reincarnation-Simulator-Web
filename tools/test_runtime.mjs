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
    crypto: globalThis.crypto,
    indexedDB,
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
    'web/engine.js',
    'web/meta.js',
    'web/adapters/store/sqlite-core.js',
    'web/adapters/store/browser-sqlite-store.js',
    'web/compat/store-compat.js',
    'web/runtime/runtime-context.js',
    'web/app/checkpoint-coordinator.js',
  ];
  for (const file of files) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), context, { filename: file });
  }
  return context;
}

function loadWasmBase64() {
  const context = { window: {} };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'web', 'vendor', 'sql.js', 'sql-wasm-base64.js'), 'utf8'), context);
  return context.window.__ISEKAI_SQL_WASM_BASE64__;
}

function base64ToU8(b64) {
  return Uint8Array.from(Buffer.from(b64, 'base64'));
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

async function main() {
  const SQL = await initSqlJs({ wasmBinary: base64ToU8(loadWasmBase64()).buffer });
  const schemaSql = fs.readFileSync(path.join(ROOT, 'db', 'schema-v4.sql'), 'utf8');
  const ctx = loadSandbox();
  const window = ctx.window;
  const Runtime = window.IsekaiRuntime;
  const BrowserSqliteStore = window.BrowserSqliteStore;
  const CheckpointCoordinator = window.CheckpointCoordinator;
  const Meta = window.Meta;
  const { World, Session } = window.Isekai;

  assert.ok(Runtime, 'Runtime missing');
  assert.ok(BrowserSqliteStore, 'BrowserSqliteStore missing');
  assert.ok(CheckpointCoordinator, 'CheckpointCoordinator missing');
  assert.ok(Meta && World && Session, 'v1 globals missing');

  const store = BrowserSqliteStore.create({ sqlJs: SQL, schemaSql, profileId: 'local:main' });
  const runtime = Runtime.create({
    store,
    mode: 'standalone',
    identity: { kind: 'local-guest', guestId: 'local-guest:main' },
  });
  const booted = await runtime.boot({ replace: true });
  assert.equal(booted.context.mode, 'standalone');
  assert.equal(booted.context.saveFormatVersion, 4);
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

  const status = store.getStatus();
  assert.equal(status.backend, 'browser-sqlite');
  assert.ok(status.revision >= 3);
  await runtime.close();
  assert.equal(store.status, 'closed');
  console.log('PASS RuntimeContext + CheckpointCoordinator + v1 engine/meta/Store bridge');
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
});
