import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function context() {
  const ctx = {
    window: {},
    console,
    setTimeout,
    clearTimeout,
    Date,
    Math,
    JSON,
    Object,
    Array,
    Number,
    String,
    Boolean,
    Set,
    Map,
    parseInt,
    parseFloat,
    isNaN,
  };
  vm.createContext(ctx);
  for (const f of ['web/data/magic.js', 'web/core/engine/engine-core.js', 'web/app/run-state.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  }
  return ctx;
}

const ctx = context();
const api = ctx.window.IsekaiCore;
const AppRunState = ctx.window.AppRunState;
assert.ok(api && AppRunState);

const world = new api.World(ctx.window.__WORLD_MAGIC__);
const session = new api.Session(world, { talents: [] }, 12345);
assert.equal(session.start(1000001), true);
for (let i = 0; i < 10 && !session.finished; i++) {
  if (session.current && session.current.hasChoice) session.choose(i % 2 === 0);
  else if (!session.proceed()) break;
}

const run = AppRunState.buildRun(session, 'magic', 1000001);
assert.equal(run.world, 'magic');
assert.equal(run.rootId, 1000001);
assert.equal(run.seed, 12345);
assert.ok(run.save && run.save.eventId);
assert.ok(Array.isArray(run.extras.talentIds));
assert.ok(Array.isArray(run.extras.consumed));
assert.ok(run.extras.history.length <= 80);
assert.equal(run.extras.eventsPlayed, session.eventsPlayed);

const restored = new api.Session(world, { talents: [] }, 1);
assert.equal(AppRunState.restoreSession(restored, run), true);
assert.deepEqual(Object.assign({}, restored.attrs), Object.assign({}, session.attrs));
assert.equal(restored.year, session.year, 'new magic checkpoints resume at the exact saved age');
assert.equal(run.extras.exactYear, true);

const legacyRun = JSON.parse(JSON.stringify(run));
delete legacyRun.extras.exactYear;
const restoredLegacyYear = new api.Session(world, { talents: [] }, 1);
assert.equal(AppRunState.restoreSession(restoredLegacyYear, legacyRun), true);
assert.equal(restoredLegacyYear.year, session.year + 1, 'legacy checkpoints keep the previous restore convention');
assert.equal(restored.eventsPlayed, session.eventsPlayed);
assert.deepEqual(Array.from(restored.talentIds).sort((a, b) => a - b), Array.from(session.talentIds).sort((a, b) => a - b));
assert.deepEqual(Array.from(restored.consumed).sort(), Array.from(session.consumed).sort());
assert.deepEqual(restored.history, session.history);
assert.equal('mechanicsState' in run.extras, false, 'default worlds keep activeRun.extras JSON unchanged');

// ADR-0122: mechanicsState round-trips through the engine-owned run envelope.
session.mechanicsState = { tide: 3, flags: { met: true } };
const runWithState = AppRunState.buildRun(session, 'magic', 1000001);
assert.equal(JSON.stringify(runWithState.extras.mechanicsState), JSON.stringify({ tide: 3, flags: { met: true } }));
const restoredState = new api.Session(world, { talents: [] }, 1);
assert.equal(AppRunState.restoreSession(restoredState, runWithState), true);
assert.equal(JSON.stringify(restoredState.mechanicsState), JSON.stringify({ tide: 3, flags: { met: true } }));
const restoredLegacy = new api.Session(world, { talents: [] }, 1);
restoredLegacy.mechanicsState = { stale: 1 };
assert.equal(AppRunState.restoreSession(restoredLegacy, run), true);
assert.equal(JSON.stringify(restoredLegacy.mechanicsState), '{}', 'run without mechanicsState restores an empty state');

const life = AppRunState.lifeRecord(session, 'magic', 1000001, 42);
assert.equal(life.expGain, 42);
assert.equal(life.world, 'magic');
assert.equal(life.eventsPlayed, session.eventsPlayed);
assert.equal(life.events.length, session.history.length);
assert.equal(life.events[0].id, session.history[0].id);
assert.equal(life.events[0].eventId, session.history[0].id);
assert.equal(life.events[0].delta, session.history[0].delta);

assert.equal(AppRunState.buildRun(null, 'magic', 1), null);
assert.equal(AppRunState.restoreSession(restored, null), false);
assert.equal(AppRunState.lifeRecord(null, 'magic', 1, 0), null);

console.log('APP FLOW TEST PASS');
