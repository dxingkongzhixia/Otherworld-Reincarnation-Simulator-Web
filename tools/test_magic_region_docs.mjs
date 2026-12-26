// Verify docs/magic-regions/*.md and cross-doc/world invariants:
// 1) every backticked numeric event id exists in the merged magic world;
// 2) every region doc covers all overlay long-line event ids for its continent;
// 3) README links all five region docs;
// 4) anchors/entries/wrappers/scene ranges/balance numbers/title & canon wording stay in sync.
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
  { file: 'central-continent.md', name: '中央大陆', ids: [...block(9021200), ...block(9021800)] },
  { file: 'north-continent.md', name: '北大陆', ids: [9021000, 9021001, 9021002, 9021003, 9021004, 9021005, 9021006, 9021010, 9021011, 9021012, 9021013, 9021020, 9021021, 9021022, 9021030, 9021031, 9021032, 9021040, 9021041, 9021042] },
  { file: 'south-continent.md', name: '南大陆', ids: [9021100, 9021101, 9021102, 9021103, 9021104, 9021105, 9021106, 9021110, 9021111, 9021112, 9021113, 9021120, 9021121, 9021122, ...block(9021700)] },
  { file: 'west-continent.md', name: '西大陆', ids: [...block(9021500), ...block(9021600)] },
  { file: 'east-continent.md', name: '东大陆', ids: [...block(9021300), ...block(9021400)] },
];

