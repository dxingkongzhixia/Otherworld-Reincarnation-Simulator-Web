/**
 * tools/audit-profiles/magic.mjs
 *
 * Magic world (《钟停之后》) audit profile: canon/retired terms, key routes, lifespan gates,
 * combat scenes, marker whitelist, POWER-SYSTEM claim checks and the unified simulation policy.
 * All magic-only assertions live here so other worlds never see magic false positives.
 */
import { ATTR_KEYS, INT_MAX, GATE_MIN } from '../audit-lib/constants.mjs';
import { BASE_SCENARIOS, summarizeExtras, dist, round1, round2 } from '../audit-lib/sim.mjs';

const rangeIds = (a, b) => { const out = []; for (let i = a; i <= b; i++) out.push(i); return out; };
const jumpIdsOf = (e) => String(e.jump || '').split(',').map((s) => s.trim()).filter((s) => /^\d+$/.test(s)).map(Number);
const gateIs = (world, id, key, value) => { const e = world.get(id); return !!e && e.isForByKey(key) === value; };
const deltaIs = (world, id, key, value) => { const e = world.get(id); return !!e && e.deltaByKey(key) === value; };

export const RECORD_ONLY_MARKERS = new Set([
  207, 212, 215, 218, 225, 236, 241, 249,
  9110, 9111, 9112, 9113, 9114, 9115,
  9950, 9951, 9952, 9961, 9962, 9963, 9964, 9965,
]);
export const RETIRED_TERMS = [
  '维多利亚帝国', '四片大陆', '四个大陆', '四块大陆', '天使族', '天空之城', '中心大陆', '曜岬',
  '欧若拉教会', '维多利亚王廷', '剥窃', '僀机', '天使战斗傀儡', '天使雕像', '天使的战斗傀儡',
  '天使已经几百年没有出现', '讨伐魔王', '魔王单挑', '和魔王', '立过誓', '教会成员转化', '虔诚信徒',
  '停征后三天', '魔王大军', '魔王抓走', '女皇',
];
export const HARD_TYPOS = [
  '砫手', '清剔', '强硕', '智力地下', '你被的心智被', '剥窃', '僀机', '剑上遍凝聚',
  '怕魔化的你用摧毁了', '范尔克的派来传话的', '炸的灰头土脸', '炸的',
  '震惊的一目', '更本', '漫无目的的', '紧紧的更在',
  '压的死死的', '领悟的很快', '无复活的可能', '敢了来过来', '捆的严严实实', '一颗梧桐树', '紧紧的', '第三个肯定是骗人的',
  // 2026-12-27 术语统一：职业鉴定所线不得回退到旧称/元笑话，非中央大陆施法者统一称“法师”（中央大陆/教会语境见 test_magic_bellfall 的地区扫描）。
  '职业所', '作者目前只开放', '骷髅魔法师', '法师执照',
];
export const ATTR_TEXT = {
  力量: 'str', 体质: 'mag', 智慧: 'wit', 智力: 'wit', 家境: 'fam', 等级: 'phy',
  敏捷: 'agi', 声望: 'charm', 修为: 'phy', 体力: 'lick', 运气: 'lick',
};
// 真实主动/传闻框架；不再用 没有/没/知道/证据/借 这类过宽 token 做整句豁免，
// 否定句由 DEMON_NEGATION_RE 在同分句内单独识别（如 9020961「没有证据能证明魔王本人下令」）。
export const DEMON_FRAME_RE = /战报|传闻|传言|谣言|传说|故事|告示|封印|伪造|童话|戏文|记载|据说|听说|声称|自称|冒称|旗号|旗挂|旧说|流言|神话|说书|谎|杜撰|捏造|从未|并非|不是|无从|无法|不能|不可能|不得|不会|不曾|并未|尚未|被封印|封印着|仍被封印|早已|已经|终会破封|破封而出|母世界|旗下大军/;
export const DEMON_NEGATION_RE = /没有(?:任何)?证据|没有[^，。；]{0,20}(?:下令|命令|派|抓走|魔化|入侵|单挑|亲征|率领|带领|杀|攻击|发动|传话|现身|降临|破封|苏醒|复活)|无证据|不知道|并不|未曾/;
export const DEMON_ACTIVE_RE = /魔王(?:本人|亲自)?(?:派|下令|命令|建造|抓走|魔化|入侵|单挑|亲征|率领|带领|扔|把|将|杀|攻击|发动|传话|现身|降临|破封|苏醒|复活)/;

// 底本 6 条第 4 分档（9103）记录节点：3 回合最多在第 3 回合结算前到达 9102，结构上不可达；
// 第三轮已改为不授/不删 9103，保留原文记录并在此显式登记为“按设计不可达”（POWER §3/§5.4）。
export const LEGACY_UNREACHABLE_9103 = new Map([
  [9030008, '学院演武第 4 分档记录（talent_id 9103，无授/删）；3 回合结构不可达，保留底本记录'],
  [9030016, '学院演武第 4 分档记录（talent_id 9103，无授/删）；3 回合结构不可达，保留底本记录'],
  [9030027, '学院演武第 4 分档记录（talent_id 9103，无授/删）；3 回合结构不可达，保留底本记录'],
  [9030035, '学院演武第 4 分档记录（talent_id 9103，无授/删）；3 回合结构不可达，保留底本记录'],
  [9030046, '学院演武第 4 分档记录（talent_id 9103，无授/删）；3 回合结构不可达，保留底本记录'],
  [9030054, '学院演武第 4 分档记录（talent_id 9103，无授/删）；3 回合结构不可达，保留底本记录'],
]);

export const INTENTIONAL_OPTION_CASES = new Map([
  [1210186, '逃跑→1210187 授 203（退守线，POWER-SYSTEM §三 已登记）'],
  [1210199, '逃跑→1210187 授 203（退守线，POWER-SYSTEM §三 已登记）'],
]);
export const ADD_PID_ANCESTOR_EXEMPT = new Map([
  [9023014, '突袭胜线桥接：pid=1210205，但由突袭胜场结算进入 1210205'],
  [9011090, '主线终章组：pid=9020000 仅作分组，由 9020010/9023300 等进入'],
  [9011100, '主线终章组：pid=9020000 仅作分组，由 9020010/9023300 等进入'],
  [9011110, '主线终章组：pid=9020000 仅作分组，由 9020010/9023300 等进入'],
  [9011120, '主线终章组：pid=9020000 仅作分组，由 9020010/9023300 等进入'],
]);

