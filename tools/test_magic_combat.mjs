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

console.log('PASS magic combat: 64-event academy tournament, 3-round state machine, score markers, win/lose settlement, mid-fight restore');
