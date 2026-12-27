// Verify docs/magic-regions/*.md and cross-doc/world invariants:
// 1) every backticked numeric event id exists in the merged magic world;
// 2) every region doc covers all overlay long-line event ids for its continent;
// 3) README links all five region docs;
// 4) anchors/entries/wrappers/scene ranges/balance numbers/title & canon wording stay in sync;
// 5) round-4 claims (no-school fallback, 62 vs 250 canon, five-continent geography, Luoben pool,
//    no-202 fallback, year gates, reward alignment, record-only markers) stay pinned to data.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const ctx = vm.createContext({ window: {} });
for (const path of ['data/magic.js', 'core/engine/engine-core.js']) {
  vm.runInContext(fs.readFileSync(new URL('../web/' + path, import.meta.url), 'utf8'), ctx);
}
const { World } = ctx.window.IsekaiCore;
const world = new World(ctx.window.__WORLD_MAGIC__);
const exists = (id) => world.events.has(Number(id)) || world.events.has(String(id));

const DIR = new URL('../docs/magic-regions/', import.meta.url);
const DOCS = new URL('../docs/', import.meta.url);
const block = (start) => [0, 1, 2, 3, 4, 5, 6, 10, 11, 12, 13, 20, 21, 22, 30, 31, 32].map((n) => start + n);
const docs = [
  {
    file: 'central-continent.md', name: '中央大陆', ids: [...block(9021200), ...block(9021800)],
    claims: ['250 岁 `9020014` 才确认密磐=欧若拉', '还不能证明那座要塞去了哪里', '`9021813` | 汇合结局，接罗缇链环桥接 | jump `9023300`', '330 岁终章', '61 岁病案调查（`1050041` 为 60 岁入口）', '| `9011080`–`9011082` | 62 岁 |', '| `9011090` | 330 岁 |', '罗缇的后继者', '旧伤已贯通舰体', '舰体已无法安全降落', '| `9011100` | 330 岁 |', '| `9011120`–`9011122` | 330 岁尾声 |', '是帝国童年港口两座钟，无罗缇', '已改写为静修院战争兵器口径', '职业鉴定所与教会文书统一用“魔法师”', '60–62 岁病案 `1050041`（60 岁入口）、`9011071`–`9011076`（61 岁）、`9011080`（62 岁）；330 岁终章 `9011100`、`9011120`'],
    bannedExtra: ['**待清理**', '| `9021813` | 汇合结局 | jump `1055000` |', '`9011230`–`9011232`、`9020014` |', '城镇中心巨大天使雕像', '你触摸“天使的战斗傀儡”', '| `9011090` | 62 岁 |', '| `9011091` | 62 岁 |', '| `9011100` | 63 岁 |', '| `9011110` | 64 岁 |', '| `9011120`–`9011122` | 65 岁尾声 |', '**62–65 岁**', '59 岁病案入口', '| `9011080`–`9011082` | 60 岁 |', '62 岁 `9011080`–`9011082`（密磐=欧若拉）', '证实密磐与欧若拉同一舰体编号', '59 岁病案 `9011071`–`9011076`、`9011080`、`9011100`、`9011120`', '最老裂缝贯穿舰梁', '有能撤离的日期', '断成两截', '罗缇拿出历年裂缝图'],
  },
  {
    file: 'north-continent.md', name: '北大陆', ids: [9021000, 9021001, 9021002, 9021003, 9021004, 9021005, 9021006, 9021010, 9021011, 9021012, 9021013, 9021020, 9021021, 9021022, 9021030, 9021031, 9021032, 9021040, 9021041, 9021042],
    claims: ['无新路线标记', '`9021041` | 分支，给属性（`mag+1`/`charm+1`，无新标记）', '`9021042` | 分支，给属性（`fam+1`/`phy+1`，无新标记）', '`9011074`–`9011076` 病案支线', '详见南陆分册 2.4/3.3'],
    bannedExtra: ['grant `9915`', '`1001212`? 否', '_tmp/magic-arcs', '**待清理**'],
  },
  {
    file: 'south-continent.md', name: '南大陆', ids: [9021100, 9021101, 9021102, 9021103, 9021104, 9021105, 9021106, 9021110, 9021111, 9021112, 9021113, 9021120, 9021121, 9021122, ...block(9021700)],
    claims: ['47 个子事件', '`1220035`–`1220042`', 'w200（原 999999，已下调让池内事件可达）', '池内 `1220028`–`1220042` 权重均为 10', '只有押运官与议会抄件，无罗缇', '被前哨军和巫师的人抓住', '声称要用来解封魔王', '被前哨军扔到了这里', '全部改写为可读见闻（w10，已加入 `1220005` jump', '`1220142`（不要求 `207`，置 site=22）', '`1220170`（w120）→`1220175`（置 site=23）', '`1220142` 146 人、`1220170`/`1220175` 各 71 人', '合计 119 次（46 人生）', '`1220142` 52 人、`1220175` 29 人、第三层见闻 34 次', '胜 179（55.2%）/负 145（44.8%）', '407/407'],
    bannedExtra: ['**待清理**', '39 个子事件', '跳转 39 个子事件', 'w999999 | 你度过了在地牢中的一年', '`9021702` 押运官/议会抄件（罗本岛账目）', 'w1，均从 `1220005` 池可达', '七条第三层占位改写成可读见闻（w1）', '62.7', '37.3', '59.1%', '40.9%', '自然胜 62.7%', '不可达占位', '第三层 site=23 为高门槛低概率', '131 人', '各 70 人', '82 次', '胜 193（65.2%）/负 103（34.8%）', '296 人', '386/386', '54 人', '32 人', '149 人', '各 74 人', '123 次', '49 人生', '51 人', '28 人', '33 次', '326 人', '106/326', '32.5%', '39.0%', '185（56.7%）'],
  },
  {
    file: 'west-continent.md', name: '西大陆', ids: [...block(9021500), ...block(9021600)],
    claims: ['49 个子事件', '| `1210194` | jump `9030400` |', '| `1210201` | jump `9030600,9030800,1210202,1210203`', '| `1210205` | jump `9023010`，grant `248` |', '`1210207`（w1，无 `202` 兜底）', '世界有五块大陆', '战报称难民背后是一支由魔将带领的魔族大军', '因魔物与战乱的缘故', '无 202 警告与退路', '904 人抵达 `1210180`', '720/129/55（79.6%/14.3%/6.1%）', '134 人进入、强攻 38/134（28.4%）/稳守 64/134（47.8%）、选能赢姿态胜 73（54.5%）/负 61（45.5%）', '实测 55 人进入、强攻 14/55（25.5%）/稳守 21/55（38.2%）、选能赢姿态胜 28，50.9%', '强攻 6/39、75/197，稳守 8/39、24/197，选能赢姿态胜 13/39、87/197', '`1210207`→`1210189`（授 `203`）→`1210190`（授 `204`）→`1210206`'],
    bannedExtra: ['**待清理**', '| `1210194` | jump `1801701` |', '（48 个子事件）', '旧四陆说法', '世界有四片大陆', '| `1210201` | →`1210202`/`1210203`/`1210204` |', '| `1210205` | jump `1210206`，grant `248` |', '背后是“魔将带领的魔族大军”', '旧“四片大陆”口径', '自然 463 名触发者', '367/71/25', '79.3%/15.3%/5.4%', '约占触发者 5.4%', '胜率约 54.8%', '背起勇者退下山道→`1210187`', '`1210207`→`1210187`', '851 人进入', '460（54.1%）', '391（45.9%）', '`phy` 5–27', '`phy` 5–27 中位 16', '905 人抵达', '721/130/54', '79.7%/14.4%/6.0%', '72.1%/13.0%/5.4%', '54 人约占触发者 6.0%', '12/134', '9.0%', '77/134', '57.5%', '42.5%', '1.8%', '27/55', '49.1%', '1/8', '3/52', '胜 3/52', '24/16', '38/30', '44/36'],
  },
  {
    file: 'east-continent.md', name: '东大陆', ids: [...block(9021300), ...block(9021400)],
    claims: ['学院法师', '王立学院法师', '王立学院拨银补偿', '60–61 岁病案', '61–62 岁', '250 岁 `9020014` 才确认密磐=欧若拉', '从王立学院借来了旧案卷', '证明这些古兽是被人驱赶致死，与任何诅咒都无关', '已补为完整结果'],
    bannedExtra: ['**待清理**', '勇者法师', '向王立学院勇者法师借旧案卷', '骨缝嵌着东陆商盟猎具', '骨缝嵌商盟猎具', '猎户生计先断，林边村镇需安置', '59 岁病案', '59 岁王宫病案', '60 岁 | 埃德蒙复算时刻', '`9011061`? 否', '旧“魔王”措辞'],
  },
];

