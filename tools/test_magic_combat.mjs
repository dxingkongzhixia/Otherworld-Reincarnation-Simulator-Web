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

function fight({ phy, pattern, restoreAfterRound1 = false }) {
  const session = new Session(world, {}, 7);
  assert.ok(session.start(rootId));
  session.attrs.phy = phy;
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

for (const [phy, pattern, expectWin] of [
  [8, [true, true, true], false],
  [14, [true, true, true], false],
  [22, [true, true, true], true],
  [22, [false, false, false], true],
  [8, [false, false, false], false],
  [18, [true, false, true], null],
  [12, [false, true, false], null],
  [30, [false, true, false], null],
]) {
  const { session, visited } = fight({ phy, pattern });
  assert.ok(session.history.some((h) => Number(h.id) === 9030001), 'init node 9030001 must be visited');
  assert.ok(session.history.some((h) => Number(h.id) === 9030059), 'must pass the settlement router');
  const scoreLeft = [9100, 9101, 9102, 9103].filter((m) => session.hasTalent(m));
  assert.deepEqual(scoreLeft, [], 'score markers must be cleared after settlement');
  const win = session.hasTalent(9110);
  const lose = session.hasTalent(9111);
  assert.ok(win !== lose, 'settlement must grant exactly one of 9110 win / 9111 lose');
  if (expectWin !== null) assert.equal(win, expectWin, `phy=${phy} pattern=${pattern.join(',')} result mismatch`);
}

const resumed = fight({ phy: 22, pattern: [true, true, true], restoreAfterRound1: true });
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

const sceneCurrentId = (session) => Number(session.current?.id);

function runScene(entryId, { phy, pattern = [true, true, true], markers = [], retreat = false }) {
  const s = new Session(world, {}, 1);
  s.year = 30;
  s.attrs.phy = phy;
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
for (const [entryId, winMarker, loseMarker, winTarget, loseTarget, highPhy, lowPhy, markers] of [
  [9030200, 9112, 9113, 1000928, 1000928, 20, 0, []],
  [9030400, 9114, 9115, 1210195, 1210187, 40, 0, []],
  [9030600, 9114, 9115, 1210205, 1210187, 40, 0, [202]],
  [9030800, 9114, 9115, 1210205, 1210187, 40, 0, []],
]) {
  const win = runScene(entryId, { phy: highPhy, markers });
  assert.ok(sceneReached(win.session, winTarget), `scene ${entryId} win must reach ${winTarget}`);
  assert.equal(win.round, 3, `scene ${entryId} must play 3 rounds`);
  assert.ok(win.session.hasTalent(winMarker), `scene ${entryId} win must grant ${winMarker}`);
  assert.ok(!win.session.hasTalent(loseMarker));
  for (const m of [9100, 9101, 9102, 9103]) assert.ok(!win.session.hasTalent(m), `scene ${entryId} must clear score marker ${m}`);

  const lose = runScene(entryId, { phy: lowPhy, markers });
  assert.ok(sceneReached(lose.session, loseTarget), `scene ${entryId} lose must reach ${loseTarget}`);
  assert.equal(lose.round, 3, `scene ${entryId} lose must play 3 rounds`);
  assert.ok(lose.session.hasTalent(loseMarker), `scene ${entryId} lose must grant ${loseMarker}`);
  assert.ok(!lose.session.hasTalent(winMarker));
  for (const m of [9100, 9101, 9102, 9103]) assert.ok(!lose.session.hasTalent(m), `scene ${entryId} lose must clear score marker ${m}`);

  const retreat = runScene(entryId, { phy: highPhy, markers, retreat: true });
  assert.ok(sceneReached(retreat.session, loseTarget), `scene ${entryId} retreat must reach ${loseTarget}`);
  assert.ok(!retreat.session.hasTalent(winMarker) && !retreat.session.hasTalent(loseMarker));
}

console.log('PASS magic combat: 64-event academy tournament, 4 three-round scenes (prison, world-tree x3), score markers, win/lose/retreat settlement, mid-fight restore');
