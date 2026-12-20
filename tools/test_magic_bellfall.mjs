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
for (const [roll, id] of [[0, 9011001], [99, 9011001], [100, 9011002], [199, 9011002],
  [200, 9011003], [299, 9011003], [300, 9011004], [399, 9011004]]) {
  const session = new Session(world, {}, 22);
  assert.ok(session.start(rootId));
  assert.ok(session.proceed());
  assert.equal(currentId(session), 1000002);
  session.rng = () => roll / 400;
  assert.ok(session.proceed());
  assert.equal(currentId(session), id);
  assert.equal(session.year, 2);
}

// Existing 59-year palace checkpoints can continue into the new story. Check
// every combination of investigation, preparations, rescue and denouement.
const base = new Session(world, {}, 22);
base.start(rootId);
const priorRun = JSON.parse(JSON.stringify(base.toRunState('magic', rootId)));
priorRun.save.eventId = 1050040;
priorRun.save.year = 59;

for (let mask = 0; mask < 16; mask++) {
  let session = resume(priorRun);
  const choices = new Map([
    [1050041, Boolean(mask & 1)], [9011100, Boolean(mask & 2)],
    [9011110, Boolean(mask & 4)], [9011120, Boolean(mask & 8)],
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
  assert.ok(visited.has(mask & 2 ? 9011101 : 9011102));
  assert.ok(visited.has(mask & 4 ? 9011112 : 9011114));
  assert.equal(currentId(session), mask & 8 ? 9011121 : 9011122);
  assert.equal(session.finished, true);
  assert.equal(session.reason, '寿终');
}

const fullLife = new Session(world, {}, 1);
Object.assign(fullLife.attrs, { str: 12, mag: 12 });
assert.ok(fullLife.start(rootId));
const careerOffers = new Set([1100103, 1100104, 1100105, 1100106, 1100107]);
for (let steps = 0; !fullLife.finished && steps < 1000; steps++) {
  if (fullLife.current.hasChoice) fullLife.choose(!careerOffers.has(currentId(fullLife)));
  else fullLife.proceed();
}
const fullLifeIds = new Set(fullLife.history.map(({ id }) => Number(id)));
for (const id of [9011010, 9011020, 9011030, 9011040, 9011060, 1050040, 9011112, 9011121]) {
  assert.ok(fullLifeIds.has(id), 'new life missed scene: ' + id);
}
assert.equal(fullLife.year, 66);
assert.equal(fullLife.finished, true);
console.log('PASS magic Bellfall: four birthplaces, 16 paths with checkpoint restores and one full new life');
