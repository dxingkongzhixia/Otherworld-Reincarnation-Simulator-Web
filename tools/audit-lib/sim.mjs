/**
 * tools/audit-lib/sim.mjs
 *
 * Generic unified-policy simulator shared by tools/audit_world.mjs (generic audit) and the
 * legacy wrapper tools/audit_magic_world.mjs. It runs on the real engine `Session` loaded from
 * `web/core/engine/engine-core.js` (so E2 attributes/resources/gates and default mechanics behave
 * exactly like the page), and mirrors the same loop/statistics in `tools/audit-sim-rs/`.
 *
 * A world profile supplies its simulation policy via `opts.policy` (see tools/audit-profiles/).
 * Worlds without a profile use the generic policy: no choice overrides, no lifespan gates /
 * combat scenes, no temporary-marker residue list, no magic-specific progression counters.
 */
import { ATTR_KEYS } from './constants.mjs';

export const ROOT_ID = 1000001;
export const MAX_SIM_STEPS = 6000;
export const MAX_YEAR = 330;
export const AGE_BANDS = [[0, 15], [16, 47], [48, 65], [66, 110], [111, 180], [181, 250], [251, 330]];
export const AGE_SNAPSHOTS = [15, 60, 110, 180, 250, 328];
export const TEMP_MARKERS = [9100, 9101, 9102, 9103, 229, 228];

const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
export const round1 = (n) => Math.round(n * 10) / 10;
export const round2 = (n) => Math.round(n * 100) / 100;
const pct = (sorted, p) => {
  if (!sorted.length) return null;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * p)));
  return sorted[i];
};
export function dist(values) {
  if (!values || !values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  return { min: s[0], p10: pct(s, 0.1), median: pct(s, 0.5), p90: pct(s, 0.9), max: s[s.length - 1], n: s.length };
}

export const bandLabel = (year) => {
  for (const [a, b] of AGE_BANDS) if (year >= a && year <= b) return `${a}-${b}`;
  return '其他';
};

/** Built-in named policy scenarios available to every world profile. */
export const BASE_SCENARIOS = {
  natural: { description: '默认自然统一口径（自然加点 / 选择启发式）', mode: 'natural', seeds: null },
  noschool: { description: '无主修统一口径（wit+20，拒绝转修）', mode: 'noschool', seeds: 500 },
};

/** Empty/generic simulation policy (used for worlds without a dedicated profile). */
export function genericPolicy(overrides = {}) {
  const base = {
    rootId: ROOT_ID,
    overrides: null,
    tempMarkers: [],
    retireEvent: null,
    lifespanGates: [],
    combatScenes: [],
    collectLife: null,
    summarizeExtra: null,
    progressionKeys: [],
    scenarios: { ...BASE_SCENARIOS },
  };
  const merged = { ...base, ...overrides };
  merged.scenarios = { ...base.scenarios, ...((overrides && overrides.scenarios) || {}) };
  return merged;
}

/**
 * Compose a named scenario's extra choice overrides on top of a profile's base overrides.
 * `scenario.overrides` may be an object map or `(seed, mode, baseOverrides) => patch`.
 */
export function scenarioOverrides(baseOverrides, scenario) {
  const extra = scenario && scenario.overrides;
  if (!extra) return baseOverrides || null;
  return (seed, mode) => {
    const o = baseOverrides ? { ...baseOverrides(seed, mode) } : {};
    if (typeof extra === 'function') Object.assign(o, extra(seed, mode, o) || {});
    else if (typeof extra === 'object') Object.assign(o, extra);
    return o;
  };
}

/** Return a policy clone with the named scenario's overrides applied; null when unknown. */
export function policyForScenario(policy, scenarioName) {
  const scenarios = (policy && policy.scenarios) || BASE_SCENARIOS;
  const scenario = scenarios[scenarioName];
  if (!scenario) return null;
  return { ...policy, overrides: scenarioOverrides(policy.overrides, scenario) };
}

/** `simAllocation(seed, mode)`: unified opening-point allocation from POWER-SYSTEM §顶部. */
export function simAllocation(seed, mode) {
  if (mode === 'noschool') return { wit: 20 };
  const t = seed % 5;
  if (t === 1) return { wit: 10, mag: 10 };
  if (t === 0 || t === 2) return { wit: 15, mag: 5 };
  return { str: 10, mag: 10 };
}

/** Apply an explicit allocation map (used by claim-only scenarios such as forced target-1). */
export function applyAllocationMap(session, alloc) {
  const defs = session.attrDefs || null;
  for (const [k, v] of Object.entries(alloc || {})) {
    if (defs) {
      if (defs.some((d) => d.key === k)) session.attrs[k] = v;
    } else if (hasOwn(session.attrs, k)) {
      session.attrs[k] = v;
    }
  }
}

/** Apply allocation only to attributes the world actually declares. */
export function applyAllocation(session, seed, mode) {
  applyAllocationMap(session, simAllocation(seed, mode));
}

/** `simActionWinsFor`: does an 8-way combat action have a winning gated outcome at current attrs? */
export function simActionWinsFor(world, session, actionId, attrKeys = ATTR_KEYS) {
  const action = world.get(actionId);
  if (!action || !action.jump) return false;
  for (const part of action.jump.split(',')) {
    const outcome = world.get(Number(part));
    if (!outcome) continue;
    let isWin = true; let ok = true; let hasGate = false;
    for (const key of attrKeys) {
      const isv = outcome.isForByKey(key); const lessv = outcome.lessForByKey(key);
      // 底本行常显式写 less*=100000 作为“无上限”占位；与 v1 / test_magic_bellfall 一致，只把 <100000 当作真实失败门槛。
      if (isv > -100000) { hasGate = true; if (!((session.attrs[key] || 0) >= isv)) ok = false; }
      if (lessv < 100000) { hasGate = true; isWin = false; if (!((session.attrs[key] || 0) < lessv)) ok = false; }
    }
    if (hasGate && isWin && ok) return true;
  }
  return false;
}

const optionIdOf = (raw) => {
  const t = String(raw || '');
  const i = t.lastIndexOf('-');
  return i >= 0 ? Number(t.slice(i + 1)) : 0;
};

export function simChoice(world, session, overrides, variant, policy = {}, attrKeys = ATTR_KEYS) {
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
    if (isAction(nRec) && simActionWinsFor(world, session, nId, attrKeys)) return false;
    if (isAction(yRec) && simActionWinsFor(world, session, yId, attrKeys)) return true;
    return false;
  }
  const retireEvent = policy.retireEvent == null ? null : policy.retireEvent;
  const dead = (r, tid) => r && (r.type === 1 || r.type === 2 || (retireEvent !== null && tid === retireEvent));
  if (dead(yRec, yId) && !dead(nRec, nId)) return false;
  if (variant === 'alt') return false;
  return true;
}

