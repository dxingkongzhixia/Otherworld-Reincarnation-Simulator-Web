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
jumpWorld.get('5').row[F.jump] = '2,3';
assert.equal(js.pickJumpTarget(jumpWorld.get('5')).id, '3');
js.consumed.add('3');
assert.equal(js.pickJumpTarget(jumpWorld.get('5')), null, 'consumed jump target is skipped');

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
br.row[F.number] = '100';
assert.equal(bs.branchYearOk(br, 3), true);

console.log('RESTORATION M2 TEST PASS');