// ---- merged world invariants: round-4 data pins ----
assert.equal(world.events.size, 6912, 'merged magic event count must stay 6,912');
const nineEntries = [9021000, 9021100, 9021200, 9021300, 9021400, 9021500, 9021600, 9021700, 9021800];
for (const id of nineEntries) {
  const e = world.get(id);
  assert.ok(e, `entry ${id} missing`);
  assert.equal(String(e.pid), '1000001', `entry ${id} must be independently sampled from the root pool`);
  assert.equal(e.branchyears, '66-329', `entry ${id} must open across 66-329`);
  assert.equal(e.number, 35, `entry ${id} must use trigger number 35`);
  assert.equal(e.ismain, 1, `entry ${id} must be one-shot`);
  assert.ok(e.weight === 1 || e.weight === 2, `entry ${id} must keep weight 1 or 2`);
}
for (const [anchor, wrap, targets, weight] of [
  [1050033, 9022060, [9021000, 9021200], 3],
  [1050034, 9022061, [9021700], 1],
  [1050035, 9022062, [9021100, 9021300], 3],
  [1050036, 9022063, [9021400], 1],
  [1050037, 9022064, [9021500, 9021600], 3],
  [1050039, 9022065, [9021800], 2],
]) {
  const a = world.get(anchor);
  const w = world.get(wrap);
  assert.ok(a && w, `anchor ${anchor} / wrapper ${wrap} missing`);
  assert.ok(a.jump.split(',').includes(String(wrap)), `anchor ${anchor} jump must include wrapper ${wrap}`);
  assert.equal(w.years, -1, `wrapper ${wrap} must cancel the anchor year (years=-1)`);
  assert.equal(w.weight, weight, `wrapper ${wrap} weight must be ${weight}`);
  assert.equal(w.ismain, 2, `wrapper ${wrap} must auto-continue`);
  assert.equal(w.jump, targets.join(','), `wrapper ${wrap} must forward to ${targets.join(',')}`);
}
assert.equal(String(world.get(1050038).jump), '9020104,9020206,9020304,9020406,9020506', '1050038 must keep the five discipline entries');
for (const [lo, hi] of [[9030200, 9030272], [9030400, 9030472], [9030600, 9030672], [9030800, 9030872]]) {
  assert.ok(world.get(lo) && world.get(hi), `scene range ${lo}-${hi} endpoints must exist`);
  assert.ok(!world.get(hi + 1), `scene range must end at ${hi}`);
}
assert.ok(world.get(9023013) && world.get(9023014), 'world-tree raid bridge events 9023013/9023014 must exist');
assert.equal(world.get(1210190).talentId, 203, '1210190 must read 203');
assert.equal(world.get(9023200).talentId, 9954, '9023200 must read 9954');
assert.equal(String(world.get(9020011).pid), '9022085', '9020011 family pid must be 9022085');
assert.equal(String(world.get(9020014).pid), '9022088', '9020014 family pid must be 9022088');

