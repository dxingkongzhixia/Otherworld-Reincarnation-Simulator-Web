#!/usr/bin/env node
/**
 * tools/test_audit_sim_rs.mjs
 *
 * Differential test for the optional Rust magic-audit simulator (`tools/audit-sim-rs/`).
 * It proves that the Rust simulator and the canonical Node engine / audit v3 unified policy
 * produce identical per-seed histories, years, final state, simulation metrics and balance extras.
 *
 * What it does:
 *   1. Builds the Rust binary (`cargo build --release`; on Windows without MSVC/Windows SDK it
 *      falls back to `--target x86_64-pc-windows-gnu` + rust-lld + the rust-mingw self-contained libs).
 *   2. Runs `cargo test` (unit tests + committed fixture expectations).
 *   3. Runs the Rust binary on every fixture in `tools/audit-sim-rs/fixtures/` and compares with
 *      fresh Node-engine results (histories, final state, simulation metrics, extras).
 *   4. Runs the Rust binary in single-run mode and compares with Node:
 *        - natural 30 seeds vs `tools/audit_magic_world.mjs --json --seeds 30` report
 *          (`report.simulation` + `report.stats.balance` extras),
 *        - no-school 20 seeds, `--seed-base 500`, plain-JSON input vs `web/data/magic.js`.
 *   5. CLI contract checks (--help, bad args exit 2, --strict exit codes, --no-collect/--no-lives).
 *
 * Usage:
 *   node tools/test_audit_sim_rs.mjs                     # run everything (skips with a notice if cargo is missing)
 *   node tools/test_audit_sim_rs.mjs --update-fixtures   # regenerate fixtures/*.json expected blocks from Node
 *   node tools/test_audit_sim_rs.mjs --require-rust      # fail (instead of skip) when cargo is missing
 *
 * Sync rule: when engine-core.js semantics or the audit tool's unified policy/statistics change,
 * update the Node tool, this test, and regenerate fixtures with `--update-fixtures`.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadMagicWorld, simulate, summarizeExtras } from './audit_magic_world.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SIM_DIR = path.join(ROOT, 'tools', 'audit-sim-rs');
const FIX_DIR = path.join(SIM_DIR, 'fixtures');
const MAGIC_JS = path.join(ROOT, 'web', 'data', 'magic.js');
const UPDATE = process.argv.includes('--update-fixtures');
const REQUIRE_RUST = process.argv.includes('--require-rust') || process.env.ISEKAI_REQUIRE_RUST === '1';

// Fixed-seed fixtures. `seedBase` shifts the logical seed range (seeds seedBase+1..seedBase+N).
// Contract / firestone `stone=found|absorb` policies are intentionally NOT here: the Node audit's
// unified policy does not simulate them either (they stay covered by test_magic_bellfall / POWER claims).
const FIXTURES = [
  { name: 'natural-30', description: 'Natural unified policy, seeds 1-30 (mirrors magic-audit --seeds 30)', mode: 'natural', variant: 'natural', seedBase: 0, seeds: 30, collect: true },
  { name: 'noschool-20', description: 'No-school unified policy, seeds 1-20', mode: 'noschool', variant: 'natural', seedBase: 0, seeds: 20, collect: true },
  { name: 'natural-seedbase500-25', description: 'Natural unified policy, seeds 501-525 (locks --seed-base semantics)', mode: 'natural', variant: 'natural', seedBase: 500, seeds: 25, collect: true },
  { name: 'maxroll-20', description: 'Boundary variant: constant rng=0.9999999, seeds 1-20, no extras (audit boundary run)', mode: 'natural', variant: 'maxroll', seedBase: 0, seeds: 20, collect: false },
  { name: 'minroll-12', description: 'Boundary variant: constant rng=0, seeds 1-12, no extras (may dead-loop / pass year 330 by design)', mode: 'natural', variant: 'minroll', seedBase: 0, seeds: 12, collect: false },
  { name: 'alt-20', description: 'Boundary variant: alternate-choice policy (always no unless a dead-end is avoided), seeds 1-20', mode: 'natural', variant: 'alt', seedBase: 0, seeds: 20, collect: false },
];

function log(msg) { process.stdout.write(msg + '\n'); }

function stripOverlayAdds(sim) {
  const s = { ...sim };
  delete s.overlayAddsVisited;
  delete s.overlayAddsTotal;
  return s;
}

function buildExpected(world, Session, def) {
  const res = simulate(world, Session, {
    seeds: def.seeds, seedBase: def.seedBase || 0, mode: def.mode, variant: def.variant,
    overlayAddIds: new Set(), collect: def.collect, lives: true,
  });
  const expected = { simulation: res, lives: res._lives };
  if (def.collect) expected.extras = summarizeExtras(res);
  delete res._lives; delete res._visitedLives; delete res._visitsTotal; delete res._extras;
  return expected;
}

function serializeFixture(def, expected) {
  const head = {
    format: 'isekai-audit-sim-fixture', version: 1, name: def.name, description: def.description,
    mode: def.mode, variant: def.variant, seedBase: def.seedBase || 0, seeds: def.seeds, collect: !!def.collect,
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
  const res = spawnSync(bin, args, { cwd: ROOT, encoding: 'utf8', timeout: opts.timeout || 300000, maxBuffer: 512 * 1024 * 1024 });
  return res;
}

function main() {
  const cargo = findCargo();
  if (!cargo) {
    const msg = 'SKIP test_audit_sim_rs: Rust toolchain (cargo) not found; Node audit v3 remains the canonical simulator.';
    if (REQUIRE_RUST) { console.error(msg.replace('SKIP', 'FAIL')); process.exit(1); }
    log(msg);
    return;
  }
  log(`cargo: ${cargo}`);
  const { bin, testArgs, testEnv, mode } = buildRust(cargo);
  assert.ok(fs.existsSync(bin), `Rust binary missing after build: ${bin}`);
  log(`rust build: ok (${mode}) -> ${path.relative(ROOT, bin)}`);

  // ---- Node side: fresh expectations from the canonical engine + audit policy ----
  const { World, Session, payload } = loadMagicWorld(ROOT);
  const world = new World(payload);
  const nodeExpected = new Map();
  for (const def of FIXTURES) nodeExpected.set(def.name, buildExpected(world, Session, def));

  fs.mkdirSync(FIX_DIR, { recursive: true });
  const fixtureFilesOnDisk = fs.readdirSync(FIX_DIR).filter((f) => f.endsWith('.json')).sort();
  const expectedFiles = FIXTURES.map((d) => `${d.name}.json`).sort();
  if (UPDATE) {
    for (const def of FIXTURES) {
      const file = path.join(FIX_DIR, `${def.name}.json`);
      fs.writeFileSync(file, serializeFixture(def, nodeExpected.get(def.name)), 'utf8');
      log(`fixture updated: ${path.relative(ROOT, file)}`);
    }
  } else {
    assert.deepEqual(fixtureFilesOnDisk, expectedFiles, 'fixtures/ must contain exactly the registered fixture files; run with --update-fixtures if the list changed');
    for (const def of FIXTURES) {
      const file = path.join(FIX_DIR, `${def.name}.json`);
      const fx = JSON.parse(fs.readFileSync(file, 'utf8'));
      const exp = nodeExpected.get(def.name);
      assert.deepEqual(stripOverlayAdds(fx.expected.simulation), stripOverlayAdds(exp.simulation), `fixture ${def.name}: committed simulation expectation is stale vs Node; run --update-fixtures`);
      assert.deepEqual(fx.expected.lives, exp.lives, `fixture ${def.name}: committed lives expectation is stale vs Node; run --update-fixtures`);
      if (exp.extras) assert.deepEqual(fx.expected.extras, exp.extras, `fixture ${def.name}: committed extras expectation is stale vs Node; run --update-fixtures`);
    }
  }

  // ---- cargo test (unit tests + committed fixtures) ----
  const testRes = runCargo(cargo, testArgs, testEnv);
  if (testRes.status !== 0) {
    throw new Error(`cargo ${testArgs.join(' ')} failed:\n${testRes.stdout}\n${testRes.stderr}`);
  }
  const testSummary = (testRes.stdout || '').split(/\r?\n/).filter((l) => /^test result:/.test(l));
  log(`cargo test: ok (${testSummary.join(' | ')})`);

  // ---- Rust --fixtures vs Node engine ----
  const fxRes = runRust(bin, ['--input', MAGIC_JS, '--fixtures', FIX_DIR, '--json', '--strict']);
  assert.equal(fxRes.status, 0, `audit-sim-rs --fixtures --strict must exit 0:\n${fxRes.stderr}\n${fxRes.stdout.slice(0, 2000)}`);
  const fxReport = JSON.parse(fxRes.stdout);
  assert.equal(fxReport.schema, 'isekai-audit-sim-fixture-run');
  assert.equal(fxReport.fixtures.length, FIXTURES.length);
  let totalLives = 0;
  for (const item of fxReport.fixtures) {
    const def = FIXTURES.find((d) => d.name === item.name);
    assert.ok(def, `unexpected fixture in Rust output: ${item.name}`);
    const exp = nodeExpected.get(def.name);
    assert.equal(item.expectedChecked, true, `${def.name}: expected block checked`);
    assert.equal(item.expectedOk, true, `${def.name}: Rust expectedOk (${JSON.stringify(item.mismatches).slice(0, 600)})`);
    assert.deepEqual(item.mismatches, [], `${def.name}: no mismatches`);
    assert.deepEqual(stripOverlayAdds(item.simulation), stripOverlayAdds(exp.simulation), `${def.name}: Rust simulation vs Node`);
    assert.deepEqual(item.lives, exp.lives, `${def.name}: Rust lives/histories vs Node`);
    if (def.collect) assert.deepEqual(item.extras, exp.extras, `${def.name}: Rust extras vs Node`);
    totalLives += item.lives.length;
  }
  log(`rust --fixtures vs Node: ok (${FIXTURES.length} fixtures, ${totalLives} lives, histories/years/final state/simulation/extras identical)`);

  // ---- Single-run mode: natural 30 seeds vs the Node audit v3 report ----
  const auditRes = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'audit_magic_world.mjs'), '--json', '--seeds', '30'], { cwd: ROOT, encoding: 'utf8', timeout: 120000, maxBuffer: 64 * 1024 * 1024 });
  assert.equal(auditRes.status, 0, `audit_magic_world.mjs --json --seeds 30 failed: ${auditRes.stderr}`);
  const auditReport = JSON.parse(auditRes.stdout);
  const rust30 = runRust(bin, ['--input', MAGIC_JS, '--seeds', '30', '--json']);
  assert.equal(rust30.status, 0, rust30.stderr);
  const r30 = JSON.parse(rust30.stdout);
  assert.equal(r30.schema, 'isekai-audit-sim-rs-report');
  assert.equal(r30.schemaVersion, 1);
  assert.equal(r30.tool, 'audit-sim-rs');
  assert.deepEqual(r30.world, { events: auditReport.stats.data.mergedEvents, roots: world.roots.length }, 'world event/root counts');
  assert.deepEqual(stripOverlayAdds(r30.simulation), stripOverlayAdds(auditReport.simulation), 'Rust single-run simulation vs audit report.simulation (30 natural seeds)');
  const bal = auditReport.stats.balance;
  const prog = bal.progression;
  const reportExtras = {
    lifespan: bal.lifespan, combat: bal.combat, growth: bal.growthByBand, topGrowthEvents: bal.topGrowthEvents, attrAtAge: bal.attrAtAge,
    d9902: prog.d9902, visited1100107: prog.visited1100107, r180: prog.r180, r180With202: prog.r180With202,
    hub1000928: prog.hub1000928, hub1000928Ok: prog.hub1000928Ok, groups1210181: prog.groups1210181,
  };
  for (const [rustKey, expectedVal] of Object.entries(reportExtras)) {
    assert.deepEqual(r30.extras[rustKey], expectedVal, `Rust extras.${rustKey} vs audit report stats.balance extras`);
  }
  assert.deepEqual(stripOverlayAdds(r30.simulation), stripOverlayAdds(nodeExpected.get('natural-30').simulation));
  log('rust single-run vs audit_magic_world.mjs --seeds 30: ok (simulation + 12 balance extras identical)');

  // ---- Single-run mode: no-school 20 seeds ----
  const rustNs = runRust(bin, ['--input', MAGIC_JS, '--seeds', '20', '--mode', 'noschool', '--json', '--no-lives']);
  assert.equal(rustNs.status, 0, rustNs.stderr);
  const rns = JSON.parse(rustNs.stdout);
  const expNs = nodeExpected.get('noschool-20');
  assert.deepEqual(stripOverlayAdds(rns.simulation), stripOverlayAdds(expNs.simulation), 'no-school simulation vs Node');
  assert.deepEqual(rns.extras, expNs.extras, 'no-school extras vs Node');
  assert.equal(rns.lives, undefined, '--no-lives omits lives');
  log('rust --mode noschool --seeds 20: ok (simulation + extras identical)');

  // ---- Single-run mode: --seed-base 500 ----
  const rustBase = runRust(bin, ['--input', MAGIC_JS, '--seeds', '25', '--seed-base', '500', '--json', '--no-lives']);
  assert.equal(rustBase.status, 0, rustBase.stderr);
  const rb = JSON.parse(rustBase.stdout);
  const expBase = nodeExpected.get('natural-seedbase500-25');
  assert.deepEqual(stripOverlayAdds(rb.simulation), stripOverlayAdds(expBase.simulation), '--seed-base 500 simulation vs Node');
  assert.deepEqual(rb.extras, expBase.extras, '--seed-base 500 extras vs Node');
  log('rust --seed-base 500 --seeds 25: ok (same seeds/metrics as Node seedBase=500)');

  // ---- Plain-JSON payload input equals web/data/magic.js input; --no-collect omits extras ----
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'isekai-audit-sim-rs-'));
  try {
    const jsonPath = path.join(tmpDir, 'magic-payload.json');
    fs.writeFileSync(jsonPath, JSON.stringify(payload), 'utf8');
    const fromJson = runRust(bin, ['--input', jsonPath, '--seeds', '6', '--json', '--no-collect']);
    assert.equal(fromJson.status, 0, fromJson.stderr);
    const fj = JSON.parse(fromJson.stdout);
    const fromJs = runRust(bin, ['--input', MAGIC_JS, '--seeds', '6', '--json', '--no-collect']);
    assert.equal(fromJs.status, 0, fromJs.stderr);
    const jsRun = JSON.parse(fromJs.stdout);
    assert.deepEqual(fj.simulation, jsRun.simulation, 'plain JSON payload input == magic.js assignment input');
    assert.equal(fj.extras, undefined, '--no-collect omits extras');
    assert.deepEqual(fj.lives, jsRun.lives, 'lives identical for both input forms');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
  log('rust --input <json|magic.js> and --no-collect: ok');

  // ---- CLI contract ----
  const help = runRust(bin, ['--help']);
  assert.equal(help.status, 0, '--help exits 0');
  for (const needle of ['--input', '--seeds', '--seed-base', '--json', '--strict', '--fixtures', '--help']) {
    assert.ok(help.stdout.includes(needle), `--help mentions ${needle}`);
  }
  const badArg = runRust(bin, ['--definitely-not-an-option']);
  assert.equal(badArg.status, 2, 'unknown option exits 2');
  const badSeeds = runRust(bin, ['--input', MAGIC_JS, '--seeds', '0']);
  assert.equal(badSeeds.status, 2, '--seeds 0 exits 2');
  const badVariant = runRust(bin, ['--input', MAGIC_JS, '--variant', 'nope']);
  assert.equal(badVariant.status, 2, 'invalid --variant exits 2');
  const missingInput = runRust(bin, ['--input', path.join(SIM_DIR, 'does-not-exist.json')]);
  assert.equal(missingInput.status, 2, 'missing input exits 2');

  const strictOk = runRust(bin, ['--input', MAGIC_JS, '--seeds', '12', '--json', '--strict', '--no-lives', '--no-collect']);
  assert.equal(strictOk.status, 0, '--strict exits 0 for a clean natural run');
  assert.equal(JSON.parse(strictOk.stdout).simulation.pass, true);
  const minrollLoose = runRust(bin, ['--input', MAGIC_JS, '--seeds', '12', '--variant', 'minroll', '--json', '--no-lives', '--no-collect']);
  assert.equal(minrollLoose.status, 0, 'minroll without --strict exits 0');
  const minrollSim = JSON.parse(minrollLoose.stdout).simulation;
  assert.equal(minrollSim.pass, false, 'minroll 12 seeds hits dead loops / year>330 by design');
  const minrollStrict = runRust(bin, ['--input', MAGIC_JS, '--seeds', '12', '--variant', 'minroll', '--json', '--strict', '--no-lives', '--no-collect']);
  assert.equal(minrollStrict.status, 1, '--strict exits 1 when the simulation fails');
  log('rust CLI contract: ok (--help, exit 2 on bad args, --strict exit codes)');

  log(`PASS audit_sim_rs: ${FIXTURES.length} fixed-seed fixtures / ${totalLives} lives + audit v3 report metrics + CLI contract (Rust build: ${mode})`);
}

try {
  main();
} catch (e) {
  console.error('FAIL audit_sim_rs: ' + (e && e.stack ? e.stack : e));
  process.exit(1);
}
