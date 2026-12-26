/**
 * P5 core self-check (formerly old/new equivalence).
 *
 * `web/engine.js` and `web/meta.js` compatibility copies were removed in
 * ADR-0062, so there is no second implementation left to diff against. This
 * test pins the core behavior as a frozen baseline instead:
 *
 *   - engine-core: 40 seeds + fixed choice pattern on the magic world;
 *     structural invariants (finished / history / save_data) and a SHA-256
 *     digest over every run's history, attrs, talents and save_data;
 *   - meta-core: upgrade / add / reset / bond / redeem / award rain / gift /
 *     refreshDaily / talk under a fixed clock and the real meta-data; structural
 *     invariants and a SHA-256 digest over the resulting state.
 *
 * A digest mismatch means gameplay behavior changed. Verify the change is
 * intended, then update the expected digest in the same commit and note it in
 * the ADR. The file name is kept so tools/check.mjs (`core-equivalence` step)
 * and existing docs keep pointing at one gate.
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { runSchemaConsistency } from './schema_consistency.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIXED_NOW = '2026-12-14T04:00:00.000Z';
// Update only for an intended gameplay change (and say so in the ADR).
const EXPECTED_ENGINE_DIGEST = 'ba6d2541b6e32bed01a7863457d68cae1c0d65576df0fa4295d655c720c9770e'; // 2026-12-27 round-5 audit fixes: Luoben 2F/3F natural chain, signpost trap node, 1210207/1210189, 9020316/weights, typo cleanups (6,912 events)
// ADR-0122: xiuxian (4554 events, long lives, heavy branch-year usage) is pinned
// separately so engine/mechanics refactors get branch-path regression coverage.
const EXPECTED_XIUXIAN_DIGEST = '036b51e23ed3df72226eb5fdf46d4c3b63e8e4ffc2345157eb76fa3a12326097';
// ADR-0073: award balls now follow SoulStrengthenController.spawn_award
// (level_exp formula, RNG order, spawned/delay state) instead of total splitting.
// ADR-0108: eventVotes removed from Meta profile JSON (votes live in event_votes table).
const EXPECTED_META_DIGEST = 'b2ff63d9dbbb2a7623f055dda1082184189074ba8ad74e9150d72cb149beb170';

/** Deterministic clock: meta's daily reset / gift weekday depend on "today". */
function fixedDate() {
  const RealDate = Date;
  const fixed = RealDate.parse(FIXED_NOW);
  class FixedDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(fixed);
      else super(...args);
    }
    static now() { return fixed; }
  }
  return FixedDate;
}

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
    Date: fixedDate(),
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

