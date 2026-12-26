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
const disciplineOverlay = JSON.parse(fs.readFileSync(new URL('../content/events/magic-disciplines.json', import.meta.url), 'utf8'));
const bellfallOverlay = JSON.parse(fs.readFileSync(new URL('../content/events/magic-bellfall.json', import.meta.url), 'utf8'));
const disciplineEvents = new Map([...disciplineOverlay.add, ...bellfallOverlay.add].map((event) => [event.id, event]));
for (const [source, events] of [
  ['magic-disciplines add', disciplineOverlay.add],
  ['magic-bellfall add', bellfallOverlay.add],
  ['magic-bellfall patch', bellfallOverlay.patch.map((patch) => ({ id: patch.id, content: patch.set?.content || '' }))],
]) {
  for (const event of events) {
    const content = String(event.content || '');
    assert.ok(!/u[0-9a-fA-F]{4}/.test(content), `${source} event ${event.id} has malformed Unicode fragment`);
    assert.ok(!content.includes('\u66dc\u5c96'), `${source} event ${event.id} uses retired polity name`);
    assert.ok(!/\?{3,}/.test(content), `${source} event ${event.id} has question-mark placeholder text`);
  }
}
for (const [marker, stageIds] of [
  [9901, [9020105, 9020106, 9020107]],
  [9902, [9020207, 9020208, 9020209]],
  [9903, [9020305, 9020306, 9020307]],
  [9904, [9020407, 9020408, 9020409]],
  [9905, [9020507, 9020508, 9020509]],
]) {
  for (const id of stageIds) {
    const event = disciplineEvents.get(id);
    assert.ok(event, `missing discipline growth event ${id}`);
    assert.equal(event.talent_id, marker, `growth event ${id} must belong to its discipline`);
    assert.ok(['str', 'wit', 'phy', 'fam', 'mag', 'charm', 'agi', 'luck'].some((key) => Number(event[key]) > 0), `growth event ${id} must grant attribute points`);
    assert.ok(!event.content.includes('?'), `growth event ${id} must have readable story text`);
  }
}
const sideStoryEntries = [9020800, 9020810, 9020820];
for (const id of sideStoryEntries) {
  const event = disciplineEvents.get(id);
  assert.ok(event, `missing side-story entry ${id}`);
  assert.equal(event.pid, 1000001, `side-story entry ${id} must be an exact-age root-pool event`);
  assert.ok(event.years > 0 && event.weight > 0, `side-story entry ${id} must declare years/weight`);
  assert.equal(event.talent_id, 9901, `side-story entry ${id} is for the magic discipline`);
  assert.ok(event.yes && event.no, `side-story entry ${id} must offer a player choice`);
  for (const choice of [event.yes, event.no]) {
    const target = Number(choice.slice(choice.lastIndexOf('-') + 1));
    assert.ok(disciplineEvents.has(target), `side-story entry ${id} has missing choice target ${target}`);
    const outcome = disciplineEvents.get(target);
    assert.equal(outcome.pid, id, `side-story outcome ${target} must belong to entry ${id}`);
    assert.ok(['str', 'wit', 'phy', 'fam', 'mag', 'charm', 'agi', 'luck']
      .some((key) => Number(outcome[key]) > 0), `side-story outcome ${target} must grant attribute points`);
    assert.ok(outcome.jump && Number(outcome.jump) < 9000000, `side-story outcome ${target} must return to the regular pool`);
    assert.ok(!outcome.content.includes('?'), `side-story outcome ${target} must have readable story text`);
  }
}
const connectedArcs = [
  [9020900, [9020901, 9020902], 9901],
  [9020910, [9020911, 9020912], 9901],
  [9020920, [9020921, 9020922], 0],
  [9020930, [9020931, 9020932], 9902],
  [9020940, [9020941, 9020942], 9904],
  [9020950, [9020951, 9020952], 9905],
];
for (const [entryId, resultIds, marker] of connectedArcs) {
  const entry = disciplineEvents.get(entryId);
  assert.ok(entry, `missing connected story entry ${entryId}`);
  assert.equal(entry.pid, 1000001, `entry ${entryId} must be an exact-age root-pool event`);
  assert.ok(entry.years > 0 && entry.weight > 0, `entry ${entryId} must declare years/weight`);
  if (marker) assert.equal(entry.talent_id, marker, `entry ${entryId} must be bound to its discipline`);
  for (const resultId of resultIds) {
    const result = disciplineEvents.get(resultId);
    assert.ok(result, `missing story result ${resultId}`);
    assert.equal(result.pid, entryId);
    assert.ok(result.jump && Number(result.jump) < 9000000, `result ${resultId} must return to the regular event pool`);
    assert.ok(['str', 'wit', 'phy', 'fam', 'mag', 'charm', 'agi', 'luck']
      .some((key) => Number(result[key]) > 0), `result ${resultId} must grant a route-appropriate attribute`);
  }
}
const factionArcs = [
  [9020960, [9020961, 9020962]],
  [9020963, [9020964, 9020965]],
];
for (const [entryId, results] of factionArcs) {
  const entry = disciplineEvents.get(entryId);
  assert.ok(entry, `missing faction-bargaining entry ${entryId}`);
  for (const resultId of results) {
    const result = disciplineEvents.get(resultId);
    assert.ok(result, `missing faction-bargaining result ${resultId}`);
    assert.equal(result.pid, entryId);
    assert.ok(result.jump && Number(result.jump) < 9000000);
    assert.ok(['str', 'wit', 'phy', 'fam', 'mag', 'charm', 'agi', 'luck']
      .some((key) => Number(result[key]) > 0));
  }
}
const regionalArcs = [
  [9021000, [9021001, 9021002], [9021003]],
  [9021003, [9021004, 9021005], [9021006]],
  [9021010, [9021011, 9021012], [9021013]],
  [9021100, [9021101, 9021102], [9021103]],
  [9021103, [9021104, 9021105], [9021106]],
  [9021110, [9021111, 9021112], [9021113]],
];
for (const [entryId, branchIds, convergenceIds] of regionalArcs) {
  const entry = disciplineEvents.get(entryId);
  assert.ok(entry, `missing regional-story entry ${entryId}`);
  for (const branchId of branchIds) {
    const branch = disciplineEvents.get(branchId);
    assert.ok(branch, `missing regional-story branch ${branchId}`);
    assert.ok(branch.content && !branch.content.includes('?'), `regional-story branch ${branchId} must have readable text`);
    assert.ok(branch.jump || branch.yes || branch.no, `regional-story branch ${branchId} must continue`);
  }
  for (const convergenceId of convergenceIds) {
    const convergence = disciplineEvents.get(convergenceId);
    assert.ok(convergence, `missing regional-story convergence ${convergenceId}`);
    assert.ok(convergence.content && !convergence.content.includes('?'));
    assert.ok(branchIds.some((branchId) => disciplineEvents.get(branchId).jump === String(convergenceId)),
      `regional-story convergence ${convergenceId} must be a jump target from its branches`);
    assert.ok(convergence.jump || convergence.yes || convergence.no, `regional-story convergence ${convergenceId} must continue`);
  }
}
for (const [entryId, routeMarker] of [[9021010, 9910], [9021020, 9912], [9021030, 9913], [9021040, 9914], [9021110, 9911], [9021120, 9915]]) {
  const event = disciplineEvents.get(entryId);
  assert.ok(event, `missing long-term regional milestone ${entryId}`);
  assert.equal(event.pid, 1000001);
  assert.equal(event.talent_id, routeMarker);
  assert.ok(event.branchyears, `regional milestone ${entryId} must use a multi-year window`);
  const [firstYear, lastYear] = event.branchyears.split('-').map(Number);
  assert.ok(firstYear > 60 && lastYear >= 300, `regional milestone ${entryId} must span later life`);
  assert.ok(event.number > 0 && event.number <= 35, `regional milestone ${entryId} must be occasional`);
  assert.ok(!event.content.includes('?'), `regional milestone ${entryId} must have readable text`);
}
for (const id of [9021013, 9021021, 9021022, 9021031, 9021032, 9021041, 9021042, 9021113, 9021121, 9021122]) {
  const ending = disciplineEvents.get(id);
  assert.ok(ending, `missing regional-story resolution ${id}`);
  assert.equal(ending.jump, '1055000', `regional-story resolution ${id} must return to the regular event pool`);
  assert.ok(!ending.content.includes('?'), `regional-story resolution ${id} must have readable text`);
}
for (const [eventId, marker, expectedParent] of [
  [9021020, 9912, 1000001],
  [9021030, 9913, 1000001],
  [9021040, 9914, 1000001],
  [9021120, 9915, 1000001],
]) {
  const event = disciplineEvents.get(eventId);
  assert.equal(event.talent_id, marker);
  assert.equal(event.pid, expectedParent);
}
for (const [eventId, marker] of [[9021011, 9912], [9021012, 9912], [9021021, 9913], [9021022, 9913], [9021031, 9914], [9021032, 9914], [9021111, 9915], [9021112, 9915]]) {
  assert.equal(disciplineEvents.get(eventId).istalent_id, marker, `regional stage ${eventId} must unlock the next stage marker`);
}
const northStory = [9021000, 9021001, 9021002, 9021003, 9021004, 9021005, 9021006, 9021010, 9021011, 9021012, 9021013, 9021020, 9021021, 9021022, 9021030, 9021031, 9021032, 9021040, 9021041, 9021042]
  .map((id) => disciplineEvents.get(id).content).join(' ');
