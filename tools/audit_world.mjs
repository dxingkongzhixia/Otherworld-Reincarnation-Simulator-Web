#!/usr/bin/env node
/**
 * tools/audit_world.mjs
 *
 * Generic content-world auxiliary audit v4 (test/QA tooling, not reverse-engineering toolchain).
 * Works for ANY content world (`content/worlds/<id>.json`) whose generated payload lives in
 * `web/data/<id>.js` / `web/data/<id>.json` (registry: `web/data/worlds.js`):
 *
 *   node tools/audit_world.mjs --world magic --json
 *   node tools/audit_world.mjs --world xiuxian --json
 *   node tools/audit_world.mjs --world city --json      # non-playable world -> WORLD_NO_EVENTS (P2)
 *   node tools/audit_world.mjs --world <new-world>      # generic checks, no magic assertions
 *
 * Generic sections: data integrity / rebuild drift, static reachability / missing targets / weights,
 * markers, quick simulations (real engine-core Session semantics incl. E2 attributes/resources and
 * extra columns 45..48), text/numeric consistency heuristics, balance stats, age coverage, docs drift.
 * World-specific assertions (canon/retired terms, key routes, lifespan gates, combat scenes, marker
 * whitelist, POWER-SYSTEM claims, simulation overrides) are profile plugins under tools/audit-profiles/.
 * `tools/audit_magic_world.mjs` is the backward-compatible wrapper for the magic profile (same CLI and
 * legacy JSON contract `isekai-magic-audit-report` v3).
 *
 * JSON contract (generic): `schema: "isekai-world-audit-report"`, `schemaVersion: 1`, `tool: "audit_world"`,
 * `version: 4`, `world: "<id>"`, `profile: "<id>"`, `mode: "fast"|"full"`, `options`, `summary`,
 * `findings`, `sections`, `stats`, `simulation`, `boundary`. Finding shape:
 * `{severity, code, section, message, ids?, files?}`; codes are stable uppercase identifiers.
 *
 * Exit codes: 0 pass; 1 P0 (or P1 under --strict); 2 CLI/IO error; 3 internal error.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { ATTR_KEYS, GROWTH_KEYS, INT_MAX, GATE_MIN, GATE_MAX, MAX_YEAR, ROOT_ID } from './audit-lib/constants.mjs';
import {
  simulate as simulateGeneric, summarizeExtras as summarizeExtrasGeneric, genericPolicy,
  policyForScenario, scenarioOverrides, BASE_SCENARIOS,
  dist, bandLabel, AGE_BANDS, AGE_SNAPSHOTS, MAX_SIM_STEPS,
} from './audit-lib/sim.mjs';
import { loadWorldById, readJson, readWorldRegistry } from './audit-lib/world.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOOL_VERSION = 4;
const REPORT_SCHEMA = 'isekai-world-audit-report';
const REPORT_SCHEMA_VERSION = 1;
const FAST_SEEDS = 60;
const FULL_SEEDS = 1000;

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

const PROFILES = new Map();
const PROFILE_LOAD_ERRORS = new Map();

/** Auto-discover `tools/audit-profiles/<world>.mjs` (files starting with `_` are scaffolds/docs). */
async function loadProfiles() {
  const dir = path.join(ROOT, 'tools', 'audit-profiles');
  if (!fs.existsSync(dir)) return;
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.mjs') && !f.startsWith('_')).sort();
  for (const file of files) {
    const id = file.slice(0, -4);
    try {
      const mod = await import(pathToFileURL(path.join(dir, file)).href);
      const candidates = [mod.default, mod[`${id}Profile`], ...Object.values(mod)];
      const profile = candidates.find((v) => v && typeof v === 'object' && !Array.isArray(v) && v.id === id)
        || candidates.find((v) => v && typeof v === 'object' && !Array.isArray(v) && (v.sim || v.balance || v.keyRoutes));
      if (!profile) throw new Error('未导出 profile 对象（default export）');
      PROFILES.set(id, { ...profile, id, profileSource: `tools/audit-profiles/${file}` });
    } catch (e) {
      PROFILE_LOAD_ERRORS.set(id, e && e.message ? e.message : String(e));
    }
  }
}
await loadProfiles();

/**
 * Return the profile for a world id. Worlds with `tools/audit-profiles/<id>.mjs` get that profile
 * (auto-discovered at load time); other worlds get the generic default profile with no magic rules
 * (`genericFallback: true`, reported as PROFILE_GENERIC_FALLBACK P2).
 */
export function getProfile(worldId) {
  if (PROFILES.has(worldId)) return PROFILES.get(worldId);
  return {
    id: worldId, title: worldId, displayName: worldId,
    rootId: null, recordOnlyMarkers: new Set(), addPidAncestorExempt: new Map(),
    keyRoutes: [], retiredTerms: [], hardTypos: [], attrTextAliases: {},
    intentionalOptionCases: new Map(), optionLabelRules: [],
    textHeuristics: {}, balance: {}, sim: genericPolicy(),
    genericFallback: true, profileSource: 'builtin:generic',
    profileLoadError: PROFILE_LOAD_ERRORS.get(worldId) || null,
  };
}

function normalizeProfile(p, worldId) {
  const base = getProfile('__generic__');
  const merged = { ...base, ...(p || {}), id: worldId };
  merged.genericFallback = !p || !!p.genericFallback;
  merged.profileSource = (p && p.profileSource) || 'builtin:generic';
  merged.profileLoadError = (p && p.profileLoadError) || null;
  merged.recordOnlyMarkers = (p && p.recordOnlyMarkers) || new Set();
  merged.deadPoolAllowlist = (p && p.deadPoolAllowlist) || new Map();
  merged.markerGateAllowlist = (p && p.markerGateAllowlist) || new Map();
  merged.markerRemoveAllowlist = (p && p.markerRemoveAllowlist) || new Map();
  merged.markerUnreachableGrantAllowlist = (p && p.markerUnreachableGrantAllowlist) || new Map();
  merged.placeholderAllowlist = (p && p.placeholderAllowlist) || new Map();
  merged.unreachableBasePositiveAudit = !!(p && p.unreachableBasePositiveAudit);
  merged.unreachableBasePositiveAllowlist = (p && p.unreachableBasePositiveAllowlist) || new Map();
  merged.legacyOptionLabelFalsePositives = (p && p.legacyOptionLabelFalsePositives) || new Map();
  merged.legacyBracketMismatchWaiver = (p && p.legacyBracketMismatchWaiver) || null;
  merged.legacyWeightLeakWaiver = (p && p.legacyWeightLeakWaiver) || null;
  merged.legacyPunctuationWaiver = (p && p.legacyPunctuationWaiver) || null;
  merged.addPidAncestorExempt = (p && p.addPidAncestorExempt) || new Map();
  merged.keyRoutes = (p && p.keyRoutes) || [];
  merged.retiredTerms = (p && p.retiredTerms) || [];
  merged.hardTypos = (p && p.hardTypos) || [];
  merged.attrTextAliases = (p && p.attrTextAliases) || {};
  merged.intentionalOptionCases = (p && p.intentionalOptionCases) || new Map();
  merged.optionLabelRules = (p && p.optionLabelRules) || [];
  merged.textHeuristics = (p && p.textHeuristics) || {};
  merged.balance = (p && p.balance) || {};
  merged.sim = { ...genericPolicy({ rootId: merged.rootId }), ...((p && p.sim) || {}) };
  merged.sim.scenarios = { ...BASE_SCENARIOS, ...((p && p.sim && p.sim.scenarios) || {}) };
  return merged;
}

// ---- 通用工具函数 ----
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
const round1 = (n) => Math.round(n * 10) / 10;
const round2 = (n) => Math.round(n * 100) / 100;
const toIntLoose = (v, d = 0) => {
  if (v === null || v === undefined || v === '') return d;
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : d;
};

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

