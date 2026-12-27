#!/usr/bin/env node
/**
 * tools/audit_magic_world.mjs
 *
 * Backward-compatible magic-world audit wrapper (legacy contract `isekai-magic-audit-report` v3).
 * Since v4 the implementation is generic (`tools/audit_world.mjs`) + magic profile
 * (`tools/audit-profiles/magic.mjs`). CLI, JSON top-level shape, finding codes, exit codes and
 * report text for magic are unchanged. Other worlds should use:
 *
 *   node tools/audit_world.mjs --world <id> [options]
 *
 * Exports kept for tests / the Rust differential test: `simulate`, `summarizeExtras`,
 * `simAllocation`, `simOverrides`, `simActionWinsFor`, `simChoice`, `loadMagicWorld`, `audit`.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ROOT_ID, MAX_YEAR, ATTR_KEYS,
} from './audit-lib/constants.mjs';
import {
  simulate as simulateGeneric, summarizeExtras as summarizeExtrasGeneric, simAllocation,
  simActionWinsFor as simActionWinsForGeneric, simChoice as simChoiceGeneric,
  AGE_BANDS, AGE_SNAPSHOTS, MAX_SIM_STEPS, TEMP_MARKERS,
} from './audit-lib/sim.mjs';
import { loadWorldById, readWorldRegistry } from './audit-lib/world.mjs';
import { ROOT, TOOL_VERSION as GENERIC_TOOL_VERSION, audit as auditGeneric, parseArgs as parseArgsGeneric, usage as usageGeneric, main as genericMain } from './audit_world.mjs';
import magicProfile, { LIFESPAN_GATES, COMBAT_SCENES, RETIRE_EVENT, MAGIC_SIM_POLICY, simOverrides } from './audit-profiles/magic.mjs';

const TOOL_VERSION = 3;
const REPORT_SCHEMA = 'isekai-magic-audit-report';
const REPORT_SCHEMA_VERSION = 1;

function usage() {
  return usageGeneric({ legacy: true });
}

function parseArgs(argv) {
  const opts = parseArgsGeneric(argv, { world: 'magic' });
  if (opts.world !== 'magic') {
    throw new Error('audit_magic_world.mjs 只审查 magic 世界；其他世界请用 tools/audit_world.mjs --world ' + opts.world);
  }
  return opts;
}

function simActionWinsFor(world, session, actionId) {
  return simActionWinsForGeneric(world, session, actionId, ATTR_KEYS);
}

function simChoice(world, session, overrides, variant) {
  return simChoiceGeneric(world, session, overrides, variant, MAGIC_SIM_POLICY, ATTR_KEYS);
}

function simulate(world, Session, opts = {}) {
  return simulateGeneric(world, Session, {
    ...opts,
    policy: opts.policy || MAGIC_SIM_POLICY,
    rootId: opts.rootId != null ? opts.rootId : ROOT_ID,
  });
}

function summarizeExtras(res) {
  return summarizeExtrasGeneric(res, MAGIC_SIM_POLICY, null);
}

function loadMagicWorld(root = ROOT) {
  const loaded = loadWorldById(root, 'magic');
  if (!loaded.available) throw new Error(loaded.loadError || loaded.reason || 'magic 世界不可用');
  return { World: loaded.World, Session: loaded.Session, payload: loaded.payload };
}

function toLegacyResult(r) {
  return {
    schema: REPORT_SCHEMA,
    schemaVersion: REPORT_SCHEMA_VERSION,
    tool: 'audit_magic_world',
    version: TOOL_VERSION,
    mode: r.mode,
    world: 'magic',
    head: r.head,
    originMain: r.originMain,
    options: {
      seeds: r.options.seeds, strict: r.options.strict, json: r.options.json,
      format: r.options.format, out: r.options.out, full: r.options.full,
    },
    summary: r.summary,
    findings: r.findings,
    sections: r.sections,
    stats: r.stats,
    simulation: r.simulation,
    boundary: r.boundary,
  };
}

function audit(opts = {}) {
  const generic = auditGeneric({ ...opts, world: 'magic' });
  return toLegacyResult(generic);
}

function main(argv = process.argv.slice(2)) {
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--world' && argv[i + 1] !== 'magic') {
      process.stderr.write(`audit_magic_world.mjs 只审查 magic 世界；其他世界请用 tools/audit_world.mjs --world ${argv[i + 1] || '<id>'}\n\n${usage()}\n`);
      process.exitCode = 2;
      return;
    }
  }
  return genericMain(argv, {
    legacy: true,
    world: 'magic',
    transform: (r) => toLegacyResult(r),
  });
}

export {
  TOOL_VERSION, ROOT_ID, MAX_SIM_STEPS, MAX_YEAR, ATTR_KEYS, TEMP_MARKERS, LIFESPAN_GATES, COMBAT_SCENES,
  AGE_BANDS, AGE_SNAPSHOTS, RETIRE_EVENT, GENERIC_TOOL_VERSION, REPORT_SCHEMA, REPORT_SCHEMA_VERSION,
  simAllocation, simOverrides, simActionWinsFor, simChoice, simulate, summarizeExtras, loadMagicWorld,
  audit, parseArgs, usage, magicProfile, readWorldRegistry,
};

const IS_MAIN = (() => {
  try {
    return !!process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
  } catch (e) {
    return false;
  }
})();
if (IS_MAIN) main();