// Round-4 data pins mirrored by the docs (updated by round-5 where noted).
assert.equal(world.get(9020301).jump, '9020311,9020312,9020314,9020315,9020316', '9020301 must include no-school fallback 9020316');
const fallback316 = world.get(9020316);
assert.ok(fallback316 && fallback316.talentId === 0 && fallback316.jump === '9020302', '9020316 must be unconditional fallback to 9020302');
assert.ok(String(fallback316.content).includes('旁听名册') && String(fallback316.content).includes('交回') && String(fallback316.content).includes('旧凭证'), '9020316 must describe returning the listener roster/old credential');
assert.notEqual(String(fallback316.content), String(world.get(9020301).content), '9020316 must not repeat 9020301 text');
for (const id of [9020311, 9020312, 9020314, 9020315]) assert.equal(world.get(id).weight, 2147483647, `${id} must use max weight so old majors cannot leak to 9020316`);
assert.ok(world.get(9011081).content.includes('还不能证明那座要塞去了哪里'), '9011081 must keep the 62-year knowledge boundary');
assert.ok(!world.get(9011082).content.includes('密磐就是欧若拉'), '9011082 must not reveal 密磐=欧若拉');
assert.ok(world.get(9020014).content.includes('密磐就是欧若拉'), '9020014 must stay the 250-year reveal');
for (const id of [1000794, 1202189]) assert.ok(world.get(id).content.includes('五块大陆'), `${id} must use five-continent geography`);
for (const event of world.events.values()) {
  for (const phrase of ['东南西北四个大陆', '四个大陆', '四片大陆', '四块大陆', '各占一个大陆', '人类独占了东、北两个大陆']) {
    assert.ok(!String(event.content || '').includes(phrase), `event ${event.id} still has old geography wording ${phrase}`);
  }
}
assert.equal(world.get(1100142).content.startsWith('办完入学或旁听手续后'), true, '1100142 must fit no-school route');
assert.equal(world.get(1260015).deltaByKey('mag'), 1, '1260015 must grant mag+1');
assert.equal(world.get(1000935).deltaByKey('charm'), 1, '1000935 must grant charm+1');
assert.equal(world.get(1000936).deltaByKey('phy'), 1, '1000936 must grant phy+1');
assert.ok(world.get(1802865).content.includes('声望-1') && world.get(1802865).deltaByKey('charm') === -1, '1802865 must expose charm-1');
assert.equal(world.get(9020006).branchyears, '328-328', '9020006 must be 328-328');
assert.equal(world.get(9022058).branchyears, '328-328', '9022058 must be 328-328');
assert.equal(world.get(1210191).jump, '1210192,1210207', '1210191 must add safe fallback 1210207');
assert.equal(world.get(1210193).weight, 0, '1210193 legacy death must be weight 0');
assert.ok(world.get(1210207) && world.get(1210207).talentId === 0 && world.get(1210207).jump === '1210189', '1210207 must be unconditional fallback routing through 1210189 -> 1210190');
assert.equal(world.get(1210189).jump, '1210190', '1210189 must continue to 1210190');
assert.equal(world.get(1210190).talentId, 203, '1210190 must still require 203');
assert.ok(world.get(1210187).content.includes('退下'), '1210187 must fit retreat wording');
assert.ok(world.get(1210032).content.includes('战报称') && world.get(1071087).content.includes('战报称'), '魔将 events must be battle-report framed');
for (const id of [1060046, 1060544]) assert.ok(world.get(id).content.includes('传闻'), `event ${id} must frame 魔将宠物 as rumor`);
// Round-5 P2-1/P2-2 data pins.
assert.equal(world.get(1260366).deltaByKey('mag'), 0, '1260366 parent must not charge mag');
assert.equal(world.get(1260366).deltaByKey('phy'), 0, '1260366 parent must not grant phy');
assert.equal(world.get(1260367).deltaByKey('mag'), -5, '1260367 inspect must charge mag-5');
assert.equal(world.get(1260367).deltaByKey('phy'), 1, '1260367 inspect must grant phy+1');
assert.ok(world.get(1260367).content.includes('（体质-5，等级+1）') && !world.get(1260367).content.includes('体质-10'), '1260367 text must say 体质-5，等级+1');
assert.equal(world.get(1260368).deltaByKey('mag'), 0, '1260368 leave branch must have no mag cost');
assert.equal(world.get(1260368).deltaByKey('phy'), 0, '1260368 leave branch must have no phy change');
assert.ok(world.get(9020820).content.includes('压手') && !world.get(9020820).content.includes('砫手'), '9020820 typo must be fixed');
assert.ok(world.get(9021105).content.includes('清剿') && !world.get(9021105).content.includes('清剔'), '9021105 typo must be fixed');
assert.ok(world.get(1220135).content.includes('强壮') && !world.get(1220135).content.includes('强硕'), '1220135 typo must be fixed');
assert.ok(!world.get(1220018).content.includes('智力地下') && world.get(1220018).content.includes('智力低下'), '1220018 typo must be fixed');
assert.ok(world.get(1210163).content.includes('魔龙肉带着魔气') && world.get(1001078).content.includes('剑上凝聚'), '1210163/1001078 text cleanup must hold');
// Round-5 P1-1 Luoben natural route pins.
assert.equal(world.get(1220140).weight, 40, '1220140 weight must be 40');
assert.equal(world.get(1220140).jump, '1220141', '1220140 must lead to locked door 1220141');
assert.equal(world.get(1220141).jump, '', '1220141 must be a choice node');
assert.equal(world.get(1220141).yes, '撬开旧锁，溜进二层-1220142');
assert.equal(world.get(1220141).no, '沿原路回去-1220005');
assert.equal(world.get(1220142).talentId, 0, '1220142 must not require key 207');
assert.equal(world.get(1220142).issite, 22, '1220142 must set site 22');
assert.equal(world.get(1220170).weight, 120, '1220170 weight must be 120');
assert.equal(world.get(1220175).issite, 23, '1220175 must set site 23');
const pool = world.get(1220005);
assert.equal(pool.jump.split(',').length, 47, '1220005 must list 47 children');
assert.equal(world.get(1220004).weight, 200, '1220004 weight must be 200');
for (let id = 1220028; id <= 1220042; id++) {
  assert.ok(pool.jump.split(',').includes(String(id)), `1220005 jump missing ${id}`);
  assert.equal(world.get(id).weight, 10, `${id} weight must be 10`);
  assert.ok(!world.get(id).content.includes('作者还没想到'), `${id} placeholder must be rewritten`);
}
for (const event of world.events.values()) assert.ok(!String(event.content || '').includes('作者还没想到第三层写什么事件'), `placeholder remains in ${event.id}`);
// Round-7 P2 fixes: typos, pronoun, fallback text, weight leaks, redundant branchyears.
assert.ok(world.get(1001204).content.includes('施舍了两枚') && !world.get(1001204).content.includes('施舍了了'), '1001204 must fix 施舍了了');
assert.ok(world.get(1303391).content.includes('回家的船票') && !world.get(1303391).content.includes('的的'), '1303391 must fix 回家的的');
assert.ok(world.get(1303804).content.includes('她师傅') && !world.get(1303804).content.includes('他师傅'), '1303804 must use 她师傅 for 艾洛儿');
for (const id of [9030871, 9030872]) { const c = String(world.get(id).content || ''); assert.ok(!c.includes('火炼石持有者') && c.includes('逼退了寒冬骑士'), `${id} fallback win text must fit the no-202 route`); }
for (const id of [1200004, 1303805]) assert.equal(world.get(id).weight, 2147483647, `${id} priority weight must be INT_MAX to prevent max-roll leak`);
assert.equal(world.get(1050042).years, 61); assert.equal(world.get(1050042).branchyears, '', '1050042 redundant branchyears must be cleared');
assert.equal(world.get(9020010).years, 329); assert.equal(world.get(9020010).branchyears, '', '9020010 redundant branchyears must be cleared'); assert.equal(world.get(9020010).number, 0);
// Round-9 P2 fixes: 9020010 bridge, overlay double-period cleanup, separator-less legacy bracket waiver.
assert.equal(world.get(9020010).jump, '9023200', '9020010 must route through the fate-stone bridge 9023200');
assert.equal(world.get(9023200).talentId, 9954, '9023200 must read 9954');
assert.equal(world.get(9023201).jump, '9011090', '9023201 must return to 9011090');
assert.equal(world.get(9023202).jump, '9011090', '9023202 must return to 9011090');
for (const id of [1000213, 1230027]) {
  const c = String(world.get(id).content || '');
  assert.ok(!c.includes('..') && c.includes('。'), `${id} overlay patch must replace ASCII .. with a full stop`);
}
// Round-8 P2 fixes: neutral 9023013 text, nits, rebalanced tree scenes, raised school-110 gates, legacy 9103 allowlist.
assert.ok(!world.get(9023013).content.includes('火炼石压制') && world.get(9023013).content.includes('众人合力逼退寒冬骑士'), '9023013 must read coherently for 202 and no-202 raid wins');
assert.ok(!world.get(1210141).content.includes('..'), '1210141 double period fixed');
assert.ok(world.get(1220135).content.includes('小心翼翼地问') && !world.get(1220135).content.includes('小心翼翼的问'), '1220135 的->地 fixed');
assert.equal(world.get(1210203).weight, 0, '1210203 stays disabled');
assert.ok(world.get(1210203).content.includes('传说之间亦有差异') && !world.get(1210203).content.includes('也亦') && !world.get(1210203).content.includes('慢慢地'), '1210203 text nits fixed');
for (const [id, key, val] of [[9020106, 'wit', 68], [9020208, 'wit', 64], [9020306, 'mag', 26], [9020408, 'str', 22], [9020508, 'agi', 12]]) {
  assert.equal(world.get(id).isForByKey(key), val, `${id} 110-year gate must be ${key}>=${val}`);
}
for (const [id, key, val] of [[9030420, 'phy', 20], [9030428, 'wit', 32], [9030620, 'phy', 32], [9030628, 'str', 18], [9030820, 'phy', 34], [9030828, 'str', 20]]) {
  assert.equal(world.get(id).isForByKey(key), val, `${id} tree-scene gate is${key}=${val}`);
}
for (const id of [9030008, 9030016, 9030027, 9030035, 9030046, 9030054]) {
  const e = world.get(id);
  assert.equal(e.talentId, 9103); assert.equal(e.isTalentId, 0); assert.equal(e.deltalent, 0);
}
// Round-10/11 P2 fixes: base legacy text/naming patches via overlay (1302305/1302308/1302114/1302309/1230330/1240143/1260368).
{
  const c1302305 = String(world.get(1302305).content || '');
  assert.ok(c1302305.includes('震惊的一幕') && !c1302305.includes('震惊的一目'), '1302305 must fix 震惊的一目 -> 震惊的一幕');
  assert.ok(c1302305.includes('你准备怎么办？') && !c1302305.includes('你准备。'), '1302305 must replace the dangling 你准备。 sentence');
  const c1302308 = String(world.get(1302308).content || '');
  assert.ok(c1302308.includes('根本') && !c1302308.includes('更本'), '1302308 must fix 更本 -> 根本');
  assert.ok(c1302308.includes('捆得严严实实') && !c1302308.includes('捆的严'), '1302308 must fix 捆的严严实实 -> 捆得严严实实');
  assert.ok(c1302308.includes('赶了过来') && !c1302308.includes('敢了来'), '1302308 must fix 敢了来过来 -> 赶了过来');
  const c1302114 = String(world.get(1302114).content || '');
  assert.ok(c1302114.includes('根本') && !c1302114.includes('更本'), '1302114 must fix 更本 -> 根本');
  assert.ok(c1302114.includes('压得死死的') && !c1302114.includes('压的死'), '1302114 must fix 压的死死的 -> 压得死死的');
  assert.ok(c1302114.includes('领悟得很快') && !c1302114.includes('领悟的很快'), '1302114 must fix 领悟的很快 -> 领悟得很快');
  assert.ok(c1302114.includes('根本不可能复活') && !c1302114.includes('无复活的可能'), '1302114 must fix 根本无复活的可能 -> 根本不可能复活');
  assert.ok(c1302114.includes('【智慧+3，等级+1】') && world.get(1302114).deltaByKey('wit') === 3 && world.get(1302114).deltaByKey('phy') === 1, '1302114 bracket text must match wit+3 / phy+1 fields');
  assert.ok(String(world.get(1302309).content).includes('拜见国王') && !String(world.get(1302309).content).includes('拜见皇帝'), '1302309 must use 国王 consistently with the chain');
  assert.ok(String(world.get(1230330).content).includes('漫无目的地') && !String(world.get(1230330).content).includes('漫无目的的'), '1230330 must fix 漫无目的的 -> 漫无目的地');
  assert.ok(String(world.get(1230330).content).includes('一棵梧桐树') && !String(world.get(1230330).content).includes('一颗梧桐树'), '1230330 must fix 一颗梧桐树 -> 一棵梧桐树');
  assert.ok(String(world.get(1240143).content).includes('紧紧地跟在她身后') && !String(world.get(1240143).content).includes('紧紧的') && !String(world.get(1240143).content).includes('更在'), '1240143 must fix 更在 -> 跟在 and 紧紧的 -> 紧紧地');
  const c1260368 = String(world.get(1260368).content || '');
  assert.ok(c1260368.includes('这牌子肯定是骗人的') && !c1260368.includes('第三个'), '1260368 must replace the antecedent-less 第三个 wording');
}
for (const id of [1050212, 1050221]) assert.ok(world.pools.get(String(id)).filter((r) => Number(r.id) !== id).every((r) => r.weight < 1), `${id} dead pool children stay weight 0`);
for (let id = 1001042; id <= 1001045; id++) assert.ok(world.get(id).content.includes('——预留'), `${id} placeholder record stays documented`);
// Round-6 P2-5: 9011090 belongs to 罗缇的后继者; 9011112/9011114 only say Aurora fell into the outer bay.
{
  const c1090 = String(world.get(9011090).content || '');
  assert.ok(c1090.includes('罗缇的后继者'), '9011090 must feature 罗缇的后继者');
  assert.ok(c1090.includes('旧伤已经贯通舰体') && c1090.includes('舰体已无法安全降落'), '9011090 must state hull damage and unsafe landing');
  assert.ok(!c1090.includes('最老裂缝贯穿舰梁') && !c1090.includes('有能撤离的日期'), '9011090 must not keep the retired裂缝/撤离日期 wording');
  for (const id of [9011112, 9011114]) {
    const c = String(world.get(id).content || '');
    assert.ok(c.includes('坠入外湾') && !c.includes('断成两截'), `event ${id} must only say Aurora fell into the outer bay`);
  }
}

