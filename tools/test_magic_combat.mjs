import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const ctx = vm.createContext({ window: {} });
for (const path of ['data/magic.js', 'core/engine/engine-core.js']) {
  vm.runInContext(fs.readFileSync(new URL('../web/' + path, import.meta.url), 'utf8'), ctx);
}
const { World, Session } = ctx.window.IsekaiCore;
const world = new World(ctx.window.__WORLD_MAGIC__);
const rootId = 1000001;
const bellfall = JSON.parse(fs.readFileSync(new URL('../content/events/magic-bellfall.json', import.meta.url), 'utf8'));
const combat = new Map(bellfall.add.filter((e) => e.id >= 9030000 && e.id <= 9030099).map((e) => [e.id, e]));
assert.equal(combat.size, 64, 'academy tournament must add 64 combat events (9030000-9030063)');

function targets(e) {
  const out = [];
  for (const key of ['jump', 'yes', 'no']) {
    for (const part of String(e[key] || '').split(',')) {
      const p = part.trim();
      if (!p) continue;
      const id = p.includes('-') ? p.slice(p.lastIndexOf('-') + 1) : p;
      if (/^\d+$/.test(id)) out.push(Number(id));
    }
  }
  return out;
}

for (const [id, e] of combat) {
  assert.ok(String(e.content || '').trim().length > 0 && !String(e.content).includes('?'), `combat ${id} must have readable text`);
  if (id === 9030000) {
    assert.equal(e.pid, 1000001, 'combat entry must be a root-pool event');
    assert.equal(e.years, 25);
    assert.ok(e.weight > 0);
  } else {
    assert.equal(e.weight, 1, `combat ${id} must use weight 1 for deterministic routing`);
  }
  for (const t of targets(e)) assert.ok(world.get(t), `combat ${id} target ${t} must exist`);
}
// Every combat node is statically reachable from the entry.
const seen = new Set([9030000]);
const stack = [9030000];
while (stack.length) {
  const cur = stack.pop();
  for (const t of targets(combat.get(cur) || {})) {
    if (combat.has(t) && !seen.has(t)) { seen.add(t); stack.push(t); }
  }
}
assert.equal(seen.size, 64, 'every combat node must be reachable from 9030000');

// Academy rebalance: attack Phy>=12, defend Wit>=8; outcome texts follow the stance.
for (const id of [9030002, 9030021, 9030040]) {
  const choice = combat.get(id);
  const attack = targets({ yes: choice.yes })[0];
  const defend = targets({ no: choice.no })[0];
  const attackOutcomes = targets(combat.get(attack));
  const defendOutcomes = targets(combat.get(defend));
  assert.equal(attackOutcomes.length, 8);
  assert.equal(defendOutcomes.length, 8);
  // Each action lists win/lose pairs interleaved by score marker (4 markers x 2).
  for (let i = 0; i < 4; i++) {
    const attackWin = combat.get(attackOutcomes[2 * i]);
    const attackLose = combat.get(attackOutcomes[2 * i + 1]);
    assert.equal(attackWin.isphy, 12, `academy attack win ${attackWin.id} must require phy>=12`);
    assert.equal(attackLose.lessphy, 12, `academy attack loss ${attackLose.id} must require phy<12`);
    assert.equal(attackWin.iswit, undefined);
    const defendWin = combat.get(defendOutcomes[2 * i]);
    const defendLose = combat.get(defendOutcomes[2 * i + 1]);
    assert.equal(defendWin.iswit, 8, `academy defend win ${defendWin.id} must require wit>=8`);
    assert.equal(defendLose.lesswit, 8, `academy defend loss ${defendLose.id} must require wit<8`);
    assert.equal(defendWin.isphy, undefined);
  }
}