// ---- 底本遗留问题白名单（每项写明理由；POWER-SYSTEM §5.3/§5.4 同步登记） ----
export const DEAD_POOL_ALLOWLIST = new Map([
  [1050212, '底本“特殊岛屿”占位池：子事件 1050217–1050219 均 weight=0，保留停用记录不接线（POWER §5.3）'],
  [1050221, '底本“特殊岛屿”占位池：子事件 1050226–1050228 均 weight=0，保留停用记录不接线（POWER §5.3）'],
]);
export const PLACEHOLDER_ALLOWLIST = new Map([
  [1000923, '底本“（预留）”占位事件，不在任何 jump 表内，保留原文（POWER §5.3）'],
  [1000924, '底本“（预留）”占位事件，不在任何 jump 表内，保留原文（POWER §5.3）'],
  [1000925, '底本“（预留）”占位事件，不在任何 jump 表内，保留原文（POWER §5.3）'],
  [1001042, '底本“——预留”占位事件（pid 1001000，w10，无入边），保留原文（POWER §5.3）'],
  [1001043, '底本“——预留”占位事件（pid 1001000，w10，无入边），保留原文（POWER §5.3）'],
  [1001044, '底本“——预留”占位事件（pid 1001000，w10，无入边），保留原文（POWER §5.3）'],
  [1001045, '底本“——预留”占位事件（pid 1001000，w10，无入边），保留原文（POWER §5.3）'],
]);
export const MARKER_GATE_ALLOWLIST = new Map([
  [407, '底本 1060003 悬赏池整体不可达；1060508/1061009 的 407 门控属遗留悬赏链（POWER §5.4）'],
  [501, '底本 1200150 下水道入口要求 501，但 501 无事件授予也不在天赋表；保留原事件记录（POWER §5.4）'],
  [245, '底本 1210210（w0，空正文）停用入口要求 245；空正文死池记录保留原字段（POWER §5.3/§5.4）'],
]);
export const MARKER_REMOVE_ALLOWLIST = new Map([
  [10, '底本 1220134/1230306 的 deltalent 10 清除旧“剑/信物”记录；10 是天赋表条目而非事件授予标记（POWER §5.4）'],
  [407, '仅不可达悬赏池事件 1061009 移除 407，从未被事件授予（POWER §5.4）'],
]);
export const MARKER_UNREACHABLE_GRANT_ALLOWLIST = new Map([
  [425, '仅 1071040（1060003 不可达悬赏池）授予，旧任务链残留（POWER §5.4）'],
  [426, '仅 1071042（1060003 不可达悬赏池）授予，旧任务链残留（POWER §5.4）'],
  [431, '仅 1071052（1060003 不可达悬赏池）授予，旧任务链残留（POWER §5.4）'],
]);
// 底本正权重但静态不可达事件（非 overlay add）：均为 data/ 底本遗留、无任何入边或仅挂在 w0 父节点下；
// 保留底本原样不接线（批量接线会改变底本分支分布与历史平衡），登记后 audit_world 仅在基线变化时报 P2（POWER §5.4）。
export const LEGACY_UNREACHABLE_BASE_POSITIVE = new Map([
  [1050101, '底本北陆分支（pid 1050028，w999999，jump 1240005）：无任何 jump/选项入边且非根池，底本遗留不可达，保留原字段（POWER §5.4）'],
  [1050211, '底本北陆再访事件（pid 1050207，w30，ismain=1，jump 1240005）：父 1050207 为 w0“留给特殊岛屿的位置”，无入边，底本遗留不可达（POWER §5.4）'],
  [1220104, '底本罗本岛魅魔支线离开结果（pid 1220100，w10，jump 1220005）：1220100 选项只指向 1220101/1220102，无入边，底本遗留不可达（POWER §5.4）'],
  [1210211, '底本空正文死池子事件（pid 1210210，w10，仅含体力消耗行）：父 1210210 为 w0 空正文停用入口，默认 1000001 根池不可达，保留原文不接线（POWER §5.3/§5.4）'],
  [1210212, '底本空正文死池子事件（pid 1210210，w10，空正文）：父 1210210 为 w0 空正文停用入口，默认 1000001 根池不可达；仅以 1210210 为根时可抽到，保留原字段不补文不接线（POWER §5.3/§5.4）'],
  [1210213, '底本空正文死池子事件（pid 1210210，w10，仅含体力消耗行）：父 1210210 为 w0 空正文停用入口，默认 1000001 根池不可达，保留原文不接线（POWER §5.3/§5.4）'],
]);
export const LEGACY_OPTION_LABEL_FALSE_POSITIVES = new Map([
  [1000510, '太危险了→制止 / 一起出去→跟去：叙述性选择，非“否定→奖励/结束”启发式场景'],
  [1001011, '无视→买药装镇定 / 打招呼：两条都是正常结果，无奖励语义冲突'],
  [1210120, '留宿→1220122 / 离开→1210121：两目标均为普通后续节点，非结束/奖励事件'],
  [1240180, '不去→1240183 / 去→1240181：两目标均为普通后续节点'],
  [1260100, '买→1260102 / 不买→1260101：两目标均为普通商店结果，非奖励/结束误判'],
  [1260150, '不买→1260152 / 买→1260151：两目标均为普通商店结果，非奖励/结束误判'],
]);
export const LEGACY_BRACKET_MISMATCH_WAIVER = {
  events: 99, mismatches: 120, separatorlessEvents: 9, separatorlessMentions: 21,
  rationale: '底本遗留括号奖励文案↔数值字段不一致（120 处/99 条事件，均为 overlay 未覆盖的底本事件；其中含 9 条无分隔符/缺符号/倒序写法的底本括号共 21 个属性词；多数是底本只写叙述性属性提示而无数值字段，批量补数值会改变统一口径实测平衡，故保留底本原样并登记为遗留口径；overlay 覆盖事件必须保持 0 处不一致；1302114 已在第十轮 patch 并于第十一轮把文案改为与字段 wit+3/phy+1 一致的【智慧+3，等级+1】，退出底本基线）',
};
export const LEGACY_PUNCTUATION_WAIVER = {
  events: 114, totalMentions: 132,
  byToken: {
    '..': { events: 88, mentions: 106 },
    '，，': { events: 23, mentions: 23 },
    '。。': { events: 2, mentions: 2 },
    '？？': { events: 0, mentions: 0 },
    '！！': { events: 1, mentions: 1 },
  },
  ids: [
    1000057, 1000216, 1000218, 1000323, 1000417, 1000418, 1000419, 1000530, 1000531, 1000532, 1000533, 1000534,
    1000535, 1000615, 1000617, 1200028, 1200029, 1200042, 1200050, 1202187, 1202191, 1202193,
    1202217, 1210024, 1210031, 1210120, 1210131, 1210132, 1210140, 1210150, 1210151, 1210152, 1220133, 1220134,
    1230014, 1230018, 1230021, 1230024, 1230028, 1230101, 1230102, 1230130, 1230131, 1230140, 1230142, 1230150,
    1230151, 1230180, 1230190, 1230334, 1300104, 1300214, 1300216, 1300217, 1300301, 1300304, 1300307, 1300309,
    1300310, 1300311, 1300312, 1300313, 1300314, 1300399, 1300411, 1300503, 1300505, 1300506, 1300508, 1300511,
    1300512, 1300513, 1300514, 1300515, 1300516, 1300599, 1302603, 1302605, 1302606, 1302607, 1302609, 1302610,
    1302708, 1302709, 1302712, 1302713, 1302714, 1302715, 1302799, 1302806, 1302813, 1800225, 1800418, 1800419,
    1800420, 1800518, 1800519, 1800520, 1800618, 1800619, 1800620, 1801118, 1801119, 1801120, 1801918, 1801919,
    1801920, 1802118, 1802119, 1802120, 1803218, 1803219, 1803220, 1803418,
  ],
  rationale: '底本遗留重复标点（114 条事件/132 处：ASCII ".." 88 条/106 处、全角 "，，" 23/23、"。。" 2/2、"！！" 1/1），均为 overlay 未覆盖的底本文字；属装饰性遗留标点，批量改底本正文会改变历史文本，故按遗留口径锁定基线；overlay 覆盖事件必须保持 0 处（1000213/1230027 已在第九轮 patch 为句号；1100112/1100113 已在第十二轮术语 patch 中清理“？？？？”元笑话，退出底本基线）',
};
export const LEGACY_WEIGHT_LEAK_WAIVER = {
  count: 478, endLeaks: 13, maxRatioPct: 1.11,
  // 第十二轮只改这些底本事件的 content（术语统一：骷髅法师/史莱姆岛女法师），未动 weight/jump，
  // 因此其既有 w999999 漏出仍按底本遗留口径统计，不因“仅文本 patch”被误判为 overlay 新增漏出。
  contentOnlyOverlayIds: [1301403, 1800701, 1800706, 1800708, 1800718],
  rationale: '底本遗留 w999999 级优先分支在最大 roll 下可漏到低权重兜底（478 处，最大 1240005→1240170 约 1.11%，其中 13 处漏入 type=1/2 终止事件）；均来自 data/ 底本，overlay 覆盖事件必须保持 0 处漏出（contentOnlyOverlayIds 为仅改 content、未动 weight/jump 的底本事件，仍计入本遗留基线），批量改底本权重会改变历史分支分布，故按遗留口径登记',
};