assert.ok(northStory.includes('\u98de\u5730'));
assert.ok(northStory.includes('\u63d0\u6c34\u6280\u672f'));
assert.ok(northStory.includes('\u91ce\u5fc3\u52c3\u52c3'));
assert.ok(northStory.includes('\u9b54\u5bfc\u94c1\u8def'));
assert.ok(northStory.includes('\u81ea\u52a8\u7ec4\u88c5'));
assert.ok(northStory.includes('\u5de5\u4f24'));
// 北陆长线发生在 50-51 岁光明顶之战、教会撤离之后：研究院设在没收的大教堂旧院，
// 教会中枢流亡，本地救济由王国接管；不再出现“本地教会分支/大教堂仍在首都”的描写。
assert.ok(northStory.includes('\u6218\u540e\u6ca1\u6536\u7684\u5927\u6559\u5802\u65e7\u9662'), 'north line must open in the post-war confiscated cathedral');
assert.ok(northStory.includes('\u6d41\u4ea1\u7684\u6559\u4f1a\u4e2d\u67a2'), 'north line must treat the church leadership as exiled after the war');
assert.ok(!northStory.includes('\u672c\u5730\u6559\u4f1a\u5206\u652f\u64a4\u56de\u9a7b\u9662\u7267\u5e08'), 'north line must not keep a local church branch in the capital after the war');
for (const retired of ['\u5265\u7a83', '\u50c0\u673a']) {
  assert.ok(!northStory.includes(retired), `north line must not contain typo ${retired}`);
}
for (const [id, banned] of [[1240021, '\u9b54\u738b'], [1240029, '\u9b54\u738b'], [1001000, '\u9b54\u738b'], [1240023, '\u9b54\u738b\u5927\u519b']]) {
  const content = String(world.get(id).content || '');
  assert.ok(content.length > 0 && !content.includes(banned), `north base event ${id} must not attribute Nicholas's capture or the monster army to the sealed Demon King`);
}
const southStory = [9021100, 9021101, 9021102, 9021103, 9021104, 9021105, 9021106, 9021110, 9021111, 9021112, 9021113, 9021120, 9021121, 9021122]
  .map((id) => disciplineEvents.get(id).content).join(' ');
