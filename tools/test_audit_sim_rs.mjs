#!/usr/bin/env node
/**
 * tools/test_audit_sim_rs.mjs
 *
 * Differential test for the optional Rust audit simulator (`tools/audit-sim-rs/`).
 * It proves that the Rust simulator and the canonical Node engine / generic audit v4 unified policy
 * produce identical per-seed histories, years, final state, simulation metrics and balance extras
 * for every covered world (magic + xiuxian).
 *
 * What it does:
 *   1. Builds the Rust binary (`cargo build --release`; on Windows without MSVC/Windows SDK it
 *      falls back to `--target x86_64-pc-windows-gnu` + rust-lld + the rust-mingw self-contained libs).
 *   2. Runs `cargo test` (unit tests + committed fixtures for all worlds).
 *   3. Runs the Rust binary on every fixture in `tools/audit-sim-rs/fixtures/<world>/` and compares
 *      with fresh Node-engine results (histories, final state, simulation metrics, extras).
 *   4. Runs the Rust binary in single-run mode and compares with Node:
 *        - natural 30 seeds vs `tools/audit_world.mjs --world <id> --json --seeds 30` report
 *          (`report.simulation` + `report.stats.balance` extras) for magic and xiuxian,
 *        - magic wrapper `tools/audit_magic_world.mjs --json --seeds 30` stays identical,
 *        - no-school, `--seed-base 500`, plain-JSON input vs `web/data/<world>.js`.
 *   5. CLI contract checks (--help, bad args exit 2, unsupported E1 mechanics exit 2, --strict exit codes).
 *
 * Usage:
 *   node tools/test_audit_sim_rs.mjs                     # run everything (skips with a notice if cargo is missing)
 *   node tools/test_audit_sim_rs.mjs --update-fixtures   # regenerate fixtures/<world>/*.json expected blocks from Node
 *   node tools/test_audit_sim_rs.mjs --require-rust      # fail (instead of skip) when cargo is missing
 *
 * Sync rule: when engine-core.js semantics or the generic audit policy/statistics change,
 * update the Node tool, this test, and regenerate fixtures with `--update-fixtures`.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadMagicWorld, simulate as simulateMagic, summarizeExtras as summarizeMagic } from './audit_magic_world.mjs';
import { loadWorldById, getProfile } from './audit_world.mjs';
import { simulate as simulateGeneric, summarizeExtras as summarizeGeneric, genericPolicy, policyForScenario } from './audit-lib/sim.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SIM_DIR = path.join(ROOT, 'tools', 'audit-sim-rs');
const FIX_DIR = path.join(SIM_DIR, 'fixtures');
const UPDATE = process.argv.includes('--update-fixtures');
const REQUIRE_RUST = process.argv.includes('--require-rust') || process.env.ISEKAI_REQUIRE_RUST === '1';
const WORLDS = ['magic', 'xiuxian'];

// Fixed-seed fixtures. `seedBase` shifts the logical seed range (seeds seedBase+1..seedBase+N).
// Named scenarios (`scenario` field) mirror tools/audit-profiles/magic.mjs `sim.scenarios`:
// contract200 (no-school + accept Hedie contract), firestone-found / firestone-absorb (no 202).
const FIXTURES = [
  // magic (preserved from the original magic-only suite)
  { world: 'magic', name: 'natural-30', description: 'Natural unified policy, seeds 1-30 (mirrors magic-audit --seeds 30)', mode: 'natural', variant: 'natural', seedBase: 0, seeds: 30, collect: true },
  { world: 'magic', name: 'noschool-20', description: 'No-school unified policy, seeds 1-20', mode: 'noschool', variant: 'natural', seedBase: 0, seeds: 20, collect: true },
  { world: 'magic', name: 'natural-seedbase500-25', description: 'Natural unified policy, seeds 501-525 (locks --seed-base semantics)', mode: 'natural', variant: 'natural', seedBase: 500, seeds: 25, collect: true },
  { world: 'magic', name: 'maxroll-20', description: 'Boundary variant: constant rng=0.9999999, seeds 1-20, no extras (audit boundary run)', mode: 'natural', variant: 'maxroll', seedBase: 0, seeds: 20, collect: false },
  { world: 'magic', name: 'minroll-12', description: 'Boundary variant: constant rng=0, seeds 1-12, with extras (minroll boundary collection parity; may dead-loop / pass year 330 by design)', mode: 'natural', variant: 'minroll', seedBase: 0, seeds: 12, collect: true },
  { world: 'magic', name: 'alt-20', description: 'Boundary variant: alternate-choice policy (always no unless a dead-end is avoided), seeds 1-20', mode: 'natural', variant: 'alt', seedBase: 0, seeds: 20, collect: false },
  // magic named scenarios (declarative profile config)
  { world: 'magic', name: 'contract200-40', description: 'Named scenario contract200: no-school + accept Hedie contract at 9020300, seeds 1-40', scenario: 'contract200', mode: 'noschool', variant: 'natural', seedBase: 0, seeds: 40, collect: true },
  { world: 'magic', name: 'firestone-found-60', description: 'Named scenario firestone-found: 1210058 chooses picked-up stone (no 202), seeds 1-60', scenario: 'firestone-found', mode: 'natural', variant: 'natural', seedBase: 0, seeds: 60, collect: true },
  { world: 'magic', name: 'firestone-absorb-60', description: 'Named scenario firestone-absorb: 1210058 gifted -> 1210060 absorbs energy (no 202), seeds 1-60', scenario: 'firestone-absorb', mode: 'natural', variant: 'natural', seedBase: 0, seeds: 60, collect: true },
  // xiuxian (generic policy: no magic overrides/gates/combat/progression counters)
  { world: 'xiuxian', name: 'natural-30', description: 'Natural generic policy, seeds 1-30 (mirrors audit_world --world xiuxian --seeds 30)', mode: 'natural', variant: 'natural', seedBase: 0, seeds: 30, collect: true },
  { world: 'xiuxian', name: 'noschool-12', description: 'No-school generic policy, seeds 1-12', mode: 'noschool', variant: 'natural', seedBase: 0, seeds: 12, collect: true },
  { world: 'xiuxian', name: 'natural-seedbase500-20', description: 'Natural generic policy, seeds 501-520 (locks --seed-base semantics)', mode: 'natural', variant: 'natural', seedBase: 500, seeds: 20, collect: true },
  { world: 'xiuxian', name: 'maxroll-12', description: 'Boundary variant: constant rng=0.9999999, seeds 1-12, no extras', mode: 'natural', variant: 'maxroll', seedBase: 0, seeds: 12, collect: false },
  { world: 'xiuxian', name: 'alt-12', description: 'Boundary variant: alternate-choice policy, seeds 1-12, no extras', mode: 'natural', variant: 'alt', seedBase: 0, seeds: 12, collect: false },
];

function log(msg) { process.stdout.write(msg + '\n'); }

/** Overlay add ids from content/worlds/<id>.json overlays (same source as Node audit). */
function loadOverlayAddIds(worldId) {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'content', 'worlds', `${worldId}.json`), 'utf8'));
  const ids = [];
  for (const rel of (manifest.events && manifest.events.overlays) || []) {
    const overlay = JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
    for (const e of overlay.add || []) ids.push(Number(e.id));
  }
  return ids;
}

