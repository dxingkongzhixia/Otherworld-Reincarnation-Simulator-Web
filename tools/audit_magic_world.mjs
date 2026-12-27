#!/usr/bin/env node
/**
 * tools/audit_magic_world.mjs
 *
 * 魔幻世界（《钟停之后》）自动化辅助审查 v1。
 * 定位：辅助作用，不替代人工 / 子线程审计；把可机械验证的数据完整性、可达性、标记、
 * 模拟、文本/数值一致性、平衡统计与文档漂移汇总为 P0/P1/P2 报告。
 *
 * 用法（仓库根目录或任意 cwd 均可，仓库根由 import.meta.url 解析）：
 *   node tools/audit_magic_world.mjs                 # 文本报告；有 P0 退出码 1
 *   node tools/audit_magic_world.mjs --strict        # 有 P0 或 P1 退出码 1
 *   node tools/audit_magic_world.mjs --json          # 机器可读 JSON（stdout 仅 JSON）
 *   node tools/audit_magic_world.mjs --out <dir>     # 额外写 <dir>/report.json + report.md（默认不写仓库）
 *   node tools/audit_magic_world.mjs --seeds 60      # 自然模拟种子数（默认 60）
 *   node tools/audit_magic_world.mjs --help
 *
 * 已知白名单 / 启发式边界（均为减少误报，不是掩盖问题）：
 *  - 记录型标记：docs/magic-regions/POWER-SYSTEM.md §五.2 登记的只授予不读取标记
 *    （207/212/215/218/225/236/241/249、9110–9115、9950–9952、9961–9965）不计为断链。
 *  - 出生天赋门槛：talent_id 指向 data/64ac595f__blob0__0.json 的 1–25 号天赋视为出生可选天赋。
 *  - 权重漏出：只按 pickWeighted 最大 roll 判定；底本遗留的 w999999 列表聚合为一条 P2，
 *    不逐条刷屏；overlay 新增/修改事件逐条列出。
 *  - 括号奖励/错字：overlay 覆盖事件逐条列；底本遗留仅聚合计数与样例（测试只锁定 overlay）。
 *  - 体力(lick) 的 ±100/±200 属于既有体力消耗/恢复设计，不作为数值离群值；只检查非 lick 的 |Δ|>20。
 *  - 退役词不含裸「魔王军」：现行 overlay 在否定/谣言/引号框架下合法使用该词；只查「魔王大军」等。
 *  - 「魔王」主动施动句按分句 + 框架词（战报/谣言/告示/封印/否定/旗号/母世界等）过滤，命中需人工复核。
 *  - 模拟沿用 tools/test_magic_bellfall.mjs 的自然策略与少量选项覆写（职业邀请、罗本岛、世界树、突破门），
 *    因此 16 岁前后的底本职业分支提前结束只作统计，不算失败；残留标记只检查走到 300 岁以上的正常终局，
 *    9955/9956 是永久路线标记，只有两者同时出现才算异常。
 *  - 文档 7 位 ID 扫描跳过「`a`–`b`」形式的区间端点；HANDOVER 的 HEAD 声明若落后于实际 git 状态报 P2。
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOOL_VERSION = 1;
const ROOT_ID = 1000001;
const MAX_SIM_STEPS = 6000;
const MAX_YEAR = 330;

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
const SECTION_IDS = new Set(SECTIONS.map((s) => s.id));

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
const DEMON_FRAME_RE = /战报|传闻|传言|谣言|传说|故事|告示|封印|伪造|童话|戏文|记载|据说|听说|声称|自称|冒称|旗号|旗挂|借|旧说|流言|神话|说书|谎|杜撰|捏造|没有|没|从未|并非|不是|无从|无法|不能|不可能|不得|不会|不曾|并未|尚未|被封印|封印着|仍被封印|早已|已经|终会破封|破封而出|母世界|知道|证据|旗下大军/;
const DEMON_ACTIVE_RE = /魔王(?:本人|亲自)?(?:派|下令|命令|建造|抓走|魔化|入侵|单挑|亲征|率领|带领|扔|把|将|杀|攻击|发动|传话|现身|降临|破封|苏醒|复活)/;

// ---- CLI ----
function usage() {
  return [
    '用法: node tools/audit_magic_world.mjs [选项]',
    '',
    '魔幻世界（web/data/magic.js + content/events/*.json + content/worlds/magic.json + docs/magic-regions/*.md）',
    '自动化辅助审查。可从仓库根目录或任意 cwd 运行。',
    '',
    '选项:',
    '  --strict          有 P0 或 P1 时退出码为 1（默认仅 P0 为 1）',
    '  --json            输出机器可读 JSON（stdout 仅 JSON）',
    '  --out <dir>       额外写 <dir>/report.json 与 <dir>/report.md（默认不写任何文件）',
    '  --seeds <N>       自然模拟种子数（默认 60）',
    '  --help, -h        显示本帮助并退出 0',
    '',
    '退出码: 0 通过；1 存在 P0（或 --strict 下存在 P1）；2 参数错误。',
    '',
    '示例:',
    '  node tools/audit_magic_world.mjs',
    '  node tools/audit_magic_world.mjs --strict --seeds 100',
    '  node tools/audit_magic_world.mjs --json --out D:\\dshWork\\_tmp\\magic-audit',
  ].join('\n');
}

function parseArgs(argv) {
  const opts = { strict: false, json: false, out: null, seeds: 60, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') { opts.help = true; continue; }
    if (a === '--strict') { opts.strict = true; continue; }
    if (a === '--json') { opts.json = true; continue; }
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
      continue;
    }
    throw new Error('未知参数: ' + a);
  }
  return opts;
}

// ---- 工具函数 ----
const rel = (p) => path.relative(ROOT, p).split(path.sep).join('/');
const shortSha = (s) => (s ? String(s).slice(0, 7) : '');
const uniqSorted = (arr) => [...new Set(arr)].sort((a, b) => a - b);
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

// ---- 权重最大 roll 漏出：pickWeighted 的 max=total+1（total>0x7ffffffe 时为 0x7fffffff） ----
function weightLeakOf(world, e) {
  const ids = String(e.jump || '').split(',').map((s) => s.trim()).filter((s) => /^\d+$/.test(s)).map(Number);
  if (ids.length < 2) return null;
  const cands = ids.map((id) => world.get(id)).filter((r) => r && r.weight >= 1);
  if (cands.length < 2) return null;
  const isBig = (r) => r.weight >= 999999 && r.weight < 2147483647;
  if (!cands.some(isBig)) return null;
  const total = cands.reduce((a, r) => a + r.weight, 0);
  const max = total > 0x7ffffffe ? 0x7fffffff : total + 1;
  const roll = max - 1;
  let acc = 0;
  let chosen = cands[cands.length - 1];
  let accAtLastBig = 0;
  for (const r of cands) {
    acc += r.weight;
    if (isBig(r)) accAtLastBig = acc;
    if (chosen === cands[cands.length - 1] && acc >= roll) chosen = r;
  }
  if (isBig(chosen)) return null;
  return {
    chosenId: Number(chosen.id),
    chosenWeight: chosen.weight,
    chosenType: chosen.type,
    total,
    maxRoll: roll,
    leakRatio: Math.max(0, total - accAtLastBig) / total,
    candidateCount: cands.length,
  };
}

// ---- 自然模拟策略（与 tools/test_magic_bellfall.mjs 的 playNaturalLife/naturalChoice 对齐） ----
const SIM_OVERRIDES = {
  1100100: () => true,
  1100103: () => true, 1100104: () => true, 1100105: () => true, 1100106: () => true, 1100107: () => false,
  9020300: () => false,
  1000903: () => false, 1000907: () => true, 1000931: () => true,
  1210058: () => true, 1210060: () => true, 1210186: () => false, 1210199: () => false,
  1210188: (s) => !s.hasTalent(202), 1210196: () => true,
  9022000: () => true, 9022010: () => true, 9022020: () => true, 9022030: () => true, 9022040: () => true,
};
const SIM_ACTION_KEYS = ['str', 'wit', 'mag', 'fam', 'phy', 'lick', 'agi', 'charm'];

function simActionWinsFor(world, session, actionId) {
  const action = world.get(actionId);
  if (!action || !action.jump) return false;
  for (const part of action.jump.split(',')) {
    const outcome = world.get(Number(part));
    if (!outcome) continue;
    let isWin = true; let ok = true; let hasGate = false;
    for (const key of SIM_ACTION_KEYS) {
      const isv = outcome.isForByKey(key); const lessv = outcome.lessForByKey(key);
      if (isv > -100000) { hasGate = true; if (!((session.attrs[key] || 0) >= isv)) ok = false; }
      if (lessv < 100000) { hasGate = true; isWin = false; if (!((session.attrs[key] || 0) < lessv)) ok = false; }
    }
    if (hasGate && isWin && ok) return true;
  }
  return false;
}

function simOptionId(raw) {
  const t = String(raw || '');
  const i = t.lastIndexOf('-');
  return i >= 0 ? Number(t.slice(i + 1)) : 0;
}

function simNaturalChoice(world, session) {
  const id = Number(session.current.id);
  if (Object.prototype.hasOwnProperty.call(SIM_OVERRIDES, id)) {
    const rule = SIM_OVERRIDES[id];
    return typeof rule === 'function' ? rule(session) : rule;
  }
  const e = session.current;
  if (!e.hasChoice) return true;
  const yId = simOptionId(e.yes); const nId = simOptionId(e.no);
  const yRec = world.get(yId); const nRec = world.get(nId);
  const isAction = (r) => r && r.jump && r.jump.split(',').length === 8;
  if (isAction(yRec) || isAction(nRec)) {
    if (isAction(nRec) && simActionWinsFor(world, session, nId)) return false;
    if (isAction(yRec) && simActionWinsFor(world, session, yId)) return true;
    return false;
  }
  const dead = (r, tid) => r && (r.type === 1 || r.type === 2 || tid === 9020009);
  if (dead(yRec, yId) && !dead(nRec, nId)) return false;
  return true;
}

function simAllocation(seed) {
  const t = seed % 5;
  if (t === 1) return { wit: 10, mag: 10 };
  if (t === 0 || t === 2) return { wit: 15, mag: 5 };
  return { str: 10, mag: 10 };
}

function runSimulation(world, Session, seeds, overlayAddIds) {
  const res = {
    seeds, pass: true, finished: 0, reached330: 0, earlyEnded: 0,
    pseudoEvents: 0, deadLoops: 0, over330: 0, residue: 0,
    reasons: {}, minYear: null, maxYear: 0, avgSteps: 0,
    overlayAddsVisited: 0, overlayAddsTotal: overlayAddIds.size,
    samples: { pseudo: [], loops: [], over330: [], residue: [] },
  };
  const visitedAdds = new Set();
  let stepSum = 0;
  const tempMarkers = [9100, 9101, 9102, 9103, 229, 228];
  for (let seed = 1; seed <= seeds; seed++) {
    const session = new Session(world, {}, seed * 7919 + 13);
    Object.assign(session.attrs, simAllocation(seed));
    let steps = 0;
    let failed = false;
    let overFlagged = false;
    if (!session.start(ROOT_ID)) {
      res.pseudoEvents += 1;
      res.samples.pseudo.push({ seed, id: ROOT_ID, reason: 'start-failed' });
      continue;
    }
    for (; !session.finished && steps < MAX_SIM_STEPS; steps++) {
      const cur = session.current;
      if (!cur) { failed = true; break; }
      if (String(cur.content || '').startsWith('事件目标不可用')) {
        res.pseudoEvents += 1;
        if (res.samples.pseudo.length < 8) res.samples.pseudo.push({ seed, id: Number(cur.id) });
        failed = true;
        break;
      }
      if (session.year > MAX_YEAR && !overFlagged) {
        overFlagged = true;
        res.over330 += 1;
        if (res.samples.over330.length < 8) res.samples.over330.push({ seed, year: session.year, id: Number(cur.id) });
      }
      if (overlayAddIds.has(Number(cur.id))) visitedAdds.add(Number(cur.id));
      if (cur.hasChoice) {
        if (!session.choose(simNaturalChoice(world, session))) {
          res.pseudoEvents += 1;
          if (res.samples.pseudo.length < 8) res.samples.pseudo.push({ seed, id: Number(cur.id), reason: 'choose-failed' });
          failed = true;
          break;
        }
      } else if (!session.proceed() && !session.finished) {
        failed = true;
        break;
      }
    }
    if (failed) continue;
    if (!session.finished && steps >= MAX_SIM_STEPS) {
      res.deadLoops += 1;
      if (res.samples.loops.length < 8) res.samples.loops.push({ seed, lastId: Number(session.current && session.current.id) });
      continue;
    }
    stepSum += steps;
    res.finished += 1;
    const year = session.year;
    if (year === MAX_YEAR) res.reached330 += 1;
    if (year < 300) res.earlyEnded += 1;
    res.minYear = res.minYear === null ? year : Math.min(res.minYear, year);
    res.maxYear = Math.max(res.maxYear, year);
    res.reasons[session.reason || ''] = (res.reasons[session.reason || ''] || 0) + 1;
    // 只对走到 300 岁以上的正常终局检查临时残留；9955/9956 为永久路线标记，同时出现才算异常。
    if (session.finished && year >= 300) {
      const left = tempMarkers.filter((m) => session.hasTalent(m));
      if (session.hasTalent(9955) && session.hasTalent(9956)) left.push('9955+9956');
      if (left.length) {
        res.residue += 1;
        if (res.samples.residue.length < 8) res.samples.residue.push({ seed, year, markers: left });
      }
    }
  }
  res.avgSteps = res.finished ? Number((stepSum / res.finished).toFixed(1)) : 0;
  res.overlayAddsVisited = visitedAdds.size;
  res.pass = res.pseudoEvents === 0 && res.deadLoops === 0 && res.over330 === 0 && res.residue === 0;
  return res;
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

  const stats = { data: {}, reach: {}, markers: {}, text: {}, balance: {}, docs: {} };
  let simulation = null;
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
    for (const e of baseEvents) {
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

    // 用测试同款 vm 方式加载合并世界
    const ctx = vm.createContext({ window: {} });
    for (const p of ['web/data/magic.js', 'web/core/engine/engine-core.js']) {
      const file = path.join(ROOT, p);
      if (!fs.existsSync(file)) throw new Error('缺少引擎/数据文件: ' + p);
      vm.runInContext(fs.readFileSync(file, 'utf8'), ctx);
    }
    const { World, Session } = ctx.window.IsekaiCore || {};
    if (!World || !Session || !ctx.window.__WORLD_MAGIC__) throw new Error('web/data/magic.js 或 engine-core.js 未导出 World/Session/__WORLD_MAGIC__');
    const payload = ctx.window.__WORLD_MAGIC__;
    world = new World(payload);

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
      choiceNodes, targetsChecked, patches: patchCounts.size,
    };

    // ===== 可达性与权重 =====
    const reach = new Set(); const stack = [];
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
        // jump 只选 weight>=1 的目标；choice 只看存在与未消耗。
        if (t.kind === 'jump' && r.weight < 1) continue;
        addReach(t.id);
      }
    }
    reachSet = reach;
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
    stats.reach = {
      reachable: reach.size, total: world.events.size, unreachableTotal: world.events.size - reach.size,
      overlayAdds: overlayAddIds.size, unreachableOverlayAdds: unreachAdds.length,
      coveredLeaks: coveredLeaks.length, legacyLeaks: legacyLeaks.length, legacyEndLeaks: legacyEnd.length,
      topCoveredLeaks: coveredLeaks.slice(0, 5).map((l) => ({ from: l.sourceId, to: l.chosenId, toWeight: l.chosenWeight, ratioPct: Number((l.leakRatio * 100).toFixed(3)) })),
      topLegacyLeaks: topLegacy.map((l) => ({ from: l.sourceId, to: l.chosenId, ratioPct: Number((l.leakRatio * 100).toFixed(3)) })),
    };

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
    stats.markers = {
      total: allMarkers.length, grants: grants.size, requires: requires.size, removes: removes.size,
      recordOnlyAllowlist: RECORD_ONLY_MARKERS.size,
      recordOnlySeen: grantOnly.filter((m) => RECORD_ONLY_MARKERS.has(m)).length,
      birthTalentGates: birthTalentGates.length, birthTalentGateIds: birthTalentGates,
      unobtainableGates, grantOnlyUnlisted, unreachableGrants,
    };

    // ===== 文本与数值一致性 =====
    const retiredHits = []; const typoHits = []; const mwFlagged = [];
    let mwEvents = 0; let bracketsChecked = 0;
    const coveredMismatch = []; const legacyMismatch = []; const legacyMismatchEvents = new Set();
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
      for (const match of String(e.content || '').matchAll(/[（【]([^（）【】]{1,80})[）】]/g)) {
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
    for (const token of uniqSorted(typoHits.map(([t]) => t)).length ? [...new Set(typoHits.map(([t]) => t))] : []) {
      const ids = uniqSorted(typoHits.filter(([t]) => t === token).map(([, id]) => id));
      add('P2', 'TYPO', 'text', `疑似错字/重复虚词「${token}」${ids.length} 条事件`, { ids });
    }
    if (coveredMismatch.length) {
      add('P2', 'BRACKET_MISMATCH', 'text',
        `overlay 覆盖事件的括号奖励文案与数值字段不一致 ${coveredMismatch.length} 处：${coveredMismatch.slice(0, 4).map((m) => `${m.id} ${m.text}→${m.key} 文案${m.want}/字段${m.got}`).join('；')}`,
        { ids: coveredMismatch.map((m) => m.id) });
    }
    if (legacyMismatch.length) {
      add('P2', 'BRACKET_MISMATCH_LEGACY', 'text',
        `底本遗留括号奖励文案与数值字段不一致 ${legacyMismatch.length} 处 / ${legacyMismatchEvents.size} 条事件（聚合；overlay 未覆盖，历史底本口径）`,
        { ids: [...legacyMismatchEvents].slice(0, 12) });
    }
    stats.text = {
      retiredHits: retiredHits.length, mwEvents, mwFlagged: mwFlagged.length, typoHits: typoHits.length,
      choiceNodes, choiceTargets: choiceTargets.length, bracketsChecked,
      coveredMismatch: coveredMismatch.length, legacyMismatch: legacyMismatch.length, legacyMismatchEvents: legacyMismatchEvents.size,
    };

    // ===== 平衡统计 =====
    const attrKeys = world.attrKeys || ['str', 'wit', 'mag', 'fam', 'phy', 'lick', 'agi', 'charm'];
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
    stats.balance = {
      attributes: attrStats,
      gates: gateStats,
      outliers: outliers.length,
      age: {
        exactYearDistinct: exactYears.size, windowEvents: windows.length,
        unionCovered: unionYears.length, totalYears: MAX_YEAR + 1,
        uncovered: compressRanges(uncoveredYears), uncoveredCount: uncoveredYears.length,
      },
    };

    // ===== 模拟 =====
    simulation = runSimulation(world, Session, opts.seeds, overlayAddIds);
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
    tool: 'audit_magic_world',
    version: TOOL_VERSION,
    world: 'magic',
    head: git.head || null,
    originMain: git.originMain || null,
    options: { seeds: opts.seeds, strict: opts.strict, json: opts.json, out: opts.out },
    summary: {
      P0: counts.P0, P1: counts.P1, P2: counts.P2, total: findings.length,
      exitCode, ok: exitCode === 0, clean: counts.P0 === 0 && counts.P1 === 0,
      sections: sectionSummary,
    },
    findings,
    sections: SECTIONS.map((s) => ({ ...s, findings: findings.filter((f) => f.section === s.id) })),
    stats,
    simulation,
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
      return `事件 ${d.mergedEvents}（底本 ${d.baseEvents} + 新增 ${d.overlayAdds}，patch ${d.overlayPatches}）｜根 ${d.roots}（根池 ${d.rootPool}）｜重复 ID ${d.duplicateIds}｜缺失目标 ${d.missingTargets}｜空正文有效 ${d.emptyContentActive}（忽略 w0/死池 ${d.emptyContentIgnored}）｜孤儿 pid ${d.orphanPid}`;
    }
    case 'reach': {
      const r = s.reach || {};
      if (!r.total) return '';
      return `静态可达 ${r.reachable}/${r.total}（未达 ${r.unreachableTotal}，多为底本遗留/停用）｜overlay add 不可达 ${r.unreachableOverlayAdds}/${r.overlayAdds}｜权重最大 roll 漏出：overlay ${r.coveredLeaks} 处、底本遗留 ${r.legacyLeaks} 处（聚合）`;
    }
    case 'markers': {
      const m = s.markers || {};
      if (!m.total) return '';
      return `标记 ${m.total}｜只授予 ${m.recordOnlySeen}（均在记录型白名单）｜出生天赋门槛 ${m.birthTalentGates}｜无来源门槛 ${m.unobtainableGates?.length || 0}${m.unobtainableGates?.length ? '（' + m.unobtainableGates.join('/') + '）' : ''}`;
    }
    case 'simulation': {
      if (!sim) return '';
      const reasons = Object.entries(sim.reasons || {}).map(([k, v]) => `${k || '未结束'}:${v}`).join('，');
      return `种子 ${sim.seeds}｜完成 ${sim.finished}（330 岁 ${sim.reached330}，提前结束 ${sim.earlyEnded}）｜伪事件 ${sim.pseudoEvents}｜死循环 ${sim.deadLoops}｜超年 ${sim.over330}｜残留 ${sim.residue}｜平均步数 ${sim.avgSteps}｜结束原因 ${reasons || '-'}｜自然触及 overlay add ${sim.overlayAddsVisited}/${sim.overlayAddsTotal}｜通过 ${sim.pass ? '✓' : '✗'}`;
    }
    case 'text': {
      const t = s.text || {};
      if (!t.choiceNodes) return '';
      return `退役词命中 ${t.retiredHits}｜魔王主动句 ${t.mwFlagged}（含魔王事件 ${t.mwEvents}）｜错字/重复虚词 ${t.typoHits}｜选择节点 ${t.choiceNodes}（目标 ${t.choiceTargets}，缺失已计 P0）｜括号奖励不符：overlay ${t.coveredMismatch} 处、底本遗留 ${t.legacyMismatch} 处/${t.legacyMismatchEvents} 事件（聚合）`;
    }
    case 'balance': {
      const b = s.balance || {};
      if (!b.attributes) return '';
      const a = b.age || {};
      return `非 lick 属性 |Δ|>20 离群 ${b.outliers}｜年龄覆盖 ${a.unionCovered}/${a.totalYears} 岁（精确 years 命中 ${a.exactYearDistinct} 个年龄，branchyears 窗口 ${a.windowEvents} 条；未覆盖 ${a.uncoveredCount ? a.uncovered : '无'}）`;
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
  lines.push(`魔幻世界辅助审查 v${result.version}（audit_magic_world）`);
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
  lines.push(`- 选项：seeds=\`${result.options.seeds}\`，strict=\`${result.options.strict}\``);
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
  const result = audit(opts);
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
  if (opts.json) process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  else process.stdout.write(renderText(result) + '\n');
  process.exitCode = result.summary.exitCode;
}

main();