assert.ok(southStory.includes('\u5730\u4e0b\u7684\u8001\u9f20'));
assert.ok(southStory.includes('\u9b54\u738b\u4ecd\u88ab\u5c01\u5370'));
assert.ok(southStory.includes('\u5404\u81ea\u638c\u5175'));
assert.ok(southStory.includes('\u7cae\u8fd0\u8868'));
assert.ok(southStory.includes('\u5357\u9646\u6574\u4f53'));

// 五大陆 / 各国长线（2026-12-26）：每条线一个年龄锚点入口 + 三段里程碑，全部由锚点跳转可达
const fiveContinentLines = [
  { name: '中央大陆·帝国线', E: 9021200, anchor: 1050033, M: 9920, jump: '9011060,9021000,9021200', words: ['双签换防', '罗缇', '枢机处', '飞地'] },
  { name: '东大陆·维多利亚王国线', E: 9021300, anchor: 1050035, M: 9924, jump: '9011061,9021100,9021300', words: ['湘月之森', '莉莉卡', '商盟', '封印'] },
  { name: '东大陆·雁潮王国线', E: 9021400, anchor: 1050036, M: 9928, jump: '9021400', words: ['内海海峡', '孟回潮', '陶穗', '港务厅'] },
  { name: '西大陆·精灵王庭线', E: 9021500, anchor: 1050037, M: 9932, jump: '9011062,9021500,9021600', words: ['世界之树', '寒铁桩', '精灵女王', '长老会'] },
  { name: '西大陆·诸族线', E: 9021600, anchor: 1050037, M: 9936, jump: '9011062,9021500,9021600', words: ['狐族', '矮人', '布拉德', '傀儡'] },
  { name: '南大陆·城邦与牛马镇线', E: 9021700, anchor: 1050034, M: 9940, jump: '9021700', words: ['牛马镇', '城邦', '罗本岛', '援兵'] },
  { name: '中央大陆·圣城欧若拉线（教会）', E: 9021800, anchor: 1050039, M: 9944, jump: '9011063,9021800', words: ['圣城欧若拉', '赫铎', '云梯', '救济'] },
];
const readable = (event, label) => {
  assert.ok(event, `missing ${label}`);
  assert.ok(event.content && !String(event.content).includes('?'), `${label} must have readable text`);
};
for (const { name, E, anchor, M, jump, words } of fiveContinentLines) {
  const anchorEvent = world.get(anchor);
  assert.ok(anchorEvent, `${name}: missing age anchor ${anchor}`);
  assert.equal(anchorEvent.jump, jump, `${name}: anchor ${anchor} jump must reach its entry`);
  const entry = disciplineEvents.get(E);
  readable(entry, `${name} entry ${E}`);
  assert.equal(entry.pid, anchor);
  assert.ok(entry.weight >= 1);
  assert.equal(entry.yes, `${entry.yes.slice(0, entry.yes.lastIndexOf('-'))}-${E + 1}`);
  assert.equal(entry.no, `${entry.no.slice(0, entry.no.lastIndexOf('-'))}-${E + 2}`);
  for (const [branchId, target] of [[E + 1, E + 3], [E + 2, E + 3]]) {
    const branch = disciplineEvents.get(branchId);
    readable(branch, `${name} branch ${branchId}`);
    assert.equal(branch.pid, E);
    assert.equal(branch.jump, String(target));
    assert.equal(branch.istalent_id, M, `${name} branch ${branchId} must unlock route marker ${M}`);
  }
  const conv = disciplineEvents.get(E + 3);
  readable(conv, `${name} convergence ${E + 3}`);
  assert.equal(conv.yes, `${conv.yes.slice(0, conv.yes.lastIndexOf('-'))}-${E + 4}`);
  assert.equal(conv.no, `${conv.no.slice(0, conv.no.lastIndexOf('-'))}-${E + 5}`);
  for (const id of [E + 4, E + 5]) {
    readable(disciplineEvents.get(id), `${name} follow-up ${id}`);
    assert.equal(disciplineEvents.get(id).jump, String(E + 6));
  }
  readable(disciplineEvents.get(E + 6), `${name} ending ${E + 6}`);
  assert.equal(disciplineEvents.get(E + 6).jump, '1055000');
  const stageIds = [];
  for (const k of [10, 20, 30]) {
    const milestone = disciplineEvents.get(E + k);
    readable(milestone, `${name} milestone ${E + k}`);
    assert.equal(milestone.pid, 1000001);
    assert.equal(milestone.talent_id, M + (k / 10 - 1), `${name} milestone ${E + k} must require the previous marker`);
    const [firstYear, lastYear] = milestone.branchyears.split('-').map(Number);
    assert.ok(firstYear > 60 && lastYear >= 300, `${name} milestone ${E + k} must span later life`);
    assert.ok(milestone.number > 0 && milestone.number <= 35, `${name} milestone ${E + k} must be occasional`);
    assert.ok(milestone.yes.endsWith(`-${E + k + 1}`) && milestone.no.endsWith(`-${E + k + 2}`));
    for (const [branchId, target] of [[E + k + 1, k === 10 ? E + 13 : '1055000'], [E + k + 2, k === 10 ? E + 13 : '1055000']]) {
      const branch = disciplineEvents.get(branchId);
      readable(branch, `${name} stage branch ${branchId}`);
      assert.equal(branch.pid, E + k);
      assert.equal(branch.jump, String(target));
      assert.equal(branch.istalent_id, M + k / 10, `${name} stage branch ${branchId} must unlock the next marker`);
      stageIds.push(branchId);
    }
    stageIds.push(E + k);
  }
  const stageEnd = disciplineEvents.get(E + 13);
  readable(stageEnd, `${name} stage ending ${E + 13}`);
  assert.equal(stageEnd.pid, E + 11);
  assert.equal(stageEnd.jump, '1055000');
  stageIds.push(E + 13);
  const text = [E, E + 1, E + 2, E + 3, E + 4, E + 5, E + 6, E + 13, ...stageIds, E + 20, E + 21, E + 22, E + 30, E + 31, E + 32]
    .map((id) => disciplineEvents.get(id).content).join(' ');
  for (const word of words) assert.ok(text.includes(word), `${name} must mention ${word}`);
  for (const banned of ['天空之城', '天使族', '中心大陆', '曜岬', '魔王派']) {
    assert.ok(!text.includes(banned), `${name} must not contain legacy canon term ${banned}`);
  }
}
// 旧北陆 / 南陆长线入口也必须真正挂在年龄锚点上，而不是孤立记录
assert.ok(world.get(1050033).jump.split(',').includes('9021000'), 'north long line entry must be reachable from age 52 anchor');
assert.ok(world.get(1050035).jump.split(',').includes('9021100'), 'south long line entry must be reachable from age 54 anchor');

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
    // 罗本岛地牢：避开“跟着白洛竹下第四层→被推下深渊”的早亡支线，
    // 让全流程模拟稳定走到长寿线，而不是依赖旧 RNG 恰好躲开。
    if (id === 1000903) chooseYes = false;
    if (id === 1000907) chooseYes = true;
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
  const retirement = checkpoint(9020003, 110, 0, [marker, 9906, 9950]);
  assert.ok(retirement.choose(false));
  retirement.proceed();
  assert.equal(currentId(retirement), 9020009);
  assert.equal(retirement.finished, true);

  let session = checkpoint(9020003, 110, 0, [marker, 9906, 9950]);
  assert.ok(session.choose(true));
  for (let steps = 0; !session.finished && steps < 80; steps++) {
    session = resume(JSON.parse(JSON.stringify(session.toRunState('magic', rootId))));
    if (session.current.hasChoice) session.choose(false);
    else session.proceed();
  }
  const visits = new Map(session.history.map(({ id, year }) => [Number(id), year]));
  assert.equal(visits.get(trial), 110);
  assert.equal(visits.get(finale), 329);
  assert.equal(visits.get(9011114), 330);
  for (const id of [9022005, 9022006]) assert.ok(visits.has(id), `discipline breakthrough path missed ${id}`);
  for (const marker of [9950, 9951, 9952, 9953, 9954]) assert.ok(session.hasTalent(marker), `discipline breakthrough path missed marker ${marker}`);
  assert.equal(session.finished, true);
  assert.equal(session.year, 330);
}

