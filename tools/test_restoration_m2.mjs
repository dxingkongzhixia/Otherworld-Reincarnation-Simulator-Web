/**
 * M2 事件引擎复原单测。
 * Pins the semantics recovered from event_database / game_state / game_session
 * disassembly (2026-12-15): gate defaults, no attribute clamp, weighted-pick
 * boundary, jump weight filter/fallback, choice target/error event/lastYear,
 * integer branchyear roll.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ctx = {
  window: {},
  console,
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
for (const f of ['web/core/engine/engine-core.js']) {
  vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
}
const Isekai = ctx.window.IsekaiCore;
const F = Isekai.F;
const KEYS = Isekai.ATTR_KEYS;

function row(fields) {
  const r = new Array(42).fill('');
  for (const k of KEYS) {
    r[F[k]] = '0';
    r[F['less' + k]] = '100000';
    r[F['is' + k]] = null;
  }
  r[F.weight] = '100';
  r[F.years] = '0';
  r[F.number] = '0';
  r[F.type] = '0';
  r[F.ismain] = '0';
  r[F.site] = '0';
  r[F.issite] = '0';
  r[F.profession] = '0';
  r[F.isprofession] = '0';
  r[F.talent_id] = '0';
  r[F.istalent_id] = '0';
  r[F.deltalent] = '0';
  for (const [name, value] of Object.entries(fields || {})) {
    if (!(name in F)) throw new Error('unknown field ' + name);
    r[F[name]] = value;
  }
  return r;
}

function worldFrom(events) {
  const out = {};
  for (const [id, fields] of Object.entries(events)) out[id] = row(fields);
  return new Isekai.World({ name: 'test', events: out });
}

/* ---- 1. gate defaults / explicit high thresholds ---- */
const gates = new Isekai.Rec('1', row({
  pid: '1', content: 'g', weight: '1',
  lessstr: '250000', lesswit: '', isstr: '', iswit: '50', ischarm: null,
  lesscharm: '100000',
}));
assert.equal(gates.isFor(0), -2147483648);
assert.equal(gates.lessFor(0), 250000);
assert.equal(gates.lessFor(1), 2147483647);
assert.equal(gates.isFor(1), 50);
assert.equal(gates.lessFor(7), 100000);

const gateWorld = worldFrom({ 1: { pid: '1', content: '根', weight: '1' } });
const gateSession = new Isekai.Session(gateWorld, {}, 1);
gateSession.attrs.str = 100000;
gateSession.attrs.wit = 50;
assert.equal(gateSession.canUse(gates), true);
gateSession.attrs.str = 100001;
assert.equal(gateSession.canUse(gates), true, 'lessstr=250000 must keep the real threshold, not clamp to 100000');
gateSession.attrs.str = 250000;
assert.equal(gateSession.canUse(gates), false, 'lessstr=250000 is exclusive upper bound');
gateSession.attrs.str = 0;
assert.equal(gateSession.canUse(gates), true);
gateSession.attrs.wit = 49;
assert.equal(gateSession.canUse(gates), false);

/* ---- 2. attribute add does not clamp at zero ---- */
gateSession.addAttr(0, -5);
assert.equal(gateSession.attrs.str, -5);

/* ---- 3. pick_weighted boundary (total+1 random range, acc >= roll) ---- */
const weightedWorld = worldFrom({
  1: { pid: '1', content: '根', weight: '1' },
  2: { pid: '1', content: 'A', weight: '1' },
  3: { pid: '1', content: 'B', weight: '1' },
});
const ws = new Isekai.Session(weightedWorld, {}, 1);
const list = [weightedWorld.get('2'), weightedWorld.get('3')];
ws.rng = () => 0.99; // floor(0.99*3)=2 → first acc=1<2, second acc=2>=2
assert.equal(ws.pickWeighted(list).id, '3');
ws.rng = () => 0;
assert.equal(ws.pickWeighted(list).id, '2');

/* ---- 4. pick_jump_target filters weight<1 and unavailable ---- */
const jumpWorld = worldFrom({
  1: { pid: '1', content: '根', weight: '1' },
  5: { pid: '1', content: 'jump', weight: '1', jump: '2' },
  2: { pid: '1', content: 'w0', weight: '0' },
  3: { pid: '1', content: 'w1', weight: '1' },
});
const js = new Isekai.Session(jumpWorld, {}, 1);
assert.equal(js.pickJumpTarget(jumpWorld.get('5')), null, 'weight=0 jump target is skipped');
// Rec.row 是构造期解析的只读快照（ADR-0122）：换数据请重建 World，而不是构造后改 row。
const jumpWorld2 = worldFrom({
  1: { pid: '1', content: '根', weight: '1' },
  5: { pid: '1', content: 'jump', weight: '1', jump: '2,3' },
  2: { pid: '1', content: 'w0', weight: '0' },
  3: { pid: '1', content: 'w1', weight: '1' },
});
const js2 = new Isekai.Session(jumpWorld2, {}, 1);
assert.equal(js2.pickJumpTarget(jumpWorld2.get('5')).id, '3');
js2.consumed.add('3');
assert.equal(js2.pickJumpTarget(jumpWorld2.get('5')), null, 'consumed jump target is skipped');

