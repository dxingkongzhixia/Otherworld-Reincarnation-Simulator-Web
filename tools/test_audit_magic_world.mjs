// Self-test for tools/audit_magic_world.mjs: schema, clean-repo P0/P1, cwd independence, --out, --help.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(ROOT, 'tools', 'audit_magic_world.mjs');
const run = (args, cwd = ROOT) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8', timeout: 60000 });

const help = run(['--help']);
assert.equal(help.status, 0, '--help must exit 0');
assert.match(help.stdout, /用法: node tools\/audit_magic_world\.mjs/);
assert.match(help.stdout, /--strict/);
assert.match(help.stdout, /--out <dir>/);

const bad = run(['--definitely-not-an-option']);
assert.equal(bad.status, 2, 'unknown option must exit 2');

const jsonRun = run(['--json', '--seeds', '12']);
assert.equal(jsonRun.status, 0, `audit --json must exit 0 on clean repo: ${jsonRun.stderr}`);
const report = JSON.parse(jsonRun.stdout);
assert.equal(report.tool, 'audit_magic_world');
assert.equal(report.version, 1);
assert.equal(report.world, 'magic');
assert.deepEqual(report.options.seeds, 12);
assert.ok(report.summary && typeof report.summary.P0 === 'number');
assert.equal(report.summary.P0, 0, 'clean repo must have 0 P0');
assert.equal(report.summary.P1, 0, 'clean repo must have 0 P1');
assert.equal(report.summary.exitCode, 0);
assert.equal(report.summary.ok, true);
assert.ok(Array.isArray(report.findings));
assert.equal(report.findings.length, report.summary.total);
for (const f of report.findings) {
  assert.ok(['P0', 'P1', 'P2'].includes(f.severity), 'finding severity');
  assert.ok(typeof f.code === 'string' && f.code.length > 0, 'finding code');
  assert.ok(typeof f.message === 'string' && f.message.length > 0, 'finding message');
  if (f.ids !== undefined) assert.ok(Array.isArray(f.ids) && f.ids.every((n) => Number.isFinite(n)), 'finding ids numeric');
  if (f.files !== undefined) assert.ok(Array.isArray(f.files), 'finding files array');
}
const sectionIds = report.sections.map((s) => s.id);
assert.deepEqual(sectionIds, ['integrity', 'reach', 'markers', 'simulation', 'text', 'balance', 'docs', 'conclusion']);
assert.ok(report.stats.data.mergedEvents > 6000, 'merged world loaded');
assert.ok(report.stats.data.missingTargets === 0, 'no missing targets on clean repo');
assert.equal(report.stats.reach.unreachableOverlayAdds, 0, 'all overlay adds statically reachable');
assert.ok(report.simulation && report.simulation.seeds === 12 && report.simulation.pass === true, 'simulation pass');

// cwd independence: run from a temp directory outside the repo.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'isekai-magic-audit-'));
try {
  const fromTmp = run(['--json', '--seeds', '6'], tmp);
  assert.equal(fromTmp.status, 0, `audit must work from any cwd: ${fromTmp.stderr}`);
  const r2 = JSON.parse(fromTmp.stdout);
  assert.equal(r2.summary.P0, 0);
  assert.equal(r2.summary.P1, 0);
  assert.equal(r2.stats.data.mergedEvents, report.stats.data.mergedEvents);

  const outDir = path.join(tmp, 'out');
  const withOut = run(['--json', '--seeds', '6', '--out', outDir]);
  assert.equal(withOut.status, 0, withOut.stderr);
  assert.ok(fs.existsSync(path.join(outDir, 'report.json')), '--out writes report.json');
  assert.ok(fs.existsSync(path.join(outDir, 'report.md')), '--out writes report.md');
  const written = JSON.parse(fs.readFileSync(path.join(outDir, 'report.json'), 'utf8'));
  assert.equal(written.tool, 'audit_magic_world');
  assert.equal(written.summary.P0, 0);
  const md = fs.readFileSync(path.join(outDir, 'report.md'), 'utf8');
  assert.ok(md.includes('# 魔幻世界辅助审查报告') && md.includes('## 数据完整性') && md.includes('## 结论'));
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

// --strict must still pass while P1 == 0.
const strictRun = run(['--seeds', '6', '--strict']);
assert.equal(strictRun.status, 0, `--strict must exit 0 when P1 == 0: ${strictRun.stderr}`);
assert.match(strictRun.stdout, /P0=0 P1=0/);

console.log(`PASS audit_magic_world self-test: schema, 8 sections, P0=${report.summary.P0}/P1=${report.summary.P1}/P2=${report.summary.P2}, simulation ${report.simulation.seeds} seeds pass, cwd independence, --out, --strict, --help`);