// ---- region docs ----
const readme = fs.readFileSync(new URL('README.md', DIR), 'utf8');
let cited = 0;
for (const doc of docs) {
  assert.ok(readme.includes('(' + doc.file + ')'), `README must link ${doc.file}`);
  const text = fs.readFileSync(new URL(doc.file, DIR), 'utf8');
  for (const id of doc.ids) {
    assert.ok(text.includes('`' + id + '`'), `${doc.file} must index long-line event ${id}`);
  }
  const ids = new Set([...text.matchAll(/`(\d{6,7})`/g)].map((m) => m[1]));
  for (const id of ids) {
    cited++;
    assert.ok(exists(id), `${doc.file} cites missing event id ${id}`);
  }
  assert.ok(text.includes('## 四、人物'), `${doc.file} must have character section`);
  assert.ok(text.includes('待整理'), `${doc.file} must record open canon issues`);
  for (const banned of ['女皇', '停征后三天', 'phy≥15', 'phy≥24', 'phy≥28', 'phy≥38', 'phy≥40', 'phy≥44', 'phy≥46', '28/20', '40/34', '46/38', '15/10', '22–31', '被魔化', '待处理占位文本', '台词含“魔王”旧设定', '被国王请来', '锚 `1050036`，55 岁', ...doc.bannedExtra]) {
    assert.ok(!text.includes(banned), `${doc.file} must not contain stale wording ${banned}`);
  }
  for (const needle of ['独立根池', '66-329', '1000001', ...doc.claims]) {
    assert.ok(text.includes(needle), `${doc.file} must contain current claim ${needle}`);
  }
  assert.ok(/902206[0-5]/.test(text) || /105003[3-9]/.test(text), `${doc.file} must mention anchor wrappers/anchors`);
}