export const KEY_ROUTES = [
  { id: 'firestone-202', title: '火炼石 202 路线', ids: [1050203, 1210058, 1210060, 1210062, 1210192, 9030600] },
  { id: 'prison-2f-3f', title: '罗本岛二层/三层', ids: [1220140, 1220141, 1220142, 1220143, 1220170, 1220172, 1220173, 1220174, 1220175, ...rangeIds(1220028, 1220042)] },
  { id: 'worldtree-bai-bridge', title: '世界之树/白洛竹桥接', ids: [1210205, 9023010, 9023011, 9023012, 9023013, 9023014, 1210206] },
  { id: 'terminal-epilogues', title: '终章标记回声', ids: rangeIds(9031020, 9031040) },
  { id: 'side-arcs', title: '短支线（9020800–9020975）', idRange: [9020800, 9020975] },
  { id: 'long-life-entries', title: '九条长线入口', ids: [9021000, 9021100, 9021200, 9021300, 9021400, 9021500, 9021600, 9021700, 9021800] },
  { id: 'long-life-milestones', title: '长线里程碑', ids: [9021010, 9021020, 9021030, 9021040, 9021110, 9021120, 9021210, 9021220, 9021230, 9021310, 9021320, 9021330, 9021410, 9021420, 9021430, 9021510, 9021520, 9021530, 9021610, 9021620, 9021630, 9021710, 9021720, 9021730, 9021810, 9021820, 9021830] },
  { id: 'lifespan-generic', title: '通用寿限门', ids: [9022000, 9022066, 9022010, 9022069, 9022020, 9022073, 9022030, 9022077, 9022058, 9022081] },
  { id: 'lifespan-discipline', title: '主修寿限门', ids: [9020003, 9020007, 9022005, 9022006, 9020006] },
  { id: 'combat-scenes', title: '战斗场景入口', ids: [9030000, 9030200, 9030400, 9030600, 9030800] },
];

export const LIFESPAN_GATES = [
  { id: 'generic-70', route: 'generic', age: 70, hubs: [9022066], pass: [9022001], pay: [9022068] },
  { id: 'generic-110', route: 'generic', age: 110, hubs: [9022069], pass: [9022011], pay: [9022072] },
  { id: 'generic-180', route: 'generic', age: 180, hubs: [9022073], pass: [9022021], pay: [9022076] },
  { id: 'generic-250', route: 'generic', age: 250, hubs: [9022077], pass: [9022031], pay: [9022080] },
  { id: 'generic-329', route: 'generic', age: 329, hubs: [9022081], pass: [9022041], pay: [9022083] },
  { id: 'discipline-110', route: 'discipline', age: 110, hubs: [9020007, 9022084], pass: [9020106, 9020208, 9020306, 9020408, 9020508], pay: [9022093] },
  { id: 'discipline-180', route: 'discipline', age: 180, hubs: [9022005], pass: [9022085], pay: [9022087] },
  { id: 'discipline-250', route: 'discipline', age: 250, hubs: [9022006], pass: [9022088], pay: [9022090] },
  { id: 'discipline-329', route: 'discipline', age: 329, hubs: [9020006], pass: [9020107, 9020209, 9020307, 9020409, 9020509], pay: [9022092] },
];
export const RETIRE_EVENT = 9020009;
export const COMBAT_SCENES = [
  { id: 'academy', name: '学院演武', entry: 9030000, atk: 9030003, def: 9030004, range: [9030000, 9030063] },
  { id: 'prison', name: '罗本岛越狱', entry: 9030200, atk: 9030210, def: 9030211, range: [9030200, 9030272] },
  { id: 'tree-first', name: '世界之树首战', entry: 9030400, atk: 9030410, def: 9030411, range: [9030400, 9030472] },
  { id: 'firestone-raid', name: '火炼石突袭', entry: 9030600, atk: 9030610, def: 9030611, range: [9030600, 9030672] },
  { id: 'tree-fallback', name: '世界之树突袭兜底', entry: 9030800, atk: 9030810, def: 9030811, range: [9030800, 9030872] },
];
export const COMBAT_ENTRY_BY_ID = new Map(COMBAT_SCENES.map((s) => [s.entry, s]));
export const TEMP_MARKERS = [9100, 9101, 9102, 9103, 229, 228];

export function simOverrides(seed, mode) {
  const t = seed % 5;
  const o = {};
  if (mode === 'noschool') {
    o[1100100] = false;
    o[9020300] = false;
  } else {
    o[1100100] = true;
    for (const id of [1100103, 1100104, 1100105, 1100106]) o[id] = t === 1; // t1 拒绝邀请（是=不当），其余接受（否=成为）
    o[1100107] = t !== 1; // t1 去教区见习（否），其余继续职业鉴定（是）
    o[9020300] = t === 2; // t2 接受贺迭契约转修 9903
    o[9020400] = t === 3; // t3 力宗（是），其余否（气宗/默认）
  }
  o[1000903] = false; // 不跟白洛竹下第四层
  o[1000907] = true; // 拒绝白洛竹
  o[1000931] = seed % 2 === 1; // 按 seed%2 交替不帮/帮他
  o[1210058] = true; o[1210060] = true; // 世界之树 202 路线：白洛竹送的→先不吸收
  o[1210186] = seed % 4 === 0; o[1210199] = seed % 4 === 0; // seed%4==0 逃跑，否则留下
  o[1210188] = seed % 5 !== 0; // seed%5==0 继续前进（否），否则撤退（是）
  o[1210196] = seed % 2 === 0; o[1050041] = seed % 2 === 0;
  o[9023200] = seed % 2 === 0; o[9011120] = seed % 2 === 0;
  o[9011110] = seed % 3 === 0;
  for (const id of [9020003, 9022000, 9022010, 9022020, 9022030, 9022040]) o[id] = true; // 不交棒
  return o;
}