// 静态可达性（从默认人生根 + 根池有效事件出发；jump 只走 weight>=1，choice 只看存在）
function computeReach(world, rootId) {
  const reach = new Set();
  const stack = [];
  const addReach = (id) => { if (world.get(id) && !reach.has(id)) { reach.add(id); stack.push(id); } };
  addReach(rootId);
  for (const r of world.pools.get(String(rootId)) || []) {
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

// 从 payload 全部根（world.roots）出发的静态可达性：jump/选项只走正权重目标，根池同 pid 正权重事件互达，
// ismain=2 自动连播事件并入同 pid 池（与独立审计口径一致；用于“底本正权重不可达事件”检查）
function computeReachFromAllRoots(world) {
  const byPid = new Map();
  for (const e of world.events.values()) {
    if ((e.weight ?? 0) < 1) continue;
    const p = String(e.pid);
    if (!byPid.has(p)) byPid.set(p, []);
    byPid.get(p).push(Number(e.id));
  }
  const reach = new Set();
  const stack = [];
  const add = (id) => { if (world.get(id) && !reach.has(id)) { reach.add(id); stack.push(id); } };
  for (const r of world.roots) {
    const rid = Number(r && typeof r === 'object' ? r.id : r);
    const rootRec = world.get(rid);
    if (!rootRec || (rootRec.weight ?? 0) < 1) continue; // 停用根（weight<1）不构成人生入口
    for (const id of byPid.get(String(rid)) || []) add(id);
    add(rid);
  }
  while (stack.length) {
    const e = world.get(stack.pop());
    if (!e) continue;
    const { targets } = eventTargets(e);
    for (const t of targets) {
      if (t.malformed) continue;
      const r = world.get(t.id);
      if (!r || (r.weight ?? 0) < 1) continue;
      add(t.id);
    }
    if (e.ismain === 2) for (const id of byPid.get(String(e.pid)) || []) add(id);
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

// ---- 关键路线与解析概率（profile 提供 routes；没有路线的世界返回 []） ----
function analyzeRoutes(world, reach, visitedLives, seeds, noSchoolVisited, routes, rootId) {
  return (routes || []).map((route) => {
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
      const ac = analyticRootChance(world, id, rootId);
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
function analyticRootChance(world, id, rootId) {
  const e = world.get(id);
  if (!e || String(e.pid) !== String(rootId) || e.weight < 1) return null;
  const pool = (world.pools.get(String(rootId)) || []).filter((r) => Number(r.id) !== Number(rootId) && r.weight >= 1);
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

// ---- overlay 重建漂移（只核对 overlay add/patch/remove 涉及的字段，不重写底本） ----
const F = {
  pid: 0, content: 1, weight: 2, years: 3, jump: 4, yes: 5, no: 6, type: 7, ismain: 8,
  site: 9, issite: 10, isprofession: 11, profession: 12, talent_id: 13, istalent_id: 14,
  deltalent: 15, branchyears: 16,
  str: 17, wit: 18, mag: 19, fam: 20, phy: 21, lick: 22, agi: 23, charm: 24,
  lessstr: 25, lesswit: 26, lessmag: 27, lessfam: 28, lessphy: 29, lesslick: 30, lessagi: 31, lesscharm: 32,
  isstr: 33, iswit: 34, ismag: 35, isfam: 36, isphy: 37, islick: 38, isagi: 39, ischarm: 40,
  number: 41, author: 42, like: 43, dislike: 44,
  effects: 45, resourceEffects: 46, gates: 47, resourceGates: 48,
};
const EXTRA_EVENT_FIELDS = ['effects', 'resourceEffects', 'gates', 'resourceGates'];
const LESS_FIELDS = new Set(['lessstr', 'lesswit', 'lessmag', 'lessfam', 'lessphy', 'lesslick', 'lessagi', 'lesscharm']);
const IS_FIELDS = new Set(['isstr', 'iswit', 'ismag', 'isfam', 'isphy', 'islick', 'isagi', 'ischarm']);

function expectedCell(field, v) {
  if (EXTRA_EVENT_FIELDS.includes(field)) {
    if (v === null || v === undefined) return '';
    if (typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 0) return '';
    return JSON.stringify(v);
  }
  if (IS_FIELDS.has(field)) return !v ? null : String(v);
  if (LESS_FIELDS.has(field)) return !v ? '100000' : String(v);
  if (field === 'content') return v ? String(v) : '';
  return v === null || v === undefined ? '' : String(v);
}
function actualCell(field, raw) {
  if (IS_FIELDS.has(field)) return raw === null || raw === undefined || String(raw).trim() === '' ? null : String(raw);
  return raw === null || raw === undefined ? '' : String(raw);
}

// ---- 文本属性词表：profile 显式提供则只用它（魔幻沿用旧表）；否则由世界属性 label 推导 ----
function buildAttrText(world, profile) {
  if (Object.keys(profile.attrTextAliases).length) return profile.attrTextAliases;
  const out = {};
  const defs = Array.isArray(world.attributes) ? world.attributes : [];
  for (const d of defs) if (d && d.key && d.label) out[String(d.label)] = d.key;
  return out;
}
function attrTokenRegex(attrText) {
  const keys = Object.keys(attrText).sort((a, b) => b.length - a.length);
  if (!keys.length) return null;
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^(${keys.map(esc).join('|')})([+-]\\d+)$`);
}
function attrLabelAlt(attrText) {
  const keys = Object.keys(attrText).sort((a, b) => b.length - a.length);
  if (!keys.length) return '';
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return keys.map(esc).join('|');
}
/**
 * Parse a bracket body into attribute tokens. Fast path keeps the legacy delimiter split
 * (`智慧+1，家境+1`); fallback also accepts separator-less legacy text (`智慧+1家境+1`),
 * missing signs (`等级1`) and reversed tokens (`＋1智慧＋1体质`), but only when the whole
 * bracket body is made of attribute tokens/separators (so narrative like `（消耗体力30)` is skipped).
 */
function parseBracketAttrTokens(inner, attrTokenRe, attrAlt) {
  const parts = inner.split(/[，,、\s]+/).filter(Boolean);
  if (parts.length && parts.every((p) => attrTokenRe.test(p))) {
    return { tokens: parts.map((p) => { const m = attrTokenRe.exec(p); return { label: m[1], delta: Number(m[2]) }; }), separatorless: false };
  }
  if (!attrAlt) return null;
  const attrFirst = new RegExp(`^(${attrAlt})\\s*([+-]?\\d+)`);
  const numFirst = new RegExp(`^([+-]\\d+)\\s*(${attrAlt})`);
  const sep = /^[\s，,、;；]+/;
  const tokens = [];
  let i = 0;
  while (i < inner.length) {
    const rest = inner.slice(i);
    const sepMatch = sep.exec(rest);
    if (sepMatch) { i += sepMatch[0].length; continue; }
    const a = attrFirst.exec(rest);
    if (a) { tokens.push({ label: a[1], delta: Number(a[2]) }); i += a[0].length; continue; }
    const b = numFirst.exec(rest);
    if (b) { tokens.push({ label: b[2], delta: Number(b[1]) }); i += b[0].length; continue; }
    return null;
  }
  return tokens.length ? { tokens, separatorless: true } : null;
}

// 选项 label→target 语义启发式（通用部分；profile 可追加世界专属规则）
const NEG_OPTION_RE = /^(拒绝|不接受|不帮|不去|不参加|不跟|不吸收|不交|不拿|放弃|离开|回去|撤退|逃跑|沿原路|不买|还是算了|太危险了|不同意|无视|不要|不答应)/;
const POS_OPTION_RE = /^(接受|答应|同意|收下|签下|加入|买|帮他|帮忙)/;
const EXPLAIN_OPTION_RE = /拒绝|放弃|没有|没答应|离开|回去|算了|危险|退守|退下|保住|昏迷|封存|留下|不跟|不帮|不去|不参加|不吸收|不接受/;

// ---- CLI ----
export function usage(opts = {}) {
  const legacy = !!opts.legacy;
  const cmd = legacy ? 'tools/audit_magic_world.mjs' : 'tools/audit_world.mjs --world <id>';
  const lines = [
    `用法: node ${cmd} [选项]`,
    '',
    legacy
      ? '魔幻世界（《钟停之后》）自动化辅助审查 v3（audit_magic_world 兼容包装；实际由 tools/audit_world.mjs + tools/audit-profiles/magic.mjs 执行）。'
      : '通用内容世界自动化辅助审查 v' + TOOL_VERSION + '（测试/质检/新世界验证工具，不属于逆向工具链）。可从仓库根目录或任意 cwd 运行。',
    '',
    '选项:',
    '  --world <ID>      世界 id（content/worlds/<ID>.json + web/data/<ID>.js|json；默认 magic；任意新世界走通用检查）',
    '  --root-id <N>     覆盖默认人生根（默认取 manifest.defaultRootId，否则 payload.roots[0]）',
    '  --full, --all-gates  重型本地审查：默认 1000 自然种子 + 500 无主修种子，启用实测声明核对（profile 提供时）',
    '  --strict          有 P0 或 P1 时退出码为 1（默认仅 P0 为 1）',
    '  --json            输出机器可读 JSON（等价于 --format json）',
    '  --format <FMT>    输出格式：text（默认）| json | markdown',
    '  --out <dir>       额外写 <dir>/report.json 与 <dir>/report.md（默认不写任何文件）',
    '  --seeds <N>       自然模拟种子数（默认 60；--full 默认 1000；1..2000；>=500 时启用实测声明核对）',
    '  --scenario <NAME> 运行 profile 声明的命名策略场景（默认 natural；通用含 natural/noschool；魔幻另含 contract200/firestone-found/firestone-absorb）；未显式给 --seeds 时用场景默认种子数',
    '  --help, -h        显示本帮助并退出 0',
    '',
    '模式:',
    '  fast（默认）      快速辅助审查，供 check.mjs 的 fast gate 使用',
    '  full（--full）    重型本地/全量门禁审查，不改变 finding 语义，只增加模拟种子与实测核对',
    '',
    '退出码: 0 通过；1 存在 P0（或 --strict 下存在 P1）；2 参数/写入错误；3 审查内部异常。',
    '',
    '示例:',
    legacy ? '  node tools/audit_magic_world.mjs' : '  node tools/audit_world.mjs --world xiuxian --json',
    '  node tools/audit_world.mjs --world magic --json --seeds 60',
    legacy ? '  node tools/audit_magic_world.mjs --full --json' : '  node tools/audit_world.mjs --world magic --full --json',
  ];
  return lines.join('\n');
}

export function parseArgs(argv, defaults = {}) {
  const opts = {
    world: defaults.world || 'magic', rootId: null, scenario: null,
    strict: false, format: 'text', out: null, seeds: FAST_SEEDS, seedsSpecified: false, full: false, help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') { opts.help = true; continue; }
    if (a === '--strict') { opts.strict = true; continue; }
    if (a === '--full' || a === '--all-gates') { opts.full = true; continue; }
    if (a === '--json') { opts.format = 'json'; continue; }
    if (a === '--world') {
      const v = argv[++i];
      if (!v || v.startsWith('--') || !/^[a-z0-9][a-z0-9_-]*$/.test(v)) throw new Error('--world 需要小写世界 id（content/worlds/<id>.json）');
      opts.world = v;
      continue;
    }
    if (a === '--root-id') {
      const v = argv[++i];
      if (!v || !/^\d+$/.test(v) || Number(v) < 1) throw new Error('--root-id 需要正整数');
      opts.rootId = Number(v);
      continue;
    }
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
    if (a === '--scenario') {
      const v = argv[++i];
      if (!v || v.startsWith('--') || !/^[a-z0-9][a-z0-9_-]*$/.test(v)) throw new Error('--scenario 需要小写场景名（如 natural、noschool、contract200、firestone-found）');
      opts.scenario = v;
      continue;
    }
    throw new Error('未知参数: ' + a);
  }
  if (opts.full && !opts.seedsSpecified) opts.seeds = FULL_SEEDS;
  return opts;
}

// ---- 主审计（通用核心 + profile 插件） ----
export function audit(opts = {}) {
  const worldId = opts.world || 'magic';
  const profile = normalizeProfile(getProfile(worldId), worldId);
  const findings = [];
  const add = (severity, code, section, message, extra = {}) => {
    const f = { severity, code, section, message };
    if (extra.ids && extra.ids.length) f.ids = uniqSorted(extra.ids.map(Number).filter((n) => Number.isFinite(n)));
    if (extra.files && extra.files.length) f.files = [...new Set(extra.files)];
    findings.push(f);
    return f;
  };
  const scenarioName = opts.scenario || 'natural';
  const scenarios = profile.sim.scenarios || BASE_SCENARIOS;
  const scenario = scenarios[scenarioName] || null;
  if (!scenario) throw new Error(`未知场景 --scenario ${scenarioName}（可用：${Object.keys(scenarios).join(', ')}）`);
  const scenarioMode = scenario.mode || 'natural';
  const baseSeeds = opts.seeds != null ? opts.seeds : FAST_SEEDS;
  const simSeeds = opts.scenario && !opts.seedsSpecified && scenario.seeds ? scenario.seeds : baseSeeds;
  const simPolicy = policyForScenario(profile.sim, scenarioName) || profile.sim;
  if (profile.genericFallback) {
    if (profile.profileLoadError) {
      add('P1', 'PROFILE_LOAD_ERROR', 'docs', `加载世界专属 profile tools/audit-profiles/${worldId}.mjs 失败：${profile.profileLoadError}；已回退通用默认 profile`, { files: [`tools/audit-profiles/${worldId}.mjs`] });
    }
    add('P2', 'PROFILE_GENERIC_FALLBACK', 'docs',
      `未找到世界专属 profile tools/audit-profiles/${worldId}.mjs：仅执行通用数据/可达/标记/模拟/文本/平衡/文档检查，已跳过世界专属 canon/关键路线/声明/寿限门/战斗场景检查（可复制 tools/audit-profiles/_template.mjs 新建 profile）`,
      { files: [`tools/audit-profiles/${worldId}.mjs`] });
  }

  const stats = { data: {}, reach: {}, probability: {}, markers: {}, text: {}, semantics: {}, balance: {}, docs: {} };
  let simulation = null;
  let boundary = null;
  const git = getGitInfo();
  let world = null;
  let loaded = null;
  let overlayCovered = new Set();
  let overlayAddIds = new Set();
  let reachSet = new Set();
  let rootId = profile.rootId || ROOT_ID;
  let overlayFiles = [];

  // ===== 加载数据 =====
  try {
    loaded = loadWorldById(ROOT, worldId, { rootId: opts.rootId });
    const manifest = loaded.manifest;
    const manifestRel = loaded.manifestRel;
    const manifestOk = manifest && manifest.format === 'isekai-world-pack' && manifest.id === worldId
      && (!loaded.available || (manifest.events && typeof manifest.events.base === 'string' && (manifest.events.overlays === undefined || Array.isArray(manifest.events.overlays))));
    if (!manifestOk) add('P0', 'MANIFEST_INVALID', 'integrity', `${manifestRel} 缺少 format/id/events.base/events.overlays 或字段非法`, { files: [manifestRel] });

    if (!loaded.available) {
      if (loaded.loadError) {
        add('P0', 'LOAD_ERROR', 'integrity', `加载/审查 ${worldId} 世界失败: ${loaded.loadError}`);
      } else {
        add('P2', 'WORLD_NO_EVENTS', 'integrity', loaded.reason || `world "${worldId}" 没有事件 payload`);
      }
      stats.data = {
        available: false, world: worldId,
        manifest: { id: manifest?.id || '', base: manifest?.events?.base || '', overlays: manifest?.events?.overlays || [] },
        reason: loaded.loadError || loaded.reason || '',
      };
      stats.reach = { reachable: 0, total: 0, unreachableTotal: 0, overlayAdds: 0, unreachableOverlayAdds: 0, coveredLeaks: 0, legacyLeaks: 0, legacyEndLeaks: 0, topCoveredLeaks: [], topLegacyLeaks: [], maxRollBoundaryChecked: 0, maxRollBoundaryFailed: 0, routes: [] };
    } else {
      const payloadRel = loaded.payloadRel;
      const payloadFile = loaded.payloadFile;
      const basePath = path.join(ROOT, String(manifest?.events?.base || ''));
      const baseEvents = readJson(basePath, `${worldId} 底本`);
      if (!Array.isArray(baseEvents)) throw new Error(`${worldId} 底本不是事件数组`);
      const overlayPaths = Array.isArray(manifest?.events?.overlays) ? manifest.events.overlays : [];
      const overlays = overlayPaths.map((p) => ({ path: p, data: readJson(path.join(ROOT, p), 'overlay') }));
      overlayFiles = overlays.map((o) => o.path);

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
      const badAddIds = [];
      const dupPatches = [];
      const patchFieldUnknown = [];
      const patchIdChange = [];
      const patchFormatBad = [];
      // overlay 重建漂移：只记录 overlay 触及的字段，与生成 payload 比对
      const tracked = new Map(); // id -> { fields: {field: value}, files: Set }
      const removedIds = new Map(); // id -> overlay file
      const markTracked = (id, file) => {
        if (!tracked.has(id)) tracked.set(id, { fields: {}, files: new Set() });
        tracked.get(id).files.add(file);
        return tracked.get(id);
      };
      for (const { path: p, data: o } of overlays) {
        const formatOk = o && o.format === 'isekai-events-overlay'
          && (o.add === undefined || Array.isArray(o.add))
          && (o.patch === undefined || Array.isArray(o.patch))
          && (o.remove === undefined || Array.isArray(o.remove));
        if (!formatOk) {
          add('P1', 'OVERLAY_FORMAT', 'integrity', `overlay 格式不符合 isekai-events-overlay v1: ${p}`, { files: [p] });
        }
        for (const item of Array.isArray(o?.remove) ? o.remove : []) {
          const id = Number(item && typeof item === 'object' ? item.id : item);
          if (!Number.isFinite(id) || id < 1) { badAddIds.push(String(item)); continue; }
          removedIds.set(id, p);
          tracked.delete(id);
        }
        const localPatchIds = new Set();
        for (const e of Array.isArray(o?.add) ? o.add : []) {
          const id = Number(e && e.id);
          if (!Number.isFinite(id) || id < 1) { badAddIds.push(String(e && e.id)); continue; }
          addCounts.set(id, (addCounts.get(id) || 0) + 1);
          overlayAddIds.add(id);
          overlayCovered.add(id);
          removedIds.delete(id);
          const tr = markTracked(id, p);
          for (const k of Object.keys(e || {})) if (k !== 'id') tr.fields[k] = e[k];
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
            if (F[k] !== undefined) {
              const tr = markTracked(id, p);
              tr.fields[k] = e.set[k];
            }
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

      // 合并世界由真实引擎加载（含 E2 属性/资源与可选 E3 机制脚本）
      const payload = loaded.payload;
      const Session = loaded.Session;
      world = loaded.world;
      rootId = loaded.rootId;

      // overlay 重建漂移核对：overlay add/patch 字段必须与生成 payload 一致，remove 必须已消失
      const drift = [];
      for (const [id, tr] of tracked) {
        const row = payload.events ? payload.events[String(id)] : null;
        if (!Array.isArray(row)) {
          drift.push({ id, field: '<row>', expected: 'present', actual: 'missing', files: [...tr.files] });
          continue;
        }
        const extraPresent = EXTRA_EVENT_FIELDS.some((f) => hasOwn(tr.fields, f));
        const fields = Object.keys(tr.fields);
        if (extraPresent) for (const f of EXTRA_EVENT_FIELDS) if (!hasOwn(tr.fields, f)) fields.push(f);
        for (const f of fields) {
          const idx = F[f];
          if (idx === undefined) continue;
          const want = expectedCell(f, tr.fields[f]);
          const got = actualCell(f, row[idx]);
          if (want !== got) drift.push({ id, field: f, expected: want, actual: got, files: [...tr.files] });
        }
      }
      for (const [id, file] of removedIds) {
        if (payload.events && hasOwn(payload.events, String(id))) drift.push({ id, field: '<row>', expected: 'removed', actual: 'present', files: [file] });
      }
      if (drift.length) {
        const ids = uniqSorted(drift.map((d) => d.id));
        const sample = drift.slice(0, 4).map((d) => `${d.id}.${d.field} 期望 ${JSON.stringify(d.expected)} / 实际 ${JSON.stringify(d.actual)}`).join('；');
        add('P1', 'DATA_REBUILD_STALE', 'integrity', `生成数据 ${payloadRel} 与 manifest/overlay 重建结果不一致 ${drift.length} 处：${sample}`, { ids, files: [payloadRel, ...overlayFiles] });
      }
      if (payload && payload.world !== undefined && String(payload.world) !== String(worldId)) {
        add('P1', 'DATA_WORLD_MISMATCH', 'integrity', `生成数据 ${payloadRel} 的 world=${payload.world} 与 manifest id=${worldId} 不一致`, { files: [payloadRel] });
      }

      // 计数 / 根 / 行结构
      const finalIds = new Set(baseIds);
      for (const id of removedIds.keys()) finalIds.delete(id);
      for (const id of addCounts.keys()) if (!removedIds.has(id)) finalIds.add(id);
      const expectedCount = finalIds.size;
      if (world.events.size !== expectedCount) {
        add('P1', 'DATA_COUNT_MISMATCH', 'integrity', `合并事件数 ${world.events.size} ≠ 底本+新增 ${expectedCount}`, { files: [payloadRel, ...overlayFiles] });
      }
      if (!world.get(rootId)) add('P0', 'MISSING_ROOT', 'integrity', `缺少岁数根 ${rootId}`, { ids: [rootId] });
      if (!world.roots.length) add('P0', 'NO_ROOTS', 'integrity', '合并世界没有任何根事件（pid === id）');
      const badRows = [];
      for (const [id, row] of Object.entries(payload.events || {})) {
        if (!Array.isArray(row) || row.length < 45) badRows.push(Number(id));
      }
      if (badRows.length) add('P1', 'DATA_BAD_ROW', 'integrity', `事件紧凑行不足 45 列 ${badRows.length} 个`, { ids: badRows, files: [payloadRel] });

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
      // 目标缺失：overlay 覆盖事件为 P0（阻断），底本遗留聚合为 P1（--strict 才阻断）
      const jumpCovered = [...missingJump].filter((id) => overlayCovered.has(id));
      const jumpLegacy = [...missingJump].filter((id) => !overlayCovered.has(id));
      const choiceCovered = [...missingChoice].filter((id) => overlayCovered.has(id));
      const choiceLegacy = [...missingChoice].filter((id) => !overlayCovered.has(id));
      if (jumpCovered.length) add('P0', 'MISSING_JUMP_TARGET', 'integrity', `jump 指向不存在的事件 ${jumpCovered.length} 条`, { ids: jumpCovered, files: overlayFiles });
      if (choiceCovered.length) add('P0', 'MISSING_CHOICE_TARGET', 'integrity', `选项 yes/no 指向不存在的事件 ${choiceCovered.length} 条`, { ids: choiceCovered, files: overlayFiles });
      if (jumpLegacy.length) add('P1', 'MISSING_JUMP_TARGET_LEGACY', 'integrity', `底本遗留 jump 指向不存在的事件 ${jumpLegacy.length} 条（非 overlay 覆盖；聚合）`, { ids: jumpLegacy });
      if (choiceLegacy.length) add('P1', 'MISSING_CHOICE_TARGET_LEGACY', 'integrity', `底本遗留选项 yes/no 指向不存在的事件 ${choiceLegacy.length} 条（非 overlay 覆盖；聚合）`, { ids: choiceLegacy });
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
      const deadPoolsUnlisted = deadPools.filter((p) => !profile.deadPoolAllowlist.has(p.pid));
      const deadPoolsAllowlisted = deadPools.filter((p) => profile.deadPoolAllowlist.has(p.pid));
      if (deadPoolsUnlisted.length) {
        add('P2', 'DEAD_POOL', 'integrity', `死池（池内子事件全部 weight<1）${deadPoolsUnlisted.length} 个：${deadPoolsUnlisted.map((p) => `${p.pid}(${p.children})`).join('，')}${deadPoolsAllowlisted.length ? `（另有 ${deadPoolsAllowlisted.length} 个已在 profile 登记为底本遗留死池）` : ''}`, { ids: deadPoolsUnlisted.map((p) => p.pid) });
      }

      // overlay add 的 pid/parent 一致性
      const addPidSelfRoot = [];
      const addPidNotAncestor = [];
      const ancestorCache = new Map();
      for (const id of overlayAddIds) {
        const e = world.get(id);
        if (!e) continue;
        const pid = Number(e.pid);
        if (pid === id && id !== rootId) { addPidSelfRoot.push(id); continue; }
        if (pid === id || pid === rootId) continue;
        if (!world.get(pid)) continue;
        if (profile.addPidAncestorExempt.has(id)) continue;
        if (!reachFromAny(world, pid, ancestorCache).has(id)) addPidNotAncestor.push(id);
      }
      if (addPidSelfRoot.length) add('P1', 'ADD_PID_SELF_ROOT', 'integrity', `overlay add 以自身为 pid（意外新建人生根）${addPidSelfRoot.length} 条`, { ids: addPidSelfRoot, files: overlayFiles });
      if (addPidNotAncestor.length) add('P2', 'ADD_PID_NOT_ANCESTOR', 'integrity', `overlay add 的 pid 沿 jump/选项静态不可达该事件 ${addPidNotAncestor.length} 条`, { ids: addPidNotAncestor, files: overlayFiles });

      stats.data = {
        available: true, world: worldId,
        manifest: { id: manifest?.id || '', base: manifest?.events?.base || '', overlays: overlayPaths },
        baseEvents: baseEvents.length, overlayAdds: addCounts.size, overlayPatches: patchCounts.size,
        overlayCovered: overlayCovered.size, mergedEvents: world.events.size, expectedCount,
        roots: world.roots.length, rootPool: (world.pools.get(String(rootId)) || []).length,
        rootId, attributes: loaded.attrKeys, resources: loaded.resourceKeys,
        mechanicsScript: loaded.mechanicsScript,
        duplicateIds: baseDup.length + dupAdds.length + overlapBase.length + dupPatches.length,
        missingTargets: missingJump.size + missingChoice.size,
        missingTargetsOverlay: jumpCovered.length + choiceCovered.length,
        missingTargetsLegacy: jumpLegacy.length + choiceLegacy.length,
        badBranch: badBranch.length + badNumber.length + deadWindows.length + strayBranch.length + numberWithoutBranch.length,
        orphanPid: orphanPid.size, emptyContentActive: emptyActive.length, emptyContentIgnored: emptyIgnored.length,
        emptyContentIgnoredIds: uniqSorted(emptyIgnored),
        deadPools,
        deadPoolsAllowlisted: deadPoolsAllowlisted.map((p) => p.pid),
        patchFieldUnknown: patchFieldUnknown.length, patchIdChange: patchIdChange.length, patchFormatBad: patchFormatBad.length,
        addPidSelfRoot: addPidSelfRoot.length, addPidNotAncestor,
        rebuildDrift: drift.length,
        choiceNodes, targetsChecked, patches: patchCounts.size,
      };

      // ===== 可达性与权重 =====
      reachSet = computeReach(world, rootId);
      const reach = reachSet;
      const unreachAdds = [...overlayAddIds].filter((id) => !reach.has(id));
      const liveUnreachAdds = unreachAdds.filter((id) => (world.get(id)?.weight ?? 0) >= 1);
      const deadUnreachAdds = unreachAdds.filter((id) => (world.get(id)?.weight ?? 0) < 1);
      if (liveUnreachAdds.length) add('P1', 'UNREACHABLE_OVERLAY_ADD', 'reach', `overlay 新增事件从根池静态不可达（weight>=1）${liveUnreachAdds.length} 条`, { ids: liveUnreachAdds, files: overlayFiles });
      if (deadUnreachAdds.length) add('P2', 'DEAD_OVERLAY_ADD', 'reach', `overlay 新增事件 weight<1 且不可达（停用记录）${deadUnreachAdds.length} 条`, { ids: deadUnreachAdds, files: overlayFiles });

      const contentOnlyLeakIds = new Set((profile.legacyWeightLeakWaiver && profile.legacyWeightLeakWaiver.contentOnlyOverlayIds) || []);
      const coveredLeaks = []; const legacyLeaks = [];
      for (const e of world.events.values()) {
        const leak = weightLeakOf(world, e);
        if (!leak) continue;
        const row = { sourceId: Number(e.id), ...leak };
        if (overlayCovered.has(Number(e.id)) && !contentOnlyLeakIds.has(Number(e.id))) coveredLeaks.push(row); else legacyLeaks.push(row);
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
      const leakWaiver = profile.legacyWeightLeakWaiver;
      const leakWaived = !!leakWaiver && legacyLeaks.length === leakWaiver.count && legacyEnd.length === leakWaiver.endLeaks
        && (!leakWaiver.maxRatioPct || !topLegacy.length || Number((topLegacy[0].leakRatio * 100).toFixed(2)) <= leakWaiver.maxRatioPct);
      if (legacyLeaks.length && !leakWaived) {
        add('P2', 'WEIGHT_LEAK_LEGACY', 'reach',
          `底本遗留 ${legacyLeaks.length} 处 w999999 级优先分支可被最大 roll 越过（聚合；最大为 ${topLegacy[0].sourceId}→${topLegacy[0].chosenId} 约 ${(topLegacy[0].leakRatio * 100).toFixed(2)}%，其中 ${legacyEnd.length} 处最大 roll 落在 type=1/2 终止事件）${leakWaiver ? '；与 profile 登记的遗留基线不一致，需复核' : ''}`,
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
        legacyLeakWaived: leakWaived,
        legacyLeakWaiver: leakWaived ? { count: leakWaiver.count, endLeaks: leakWaiver.endLeaks, maxRatioPct: leakWaiver.maxRatioPct, rationale: leakWaiver.rationale } : null,
      };
      // 底本遗留占位事件（不可达且正文为“预留”）：profile 登记白名单后不再告警，未登记仍报 P2
      const placeholderIds = [];
      for (const e of world.events.values()) {
        const id = Number(e.id);
        if (reach.has(id)) continue;
        if (/[（(]预留[）)]|——预留/.test(String(e.content || ''))) placeholderIds.push(id);
      }
      const placeholderUnlisted = uniqSorted(placeholderIds.filter((id) => !profile.placeholderAllowlist.has(id)));
      const placeholderAllowlisted = uniqSorted(placeholderIds.filter((id) => profile.placeholderAllowlist.has(id)));
      if (placeholderUnlisted.length) {
        add('P2', 'PLACEHOLDER_UNREGISTERED', 'reach', `不可达的底本占位事件未在 profile 登记 ${placeholderUnlisted.length} 个：${fmtIds(placeholderUnlisted)}`, { ids: placeholderUnlisted });
      }
      stats.reach.placeholders = { allowlisted: placeholderAllowlisted, unlisted: placeholderUnlisted };

      // 底本正权重但静态不可达事件（仅 profile 开启审计时检查；从 payload 全部根出发的 BFS 口径；
      // 登记白名单并锁定基线，未登记或基线变化即报 P2）
      if (profile.unreachableBasePositiveAudit) {
        const allRootsReach = computeReachFromAllRoots(world);
        const unreachBasePositive = uniqSorted([...world.events.values()]
          .filter((e) => {
            const id = Number(e.id);
            return !overlayAddIds.has(id) && !allRootsReach.has(id) && (e.weight ?? 0) >= 1;
          })
          .map((e) => Number(e.id)));
        const baseAllow = profile.unreachableBasePositiveAllowlist;
        const unreachBaseUnlisted = unreachBasePositive.filter((id) => !baseAllow.has(id));
        const unreachBaseAllowlisted = unreachBasePositive.filter((id) => baseAllow.has(id));
        const unreachBaseStale = uniqSorted([...baseAllow.keys()].filter((id) => !unreachBasePositive.includes(id)));
        if (unreachBaseUnlisted.length) {
          add('P2', 'UNREACHABLE_BASE_POSITIVE', 'reach',
            `底本正权重事件从默认根池静态不可达且未在 profile 登记 ${unreachBaseUnlisted.length} 条：${fmtIds(unreachBaseUnlisted)}`,
            { ids: unreachBaseUnlisted });
        }
        if (unreachBaseStale.length) {
          add('P2', 'UNREACHABLE_BASE_POSITIVE_STALE', 'reach',
            `profile 登记的底本正权重不可达事件已变化（不再不可达或不存在）${unreachBaseStale.length} 条：${fmtIds(unreachBaseStale)}`,
            { ids: unreachBaseStale });
        }
        stats.reach.unreachableBasePositive = { allowlisted: unreachBaseAllowlisted, unlisted: unreachBaseUnlisted, stale: unreachBaseStale };
      }

      // 关键路线（静态部分；模拟到达数稍后填入）；没有路线的世界为空
      const routeRows = analyzeRoutes(world, reach, null, 0, null, profile.keyRoutes, rootId);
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
      const unobtainableUnlisted = unobtainableGates.filter((m) => !profile.markerGateAllowlist.has(m));
      const unobtainableAllowlisted = unobtainableGates.filter((m) => profile.markerGateAllowlist.has(m));
      if (unobtainableUnlisted.length) {
        const gateEvents = unobtainableUnlisted.map((m) => `${m}→${requires.get(m).slice(0, 4).join('/')}`).join('，');
        add('P2', 'MARKER_GATE_UNOBTAINABLE', 'markers',
          `事件前置标记既无事件授予也不在天赋表，对应门控事件实际不可满足：${gateEvents}${unobtainableAllowlisted.length ? `（另有 ${unobtainableAllowlisted.length} 个底本遗留门控已在 profile 登记）` : ''}`,
          { ids: unobtainableUnlisted });
      }
      const recordOnlyMarkers = profile.recordOnlyMarkers;
      const grantOnly = uniqSorted([...grants.keys()].filter((m) => !requires.has(m) && !removes.has(m)));
      const grantOnlyUnlisted = grantOnly.filter((m) => !recordOnlyMarkers.has(m));
      if (grantOnlyUnlisted.length) add('P2', 'MARKER_GRANT_ONLY', 'markers', `只授予、无事件读取且未登记为记录型标记 ${grantOnlyUnlisted.length} 个`, { ids: grantOnlyUnlisted });
      const unreachableGrantsAll = uniqSorted([...grants.keys()].filter((m) => grants.get(m).every((id) => !reach.has(id)) && !recordOnlyMarkers.has(m)));
      const unreachableGrants = unreachableGrantsAll.filter((m) => !profile.markerUnreachableGrantAllowlist.has(m));
      const unreachableGrantsAllowlisted = unreachableGrantsAll.filter((m) => profile.markerUnreachableGrantAllowlist.has(m));
      if (unreachableGrants.length) {
        add('P2', 'MARKER_UNREACHABLE_GRANT', 'markers',
          `标记仅在不可达事件中授予且未登记为记录型：${unreachableGrants.map((m) => `${m}→${grants.get(m).slice(0, 4).join('/')}`).join('，')}`,
          { ids: unreachableGrants });
      }
      const removesUngrantedAll = uniqSorted([...removes.keys()].filter((m) => !grants.has(m)));
      const removesUngranted = removesUngrantedAll.filter((m) => !profile.markerRemoveAllowlist.has(m));
      const removesUngrantedAllowlisted = removesUngrantedAll.filter((m) => profile.markerRemoveAllowlist.has(m));
      if (removesUngranted.length) add('P2', 'MARKER_REMOVE_UNGRANTED', 'markers', `deltalent 移除从未被事件授予的标记 ${removesUngranted.length} 个`, { ids: removesUngranted });
      const whitelistStale = uniqSorted([...recordOnlyMarkers].filter((m) => !grantOnly.includes(m)));
      if (whitelistStale.length) add('P2', 'MARKER_WHITELIST_STALE', 'markers', `记录型标记白名单含已不是“只授予不读取”的条目 ${whitelistStale.length} 个`, { ids: whitelistStale });
      stats.markers = {
        total: allMarkers.length, grants: grants.size, requires: requires.size, removes: removes.size,
        recordOnlyAllowlist: recordOnlyMarkers.size,
        recordOnlySeen: grantOnly.filter((m) => recordOnlyMarkers.has(m)).length,
        birthTalentGates: birthTalentGates.length, birthTalentGateIds: birthTalentGates,
        unobtainableGates, unobtainableAllowlisted, unobtainableUnlisted,
        grantOnlyUnlisted, unreachableGrants, unreachableGrantsAllowlisted,
        removesUngranted, removesUngrantedAllowlisted, whitelistStale,
      };

      // ===== 文本与数值一致性 =====
      const attrText = buildAttrText(world, profile);
      const ATTR_TOKEN_RE = attrTokenRegex(attrText);
      const ATTR_LABEL_ALT = attrLabelAlt(attrText);
      const BRACKET_RE = /[（(【〔]([^（）()【】〔〕]{1,80})[）)】〕]/g;
      const PUNCT_TOKENS = ['..', '，，', '。。', '？？', '！！'];
      const retiredTerms = profile.retiredTerms || [];
      const hardTypos = profile.hardTypos || [];
      const demonFrameRe = profile.demonFrameRe || null;
      const demonNegationRe = profile.demonNegationRe || null;
      const demonActiveRe = profile.demonActiveRe || null;
      const retiredHits = []; const typoHits = []; const mwFlagged = [];
      let mwEvents = 0; let bracketsChecked = 0; let bracketsSeparatorless = 0;
      let separatorlessMentions = 0; const separatorlessEvents = new Set();
      const legacyPunctuation = new Map(); let punctuationCoveredHits = 0;
      const coveredMismatch = []; const legacyMismatch = []; const legacyMismatchEvents = new Set();
      const optionMismatch = []; const optionLegacy = []; const optionLegacyEvents = new Set();
      const optionLegacyFalsePositives = new Set();
      let optionsChecked = 0; let optionsIntentional = 0;
      for (const e of world.events.values()) {
        const id = Number(e.id);
        const text = `${e.content || ''} ${e.yes || ''} ${e.no || ''}`;
        for (const term of retiredTerms) if (text.includes(term)) retiredHits.push([term, id]);
        for (const token of hardTypos) if (text.includes(token)) typoHits.push([token, id, 'hard']);
        if (profile.textHeuristics.typoDouble) {
          for (const token of ['的的', '了了']) {
            let idx = text.indexOf(token);
            while (idx >= 0) {
              const prev = idx > 0 ? text[idx - 1] : '';
              const legit = (token === '的的' && prev === '目') || (token === '了了' && text.slice(idx, idx + 4) === '了了分明');
              if (!legit) { typoHits.push([token, id, 'double']); break; }
              idx = text.indexOf(token, idx + token.length);
            }
          }
        }
        if (profile.textHeuristics.typoPunctuation) {
          for (const token of PUNCT_TOKENS) {
            const count = text.split(token).length - 1;
            if (!count) continue;
            if (overlayCovered.has(id)) { punctuationCoveredHits += count; typoHits.push([token, id, 'punct']); }
            else {
              let row = legacyPunctuation.get(token);
              if (!row) { row = { mentions: 0, events: new Set() }; legacyPunctuation.set(token, row); }
              row.mentions += count; row.events.add(id);
            }
          }
        }
        if (profile.textHeuristics.demon && text.includes('魔王')) {
          mwEvents += 1;
          for (const clause of text.split(/[。！？；\n]/)) {
            if (!clause.includes('魔王')) continue;
            const m = demonActiveRe.exec(clause);
            if (!m) continue;
            if (demonFrameRe && demonFrameRe.test(clause)) continue;
            if (demonNegationRe && demonNegationRe.test(clause)) continue;
            mwFlagged.push([id, clause.trim().slice(0, 80)]);
            break;
          }
        }
        // 括号奖励文案 ↔ 数值字段（支持全角括号/全角正负号）
        if (ATTR_TOKEN_RE) {
          const normalized = String(e.content || '').replace(/＋/g, '+').replace(/－/g, '-');
          for (const match of normalized.matchAll(BRACKET_RE)) {
            const parsed = parseBracketAttrTokens(match[1], ATTR_TOKEN_RE, ATTR_LABEL_ALT);
            if (!parsed) continue;
            bracketsChecked += 1;
            if (parsed.separatorless) {
              bracketsSeparatorless += 1;
              separatorlessEvents.add(id);
              separatorlessMentions += parsed.tokens.length;
            }
            const expected = {};
            for (const token of parsed.tokens) {
              const key = attrText[token.label];
              if (!key) continue;
              expected[key] = (expected[key] || 0) + token.delta;
            }
            for (const [key, want] of Object.entries(expected)) {
              const got = effectiveDelta(e, key);
              if (got !== want) {
                if (overlayCovered.has(id)) coveredMismatch.push({ id, text: match[0], key, want, got });
                else { legacyMismatch.push({ id, text: match[0], key, want, got }); legacyMismatchEvents.add(id); }
              }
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
          for (const rule of profile.optionLabelRules) {
            if (rule.test(label, tid)) problems.push(rule.message(tid, label));
          }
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
            if (profile.intentionalOptionCases.has(id)) { optionsIntentional += 1; continue; }
            optionMismatch.push({ id, kind, label, targetId: tid, problems });
          } else if (profile.legacyOptionLabelFalsePositives.has(id)) {
            optionLegacyFalsePositives.add(id);
          } else {
            optionLegacy.push({ id, kind, label, targetId: tid, problems });
            optionLegacyEvents.add(id);
          }
        }
      }
      for (const term of retiredTerms) {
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
        add('P2', 'TYPO', 'text', `疑似错字/重复虚词/重复标点「${token}」${ids.length} 条事件`, { ids });
      }
      if (coveredMismatch.length) {
        add('P1', 'BRACKET_MISMATCH', 'text',
          `overlay 覆盖事件的括号奖励文案与数值字段不一致 ${coveredMismatch.length} 处：${coveredMismatch.slice(0, 4).map((m) => `${m.id} ${m.text}→${m.key} 文案${m.want}/字段${m.got}`).join('；')}`,
          { ids: coveredMismatch.map((m) => m.id), files: overlayFiles });
      }
      const bracketWaiver = profile.legacyBracketMismatchWaiver;
      const bracketWaived = !!bracketWaiver
        && legacyMismatch.length === bracketWaiver.mismatches
        && legacyMismatchEvents.size === bracketWaiver.events
        && (bracketWaiver.separatorlessEvents == null || separatorlessEvents.size === bracketWaiver.separatorlessEvents)
        && (bracketWaiver.separatorlessMentions == null || separatorlessMentions === bracketWaiver.separatorlessMentions);
      if (legacyMismatch.length && !bracketWaived) {
        add('P2', 'BRACKET_MISMATCH_LEGACY', 'text',
          `底本遗留括号奖励文案与数值字段不一致 ${legacyMismatch.length} 处 / ${legacyMismatchEvents.size} 条事件（聚合；overlay 未覆盖，历史底本口径）${bracketWaiver ? '；与 profile 登记的遗留基线不一致，需复核' : ''}`,
          { ids: [...legacyMismatchEvents].slice(0, 12) });
      }
      // 重复标点（仅启用 typoPunctuation 的 profile）：overlay 覆盖事件进 TYPO；底本遗留按基线豁免
      const punctWaiver = profile.legacyPunctuationWaiver;
      const punctByToken = {}; const punctAllEvents = new Set(); let punctLegacyMentions = 0;
      for (const token of PUNCT_TOKENS) {
        const row = legacyPunctuation.get(token);
        if (!row) continue;
        punctByToken[token] = { events: row.events.size, mentions: row.mentions };
        punctLegacyMentions += row.mentions;
        for (const id of row.events) punctAllEvents.add(id);
      }
      const punctLegacyEvents = punctAllEvents.size;
      let punctWaived = false;
      if (profile.textHeuristics.typoPunctuation) {
        const expected = (punctWaiver && punctWaiver.byToken) || {};
        const tokens = new Set([...Object.keys(expected), ...Object.keys(punctByToken)]);
        const match = !!punctWaiver
          && punctLegacyEvents === punctWaiver.events
          && punctLegacyMentions === punctWaiver.totalMentions
          && [...tokens].every((t) => (expected[t]?.events || 0) === (punctByToken[t]?.events || 0) && (expected[t]?.mentions || 0) === (punctByToken[t]?.mentions || 0));
        punctWaived = match;
        if (punctLegacyEvents && !match) {
          add('P2', 'PUNCTUATION_LEGACY', 'text',
            `底本遗留重复标点 ${punctLegacyEvents} 条事件 / ${punctLegacyMentions} 处（聚合；overlay 未覆盖，历史底本口径）${punctWaiver ? '；与 profile 登记的遗留基线不一致，需复核' : ''}`,
            { ids: uniqSorted([...punctAllEvents]).slice(0, 12) });
        }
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
        choiceNodes, choiceTargets: choiceTargets.length, bracketsChecked, bracketsSeparatorless,
        coveredMismatch: coveredMismatch.length, legacyMismatch: legacyMismatch.length, legacyMismatchEvents: legacyMismatchEvents.size,
        legacyMismatchWaived: bracketWaived,
        legacyMismatchWaiver: bracketWaived ? {
          events: bracketWaiver.events, mismatches: bracketWaiver.mismatches,
          separatorlessEvents: bracketWaiver.separatorlessEvents, separatorlessMentions: bracketWaiver.separatorlessMentions,
          rationale: bracketWaiver.rationale,
        } : null,
        punctuation: {
          coveredHits: punctuationCoveredHits,
          legacyEvents: punctLegacyEvents, legacyMentions: punctLegacyMentions, byToken: punctByToken,
          legacyWaived: punctWaived,
          legacyWaiver: punctWaived ? { events: punctWaiver.events, totalMentions: punctWaiver.totalMentions, byToken: punctWaiver.byToken, rationale: punctWaiver.rationale } : null,
        },
        legacyPunctuationWaived: punctWaived,
      };
      stats.semantics = {
        options: {
          checked: optionsChecked, mismatches: optionMismatch.length, legacyMismatches: optionLegacy.length, legacyEvents: optionLegacyEvents.size,
          legacyVerifiedFalsePositives: [...optionLegacyFalsePositives].sort((a, b) => a - b),
          legacyVerifiedFalsePositiveReasons: Object.fromEntries([...optionLegacyFalsePositives].sort((a, b) => a - b).map((id) => [id, profile.legacyOptionLabelFalsePositives.get(id)])),
          intentionalExempt: optionsIntentional, intentionalCases: [...profile.intentionalOptionCases.keys()],
          samples: optionMismatch.slice(0, 6),
        },
        rewards: { bracketsChecked, coveredMismatch: coveredMismatch.length, legacyMismatch: legacyMismatch.length },
        patches: { fieldUnknown: patchFieldUnknown.length, idChange: patchIdChange.length, formatBad: patchFormatBad.length },
        pid: { addSelfRoot: addPidSelfRoot.length, addNotAncestor: addPidNotAncestor.length, ancestorExempt: [...profile.addPidAncestorExempt.keys()] },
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
          const d = effectiveDelta(e, k);
          if (e.weight >= 1) {
            if (d > 0) { attrStats[k].posCount += 1; attrStats[k].posSum += d; }
            else if (d < 0) { attrStats[k].negCount += 1; attrStats[k].negSum += d; }
            if (Math.abs(d) > 10) attrStats[k].top.push([id, d]);
            // lick 的 ±100/200 是体力消耗/恢复设计；只检查非 lick 的 |Δ|>20。
            if (k !== 'lick' && Math.abs(d) > 20) outliers.push({ id, key: k, delta: d });
            if (ATTR_KEYS.includes(k)) {
              if (e.isForByKey(k) > -100000) gateStats[k].is += 1;
              if (e.lessForByKey(k) < 100000) gateStats[k].less += 1;
            }
            const gmin = typeof e.attrGateMin === 'function' ? e.attrGateMin(k) : null;
            const gmax = typeof e.attrGateMax === 'function' ? e.attrGateMax(k) : null;
            if (gmin !== null) gateStats[k].is += 1;
            if (gmax !== null) gateStats[k].less += 1;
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
      // 寿限门槛单调性（仅当 profile 声明了寿限门槛设计）
      let lifespanThresholds = { generic: [], discipline: [] };
      if (profile.balance.lifespanThresholds) {
        const lt = profile.balance.lifespanThresholds(world);
        lifespanThresholds = { generic: lt.generic, discipline: lt.discipline };
        if (lt.issues.length) add('P2', 'LIFESPAN_THRESHOLD_ORDER', 'balance', `寿限门槛未随年龄严格递增：${lt.issues.join('；')}`, { ids: lt.ids });
      }
      // 战斗模板胜/负门槛一致性
      const combatIssues = combatGateIssues(world);
      if (combatIssues.issues.length) {
        add('P1', 'COMBAT_GATE_MISMATCH', 'balance',
          `战斗动作的胜/负结果属性键或阈值不一致 ${combatIssues.issues.length} 处：${combatIssues.issues.slice(0, 4).map((x) => `${x.actionId} ${x.reason}`).join('；')}`,
          { ids: combatIssues.issues.flatMap((x) => x.ids || [x.actionId]) });
      }
      const staticClaims = profile.balance.staticClaims ? profile.balance.staticClaims(world) : [];
      stats.balance = {
        attributes: attrStats,
        gates: gateStats,
        outliers: outliers.length,
        age: {
          exactYearDistinct: exactYears.size, windowEvents: windows.length,
          unionCovered: unionYears.length, totalYears: MAX_YEAR + 1,
          uncovered: compressRanges(uncoveredYears), uncoveredCount: uncoveredYears.length,
        },
        lifespanThresholds,
        combatGateConsistency: { actionsChecked: combatIssues.actionsChecked, issues: combatIssues.issues.length },
        claims: { staticChecked: staticClaims.length, measuredChecked: 0, staticMismatches: staticClaims.filter((c) => !c.ok), measuredMismatches: [], mismatches: staticClaims.filter((c) => !c.ok).length },
      };

      // ===== 模拟 =====
      simulation = simulateGeneric(world, Session, { seeds: simSeeds, mode: scenarioMode, variant: 'natural', overlayAddIds, collect: true, policy: simPolicy, rootId });
      const simExtras = summarizeExtrasGeneric(simulation, simPolicy, world);
      const visitedLives = simulation._visitedLives;
      // 无主修 500 种子（仅在默认 natural 场景且 --seeds>=500 时重跑，用于核对实测声明与通用寿限门）
      let noSchool = null;
      if (scenarioName === 'natural' && simSeeds >= 500) {
        noSchool = simulateGeneric(world, Session, { seeds: 500, mode: 'noschool', variant: 'natural', overlayAddIds, collect: true, policy: profile.sim, rootId });
      }
      const routeRowsSim = analyzeRoutes(world, reach, visitedLives, simSeeds, noSchool ? noSchool._visitedLives : null, profile.keyRoutes, rootId);
      stats.probability = { routes: routeRowsSim };
      stats.reach.routes = routeRowsSim.map((r) => ({ id: r.id, title: r.title, reachable: `${r.reachable}/${r.total}`, simLivesVisited: r.simLivesVisited, simCoverage: r.simCoverage }));
      // 稀有路线未抽样只对 natural/noschool 的统一口径有意义；contract200/firestone-* 等命名场景
      // 跳过通用无主修运行，不能据此判定通用寿限门不可达（场景可显式 rareRouteCheck: true 覆盖）。
      const rareRouteRelevant = scenarioName === 'natural' || scenarioName === 'noschool' || scenario.rareRouteCheck === true;
      if (simSeeds >= 500 && rareRouteRelevant) {
        for (const r of routeRowsSim) {
          if (r.reachable === r.total && r.simLivesVisited === 0) add('P2', 'RARE_ROUTE_UNSAMPLED', 'reach', `关键路线「${r.title}」静态可达但 ${simSeeds} 个${scenarioName === 'noschool' ? '无主修' : '自然'}种子 0 次到达`, { ids: r.ids });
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
      const boundarySeeds = Math.min(simSeeds, 40);
      const boundaryRows = [];
      for (const variant of ['maxroll', 'minroll', 'alt']) {
        const b = simulateGeneric(world, Session, { seeds: boundarySeeds, mode: scenarioMode, variant, overlayAddIds, collect: false, policy: simPolicy, rootId });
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
      const noSchoolSummary = noSchool ? { seeds: noSchool.seeds, finished: noSchool.finished, reached330: noSchool.reached330, earlyEnded: noSchool.earlyEnded } : null;
      const balanceExtras = {
        lifespan,
        combat: simExtras.combat,
        growthByBand: simExtras.growth,
        topGrowthEvents: simExtras.topGrowthEvents,
        attrAtAge: simExtras.attrAtAge,
        noSchool: noSchoolSummary,
      };
      // 寿限比例异常（仅 --seeds>=200 且有足够样本时）：某关 0% 通过或 100% 通过
      // 命名场景可声明 combatThresholdCheck:false（例如缺少初始武技属性的契约转修路线），
      // 此时仍保留寿限比例检查，只跳过“战斗门槛高于实测最大属性”的场景特有告警。
      const combatThresholdCheck = scenario.combatThresholdCheck !== false;
      if (simSeeds >= 200) {
        const odd = [];
        for (const g of (profile.sim.lifespanGates || [])) {
          const row = lifespan[g.id];
          if (!row || row.visited < 20) continue;
          const rate = row.pass / row.visited;
          if (rate === 0 || rate === 1) odd.push(`${g.id} 通过率 ${(rate * 100).toFixed(0)}%（${row.pass}/${row.visited}）`);
        }
        if (odd.length) add('P2', 'LIFESPAN_RATE_OUTLIER', 'balance', `寿限门通过率极端（0% 或 100%，门槛可能失效或不可达）：${odd.join('；')}`);
        // 战斗门槛 vs 实测触发年龄属性最大值
        const unreachableCombat = [];
        if (combatThresholdCheck) for (const scene of (profile.sim.combatScenes || [])) {
          const c = simExtras.combat[scene.id];
          if (!c || !c.entered) continue;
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
      // POWER-SYSTEM / profile 声明核对；额外命名场景（contract200/firestone-*）仅在 full natural 下按声明重跑
      let measuredClaims = [];
      if (scenarioName === 'natural' && simSeeds >= 500 && profile.balance.measuredClaims) {
        const claimScenarios = {};
        for (const entry of (profile.balance.claimScenarios || [])) {
          const name = typeof entry === 'string' ? entry : entry.name;
          const def = scenarios[name] || (profile.balance.claimScenarioDefs || {})[name] || (typeof entry === 'object' ? entry : null);
          if (!def) continue;
          const cSeeds = def.seeds != null ? def.seeds : 500;
          const cPolicy = scenarios[name]
            ? (policyForScenario(profile.sim, name) || profile.sim)
            : { ...profile.sim, overrides: scenarioOverrides(profile.sim.overrides, def) };
          const cSim = simulateGeneric(world, Session, { seeds: cSeeds, mode: def.mode || 'natural', variant: 'natural', overlayAddIds, collect: true, policy: cPolicy, rootId, allocation: def.allocation || null });
          claimScenarios[name] = { seeds: cSeeds, mode: def.mode || 'natural', sim: cSim, extras: summarizeExtrasGeneric(cSim, cPolicy, world) };
        }
        measuredClaims = profile.balance.measuredClaims(world, simulation, noSchool, claimScenarios);
      }
      const staticMismatches = staticClaims.filter((c) => !c.ok);
      const measuredMismatches = measuredClaims.filter((c) => !c.ok);
      const allMismatches = [...staticMismatches, ...measuredMismatches];
      if (allMismatches.length) {
        const sample = allMismatches.slice(0, 5).map((c) => `${c.claim}（声明 ${c.claimed ?? 'n/a'} / 实际 ${c.actual}）`).join('；');
        const claimFiles = profile.balance.claimFiles || [];
        add('P2', 'POWER_CLAIM_MISMATCH', 'balance', `POWER-SYSTEM.md 数值声明与数据/模拟不一致 ${allMismatches.length} 处：${sample}`, { files: claimFiles });
      }
      stats.balance.lifespan = lifespan;
      stats.balance.combat = simExtras.combat;
      stats.balance.growthByBand = simExtras.growth;
      stats.balance.topGrowthEvents = simExtras.topGrowthEvents;
      stats.balance.attrAtAge = simExtras.attrAtAge;
      stats.balance.progression = profile.balance.progressionSummary ? profile.balance.progressionSummary(simExtras, noSchoolSummary) : null;
      stats.balance.claims = {
        staticChecked: staticClaims.length, measuredChecked: measuredClaims.length,
        staticMismatches: staticMismatches.length, measuredMismatches: measuredMismatches.length,
        mismatches: allMismatches.length,
        staticDetails: staticMismatches,
        measuredDetails: measuredMismatches,
        measuredClaims: measuredClaims.map((c) => ({ claim: c.claim, claimed: c.claimed, actual: c.actual, ok: c.ok })),
        measuredTolerance: 'deterministic fixed seeds: count/value exact, rate |Δ|<=0.05pp',
        measuredSkippedReason: profile.balance.measuredSkippedReason ? profile.balance.measuredSkippedReason(simSeeds) : null,
      };
      // 清理内部字段，保持 JSON 输出稳定
      delete simulation._visitedLives; delete simulation._visitsTotal; delete simulation._extras; delete simulation._world;
      if (noSchool) { delete noSchool._visitedLives; delete noSchool._visitsTotal; delete noSchool._extras; delete noSchool._world; }
      if (stats.balance.progression) {
        stats.balance.progression.noSchool = noSchool ? { seeds: noSchool.seeds, finished: noSchool.finished, reached330: noSchool.reached330, earlyEnded: noSchool.earlyEnded, earlyTeen: noSchool.earlyTeen, pseudoEvents: noSchool.pseudoEvents } : null;
      }
    }
  } catch (e) {
    add('P0', 'LOAD_ERROR', 'integrity', `加载/审查 ${worldId} 世界失败: ${e.message}`);
  }

  // ===== 文档漂移（即使世界加载失败也尽量查文档 ID/链接） =====
  try {
    const regionDir = profile.docsDir ? path.join(ROOT, profile.docsDir) : null;
    const docFiles = regionDir && fs.existsSync(regionDir) ? fs.readdirSync(regionDir).filter((f) => f.endsWith('.md')).sort() : [];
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
      add('P2', 'DOC_MISSING_ID', 'docs', `${file} 引用的 7 位事件 ID 不存在于合并世界 ${ids.length} 个`, { ids, files: [`${profile.docsDir}/${file}`] });
    }
    const byLink = new Map();
    for (const { file, target } of brokenLinks) { if (!byLink.has(file)) byLink.set(file, []); byLink.get(file).push(target); }
    for (const [file, targets] of byLink) {
      add('P2', 'DOC_BROKEN_LINK', 'docs', `${file} 存在失效相对链接 ${targets.length} 个：${targets.slice(0, 5).join('，')}`, { files: [file] });
    }
    // HANDOVER HEAD / origin-main 声明与实际 git 状态（兼容旧 `HEAD == origin/main == sha` 与现行
    // "`origin/main` is `sha`; local `HEAD` is ..." 两种写法；只校验文档里明确写出的 7-40 位 sha 声明）
    let headClaim = '';
    let originClaim = '';
    const handoverPath = path.join(ROOT, 'docs', 'HANDOVER.md');
    if (git.head && fs.existsSync(handoverPath)) {
      const handover = fs.readFileSync(handoverPath, 'utf8');
      const claims = parseHandoverHeadClaims(handover);
      headClaim = claims.headClaim;
      originClaim = claims.originClaim;
      const headOk = !headClaim || git.head.startsWith(headClaim) || headClaim.startsWith(git.head.slice(0, headClaim.length));
      const originOk = !originClaim || !git.originMain || git.originMain.startsWith(originClaim) || originClaim.startsWith(git.originMain.slice(0, originClaim.length));
      if (!headOk || !originOk) {
        const parts = [];
        if (headClaim) parts.push(`HEAD=${headClaim}`);
        if (originClaim) parts.push(`origin/main=${originClaim}`);
        add('P2', 'DOC_HEAD_STALE', 'docs',
          `docs/HANDOVER.md 声明的 ${parts.join('、')} 与实际不符（实际 HEAD=${shortSha(git.head)}、origin/main=${shortSha(git.originMain) || '未知'}）`,
          { files: ['docs/HANDOVER.md'] });
      }
    }
    stats.docs = {
      files: docFiles.length, citedIds: cited, missingIds: missingDocs.length,
      linksChecked, brokenLinks: brokenLinks.length,
      headClaim, originClaim, head: git.head, originMain: git.originMain,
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
  const scenarioList = Object.entries(scenarios).map(([name, def]) => ({
    name, description: def.description || '', mode: def.mode || 'natural', seeds: def.seeds != null ? def.seeds : null,
    default: name === 'natural',
  }));
  return {
    schema: REPORT_SCHEMA,
    schemaVersion: REPORT_SCHEMA_VERSION,
    tool: 'audit_world',
    version: TOOL_VERSION,
    profile: profile.id,
    profileSource: profile.profileSource || 'builtin:generic',
    profileFallback: !!profile.genericFallback,
    mode: opts.full ? 'full' : 'fast',
    world: worldId,
    head: git.head || null,
    originMain: git.originMain || null,
    options: { world: worldId, rootId: opts.rootId != null ? opts.rootId : null, seeds: simSeeds, strict: opts.strict, json: opts.format === 'json', format: opts.format, out: opts.out, full: opts.full, scenario: opts.scenario || null },
    scenario: { name: scenarioName, description: scenario.description || '', mode: scenarioMode, seeds: simSeeds, requested: opts.scenario || null },
    scenarios: scenarioList,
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
}

// ---- 报告渲染 ----
function sectionStatLine(id, result) {
  const s = result.stats || {}; const sim = result.simulation;
  switch (id) {
    case 'integrity': {
      const d = s.data || {};
      if (!d.available) return d.reason ? `未审查事件：${d.reason}` : '';
      if (!d.mergedEvents) return '';
      return `事件 ${d.mergedEvents}（底本 ${d.baseEvents} + 新增 ${d.overlayAdds}，patch ${d.overlayPatches}）｜根 ${d.roots}（根池 ${d.rootPool}）｜重复 ID ${d.duplicateIds}｜缺失目标 ${d.missingTargets}（overlay ${d.missingTargetsOverlay ?? 0} / 底本遗留 ${d.missingTargetsLegacy ?? 0}）｜空正文有效 ${d.emptyContentActive}（忽略 w0/死池 ${d.emptyContentIgnored}）｜死池 ${d.deadPools?.length || 0}｜孤儿 pid ${d.orphanPid}｜patch 未知字段 ${d.patchFieldUnknown || 0}｜重建漂移 ${d.rebuildDrift || 0}`;
    }
    case 'reach': {
      const r = s.reach || {};
      if (!r.total) return '';
      return `静态可达 ${r.reachable}/${r.total}（未达 ${r.unreachableTotal}，多为底本遗留/停用）｜overlay add 不可达 ${r.unreachableOverlayAdds}/${r.overlayAdds}｜权重最大 roll 漏出：overlay ${r.coveredLeaks} 处、底本遗留 ${r.legacyLeaks} 处（聚合）｜INT_MAX 最大 roll 边界 ${r.maxRollBoundaryChecked - r.maxRollBoundaryFailed}/${r.maxRollBoundaryChecked} 通过`;
    }
    case 'markers': {
      const m = s.markers || {};
      if (!m.total) return '';
      return `标记 ${m.total}｜只授予 ${m.recordOnlySeen}（记录型白名单 ${m.recordOnlyAllowlist}）｜出生天赋门槛 ${m.birthTalentGates}｜无来源门槛 ${m.unobtainableGates?.length || 0}${m.unobtainableGates?.length ? '（' + m.unobtainableGates.join('/') + '）' : ''}｜移除未授予 ${m.removesUngranted?.length || 0}`;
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
      if (!d.files && !d.headClaim) return '';
      return `文档 ${d.files} 份｜引用 7 位 ID ${d.citedIds} 次（缺失 ${d.missingIds}）｜相对链接 ${d.linksChecked}（断链 ${d.brokenLinks}）｜HANDOVER HEAD 声明 ${d.headClaim || '无'}（实际 HEAD ${shortSha(d.head) || '未知'} / origin/main ${shortSha(d.originMain) || '未知'}）`;
    }
    default: return '';
  }
}

export function renderText(result, profile = null) {
  const lines = [];
  const legacy = profile && profile.legacyTool;
  if (legacy) lines.push(`${profile.displayName}辅助审查 v${result.version}（${profile.legacyTool}，mode=${result.mode || 'fast'}）`);
  else lines.push(`通用世界辅助审查 v${result.version}（audit_world，world=${result.world}，mode=${result.mode || 'fast'}）`);
  lines.push(`HEAD: ${shortSha(result.head) || '未知'}｜origin/main: ${shortSha(result.originMain) || '未知'}｜seeds=${result.options.seeds}｜strict=${result.options.strict}${result.options.scenario ? `｜scenario=${result.options.scenario}` : ''}`);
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

export function renderMarkdown(result, profile = null) {
  const lines = [];
  const legacy = profile && profile.legacyTool;
  if (legacy) lines.push(`# ${profile.reportTitle}（${profile.legacyTool} v${result.version}）`);
  else lines.push(`# ${profile && profile.displayName ? profile.displayName : result.world}辅助审查报告（audit_world v${result.version}，world=${result.world}）`);
  lines.push('');
  lines.push(`- HEAD：\`${shortSha(result.head) || '未知'}\`｜origin/main：\`${shortSha(result.originMain) || '未知'}\``);
  lines.push(`- 选项：world=\`${result.world}\`，mode=\`${result.mode || 'fast'}\`，seeds=\`${result.options.seeds}\`，strict=\`${result.options.strict}\`${result.options.scenario ? `，scenario=\`${result.options.scenario}\`` : ''}`);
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
  const gates = (profile && profile.sim && profile.sim.lifespanGates) || [];
  const scenes = (profile && profile.sim && profile.sim.combatScenes) || [];
  if (b && b.lifespan && gates.length) {
    lines.push('## 寿限门实测（统一口径模拟）');
    lines.push('');
    lines.push('| 门 | 到达 | 达标 | 付代价 | 交棒 | 其他 | 达标率 |');
    lines.push('| --- | ---: | ---: | ---: | ---: | ---: | ---: |');
    for (const g of gates) {
      const row = b.lifespan[g.id];
      if (!row) continue;
      lines.push(`| ${g.id} | ${row.visited} | ${row.pass} | ${row.pay} | ${row.retire} | ${row.other} | ${row.visited ? ((row.pass / row.visited) * 100).toFixed(1) + '%' : '—'} |`);
    }
    lines.push('');
  }
  if (b && b.combat && scenes.length) {
    lines.push('## 战斗入口实测（触发年龄属性分布与门槛通过率）');
    lines.push('');
    lines.push('| 场景 | 触发 | 强攻通过 | 稳守通过 | 能赢姿态胜率 | phy 分布 |');
    lines.push('| --- | ---: | ---: | ---: | ---: | --- |');
    for (const scene of scenes) {
      const c = b.combat[scene.id];
      if (!c) continue;
      const phy = c.attrs.phy ? `${c.attrs.phy.min}–${c.attrs.phy.max}（中位 ${c.attrs.phy.median}）` : '—';
      lines.push(`| ${c.name} | ${c.entered} | ${c.atkPct === null ? '—' : c.atkPct + '%'} | ${c.defPct === null ? '—' : c.defPct + '%'} | ${c.winPct === null ? '—' : c.winPct + '%'} | ${phy} |`);
    }
    lines.push('');
  }
  if (b && b.claims && (b.claims.staticChecked > 0 || b.claims.measuredChecked > 0)) {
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

/** E2 delta: effects map (custom/legacy attrs) + legacy compact row delta. */
function effectiveDelta(rec, key) {
  let d = 0;
  const fx = rec && rec.effects;
  if (fx && typeof fx === 'object' && hasOwn(fx, key)) d += toIntLoose(fx[key], 0);
  if (ATTR_KEYS.includes(key)) d += rec.deltaByKey(key);
  return d;
}

// ---- 入口 ----
export function main(argv = process.argv.slice(2), opts = {}) {
  const legacy = !!opts.legacy;
  let parsed;
  try {
    parsed = parseArgs(argv, { world: opts.world || 'magic' });
  } catch (e) {
    process.stderr.write(e.message + '\n\n' + usage({ legacy }) + '\n');
    process.exitCode = 2;
    return;
  }
  if (parsed.help) {
    process.stdout.write(usage({ legacy }) + '\n');
    process.exitCode = 0;
    return;
  }
  if (!fs.existsSync(path.join(ROOT, 'content', 'worlds', `${parsed.world}.json`))) {
    process.stderr.write(`找不到世界 manifest: content/worlds/${parsed.world}.json\n`);
    process.exitCode = 2;
    return;
  }
  {
    const profile = normalizeProfile(getProfile(parsed.world), parsed.world);
    const scenarios = profile.sim.scenarios || BASE_SCENARIOS;
    if (parsed.scenario && !scenarios[parsed.scenario]) {
      process.stderr.write(`未知场景 --scenario ${parsed.scenario}（world=${parsed.world} 可用：${Object.keys(scenarios).join(', ')}）\n`);
      process.exitCode = 2;
      return;
    }
  }
  let result;
  try {
    result = opts.transform ? opts.transform(audit(parsed), parsed) : audit(parsed);
  } catch (e) {
    process.stderr.write(`审查内部异常: ${e && e.stack ? e.stack : e}\n`);
    process.exitCode = 3;
    return;
  }
  const baseProfile = normalizeProfile(getProfile(result.world), result.world);
  const profile = legacy ? baseProfile : { ...baseProfile, legacyTool: null, reportTitle: null };
  if (parsed.out) {
    try {
      fs.mkdirSync(parsed.out, { recursive: true });
      fs.writeFileSync(path.join(parsed.out, 'report.json'), JSON.stringify(result, null, 2) + '\n', 'utf8');
      fs.writeFileSync(path.join(parsed.out, 'report.md'), renderMarkdown(result, profile) + '\n', 'utf8');
      process.stderr.write(`已写入 ${path.join(parsed.out, 'report.json')} 与 ${path.join(parsed.out, 'report.md')}\n`);
    } catch (e) {
      process.stderr.write(`写入 --out 失败: ${e.message}\n`);
      process.exitCode = 2;
      return;
    }
  }
  if (parsed.format === 'json') process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  else if (parsed.format === 'markdown') process.stdout.write(renderMarkdown(result, profile) + '\n');
  else process.stdout.write(renderText(result, profile) + '\n');
  process.exitCode = result.summary.exitCode;
}

export { ROOT, TOOL_VERSION, REPORT_SCHEMA, REPORT_SCHEMA_VERSION, FAST_SEEDS, FULL_SEEDS, SECTIONS };
export { loadWorldById, readWorldRegistry };

/**
 * Parse HANDOVER git-state claims.
 * - legacy: `HEAD == origin/main == <sha>` claims both HEAD and origin/main
 * - current: `` `origin/main` is `<sha>` `` and/or `` local `HEAD` is `<sha>` `` (only literal shas are claims;
 *   prose such as "local HEAD is the round-8 audit-fix commit" is intentionally not a sha claim)
 */
export function parseHandoverHeadClaims(text) {
  const t = String(text || '');
  const legacy = /HEAD\s*==\s*origin\/main\s*==\s*`?([0-9a-f]{7,40})`?/.exec(t);
  if (legacy) return { headClaim: legacy[1], originClaim: legacy[1] };
  const om = /`?origin\/main`?\s*(?:is|==|=)\s*`?([0-9a-f]{7,40})`?/i.exec(t);
  const hm = /`?local\s+`?HEAD`?`?\s*(?:is|==|=)\s*(?:commit\s+)?`?([0-9a-f]{7,40})`?/i.exec(t);
  return { headClaim: hm ? hm[1] : '', originClaim: om ? om[1] : '' };
}

const IS_MAIN = (() => {
  try {
    return !!process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
  } catch (e) {
    return false;
  }
})();
if (IS_MAIN) main();