function fight({ attrs = {}, pattern, restoreAfterRound1 = false }) {
  const session = new Session(world, {}, 7);
  assert.ok(session.start(rootId));
  for (const [key, value] of Object.entries(attrs)) session.attrs[key] = value;
  session.year = 25;
  assert.ok(session.enter(world.get(9030000), 25));
  assert.ok(session.choose(true), 'accept the tournament');
  const visited = [];
  const rounds = [9030002, 9030021, 9030040];
  let round = 0;
  let restored = false;
  for (let steps = 0; steps < 80; steps++) {
    const id = Number(session.current.id);
    visited.push(id);
    if (rounds.includes(id)) {
      assert.ok(session.current.hasChoice, `round choice ${id} must offer a choice`);
      session.choose(pattern[round]);
      round += 1;
      if (restoreAfterRound1 && round === 1 && !restored) {
        restored = true;
        const run = session.toRunState('magic', rootId);
        const resumed = new Session(world, {}, 7);
        assert.ok(resumed.restoreRunState(run));
        // Continue in the restored session by re-entering the same loop through recursion-free copy.
        let cur = resumed;
        for (let s2 = 0; s2 < 80 && !cur.finished; s2++) {
          const cid = Number(cur.current.id);
          if (cid === 1055000) break;
          if (rounds.includes(cid)) {
            cur.choose(pattern[round]);
            round += 1;
          } else if (cur.current.hasChoice) cur.choose(true);
          else cur.proceed();
        }
        return { session: cur, visited, roundsPlayed: round };
      }
      continue;
    }
    if (id === 1055000) break;
    if (session.current.hasChoice) session.choose(true);
    else if (!session.proceed()) break;
  }
  assert.equal(round, 3, `fight must play exactly 3 rounds, got ${round}`);
  return { session, visited, roundsPlayed: round };
}

for (const [attrs, pattern, expectWin] of [
  [{ phy: 6, wit: 6 }, [true, true, true], false],
  [{ phy: 6, wit: 6 }, [false, false, false], false],
  [{ phy: 10, wit: 10 }, [true, true, true], false],   // attack needs phy 12
  [{ phy: 10, wit: 10 }, [false, false, false], true],  // defend needs wit 8
  [{ phy: 12, wit: 0 }, [true, true, true], true],      // boundary: attack phy 12
  [{ phy: 11, wit: 0 }, [true, true, true], false],
  [{ phy: 12, wit: 0 }, [false, false, false], false],  // high phy alone cannot defend without wit
  [{ phy: 0, wit: 8 }, [false, false, false], true],    // boundary: defend wit 8
  [{ phy: 0, wit: 7 }, [false, false, false], false],
  [{ phy: 22, wit: 10 }, [true, true, true], true],
  [{ phy: 22, wit: 10 }, [false, false, false], true],
  [{ phy: 12, wit: 8 }, [true, false, true], true],     // mixed: 3 wins
  [{ phy: 12, wit: 7 }, [true, false, true], true],     // mixed: 2 wins is still 9110
  [{ phy: 12, wit: 7 }, [true, false, false], false],   // mixed: 1 win -> 9111
  [{ phy: 11, wit: 8 }, [true, false, true], false],    // mixed: 1 win -> 9111
]) {
  const { session, visited } = fight({ attrs, pattern });
  assert.ok(session.history.some((h) => Number(h.id) === 9030001), 'init node 9030001 must be visited');
  assert.ok(session.history.some((h) => Number(h.id) === 9030059), 'must pass the settlement router');
  const scoreLeft = [9100, 9101, 9102, 9103].filter((m) => session.hasTalent(m));
  assert.deepEqual(scoreLeft, [], 'score markers must be cleared after settlement');
  const win = session.hasTalent(9110);
  const lose = session.hasTalent(9111);
  assert.ok(win !== lose, 'settlement must grant exactly one of 9110 win / 9111 lose');
  assert.equal(win, expectWin, `attrs=${JSON.stringify(attrs)} pattern=${pattern.join(',')} result mismatch`);
}
// Mixed pattern: attack win (phy>=12), defend win (wit>=8), attack win -> 3 wins -> 9110.
{
  const { session } = fight({ attrs: { phy: 12, wit: 8 }, pattern: [true, false, true] });
  assert.ok(session.hasTalent(9110));
}

const resumed = fight({ attrs: { phy: 22, wit: 10 }, pattern: [true, true, true], restoreAfterRound1: true });
assert.equal(resumed.roundsPlayed, 3);
assert.ok(resumed.session.hasTalent(9110), 'restored mid-fight run must still win');
assert.deepEqual([9100, 9101, 9102, 9103].filter((m) => resumed.session.hasTalent(m)), []);

