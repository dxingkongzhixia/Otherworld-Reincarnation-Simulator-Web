#!/usr/bin/env node
/**
 * Unified v2 check gate.
 *
 * Default: fast steps (contracts/logic/storage/plugins/reverse-kit, no browser).
 * --all: every step including browser E2E.
 * --dry-run: print/select steps without executing.
 * --json: machine-readable report on stdout (progress goes to stderr).
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WORKSPACE_TMP = process.env.ISEKAI_DEPS_ROOT || path.resolve(ROOT, '..', '_tmp');
const REPORT_ROOT = path.join(ROOT, '_tmp', 'check');
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const E2E_DEPS = process.env.E2E_DEPS || path.join(WORKSPACE_TMP, 'e2e');
const SQL_DEPS = process.env.STORE_DEPS || path.join(WORKSPACE_TMP, 'sqlite-wasm-validation');
const API_LIBS = process.env.API_LIBS || path.join(WORKSPACE_TMP, 'api-v1', 'pylibs');

const STEPS = [
  { id: 'knowledge-map', category: 'ops', fast: true, cmd: 'node', args: ['tools/build_knowledge.mjs', '--check'] },
  { id: 'contracts', category: 'contract', fast: true, cmd: 'node', args: ['tools/contract-check.mjs', '--all'] },
  { id: 'simulate', category: 'logic', fast: true, cmd: 'node', args: ['tools/simulate.mjs', '60'] },
  { id: 'magic-audit', category: 'logic', fast: true, cmd: 'node', args: ['tools/audit_magic_world.mjs', '--json'] },
  { id: 'magic-audit-selftest', category: 'logic', fast: true, cmd: 'node', args: ['tools/test_audit_magic_world.mjs'] },
  { id: 'magic-audit-sim-rs', category: 'logic', fast: true, cmd: 'node', args: ['tools/test_audit_sim_rs.mjs'] },
  { id: 'magic-audit-full', category: 'logic', fast: false, cmd: 'node', args: ['tools/audit_magic_world.mjs', '--full', '--json'] },
  { id: 'world-audit-selftest', category: 'logic', fast: true, cmd: 'node', args: ['tools/test_audit_world.mjs'] },
  { id: 'world-audit-xiuxian', category: 'logic', fast: true, cmd: 'node', args: ['tools/audit_world.mjs', '--world', 'xiuxian', '--json'] },
  { id: 'world-audit-full', category: 'logic', fast: false, cmd: 'node', args: ['tools/test_audit_world.mjs', '--full'] },
  { id: 'core-equivalence', category: 'logic', fast: true, cmd: 'node', args: ['tools/test_core_equivalence.mjs'] },
  { id: 'engine-mechanics', category: 'logic', fast: true, cmd: 'node', args: ['tools/test_engine_mechanics.mjs'] },
  { id: 'engine-attributes', category: 'logic', fast: true, cmd: 'node', args: ['tools/test_engine_attributes.mjs'] },
  { id: 'mechanics-script', category: 'logic', fast: true, cmd: 'node', args: ['tools/test_mechanics_script.mjs'] },
  { id: 'event-designer', category: 'logic', fast: true, cmd: 'node', args: ['tools/test_designer_core.mjs'] },
  { id: 'app-boot', category: 'logic', fast: true, cmd: 'node', args: ['tools/test_app_boot.mjs'] },
  { id: 'app-flow', category: 'logic', fast: true, cmd: 'node', args: ['tools/test_app_flow.mjs'] },
  { id: 'restoration-m1', category: 'logic', fast: true, cmd: 'node', args: ['tools/test_restoration_m1.mjs'] },
  { id: 'restoration-m2', category: 'logic', fast: true, cmd: 'node', args: ['tools/test_restoration_m2.mjs'] },
  { id: 'restoration-bond', category: 'logic', fast: true, cmd: 'node', args: ['tools/test_restoration_bond.mjs'] },
  { id: 'restoration-m3', category: 'logic', fast: true, cmd: 'node', args: ['tools/test_restoration_m3.mjs'] },
  { id: 'm4-ui', category: 'logic', fast: true, cmd: 'python', args: ['tools/test_m4_ui.py'] },
  { id: 'content-world', category: 'logic', fast: true, cmd: 'python', args: ['tools/test_content_world.py'] },
  { id: 'save-transfer', category: 'logic', fast: true, cmd: 'node', args: ['tools/test_save_transfer.mjs'] },
  { id: 'store-default', category: 'storage', fast: true, cmd: 'node', args: ['tools/test_store_default.mjs'] },
  { id: 'store-compat', category: 'storage', fast: true, cmd: 'node', args: ['tools/test_store_compat.mjs'] },
  { id: 'store-runtime', category: 'storage', fast: true, cmd: 'node', args: ['tools/test_runtime.mjs'] },
  { id: 'store-ports', category: 'storage', fast: true, cmd: 'node', args: ['tools/test_store_ports.mjs'] },
  { id: 'embedded-python', category: 'ops', fast: true, cmd: 'python', args: ['tools/test_embedded_python.py'] },
  { id: 'extension-contracts', category: 'plugin', fast: true, cmd: 'node', args: ['tools/test_extension_contracts.mjs'] },
  { id: 'm0-baseline', category: 'logic', fast: true, cmd: 'node', args: ['tools/test_m0_baseline.mjs'] },
  { id: 'local-core-runtime', category: 'logic', fast: true, cmd: 'node', args: ['tools/test_local_core_runtime.mjs'] },
  { id: 'sdk-kernel', category: 'plugin', fast: true, cmd: 'node', args: ['tools/test_sdk_kernel.mjs'] },
  { id: 'plugin-package-library', category: 'plugin', fast: true, cmd: 'node', args: ['tools/test_plugin_package_library.mjs'], requires: [SQL_DEPS] },
  { id: 'plugin-world-runtime', category: 'plugin', fast: true, cmd: 'node', args: ['tools/test_plugin_world_runtime.mjs'] },
  { id: 'declarative-world', category: 'plugin', fast: true, cmd: 'node', args: ['tools/test_declarative_world.mjs'], requires: [SQL_DEPS] },
  { id: 'slot-host', category: 'plugin', fast: true, cmd: 'node', args: ['tools/test_slot_host.mjs'] },
  { id: 'ai-policy', category: 'ai', fast: true, cmd: 'python', args: ['tools/test_ai_policy.py'] },
  { id: 'ai-service', category: 'ai', fast: true, cmd: 'node', args: ['tools/test_ai_service.mjs'] },
  { id: 'reverse-kit', category: 'reverse', fast: true, requiresSource: true, cmd: 'python', args: ['tools/test_reverse_kit.py'] },
  { id: 'reverse-evidence', category: 'reverse', fast: true, requiresSource: true, cmd: 'python', args: ['tools/test_reverse_evidence.py'] },
  { id: 'claims', category: 'reverse', fast: true, requiresSource: true, cmd: 'python', args: ['tools/test_claims.py'] },
  { id: 'method-evidence', category: 'reverse', fast: true, requiresSource: true, cmd: 'python', args: ['tools/test_method_evidence.py'] },
  { id: 'reverse-m3-tools', category: 'reverse', fast: true, requiresSource: true, cmd: 'python', args: ['tools/test_rev_m3_tools.py'] },
  { id: 'pipeline-executor', category: 'reverse', fast: true, cmd: 'python', args: ['tools/test_pipeline_executor.py'] },
  { id: 'backup-restore', category: 'ops', fast: true, cmd: 'python', args: ['tools/test_backup_restore.py'] },
  { id: 'resource-guard', category: 'ops', fast: true, cmd: 'python', args: ['tools/test_resource_guard.py'] },
  { id: 'deploy-templates', category: 'ops', fast: true, cmd: 'python', args: ['tools/test_deploy_templates.py'] },
  { id: 'extensions-browser', category: 'plugin', fast: false, cmd: 'node', args: ['tools/test_extensions_browser.mjs'], requires: [CHROME, E2E_DEPS] },
  { id: 'plugin-world-browser', category: 'plugin', fast: false, cmd: 'node', args: ['tools/test_plugin_world_browser.mjs'], requires: [CHROME, E2E_DEPS] },
  { id: 'declarative-world-browser', category: 'plugin', fast: false, cmd: 'node', args: ['tools/test_declarative_world_browser.mjs'], requires: [CHROME, E2E_DEPS] },

  { id: 'api-v1', category: 'api', fast: false, cmd: 'node', args: ['tools/test_api_v1.mjs'], requires: [API_LIBS] },
  { id: 'hosted-policy', category: 'api', fast: true, cmd: 'python', args: ['tools/test_hosted_policy.py'] },
  { id: 'remote-store', category: 'api', fast: false, cmd: 'node', args: ['tools/test_remote_store.mjs'], requires: [API_LIBS] },
  { id: 'export-import', category: 'api', fast: false, cmd: 'node', args: ['tools/test_export_import.mjs'], requires: [API_LIBS] },
  { id: 'hosted-votes', category: 'api', fast: false, cmd: 'node', args: ['tools/test_hosted_votes.mjs'], requires: [API_LIBS] },

  { id: 'e2e', category: 'browser', fast: false, cmd: 'node', args: ['tools/e2e.mjs', 'xiuxian'], requires: [CHROME, E2E_DEPS] },
  { id: 'content-world-browser', category: 'browser', fast: false, cmd: 'node', args: ['tools/test_content_world_browser.mjs'], requires: [CHROME, E2E_DEPS] },
  { id: 'event-designer-browser', category: 'browser', fast: false, cmd: 'node', args: ['tools/test_event_designer_browser.mjs'], requires: [CHROME, E2E_DEPS] },
  { id: 'screen-adaptation', category: 'browser', fast: false, cmd: 'node', args: ['tools/test_screen_adaptation.mjs'], requires: [CHROME, E2E_DEPS] },
  { id: 'restoration-play-ui', category: 'browser', fast: false, cmd: 'node', args: ['tools/test_restoration_play_ui.mjs'], requires: [CHROME, E2E_DEPS] },
  { id: 'restoration-intro-ui', category: 'browser', fast: false, cmd: 'node', args: ['tools/test_restoration_intro_ui.mjs'], requires: [CHROME, E2E_DEPS] },
  { id: 'restoration-audio-triggers', category: 'browser', fast: false, cmd: 'node', args: ['tools/test_restoration_audio_triggers.mjs'], requires: [CHROME, E2E_DEPS] },
  { id: 'restoration-worldcut', category: 'browser', fast: false, cmd: 'node', args: ['tools/test_restoration_worldcut.mjs'], requires: [CHROME, E2E_DEPS] },
  { id: 'restoration-strengthen', category: 'browser', fast: false, cmd: 'node', args: ['tools/test_restoration_strengthen.mjs'], requires: [CHROME, E2E_DEPS] },
  { id: 'restoration-bond-ui', category: 'browser', fast: false, cmd: 'node', args: ['tools/test_restoration_bond_ui.mjs'], requires: [CHROME, E2E_DEPS] },
  { id: 'e2e-meta', category: 'browser', fast: false, cmd: 'node', args: ['tools/e2e_meta.mjs'], requires: [CHROME, E2E_DEPS] },
  { id: 'e2e-gift', category: 'browser', fast: false, cmd: 'node', args: ['tools/e2e_gift.mjs'], requires: [CHROME, E2E_DEPS] },
  { id: 'e2e-local', category: 'browser', fast: false, cmd: 'node', args: ['tools/e2e_local.mjs'], requires: [CHROME, E2E_DEPS] },
  { id: 'resource-chain', category: 'browser', fast: false, cmd: 'node', args: ['tools/test_resource_chain.mjs'], requires: [CHROME, E2E_DEPS] },
  { id: 'resource-cache-protocols', category: 'browser', fast: false, cmd: 'node', args: ['tools/test_resource_cache_protocols.mjs'], requires: [CHROME, E2E_DEPS] },
  { id: 'local-entry', category: 'browser', fast: false, cmd: 'node', args: ['tools/test_local_entry.mjs'], requires: [CHROME, E2E_DEPS] },
  { id: 'remote-entry', category: 'browser', fast: false, cmd: 'node', args: ['tools/test_remote_entry.mjs'], requires: [CHROME, E2E_DEPS, API_LIBS] },
  { id: 'hosted-browser', category: 'browser', fast: false, cmd: 'node', args: ['tools/test_hosted_browser.mjs'], requires: [CHROME, E2E_DEPS, API_LIBS] },
];

function parseArgs(argv) {
  const opts = {
    all: false, dryRun: false, json: false, failFast: false, strict: false,
    only: [], categories: new Set(),
  };
  const categoryFlags = {
    '--contracts': 'contract', '--logic': 'logic', '--storage': 'storage',
    '--api': 'api', '--plugins': 'plugin', '--reverse': 'reverse',
    '--browser': 'browser', '--ops': 'ops',
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--all') opts.all = true;
    else if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--json') opts.json = true;
    else if (arg === '--fail-fast') opts.failFast = true;
    else if (arg === '--strict') opts.strict = true;
    else if (arg === '--only') {
      const value = argv[++i];
      if (!value) throw new Error('--only requires a step id');
      opts.only.push(value);
    } else if (categoryFlags[arg]) opts.categories.add(categoryFlags[arg]);
    else if (arg === '--help' || arg === '-h') opts.help = true;
    else throw new Error('unknown argument: ' + arg);
  }
  return opts;
}

function sha256File(file) {
  return new Promise((resolve) => {
    if (!fs.existsSync(file)) return resolve(null);
    const h = crypto.createHash('sha256');
    const stream = fs.createReadStream(file);
    stream.on('data', (chunk) => h.update(chunk));
    stream.on('end', () => resolve(h.digest('hex')));
    stream.on('error', () => resolve(null));
  });
}

function selected(opts) {
  if (opts.only.length) {
    const set = new Set(opts.only);
    return STEPS.filter((step) => set.has(step.id));
  }
  if (opts.all) return STEPS.slice();
  if (opts.categories.size) return STEPS.filter((step) => opts.categories.has(step.category));
  return STEPS.filter((step) => step.fast);
}

function sourceApk() {
  const source = path.join(ROOT, 'source');
  if (!fs.existsSync(source)) return null;
  const apk = fs.readdirSync(source).filter((f) => f.endsWith('.apk')).sort()[0];
  return apk ? path.join(source, apk) : null;
}

function missingRequires(step) {
  const missing = (step.requires || []).filter((p) => !fs.existsSync(p));
  if (step.requiresSource && !sourceApk()) missing.push('source/*.apk');
  return missing;
}

function now() {
  return new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
}

function stamp() {
  return new Date().toISOString().replace(/[:.]/g, '-').replace('T', '_').replace('Z', '');
}

function runStep(step) {
  return new Promise((resolve) => {
    const started = Date.now();
    const cmd = step.cmd === 'node' ? process.execPath : step.cmd;
    const child = spawn(cmd, step.args, { cwd: ROOT, shell: false, env: process.env });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      try { child.kill(); } catch (e) { /* ignore */ }
    }, step.timeoutMs || 15 * 60 * 1000);
    child.stdout.on('data', (d) => { stdout += d.toString(); if (stdout.length > 60000) stdout = stdout.slice(-60000); });
    child.stderr.on('data', (d) => { stderr += d.toString(); if (stderr.length > 60000) stderr = stderr.slice(-60000); });
    child.on('error', (error) => {
      clearTimeout(timer);
      resolve({ status: 'fail', exitCode: null, durationMs: Date.now() - started, stdout, stderr: stderr + '\n' + error.message });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      const status = timedOut ? 'fail' : (code === 0 ? 'pass' : 'fail');
      resolve({ status, exitCode: code, durationMs: Date.now() - started, stdout, stderr, timedOut });
    });
  });
}

