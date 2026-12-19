/**
 * 玩法复原 M3：经验雨（SoulStrengthenController.spawn_award / debug_trigger_rain /
 * refresh_award 计时器）+ upgrade_once 的数值口径（ADR-0073）；
 * 以及 absorb / fly / float / AwardPulse 的原版动效数值（ADR-0076，
 * web/app/strengthen-fx.js 的纯函数）。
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
  for (const file of ['web/data/meta-data.js', 'web/core/meta/meta-core.js', 'web/app/strengthen-fx.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), ctx, { filename: file });
  }
  return ctx.window.MetaCore;
}

function fxContext() {
  const data = new Map();
  const localStorage = {
    getItem(k) { return data.has(k) ? data.get(k) : null; },
    setItem(k, v) { data.set(k, String(v)); },
    removeItem(k) { data.delete(k); },
    clear() { data.clear(); },
  };
  const ctx = {
    window: {}, console, setTimeout, clearTimeout, Date, Math, JSON, Object,
    Array, Number, String, Boolean, Set, Map, parseInt, parseFloat, isNaN,
    localStorage,
  };
  ctx.window.localStorage = localStorage;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'web/app/strengthen-fx.js'), 'utf8'), ctx,
    { filename: 'web/app/strengthen-fx.js' });
  return ctx.window.StrengthenFx;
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

// 4. collect_award + award_exp_flow：收集只入队；wait 1.0s → step=total/5 ×5（每 0.1s）→ 第 6 次 rem。
Meta.data.unExperience = 0;
const total = rain.total;
for (const ball of rain.balls) {
  const result = Meta.collectAward(ball.id);
  assert.equal(result.ok, true);
}
assert.equal(Meta.data.unExperience, 0, 'collect_award only enqueues; award_exp_flow credits later');
const flow0 = Meta.awardFlowState();
assert.equal(flow0.flowing, true);
assert.equal(flow0.stage, 'wait');
assert.equal(flow0.queuedSum, total);
assert.equal(rain.collected, total);
assert.equal(rain.balls.every((b) => b.collected), true);
assert.equal(rain.active, false);
assert.equal(rain.status, 'completed');
const step = Math.trunc(total / 5);
const rem = total - step * 5;
assert.equal(Meta.tickAwardFlow(0.5).changed, false, '1.0s wait not elapsed yet');
assert.equal(Meta.tickAwardFlow(0.4).changed, false, 'still 0.1s before flow starts');
assert.equal(Meta.data.unExperience, 0);
assert.equal(Meta.tickAwardFlow(0.1).changed, true, 'first step lands at t=1.0s');
assert.equal(Meta.data.unExperience, step);
assert.equal(Meta.awardFlowState().count, 1);
for (let i = 2; i <= 5; i++) {
  assert.equal(Meta.tickAwardFlow(0.1).changed, true, 'step #' + i + ' at +0.1s');
  assert.equal(Meta.data.unExperience, step * i);
}
assert.equal(Meta.tickAwardFlow(0.1).changed, true, '6th tick adds remainder');
assert.equal(Meta.data.unExperience, total, 'all collected exp must equal rain.total after flow');
assert.equal(Meta.awardFlowState().flowing, false);
assert.equal(Meta.collectAward(1).ok, false, 'collecting the same ball again must be a no-op');
assert.equal(Meta.data.unExperience, total);
// 队列分批：第一颗收集后立即推进，第二颗在 credit 期间入队 → 自动开始下一轮 flow，不丢失。
Meta.data.unExperience = 0;
const rain2 = Meta.beginAwardRain(0, { seed: 42, count: 2, level: 0 });
Meta.startAwardRain();
const b1 = rain2.balls[0].id;
const b2 = rain2.balls[1].id;
Meta.collectAward(b1);
Meta.tickAwardFlow(1.0 + 0.5); // 完成第一轮（1.0s 等待 + 0.5s 六段）
assert.equal(Meta.awardFlowState().flowing, false);
const beforeSecond = Meta.data.unExperience;
assert.equal(beforeSecond, rain2.balls[0].value);
Meta.collectAward(b2);
Meta.tickAwardFlow(0.5); // credit 期间
assert.equal(Meta.awardFlowState().flowing, true);
Meta.tickAwardFlow(1.5);
assert.equal(Meta.data.unExperience, rain2.balls[0].value + rain2.balls[1].value);
assert.equal(Meta.awardFlowState().flowing, false);

// 5. upgrade_once：gain 仍为 level_exp/100（0xA97344 是 shift 37 的除法）。
Meta.data.level = 5;
Meta.data.unExperience = 10;
Meta.data.useProgressExp = 0;
Meta.data.attribute = 0;
Meta.upgradeOnce();
assert.equal(Meta.data.unExperience, 8, 'level 5 level_exp=240 -> gain 2');
assert.equal(Meta.data.useProgressExp, 2);

// 5b. 正式版结算灵元：按本局经历事件数回馈；余额可用于强化/升一级得属性点并永久分配。
assert.equal(Meta.lifeReward(0), 0);
assert.equal(Meta.lifeReward(-5), 0);
assert.equal(Meta.lifeReward(86), 86, '86 条经历 -> 86 点灵元（正式版结算界面实测示例）');
assert.equal(Meta.lifeReward('108'), 108);
const rewardMeta = context();
rewardMeta.load();
rewardMeta.data.level = 1;
rewardMeta.data.unExperience = 68;
rewardMeta.data.useProgressExp = 32;
rewardMeta.data.attribute = 0;
const reward86 = rewardMeta.lifeReward(86);
rewardMeta.data.unExperience += reward86;
let rewardUps = 0;
for (let i = 0; i < 200 && rewardMeta.data.attribute < 1; i++) rewardUps += rewardMeta.upgradeOnce();
assert.equal(rewardMeta.data.level, 2, '68 + 86 = 154: 32/108 + 76 clicks reaches level 2');
assert.equal(rewardMeta.data.unExperience, 78, '76 clicks at level 1 cost 1 each: 154 - 76 = 78 left');
assert.equal(rewardMeta.data.useProgressExp, 0);
assert.equal(rewardMeta.data.attribute, 1);
assert.equal(rewardUps, 1);
assert.equal(rewardMeta.addPoint('powerAtt'), true, 'level-up attribute point can be allocated permanently');
assert.equal(rewardMeta.data.powerAtt, 1);
assert.equal(rewardMeta.data.attribute, 0);

/* ------------------------------------------------------------------ *
 * 6. M3 吸收 / 飞行 / 浮动 / AwardPulse 原版动效数值（ADR-0076）
 * 证据：docs/REVERSE.md §14；常量逐位来自反汇编/rodata/scene。
 * ------------------------------------------------------------------ */