// Phase 2B: 4 three-round combat scenes wired into 罗本岛越狱 and 世界之树.
const sceneEvents = new Map(bellfall.add.filter((e) => e.id >= 9030200 && e.id <= 9030899).map((e) => [e.id, e]));
const sceneEntries = [9030200, 9030400, 9030600, 9030800];
const sceneOffsets = [
  0, 1, 2, 3, 4,
  ...Array.from({ length: 6 }, (_, i) => 10 + i),
  ...Array.from({ length: 48 }, (_, i) => 20 + i),
  68, 69, 70, 71, 72,
];
assert.equal(sceneOffsets.length, 64, 'each scene must have 64 sparse event ids');
assert.equal(sceneEvents.size, 256, 'Phase 2B must add 4 scenes x 64 events');
for (const E of sceneEntries) {
  for (const off of sceneOffsets) assert.ok(sceneEvents.has(E + off), `missing scene event ${E + off}`);
  const entry = sceneEvents.get(E);
  assert.ok(entry.yes && entry.no, `scene entry ${E} must offer fight/retreat`);
  assert.equal(entry.ismain, 1, `scene entry ${E} must be consumed once`);
  assert.ok(entry.weight >= 1, `scene entry ${E} must have positive weight`);
}
assert.equal(sceneEvents.get(9030200).pid, 1000900, 'prison scene must belong to 罗本岛 battle pool');
assert.equal(sceneEvents.get(9030400).pid, 1210180, 'tree scene must belong to world-tree chain');
assert.equal(sceneEvents.get(9030600).talent_id, 202, '火炼石 raid scene must require 火炼石 marker');
assert.equal(sceneEvents.get(9030600).weight, 999999);
assert.equal(sceneEvents.get(9030800).weight, 1);
assert.equal(sceneEvents.get(9030400).no, '退守-1210187');
assert.equal(sceneEvents.get(9030600).no, '退守-1210187');
assert.equal(sceneEvents.get(9030800).no, '退守-1210187');
for (const [id, jump] of [[1000929, '9030200'], [1000932, '9030200'], [1210194, '9030400'], [1210201, '9030600,9030800,1210202,1210203,1210204'], [1210204, '1210205']]) {
  assert.equal(world.get(id).jump, jump, `patched event ${id} must jump to ${jump}`);
}
assert.equal(world.get(1210204).weight, 1, '1210204 must no longer monopolize the raid');
assert.ok(world.get(1210005).jump.split(',').includes('1210180'), '1210005 must include the world-tree entry');