export function emptyGateCounts(gates) {
  const o = {};
  for (const g of gates || []) o[g.id] = { route: g.route, age: g.age, visited: 0, pass: 0, pay: 0, retire: 0, other: 0 };
  return o;
}

/** World attribute keys, with legacy 8-key fallback for synthetic worlds. */
export function worldAttrKeys(world) {
  return (world && Array.isArray(world.attrKeys) && world.attrKeys.length) ? world.attrKeys.slice() : ATTR_KEYS.slice();
}

/** Growth accumulation order: all declared attrs except `lick`, then `lick` if present. */
export function growthKeysOf(world) {
  const keys = worldAttrKeys(world);
  const out = keys.filter((k) => k !== 'lick');
  if (keys.includes('lick')) out.push('lick');
  return out;
}

/** AttrAtAge distribution keys: every declared attr except the `lick` resource (all ages/bands). */
export function distKeysOf(world) {
  const keys = worldAttrKeys(world);
  const out = keys.filter((k) => k !== 'lick');
  return out.length ? out : keys.slice(0, 3);
}

/**
 * Generic unified-policy simulation loop.
 * opts: { seeds, mode, variant, overlayAddIds, collect, lives, seedBase, policy, rootId }
 */
export function simulate(world, Session, opts) {
  const policy = opts.policy || genericPolicy();
  const { seeds, mode = 'natural', variant = 'natural', collect = false, lives = false, seedBase = 0 } = opts;
  const overlayAddIds = opts.overlayAddIds || new Set();
  const rootId = opts.rootId != null ? opts.rootId : (policy.rootId != null ? policy.rootId : ROOT_ID);
  const attrKeys = worldAttrKeys(world);
  const growthKeys = growthKeysOf(world);
  const distKeys = distKeysOf(world);
  const hasResources = Array.isArray(world.resources) && world.resources.length > 0;
  const resourceKeys = hasResources ? world.resources.map((r) => r.key) : [];
  const gates = policy.lifespanGates || [];
  const scenes = policy.combatScenes || [];
  const sceneByEntry = new Map(scenes.map((s) => [s.entry, s]));
  const tempMarkers = policy.tempMarkers || [];
  const recordLives = !!lives;
  const lifeRows = recordLives ? [] : null;
  const lifeRecord = (seed, status, session, steps, extra = {}) => {
    if (!recordLives) return;
    const attrs = {};
    for (const k of attrKeys) attrs[k] = session.attrs[k] || 0;
    const row = {
      seed, rngSeed: seed * 7919 + 13, status,
      finished: !!session.finished, reason: session.reason || '', year: session.year, steps,
      pseudo: status === 'pseudo', deadLoop: status === 'deadloop', over330: !!extra.over330,
      history: Array.from(session.history, (h) => Number(h.id)),
      attrs,
    };
    if (hasResources) {
      const resources = {};
      for (const k of resourceKeys) resources[k] = session.resources[k] || 0;
      row.resources = resources;
    }
    row.talents = [...session.talentIds].sort((a, b) => a - b);
    row.consumed = [...session.consumed].map(Number).sort((a, b) => a - b);
    row.profession = session.profession; row.site = session.site;
    row.eventsPlayed = session.eventsPlayed;
    row.finalId = session.current ? Number(session.current.id) : null;
    lifeRows.push(row);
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
    lifespan: emptyGateCounts(gates),
    combat: Object.fromEntries(scenes.map((s) => [s.id, { entry: s.entry, entries: [], atkPass: 0, defPass: 0, eitherWin: 0 }])),
    growth: Object.fromEntries(AGE_BANDS.map(([a, b]) => [`${a}-${b}`, Object.fromEntries(growthKeys.map((k) => [k, 0]))])),
    growthEvents: new Map(),
    attrAtAge: Object.fromEntries(AGE_SNAPSHOTS.map((a) => [a, []])),
    visitSnapshots: Array.isArray(policy.visitSnapshots) && policy.visitSnapshots.length
      ? Object.fromEntries(policy.visitSnapshots.map((id) => [id, []])) : null,
  } : null;
  const visitedAdds = new Set();
  let stepSum = 0;
  const increment = (map, key, n = 1) => map.set(key, (map.get(key) || 0) + n);

  for (let i = 1; i <= seeds; i++) {
    const seed = seedBase + i; // seedBase=0（默认）时即 1..N；Rust 模拟器 --seed-base 与此一致
    const session = new Session(world, {}, seed * 7919 + 13);
    if (opts.allocation) applyAllocationMap(session, typeof opts.allocation === 'function' ? opts.allocation(seed, mode) : opts.allocation);
    else applyAllocation(session, seed, mode);
    if (variant === 'maxroll') session.rng = () => 0.9999999;
    else if (variant === 'minroll') session.rng = () => 0;
    const overrides = policy.overrides ? policy.overrides(seed, mode) : {};
    const seen = collect ? new Set() : null;
    const snapshots = collect ? new Map() : null;
    let prevAttrs = collect ? Object.assign({}, session.attrs) : null;
    let steps = 0;
    let failed = false;
    let failStatus = 'failed';
    let overFlagged = false;
    if (!session.start(rootId)) {
      res.pseudoEvents += 1;
      res.samples.pseudo.push({ seed, id: rootId, reason: 'start-failed' });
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
          if (extras.visitSnapshots && hasOwn(extras.visitSnapshots, curId)) {
            extras.visitSnapshots[curId].push({ year: session.year, attrs: Object.assign({}, session.attrs) });
          }
          for (const g of gates) {
            if (g.hubs.includes(curId) || g.pass.includes(curId) || g.pay.includes(curId)) increment(visitsTotal, `gate:${g.id}`);
          }
        }
        increment(visitsTotal, curId);
        const scene = sceneByEntry.get(curId);
        if (scene) {
          const c = extras.combat[scene.id];
          c.entries.push(Object.assign({}, session.attrs));
          if (simActionWinsFor(world, session, scene.atk, attrKeys)) c.atkPass += 1;
          if (simActionWinsFor(world, session, scene.def, attrKeys)) c.defPass += 1;
          if (simActionWinsFor(world, session, scene.atk, attrKeys) || simActionWinsFor(world, session, scene.def, attrKeys)) c.eitherWin += 1;
        }
        for (const age of AGE_SNAPSHOTS) {
          if (session.year >= age && !snapshots.has(age)) snapshots.set(age, Object.assign({}, session.attrs));
        }
        // 成长统计：enter 已把 cur 的属性效果应用到 session.attrs
        // （minroll 等边界运行可能越过年份带；与 Rust 一致，带外年份跳过成长累计）
        const band = bandLabel(session.year);
        const bandRow = extras.growth[band];
        let eventGain = 0;
        for (const k of growthKeys) {
          const d = (session.attrs[k] || 0) - (prevAttrs[k] || 0);
          if (d !== 0 && bandRow) bandRow[k] += d;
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
        if (!session.choose(simChoice(world, session, overrides, variant, policy, attrKeys))) {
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
    // 只对走到 300–330 岁之间的正常终局检查临时残留；超年（>330）只由 over330 记录，
    // 边界 minroll 等运行越过年限后不再叠加 residue 噪声；世界 profile 可声明额外互斥标记。
    if (year >= 300 && year <= MAX_YEAR && tempMarkers.length) {
      const left = tempMarkers.filter((m) => session.hasTalent(m));
      if (policy.residueCheck) policy.residueCheck(session, left);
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
      for (const g of gates) {
        const detected = g.hubs.some((id) => seen.has(id)) || g.pass.some((id) => seen.has(id)) || g.pay.some((id) => seen.has(id));
        if (!detected) continue;
        const row = extras.lifespan[g.id];
        row.visited += 1;
        if (g.pass.some((id) => seen.has(id))) row.pass += 1;
        else if (g.pay.some((id) => seen.has(id))) row.pay += 1;
        else if (policy.retireEvent != null && seen.has(policy.retireEvent)) row.retire += 1;
        else row.other += 1;
      }
      for (const age of AGE_SNAPSHOTS) {
        if (snapshots.has(age)) extras.attrAtAge[age].push(snapshots.get(age));
      }
      if (policy.collectLife) policy.collectLife({ session, seen, extras, visitedLives, visitsTotal });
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

const COMBAT_ATTR_ORDER = ['phy', 'str', 'wit', 'mag', 'agi', 'fam', 'charm'];
export function combatAttrKeysOf(world) {
  const keys = worldAttrKeys(world);
  const out = COMBAT_ATTR_ORDER.filter((k) => keys.includes(k));
  for (const k of keys) if (k !== 'lick' && !out.includes(k)) out.push(k);
  return out;
}

/** Summarize collected extras into the stable JSON shape shared with the Rust simulator. */
export function summarizeExtras(res, policy = genericPolicy(), world = res._world || null) {
  const ex = res._extras;
  const scenes = policy.combatScenes || [];
  const gates = policy.lifespanGates || [];
  const attrKeys = world ? worldAttrKeys(world) : ATTR_KEYS;
  const growthKeys = world ? growthKeysOf(world) : ['str', 'wit', 'mag', 'fam', 'phy', 'agi', 'charm', 'lick'];
  const distKeys = world ? distKeysOf(world) : ['phy', 'wit', 'mag'];
  const combatKeys = world ? combatAttrKeysOf(world) : COMBAT_ATTR_ORDER.slice();
  const out = {
    lifespan: Object.fromEntries(gates.map((g) => [g.id, ex.lifespan[g.id]])),
    combat: {},
    growth: ex.growth,
    topGrowthEvents: [...ex.growthEvents.entries()].map(([id, v]) => ({ id, gain: v.gain, visits: v.visits, avgGain: round2(v.gain / v.visits) }))
      .sort((a, b) => b.gain - a.gain || a.id - b.id).slice(0, 12),
    attrAtAge: {},
  };
  for (const scene of scenes) {
    const c = ex.combat[scene.id];
    const n = c.entries.length;
    const attrs = {};
    for (const k of combatKeys) attrs[k] = dist(c.entries.map((a) => a[k] || 0));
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
    for (const k of distKeys) row[k] = dist(rows.map((r) => r[k] || 0));
    out.attrAtAge[age] = row;
  }
  if (policy.summarizeExtra) policy.summarizeExtra(ex, out, { growthKeys });
  return out;
}

/** Attach the world reference used by summarizeExtras (non-enumerable-ish helper). */
export function simulateWithWorld(world, Session, opts) {
  const res = simulate(world, Session, opts);
  if (res._extras) res._world = world;
  return res;
}