function printReport(report, opts) {
  if (opts.json) return;
  const lines = [];
  lines.push('isekai check: ' + (report.ok ? 'PASS' : 'FAIL'));
  lines.push('run: ' + report.runId);
  if (report.warnings.length) lines.push('warnings: ' + report.warnings.length);
  for (const step of report.steps) {
    lines.push(`  ${step.status.padEnd(7)} ${step.id} (${step.category}) ${step.durationMs}ms`);
  }
  lines.push('report: ' + report.reportPath);
  console.log(lines.join('\n'));
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exit(2);
  }
  if (opts.help) {
    console.log('usage: node tools/check.mjs [--all] [--dry-run] [--json] [--fail-fast] [--strict] [--only id] [--contracts|--logic|--storage|--api|--plugins|--reverse|--browser|--ops]');
    process.exit(0);
  }

  const steps = selected(opts);
  const runId = 'check-' + stamp();
  const dir = path.join(REPORT_ROOT, runId);
  fs.mkdirSync(dir, { recursive: true });
  const source = path.join(ROOT, 'source');
  const apk = fs.existsSync(source) ? fs.readdirSync(source).filter((f) => f.endsWith('.apk')).sort()[0] : null;
  const sourcePath = apk ? path.join(source, apk) : null;
  const savePath = path.join(ROOT, 'saves', 'isekai.db');
  const sourceBefore = sourcePath ? await sha256File(sourcePath) : null;
  const saveBefore = await sha256File(savePath);
  const report = {
    format: 'isekai-check-report', version: 1, runId,
    startedAt: now(), finishedAt: null, ok: false, dryRun: Boolean(opts.dryRun),
    source: sourcePath ? { path: path.relative(ROOT, sourcePath).replace(/\\/g, '/'), sha256: sourceBefore } : null,
    save: saveBefore ? { path: 'saves/isekai.db', sha256: saveBefore } : null,
    warnings: [], steps: [], reportPath: null,
  };

  if (opts.dryRun) {
    for (const step of steps) {
      const missing = missingRequires(step);
      report.steps.push({
        id: step.id, category: step.category, status: missing.length ? 'skip' : 'planned',
        command: [step.cmd].concat(step.args).join(' '), missing, durationMs: 0,
      });
      if (missing.length) report.warnings.push(step.id + ' missing dependencies: ' + missing.join(', '));
    }
    report.ok = true;
  } else {
    for (let i = 0; i < steps.length; i++) {
      const step = steps[i];
      const missing = missingRequires(step);
      if (missing.length) {
        report.steps.push({ id: step.id, category: step.category, status: 'skip', command: [step.cmd].concat(step.args).join(' '), missing, durationMs: 0 });
        report.warnings.push(step.id + ' missing dependencies: ' + missing.join(', '));
        if (opts.strict) { report.ok = false; break; }
        continue;
      }
      if (!opts.json) process.stdout.write(`[${i + 1}/${steps.length}] ${step.category}/${step.id} ... `);
      const result = await runStep(step);
      report.steps.push(Object.assign({ id: step.id, category: step.category, command: [step.cmd].concat(step.args).join(' ') }, result));
      if (!opts.json) process.stdout.write(result.status + '\n');
      if (result.status !== 'pass' && opts.failFast) {
        report.ok = false;
        break;
      }
    }
    report.ok = report.steps.every((step) => step.status === 'pass' || step.status === 'skip');
    if (opts.strict && report.steps.some((step) => step.status === 'skip')) report.ok = false;
  }

  if (!opts.dryRun) {
    const sourceAfter = sourcePath ? await sha256File(sourcePath) : null;
    const saveAfter = await sha256File(savePath);
    if (sourcePath && sourceBefore !== sourceAfter) {
      report.warnings.push('source APK hash changed');
      report.ok = false;
    }
    if (saveBefore && saveBefore !== saveAfter) {
      report.warnings.push('formal save hash changed');
      report.ok = false;
    }
  }
  report.finishedAt = now();
  report.reportPath = path.join(dir, 'report.json');
  fs.writeFileSync(report.reportPath, JSON.stringify(report, null, 2), 'utf-8');
  printReport(report, opts);
  if (opts.json) console.log(JSON.stringify(report));
  process.exit(report.ok ? 0 : 1);
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
});