// Base-game text cleanup: central continent arrival/exit events now follow the
// current canon (帝国 + 教会, 欧若拉 is the holy city name; angels are church-made war engines),
// and formerly blank playable events have readable text.
const canonCentralIds = [1260001, 1260002, 1260003, 1260004, 1050221, 1050222, 1050223];
for (const id of canonCentralIds) {
  const event = world.get(id);
  assert.ok(event, `missing central continent event ${id}`);
  const content = String(event.content || '');
  assert.ok(content.length > 0, `central continent event ${id} must keep readable text`);
  for (const retired of ['中心大陆', '天空之城', '天使族', '欧若拉教会', '虔诚信徒']) {
    assert.ok(!content.includes(retired), `central continent event ${id} still uses retired canon term ${retired}`);
  }
}
for (const id of [1260001, 1050221]) {
  const content = world.get(id).content;
  assert.ok(content.includes('中央大陆') && content.includes('帝国') && content.includes('教会'),
    `central continent arrival ${id} must name 中央大陆, 帝国 and 教会`);
  assert.ok(!content.includes('欧若拉教会'), `central continent arrival ${id} must not call the church 欧若拉教会`);
  assert.ok(content.includes('战争兵器') && content.includes('接受改造') && content.includes('自身意志') && content.includes('母世界'),
    `central continent arrival ${id} must define angels as converted church members who lose their will, using technology from the mother world`);
}
assert.ok(!world.get(1050214).content.includes('维多利亚帝国'), 'east continent arrival must use 维多利亚王国');
assert.ok(!world.get(1050214).content.includes('维多利亚王廷'), 'east continent arrival must not use 维多利亚王廷');
assert.ok(world.get(1050214).content.includes('维多利亚王国'));
for (const event of world.events.values()) {
  for (const retired of ['中心大陆', '天空之城', '天使族', '欧若拉教会', '维多利亚王廷', '立过誓', '教会成员转化']) {
    assert.ok(!String(event.content || '').includes(retired), `event ${event.id} still uses retired canon term ${retired}`);
  }
}
const angelLine = String(world.get(9021802).content || '');
assert.ok(angelLine.includes('战争兵器') && angelLine.includes('接受改造') && angelLine.includes('自身意志') && angelLine.includes('母世界'),
  'church line 9021802 must define angels as converted church members who lose their will, using technology from the mother world');