/* ---- 5. choose: unavailable/missing target creates error event ---- */
const choiceWorld = worldFrom({
  1: { pid: '1', content: '根', weight: '1' },
  2: { pid: '1', content: 'choice', weight: '1', yes: '  去看看-99  ', no: '不走-3' },
  3: { pid: '1', content: 'target', weight: '1', years: '7' },
});
const cs = new Isekai.Session(choiceWorld, {}, 1);
cs.start(1);
cs.current = choiceWorld.get('2');
assert.equal(cs.choose(true), true);
assert.equal(cs.finished, false);
assert.equal(cs.current.id, '99');
assert.match(cs.current.content, /不可用/);
assert.equal(choiceWorld.get('1').optionText('  去看看-123  '), '去看看');
assert.equal(choiceWorld.get('1').optionId('  去看看-123  '), '123');
assert.equal(Isekai.Rec.prototype.optionId.call(null, '没有横线'), '');

const cs2 = new Isekai.Session(choiceWorld, {}, 1);
cs2.start(1);
cs2.current = choiceWorld.get('2');
cs2.year = 3;
cs2.consumed.add('3');
cs2.choose(false); // target 3 is consumed → error event
assert.equal(cs2.current.id, '3');
assert.match(cs2.current.content, /不可用/);

const cs3 = new Isekai.Session(choiceWorld, {}, 1);
cs3.start(1);
cs3.current = choiceWorld.get('2');
cs3.year = 3;
cs3.choose(false); // target 3 years=7 → enter(3, 7); root pid match, year != lastYear → year += 7
assert.equal(cs3.current.id, '3');
assert.equal(cs3.year, 10);

/* ---- 6. proceed: failed jump falls back to same-year pick_father_event ---- */
const fallbackWorld = worldFrom({
  1: { pid: '1', content: '根', weight: '1' },
  2: { pid: '1', content: 'broken jump', weight: '1', years: '1', ismain: '1', jump: '999' },
  4: { pid: '1', content: 'fallback', weight: '1', years: '1' },
});
const fsess = new Isekai.Session(fallbackWorld, {}, 1);
fsess.start(1);
fsess.enter(fallbackWorld.get('2'), 0);
assert.equal(fsess.year, 1);
assert.equal(fsess.proceed(), true);
assert.equal(fsess.current.id, '4');
assert.equal(fsess.finished, false);

/* ---- 7. branchYearOk uses integer 0..99 roll ---- */
const br = new Isekai.Rec('1', row({ pid: '1', content: 'b', branchyears: '1-5', number: '99' }));
const bs = new Isekai.Session(fallbackWorld, {}, 1);
bs.rng = () => 0.999; // floor(99.9) = 99
assert.equal(bs.branchYearOk(br, 3), false);
const br100 = new Isekai.Rec('1', row({ pid: '1', content: 'b', branchyears: '1-5', number: '100' }));
assert.equal(bs.branchYearOk(br100, 3), true);

/* ---- 8. System.Random(seed) 对照（ADR-0098）---- */
// 参考值由 .NET Framework 4.x / Unity Mono BCL 的同一 Knuth 减法生成器生成（csc v4.0.30319）。
const rngRef = (seed, n) => {
  const r = Isekai.systemRandom(seed);
  const out = [];
  for (let i = 0; i < n; i++) out.push(r());
  return out;
};
const nextSeq = (seed, n) => rngRef(seed, n).map((x) => Math.floor(x * 0x7fffffff));
assert.deepEqual(nextSeq(42, 4), [1434747710, 302596119, 269548474, 1122627734]);
assert.deepEqual(nextSeq(1, 4), [534011718, 237820880, 1002897798, 1657007234]);
assert.deepEqual(nextSeq(-1, 2), [534011718, 237820880], 'Math.abs(-1) == 1');
assert.deepEqual(nextSeq(0, 4), [1559595546, 1755192844, 1649316166, 1198642031]);
assert.deepEqual(nextSeq(-2147483648, 5),
  [1559595546, 1755192844, 1649316172, 1198642031, 442452829],
  'Int32.MinValue special case + 32-bit wrap');
