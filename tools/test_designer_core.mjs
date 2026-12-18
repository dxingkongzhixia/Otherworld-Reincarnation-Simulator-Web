/**
 * ADR-0116 事件设计器核心测试（fast gate step `event-designer`）。
 * 验证紧凑行↔可读事件、overlay diff/apply、choice 解析、lint、自动布局、
 * 预览 payload 与真实引擎 World/Rec 兼容。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function load() {
  const ctx = {
    window: {}, console, Math, JSON, Object, Array, Number, String, Boolean, Set, Map, Promise, Error, Date,
    parseInt, parseFloat, isNaN,
  };
  vm.createContext(ctx);
  for (const f of ['web/core/engine/engine-core.js', 'web/designer-core.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  }
  assert.ok(ctx.window.IsekaiCore, 'IsekaiCore missing');
  assert.ok(ctx.window.DesignerCore, 'DesignerCore missing');
  return { api: ctx.window.IsekaiCore, core: ctx.window.DesignerCore };
}

function mkRow(api, fields) {
  const r = new Array(45).fill('');
  for (const k of api.ATTR_KEYS) {
    r[api.F[k]] = '';
    r[api.F['less' + k]] = '100000';
    r[api.F['is' + k]] = null;
  }
  r[api.F.weight] = '100';
  r[api.F.years] = '0';
  r[api.F.number] = '0';
  r[api.F.type] = '0';
  r[api.F.ismain] = '0';
  r[api.F.site] = '0';
  r[api.F.issite] = '0';
  r[api.F.profession] = '0';
  r[api.F.isprofession] = '0';
  r[api.F.talent_id] = '0';
  r[api.F.istalent_id] = '0';
  r[api.F.deltalent] = '0';
  for (const [k, v] of Object.entries(fields || {})) {
    assert.ok(k in api.F, 'unknown field ' + k);
    r[api.F[k]] = v;
  }
  return r;
}

function main() {
  const { api, core } = load();
  const basePayload = {
    name: '设计器测试世界', world: 'demo', roots: ['100'], defaultRootId: '100',
    attributes: [{ key: 'hp', label: '生命', initial: 10 }, { key: 'str', label: '武力', initial: 0 }],
    resources: [{ key: 'energy', label: '能量', initial: 2 }],
    events: {
      100: mkRow(api, { pid: '100', content: '世界根事件', years: '0', weight: '100', yes: '出发-101', str: '1' }),
      101: mkRow(api, { pid: '100', content: '第一年', years: '1', weight: '100', jump: '102' }),
      102: mkRow(api, { pid: '100', content: '第二年', years: '2', weight: '100', type: '1' }),
    },
  };
  const base = new Map();
  for (const id of Object.keys(basePayload.events)) {
    base.set(String(id), core.rowToEvent(api, id, basePayload.events[id]));
  }
  const ev100 = base.get('100');
  assert.equal(ev100.pid, '100');
  assert.equal(ev100.content, '世界根事件');
  assert.equal(ev100.lessstr, '100000');
  assert.equal(ev100.isstr, null);
  assert.equal(ev100.yes, '出发-101');
  assert.equal(ev100.str, '1');
  // rowToEvent / eventToRow compatibility with engine Rec
  const row100 = core.eventToRow(ev100);
  assert.equal(row100.length, 45);
  const rec100 = new api.Rec('100', row100);
  assert.equal(rec100.content, '世界根事件');
  assert.equal(rec100.deltaByKey('str'), 1);
  assert.equal(rec100.optionId(rec100.yes), '101');
  assert.equal(rec100.lessForByKey('str'), 100000);
  assert.equal(rec100.isForByKey('str'), -2147483648);

  // parseChoice / formatChoice / jumpTargets
  assert.deepEqual({ ...core.parseChoice('去森林-101') }, { text: '去森林', target: '101', raw: '去森林-101' });
  assert.equal(core.parseChoice('没有后缀').target, '');
  assert.equal(core.parseChoice('   ').text, '');
  assert.equal(core.formatChoice('去森林', '101'), '去森林-101');
  assert.equal(core.formatChoice('', '101'), '选项-101');
  assert.equal(core.formatChoice('只有文字', ''), '只有文字');
  assert.deepEqual(Array.from(core.jumpTargets('102, 103,,104')), ['102', '103', '104']);

  // nextEventId uses 9,000,000+ content range
  assert.equal(core.nextEventId(base), '9000000');

  // applyOverlay remove → add → patch
  const overlayIn = {
    format: 'isekai-events-overlay', version: 1, world: 'demo',
    remove: ['102'],
    add: [{
      id: '9000001', pid: '101', content: '插件/设计器新事件', weight: '100', years: '2',
      effects: { hp: 2 }, gates: { hp: { min: 1, max: 50 } },
    }],
    patch: [{ id: '101', set: { content: '第一年（改）', str: '3', jump: '' } }],
  };
  const work = core.applyOverlay(base, overlayIn, { worldId: 'demo' });
  assert.equal(work.size, 3);
  assert.equal(work.has('102'), false);
  assert.equal(work.get('101').content, '第一年（改）');
  assert.equal(work.get('101').str, '3');
  assert.equal(work.get('101').jump, '');
  assert.equal(work.get('9000001').content, '插件/设计器新事件');
  assert.equal(base.has('102'), true, 'applyOverlay must not mutate base map');
  assert.equal(base.get('101').content, '第一年');

  // buildOverlay diff → valid overlay → round trip
  const outOverlay = core.buildOverlay(base, work, 'demo');
  assert.equal(outOverlay.format, 'isekai-events-overlay');
  assert.equal(outOverlay.version, 1);
  assert.equal(outOverlay.world, 'demo');
  assert.equal(outOverlay.remove.length, 1);
  assert.equal(outOverlay.remove[0], '102');
  assert.equal(outOverlay.add.length, 1);
  const added = outOverlay.add[0];
  assert.equal(added.id, '9000001');
  assert.equal(added.pid, '101');
  assert.equal(added.content, '插件/设计器新事件');
  assert.equal(added.weight, '100');
  assert.equal(added.years, '2');
  assert.equal('lessstr' in added, false, 'default less values should be omitted from add');
  assert.equal('isstr' in added, false, 'empty is gates should be omitted from add');
  assert.equal(added.effects.hp, 2);
  assert.equal(added.gates.hp.min, 1);
  const patch101 = outOverlay.patch.find((p) => p.id === '101');
  assert.ok(patch101);
  assert.equal(patch101.set.content, '第一年（改）');
  assert.equal(patch101.set.str, '3');
  assert.equal(patch101.set.jump, '');
  assert.equal('pid' in patch101.set, false);
  const round = core.applyOverlay(base, JSON.parse(JSON.stringify(outOverlay)), { worldId: 'demo' });
  assert.equal(round.size, work.size);
  assert.deepEqual(JSON.parse(JSON.stringify(round.get('9000001'))), JSON.parse(JSON.stringify(work.get('9000001'))));
  // no changes -> empty overlay
  const emptyOverlay = core.buildOverlay(base, base, 'demo');
  const emptySum = core.overlaySummary(emptyOverlay);
  assert.equal(emptySum.add, 0);
  assert.equal(emptySum.patch, 0);
  assert.equal(emptySum.remove, 0);
  // world mismatch / invalid patch / duplicate add errors
  assert.throws(() => core.applyOverlay(base, overlayIn, { worldId: 'other' }), /不一致/);
  assert.throws(() => core.applyOverlay(base, { format: 'isekai-events-overlay', version: 1, add: [{ id: '100', pid: '100', content: 'x' }] }, {}), /重复/);
  assert.throws(() => core.applyOverlay(base, { format: 'isekai-events-overlay', version: 1, patch: [{ id: '999', set: { content: 'x' } }] }, {}), /不存在/);
  assert.throws(() => core.applyOverlay(base, { format: 'nope' }, {}), /overlay/);
  // raw event array import
  const arrImported = core.applyOverlay(base, [{ id: '9000005', pid: '100', content: '数组事件' }], {});
  assert.equal(arrImported.get('9000005').content, '数组事件');

  // lintEvents matrix
  const bad = new Map(base);
  const orphan = core.canonicalEvent({ id: '200', pid: '999', content: '孤儿' });
  bad.set('200', orphan);
  const broken = core.canonicalEvent({
    id: '201', pid: '100', content: '断链', weight: '0', years: 'x', jump: '888',
    yes: '缺后缀', no: '目标缺-777', effects: { nope: 1, hp: 'abc' },
    gates: { hp: { min: 5, max: 1 }, nope: { min: 1 } },
    resourceEffects: { nope2: 1 }, resourceGates: { energy: { min: 3, max: 1 }, nope3: { min: 1 } },
  });
  bad.set('201', broken);
  bad.set('202', core.canonicalEvent({ id: '202', pid: '100', content: '' }));
  const issues = core.lintEvents(bad, {
    attrKeys: ['hp', 'str'], resourceKeys: ['energy'], defaultRootId: '404',
  });
  const codes = issues.map((i) => i.code);
  for (const code of ['orphan_pid', 'bad_jump', 'bad_choice', 'bad_choice_target', 'empty_content',
    'weight_zero', 'bad_years', 'undeclared_effect', 'bad_effect', 'bad_gate',
    'undeclared_resource_effect', 'undeclared_resource_gate', 'bad_resource_gate', 'missing_default_root']) {
    assert.ok(codes.includes(code), 'lint missing ' + code + ' in ' + codes.join(','));
  }
  assert.equal(core.lintEvents(base, { attrKeys: ['hp', 'str'], resourceKeys: ['energy'], defaultRootId: '100' }).length, 0);

  // autoLayout deterministic depth columns
  const layout = core.autoLayout(base, ['100', '101', '102']);
  assert.equal(layout.size, 3);
  assert.ok(layout.get('101').x > layout.get('100').x);
  assert.ok(layout.get('102').x > layout.get('100').x);

  // preview payload integrates with real engine World / Rec
  const preview = core.buildPreviewPayload(basePayload, work);
  assert.equal(Object.keys(preview.events).length, 3);
  assert.equal(preview.events['9000001'].length, 49);
  const world = new api.World(preview);
  assert.equal(world.events.size, 3);
  const rec = world.get('9000001');
  assert.equal(rec.content, '插件/设计器新事件');
  assert.equal(rec.attrEffectFor('hp'), 2);
  assert.equal(rec.attrGateMin('hp'), 1);
  assert.equal(rec.attrGateMax('hp'), 50);
  assert.equal(world.get('101').content, '第一年（改）');
  assert.equal(world.get('102'), null);
  // preview session can start root and apply plugin/new event effects
  const session = new api.Session(world, { talents: [] }, 12345);
  assert.equal(session.start(100), true);
  assert.equal(session.attrs.str, 1);
  assert.equal(session.attrs.hp, 10);

  /* AI 检索 / AI 添加接手（本地语义解析） */
  const aiAttrs = [
    { key: 'hp', label: '生命' }, { key: 'mana', label: '魔力' }, { key: 'str', label: '武力' },
  ];
  const aiRes = [{ key: 'energy', label: '能量' }];
  const aiEvents = new Map(base);
  aiEvents.set('103', core.canonicalEvent({
    id: '103', pid: '100', content: '你父亲留下了一袋金币', weight: '100', years: '2', type: '1',
    yes: '收下-101', no: '拒绝-102', author: 'ydd', str: '2',
  }));
  aiEvents.set('104', core.canonicalEvent({
    id: '104', pid: '104', content: '另一条根事件', weight: '100', years: '0', jump: '101',
  }));
  const parse1 = core.parseAiSearch('2岁 家境+2 的事件', { attrDefs: core.LEGACY_ATTR_KEYS.map((k) => ({ key: k, label: core.ATTR_LABELS[k] })) });
  assert.equal(parse1.ok, true);
  assert.equal(parse1.parsed.year, 2);
  assert.deepEqual(Array.from(parse1.parsed.effects).map((e) => ({ ...e })), [{ key: 'fam', value: 2 }]);
  assert.equal(parse1.parsed.keywords.length, 0);
  assert.equal(core.parseAiSearch('作者 ydd 有选项的结局', { attrDefs: aiAttrs }).parsed.author, 'ydd');
  const search1 = core.aiSearchEvents(aiEvents, '作者 ydd 有选项的结局', { attrDefs: aiAttrs, resourceDefs: aiRes });
  assert.equal(search1.ok, true);
  assert.deepEqual(Array.from(search1.items, (i) => i.id), ['103']);
  const search2 = core.aiSearchEvents(aiEvents, '正文包含父亲的事件', { attrDefs: aiAttrs, resourceDefs: aiRes });
  assert.deepEqual(Array.from(search2.items, (i) => i.id), ['103']);
  const search3 = core.aiSearchEvents(aiEvents, '2岁 武力+2', { attrDefs: aiAttrs, resourceDefs: aiRes });
  assert.deepEqual(Array.from(search3.items, (i) => i.id), ['103']);
  const search4 = core.aiSearchEvents(aiEvents, '有跳转的根事件', { attrDefs: aiAttrs, resourceDefs: aiRes });
  assert.equal(search4.items.some((i) => i.id === '104'), true);
  const search5 = core.aiSearchEvents(aiEvents, '有问题的事件', { attrDefs: aiAttrs, resourceDefs: aiRes, issueIds: new Set(['103']) });
  assert.deepEqual(Array.from(search5.items.map((i) => i.id)), ['103']);
  assert.deepEqual(Array.from(core.aiSearchEvents(aiEvents, 'id 103', { attrDefs: aiAttrs }).items, (i) => i.id), ['103']);
  assert.equal(core.aiSearchEvents(aiEvents, '没有任何匹配词xyz', { attrDefs: aiAttrs }).total, 0);
  assert.equal(core.aiSearchEvents(aiEvents, '  ', { attrDefs: aiAttrs }).ok, false);

  const plan1 = core.planAiEvent(
    '在 #100 下新增 2岁事件，正文：你捡到一枚神秘戒指，生命+3，能量+2，选项：戴上-101 / 丢掉-102',
    { parentId: '', selectedId: '100', events: aiEvents, attrDefs: aiAttrs, resourceDefs: aiRes });
  assert.equal(plan1.ok, true, plan1.error);
  assert.equal(plan1.parentId, '100');
  assert.equal(plan1.event.pid, '100');
  assert.equal(plan1.event.years, '2');
  assert.equal(plan1.event.content, '你捡到一枚神秘戒指');
  assert.equal(plan1.event.effects.hp, 3);
  assert.equal(plan1.event.resourceEffects.energy, 2);
  assert.equal(plan1.event.yes, '戴上-101');
  assert.equal(plan1.event.no, '丢掉-102');
  assert.equal(plan1.warnings.length, 0);
  const plan2 = core.planAiEvent('新增一个 5岁胜利结局：你成为了勇者', {
    parentId: '100', selectedId: '100', events: aiEvents, attrDefs: aiAttrs, resourceDefs: aiRes,
  });
  assert.equal(plan2.ok, true, plan2.error);
  assert.equal(plan2.event.years, '5');
  assert.equal(plan2.event.type, '2');
  assert.equal(plan2.event.content, '你成为了勇者');
  const plan3 = core.planAiEvent('创建根事件 0岁 正文：新的开始', {
    parentId: '100', selectedId: '100', events: aiEvents, attrDefs: aiAttrs, resourceDefs: aiRes,
  });
  assert.equal(plan3.ok, true, plan3.error);
  assert.equal(plan3.root, true);
  assert.equal(plan3.event.pid, '');
  assert.equal(plan3.event.years, '0');
  assert.equal(plan3.event.content, '新的开始');
  const plan4 = core.planAiEvent('新增事件 正文：测试', {
    events: aiEvents, attrDefs: aiAttrs,
  });
  assert.equal(plan4.ok, false);
  const plan5 = core.planAiEvent('在 #100 下新增 1岁事件，正文：测试，选项：走-999', {
    events: aiEvents, attrDefs: aiAttrs,
  });
  assert.equal(plan5.ok, true);
  assert.ok(plan5.warnings.some((w) => w.includes('999')));
  const plan6 = core.planAiEvent('新增事件 2岁 正文：需要勇气，需要 武力>=3', {
    parentId: '100', events: aiEvents, attrDefs: aiAttrs,
  });
  assert.equal(plan6.ok, true, plan6.error);
  assert.equal(plan6.event.isstr, '3');

  // effectiveAges：years=0 的 jump/choice 支线按父/来源继承实际年龄，不再全堆进 0 岁
  const ageEvents = new Map();
  ageEvents.set('1', core.canonicalEvent({ id: '1', pid: '1', content: 'root', years: '0' }));
  ageEvents.set('2', core.canonicalEvent({ id: '2', pid: '1', content: '30岁事件', years: '30', jump: '3' }));
  ageEvents.set('3', core.canonicalEvent({ id: '3', pid: '2', content: 'jump 支线', years: '0', yes: '去-4' }));
  ageEvents.set('4', core.canonicalEvent({ id: '4', pid: '2', content: 'choice 支线', years: '0', jump: '5' }));
  ageEvents.set('5', core.canonicalEvent({ id: '5', pid: '2', content: '更深支线', years: '0', no: '回-1' }));
  ageEvents.set('6', core.canonicalEvent({ id: '6', pid: '1', content: '1岁', years: '1', jump: '7' }));
  ageEvents.set('7', core.canonicalEvent({ id: '7', pid: '999', content: '父缺失但有来源的支线', years: '0' }));
  ageEvents.set('8', core.canonicalEvent({ id: '8', pid: '1', content: '根下0岁', years: '0' }));
  ageEvents.set('9', core.canonicalEvent({ id: '9', pid: '999', content: '完全无来源的孤立支线', years: '0' }));
  // 非默认根的独立剧情树：整棵树归入 'branch'，不能混进 0 岁
  ageEvents.set('20', core.canonicalEvent({ id: '20', pid: '20', content: '独立冒险根', years: '0', jump: '21' }));
  ageEvents.set('21', core.canonicalEvent({ id: '21', pid: '20', content: '冒险支线', years: '0', yes: '继续-22' }));
  ageEvents.set('22', core.canonicalEvent({ id: '22', pid: '20', content: '冒险后续', years: '0' }));
  const ages = core.effectiveAges(ageEvents, { defaultRootId: '1' });
  assert.equal(ages.get('1'), 0);
  assert.equal(ages.get('2'), 30);
  assert.equal(ages.get('3'), 30, 'jump 支线继承父事件 30 岁');
  assert.equal(ages.get('4'), 30, 'choice 支线继承父事件 30 岁');
  assert.equal(ages.get('5'), 30);
  assert.equal(ages.get('6'), 1);
  assert.equal(ages.get('7'), 1, '父缺失但有 jump 来源（6）时继承来源年龄 1 岁');
  assert.equal(ages.get('8'), 0);
  assert.equal(ages.get('9'), 'branch', '缺失父且无来源的断链支线归入支线剧情，不算 0 岁');
  assert.equal(ages.get('20'), 'branch', '非默认根的独立剧情根归入支线剧情');
  assert.equal(ages.get('21'), 'branch');
  assert.equal(ages.get('22'), 'branch');
  // 父缺失但有入边来源时继承来源年龄
  const orphanAges = new Map();
  orphanAges.set('10', core.canonicalEvent({ id: '10', pid: '10', content: 'root', years: '0' }));
  orphanAges.set('11', core.canonicalEvent({ id: '11', pid: '1', content: '800岁来源', years: '800', jump: '12' }));
  orphanAges.set('12', core.canonicalEvent({ id: '12', pid: '999', content: '断链支线', years: '0', no: '去-13' }));
  orphanAges.set('13', core.canonicalEvent({ id: '13', pid: '999', content: '断链支线2', years: '0' }));
  const oa = core.effectiveAges(orphanAges, { defaultRootId: '10' });
  assert.equal(oa.get('10'), 0);
  assert.equal(oa.get('11'), 800);
  assert.equal(oa.get('12'), 800);
  assert.equal(oa.get('13'), 800);

  // layout wraps large child groups into multiple columns
  const wide = new Map();
  wide.set('10', core.canonicalEvent({ id: '10', pid: '10', content: 'root', years: '0' }));
  for (let i = 0; i < 12; i++) {
    const id = String(100 + i);
    wide.set(id, core.canonicalEvent({ id, pid: '10', content: 'c' + i, years: '1' }));
  }
  const wideIds = Array.from(wide.keys());
  const wideLayout = core.autoLayout(wide, wideIds);
  const childXs = new Set(Array.from(wideIds).filter((id) => id !== '10').map((id) => wideLayout.get(id).x));
  assert.ok(childXs.size >= 2, 'many children should wrap into multiple columns');

  console.log('EVENT DESIGNER CORE TEST PASS');
}

try { main(); } catch (error) {
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
}
