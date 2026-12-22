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
const currentId = (session) => Number(session.current.id);

function resume(run) {
  const session = new Session(world, {}, run.seed);
  assert.ok(session.restoreRunState(run));
  return session;
}

// Pick the four births through their regular entry. Stock weighted-roll bounds
// are inclusive, so 99/100/100/100 covers 100 distinct rolls apiece.
for (const [index, [roll, id]] of [[0, 9011001], [99, 9011001], [100, 9011002], [199, 9011002],
  [200, 9011003], [299, 9011003], [300, 9011004], [399, 9011004]].entries()) {
  let session = new Session(world, {}, 22);
  assert.ok(session.start(rootId));
  assert.ok(session.proceed());
  assert.equal(currentId(session), 1000002);
  session.rng = () => roll / 400;
  assert.ok(session.proceed());
  assert.equal(currentId(session), id);
  assert.equal(session.year, 2);
  assert.ok(session.proceed());
  const childhood = 9011200 + Math.floor(index / 2) * 10;
  assert.equal(currentId(session), childhood);
  const restored = resume(JSON.parse(JSON.stringify(session.toRunState('magic', rootId))));
  const firstChoice = index % 2 === 0;
  assert.equal(currentId(restored), childhood);
  assert.ok(restored.choose(firstChoice));
  assert.ok(session.choose(firstChoice));
  assert.equal(currentId(session), childhood + 1 + index % 2);
  assert.equal(currentId(restored), currentId(session));
  assert.equal(session.year, 2);
  assert.ok(session.proceed());
  assert.ok(currentId(session) >= 1000003 && currentId(session) <= 1000029, 'original family event missing');
  assert.ok(restored.proceed());
  assert.ok(currentId(restored) < 9011000, 'resume must return to the old yearly pool');
}

// Existing 59-year palace checkpoints can continue into the new story. Check
// every combination of investigation, preparations, rescue and denouement.
const base = new Session(world, {}, 22);
base.start(rootId);
const priorRun = JSON.parse(JSON.stringify(base.toRunState('magic', rootId)));
const oldChildhood = structuredClone(priorRun);
oldChildhood.save.eventId = 1000009;
oldChildhood.save.year = 2;
const oldSession = resume(oldChildhood);
assert.ok(oldSession.proceed());
assert.ok(currentId(oldSession) < 9011000, 'old childhood must not reroll birthplace');
priorRun.save.eventId = 1050040;
priorRun.save.year = 60;
priorRun.extras.talentIds.push(9901);

for (let mask = 0; mask < 32; mask++) {
  let session = resume(priorRun);
  const choices = new Map([
    [1050041, Boolean(mask & 1)], [9011100, Boolean(mask & 2)],
    [9011110, Boolean(mask & 4)], [9011120, Boolean(mask & 8)],
    [mask & 1 ? 9011073 : 9011076, Boolean(mask & 16)],
  ]);
  const visited = new Set();
  for (let steps = 0; !session.finished && steps < 100; steps++) {
    const id = currentId(session);
    assert.ok(!visited.has(id), 'duplicate scene: ' + id);
    visited.add(id);
    if (choices.has(id)) {
      session = resume(JSON.parse(JSON.stringify(session.toRunState('magic', rootId))));
      assert.equal(currentId(session), id);
    }
    if (session.current.hasChoice) session.choose(choices.get(id) ?? true);
    else session.proceed();
  }
  for (const id of [1050041, 1050042, 9011090, 9011100, 9011110, 9011120]) {
    assert.ok(visited.has(id), 'missing scene: ' + id);
  }
  assert.ok(visited.has(mask & 1 ? 9011073 : 9011076));
  const evidence = [...visited].filter((id) => id >= 9011241 && id <= 9011244);
  assert.deepEqual(evidence, [(mask & 1 ? 9011241 : 9011243) + (mask & 16 ? 0 : 1)]);
  assert.ok(visited.has(mask & 2 ? 9011101 : 9011102));
  assert.ok(visited.has(mask & 4 ? 9011112 : 9011114));
  assert.equal(currentId(session), mask & 8 ? 9011121 : 9011122);
  assert.equal(session.finished, true);
  assert.equal(session.reason, '寿终');
  assert.equal(session.year, 330, JSON.stringify(session.history.slice(-28).map(({ id, year }) => [id, year])));
}