// Rebalanced scene thresholds: attack/defend pair per scene.
function sceneGate(E, stance) {
  // stance 0 = attack (yes action), 1 = defend (no action); inspect the first round choice.
  const choice = sceneEvents.get(E + 2);
  const actionId = targets({ [stance === 0 ? 'yes' : 'no']: stance === 0 ? choice.yes : choice.no })[0];
  const action = sceneEvents.get(actionId);
  const outcomes = targets(action).map((id) => sceneEvents.get(id));
  const wins = outcomes.filter((e) => !Object.keys(e).some((k) => k.startsWith('less')));
  const loses = outcomes.filter((e) => Object.keys(e).some((k) => k.startsWith('less')));
  assert.equal(wins.length, 4);
  assert.equal(loses.length, 4);
  return { win: wins[0], lose: loses[0] };
}
{
  const prisonAttack = sceneGate(9030200, 0);
  assert.equal(prisonAttack.win.isphy, 15);
  assert.equal(prisonAttack.lose.lessphy, 15);
  const prisonDefend = sceneGate(9030200, 1);
  assert.equal(prisonDefend.win.isstr, 10);
  assert.equal(prisonDefend.lose.lessstr, 10);
  for (const E of [9030400, 9030800]) {
    const attack = sceneGate(E, 0);
    const defend = sceneGate(E, 1);
    assert.equal(attack.win.isphy, 160, `tree ${E} attack must require phy>=160`);
    assert.equal(attack.lose.lessphy, 160);
    assert.equal(defend.win.isphy, 120, `tree ${E} defend must require phy>=120`);
    assert.equal(defend.lose.lessphy, 120);
  }
  const fireAttack = sceneGate(9030600, 0);
  const fireDefend = sceneGate(9030600, 1);
  assert.equal(fireAttack.win.isphy, 100, '火炼石 raid attack must require phy>=100');
  assert.equal(fireAttack.lose.lessphy, 100);
  assert.equal(fireDefend.win.isphy, 80, '火炼石 raid defend must require phy>=80');
  assert.equal(fireDefend.lose.lessphy, 80);
  // All 3 rounds in each scene share the same attack/defend thresholds.
  const expected = {
    9030200: { attack: ['phy', 15], defend: ['str', 10] },
    9030400: { attack: ['phy', 160], defend: ['phy', 120] },
    9030600: { attack: ['phy', 100], defend: ['phy', 80] },
    9030800: { attack: ['phy', 160], defend: ['phy', 120] },
  };
  for (const E of sceneEntries) {
    for (const round of [0, 1, 2]) {
      const choice = sceneEvents.get(E + 2 + round);
      for (const [stance, raw] of [['attack', choice.yes], ['defend', choice.no]]) {
        const actionId = Number(String(raw).slice(String(raw).lastIndexOf('-') + 1));
        const action = sceneEvents.get(actionId);
        const ts = targets(action);
        assert.equal(ts.length, 8, `scene ${E} round ${round + 1} ${stance} action ${actionId} must branch to 8 outcomes`);
        const [key, want] = expected[E][stance];
        for (const id of ts) {
          const e = sceneEvents.get(id);
          const isWin = !Object.keys(e).some((k) => k.startsWith('less'));
          assert.equal(e[isWin ? 'is' + key : 'less' + key], want, `scene ${E} outcome ${id} threshold drift`);
          assert.equal(Object.keys(e).filter((k) => /^(is|less)(str|wit|mag|fam|phy|lick|agi|charm)$/.test(k)).length, 1,
            `scene ${E} outcome ${id} must carry exactly one attribute gate`);
        }
      }
    }
  }
}

const sceneCurrentId = (session) => Number(session.current?.id);

function runScene(entryId, { attrs = {}, pattern = [true, true, true], markers = [], retreat = false }) {
  const s = new Session(world, {}, 1);
  s.year = 30;
  for (const [key, value] of Object.entries(attrs)) s.attrs[key] = value;
  for (const m of markers) s.talentIds.add(m);
  assert.ok(s.enter(world.get(entryId), s.year));
  if (retreat) { assert.ok(s.choose(false)); return { session: s, round: 0 }; }
  assert.ok(s.choose(true));
  let round = 0;
  for (let steps = 0; steps < 80; steps++) {
    if (Number(sceneCurrentId(s)) < 9000000) break;
    if (s.current.hasChoice) {
      const yes = pattern[round] ?? true;
      round += 1;
      assert.ok(s.choose(yes));
    } else assert.ok(s.proceed());
  }
  return { session: s, round };
}
const sceneReached = (session, target) => Number(sceneCurrentId(session)) === target || session.history.some((h) => Number(h.id) === target);
for (const [entryId, winMarker, loseMarker, winTarget, loseTarget, highAttrs, lowAttrs, markers] of [
  [9030200, 9112, 9113, 1000928, 1000928, { phy: 20 }, {}, []],
  [9030400, 9114, 9115, 1210195, 1210187, { phy: 180 }, {}, []],
  [9030600, 9114, 9115, 1210205, 1210187, { phy: 110 }, {}, [202]],
  [9030800, 9114, 9115, 1210205, 1210187, { phy: 180 }, {}, []],
]) {
  const win = runScene(entryId, { attrs: highAttrs, markers });
  assert.ok(sceneReached(win.session, winTarget), `scene ${entryId} win must reach ${winTarget}`);
  assert.equal(win.round, 3, `scene ${entryId} must play 3 rounds`);
  assert.ok(win.session.hasTalent(winMarker), `scene ${entryId} win must grant ${winMarker}`);
  assert.ok(!win.session.hasTalent(loseMarker));
  for (const m of [9100, 9101, 9102, 9103]) assert.ok(!win.session.hasTalent(m), `scene ${entryId} must clear score marker ${m}`);

  const lose = runScene(entryId, { attrs: lowAttrs, markers });
  assert.ok(sceneReached(lose.session, loseTarget), `scene ${entryId} lose must reach ${loseTarget}`);
  assert.equal(lose.round, 3, `scene ${entryId} lose must play 3 rounds`);
  assert.ok(lose.session.hasTalent(loseMarker), `scene ${entryId} lose must grant ${loseMarker}`);
  assert.ok(!lose.session.hasTalent(winMarker));
  for (const m of [9100, 9101, 9102, 9103]) assert.ok(!lose.session.hasTalent(m), `scene ${entryId} lose must clear score marker ${m}`);

  const retreat = runScene(entryId, { attrs: highAttrs, markers, retreat: true });
  assert.ok(sceneReached(retreat.session, loseTarget), `scene ${entryId} retreat must reach ${loseTarget}`);
  assert.ok(!retreat.session.hasTalent(winMarker) && !retreat.session.hasTalent(loseMarker));
}