// README: entries, wrappers, scene ranges, no stale anchor-only claims.
for (const needle of ['独立根池 `pid=1000001`，`66-329`，num 35', '`9022060`', '`9022065`', '9030272', '9030872', '女王']) {
  assert.ok(readme.includes(needle), `README must mention ${needle}`);
}
for (const banned of ['女皇', '停征后三天', '`1050033` 52 岁，w2', '`1050035` 54 岁，w1', '`1050037` 56 岁，w2']) {
  assert.ok(!readme.includes(banned), `README must not contain stale claim ${banned}`);
}

// Outline: scene ranges, balance numbers, canon lock, 女王, round-4 claims.
const outline = fs.readFileSync(new URL('MAGIC-WORLD-STORY-OUTLINE.md', DOCS), 'utf8');
for (const needle of [
  '9030200`–`9030272', '9030400`–`9030472', '9030600`–`9030672', '9030800`–`9030872',
  'wit≥16', 'phy≥100', 'phy≥140', 'phy≥80', 'phy≥115', 'phy≥160', 'phy≥20', 'wit≥32', 'phy≥32', 'str≥18', 'phy≥34', 'str≥20', 'wit≥68', 'wit≥64', 'mag≥26', 'str≥22', 'agi≥12',
  '完全封印', '从未现身', '9023013', '9023014', '9022060', '9022065', '女王', '1100143', '1000939',
  '五块大陆', '`9020014`', '250 岁', '`1050042`（61 岁）', '79.6%/14.3%/6.1%', '720/129/55', '904 名抵达', '477 人走完 330 岁', '`9020010` 使用精确 `years=329`', '`1210207`→`1210189`（授 `203`）→`1210190`（授 `204`）→`1210206`', '328-328', '9020316', '1210207', '9023013',
  '`9953`/`9954` 的读取闭环', '权重为 `9011001` 99', '保留底本原文', '9021312', '`9021321`：王庭封林禁猎', '`9021322`：拨观察经费',
  '施法者称呼', '统一称为“魔法师”', '一律称“法师”', '职业鉴定所文本', '`1260002`',
  '`9020010` → `9023200`（命运之石两选）→ `9023201`/`9023202` → `9011090`–`9011122`',
]) {
  assert.ok(outline.includes(needle), `outline must mention ${needle}`);
}
for (const banned of ['女皇', '停征后三天', '9030263', '9030463', '9030663', '9030863', '9030899', 'phy≥110', 'phy≥150', 'wit≥8', '160/120', '100/80', 'phy≥15', 'phy≥24', 'phy≥28', 'phy≥38', 'phy≥40', 'phy≥44', 'phy≥46', 'phy≥55', 'phy≥85', 'phy≥125', '28/20', '40/34', '46/38', '15/10', '22–31', 'wit≥40', 'agi≥10', '24/16', '38/30', '44/36',
  '`9020010` 跳到 `9011090`–`9011122`',
  '四个出生地等权', '并确认密磐与欧若拉是同一要塞', '`9011080`–`9011082` 确认密磐与欧若拉同名', '`9950`–`9952` 与 `9954` 的读取闭环', '把毕业时的越级结果改成复测或暂缓认证', '请勇者法师上殿验看古兽尸骸', '骨缝嵌着商盟猎具', '自然 463 名触发者', '79.3%/15.3%/5.4%', '81.2%/14.0%/4.8%', '自然 500 种子中 457', '500/500 走完 330 岁', '`1210207`→`1210187`', '79.7%/14.4%/6.0%', '721/130/54', '905 名抵达', '479 人走完 330 岁'] ) {
  assert.ok(!outline.includes(banned), `outline must not contain stale claim ${banned}`);
}
assert.ok(!/四个大陆|四片大陆|四块大陆|东南西北四个大陆/.test(outline), 'outline must not revive four-continent wording');

