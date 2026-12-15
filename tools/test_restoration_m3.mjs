/**
 * 玩法复原 M3：经验雨（SoulStrengthenController.spawn_award / debug_trigger_rain /
 * refresh_award 计时器）+ upgrade_once 的数值口径（ADR-0073）。
 *
 * 用法：node tools/test_restoration_m3.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function context() {
  const data = new Map();
  const localStorage = {
    getItem(k) { return data.has(k) ? data.get(k) : null; },
    setItem(k, v) { data.set(k, String(v)); },
    removeItem(k) { data.delete(k); },
    clear() { data.clear(); },
  };
  const ctx = {
    window: {}, console, setTimeout, clearTimeout, Date, Math, JSON, Object,
    Array, Number, String, Boolean, Set, Map, BigInt, parseInt, parseFloat, isNaN,
    localStorage,
  };
  ctx.window.localStorage = localStorage;
  vm.createContext(ctx);
  for (const file of ['web/data/meta-data.js', 'web/core/meta/meta-core.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), ctx, { filename: file });
  }
  return ctx.window.MetaCore;
}

function compact(balls) {
  const out = [];
  for (const b of balls) out.push([b.id, b.value, b.gold, b.side, b.delay]);
  return out;
}

const Meta = context();
Meta.load();
const j = (v) => JSON.parse(JSON.stringify(v));

// 1. spawn_award 公式 + RNG 顺序的固定基线（level 0/5，seed 42，count 10）。
assert.deepEqual(compact(Meta.buildAwardRain(0, 0, 42, 10)), [
  [1, 100, false, 'left', 2], [2, 100, false, 'right', 1],
  [3, 101, false, 'left', 3], [4, 100, false, 'left', 3],
  [5, 7, true, 'right', 3], [6, 98, false, 'left', 3],
  [7, 101, false, 'left', 1], [8, 101, false, 'left', 2],
  [9, 99, false, 'right', 2], [10, 100, false, 'left', 1],
]);
assert.deepEqual(compact(Meta.buildAwardRain(0, 5, 42, 10)), [
  [1, 231, false, 'left', 2], [2, 230, false, 'right', 1],
  [3, 233, false, 'left', 3], [4, 230, false, 'left', 3],
  [5, 43, true, 'right', 3], [6, 226, false, 'left', 3],
  [7, 232, false, 'left', 1], [8, 232, false, 'left', 2],
  [9, 229, false, 'right', 2], [10, 230, false, 'left', 1],
]);

// 2. debug_trigger_rain：20–29 颗、level 取当前等级、active、timer=0 立即生成第一颗。
Meta.data.level = 3;
const debugRain = Meta.debugTriggerRain({ seed: 123 });
assert.ok(debugRain.balls.length >= 20 && debugRain.balls.length <= 29,
  'debug rain should have 20–29 balls, got ' + debugRain.balls.length);
assert.equal(debugRain.total, debugRain.balls.reduce((s, b) => s + b.value, 0));
assert.equal(debugRain.active, true);
assert.equal(debugRain.status, 'active');
assert.equal(debugRain.level, 3);
assert.deepEqual(j(debugRain.balls.filter((b) => b.spawned).map((b) => b.id)), [1]);
assert.ok(debugRain.balls.slice(1).every((b) => !b.spawned));

// 3. refresh_award 的 award_timer：每颗球按 delay 逐颗出现。
Meta.beginAwardRain(0, { seed: 42, count: 3, level: 0 });
Meta.startAwardRain();
const rain = Meta.awardRain;
assert.deepEqual(j(rain.balls.filter((b) => b.spawned).map((b) => b.id)), [1]);
assert.equal(Meta.tickAwardRain(rain.balls[0].delay - 0.001), false);
assert.equal(rain.balls.filter((b) => b.spawned).length, 1);
assert.equal(Meta.tickAwardRain(0.001), true);
assert.deepEqual(j(rain.balls.filter((b) => b.spawned).map((b) => b.id)), [1, 2]);
assert.equal(Meta.tickAwardRain(rain.balls[1].delay), true);
assert.deepEqual(j(rain.balls.filter((b) => b.spawned).map((b) => b.id)), [1, 2, 3]);
assert.equal(Meta.tickAwardRain(99), false, 'no infinite spawning after the precomputed balls');

// 4. collect_award：逐颗入账、合计守恒、重复点击幂等。
Meta.data.unExperience = 0;
const total = rain.total;
for (const ball of rain.balls) {
  const result = Meta.collectAward(ball.id);
  assert.equal(result.ok, true);
}
assert.equal(Meta.data.unExperience, total, 'all collected exp must equal rain.total');
assert.equal(rain.collected, total);
assert.equal(rain.balls.every((b) => b.collected), true);
assert.equal(rain.active, false);
assert.equal(rain.status, 'completed');
assert.equal(Meta.collectAward(1).ok, false, 'collecting the same ball again must be a no-op');
assert.equal(Meta.data.unExperience, total);

// 5. upgrade_once：gain 仍为 level_exp/100（0xA97344 是 shift 37 的除法）。
Meta.data.level = 5;
Meta.data.unExperience = 10;
Meta.data.useProgressExp = 0;
Meta.data.attribute = 0;
Meta.upgradeOnce();
assert.equal(Meta.data.unExperience, 8, 'level 5 level_exp=240 -> gain 2');
assert.equal(Meta.data.useProgressExp, 2);

console.log('RESTORATION M3 TEST PASS');
