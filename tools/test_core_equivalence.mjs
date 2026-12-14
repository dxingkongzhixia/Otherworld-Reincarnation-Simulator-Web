import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function baseContext(extra = {}) {
  const localStorage = (() => {
    const data = new Map();
    return {
      getItem(k) { return data.has(k) ? data.get(k) : null; },
      setItem(k, v) { data.set(k, String(v)); },
      removeItem(k) { data.delete(k); },
      clear() { data.clear(); },
    };
  })();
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
    localStorage,
    ...extra,
  };
  ctx.window.localStorage = localStorage;
  vm.createContext(ctx);
  return ctx;
}

function loadEngine(file) {
  const ctx = baseContext();
  const files = ['web/data/magic.js', file];
  for (const f of files) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  }
  return ctx;
}

function runEngine(ctx, seed, choosePattern) {
  const api = ctx.window.Isekai || ctx.window.IsekaiCore;
  const world = new api.World(ctx.window.__WORLD_MAGIC__);
  const session = new api.Session(world, { talents: [] }, seed);
  assert.equal(session.start(1000001), true);
  let guard = 0;
  while (!session.finished && guard++ < 5000) {
    if (session.current && session.current.hasChoice) session.choose(choosePattern(guard));
    else if (!session.proceed()) break;
  }
  return {
    eventCount: world.events.size,
    rootCount: world.roots.length,
    finished: session.finished,
    reason: session.reason,
    year: session.year,
    eventsPlayed: session.eventsPlayed,
    attrs: Object.assign({}, session.attrs),
    talentIds: Array.from(session.talentIds).sort((a, b) => a - b),
    history: session.history.map((h) => ({ year: h.year, id: h.id, content: h.content, delta: h.delta })),
    save: session.toSaveData(),
  };
}

function loadMeta(file) {
  const ctx = baseContext();
  ctx.window.__META_DATA__ = { gifts: [], talks: [], codes: [] };
  vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), ctx, { filename: file });
  return ctx;
}

function exerciseMeta(ctx) {
  const Meta = ctx.window.Meta || ctx.window.MetaCore;
  const data = Meta.load();
  data.unExperience = 50000;
  const ups = Meta.upgradeOnce();
  const add = Meta.addPoint('powerAtt');
  const reset = Meta.resetPoints();
  data.roles[0].level = 5;
  const bondIds = Meta.bondTalentIds();
  const redeem = Meta.redeemCode('test');
  data.unExperience += 1000;
  const rain = Meta.beginAwardRain(100, { seed: 42, count: 10 });
  const gift = Meta.sendGift(1);
  const refresh = Meta.refreshDaily();
  return {
    ups,
    add,
    reset,
    bondIds,
    redeem,
    gift,
    refresh,
    data: JSON.parse(JSON.stringify(data)),
    rain: JSON.parse(JSON.stringify(Meta.awardRainState())),
    functions: {
      expForLevel: [0, 1, 2, 10, 50].map((n) => Meta.expForLevel(n)),
      bondLevelCost: [[0, 0], [1, 0], [5, 0], [0, 1], [5, 1]].map(([l, r]) => Meta.bondLevelCost(l, r)),
      bondTier: [0, 4, 5, 14, 15, 19, 20, 21].map((n) => Meta.bondTier(n)),
    },
  };
}

function normalized(value) {
  return JSON.parse(JSON.stringify(value));
}

function main() {
  const oldEngine = loadEngine('web/engine.js');
  const newEngine = loadEngine('web/core/engine/engine-core.js');
  for (let i = 0; i < 40; i++) {
    const seed = 1000 + i * 7919;
    const pattern = (n) => n % 2 === 0;
    const a = runEngine(oldEngine, seed, pattern);
    const b = runEngine(newEngine, seed, pattern);
    assert.deepEqual(normalized(b), normalized(a), `engine mismatch seed=${seed}`);
  }
  console.log('PASS engine-core equivalence (40 seeds)');

  const oldMeta = loadMeta('web/meta.js');
  const newMeta = loadMeta('web/core/meta/meta-core.js');
  const a = exerciseMeta(oldMeta);
  const b = exerciseMeta(newMeta);
  assert.deepEqual(normalized(b), normalized(a), 'meta mismatch');
  console.log('PASS meta-core equivalence (upgrade/add/reset/bond/code/award/gift)');

  console.log('\nCORE EQUIVALENCE PASS');
}

try {
  main();
} catch (error) {
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
}
