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
    claims: ['250 岁 `9020014` 才确认密磐=欧若拉', '还不能证明那座要塞去了哪里', '`9021813` | 汇合结局，接罗缇链环桥接 | jump `9023300`', '330 岁终章', '61 岁病案调查（`1050041` 为 60 岁入口）', '| `9011080`–`9011082` | 62 岁 |', '| `9011090` | 330 岁 |', '| `9011100` | 330 岁 |', '| `9011120`–`9011122` | 330 岁尾声 |', '是帝国童年港口两座钟，无罗缇', '已改写为静修院战争兵器口径'],
    bannedExtra: ['**待清理**', '| `9021813` | 汇合结局 | jump `1055000` |', '`9011230`–`9011232`、`9020014` |', '城镇中心巨大天使雕像', '你触摸“天使的战斗傀儡”', '| `9011090` | 62 岁 |', '| `9011091` | 62 岁 |', '| `9011100` | 63 岁 |', '| `9011110` | 64 岁 |', '| `9011120`–`9011122` | 65 岁尾声 |', '**62–65 岁**', '59 岁病案入口', '| `9011080`–`9011082` | 60 岁 |', '62 岁 `9011080`–`9011082`（密磐=欧若拉）', '证实密磐与欧若拉同一舰体编号'],
  },
  {
    file: 'north-continent.md', name: '北大陆', ids: [9021000, 9021001, 9021002, 9021003, 9021004, 9021005, 9021006, 9021010, 9021011, 9021012, 9021013, 9021020, 9021021, 9021022, 9021030, 9021031, 9021032, 9021040, 9021041, 9021042],
    claims: ['无新路线标记', '`9021041` | 分支，给属性（`mag+1`/`charm+1`，无新标记）', '`9021042` | 分支，给属性（`fam+1`/`phy+1`，无新标记）', '`9011074`–`9011076` 病案支线', '详见南陆分册 2.4/3.3'],
    bannedExtra: ['grant `9915`', '`1001212`? 否', '_tmp/magic-arcs', '**待清理**'],
  },
  {
    file: 'south-continent.md', name: '南大陆', ids: [9021100, 9021101, 9021102, 9021103, 9021104, 9021105, 9021106, 9021110, 9021111, 9021112, 9021113, 9021120, 9021121, 9021122, ...block(9021700)],
    claims: ['47 个子事件', '`1220035`–`1220042`', 'w200（原 999999，已下调让池内事件可达）', '池内 `1220028`–`1220042` 权重均为 10', '只有押运官与议会抄件，无罗缇', '被前哨军和巫师的人抓住', '声称要用来解封魔王', '被前哨军扔到了这里', '全部改写为可读见闻（w10，已加入 `1220005` jump'],
    bannedExtra: ['**待清理**', '39 个子事件', '跳转 39 个子事件', 'w999999 | 你度过了在地牢中的一年', '`9021702` 押运官/议会抄件（罗本岛账目）', 'w1，均从 `1220005` 池可达', '七条第三层占位改写成可读见闻（w1）'],
  },
  {
    file: 'west-continent.md', name: '西大陆', ids: [...block(9021500), ...block(9021600)],
    claims: ['49 个子事件', '| `1210194` | jump `9030400` |', '| `1210201` | jump `9030600,9030800,1210202,1210203`', '| `1210205` | jump `9023010`，grant `248` |', '`1210207`（w1，无 `202` 兜底）', '世界有五块大陆', '战报称难民背后是一支由魔将带领的魔族大军', '因魔物与战乱的缘故', '无 202 警告与退路'],
    bannedExtra: ['**待清理**', '| `1210194` | jump `1801701` |', '（48 个子事件）', '旧四陆说法', '世界有四片大陆', '| `1210201` | →`1210202`/`1210203`/`1210204` |', '| `1210205` | jump `1210206`，grant `248` |', '背后是“魔将带领的魔族大军”', '旧“四片大陆”口径'],
  },
  {
    file: 'east-continent.md', name: '东大陆', ids: [...block(9021300), ...block(9021400)],
    claims: ['学院法师', '王立学院法师', '王立学院拨银补偿', '60–61 岁病案', '61–62 岁', '250 岁 `9020014` 才确认密磐=欧若拉', '从王立学院借来了旧案卷', '证明这些古兽是被人驱赶致死，与任何诅咒都无关', '已补为完整结果'],
    bannedExtra: ['**待清理**', '勇者法师', '向王立学院勇者法师借旧案卷', '骨缝嵌着东陆商盟猎具', '骨缝嵌商盟猎具', '猎户生计先断，林边村镇需安置', '59 岁病案', '60 岁 | 埃德蒙复算时刻', '`9011061`? 否', '旧“魔王”措辞'],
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

// Round-4 data pins mirrored by the docs.
assert.equal(world.get(9020301).jump, '9020311,9020312,9020314,9020315,9020316', '9020301 must include no-school fallback 9020316');
assert.ok(world.get(9020316) && world.get(9020316).talentId === 0 && world.get(9020316).jump === '9020302', '9020316 must be unconditional fallback to 9020302');
for (const id of [9020311, 9020312, 9020314, 9020315]) assert.equal(world.get(id).weight, 999999, `${id} must outrank 9020316`);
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
assert.ok(world.get(1210207) && world.get(1210207).talentId === 0 && world.get(1210207).jump === '1210187', '1210207 must be unconditional fallback to 1210187');
assert.ok(world.get(1210032).content.includes('战报称') && world.get(1071087).content.includes('战报称'), '魔将 events must be battle-report framed');
const pool = world.get(1220005);
assert.equal(pool.jump.split(',').length, 47, '1220005 must list 47 children');
assert.equal(world.get(1220004).weight, 200, '1220004 weight must be 200');
for (let id = 1220028; id <= 1220042; id++) {
  assert.ok(pool.jump.split(',').includes(String(id)), `1220005 jump missing ${id}`);
  assert.equal(world.get(id).weight, 10, `${id} weight must be 10`);
  assert.ok(!world.get(id).content.includes('作者还没想到'), `${id} placeholder must be rewritten`);
}
for (const event of world.events.values()) assert.ok(!String(event.content || '').includes('作者还没想到第三层写什么事件'), `placeholder remains in ${event.id}`);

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
  for (const banned of ['女皇', '停征后三天', 'phy≥15', 'phy≥20', 'phy≥28', 'phy≥34', 'phy≥40', 'phy≥46', '28/20', '40/34', '46/38', '15/10', '22–31', '≥32', '被魔化', '待处理占位文本', '台词含“魔王”旧设定', '被国王请来', '锚 `1050036`，55 岁', ...doc.bannedExtra]) {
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
  'wit≥16', 'phy≥100', 'phy≥140', 'phy≥80', 'phy≥115', 'phy≥160', 'phy≥24', 'phy≥16', 'phy≥38', 'phy≥30', 'phy≥44', 'phy≥36',
  '完全封印', '从未现身', '9023013', '9023014', '9022060', '9022065', '女王', '1100143', '1000939',
  '五块大陆', '`9020014`', '250 岁', '`1050042`（61 岁）', '81.2%/14.0%/4.8%', '328-328', '9020316', '1210207',
  '`9953`/`9954` 的读取闭环', '权重为 `9011001` 99', '保留底本原文', '9021312', '`9021321`：王庭封林禁猎', '`9021322`：拨观察经费',
]) {
  assert.ok(outline.includes(needle), `outline must mention ${needle}`);
}
for (const banned of ['女皇', '停征后三天', '9030263', '9030463', '9030663', '9030863', '9030899', 'phy≥110', 'phy≥150', 'wit≥8', '160/120', '100/80', 'phy≥15', 'phy≥20', 'phy≥28', 'phy≥34', 'phy≥40', 'phy≥46', 'phy≥55', 'phy≥85', 'phy≥125', '28/20', '40/34', '46/38', '15/10', '22–31', '≥32',
  '四个出生地等权', '并确认密磐与欧若拉是同一要塞', '`9011080`–`9011082` 确认密磐与欧若拉同名', '`9950`–`9952` 与 `9954` 的读取闭环', '把毕业时的越级结果改成复测或暂缓认证', '请勇者法师上殿验看古兽尸骸', '骨缝嵌着商盟猎具', '自然 463 名触发者', '79.3%/15.3%/5.4%']) {
  assert.ok(!outline.includes(banned), `outline must not contain stale claim ${banned}`);
}
assert.ok(!/四个大陆|四片大陆|四块大陆|东南西北四个大陆/.test(outline), 'outline must not revive four-continent wording');