// ---- POWER-SYSTEM.md 声明核对 ----
export function buildStaticClaims(world) {
  const claims = [];
  const add = (claim, ok, actual) => claims.push({ kind: 'static', claim, ok: !!ok, actual });
  add('合并后事件 6,912 / 160 根', world.events.size === 6912 && world.roots.length === 160, `${world.events.size} 事件 / ${world.roots.length} 根`);
  for (const [id, key, val] of [
    [9022001, 'phy', 30], [9022011, 'phy', 45], [9022021, 'phy', 75], [9022031, 'phy', 100], [9022041, 'phy', 140],
  ]) add(`通用寿限门槛 ${id} ${key}≥${val}`, gateIs(world, id, key, val), world.get(id) ? world.get(id).isForByKey(key) : 'missing');
  for (const [id, key, val] of [
    [9020106, 'wit', 68], [9020208, 'wit', 64], [9020306, 'mag', 26], [9020408, 'str', 22], [9020508, 'agi', 12],
    [9022085, 'phy', 80], [9022088, 'phy', 115],
  ]) add(`主修寿限门槛 ${id} ${key}≥${val}`, gateIs(world, id, key, val), world.get(id) ? world.get(id).isForByKey(key) : 'missing');
  for (const id of [9020107, 9020209, 9020307, 9020409, 9020509]) add(`主修 329 终章 ${id} phy≥160`, gateIs(world, id, 'phy', 160), world.get(id) ? world.get(id).isForByKey('phy') : 'missing');
  for (const [id, key, val] of [
    [9022068, 'phy', -3], [9022068, 'mag', -2], [9022072, 'phy', -4], [9022072, 'mag', -3],
    [9022076, 'phy', -5], [9022076, 'mag', -4], [9022076, 'str', -2],
    [9022080, 'phy', -6], [9022080, 'mag', -5], [9022080, 'fam', -3],
    [9022083, 'phy', -8], [9022083, 'mag', -6],
  ]) add(`通用付代价 ${id} ${key}${val}`, deltaIs(world, id, key, val), world.get(id) ? world.get(id).deltaByKey(key) : 'missing');
  for (const [label, id, key, val] of [
    ['学院演武强攻', 9030003, 'phy', 12], ['学院演武稳守', 9030004, 'wit', 16],
    ['罗本岛越狱强攻', 9030210, 'phy', 26], ['罗本岛越狱稳守', 9030211, 'str', 10],
    ['世界之树首战强攻', 9030410, 'phy', 20], ['世界之树首战稳守', 9030411, 'wit', 32],
    ['火炼石突袭强攻', 9030610, 'phy', 32], ['火炼石突袭稳守', 9030611, 'str', 18],
    ['突袭兜底强攻', 9030810, 'phy', 34], ['突袭兜底稳守', 9030811, 'str', 20],
  ]) {
    const action = world.get(id);
    let actual = 'missing';
    if (action) {
      const wins = [];
      for (const tid of jumpIdsOf(action)) {
        const t = world.get(tid);
        if (!t) continue;
        for (const k of ATTR_KEYS) if (t.isForByKey(k) > GATE_MIN) wins.push(`${k}≥${t.isForByKey(k)}`);
      }
      actual = wins[0] || '无门槛';
      add(`${label} ${key}≥${val}`, wins.includes(`${key}≥${val}`), actual);
    } else add(`${label} ${key}≥${val}`, false, actual);
  }
  {
    const pool = world.get(1220005);
    add('1220005 列出 47 个子事件', !!pool && jumpIdsOf(pool).length === 47, pool ? jumpIdsOf(pool).length : 'missing');
    add('1220004 权重 200', world.get(1220004)?.weight === 200, world.get(1220004)?.weight);
    const badThird = rangeIds(1220028, 1220042).filter((id) => world.get(id)?.weight !== 10 || !pool || !jumpIdsOf(pool).includes(id));
    add('1220028–1220042 权重 10 且列入 1220005', badThird.length === 0, badThird.length ? `异常 ${badThird.join(',')}` : 'ok');
    add('1220140 权重 40 且 jump 1220141', world.get(1220140)?.weight === 40 && world.get(1220140)?.jump === '1220141', `${world.get(1220140)?.weight}/${world.get(1220140)?.jump}`);
    add('1220142 设 site 22 且 jump 1220143', world.get(1220142)?.issite === 22 && world.get(1220142)?.jump === '1220143', `${world.get(1220142)?.issite}/${world.get(1220142)?.jump}`);
    add('1220170 权重 120', world.get(1220170)?.weight === 120, world.get(1220170)?.weight);
    add('1220175 设 site 23 且 jump 1220005', world.get(1220175)?.issite === 23 && world.get(1220175)?.jump === '1220005', `${world.get(1220175)?.issite}/${world.get(1220175)?.jump}`);
  }
  add('1210201 jump 为 9030600,9030800,1210202,1210203', world.get(1210201)?.jump === '9030600,9030800,1210202,1210203', world.get(1210201)?.jump);
  add('1210202/1210203 停用为 weight 0', world.get(1210202)?.weight === 0 && world.get(1210203)?.weight === 0, `${world.get(1210202)?.weight}/${world.get(1210203)?.weight}`);
  add('1210191 jump 为 1210192,1210207', world.get(1210191)?.jump === '1210192,1210207', world.get(1210191)?.jump);
  add('1210193 停用为 weight 0', world.get(1210193)?.weight === 0, world.get(1210193)?.weight);
  add('1210207→1210189→1210190→1210206 且 1210190 读取 203', world.get(1210207)?.jump === '1210189' && world.get(1210189)?.jump === '1210190' && world.get(1210190)?.talentId === 203 && world.get(1210190)?.jump === '1210206', `${world.get(1210207)?.jump}/${world.get(1210189)?.jump}/${world.get(1210190)?.talentId}/${world.get(1210190)?.jump}`);
  add('9023010 jump 为 9023011,9023012,9023013', world.get(9023010)?.jump === '9023011,9023012,9023013', world.get(9023010)?.jump);
  add('9023014 授予 9968 且 9023013 读取 9968', world.get(9023014)?.isTalentId === 9968 && world.get(9023013)?.talentId === 9968, `${world.get(9023014)?.isTalentId}/${world.get(9023013)?.talentId}`);
  {
    const intMaxIds = [9022001, 9022011, 9022021, 9022031, 9022041, 9020106, 9020208, 9020306, 9020408, 9020508, 9022085, 9022088, 9020107, 9020209, 9020307, 9020409, 9020509, 1210192, 9030600, 9031021, 9031024, 9031027, 9031030, 9031033, 9031036, 9031039];
    const bad = intMaxIds.filter((id) => world.get(id)?.weight !== INT_MAX);
    add('优先分支权重均为 2147483647', bad.length === 0, bad.length ? `非 INT_MAX: ${bad.join(',')}` : 'ok');
  }
  add('9020301 jump 含 9020316', jumpIdsOf(world.get(9020301) || {}).includes(9020316), world.get(9020301)?.jump);
  add('9020316 无条件回 9020302', world.get(9020316)?.talentId === 0 && world.get(9020316)?.jump === '9020302', `${world.get(9020316)?.talentId}/${world.get(9020316)?.jump}`);
  add('328 岁门 9020006/9022058 branchyears=328-328', world.get(9020006)?.branchyears === '328-328' && world.get(9022058)?.branchyears === '328-328', `${world.get(9020006)?.branchyears}/${world.get(9022058)?.branchyears}`);
  add('202 由 1210062 授予、1210192/9030600 读取', world.get(1210062)?.isTalentId === 202 && world.get(1210192)?.talentId === 202 && world.get(9030600)?.talentId === 202, `${world.get(1210062)?.isTalentId}/${world.get(1210192)?.talentId}/${world.get(9030600)?.talentId}`);
  add('1210206 清除 229', world.get(1210206)?.deltalent === 229, world.get(1210206)?.deltalent);
  for (const [id, key, val] of [[9020004, 'phy', 1], [9020005, 'mag', 1], [9022050, 'phy', 1], [9022051, 'wit', 1]]) {
    add(`年度填充 ${id} ${key}+1`, deltaIs(world, id, key, val), world.get(id) ? world.get(id).deltaByKey(key) : 'missing');
  }
  // 第七轮静态补丁断言
  add('1200004 权重 2147483647', world.get(1200004)?.weight === INT_MAX, world.get(1200004)?.weight);
  add('1303805 权重 2147483647', world.get(1303805)?.weight === INT_MAX, world.get(1303805)?.weight);
  add('1050042 精确 years=61 且无冗余 branchyears', world.get(1050042)?.years === 61 && !world.get(1050042)?.branchyears, `${world.get(1050042)?.years}/${world.get(1050042)?.branchyears}`);
  add('9020010 精确 years=329 且无冗余 branchyears/number', world.get(9020010)?.years === 329 && !world.get(9020010)?.branchyears && world.get(9020010)?.number === 0, `${world.get(9020010)?.years}/${world.get(9020010)?.branchyears}/${world.get(9020010)?.number}`);
  add('9020010 跳 9023200（读 9954），9023201/9023202 回 9011090', world.get(9020010)?.jump === '9023200' && world.get(9023200)?.talentId === 9954 && world.get(9023201)?.jump === '9011090' && world.get(9023202)?.jump === '9011090', `${world.get(9020010)?.jump}/${world.get(9023200)?.talentId}/${world.get(9023201)?.jump}/${world.get(9023202)?.jump}`);
  for (const id of [1000213, 1230027]) {
    const c = String(world.get(id)?.content || '');
    add(`${id} 无 ".." 残留且以句号收束`, !c.includes('..') && c.includes('。'), c);
  }
  add('1001204 施舍了两枚', String(world.get(1001204)?.content || '').includes('施舍了两枚'), world.get(1001204)?.content);
  add('1303391 回家的船票', String(world.get(1303391)?.content || '').includes('回家的船票'), world.get(1303391)?.content);
  add('1303804 她师傅', String(world.get(1303804)?.content || '').includes('她师傅'), world.get(1303804)?.content);
  for (const id of [9030871, 9030872]) {
    const c = String(world.get(id)?.content || '');
    add(`${id} 无 202 兜底胜场文案`, !c.includes('火炼石持有者') && c.includes('逼退了寒冬骑士'), c);
  }
  // 第八轮静态补丁断言
  {
    const c = String(world.get(9023013)?.content || '');
    add('9023013 不写火炼石压制（202 与无 202 胜场共用）', !c.includes('火炼石压制') && c.includes('众人合力逼退寒冬骑士'), c);
  }
  add('1210141 无 ".." 省略号残留', !String(world.get(1210141)?.content || '').includes('..'), world.get(1210141)?.content);
  add('1220135 "小心翼翼地问"', String(world.get(1220135)?.content || '').includes('小心翼翼地问') && !String(world.get(1220135)?.content || '').includes('小心翼翼的问'), world.get(1220135)?.content);
  add('1210203 停用且文本修正（亦/慢慢）', world.get(1210203)?.weight === 0 && String(world.get(1210203)?.content || '').includes('传说之间亦有差异') && !String(world.get(1210203)?.content || '').includes('也亦'), `${world.get(1210203)?.weight}`);
  {
    const ids = [...LEGACY_UNREACHABLE_9103.keys()];
    const bad = ids.filter((id) => { const e = world.get(id); return !e || e.talentId !== 9103 || e.isTalentId === 9103 || e.deltalent === 9103; });
    add('底本 6 条 9103 记录节点不授/不删 9103（3 回合结构不可达，白名单登记）', ids.length === 6 && bad.length === 0, bad.length ? `异常 ${bad.join(',')}` : 'ok');
  }
  // 第十轮底本遗留文本/称谓 patch 断言（overlay 覆盖后应清零）
  {
    const c1302305 = String(world.get(1302305)?.content || '');
    add('1302305 震惊的一幕且残句改为“你准备怎么办？”', c1302305.includes('震惊的一幕') && !c1302305.includes('震惊的一目') && c1302305.includes('你准备怎么办？') && !c1302305.includes('你准备。'), c1302305);
    const c1302308 = String(world.get(1302308)?.content || '');
    add('1302308 根本/捆得严严实实/赶了过来（无旧错字残留）', c1302308.includes('根本') && !c1302308.includes('更本') && c1302308.includes('捆得严严实实') && c1302308.includes('赶了过来') && !c1302308.includes('捆的严') && !c1302308.includes('敢了来'), c1302308);
    const c1302114 = String(world.get(1302114)?.content || '');
    add('1302114 根本/压得死死的/领悟得很快/不可能复活/【智慧+3，等级+1】', c1302114.includes('根本') && !c1302114.includes('更本') && c1302114.includes('压得死死的') && c1302114.includes('领悟得很快') && c1302114.includes('不可能复活') && c1302114.includes('【智慧+3，等级+1】') && !c1302114.includes('压的死') && !c1302114.includes('领悟的很快') && !c1302114.includes('无复活的可能'), c1302114);
    const c1302309 = String(world.get(1302309)?.content || '');
    add('1302309 拜见国王（与同链国王称谓统一）', c1302309.includes('拜见国王') && !c1302309.includes('拜见皇帝'), c1302309);
    const c1230330 = String(world.get(1230330)?.content || '');
    const c1260368 = String(world.get(1260368)?.content || '');
    add('1230330 漫无目的地/一棵梧桐树 与 1260368 路牌指代', c1230330.includes('漫无目的地') && !c1230330.includes('漫无目的的') && c1230330.includes('一棵梧桐树') && !c1230330.includes('一颗梧桐树') && c1260368.includes('这牌子肯定是骗人的') && !c1260368.includes('第三个'), `${c1230330} || ${c1260368}`);
    const c1240143 = String(world.get(1240143)?.content || '');
    add('1240143 紧紧地跟在她身后', c1240143.includes('紧紧地跟在她身后') && !c1240143.includes('紧紧的') && !c1240143.includes('更在'), c1240143);
  }
  return claims;
}