for (const [id, jump] of [[1250033, '1070001'], [1260033, '1070001'], [1301599, '']]) {
  const event = world.get(id);
  assert.ok(String(event.content || '').trim().length > 0, `blank event ${id} must have readable text`);
  assert.equal(event.jump, jump, `event ${id} must keep its original jump`);
}
for (const id of [1060545, 1060546, 1060547, 1060548]) {
  assert.equal(world.get(id).weight, 0, `blank legacy event ${id} must be disabled with weight 0`);
}

// Audit fixes: 13 side arcs are reachable exact-age root-pool events.
for (const [id, year] of [[9020800, 30], [9020940, 30], [9020920, 52], [9020930, 54], [9020963, 54], [9020970, 54], [9020810, 57], [9020820, 57], [9020900, 57], [9020910, 57], [9020950, 57], [9020960, 57], [9020973, 57]]) {
  const e = disciplineEvents.get(id);
  assert.equal(e.pid, 1000001, `side arc ${id} must be reachable from the root pool`);
  assert.equal(e.years, year, `side arc ${id} must fire at age ${year}`);
  assert.ok(e.weight > 0, `side arc ${id} must have positive weight`);
}
// Audit fixes: milestone wording no longer claims "third day" decades later.
assert.ok(!world.get(9021010).content.includes('第三天'), '9021010 must not say 第三天');
assert.ok(!world.get(9021110).content.includes('停征后三天'), '9021110 must not say 停征后三天');
// Audit fixes: 9021631/9021632 match their choices.
assert.ok(world.get(9021631).content.includes('两族合办工坊'), '9021631 must describe the joint workshop outcome');
assert.ok(world.get(9021632).content.includes('旧商道') && !world.get(9021632).content.includes('合办工坊'), '9021632 must describe the old trade road outcome');
// Audit fixes: old canon wording in reachable base events.
assert.ok(!world.get(1220001).content.includes('魔王军'), '1220001 must not mention 魔王军');
assert.ok(!world.get(1220022).content.includes('和魔王单挑'), '1220022 must not mention 和魔王单挑');
assert.ok(!world.get(1230010).content.includes('维多利亚帝国') && !world.get(1230011).content.includes('维多利亚帝国'));
assert.ok(world.get(1303711).content.includes('五块大陆'), '1303711 must say 五块大陆');
assert.ok(!world.get(1050202).content.includes('魔王'), '1050202 must not attribute the west war to 魔王');
assert.ok(!world.get(1210187).content.includes('魔化') && !world.get(1210190).content.includes('魔化'), 'west failure branches must not leave the queen corrupted');
assert.ok(world.get(1303814).content.includes('女王') && !world.get(1303814).content.includes('国王'), '1303814 must use 女王');
assert.ok(!world.get(1260015).content.includes('战斗傀儡'), '1260015 must not use old angel-puppet wording');
assert.ok(!world.get(1000711).content.includes('魔王大军'), '1000711 must not use 魔王大军');
// Phase 1A: 突破极限 lifespan chain (markers 9950-9954, generic + discipline paths).
for (const [id, year, req, grant] of [
  [9022000, 70, 9906, 0], [9022001, null, 0, 9950], [9022010, 39, 9950, 0], [9022011, null, 0, 9951],
  [9022020, 70, 9951, 0], [9022021, null, 0, 9952], [9022030, 70, 9952, 0], [9022031, null, 0, 9953],
  [9022040, 79, 9953, 0], [9022041, null, 0, 9954],
]) {
  const e = disciplineEvents.get(id);
  assert.ok(e, `missing breakthrough event ${id}`);
  if (year !== null) assert.equal(e.years, year, `breakthrough ${id} must use years ${year}`);
  if (req) assert.equal(e.talent_id, req, `breakthrough ${id} must require ${req}`);
  if (grant) assert.equal(e.istalent_id, grant, `breakthrough ${id} must grant ${grant}`);
  assert.ok(String(e.content || '').length > 10 && !String(e.content).includes('?'), `breakthrough ${id} must have readable text`);
}
assert.equal(disciplineEvents.get(9020010).istalent_id, 9954, '9020010 must record the final breakthrough marker');
let generic = checkpoint(9020001, 70, 0, [9906]);
for (let steps = 0; !generic.finished && steps < 80; steps++) {
  if (generic.current.hasChoice) generic.choose(true);
  else generic.proceed();
}
const genericVisits = new Set(generic.history.map(({ id }) => Number(id)));
for (const id of [9022000, 9022001, 9022010, 9022011, 9022020, 9022021, 9022030, 9022031, 9022040, 9022041, 9020010, 9011090, 9011112, 9011121]) {
  assert.ok(genericVisits.has(id), `generic breakthrough path missed ${id}`);
}
for (const marker of [9950, 9951, 9952, 9953, 9954]) assert.ok(generic.hasTalent(marker), `generic breakthrough path missed marker ${marker}`);
assert.equal(generic.year, 330, 'generic breakthrough path must end at 330');
assert.equal(generic.finished, true);
assert.equal(generic.reason, '寿终');
let retiree = checkpoint(9022000, 70, 0, [9906]);
assert.ok(retiree.choose(false));
retiree.proceed();
assert.equal(currentId(retiree), 9020009, 'refusing the breakthrough trial must hand over and end');
assert.equal(retiree.finished, true);