const careerOffers = new Set([1100103, 1100104, 1100105, 1100106, 1100107]);
for (const [marker, seed, attrs, trial, finale] of [
  [9901, 4, { mag: 12, wit: 8, charm: 5 }, 9020106, 9020107],
  [9902, 3, { wit: 12, mag: 10, charm: 10 }, 9020208, 9020209],
  [9903, 2, { str: 12, mag: 12 }, 9020306, 9020307],
  [9904, 2, { str: 12, mag: 12 }, 9020408, 9020409],
  [9905, 2, { str: 12, mag: 12 }, 9020508, 9020509],
]) {
  const life = new Session(world, {}, seed);
  Object.assign(life.attrs, attrs);
  assert.ok(life.start(rootId));
  for (let steps = 0; !life.finished && steps < 1000; steps++) {
    if (!life.current.hasChoice) {
      life.proceed();
      continue;
    }
    const id = currentId(life);
    let chooseYes = true;
    if (careerOffers.has(id)) chooseYes = marker === 9902 && id !== 1100107;
    if (id === 9020300) chooseYes = marker === 9903;
    if (id === 9020400) chooseYes = marker !== 9905;
    life.choose(chooseYes);
  }
  const visited = new Set(life.history.map(({ id }) => Number(id)));
  assert.ok([9011200, 9011210, 9011220, 9011230].some((id) => visited.has(id)));
  for (const id of [trial, finale, 1050040, 9011112, 9011121]) {
    assert.ok(visited.has(id), `discipline ${marker} missed scene ${id}`);
  }
  assert.ok(life.hasTalent(marker));
  assert.equal(life.year, 330);
  assert.equal(life.finished, true);
}

function checkpoint(id, year, profession, markers = []) {
  const run = structuredClone(priorRun);
  Object.assign(run.save, { eventId: id, year, profession });
  run.extras.talentIds = markers;
  return resume(run);
}

for (const [profession, entry, marker, age30, trial, finale, firstChoice] of [
  [1, 9020100, 9901, 9020101, 9020106, 9020107, true],
  [0, 9020200, 9902, 9020203, 9020208, 9020209, true],
  [2, 9020400, 9904, 9020403, 9020408, 9020409, true],
  [2, 9020400, 9905, 9020503, 9020508, 9020509, false],
]) {
  const session = checkpoint(profession === 0 ? 1100107 : 1100141, 16, profession);
  if (profession === 0) assert.ok(session.choose(false));
  assert.ok(session.proceed());
  assert.equal(currentId(session), entry);
  if (session.current.hasChoice) assert.ok(session.choose(firstChoice));
  assert.ok(session.hasTalent(marker));

  const voyage = checkpoint(1050011, 31, session.profession, [marker]);
  assert.ok(voyage.proceed());
  assert.equal(currentId(voyage), age30);
  assert.ok(voyage.choose(false));
  assert.ok(voyage.proceed());
  assert.ok(currentId(voyage) < 9000000);

  const transfer = checkpoint(1050018, 38, session.profession, [marker]);
  assert.ok(transfer.proceed());
  assert.ok(transfer.choose(true));
  assert.ok(transfer.proceed());
  assert.ok(transfer.proceed());
  assert.ok(!transfer.hasTalent(marker));
  assert.ok(transfer.hasTalent(9903));

  const declined = checkpoint(1050018, 38, session.profession, [marker]);
  assert.ok(declined.proceed());
  assert.ok(declined.choose(false));
  assert.ok(declined.hasTalent(marker));
  assert.ok(!declined.hasTalent(9903));

  testLateDiscipline(marker, trial, finale);
}
testLateDiscipline(9903, 9020306, 9020307);

function testLateDiscipline(marker, trial, finale) {
  const retirement = checkpoint(9020003, 110, 0, [marker, 9906]);
  assert.ok(retirement.choose(false));
  retirement.proceed();
  assert.equal(currentId(retirement), 9020009);
  assert.equal(retirement.finished, true);

  let session = checkpoint(9020003, 110, 0, [marker, 9906]);
  assert.ok(session.choose(true));
  for (let steps = 0; !session.finished && steps < 30; steps++) {
    session = resume(JSON.parse(JSON.stringify(session.toRunState('magic', rootId))));
    if (session.current.hasChoice) session.choose(false);
    else session.proceed();
  }
  const visits = new Map(session.history.map(({ id, year }) => [Number(id), year]));
  assert.equal(visits.get(trial), 110);
  assert.equal(visits.get(finale), 329);
  assert.equal(visits.get(9011114), 330);
  assert.equal(session.finished, true);
  assert.equal(session.year, 330);
}

console.log('PASS magic Bellfall: five full 330-year lives, eight childhood choices, 32 late paths and retirement');