export function withinTolerance(claimed, actual, kind) {
  if (typeof actual !== 'number' || !Number.isFinite(actual)) return false;
  // 固定种子 + 确定性引擎：计数/属性值必须完全相等；一位小数比率允许四舍五入误差 0.05pp。
  if (kind === 'rate') return Math.abs(actual - claimed) <= 0.05;
  return actual === claimed;
}
const sumRange = (vl, a, b) => { let s = 0; for (let id = a; id <= b; id++) s += vl.get(id) || 0; return s; };
export function buildMeasuredClaims(world, natural, noSchool, claimScenarios = {}) {
  const claims = [];
  const add = (claim, claimed, actual, kind = 'count') => claims.push({ kind: 'measured', claim, claimed, actual, ok: withinTolerance(claimed, actual, kind) });
  const vl = natural._visitedLives;
  const ex = natural._extras || {};
  const nv = (id) => vl.get(id) || 0;
  const sum = summarizeExtras(natural, MAGIC_SIM_POLICY, world);
  // 自然路线 / 罗本岛 / 枢纽
  add('自然 1000 种子抵达 1210180 人数', 904, nv(1210180));
  // 1210180 触发年龄与触发时属性分布（第十轮实测声明锁定）
  {
    const snaps = (natural._extras && natural._extras.visitSnapshots && natural._extras.visitSnapshots[1210180]) || [];
    const ageD = dist(snaps.map((s) => s.year));
    const phyD = dist(snaps.map((s) => s.attrs.phy || 0));
    const magD = dist(snaps.map((s) => s.attrs.mag || 0));
    const strD = dist(snaps.map((s) => s.attrs.str || 0));
    const addDist = (label, d, stats) => {
      if (!d) { add(label, 0, null); return; }
      for (const [k, claimed] of Object.entries(stats)) add(`${label} ${k}`, claimed, d[k]);
    };
    add('1210180 触发快照人数', 904, ageD ? ageD.n : 0);
    addDist('1210180 触发年龄', ageD, { min: 23, p10: 30, median: 40, p90: 56, max: 89 });
    addDist('1210180 触发时 phy', phyD, { min: 5, p10: 11, median: 16, p90: 25, max: 39 });
    addDist('1210180 触发时 mag', magD, { min: 4, median: 15, max: 27 });
    addDist('1210180 触发时 str', strD, { min: 0, median: 7, max: 25 });
  }
  add('1210181 分组 1210182 诱敌组', 720, ex.visits1210182);
  add('1210181 分组 1210183 攻坚组', 129, ex.visits1210183);
  add('1210181 分组 1210184 奇袭队', 55, ex.visits1210184);
  add('自然 1000 种子活到 330 岁人数', 839, natural.reached330);
  add('15–16 岁止步人数', 71, natural.earlyTeen);
  add('48–50 岁止步人数', 89, nv(1220103) + nv(1805065) + nv(1805165));
  add('1220103 罗本岛底本致死例数', 50, nv(1220103));
  add('1805065 罗本岛底本致死例数', 35, nv(1805065));
  add('1805165 二层底本致死例数', 4, nv(1805165));
  add('178 岁 1802170 早止例数', 1, nv(1802170));
  add('1220140 到达人生数', 146, nv(1220140));
  add('1220141 到达人生数', 146, nv(1220141));
  add('1220142 到达人生数', 146, nv(1220142));
  add('1220170 到达人生数', 71, nv(1220170));
  add('1220175 到达人生数', 71, nv(1220175));
  add('第三层见闻 1220028–1220042 触发次数', 119, sumRange(vl, 1220028, 1220042));
  add('第三层见闻到达人生数', 46, ex.thirdLayerLives || 0);
  add('最终持有 9902 人数', 129, ex.d9902);
  add('见过 1100107 人数', 213, ex.visited1100107);
  add('抵达 1210180 者持 202 比例 %', 100, ex.r180 ? round1((ex.r180With202 / ex.r180) * 100) : 0, 'rate');
  add('进入 1000928 枢纽者到达 1000991/1000997 比例 %', 100, ex.hub1000928 ? round1((ex.hub1000928Ok / ex.hub1000928) * 100) : 0, 'rate');
  add('进入 1000928 枢纽人生数', 407, ex.hub1000928 || 0);
  add('1000928 枢纽到达 1000991/1000997 人生数', 407, ex.hub1000928Ok || 0);
  // 战斗入口 / 通过 / 胜率
  const addCombat = (id, label, e) => {
    const c = sum.combat[id];
    add(`${label}触发人数`, e.entered, c.entered);
    add(`${label}强攻通过人数`, e.atk, c.atkPass);
    add(`${label}稳守通过人数`, e.def, c.defPass);
    add(`${label}能赢姿态获胜人数`, e.win, c.eitherWin);
    add(`${label}落败人数`, e.entered - e.win, c.entered - c.eitherWin);
    add(`${label}强攻通过率 %`, e.atkPct, c.atkPct, 'rate');
    add(`${label}稳守通过率 %`, e.defPct, c.defPct, 'rate');
    add(`${label}能赢姿态胜率 %`, e.winPct, c.winPct, 'rate');
  };
  addCombat('academy', '学院演武', { entered: 433, atk: 228, def: 252, win: 364, atkPct: 52.7, defPct: 58.2, winPct: 84.1 });
  addCombat('prison', '罗本岛越狱', { entered: 324, atk: 100, def: 125, win: 179, atkPct: 30.9, defPct: 38.6, winPct: 55.2 });
  addCombat('tree-first', '世界之树首战', { entered: 134, atk: 38, def: 64, win: 73, atkPct: 28.4, defPct: 47.8, winPct: 54.5 });
  addCombat('firestone-raid', '火炼石突袭', { entered: 55, atk: 14, def: 21, win: 28, atkPct: 25.5, defPct: 38.2, winPct: 50.9 });
  // 战斗入口触发时属性分布（POWER §二/§三 现行数字锁定）
  {
    const addAttrDist = (label, sceneId, key, stats) => {
      const d = sum.combat[sceneId] && sum.combat[sceneId].attrs && sum.combat[sceneId].attrs[key];
      if (!d) { add(`${label} ${key} 分布`, 0, null); return; }
      for (const [k, claimed] of Object.entries(stats)) add(`${label} ${key} ${k}`, claimed, d[k]);
    };
    addAttrDist('学院演武触发时', 'academy', 'phy', { min: 4, median: 12, max: 21 });
    addAttrDist('世界之树首战触发时', 'tree-first', 'phy', { min: 8, median: 17, max: 27 });
    addAttrDist('世界之树首战触发时', 'tree-first', 'wit', { min: 19, median: 31, max: 47 });
    addAttrDist('火炼石突袭触发时', 'firestone-raid', 'phy', { min: 28, median: 29, max: 39 });
    addAttrDist('火炼石突袭触发时', 'firestone-raid', 'str', { min: 4, median: 17, max: 22 });
  }
  // 主修寿限门 110/180/250/329 与五系 110 岁通过/付代价
  const ls = sum.lifespan;
  for (const [id, label, pass, pay, visited] of [
    ['discipline-110', '主修 110 岁门', 556, 284, 840],
    ['discipline-180', '主修 180 岁门', 450, 389, 839],
    ['discipline-250', '主修 250 岁门', 484, 355, 839],
    ['discipline-329', '主修 329 岁门', 463, 376, 839],
  ]) {
    add(`${label}到达人生数`, visited, ls[id].visited);
    add(`${label}达标通过人生数`, pass, ls[id].pass);
    add(`${label}付代价人生数`, pay, ls[id].pay);
  }
  add('主修 110 岁总达标率 %', 66.2, round1((ls['discipline-110'].pass / ls['discipline-110'].visited) * 100), 'rate');
  add('主修 180 岁达标率 %', 53.6, round1((ls['discipline-180'].pass / ls['discipline-180'].visited) * 100), 'rate');
  add('主修 250 岁达标率 %', 57.7, round1((ls['discipline-250'].pass / ls['discipline-250'].visited) * 100), 'rate');
  add('主修 329 岁达标率 %', 55.2, round1((ls['discipline-329'].pass / ls['discipline-329'].visited) * 100), 'rate');
  const school110 = ex.school110 || {};
  for (const [school, pass, pay, visited, pct] of [
    ['9901', 131, 43, 174, 75.3], ['9902', 70, 53, 123, 56.9], ['9903', 87, 105, 192, 45.3], ['9904', 132, 48, 180, 73.3], ['9905', 136, 35, 171, 79.5],
  ]) {
    const row = school110[school] || { pass: 0, pay: 0 };
    add(`${school} 110 岁到达人生数`, visited, row.pass + row.pay);
    add(`${school} 110 岁通过人数`, pass, row.pass);
    add(`${school} 110 岁付代价人数`, pay, row.pay);
    add(`${school} 110 岁通过率 %`, pct, round1((row.pass / (row.pass + row.pay)) * 100), 'rate');
  }
  add('主修 110 岁合计通过人数', 556, ls['discipline-110'].pass);
  add('主修 110 岁合计付代价人数', 284, ls['discipline-110'].pay);
  // 属性快照分布（15/60/110/180/250/328 岁，全部非 lick 属性）
  const attrAgeExpected = {
    15: { n: 1000, str: [1, 2, 4, 14, 16], wit: [1, 3, 16, 22, 27], mag: [4, 6, 11, 14, 16], fam: [-5, -2, 0, 2, 4], phy: [0, 1, 3, 5, 8], agi: [0, 0, 1, 3, 5], charm: [0, 0, 1, 2, 3] },
    60: { n: 840, str: [3, 5, 9, 20, 26], wit: [12, 23, 38, 49, 63], mag: [5, 13, 19, 24, 29], fam: [-13, -7, 0, 5, 13], phy: [11, 19, 25, 31, 42], agi: [2, 6, 8, 11, 17], charm: [3, 7, 10, 13, 19] },
    110: { n: 840, str: [4, 7, 11, 23, 31], wit: [35, 47, 63, 74, 89], mag: [15, 23, 29, 35, 42], fam: [-6, -1, 5, 10, 17], phy: [29, 37, 44, 51, 65], agi: [3, 8, 10, 13, 19], charm: [13, 18, 22, 27, 34] },
    180: { n: 839, str: [9, 13, 17, 33, 37], wit: [61, 71, 89, 102, 117], mag: [28, 36, 44, 50, 59], fam: [-2, 4, 10, 15, 21], phy: [58, 72, 80, 89, 107], agi: [6, 8, 10, 15, 21], charm: [26, 31, 35, 39, 47] },
    250: { n: 839, str: [9, 12, 17, 33, 39], wit: [73, 85, 103, 118, 137], mag: [34, 48, 57, 65, 76], fam: [1, 6, 12, 16, 21], phy: [90, 104, 118, 129, 146], agi: [7, 8, 10, 15, 21], charm: [31, 36, 39, 43, 49] },
    328: { n: 839, str: [10, 12, 17, 33, 39], wit: [86, 100, 118, 134, 155], mag: [43, 58, 70, 82, 94], fam: [-1, 4, 11, 16, 21], phy: [125, 143, 162, 176, 192], agi: [7, 8, 10, 15, 21], charm: [34, 37, 39, 44, 49] },
  };
  for (const [ageStr, expRow] of Object.entries(attrAgeExpected)) {
    const age = Number(ageStr);
    const row = sum.attrAtAge[age];
    if (!row) continue;
    add(`${age} 岁属性分布人数`, expRow.n, row.n);
    for (const key of ['str', 'wit', 'mag', 'fam', 'phy', 'agi', 'charm']) {
      const d = row[key];
      const vals = expRow[key];
      if (!d || !vals) continue;
      const stats = ['min', 'p10', 'median', 'p90', 'max'];
      for (let i = 0; i < stats.length; i++) add(`${age} 岁 ${key} ${stats[i]}`, vals[i], d[stats[i]]);
    }
  }
  // 成长带累计（含 111–330 岁后期 phy 主导说明的实测数据）
  const growthExpected = {
    '66-110': { str: 1690, wit: 19951, mag: 8716, fam: 4634, phy: 16156, agi: 1510, charm: 10809 },
    '111-180': { str: 5928, wit: 21596, mag: 12001, fam: 4360, phy: 30263, agi: 525, charm: 10268 },
    '181-250': { str: -207, wit: 12438, mag: 10890, fam: 1220, phy: 30694, agi: 10, charm: 3553 },
    '251-330': { str: 194, wit: 13521, mag: 9611, fam: -911, phy: 33761, agi: 99, charm: 561 },
  };
  for (const [band, expRow] of Object.entries(growthExpected)) {
    for (const [key, val] of Object.entries(expRow)) add(`成长带 ${band} ${key} 累计`, val, sum.growth[band]?.[key]);
  }
  // 无主修 500 种子
  if (noSchool) {
    const nsum = summarizeExtras(noSchool, MAGIC_SIM_POLICY, world);
    const nvl = noSchool._visitedLives;
    const nls = nsum.lifespan;
    add('无主修 500 种子走完 330 岁人数', 477, noSchool.reached330);
    add('无主修 48–50 岁早止人数', 23, noSchool.earlyEnded);
    add('无主修 1220142 到达人生数', 52, nvl.get(1220142) || 0);
    add('无主修 1220175 到达人生数', 29, nvl.get(1220175) || 0);
    add('无主修第三层见闻触发次数', 34, sumRange(nvl, 1220028, 1220042));
    add('无主修持有 9956 人生数', 477, noSchool._extras.has9956 || 0);
    for (const [id, age, pass, pay] of [
      ['generic-70', 70, 55, 422], ['generic-110', 110, 88, 389], ['generic-180', 180, 179, 298],
      ['generic-250', 250, 384, 93], ['generic-329', 329, 400, 77],
    ]) {
      const row = nls[id];
      add(`无主修 ${age} 岁门到达人生数`, 477, row.visited);
      add(`无主修 ${age} 岁门通过人生数`, pass, row.pass);
      add(`无主修 ${age} 岁门付代价人生数`, pay, row.pay);
      add(`无主修 ${age} 岁门通过率 %`, round1((pass / 477) * 100), round1((row.pass / row.visited) * 100), 'rate');
    }
  }
  // 额外命名场景（full natural 下按 profile.balance.claimScenarios 重跑）
  {
    const cs = claimScenarios.contract200;
    if (cs) {
      const cvl = cs.sim._visitedLives;
      add('contract200 200 种子走到 330 岁人数', 190, cs.sim.reached330);
      add('contract200 48–50 岁早止人数', 10, cs.sim.earlyEnded);
      add('contract200 9020316 兜底转修人生数', 200, cvl.get(9020316) || 0);
      add('contract200 9020302 转修 9903 人生数', 200, cvl.get(9020302) || 0);
      const cCombat = cs.extras.combat || {};
      add('contract200 罗本岛越狱进入人生数', 61, cCombat.prison?.entered);
      add('contract200 罗本岛越狱触发时 phy 最大值', 34, cCombat.prison?.attrs?.phy?.max);
      add('contract200 罗本岛越狱触发时 str 最大值', 9, cCombat.prison?.attrs?.str?.max);
      add('contract200 火炼石突袭进入人生数', 10, cCombat['firestone-raid']?.entered);
      add('contract200 火炼石突袭触发时 phy 最大值', 35, cCombat['firestone-raid']?.attrs?.phy?.max);
      add('contract200 火炼石突袭触发时 str 最大值', 9, cCombat['firestone-raid']?.attrs?.str?.max);
    }
    const t1 = claimScenarios['target1-500'];
    if (t1) {
      const tvl = t1.sim._visitedLives;
      add('target1-500 见过 1100107 人数', 285, tvl.get(1100107) || 0);
      add('target1-500 最终持有 9902 人数', 285, t1.extras.d9902 || 0);
      add('target1-500 500 种子走到 330 岁人数', 272, t1.sim.reached330);
    }
    for (const [name, label, reach191, reach0800, atk, def, win] of [
      ['firestone-found', 'stone=found', 59, 39, 6, 8, 13],
      ['firestone-absorb', 'stone=absorb', 34, 197, 75, 24, 87],
    ]) {
      const fs = claimScenarios[name];
      if (!fs) continue;
      const fvl = fs.sim._visitedLives;
      const fb = fs.extras.combat['tree-fallback'];
      add(`${label} 500 种子抵达 1210180 人数`, 451, fvl.get(1210180) || 0);
      add(`${label} 抵达 1210191 人生数`, reach191, fvl.get(1210191) || 0);
      add(`${label} 经 1210207 退场人生数`, reach191, fvl.get(1210207) || 0);
      add(`${label} 进入 1210193 人生数`, 0, fvl.get(1210193) || 0);
      add(`${label} 进入 9030800 兜底人生数`, reach0800, fvl.get(9030800) || 0);
      add(`${label} 兜底强攻通过人生数`, atk, fb.atkPass);
      add(`${label} 兜底稳守通过人生数`, def, fb.defPass);
      add(`${label} 兜底能赢姿态获胜人生数`, win, fb.eitherWin);
      add(`${label} 兜底触发时 phy 中位数`, name === 'firestone-found' ? 30 : 32, fb.attrs?.phy?.median);
      add(`${label} 兜底触发时 str 中位数`, 9, fb.attrs?.str?.median);
    }
  }
  return claims;
}

