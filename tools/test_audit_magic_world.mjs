// Self-test for tools/audit_magic_world.mjs:
// schema, clean-repo P0/P1, cwd independence, --out, --format, --help, and seeded-defect fixtures.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DEMON_FRAME_RE, DEMON_NEGATION_RE, DEMON_ACTIVE_RE, LEGACY_UNREACHABLE_9103 } from './audit-profiles/magic.mjs';

// Tightened 魔王 framing: broad tokens are no longer blanket frames; negation is same-clause only.
for (const broad of ['没有', '没', '知道', '证据', '借']) {
  assert.ok(!DEMON_FRAME_RE.test(broad), `DEMON_FRAME_RE must not use broad token ${broad}`);
}
assert.ok(DEMON_ACTIVE_RE.test('魔王本人下令'), 'active 魔王 verb still detected');
assert.ok(!DEMON_FRAME_RE.test('没有证据能证明魔王本人下令') && DEMON_NEGATION_RE.test('没有证据能证明魔王本人下令'), 'same-clause negation handled separately');
assert.equal(LEGACY_UNREACHABLE_9103.size, 6, 'six legacy 9103 record nodes allowlisted as unreachable by design');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(ROOT, 'tools', 'audit_magic_world.mjs');
const EXPECTED_VERSION = 3;
const run = (args, cwd = ROOT, script = SCRIPT) => spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8', timeout: 60000 });

const help = run(['--help']);
assert.equal(help.status, 0, '--help must exit 0');
assert.match(help.stdout, /用法: node tools\/audit_magic_world\.mjs/);
assert.match(help.stdout, /--strict/);
assert.match(help.stdout, /--out <dir>/);
assert.match(help.stdout, /--format/);
assert.match(help.stdout, /--full/);
assert.match(help.stdout, /--all-gates/);
assert.match(help.stdout, /退出码: 0 通过；1 存在 P0/);

const bad = run(['--definitely-not-an-option']);
assert.equal(bad.status, 2, 'unknown option must exit 2');
const badFormat = run(['--format', 'xml']);
assert.equal(badFormat.status, 2, 'invalid --format must exit 2');

const jsonRun = run(['--json', '--seeds', '12']);
assert.equal(jsonRun.status, 0, `audit --json must exit 0 on clean repo: ${jsonRun.stderr}`);
const report = JSON.parse(jsonRun.stdout);
assert.equal(report.schema, 'isekai-magic-audit-report', 'stable JSON schema id');
assert.equal(report.schemaVersion, 1, 'stable JSON schema version');
assert.equal(report.tool, 'audit_magic_world');
assert.equal(report.version, EXPECTED_VERSION);
assert.equal(report.mode, 'fast');
assert.equal(report.options.full, false);
assert.equal(report.world, 'magic');
assert.equal(report.profileSource, undefined, 'legacy wrapper keeps top-level contract (no generic-only profileSource)');
assert.equal(report.profileFallback, undefined, 'legacy wrapper keeps top-level contract (no generic-only profileFallback)');
assert.equal(report.scenario, undefined, 'legacy wrapper keeps top-level contract (no generic-only scenario)');
assert.equal(report.scenarios, undefined, 'legacy wrapper keeps top-level contract (no generic-only scenarios)');
assert.equal(report.options.scenario, undefined, 'legacy wrapper keeps options shape (no scenario)');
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
  assert.ok(typeof f.code === 'string' && /^[A-Z0-9_]+$/.test(f.code), 'finding code is stable uppercase');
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
assert.ok(Array.isArray(report.stats.probability.routes) && report.stats.probability.routes.length >= 8, 'key routes analysed');
assert.ok(report.stats.probability.routes.every((r) => r.reachable === r.total), 'all key routes statically reachable on clean repo');
assert.ok(report.stats.balance.claims && report.stats.balance.claims.staticChecked >= 78 && report.stats.balance.claims.staticMismatches === 0, 'POWER static claims pass on clean repo');
assert.ok(report.boundary && Array.isArray(report.boundary.variants) && report.boundary.variants.length === 3, 'boundary simulation variants present');
assert.ok(report.stats.semantics && report.stats.semantics.options.mismatches === 0, 'no overlay option label mismatches on clean repo');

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
  assert.ok(md.includes('## 关键路线概率') && md.includes('## POWER-SYSTEM 声明核对'), 'markdown report includes v2 stat sections');

  const mdOut = run(['--format', 'markdown', '--seeds', '6'], tmp);
  assert.equal(mdOut.status, 0, mdOut.stderr);
  assert.ok(mdOut.stdout.startsWith('# 魔幻世界辅助审查报告'), '--format markdown prints markdown');
  assert.ok(mdOut.stdout.includes('## 寿限门实测'), 'markdown stdout includes lifespan table');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