// Phase 3 slice: P2 bridge events (尼古拉斯 罗生门 / 命运之石).
assert.equal(world.get(9011091).jump, '9023100', '9011091 must route through the Nicholas bridge');
assert.equal(disciplineEvents.get(9023100).yes, '核对押解与入岛记录-9023101');
assert.equal(disciplineEvents.get(9023100).no, '把两说并排封存-9023102');
for (const id of [9023101, 9023102]) {
  const e = disciplineEvents.get(id);
  assert.equal(e.istalent_id, 9962, `bridge ${id} must grant 9962`);
  assert.equal(e.jump, '9011100', `bridge ${id} must return to 9011100`);
}
assert.equal(world.get(9020010).jump, '9023200', '9020010 must route through the fate-stone bridge');
assert.equal(disciplineEvents.get(9023200).yes, '把它带在身上，投入最后一次撤离-9023201');
assert.equal(disciplineEvents.get(9023200).no, '封存碎石，交给教会与各地学馆共管-9023202');
assert.equal(disciplineEvents.get(9023201).istalent_id, 9963);
assert.equal(disciplineEvents.get(9023202).istalent_id, 9964);
for (const id of [9023201, 9023202]) assert.equal(disciplineEvents.get(id).jump, '9011090', `bridge ${id} must return to 9011090`);