const FX = fxContext();
assert.ok(FX, 'web/app/strengthen-fx.js should expose window.StrengthenFx');
const near = (actual, expected, eps, msg) => assert.ok(
  Math.abs(actual - expected) <= eps,
  (msg || 'value') + ': expected ' + expected + ' ± ' + eps + ', got ' + actual
);

// 6.1 常量表：absorb_anim 三通道、Fly 1.0s/1.2s、Award 脉动、float 振幅/时长。
assert.equal(FX.ABSORB.duration, 4.0, 'absorb_anim duration = 4.0s (0xA9847C)');
assert.deepEqual(j(FX.ABSORB.channels), ['1', '2', '3'], 'fx.transform.Find("1"/"2"/"3")');
assert.deepEqual(j(FX.ABSORB.scale0), [8.830709, 3.719849, 0.96657], 'scale0 FieldRVA');
assert.deepEqual(j(FX.ABSORB.scale1), [1.192919, 0.466651, 0.314725], 'scale1 FieldRVA');
assert.deepEqual(j(FX.ABSORB.scale2), [0.163382, 0.373456, 0.107903], 'scale2 FieldRVA');
assert.equal(FX.ABSORB.alpha0[0], 0, 'channel 1 alpha0 = 0');
near(FX.ABSORB.alpha0[1], 48 / 255, 1e-8, 'channel 2 alpha0 = 48/255 (inline 0x3e40c0c1)');
near(FX.ABSORB.alpha0[2], 13 / 255, 1e-8, 'channel 3 alpha0 = 13/255 (inline 0x3d50d0d1)');
assert.deepEqual(j(FX.ABSORB.offset), [{ dx: 16.5, dy: 0 }, { dx: 13.5, dy: 0 }, { dx: 15, dy: 49.5 }],
  'channel anchoredPositions');
assert.equal(FX.FLY.duration, 1.0, 'ExperienceBezierObj.time = 1.0 (0xA9706C)');
assert.equal(FX.FLY.destroyDelay, 1.2, 'Object.Destroy(clone, 1.2f) (0x376F90)');
assert.equal(FX.FLY.curveX, 0.75, 'random_curve x = ±0.75*Screen.width');
assert.equal(FX.FLY.curveY, 0.25, 'random_curve y = +0..0.25*Screen.height');
assert.deepEqual(j(FX.FLY.trailDesignSizes), [90, 72, 54], 'ExpBallTrail sizeDelta 90/72/54');
assert.deepEqual(j(FX.FLY.trailAlphas), [0.55, 0.39, 0.23], 'ExpBallTrail alpha 0.55/0.39/0.23');
assert.deepEqual(j(FX.FLY.trailLags), [2 / 60, 7 / 60, 12 / 60], 'trail samples history[2+5i]');
assert.deepEqual(j(FX.FLY.trailColors), [[0.592, 0.393333, 0.848], [0.345, 0.288667, 0.720], [0.098, 0.184, 0.592]],
  'ExpBallTrail colors lerp(start,end,(i+1)/3)');