const range100 = (seed) => {
  const r = Isekai.systemRandom(seed);
  const out = [];
  for (let i = 0; i < 8; i++) out.push(Math.floor(r() * 100));
  return out;
};
assert.deepEqual(range100(42), [66, 14, 12, 52, 16, 26, 72, 51]);
assert.deepEqual(range100(12345), [6, 7, 77, 51, 79, 82, 16, 73]);
// Session 同种子可复现（不再走 mulberry32），restore 后继续同一序列。
const s1 = new Isekai.Session(fallbackWorld, {}, 12345);
const s2 = new Isekai.Session(fallbackWorld, {}, 12345);
assert.equal(s1.seed, 12345);
assert.deepEqual([0, 1, 2, 3].map(() => s1.rng()), [0, 1, 2, 3].map(() => s2.rng()));
const restored = new Isekai.Session(fallbackWorld, {}, 999);
assert.equal(restored.restore({ eventId: 1, year: 0, str: 0, wit: 0, physique: 0, fam: 0, phy: 0, lick: 0, agi: 0, charm: 0, site: 0, profession: 0 }, { rootId: 1, seed: 12345 }), true);
assert.equal(restored.seed, 12345);
const rA = Isekai.systemRandom(12345);
const rB = restored.rng;
assert.deepEqual([0, 1, 2].map(() => rA()), [0, 1, 2].map(() => rB()));

/* ---- 9. 原始数据异常审计（ADR-0102）----
 * event_database.load_from_text（0xA77084）逐条 parse_int(id)>=1 即加入 all/dict，
 * 不按 pid 是否存在、content 是否为空或 type 过滤；异常记录原样进入运行时。 */
for (const f of ['web/data/magic.js', 'web/data/xiuxian.js']) {
  vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
}
const magicWorld = new Isekai.World(ctx.window.__WORLD_MAGIC__);
const xiuWorld = new Isekai.World(ctx.window.__WORLD_XIUXIAN__);
assert.equal(magicWorld.events.size, 6879); // 6500 + 12 条突破极限延寿事件 + 64 条演武战斗事件 + 256 条场景战斗事件 + P2/Phase3 桥接 + 6 条 Phase 1B 长寿事件 + 6 条锚点入口包装事件（2026-12-26）
assert.equal(magicWorld.roots.length, 160);
assert.equal(xiuWorld.events.size, 4554);
assert.equal(xiuWorld.roots.length, 3);

const idsOf = (w) => new Set(Array.from(w.events.values()).map((r) => r.id));
const magicIds = idsOf(magicWorld);
const xiuIds = idsOf(xiuWorld);
const orphans = Array.from(xiuWorld.events.values()).filter((r) => r.pid && !xiuIds.has(r.pid));
const empties = Array.from(magicWorld.events.values()).filter((r) => !String(r.content || '').trim());
const type2 = Array.from(xiuWorld.events.values()).filter((r) => r.type === 2);
assert.equal(orphans.length, 101, '修仙 101 条孤儿 pid 记录保持原样载入');
// 魔幻世界的空正文记录：1050204（weight 0 控制节点）、1060545–1060548（被清理补丁停用）、
// 1210210、1210212（不可达的旧天赋支线控制节点）。其余原本可玩的空白事件已由 overlay 补上正文。
assert.equal(empties.length, 7, '魔幻 7 条空正文记录保持原样载入（其余由清理补丁补全或停用）');
assert.deepEqual(type2.map((r) => r.id).sort(), ['2500417', '2500468']);
// 孤儿 pid 不可能成为任何人生根的池成员（池按 pid 分组，而该 pid 不是任何事件 id）。
const orphanIds = new Set(orphans.map((r) => r.id));
for (const root of xiuWorld.roots) {
  assert.equal(xiuWorld.poolOf(root).some((r) => orphanIds.has(r.id)), false);
}
for (const r of orphans) assert.ok(xiuWorld.get(r.id), '孤儿记录仍可按 id 取到');
// 魔幻空正文 1210212 由 1210210 的选项进入，正文为空但状态/后续选项正常。
const emptySrc = magicWorld.get('1210210');
const emptyRec = magicWorld.get('1210212');
assert.ok(emptySrc && emptyRec);
assert.equal(emptyRec.content, '');
const es = new Isekai.Session(magicWorld, {}, 7);
es.start(1000001);
es.current = emptySrc;
assert.equal(es.choose(true), true);
assert.equal(es.current.id, '1210212');
assert.equal(es.current.content, '');
assert.equal(es.current.hasChoice, true);
// 修仙 type=2 两条：isEnd=true，proceed → finish('寿终')；UI finishLife 以 type===2 判胜。
const ts = new Isekai.Session(xiuWorld, {}, 7);
ts.start(2000001);
for (const rec of type2) {
  assert.equal(rec.isEnd, true);
  ts.finished = false;
  ts.current = rec;
  assert.equal(ts.proceed(), false);
  assert.equal(ts.finished, true);
  assert.equal(ts.reason, '寿终');
}

console.log('RESTORATION M2 TEST PASS');