// Tracker: current count, ranges, routes, record markers, dead pools, round-4 claims.
const tracker = fs.readFileSync(new URL('MAGIC-STORY-TRACKER.md', DOCS), 'utf8');
for (const needle of [
  '6,912 事件 / 160 根', '9030200`–`9030272', '9030800`–`9030872', 'wit≥16', 'phy≥100', 'phy≥140',
  'phy≥80', 'phy≥115', 'phy≥160', '26/10', '24/16', '38/30', '44/36', '1100143', '1000939',
  '9023013', '9023014', '记录型标记', '死池', '9021200`（独立根池 pid `1000001`，`66-329`，num 35，w2',
  '9020316', '1210207', '250 岁 `9020014` 才确认密磐就是欧若拉', '47 子事件', '81.2%/14.0%/4.8%', '328-328',
  '212`/`215`/`218`/`225`/`236`/`241`/`249',
]) {
  assert.ok(tracker.includes(needle), `tracker must mention ${needle}`);
}
for (const banned of ['女皇', '停征后三天', '6,904', '6,906', '6,910', '9030263', '9030863', 'wit≥8', '160/120', '100/80', '15/10', '28/20', '40/34', '46/38', 'phy≥55', 'phy≥85', 'phy≥125', 'phy≥15', 'phy≥28', 'phy≥20', 'phy≥34', 'phy≥40', 'phy≥46',
  '59–62 岁病案与密磐确认', '79.3%/15.3%/5.4%', '勇者法师']) {
  assert.ok(!tracker.includes(banned), `tracker must not contain stale claim ${banned}`);
}