// Phase 3 slice 2: 白洛竹/寒冬骑士 bridge (1210197 grants 9960, 1210205 -> 9023010 -> 1210206).
assert.equal(bellfallOverlay.patch.find((p) => p.id === 1210197).set.istalent_id, 9960, '1210197 must grant 9960 when the queen kills 寒冬骑士');
assert.equal(world.get(1210198).jump, '1210205', '1210198 must keep its jump');
assert.ok(String(world.get(1210205).content || '').length > 0, '1210205 must keep readable text');
assert.equal(world.get(1210205).jump, '9023010', '1210205 must continue to the Bai bridge');
const baiBridge = [
  [9023010, 1210205, 248, '9023011,9023012'],
  [9023011, 9023010, 205, '1210206'],
  [9023012, 9023010, 9960, '1210206'],
];
for (const [id, pid, req, jump] of baiBridge) {
  const e = disciplineEvents.get(id);
  assert.ok(e, `missing Bai bridge event ${id}`);
  assert.equal(e.pid, pid, `Bai bridge ${id} must belong to ${pid}`);
  assert.equal(e.talent_id, req, `Bai bridge ${id} must require ${req}`);
  assert.equal(e.jump, jump, `Bai bridge ${id} must jump to ${jump}`);
  assert.ok(String(e.content || '').length > 10 && !String(e.content).includes('?'), `Bai bridge ${id} must have readable text`);
}
for (const id of [9023011, 9023012]) assert.equal(disciplineEvents.get(id).istalent_id, 9961, `Bai bridge ${id} must grant 9961`);
assert.equal(world.get(1210206).deltalent, 229, '1210206 must still clear 229');

