/**
 * tools/audit-profiles/xiuxian.mjs
 *
 * Generic profile for the built-in xiuxian world. It intentionally declares no magic canon,
 * key-route, lifespan-gate, combat-scene or POWER-SYSTEM assertions: the generic audit core
 * runs data/reachability/marker/simulation/text/balance/docs checks without magic false positives.
 * Add world-specific hooks here only when the world has its own canon or design ledger to lock.
 */
import { genericPolicy } from '../audit-lib/sim.mjs';

export const xiuxianProfile = {
  id: 'xiuxian',
  title: '修仙世界',
  displayName: '修仙世界',
  rootId: 2000001,
  recordOnlyMarkers: new Set(),
  addPidAncestorExempt: new Map(),
  keyRoutes: [],
  retiredTerms: [],
  hardTypos: [],
  attrTextAliases: {},
  intentionalOptionCases: new Map(),
  optionLabelRules: [],
  textHeuristics: { demon: false, typoDouble: false },
  balance: {},
  sim: genericPolicy({ rootId: 2000001 }),
};

export default xiuxianProfile;