assert.equal(FX.AWARD.duration, 1.0, 'AwardExpBezierObj.time = 1.0');
assert.equal(FX.AWARD.curveX, 0.75, 'Award random_curve x = ±0.75*Screen.width');
assert.equal(FX.AWARD.curveY, 0.125, 'Award random_curve y = +0..0.125*Screen.height');
assert.equal(FX.AWARD.pulseScale, 0.08, 'AwardPulse.scale_amount = 0.08');
assert.equal(FX.AWARD.pulseDuration, 0.7, 'AwardPulse.duration = 0.7');
assert.deepEqual(j(FX.FLOAT.map((f) => [f.amplitude, f.duration])),
  [[45, 1.4], [60, 1.6], [30, 1.2], [45, 1.3]], 'start_float button amplitudes/durations');

// 6.2 piecewise（0xA96D00）：两段夹紧线性，断点 (0,a) (0.5,b) (1,c)。
assert.equal(FX.piecewise(0, 1, 2, 4), 1);
near(FX.piecewise(0.25, 1, 2, 4), 1.5, 1e-12, 'piecewise t=0.25');
assert.equal(FX.piecewise(0.5, 1, 2, 4), 2);
near(FX.piecewise(0.75, 1, 2, 4), 3, 1e-12, 'piecewise t=0.75');
assert.equal(FX.piecewise(1, 1, 2, 4), 4);
assert.equal(FX.piecewise(-1, 1, 2, 4), 1, 'piecewise clamps below t=0');
assert.equal(FX.piecewise(2, 1, 2, 4), 4, 'piecewise clamps above t=1');

// 6.3 二次贝塞尔（ExperienceBezierObj.bezier 0xA823FC）。
assert.equal(FX.bezier2(0, 10, 20, 0), 0);
assert.equal(FX.bezier2(0, 10, 20, 1), 20);
near(FX.bezier2(0, 10, 20, 0.5), 10, 1e-12, 'bezier midpoint = control');
near(FX.bezier2(0, 10, 20, 0.25), 5, 1e-12, 'bezier t=0.25');
assert.deepEqual(j(FX.bezierPoint({ x: 0, y: 0 }, { x: 10, y: 20 }, { x: 20, y: 0 }, 0.5)),
  { x: 10, y: 10 }, 'bezierPoint 2D');

// 6.4 absorbFrame：逐时刻对照 §14 表格（每 1s 采样）。
const absorbTable = [
  // elapsed, [(scale, alpha) × 3]
  [0, [[8.830709, 0], [3.719849, 48 / 255], [0.96657, 13 / 255]]],
  [1, [[5.011814, 0.5], [2.09325, 0.5941176489], [0.6406475, 0.5254901964]]],
  [2, [[1.192919, 1], [0.466651, 1], [0.314725, 1]]],
  [3, [[0.6781505, 0.5], [0.4200535, 0.5], [0.211314, 0.5]]],
  [4, [[0.163382, 0], [0.373456, 0], [0.107903, 0]]],
];
for (const [elapsed, expected] of absorbTable) {
  for (let i = 0; i < 3; i++) {
    const got = FX.absorbFrame(i, elapsed);
    near(got.scale, expected[i][0], 1e-4, `absorb ch${i} scale @${elapsed}s`);
    near(got.alpha, expected[i][1], 1e-6, `absorb ch${i} alpha @${elapsed}s`);
  }
}
// 半程两侧连续：t=0.5 时 first-half 与 second-half 都给出 scale1/alpha 1。
{
  const below = FX.absorbFrame(0, 2 - 1e-6);
  const above = FX.absorbFrame(0, 2 + 1e-6);
  near(below.scale, 1.192919, 1e-3, 'absorb scale continuity');
  near(above.scale, 1.192919, 1e-3, 'absorb scale continuity');
  near(below.alpha, 1, 1e-5, 'absorb alpha continuity');
  near(above.alpha, 1, 1e-5, 'absorb alpha continuity');
}

