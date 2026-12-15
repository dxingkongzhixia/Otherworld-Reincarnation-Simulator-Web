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