function buildExpected(entry, def) {
  const scenarioName = def.scenario || 'natural';
  const scenarioDef = entry.profile.sim.scenarios[scenarioName];
  assert.ok(scenarioDef, `unknown scenario ${scenarioName} for ${def.world}`);
  const mode = def.mode || scenarioDef.mode || 'natural';
  const seeds = def.seeds != null ? def.seeds : (scenarioDef.seeds || 60);
  const policy = policyForScenario(entry.profile.sim, scenarioName);
  const res = simulateGeneric(entry.world, entry.Session, {
    seeds, seedBase: def.seedBase || 0, mode, variant: def.variant,
    overlayAddIds: new Set(entry.overlayAddIds), collect: def.collect, lives: true, policy, rootId: entry.rootId,
  });
  const expected = { simulation: res, lives: res._lives };
  if (def.collect) expected.extras = summarizeGeneric(res, policy, entry.world);
  delete res._lives; delete res._visitedLives; delete res._visitsTotal; delete res._extras; delete res._world;
  return expected;
}

function serializeFixture(def, expected) {
  const head = {
    format: 'isekai-audit-sim-fixture', version: 1, name: def.name, description: def.description,
    world: def.world, mode: def.mode, variant: def.variant, scenario: def.scenario || 'natural',
    seedBase: def.seedBase || 0, seeds: def.seeds, collect: !!def.collect,
  };
  const lines = ['{'];
  for (const [k, v] of Object.entries(head)) lines.push(`  ${JSON.stringify(k)}: ${JSON.stringify(v)},`);
  lines.push('  "expected": {');
  lines.push(`    "simulation": ${JSON.stringify(expected.simulation)},`);
  if (expected.extras) lines.push(`    "extras": ${JSON.stringify(expected.extras)},`);
  lines.push('    "lives": [');
  lines.push(expected.lives.map((l) => '      ' + JSON.stringify(l)).join(',\n'));
  lines.push('    ]');
  lines.push('  }');
  lines.push('}');
  return lines.join('\n') + '\n';
}

function findCargo() {
  const exe = process.platform === 'win32' ? 'cargo.exe' : 'cargo';
  const candidates = [];
  if (process.env.CARGO) candidates.push(process.env.CARGO);
  const cargoHome = process.env.CARGO_HOME || path.join(os.homedir(), '.cargo');
  candidates.push(path.join(cargoHome, 'bin', exe));
  const which = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['cargo'], { encoding: 'utf8' });
  if (which.status === 0) candidates.push(which.stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)[0]);
  for (const c of candidates) if (c && fs.existsSync(c)) return c;
  return null;
}

function runCargo(cargo, args, extraEnv = {}) {
  const cargoDir = path.dirname(cargo);
  return spawnSync(cargo, args, {
    cwd: SIM_DIR,
    encoding: 'utf8',
    timeout: 600000,
    maxBuffer: 128 * 1024 * 1024,
    env: { ...process.env, PATH: cargoDir + path.delimiter + (process.env.PATH || ''), ...extraEnv },
  });
}