export function lifespanThresholdCheck(world) {
  const thresholdOrderIssues = [];
  const genericThresholds = [[9022001, 70], [9022011, 110], [9022021, 180], [9022031, 250], [9022041, 329]];
  let prevGeneric = null;
  for (const [id, age] of genericThresholds) {
    const v = world.get(id)?.isForByKey('phy');
    if (v === undefined || v <= GATE_MIN) thresholdOrderIssues.push(`${id} 缺少 phy 门槛`);
    else if (prevGeneric !== null && v <= prevGeneric) thresholdOrderIssues.push(`${age} 岁通用门槛 ${v} 未高于上一关 ${prevGeneric}`);
    if (v > GATE_MIN) prevGeneric = v;
  }
  const discThresholds = [[9022085, 180], [9022088, 250]];
  let prevDisc = null;
  for (const [id, age] of discThresholds) {
    const v = world.get(id)?.isForByKey('phy');
    if (v === undefined || v <= -100000) thresholdOrderIssues.push(`${id} 缺少 phy 门槛`);
    else if (prevDisc !== null && !(v > prevDisc)) thresholdOrderIssues.push(`${age} 岁主修门槛 ${v} 未高于上一关 ${prevDisc}`);
    if (v > -100000) prevDisc = v;
  }
  const discFinale = [9020107, 9020209, 9020307, 9020409, 9020509].map((id) => world.get(id)?.isForByKey('phy'));
  if (discFinale.some((v) => !(v > (world.get(9022088)?.isForByKey('phy') ?? 0)))) thresholdOrderIssues.push('主修 329 终章门槛未高于 250 岁门槛');
  return {
    issues: thresholdOrderIssues,
    ids: [9022001, 9022011, 9022021, 9022031, 9022041, 9022085, 9022088],
    generic: genericThresholds.map(([id, age]) => ({ id, age, phy: world.get(id)?.isForByKey('phy') ?? null })),
    discipline: discThresholds.map(([id, age]) => ({ id, age, phy: world.get(id)?.isForByKey('phy') ?? null })),
  };
}

