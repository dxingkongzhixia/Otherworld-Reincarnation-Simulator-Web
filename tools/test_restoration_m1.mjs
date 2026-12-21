/**
 * M1 玩法复原单测：License-free pure core checks.
 * Covers TalentRepository.roll semantics and PlayerDataStore.enter_life reset
 * semantics recovered by a64dis (2026-12-15).
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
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

const localStorage = makeLocalStorage();
const ctx = {
  window: {},
  console,
  localStorage,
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
ctx.window.localStorage = localStorage;
vm.createContext(ctx);
for (const f of [
  'web/data/magic.js',
  'web/data/xiuxian.js',
  'web/data/talents.js',
  'web/data/meta-data.js',
  'web/core/engine/engine-core.js',
  'web/core/meta/meta-core.js',
]) {
  vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
}

const Isekai = ctx.window.IsekaiCore;
const Meta = ctx.window.MetaCore;
vm.runInContext(fs.readFileSync(path.join(ROOT, 'web/app/play-setup.js'), 'utf8'), ctx, { filename: 'play-setup.js' });

/* ---- TalentRepository.roll: 只看 hidden!=1；Fisher-Yates j∈[0,i) ---- */
const pool = [
  { id: 1, weight: 0, hidden: 0 },
  { id: 2, weight: 5, hidden: 1 },
  { id: 3, weight: 1, hidden: 0 },
  { id: 4, weight: 2, hidden: 0 },
];
const seq = [0.9, 0.4];
const rng = () => seq.shift();
assert.equal(JSON.stringify(Isekai.rollTalents(pool, 2, rng).map((t) => t.id)), '[4,1]');
assert.equal(JSON.stringify(Isekai.rollTalents(pool, 99, () => 0.5).map((t) => t.id).sort()), '[1,3,4]');
const magic10 = Isekai.rollTalents(ctx.window.__TALENTS__.magic, 10, Isekai.mulberry32(7));
assert.equal(magic10.length, 10);
assert.equal(new Set(magic10.map((t) => t.id)).size, 10);
assert.ok(magic10.some((t) => t.weight === 0), 'weight=0 non-hidden talents are in the roll pool');
assert.ok(!magic10.some((t) => t.hidden === 1));

/* ---- PlaySetup state transitions and stale world selection ---- */
const setupState = { worldKey: 'custom', world: { property: { points: 9, slots: [
  { key: 'might', attr: 'str', metaKey: 'powerAtt', label: '??' },
  { key: 'focus', attr: 'wit', metaKey: 'wisdomAtt', label: '??' },
] } } };
const setup = ctx.window.PlaySetup.create({ state: setupState, talents: { custom: pool }, rollTalents: Isekai.rollTalents,
  worldRuntime: Isekai, legacyPropertySlots: [], legacyPropertySlotKeys: [], talentRollCount: 3, talentMaxChoice: 2,
  propertyStartPoint: 20, random: () => 0.5 });
assert.equal(setup.rollShownTalents().length, 3);
assert.equal(setup.canSubmitTalents(), false);
setup.toggleTalent(setupState.shownTalents[0]);
setup.toggleTalent(setupState.shownTalents[1]);
assert.equal(setup.canSubmitTalents(), true);
assert.equal(setup.selectAllTalents(), true);
setup.enterProperty({ powerAtt: 2, wisdomAtt: -1 });
assert.equal(setup.changeProperty('might', 1), true);
assert.equal(setup.randomPropertyPoints(), true);
assert.equal(setupState.available, 0);
assert.equal(Object.values(setupState.propAdd).reduce((sum, value) => sum + value, 0), 9);
const bonuses = setup.attrBonuses();
assert.equal(bonuses.str, 2 + setupState.propAdd.might);
assert.equal(bonuses.wit, -1 + setupState.propAdd.focus);
assert.equal(setup.rootIdForWorld('magic'), 1000001);
let selectedPlugin = '';
assert.equal(await setup.selectWorld('px-world', {
  directory: { get: () => ({ kind: 'plugin', id: 'px-world', playable: true, available: true }) },
  onPlugin: (entry) => { selectedPlugin = entry.id; return true; },
}), true);
assert.equal(selectedPlugin, 'px-world');
let resolveWorld;
let staleRuntime;
const staleSelection = setup.selectWorld('custom', {
  worldData: { custom: { payload: () => ({}) } },
  createRuntime: () => (staleRuntime = { ensureWorld: () => new Promise((resolve) => { resolveWorld = resolve; }), dispose() { this.disposed = true; } }),
});
await Promise.resolve();
await setup.selectWorld('px-next', {
  directory: { get: () => ({ kind: 'plugin', id: 'px-next', playable: true, available: true }) },
  onPlugin: () => true,
});
resolveWorld({ property: { slots: [] } });
assert.equal(await staleSelection, false);
assert.equal(staleRuntime.disposed, true);

/* ---- PlayerDataStore.load / enter_life ---- */
localStorage.clear();
const data = Meta.load();
assert.equal(data.powerAtt, 0);
assert.equal(data.wisdomAtt, 0);
assert.equal(data.physiqueAtt, 0);
assert.equal(data.familyAtt, 0);
assert.equal(data.resetUnmber, 1);
data.level = 7;
data.useProgressExp = 99;
data.unExperience = 0;
Meta.onEnterLife();
assert.equal(data.level, 1);
assert.equal(data.useProgressExp, 0);
assert.equal(data.unExperience, 100);
data.level = 4;
data.useProgressExp = 12;
data.unExperience = 250;
Meta.onEnterLife();
assert.equal(data.level, 1);
assert.equal(data.useProgressExp, 0);
assert.equal(data.unExperience, 250, 'positive unExperience must be preserved');
data.unExperience = -5;
Meta.onEnterLife();
assert.equal(data.unExperience, 100);

console.log('RESTORATION M1 TEST PASS');