// Phase 3 slice 3: 贺迭档案 bridge (9011111/9011113 grant 9966/9967, 9011112/9011114 route through 9031000/9031010).
const hediePatches = new Map(bellfallOverlay.patch.map((p) => [p.id, p.set || {}]));
assert.equal(hediePatches.get(9011111).istalent_id, 9966, '9011111 must grant 9966 for missing pages');
assert.equal(hediePatches.get(9011113).istalent_id, 9967, '9011113 must grant 9967 for preserved archive');
assert.equal(hediePatches.get(9011112).jump, '9031000', '9011112 must route through 9031000');
assert.equal(hediePatches.get(9011114).jump, '9031010', '9011114 must route through 9031010');
for (const [id, pid, req, jump] of [[9031000, 9011112, 9966, '9011120'], [9031010, 9011114, 9967, '9011120']]) {
  const e = disciplineEvents.get(id);
  assert.ok(e, `missing Hedie bridge event ${id}`);
  assert.equal(e.pid, pid, `${id} must belong to ${pid}`);
  assert.equal(e.weight, 1, `${id} must have weight 1`);
  assert.equal(e.talent_id, req, `${id} must require ${req}`);
  assert.equal(e.jump, jump, `${id} must jump to ${jump}`);
  assert.ok(String(e.content || '').length > 10 && !String(e.content).includes('?'), `${id} must have readable text`);
}

// Phase 3 slice 4: 罗缇链环 bridge.
assert.equal(world.get(9021813).jump, '9023300', '9021813 must continue to the Luoti bridge');
assert.equal(disciplineEvents.get(9023300).pid, 9021813);
assert.equal(disciplineEvents.get(9023300).talent_id, 9945);
assert.equal(disciplineEvents.get(9023300).yes, '追查合金与链环两案账目-9023301');
assert.equal(disciplineEvents.get(9023300).no, '只把两案封存备查-9023302');
for (const id of [9023301, 9023302]) {
  const e = disciplineEvents.get(id);
  assert.equal(e.pid, 9023300);
  assert.equal(e.istalent_id, 9965);
  assert.equal(e.jump, '1055000');
  assert.ok(String(e.content || '').length > 10 && !String(e.content).includes('?'));
}

// Phase 3 slice 5: seven terminal-marker epilogues between 9011090 and 9011091.
assert.equal(disciplineEvents.get(9011090).jump, '9031020', '9011090 must enter the terminal epilogue chain');
const terminalMarkers = [9923, 9927, 9931, 9935, 9939, 9943, 9947];
for (let k = 0; k < terminalMarkers.length; k++) {
  const hub = 9031020 + k * 3;
  const echo = hub + 1;
  const fallback = hub + 2;
  const next = k === terminalMarkers.length - 1 ? 9011091 : hub + 3;
  const h = disciplineEvents.get(hub);
  const e = disciplineEvents.get(echo);
  const f = disciplineEvents.get(fallback);
  assert.ok(h && e && f, `missing terminal epilogue block ${hub}-${fallback}`);
  assert.equal(h.ismain, 2, `terminal hub ${hub} must auto-continue`);
  assert.equal(h.jump, `${echo},${fallback}`, `terminal hub ${hub} must offer echo/fallback`);
  assert.equal(e.talent_id, terminalMarkers[k], `terminal echo ${echo} must require marker ${terminalMarkers[k]}`);
  assert.equal(e.weight, 999999, `terminal echo ${echo} must outrank fallback`);
  assert.equal(e.jump, String(next), `terminal echo ${echo} must continue to ${next}`);
  assert.ok(String(e.content || '').length > 10, `terminal echo ${echo} must have readable text`);
  assert.equal(f.talent_id, undefined, `terminal fallback ${fallback} must be ungated`);
  assert.equal(f.weight, 1, `terminal fallback ${fallback} must have weight 1`);
  assert.equal(f.jump, String(next), `terminal fallback ${fallback} must continue to ${next}`);
  assert.ok(String(f.content || '').length > 10, `terminal fallback ${fallback} must have readable text`);
}

console.log('PASS magic Bellfall: five discipline paths, three wizard side stories, six world arcs, eight childhood choices, 32 late paths, retirement, base canon cleanup, seven five-continent/country long lines, breakthrough lifespan trials, P2 bridges, Bai Luozhu/winter knight bridge, Hedie archive bridge, Luoti chain bridge, and terminal epilogues');