// Tracker: current count, ranges, routes, record markers, dead pools, round-4 claims.
const tracker = fs.readFileSync(new URL('MAGIC-STORY-TRACKER.md', DOCS), 'utf8');
for (const needle of [
  '6,912 事件 / 160 根', '9030200`–`9030272', '9030800`–`9030872', 'wit≥16', 'phy≥100', 'phy≥140',
  'phy≥80', 'phy≥115', 'phy≥160', 'wit≥68', 'wit≥64', 'mag≥26', 'str≥22', 'agi≥12', '26/10', 'phy20/wit32', 'phy32/str18', 'phy34/str20', '1100143', '1000939', 'LEGACY_UNREACHABLE_9103', '`9020010` 使用精确 `years=329`', '第八轮审计修复（2026-12-27）',
  '9023013', '9023014', '记录型标记', '死池', '9021200`（独立根池 pid `1000001`，`66-329`，num 35，w2',
  '9020316', '1210207', '250 岁 `9020014` 才确认密磐就是欧若拉', '47 子事件', '79.6%/14.3%/6.1%', '720/129/55', '904 名抵达', '`1210207`→`1210189`（授 `203`）→`1210190`（授 `204`）→`1210206`', '328-328',
  '212`/`215`/`218`/`225`/`236`/`241`/`249', '第五轮审计修复（2026-12-27）', '第六轮审计修复（2026-12-27）', '第七轮审计修复（2026-12-27）', '1200004', '1303805', '1001204', '1303391', '1303804', '9030871', '904 名抵达',
  '由 `9020010` → `9023200`–`9023202` 接入',
  '2026-12-27 第十二轮叙事润色与施法者术语统一', '第九轮审计修复（2026-12-27）', '第十轮审计修复（2026-12-27）', '第十一轮审计修复（2026-12-27）', 'LEGACY_UNREACHABLE_BASE_POSITIVE', '120 处/99 条', '87 项静态 + 429 项实测',
  '第十二轮：叙事润色与施法者术语统一（2026-12-27）', 'patch 251 / add 587', '271 条 patch 覆盖 268 个唯一 id', '中央大陆（教会体系）', '其余四大陆统一“法师”',
]) {
  assert.ok(tracker.includes(needle), `tracker must mention ${needle}`);
}
for (const banned of ['女皇', '停征后三天', '6,904', '6,906', '6,910', '9030263', '9030863', 'wit≥8', '160/120', '100/80', '15/10', '28/20', '40/34', '46/38', 'phy≥55', 'phy≥85', 'phy≥125', 'phy≥15', 'phy≥28', 'phy≥40', 'phy≥46', '24/16', '38/30', '44/36', 'wit≥40', 'agi≥10',
  '由 `9020010` 接入：停钟',
  '59–62 岁病案与密磐确认', '79.3%/15.3%/5.4%', '81.2%/14.0%/4.8%', '自然 500 种子 457', '`1210207`→`1210187`', '勇者法师', '79.7%/14.4%/6.0%', '721/130/54', '905 名抵达']) {
  assert.ok(!tracker.includes(banned), `tracker must not contain stale claim ${banned}`);
}

// POWER-SYSTEM: current count, ranges, thresholds, measured numbers, markers, round-4 claims.
const power = fs.readFileSync(new URL('POWER-SYSTEM.md', DIR), 'utf8');
for (const needle of [
  '6,912 事件 / 160 根', '9030200`–`9030272', '9030400`–`9030472', '9030600`–`9030672', '9030800`–`9030872',
  'wit ≥ 16', 'phy ≥ 100', 'phy ≥ 140', 'phy ≥ 80', 'phy ≥ 115', 'phy ≥ 160',
  'phy ≥ 26', 'str ≥ 10', 'phy ≥ 20', 'wit ≥ 32', 'phy ≥ 32', 'str ≥ 18', 'phy ≥ 34', 'str ≥ 20',
  'wit≥68', 'wit≥64', 'mag≥26', 'str≥22', 'agi≥12',
  '9956', '记录型', '1200108', '9023013', '9023014', '9020013', '9020014', '1000939', '1100143',
  '1303760', '1804365', '1220192', '第四轮', '第五轮审计补充补丁', '9020316', '1210207',
  '47 个子事件', '1220028`–`1220042', '328-328', '212', '1210193',
  '1000 个自然种子', '720（79.6%）／129（14.3%）／55（6.1%）', '228/433（52.7%）', '433 人', '904 人抵达', '720（79.6%）',
  '450 独立通过 / 389 付代价（53.6%/46.4%）', '50%（200/400）', '`1220142` 各 146 人', '840 名', '839 人', '477 人走完 330 岁',
  '407/407', '胜 179（55.2%）/负 145（44.8%）', '胜 73（54.5%）/负 61（45.5%）', '（体质-5，等级+1）', '2147483647', '第七轮审计补充补丁', '第八轮审计补充补丁', '第九轮审计补充补丁', '429 项实测声明', '87 项静态声明', '477 名走完者', '59 人', '34 人', 'LEGACY_UNREACHABLE_9103', '后期成长分布与 phy 主导说明', '成长带', '9023013', '478 处', '1001204', '1303391', '1303804', '9030871', '底本遗留问题白名单', 'combatThresholdCheck:false',
  '1210207`（w1）→`1210189`（授 `203`）→`1210190`（授 `204`）→`1210206`', '无 202 警告与退路',
  '第六轮审计补充补丁', '1210210', '1210212', '1050204', '目标 1 拒绝 `1100103`–`1100106`', '目标 2 在 `9020300` 接受贺迭契约', '目标 3 选力宗', '目标 4 选气宗', '空正文死池登记',
  '272 人走到 330 岁', 'target1-500', '罗本岛稳守 `str≥10`、火炼石稳守 `str≥18` 实测最大均为 9', '火炼石强攻 `phy≥32` 实测最大 35', 'LEGACY_PUNCTUATION_WAIVER', '114 条 / 132 处', 'contentOnlyOverlayIds', '无分隔符底本括号（9 条）', 'POWER 正文数字覆盖规则', '9020010→9023200→9023201/9023202→9011090',
  '120 处 / 99 条底本事件', '第十轮审计补充补丁', '第十一轮审计补充补丁', '【智慧+3，等级+1】', '底本正权重不可达事件', 'LEGACY_UNREACHABLE_BASE_POSITIVE', '1302114', '1050101', '1050211', '1220104', '1210211', '1210212', '1210213',
  '第十二轮补充（2026-12-27 叙事润色与施法者术语统一）', '271 条 patch 覆盖 268 个唯一 id', '中央大陆（教会体系）', '其余四大陆统一称“法师”', '普通词与既有人物称号不机械替换',
]) {
  assert.ok(power.includes(needle), `POWER-SYSTEM must mention ${needle}`);
}
for (const banned of ['女皇', '停征后三天', '6,904 事件', '6,910 事件', '9030263', '9030463', '9030663', '9030863', '9030899', 'wit≥8', 'wit ≥ 8',
  'phy ≥ 15', 'phy ≥ 24', 'phy ≥ 28', 'phy ≥ 38', 'phy ≥ 40', 'phy ≥ 44', 'phy ≥ 46', 'phy ≥ 55', 'phy ≥ 85', 'phy ≥ 125',
  'phy≥38', '罗本岛强攻与火炼石稳守仍可达', '270 人走到 330 岁', '火炼石强攻 `phy≥38`',
  '10%／63%／20%', '约 10%／63%', '与 400 种子实测到达越狱场景约 82.8%', '79.3%', '71.7%', '463 名', '463 人', '自然 232 人', '25 岁自然触发 232 人', '242/242', '自然 201 人进入', '自然 438 人进入', '自然 25 人进入', '208 人进入',
  '81.2%', '49.4%', '55.6%', '56.8%', '53.5%', '187/187', '47.7%', '417 名', '自然 500 种子中 457', '457 人抵达', '457 名抵达', '485 人走完', '56/97/185/392/409',
  '单抽每条约 2.3%', '自然 500 种子 46 例', '→`1210187`（授 `203`）→`1210206`', '1260366` 路牌 `mag -10→-5`（无属性文案改动）', '721（79.7%）', '229/437（52.4%）', '437 人', '905 人抵达', '576 独立通过 / 262 付代价', '131 人', '82 次', '479 人走完 330 岁', '386/386', '胜 193（65.2%）', '胜 460（54.1%）', '169/169', '99/192', '745/839', '20.0%/29.4%', '54 人', '32 人', '303 人', '179 人', '56 例', '31 例', '149 人', '74 人', '123 次', '49 人生', '326 人', '106/326', '32.5%', '39.0%', '185（56.7%）', '9.0%', '1.8%', '27/55', '1/8', '3/52', '12/134', '77/134', '838 人', '478 人走完 330 岁', '60.3%', '63.2%', '60.5%', '505 独立通过', '530/308', '507/331', '87.5%', '734/839', 'wit≥40', 'agi≥10', '121 处 / 100 条底本事件', '无分隔符底本括号（10 条）', '393 项实测声明', '81 项静态声明'] ) {
  assert.ok(!power.includes(banned), `POWER-SYSTEM must not contain stale claim ${banned}`);
}