// ---- merged world invariants (P2-9 / P2-10) ----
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
  for (const banned of ['女皇', '停征后三天', 'phy≥15', 'phy≥20', 'phy≥28', 'phy≥34', 'phy≥40', 'phy≥46', '28/20', '40/34', '46/38', '15/10', '22–31', '≥32', '被魔化', '待处理占位文本', '台词含“魔王”旧设定', '被国王请来', '锚 `1050036`，55 岁']) {
    assert.ok(!text.includes(banned), `${doc.file} must not contain stale wording ${banned}`);
  }
  for (const needle of ['独立根池', '66-329', '1000001']) {
    assert.ok(text.includes(needle), `${doc.file} must describe independent root-pool entries (${needle})`);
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

// Outline: scene ranges, balance numbers, canon lock, 女王.
const outline = fs.readFileSync(new URL('MAGIC-WORLD-STORY-OUTLINE.md', DOCS), 'utf8');
for (const needle of [
  '9030200`–`9030272', '9030400`–`9030472', '9030600`–`9030672', '9030800`–`9030872',
  'wit≥16', 'phy≥100', 'phy≥140', 'phy≥80', 'phy≥115', 'phy≥160', 'phy≥24', 'phy≥16', 'phy≥38', 'phy≥30', 'phy≥44', 'phy≥36',
  '完全封印', '从未现身', '9023013', '9023014', '9022060', '9022065', '女王', '1100143', '1000939',
]) {
  assert.ok(outline.includes(needle), `outline must mention ${needle}`);
}
for (const banned of ['女皇', '停征后三天', '9030263', '9030463', '9030663', '9030863', '9030899', 'phy≥110', 'phy≥150', 'wit≥8', '160/120', '100/80', 'phy≥15', 'phy≥20', 'phy≥28', 'phy≥34', 'phy≥40', 'phy≥46', 'phy≥55', 'phy≥85', 'phy≥125', '28/20', '40/34', '46/38', '15/10', '22–31', '≥32']) {
  assert.ok(!outline.includes(banned), `outline must not contain stale claim ${banned}`);
}

// Tracker: current count, ranges, routes, record markers, dead pools.
const tracker = fs.readFileSync(new URL('MAGIC-STORY-TRACKER.md', DOCS), 'utf8');
for (const needle of [
  '6,910 事件 / 160 根', '9030200`–`9030272', '9030800`–`9030872', 'wit≥16', 'phy≥100', 'phy≥140',
  'phy≥80', 'phy≥115', 'phy≥160', '26/10', '24/16', '38/30', '44/36', '1100143', '1000939',
  '9023013', '9023014', '记录型标记', '死池', '9021200`（独立根池 pid `1000001`，`66-329`，num 35，w2',
]) {
  assert.ok(tracker.includes(needle), `tracker must mention ${needle}`);
}
for (const banned of ['女皇', '停征后三天', '6,904', '6,906', '9030263', '9030863', 'wit≥8', '160/120', '100/80', '15/10', '28/20', '40/34', '46/38', 'phy≥55', 'phy≥85', 'phy≥125', 'phy≥15', 'phy≥28', 'phy≥20', 'phy≥34', 'phy≥40', 'phy≥46']) {
  assert.ok(!tracker.includes(banned), `tracker must not contain stale claim ${banned}`);
}

// POWER-SYSTEM: current count, ranges, thresholds, markers.
const power = fs.readFileSync(new URL('POWER-SYSTEM.md', DIR), 'utf8');
for (const needle of [
  '6,910 事件 / 160 根', '9030200`–`9030272', '9030400`–`9030472', '9030600`–`9030672', '9030800`–`9030872',
  'wit ≥ 16', 'phy ≥ 100', 'phy ≥ 140', 'phy ≥ 80', 'phy ≥ 115', 'phy ≥ 160',
  'phy ≥ 26', 'str ≥ 10', 'phy ≥ 24', 'phy ≥ 16', 'phy ≥ 38', 'phy ≥ 30', 'phy ≥ 44', 'phy ≥ 36',
  '9956', '记录型', '1200108', '9023013', '9023014', '9020013', '9020014', '1000939', '1100143',
  '1303760', '1804365', '1220192', '79.3%', '49.1%', '71.7%',
]) {
  assert.ok(power.includes(needle), `POWER-SYSTEM must mention ${needle}`);
}
for (const banned of ['女皇', '停征后三天', '6,904 事件', '9030263', '9030463', '9030663', '9030863', '9030899', 'wit≥8', 'wit ≥ 8',
  'phy ≥ 15', 'phy ≥ 20', 'phy ≥ 28', 'phy ≥ 34', 'phy ≥ 40', 'phy ≥ 46', 'phy ≥ 55', 'phy ≥ 85', 'phy ≥ 125',
  '10%／63%／20%', '约 10%／63%', '与 400 种子实测到达越狱场景约 82.8%']) {
  assert.ok(!power.includes(banned), `POWER-SYSTEM must not contain stale claim ${banned}`);
}

// Plan: phases closed, 1240020 not wired, second + third audit entries present, links fixed.
const plan = fs.readFileSync(new URL('REMEDIATION-PLAN.md', DIR), 'utf8');
for (const needle of ['Phase 3：已完成', '第二轮审计修复（2026-12-27 完成）', '第三轮审计修复（2026-12-27 完成）', '`1240020` 原底本决斗保持原样', '110/150→100/140', '93.8%'])
  assert.ok(plan.includes(needle), `REMEDIATION-PLAN must mention ${needle}`);
for (const banned of ['Phase 3：进行中', 'Phase 2：已开始', '下一批待接：学院决斗 `1240020`', '女皇', '](magic-regions/POWER-SYSTEM.md)']) {
  assert.ok(!plan.includes(banned), `REMEDIATION-PLAN must not contain stale claim ${banned}`);
}

// HANDOVER top: latest bullet carries current state.
const handoverTop = fs.readFileSync(new URL('HANDOVER.md', DOCS), 'utf8').split('\n').slice(0, 20).join('\n');
for (const needle of ['第三轮审计修复（2026-12-27）', '6,910 事件 / 160 根', '1000939', '1100143', '1303760', '9023013', '9023014', '女王', 'CODE-MAP']) {
  assert.ok(handoverTop.includes(needle), `HANDOVER top must mention ${needle}`);
}
for (const banned of ['女皇', '6,906 事件 / 160 根**（engine']) {
  assert.ok(!handoverTop.includes(banned), `HANDOVER top must not keep stale state ${banned}`);
}
assert.ok(!handoverTop.includes('HEAD is `e2d1c9da02f756311409deafb65dfc6fe4256f16`'), 'HANDOVER must not present the 2026-12-22 HEAD as current');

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

console.log(`PASS magic region docs: ${docs.length} region docs, ${cited} cited ids checked, all long-line events indexed, world/doc invariants (entries/wrappers/scene ranges/canon/title) verified`);
