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

// Academy rebalance: attack Phy>=12, defend Wit>=16; outcome texts follow the stance.
const ACADEMY_ATTACK = 12;
const ACADEMY_DEFEND = 16;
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
    assert.equal(attackWin.isphy, ACADEMY_ATTACK, `academy attack win ${attackWin.id} must require phy>=${ACADEMY_ATTACK}`);
    assert.equal(attackLose.lessphy, ACADEMY_ATTACK, `academy attack loss ${attackLose.id} must require phy<${ACADEMY_ATTACK}`);
    assert.equal(attackWin.iswit, undefined);
    const defendWin = combat.get(defendOutcomes[2 * i]);
    const defendLose = combat.get(defendOutcomes[2 * i + 1]);
    assert.equal(defendWin.iswit, ACADEMY_DEFEND, `academy defend win ${defendWin.id} must require wit>=${ACADEMY_DEFEND}`);
    assert.equal(defendLose.lesswit, ACADEMY_DEFEND, `academy defend loss ${defendLose.id} must require wit<${ACADEMY_DEFEND}`);
    assert.equal(defendWin.isphy, undefined);
  }
}
// Every wit gate across all 48 academy outcome events uses the raised threshold.
{
  let witGates = 0;
  for (const e of combat.values()) {
    if (e.iswit !== undefined) { assert.equal(e.iswit, ACADEMY_DEFEND); witGates += 1; }
    if (e.lesswit !== undefined) { assert.equal(e.lesswit, ACADEMY_DEFEND); witGates += 1; }
  }
  assert.equal(witGates, 24, 'academy must carry 12 defend-win + 12 defend-loss wit gates');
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
  [{ phy: 10, wit: 18 }, [true, true, true], false],   // attack needs phy 12
  [{ phy: 10, wit: 18 }, [false, false, false], true],  // defend needs wit 16
  [{ phy: 12, wit: 0 }, [true, true, true], true],      // boundary: attack phy 12
  [{ phy: 11, wit: 0 }, [true, true, true], false],
  [{ phy: 12, wit: 0 }, [false, false, false], false],  // high phy alone cannot defend without wit
  [{ phy: 0, wit: 16 }, [false, false, false], true],   // boundary: defend wit 16
  [{ phy: 0, wit: 15 }, [false, false, false], false],  // one below the new wit threshold
  [{ phy: 22, wit: 18 }, [true, true, true], true],
  [{ phy: 22, wit: 18 }, [false, false, false], true],
  [{ phy: 12, wit: 16 }, [true, false, true], true],    // mixed: 3 wins
  [{ phy: 12, wit: 15 }, [true, false, true], true],    // mixed: 2 wins is still 9110
  [{ phy: 12, wit: 15 }, [true, false, false], false],  // mixed: 1 win -> 9111
  [{ phy: 11, wit: 16 }, [true, false, true], false],   // mixed: 1 win -> 9111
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
// Mixed pattern: attack win (phy>=12), defend win (wit>=16), attack win -> 3 wins -> 9110.
{
  const { session } = fight({ attrs: { phy: 12, wit: 16 }, pattern: [true, false, true] });
  assert.ok(session.hasTalent(9110));
}

const resumed = fight({ attrs: { phy: 22, wit: 18 }, pattern: [true, true, true], restoreAfterRound1: true });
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
// Scene ranges in the merged world: 9030200-9030272 / 9030400-9030472 / 9030600-9030672 / 9030800-9030872.
for (const [lo, hi] of [[9030200, 9030272], [9030400, 9030472], [9030600, 9030672], [9030800, 9030872]]) {
  for (const id of [lo, hi]) assert.ok(sceneEvents.has(id), `scene range endpoint ${id} must exist`);
  assert.ok(!sceneEvents.has(hi + 1), `scene range must end at ${hi}`);
}
assert.equal(sceneEvents.get(9030200).pid, 1000900, 'prison scene must belong to 罗本岛 battle pool');
assert.equal(sceneEvents.get(9030400).pid, 1210180, 'tree scene must belong to world-tree chain');
assert.equal(sceneEvents.get(9030600).talent_id, 202, '火炼石 raid scene must require 火炼石 marker');
assert.equal(sceneEvents.get(9030600).weight, 2147483647);
assert.equal(sceneEvents.get(9030800).talent_id, undefined, 'fallback raid scene must not require 火炼石');
assert.equal(sceneEvents.get(9030800).weight, 100, 'fallback raid scene weight 100: below 202 raid (2147483647) but above 1210203 (1)');
assert.equal(sceneEvents.get(9030400).no, '退守-1210187');
assert.equal(sceneEvents.get(9030600).no, '退守-1210187');
assert.equal(sceneEvents.get(9030800).no, '退守-1210187');
for (const [id, jump] of [
  [1000929, '9030200'], [1000932, '9030200'], [1210194, '9030400'],
  [1210201, '9030600,9030800,1210202,1210203'],
]) {
  assert.equal(world.get(id).jump, jump, `patched event ${id} must jump to ${jump}`);
}
// Round-3 P1-3: prison scenes never return to the 1000928 hub (which could then re-pick the
// other one-shot entry and jump into the already consumed 9030200). All settlements and the
// scene retreat route through post-scene node 1000939 -> 1000938/1000991.
assert.equal(world.get(9030200).no, '退守-1000939', 'prison scene retreat must leave the hub to post-scene node 1000939');
const postScene = world.get(1000939);
assert.ok(postScene, 'post-scene node 1000939 must exist');
assert.equal(postScene.ismain, 2, 'post-scene node 1000939 must auto-continue');
assert.equal(postScene.jump, '1000938,1000991', 'post-scene node must route to 1000938 / 1000991');
for (const id of [9030269, 9030270, 9030271, 9030272]) {
  assert.equal(world.get(id).jump, '1000939', `prison settlement ${id} must route through post-scene node 1000939`);
}
assert.ok(world.get(1210005).jump.split(',').includes('1210180'), '1210005 must include the world-tree entry');
// World-tree entry and 202 route (P1-2): third West visit goes straight to the elf, keeping the stone
// grants 202 and jumps into the world-tree gathering; phy branches are calibrated to natural stats.
assert.equal(world.get(1050203).jump, '1210058', 'third West visit must lead to 1210058 for the fire-stone choice');
assert.equal(world.get(1210062).jump, '1210180', 'keeping the fire stone (202) must lead directly into 1210180');
assert.equal(world.get(1210182).lessForByKey('phy'), 22, '1210182 (decoy group) must cover natural phy < 22');
assert.equal(world.get(1210183).isForByKey('phy'), 22, '1210183 (assault group) lower bound must be 22');
assert.equal(world.get(1210183).lessForByKey('phy'), 28, '1210183 (assault group) upper bound must be 28 after round-3 rebalance');
assert.equal(world.get(1210184).isForByKey('phy'), 28, '1210184 (raid group) must open at realistic phy >= 28');
// Legacy phy-130 branches remain as text records but must never steal jumps from the scenes.
assert.equal(world.get(1210202).weight, 0, '1210202 phy-130 leg must be retired with weight 0');
assert.equal(world.get(1210203).weight, 0, '1210203 phy-130 death leg must be retired with weight 0');
// Round-4 P2-4 + Round-5 P2-3: 1210191 warns players without the fire stone and offers safe fallback
// 1210207 -> 1210189 -> 1210190 -> 1210206 (carries the hero away, grants 203 + 204, clears 229);
// the legacy instant-death event 1210193 is retained only as a weight-0 record.
assert.equal(world.get(1210191).jump, '1210192,1210207', '1210191 must route 202 holders to 1210192 and non-202 players to fallback 1210207');
assert.ok(String(world.get(1210191).content).includes('没有火炼石'), '1210191 must warn that entering without the fire stone is fatal');
assert.equal(world.get(1210193).weight, 0, 'legacy instant-death 1210193 must be disabled as weight 0 record');
const treeFallback = world.get(1210207);
assert.ok(treeFallback, 'missing no-202 fallback 1210207');
assert.equal(String(treeFallback.pid), '1210191');
assert.equal(treeFallback.weight, 1);
assert.equal(treeFallback.talentId, 0, '1210207 must be an unconditional safe fallback');
assert.equal(treeFallback.jump, '1210189', '1210207 must route through 1210189/1210190 to grant 203/204');
assert.ok(String(treeFallback.content || '').length > 10 && !String(treeFallback.content).includes('?'));

// 罗本岛 hub (P1-3): weights make the prison scene reachable while preserving the 1000928 hub flow.
assert.equal(world.get(1000929).weight, 100);
assert.equal(world.get(1000929).ismain, 1);
assert.equal(world.get(1000932).weight, 100);
assert.equal(world.get(1000932).ismain, 1, '1000932 must be one-shot so it cannot retarget the consumed scene');
assert.equal(world.get(1000938).weight, 50, '1000938 must no longer dominate the 1000928 hub');
assert.equal(world.get(1000938).lessForByKey('lick'), 1, '1000938 must keep its exhausted-stamina exit gate');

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
const SCENE_THRESHOLDS = {
  9030200: { attack: ['phy', 26], defend: ['str', 10] },
  9030400: { attack: ['phy', 20], defend: ['wit', 32] },
  9030600: { attack: ['phy', 32], defend: ['str', 18] },
  9030800: { attack: ['phy', 34], defend: ['str', 20] },
};
{
  for (const E of sceneEntries) {
    const [aKey, aWant] = SCENE_THRESHOLDS[E].attack;
    const [dKey, dWant] = SCENE_THRESHOLDS[E].defend;
    const attack = sceneGate(E, 0);
    const defend = sceneGate(E, 1);
    assert.equal(attack.win['is' + aKey], aWant, `scene ${E} attack win must require ${aKey}>=${aWant}`);
    assert.equal(attack.lose['less' + aKey], aWant, `scene ${E} attack loss must require ${aKey}<${aWant}`);
    assert.equal(defend.win['is' + dKey], dWant, `scene ${E} defend win must require ${dKey}>=${dWant}`);
    assert.equal(defend.lose['less' + dKey], dWant, `scene ${E} defend loss must require ${dKey}<${dWant}`);
    // All 3 rounds in each scene share the same attack/defend thresholds.
    for (const round of [0, 1, 2]) {
      const choice = sceneEvents.get(E + 2 + round);
      for (const [stance, raw] of [['attack', choice.yes], ['defend', choice.no]]) {
        const actionId = Number(String(raw).slice(String(raw).lastIndexOf('-') + 1));
        const action = sceneEvents.get(actionId);
        const ts = targets(action);
        assert.equal(ts.length, 8, `scene ${E} round ${round + 1} ${stance} action ${actionId} must branch to 8 outcomes`);
        const [key, want] = SCENE_THRESHOLDS[E][stance];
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
  // 火炼石 must remain a meaningful advantage: the 202 raid (9030600) is easier than the no-stone
  // fallback (9030800) on both stances, while the regular tree battle (9030400) sits in between
  // for non-elite branches.
  assert.ok(SCENE_THRESHOLDS[9030600].attack[1] < SCENE_THRESHOLDS[9030800].attack[1]);
  assert.ok(SCENE_THRESHOLDS[9030600].defend[1] < SCENE_THRESHOLDS[9030800].defend[1]);
  // Thresholds are calibrated to measured trigger-age attrs of engaged natural lives:
  // 9030400 participants phy 8-27 (median 17) / wit 19-47 (median 31); 9030600 raid entrants
  // phy 28-39 (median 29) / str 4-22 (median 17); 9030800 no-stone fallback entrants phy 28-62
  // (median 30-32) / str 1-25 (median 9); 9030200 prison phy 12-38 (median 24) / str 1-22.
  for (const E of [9030400, 9030600, 9030800]) {
    assert.ok(SCENE_THRESHOLDS[E].attack[1] <= 34 && SCENE_THRESHOLDS[E].defend[1] <= 32, `scene ${E} thresholds must stay in natural range`);
  }
  assert.ok(SCENE_THRESHOLDS[9030200].attack[1] <= 26, 'prison attack threshold must remain calibrated to age-51 natural phy');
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
  [9030200, 9112, 9113, 1000939, 1000939, { phy: 26, str: 10 }, { phy: 24, str: 8 }, []],
  [9030400, 9114, 9115, 1210195, 1210187, { phy: 20, wit: 32 }, { phy: 12, wit: 12 }, []],
  [9030600, 9114, 9115, 1210205, 1210187, { phy: 32, str: 18 }, { phy: 24, str: 10 }, [202]],
  [9030800, 9114, 9115, 1210205, 1210187, { phy: 34, str: 20 }, { phy: 28, str: 10 }, []],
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
// Prison: attack phy 26 / defend str 10. Age-51 natural phy is 13-37 (median 22-24) and
// str 1-25 (median 5-8), so both the win line (9112) and the lose line (9113) are reachable.
assert.deepEqual(sceneWin(9030200, { phy: 26, str: 0 }, [true, true, true]), { round: 3, won: true, lost: false });
assert.deepEqual(sceneWin(9030200, { phy: 25, str: 9 }, [true, true, true]), { round: 3, won: false, lost: true });
assert.deepEqual(sceneWin(9030200, { phy: 0, str: 10 }, [false, false, false]), { round: 3, won: true, lost: false });
assert.deepEqual(sceneWin(9030200, { phy: 30, str: 9 }, [false, false, false]), { round: 3, won: false, lost: true });
assert.equal(sceneWin(9030200, { phy: 24, str: 12 }, [false, false, false]).won, true, 'median prisoner with str 12 wins by defending');
assert.equal(sceneWin(9030200, { phy: 22, str: 6 }, [true, true, true]).lost, true, 'median prisoner without str or high phy loses');
// Academy: attack phy 12 / defend wit 16 already exercised in fight() above.
// World-tree first battle: attack phy 20 / defend wit 32 (natural phy 8-27, wit 19-47).
assert.deepEqual(sceneWin(9030400, { phy: 20 }, [true, true, true]), { round: 3, won: true, lost: false });
assert.deepEqual(sceneWin(9030400, { phy: 19 }, [true, true, true]), { round: 3, won: false, lost: true });
assert.deepEqual(sceneWin(9030400, { wit: 32 }, [false, false, false]), { round: 3, won: true, lost: false });
assert.deepEqual(sceneWin(9030400, { wit: 31 }, [false, false, false]), { round: 3, won: false, lost: true });
// 火炼石 raid: attack phy 32 / defend str 18, gated by marker 202 on entry (raid entrants phy 28-39, str 4-22).
assert.deepEqual(sceneWin(9030600, { phy: 32 }, [true, true, true], [202]), { round: 3, won: true, lost: false });
assert.deepEqual(sceneWin(9030600, { phy: 31 }, [true, true, true], [202]), { round: 3, won: false, lost: true });
assert.deepEqual(sceneWin(9030600, { str: 18 }, [false, false, false], [202]), { round: 3, won: true, lost: false });
assert.deepEqual(sceneWin(9030600, { str: 17 }, [false, false, false], [202]), { round: 3, won: false, lost: true });
// Fallback raid (no 火炼石): attack phy 34 / defend str 20.
assert.deepEqual(sceneWin(9030800, { phy: 34 }, [true, true, true]), { round: 3, won: true, lost: false });
assert.deepEqual(sceneWin(9030800, { phy: 33 }, [true, true, true]), { round: 3, won: false, lost: true });
assert.deepEqual(sceneWin(9030800, { str: 20 }, [false, false, false]), { round: 3, won: true, lost: false });
assert.deepEqual(sceneWin(9030800, { str: 19 }, [false, false, false]), { round: 3, won: false, lost: true });
// Realistic stats: a 9030400 participant with wit 32 wins by defending; a lower decoy (phy 12,
// wit 12) loses. The fire stone remains a meaningful advantage: phy 32 / str 18 wins the 202 raid
// (9030600) but loses the no-stone 9030800 fallback (needs phy 34 / str 20).
assert.equal(sceneWin(9030400, { wit: 32 }, [false, false, false]).won, true);
assert.equal(sceneWin(9030400, { phy: 12, wit: 12 }, [true, true, true]).lost, true);
assert.equal(sceneWin(9030600, { phy: 32 }, [true, true, true], [202]).won, true);
assert.equal(sceneWin(9030800, { phy: 32 }, [true, true, true]).lost, true);
assert.equal(sceneWin(9030600, { str: 18 }, [false, false, false], [202]).won, true);
assert.equal(sceneWin(9030800, { str: 18 }, [false, false, false]).lost, true);
assert.equal(sceneWin(9030800, { phy: 34 }, [true, true, true]).won, true);
assert.equal(sceneWin(9030800, { str: 20 }, [false, false, false]).won, true);

// Real entry routes (P1-1/P1-2/P2-10): deterministic walks through the actual merged event graph.
function walkRoute(startId, { year = 45, attrs = {}, markers = [], choices = {}, stopAt = [], maxSteps = 240 } = {}) {
  const s = new Session(world, {}, 11);
  s.year = year;
  Object.assign(s.attrs, { lick: -500 }, attrs);
  for (const m of markers) s.talentIds.add(m);
  s.rng = () => 0.5;
  assert.ok(s.enter(world.get(startId), 0));
  for (let i = 0; i < maxSteps && !s.finished; i++) {
    const id = Number(s.current.id);
    if (stopAt.includes(id)) break;
    if (s.current.hasChoice) {
      let yes = choices[id];
      if (yes === undefined) {
        const y = s.current.yes || '';
        if (/迎战|强攻/.test(y)) yes = true;
        else if (/稳守/.test(y)) yes = false;
        else yes = true;
      }
      assert.ok(s.choose(yes), `route choose failed at ${id}`);
    } else if (!s.proceed()) break;
  }
  return { session: s, visited: s.history.map((h) => Number(h.id)) };
}
function assertSequence(visited, expected, label) {
  let pos = 0;
  for (const id of expected) {
    const found = visited.indexOf(id, pos);
    assert.ok(found >= 0, `${label}: missing ${id} after position ${pos} in ${visited.slice(-30).join(',')}`);
    pos = found + 1;
  }
}

const defendRounds = (roundIds) => Object.fromEntries(roundIds.map((id) => [id, false]));

// 1) Full 1050203 -> 1210058 -> 1210060 -> 1210062 -> 1210180 -> 1210181 -> 1210184 ->
//    1210200 -> 1210201 -> 9030600 -> win -> 9023014 -> 1210205 -> 9023010 -> 9023013 ->
//    1210206, with realistic raid-entry attrs (str 18, within measured 4-22 entrant range),
//    202/246 markers, 9961 granted and 229 cleared.
{
  const { session, visited } = walkRoute(1050203, {
    year: 30,
    attrs: { phy: 30, str: 18, mag: 18, wit: 25, fam: 2, agi: 8, charm: 4 },
    markers: [227, 228],
    choices: { 1210058: true, 1210060: true, ...defendRounds([9030602, 9030603, 9030604]) },
    stopAt: [1210206],
  });
  assertSequence(visited, [1050203, 1210058, 1210060, 1210062, 1210180, 1210181, 1210184, 1210200, 1210201, 9030600, 9023014, 1210205, 9023010, 9023013, 1210206], 'full 202 raid route');
  assert.ok(session.hasTalent(202), 'keeping the fire stone must grant 202');
  assert.ok(session.hasTalent(248), '1210205 must grant 248');
  assert.ok(session.hasTalent(9968), 'raid win must grant 9968 via 9023014');
  assert.ok(session.hasTalent(9961), '9023013 must grant 9961 on the raid-route fallback');
  assert.ok(!session.hasTalent(229), '1210206 must clear 229 on every 1210205 route');
  assert.ok(session.hasTalent(9114), 'raid win must grant 9114');
}

// 2) Non-202 fallback raid: 1210201 -> 9030800 -> win -> 9023014 -> 1210205 -> 9023010 ->
//    9023013 -> 1210206, also clearing 229 and granting 9961. str 20 is the fallback defend line.
{
  const { session, visited } = walkRoute(1210201, {
    year: 45,
    attrs: { phy: 30, str: 20 },
    markers: [229],
    choices: defendRounds([9030802, 9030803, 9030804]),
    stopAt: [1210206],
  });
  assertSequence(visited, [1210201, 9030800, 9023014, 1210205, 9023010, 9023013, 1210206], '9030800 raid route');
  assert.ok(!session.hasTalent(202));
  assert.ok(session.hasTalent(9961));
  assert.ok(!session.hasTalent(229));
  assert.ok(session.hasTalent(9114));
}

// 3) 1210194 -> 9030400 -> 1210195 -> 1210196 branch to 1210197 (9960 -> 9023012) and
//    1210198 (205 -> 9023011), both back to 1210206 with 9961 granted and 229 cleared.
//    wit 32 is the defend line at 9030400.
for (const [choice, outcome, marker] of [[false, 9023012, 9960], [true, 9023011, 205]]) {
  const { session, visited } = walkRoute(1210194, {
    year: 45,
    attrs: { phy: 17, wit: 32 },
    markers: [202, 229],
    choices: { 1210196: choice, ...defendRounds([9030402, 9030403, 9030404]) },
    stopAt: [1210206],
  });
  assertSequence(visited, [1210194, 9030400, 1210195, 1210196, marker >= 9960 ? 1210197 : 1210198, 1210205, 9023010, outcome, 1210206], `1210194 route choice=${choice}`);
  assert.ok(session.hasTalent(marker), `route must grant ${marker}`);
  assert.ok(session.hasTalent(9961));
  assert.ok(!session.hasTalent(229));
  assert.ok(session.hasTalent(9114));
}

// 3b) Realistic losing tree run: phy 12 / wit 12 (< attack 20 and < defend 32) loses 9030400,
//     gets 9115 + 203 and skips 1210195 entirely.
{
  const { session, visited } = walkRoute(1210194, {
    year: 45,
    attrs: { phy: 12, wit: 12 },
    markers: [202, 229],
    choices: { 9030402: true, 9030403: true, 9030404: true },
    stopAt: [1210206],
  });
  assertSequence(visited, [1210194, 9030400, 1210187, 1210206], '9030400 realistic losing route');
  assert.ok(!visited.includes(1210195), 'losing the first tree battle must not enter the victory branch 1210195');
  assert.ok(session.hasTalent(9115) && session.hasTalent(203));
  assert.ok(!session.hasTalent(9114));
}

// 3c) Round-4 P2-4 + Round-5 P2-3: 1210191 without 202 must never fall into the disabled death record
//     1210193; it deterministically retreats through 1210207 -> 1210189 -> 1210190 -> 1210206,
//     carrying the hero away with 203 + 204 granted, 229 cleared, and no 202.
{
  const { session, visited } = walkRoute(1210191, {
    year: 45,
    attrs: { phy: 12 },
    markers: [229],
    stopAt: [1210206],
  });
  assertSequence(visited, [1210191, 1210207, 1210189, 1210190, 1210206], '1210191 no-202 safe fallback');
  assert.ok(!visited.includes(1210192) && !visited.includes(1210193) && !visited.includes(1210194));
  assert.ok(!visited.includes(1210187), '1210207 must no longer skip 1210190 through 1210187');
  assert.ok(!session.hasTalent(202));
  assert.ok(session.hasTalent(203), 'carrying the hero away must record 203');
  assert.ok(session.hasTalent(204), '1210190 must grant the hero token 204');
  assert.ok(!session.hasTalent(229), '1210206 must clear 229');
}
// 3d) With 202, 1210191 still resolves 1210192 (weight 2147483647 vs fallback 1) and keeps the 1210194 battle path.
{
  const { session, visited } = walkRoute(1210191, {
    year: 45,
    attrs: { phy: 17, wit: 32 },
    markers: [202, 229],
    choices: { 1210196: true, ...defendRounds([9030402, 9030403, 9030404]) },
    stopAt: [1210206],
  });
  assertSequence(visited, [1210191, 1210192, 1210194, 9030400, 1210195, 1210196, 1210198, 1210205, 9023010, 9023011, 1210206], '1210191 202 holder route');
  assert.ok(session.hasTalent(202) && session.hasTalent(205) && session.hasTalent(9961));
}
// 3e) Real no-202 attack-group path: 1210186 -> 1210188 "继续前进" -> 1210191 -> 1210207 ->
//     1210189 -> 1210190 -> 1210206 (203 + 204, 229 cleared).
{
  const { session, visited } = walkRoute(1210186, {
    year: 30,
    attrs: { phy: 12 },
    markers: [229],
    choices: { 1210186: false, 1210188: false },
    stopAt: [1210206],
  });
  assertSequence(visited, [1210186, 1210188, 1210191, 1210207, 1210189, 1210190, 1210206], 'no-202 attack-group route must retreat safely');
  assert.ok(!session.hasTalent(202));
  assert.ok(session.hasTalent(203) && session.hasTalent(204));
  assert.ok(!session.hasTalent(229));
  assert.ok(!visited.includes(1210193), 'no-202 tree paths must not enter disabled death record 1210193');
}

// 4) Real 罗本岛 hub weights + full arc (round-3 P1-3): every seed leaves the hub through
//    9030200 (or the 1000938 exit), never produces an error pseudo-event and always visits 1000991.
{
  let hits = 0;
  const TRIALS = 300;
  let exitHits = 0;
  for (let seed = 1; seed <= TRIALS; seed++) {
    const s = new Session(world, {}, seed * 7919 + 31);
    s.year = 51;
    Object.assign(s.attrs, { str: 10, wit: 12, mag: 10, fam: 3, phy: 22, lick: -500, agi: 10, charm: 5 });
    assert.ok(s.enter(world.get(1000928), 0));
    let sawScene = false;
    let sawExit = false;
    let sawEscape = false;
    let sawAfter = false;
    for (let steps = 0; steps < 120 && !s.finished; steps++) {
      const id = Number(s.current.id);
      assert.ok(!String(s.current.content || '').startsWith('事件目标不可用'), `hub seed ${seed} produced an error pseudo-event at ${id}`);
      if (id === 9030200) sawScene = true;
      if (id === 1000938) sawExit = true;
      if (id === 1000991) sawEscape = true;
      if (id === 1000997) { sawAfter = true; break; }
      if (s.current.hasChoice) {
        let yes = true;
        if (id === 1000931) yes = seed % 2 === 0;
        else if (id === 9030202 || id === 9030203 || id === 9030204) yes = false; // defend str>=10 wins
        assert.ok(s.choose(yes), `hub choose failed at ${id}`);
      } else if (!s.proceed()) break;
    }
    assert.ok(sawEscape, `hub seed ${seed} must visit 1000991 escape epilogue`);
    assert.ok(sawAfter, `hub seed ${seed} must continue to 1000997`);
    assert.ok(sawScene || sawExit, `hub seed ${seed} must leave through 9030200 or 1000938`);
    if (sawScene) hits += 1;
    if (sawExit) exitHits += 1;
  }
  const rate = hits / TRIALS;
  assert.ok(rate >= 0.6, `1000928 hub must route to 9030200 reasonably often (got ${(rate * 100).toFixed(1)}%)`);
  assert.ok(rate <= 0.95, `1000938 exit must still be reachable from the 1000928 hub (got ${(rate * 100).toFixed(1)}%)`);
  assert.ok(exitHits > 0, '1000938 escape exit must still be reachable');
  // Deterministic walk from the real hub: 1000928 -> 1000932 -> 9030200 -> post-scene 1000939 -> 1000938/1000991.
  const { session, visited } = walkRoute(1000928, {
    year: 51,
    attrs: { lick: -500, phy: 22, str: 6 },
    choices: { ...defendRounds([9030202, 9030203, 9030204]) },
    stopAt: [1000997],
  });
  assertSequence(visited, [1000928, 1000932, 9030200], 'deterministic 1000928 walk');
  assert.ok(visited.includes(1000939), 'deterministic 1000928 walk must pass post-scene node 1000939');
  assert.ok(visited.includes(1000991), 'deterministic 1000928 walk must reach 1000991');
  assert.ok(session.hasTalent(9113), 'phy 22 / str 6 prisoner loses 9030200 (attack 26, defend str 10)');
  // 1000927 (the pre-hub preparation node) jumps into the hub.
  assert.equal(world.get(1000927).jump, '1000928');
}

// 5) Full 罗本岛 arc from the real 1000900 entry: no error pseudo-event, 1000991/1000997 always reached.
for (const [label, attrs, expectWinMarker] of [
  ['win', { phy: 26, str: 10, lick: -500 }, 9112],
  ['lose', { phy: 20, str: 4, lick: -500 }, 9113],
]) {
  let sawScene = 0;
  let sawHelp = 0;
  let sawError = 0;
  for (let seed = 1; seed <= 80; seed++) {
    const s = new Session(world, {}, seed * 104729 + 7);
    s.year = 50;
    Object.assign(s.attrs, attrs);
    assert.ok(s.enter(world.get(1000900), 0));
    for (let steps = 0; steps < 160 && !s.finished; steps++) {
      const id = Number(s.current.id);
      if (String(s.current.content || '').startsWith('事件目标不可用')) sawError += 1;
      if (id === 9030200) sawScene += 1;
      if (id === 1000932) sawHelp += 1;
      if (id === 1000997) break;
      if (s.current.hasChoice) {
        let yes = true;
        if (id === 1000903) yes = false; // 不跟 -> 1000905 -> 1000906 -> 1000907
        else if (id === 1000907) yes = true; // 拒绝 -> 1000926 -> report -> 1000927 -> 1000928
        else if (id === 1000931) yes = seed % 2 === 1; // alternate 不帮 / 帮他
        else if (id === 9030202 || id === 9030203 || id === 9030204) yes = label === 'lose'; // lose uses attack
        assert.ok(s.choose(yes), `arc ${label} choose failed at ${id}`);
      } else if (!s.proceed()) break;
    }
    const ids = s.history.map((h) => Number(h.id));
    assert.equal(sawError, 0, `arc ${label} seed ${seed} produced error pseudo-events`);
    assert.ok(ids.includes(1000928), `arc ${label} seed ${seed} must enter hub 1000928`);
    assert.ok(ids.includes(1000991), `arc ${label} seed ${seed} must reach 1000991 escape epilogue`);
    assert.ok(ids.includes(1000997), `arc ${label} seed ${seed} must reach 1000997`);
    if (ids.includes(9030200)) assert.ok(s.hasTalent(expectWinMarker), `arc ${label} seed ${seed} scene outcome mismatch`);
  }
  assert.ok(sawScene >= 50, `arc ${label}: most seeds must enter 9030200 (got ${sawScene}/80)`);
  assert.ok(sawHelp > 0, `arc ${label}: 帮他 -> 1000932 branch must be exercised`);
}

// 6) Fixed-seed natural birth->scene run (seed 7, allocation wit+15/mag+5, no manual attrs):
//    reaches tree first battle 9030400 at natural phy 14 / wit 32 in decoy group 1210182,
//    wins it by defending (wit>=32), and also enters prison 9030200 and resolves it naturally.
{
  const s = new Session(world, {}, 7);
  Object.assign(s.attrs, { wit: 15, mag: 5 });
  const actionWins = (actionId) => {
    const a = world.get(actionId);
    if (!a || !a.jump) return false;
    for (const t of a.jump.split(',')) {
      const o = world.get(Number(t));
      if (!o) continue;
      let isWin = true; let ok = true; let hasGate = false;
      for (const k of ['str', 'wit', 'mag', 'fam', 'phy', 'lick', 'agi', 'charm']) {
        const isv = o.isForByKey(k); const lessv = o.lessForByKey(k);
        if (isv > -100000) { hasGate = true; if (!((s.attrs[k] || 0) >= isv)) ok = false; }
        if (lessv < 100000) { hasGate = true; isWin = false; if (!((s.attrs[k] || 0) < lessv)) ok = false; }
      }
      if (hasGate && isWin && ok) return true;
    }
    return false;
  };
  const optId = (raw) => Number(String(raw || '').slice(String(raw || '').lastIndexOf('-') + 1)) || 0;
  assert.ok(s.start(rootId));
  let treePhy = null;
  for (let steps = 0; !s.finished && steps < 4000; steps++) {
    const e = s.current;
    const id = Number(e.id);
    if (id === 9030400) treePhy = s.attrs.phy;
    if (s.finished) break;
    if (e.hasChoice) {
      let yes = true;
      if (id >= 1100103 && id <= 1100106) yes = false; // accept first career offer (mage -> 9901)
      else if (id === 1100107) yes = true; // decline priest offer -> back to 1100102
      else if (id === 9020300) yes = true; // transfer to 9903 at age 38
      else if (id === 9020400) yes = false;
      else if (id === 1000903) yes = false;
      else if (id === 1000907) yes = true;
      else if (id === 1000931) yes = false; // 帮他 -> 1000932 -> 9030200
      else if (id === 1210058 || id === 1210060) yes = true;
      else if (id === 1210186 || id === 1210199) yes = false;
      else if (id === 1210188) yes = !s.hasTalent(202);
      else if (id === 1210196) yes = true;
      else if (id === 9022000 || id === 9022010 || id === 9022020 || id === 9022030 || id === 9022040) yes = true;
      else {
        const yA = world.get(optId(e.yes)); const nA = world.get(optId(e.no));
        const isAction = (a) => a && a.jump && a.jump.split(',').length === 8;
        if (isAction(yA) || isAction(nA)) {
          if (isAction(nA) && actionWins(optId(e.no))) yes = false;
          else if (isAction(yA) && actionWins(optId(e.yes))) yes = true;
          else yes = false;
        } else if (yA && (yA.type === 1 || yA.type === 2) && !(nA && (nA.type === 1 || nA.type === 2))) yes = false;
      }
      assert.ok(s.choose(yes), `fixed-seed run choose failed at ${id}`);
    } else if (!s.proceed() && !s.finished) break;
  }
  const ids = s.history.map((h) => Number(h.id));
  assert.equal(treePhy, 14, 'fixed-seed natural run must reach 9030400 with realistic phy 14');
  assert.ok(ids.includes(1210182), 'phy 14 must be sorted into decoy group 1210182');
  assert.ok(ids.includes(9030400) && ids.includes(1210195), 'fixed-seed natural run must win 9030400 via wit defend and reach 1210195');
  assert.ok(ids.includes(9030200) && ids.includes(1000991), 'fixed-seed natural run must enter 9030200 and reach 1000991');
  assert.ok(s.hasTalent(9112) || s.hasTalent(9113), 'prison scene must resolve naturally');
  assert.ok(!s.history.some((h) => String(h.content || '').startsWith('事件目标不可用')), 'fixed-seed run must not produce error pseudo-events');
  assert.equal(s.year, 330);
  assert.equal(s.finished, true);
}

console.log('PASS magic combat: academy (phy 12/wit 16), 4 three-round scenes (prison phy 26/str 10; world-tree phy 20/wit 32; 火炼石 phy 32/str 18; fallback phy 34/str 20), score markers, win/lose/retreat settlement, mid-fight restore, realistic entry routes (1050203->202->9030600->1210206, 9030800 fallback, 1210194->9030400), hub weights + full prison arc without error pseudo-events (1000928->9030200->1000939->1000991), fixed-seed natural birth->scene run');
