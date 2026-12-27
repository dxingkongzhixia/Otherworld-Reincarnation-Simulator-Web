/**
 * tools/audit-profiles/_template.mjs
 *
 * Scaffold for a world-specific audit profile. `tools/audit_world.mjs` auto-discovers every
 * `tools/audit-profiles/<world>.mjs` (files whose name starts with `_` are ignored) and uses it
 * when auditing `--world <world>`; worlds without a profile file fall back to the generic default
 * profile (generic data/reach/markers/simulation/text/balance/docs checks still run, world-specific
 * canon/route/claims checks are skipped and a P2 `PROFILE_GENERIC_FALLBACK` finding is reported).
 *
 * To add a profile for your world:
 *   1. Copy this file to `tools/audit-profiles/<world>.mjs` (same id as content/worlds/<world>.json).
 *   2. Keep only the checks your world really needs; every field is optional and the generic
 *      defaults are safe for any base-mechanics / E2 world.
 *   3. Re-run `node tools/audit_world.mjs --world <world> --json` and add assertions to your tests.
 *
 * Notes:
 * - Profile modules are trusted repository code (loaded via dynamic import), never content data.
 * - Simulation hooks (`sim.overrides`, `sim.collectLife`, `sim.summarizeExtra`, `sim.scenarios`)
 *   mirror in `tools/audit-sim-rs/src/sim.rs` only if the optional Rust simulator should cover
 *   them; otherwise Node remains the canonical implementation.
 * - Named scenarios (`sim.scenarios`) are declarative: `{ description, mode, seeds, overrides }`
 *   where `overrides` is an object map or `(seed, mode, baseOverrides) => patch`. `natural` and
 *   `noschool` come from the generic base policy and are available to every world.
 */
import { genericPolicy } from '../audit-lib/sim.mjs';

export const profileTemplate = {
  // Required-ish metadata (id is forced to the --world value by audit_world.mjs).
  id: 'myworld',
  title: '我的世界',
  displayName: '我的世界',
  // Root life event id (falls back to manifest.defaultRootId / payload.roots[0] / 1000001).
  rootId: null,

  // Optional docs directory for 7-digit event id / relative-link drift checks (e.g. 'docs/myworld-regions').
  docsDir: null,

  // ---- World-specific static checks (all optional) ----
  // Markers that are intentionally grant-only / record-only (not read by any gate).
  recordOnlyMarkers: new Set([]),
  // Overlay add events whose `pid` is a grouping node rather than a real jump parent: id -> reason.
  addPidAncestorExempt: new Map([]),
  // Key routes whose static reachability / simulation coverage should be tracked:
  // { id, title, ids?: number[], idRange?: [from, to] }.
  keyRoutes: [],
  // Canon / retired wording scanned in merged event content + option labels.
  retiredTerms: [],
  hardTypos: [],
  // Attribute word -> key aliases for bracket reward checks; when empty, aliases are derived
  // from the world's declared attribute labels.
  attrTextAliases: {},
  // Optional regexes for world-specific narrative heuristics (magic only by default).
  demonFrameRe: null,
  demonActiveRe: null,
  // Option label -> target semantic rules: [{ test(label, targetId) => boolean, message(targetId) => string }].
  optionLabelRules: [],
  // Intentionally accepted option-label heuristics: event id -> reason.
  intentionalOptionCases: new Map([]),
  textHeuristics: { demon: false, typoDouble: false },

  // ---- Balance / claims (all optional) ----
  balance: {
    // (world) => [{ issues: string[], ids?: number[], ... }] for lifespan threshold ordering.
    // lifespanThresholds: null,
    // (world) => [{ kind: 'static', claim, ok, actual }] locked static design claims.
    // staticClaims: null,
    // (world, naturalSim, noSchoolSim) => [{ kind: 'measured', claim, claimed, actual, kind?, ok }].
    // measuredClaims: null,
    // claimFiles: ['docs/myworld-regions/POWER-SYSTEM.md'],
    // measuredSkippedReason: (seeds) => seeds >= 500 ? null : `需要 --full 或 --seeds>=500（当前 ${seeds}）`,
    // progressionSummary: (simExtras, noSchoolSummary) => ({ ... }),
  },

  // ---- Unified simulation policy (genericPolicy already provides natural/noschool scenarios) ----
  sim: genericPolicy({
    // rootId: 3000001,
    // overrides: (seed, mode) => ({ 1234567: true }),   // deterministic choice table
    // tempMarkers: [9100, 9101],                        // residue markers checked at year >= 300
    // retireEvent: 9020009,                             // "pass the baton" dead-end exception
    // lifespanGates: [{ id, route, age, hubs: [], pass: [], pay: [] }],
    // combatScenes: [{ id, name, entry, atk, def }],
    // residueCheck(session, left) { /* push extra marker labels */ },
    // collectLife({ session, seen, extras, visitedLives, visitsTotal }) { /* counters */ },
    // summarizeExtra(ex, out, ctx) { /* expose counters in extras JSON */ },
    // progressionKeys: ['myCounter'],
    scenarios: {
      // Example named scenario (kept out of the default fast run):
      // 'my-route': { description: '固定走某条路线', mode: 'natural', seeds: 200, overrides: { 1234567: false } },
    },
  }),
};

export default profileTemplate;