// Non-phy and boundary scenarios across the scenes.
function sceneWin(entryId, attrs, pattern, markers = []) {
  const r = runScene(entryId, { attrs, pattern, markers });
  return { round: r.round, won: r.session.hasTalent(9114) || r.session.hasTalent(9112), lost: r.session.hasTalent(9115) || r.session.hasTalent(9113) };
}
// Prison: attack phy 15 / defend str 10.
assert.deepEqual(sceneWin(9030200, { phy: 15, str: 0 }, [true, true, true]), { round: 3, won: true, lost: false });
assert.deepEqual(sceneWin(9030200, { phy: 14, str: 30 }, [true, true, true]), { round: 3, won: false, lost: true });
assert.deepEqual(sceneWin(9030200, { phy: 0, str: 10 }, [false, false, false]), { round: 3, won: true, lost: false });
assert.deepEqual(sceneWin(9030200, { phy: 30, str: 9 }, [false, false, false]), { round: 3, won: false, lost: true });
// Academy: attack phy 12 / defend wit 8 already exercised in fight() above; scene thresholds check no regression.
// World-tree normal: attack phy 160 / defend phy 120.
assert.deepEqual(sceneWin(9030400, { phy: 160 }, [true, true, true]), { round: 3, won: true, lost: false });
assert.deepEqual(sceneWin(9030400, { phy: 159 }, [true, true, true]), { round: 3, won: false, lost: true });
assert.deepEqual(sceneWin(9030400, { phy: 120 }, [false, false, false]), { round: 3, won: true, lost: false });
assert.deepEqual(sceneWin(9030400, { phy: 119 }, [false, false, false]), { round: 3, won: false, lost: true });
// 火炼石 raid: attack phy 100 / defend phy 80, gated by marker 202 on entry.
assert.deepEqual(sceneWin(9030600, { phy: 100 }, [true, true, true], [202]), { round: 3, won: true, lost: false });
assert.deepEqual(sceneWin(9030600, { phy: 99 }, [true, true, true], [202]), { round: 3, won: false, lost: true });
assert.deepEqual(sceneWin(9030600, { phy: 80 }, [false, false, false], [202]), { round: 3, won: true, lost: false });
assert.deepEqual(sceneWin(9030600, { phy: 79 }, [false, false, false], [202]), { round: 3, won: false, lost: true });
// Fallback raid scene keeps the normal 160/120 thresholds (no 火炼石 discount).
assert.deepEqual(sceneWin(9030800, { phy: 160 }, [true, true, true]), { round: 3, won: true, lost: false });
assert.deepEqual(sceneWin(9030800, { phy: 120 }, [false, false, false]), { round: 3, won: true, lost: false });
assert.deepEqual(sceneWin(9030800, { phy: 119 }, [false, false, false]), { round: 3, won: false, lost: true });

console.log('PASS magic combat: academy (phy 12/wit 8), 4 three-round scenes (prison phy 15/str 10; world-tree 160/120; 火炼石 100/80; fallback 160/120), score markers, win/lose/retreat settlement, mid-fight restore');