export const MAGIC_SIM_POLICY = {
  rootId: 1000001,
  overrides: simOverrides,
  tempMarkers: TEMP_MARKERS,
  retireEvent: RETIRE_EVENT,
  lifespanGates: LIFESPAN_GATES,
  combatScenes: COMBAT_SCENES,
  visitSnapshots: [1210180],
  residueCheck(session, left) {
    if (session.hasTalent(9955) && session.hasTalent(9956)) left.push('9955+9956');
  },
  collectLife({ session, seen, extras }) {
    if (session.hasTalent(9902)) extras.d9902 = (extras.d9902 || 0) + 1;
    if (session.hasTalent(9956)) extras.has9956 = (extras.has9956 || 0) + 1;
    if (seen.has(1100107)) extras.visited1100107 = (extras.visited1100107 || 0) + 1;
    // 五系 110 岁门通过/付代价归属（仅用于实测声明核对，不进入 progression 输出）
    if (!extras.school110) extras.school110 = Object.fromEntries(['9901', '9902', '9903', '9904', '9905'].map((s) => [s, { pass: 0, pay: 0 }]));
    for (const [school, passId] of [[9901, 9020106], [9902, 9020208], [9903, 9020306], [9904, 9020408], [9905, 9020508]]) {
      if (!session.hasTalent(school)) continue;
      if (seen.has(passId)) extras.school110[school].pass += 1;
      else if (seen.has(9022093)) extras.school110[school].pay += 1;
    }
    for (let id = 1220028; id <= 1220042; id++) {
      if (seen.has(id)) { extras.thirdLayerLives = (extras.thirdLayerLives || 0) + 1; break; }
    }
    if (seen.has(1210180)) {
      extras.visits1210180 = (extras.visits1210180 || 0) + 1;
      extras.r180 = (extras.r180 || 0) + 1;
      if (session.hasTalent(202)) extras.r180With202 = (extras.r180With202 || 0) + 1;
    }
    if (seen.has(1210182)) extras.visits1210182 = (extras.visits1210182 || 0) + 1;
    if (seen.has(1210183)) extras.visits1210183 = (extras.visits1210183 || 0) + 1;
    if (seen.has(1210184)) extras.visits1210184 = (extras.visits1210184 || 0) + 1;
    if (seen.has(1000928)) {
      extras.hub1000928 = (extras.hub1000928 || 0) + 1;
      if (seen.has(1000991) && seen.has(1000997)) extras.hub1000928Ok = (extras.hub1000928Ok || 0) + 1;
    }
  },
  summarizeExtra(ex, out) {
    out.d9902 = ex.d9902 || 0;
    out.visited1100107 = ex.visited1100107 || 0;
    out.r180 = ex.r180 || 0;
    out.r180With202 = ex.r180With202 || 0;
    out.hub1000928 = ex.hub1000928 || 0;
    out.hub1000928Ok = ex.hub1000928Ok || 0;
    out.groups1210181 = { '1210182': ex.visits1210182 || 0, '1210183': ex.visits1210183 || 0, '1210184': ex.visits1210184 || 0 };
  },
  progressionKeys: ['d9902', 'visited1100107', 'r180', 'r180With202', 'hub1000928', 'hub1000928Ok', 'groups1210181'],
  scenarios: {
    ...BASE_SCENARIOS,
    contract200: {
      description: '无主修接受贺迭契约（9020300 接受转修 9903），200 种子；该路线不经 9020400 初始武技属性，跳过场景特有的 COMBAT_THRESHOLD_UNREACHABLE 检查',
      mode: 'noschool', seeds: 200, overrides: { 9020300: true }, combatThresholdCheck: false,
    },
    'firestone-found': {
      description: '世界之树 1210058 选「路上捡的」（无 202 / stone=found），500 种子',
      mode: 'natural', seeds: 500, overrides: { 1210058: false },
    },
    'firestone-absorb': {
      description: '世界之树 1210058 白洛竹送的 → 1210060 选「吸收能量」（无 202 / stone=absorb），500 种子',
      mode: 'natural', seeds: 500, overrides: { 1210058: true, 1210060: false },
    },
  },
};

