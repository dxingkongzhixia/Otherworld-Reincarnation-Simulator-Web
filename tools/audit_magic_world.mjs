#!/usr/bin/env node
/**
 * tools/audit_magic_world.mjs
 *
 * 魔幻世界（《钟停之后》）自动化辅助审查 v3。
 * 定位：测试/质检/新世界验证体系里的辅助工具，不替代人工 / 子线程审计；把可机械验证的
 * 数据完整性、可达性与概率、标记闭环、自然模拟、文本/数值一致性、平衡统计、POWER-SYSTEM
 * 声明核对与文档漂移汇总为 P0/P1/P2 报告。
 *
 * 用法（仓库根目录或任意 cwd 均可，仓库根由 import.meta.url 解析）：
 *   node tools/audit_magic_world.mjs                 # 快速辅助审查（默认 60 种子）；有 P0 退出码 1
 *   node tools/audit_magic_world.mjs --full          # 重型本地审查（默认 1000 自然 + 500 无主修种子，含实测声明核对）
 *   node tools/audit_magic_world.mjs --strict        # 有 P0 或 P1 退出码 1
 *   node tools/audit_magic_world.mjs --json          # 机器可读 JSON（stdout 仅 JSON）
 *   node tools/audit_magic_world.mjs --format markdown   # stdout 输出 Markdown 报告
 *   node tools/audit_magic_world.mjs --out <dir>     # 额外写 <dir>/report.json + report.md（默认不写仓库）
 *   node tools/audit_magic_world.mjs --seeds 60      # 自然模拟种子数（默认 60；1..2000；--full 默认 1000）
 *   node tools/audit_magic_world.mjs --help
 *
 * 模式与 CI 集成（v3）：
 *  - fast（默认，check.mjs 步骤 magic-audit）：60 种子 + 3×40 边界模拟，约 2–4 秒；只做静态核对与
 *    轻量实测，适合每次提交/PR。magic-audit-selftest 步骤跑自测（含夹具反例）。
 *  - full（--full / --all-gates，check.mjs 全量步骤 magic-audit-full）：1000 自然种子 + 500 无主修
 *    种子 + 实测声明核对，约 6–10 秒；重型本地/全量门禁使用。
 *  - 退出码：0 通过；1 存在 P0（或 --strict 下存在 P1）；2 参数/写入错误；3 审查内部异常。
 *  - JSON 契约：顶层 `schema: "isekai-magic-audit-report"`、`schemaVersion: 1`、`tool`、`version`、
 *    `mode`、`options`、`summary`、`findings`、`sections`、`stats`、`simulation`、`boundary`；
 *    finding 形状 `{severity, code, section, message, ids?, files?}`，code 为稳定大写标识。
 *
 * v2 新增（相对 v1）：
 *  - 概率/稀有事件：关键路线（火炼石 202、罗本岛 2F/3F、世界之树/白洛竹桥接、终章回声、
 *    短支线、九条长线入口/里程碑、寿限门、战斗入口）静态可达性 + 自然模拟到达数 +
 *    根池解析概率近似；INT_MAX 优先分支 + 低权重兜底的最大 roll 边界复核；ismain=1
 *    多父级/已消耗双抽边界模拟（max-roll / min-roll / 备选选择策略）。
 *  - 平衡统计：按年龄段的属性成长、寿限 pass/pay/retire 比例、战斗入口触发年龄属性分布
 *    与门槛通过率、属性离群值、战斗动作胜/负门槛键与阈值一致性、POWER-SYSTEM.md 数值
 *    声明核对（静态声明精确核对；实测声明仅在 --seeds>=500 / --full 时按容差核对，失配记 P2）。
 *  - 语义启发式：选项 label→target 一致性（“换一个”→1071002；否定/肯定标签不得指向
 *    结束事件或带奖励结果，已登记的有意案例见 INTENTIONAL_OPTION_CASES）；括号奖励文案↔
 *    数值字段（支持全角括号/全角正负号）；overlay patch 字段合法性；overlay add 的 pid
 *    自根/祖先一致性；死池与空正文条目化；标记授予/需求/移除/白名单闭合。
 *  - 报告：`--format markdown`；稳定 finding code；`--out` 同时写 report.json/report.md。
 *
 * v2/v3 finding code 一览（按 section）：
 *  - integrity：MANIFEST_INVALID(P0) MISSING_ROOT(P0) NO_ROOTS(P0) LOAD_ERROR(P0) DATA_BAD_ID
 *    DATA_DUPLICATE_ID DATA_DUPLICATE_ADD DATA_ADD_OVERLAPS_BASE DATA_DUPLICATE_PATCH
 *    DATA_COUNT_MISMATCH DATA_BAD_ROW OVERLAY_FORMAT PATCH_TARGET_MISSING PATCH_FORMAT
 *    PATCH_ID_CHANGE PATCH_FIELD_UNKNOWN CHOICE_FORMAT JUMP_TOKEN_MALFORMED BAD_BRANCHYEARS
 *    BAD_NUMBER_OR_WEIGHT DEAD_BRANCH_WINDOW STRAY_BRANCHYEARS NUMBER_WITHOUT_BRANCHYEARS
 *    ORPHAN_PID EMPTY_CONTENT ADD_PID_SELF_ROOT ADD_PID_NOT_ANCESTOR DEAD_POOL
 *  - reach：MISSING_JUMP_TARGET(P0) MISSING_CHOICE_TARGET(P0) UNREACHABLE_OVERLAY_ADD
 *    DEAD_OVERLAY_ADD WEIGHT_LEAK WEIGHT_LEAK_LEGACY MAXROLL_BOUNDARY_FAIL ROUTE_MISSING
 *    ROUTE_UNREACHABLE ROUTE_ZERO_PROBABILITY RARE_ROUTE_UNSAMPLED
 *  - markers：MARKER_GATE_UNOBTAINABLE MARKER_GRANT_ONLY MARKER_UNREACHABLE_GRANT
 *    MARKER_REMOVE_UNGRANTED MARKER_WHITELIST_STALE
 *  - simulation：SIM_PSEUDO_EVENT SIM_DEAD_LOOP SIM_YEAR_OVER_330 SIM_MARKER_RESIDUE
 *    SIM_BOUNDARY_FAIL SIM_NOSCHOOL_FAIL
 *  - text：RETIRED_TERM DEMON_KING_ACTIVE_SUBJECT TYPO BRACKET_MISMATCH BRACKET_MISMATCH_LEGACY
 *    OPTION_LABEL_MISMATCH OPTION_LABEL_MISMATCH_LEGACY
 *  - balance：AGE_OUT_OF_RANGE BALANCE_OUTLIER LIFESPAN_THRESHOLD_ORDER COMBAT_GATE_MISMATCH
 *    LIFESPAN_RATE_OUTLIER COMBAT_THRESHOLD_UNREACHABLE POWER_CLAIM_MISMATCH
 *  - docs：DOC_MISSING_ID DOC_BROKEN_LINK DOC_HEAD_STALE DOC_SCAN_ERROR
 *
 * 已知白名单 / 启发式边界（均为减少误报，不是掩盖问题）：
 *  - 记录型标记：docs/magic-regions/POWER-SYSTEM.md §五.2 登记的只授予不读取标记
 *    （207/212/215/218/225/236/241/249、9110–9115、9950–9952、9961–9965）不计为断链。
 *  - 出生天赋门槛：talent_id 指向 data/64ac595f__blob0__0.json 的 1–25 号天赋视为出生可选天赋。
 *  - 权重漏出：只按 pickWeighted 最大 roll 判定；底本遗留的 w999999 列表聚合为一条 P2，
 *    不逐条刷屏；overlay 新增/修改事件逐条列出。INT_MAX(2147483647) 优先分支不算漏出。
 *  - 括号奖励/错字：overlay 覆盖事件逐条列；底本遗留仅聚合计数与样例（测试只锁定 overlay）。
 *  - 体力(lick) 的 ±100/±200 属于既有体力消耗/恢复设计，不作为数值离群值；只检查非 lick 的 |Δ|>20。
 *  - 退役词不含裸「魔王军」：现行 overlay 在否定/谣言/引号框架下合法使用该词；只查「魔王大军」等。
 *  - 「魔王」主动施动句按分句 + 框架词（战报/谣言/告示/封印/否定/旗号/母世界等）过滤，命中需人工复核。
 *  - 选项语义启发式只覆盖“换一个”、否定类标签、肯定类标签的机械矛盾；已登记有意案例：
 *    1210186/1210199「逃跑→1210187（授 203）」是 POWER-SYSTEM §三 登记的退守线；底本遗留
 *    （1000510/1001011/1210120 等）聚合为 P2。更细的叙事语义仍需人工/子线程复核。
 *  - overlay add 的 pid 祖先检查豁免 9023014（归属 1210205，但由突袭胜场结算进入）。
 *  - 自然模拟采用 POWER-SYSTEM §顶部“统一口径”：seed 1..N，rng 种子 seed*7919+13，
 *    seed%5 分配开局 20 点，按文档选择规则覆写；16 岁前后的底本职业分支提前结束只作统计。
 *    残留标记只检查走到 300 岁以上的正常终局；9955/9956 是永久路线标记，同时出现才算异常。
 *  - POWER-SYSTEM 实测声明按容差核对（计数相对误差 ≤15% 或绝对差 ≤3；比率 ≤3 个百分点）；
 *    本工具的统一口径模拟与文档实测在随机流细节上可能有少量差异，失配只报 P2 供人工复核。
 *  - 文档 7 位 ID 扫描跳过「`a`–`b`」形式的区间端点；HANDOVER 的 HEAD 声明若落后于实际 git 状态报 P2。
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOOL_VERSION = 3;
const REPORT_SCHEMA = 'isekai-magic-audit-report';
const REPORT_SCHEMA_VERSION = 1;
const FAST_SEEDS = 60;
const FULL_SEEDS = 1000;
const ROOT_ID = 1000001;
const MAX_SIM_STEPS = 6000;
const MAX_YEAR = 330;
const INT_MAX = 2147483647;
const GATE_MIN = -2147483648;
const GATE_MAX = 2147483647;
const ATTR_KEYS = ['str', 'wit', 'mag', 'fam', 'phy', 'lick', 'agi', 'charm'];
const GROWTH_KEYS = ['str', 'wit', 'mag', 'fam', 'phy', 'agi', 'charm'];

const SECTIONS = [
  { id: 'integrity', title: '数据完整性' },
  { id: 'reach', title: '可达性与权重' },
  { id: 'markers', title: '标记' },
  { id: 'simulation', title: '模拟' },
  { id: 'text', title: '文本与数值一致性' },
  { id: 'balance', title: '平衡统计' },
  { id: 'docs', title: '文档漂移' },
  { id: 'conclusion', title: '结论' },
];

// ---- 白名单与词表（来源见文件头注释） ----
const RECORD_ONLY_MARKERS = new Set([
  207, 212, 215, 218, 225, 236, 241, 249,
  9110, 9111, 9112, 9113, 9114, 9115,
  9950, 9951, 9952, 9961, 9962, 9963, 9964, 9965,
]);
const RETIRED_TERMS = [
  '维多利亚帝国', '四片大陆', '四个大陆', '四块大陆', '天使族', '天空之城', '中心大陆', '曜岬',
  '欧若拉教会', '维多利亚王廷', '剥窃', '僀机', '天使战斗傀儡', '天使雕像', '天使的战斗傀儡',
  '天使已经几百年没有出现', '讨伐魔王', '魔王单挑', '和魔王', '立过誓', '教会成员转化', '虔诚信徒',
  '停征后三天', '魔王大军', '魔王抓走', '女皇',
];
const HARD_TYPOS = [
  '砫手', '清剔', '强硕', '智力地下', '你被的心智被', '剥窃', '僀机', '剑上遍凝聚',
  '怕魔化的你用摧毁了', '范尔克的派来传话的', '炸的灰头土脸', '炸的',
];
const ATTR_TEXT = {
  力量: 'str', 体质: 'mag', 智慧: 'wit', 智力: 'wit', 家境: 'fam', 等级: 'phy',
  敏捷: 'agi', 声望: 'charm', 修为: 'phy', 体力: 'lick', 运气: 'lick',
};
const ATTR_TOKEN_RE = /^(力量|体质|智慧|智力|家境|等级|敏捷|声望|修为|体力|运气)([+-]\d+)$/;
const BRACKET_RE = /[（(【〔]([^（）()【】〔〕]{1,80})[）)】〕]/g;
const DEMON_FRAME_RE = /战报|传闻|传言|谣言|传说|故事|告示|封印|伪造|童话|戏文|记载|据说|听说|声称|自称|冒称|旗号|旗挂|借|旧说|流言|神话|说书|谎|杜撰|捏造|没有|没|从未|并非|不是|无从|无法|不能|不可能|不得|不会|不曾|并未|尚未|被封印|封印着|仍被封印|早已|已经|终会破封|破封而出|母世界|知道|证据|旗下大军/;
const DEMON_ACTIVE_RE = /魔王(?:本人|亲自)?(?:派|下令|命令|建造|抓走|魔化|入侵|单挑|亲征|率领|带领|扔|把|将|杀|攻击|发动|传话|现身|降临|破封|苏醒|复活)/;

// 选项 label→target 语义启发式
const NEG_OPTION_RE = /^(拒绝|不接受|不帮|不去|不参加|不跟|不吸收|不交|不拿|放弃|离开|回去|撤退|逃跑|沿原路|不买|还是算了|太危险了|不同意|无视|不要|不答应)/;
const POS_OPTION_RE = /^(接受|答应|同意|收下|签下|加入|买|帮他|帮忙)/;
const EXPLAIN_OPTION_RE = /拒绝|放弃|没有|没答应|离开|回去|算了|危险|退守|退下|保住|昏迷|封存|留下|不跟|不帮|不去|不参加|不吸收|不接受/;
// 已登记的有意案例（不报）：1210186/1210199 的「逃跑」是 POWER-SYSTEM §三 登记的退守线（→1210187 授 203）。
const INTENTIONAL_OPTION_CASES = new Map([
  [1210186, '逃跑→1210187 授 203（退守线，POWER-SYSTEM §三 已登记）'],
  [1210199, '逃跑→1210187 授 203（退守线，POWER-SYSTEM §三 已登记）'],
]);
// overlay add 的 pid 祖先检查豁免：
//  - 9023014 归属 1210205，但由 9030671/9030672/9030871/9030872 进入；
//  - 9011090/9011100/9011110/9011120 的 pid=9020000 只是主线分组，实际由 9020010→9023200/9023300 等进入。
const ADD_PID_ANCESTOR_EXEMPT = new Map([
  [9023014, '突袭胜线桥接：pid=1210205，但由突袭胜场结算进入 1210205'],
  [9011090, '主线终章组：pid=9020000 仅作分组，由 9020010/9023300 等进入'],
  [9011100, '主线终章组：pid=9020000 仅作分组，由 9020010/9023300 等进入'],
  [9011110, '主线终章组：pid=9020000 仅作分组，由 9020010/9023300 等进入'],
  [9011120, '主线终章组：pid=9020000 仅作分组，由 9020010/9023300 等进入'],
]);

// 关键路线（静态可达 + 模拟到达 + 根池解析概率）
const rangeIds = (a, b) => { const out = []; for (let i = a; i <= b; i++) out.push(i); return out; };
const KEY_ROUTES = [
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

// 寿限门：hub/pass/pay 事件（retire 统一为 9020009 交棒）
const LIFESPAN_GATES = [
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
const RETIRE_EVENT = 9020009;

// 战斗场景（纯事件模板 9030000–9030872）
const COMBAT_SCENES = [
  { id: 'academy', name: '学院演武', entry: 9030000, atk: 9030003, def: 9030004, range: [9030000, 9030063] },
  { id: 'prison', name: '罗本岛越狱', entry: 9030200, atk: 9030210, def: 9030211, range: [9030200, 9030272] },
  { id: 'tree-first', name: '世界之树首战', entry: 9030400, atk: 9030410, def: 9030411, range: [9030400, 9030472] },
  { id: 'firestone-raid', name: '火炼石突袭', entry: 9030600, atk: 9030610, def: 9030611, range: [9030600, 9030672] },
  { id: 'tree-fallback', name: '世界之树突袭兜底', entry: 9030800, atk: 9030810, def: 9030811, range: [9030800, 9030872] },
];
const COMBAT_ENTRY_BY_ID = new Map(COMBAT_SCENES.map((s) => [s.entry, s]));
const AGE_BANDS = [[0, 15], [16, 47], [48, 65], [66, 110], [111, 180], [181, 250], [251, 330]];
const bandLabel = (year) => {
  for (const [a, b] of AGE_BANDS) if (year >= a && year <= b) return `${a}-${b}`;
  return '其他';
};
const AGE_SNAPSHOTS = [15, 60, 110, 180, 250, 328];

// ---- CLI ----
function usage() {
  return [
    '用法: node tools/audit_magic_world.mjs [选项]',
    '',
    '魔幻世界（web/data/magic.js + content/events/*.json + content/worlds/magic.json + docs/magic-regions/*.md）',
    '自动化辅助审查 v' + TOOL_VERSION + '（测试/质检/新世界验证工具，不属于逆向工具链）。可从仓库根目录或任意 cwd 运行。',
    '',
    '选项:',
    '  --full, --all-gates  重型本地审查：默认 1000 自然种子 + 500 无主修种子，启用 POWER-SYSTEM 实测声明核对',
    '  --strict          有 P0 或 P1 时退出码为 1（默认仅 P0 为 1）',
    '  --json            输出机器可读 JSON（等价于 --format json）',
    '  --format <FMT>    输出格式：text（默认）| json | markdown',
    '  --out <dir>       额外写 <dir>/report.json 与 <dir>/report.md（默认不写任何文件）',
    '  --seeds <N>       自然模拟种子数（默认 60；--full 默认 1000；1..2000；>=500 时启用实测声明核对）',
    '  --help, -h        显示本帮助并退出 0',
    '',
    '模式:',
    '  fast（默认）      快速辅助审查，供 check.mjs 的 fast gate（步骤 magic-audit）使用',
    '  full（--full）    重型本地/全量门禁审查（步骤 magic-audit-full），不改变 finding 语义，只增加模拟种子与实测核对',
    '',
    '退出码: 0 通过；1 存在 P0（或 --strict 下存在 P1）；2 参数/写入错误；3 审查内部异常。',
    '',
    '示例:',
    '  node tools/audit_magic_world.mjs',
    '  node tools/audit_magic_world.mjs --format markdown',
    '  node tools/audit_magic_world.mjs --strict --seeds 100',
    '  node tools/audit_magic_world.mjs --full --json',
    '  node tools/audit_magic_world.mjs --json --out D:\\dshWork\\_tmp\\magic-audit',
  ].join('\n');
}

function parseArgs(argv) {
  const opts = { strict: false, format: 'text', out: null, seeds: FAST_SEEDS, seedsSpecified: false, full: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') { opts.help = true; continue; }
    if (a === '--strict') { opts.strict = true; continue; }
    if (a === '--full' || a === '--all-gates') { opts.full = true; continue; }
    if (a === '--json') { opts.format = 'json'; continue; }
    if (a === '--format') {
      const v = argv[++i];
      if (!v || !['text', 'json', 'markdown'].includes(v)) throw new Error('--format 需要 text|json|markdown');
      opts.format = v;
      continue;
    }
    if (a === '--out') {
      const v = argv[++i];
      if (!v || v.startsWith('--')) throw new Error('--out 需要一个目录参数');
      opts.out = path.resolve(process.cwd(), v);
      continue;
    }
    if (a === '--seeds') {
      const v = argv[++i];
      if (!v || !/^\d+$/.test(v) || Number(v) < 1 || Number(v) > 2000) throw new Error('--seeds 需要 1..2000 的整数');
      opts.seeds = Number(v);
      opts.seedsSpecified = true;
      continue;
    }
    throw new Error('未知参数: ' + a);
  }
  if (opts.full && !opts.seedsSpecified) opts.seeds = FULL_SEEDS;
  return opts;
}

// ---- 工具函数 ----
const rel = (p) => path.relative(ROOT, p).split(path.sep).join('/');
const shortSha = (s) => (s ? String(s).slice(0, 7) : '');
const uniqSorted = (arr) => [...new Set(arr)].sort((a, b) => a - b);
const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const compressRanges = (arr) => {
  const out = [];
  let s = null; let p = null;
  for (const y of arr) {
    if (s === null) { s = p = y; } else if (y === p + 1) { p = y; } else { out.push(s === p ? String(s) : `${s}-${p}`); s = p = y; }
  }
  if (s !== null) out.push(s === p ? String(s) : `${s}-${p}`);
  return out.join(',');
};
const fmtIds = (ids, limit = 12) => {
  if (!ids || !ids.length) return '';
  const head = ids.slice(0, limit).join(',');
  return ids.length > limit ? `${head},…(+${ids.length - limit})` : head;
};
const pct = (sorted, p) => {
  if (!sorted.length) return null;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * p)));
  return sorted[i];
};
function dist(values) {
  if (!values || !values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  return { min: s[0], p10: pct(s, 0.1), median: pct(s, 0.5), p90: pct(s, 0.9), max: s[s.length - 1], n: s.length };
}
const round1 = (n) => Math.round(n * 10) / 10;
const round2 = (n) => Math.round(n * 100) / 100;

function readJson(file, label) {
  if (!fs.existsSync(file)) throw new Error(`${label} 不存在: ${rel(file)}`);
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`${label} JSON 解析失败: ${rel(file)}: ${e.message}`);
  }
}

function getGitInfo() {
  const run = (args) => {
    try {
      return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    } catch (e) {
      return '';
    }
  };
  const head = run(['rev-parse', 'HEAD']);
  const originMain = run(['rev-parse', '--verify', 'origin/main']);
  return { head: /^[0-9a-f]{40}$/.test(head) ? head : '', originMain: /^[0-9a-f]{40}$/.test(originMain) ? originMain : '' };
}

// ---- 目标解析（与引擎一致：jump 为逗号分隔纯数字；yes/no 取最后一个 '-' 后的数字） ----
function eventTargets(e) {
  const out = [];
  const badJump = [];
  for (const part of String(e.jump || '').split(',')) {
    const p = part.trim();
    if (!p) continue;
    if (/^\d+$/.test(p)) out.push({ id: Number(p), kind: 'jump', raw: p });
    else badJump.push(p);
  }
  for (const kind of ['yes', 'no']) {
    const raw = String(e[kind] || '');
    if (!raw.trim()) continue;
    const oid = e.optionId ? e.optionId(raw) : '';
    if (!oid) out.push({ id: 0, kind, raw, malformed: true });
    else out.push({ id: Number(oid), kind, raw });
  }
  return { targets: out, badJump };
}
const jumpIdsOf = (e) => String(e.jump || '').split(',').map((s) => s.trim()).filter((s) => /^\d+$/.test(s)).map(Number);
const optionIdOf = (raw) => {
  const t = String(raw || '');
  const i = t.lastIndexOf('-');
  return i >= 0 ? Number(t.slice(i + 1)) : 0;
};
const optionLabelOf = (raw) => {
  const t = String(raw || '');
  const i = t.lastIndexOf('-');
  return i >= 0 ? t.slice(0, i) : t;
};

// 静态可达性（从 ROOT_ID + 根池有效事件出发；jump 只走 weight>=1，choice 只看存在）
function computeReach(world) {
  const reach = new Set();
  const stack = [];
  const addReach = (id) => { if (world.get(id) && !reach.has(id)) { reach.add(id); stack.push(id); } };
  addReach(ROOT_ID);
  for (const r of world.pools.get(String(ROOT_ID)) || []) {
    if (r.weight >= 1 && (r.years > 0 || (r.branchyears && r.number > 0))) addReach(Number(r.id));
  }
  while (stack.length) {
    const e = world.get(stack.pop());
    if (!e) continue;
    const { targets } = eventTargets(e);
    for (const t of targets) {
      if (t.malformed) continue;
      const r = world.get(t.id);
      if (!r) continue;
      if (t.kind === 'jump' && r.weight < 1) continue;
      addReach(t.id);
    }
  }
  return reach;
}

// 从任意起点沿 jump/choice 全量遍历（忽略权重），用于 overlay add 的 pid 祖先检查
function reachFromAny(world, start, cache) {
  if (cache && cache.has(start)) return cache.get(start);
  const seen = new Set();
  const stack = [start];
  while (stack.length) {
    const e = world.get(stack.pop());
    if (!e) continue;
    const { targets } = eventTargets(e);
    for (const t of targets) {
      if (t.malformed || seen.has(t.id)) continue;
      if (!world.get(t.id)) continue;
      seen.add(t.id);
      stack.push(t.id);
    }
  }
  if (cache) cache.set(start, seen);
  return seen;
}

// ---- 权重最大 roll 漏出：pickWeighted 的 max=total+1（total>0x7ffffffe 时为 0x7fffffff） ----
function maxRollOfWeights(weights) {
  const total = weights.reduce((a, b) => a + b, 0);
  const max = total > 0x7ffffffe ? 0x7fffffff : total + 1;
  return { total, maxRoll: max - 1 };
}
function pickAtRoll(weights, roll) {
  let acc = 0;
  for (let i = 0; i < weights.length; i++) {
    acc += weights[i];
    if (acc >= roll) return i;
  }
  return weights.length - 1;
}
function weightLeakOf(world, e) {
  const ids = jumpIdsOf(e);
  if (ids.length < 2) return null;
  const cands = ids.map((id) => world.get(id)).filter((r) => r && r.weight >= 1);
  if (cands.length < 2) return null;
  const isBig = (r) => r.weight >= 999999 && r.weight < INT_MAX;
  if (!cands.some(isBig)) return null;
  const weights = cands.map((r) => r.weight);
  const { total, maxRoll } = maxRollOfWeights(weights);
  const chosen = cands[pickAtRoll(weights, maxRoll)];
  if (isBig(chosen)) return null;
  let accAtLastBig = 0;
  let acc = 0;
  for (const r of cands) {
    acc += r.weight;
    if (isBig(r)) accAtLastBig = acc;
  }
  return {
    chosenId: Number(chosen.id),
    chosenWeight: chosen.weight,
    chosenType: chosen.type,
    total,
    maxRoll,
    leakRatio: Math.max(0, total - accAtLastBig) / total,
    candidateCount: cands.length,
  };
}

// INT_MAX 优先分支 + 低权重兜底：最大 roll 必须落在优先分支（>=2147483646 的权重在 total 溢出后仍必中）
function maxRollBoundaryFailures(world) {
  const out = [];
  for (const e of world.events.values()) {
    const ids = jumpIdsOf(e);
    if (ids.length < 2) continue;
    const cands = ids.map((id) => world.get(id)).filter((r) => r && r.weight >= 1);
    if (cands.length < 2) continue;
    if (!cands.some((r) => r.weight >= INT_MAX)) continue;
    const weights = cands.map((r) => r.weight);
    const { total, maxRoll } = maxRollOfWeights(weights);
    const chosen = cands[pickAtRoll(weights, maxRoll)];
    if (chosen.weight < INT_MAX) out.push({ sourceId: Number(e.id), chosenId: Number(chosen.id), chosenWeight: chosen.weight, total, maxRoll });
  }
  return out;
}

// ---- 自然模拟策略（POWER-SYSTEM §顶部“统一口径”） ----
function simAllocation(seed, mode) {
  if (mode === 'noschool') return { wit: 20 };
  const t = seed % 5;
  if (t === 1) return { wit: 10, mag: 10 };
  if (t === 0 || t === 2) return { wit: 15, mag: 5 };
  return { str: 10, mag: 10 };
}
function simOverrides(seed, mode) {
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

function simActionWinsFor(world, session, actionId) {
  const action = world.get(actionId);
  if (!action || !action.jump) return false;
  for (const part of action.jump.split(',')) {
    const outcome = world.get(Number(part));
    if (!outcome) continue;
    let isWin = true; let ok = true; let hasGate = false;
    for (const key of ATTR_KEYS) {
      const isv = outcome.isForByKey(key); const lessv = outcome.lessForByKey(key);
      // 底本行常显式写 less*=100000 作为“无上限”占位；与 v1 / test_magic_bellfall 一致，只把 <100000 当作真实失败门槛。
      if (isv > -100000) { hasGate = true; if (!((session.attrs[key] || 0) >= isv)) ok = false; }
      if (lessv < 100000) { hasGate = true; isWin = false; if (!((session.attrs[key] || 0) < lessv)) ok = false; }
    }
    if (hasGate && isWin && ok) return true;
  }
  return false;
}

function simChoice(world, session, overrides, variant) {
  const id = Number(session.current.id);
  if (hasOwn(overrides, id)) {
    const rule = overrides[id];
    return typeof rule === 'function' ? rule(session) : rule;
  }
  const e = session.current;
  if (!e.hasChoice) return true;
  const yId = optionIdOf(e.yes); const nId = optionIdOf(e.no);
  const yRec = world.get(yId); const nRec = world.get(nId);
  const isAction = (r) => r && r.jump && r.jump.split(',').length === 8;
  if (isAction(yRec) || isAction(nRec)) {
    if (isAction(nRec) && simActionWinsFor(world, session, nId)) return false;
    if (isAction(yRec) && simActionWinsFor(world, session, yId)) return true;
    return false;
  }
  const dead = (r, tid) => r && (r.type === 1 || r.type === 2 || tid === RETIRE_EVENT);
  if (dead(yRec, yId) && !dead(nRec, nId)) return false;
  if (variant === 'alt') return false;
  return true;
}

const TEMP_MARKERS = [9100, 9101, 9102, 9103, 229, 228];
function emptyGateCounts() {
  const o = {};
  for (const g of LIFESPAN_GATES) o[g.id] = { route: g.route, age: g.age, visited: 0, pass: 0, pay: 0, retire: 0, other: 0 };
  return o;
}

function simulate(world, Session, opts) {
  const { seeds, mode = 'natural', variant = 'natural', overlayAddIds, collect = false, lives = false, seedBase = 0 } = opts;
  const recordLives = !!lives;
  const lifeRows = recordLives ? [] : null;
  const lifeRecord = (seed, status, session, steps, extra = {}) => {
    if (!recordLives) return;
    const attrs = {};
    for (const k of ATTR_KEYS) attrs[k] = session.attrs[k] || 0;
    lifeRows.push({
      seed, rngSeed: seed * 7919 + 13, status,
      finished: !!session.finished, reason: session.reason || '', year: session.year, steps,
      pseudo: status === 'pseudo', deadLoop: status === 'deadloop', over330: !!extra.over330,
      history: Array.from(session.history, (h) => Number(h.id)),
      attrs,
      talents: [...session.talentIds].sort((a, b) => a - b),
      consumed: [...session.consumed].map(Number).sort((a, b) => a - b),
      profession: session.profession, site: session.site,
      eventsPlayed: session.eventsPlayed,
      finalId: session.current ? Number(session.current.id) : null,
    });
  };
  const res = {
    seeds, mode, variant, pass: true, finished: 0, reached330: 0, earlyEnded: 0, earlyTeen: 0,
    pseudoEvents: 0, deadLoops: 0, over330: 0, residue: 0,
    reasons: {}, minYear: null, maxYear: 0, avgSteps: 0,
    overlayAddsVisited: 0, overlayAddsTotal: overlayAddIds.size,
    samples: { pseudo: [], loops: [], over330: [], residue: [] },
  };
  const visitedLives = collect ? new Map() : null;
  const visitsTotal = collect ? new Map() : null;
  const extras = collect ? {
    lifespan: emptyGateCounts(),
    combat: Object.fromEntries(COMBAT_SCENES.map((s) => [s.id, { entry: s.entry, entries: [], atkPass: 0, defPass: 0, eitherWin: 0 }])),
    growth: Object.fromEntries(AGE_BANDS.map(([a, b]) => [`${a}-${b}`, Object.fromEntries([...GROWTH_KEYS, 'lick'].map((k) => [k, 0]))])),
    growthEvents: new Map(),
    attrAtAge: Object.fromEntries(AGE_SNAPSHOTS.map((a) => [a, []])),
    d9902: 0, r180: 0, r180With202: 0, hub1000928: 0, hub1000928Ok: 0, visited1100107: 0,
    visits1210182: 0, visits1210183: 0, visits1210184: 0, visits1210180: 0,
  } : null;
  const visitedAdds = new Set();
  let stepSum = 0;
  const increment = (map, key, n = 1) => map.set(key, (map.get(key) || 0) + n);

  for (let i = 1; i <= seeds; i++) {
    const seed = seedBase + i; // seedBase=0（默认）时即 1..N；Rust 模拟器 --seed-base 与此一致
    const session = new Session(world, {}, seed * 7919 + 13);
    Object.assign(session.attrs, simAllocation(seed, mode));
    if (variant === 'maxroll') session.rng = () => 0.9999999;
    else if (variant === 'minroll') session.rng = () => 0;
    const overrides = simOverrides(seed, mode);
    const seen = collect ? new Set() : null;
    const snapshots = collect ? new Map() : null;
    let prevAttrs = collect ? Object.assign({}, session.attrs) : null;
    let steps = 0;
    let failed = false;
    let failStatus = 'failed';
    let overFlagged = false;
    if (!session.start(ROOT_ID)) {
      res.pseudoEvents += 1;
      res.samples.pseudo.push({ seed, id: ROOT_ID, reason: 'start-failed' });
      lifeRecord(seed, 'pseudo', session, 0);
      continue;
    }
    for (; !session.finished && steps < MAX_SIM_STEPS; steps++) {
      const cur = session.current;
      if (!cur) { failed = true; break; }
      if (String(cur.content || '').startsWith('事件目标不可用')) {
        res.pseudoEvents += 1;
        if (res.samples.pseudo.length < 8) res.samples.pseudo.push({ seed, id: Number(cur.id) });
        failed = true;
        failStatus = 'pseudo';
        break;
      }
      if (session.year > MAX_YEAR && !overFlagged) {
        overFlagged = true;
        res.over330 += 1;
        if (res.samples.over330.length < 8) res.samples.over330.push({ seed, year: session.year, id: Number(cur.id) });
      }
      const curId = Number(cur.id);
      if (overlayAddIds.has(curId)) visitedAdds.add(curId);
      if (collect) {
        if (!seen.has(curId)) {
          seen.add(curId);
          increment(visitedLives, curId);
          for (const g of LIFESPAN_GATES) {
            if (g.hubs.includes(curId) || g.pass.includes(curId) || g.pay.includes(curId)) increment(visitsTotal, `gate:${g.id}`);
          }
        }
        increment(visitsTotal, curId);
        const scene = COMBAT_ENTRY_BY_ID.get(curId);
        if (scene) {
          const c = extras.combat[scene.id];
          c.entries.push(Object.assign({}, session.attrs));
          if (simActionWinsFor(world, session, scene.atk)) c.atkPass += 1;
          if (simActionWinsFor(world, session, scene.def)) c.defPass += 1;
          if (simActionWinsFor(world, session, scene.atk) || simActionWinsFor(world, session, scene.def)) c.eitherWin += 1;
        }
        for (const age of AGE_SNAPSHOTS) {
          if (session.year >= age && !snapshots.has(age)) snapshots.set(age, Object.assign({}, session.attrs));
        }
        // 成长统计：enter 已把 cur 的属性效果应用到 session.attrs
        const band = bandLabel(session.year);
        let eventGain = 0;
        for (const k of [...GROWTH_KEYS, 'lick']) {
          const d = (session.attrs[k] || 0) - (prevAttrs[k] || 0);
          if (d !== 0) extras.growth[band][k] += d;
          if (k !== 'lick' && d > 0) eventGain += d;
        }
        if (eventGain > 0) {
          const ge = extras.growthEvents.get(curId) || { gain: 0, visits: 0 };
          ge.gain += eventGain; ge.visits += 1;
          extras.growthEvents.set(curId, ge);
        }
        prevAttrs = Object.assign({}, session.attrs);
      }
      if (cur.hasChoice) {
        if (!session.choose(simChoice(world, session, overrides, variant))) {
          res.pseudoEvents += 1;
          if (res.samples.pseudo.length < 8) res.samples.pseudo.push({ seed, id: curId, reason: 'choose-failed' });
          failed = true;
          failStatus = 'pseudo';
          break;
        }
      } else if (!session.proceed() && !session.finished) {
        failed = true;
        break;
      }
    }
    if (failed) { lifeRecord(seed, failStatus, session, steps, { over330: overFlagged }); continue; }
    if (!session.finished && steps >= MAX_SIM_STEPS) {
      res.deadLoops += 1;
      if (res.samples.loops.length < 8) res.samples.loops.push({ seed, lastId: Number(session.current && session.current.id) });
      lifeRecord(seed, 'deadloop', session, steps);
      continue;
    }
    lifeRecord(seed, 'finished', session, steps, { over330: overFlagged });
    stepSum += steps;
    res.finished += 1;
    const year = session.year;
    if (year === MAX_YEAR) res.reached330 += 1;
    if (year < 300) {
      res.earlyEnded += 1;
      if (year <= 16) res.earlyTeen += 1;
    }
    res.minYear = res.minYear === null ? year : Math.min(res.minYear, year);
    res.maxYear = Math.max(res.maxYear, year);
    res.reasons[session.reason || ''] = (res.reasons[session.reason || ''] || 0) + 1;
    // 只对走到 300 岁以上的正常终局检查临时残留；9955/9956 为永久路线标记，同时出现才算异常。
    if (year >= 300) {
      const left = TEMP_MARKERS.filter((m) => session.hasTalent(m));
      if (session.hasTalent(9955) && session.hasTalent(9956)) left.push('9955+9956');
      if (left.length) {
        res.residue += 1;
        if (res.samples.residue.length < 8) res.samples.residue.push({ seed, year, markers: left });
      }
    }
    if (collect) {
      // 把 ismain=2 自动连播事件（如 1000928 枢纽、9023014 桥接）也并入本世 seen 与访问计数
      for (const h of session.history) {
        const hid = Number(h.id);
        if (!seen.has(hid)) { seen.add(hid); increment(visitedLives, hid); increment(visitsTotal, hid); }
      }
      for (const g of LIFESPAN_GATES) {
        const detected = g.hubs.some((id) => seen.has(id)) || g.pass.some((id) => seen.has(id)) || g.pay.some((id) => seen.has(id));
        if (!detected) continue;
        const row = extras.lifespan[g.id];
        row.visited += 1;
        if (g.pass.some((id) => seen.has(id))) row.pass += 1;
        else if (g.pay.some((id) => seen.has(id))) row.pay += 1;
        else if (seen.has(RETIRE_EVENT)) row.retire += 1;
        else row.other += 1;
      }
      for (const age of AGE_SNAPSHOTS) {
        if (snapshots.has(age)) extras.attrAtAge[age].push(snapshots.get(age));
      }
      if (session.hasTalent(9902)) extras.d9902 += 1;
      if (seen.has(1100107)) extras.visited1100107 += 1;
      if (seen.has(1210180)) {
        extras.visits1210180 += 1;
        extras.r180 += 1;
        if (session.hasTalent(202)) extras.r180With202 += 1;
      }
      if (seen.has(1210182)) extras.visits1210182 += 1;
      if (seen.has(1210183)) extras.visits1210183 += 1;
      if (seen.has(1210184)) extras.visits1210184 += 1;
      if (seen.has(1000928)) {
        extras.hub1000928 += 1;
        if (seen.has(1000991) && seen.has(1000997)) extras.hub1000928Ok += 1;
      }
    }
  }
  res.avgSteps = res.finished ? Number((stepSum / res.finished).toFixed(1)) : 0;
  res.overlayAddsVisited = visitedAdds.size;
  res.pass = res.pseudoEvents === 0 && res.deadLoops === 0 && res.over330 === 0 && res.residue === 0;
  if (collect) {
    res._visitedLives = visitedLives;
    res._visitsTotal = visitsTotal;
    res._extras = extras;
  }
  if (recordLives) res._lives = lifeRows;
  return res;
}

// 用与审查相同的 vm 方式加载合并后的魔幻世界（web/data/magic.js + engine-core.js）。
function loadMagicWorld(root = ROOT) {
  const ctx = vm.createContext({ window: {} });
  for (const p of ['web/data/magic.js', 'web/core/engine/engine-core.js']) {
    const file = path.join(root, p);
    if (!fs.existsSync(file)) throw new Error('缺少引擎/数据文件: ' + p);
    vm.runInContext(fs.readFileSync(file, 'utf8'), ctx);
  }
  const { World, Session } = ctx.window.IsekaiCore || {};
  if (!World || !Session || !ctx.window.__WORLD_MAGIC__) throw new Error('web/data/magic.js 或 engine-core.js 未导出 World/Session/__WORLD_MAGIC__');
  return { World, Session, payload: ctx.window.__WORLD_MAGIC__ };
}

function summarizeExtras(res) {
  const ex = res._extras;
  const out = {
    lifespan: ex.lifespan,
    combat: {},
    growth: ex.growth,
    topGrowthEvents: [...ex.growthEvents.entries()].map(([id, v]) => ({ id, gain: v.gain, visits: v.visits, avgGain: round2(v.gain / v.visits) }))
      .sort((a, b) => b.gain - a.gain || a.id - b.id).slice(0, 12),
    attrAtAge: {},
    d9902: ex.d9902, visited1100107: ex.visited1100107,
    r180: ex.r180, r180With202: ex.r180With202,
    hub1000928: ex.hub1000928, hub1000928Ok: ex.hub1000928Ok,
    groups1210181: { '1210182': ex.visits1210182, '1210183': ex.visits1210183, '1210184': ex.visits1210184 },
  };
  for (const scene of COMBAT_SCENES) {
    const c = ex.combat[scene.id];
    const n = c.entries.length;
    const attrs = {};
    for (const k of ['phy', 'str', 'wit', 'mag', 'agi', 'fam', 'charm']) attrs[k] = dist(c.entries.map((a) => a[k] || 0));
    out.combat[scene.id] = {
      name: scene.name, entry: scene.entry, entered: n,
      attrs,
      atkPass: c.atkPass, defPass: c.defPass, eitherWin: c.eitherWin,
      atkPct: n ? round1((c.atkPass / n) * 100) : null,
      defPct: n ? round1((c.defPass / n) * 100) : null,
      winPct: n ? round1((c.eitherWin / n) * 100) : null,
    };
  }
  for (const age of AGE_SNAPSHOTS) {
    const rows = ex.attrAtAge[age];
    if (!rows.length) { out.attrAtAge[age] = null; continue; }
    const row = { n: rows.length };
    for (const k of ['phy', 'wit', 'mag']) row[k] = dist(rows.map((r) => r[k] || 0));
    out.attrAtAge[age] = row;
  }
  return out;
}

// ---- 关键路线与解析概率 ----
function analyzeRoutes(world, reach, visitedLives, seeds, noSchoolVisited) {
  return KEY_ROUTES.map((route) => {
    const ids = route.ids || [...world.events.keys()].map(Number).filter((id) => id >= route.idRange[0] && id <= route.idRange[1]).sort((a, b) => a - b);
    const missing = []; const unreachable = [];
    let simVisits = 0; let simLivesVisited = 0;
    const analytic = [];
    const vmap = (route.id === 'lifespan-generic' && noSchoolVisited) ? noSchoolVisited : visitedLives;
    for (const id of ids) {
      const e = world.get(id);
      if (!e) { missing.push(id); continue; }
      if (!reach.has(id)) unreachable.push(id);
      if (vmap) {
        const lives = vmap.get(id) || 0;
        if (lives > 0) { simLivesVisited += 1; simVisits += lives; }
      }
      const ac = analyticRootChance(world, id);
      if (ac) analytic.push({ id, chancePct: round2(ac.chance * 100), window: `${ac.a}-${ac.b}` });
    }
    return {
      id: route.id, title: route.title, total: ids.length, ids,
      reachable: ids.length - missing.length - unreachable.length,
      missing, unreachable,
      simLivesVisited, simVisits,
      simCoverage: vmap ? `${simLivesVisited}/${ids.length}` : null,
      analytic,
    };
  });
}

// 根池解析概率近似：按年份计算候选有效权重（精确年龄=weight；branchyears=weight*number/100），
// 假设每年最多抽 1 条、忽略天赋/属性门控与已消耗，得到该事件整世至少触发一次的概率近似。
function analyticRootChance(world, id) {
  const e = world.get(id);
  if (!e || String(e.pid) !== String(ROOT_ID) || e.weight < 1) return null;
  const pool = (world.pools.get(String(ROOT_ID)) || []).filter((r) => r.id !== ROOT_ID && r.weight >= 1);
  let a; let b;
  if (e.years > 0) { a = b = e.years; }
  else if (e.branchyears && e.number > 0) {
    const m = /^(\d+)-(\d+)$/.exec(e.branchyears);
    if (!m) return null;
    a = Number(m[1]); b = Number(m[2]);
  } else return null;
  let survive = 1;
  for (let y = Math.max(0, a); y <= Math.min(b, MAX_YEAR); y++) {
    let total = 0; let eff = 0;
    for (const r of pool) {
      let f = 0;
      if (r.years === y) f = 1;
      else if (r.years <= 0 && r.branchyears && r.number > 0) {
        const m = /^(\d+)-(\d+)$/.exec(r.branchyears);
        if (m && y >= Number(m[1]) && y <= Number(m[2])) f = r.number / 100;
      }
      if (!f) continue;
      const w = r.weight * f;
      total += w;
      if (r.id === e.id) eff = w;
    }
    if (total > 0 && eff > 0) survive *= 1 - eff / total;
  }
  return { chance: 1 - survive, a, b };
}

// ---- 战斗模板一致性：同一动作按记分标记配对的胜/负必须同属性键、同阈值 ----
function combatGateIssues(world) {
  const issues = [];
  let actionsChecked = 0;
  for (const e of world.events.values()) {
    const ids = jumpIdsOf(e);
    if (ids.length !== 8) continue;
    const targets = ids.map((id) => world.get(id));
    if (targets.some((r) => !r)) continue;
    // 只看模板动作：目标带 talent_id 记分标记且带 isX/lessX 门槛
    const groups = new Map();
    let templateLike = true;
    for (const t of targets) {
      if (!(t.talentId >= 1)) { templateLike = false; break; }
      const wins = []; const loses = [];
      for (const k of ATTR_KEYS) {
        const isv = t.isForByKey(k); const lessv = t.lessForByKey(k);
        if (isv > -100000) wins.push({ key: k, threshold: isv });
        if (lessv < 100000) loses.push({ key: k, threshold: lessv });
      }
      if (wins.length + loses.length !== 1) { templateLike = false; break; }
      if (!groups.has(t.talentId)) groups.set(t.talentId, { wins: [], loses: [] });
      const g = groups.get(t.talentId);
      if (wins.length) g.wins.push({ id: Number(t.id), key: wins[0].key, threshold: wins[0].threshold });
      else if (loses.length) g.loses.push({ id: Number(t.id), key: loses[0].key, threshold: loses[0].threshold });
    }
    if (!templateLike || groups.size === 0) continue;
    actionsChecked += 1;
    for (const [marker, g] of groups) {
      if (g.wins.length !== 1 || g.loses.length !== 1) {
        issues.push({ actionId: Number(e.id), marker, reason: `标记 ${marker} 的胜/负结果不配对（胜 ${g.wins.length} / 负 ${g.loses.length}）` });
        continue;
      }
      const w = g.wins[0]; const l = g.loses[0];
      if (w.key !== l.key || w.threshold !== l.threshold) {
        issues.push({ actionId: Number(e.id), marker, reason: `标记 ${marker} 胜 ${w.key}≥${w.threshold} 与负 ${l.key}<${l.threshold} 键/阈值不一致`, ids: [w.id, l.id] });
      }
    }
  }
  return { actionsChecked, issues };
}

// ---- POWER-SYSTEM.md 声明核对 ----
function gateIs(world, id, key, value) {
  const e = world.get(id);
  return !!e && e.isForByKey(key) === value;
}
function deltaIs(world, id, key, value) {
  const e = world.get(id);
  return !!e && e.deltaByKey(key) === value;
}
function buildStaticClaims(world) {
  const claims = [];
  const add = (claim, ok, actual) => claims.push({ kind: 'static', claim, ok: !!ok, actual });
  add('合并后事件 6,912 / 160 根', world.events.size === 6912 && world.roots.length === 160, `${world.events.size} 事件 / ${world.roots.length} 根`);
  for (const [id, key, val] of [
    [9022001, 'phy', 30], [9022011, 'phy', 45], [9022021, 'phy', 75], [9022031, 'phy', 100], [9022041, 'phy', 140],
  ]) add(`通用寿限门槛 ${id} ${key}≥${val}`, gateIs(world, id, key, val), world.get(id) ? world.get(id).isForByKey(key) : 'missing');
  for (const [id, key, val] of [
    [9020106, 'wit', 40], [9020208, 'wit', 40], [9020306, 'mag', 26], [9020408, 'str', 18], [9020508, 'agi', 10],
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
    ['世界之树首战强攻', 9030410, 'phy', 24], ['世界之树首战稳守', 9030411, 'phy', 16],
    ['火炼石突袭强攻', 9030610, 'phy', 38], ['火炼石突袭稳守', 9030611, 'phy', 30],
    ['突袭兜底强攻', 9030810, 'phy', 44], ['突袭兜底稳守', 9030811, 'phy', 36],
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
  add('1210207→1210189→1210190→1210206 且 1210190 读取 203', world.get(1210207)?.jump === '1210189' && world.get(1210189)?.jump === '1210190' && world.get(1210190)?.talentId === 203, `${world.get(1210207)?.jump}/${world.get(1210189)?.jump}/${world.get(1210190)?.talentId}`);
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
  return claims;
}

function withinTolerance(claimed, actual, kind) {
  if (typeof actual !== 'number' || !Number.isFinite(actual)) return false;
  if (kind === 'rate') return Math.abs(actual - claimed) <= 3;
  return Math.abs(actual - claimed) <= Math.max(3, Math.abs(claimed) * 0.15);
}
function buildMeasuredClaims(world, natural, noSchool) {
  const claims = [];
  const add = (claim, claimed, actual, kind = 'count', ok = withinTolerance(claimed, actual, kind)) => claims.push({ kind: 'measured', claim, claimed, actual, ok });
  const vl = natural._visitedLives;
  const ex = natural._extras;
  add('自然 1000 种子抵达 1210180 人数', 905, vl.get(1210180) || 0);
  add('1210181 分组 1210182 诱敌组', 721, ex.visits1210182);
  add('1210181 分组 1210183 攻坚组', 130, ex.visits1210183);
  add('1210181 分组 1210184 奇袭队', 54, ex.visits1210184);
  add('自然 1000 种子活到 330 岁人数', 838, natural.reached330);
  add('15–16 岁止步人数', 71, natural.earlyTeen);
  add('最终持有 9902 人数', 129, ex.d9902);
  add('见过 1100107 人数', 213, ex.visited1100107);
  add('1220142 到达人生数', 131, vl.get(1220142) || 0);
  add('1220175 到达人生数', 70, vl.get(1220175) || 0);
  add('9030000 学院演武触发人数', 437, vl.get(9030000) || 0);
  const acad = summarizeExtras(natural).combat.academy;
  if (acad.entered > 0) {
    add('学院演武强攻 phy≥12 通过率 %', 52.4, acad.atkPct, 'rate');
    add('学院演武稳守 wit≥16 通过率 %', 57.7, acad.defPct, 'rate');
    add('学院演武选能赢姿态胜率 %', 84.0, acad.winPct, 'rate');
  }
  add('抵达 1210180 者持 202 比例 %', 100, ex.r180 ? round1((ex.r180With202 / ex.r180) * 100) : 0, 'rate');
  add('进入 1000928 枢纽者到达 1000991/1000997 比例 %', 100, ex.hub1000928 ? round1((ex.hub1000928Ok / ex.hub1000928) * 100) : 0, 'rate');
  if (noSchool) {
    add('无主修 500 种子走完 330 岁人数', 479, noSchool.reached330);
    add('无主修 1220142 到达人生数', 54, noSchool._visitedLives.get(1220142) || 0);
    add('无主修 1220175 到达人生数', 32, noSchool._visitedLives.get(1220175) || 0);
  }
  return claims;
}

// ---- 主审计 ----
function audit(opts) {
  const findings = [];
  const add = (severity, code, section, message, extra = {}) => {
    const f = { severity, code, section, message };
    if (extra.ids && extra.ids.length) f.ids = uniqSorted(extra.ids.map(Number).filter((n) => Number.isFinite(n)));
    if (extra.files && extra.files.length) f.files = [...new Set(extra.files)];
    findings.push(f);
    return f;
  };

  const stats = { data: {}, reach: {}, probability: {}, markers: {}, text: {}, semantics: {}, balance: {}, docs: {} };
  let simulation = null;
  let boundary = null;
  const git = getGitInfo();
  let world = null;
  let overlayCovered = new Set();
  let overlayAddIds = new Set();
  let reachSet = new Set();

  // ===== 加载数据 =====
  try {
    const manifestPath = path.join(ROOT, 'content', 'worlds', 'magic.json');
    const manifest = readJson(manifestPath, 'magic 世界 manifest');
    const manifestOk = manifest && manifest.format === 'isekai-world-pack' && manifest.id === 'magic'
      && manifest.events && typeof manifest.events.base === 'string' && Array.isArray(manifest.events.overlays);
    if (!manifestOk) add('P0', 'MANIFEST_INVALID', 'integrity', 'content/worlds/magic.json 缺少 format/id/events.base/events.overlays 或字段非法', { files: ['content/worlds/magic.json'] });

    const basePath = path.join(ROOT, String(manifest?.events?.base || ''));
    const baseEvents = readJson(basePath, 'magic 底本');
    if (!Array.isArray(baseEvents)) throw new Error('magic 底本不是事件数组');
    const overlayPaths = Array.isArray(manifest?.events?.overlays) ? manifest.events.overlays : [];
    const overlays = overlayPaths.map((p) => ({ path: p, data: readJson(path.join(ROOT, p), 'overlay') }));

    // 底本 / overlay ID 完整性
    const baseCounts = new Map();
    const badIds = [];
    const knownFields = new Set();
    for (const e of baseEvents) {
      if (e && typeof e === 'object') for (const k of Object.keys(e)) knownFields.add(k);
      const id = Number(e && e.id);
      if (!Number.isFinite(id) || id < 1) { badIds.push(String(e && e.id)); continue; }
      baseCounts.set(id, (baseCounts.get(id) || 0) + 1);
    }
    const baseIds = new Set(baseCounts.keys());
    const baseDup = [...baseCounts.entries()].filter(([, n]) => n > 1).map(([id]) => id);
    if (badIds.length) add('P1', 'DATA_BAD_ID', 'integrity', `底本存在非法事件 ID ${badIds.length} 个`, { files: [rel(basePath)] });
    if (baseDup.length) add('P1', 'DATA_DUPLICATE_ID', 'integrity', `底本事件 ID 重复 ${baseDup.length} 个`, { ids: baseDup, files: [rel(basePath)] });

    const addCounts = new Map();
    const patchCounts = new Map();
    const overlayFiles = overlays.map((o) => o.path);
    const badAddIds = [];
    const dupPatches = [];
    const patchFieldUnknown = [];
    const patchIdChange = [];
    const patchFormatBad = [];
    for (const { path: p, data: o } of overlays) {
      if (!o || o.format !== 'isekai-events-overlay' || !Array.isArray(o.add) || !Array.isArray(o.patch)) {
        add('P1', 'OVERLAY_FORMAT', 'integrity', `overlay 格式不符合 isekai-events-overlay v1: ${p}`, { files: [p] });
      }
      const localPatchIds = new Set();
      for (const e of Array.isArray(o?.add) ? o.add : []) {
        const id = Number(e && e.id);
        if (!Number.isFinite(id) || id < 1) { badAddIds.push(String(e && e.id)); continue; }
        addCounts.set(id, (addCounts.get(id) || 0) + 1);
        overlayAddIds.add(id);
        overlayCovered.add(id);
      }
      for (const e of Array.isArray(o?.patch) ? o.patch : []) {
        const id = Number(e && e.id);
        if (!Number.isFinite(id) || id < 1) { badAddIds.push(String(e && e.id)); continue; }
        // 同一 overlay 内重复 patch 才是问题；不同 overlay 依次 patch 同一事件是正常叠加。
        if (localPatchIds.has(id)) dupPatches.push(id);
        localPatchIds.add(id);
        patchCounts.set(id, (patchCounts.get(id) || 0) + 1);
        overlayCovered.add(id);
        if (!e.set || typeof e.set !== 'object' || Array.isArray(e.set)) { patchFormatBad.push(id); continue; }
        if (hasOwn(e.set, 'id')) patchIdChange.push(id);
        for (const k of Object.keys(e.set)) {
          if (k === 'id') continue;
          if (!knownFields.has(k) && !['number'].includes(k)) patchFieldUnknown.push({ id, key: k });
        }
      }
    }
    if (badAddIds.length) add('P1', 'DATA_BAD_ID', 'integrity', `overlay 存在非法事件 ID ${badAddIds.length} 个`, { ids: [], files: overlayFiles });
    const dupAdds = [...addCounts.entries()].filter(([, n]) => n > 1).map(([id]) => id);
    const overlapBase = [...addCounts.keys()].filter((id) => baseIds.has(id));
    if (dupAdds.length) add('P1', 'DATA_DUPLICATE_ADD', 'integrity', `overlay add 内部 ID 重复 ${dupAdds.length} 个`, { ids: dupAdds, files: overlayFiles });
    if (overlapBase.length) add('P1', 'DATA_ADD_OVERLAPS_BASE', 'integrity', `overlay add 与底本 ID 冲突 ${overlapBase.length} 个（应使用 patch）`, { ids: overlapBase, files: overlayFiles });
    if (dupPatches.length) add('P2', 'DATA_DUPLICATE_PATCH', 'integrity', `同一 overlay 内重复 patch 同一事件 ${dupPatches.length} 个`, { ids: dupPatches, files: overlayFiles });
    const knownBeforePatch = new Set([...baseIds, ...addCounts.keys()]);
    const missingPatchTargets = [...patchCounts.keys()].filter((id) => !knownBeforePatch.has(id));
    if (missingPatchTargets.length) add('P1', 'PATCH_TARGET_MISSING', 'integrity', `overlay patch 指向不存在的事件 ${missingPatchTargets.length} 个`, { ids: missingPatchTargets, files: overlayFiles });
    if (patchFormatBad.length) add('P1', 'PATCH_FORMAT', 'integrity', `overlay patch 缺少对象类型 set 字段 ${patchFormatBad.length} 个`, { ids: patchFormatBad, files: overlayFiles });
    if (patchIdChange.length) add('P1', 'PATCH_ID_CHANGE', 'integrity', `overlay patch 试图修改事件 id ${patchIdChange.length} 个`, { ids: patchIdChange, files: overlayFiles });
    if (patchFieldUnknown.length) {
      const keys = [...new Set(patchFieldUnknown.map((x) => x.key))];
      add('P1', 'PATCH_FIELD_UNKNOWN', 'integrity', `overlay patch 含未知字段 ${keys.length} 个：${keys.slice(0, 8).join('，')}`, { ids: patchFieldUnknown.map((x) => x.id), files: overlayFiles });
    }

    // 用测试同款 vm 方式加载合并世界
    const loaded = loadMagicWorld();
    const payload = loaded.payload;
    const Session = loaded.Session;
    world = new loaded.World(payload);

    // 计数 / 根 / 行结构
    const expectedCount = baseIds.size + [...addCounts.keys()].filter((id) => !baseIds.has(id)).length;
    if (world.events.size !== expectedCount) {
      add('P1', 'DATA_COUNT_MISMATCH', 'integrity', `合并事件数 ${world.events.size} ≠ 底本+新增 ${expectedCount}`, { files: ['web/data/magic.js', ...overlayFiles] });
    }
    if (!world.get(ROOT_ID)) add('P0', 'MISSING_ROOT', 'integrity', `缺少岁数根 ${ROOT_ID}`, { ids: [ROOT_ID] });
    if (!world.roots.length) add('P0', 'NO_ROOTS', 'integrity', '合并世界没有任何根事件（pid === id）');
    const badRows = [];
    for (const [id, row] of Object.entries(payload.events || {})) {
      if (!Array.isArray(row) || row.length < 45) badRows.push(Number(id));
    }
    if (badRows.length) add('P1', 'DATA_BAD_ROW', 'integrity', `事件紧凑行不足 45 列 ${badRows.length} 个`, { ids: badRows, files: ['web/data/magic.js'] });

    // 目标缺失 / 选择格式 / 分支年 / 孤儿 pid / 空正文
    const missingJump = new Set(); const missingChoice = new Set(); const malformedChoices = new Set(); const badJumpTokens = new Set();
    const badBranch = []; const badNumber = []; const deadWindows = []; const strayBranch = []; const numberWithoutBranch = [];
    const orphanPid = new Set(); const choiceTargets = [];
    let choiceNodes = 0; let targetsChecked = 0;
    for (const e of world.events.values()) {
      const id = Number(e.id);
      const { targets, badJump } = eventTargets(e);
      if (badJump.length) badJumpTokens.add(id);
      if (e.hasChoice) choiceNodes += 1;
      for (const t of targets) {
        targetsChecked += 1;
        if (t.malformed) { malformedChoices.add(id); continue; }
        if (t.kind === 'jump') { if (!world.get(t.id)) missingJump.add(id); }
        else { choiceTargets.push([id, t.id]); if (!world.get(t.id)) missingChoice.add(id); }
      }
      // branchyears / number
      if (e.branchyears) {
        const m = /^(\d+)-(\d+)$/.exec(e.branchyears);
        if (!m) badBranch.push(id);
        else {
          const a = Number(m[1]); const b = Number(m[2]);
          if (a > b || a < 0 || b > MAX_YEAR) badBranch.push(id);
        }
        if (!(Number.isInteger(e.number) && e.number > 0 && e.number <= 100)) {
          if (e.years <= 0 && e.weight >= 1) deadWindows.push(id);
          else if (e.years > 0) strayBranch.push(id);
        }
      }
      if (!e.branchyears && e.number > 0) numberWithoutBranch.push(id);
      if (!(Number.isInteger(e.number) && e.number >= 0 && e.number <= 100)) badNumber.push(id);
      if (!(Number.isInteger(e.weight) && e.weight >= 0)) badNumber.push(id);
      // pid
      const pid = String(e.pid || '');
      if (!/^\d+$/.test(pid)) orphanPid.add(id);
      else if (Number(pid) !== id && !world.get(Number(pid))) orphanPid.add(id);
    }
    if (missingJump.size) add('P0', 'MISSING_JUMP_TARGET', 'integrity', `jump 指向不存在的事件 ${missingJump.size} 条`, { ids: [...missingJump] });
    if (missingChoice.size) add('P0', 'MISSING_CHOICE_TARGET', 'integrity', `选项 yes/no 指向不存在的事件 ${missingChoice.size} 条`, { ids: [...missingChoice] });
    if (malformedChoices.size) add('P1', 'CHOICE_FORMAT', 'integrity', `选项文本非空但无法解析出目标 ID ${malformedChoices.size} 条`, { ids: [...malformedChoices] });
    if (badJumpTokens.size) add('P1', 'JUMP_TOKEN_MALFORMED', 'integrity', `jump 列表含非数字 token ${badJumpTokens.size} 条`, { ids: [...badJumpTokens] });
    if (badBranch.length) add('P1', 'BAD_BRANCHYEARS', 'integrity', `branchyears 非法（应为 a-b 且 0<=a<=b<=330）${badBranch.length} 条`, { ids: badBranch });
    if (badNumber.length) add('P1', 'BAD_NUMBER_OR_WEIGHT', 'integrity', `number 或 weight 非 0..100/非负整数 ${badNumber.length} 条`, { ids: badNumber });
    if (deadWindows.length) add('P1', 'DEAD_BRANCH_WINDOW', 'integrity', `branchyears 存在但 number<=0，宽窗口永不触发 ${deadWindows.length} 条`, { ids: deadWindows });
    if (strayBranch.length) add('P2', 'STRAY_BRANCHYEARS', 'integrity', `精确年龄事件同时带无效 branchyears（years>0 时 branchyears 不生效）${strayBranch.length} 条`, { ids: strayBranch });
    if (numberWithoutBranch.length) add('P2', 'NUMBER_WITHOUT_BRANCHYEARS', 'integrity', `number>0 但无 branchyears ${numberWithoutBranch.length} 条`, { ids: numberWithoutBranch });
    if (orphanPid.size) add('P1', 'ORPHAN_PID', 'integrity', `pid 指向不存在的事件且非自身根 ${orphanPid.size} 条`, { ids: [...orphanPid] });

    // 空正文：忽略 w0 / 挂在 w0 空正文死池下的子事件
    const emptyIds = new Set();
    for (const e of world.events.values()) if (!String(e.content || '').trim()) emptyIds.add(Number(e.id));
    const deadEmptyHubs = new Set([...emptyIds].filter((id) => world.get(id).weight < 1));
    const emptyActive = []; const emptyIgnored = [];
    for (const id of emptyIds) {
      const e = world.get(id);
      const dead = e.weight < 1 || deadEmptyHubs.has(Number(e.pid));
      if (dead) emptyIgnored.push(id); else emptyActive.push(id);
    }
    if (emptyActive.length) add('P1', 'EMPTY_CONTENT', 'integrity', `有效事件正文为空 ${emptyActive.length} 条`, { ids: emptyActive });

    // 死池条目化：池内所有子事件（排除自身）weight<1
    const deadPools = [];
    for (const [pid, pool] of world.pools) {
      const children = pool.filter((r) => Number(r.id) !== Number(pid));
      if (children.length > 0 && children.every((r) => r.weight < 1)) deadPools.push({ pid: Number(pid), children: children.length });
    }
    if (deadPools.length) {
      add('P2', 'DEAD_POOL', 'integrity', `死池（池内子事件全部 weight<1）${deadPools.length} 个：${deadPools.map((p) => `${p.pid}(${p.children})`).join('，')}`, { ids: deadPools.map((p) => p.pid) });
    }

    // overlay add 的 pid/parent 一致性
    const addPidSelfRoot = [];
    const addPidNotAncestor = [];
    const ancestorCache = new Map();
    for (const id of overlayAddIds) {
      const e = world.get(id);
      if (!e) continue;
      const pid = Number(e.pid);
      if (pid === id && id !== ROOT_ID) { addPidSelfRoot.push(id); continue; }
      if (pid === id || pid === ROOT_ID) continue;
      if (!world.get(pid)) continue;
      if (ADD_PID_ANCESTOR_EXEMPT.has(id)) continue;
      if (!reachFromAny(world, pid, ancestorCache).has(id)) addPidNotAncestor.push(id);
    }
    if (addPidSelfRoot.length) add('P1', 'ADD_PID_SELF_ROOT', 'integrity', `overlay add 以自身为 pid（意外新建人生根）${addPidSelfRoot.length} 条`, { ids: addPidSelfRoot, files: overlayFiles });
    if (addPidNotAncestor.length) add('P2', 'ADD_PID_NOT_ANCESTOR', 'integrity', `overlay add 的 pid 沿 jump/选项静态不可达该事件 ${addPidNotAncestor.length} 条`, { ids: addPidNotAncestor, files: overlayFiles });

    stats.data = {
      manifest: { id: manifest?.id || '', base: manifest?.events?.base || '', overlays: overlayPaths },
      baseEvents: baseEvents.length, overlayAdds: addCounts.size, overlayPatches: patchCounts.size,
      overlayCovered: overlayCovered.size, mergedEvents: world.events.size, expectedCount,
      roots: world.roots.length, rootPool: (world.pools.get(String(ROOT_ID)) || []).length,
      duplicateIds: baseDup.length + dupAdds.length + overlapBase.length + dupPatches.length,
      missingTargets: missingJump.size + missingChoice.size,
      badBranch: badBranch.length + badNumber.length + deadWindows.length + strayBranch.length + numberWithoutBranch.length,
      orphanPid: orphanPid.size, emptyContentActive: emptyActive.length, emptyContentIgnored: emptyIgnored.length,
      emptyContentIgnoredIds: uniqSorted(emptyIgnored),
      deadPools,
      patchFieldUnknown: patchFieldUnknown.length, patchIdChange: patchIdChange.length, patchFormatBad: patchFormatBad.length,
      addPidSelfRoot: addPidSelfRoot.length, addPidNotAncestor,
      choiceNodes, targetsChecked, patches: patchCounts.size,
    };

    // ===== 可达性与权重 =====
    reachSet = computeReach(world);
    const reach = reachSet;
    const unreachAdds = [...overlayAddIds].filter((id) => !reach.has(id));
    const liveUnreachAdds = unreachAdds.filter((id) => (world.get(id)?.weight ?? 0) >= 1);
    const deadUnreachAdds = unreachAdds.filter((id) => (world.get(id)?.weight ?? 0) < 1);
    if (liveUnreachAdds.length) add('P1', 'UNREACHABLE_OVERLAY_ADD', 'reach', `overlay 新增事件从根池静态不可达（weight>=1）${liveUnreachAdds.length} 条`, { ids: liveUnreachAdds, files: overlayFiles });
    if (deadUnreachAdds.length) add('P2', 'DEAD_OVERLAY_ADD', 'reach', `overlay 新增事件 weight<1 且不可达（停用记录）${deadUnreachAdds.length} 条`, { ids: deadUnreachAdds, files: overlayFiles });

    const coveredLeaks = []; const legacyLeaks = [];
    for (const e of world.events.values()) {
      const leak = weightLeakOf(world, e);
      if (!leak) continue;
      const row = { sourceId: Number(e.id), ...leak };
      if (overlayCovered.has(Number(e.id))) coveredLeaks.push(row); else legacyLeaks.push(row);
    }
    coveredLeaks.sort((a, b) => b.leakRatio - a.leakRatio || a.sourceId - b.sourceId);
    for (const l of coveredLeaks) {
      const sev = (l.chosenType === 1 || l.chosenType === 2) ? 'P1' : 'P2';
      add(sev, 'WEIGHT_LEAK', 'reach',
        `事件 ${l.sourceId} 的 jump 含 w999999 级优先分支，pickWeighted 最大 roll(${l.maxRoll}) 会漏到 ${l.chosenId}(w${l.chosenWeight})；漏出概率约 ${(l.leakRatio * 100).toFixed(3)}%`,
        { ids: [l.sourceId, l.chosenId], files: overlayFiles });
    }
    legacyLeaks.sort((a, b) => b.leakRatio - a.leakRatio || a.sourceId - b.sourceId);
    const legacyEnd = legacyLeaks.filter((l) => l.chosenType === 1 || l.chosenType === 2);
    const topLegacy = legacyLeaks.slice(0, 5);
    if (legacyLeaks.length) {
      add('P2', 'WEIGHT_LEAK_LEGACY', 'reach',
        `底本遗留 ${legacyLeaks.length} 处 w999999 级优先分支可被最大 roll 越过（聚合；最大为 ${topLegacy[0].sourceId}→${topLegacy[0].chosenId} 约 ${(topLegacy[0].leakRatio * 100).toFixed(2)}%，其中 ${legacyEnd.length} 处最大 roll 落在 type=1/2 终止事件）`,
        { ids: topLegacy.map((l) => l.sourceId) });
    }
    const maxRollFails = maxRollBoundaryFailures(world);
    if (maxRollFails.length) {
      add('P1', 'MAXROLL_BOUNDARY_FAIL', 'reach',
        `INT_MAX 优先分支 + 低权重兜底的 jump 在最大 roll 下未落在优先分支 ${maxRollFails.length} 处：${maxRollFails.slice(0, 4).map((x) => `${x.sourceId}→${x.chosenId}(w${x.chosenWeight})`).join('；')}`,
        { ids: maxRollFails.flatMap((x) => [x.sourceId, x.chosenId]), files: overlayFiles });
    }
    stats.reach = {
      reachable: reach.size, total: world.events.size, unreachableTotal: world.events.size - reach.size,
      overlayAdds: overlayAddIds.size, unreachableOverlayAdds: unreachAdds.length,
      coveredLeaks: coveredLeaks.length, legacyLeaks: legacyLeaks.length, legacyEndLeaks: legacyEnd.length,
      topCoveredLeaks: coveredLeaks.slice(0, 5).map((l) => ({ from: l.sourceId, to: l.chosenId, toWeight: l.chosenWeight, ratioPct: Number((l.leakRatio * 100).toFixed(3)) })),
      topLegacyLeaks: topLegacy.map((l) => ({ from: l.sourceId, to: l.chosenId, ratioPct: Number((l.leakRatio * 100).toFixed(3)) })),
      maxRollBoundaryChecked: [...world.events.values()].filter((e) => {
        const ids = jumpIdsOf(e);
        if (ids.length < 2) return false;
        const cands = ids.map((id) => world.get(id)).filter((r) => r && r.weight >= 1);
        return cands.length >= 2 && cands.some((r) => r.weight >= INT_MAX);
      }).length,
      maxRollBoundaryFailed: maxRollFails.length,
    };

    // 关键路线（静态部分；模拟到达数稍后填入）
    const routeRows = analyzeRoutes(world, reach, null, 0);
    for (const r of routeRows) {
      if (r.missing.length) add('P1', 'ROUTE_MISSING', 'reach', `关键路线「${r.title}」缺少事件 ${r.missing.length} 个：${fmtIds(r.missing)}`, { ids: r.missing });
      if (r.unreachable.length) add('P1', 'ROUTE_UNREACHABLE', 'reach', `关键路线「${r.title}」静态不可达 ${r.unreachable.length} 个：${fmtIds(r.unreachable)}`, { ids: r.unreachable });
      for (const a of r.analytic) {
        if (a.chancePct === 0) add('P2', 'ROUTE_ZERO_PROBABILITY', 'reach', `关键路线事件 ${a.id}（${r.title}）在根池解析概率为 0（窗口 ${a.window}）`, { ids: [a.id] });
      }
    }

    // ===== 标记 =====
    const grants = new Map(); const requires = new Map(); const removes = new Map();
    const pushMap = (map, key, id) => { if (!map.has(key)) map.set(key, []); map.get(key).push(id); };
    for (const e of world.events.values()) {
      const id = Number(e.id);
      if (e.isTalentId >= 1) pushMap(grants, e.isTalentId, id);
      if (e.talentId >= 1) pushMap(requires, e.talentId, id);
      if (e.deltalent >= 1) pushMap(removes, e.deltalent, id);
    }
    const talentTable = new Set();
    try {
      const tPath = path.join(ROOT, String(manifest?.talents || ''));
      if (manifest?.talents && fs.existsSync(tPath)) {
        const tJson = JSON.parse(fs.readFileSync(tPath, 'utf8'));
        for (const t of Array.isArray(tJson) ? tJson : []) talentTable.add(Number(t.id));
      }
    } catch (e) { /* 天赋表缺失不阻塞审查 */ }
    const allMarkers = uniqSorted([...grants.keys(), ...requires.keys(), ...removes.keys()]);
    const reqNeverGranted = [...requires.keys()].filter((m) => !grants.has(m));
    const birthTalentGates = reqNeverGranted.filter((m) => talentTable.has(m));
    const unobtainableGates = reqNeverGranted.filter((m) => !talentTable.has(m));
    if (unobtainableGates.length) {
      const gateEvents = unobtainableGates.map((m) => `${m}→${requires.get(m).slice(0, 4).join('/')}`).join('，');
      add('P2', 'MARKER_GATE_UNOBTAINABLE', 'markers',
        `事件前置标记既无事件授予也不在天赋表，对应门控事件实际不可满足：${gateEvents}`,
        { ids: unobtainableGates });
    }
    const grantOnly = uniqSorted([...grants.keys()].filter((m) => !requires.has(m) && !removes.has(m)));
    const grantOnlyUnlisted = grantOnly.filter((m) => !RECORD_ONLY_MARKERS.has(m));
    if (grantOnlyUnlisted.length) add('P2', 'MARKER_GRANT_ONLY', 'markers', `只授予、无事件读取且未登记为记录型标记 ${grantOnlyUnlisted.length} 个`, { ids: grantOnlyUnlisted });
    const unreachableGrants = uniqSorted([...grants.keys()].filter((m) => grants.get(m).every((id) => !reach.has(id)) && !RECORD_ONLY_MARKERS.has(m)));
    if (unreachableGrants.length) {
      add('P2', 'MARKER_UNREACHABLE_GRANT', 'markers',
        `标记仅在不可达事件中授予且未登记为记录型：${unreachableGrants.map((m) => `${m}→${grants.get(m).slice(0, 4).join('/')}`).join('，')}`,
        { ids: unreachableGrants });
    }
    const removesUngranted = uniqSorted([...removes.keys()].filter((m) => !grants.has(m)));
    if (removesUngranted.length) add('P2', 'MARKER_REMOVE_UNGRANTED', 'markers', `deltalent 移除从未被事件授予的标记 ${removesUngranted.length} 个`, { ids: removesUngranted });
    const whitelistStale = uniqSorted([...RECORD_ONLY_MARKERS].filter((m) => !grantOnly.includes(m)));
    if (whitelistStale.length) add('P2', 'MARKER_WHITELIST_STALE', 'markers', `记录型标记白名单含已不是“只授予不读取”的条目 ${whitelistStale.length} 个`, { ids: whitelistStale });
    stats.markers = {
      total: allMarkers.length, grants: grants.size, requires: requires.size, removes: removes.size,
      recordOnlyAllowlist: RECORD_ONLY_MARKERS.size,
      recordOnlySeen: grantOnly.filter((m) => RECORD_ONLY_MARKERS.has(m)).length,
      birthTalentGates: birthTalentGates.length, birthTalentGateIds: birthTalentGates,
      unobtainableGates, grantOnlyUnlisted, unreachableGrants, removesUngranted, whitelistStale,
    };

    // ===== 文本与数值一致性 =====
    const retiredHits = []; const typoHits = []; const mwFlagged = [];
    let mwEvents = 0; let bracketsChecked = 0;
    const coveredMismatch = []; const legacyMismatch = []; const legacyMismatchEvents = new Set();
    const optionMismatch = []; const optionLegacy = []; const optionLegacyEvents = new Set();
    let optionsChecked = 0; let optionsIntentional = 0;
    for (const e of world.events.values()) {
      const id = Number(e.id);
      const text = `${e.content || ''} ${e.yes || ''} ${e.no || ''}`;
      for (const term of RETIRED_TERMS) if (text.includes(term)) retiredHits.push([term, id]);
      for (const token of HARD_TYPOS) if (text.includes(token)) typoHits.push([token, id, 'hard']);
      for (const token of ['的的', '了了']) {
        let idx = text.indexOf(token);
        while (idx >= 0) {
          const prev = idx > 0 ? text[idx - 1] : '';
          const legit = (token === '的的' && prev === '目') || (token === '了了' && text.slice(idx, idx + 4) === '了了分明');
          if (!legit) { typoHits.push([token, id, 'double']); break; }
          idx = text.indexOf(token, idx + token.length);
        }
      }
      if (text.includes('魔王')) {
        mwEvents += 1;
        for (const clause of text.split(/[。！？；\n]/)) {
          if (!clause.includes('魔王')) continue;
          const m = DEMON_ACTIVE_RE.exec(clause);
          if (!m) continue;
          if (DEMON_FRAME_RE.test(clause)) continue;
          mwFlagged.push([id, clause.trim().slice(0, 80)]);
          break;
        }
      }
      // 括号奖励文案 ↔ 数值字段（支持全角括号/全角正负号）
      const normalized = String(e.content || '').replace(/＋/g, '+').replace(/－/g, '-');
      for (const match of normalized.matchAll(BRACKET_RE)) {
        const parts = match[1].split(/[，,、\s]+/).filter(Boolean);
        if (!parts.length || !parts.every((p) => ATTR_TOKEN_RE.test(p))) continue;
        bracketsChecked += 1;
        const expected = {};
        for (const part of parts) {
          const m = ATTR_TOKEN_RE.exec(part);
          const key = ATTR_TEXT[m[1]];
          expected[key] = (expected[key] || 0) + Number(m[2]);
        }
        for (const [key, want] of Object.entries(expected)) {
          const got = e.deltaByKey(key);
          if (got !== want) {
            if (overlayCovered.has(id)) coveredMismatch.push({ id, text: match[0], key, want, got });
            else { legacyMismatch.push({ id, text: match[0], key, want, got }); legacyMismatchEvents.add(id); }
          }
        }
      }
      // 选项 label→target 语义启发式
      for (const kind of ['yes', 'no']) {
        const raw = String(e[kind] || '');
        if (!raw.trim()) continue;
        const tid = optionIdOf(raw);
        const target = world.get(tid);
        if (!target) continue;
        optionsChecked += 1;
        const label = optionLabelOf(raw);
        const problems = [];
        if (label.includes('换一个') && tid !== 1071002) problems.push(`「换一个」未指向 1071002（其他任务），实际 ${tid}`);
        if (NEG_OPTION_RE.test(label)) {
          if (target.type === 1 || target.type === 2) problems.push(`否定/撤退类选项指向结束事件 ${tid}`);
          const rewardful = target.isTalentId >= 1 || GROWTH_KEYS.some((k) => target.deltaByKey(k) > 0);
          if (rewardful && !EXPLAIN_OPTION_RE.test(String(target.content || '').slice(0, 80))) {
            problems.push(`否定类选项指向带奖励/标记的结果 ${tid}（标记 ${target.isTalentId || 0}）`);
          }
        }
        if (POS_OPTION_RE.test(label) && (target.type === 1 || target.type === 2)) problems.push(`肯定类选项指向结束事件 ${tid}`);
        if (!problems.length) continue;
        if (overlayCovered.has(id)) {
          if (INTENTIONAL_OPTION_CASES.has(id)) { optionsIntentional += 1; continue; }
          optionMismatch.push({ id, kind, label, targetId: tid, problems });
        } else {
          optionLegacy.push({ id, kind, label, targetId: tid, problems });
          optionLegacyEvents.add(id);
        }
      }
    }
    for (const term of RETIRED_TERMS) {
      const ids = uniqSorted(retiredHits.filter(([t]) => t === term).map(([, id]) => id));
      if (ids.length) add('P1', 'RETIRED_TERM', 'text', `出现旧设定/退役词「${term}」${ids.length} 条事件`, { ids });
    }
    if (mwFlagged.length) {
      const ids = uniqSorted(mwFlagged.map(([id]) => id));
      const sample = mwFlagged.slice(0, 3).map(([id, cl]) => `${id}: ${cl}`).join('；');
      add('P1', 'DEMON_KING_ACTIVE_SUBJECT', 'text', `「魔王」疑似主动施动句且无战报/谣言/封印/否定等框架，需人工复核 ${ids.length} 条：${sample}`, { ids });
    }
    for (const token of [...new Set(typoHits.map(([t]) => t))]) {
      const ids = uniqSorted(typoHits.filter(([t]) => t === token).map(([, id]) => id));
      add('P2', 'TYPO', 'text', `疑似错字/重复虚词「${token}」${ids.length} 条事件`, { ids });
    }
    if (coveredMismatch.length) {
      add('P1', 'BRACKET_MISMATCH', 'text',
        `overlay 覆盖事件的括号奖励文案与数值字段不一致 ${coveredMismatch.length} 处：${coveredMismatch.slice(0, 4).map((m) => `${m.id} ${m.text}→${m.key} 文案${m.want}/字段${m.got}`).join('；')}`,
        { ids: coveredMismatch.map((m) => m.id), files: overlayFiles });
    }
    if (legacyMismatch.length) {
      add('P2', 'BRACKET_MISMATCH_LEGACY', 'text',
        `底本遗留括号奖励文案与数值字段不一致 ${legacyMismatch.length} 处 / ${legacyMismatchEvents.size} 条事件（聚合；overlay 未覆盖，历史底本口径）`,
        { ids: [...legacyMismatchEvents].slice(0, 12) });
    }
    if (optionMismatch.length) {
      add('P1', 'OPTION_LABEL_MISMATCH', 'text',
        `overlay 覆盖事件的选项标签与目标语义不一致 ${optionMismatch.length} 处：${optionMismatch.slice(0, 4).map((m) => `${m.id}.${m.kind}「${m.label}」→${m.targetId}：${m.problems[0]}`).join('；')}`,
        { ids: optionMismatch.map((m) => m.id), files: overlayFiles });
    }
    if (optionLegacy.length) {
      add('P2', 'OPTION_LABEL_MISMATCH_LEGACY', 'text',
        `底本遗留选项标签与目标语义疑似不一致 ${optionLegacy.length} 处 / ${optionLegacyEvents.size} 条事件（聚合；需人工复核）`,
        { ids: [...optionLegacyEvents].slice(0, 12) });
    }
    stats.text = {
      retiredHits: retiredHits.length, mwEvents, mwFlagged: mwFlagged.length, typoHits: typoHits.length,
      choiceNodes, choiceTargets: choiceTargets.length, bracketsChecked,
      coveredMismatch: coveredMismatch.length, legacyMismatch: legacyMismatch.length, legacyMismatchEvents: legacyMismatchEvents.size,
    };
    stats.semantics = {
      options: {
        checked: optionsChecked, mismatches: optionMismatch.length, legacyMismatches: optionLegacy.length, legacyEvents: optionLegacyEvents.size,
        intentionalExempt: optionsIntentional, intentionalCases: [...INTENTIONAL_OPTION_CASES.keys()],
        samples: optionMismatch.slice(0, 6),
      },
      rewards: { bracketsChecked, coveredMismatch: coveredMismatch.length, legacyMismatch: legacyMismatch.length },
      patches: { fieldUnknown: patchFieldUnknown.length, idChange: patchIdChange.length, formatBad: patchFormatBad.length },
      pid: { addSelfRoot: addPidSelfRoot.length, addNotAncestor: addPidNotAncestor.length, ancestorExempt: [...ADD_PID_ANCESTOR_EXEMPT.keys()] },
    };

    // ===== 平衡统计（静态部分） =====
    const attrKeys = world.attrKeys || ATTR_KEYS;
    const attrStats = {}; const gateStats = {};
    for (const k of attrKeys) {
      attrStats[k] = { posCount: 0, posSum: 0, negCount: 0, negSum: 0, top: [] };
      gateStats[k] = { is: 0, less: 0 };
    }
    const outliers = [];
    for (const e of world.events.values()) {
      const id = Number(e.id);
      for (const k of attrKeys) {
        const d = e.deltaByKey(k);
        if (e.weight >= 1) {
          if (d > 0) { attrStats[k].posCount += 1; attrStats[k].posSum += d; }
          else if (d < 0) { attrStats[k].negCount += 1; attrStats[k].negSum += d; }
          if (Math.abs(d) > 10) attrStats[k].top.push([id, d]);
          // lick 的 ±100/200 是体力消耗/恢复设计；只检查非 lick 的 |Δ|>20。
          if (k !== 'lick' && Math.abs(d) > 20) outliers.push({ id, key: k, delta: d });
          if (e.isForByKey(k) > -100000) gateStats[k].is += 1;
          if (e.lessForByKey(k) < 100000) gateStats[k].less += 1;
        }
      }
    }
    for (const k of attrKeys) {
      attrStats[k].top.sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]) || a[0] - b[0]);
      attrStats[k].top = attrStats[k].top.slice(0, 5);
    }
    if (outliers.length) {
      add('P2', 'BALANCE_OUTLIER', 'balance',
        `非 lick 属性单事件 |Δ|>20 的离群值 ${outliers.length} 处：${outliers.slice(0, 6).map((o) => `${o.id} ${o.key}${o.delta > 0 ? '+' : ''}${o.delta}`).join('；')}`,
        { ids: outliers.map((o) => o.id) });
    }
    // 年龄覆盖：精确 years 0..330 vs branchyears 窗口
    const exactYears = new Set(); const windows = []; const ageOutOfRange = [];
    for (const e of world.events.values()) {
      if (e.weight < 1) continue;
      if (e.years > MAX_YEAR) ageOutOfRange.push(Number(e.id));
      if (e.years > 0 && e.years <= MAX_YEAR) exactYears.add(e.years);
      if (e.branchyears) {
        const m = /^(\d+)-(\d+)$/.exec(e.branchyears);
        if (m) windows.push([Number(m[1]), Number(m[2])]);
      }
    }
    if (ageOutOfRange.length) add('P1', 'AGE_OUT_OF_RANGE', 'balance', `weight>=1 事件的精确年龄超过 ${MAX_YEAR} 岁 ${ageOutOfRange.length} 条`, { ids: ageOutOfRange });
    const unionYears = [];
    const uncoveredYears = [];
    for (let y = 0; y <= MAX_YEAR; y++) {
      const covered = exactYears.has(y) || windows.some(([a, b]) => y >= a && y <= b);
      if (covered) unionYears.push(y); else uncoveredYears.push(y);
    }
    // 寿限门槛单调性（通用 70→110→180→250→329；主修 180→250→329）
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
    if (thresholdOrderIssues.length) add('P2', 'LIFESPAN_THRESHOLD_ORDER', 'balance', `寿限门槛未随年龄严格递增：${thresholdOrderIssues.join('；')}`, { ids: [9022001, 9022011, 9022021, 9022031, 9022041, 9022085, 9022088] });
    // 战斗模板胜/负门槛一致性
    const combatIssues = combatGateIssues(world);
    if (combatIssues.issues.length) {
      add('P1', 'COMBAT_GATE_MISMATCH', 'balance',
        `战斗动作的胜/负结果属性键或阈值不一致 ${combatIssues.issues.length} 处：${combatIssues.issues.slice(0, 4).map((x) => `${x.actionId} ${x.reason}`).join('；')}`,
        { ids: combatIssues.issues.flatMap((x) => x.ids || [x.actionId]) });
    }
    const staticClaims = buildStaticClaims(world);
    stats.balance = {
      attributes: attrStats,
      gates: gateStats,
      outliers: outliers.length,
      age: {
        exactYearDistinct: exactYears.size, windowEvents: windows.length,
        unionCovered: unionYears.length, totalYears: MAX_YEAR + 1,
        uncovered: compressRanges(uncoveredYears), uncoveredCount: uncoveredYears.length,
      },
      lifespanThresholds: { generic: genericThresholds.map(([id, age]) => ({ id, age, phy: world.get(id)?.isForByKey('phy') ?? null })), discipline: discThresholds.map(([id, age]) => ({ id, age, phy: world.get(id)?.isForByKey('phy') ?? null })) },
      combatGateConsistency: { actionsChecked: combatIssues.actionsChecked, issues: combatIssues.issues.length },
      claims: { staticChecked: staticClaims.length, measuredChecked: 0, staticMismatches: staticClaims.filter((c) => !c.ok), measuredMismatches: [], mismatches: staticClaims.filter((c) => !c.ok).length },
    };

    // ===== 模拟 =====
    simulation = simulate(world, Session, { seeds: opts.seeds, mode: 'natural', variant: 'natural', overlayAddIds, collect: true });
    const simExtras = summarizeExtras(simulation);
    const visitedLives = simulation._visitedLives;
    // 无主修 500 种子（仅在 --seeds>=500 时重跑，用于核对 POWER 声明与通用寿限门）
    let noSchool = null;
    if (opts.seeds >= 500) {
      noSchool = simulate(world, Session, { seeds: 500, mode: 'noschool', variant: 'natural', overlayAddIds, collect: true });
    }
    const routeRowsSim = analyzeRoutes(world, reach, visitedLives, opts.seeds, noSchool ? noSchool._visitedLives : null);
    stats.probability = { routes: routeRowsSim };
    stats.reach.routes = routeRowsSim.map((r) => ({ id: r.id, title: r.title, reachable: `${r.reachable}/${r.total}`, simLivesVisited: r.simLivesVisited, simCoverage: r.simCoverage }));
    if (opts.seeds >= 500) {
      for (const r of routeRowsSim) {
        if (r.reachable === r.total && r.simLivesVisited === 0) add('P2', 'RARE_ROUTE_UNSAMPLED', 'reach', `关键路线「${r.title}」静态可达但 ${opts.seeds} 个自然种子 0 次到达`, { ids: r.ids });
      }
    }
    if (simulation.pseudoEvents > 0) {
      add('P1', 'SIM_PSEUDO_EVENT', 'simulation', `模拟出现「事件目标不可用」伪事件 ${simulation.pseudoEvents} 次（样例：${simulation.samples.pseudo.map((x) => `seed ${x.seed}@${x.id}`).join('，')}）`, { ids: simulation.samples.pseudo.map((x) => x.id) });
    }
    if (simulation.deadLoops > 0) {
      add('P1', 'SIM_DEAD_LOOP', 'simulation', `模拟出现死循环 ${simulation.deadLoops} 次（步数上限 ${MAX_SIM_STEPS}；样例：${simulation.samples.loops.map((x) => `seed ${x.seed}@${x.lastId}`).join('，')}）`, { ids: simulation.samples.loops.map((x) => x.lastId) });
    }
    if (simulation.over330 > 0) {
      add('P1', 'SIM_YEAR_OVER_330', 'simulation', `模拟出现年份超过 ${MAX_YEAR} 岁 ${simulation.over330} 次（样例：${simulation.samples.over330.map((x) => `seed ${x.seed}@${x.year}`).join('，')}）`);
    }
    if (simulation.residue > 0) {
      add('P1', 'SIM_MARKER_RESIDUE', 'simulation', `模拟在 300 岁以上正常终局残留临时/互斥标记 ${simulation.residue} 次（样例：${simulation.samples.residue.map((x) => `seed ${x.seed}:[${x.markers.join('+')}]`).join('，')}）`, { ids: simulation.samples.residue.flatMap((x) => x.markers.filter((m) => typeof m === 'number')) });
    }

    // 边界模拟：max-roll / min-roll / 备选选择策略（较小种子数，检查已消耗双抽与伪事件）
    const boundarySeeds = Math.min(opts.seeds, 40);
    const boundaryRows = [];
    for (const variant of ['maxroll', 'minroll', 'alt']) {
      const b = simulate(world, Session, { seeds: boundarySeeds, mode: 'natural', variant, overlayAddIds, collect: false });
      boundaryRows.push({ variant, seeds: boundarySeeds, pseudoEvents: b.pseudoEvents, deadLoops: b.deadLoops, over330: b.over330, residue: b.residue, finished: b.finished, samples: b.samples });
      // 常量 min-roll 会落进部分底本事件的循环/超年（非 overlay 缺陷），只把伪事件与残留计为边界失败；
      // max-roll / alt 变体则把死循环/超年/残留一并计入。
      const failCount = variant === 'minroll'
        ? b.pseudoEvents + b.residue
        : b.pseudoEvents + b.deadLoops + b.over330 + b.residue;
      if (failCount > 0) {
        add('P1', 'SIM_BOUNDARY_FAIL', 'simulation',
          `边界模拟 ${variant}（${boundarySeeds} 种子）异常：伪事件 ${b.pseudoEvents}、死循环 ${b.deadLoops}、超年 ${b.over330}、残留 ${b.residue}（样例：${[...b.samples.pseudo, ...b.samples.loops].slice(0, 3).map((x) => `seed ${x.seed}@${x.id || x.lastId}`).join('，')}）`,
          { ids: [...b.samples.pseudo, ...b.samples.loops].map((x) => x.id || x.lastId) });
      }
    }
    boundary = { variants: boundaryRows };
    // ismain=1 被多个 jump 父级指向的统计（仅作线索；实际双抽由边界模拟捕获）
    const multiParentOneShot = [];
    const jumpParents = new Map();
    for (const e of world.events.values()) {
      for (const tid of jumpIdsOf(e)) {
        if (!jumpParents.has(tid)) jumpParents.set(tid, []);
        jumpParents.get(tid).push(Number(e.id));
      }
    }
    for (const [tid, parents] of jumpParents) {
      const t = world.get(tid);
      if (t && t.ismain === 1 && new Set(parents).size > 1) multiParentOneShot.push({ id: tid, parents: uniqSorted(parents) });
    }
    stats.simulation = { policy: 'unified', multiParentOneShot: multiParentOneShot.length, boundary: boundaryRows.map((b) => ({ variant: b.variant, pseudoEvents: b.pseudoEvents, deadLoops: b.deadLoops })) };

    // 无主修 500 种子结果（--seeds>=500 时已在前面重跑）
    if (noSchool && (noSchool.pseudoEvents > 0 || noSchool.deadLoops > 0 || noSchool.over330 > 0 || noSchool.residue > 0)) {
      add('P1', 'SIM_NOSCHOOL_FAIL', 'simulation', `无主修 500 种子模拟异常：伪事件 ${noSchool.pseudoEvents}、死循环 ${noSchool.deadLoops}、超年 ${noSchool.over330}、残留 ${noSchool.residue}`);
    }
    // 寿限 / 战斗 / 成长统计
    const lifespan = simExtras.lifespan;
    const balanceExtras = {
      lifespan,
      combat: simExtras.combat,
      growthByBand: simExtras.growth,
      topGrowthEvents: simExtras.topGrowthEvents,
      attrAtAge: simExtras.attrAtAge,
      d9902: simExtras.d9902, visited1100107: simExtras.visited1100107,
      r180: simExtras.r180, r180With202: simExtras.r180With202,
      hub1000928: simExtras.hub1000928, hub1000928Ok: simExtras.hub1000928Ok,
      groups1210181: simExtras.groups1210181,
      noSchool: noSchool ? { seeds: noSchool.seeds, finished: noSchool.finished, reached330: noSchool.reached330, earlyEnded: noSchool.earlyEnded } : null,
    };
    // 寿限比例异常（仅 --seeds>=200 且有足够样本时）：某关 0% 通过或 100% 通过
    if (opts.seeds >= 200) {
      const odd = [];
      for (const g of LIFESPAN_GATES) {
        const row = lifespan[g.id];
        if (row.visited < 20) continue;
        const rate = row.pass / row.visited;
        if (rate === 0 || rate === 1) odd.push(`${g.id} 通过率 ${(rate * 100).toFixed(0)}%（${row.pass}/${row.visited}）`);
      }
      if (odd.length) add('P2', 'LIFESPAN_RATE_OUTLIER', 'balance', `寿限门通过率极端（0% 或 100%，门槛可能失效或不可达）：${odd.join('；')}`);
      // 战斗门槛 vs 实测触发年龄属性最大值
      const unreachableCombat = [];
      for (const scene of COMBAT_SCENES) {
        const c = simExtras.combat[scene.id];
        if (!c.entered) continue;
        for (const [label, actionId] of [['强攻', scene.atk], ['稳守', scene.def]]) {
          const action = world.get(actionId);
          if (!action) continue;
          for (const tid of jumpIdsOf(action)) {
            const t = world.get(tid);
            if (!t) continue;
            for (const k of ATTR_KEYS) {
              const isv = t.isForByKey(k);
              if (isv > GATE_MIN && t.talentId >= 1) {
                const maxObs = c.attrs[k]?.max ?? null;
                if (maxObs !== null && isv > maxObs) unreachableCombat.push(`${c.name}${label} ${k}≥${isv} 高于实测最大 ${maxObs}`);
              }
            }
          }
        }
      }
      if (unreachableCombat.length) add('P2', 'COMBAT_THRESHOLD_UNREACHABLE', 'balance', `战斗门槛高于实测触发年龄属性最大值：${unreachableCombat.slice(0, 6).join('；')}`);
    }
    // POWER-SYSTEM 声明核对
    const measuredClaims = opts.seeds >= 500 ? buildMeasuredClaims(world, simulation, noSchool) : [];
    const staticMismatches = staticClaims.filter((c) => !c.ok);
    const measuredMismatches = measuredClaims.filter((c) => !c.ok);
    const allMismatches = [...staticMismatches, ...measuredMismatches];
    if (allMismatches.length) {
      const sample = allMismatches.slice(0, 5).map((c) => `${c.claim}（声明 ${c.claimed ?? 'n/a'} / 实际 ${c.actual}）`).join('；');
      add('P2', 'POWER_CLAIM_MISMATCH', 'balance', `POWER-SYSTEM.md 数值声明与数据/模拟不一致 ${allMismatches.length} 处：${sample}`, { files: ['docs/magic-regions/POWER-SYSTEM.md'] });
    }
    stats.balance.lifespan = lifespan;
    stats.balance.combat = simExtras.combat;
    stats.balance.growthByBand = simExtras.growth;
    stats.balance.topGrowthEvents = simExtras.topGrowthEvents;
    stats.balance.attrAtAge = simExtras.attrAtAge;
    stats.balance.progression = {
      d9902: simExtras.d9902, visited1100107: simExtras.visited1100107,
      r180: simExtras.r180, r180With202: simExtras.r180With202,
      hub1000928: simExtras.hub1000928, hub1000928Ok: simExtras.hub1000928Ok,
      groups1210181: simExtras.groups1210181,
      noSchool: balanceExtras.noSchool,
    };
    stats.balance.claims = {
      staticChecked: staticClaims.length, measuredChecked: measuredClaims.length,
      staticMismatches: staticMismatches.length, measuredMismatches: measuredMismatches.length,
      mismatches: allMismatches.length,
      staticDetails: staticMismatches,
      measuredDetails: measuredMismatches,
      measuredClaims: measuredClaims.map((c) => ({ claim: c.claim, claimed: c.claimed, actual: c.actual, ok: c.ok })),
      measuredTolerance: 'count: |Δ|<=max(3, 15% claimed); rate: |Δ|<=3pp',
      measuredSkippedReason: opts.seeds >= 500 ? null : `需要 --full 或 --seeds>=500（当前 ${opts.seeds}）`,
    };
    // 清理内部字段，保持 JSON 输出稳定
    delete simulation._visitedLives; delete simulation._visitsTotal; delete simulation._extras;
    if (noSchool) { delete noSchool._visitedLives; delete noSchool._visitsTotal; delete noSchool._extras; }
    stats.balance.progression.noSchool = noSchool ? { seeds: noSchool.seeds, finished: noSchool.finished, reached330: noSchool.reached330, earlyEnded: noSchool.earlyEnded, earlyTeen: noSchool.earlyTeen, pseudoEvents: noSchool.pseudoEvents } : null;
  } catch (e) {
    add('P0', 'LOAD_ERROR', 'integrity', `加载/审查魔幻世界失败: ${e.message}`);
  }

  // ===== 文档漂移（即使世界加载失败也尽量查文档 ID/链接） =====
  try {
    const regionDir = path.join(ROOT, 'docs', 'magic-regions');
    const docFiles = fs.existsSync(regionDir) ? fs.readdirSync(regionDir).filter((f) => f.endsWith('.md')).sort() : [];
    let cited = 0; const missingDocs = []; let linksChecked = 0; const brokenLinks = [];
    const checkLinks = (file, text) => {
      for (const m of text.matchAll(/\]\(([^)#]+?)(?:#[^)]*)?\)/g)) {
        const target = m[1].trim();
        if (/^(https?:|mailto:|#)/.test(target)) continue;
        linksChecked += 1;
        if (!fs.existsSync(path.resolve(path.dirname(file), target))) brokenLinks.push({ file: rel(file), target });
      }
    };
    for (const f of docFiles) {
      const file = path.join(regionDir, f);
      const text = fs.readFileSync(file, 'utf8');
      checkLinks(file, text);
      for (const m of text.matchAll(/`(\d{7})`/g)) {
        const before = m.index > 0 ? text[m.index - 1] : '';
        const after = text[m.index + m[0].length] || '';
        if (/[–—~～至-]/.test(before) || /[–—~～至-]/.test(after)) continue; // 区间端点，如 `9022000`–`9022099`
        cited += 1;
        if (world && !world.get(Number(m[1]))) missingDocs.push({ file: f, id: Number(m[1]) });
      }
    }
    const byFile = new Map();
    for (const { file, id } of missingDocs) { if (!byFile.has(file)) byFile.set(file, []); byFile.get(file).push(id); }
    for (const [file, ids] of byFile) {
      add('P2', 'DOC_MISSING_ID', 'docs', `${file} 引用的 7 位事件 ID 不存在于合并世界 ${ids.length} 个`, { ids, files: [`docs/magic-regions/${file}`] });
    }
    const byLink = new Map();
    for (const { file, target } of brokenLinks) { if (!byLink.has(file)) byLink.set(file, []); byLink.get(file).push(target); }
    for (const [file, targets] of byLink) {
      add('P2', 'DOC_BROKEN_LINK', 'docs', `${file} 存在失效相对链接 ${targets.length} 个：${targets.slice(0, 5).join('，')}`, { files: [file] });
    }
    // HANDOVER HEAD 声明与实际 git 状态
    let headClaim = '';
    const handoverPath = path.join(ROOT, 'docs', 'HANDOVER.md');
    if (git.head && fs.existsSync(handoverPath)) {
      const handover = fs.readFileSync(handoverPath, 'utf8');
      const m = /HEAD\s*==\s*origin\/main\s*==\s*`?([0-9a-f]{7,40})`?/.exec(handover);
      if (m) {
        headClaim = m[1];
        const headOk = git.head.startsWith(headClaim) || headClaim.startsWith(git.head.slice(0, headClaim.length));
        const originOk = !git.originMain || git.originMain.startsWith(headClaim) || headClaim.startsWith(git.originMain.slice(0, headClaim.length));
        if (!headOk || !originOk) {
          add('P2', 'DOC_HEAD_STALE', 'docs',
            `docs/HANDOVER.md 声明 HEAD == origin/main == ${headClaim}，实际 HEAD=${shortSha(git.head)}、origin/main=${shortSha(git.originMain) || '未知'}`,
            { files: ['docs/HANDOVER.md'] });
        }
      }
    }
    stats.docs = {
      files: docFiles.length, citedIds: cited, missingIds: missingDocs.length,
      linksChecked, brokenLinks: brokenLinks.length,
      headClaim, head: git.head, originMain: git.originMain,
    };
  } catch (e) {
    add('P2', 'DOC_SCAN_ERROR', 'docs', `文档扫描失败: ${e.message}`);
  }

  // ===== 汇总 =====
  const sevRank = { P0: 0, P1: 1, P2: 2 };
  const sectionRank = new Map(SECTIONS.map((s, i) => [s.id, i]));
  findings.sort((a, b) => sevRank[a.severity] - sevRank[b.severity] || sectionRank.get(a.section) - sectionRank.get(b.section) || a.code.localeCompare(b.code));
  const counts = { P0: 0, P1: 0, P2: 0 };
  for (const f of findings) counts[f.severity] += 1;
  const exitCode = counts.P0 > 0 || (opts.strict && counts.P1 > 0) ? 1 : 0;
  const sectionSummary = {};
  for (const s of SECTIONS) {
    const fs_ = findings.filter((f) => f.section === s.id);
    sectionSummary[s.id] = { title: s.title, P0: fs_.filter((f) => f.severity === 'P0').length, P1: fs_.filter((f) => f.severity === 'P1').length, P2: fs_.filter((f) => f.severity === 'P2').length, total: fs_.length };
  }
  const result = {
    schema: REPORT_SCHEMA,
    schemaVersion: REPORT_SCHEMA_VERSION,
    tool: 'audit_magic_world',
    version: TOOL_VERSION,
    mode: opts.full ? 'full' : 'fast',
    world: 'magic',
    head: git.head || null,
    originMain: git.originMain || null,
    options: { seeds: opts.seeds, strict: opts.strict, json: opts.format === 'json', format: opts.format, out: opts.out, full: opts.full },
    summary: {
      P0: counts.P0, P1: counts.P1, P2: counts.P2, total: findings.length,
      exitCode, ok: exitCode === 0, clean: counts.P0 === 0 && counts.P1 === 0,
      sections: sectionSummary,
    },
    findings,
    sections: SECTIONS.map((s) => ({ ...s, findings: findings.filter((f) => f.section === s.id) })),
    stats,
    simulation,
    boundary,
  };
  return result;
}

// ---- 报告渲染 ----
function sectionStatLine(id, result) {
  const s = result.stats || {}; const sim = result.simulation;
  switch (id) {
    case 'integrity': {
      const d = s.data || {};
      if (!d.mergedEvents) return '';
      return `事件 ${d.mergedEvents}（底本 ${d.baseEvents} + 新增 ${d.overlayAdds}，patch ${d.overlayPatches}）｜根 ${d.roots}（根池 ${d.rootPool}）｜重复 ID ${d.duplicateIds}｜缺失目标 ${d.missingTargets}｜空正文有效 ${d.emptyContentActive}（忽略 w0/死池 ${d.emptyContentIgnored}）｜死池 ${d.deadPools?.length || 0}｜孤儿 pid ${d.orphanPid}｜patch 未知字段 ${d.patchFieldUnknown || 0}`;
    }
    case 'reach': {
      const r = s.reach || {};
      if (!r.total) return '';
      return `静态可达 ${r.reachable}/${r.total}（未达 ${r.unreachableTotal}，多为底本遗留/停用）｜overlay add 不可达 ${r.unreachableOverlayAdds}/${r.overlayAdds}｜权重最大 roll 漏出：overlay ${r.coveredLeaks} 处、底本遗留 ${r.legacyLeaks} 处（聚合）｜INT_MAX 最大 roll 边界 ${r.maxRollBoundaryChecked - r.maxRollBoundaryFailed}/${r.maxRollBoundaryChecked} 通过`;
    }
    case 'markers': {
      const m = s.markers || {};
      if (!m.total) return '';
      return `标记 ${m.total}｜只授予 ${m.recordOnlySeen}（均在记录型白名单）｜出生天赋门槛 ${m.birthTalentGates}｜无来源门槛 ${m.unobtainableGates?.length || 0}${m.unobtainableGates?.length ? '（' + m.unobtainableGates.join('/') + '）' : ''}｜移除未授予 ${m.removesUngranted?.length || 0}`;
    }
    case 'simulation': {
      if (!sim) return '';
      const reasons = Object.entries(sim.reasons || {}).map(([k, v]) => `${k || '未结束'}:${v}`).join('，');
      const b = (result.boundary?.variants || []).map((x) => `${x.variant}:伪${x.pseudoEvents}/循环${x.deadLoops}`).join(' ');
      return `统一口径种子 ${sim.seeds}｜完成 ${sim.finished}（330 岁 ${sim.reached330}，提前结束 ${sim.earlyEnded}，其中 15–16 岁 ${sim.earlyTeen}）｜伪事件 ${sim.pseudoEvents}｜死循环 ${sim.deadLoops}｜超年 ${sim.over330}｜残留 ${sim.residue}｜平均步数 ${sim.avgSteps}｜结束原因 ${reasons || '-'}｜自然触及 overlay add ${sim.overlayAddsVisited}/${sim.overlayAddsTotal}｜边界模拟 ${b || '-'}｜通过 ${sim.pass ? '✓' : '✗'}`;
    }
    case 'text': {
      const t = s.text || {}; const sem = s.semantics || {};
      if (!t.choiceNodes) return '';
      return `退役词命中 ${t.retiredHits}｜魔王主动句 ${t.mwFlagged}（含魔王事件 ${t.mwEvents}）｜错字/重复虚词 ${t.typoHits}｜选择节点 ${t.choiceNodes}（目标 ${t.choiceTargets}，缺失已计 P0；语义核对 ${sem.options?.checked || 0} 项，overlay 不符 ${sem.options?.mismatches || 0}、底本 ${sem.options?.legacyMismatches || 0}）｜括号奖励不符：overlay ${t.coveredMismatch} 处、底本遗留 ${t.legacyMismatch} 处/${t.legacyMismatchEvents} 事件（聚合）`;
    }
    case 'balance': {
      const b = s.balance || {};
      if (!b.attributes) return '';
      const a = b.age || {};
      const c = b.claims || {};
      return `非 lick 属性 |Δ|>20 离群 ${b.outliers}｜年龄覆盖 ${a.unionCovered}/${a.totalYears} 岁（精确 years 命中 ${a.exactYearDistinct} 个年龄，branchyears 窗口 ${a.windowEvents} 条；未覆盖 ${a.uncoveredCount ? a.uncovered : '无'}）｜战斗模板动作 ${b.combatGateConsistency?.actionsChecked ?? '-'}（不一致 ${b.combatGateConsistency?.issues ?? 0}）｜POWER 声明核对：静态 ${c.staticChecked || 0}（失配 ${c.staticMismatches || 0}）、实测 ${c.measuredChecked || 0}（失配 ${c.measuredMismatches || 0}）`;
    }
    case 'docs': {
      const d = s.docs || {};
      if (!d.files) return '';
      return `文档 ${d.files} 份｜引用 7 位 ID ${d.citedIds} 次（缺失 ${d.missingIds}）｜相对链接 ${d.linksChecked}（断链 ${d.brokenLinks}）｜HANDOVER HEAD 声明 ${d.headClaim || '无'}（实际 HEAD ${shortSha(d.head) || '未知'} / origin/main ${shortSha(d.originMain) || '未知'}）`;
    }
    default: return '';
  }
}

function renderText(result) {
  const lines = [];
  lines.push(`魔幻世界辅助审查 v${result.version}（audit_magic_world，mode=${result.mode || 'fast'}）`);
  lines.push(`HEAD: ${shortSha(result.head) || '未知'}｜origin/main: ${shortSha(result.originMain) || '未知'}｜seeds=${result.options.seeds}｜strict=${result.options.strict}`);
  lines.push('');
  for (const s of result.sections) {
    if (s.id === 'conclusion') continue;
    lines.push(`== ${s.title} (${s.id}) ==`);
    if (!s.findings.length) lines.push('  ✓ 无发现');
    else {
      for (const f of s.findings) {
        const ids = f.ids && f.ids.length ? ` [ids: ${fmtIds(f.ids)}]` : '';
        const files = f.files && f.files.length ? ` [files: ${f.files.join(', ')}]` : '';
        lines.push(`  [${f.severity}] ${f.code}: ${f.message}${ids}${files}`);
      }
    }
    const stat = sectionStatLine(s.id, result);
    if (stat) lines.push('  · ' + stat);
    lines.push('');
  }
  const sum = result.summary;
  lines.push('== 结论 (conclusion) ==');
  lines.push(`  P0=${sum.P0} P1=${sum.P1} P2=${sum.P2}（共 ${sum.total} 条）→ ${sum.exitCode === 0 ? 'PASS' : 'FAIL'}，退出码 ${sum.exitCode}${result.options.strict ? '（--strict：P0/P1 均阻断）' : '（默认仅 P0 阻断）'}`);
  lines.push('  说明：本工具为自动化辅助审查，不能替代人工/子线程的设定与叙事复核。');
  return lines.join('\n');
}

function renderMarkdown(result) {
  const lines = [];
  lines.push(`# 魔幻世界辅助审查报告（audit_magic_world v${result.version}）`);
  lines.push('');
  lines.push(`- HEAD：\`${shortSha(result.head) || '未知'}\`｜origin/main：\`${shortSha(result.originMain) || '未知'}\``);
  lines.push(`- 选项：mode=\`${result.mode || 'fast'}\`，seeds=\`${result.options.seeds}\`，strict=\`${result.options.strict}\``);
  const sum = result.summary;
  lines.push(`- 结论：**P0=${sum.P0} / P1=${sum.P1} / P2=${sum.P2}**（共 ${sum.total} 条）→ ${sum.exitCode === 0 ? 'PASS' : 'FAIL'}（退出码 ${sum.exitCode}）`);
  lines.push('');
  for (const s of result.sections) {
    lines.push(`## ${s.title}`);
    lines.push('');
    if (s.id === 'conclusion') {
      lines.push(`- 退出码 ${sum.exitCode}；规则：默认仅 P0 阻断，\`--strict\` 下 P0/P1 均阻断。`);
      lines.push('- 本工具为自动化辅助审查，不能替代人工/子线程的设定与叙事复核。');
      lines.push('');
      continue;
    }
    if (!s.findings.length) lines.push('- ✓ 无发现');
    else {
      lines.push('| 级别 | 代码 | 说明 | IDs | 文件 |');
      lines.push('| --- | --- | --- | --- | --- |');
      for (const f of s.findings) {
        const esc = (v) => String(v || '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
        lines.push(`| ${f.severity} | ${f.code} | ${esc(f.message)} | ${esc(fmtIds(f.ids, 20))} | ${esc((f.files || []).join(', '))} |`);
      }
    }
    const stat = sectionStatLine(s.id, result);
    if (stat) lines.push('', `- 统计：${stat}`);
    lines.push('');
  }
  // 关键路线概率 / 寿限与战斗实测 / 声明核对明细
  const routes = result.stats?.probability?.routes || [];
  if (routes.length) {
    lines.push('## 关键路线概率（模拟到达 / 解析近似）');
    lines.push('');
    lines.push('| 路线 | 静态可达 | 模拟到达（人生/事件） | 根池解析概率近似 |');
    lines.push('| --- | --- | --- | --- |');
    for (const r of routes) {
      const an = r.analytic.length ? r.analytic.map((a) => `${a.id}:${a.chancePct}%`).join('，') : '—';
      lines.push(`| ${r.title} | ${r.reachable}/${r.total} | ${r.simCoverage || '—'}（${r.simVisits} 次） | ${an} |`);
    }
    lines.push('');
  }
  const b = result.stats?.balance;
  if (b && b.lifespan) {
    lines.push('## 寿限门实测（统一口径模拟）');
    lines.push('');
    lines.push('| 门 | 到达 | 达标 | 付代价 | 交棒 | 其他 | 达标率 |');
    lines.push('| --- | ---: | ---: | ---: | ---: | ---: | ---: |');
    for (const g of LIFESPAN_GATES) {
      const row = b.lifespan[g.id];
      lines.push(`| ${g.id} | ${row.visited} | ${row.pass} | ${row.pay} | ${row.retire} | ${row.other} | ${row.visited ? ((row.pass / row.visited) * 100).toFixed(1) + '%' : '—'} |`);
    }
    lines.push('');
    lines.push('## 战斗入口实测（触发年龄属性分布与门槛通过率）');
    lines.push('');
    lines.push('| 场景 | 触发 | 强攻通过 | 稳守通过 | 能赢姿态胜率 | phy 分布 |');
    lines.push('| --- | ---: | ---: | ---: | ---: | --- |');
    for (const scene of COMBAT_SCENES) {
      const c = b.combat[scene.id];
      const phy = c.attrs.phy ? `${c.attrs.phy.min}–${c.attrs.phy.max}（中位 ${c.attrs.phy.median}）` : '—';
      lines.push(`| ${c.name} | ${c.entered} | ${c.atkPct === null ? '—' : c.atkPct + '%'} | ${c.defPct === null ? '—' : c.defPct + '%'} | ${c.winPct === null ? '—' : c.winPct + '%'} | ${phy} |`);
    }
    lines.push('');
  }
  if (b && b.claims) {
    lines.push('## POWER-SYSTEM 声明核对');
    lines.push('');
    lines.push(`- 静态声明 ${b.claims.staticChecked} 项，失配 ${b.claims.staticMismatches} 项；实测声明 ${b.claims.measuredChecked} 项，失配 ${b.claims.measuredMismatches} 项${b.claims.measuredSkippedReason ? `（${b.claims.measuredSkippedReason}）` : ''}。`);
    if (b.claims.mismatches) {
      for (const c of [...b.claims.staticDetails, ...b.claims.measuredDetails].slice(0, 20)) {
        lines.push(`- 失配：${c.claim}（声明 ${c.claimed ?? 'n/a'} / 实际 ${c.actual}）`);
      }
    }
    lines.push('');
  }
  return lines.join('\n');
}

// ---- 入口 ----
function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (e) {
    process.stderr.write(e.message + '\n\n' + usage() + '\n');
    process.exitCode = 2;
    return;
  }
  if (opts.help) {
    process.stdout.write(usage() + '\n');
    process.exitCode = 0;
    return;
  }
  let result;
  try {
    result = audit(opts);
  } catch (e) {
    process.stderr.write(`审查内部异常: ${e && e.stack ? e.stack : e}\n`);
    process.exitCode = 3;
    return;
  }
  if (opts.out) {
    try {
      fs.mkdirSync(opts.out, { recursive: true });
      fs.writeFileSync(path.join(opts.out, 'report.json'), JSON.stringify(result, null, 2) + '\n', 'utf8');
      fs.writeFileSync(path.join(opts.out, 'report.md'), renderMarkdown(result) + '\n', 'utf8');
      process.stderr.write(`已写入 ${path.join(opts.out, 'report.json')} 与 ${path.join(opts.out, 'report.md')}\n`);
    } catch (e) {
      process.stderr.write(`写入 --out 失败: ${e.message}\n`);
      process.exitCode = 2;
      return;
    }
  }
  if (opts.format === 'json') process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  else if (opts.format === 'markdown') process.stdout.write(renderMarkdown(result) + '\n');
  else process.stdout.write(renderText(result) + '\n');
  process.exitCode = result.summary.exitCode;
}

// 作为脚本直接运行时才执行审查；被 tools/test_audit_sim_rs.mjs 等导入时只暴露策略/模拟函数。
const IS_MAIN = (() => {
  try {
    return !!process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
  } catch (e) {
    return false;
  }
})();
if (IS_MAIN) main();

export {
  TOOL_VERSION, ROOT_ID, MAX_SIM_STEPS, MAX_YEAR, ATTR_KEYS, TEMP_MARKERS, LIFESPAN_GATES, COMBAT_SCENES, AGE_BANDS, AGE_SNAPSHOTS,
  simAllocation, simOverrides, simActionWinsFor, simChoice, simulate, summarizeExtras, loadMagicWorld, audit, parseArgs, usage,
};
