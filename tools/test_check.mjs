import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function sha(file) {
  if (!fs.existsSync(file)) return null;
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function run(args) {
  const proc = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'check.mjs')].concat(args), {
    cwd: ROOT, encoding: 'utf8', timeout: 300000,
  });
  let report = null;
  try { report = JSON.parse(proc.stdout.trim().split('\n').pop()); } catch (e) { /* ignore */ }
  return { status: proc.status, report, stdout: proc.stdout, stderr: proc.stderr };
}

const apkDir = path.join(ROOT, 'source');
// `source/` is gitignored (the APK is absent on clean checkouts): guard the hash checks and let
// check.mjs's `requiresSource` steps skip explicitly instead of crashing with ENOENT.
const sourcePresent = fs.existsSync(apkDir) && fs.statSync(apkDir).isDirectory();
const apk = sourcePresent ? fs.readdirSync(apkDir).filter((f) => f.endsWith('.apk')).sort()[0] || null : null;
const sourceHash = apk ? sha(path.join(apkDir, apk)) : null;
const saveHash = sha(path.join(ROOT, 'saves', 'isekai.db'));

const dry = run(['--dry-run', '--json']);
assert.equal(dry.status, 0, dry.stderr);
assert.ok(dry.report && dry.report.dryRun === true && dry.report.ok === true);
assert.ok(dry.report.steps.length >= 15, dry.report.steps.length);
assert.ok(fs.existsSync(dry.report.reportPath));
if (!sourcePresent) {
  const reverseSteps = dry.report.steps.filter((s) => ['reverse-kit', 'reverse-evidence', 'claims', 'method-evidence', 'reverse-m3-tools'].includes(s.id));
  assert.equal(reverseSteps.length, 5, 'APK-dependent reverse steps are still listed');
  assert.ok(reverseSteps.every((s) => s.status === 'skip' && s.missing.includes('source/*.apk')), 'source/ absent -> reverse steps skip explicitly');
}

const browser = run(['--dry-run', '--json', '--browser']);
assert.equal(browser.status, 0, browser.stderr);
assert.ok(browser.report.steps.length >= 10, browser.report.steps.length);
assert.ok(browser.report.steps.every((s) => s.category === 'browser'));
assert.ok(browser.report.steps.every((s) => s.status === 'planned' || s.status === 'skip'));

const contracts = run(['--only', 'contracts', '--json']);
assert.equal(contracts.status, 0, contracts.stderr);
assert.ok(contracts.report && contracts.report.ok === true);
assert.deepEqual(contracts.report.steps.map((s) => [s.id, s.status]), [['contracts', 'pass']]);
assert.ok(fs.existsSync(contracts.report.reportPath));

if (apk) assert.equal(sha(path.join(apkDir, apk)), sourceHash, 'source changed');
else assert.equal(fs.existsSync(apkDir), sourcePresent, 'source/ directory presence changed during test');
assert.equal(sha(path.join(ROOT, 'saves', 'isekai.db')), saveHash, 'formal save changed');
console.log(`CHECK GATE TEST PASS${sourcePresent && apk ? '' : ' (source/ absent: APK hash check skipped, reverse steps verified as explicit skips)'}`);