export const magicProfile = {
  id: 'magic',
  title: '魔幻世界',
  displayName: '魔幻世界',
  reportTitle: '魔幻世界辅助审查报告',
  legacyTool: 'audit_magic_world',
  legacyVersion: 3,
  rootId: 1000001,
  docsDir: 'docs/magic-regions',
  recordOnlyMarkers: RECORD_ONLY_MARKERS,
  deadPoolAllowlist: DEAD_POOL_ALLOWLIST,
  placeholderAllowlist: PLACEHOLDER_ALLOWLIST,
  unreachableBasePositiveAudit: true,
  unreachableBasePositiveAllowlist: LEGACY_UNREACHABLE_BASE_POSITIVE,
  markerGateAllowlist: MARKER_GATE_ALLOWLIST,
  markerRemoveAllowlist: MARKER_REMOVE_ALLOWLIST,
  markerUnreachableGrantAllowlist: MARKER_UNREACHABLE_GRANT_ALLOWLIST,
  legacyOptionLabelFalsePositives: LEGACY_OPTION_LABEL_FALSE_POSITIVES,
  legacyBracketMismatchWaiver: LEGACY_BRACKET_MISMATCH_WAIVER,
  legacyWeightLeakWaiver: LEGACY_WEIGHT_LEAK_WAIVER,
  legacyPunctuationWaiver: LEGACY_PUNCTUATION_WAIVER,
  addPidAncestorExempt: ADD_PID_ANCESTOR_EXEMPT,
  keyRoutes: KEY_ROUTES,
  retiredTerms: RETIRED_TERMS,
  hardTypos: HARD_TYPOS,
  demonFrameRe: DEMON_FRAME_RE,
  demonNegationRe: DEMON_NEGATION_RE,
  demonActiveRe: DEMON_ACTIVE_RE,
  attrTextAliases: ATTR_TEXT,
  intentionalOptionCases: INTENTIONAL_OPTION_CASES,
  optionLabelRules: [
    { test: (label, tid) => label.includes('换一个') && tid !== 1071002, message: (tid) => `「换一个」未指向 1071002（其他任务），实际 ${tid}` },
  ],
  textHeuristics: { demon: true, typoDouble: true, typoPunctuation: true },
  balance: {
    lifespanThresholds: lifespanThresholdCheck,
    staticClaims: buildStaticClaims,
    measuredClaims: buildMeasuredClaims,
    claimScenarios: ['contract200', 'firestone-found', 'firestone-absorb', 'target1-500'],
    claimScenarioDefs: {
      // 仅用于 POWER-SYSTEM 实测声明核对（不对外暴露为 --scenario；Rust 侧无需镜像）
      'target1-500': {
        description: '强制目标 1（wit+10/mag+10，拒绝 1100103–1100106，1100107 去教区见习转 9902），500 种子',
        mode: 'natural', seeds: 500,
        allocation: { wit: 10, mag: 10 },
        overrides: (seed, mode, base) => ({
          ...base, 1100100: true, 1100103: true, 1100104: true, 1100105: true, 1100106: true,
          1100107: false, 9020300: false, 9020400: false,
        }),
      },
    },
    claimFiles: ['docs/magic-regions/POWER-SYSTEM.md'],
    measuredSkippedReason: (seeds) => seeds >= 500 ? null : `需要 --full 或 --seeds>=500（当前 ${seeds}）`,
    progressionSummary: (simExtras, noSchoolSummary) => ({
      d9902: simExtras.d9902, visited1100107: simExtras.visited1100107,
      r180: simExtras.r180, r180With202: simExtras.r180With202,
      hub1000928: simExtras.hub1000928, hub1000928Ok: simExtras.hub1000928Ok,
      groups1210181: simExtras.groups1210181,
      noSchool: noSchoolSummary,
    }),
  },
  sim: MAGIC_SIM_POLICY,
  // Optional markdown report sections rendered when present in stats.
  markdown: { routes: true, lifespan: true, claims: true },
};

export default magicProfile;