function buildRust(cargo) {
  const exeName = process.platform === 'win32' ? 'audit-sim-rs.exe' : 'audit-sim-rs';
  const first = runCargo(cargo, ['build', '--release']);
  if (first.status === 0) {
    return {
      bin: path.join(SIM_DIR, 'target', 'release', exeName),
      testArgs: ['test', '--release'],
      testEnv: {},
      mode: 'host',
    };
  }
  if (process.platform !== 'win32') {
    throw new Error(`cargo build --release failed:\n${first.stdout}\n${first.stderr}`);
  }
  // Windows fallback: host MSVC linker/SDK missing -> use the installed windows-gnu std + rust-mingw
  // self-contained import libs with rust-lld (all user-level, no admin required).
  const rustc = path.join(path.dirname(cargo), 'rustc.exe');
  const sysrootRes = spawnSync(rustc, ['--print', 'sysroot'], { encoding: 'utf8' });
  const sysroot = (sysrootRes.stdout || '').trim();
  const selfContained = path.join(sysroot, 'lib', 'rustlib', 'x86_64-pc-windows-gnu', 'lib', 'self-contained');
  if (sysroot && fs.existsSync(selfContained)) {
    const flags = `-C linker=rust-lld -C link-self-contained=yes -L native=${selfContained}`;
    const second = runCargo(cargo, ['build', '--release', '--target', 'x86_64-pc-windows-gnu'], { RUSTFLAGS: flags });
    if (second.status === 0) {
      return {
        bin: path.join(SIM_DIR, 'target', 'x86_64-pc-windows-gnu', 'release', exeName),
        testArgs: ['test', '--release', '--target', 'x86_64-pc-windows-gnu'],
        testEnv: { RUSTFLAGS: flags },
        mode: 'x86_64-pc-windows-gnu + rust-lld',
      };
    }
    throw new Error(`cargo build --release failed for host and windows-gnu fallback:\n[host]\n${first.stderr}\n[gnu]\n${second.stderr}`);
  }
  throw new Error(`cargo build --release failed and no windows-gnu self-contained libs found at ${selfContained}:\n${first.stderr}`);
}

function runRust(bin, args, opts = {}) {
  return spawnSync(bin, args, { cwd: ROOT, encoding: 'utf8', timeout: opts.timeout || 300000, maxBuffer: 512 * 1024 * 1024 });
}