function loadEngine() {
  const ctx = baseContext();
  for (const f of ['web/data/magic.js', 'web/data/xiuxian.js', 'web/core/engine/engine-core.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  }
  assert.ok(ctx.window.IsekaiCore, 'engine-core.js must expose window.IsekaiCore');
  return ctx;
}

function runEngine(ctx, seed, choosePattern, worldGlobal = '__WORLD_MAGIC__', rootId = 1000001) {
  const api = ctx.window.IsekaiCore;
  const world = new api.World(ctx.window[worldGlobal]);
  const session = new api.Session(world, { talents: [] }, seed);
  assert.equal(session.start(rootId), true);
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

function loadMeta() {
  const ctx = baseContext();
  for (const f of ['web/data/meta-data.js', 'web/core/meta/meta-core.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  }
  assert.ok(ctx.window.MetaCore, 'meta-core.js must expose window.MetaCore');
  return ctx;
}

function exerciseMeta(ctx) {
  const Meta = ctx.window.MetaCore;
  const data = Meta.load();
  data.unExperience = 50000;
  data.level = 5;
  let ups = 0;
  for (let i = 0; i < 300; i++) ups += Meta.upgradeOnce();
  const add = Meta.addPoint('powerAtt');
  const reset = Meta.resetPoints();
  data.roles[0].level = 5;
  const bondIds = Meta.bondTalentIds();
  const redeem = Meta.redeemCode('test');
  const redeemAgain = Meta.redeemCode('test');
  data.unExperience += 1000;
  const rain = Meta.beginAwardRain(100, { seed: 42, count: 10 });
  Meta.startAwardRain();
  const collected = Meta.collectAward(rain.balls[0] ? rain.balls[0].id : 1);
  Meta.tickAwardFlow(2); // ADR-0101：1.0s wait + 0.1s×5 分段入账，测试直接推进到完成
  const gift = Meta.sendGift(1);
  const giftBroke = Meta.sendGift(999);
  const giftSsr = Meta.sendGift(1, 1);
  Meta.refreshDaily();
  return {
    ups,
    add,
    reset,
    bondIds,
    redeem,
    redeemAgain,
    gift,
    giftBroke,
    giftSsr,
    collected,
    talk: Meta.talkFor(0, 5, 1, 0),
    talkSsr: Meta.talkFor(1, 5, 1, 0),
    talkStages: [0, 4, 5, 9, 10, 14, 15, 19, 20].map((n) => Meta.talkStage(n)),
    bonusText: Meta.bonusText(2),
    rain: JSON.parse(JSON.stringify(Meta.awardRainState())),
    data: JSON.parse(JSON.stringify(data)),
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

function digest(value) {
  return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function main() {
  runSchemaConsistency();
  // The legacy copies are gone for good (ADR-0062); keep it that way.
  for (const legacy of ['web/engine.js', 'web/meta.js']) {
    assert.equal(fs.existsSync(path.join(ROOT, legacy)), false,
      legacy + ' compatibility copy must stay deleted; use web/core/');
  }
  const html = fs.readFileSync(path.join(ROOT, 'web', 'index.html'), 'utf8');
  assert.ok(/<script src="core\/engine\/engine-core\.js(?:\?v=[^"]+)?"><\/script>/.test(html), 'index.html must load core/engine/engine-core.js');
  assert.ok(/<script src="core\/meta\/meta-core\.js(?:\?v=[^"]+)?"><\/script>/.test(html), 'index.html must load core/meta/meta-core.js');
  assert.ok(!/<script[^>]+src="engine\.js"/.test(html), 'index.html must not load the removed engine.js copy');
  assert.ok(!/<script[^>]+src="meta\.js"/.test(html), 'index.html must not load the removed meta.js copy');

  /* ---------------- engine-core ---------------- */
  const engineCtx = loadEngine();
  const runs = [];
  for (let i = 0; i < 40; i++) {
    const seed = 1000 + i * 7919;
    const pattern = (n) => n % 2 === 0;
    const r = runEngine(engineCtx, seed, pattern);
    assert.equal(r.finished, true, `seed=${seed} did not finish`);
    assert.ok(r.eventsPlayed > 0, `seed=${seed} played no events`);
    assert.equal(r.history.length, r.eventsPlayed, `seed=${seed} history/eventsPlayed mismatch`);
    assert.equal(r.eventCount, 6912, 'magic event pool changed');
    assert.equal(r.rootCount, 160, 'magic root pool changed');
    const save = r.save;
    for (const key of ['version', 'eventId', 'year', 'ended', 'str', 'wit', 'physique', 'fam',
      'phy', 'lick', 'agi', 'charm', 'site', 'profession']) {
      assert.ok(key in save, `seed=${seed} save_data missing ${key}`);
    }
    assert.equal(typeof save.eventId, 'number', `seed=${seed} save_data.eventId must stay a number`);
    runs.push(normalized(r));
  }
  const engineDigest = digest(runs);
  assert.equal(engineDigest, EXPECTED_ENGINE_DIGEST,
    'engine-core behavior digest changed; verify the gameplay change is intended, then update EXPECTED_ENGINE_DIGEST. actual=' + engineDigest);
  console.log('PASS engine-core self-check (40 seeds, digest ' + engineDigest.slice(0, 12) + '…)');

  /* ---------------- engine-core · xiuxian regression ---------------- */
  const xiuxianRuns = [];
  for (let i = 0; i < 40; i++) {
    const seed = 1000 + i * 7919;
    const pattern = (n) => n % 2 === 0;
    const r = runEngine(engineCtx, seed, pattern, '__WORLD_XIUXIAN__', 2000001);
    assert.equal(r.finished, true, `xiuxian seed=${seed} did not finish`);
    assert.ok(r.eventsPlayed > 0, `xiuxian seed=${seed} played no events`);
    assert.equal(r.history.length, r.eventsPlayed, `xiuxian seed=${seed} history/eventsPlayed mismatch`);
    assert.equal(r.eventCount, 4554, 'xiuxian event pool changed');
    assert.equal(r.rootCount, 3, 'xiuxian root pool changed');
    xiuxianRuns.push(normalized(r));
  }
  const xiuxianDigest = digest(xiuxianRuns);
  assert.equal(xiuxianDigest, EXPECTED_XIUXIAN_DIGEST,
    'xiuxian engine behavior digest changed; actual=' + xiuxianDigest);
  console.log('PASS xiuxian self-check (40 seeds, digest ' + xiuxianDigest.slice(0, 12) + '…)');

  /* ---------------- meta-core ---------------- */
  const metaCtx = loadMeta();
  const meta = normalized(exerciseMeta(metaCtx));
  assert.ok(meta.ups > 0, 'upgradeOnce should have leveled up at level 5 with 50k experience');
  assert.equal(meta.add, true, 'addPoint should succeed while attribute points remain');
  assert.equal(meta.reset, true, 'resetPoints should succeed while resets remain');
  assert.deepEqual(meta.bondIds, [89], 'SR level 5 unlocks bond talent 89 only');
  assert.equal(meta.redeem.ok, true, 'code "test" should be redeemable once');
  assert.equal(meta.redeemAgain.ok, false, 'a code must not be redeemed twice');
  assert.equal(meta.gift.ok, true, 'gift 1 should be affordable');
  assert.equal(meta.giftBroke.ok, false, 'unknown gift id must be rejected');
  assert.equal(meta.giftSsr.ok, true, 'SSR gift should work once SR level 5 unlocked it');
  assert.equal(meta.collected.ok, true, 'first award ball should be collectable');
  assert.ok(meta.talk.length > 0, 'bond talk for SR level 5 should resolve from meta-data');
  assert.ok(meta.talkSsr.length > 0, 'bond talk for SSR level 5 should resolve from meta-data');
  assert.deepEqual(meta.talkStages, [0, 0, 1, 1, 2, 2, 3, 3, 4], 'talk_stage boundaries');
  assert.ok(meta.bonusText.indexOf('今日+20%：') === 0, 'bonus_text should list Wednesday bonus gifts');
  assert.equal('eventVotes' in meta.data, false, 'v6 profile JSON must not carry eventVotes');
  assert.equal(metaCtx.window.MetaCore.toggleEventVote, undefined, 'event voting moved to EventVotes / event_votes table');
  assert.equal(metaCtx.window.MetaCore.getEventVote, undefined, 'event voting moved to EventVotes / event_votes table');
  const metaDigest = digest(meta);
  assert.equal(metaDigest, EXPECTED_META_DIGEST,
    'meta-core behavior digest changed; verify the gameplay change is intended, then update EXPECTED_META_DIGEST. actual=' + metaDigest);
  console.log('PASS meta-core self-check (upgrade/add/reset/bond/code/award/gift/talk, digest ' + metaDigest.slice(0, 12) + '…)');

  console.log('\nCORE SELF-CHECK PASS');
}

try {
  main();
} catch (error) {
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
}