// POWER-SYSTEM: current count, ranges, thresholds, measured numbers, markers, round-4 claims.
const power = fs.readFileSync(new URL('POWER-SYSTEM.md', DIR), 'utf8');
for (const needle of [
  '6,912 事件 / 160 根', '9030200`–`9030272', '9030400`–`9030472', '9030600`–`9030672', '9030800`–`9030872',
  'wit ≥ 16', 'phy ≥ 100', 'phy ≥ 140', 'phy ≥ 80', 'phy ≥ 115', 'phy ≥ 160',
  'phy ≥ 26', 'str ≥ 10', 'phy ≥ 24', 'phy ≥ 16', 'phy ≥ 38', 'phy ≥ 30', 'phy ≥ 44', 'phy ≥ 36',
  '9956', '记录型', '1200108', '9023013', '9023014', '9020013', '9020014', '1000939', '1100143',
  '1303760', '1804365', '1220192', '81.2%', '49.4%', '55.6%', '第四轮', '9020316', '1210207',
  '47 个子事件', '1220028`–`1220042', '328-328', '212', '1210193', '47.7%', '417', '231', '457', '187/187',
]) {
  assert.ok(power.includes(needle), `POWER-SYSTEM must mention ${needle}`);
}
for (const banned of ['女皇', '停征后三天', '6,904 事件', '6,910 事件', '9030263', '9030463', '9030663', '9030863', '9030899', 'wit≥8', 'wit ≥ 8',
  'phy ≥ 15', 'phy ≥ 20', 'phy ≥ 28', 'phy ≥ 34', 'phy ≥ 40', 'phy ≥ 46', 'phy ≥ 55', 'phy ≥ 85', 'phy ≥ 125',
  '10%／63%／20%', '约 10%／63%', '与 400 种子实测到达越狱场景约 82.8%', '49.1%', '79.3%', '71.7%', '463 名', '463 人', '自然 232 人', '25 岁自然触发 232 人', '242/242', '自然 201 人进入', '自然 438 人进入', '自然 25 人进入', '208 人进入']) {
  assert.ok(!power.includes(banned), `POWER-SYSTEM must not contain stale claim ${banned}`);
}

// Plan: phases closed, 1240020 not wired, second + third + fourth audit entries present, links fixed.
const plan = fs.readFileSync(new URL('REMEDIATION-PLAN.md', DIR), 'utf8');
for (const needle of ['Phase 3：已完成', '第二轮审计修复（2026-12-27 完成）', '第三轮审计修复（2026-12-27 完成）', '第四轮审计修复（2026-12-27 完成）', '`1240020` 原底本决斗保持原样', '110/150→100/140', '93.8%', '分母是进入西陆世界之树线', '6,912', '9020316', '1210207', '1220028`–`1220042', 'str/wit/phy/fam/mag/charm/agi/lick'])
  assert.ok(plan.includes(needle), `REMEDIATION-PLAN must mention ${needle}`);
for (const banned of ['Phase 3：进行中', 'Phase 2：已开始', '下一批待接：学院决斗 `1240020`', '女皇', '](magic-regions/POWER-SYSTEM.md)', '(str/wit/phy/fam/mag/charm/agi/luck)', '并做选择的人生中约 93.8%（分母'])
  assert.ok(!plan.includes(banned), `REMEDIATION-PLAN must not contain stale claim ${banned}`);

// HANDOVER top: latest bullet carries current state.
const handoverTop = fs.readFileSync(new URL('HANDOVER.md', DOCS), 'utf8').split('\n').slice(0, 20).join('\n');
for (const needle of ['第四轮审计修复（2026-12-27）', '6,912 事件 / 160 根', '1000939', '1100143', '1303760', '9023013', '9023014', '女王', 'CODE-MAP', '9020316', '1210207', '1220028`–`1220042'])
  assert.ok(handoverTop.includes(needle), `HANDOVER top must mention ${needle}`);
for (const banned of ['女皇', '6,906 事件 / 160 根**（engine', '`web/data/meta-data.js` 仍是预先存在的用户工作区改动', '`web/data/meta-data.js` 仍是预先存在的换行差异'])
  assert.ok(!handoverTop.includes(banned), `HANDOVER top must not keep stale state ${banned}`);
assert.ok(!handoverTop.includes('HEAD is `e2d1c9da02f756311409deafb65dfc6fe4256f16`'), 'HANDOVER must not present the 2026-12-22 HEAD as current');
const handoverFull = fs.readFileSync(new URL('HANDOVER.md', DOCS), 'utf8');
assert.ok(handoverFull.includes('870fe95'), 'HANDOVER must name prior HEAD 870fe95');
assert.ok(!handoverFull.includes('`web/data/meta-data.js` has a pre-existing working-tree change'), 'HANDOVER must not claim meta-data.js is dirty');
assert.ok(!handoverFull.includes('`web/data/meta-data.js` 仍是预先存在的用户工作区改动'), 'HANDOVER must not claim meta-data.js is dirty');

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