function main() {
  const cargo = findCargo();
  if (!cargo) {
    const msg = 'SKIP test_audit_sim_rs: Rust toolchain (cargo) not found; Node audit v4 remains the canonical simulator.';
    if (REQUIRE_RUST) { console.error(msg.replace('SKIP', 'FAIL')); process.exit(1); }
    log(msg);
    return;
  }
  log(`cargo: ${cargo}`);
  const { bin, testArgs, testEnv, mode } = buildRust(cargo);
  assert.ok(fs.existsSync(bin), `Rust binary missing after build: ${bin}`);
  log(`rust build: ok (${mode}) -> ${path.relative(ROOT, bin)}`);

  // ---- Node side: fresh expectations from the canonical engine + audit policy ----
  const entries = {};
  {
    const { World, Session, payload } = loadMagicWorld(ROOT);
    entries.magic = { World, Session, payload, world: new World(payload), profile: getProfile('magic'), rootId: 1000001, jsPath: path.join(ROOT, 'web', 'data', 'magic.js') };
    const loaded = loadWorldById(ROOT, 'xiuxian');
    assert.ok(loaded.available, `xiuxian world must load: ${loaded.loadError || loaded.reason}`);
    entries.xiuxian = { World: loaded.World, Session: loaded.Session, payload: loaded.payload, world: loaded.world, profile: getProfile('xiuxian'), rootId: loaded.rootId, jsPath: loaded.payloadFile };
    assert.equal(entries.xiuxian.rootId, 2000001, 'xiuxian default root');
  }
  for (const w of WORLDS) entries[w].overlayAddIds = loadOverlayAddIds(w);
  assert.ok(entries.magic.overlayAddIds.length > 0, 'magic overlay add ids loaded from manifest');
  const nodeExpected = new Map();
  for (const def of FIXTURES) nodeExpected.set(`${def.world}/${def.name}`, buildExpected(entries[def.world], def));

  fs.mkdirSync(FIX_DIR, { recursive: true });
  const fixtureRel = (def) => path.join(FIX_DIR, def.world, `${def.name}.json`);
  if (UPDATE) {
    for (const w of WORLDS) fs.mkdirSync(path.join(FIX_DIR, w), { recursive: true });
    for (const def of FIXTURES) {
      const file = fixtureRel(def);
      fs.writeFileSync(file, serializeFixture(def, nodeExpected.get(`${def.world}/${def.name}`)), 'utf8');
      log(`fixture updated: ${path.relative(ROOT, file)}`);
    }
  } else {
    const dirsOnDisk = fs.readdirSync(FIX_DIR, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
    assert.deepEqual(dirsOnDisk, WORLDS.slice().sort(), 'fixtures/ must contain one subdirectory per covered world; run with --update-fixtures if the list changed');
    for (const w of WORLDS) {
      const onDisk = fs.readdirSync(path.join(FIX_DIR, w)).filter((f) => f.endsWith('.json')).sort();
      const expectedFiles = FIXTURES.filter((d) => d.world === w).map((d) => `${d.name}.json`).sort();
      assert.deepEqual(onDisk, expectedFiles, `fixtures/${w} must contain exactly the registered fixture files; run with --update-fixtures if the list changed`);
    }
    for (const def of FIXTURES) {
      const file = fixtureRel(def);
      const fx = JSON.parse(fs.readFileSync(file, 'utf8'));
      assert.equal(fx.world, def.world, `fixture ${def.world}/${def.name}: world field`);
      assert.equal(fx.scenario || 'natural', def.scenario || 'natural', `fixture ${def.world}/${def.name}: scenario field`);
      const exp = nodeExpected.get(`${def.world}/${def.name}`);
      assert.deepEqual(fx.expected.simulation, exp.simulation, `fixture ${def.world}/${def.name}: committed simulation expectation is stale vs Node; run --update-fixtures`);
      assert.deepEqual(fx.expected.lives, exp.lives, `fixture ${def.world}/${def.name}: committed lives expectation is stale vs Node; run --update-fixtures`);
      if (exp.extras) assert.deepEqual(fx.expected.extras, exp.extras, `fixture ${def.world}/${def.name}: committed extras expectation is stale vs Node; run --update-fixtures`);
    }
  }

  // ---- cargo test (unit tests + committed fixtures for all worlds) ----
  const testRes = runCargo(cargo, testArgs, testEnv);
  if (testRes.status !== 0) {
    throw new Error(`cargo ${testArgs.join(' ')} failed:\n${testRes.stdout}\n${testRes.stderr}`);
  }
  const testSummary = (testRes.stdout || '').split(/\r?\n/).filter((l) => /^test result:/.test(l));
  log(`cargo test: ok (${testSummary.join(' | ')})`);

  // ---- Rust --fixtures vs Node engine (per world) ----
  let totalLives = 0;
  for (const w of WORLDS) {
    const defs = FIXTURES.filter((d) => d.world === w);
    const fxRes = runRust(bin, ['--world', w, '--fixtures', path.join(FIX_DIR, w), '--json', '--strict']);
    assert.equal(fxRes.status, 0, `audit-sim-rs --world ${w} --fixtures --strict must exit 0:\n${fxRes.stderr}\n${fxRes.stdout.slice(0, 2000)}`);
    const fxReport = JSON.parse(fxRes.stdout);
    assert.equal(fxReport.schema, 'isekai-audit-sim-fixture-run');
    assert.equal(fxReport.worldId, w);
    assert.equal(fxReport.fixtures.length, defs.length);
    for (const item of fxReport.fixtures) {
      const def = defs.find((d) => d.name === item.name);
      assert.ok(def, `unexpected fixture in Rust output: ${item.name}`);
      assert.equal(item.world, w, `${w}/${def.name}: world field`);
      const exp = nodeExpected.get(`${w}/${def.name}`);
      assert.equal(item.expectedChecked, true, `${w}/${def.name}: expected block checked`);
      assert.equal(item.expectedOk, true, `${w}/${def.name}: Rust expectedOk (${JSON.stringify(item.mismatches).slice(0, 600)})`);
      assert.deepEqual(item.mismatches, [], `${w}/${def.name}: no mismatches`);
      assert.deepEqual(item.simulation, exp.simulation, `${w}/${def.name}: Rust simulation vs Node (incl. overlayAddsVisited/Total)`);
      assert.equal(item.simulation.overlayAddsTotal, entries[w].overlayAddIds.length, `${w}/${def.name}: overlayAddsTotal equals manifest overlay add count`);
      assert.deepEqual(item.lives, exp.lives, `${w}/${def.name}: Rust lives/histories vs Node`);
      if (def.collect) assert.deepEqual(item.extras, exp.extras, `${w}/${def.name}: Rust extras vs Node`);
      totalLives += item.lives.length;
    }
  }
  log(`rust --fixtures vs Node: ok (${FIXTURES.length} fixtures, ${totalLives} lives across ${WORLDS.join('+')}, histories/years/final state/simulation/extras/overlay counts identical)`);

  // ---- Single-run mode: natural 30 seeds vs the Node generic audit report ----
  for (const w of WORLDS) {
    const auditRes = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'audit_world.mjs'), '--world', w, '--json', '--seeds', '30'], { cwd: ROOT, encoding: 'utf8', timeout: 120000, maxBuffer: 64 * 1024 * 1024 });
    assert.equal(auditRes.status, 0, `audit_world.mjs --world ${w} --json --seeds 30 failed: ${auditRes.stderr}`);
    const auditReport = JSON.parse(auditRes.stdout);
    assert.equal(auditReport.world, w);
    const rust30 = runRust(bin, ['--world', w, '--seeds', '30', '--json']);
    assert.equal(rust30.status, 0, rust30.stderr);
    const r30 = JSON.parse(rust30.stdout);
    assert.equal(r30.schema, 'isekai-audit-sim-rs-report');
    assert.equal(r30.schemaVersion, 1);
    assert.equal(r30.tool, 'audit-sim-rs');
    assert.equal(r30.worldId, w);
    assert.deepEqual(r30.world, { events: auditReport.stats.data.mergedEvents, roots: entries[w].world.roots.length }, `${w}: world event/root counts`);
    assert.deepEqual(r30.simulation, auditReport.simulation, `${w}: Rust single-run simulation vs audit report.simulation (30 natural seeds, incl. overlay counts)`);
    assert.equal(r30.simulation.overlayAddsTotal, entries[w].overlayAddIds.length, `${w}: overlayAddsTotal equals manifest overlay add count`);
    assert.equal(r30.simulation.overlayAddsVisited, auditReport.simulation.overlayAddsVisited, `${w}: overlayAddsVisited matches Node`);
    const bal = auditReport.stats.balance;
    const reportExtras = { lifespan: bal.lifespan, combat: bal.combat, growth: bal.growthByBand, topGrowthEvents: bal.topGrowthEvents, attrAtAge: bal.attrAtAge };
    if (w === 'magic') {
      const prog = bal.progression;
      Object.assign(reportExtras, {
        d9902: prog.d9902, visited1100107: prog.visited1100107, r180: prog.r180, r180With202: prog.r180With202,
        hub1000928: prog.hub1000928, hub1000928Ok: prog.hub1000928Ok, groups1210181: prog.groups1210181,
      });
      assert.deepEqual(Object.keys(r30.extras).sort(), Object.keys(reportExtras).sort(), 'magic extras keys');
    } else {
      assert.deepEqual(Object.keys(r30.extras).sort(), Object.keys(reportExtras).sort(), `${w} extras keys (generic: no magic progression counters)`);
    }
    for (const [key, expectedVal] of Object.entries(reportExtras)) {
      assert.deepEqual(r30.extras[key], expectedVal, `${w}: Rust extras.${key} vs audit report stats.balance extras`);
    }
    if (w === 'magic') {
      assert.deepEqual(Object.keys(r30.extras.attrAtAge['60'] || {}).filter((k) => k !== 'n').sort(), ['agi', 'charm', 'fam', 'mag', 'phy', 'str', 'wit'], 'attrAtAge covers all non-lick attributes at age 60');
    }
    assert.deepEqual(r30.simulation, nodeExpected.get(`${w}/natural-30`).simulation);
    log(`rust --world ${w} single-run vs audit_world.mjs --seeds 30: ok (simulation + overlay counts + ${Object.keys(reportExtras).length} balance extras identical)`);
  }

  // ---- Named policy scenarios: declarative profile config, Node audit report vs Rust ----
  {
    const scenarioNames = ['contract200', 'firestone-found', 'firestone-absorb'];
    const expectedSeeds = { contract200: 200, 'firestone-found': 500, 'firestone-absorb': 500 };
    for (const scenario of scenarioNames) {
      const auditRes = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'audit_world.mjs'), '--world', 'magic', '--scenario', scenario, '--json', '--strict'], { cwd: ROOT, encoding: 'utf8', timeout: 180000, maxBuffer: 128 * 1024 * 1024 });
      assert.equal(auditRes.status, 0, `audit_world --world magic --scenario ${scenario} --strict failed: ${auditRes.stderr}`);
      const auditReport = JSON.parse(auditRes.stdout);
      assert.equal(auditReport.options.scenario, scenario);
      assert.equal(auditReport.scenario.name, scenario);
      assert.equal(auditReport.scenario.seeds, expectedSeeds[scenario], `${scenario}: default scenario seeds`);
      assert.equal(auditReport.options.seeds, expectedSeeds[scenario], `${scenario}: default seeds applied`);
      assert.ok(auditReport.scenarios.some((s) => s.name === scenario), `${scenario}: listed in report.scenarios`);
      assert.equal(auditReport.summary.P0, 0, `${scenario}: 0 P0`);
      assert.equal(auditReport.summary.P1, 0, `${scenario}: 0 P1`);
      for (const bad of ['SIM_BOUNDARY_FAIL', 'RARE_ROUTE_UNSAMPLED', 'COMBAT_THRESHOLD_UNREACHABLE']) assert.ok(!auditReport.findings.some((f) => f.code === bad), `${scenario}: no ${bad}`);
      assert.ok(auditReport.scenarios.some((s) => s.name === 'natural') && auditReport.scenarios.some((s) => s.name === 'noschool'), 'natural/noschool scenarios available');
      const rustRes = runRust(bin, ['--world', 'magic', '--scenario', scenario, '--json']);
      assert.equal(rustRes.status, 0, rustRes.stderr);
      const rr = JSON.parse(rustRes.stdout);
      assert.equal(rr.profile, 'magic');
      assert.equal(rr.scenario, scenario);
      assert.equal(rr.options.seeds, expectedSeeds[scenario], `Rust ${scenario}: default scenario seeds`);
      assert.deepEqual(rr.simulation, auditReport.simulation, `Rust --scenario ${scenario}: simulation vs Node audit report`);
      const bal = auditReport.stats.balance;
      const reportExtras = {
        lifespan: bal.lifespan, combat: bal.combat, growth: bal.growthByBand, topGrowthEvents: bal.topGrowthEvents, attrAtAge: bal.attrAtAge,
        d9902: bal.progression.d9902, visited1100107: bal.progression.visited1100107, r180: bal.progression.r180, r180With202: bal.progression.r180With202,
        hub1000928: bal.progression.hub1000928, hub1000928Ok: bal.progression.hub1000928Ok, groups1210181: bal.progression.groups1210181,
      };
      assert.deepEqual(rr.extras, reportExtras, `Rust --scenario ${scenario}: extras vs Node audit report`);
      assert.equal(rr.simulation.overlayAddsTotal, entries.magic.overlayAddIds.length, `${scenario}: overlayAddsTotal`);
      log(`rust --scenario ${scenario} vs audit_world.mjs --scenario ${scenario}: ok (seeds=${expectedSeeds[scenario]}, simulation + overlay counts + extras identical)`);
    }
    // Generic profile exposes natural/noschool scenarios and rejects magic-only ones.
    const xiScenario = runRust(bin, ['--world', 'xiuxian', '--scenario', 'noschool', '--seeds', '20', '--json']);
    assert.equal(xiScenario.status, 0, xiScenario.stderr);
    const xs = JSON.parse(xiScenario.stdout);
    assert.equal(xs.scenario, 'noschool');
    assert.equal(xs.simulation.mode, 'noschool');
    assert.deepEqual(xs.simulation, nodeExpected.get('xiuxian/noschool-12').simulation && (() => {
      const policy = policyForScenario(entries.xiuxian.profile.sim, 'noschool');
      const res = simulateGeneric(entries.xiuxian.world, entries.xiuxian.Session, { seeds: 20, mode: 'noschool', variant: 'natural', overlayAddIds: new Set(entries.xiuxian.overlayAddIds), collect: true, lives: true, policy, rootId: entries.xiuxian.rootId });
      const o = { ...res }; delete o._lives; delete o._visitedLives; delete o._visitsTotal; delete o._extras; delete o._world; return o;
    })(), 'xiuxian --scenario noschool vs Node');
    const badScenario = runRust(bin, ['--world', 'xiuxian', '--scenario', 'contract200', '--seeds', '4']);
    assert.equal(badScenario.status, 2, 'magic-only scenario on generic world exits 2');
  }

  // ---- Profile selection independent of world id (--profile/--policy) ----
  {
    const clean = (sim) => { const o = { ...sim }; delete o._lives; delete o._visitedLives; delete o._visitsTotal; delete o._extras; delete o._world; return o; };
    const genericOnMagic = runRust(bin, ['--world', 'magic', '--profile', 'generic', '--seeds', '20', '--json']);
    assert.equal(genericOnMagic.status, 0, genericOnMagic.stderr);
    const gm = JSON.parse(genericOnMagic.stdout);
    assert.equal(gm.profile, 'generic');
    const gmPolicy = genericPolicy({ rootId: entries.magic.rootId });
    const gmNode = simulateGeneric(entries.magic.world, entries.magic.Session, { seeds: 20, mode: 'natural', variant: 'natural', overlayAddIds: new Set(entries.magic.overlayAddIds), collect: true, lives: true, policy: gmPolicy, rootId: entries.magic.rootId });
    assert.deepEqual(gm.simulation, clean(gmNode), 'magic payload + --profile generic matches Node genericPolicy');
    assert.deepEqual(gm.extras, summarizeGeneric(gmNode, gmPolicy, entries.magic.world), 'magic payload + --profile generic extras');
    assert.deepEqual(gm.lives, gmNode._lives, 'magic payload + --profile generic lives');
    const gmDefault = runRust(bin, ['--world', 'magic', '--seeds', '20', '--json']);
    assert.equal(gmDefault.status, 0, gmDefault.stderr);
    assert.notDeepEqual(JSON.parse(gmDefault.stdout).simulation, gm.simulation, 'magic default profile differs from --profile generic');

    const xiGeneric = runRust(bin, ['--world', 'xiuxian', '--policy', 'generic', '--seeds', '30', '--json']);
    const xiDefault = runRust(bin, ['--world', 'xiuxian', '--seeds', '30', '--json']);
    assert.equal(xiGeneric.status, 0, xiGeneric.stderr);
    assert.equal(xiDefault.status, 0, xiDefault.stderr);
    assert.deepEqual(JSON.parse(xiGeneric.stdout).simulation, JSON.parse(xiDefault.stdout).simulation, 'xiuxian --policy generic == default');

    // Custom world id can reuse the magic profile via --profile magic (no world_id hardcode).
    const customDir = fs.mkdtempSync(path.join(os.tmpdir(), 'isekai-audit-sim-custom-'));
    try {
      const customPayload = { ...entries.magic.payload, world: 'custom_world' };
      const customPath = path.join(customDir, 'custom-payload.json');
      fs.writeFileSync(customPath, JSON.stringify(customPayload), 'utf8');
      const customMagic = runRust(bin, ['--input', customPath, '--profile', 'magic', '--seeds', '12', '--overlay-adds', entries.magic.overlayAddIds.join(','), '--json']);
      assert.equal(customMagic.status, 0, customMagic.stderr);
      const cm = JSON.parse(customMagic.stdout);
      assert.equal(cm.profile, 'magic');
      assert.equal(cm.worldId, 'custom_world');
      const magicDefault12 = runRust(bin, ['--world', 'magic', '--seeds', '12', '--json']);
      assert.equal(magicDefault12.status, 0, magicDefault12.stderr);
      const md12 = JSON.parse(magicDefault12.stdout);
      assert.deepEqual(cm.simulation, md12.simulation, 'custom world + --profile magic matches magic default simulation');
      assert.deepEqual(cm.lives, md12.lives, 'custom world + --profile magic matches magic default lives');
    } finally {
      fs.rmSync(customDir, { recursive: true, force: true });
    }
    log('rust --profile/--policy: ok (magic payload generic profile, xiuxian generic alias, custom world reuses magic profile)');
  }

  // ---- Legacy magic wrapper still agrees with generic magic audit ----
  {
    const legacyRes = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'audit_magic_world.mjs'), '--json', '--seeds', '30'], { cwd: ROOT, encoding: 'utf8', timeout: 120000, maxBuffer: 64 * 1024 * 1024 });
    assert.equal(legacyRes.status, 0, `audit_magic_world.mjs --json --seeds 30 failed: ${legacyRes.stderr}`);
    const legacy = JSON.parse(legacyRes.stdout);
    assert.equal(legacy.schema, 'isekai-magic-audit-report');
    assert.equal(legacy.tool, 'audit_magic_world');
    assert.equal(legacy.version, 3);
    const genericRes = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'audit_world.mjs'), '--world', 'magic', '--json', '--seeds', '30'], { cwd: ROOT, encoding: 'utf8', timeout: 120000, maxBuffer: 64 * 1024 * 1024 });
    const generic = JSON.parse(genericRes.stdout);
    assert.deepEqual(legacy.simulation, generic.simulation, 'legacy magic wrapper simulation == generic magic audit simulation');
    assert.deepEqual(legacy.findings, generic.findings, 'legacy magic wrapper findings == generic magic audit findings');
    log('legacy audit_magic_world wrapper vs generic audit (magic, 30 seeds): ok (simulation + findings identical)');
  }

  // ---- Single-run mode: no-school + --seed-base 500 for both worlds ----
  for (const w of WORLDS) {
    const defs = FIXTURES.filter((d) => d.world === w);
    const nsDef = defs.find((d) => d.mode === 'noschool');
    const nsArgs = ['--world', w, '--seeds', String(nsDef.seeds), '--mode', 'noschool', '--json', '--no-lives'];
    const rustNs = runRust(bin, nsArgs);
    assert.equal(rustNs.status, 0, rustNs.stderr);
    const rns = JSON.parse(rustNs.stdout);
    const expNs = nodeExpected.get(`${w}/${nsDef.name}`);
    assert.deepEqual(rns.simulation, expNs.simulation, `${w}: no-school simulation vs Node (incl. overlay counts)`);
    assert.deepEqual(rns.extras, expNs.extras, `${w}: no-school extras vs Node`);
    assert.equal(rns.lives, undefined, '--no-lives omits lives');
    const baseDef = defs.find((d) => (d.seedBase || 0) === 500);
    const rustBase = runRust(bin, ['--world', w, '--seeds', String(baseDef.seeds), '--seed-base', '500', '--json', '--no-lives']);
    assert.equal(rustBase.status, 0, rustBase.stderr);
    const rb = JSON.parse(rustBase.stdout);
    const expBase = nodeExpected.get(`${w}/${baseDef.name}`);
    assert.deepEqual(rb.simulation, expBase.simulation, `${w}: --seed-base 500 simulation vs Node (incl. overlay counts)`);
    assert.deepEqual(rb.extras, expBase.extras, `${w}: --seed-base 500 extras vs Node`);
    log(`rust --world ${w}: --mode noschool --seeds ${nsDef.seeds} and --seed-base 500 --seeds ${baseDef.seeds}: ok`);
  }

  // ---- Plain-JSON payload input equals web/data/<world>.js input; --no-collect omits extras ----
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'isekai-audit-sim-rs-'));
  try {
    for (const w of WORLDS) {
      const jsonPath = path.join(tmpDir, `${w}-payload.json`);
      fs.writeFileSync(jsonPath, JSON.stringify(entries[w].payload), 'utf8');
      const fromJson = runRust(bin, ['--input', jsonPath, '--seeds', '6', '--json', '--no-collect']);
      assert.equal(fromJson.status, 0, fromJson.stderr);
      const fj = JSON.parse(fromJson.stdout);
      assert.equal(fj.worldId, w, `${w}: plain JSON payload resolves world id from payload.world`);
      const fromJs = runRust(bin, ['--world', w, '--seeds', '6', '--json', '--no-collect']);
      assert.equal(fromJs.status, 0, fromJs.stderr);
      const jsRun = JSON.parse(fromJs.stdout);
      assert.deepEqual(fj.simulation, jsRun.simulation, `${w}: plain JSON payload input == web/data/${w}.js input`);
      assert.equal(fj.extras, undefined, '--no-collect omits extras');
      assert.deepEqual(fj.lives, jsRun.lives, `${w}: lives identical for both input forms`);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
  log('rust --input <json|world.js> (magic + xiuxian) and --no-collect: ok');

  // ---- CLI contract ----
  const magicJs = entries.magic.jsPath;
  const help = runRust(bin, ['--help']);
  assert.equal(help.status, 0, '--help exits 0');
  for (const needle of ['--world', '--root-id', '--input', '--seeds', '--seed-base', '--profile', '--scenario', '--overlay-adds', '--json', '--strict', '--fixtures', '--help']) {
    assert.ok(help.stdout.includes(needle), `--help mentions ${needle}`);
  }
  const badArg = runRust(bin, ['--definitely-not-an-option']);
  assert.equal(badArg.status, 2, 'unknown option exits 2');
  const badProfile = runRust(bin, ['--world', 'magic', '--profile', 'nope', '--seeds', '1']);
  assert.equal(badProfile.status, 2, 'invalid --profile exits 2');
  const badScenario = runRust(bin, ['--world', 'magic', '--scenario', 'nope', '--seeds', '1']);
  assert.equal(badScenario.status, 2, 'invalid --scenario exits 2');
  const badWorld = runRust(bin, ['--world', 'no-such-world-xyz', '--seeds', '1']);
  assert.equal(badWorld.status, 2, 'unknown --world exits 2');
  const badSeeds = runRust(bin, ['--input', magicJs, '--seeds', '0']);
  assert.equal(badSeeds.status, 2, '--seeds 0 exits 2');
  const badVariant = runRust(bin, ['--input', magicJs, '--variant', 'nope']);
  assert.equal(badVariant.status, 2, 'invalid --variant exits 2');
  const badRoot = runRust(bin, ['--input', magicJs, '--root-id', '0']);
  assert.equal(badRoot.status, 2, '--root-id 0 exits 2');
  const missingInput = runRust(bin, ['--input', path.join(SIM_DIR, 'does-not-exist.json')]);
  assert.equal(missingInput.status, 2, 'missing input exits 2');

  // Unsupported E1 mechanics must fail loudly (exit 2) instead of silently diverging.
  {
    const unsupported = JSON.parse(JSON.stringify(entries.magic.payload));
    unsupported.mechanics = { id: 'demo_rules', hooks: { canUse: true } };
    const badPath = path.join(os.tmpdir(), `isekai-audit-sim-unsupported-${process.pid}.json`);
    fs.writeFileSync(badPath, JSON.stringify(unsupported), 'utf8');
    try {
      const res = runRust(bin, ['--input', badPath, '--seeds', '1']);
      assert.equal(res.status, 2, 'unsupported payload.mechanics exits 2');
      assert.match(res.stderr, /mechanics|base mechanics/i, 'unsupported mechanics error explains the limit');
    } finally {
      fs.rmSync(badPath, { force: true });
    }
  }
  // Unsupported E3 script declared in a world manifest must also fail loudly.
  {
    const fakeCwd = fs.mkdtempSync(path.join(os.tmpdir(), 'isekai-audit-sim-manifest-'));
    try {
      fs.mkdirSync(path.join(fakeCwd, 'content', 'worlds'), { recursive: true });
      fs.mkdirSync(path.join(fakeCwd, 'web', 'data'), { recursive: true });
      fs.writeFileSync(path.join(fakeCwd, 'web', 'data', 'demo.js'), 'window.__WORLD_DEMO__=' + JSON.stringify(entries.magic.payload) + ';\n', 'utf8');
      fs.writeFileSync(path.join(fakeCwd, 'content', 'worlds', 'demo.json'), JSON.stringify({
        format: 'isekai-world-pack', version: 1, id: 'demo', playable: true, defaultRootId: '1000001',
        events: { base: 'data/x.json', overlays: [] },
        mechanics: { id: 'demo_rules', script: 'mechanics/demo_rules.js', minVersion: 1 },
      }), 'utf8');
      const res = spawnSync(bin, ['--world', 'demo', '--seeds', '1'], { cwd: fakeCwd, encoding: 'utf8', timeout: 60000 });
      assert.equal(res.status, 2, 'manifest E3 mechanics.script exits 2');
      assert.match(res.stderr, /mechanics|base mechanics/i, 'manifest mechanics error explains the limit');
    } finally {
      fs.rmSync(fakeCwd, { recursive: true, force: true });
    }
  }

  const strictOk = runRust(bin, ['--input', magicJs, '--seeds', '12', '--json', '--strict', '--no-lives', '--no-collect']);
  assert.equal(strictOk.status, 0, '--strict exits 0 for a clean natural magic run');
  assert.equal(JSON.parse(strictOk.stdout).simulation.pass, true);
  const xiuxianStrict = runRust(bin, ['--world', 'xiuxian', '--seeds', '12', '--json', '--strict', '--no-lives', '--no-collect']);
  assert.equal(xiuxianStrict.status, 0, '--strict exits 0 for a clean natural xiuxian run');
  assert.equal(JSON.parse(xiuxianStrict.stdout).simulation.pass, true);
  const minrollLoose = runRust(bin, ['--input', magicJs, '--seeds', '12', '--variant', 'minroll', '--json', '--no-lives', '--no-collect']);
  assert.equal(minrollLoose.status, 0, 'minroll without --strict exits 0');
  const minrollSim = JSON.parse(minrollLoose.stdout).simulation;
  assert.equal(minrollSim.pass, false, 'minroll 12 seeds hits dead loops / year>330 by design');
  const minrollStrict = runRust(bin, ['--input', magicJs, '--seeds', '12', '--variant', 'minroll', '--json', '--strict', '--no-lives', '--no-collect']);
  assert.equal(minrollStrict.status, 1, '--strict exits 1 when the simulation fails');
  log('rust CLI contract: ok (--help, --world/--root-id, exit 2 on bad args/missing world/unsupported mechanics, --strict exit codes)');

  log(`PASS audit_sim_rs: ${FIXTURES.length} fixed-seed fixtures / ${totalLives} lives across ${WORLDS.join('+')} + generic audit report metrics + legacy wrapper parity + CLI contract (Rust build: ${mode})`);
}

try {
  main();
} catch (e) {
  console.error('FAIL audit_sim_rs: ' + (e && e.stack ? e.stack : e));
  process.exit(1);
}