// Plan: phases closed, 1240020 not wired, second + third + fourth audit entries present, links fixed.
const plan = fs.readFileSync(new URL('REMEDIATION-PLAN.md', DIR), 'utf8');
for (const needle of ['Phase 3：已完成', '第二轮审计修复（2026-12-27 完成）', '第三轮审计修复（2026-12-27 完成）', '第四轮审计修复（2026-12-27 完成）', '第五轮审计修复（2026-12-27 完成）', '第六轮审计修复（2026-12-27 完成）', '罗本岛二/三层自然可达（P1-1）', '`1260366` 父节点 `mag/phy` 清零', 'jump `1210187→1210189`', '权重提到 `2147483647`', '1000 自然种子 + 500 无主修种子', '第七轮审计修复（2026-12-27 完成）', '1200004`/`1303805` 权重防漏', '170 项', '第八轮审计修复（2026-12-27 完成）', '384 项', 'LEGACY_UNREACHABLE_9103', 'wit40→68', 'wit≥32', 'str18→22', 'agi10→12', '`1240020` 原底本决斗保持原样', '110/150→100/140', '93.8%', '分母是进入西陆世界之树线', '6,912', '9020316', '1210207', '1220028`–`1220042', 'str/wit/phy/fam/mag/charm/agi/lick', '第九轮审计修复（2026-12-27 完成）', '393 项', '81 项', 'target1-500', '121 处/100 条', 'LEGACY_PUNCTUATION_WAIVER', '第十轮审计修复（2026-12-27 完成）', '第十一轮审计修复（2026-12-27 完成）', '第十二轮：叙事润色与施法者术语统一（2026-12-27 完成）', '6,912 事件 / 160 根', 'patch 251 / add 587', 'patch 205 / add 587', 'patch 20 / add 137', '271 条 patch 覆盖 268 个唯一 id', '60/61/61/62 岁病案', '最新条目（第十轮）', '最新条目（第十二轮）', '87 静态 + 429 实测', 'LEGACY_UNREACHABLE_BASE_POSITIVE'])
  assert.ok(plan.includes(needle), `REMEDIATION-PLAN must mention ${needle}`);
for (const banned of ['Phase 3：进行中', 'Phase 2：已开始', '下一批待接：学院决斗 `1240020`', '女皇', '](magic-regions/POWER-SYSTEM.md)', '(str/wit/phy/fam/mag/charm/agi/luck)', '并做选择的人生中约 93.8%（分母', '最新条目（第八轮）', '60/61 岁病案收束', '合并后魔幻世界：6,500 事件 / 160 根', '凡与 2026-12-27 第五轮审计修复', 'patch 199 / add 587', '合计 219 条 patch', '216 个唯一 id'])
  assert.ok(!plan.includes(banned), `REMEDIATION-PLAN must not contain stale claim ${banned}`);

// HANDOVER top: latest bullet carries current state.
const handoverTop = fs.readFileSync(new URL('HANDOVER.md', DOCS), 'utf8').split('\n').slice(0, 28).join('\n');
for (const needle of ['第七轮审计修复（2026-12-27', '第六轮审计修复（2026-12-27）', '第五轮审计修复（2026-12-27）', '第四轮审计修复（2026-12-27）', '6,912 事件 / 160 根', '1000939', '1100143', '1303760', '9023013', '9023014', '女王', 'CODE-MAP', '9020316', '1210207', '1220028`–`1220042', '2147483647', '1220142', '1220175', '1260367', '`1210207` jump→`1210189`', '1000 自然 + 500 无主修', '904 抵达', '170 项', '第八轮审计修复（2026-12-27', '384 项', 'LEGACY_UNREACHABLE_9103', 'v4 边界收口', 'fast 47 步', '全量 74 步', '第九轮审计修复（2026-12-27', '81 静态 + 393 实测', 'target1-500', '272', '多轮审计复盘 / 增量检查清单', '第十轮审计修复（2026-12-27', '第十一轮审计修复（2026-12-27', '87 静态 + 429 实测', 'LEGACY_UNREACHABLE_BASE_POSITIVE', '120 处/99 条', 'patch 206 / add 587', 'patch 205 / add 587', 'patch 20 / add 137', '226 条 patch 覆盖 223 个唯一 id', 'patch 251 / add 587', '271 条 patch 覆盖 268 个唯一 id', '第十二轮：叙事润色与施法者术语统一', '【智慧+3，等级+1】'])
  assert.ok(handoverTop.includes(needle), `HANDOVER top must mention ${needle}`);