// --strict must still pass while P1 == 0.
const strictRun = run(['--seeds', '6', '--strict']);
assert.equal(strictRun.status, 0, `--strict must exit 0 when P1 == 0: ${strictRun.stderr}`);
assert.match(strictRun.stdout, /P0=0 P1=0/);

// --full / --all-gates: same schema, mode=full; default seeds become 1000 (override with --seeds for a fast smoke).
for (const flag of ['--full', '--all-gates']) {
  const fullRun = run([flag, '--json', '--seeds', '6']);
  assert.equal(fullRun.status, 0, `${flag} smoke must exit 0: ${fullRun.stderr}`);
  const fr = JSON.parse(fullRun.stdout);
  assert.equal(fr.schema, 'isekai-magic-audit-report');
  assert.equal(fr.schemaVersion, 1);
  assert.equal(fr.mode, 'full');
  assert.equal(fr.options.full, true);
  assert.equal(fr.options.seeds, 6);
  assert.equal(fr.summary.P0, 0);
  assert.equal(fr.summary.P1, 0);
  assert.ok(fr.stats.balance.claims.measuredSkippedReason, 'measured claims skipped below 500 seeds');
}
{
  const dry = run(['--full', '--json', '--seeds', '4']);
  const fr = JSON.parse(dry.stdout);
  assert.equal(fr.options.seeds, 4);
}

// ---- Seeded-defect fixtures (copy minimal tracked inputs to a temp repo; never touch the real repo) ----
const ATTRS = ['str', 'wit', 'mag', 'fam', 'phy', 'lick', 'agi', 'charm'];
const COL = {
  pid: 0, content: 1, weight: 2, years: 3, jump: 4, yes: 5, no: 6, type: 7, ismain: 8,
  site: 9, issite: 10, isprofession: 11, profession: 12, talent_id: 13, istalent_id: 14,
  deltalent: 15, branchyears: 16, number: 41, author: 42, like: 43, dislike: 44,
};
ATTRS.forEach((k, i) => { COL[k] = 17 + i; COL['less' + k] = 25 + i; COL['is' + k] = 33 + i; });

function makeFixtureRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'isekai-magic-audit-fx-'));
  const copy = (relPath) => {
    const src = path.join(ROOT, relPath);
    const dst = path.join(dir, relPath);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
  };
  for (const rel of [
    'tools/audit_magic_world.mjs', 'tools/audit_world.mjs',
    'tools/audit-lib/constants.mjs', 'tools/audit-lib/sim.mjs', 'tools/audit-lib/world.mjs',
    'tools/audit-profiles/magic.mjs', 'tools/audit-profiles/xiuxian.mjs',
    'web/data/magic.js', 'web/core/engine/engine-core.js',
    'content/worlds/magic.json',
  ]) copy(rel);
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/worlds/magic.json'), 'utf8'));
  for (const o of manifest.events.overlays) copy(o);
  if (manifest.events.base) copy(manifest.events.base);
  if (manifest.talents) copy(manifest.talents);
  const regionDir = path.join(ROOT, 'docs/magic-regions');
  for (const f of fs.readdirSync(regionDir)) if (f.endsWith('.md')) copy(`docs/magic-regions/${f}`);
  copy('docs/HANDOVER.md');
  return dir;
}
function loadPayload(dir) {
  const s = fs.readFileSync(path.join(dir, 'web/data/magic.js'), 'utf8');
  const m = /^window\.__WORLD_MAGIC__=([\s\S]*);\s*$/.exec(s);
  assert.ok(m, 'magic.js payload parse');
  return JSON.parse(m[1]);
}
function savePayload(dir, payload) {
  fs.writeFileSync(path.join(dir, 'web/data/magic.js'), 'window.__WORLD_MAGIC__=' + JSON.stringify(payload) + ';\n');
}
function rowFromEvent(ev) {
  const row = new Array(45).fill('');
  const num = (v, d) => (v === undefined || v === null || v === '' ? String(d) : String(v));
  row[COL.pid] = num(ev.pid, '');
  row[COL.content] = String(ev.content || '');
  row[COL.weight] = num(ev.weight, 1);
  row[COL.years] = num(ev.years, 0);
  row[COL.jump] = String(ev.jump || '');
  row[COL.yes] = String(ev.yes || '');
  row[COL.no] = String(ev.no || '');
  row[COL.type] = num(ev.type, 0);
  row[COL.ismain] = num(ev.ismain, 0);
  row[COL.site] = num(ev.site, 0);
  row[COL.issite] = num(ev.issite, 0);
  row[COL.talent_id] = num(ev.talent_id, 0);
  row[COL.istalent_id] = num(ev.istalent_id, 0);
  row[COL.deltalent] = num(ev.deltalent, 0);
  row[COL.branchyears] = String(ev.branchyears || '');
  ATTRS.forEach((k) => {
    row[COL[k]] = num(ev[k], 0);
    row[COL['less' + k]] = num(ev['less' + k], 100000);
    const isv = ev['is' + k];
    row[COL['is' + k]] = isv === undefined || isv === null || isv === '' ? null : String(isv);
  });
  row[COL.number] = num(ev.number, 0);
  row[COL.author] = String(ev.author || '');
  row[COL.like] = num(ev.like, 0);
  row[COL.dislike] = num(ev.dislike, 0);
  return row;
}
function addFixtureEvent(dir, ev) {
  const overlayRel = 'content/events/magic-disciplines.json';
  const overlay = JSON.parse(fs.readFileSync(path.join(dir, overlayRel), 'utf8'));
  overlay.add.push(ev);
  fs.writeFileSync(path.join(dir, overlayRel), JSON.stringify(overlay));
  const payload = loadPayload(dir);
  payload.events[String(ev.id)] = rowFromEvent(ev);
  savePayload(dir, payload);
}
function patchFixtureEvent(dir, id, fields) {
  const overlayRel = 'content/events/magic-bellfall.json';
  const overlay = JSON.parse(fs.readFileSync(path.join(dir, overlayRel), 'utf8'));
  const added = overlay.add.find((e) => Number(e.id) === Number(id));
  if (added) Object.assign(added, fields);
  else {
    let p = overlay.patch.find((e) => Number(e.id) === Number(id));
    if (!p) { p = { id: Number(id), set: {} }; overlay.patch.push(p); }
    Object.assign(p.set, fields);
  }
  fs.writeFileSync(path.join(dir, overlayRel), JSON.stringify(overlay));
  const payload = loadPayload(dir);
  const row = payload.events[String(id)];
  assert.ok(Array.isArray(row), `fixture event ${id} must exist in payload`);
  for (const [k, v] of Object.entries(fields)) {
    assert.ok(k in COL, `fixture patch field ${k} must map to a row column`);
    row[COL[k]] = v === null || v === undefined ? null : String(v);
  }
  savePayload(dir, payload);
}
function codesOf(report) {
  return new Set(report.findings.map((f) => f.code));
}
function findingOf(report, code) {
  return report.findings.find((f) => f.code === code);
}
function findingWithId(report, code, id) {
  return report.findings.find((f) => f.code === code && Array.isArray(f.ids) && f.ids.includes(id));
}

