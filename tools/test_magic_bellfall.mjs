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
  ['magic-disciplines patch', disciplineOverlay.patch.map((patch) => ({ id: patch.id, content: patch.set?.content || '' }))],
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
// Round-5 P2-2/P2-6: typo and numeric-descriptor scan over every overlay-covered event (adds + patches).
{
  const overlayCovered = new Set();
  for (const source of [disciplineOverlay, bellfallOverlay]) {
    for (const rec of [...source.add, ...source.patch]) overlayCovered.add(Number(rec.id));
  }
  const bannedTypos = ['砫手', '清剔', '强硕', '智力地下', '你被的心智被', '剥窃', '僀机', '剑上遍凝聚', '怕魔化的你用摧毁了', '范尔克的派来传话的', '炸的灰头土脸'];
  const ATTR_TEXT = { 力量: 'str', 体质: 'mag', 智慧: 'wit', 智力: 'wit', 家境: 'fam', 等级: 'phy', 敏捷: 'agi', 声望: 'charm', 修为: 'phy' };
  const attrToken = /^(力量|体质|智慧|智力|家境|等级|敏捷|声望|修为)([+-]\d+)$/;
  for (const id of overlayCovered) {
    const event = world.get(id);
    assert.ok(event, `overlay-covered event ${id} must exist in merged world`);
    const text = `${event.content || ''} ${event.yes || ''} ${event.no || ''}`;
    for (const typo of bannedTypos) assert.ok(!text.includes(typo), `overlay-covered event ${id} still contains typo ${typo}`);
    for (const match of String(event.content || '').matchAll(/[（【]([^（）【】]{1,80})[）】]/g)) {
      const parts = match[1].split(/[，,、\s]+/).filter(Boolean);
      if (!parts.length || !parts.every((part) => attrToken.test(part))) continue;
      const expected = {};
      for (const part of parts) {
        const m = part.match(attrToken);
        const key = ATTR_TEXT[m[1]];
        expected[key] = (expected[key] || 0) + Number(m[2]);
      }
      for (const [key, want] of Object.entries(expected)) {
        assert.equal(event.deltaByKey(key), want, `overlay-covered event ${id} text ${match[0]} disagrees with ${key} delta ${event.deltaByKey(key)}`);
      }
    }
  }
  // Round-6 P2-3/P2-6: typos in base reachable events must be caught too, not only overlay-covered ones.
  for (const event of world.events.values()) {
    const text = `${event.content || ''} ${event.yes || ''} ${event.no || ''}`;
    for (const typo of bannedTypos) assert.ok(!text.includes(typo), `event ${event.id} still contains typo ${typo}`);
  }
  assert.ok(!world.get(9020820).content.includes('砫手') && world.get(9020820).content.includes('压手'), '9020820 typo must be fixed');
  assert.ok(!world.get(9021105).content.includes('清剔') && world.get(9021105).content.includes('清剿'), '9021105 typo must be fixed');
  assert.ok(!world.get(1220135).content.includes('强硕') && (world.get(1220135).content.includes('强壮') || world.get(1220135).content.includes('健硕')), '1220135 typo must be fixed');
  assert.ok(world.get(1220170).content.includes('范尔克派来传话的') && !world.get(1220170).content.includes('范尔克的派来传话的'), '1220170 typo must be fixed');
  assert.ok(world.get(1260367).content.includes('炸得灰头土脸') && !world.get(1260367).content.includes('炸的灰头土脸'), '1260367 typo must be fixed');
  assert.ok(world.get(1202218).content.includes('（智力-5，等级+1）') && world.get(1202218).deltaByKey('wit') === -5 && world.get(1202218).deltaByKey('phy') === 1,
    '1202218 智力-5 / 等级+1 text must match wit -5 / phy +1 delta');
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
  assert.equal(event.pid, 1000001, `side-story entry ${id} must be an exact-age or branch-window root-pool event`);
  assert.ok((event.years > 0 || (event.branchyears && Number(event.number) > 0)) && event.weight > 0,
    `side-story entry ${id} must declare years or branchyears+number plus positive weight`);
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
  assert.equal(entry.pid, 1000001, `entry ${entryId} must be a root-pool event`);
  assert.ok((entry.years > 0 || (entry.branchyears && Number(entry.number) > 0)) && entry.weight > 0,
    `entry ${entryId} must declare years or branchyears+number plus weight`);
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
  { name: '中央大陆·帝国线', E: 9021200, anchor: 1050033, M: 9920, jump: '9011060,9022060', words: ['双签换防', '罗缇', '枢机处', '飞地'] },
  { name: '东大陆·维多利亚王国线', E: 9021300, anchor: 1050035, M: 9924, jump: '9011061,9022062', words: ['湘月之森', '莉莉卡', '商盟', '封印'] },
  { name: '东大陆·雁潮王国线', E: 9021400, anchor: 1050036, M: 9928, jump: '9022063', words: ['内海海峡', '孟回潮', '陶穗', '港务厅'] },
  { name: '西大陆·精灵王庭线', E: 9021500, anchor: 1050037, M: 9932, jump: '9011062,9022064', words: ['世界之树', '寒铁桩', '精灵女王', '长老会'] },
  { name: '西大陆·诸族线', E: 9021600, anchor: 1050037, M: 9936, jump: '9011062,9022064', words: ['狐族', '矮人', '布拉德', '傀儡'] },
  { name: '南大陆·城邦与牛马镇线', E: 9021700, anchor: 1050034, M: 9940, jump: '9022061', words: ['牛马镇', '城邦', '罗本岛', '援兵'] },
  { name: '中央大陆·圣城欧若拉线（教会）', E: 9021800, anchor: 1050039, M: 9944, jump: '9011063,9022065', words: ['圣城欧若拉', '赫铎', '云梯', '救济'] },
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
  assert.equal(entry.pid, 1000001, `${name} entry ${E} must be an independently sampled root-pool event`);
  assert.ok(entry.weight >= 1);
  assert.equal(entry.branchyears, '66-329', `${name} entry ${E} must open in the long-life window alongside the milestones`);
  assert.ok(entry.number > 0 && entry.number <= 40, `${name} entry ${E} must stay occasional`);
  assert.equal(entry.ismain, 1, `${name} entry ${E} must be one-shot`);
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
// 旧北陆 / 南陆长线入口也必须真正挂在年龄锚点与独立根池上，而不是孤立记录
for (const [anchorId, wrapperId, entryIds] of [
  [1050033, 9022060, ['9021000', '9021200']],
  [1050034, 9022061, ['9021700']],
  [1050035, 9022062, ['9021100', '9021300']],
  [1050036, 9022063, ['9021400']],
  [1050037, 9022064, ['9021500', '9021600']],
  [1050039, 9022065, ['9021800']],
]) {
  const anchor = world.get(anchorId);
  assert.ok(anchor.jump.split(',').includes(String(wrapperId)), `anchor ${anchorId} must route through ${wrapperId}`);
  const wrapper = disciplineEvents.get(wrapperId);
  assert.ok(wrapper, `missing anchor-entry wrapper ${wrapperId}`);
  assert.equal(wrapper.pid, anchorId);
  assert.equal(wrapper.years, -1, `wrapper ${wrapperId} must cancel the anchor year before the root-pool entry`);
  assert.equal(wrapper.ismain, 2);
  assert.equal(wrapper.jump, entryIds.join(','), `wrapper ${wrapperId} must reach ${entryIds.join(',')}`);
}
assert.ok(world.get(1050033).jump.split(',').includes('9022060'), 'north long line entry must be reachable from age 52 anchor');
assert.ok(world.get(1050035).jump.split(',').includes('9022062'), 'south long line entry must be reachable from age 54 anchor');

const currentId = (session) => Number(session.current.id);
const baseRandomRoots = String(world.get(1055000).jump).split(',').filter(Boolean);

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
// A late-game character that meets the rebalanced breakthrough thresholds;
// individual tests override attrs downward to exercise pay-cost fallbacks.
Object.assign(priorRun.save, { str: 25, wit: 60, physique: 35, fam: 10, phy: 200, lick: 0, agi: 15, charm: 20 });

for (let mask = 0; mask < 32; mask++) {
  const lateRun = structuredClone(priorRun);
  lateRun.extras.consumed = baseRandomRoots.slice();
  let session = resume(lateRun);
  const choices = new Map([
    [1050041, Boolean(mask & 1)], [9011100, Boolean(mask & 2)],
    [9011110, Boolean(mask & 4)], [9011120, Boolean(mask & 8)],
    [mask & 1 ? 9011073 : 9011076, Boolean(mask & 16)],
  ]);
  const visited = new Set();
  const repeatable = new Set([9020004, 9020005, 9022050, 9022051]);
  for (let steps = 0; !session.finished && steps < 1500; steps++) {
    const id = currentId(session);
    if (!repeatable.has(id)) assert.ok(!visited.has(id), 'duplicate scene: ' + id);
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
  [9901, 7, { mag: 12, wit: 70, charm: 5 }, 9020106, 9020107],
  [9902, 3, { wit: 70, mag: 10, charm: 10 }, 9020208, 9020209],
  [9903, 2, { str: 12, mag: 12 }, 9020306, 9020307],
  [9904, 2, { str: 25, mag: 12 }, 9020408, 9020409],
  [9905, 2, { str: 12, mag: 12, agi: 15 }, 9020508, 9020509],
]) {
  const life = new Session(world, {}, seed);
  Object.assign(life.attrs, attrs);
  assert.ok(life.start(rootId));
  for (let steps = 0; !life.finished && steps < 1500; steps++) {
    if (!life.current.hasChoice) {
      life.proceed();
      continue;
    }
    const id = currentId(life);
    let chooseYes = true;
    if (id === 1100100) chooseYes = true; // enter career assessment (round-3 choice node)
    else if (careerOffers.has(id)) {
      // 9901/9903/9904/9905 accept the warrior/mage offer they need; 9902 declines other
      // offers and accepts the newly reachable 1100107 priest offer.
      if (marker === 9901) chooseYes = id === 1100103 || id === 1100107;
      else if (marker === 9902) chooseYes = id !== 1100107;
      else chooseYes = id !== 1100103;
    }
    if (id === 9020300) chooseYes = marker === 9903;
    if (id === 9020400) chooseYes = marker !== 9905;
    // 罗本岛池 1220004 降权后，底本魅魔牢房 1220100 的默认“救她”会致死；测试路线选择避开。
    if (id === 1220100) chooseYes = false;
    if (id === 1220101) chooseYes = true;
    // 罗本岛地牢：避开“跟着白洛竹下第四层→被推下深渊”的早亡支线，
    // 让全流程模拟稳定走到长寿线，而不是依赖旧 RNG 恰好躲开。
    if (id === 1000903) chooseYes = false;
    if (id === 1000907) chooseYes = true;
    life.choose(chooseYes);
  }
  const visited = new Set(life.history.map(({ id }) => Number(id)));
  assert.ok([9011200, 9011210, 9011220, 9011230].some((id) => visited.has(id)));
  for (const id of [trial, 1050040, 9011112, 9011121]) {
    assert.ok(visited.has(id), `discipline ${marker} missed scene ${id}`);
  }
  // With the raised 329 threshold (phy>=160) a seeded life may legitimately take the
  // 9022091 -> 9022092 pay-cost fallback instead of the finale; either path records 9954.
  assert.ok(visited.has(finale) || visited.has(9022091), `discipline ${marker} must resolve the 329 gate via ${finale} or fallback 9022091`);
  assert.ok(life.hasTalent(9954), `discipline ${marker} must record 9954`);
  assert.ok(life.hasTalent(marker));
  assert.equal(life.year, 330);
  assert.equal(life.finished, true);
}

// Round-3 helpers: play a natural life from the real birth root with a smart default policy
// (attack/defend whichever wins the scene, avoid immediate-death choices, pay trial costs).
const optionIdOf = (raw) => {
  const t = String(raw || '');
  const i = t.lastIndexOf('-');
  return i >= 0 ? Number(t.slice(i + 1)) : 0;
};
const actionWinsFor = (session, actionId) => {
  const action = world.get(actionId);
  if (!action || !action.jump) return false;
  for (const part of action.jump.split(',')) {
    const outcome = world.get(Number(part));
    if (!outcome) continue;
    let isWin = true; let ok = true; let hasGate = false;
    for (const key of ['str', 'wit', 'mag', 'fam', 'phy', 'lick', 'agi', 'charm']) {
      const isv = outcome.isForByKey(key); const lessv = outcome.lessForByKey(key);
      if (isv > -100000) { hasGate = true; if (!((session.attrs[key] || 0) >= isv)) ok = false; }
      if (lessv < 100000) { hasGate = true; isWin = false; if (!((session.attrs[key] || 0) < lessv)) ok = false; }
    }
    if (hasGate && isWin && ok) return true;
  }
  return false;
};
function naturalChoice(session, overrides) {
  const id = currentId(session);
  if (Object.prototype.hasOwnProperty.call(overrides, id)) {
    const rule = overrides[id];
    return typeof rule === 'function' ? rule(session) : rule;
  }
  const e = session.current;
  if (!e.hasChoice) return true;
  const yId = optionIdOf(e.yes); const nId = optionIdOf(e.no);
  const yRec = world.get(yId); const nRec = world.get(nId);
  const isAction = (r) => r && r.jump && r.jump.split(',').length === 8;
  if (isAction(yRec) || isAction(nRec)) {
    if (isAction(nRec) && actionWinsFor(session, nId)) return false;
    if (isAction(yRec) && actionWinsFor(session, yId)) return true;
    return false;
  }
  const dead = (r, tid) => r && (r.type === 1 || r.type === 2 || tid === 9020009);
  if (dead(yRec, yId) && !dead(nRec, nId)) return false;
  return true;
}
function playNaturalLife({ seed, allocation = {}, overrides = {}, maxSteps = 6000 }) {
  const session = new Session(world, {}, seed);
  Object.assign(session.attrs, allocation);
  assert.ok(session.start(rootId));
  for (let steps = 0; !session.finished && steps < maxSteps; steps++) {
    if (session.current.hasChoice) assert.ok(session.choose(naturalChoice(session, overrides)), `natural choose failed at ${currentId(session)}`);
    else if (!session.proceed() && !session.finished) break;
  }
  return session;
}

// Round-3 P1-1: 教会神术 9902 is naturally reachable from a real birth->age-15 run.
// Allocating the 20 starting points as wit+10/mag+10 meets wit>=10 & mag>=8; the lowered
// charm>=1 gate is reachable from natural childhood charm (0-4). No manual attr cheats.
{
  assert.equal(world.get(1100107).isForByKey('wit'), 10, '1100107 must keep wit>=10');
  assert.equal(world.get(1100107).isForByKey('mag'), 8, '1100107 must keep mag>=8');
  assert.equal(world.get(1100107).isForByKey('charm'), 1, '1100107 charm gate must be reachable (charm>=1)');
  let offered = 0;
  let converted = 0;
  let trial = 0;
  let finale = 0;
  let finished330 = 0;
  const SEEDS = 200;
  for (let i = 1; i <= SEEDS; i++) {
    let sawOffer = false;
    const life = playNaturalLife({
      seed: i * 7919 + 13,
      allocation: { wit: 10, mag: 10 },
      overrides: {
        1100100: () => true,
        1100103: () => true,
        1100104: () => true,
        1100105: () => true,
        1100106: () => true,
        1100107: () => { sawOffer = true; return false; }, // 去教区见习-1100114
        9020300: () => false,
        1000903: () => false,
        1000907: () => true,
        1210058: () => true,
        1210060: () => true,
        1210186: () => false,
        1210199: () => false,
        1210188: (s) => !s.hasTalent(202),
        1210196: () => true,
        9022000: () => true, 9022010: () => true, 9022020: () => true, 9022030: () => true, 9022040: () => true,
      },
    });
    const visited = new Set(life.history.map(({ id }) => Number(id)));
    if (sawOffer) offered += 1;
    if (life.hasTalent(9902)) converted += 1;
    if (visited.has(9020208)) trial += 1;
    if (visited.has(9020209)) finale += 1;
    if (life.finished && life.year === 330) finished330 += 1;
  }
  assert.ok(offered >= 80, `natural birth->15 runs must offer 1100107 (got ${offered}/${SEEDS})`);
  assert.ok(converted >= 80, `natural runs must reach 9902 via 1100114 (got ${converted}/${SEEDS})`);
  assert.ok(trial >= 60, `natural 9902 runs must reach 110 trial 9020208 (got ${trial}/${SEEDS})`);
  assert.ok(finale >= 45, `natural 9902 runs must reach 329 finale 9020209 (got ${finale}/${SEEDS})`);
  assert.ok(finished330 >= 100, `natural 9902-capable runs must still reach 330 (got ${finished330}/${SEEDS})`);
}

// Round-3 P1-2: real "no school" exit at 1100100 -> 1100143 -> 1100142, no 9901-9905,
// then the generic 9956 breakthrough path carries the whole life to 330.
{
  assert.equal(world.get(1100100).yes, '去职业鉴定所-1100101', '1100100 must offer career assessment');
  assert.equal(world.get(1100100).no, '不参加鉴定，去学院旁听-1100143', '1100100 must offer a no-school exit');
  assert.equal(world.get(1100100).jump, '', '1100100 choice node must not auto-jump');
  const noSchool = world.get(1100143);
  assert.ok(noSchool, 'missing no-school event 1100143');
  assert.equal(String(noSchool.pid), '1100100');
  assert.equal(noSchool.jump, '1100142', 'no-school event must enter the college pool without a discipline marker');
  assert.equal(noSchool._isTalentId || 0, 0, 'no-school event must not grant a discipline marker');
  let sawGenericSuccess = 0;
  let sawGenericPay = 0;
  for (const baseSeed of [1, 2, 3, 4, 5, 6]) {
    const life = playNaturalLife({
      seed: baseSeed * 7919 + 13,
      allocation: { wit: 10, mag: 10 },
      overrides: {
        1100100: () => false, // 不参加鉴定，去学院旁听-1100143
        9020300: () => false,
        1220100: () => false,
        1220101: () => true,
        1000903: () => false,
        1000907: () => true,
        1000931: () => true,
        1210058: () => true,
        1210060: () => true,
        1210186: () => false,
        1210199: () => false,
        1210188: (s) => !s.hasTalent(202),
        1210196: () => true,
        9022000: () => true, 9022010: () => true, 9022020: () => true, 9022030: () => true, 9022040: () => true,
      },
    });
    const visited = new Set(life.history.map(({ id }) => Number(id)));
    assert.ok(visited.has(1100143) && visited.has(1100142), `no-school seed ${baseSeed} must enter 1100143 -> 1100142`);
    for (const marker of [9901, 9902, 9903, 9904, 9905]) assert.ok(!life.hasTalent(marker), `no-school life must not gain discipline marker ${marker}`);
    for (const id of [9022000, 9022010, 9022020, 9022030, 9022058, 9020010, 9023200, 9011090]) {
      assert.ok(visited.has(id), `generic no-school life (seed ${baseSeed}) missed ${id}`);
    }
    assert.ok(!visited.has(9020105) && !visited.has(9020106) && !visited.has(9020107), 'no-school life must not enter discipline trials');
    for (const marker of [9950, 9951, 9952, 9953, 9954, 9956]) assert.ok(life.hasTalent(marker), `generic no-school life missed marker ${marker}`);
    if (visited.has(9022001)) sawGenericSuccess += 1;
    if (visited.has(9022068)) sawGenericPay += 1;
    assert.equal(life.finished, true);
    assert.equal(life.year, 330, `no-school generic life must end at 330 (got ${life.year})`);
    assert.equal(life.reason, '寿终');
  }
  assert.ok(sawGenericSuccess > 0 && sawGenericPay > 0, 'generic 70 trial must exercise both pass and pay branches across seeds');
}

// Round-4 P1-1: a no-school listener who accepts Hedie's contract at 9020300/9020301
// must reach 9020302 through unconditional fallback 9020316 (no 9956/990x prerequisite)
// and end with 9903 as the only discipline marker.
{
  const contractBridge = world.get(9020301);
  assert.equal(contractBridge.jump, '9020311,9020312,9020314,9020315,9020316', '9020301 must include the unconditional fallback 9020316');
  for (const id of [9020311, 9020312, 9020314, 9020315]) {
    assert.equal(world.get(id).weight, 2147483647, `discipline return event ${id} must use max weight so the fallback cannot leak to old majors`);
  }
  const fallback = world.get(9020316);
  assert.ok(fallback, 'missing unconditional 9020316 fallback');
  assert.equal(String(fallback.pid), '9020301');
  assert.equal(fallback.weight, 1);
  assert.equal(fallback.talentId, 0, '9020316 must not require any talent (works for no-school/9956 players)');
  assert.equal(fallback.jump, '9020302');
  assert.ok(String(fallback.content || '').includes('旁听名册'), '9020316 must address the no-school listener');
  assert.ok(String(fallback.content || '').includes('交回') && String(fallback.content || '').includes('旧凭证'), '9020316 must carry the listener returning the roster/old credential');
  assert.notEqual(fallback.content, contractBridge.content, '9020316 must not repeat the 9020301 bridge text');
  // Main-discipline holders still take their tailored marker-clearing branch (9901/9902/9904/9905),
  // even at the maximum weighted roll; the old-major return branches never leak into 9020316.
  for (const [marker, branchId, profession] of [[9901, 9020311, 1], [9902, 9020312, 0], [9904, 9020314, 2], [9905, 9020315, 2]]) {
    const s = checkpoint(1050018, 38, profession, [marker]);
    assert.ok(s.proceed());
    assert.ok(s.choose(true));
    assert.equal(currentId(s), 9020301);
    s.rng = () => 0.999999999;
    assert.ok(s.proceed());
    assert.equal(currentId(s), branchId, `old major ${marker} must resolve to ${branchId} even at the top roll`);
    assert.ok(s.proceed());
    assert.equal(currentId(s), 9020302);
    assert.ok(!s.hasTalent(marker) && s.hasTalent(9903), `old major ${marker} must be cleared and replaced by 9903`);
    for (const other of [9901, 9902, 9904, 9905]) if (other !== marker) assert.ok(!s.hasTalent(other), `old major ${marker} must not gain ${other}`);
  }
  // Natural no-school life: 1100100 -> 1100143 -> ... -> 1050018 -> 9020300 accept -> 9020316 -> 9020302 -> 9903.
  const life = playNaturalLife({
    seed: 7919 + 13,
    allocation: { wit: 10, mag: 10 },
    overrides: {
      1100100: () => false,
      9020300: () => true, // accept Hedie's contract
      1220100: () => false,
      1220101: () => true,
      1000903: () => false,
      1000907: () => true,
      1000931: () => true,
      1210058: () => true,
      1210060: () => true,
      1210186: () => false,
      1210199: () => false,
      1210188: (s) => !s.hasTalent(202),
      1210196: () => true,
      9022000: () => true, 9022010: () => true, 9022020: () => true, 9022030: () => true, 9022040: () => true,
    },
  });
  const visited = new Set(life.history.map(({ id }) => Number(id)));
  for (const id of [1100143, 1050018, 9020300, 9020301, 9020316, 9020302]) {
    assert.ok(visited.has(id), `no-school contract regression missed ${id}`);
  }
  for (const id of [9020311, 9020312, 9020314, 9020315]) assert.ok(!visited.has(id), `no-school contract must not enter ${id}`);
  assert.ok(life.hasTalent(9903), 'no-school contract must grant 9903');
  for (const marker of [9901, 9902, 9904, 9905]) assert.ok(!life.hasTalent(marker), `no-school contract must not leave marker ${marker}`);
  assert.equal(life.finished, true);
  assert.equal(life.year, 330);
  assert.equal(life.reason, '寿终');
}

// Round-4 P1-3/P1-2/P2-1/P2-5 content locks.
{
  // Five-continent geography (P1-3): no reachable text may revive the four-continent or exclusive-occupation wording.
  const geoBanned = ['东南西北四个大陆', '四个大陆', '四片大陆', '四块大陆', '各占一个大陆', '人类独占了东、北两个大陆', '三块大陆', '两块大陆'];
  for (const event of world.events.values()) {
    const text = `${event.content || ''} ${event.yes || ''} ${event.no || ''}`;
    for (const phrase of geoBanned) {
      assert.ok(!text.includes(phrase), `event ${event.id} still uses old four-continent geography phrase ${phrase}`);
    }
  }
  for (const id of [1000794, 1202189]) {
    const text = String(world.get(id).content || '');
    assert.ok(text.includes('五块大陆'), `${id} must describe the five continents`);
    assert.ok(text.includes('中央大陆') && text.includes('北大陆') && text.includes('南大陆') && text.includes('西大陆') && text.includes('东大陆'),
      `${id} must name all five continents`);
  }
  assert.ok(String(world.get(1202189).content).includes('帝国与教会'), '1202189 must keep the central continent empire/church description');

  // Canon (P1-2): 62-year case only confirms stop-clock recurrence + same expedition number;
  // the 密磐=欧若拉 identity reveal stays at 250-year 9020014.
  const case62 = String(world.get(9011081).content || '') + String(world.get(9011082).content || '');
  assert.ok(world.get(9011081).content.includes('还不能证明那座要塞去了哪里'), '9011081 must keep the "cannot prove fortress location yet" boundary');
  assert.ok(!case62.includes('密磐就是欧若拉') && !case62.includes('密磐=欧若拉'), '62-year case events must not claim the 密磐=欧若拉 identity');
  const reveal = String(world.get(9020014).content || '');
  assert.ok(reveal.includes('密磐就是欧若拉'), '9020014 must remain the 密磐=欧若拉 reveal');

  // Reward/text alignment (P2-1).
  assert.ok(String(world.get(1100142).content).startsWith('办完入学或旁听手续后'), '1100142 must fit both admission and no-school listener routes');
  assert.ok(!String(world.get(1100142).content).includes('转职完成后'), '1100142 must not assume career assessment completion');
  assert.equal(world.get(1260015).deltaByKey('mag'), 1, '1260015 text 体质+1 must grant mag+1');
  assert.equal(world.get(1000935).deltaByKey('charm'), 1, '1000935 text 声望+1 must grant charm+1');
  assert.equal(world.get(1000936).deltaByKey('phy'), 1, '1000936 text 等级+1 must grant phy+1');
  assert.ok(String(world.get(1802865).content).includes('声望-1') && world.get(1802865).deltaByKey('charm') === -1, '1802865 hidden charm:-1 must be reflected in text');

  // P2-5: 魔将 wording is framed as battle report, not narrator fact.
  assert.ok(String(world.get(1210032).content).includes('战报称') && !String(world.get(1210032).content).includes('背后是魔将带领'), '1210032 must frame 魔将 as battle report');
  assert.ok(String(world.get(1071087).content).includes('战报称'), '1071087 must frame 魔将 as battle report');
  for (const id of [1060046, 1060544]) assert.ok(world.get(id).content.includes('传闻'), `event ${id} must frame 魔将宠物 as rumor`);
  // Round-5 P2-3: 1210207 promises carrying the hero away, so it must route through 1210189 -> 1210190 (203/204).
  assert.equal(world.get(1210207).jump, '1210189', '1210207 must route to 1210189 (carry hero away) instead of skipping 1210190');
  assert.equal(world.get(1210189).jump, '1210190');
  assert.equal(world.get(1210190).talentId, 203);
  assert.ok(world.get(1210187).content.includes('退下'), '1210187 must fit both retreat and escape outcomes');

  // Year-gate hardening (P2-3): 328-year gates must not spill into 329 and overshoot 330.
  assert.equal(world.get(9020006).branchyears, '328-328', '9020006 must be tightened to 328-328');
  assert.equal(world.get(9022058).branchyears, '328-328', '9022058 must be tightened to 328-328');
  assert.equal(world.get(9020010).years, 329, '9020010 keeps exact years=329');
  assert.equal(world.get(9020010).branchyears, '', '9020010 redundant branchyears is cleared in round 7');
  assert.equal(world.get(9020010).number, 0, '9020010 number is 0 once branchyears is cleared');
}

// Round-4 P1-4 + Round-5 P1-1: Luoben island pool 1220005 keeps 1220004 "spend a year"
// possible and 1220028-1220042 wired; floors 2/3 are now entered naturally (no key 207,
// no manual site injection): 1220140 -> locked door 1220141 (pick lock) -> 1220142 -> site 22,
// then 1220170 -> 1220172 -> 1220173/1220174 -> 1220175 -> site 23.
{
  const hub = world.get(1220005);
  const children = hub.jump.split(',');
  assert.equal(children.length, 47, '1220005 must list 47 children (39 + 8 rewritten placeholders)');
  assert.equal(world.get(1220004).weight, 200, '1220004 must be lowered from 999999 to a calibrated 100-300 weight');
  assert.ok(world.get(1220004).weight >= 100 && world.get(1220004).weight <= 300);
  for (let id = 1220028; id <= 1220042; id++) {
    assert.ok(children.includes(String(id)), `1220005 jump must include ${id}`);
    const e = world.get(id);
    assert.equal(e.weight, 10, `${id} must carry calibrated weight 10`);
    assert.ok(String(e.content || '').length > 20 && !String(e.content).includes('作者还没想到'), `${id} must contain a real third-floor vignette`);
    assert.equal(String(e.jump), '1220005', `${id} must return to pool 1220005`);
  }
  for (const event of world.events.values()) {
    assert.ok(!String(event.content || '').includes('作者还没想到第三层写什么事件'), `placeholder text must not remain in event ${event.id}`);
  }
  // Natural route structure.
  assert.equal(world.get(1220140).jump, '1220141', '1220140 must lead to the locked-door choice 1220141');
  assert.equal(world.get(1220140).weight, 40, '1220140 weight must make second-floor entry naturally reachable');
  const lockedDoor = world.get(1220141);
  assert.equal(lockedDoor.jump, '', '1220141 must be a choice node');
  assert.equal(lockedDoor.yes, '撬开旧锁，溜进二层-1220142');
  assert.equal(lockedDoor.no, '沿原路回去-1220005');
  assert.ok(!lockedDoor.content.includes('杂役') && !lockedDoor.content.includes('送饭'), '1220141 must not mention an option that does not exist');
  assert.equal(world.get(1220142).talentId, 0, '1220142 must not require key 207');
  assert.ok(world.get(1220142).content.includes('撬') && world.get(1220142).content.includes('钥匙'), '1220142 must cover both lockpick and key paths');
  assert.equal(world.get(1220142).issite, 22, '1220142 must set site 22');
  assert.equal(world.get(1220142).jump, '1220143');
  assert.equal(world.get(1220170).weight, 120, '1220170 weight must make third-floor entry naturally reachable');
  assert.equal(world.get(1220175).issite, 23, '1220175 must set site 23');
  assert.equal(world.get(1220175).jump, '1220005');

  // Natural birth -> 48/49岁 -> 1220142 -> 1220175 -> actual site-23 1220005 pool.
  const naturalOverrides = {
    1100100: () => true,
    1100103: () => true,
    1100104: () => true,
    1100105: () => true,
    1100106: () => true,
    1100107: () => false,
    9020300: () => false,
    1000903: () => false,
    1000907: () => true,
    1000931: () => true,
    1210058: () => true,
    1210060: () => true,
    1210186: () => false,
    1210199: () => false,
    1210188: (s) => !s.hasTalent(202),
    1210196: () => true,
    9022000: () => true, 9022010: () => true, 9022020: () => true, 9022030: () => true, 9022040: () => true,
  };
  const s = new Session(world, {}, 6 * 7919 + 13);
  Object.assign(s.attrs, { wit: 10, mag: 10 });
  assert.ok(s.start(rootId));
  let saw142 = false;
  let saw175 = false;
  for (let steps = 0; !s.finished && steps < 6000; steps++) {
    const id = currentId(s);
    if (id === 1220142) { saw142 = true; assert.equal(s.site, 22, '1220142 must arrive with site 22'); }
    if (id === 1220175) { saw175 = true; assert.equal(s.site, 23, '1220175 must arrive with site 23'); break; }
    if (s.current.hasChoice) assert.ok(s.choose(naturalChoice(s, naturalOverrides)), `natural Luoben run choose failed at ${id}`);
    else if (!s.proceed() && !s.finished) break;
  }
  assert.ok(saw142 && saw175, 'natural birth must reach both 1220142 and 1220175 without manual site injection');
  assert.equal(s.site, 23);
  // Site 23 pool probability from the naturally reached state.
  const cands = [];
  for (const key of hub._jumpIds) {
    const r = world.events.get(key);
    if (r && r.weight >= 1 && (r.site === 0 || r.site === s.site)) cands.push(r);
  }
  const total = cands.reduce((a, r) => a + r.weight, 0);
  assert.ok((total - world.get(1220004).weight) / total > 0.5, 'site-23 pool must spend most draws outside 1220004');
  assert.ok(world.get(1220004).weight / total >= 0.05 && world.get(1220004).weight / total < 0.5, '1220004 must stay possible but not dominate');
  for (let id = 1220028; id <= 1220042; id++) {
    assert.ok(world.get(id).weight / total >= 0.005, `${id} per-draw chance must be at least 0.5%`);
  }
  const savedConsumed = new Set(s.consumed);
  const seen = new Set();
  for (let i = 0; i < 4000; i++) {
    s.consumed = new Set();
    const next = s.pickJumpTarget(hub);
    assert.ok(next, '1220005 pool must always resolve a target at natural site 23');
    seen.add(Number(next.id));
  }
  s.consumed = savedConsumed;
  assert.ok(seen.has(1220004), '1220004 must still be sampled');
  for (let id = 1220028; id <= 1220042; id++) assert.ok(seen.has(id), `natural site-23 pool sampling missed ${id}`);
  // Continue the same natural life to 330 with no error pseudo-events.
  for (let steps = 0; !s.finished && steps < 6000; steps++) {
    if (s.current.hasChoice) assert.ok(s.choose(naturalChoice(s, naturalOverrides)), `natural Luoben continuation choose failed at ${currentId(s)}`);
    else if (!s.proceed() && !s.finished) break;
  }
  assert.equal(s.finished, true, 'natural Luoben life must finish');
  assert.equal(s.year, 330, 'natural Luoben life must still reach 330');
  assert.ok(!s.history.some((h) => String(h.content || '').startsWith('事件目标不可用')), 'natural Luoben life must not produce error pseudo-events');

  // Multi-seed natural sweep (no manual site): floor-2/3 entries must recur naturally.
  const allocFor = (seed) => {
    const t = seed % 5;
    if (t === 1) return { wit: 10, mag: 10 };
    if (t === 0 || t === 2) return { wit: 15, mag: 5 };
    return { str: 10, mag: 10 };
  };
  let n142 = 0;
  let n175 = 0;
  let nThird = 0;
  for (let seed = 1; seed <= 300; seed++) {
    const life = new Session(world, {}, seed * 7919 + 13);
    Object.assign(life.attrs, allocFor(seed));
    assert.ok(life.start(rootId));
    for (let steps = 0; !life.finished && steps < 6000; steps++) {
      if (life.current.hasChoice) assert.ok(life.choose(naturalChoice(life, naturalOverrides)), `sweep choose failed at ${currentId(life)}`);
      else if (!life.proceed() && !life.finished) break;
    }
    const visited = new Set(life.history.map(({ id }) => Number(id)));
    if (visited.has(1220142)) n142 += 1;
    if (visited.has(1220175)) n175 += 1;
    if ([...visited].some((id) => id >= 1220028 && id <= 1220042)) nThird += 1;
  }
  assert.ok(n142 >= 8, `300 natural lives must reach 1220142 repeatedly (got ${n142})`);
  assert.ok(n175 >= 4, `300 natural lives must reach 1220175 repeatedly (got ${n175})`);
  assert.ok(nThird >= 1, `300 natural lives must sample third-floor vignettes (got ${nThird})`);
}

function checkpoint(id, year, profession, markers = []) {
  const run = structuredClone(priorRun);
  Object.assign(run.save, { eventId: id, year, profession });
  run.extras.talentIds = markers;
  return resume(run);
}
function checkpointAttrs(id, year, profession, markers, attrs) {
  const session = checkpoint(id, year, profession, markers);
  Object.assign(session.attrs, attrs);
  return session;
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
  session.consumed = new Set(baseRandomRoots);
  // Raised 110 school gates (wit 68/64, str 22, agi 12): ensure this success-path checkpoint clears them.
  session.attrs.wit = Math.max(session.attrs.wit || 0, 70);
  session.attrs.str = Math.max(session.attrs.str || 0, 25);
  session.attrs.agi = Math.max(session.attrs.agi || 0, 15);
  assert.ok(session.choose(true));
  const visits = new Map();
  for (let steps = 0; !session.finished && steps < 1200; steps++) {
    session = resume(JSON.parse(JSON.stringify(session.toRunState('magic', rootId))));
    visits.set(Number(session.current.id), session.year);
    if (session.current.hasChoice) session.choose(false);
    else session.proceed();
  }
  assert.equal(visits.get(trial), 110);
  assert.equal(visits.get(finale), 329);
  assert.equal(visits.get(9011114), 330);
  for (const id of [9022005, 9022006, 9022085, 9022088]) assert.ok(visits.has(id), `discipline breakthrough path missed ${id}`);
  for (const id of [9022084, 9022086, 9022087, 9022089, 9022090, 9022091, 9022092, 9022093]) {
    assert.ok(!visits.has(id), `discipline breakthrough success path must not enter fallback ${id}`);
  }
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
// Dead-pool text-only legacy events: content and original jumps are kept as text records,
// but 1250033/1260033/1301599 are not in a reachable root/1055000 jump list (see tracker).
for (const [id, jump] of [[1250033, '1070001'], [1260033, '1070001'], [1301599, '']]) {
  const event = world.get(id);
  assert.ok(String(event.content || '').trim().length > 0, `blank event ${id} must have readable text`);
  assert.equal(event.jump, jump, `event ${id} must keep its original jump`);
}
for (const id of [1060545, 1060546, 1060547, 1060548]) {
  assert.equal(world.get(id).weight, 0, `blank legacy event ${id} must be disabled with weight 0`);
}

// Audit fixes / P2-6: 13 side arcs are reachable root-pool events.
// 30/52/54-year arcs stay exact-year with raised weights; 57-year arcs use a 57-78 branch window
// (years 62-70 are skipped by the lifespan jump, so the window must extend into long life).
for (const [id, year, weight] of [[9020800, 30, 60], [9020940, 30, 60], [9020920, 52, 60], [9020930, 54, 60], [9020963, 54, 60], [9020970, 54, 60]]) {
  const e = disciplineEvents.get(id);
  assert.equal(e.pid, 1000001, `side arc ${id} must be reachable from the root pool`);
  assert.equal(e.years, year, `side arc ${id} must fire at age ${year}`);
  assert.equal(e.weight, weight, `side arc ${id} must carry calibrated weight ${weight}`);
}
for (const [id, req] of [[9020810, 9901], [9020820, 9901], [9020900, 9901], [9020910, 9901], [9020950, 9905], [9020960, 0], [9020973, 0]]) {
  const e = disciplineEvents.get(id);
  assert.equal(e.pid, 1000001, `57-year side arc ${id} must be reachable from the root pool`);
  assert.equal(e.years, undefined, `57-year side arc ${id} must not be exact-year only`);
  assert.equal(e.branchyears, '57-78', `57-year side arc ${id} must use the 57-78 branch window`);
  assert.equal(e.number, 12, `57-year side arc ${id} must use calibrated trigger number 12`);
  assert.equal(e.weight, 4, `57-year side arc ${id} must use calibrated weight 4`);
  if (req) assert.equal(e.talent_id, req, `57-year side arc ${id} must keep discipline prerequisite ${req}`);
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
// Canon lock (2026-12-27): the Demon King is completely sealed and never appears, speaks,
// orders or acts; the Light God is background/history only. Every 魔王 clause must be passive
// (seal), a label/flag (魔王旗号/魔王军), historical background (母世界/远征), negation, or
// explicitly framed as 战报/谣言/传说/告示/自称. Victoria is titled 女王 everywhere.
{
  const bannedDemonPhrases = ['魔王派', '被魔王魔化', '魔王魔化', '魔王投放', '魔王释放', '魔王入侵', '魔王亲自', '魔王亲临', '魔王下令', '魔王命令', '魔王危害', '消灭魔王', '和魔王单挑', '与魔王单挑', '魔王建造', '魔王抓走', '魔王抓去', '魔王扔', '魔王还在', '魔王已经', '魔王四天王', '四大魔将', '组织魔王', '讨伐魔王', '魔王亲令', '魔王那', '史莱姆魔王', '给魔王打造'];
  const allowDemonClause = [/封/, /旗|魔王军/, /母世界|远征/, /战报|谣言|传出|传言|传说|告示|自称|声称|故事|旧说|吹牛|笑笑/, /没有|不能|无法|不是|未能|未曾|不可能/, /同伴|旧部/];
  const allowLightClause = [/信仰|威名|神殿|神像|光明顶|光明魔法|母世界|远征|教会|记录|记载|历史|旧/];
  const activeLight = /光明神(说|道|问|答|降临|现身|下令|亲临|走出|看着|出手|阻拦|降下|回应)/;
  for (const event of world.events.values()) {
    const content = String(event.content || '');
    const options = `${event.yes || ''} ${event.no || ''}`;
    assert.ok(!content.includes('女皇') && !options.includes('女皇'), `event ${event.id} must use 女王 for Victoria (no 女皇 residue)`);
    for (const phrase of bannedDemonPhrases) {
      assert.ok(!content.includes(phrase), `event ${event.id} must not contain active Demon King phrase ${phrase}`);
      assert.ok(!options.includes(phrase), `event ${event.id} options must not contain active Demon King phrase ${phrase}`);
    }
    for (const clause of content.split(/[。；;！!？?\n]/)) {
      if (clause.includes('魔王')) {
        assert.ok(allowDemonClause.some((re) => re.test(clause)), `event ${event.id} has un-framed active 魔王 clause: ${clause}`);
      }
      if (clause.includes('光明神')) {
        assert.ok(allowLightClause.some((re) => re.test(clause)), `event ${event.id} has unsupported 光明神 clause: ${clause}`);
        assert.ok(!activeLight.test(clause), `event ${event.id} must not make 光明神 act in person: ${clause}`);
      }
    }
  }
  assert.ok(world.get(1071009).content.includes('告示') && !world.get(1071009).content.includes('魔王派'), '1071009 must frame the Demon King label as a notice, not an act');
  for (const id of [1060039, 1060537, 1071073]) {
    const content = world.get(id).content;
    assert.ok(content.includes('黑暗世界巫术') && !content.includes('被魔王魔化'), `${id} must attribute snow-monster corruption to dark sorcery`);
  }
  for (const id of [1060043, 1060541, 1071081]) {
    assert.ok(world.get(id).content.includes('黑暗世界巫师') && !world.get(id).content.includes('魔王投放'), `${id} must attribute wandering monsters to dark-world wizards`);
  }
  for (const id of [1230010, 1230011, 1230015, 1230019, 1230022, 1230027, 1303813, 1303814, 1303815, 1303818, 9021300, 9021305, 9021310, 9021311, 9021330, 9021331]) {
    assert.ok(world.get(id).content.includes('女王'), `event ${id} must consistently title Victoria as 女王`);
  }
  assert.ok(!world.get(9021310).content.includes('魔王诅咒') && world.get(9021310).content.includes('黑暗巫术'), '9021310 must frame the rumor army as dark sorcery, not a Demon King curse');
}
// Phase 1A: 突破极限 lifespan chain (markers 9950-9954, generic + discipline paths).
for (const [id, year, req, grant] of [
  [9022000, 70, 9906, 0], [9022001, null, 0, 9950], [9022010, null, 9956, 0], [9022011, null, 0, 9951],
  [9022020, null, 9956, 0], [9022021, null, 0, 9952], [9022030, null, 9956, 0], [9022031, null, 0, 9953],
  [9022040, null, 9953, 0], [9022041, null, 0, 9954],
]) {
  const e = disciplineEvents.get(id);
  assert.ok(e, `missing breakthrough event ${id}`);
  if (year !== null) assert.equal(e.years, year, `breakthrough ${id} must use years ${year}`);
  if (req) assert.equal(e.talent_id, req, `breakthrough ${id} must require ${req}`);
  if (grant) assert.equal(e.istalent_id, grant, `breakthrough ${id} must grant ${grant}`);
  assert.ok(String(e.content || '').length > 10 && !String(e.content).includes('?'), `breakthrough ${id} must have readable text`);
}
for (const [id, window] of [[9022010, '110-110'], [9022020, '180-180'], [9022030, '250-250']]) {
  assert.equal(disciplineEvents.get(id).branchyears, window, `generic gate ${id} must sit at its exact lifespan age`);
  assert.equal(disciplineEvents.get(id).pid, 1000001, `generic gate ${id} must be sampled from the root pool`);
}
assert.equal(disciplineEvents.get(9020010).istalent_id, 9954, '9020010 must record the final breakthrough marker');
let generic = checkpoint(9020001, 70, 0, [9906]);
generic.consumed = new Set(baseRandomRoots);
for (let steps = 0; !generic.finished && steps < 1200; steps++) {
  if (generic.current.hasChoice) generic.choose(true);
  else generic.proceed();
}
const genericVisits = new Set(generic.history.map(({ id }) => Number(id)));
for (const id of [9022000, 9022001, 9022010, 9022011, 9022020, 9022021, 9022030, 9022031, 9022040, 9022041,
  9022066, 9022069, 9022073, 9022077, 9022081, 9020010, 9011090, 9011112, 9011121]) {
  assert.ok(genericVisits.has(id), `generic breakthrough path missed ${id}`);
}
for (const id of [9022067, 9022068, 9022071, 9022072, 9022075, 9022076, 9022079, 9022080, 9022082, 9022083]) {
  assert.ok(!genericVisits.has(id), `generic breakthrough success path must not enter fallback ${id}`);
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

// Phase 4 rebalance: attribute roles / growth / breakthrough gates & fallback costs.
// Outlier base events are patched to sane magnitudes while keeping their flavor.
{
  const patches = new Map(bellfallOverlay.patch.map((p) => [p.id, p.set || {}]));
  assert.equal(patches.get(1200112).fam, -10, '1200112 shop extortion must cost fam -10 (not -100)');
  assert.equal(world.get(1200112).content.includes('家境-10') && !world.get(1200112).content.includes('家境-100'), true);
  assert.equal(world.get(1200112).deltaByKey('fam'), -10);
  assert.equal(patches.get(1200108).fam, -10, '1200108 spell learning must cost fam -10 (not -99)');
  assert.ok(world.get(1200108).content.includes('家境-10') && !world.get(1200108).content.includes('家境-99'));
  assert.equal(world.get(1200108).deltaByKey('fam'), -10);
  assert.equal(world.get(1200108).deltaByKey('lick'), -30, '1200108 must keep its lick -30 stamina cost');
  assert.equal(patches.get(1804965).mag, -5, '1804965 snake magic must cost mag -5 (not -26)');
  assert.ok(world.get(1804965).content.includes('体质-5'));
  assert.equal(world.get(1804965).deltaByKey('mag'), -5);
  assert.equal(patches.get(1202218).wit, -5, '1202218 statue dream must cost wit -5 (not -10)');
  assert.ok(world.get(1202218).content.includes('智力-5'));
  assert.equal(world.get(1202218).deltaByKey('wit'), -5);
  assert.equal(patches.get(1000976).phy, 5, '1000976 altar blessing must grant phy +5 (not +10)');
  assert.equal(world.get(1000976).deltaByKey('phy'), 5);
}

// Round-3 P2: outlier siblings, typo, settlement wording, pid, latent self-delete, 1303719.
{
  const patches = new Map(bellfallOverlay.patch.map((p) => [p.id, p.set || {}]));
  const adds = new Map(bellfallOverlay.add.map((a) => [a.id, a]));
  const F = ctx.window.IsekaiCore.F;
  for (const id of [1804365, 1804465, 1804565, 1804665, 1804765, 1804865,
    1804165, 1804265, 1803165, 1802865, 1802965, 1803065, 1803965, 1804065]) {
    assert.equal(patches.get(id)?.mag, -5, `${id} mag loss must be capped to -5 like 1804965`);
    assert.equal(world.get(id).deltaByKey('mag'), -5, `${id} merged mag delta must be -5`);
    assert.ok(world.get(id).content.includes('体质-5'), `${id} text must say 体质-5`);
    assert.ok(!/体质-\d{2}/.test(world.get(id).content), `${id} text must not keep a two-digit 体质 loss`);
  }
  assert.equal(patches.get(1210043).fam, -10, '1210043 (w999999 mage ice-book branch) fam -15 -> -10 only');
  assert.equal(world.get(1210043).deltaByKey('fam'), -10);
  assert.equal(world.get(1210043).weight, 999999, '1210043 must keep its w999999 routing weight');
  assert.equal(world.get(1210043).isForByKey('fam'), 70, '1210043 must keep its fam>=70 purchase gate');
  assert.equal(patches.get(1302216).fam, -10, '1302216 set meal fam -18 -> -10');
  assert.equal(world.get(1302216).deltaByKey('fam'), -10);
  assert.ok(world.get(1302216).content.includes('家境-10') && !world.get(1302216).content.includes('家境-18'));
  assert.equal(patches.get(1220135).wit, -5, '1220135 blacksmith hit wit -10 -> -5');
  assert.equal(world.get(1220135).deltaByKey('wit'), -5);
  assert.ok(world.get(1220135).content.includes('智慧-5') && !world.get(1220135).content.includes('智慧-10'));
  assert.ok(world.get(1220135).content.includes('强壮') && !world.get(1220135).content.includes('强硕'));
  // Round-5 P2-1: signpost trap penalty belongs to the inspect child 1260367, not the parent 1260366.
  assert.equal(world.get(1260366).deltaByKey('mag'), 0, '1260366 parent must not charge mag');
  assert.equal(world.get(1260366).deltaByKey('phy'), 0, '1260366 parent must not grant phy');
  assert.equal(world.get(1260367).deltaByKey('mag'), -5, '1260367 inspect must charge mag -5');
  assert.equal(world.get(1260367).deltaByKey('phy'), 1, '1260367 inspect must grant phy +1');
  assert.ok(world.get(1260367).content.includes('（体质-5，等级+1）') && !world.get(1260367).content.includes('体质-10'), '1260367 text must match mag -5 / phy +1');
  assert.equal(world.get(1260368).deltaByKey('mag'), 0, '1260368 leave branch must have no mag cost');
  assert.equal(world.get(1260368).deltaByKey('phy'), 0, '1260368 leave branch must have no phy change');
  assert.ok(world.get(1260368).content.includes('这牌子肯定是骗人的') && !world.get(1260368).content.includes('第三个'), '1260368 must replace the antecedent-less 第三个 wording');
  assert.equal(world.get(1260368).jump, '1260005', '1260368 jump must stay 1260005');
  assert.equal(world.get(1260368).deltaByKey('lick'), -20, '1260368 lick cost must stay -20');
  // Round-11: 1302114 bracket must cover both wit+3 and phy+1 (等级+1)
  assert.ok(world.get(1302114).content.includes('【智慧+3，等级+1】') && world.get(1302114).deltaByKey('wit') === 3 && world.get(1302114).deltaByKey('phy') === 1, '1302114 bracket text must match wit+3 and phy+1');
  assert.ok(world.get(1302114).content.includes('压得死死的') && world.get(1302114).content.includes('领悟得很快') && world.get(1302114).content.includes('根本不可能复活'), '1302114 wording fixes must be present');
  assert.ok(world.get(1302308).content.includes('捆得严严实实') && world.get(1302308).content.includes('赶了过来'), '1302308 wording fixes must be present');
  assert.ok(world.get(1230330).content.includes('一棵梧桐树'), '1230330 must use 一棵梧桐树');
  assert.ok(world.get(1240143).content.includes('紧紧地跟在她身后'), '1240143 must use 紧紧地');
  // Typo
  assert.ok(world.get(1210196).content.includes('你的心智被寒冬腐蚀'), '1210196 must fix 你的心智被');
  assert.ok(!world.get(1210196).content.includes('你被的心智被'), '1210196 must not keep the duplicated 被 typo');
  // Scene-appropriate settlement wording + reward consistency
  for (const id of [9030268, 9030468, 9030668, 9030868]) {
    const text = world.get(id).content;
    assert.ok(!text.includes('裁判') && !text.includes('观众'), `non-academy router ${id} must not reuse tournament wording`);
  }
  for (const id of [9030269, 9030270, 9030271, 9030272, 9030469, 9030470, 9030471, 9030472,
    9030669, 9030670, 9030671, 9030672, 9030869, 9030870, 9030871, 9030872]) {
    assert.ok(!world.get(id).content.includes('这场比试'), `scene settlement ${id} must not reuse tournament wording`);
  }
  for (const id of [9030671, 9030672, 9030871, 9030872]) {
    assert.equal(world.get(id).deltaByKey('phy'), 2, `${id} raid win must grant phy+2`);
    assert.equal(world.get(id).deltaByKey('charm'), 2, `${id} raid win must grant charm+2`);
  }
  // 1220192 is a child of 1220190 (yes -> 1220192, no -> 1220191)
  assert.equal(String(world.get(1220192).pid), '1220190', '1220192 pid must match its parent 1220190');
  // Latent 9103 self-delete on unreachable 4th-score academy outcomes
  for (const id of [9030008, 9030016, 9030027, 9030035, 9030046, 9030054]) {
    const rec = world.get(id);
    assert.equal(rec.talentId, 9103, `${id} must keep its 9103 score gate`);
    assert.equal(rec.deltalent, 0, `${id} must not self-delete 9103`);
    assert.equal(Number(rec.row[F.istalent_id] || 0), 0, `${id} must not re-grant 9103`);
    assert.equal(Number(adds.get(id).deltalent || 0), 0);
    assert.equal(Number(adds.get(id).istalent_id || 0), 0);
  }
  // 1303719 profession coverage: profession 0..6 all resolve to a real branch (no dead-end fallback)
  assert.equal(world.get(1303719).jump, '1303720,1303721,1303722,1303723,1303724,1303760,1303761');
  assert.equal(Number(patches.get(1303724).weight), 10, '1303724 (profession 5) must be enabled');
  assert.equal(world.get(1303724).weight, 10);
  assert.equal(Number(adds.get(1303760).isprofession), 6, '1303760 must cover profession 6');
  assert.ok(adds.has(1303761), '1303761 fallback branch must exist');
  for (const [profession, expect] of [[0, 1303761], [1, 1303720], [2, 1303721], [5, 1303724], [6, 1303760]]) {
    const s = new Session(world, {}, 3);
    s.year = 30;
    s.profession = profession;
    s.rng = () => 0;
    assert.ok(s.enter(world.get(1303719), 0));
    assert.ok(s.proceed());
    assert.equal(currentId(s), expect, `1303719 with profession ${profession} must resolve to ${expect}`);
    assert.ok(!String(s.current.content).startsWith('事件目标不可用'));
  }
}

// Round-3 marker closure: route/gate markers have both a grant and a read in the merged world;
// 9950-9952 remain record-only markers (granted, never read as a gate).
{
  const F = ctx.window.IsekaiCore.F;
  const all = [...world.events.values()];
  const granted = new Set(all.map((e) => Number(e.row[F.istalent_id] || 0)).filter((n) => n > 0));
  const read = new Set(all.map((e) => Number(e.row[F.talent_id] || 0)).filter((n) => n > 0));
  for (const marker of [202, 203, 204, 205, 229, 248, 9953, 9954, 9955, 9956, 9960, 9968]) {
    assert.ok(granted.has(marker), `marker ${marker} must be granted by at least one event`);
    assert.ok(read.has(marker), `marker ${marker} must be read by at least one event`);
  }
  for (const marker of [9950, 9951, 9952, 212, 215, 218, 225, 236, 241, 249]) {
    assert.ok(granted.has(marker), `record marker ${marker} must be granted`);
    assert.ok(!read.has(marker), `record marker ${marker} must stay record-only`);
  }
}
// Long-line milestone outcomes and line arcs grant modest role-relevant growth.
const growthAttrs = ['str', 'wit', 'mag', 'fam', 'phy', 'agi', 'charm'];
const hasGrowth = (e) => growthAttrs.some((k) => Number(e[k]) > 0);
const milestoneGrowthIds = [9021010, 9021020, 9021030, 9021040, 9021110, 9021120, 9021210, 9021220, 9021230,
  9021310, 9021320, 9021330, 9021410, 9021420, 9021430, 9021510, 9021520, 9021530, 9021610, 9021620, 9021630,
  9021710, 9021720, 9021730, 9021810, 9021820, 9021830];
for (const ms of milestoneGrowthIds) {
  for (const branchId of [ms + 1, ms + 2]) {
    const branch = disciplineEvents.get(branchId);
    assert.ok(branch, `missing milestone branch ${branchId}`);
    assert.ok(hasGrowth(branch), `milestone branch ${branchId} must grant modest attribute growth`);
    assert.ok(!(Number(branch.lick) > 0), `milestone branch ${branchId} must not grant lick growth`);
  }
}
for (const convId of [9021013, 9021113, 9021213, 9021313, 9021413, 9021513, 9021613, 9021713, 9021813]) {
  assert.ok(hasGrowth(disciplineEvents.get(convId)), `milestone convergence ${convId} must grant attribute growth`);
}
for (const base of [9021000, 9021100, 9021200, 9021300, 9021400, 9021500, 9021600, 9021700, 9021800]) {
  for (const off of [1, 2, 3, 4, 5, 6]) {
    const e = disciplineEvents.get(base + off);
    assert.ok(e, `missing long-line arc event ${base + off}`);
    assert.ok(hasGrowth(e), `long-line arc event ${base + off} must grant modest attribute growth`);
    assert.ok(!(Number(e.lick) > 0), `long-line arc event ${base + off} must not grant lick growth`);
  }
}
// 66-329 annual fillers give small role-coherent growth every year.
for (const [id, key, value] of [[9020004, 'phy', 1], [9020005, 'mag', 1], [9022050, 'phy', 1], [9022051, 'wit', 1]]) {
  const e = disciplineEvents.get(id);
  assert.equal(Number(e[key]), value, `annual filler ${id} must grant ${key}+${value}`);
  assert.ok(hasGrowth(e));
}

// Generic breakthrough gates: exact thresholds, success events, pay-cost fallbacks.
const genericTrials = [
  { gate: 9022000, year: 70, hub: 9022066, fallback: 9022067, pay: 9022068, success: 9022001, threshold: 30, grant: 9950, cost: { phy: -3, mag: -2 }, jump: '9022057', beforeMarkers: [9906] },
  { gate: 9022010, year: 110, hub: 9022069, fallback: 9022071, pay: 9022072, success: 9022011, threshold: 45, grant: 9951, cost: { phy: -4, mag: -3 }, jump: '9022050', beforeMarkers: [9906, 9950, 9956] },
  { gate: 9022020, year: 180, hub: 9022073, fallback: 9022075, pay: 9022076, success: 9022021, threshold: 75, grant: 9952, cost: { phy: -5, mag: -4, str: -2 }, jump: '9022050', beforeMarkers: [9906, 9950, 9951, 9956] },
  { gate: 9022030, year: 250, hub: 9022077, fallback: 9022079, pay: 9022080, success: 9022031, threshold: 100, grant: 9953, cost: { phy: -6, mag: -5, fam: -3 }, jump: '9022050', beforeMarkers: [9906, 9950, 9951, 9952, 9956] },
  { gate: 9022040, year: 329, hub: 9022081, fallback: 9022082, pay: 9022083, success: 9022041, threshold: 140, grant: 9954, cost: { phy: -8, mag: -6 }, jump: '9020010', beforeMarkers: [9906, 9950, 9951, 9952, 9953, 9956] },
];
assert.ok(disciplineEvents.get(9022030).content.includes('修为≥100'), '9022030 gate text must state phy>=100');
assert.ok(disciplineEvents.get(9022040).content.includes('修为≥140'), '9022040 gate text must state phy>=140');
const payEvents = new Set();
for (const t of genericTrials) {
  const gate = disciplineEvents.get(t.gate);
  const success = disciplineEvents.get(t.success);
  const hub = disciplineEvents.get(t.hub);
  const fallback = disciplineEvents.get(t.fallback);
  const pay = disciplineEvents.get(t.pay);
  assert.ok(gate && success && hub && fallback && pay, `missing generic breakthrough node for ${t.gate}`);
  assert.equal(success.isphy, t.threshold, `generic success ${t.success} must require phy>=${t.threshold}`);
  assert.equal(success.weight, 2147483647, `generic success ${t.success} must use INT_MAX so the w1 fallback cannot leak at max roll`);
  assert.equal(success.istalent_id, t.grant);
  assert.equal(success.jump, t.jump);
  assert.equal(hub.ismain, 2, `generic hub ${t.hub} must auto-route`);
  assert.equal(hub.jump, `${t.success},${t.fallback}`, `generic hub ${t.hub} must offer success/fallback`);
  assert.ok(gate.yes.endsWith(`-${t.hub}`), `generic gate ${t.gate} yes must enter hub ${t.hub}`);
  assert.ok(gate.no.endsWith('-9020009'), `generic gate ${t.gate} no must retire`);
  assert.ok(fallback.yes.endsWith(`-${t.pay}`) && fallback.no.endsWith('-9020009'), `fallback ${t.fallback} must offer pay/retire`);
  assert.equal(pay.istalent_id, t.grant);
  assert.equal(pay.jump, t.jump);
  for (const [k, v] of Object.entries(t.cost)) assert.equal(pay[k], v, `pay event ${t.pay} must cost ${k}${v}`);
  payEvents.add(t.pay);

  // At the exact threshold the success event is selected without a cost.
  const ok = checkpointAttrs(t.gate, t.year, 0, t.beforeMarkers, { phy: t.threshold, mag: 10 });
  assert.ok(ok.choose(true));
  assert.equal(currentId(ok), t.success, `gate ${t.gate} at phy=${t.threshold} must route to success ${t.success}`);
  assert.ok(ok.hasTalent(t.grant));
  const successMagReward = t.gate === 9022040 ? 0 : 1;
  assert.equal(ok.attrs.mag, 10 + successMagReward,
    `success ${t.success} should not charge a cost (only its listed reward)`);

  // Below the threshold the fallback is selected; refusal retires, paying costs attrs and passes.
  const refuse = checkpointAttrs(t.gate, t.year, 0, t.beforeMarkers, { phy: t.threshold - 1, mag: 10, str: 10, fam: 10 });
  assert.ok(refuse.choose(true));
  assert.equal(currentId(refuse), t.fallback, `gate ${t.gate} below threshold must route to fallback ${t.fallback}`);
  assert.ok(!refuse.hasTalent(t.grant));
  assert.ok(refuse.choose(false));
  assert.equal(currentId(refuse), 9020009);
  assert.equal(refuse.proceed(), false);
  assert.equal(refuse.finished, true);

  const paid = checkpointAttrs(t.gate, t.year, 0, t.beforeMarkers, { phy: t.threshold - 1, mag: 10, str: 10, fam: 10 });
  assert.ok(paid.choose(true));
  assert.equal(currentId(paid), t.fallback);
  assert.ok(paid.choose(true));
  assert.equal(currentId(paid), t.pay, `fallback ${t.fallback} yes must enter pay event ${t.pay}`);
  assert.ok(paid.hasTalent(t.grant), `pay event ${t.pay} must still grant ${t.grant}`);
  assert.equal(paid.attrs.phy, t.threshold - 1 + t.cost.phy);
  assert.equal(paid.attrs.mag, 10 + t.cost.mag);
  if (t.cost.str) assert.equal(paid.attrs.str, 10 + t.cost.str);
  if (t.cost.fam) assert.equal(paid.attrs.fam, 10 + t.cost.fam);
  assert.equal(paid.current.jump, t.jump);
  if (t.jump === '9020010') {
    assert.ok(paid.proceed());
    assert.equal(currentId(paid), 9020010);
    assert.ok(paid.hasTalent(9954));
  } else {
    for (let guard = 0; currentId(paid) !== 9022050 && guard < 5; guard++) paid.proceed();
    assert.equal(currentId(paid), 9022050, `pay event ${t.pay} must return to the annual pool`);
    if (t.gate === 9022000) assert.ok(paid.hasTalent(9956), 'generic 70 fallback must still unlock path marker 9956');
  }
}
assert.equal(payEvents.size, 5);

// Discipline path 110 gates: primary attribute per discipline, with fallback pay/retire.
const discipline110 = [
  [9901, 'wit', 68, 9020106],
  [9902, 'wit', 64, 9020208],
  [9903, 'mag', 26, 9020306],
  [9904, 'str', 22, 9020408],
  [9905, 'agi', 12, 9020508],
];
for (const [marker, attrKey, threshold, successId] of discipline110) {
  const success = disciplineEvents.get(successId);
  assert.equal(success['is' + attrKey], threshold, `discipline trial ${successId} must require ${attrKey}>=${threshold}`);
  assert.equal(success.weight, 2147483647, `discipline trial ${successId} must use INT_MAX so the w1 fallback cannot leak at max roll`);
  assert.ok(success.jump === '9022059');
  // Below threshold -> fallback 9022084 -> pay 9022093 or retire.
  const zero = { wit: 0, mag: 0, str: 0, agi: 0, phy: 10 };
  const low = checkpointAttrs(9020003, 110, 0, [marker, 9906, 9950], zero);
  assert.ok(low.choose(true));
  assert.equal(currentId(low), 9020007);
  assert.ok(low.proceed());
  assert.equal(currentId(low), 9022084, `discipline ${marker} below ${attrKey} ${threshold} must hit fallback 9022084`);
  assert.ok(!low.hasTalent(9951));
  assert.ok(low.choose(false));
  assert.equal(currentId(low), 9020009);
  assert.equal(low.proceed(), false);
  assert.equal(low.finished, true);

  const paidLow = checkpointAttrs(9020003, 110, 0, [marker, 9906, 9950], { wit: 0, mag: 0, str: 0, agi: 0, phy: 10 });
  assert.ok(paidLow.choose(true));
  assert.ok(paidLow.proceed());
  assert.equal(currentId(paidLow), 9022084);
  assert.ok(paidLow.choose(true));
  assert.equal(currentId(paidLow), 9022093, 'discipline 110 fallback pay must enter 9022093');
  assert.ok(paidLow.hasTalent(9951));
  assert.equal(paidLow.attrs.phy, 6);
  assert.equal(paidLow.attrs.mag, -3);
  assert.ok(paidLow.proceed());
  assert.equal(currentId(paidLow), 9022059);
  assert.ok(paidLow.hasTalent(9955));
  assert.ok(paidLow.proceed());
  assert.equal(currentId(paidLow), 9022050);

  // At threshold the per-discipline trial succeeds and grants 9951.
  const passAttrs = { wit: 0, mag: 0, str: 0, agi: 0, phy: 0 };
  passAttrs[attrKey] = threshold;
  const ok = checkpointAttrs(9020003, 110, 0, [marker, 9906, 9950], passAttrs);
  assert.ok(ok.choose(true));
  assert.ok(ok.proceed());
  assert.equal(currentId(ok), successId, `discipline ${marker} at ${attrKey}=${threshold} must enter trial ${successId}`);
  assert.ok(ok.hasTalent(9951));
  assert.ok(ok.proceed());
  assert.equal(currentId(ok), 9022059);
  assert.ok(ok.proceed());
  assert.equal(currentId(ok), 9022050);
}
assert.ok(disciplineEvents.get(9020007).jump.endsWith(',9022084'), 'discipline 110 hub 9020007 must include fallback 9022084');

// Discipline 180 / 250 / 329 gates (round-3 P1-5): phy thresholds raised to 80/115/160 so
// they bind at measured natural phy (180: 60-109 med 83; 250: 89-144 med 122; 328: 119-196 med 168),
// while still staying below the generic 100/140 route and keeping pay/retire fallbacks.
assert.ok(disciplineEvents.get(9022005).content.includes('修为≥80'), '9022005 must state discipline 180 gate 修为≥80');
assert.ok(disciplineEvents.get(9022006).content.includes('修为≥115'), '9022006 must state discipline 250 gate 修为≥115');
assert.ok(disciplineEvents.get(9020006).content.includes('修为≥160'), '9020006 must state discipline 329 gate 修为≥160');
for (const [hubId, year, markers, threshold, successId, fallbackId, payId, jumpId, cost, followId, rewardMag] of [
  [9022005, 180, [9901, 9906, 9950, 9951, 9955], 80, 9022085, 9022086, 9022087, 9020011, { phy: -5, mag: -4, str: -2 }, 9952, 1],
  [9022006, 250, [9901, 9906, 9950, 9951, 9952, 9955], 115, 9022088, 9022089, 9022090, 9020014, { phy: -6, mag: -5, fam: -3 }, 9953, 1],
]) {
  const hub = disciplineEvents.get(hubId);
  const success = disciplineEvents.get(successId);
  assert.equal(hub.jump, `${successId},${fallbackId}`, `discipline hub ${hubId} must offer success/fallback`);
  assert.equal(success.isphy, threshold, `discipline success ${successId} must require phy>=${threshold}`);
  assert.equal(success.weight, 2147483647, `discipline success ${successId} must use INT_MAX so the w1 fallback cannot leak at max roll`);
  assert.equal(success.istalent_id, followId);
  assert.equal(success.jump, String(jumpId));
  assert.equal(success.mag, rewardMag);

  // Below threshold -> fallback -> pay or retire.
  const low = checkpointAttrs(hubId, year, 0, markers, { phy: threshold - 1, mag: 10, str: 10, fam: 10 });
  assert.ok(!low.current.hasChoice);
  assert.ok(low.proceed());
  assert.equal(currentId(low), fallbackId, `discipline hub ${hubId} below phy ${threshold} must hit fallback ${fallbackId}`);
  assert.ok(!low.hasTalent(followId));
  assert.ok(low.choose(false));
  assert.equal(currentId(low), 9020009);
  const paid = checkpointAttrs(hubId, year, 0, markers, { phy: threshold - 1, mag: 10, str: 10, fam: 10 });
  assert.ok(paid.proceed());
  assert.equal(currentId(paid), fallbackId);
  assert.ok(paid.choose(true));
  assert.equal(currentId(paid), payId);
  assert.ok(paid.hasTalent(followId));
  assert.equal(paid.attrs.phy, threshold - 1 + cost.phy);
  assert.equal(paid.attrs.mag, 10 + cost.mag);
  if (cost.str) assert.equal(paid.attrs.str, 10 + cost.str);
  if (cost.fam) assert.equal(paid.attrs.fam, 10 + cost.fam);
  assert.ok(paid.proceed());
  assert.equal(currentId(paid), jumpId);

  // At threshold success applies.
  const ok = checkpointAttrs(hubId, year, 0, markers, { phy: threshold, mag: 10 });
  assert.ok(ok.proceed());
  assert.equal(currentId(ok), successId, `discipline hub ${hubId} at phy=${threshold} must succeed`);
  assert.ok(ok.hasTalent(followId));
  assert.equal(ok.attrs.mag, 10 + rewardMag);
  assert.ok(ok.proceed());
  assert.equal(currentId(ok), jumpId);
}
// Discipline 329 finales: phy>=160, fallback 9022091 -> pay 9022092 or retire.
for (const finaleId of [9020107, 9020209, 9020307, 9020409, 9020509]) {
  const finale = disciplineEvents.get(finaleId);
  assert.equal(finale.isphy, 160, `discipline finale ${finaleId} must require phy>=160`);
  assert.equal(finale.weight, 2147483647, `discipline finale ${finaleId} must use INT_MAX so the w1 fallback cannot leak at max roll`);
  assert.equal(finale.jump, '9020010');
}
assert.ok(disciplineEvents.get(9020006).jump.endsWith(',9022091'), 'discipline 328 hub 9020006 must include fallback 9022091');
{
  const markers = [9901, 9906, 9950, 9951, 9952, 9953, 9955];
  const low = checkpointAttrs(9020006, 328, 0, markers, { phy: 159, mag: 10 });
  assert.ok(!low.current.hasChoice);
  assert.ok(low.proceed());
  assert.equal(currentId(low), 9022091, 'discipline 328 below phy 160 must hit fallback 9022091');
  assert.ok(!low.hasTalent(9954));
  assert.ok(low.choose(false));
  assert.equal(currentId(low), 9020009);
  const paid = checkpointAttrs(9020006, 328, 0, markers, { phy: 159, mag: 10 });
  assert.ok(paid.proceed());
  assert.equal(currentId(paid), 9022091);
  assert.ok(paid.choose(true));
  assert.equal(currentId(paid), 9022092);
  assert.equal(paid.attrs.phy, 151);
  assert.equal(paid.attrs.mag, 4);
  assert.ok(paid.proceed());
  assert.equal(currentId(paid), 9020010);
  assert.ok(paid.hasTalent(9954));

  const ok = checkpointAttrs(9020006, 328, 0, markers, { phy: 160, mag: 10 });
  assert.ok(ok.proceed());
  assert.equal(currentId(ok), 9020107, 'discipline 328 at phy=160 must enter finale 9020107');
  assert.ok(ok.proceed());
  assert.equal(currentId(ok), 9020010);
  assert.ok(ok.hasTalent(9954));
}

// Long-life generic growth integration: an engaged 70->329 run grows meaningfully and passes gates unaided.
{
  const growth = checkpointAttrs(9020001, 70, 0, [9906], { str: 5, wit: 30, mag: 20, fam: 1, phy: 40, agi: 5, charm: 5 });
  growth.consumed = new Set(baseRandomRoots);
  for (let steps = 0; !growth.finished && steps < 3000; steps++) {
    if (growth.current.hasChoice) growth.choose(true);
    else growth.proceed();
  }
  const visits = new Set(growth.history.map(({ id }) => Number(id)));
  for (const id of [9022001, 9022011, 9022021, 9022031, 9022041]) {
    assert.ok(visits.has(id), `growing generic run must clear gate via success event ${id}`);
  }
  for (const id of [9022067, 9022071, 9022075, 9022079, 9022082]) {
    assert.ok(!visits.has(id), `growing generic run should not need fallback ${id}`);
  }
  assert.equal(growth.year, 330);
  assert.ok(growth.attrs.phy >= 160, `long-life growth must raise phy to the final gate range (got ${growth.attrs.phy})`);
  assert.ok(growth.attrs.wit >= 90 && growth.attrs.mag >= 60, 'long-life growth must raise wit and mag meaningfully');
}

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
assert.equal(disciplineEvents.get(9023200).talent_id, 9954, '9023200 must read the 9954 final-breakthrough marker recorded by 9020010');
assert.equal(disciplineEvents.get(9023200).yes, '把它带在身上，投入最后一次撤离-9023201');
assert.equal(disciplineEvents.get(9023200).no, '封存碎石，交给教会与各地学馆共管-9023202');
assert.equal(disciplineEvents.get(9023201).istalent_id, 9963);
assert.equal(disciplineEvents.get(9023202).istalent_id, 9964);
for (const id of [9023201, 9023202]) assert.equal(disciplineEvents.get(id).jump, '9011090', `bridge ${id} must return to 9011090`);

// Phase 3 slice 2: 白洛竹/寒冬骑士 bridge (1210197 grants 9960, 1210205 -> 9023010 -> 1210206).
assert.equal(bellfallOverlay.patch.find((p) => p.id === 1210197).set.istalent_id, 9960, '1210197 must grant 9960 when the queen kills 寒冬骑士');
assert.equal(world.get(1210198).jump, '1210205', '1210198 must keep its jump');
assert.equal(world.get(1210190).talentId, 203, '1210190 must read the 203 marker granted by 1210189');
assert.ok(String(world.get(1210205).content || '').length > 0, '1210205 must keep readable text');
assert.equal(world.get(1210205).jump, '9023010', '1210205 must continue to the Bai bridge');
const baiBridge = [
  [9023010, 1210205, 248, '9023011,9023012,9023013'],
  [9023011, 9023010, 205, '1210206'],
  [9023012, 9023010, 9960, '1210206'],
  [9023013, 9023010, 9968, '1210206'],
];
for (const [id, pid, req, jump] of baiBridge) {
  const e = disciplineEvents.get(id);
  assert.ok(e, `missing Bai bridge event ${id}`);
  assert.equal(e.pid, pid, `Bai bridge ${id} must belong to ${pid}`);
  assert.equal(e.talent_id, req, `Bai bridge ${id} must require ${req}`);
  assert.equal(e.jump, jump, `Bai bridge ${id} must jump to ${jump}`);
  assert.ok(String(e.content || '').length > 10 && !String(e.content).includes('?'), `Bai bridge ${id} must have readable text`);
}
for (const id of [9023011, 9023012, 9023013]) assert.equal(disciplineEvents.get(id).istalent_id, 9961, `Bai bridge ${id} must grant 9961`);
assert.ok(!world.get(9023013).content.includes('火炼石压制') && world.get(9023013).content.includes('众人合力逼退寒冬骑士'), '9023013 must read coherently for both 202 and no-202 raid wins');
assert.ok(!world.get(1210141).content.includes('..'), '1210141 double period fixed');
assert.ok(world.get(1220135).content.includes('小心翼翼地问') && !world.get(1220135).content.includes('小心翼翼的问'), '1220135 的->地 fixed');
assert.equal(world.get(1210203).weight, 0, '1210203 remains disabled');
assert.ok(world.get(1210203).content.includes('传说之间亦有差异') && !world.get(1210203).content.includes('也亦') && !world.get(1210203).content.includes('慢慢地'), '1210203 disabled record text nits fixed');
assert.equal(world.get(1210206).deltalent, 229, '1210206 must still clear 229');
// Raid-win fallback: 9030600/9030800 wins route through 9023014 (grants 9968) into 1210205,
// so 9023010 picks 9023013 instead of falling back to the pool without clearing 229.
const raidBridge = disciplineEvents.get(9023014);
assert.ok(raidBridge, 'missing raid bridge event 9023014');
assert.equal(raidBridge.pid, 1210205);
assert.equal(raidBridge.ismain, 2);
assert.equal(raidBridge.istalent_id, 9968, '9023014 must grant raid-route marker 9968');
assert.equal(raidBridge.jump, '1210205');
assert.ok(String(raidBridge.content || '').length > 10 && !String(raidBridge.content).includes('?'));
const bellAdds = new Map(bellfallOverlay.add.map((a) => [a.id, a]));
for (const id of [9030671, 9030672, 9030871, 9030872]) {
  assert.equal(bellAdds.get(id).jump, '9023014', `raid win settlement ${id} must route through 9023014`);
}
function walkBridge(markers) {
  const s = new Session(world, {}, 3);
  s.year = 45;
  s.attrs.lick = -50;
  for (const m of [...markers, 229]) s.talentIds.add(m);
  assert.ok(s.enter(world.get(9023010), 0));
  assert.ok(s.proceed());
  const picked = currentId(s);
  assert.ok(s.proceed(), 'bridge outcome must jump to 1210206');
  assert.equal(currentId(s), 1210206);
  return { picked, has9961: s.hasTalent(9961), has229: s.hasTalent(229) };
}
assert.deepEqual(walkBridge([248, 205]), { picked: 9023011, has9961: true, has229: false });
assert.deepEqual(walkBridge([248, 9960]), { picked: 9023012, has9961: true, has229: false });
assert.deepEqual(walkBridge([248, 9968]), { picked: 9023013, has9961: true, has229: false });
// 1210201 no longer lists dead-weight 1210204; 202 holders pick 9030600 over the fallback.
assert.equal(world.get(1210201).jump, '9030600,9030800,1210202,1210203');
{
  const s = new Session(world, {}, 5);
  s.year = 45;
  s.attrs.lick = -50;
  s.talentIds.add(202);
  assert.ok(s.enter(world.get(1210201), 0));
  assert.ok(s.proceed());
  assert.equal(currentId(s), 9030600, '202 holder must enter 9030600 raid scene');
}

// Round-6 P2-1: max-roll weight regression. Every magic priority branch with an
// ungated weight-1 fallback uses INT_MAX so pickWeighted's top roll never leaks.
{
  const maxRoll = () => 0.9999999999;
  const pickAtMax = (hubId, attrs, talents) => {
    const s = new Session(world, {}, 1);
    Object.assign(s.attrs, attrs);
    s.talentIds = new Set(talents);
    s.rng = maxRoll;
    const nxt = s.pickJumpTarget(world.get(hubId));
    return nxt ? Number(nxt.id) : 0;
  };
  for (const [hubId, attrs, talents, expected] of [
    [9022066, { phy: 30 }, [], 9022001],
    [9022069, { phy: 45 }, [], 9022011],
    [9022073, { phy: 75 }, [], 9022021],
    [9022077, { phy: 100 }, [], 9022031],
    [9022081, { phy: 140 }, [], 9022041],
    [9022005, { phy: 80 }, [9955], 9022085],
    [9022006, { phy: 115 }, [9955], 9022088],
    [9020006, { phy: 160 }, [9901, 9955], 9020107],
    [9020006, { phy: 160 }, [9902, 9955], 9020209],
    [9020006, { phy: 160 }, [9903, 9955], 9020307],
    [9020006, { phy: 160 }, [9904, 9955], 9020409],
    [9020006, { phy: 160 }, [9905, 9955], 9020509],
    [9020007, { wit: 68 }, [9901], 9020106],
    [9020007, { wit: 64 }, [9902], 9020208],
    [9020007, { mag: 26 }, [9903], 9020306],
    [9020007, { str: 22 }, [9904], 9020408],
    [9020007, { agi: 12 }, [9905], 9020508],
    [1210191, {}, [202], 1210192],
    [1210201, {}, [202], 9030600],
  ]) {
    assert.equal(pickAtMax(hubId, attrs, talents), expected, `hub ${hubId} at max roll must resolve to priority branch ${expected}`);
  }
  // Without 202, 1210201 still falls back to 9030800 (w100) instead of dead-weight 1210202/1210203 (w0).
  assert.equal(pickAtMax(1210201, {}, []), 9030800, '1210201 without 202 must resolve to 9030800');
  // Terminal marker echoes (same priority/fallback pattern).
  const terminalMarkers = [9923, 9927, 9931, 9935, 9939, 9943, 9947];
  for (let k = 0; k < terminalMarkers.length; k++) {
    const hub = 9031020 + k * 3;
    const echo = hub + 1;
    const fallback = hub + 2;
    assert.equal(world.get(echo).weight, 2147483647, `terminal echo ${echo} must use INT_MAX`);
    const s = new Session(world, {}, 1);
    s.talentIds = new Set([terminalMarkers[k]]);
    s.rng = maxRoll;
    assert.equal(Number(s.pickJumpTarget(world.get(hub)).id), echo, `terminal hub ${hub} at max roll must resolve to echo ${echo}`);
    const s2 = new Session(world, {}, 1);
    s2.rng = maxRoll;
    assert.equal(Number(s2.pickJumpTarget(world.get(hub)).id), fallback, `terminal hub ${hub} without marker must resolve to fallback ${fallback}`);
  }
}

// Round-6 P2-2/P2-6: "换一个" option labels must return to 1071002 (other tasks),
// never directly accept another base bounty.
{
  for (const event of world.events.values()) {
    for (const raw of [event.yes, event.no]) {
      const label = String(raw || '');
      if (!label.startsWith('换一个-')) continue;
      const target = Number(label.slice(label.lastIndexOf('-') + 1));
      assert.equal(target, 1071002, `event ${event.id} option "${label}" must return to 1071002 (other tasks)`);
    }
  }
  for (const id of [1071065, 1071067, 1071069, 1071071, 1071073, 1071075, 1071077, 1071079, 1071081, 1071083, 1071085, 1071087]) {
    const e = world.get(id);
    assert.equal(e.yes, '换一个-1071002', `${id} 换一个 must jump to 1071002`);
    assert.ok(e.no && e.no.startsWith('接受-'), `${id} must keep its accept option`);
  }
  assert.ok(world.get(1071002).content.includes('其他任务'), '1071002 must remain the other-tasks event');
}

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
  assert.equal(e.weight, 2147483647, `terminal echo ${echo} must use INT_MAX so the w1 fallback cannot leak at max roll`);
  assert.equal(e.jump, String(next), `terminal echo ${echo} must continue to ${next}`);
  assert.ok(String(e.content || '').length > 10, `terminal echo ${echo} must have readable text`);
  assert.equal(f.talent_id, undefined, `terminal fallback ${fallback} must be ungated`);
  assert.equal(f.weight, 1, `terminal fallback ${fallback} must have weight 1`);
  assert.equal(f.jump, String(next), `terminal fallback ${fallback} must continue to ${next}`);
  assert.ok(String(f.content || '').length > 10, `terminal fallback ${fallback} must have readable text`);
}

// Phase 1B: long-life root-pool sampling, decoupled entry events, and NPC lifespan text.
const nineEntries = [9021000, 9021100, 9021200, 9021300, 9021400, 9021500, 9021600, 9021700, 9021800];
for (const id of nineEntries) {
  const e = disciplineEvents.get(id);
  assert.ok(e, `missing decoupled line entry ${id}`);
  assert.equal(e.pid, 1000001, `line entry ${id} must be sampled from the root pool`);
  assert.equal(e.branchyears, '66-329', `line entry ${id} must stay open through the long-life window`);
  assert.equal(e.ismain, 1, `line entry ${id} must be one-shot`);
  assert.ok(e.number > 0 && e.number <= 40 && e.weight > 0);
}
const longLifeMilestones = [9021010, 9021020, 9021030, 9021040, 9021110, 9021120, 9021210, 9021220, 9021230, 9021310, 9021320, 9021330, 9021410, 9021420, 9021430, 9021510, 9021520, 9021530, 9021610, 9021620, 9021630, 9021710, 9021720, 9021730, 9021810, 9021820, 9021830];
for (const id of longLifeMilestones) {
  const e = disciplineEvents.get(id);
  assert.ok(e, `missing long-life milestone ${id}`);
  assert.equal(e.pid, 1000001, `milestone ${id} must stay in the root pool`);
  const [firstYear, lastYear] = e.branchyears.split('-').map(Number);
  assert.ok(firstYear >= 66 && lastYear >= 329, `milestone ${id} must cover the long-life window`);
  assert.equal(e.ismain, 1, `milestone ${id} must remain one-shot`);
}
assert.ok(disciplineEvents.get(9021010).content.includes('延寿'), '9021010 must explain Caesar IV longevity');
assert.ok(disciplineEvents.get(9021310).content.includes('延寿') && disciplineEvents.get(9021330).content.includes('延寿'), 'east milestones must explain Queen Victoria longevity');
assert.ok(disciplineEvents.get(9021830).content.includes('赫铎') && disciplineEvents.get(9021830).content.includes('延寿'), 'holy-city milestone must explain Herto longevity');
for (const [id, word] of [[9021410, '延寿'], [9021420, '延寿'], [9021430, '延寿'], [9021511, '精灵寿数'], [9021630, '延寿'], [9021810, '延寿'], [9021220, '延寿']]) {
  assert.ok(disciplineEvents.get(id).content.includes(word), `milestone ${id} must carry its NPC lifespan clause`);
}
{
  const sampler = new Session(world, {}, 1);
  assert.ok(sampler.start(rootId));
  sampler.pool = world.poolOf(world.get(rootId));
  sampler.talentIds = new Set([9901]);
  sampler.rng = () => 0.95;
  assert.equal(Number(sampler.pickFatherEvent(30).id), 9020800, 'short side arc 9020800 must be selectable from the year-30 root pool');
}
{
  const grand = new Session(world, {}, 1);
  assert.ok(grand.start(rootId));
  grand.year = 70;
  grand.talentIds = new Set([9901, 9906]);
  grand.consumed = new Set(baseRandomRoots);
  grand.current = world.get(9020001);
  for (let steps = 0; !grand.finished && steps < 3000; steps++) {
    if (grand.current.hasChoice) grand.choose(true);
    else grand.proceed();
  }
  const visits = new Set(grand.history.map(({ id }) => Number(id)));
  for (const id of nineEntries) assert.ok(visits.has(id), `long-life root pool missed line entry ${id}`);
  for (const id of longLifeMilestones) assert.ok(visits.has(id), `long-life root pool missed milestone ${id}`);
  for (const pair of [[9021000, 9021200], [9021100, 9021300], [9021500, 9021600]]) {
    assert.ok(visits.has(pair[0]) && visits.has(pair[1]), `single life must open both formerly shared-anchor lines ${pair.join('/')}`);
  }
  assert.equal(grand.year, 330);
  assert.equal(grand.finished, true);
}

// Round-7 audit fixes: base typos, pronoun, no-202 fallback win text, weight leak guards, redundant branchyears.
{
  assert.ok(world.get(1001204).content.includes('施舍了两枚') && !world.get(1001204).content.includes('施舍了了'), '1001204 typo fixed');
  assert.ok(world.get(1303391).content.includes('回家的船票') && !world.get(1303391).content.includes('的的'), '1303391 typo fixed');
  assert.ok(world.get(1303804).content.includes('她师傅') && !world.get(1303804).content.includes('他师傅'), '1303804 pronoun fixed for 艾洛儿');
  for (const id of [9030871, 9030872]) {
    const c = String(world.get(id).content || '');
    assert.ok(!c.includes('火炼石持有者') && c.includes('逼退了寒冬骑士'), `${id} no-202 fallback win text must not mention a firestone holder`);
  }
  assert.equal(world.get(1200004).weight, 2147483647, '1200004 weight must be INT_MAX to stop max-roll leak');
  assert.equal(world.get(1303805).weight, 2147483647, '1303805 weight must be INT_MAX to stop max-roll leak');
  assert.equal(world.get(1050042).years, 61);
  assert.equal(world.get(1050042).branchyears, '', '1050042 redundant branchyears cleared');
  // All-event double-particle scan: only legitimate 目的/了了分明 forms may remain.
  for (const event of world.events.values()) {
    const text = `${event.content || ''} ${event.yes || ''} ${event.no || ''}`;
    for (const token of ['的的', '了了']) {
      let idx = text.indexOf(token);
      while (idx >= 0) {
        const prev = idx > 0 ? text[idx - 1] : '';
        const legit = (token === '的的' && prev === '目') || (token === '了了' && text.slice(idx, idx + 4) === '了了分明');
        assert.ok(legit, `event ${event.id} still contains double particle ${token}`);
        idx = text.indexOf(token, idx + token.length);
      }
    }
  }
  // Dead pools / placeholders remain weight-0 / documented records.
  for (const [pid, ids] of [[1050212, [1050217, 1050218, 1050219]], [1050221, [1050226, 1050227, 1050228]]]) {
    const pool = world.pools.get(String(pid)) || [];
    for (const id of ids) {
      assert.ok(pool.some((r) => Number(r.id) === id), `${pid} pool must keep ${id}`);
      assert.ok(world.get(id).weight < 1, `${id} stays weight 0 dead-pool record`);
    }
  }
  for (let id = 1001042; id <= 1001045; id++) assert.ok(world.get(id).content.includes('——预留'), `${id} placeholder record stays`);
  for (const id of [1210211, 1210213]) assert.ok(/消耗体力/.test(String(world.get(id).content || '')), `${id} body-only cost note stays`);
}

// Terminology rule (2026-12-27, clarified): only 中央大陆/教会体系 (incl. 职业鉴定所/教会文书/official titles)
// calls the occupation 魔法师; the other four continents call it 法师. Ordinary compounds (魔法, 法师塔, 法师学徒,
// 大法师, 亡灵法师, 勇者法师 ...) and existing character titles are NOT mechanically replaced.
// 1260002 is the one in-world event that explains the distinction, so it legitimately contains both terms.
{
  const isCentralContext = (id) => (id >= 1260000 && id <= 1260999)
    || (id >= 9021200 && id <= 9021232) || (id >= 9021800 && id <= 9021832)
    || (id >= 1100100 && id <= 1100115) || id === 1101151
    || [1050221, 1050222, 1050223, 1260001, 1260002, 1260003, 1260004].includes(id);
  const stripShiFa = (s) => String(s || '').replace(/施法/g, '');
  for (const event of world.events.values()) {
    const id = Number(event.id);
    const text = `${event.content || ''} ${event.yes || ''} ${event.no || ''}`;
    const plain = stripShiFa(text);
    const withoutMage = plain.replace(/魔法师/g, '');
    if (isCentralContext(id)) {
      if (id !== 1260002) assert.ok(!withoutMage.includes('法师'), `central/Church event ${id} must call the occupation 魔法师, not 法师`);
    } else {
      assert.ok(!plain.includes('魔法师'), `non-central event ${id} must call the occupation 法师, not 魔法师`);
    }
    for (const banned of ['职业所', '作者目前只开放', '骷髅魔法师', '法师执照']) {
      assert.ok(!text.includes(banned), `event ${id} still contains retired/unified term ${banned}`);
    }
  }
  const explain = String(world.get(1260002).content || '');
  assert.ok(explain.includes('魔法师') && explain.includes('法师'), '1260002 must explain 魔法师 (central/Church) vs 法师 (other continents)');
  for (const id of [1100110, 1100111, 1100112, 1100113]) {
    const c = String(world.get(id).content || '');
    assert.ok(c.includes('职业鉴定所') && !c.includes('小姐姐'), `career office event ${id} must use 职业鉴定所 without 小姐姐`);
  }
  for (const id of [1100104, 1100111, 1100112, 1100113, 1100115, 1101151, 1100114]) {
    const c = String(world.get(id).content || '');
    assert.ok(c.includes('魔法师') && !stripShiFa(c).replace(/魔法师/g, '').includes('法师'), `central career/Church event ${id} must use 魔法师`);
  }
  for (const id of [1001115, 1000027, 1000406, 1000420, 1000605, 1000606, 1200009, 1200011, 1202179, 1210101, 1301403, 1302107, 1800701, 1800721, 1800765]) {
    const c = String(world.get(id).content || '');
    assert.ok(!stripShiFa(c).includes('魔法师') && c.includes('法师'), `base event ${id} must be unified to 法师`);
  }
  assert.ok(String(world.get(1800701).content).includes('骷髅法师') && String(world.get(1800721).content).includes('骷髅法师'), 'skeleton battle chain must use 骷髅法师');
  assert.ok(String(world.get(1100112).content).includes('游侠') && String(world.get(1100113).content).includes('刺客'), '1100112/1100113 must keep the ranger/assassin joke in-world');
  // Ordinary compounds / existing titles are deliberately left alone.
  for (const [id, word] of [[1000050, '法师塔'], [1210019, '大法师'], [1000710, '亡灵法师'], [1230030, '勇者法师'], [1000044, '法师'], [1303829, '黄金高级法师']]) {
    assert.ok(String(world.get(id).content || '').includes(word), `existing title/compound ${word} in ${id} must stay untouched`);
  }
  // Content-only overlay patches on base events with legacy w999999 leaks must not touch weight/jump.
  for (const id of [1301403, 1800701, 1800706, 1800708, 1800718]) {
    const patches = bellfallOverlay.patch.filter((p) => p.id === id);
    assert.ok(patches.length > 0 && patches.every((p) => Object.keys(p.set).every((k) => ['content', 'yes', 'no'].includes(k))), `contentOnlyOverlayIds event ${id} must only patch text fields`);
  }
}

// Author labeling: all overlay-added (newly authored) events use 大肥鱼; base event authors stay untouched.
for (const [source, events] of [['magic-bellfall add', bellfallOverlay.add], ['magic-disciplines add', disciplineOverlay.add]]) {
  for (const event of events) assert.equal(event.author, '大肥鱼', `${source} event ${event.id} must be authored by 大肥鱼`);
}
for (const [source, patches] of [['magic-bellfall patch', bellfallOverlay.patch], ['magic-disciplines patch', disciplineOverlay.patch]]) {
  for (const patch of patches) assert.ok(!('author' in (patch.set || {})), `${source} ${patch.id} must not override the original author`);
}
{
  const baseRaw = JSON.parse(fs.readFileSync(new URL('../data/fdd8e736__blob0__0.json', import.meta.url), 'utf8'));
  assert.equal(baseRaw.filter((e) => e.author === '大肥鱼').length, 0, 'base events must keep their original authors');
}
console.log('PASS magic Bellfall: five discipline paths, three wizard side stories, six world arcs, eight childhood choices, 32 late paths, retirement, base canon cleanup, seven five-continent/country long lines, breakthrough lifespan trials + Phase 4 attribute/gate/pay-cost balance, Phase 1B long-life root-pool sampling, P2 bridges, Bai Luozhu/winter knight bridge, Hedie archive bridge, Luoti chain bridge, terminal epilogues, and 大肥鱼 author labeling');