// 6.5 random_curve / flyControl / awardControl：随机范围与 y 轴翻转（Unity y 向上 → CSS 向下）。
assert.deepEqual(j(FX.flyControl({ x: 0, y: 0 }, () => 0.5, 100, 200)), { x: 0, y: -25 });
assert.deepEqual(j(FX.flyControl({ x: 0, y: 0 }, () => 0, 100, 200)), { x: -75, y: 0 });
assert.deepEqual(j(FX.flyControl({ x: 0, y: 0 }, () => 1, 100, 200)), { x: 75, y: -50 });
assert.deepEqual(j(FX.awardControl({ x: 0, y: 0 }, () => 0.5, 100, 200)), { x: 0, y: -12.5 });
assert.deepEqual(j(FX.awardControl({ x: 0, y: 0 }, () => 1, 100, 200)), { x: 75, y: -25 });
// 先取 x 再取 y（Random.Range 调用顺序）：固定种子序列下结果确定。
{
  const seq = [0.25, 0.75];
  let k = 0;
  const rand = () => seq[k++];
  const c = FX.flyControl({ x: 10, y: 20 }, rand, 100, 200);
  assert.equal(k, 2, 'random_curve consumes exactly two RNG values');
  near(c.x, 10 + (0.25 * 2 - 1) * 75, 1e-9, 'fly curve uses first rng for x');
  near(c.y, 20 - 0.75 * 0.25 * 200, 1e-9, 'fly curve uses second rng for y');
}

// 6.6 AwardPulse：1 + 0.08*(0.5*sin(2π t/0.7)+0.5)。
near(FX.awardPulse(0), 1.04, 1e-9, 'pulse t=0');
near(FX.awardPulse(0.175), 1.08, 1e-9, 'pulse peak at T/4');
near(FX.awardPulse(0.35), 1.04, 1e-9, 'pulse T/2');
near(FX.awardPulse(0.525), 1.0, 1e-9, 'pulse trough at 3T/4');
near(FX.awardPulse(0.7), 1.04, 1e-9, 'pulse T');

// 6.7 float_phase / float_offset：线性 ping-pong，周期 2×duration。
near(FX.floatPhase(0, 1.4), 0, 1e-12, 'float phase 0');
near(FX.floatPhase(0.7, 1.4), 0.5, 1e-12, 'float phase half');
near(FX.floatPhase(1.4, 1.4), 1, 1e-12, 'float phase end');
near(FX.floatPhase(2.1, 1.4), 0.5, 1e-12, 'float phase return half');
near(FX.floatPhase(2.8, 1.4), 0, 1e-12, 'float phase cycle');
near(FX.floatOffset(0, 1.4, 45), 0, 1e-12, 'float offset start');
near(FX.floatOffset(1.4, 1.4, 45), -45, 1e-12, 'float offset end = -amplitude (CSS up)');
near(FX.floatOffset(2.8, 1.4, 45), 0, 1e-12, 'float offset cycle back');

// 6.8 经验雨球网页飞行路径：起点在舞台外、落点在舞台内、控制点按 ±0.75W / 0.125H。
{
  const stage = { width: 430, height: 190 };
  const base = FX.awardFlightPath(stage, 'left', () => 0.5, 1);
  near(base.start.x, -64.5, 1e-9, 'award left start x = -0.15W');
  near(base.start.y, 30.4, 1e-9, 'award start y = 0.16H');
  near(base.curve.x, 215, 1e-9, 'award control x at center');
  near(base.curve.y, 95 - 0.125 * 190 * 0.5, 1e-9, 'award control y uses 0.125H');
  near(base.end.x, 44.8, 1e-9, 'award end x col0 + jitter');
  near(base.end.y, 58, 1e-9, 'award end y row0 + jitter');
  const right = FX.awardFlightPath(stage, 'right', () => 0.5, 29);
  near(right.start.x, 430 * 1.15, 1e-9, 'award right start x = 1.15W');
  near(right.end.x, 350.5777777777778, 1e-9, 'award end x col9 + jitter');
  near(right.end.y, 132.5, 1e-9, 'award end y row2 + jitter');
  // 1..29 颗球：落点都在舞台内且尽量分开（36px 球），控制点不越出 ±0.75W。
  for (let id = 1; id <= 29; id++) {
    const p = FX.awardFlightPath(stage, id % 2 ? 'left' : 'right', () => 0.5, id);
    assert.ok(p.end.x >= 18 && p.end.x <= stage.width - 18, `award end x in stage for ball ${id}: ${p.end.x}`);
    assert.ok(p.end.y >= 18 && p.end.y <= stage.height - 18, `award end y in stage for ball ${id}: ${p.end.y}`);
    assert.ok(Math.abs(p.curve.x - stage.width / 2) <= 0.75 * stage.width + 1e-9, `award curve x range for ball ${id}`);
    assert.ok(p.curve.y >= stage.height / 2 - 0.125 * stage.height - 1e-9 && p.curve.y <= stage.height / 2 + 1e-9,
      `award curve y range for ball ${id}: ${p.curve.y}`);
  }
  const again = FX.awardFlightPath(stage, 'left', () => 0.5, 1);
  assert.deepEqual(j(again), j(base), 'award path is deterministic for a given ball id');
}

console.log('RESTORATION M3 TEST PASS');