// Fixture A: semantic / marker / overlay defects that must be caught as findings.
{
  const dir = makeFixtureRepo();
  try {
    // weight leak + POWER static claim mismatch (generic 70 threshold changed 30 -> 31)
    patchFixtureEvent(dir, 9022001, { weight: 999999, isphy: 31 });
    // option label -> target mismatch: "换一个" pointing at a reward event, and "拒绝" pointing at a rewarding event
    addFixtureEvent(dir, { id: 9900001, pid: 1000001, weight: 0, content: '你面临一个选择。', yes: '换一个-9022001', no: '继续-9022001' });
    addFixtureEvent(dir, { id: 9900002, pid: 1000001, weight: 0, content: '有人向你提出请求。', yes: '拒绝-9022001', no: '离开-9022001' });
    // reward text vs numeric field mismatch + typo + separator-less bracket mismatch + punctuation typo
    addFixtureEvent(dir, { id: 9900003, pid: 1000001, weight: 0, content: '你获得了好处（力量+5），却遇到砫手。', str: 1 });
    addFixtureEvent(dir, { id: 9900011, pid: 1000001, weight: 0, content: '你获得了好处（智慧+1家境+1），却没有对应数值。' });
    addFixtureEvent(dir, { id: 9900012, pid: 1000001, weight: 0, content: '这段文字有重复标点，，需要修正。' });
    // marker leak: grant-only unlisted marker, unobtainable gate, remove-ungranted marker
    addFixtureEvent(dir, { id: 9900004, pid: 1000001, weight: 0, content: '记录一个无人读取的标记。', istalent_id: 8888 });
    addFixtureEvent(dir, { id: 9900005, pid: 1000001, weight: 0, content: '需要从未授予的标记。', talent_id: 8889 });
    addFixtureEvent(dir, { id: 9900006, pid: 1000001, weight: 0, content: '移除从未授予的标记。', deltalent: 8890 });
    // pid/parent consistency for overlay add
    addFixtureEvent(dir, { id: 9900007, pid: 9900007, weight: 0, content: '错误地以自身为根。' });
    addFixtureEvent(dir, { id: 9900008, pid: 9020316, weight: 0, content: '错误地挂在不引用它的父级下。' });
    // reachable overlay add with no inbound edge must be flagged as unreachable
    addFixtureEvent(dir, { id: 9900010, pid: 1000001, weight: 1, content: '一个没有任何入边的新事件。', jump: '1055000' });
    // overlay patch field sanity
    {
      const overlayRel = 'content/events/magic-bellfall.json';
      const overlay = JSON.parse(fs.readFileSync(path.join(dir, overlayRel), 'utf8'));
      overlay.patch.push({ id: 1000002, set: { bogus_field: 1 } });
      fs.writeFileSync(path.join(dir, overlayRel), JSON.stringify(overlay));
    }
    const fixtureScript = path.join(dir, 'tools', 'audit_magic_world.mjs');
    const res = run(['--json', '--seeds', '6'], dir, fixtureScript);
    assert.equal(res.status, 0, `fixture A default exit stays 0 (no P0): ${res.stderr}`);
    const rep = JSON.parse(res.stdout);
    assert.equal(rep.summary.P0, 0, 'fixture A must have no P0');
    assert.ok(rep.summary.P1 > 0, 'fixture A must have P1 findings');
    const codes = codesOf(rep);
    for (const code of [
      'WEIGHT_LEAK', 'POWER_CLAIM_MISMATCH', 'OPTION_LABEL_MISMATCH', 'BRACKET_MISMATCH', 'TYPO',
      'MARKER_GRANT_ONLY', 'MARKER_GATE_UNOBTAINABLE', 'MARKER_REMOVE_UNGRANTED',
      'ADD_PID_SELF_ROOT', 'ADD_PID_NOT_ANCESTOR', 'PATCH_FIELD_UNKNOWN', 'UNREACHABLE_OVERLAY_ADD',
    ]) assert.ok(codes.has(code), `fixture A must report ${code}; got ${[...codes].join(',')}`);
    assert.ok(findingOf(rep, 'UNREACHABLE_OVERLAY_ADD').ids.includes(9900010), 'UNREACHABLE_OVERLAY_ADD ids identify seeded event 9900010');
    const wl = findingWithId(rep, 'WEIGHT_LEAK', 9022066);
    assert.ok(wl && wl.ids.includes(9022067), `WEIGHT_LEAK ids identify hub 9022066 and leaked fallback 9022067; got ${JSON.stringify(findingOf(rep, 'WEIGHT_LEAK'))}`);
    assert.equal(wl.severity, 'P2', 'weight leak into a non-ending fallback is P2 (leak into type=1/2 end event is P1)');
    const opt = findingOf(rep, 'OPTION_LABEL_MISMATCH');
    assert.ok(opt.ids.includes(9900001) && opt.ids.includes(9900002), 'OPTION_LABEL_MISMATCH ids identify seeded option events');
    const br = findingOf(rep, 'BRACKET_MISMATCH');
    assert.ok(br.ids.includes(9900003), 'BRACKET_MISMATCH ids identify seeded reward event');
    assert.ok(br.ids.includes(9900011), 'BRACKET_MISMATCH ids identify seeded separator-less reward event');
    const typo = findingWithId(rep, 'TYPO', 9900003);
    assert.ok(typo, 'TYPO ids identify seeded typo event');
    const punctTypo = findingWithId(rep, 'TYPO', 9900012);
    assert.ok(punctTypo && punctTypo.message.includes('，，'), 'TYPO ids identify seeded overlay punctuation event');
    const grant = findingOf(rep, 'MARKER_GRANT_ONLY');
    assert.ok(grant.ids.includes(8888), 'MARKER_GRANT_ONLY ids identify seeded marker');
    const gate = findingOf(rep, 'MARKER_GATE_UNOBTAINABLE');
    assert.ok(gate.ids.includes(8889), 'MARKER_GATE_UNOBTAINABLE ids identify seeded marker');
    const rem = findingOf(rep, 'MARKER_REMOVE_UNGRANTED');
    assert.ok(rem.ids.includes(8890), 'MARKER_REMOVE_UNGRANTED ids identify seeded marker');
    assert.ok(findingOf(rep, 'ADD_PID_SELF_ROOT').ids.includes(9900007));
    assert.ok(findingOf(rep, 'ADD_PID_NOT_ANCESTOR').ids.includes(9900008));
    assert.ok(findingOf(rep, 'PATCH_FIELD_UNKNOWN').ids.includes(1000002));
    const claim = findingOf(rep, 'POWER_CLAIM_MISMATCH');
    assert.ok(claim.message.includes('9022001'), 'POWER_CLAIM_MISMATCH names the changed threshold event');

    // --strict must fail (exit 1) when P1 findings exist.
    const strictFixture = run(['--json', '--seeds', '6', '--strict'], dir, fixtureScript);
    assert.equal(strictFixture.status, 1, '--strict must exit 1 on P1 findings');
    assert.equal(JSON.parse(strictFixture.stdout).summary.exitCode, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// Fixture B: a P0 (missing jump target) must block the default exit code.
{
  const dir = makeFixtureRepo();
  try {
    patchFixtureEvent(dir, 1000002, { jump: '9999999' });
    const fixtureScript = path.join(dir, 'tools', 'audit_magic_world.mjs');
    const res = run(['--json', '--seeds', '4'], dir, fixtureScript);
    assert.equal(res.status, 1, 'P0 finding must exit 1 without --strict');
    const rep = JSON.parse(res.stdout);
    assert.ok(rep.summary.P0 >= 1, 'fixture B must have a P0');
    const p0 = findingOf(rep, 'MISSING_JUMP_TARGET');
    assert.ok(p0 && p0.severity === 'P0' && p0.ids.includes(1000002), 'MISSING_JUMP_TARGET P0 identifies 1000002');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

console.log(`PASS audit_magic_world self-test v${EXPECTED_VERSION}: schema/schemaVersion/mode, 8 sections, P0=${report.summary.P0}/P1=${report.summary.P1}/P2=${report.summary.P2}, simulation ${report.simulation.seeds} seeds pass, cwd independence, --out, --format markdown, --full/--all-gates, --strict, --help, seeded-defect fixtures (weight leak / option mismatch / reward mismatch / typo / marker leak / patch / pid / P0 / unreachable)`);