for (const banned of ['女皇', 'v4.1', '6,906 事件 / 160 根**（engine', '`web/data/meta-data.js` 仍是预先存在的用户工作区改动', '`web/data/meta-data.js` 仍是预先存在的换行差异', 'Prior HEAD before this round was `870fe95`', 'fourth-audit fix commit on top of it (not pushed)', 'latest completed fast-gate run passed before the remote update', 'five full 330-year lives, eight childhood choices, 32 late paths', 'patch 199 / add 587', '合计 219 条 patch', '216 个唯一 id'])
  assert.ok(!handoverTop.includes(banned), `HANDOVER top must not keep stale state ${banned}`);
assert.ok(!handoverTop.includes('HEAD is `e2d1c9da02f756311409deafb65dfc6fe4256f16`'), 'HANDOVER must not present the 2026-12-22 HEAD as current');
const handoverFull = fs.readFileSync(new URL('HANDOVER.md', DOCS), 'utf8');
assert.ok(handoverFull.includes('870fe95'), 'HANDOVER must name earlier checkpoint 870fe95');
assert.ok(handoverFull.includes('2e578c4') && handoverFull.includes('origin/main'), 'HANDOVER must preserve the historical 2e578c4 / origin/main context');
assert.ok(!handoverFull.includes('Prior HEAD before this round was `2e578c4`'), 'HANDOVER must not present 2e578c4 as the current prior HEAD');
assert.ok(!handoverFull.includes('fourth-audit fix commit on top of it (not pushed)'), 'HANDOVER must not claim the fourth-audit fix is unpushed');
assert.ok(!handoverFull.includes('round-5 audit fix commit sits locally on top of `2e578c4`'), 'HANDOVER must not claim the round-5 audit fix is unpushed');
assert.ok(!/HEAD\s*==\s*origin\/main\s*==/.test(handoverFull), 'HANDOVER must not claim local HEAD equals origin/main');
assert.ok(handoverFull.includes('previous pushed checkpoint is `1b1c286`') && handoverFull.includes('`035ec0b`'), 'HANDOVER must record previous pushed checkpoint 1b1c286 and base 035ec0b');
assert.ok(!/`origin\/main`\s+is\s+`[0-9a-f]{7,40}`/.test(handoverFull), 'HANDOVER must not hardcode an origin/main sha that goes stale after each push');
assert.ok(handoverFull.includes('all in `origin/main`') && handoverFull.includes('`c572c11`') && handoverFull.includes('`b23f8c1`'), 'HANDOVER must record the accurate pushed checkpoints (035ec0b, c572c11, b23f8c1, 1b1c286)');
assert.ok(handoverFull.includes('69 pass + 5 APK-dependent skips + 0 fail'), 'HANDOVER must record the full gate 69 pass / 5 skip / 0 fail');
assert.ok(handoverFull.includes('fast gate selects **47 steps**') && handoverFull.includes('full gate selects **74 steps**'), 'HANDOVER must record current fast 47 / full 74 step counts');
assert.ok(!handoverFull.includes('`web/data/meta-data.js` has a pre-existing working-tree change'), 'HANDOVER must not claim meta-data.js is dirty');
assert.ok(!handoverFull.includes('`web/data/meta-data.js` 仍是预先存在的用户工作区改动'), 'HANDOVER must not claim meta-data.js is dirty');

// CONTINUITY-AUDIT: historical obsolete claim marked as such, 250-year reveal pinned.
const continuity = fs.readFileSync(new URL('CONTINUITY-AUDIT.md', DIR), 'utf8');
for (const needle of ['历史口径，已作废', '密磐=欧若拉要到 250 岁 `9020014` 才确认'])
  assert.ok(continuity.includes(needle), `CONTINUITY-AUDIT must mention ${needle}`);
for (const banned of ['在 62 岁确认密磐=欧若拉并进入 `9020000`'])
  assert.ok(!continuity.includes(banned), `CONTINUITY-AUDIT must not keep obsolete claim ${banned}`);

// Lessons: valid engine attrs only (no luck), mag is physique, CODE-MAP dirty note.
const lessons = fs.readFileSync(new URL('fiction-content-production-lessons.md', DOCS), 'utf8');
for (const needle of ['str/wit/mag/fam/phy/lick/agi/charm', '没有 `luck`', '`mag` 是体质', 'CODE-MAP.md'])
  assert.ok(lessons.includes(needle), `lessons must mention ${needle}`);
for (const banned of ['"luck"', '王国魔法偏智慧／魔力', '尤其是 `web/data/meta-data.js`'])
  assert.ok(!lessons.includes(banned), `lessons must not contain stale claim ${banned}`);

// Markdown relative links in magic-regions docs + main magic docs must resolve.
{
  const linkFiles = [
    ...fs.readdirSync(DIR).filter((f) => f.endsWith('.md')).map((f) => new URL(f, DIR)),
    new URL('MAGIC-WORLD-STORY-OUTLINE.md', DOCS), new URL('MAGIC-STORY-TRACKER.md', DOCS),
    new URL('INDEX.md', DOCS), new URL('HANDOVER.md', DOCS), new URL('../README.md', DOCS),
  ];
  let links = 0;
  for (const file of linkFiles) {
    const text = fs.readFileSync(file, 'utf8');
    for (const m of text.matchAll(/\]\(([^)#]+?)(?:#[^)]*)?\)/g)) {
      const target = m[1].trim();
      if (/^(https?:|mailto:)/.test(target)) continue;
      links += 1;
      assert.ok(fs.existsSync(new URL(target, file)), `${file.pathname.split('/').pop()} has broken link ${target}`);
    }
  }
  assert.ok(links > 100, 'link check must actually walk documentation links');
}

console.log(`PASS magic region docs: ${docs.length} region docs, ${cited} cited ids checked, all long-line events indexed, world/doc invariants (entries/wrappers/scene ranges/canon/title/geography/pool/fallback/claims) verified`);
