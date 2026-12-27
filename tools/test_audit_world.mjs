#!/usr/bin/env node
/**
 * Self-test for the generic content-world audit (`tools/audit_world.mjs` + `tools/audit-profiles/`).
 *
 * Fast (default): CLI/schema contract, magic generic vs legacy wrapper parity, xiuxian generic run
 * without magic false positives, non-playable city world, cwd independence, --out/markdown, and a
 * synthetic `demo` world in a temp repo covering E2 attributes/resources/extra columns 45..48,
 * E3 mechanics script loading, rebuild-drift detection and absence of magic-only checks.
 * `--full`: additionally runs the heavy `--full` mode on magic + xiuxian (1000 natural + 500 no-school seeds).
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseHandoverHeadClaims } from './audit_world.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(ROOT, 'tools', 'audit_world.mjs');
const MAGIC_WRAPPER = path.join(ROOT, 'tools', 'audit_magic_world.mjs');
const FULL = process.argv.includes('--full');
const EXPECTED_VERSION = 4;
const run = (args, cwd = ROOT, script = SCRIPT) => spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8', timeout: 180000, maxBuffer: 64 * 1024 * 1024 });
const MAGIC_CODES = ['RETIRED_TERM', 'DEMON_KING_ACTIVE_SUBJECT', 'POWER_CLAIM_MISMATCH', 'ROUTE_MISSING', 'ROUTE_UNREACHABLE', 'ROUTE_ZERO_PROBABILITY', 'RARE_ROUTE_UNSAMPLED', 'LIFESPAN_THRESHOLD_ORDER', 'LIFESPAN_RATE_OUTLIER', 'COMBAT_THRESHOLD_UNREACHABLE', 'TYPO', 'MARKER_WHITELIST_STALE'];

function checkReportShape(r, world, profileId) {
  assert.equal(r.schema, 'isekai-world-audit-report');
  assert.equal(r.schemaVersion, 1);
  assert.equal(r.tool, 'audit_world');
  assert.equal(r.version, EXPECTED_VERSION);
  assert.equal(r.world, world);
  assert.equal(r.profile, profileId);
  assert.ok(['fast', 'full'].includes(r.mode));
  assert.ok(r.options && typeof r.options.seeds === 'number');
  assert.ok(r.summary && typeof r.summary.P0 === 'number');
  assert.deepEqual(r.sections.map((s) => s.id), ['integrity', 'reach', 'markers', 'simulation', 'text', 'balance', 'docs', 'conclusion']);
  assert.ok(Array.isArray(r.findings));
  assert.equal(r.findings.length, r.summary.total);
  for (const f of r.findings) {
    assert.ok(['P0', 'P1', 'P2'].includes(f.severity), 'finding severity');
    assert.ok(typeof f.code === 'string' && /^[A-Z0-9_]+$/.test(f.code), 'finding code uppercase');
    assert.ok(typeof f.message === 'string' && f.message.length > 0, 'finding message');
    if (f.ids !== undefined) assert.ok(Array.isArray(f.ids) && f.ids.every((n) => Number.isFinite(n)), 'finding ids numeric');
    if (f.files !== undefined) assert.ok(Array.isArray(f.files), 'finding files array');
  }
}
const codesOf = (r) => new Set(r.findings.map((f) => f.code));

// ---- Profile template scaffold ----
{
  const tplPath = path.join(ROOT, 'tools', 'audit-profiles', '_template.mjs');
  assert.ok(fs.existsSync(tplPath), 'profile template exists');
  const tplMod = await import(pathToFileURL(tplPath).href);
  const tpl = tplMod.default;
  assert.ok(tpl && tpl.id && tpl.sim, 'profile template exports a profile object');
  assert.ok(tpl.sim.scenarios && tpl.sim.scenarios.natural && tpl.sim.scenarios.noschool, 'template inherits natural/noschool scenarios');
  assert.ok(tpl.recordOnlyMarkers instanceof Set && tpl.addPidAncestorExempt instanceof Map, 'template has Set/Map defaults');
  const tplDoc = fs.readFileSync(path.join(ROOT, 'docs', 'NEW-WORLD-AUTHORING-GUIDE.md'), 'utf8');
  assert.ok(tplDoc.includes('tools/audit-profiles/_template.mjs'), 'authoring guide documents the profile template');
}

// ---- HANDOVER HEAD/origin-main claim parser (current + legacy formats) ----
assert.deepEqual(parseHandoverHeadClaims('HEAD == origin/main == `4f1b49d`'), { headClaim: '4f1b49d', originClaim: '4f1b49d' }, 'legacy HEAD == origin/main form');
assert.deepEqual(parseHandoverHeadClaims('`origin/main` is `4f1b49d`; local `HEAD` is the round-8 audit-fix commit on top of local `c572c11`'), { headClaim: '', originClaim: '4f1b49d' }, 'current form: only literal shas are claims');
assert.deepEqual(parseHandoverHeadClaims('`origin/main` is `4f1b49d`; local `HEAD` is `c572c11`'), { headClaim: 'c572c11', originClaim: '4f1b49d' }, 'current form with explicit HEAD sha');

// ---- CLI basics ----
const help = run(['--help']);
assert.equal(help.status, 0, '--help exits 0');
for (const needle of ['--world <ID>', '--root-id', '--full', '--strict', '--json', '--format', '--out <dir>', '--seeds', '退出码: 0']) {
  assert.ok(help.stdout.includes(needle), `--help mentions ${needle}`);
}
assert.equal(run(['--definitely-not-an-option']).status, 2, 'unknown option exits 2');
assert.equal(run(['--world', 'Bad World!']).status, 2, 'invalid --world exits 2');
assert.equal(run(['--format', 'xml']).status, 2, 'invalid --format exits 2');
assert.equal(run(['--world', 'no-such-world-xyz', '--json']).status, 2, 'missing manifest exits 2');
const badWorldHelp = run(['--world', 'xiuxian', '--help']);
assert.equal(badWorldHelp.status, 0);

// ---- Magic: generic path vs legacy wrapper ----
const magicSeeds = FULL ? '1000' : '8';
const magicArgs = ['--world', 'magic', '--json', '--seeds', magicSeeds];
if (FULL) magicArgs.splice(2, 0, '--full');
const magicRun = run(magicArgs);
assert.equal(magicRun.status, 0, `audit_world --world magic must exit 0: ${magicRun.stderr}`);
const magic = JSON.parse(magicRun.stdout);
checkReportShape(magic, 'magic', 'magic');
assert.equal(magic.summary.P0, 0, 'magic generic audit 0 P0');
assert.equal(magic.summary.P1, 0, 'magic generic audit 0 P1');
assert.equal(magic.summary.exitCode, 0);
assert.equal(magic.summary.P2, 0, 'magic audit clean: all legacy findings explicitly allowlisted/documented');
assert.ok(magic.stats.data.mergedEvents > 6000);
assert.equal(magic.stats.data.attributes.length, 8);
assert.equal(magic.stats.data.rebuildDrift, 0, 'magic payload matches manifest/overlay rebuild fields');
assert.ok(magic.stats.probability.routes.length >= 8, 'magic profile key routes still analysed');
assert.ok(magic.stats.balance.claims.staticChecked >= 87 && magic.stats.balance.claims.staticMismatches === 0, 'magic POWER static claims pass');
{
  const originShort = spawnSync('git', ['rev-parse', '--short', 'origin/main'], { cwd: ROOT, encoding: 'utf8' }).stdout.trim();
  const claim = magic.stats.docs && magic.stats.docs.originClaim;
  assert.ok(claim === '' || (originShort && originShort.startsWith(claim)), `HANDOVER origin/main claim must be absent or match actual origin/main (${claim} vs ${originShort})`);
}
assert.equal(magic.simulation.seeds, Number(magicSeeds));
assert.equal(magic.simulation.pass, true);
assert.equal(magic.stats.semantics.options.mismatches, 0);
assert.equal(magic.profileSource, 'tools/audit-profiles/magic.mjs', 'magic profile auto-discovered');
assert.equal(magic.profileFallback, false);
assert.equal(magic.scenario.name, 'natural', 'default scenario is natural');
assert.ok(Array.isArray(magic.scenarios) && ['natural', 'noschool', 'contract200', 'firestone-found', 'firestone-absorb'].every((n) => magic.scenarios.some((s) => s.name === n)), 'magic exposes named scenarios');
assert.ok(!codesOf(magic).has('PROFILE_GENERIC_FALLBACK'), 'profiled world has no generic fallback finding');
assert.ok(magic.stats.markers.unobtainableAllowlisted.length === 3 && magic.stats.markers.unobtainableUnlisted.length === 0, 'base marker gates allowlisted');
assert.deepEqual(magic.stats.markers.removesUngrantedAllowlisted.slice().sort((a, b) => a - b), [10, 407]);
assert.deepEqual(magic.stats.markers.unreachableGrantsAllowlisted.slice().sort((a, b) => a - b), [425, 426, 431]);
assert.ok(magic.stats.reach.legacyLeakWaived, 'legacy weight leaks documented waiver active');
assert.deepEqual(magic.stats.reach.unreachableBasePositive.allowlisted.slice().sort((a, b) => a - b), [1050101, 1050211, 1210211, 1210212, 1210213, 1220104], 'legacy positive-weight unreachable base events allowlisted');
assert.equal(magic.stats.reach.unreachableBasePositive.unlisted.length, 0, 'no unlisted positive-weight unreachable base events');
assert.equal(magic.stats.reach.unreachableBasePositive.stale.length, 0, 'no stale entries in unreachable-base allowlist');
assert.ok(magic.stats.text.legacyMismatchWaived, 'legacy bracket mismatches documented waiver active');
assert.equal(magic.stats.text.legacyMismatch, 120, 'legacy bracket mismatches include separator-less base text');
assert.equal(magic.stats.text.legacyMismatchEvents, 99, 'legacy bracket mismatch events include separator-less base text');
assert.equal(magic.stats.text.bracketsSeparatorless, 9, '9 separator-less legacy brackets parsed');
assert.equal(magic.stats.text.legacyMismatchWaiver.separatorlessMentions, 21, 'separator-less waiver locks 21 attribute mentions');
assert.ok(magic.stats.text.legacyPunctuationWaived, 'legacy punctuation documented waiver active');
assert.equal(magic.stats.text.punctuation.coveredHits, 0, 'overlay-covered punctuation typos are zero after round-9 patches');
assert.equal(magic.stats.text.punctuation.legacyEvents, 114, 'legacy punctuation waiver locks 114 base events (1100112/1100113 cleaned by round-12 term patches)');
assert.equal(magic.stats.text.punctuation.legacyMentions, 132, 'legacy punctuation waiver locks 132 mentions');
assert.deepEqual(magic.stats.semantics.options.legacyVerifiedFalsePositives, [1000510, 1001011, 1210120, 1240180, 1260100, 1260150], '6 legacy option heuristic false positives verified');
assert.equal(magic.stats.semantics.options.legacyMismatches, 0, 'no unlisted legacy option mismatches');
assert.deepEqual(magic.stats.data.deadPoolsAllowlisted.slice().sort((a, b) => a - b), [1050212, 1050221]);
assert.ok(magic.stats.reach.placeholders.unlisted.length === 0 && [1001042, 1001043, 1001044, 1001045].every((id) => magic.stats.reach.placeholders.allowlisted.includes(id)), 'base placeholders allowlisted');
if (FULL) {
  assert.equal(magic.mode, 'full');
  assert.equal(magic.options.full, true);
  assert.ok(magic.stats.balance.claims.measuredChecked >= 429, 'full magic checks 429 measured POWER claims');
  assert.equal(magic.stats.balance.claims.mismatches, 0, 'full magic POWER claims match');
  assert.ok(magic.stats.balance.claims.measuredTolerance.includes('exact'), 'measured tolerance is tight/exact');
  for (const key of ['str', 'wit', 'mag', 'fam', 'phy', 'agi', 'charm']) {
    assert.ok(magic.stats.balance.attrAtAge['60'] && magic.stats.balance.attrAtAge['60'][key], `attrAtAge 60 includes ${key}`);
    assert.ok(magic.stats.balance.attrAtAge['328'] && magic.stats.balance.attrAtAge['328'][key], `attrAtAge 328 includes ${key}`);
  }
  assert.equal(magic.stats.balance.attrAtAge['60'].lick, undefined, 'attrAtAge excludes the lick resource');
  assert.equal(magic.summary.P2, 0, 'full magic audit clean');
}

// Legacy wrapper stays on the old contract and matches generic magic results.
const legacySeeds = FULL ? '1000' : '8';
const legacyArgs = ['--json', '--seeds', legacySeeds];
if (FULL) legacyArgs.push('--full');
const legacyRun = run(legacyArgs, ROOT, MAGIC_WRAPPER);
assert.equal(legacyRun.status, 0, `audit_magic_world wrapper must exit 0: ${legacyRun.stderr}`);
const legacy = JSON.parse(legacyRun.stdout);
assert.equal(legacy.schema, 'isekai-magic-audit-report');
assert.equal(legacy.schemaVersion, 1);
assert.equal(legacy.tool, 'audit_magic_world');
assert.equal(legacy.version, 3);
assert.equal(legacy.world, 'magic');
assert.equal(legacy.profile, undefined, 'legacy wrapper does not add generic-only top-level fields');
assert.equal(legacy.options.world, undefined, 'legacy wrapper keeps old options shape');
assert.deepEqual(legacy.findings, magic.findings, 'legacy wrapper findings == generic magic findings');
assert.deepEqual(legacy.simulation, magic.simulation, 'legacy wrapper simulation == generic magic simulation');
assert.deepEqual(legacy.stats, magic.stats, 'legacy wrapper stats == generic magic stats');
assert.equal(legacy.summary.P0, 0);
assert.equal(legacy.summary.P1, 0);
assert.equal(run(['--world', 'xiuxian'], ROOT, MAGIC_WRAPPER).status, 2, 'legacy wrapper rejects non-magic --world');

// ---- Xiuxian: generic profile without magic assertions ----
const xiuxianArgs = ['--world', 'xiuxian', '--json', '--seeds', magicSeeds];
if (FULL) xiuxianArgs.splice(2, 0, '--full');
const xiuxianRun = run(xiuxianArgs);
assert.equal(xiuxianRun.status, 0, `audit_world --world xiuxian must exit 0: ${xiuxianRun.stderr}`);
const xiuxian = JSON.parse(xiuxianRun.stdout);
checkReportShape(xiuxian, 'xiuxian', 'xiuxian');
assert.equal(xiuxian.summary.P0, 0, 'xiuxian generic audit 0 P0 (legacy base defects are P1/P2 only)');
assert.equal(xiuxian.summary.exitCode, 0);
const xCodes = codesOf(xiuxian);
for (const code of MAGIC_CODES) assert.ok(!xCodes.has(code), `xiuxian generic audit must not emit magic-only finding ${code}`);
assert.equal(xiuxian.stats.probability.routes.length, 0, 'xiuxian has no magic key routes');
assert.equal(xiuxian.stats.balance.claims.staticChecked, 0, 'xiuxian has no POWER-SYSTEM static claims');
assert.equal(xiuxian.stats.balance.claims.measuredChecked, 0);
assert.equal(xiuxian.stats.balance.progression, null, 'xiuxian has no magic progression counters');
assert.equal(xiuxian.stats.docs.files, 0, 'xiuxian has no magic-regions docs dir');
assert.equal(xiuxian.profileSource, 'tools/audit-profiles/xiuxian.mjs', 'xiuxian profile auto-discovered');
assert.deepEqual(xiuxian.scenarios.map((s) => s.name), ['natural', 'noschool'], 'generic profile exposes natural/noschool scenarios only');
assert.ok(!codesOf(xiuxian).has('PROFILE_GENERIC_FALLBACK'));
assert.equal(xiuxian.stats.data.mergedEvents, 4554);
assert.equal(xiuxian.stats.data.rootId, 2000001);
assert.equal(xiuxian.stats.data.attributes.length, 8);
assert.equal(xiuxian.stats.data.rebuildDrift, 0);
assert.equal(xiuxian.simulation.seeds, Number(magicSeeds));
assert.equal(xiuxian.simulation.pass, true);
assert.ok(Array.isArray(xiuxian.stats.probability.routes) && xiuxian.stats.probability.routes.length === 0);
assert.ok(xiuxian.stats.balance.lifespan && Object.keys(xiuxian.stats.balance.lifespan).length === 0, 'generic extras lifespan empty');
assert.ok(xiuxian.stats.balance.combat && Object.keys(xiuxian.stats.balance.combat).length === 0, 'generic extras combat empty');
assert.ok(xiuxian.stats.balance.growthByBand && xiuxian.stats.balance.growthByBand['0-15'], 'generic growth bands collected');
assert.ok(xiuxian.stats.balance.attrAtAge && Object.keys(xiuxian.stats.balance.attrAtAge).length === 6);
assert.ok(xCodes.has('MISSING_JUMP_TARGET_LEGACY') || xiuxian.stats.data.missingTargets === 0, 'legacy missing targets reported as non-blocking legacy finding');
if (FULL) {
  assert.equal(xiuxian.mode, 'full');
  assert.equal(xiuxian.simulation.seeds, 1000);
  assert.equal(xiuxian.summary.P0, 0);
}

// ---- Named policy scenarios: explicit selection, default fast behavior unchanged ----
{
  const explicitNatural = run(['--world', 'magic', '--scenario', 'natural', '--json', '--seeds', '8']);
  assert.equal(explicitNatural.status, 0, explicitNatural.stderr);
  const en = JSON.parse(explicitNatural.stdout);
  const defaultFast = run(['--world', 'magic', '--json', '--seeds', '8']);
  assert.equal(defaultFast.status, 0, defaultFast.stderr);
  const df = JSON.parse(defaultFast.stdout);
  assert.equal(en.options.scenario, 'natural');
  assert.deepEqual(en.simulation, df.simulation, '--scenario natural == default fast run simulation');
  assert.deepEqual(en.findings, df.findings, '--scenario natural == default fast run findings');

  for (const [name, mode, seeds] of [['contract200', 'noschool', 200], ['firestone-found', 'natural', 500], ['firestone-absorb', 'natural', 500]]) {
    const quick = run(['--world', 'magic', '--scenario', name, '--json', '--seeds', '12']);
    assert.equal(quick.status, 0, `${name} quick run: ${quick.stderr}`);
    const r = JSON.parse(quick.stdout);
    assert.equal(r.options.scenario, name);
    assert.equal(r.scenario.name, name);
    assert.equal(r.scenario.mode, mode, `${name} scenario mode`);
    assert.equal(r.simulation.mode, mode, `${name} simulation mode`);
    assert.equal(r.simulation.seeds, 12, '--seeds overrides scenario default');
    assert.equal(r.simulation.pass, true, `${name} simulation passes`);
    assert.ok(r.scenarios.some((s) => s.name === name && s.seeds === seeds), `${name} metadata exposes default seeds ${seeds}`);
    const codes = codesOf(r);
    for (const bad of ['SIM_BOUNDARY_FAIL', 'RARE_ROUTE_UNSAMPLED', 'SIM_MARKER_RESIDUE']) assert.ok(!codes.has(bad), `${name} must not emit ${bad}`);
    if (name === 'contract200') assert.ok(!codes.has('COMBAT_THRESHOLD_UNREACHABLE'), 'contract200 declares combatThresholdCheck:false');
    const strictQuick = run(['--world', 'magic', '--scenario', name, '--json', '--seeds', '12', '--strict']);
    assert.equal(strictQuick.status, 0, `${name} quick --strict must exit 0: ${strictQuick.stderr}`);
  }
  const xiNoSchool = run(['--world', 'xiuxian', '--scenario', 'noschool', '--json', '--seeds', '6']);
  assert.equal(xiNoSchool.status, 0, xiNoSchool.stderr);
  const xn = JSON.parse(xiNoSchool.stdout);
  assert.equal(xn.scenario.name, 'noschool');
  assert.equal(xn.simulation.mode, 'noschool');
  assert.equal(xn.simulation.seeds, 6);
  assert.equal(run(['--world', 'magic', '--scenario', 'nope', '--json']).status, 2, 'unknown scenario exits 2');
  assert.equal(run(['--world', 'xiuxian', '--scenario', 'contract200', '--json']).status, 2, 'magic-only scenario rejected for generic world');
}

// Markdown / --out / cwd independence for the generic CLI.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'isekai-world-audit-'));
try {
  const fromTmp = run(['--world', 'xiuxian', '--json', '--seeds', '4'], tmp);
  assert.equal(fromTmp.status, 0, `audit_world must work from any cwd: ${fromTmp.stderr}`);
  assert.equal(JSON.parse(fromTmp.stdout).stats.data.mergedEvents, 4554);
  const outDir = path.join(tmp, 'out');
  const withOut = run(['--world', 'xiuxian', '--json', '--seeds', '4', '--out', outDir]);
  assert.equal(withOut.status, 0, withOut.stderr);
  assert.ok(fs.existsSync(path.join(outDir, 'report.json')));
  assert.ok(fs.existsSync(path.join(outDir, 'report.md')));
  const md = fs.readFileSync(path.join(outDir, 'report.md'), 'utf8');
  assert.ok(md.startsWith('# 修仙世界辅助审查报告（audit_world v4，world=xiuxian）'), 'generic markdown title');
  assert.ok(md.includes('## 数据完整性') && md.includes('## 结论'));
  assert.ok(!md.includes('## POWER-SYSTEM 声明核对') && !md.includes('## 关键路线概率'), 'xiuxian markdown omits magic-only sections');
  const mdMagic = run(['--world', 'magic', '--format', 'markdown', '--seeds', '4']);
  assert.equal(mdMagic.status, 0, mdMagic.stderr);
  assert.ok(mdMagic.stdout.startsWith('# 魔幻世界辅助审查报告（audit_world v4，world=magic）'));
  assert.ok(mdMagic.stdout.includes('## 关键路线概率') && mdMagic.stdout.includes('## POWER-SYSTEM 声明核对') && mdMagic.stdout.includes('## 寿限门实测'));
  const legacyMd = run(['--format', 'markdown', '--seeds', '4'], ROOT, MAGIC_WRAPPER);
  assert.equal(legacyMd.status, 0, legacyMd.stderr);
  assert.ok(legacyMd.stdout.startsWith('# 魔幻世界辅助审查报告（audit_magic_world v3）'), 'legacy markdown title preserved');
  const legacyText = run(['--seeds', '4'], ROOT, MAGIC_WRAPPER);
  assert.equal(legacyText.status, 0, legacyText.stderr);
  assert.ok(legacyText.stdout.includes('魔幻世界辅助审查 v3（audit_magic_world，mode=fast）'), 'legacy text header preserved');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

// ---- City: non-playable world reports WORLD_NO_EVENTS (P2) and exits 0 ----
const cityRun = run(['--world', 'city', '--json']);
assert.equal(cityRun.status, 0, `city must exit 0: ${cityRun.stderr}`);
const city = JSON.parse(cityRun.stdout);
checkReportShape(city, 'city', 'city');
assert.equal(city.stats.data.available, false);
assert.equal(city.summary.P0, 0);
assert.ok(codesOf(city).has('WORLD_NO_EVENTS'), 'city reports WORLD_NO_EVENTS P2');

// ---- Synthetic `demo` world: E2 attributes/resources/extra columns, E3 script, no magic rules ----
function makeDemoRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'isekai-world-audit-demo-'));
  const copy = (rel) => {
    const src = path.join(ROOT, rel);
    const dst = path.join(dir, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
  };
  for (const rel of [
    'tools/audit_world.mjs', 'tools/audit-lib/constants.mjs', 'tools/audit-lib/sim.mjs', 'tools/audit-lib/world.mjs',
    'tools/audit-profiles/magic.mjs', 'tools/audit-profiles/xiuxian.mjs',
    'web/core/engine/engine-core.js',
  ]) copy(rel);
  const write = (rel, data) => {
    const dst = path.join(dir, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.writeFileSync(dst, typeof data === 'string' ? data : JSON.stringify(data), 'utf8');
  };
  // E3 mechanics script (whitelisted web/mechanics/*.js) registering a no-op hook.
  write('web/mechanics/demo_rules.js', "window.IsekaiCore.registerMechanics('demo_rules', { version: 1, hooks: { canUse(ctx, rec, base) { return base(); } } });\n");
  write('content/worlds/demo.json', {
    format: 'isekai-world-pack', version: 1, id: 'demo', name: '演示世界', playable: true, randomSelectable: true,
    defaultRootId: '9000001',
    events: { base: 'content/events/demo-base.json', overlays: ['content/events/demo-overlay.json'] },
    mechanics: { id: 'demo_rules', script: 'mechanics/demo_rules.js', minVersion: 1 },
    attributes: [{ key: 'str', label: '力量', initial: 0 }, { key: 'qi', label: '真气', initial: 2, min: 0, max: 99 }],
    resources: [{ key: 'stone', label: '灵石', initial: 1, min: 0 }],
  });
  write('content/events/demo-base.json', [
    { id: 9000001, pid: 9000001, content: '你出生在演示世界。', weight: 1, years: 0, jump: '9000010' },
    { id: 9000010, pid: 9000001, content: '第一年：你见到女皇与维多利亚帝国，还有魔王。', weight: 1, years: 1, jump: '9000020' },
    { id: 9000020, pid: 9000001, content: '第二年：你获得（力量+1，真气+2）。', weight: 1, years: 2, type: 2, str: 1, effects: { qi: 2 }, resourceEffects: { stone: 3 } },
  ]);
  write('content/events/demo-overlay.json', {
    format: 'isekai-events-overlay', version: 1, world: 'demo',
    add: [
      { id: 9000030, pid: 9000001, content: '第三年：你得到（真气+1）。', weight: 1, years: 3, type: 2, effects: { qi: 1 }, resourceEffects: { stone: -1 }, gates: { qi: { min: 2 } } },
    ],
    patch: [{ id: 9000010, set: { content: '第一年（overlay）：你见到女皇与维多利亚帝国，还有魔王。' } }],
  });
  // Generated payload (49-column rows for events that declare E2 extra fields).
  const row = (id, pid, content, weight, years, jump, type, str, extra) => {
    const r = new Array(45).fill('');
    r[0] = String(pid); r[1] = content; r[2] = String(weight); r[3] = String(years); r[4] = jump || '';
    r[7] = String(type || 0); r[17] = String(str || 0);
    if (extra) {
      r[45] = extra.effects ? JSON.stringify(extra.effects) : '';
      r[46] = extra.resourceEffects ? JSON.stringify(extra.resourceEffects) : '';
      r[47] = extra.gates ? JSON.stringify(extra.gates) : '';
      r[48] = extra.resourceGates ? JSON.stringify(extra.resourceGates) : '';
    }
    return r;
  };
  const payload = {
    name: '演示世界', world: 'demo', roots: ['9000001'],
    mechanics: { id: 'demo_rules', script: 'mechanics/demo_rules.js', minVersion: 1 },
    attributes: [{ key: 'str', label: '力量', initial: 0 }, { key: 'qi', label: '真气', initial: 2, min: 0, max: 99 }],
    resources: [{ key: 'stone', label: '灵石', initial: 1, min: 0 }],
    events: {
      9000001: row(9000001, 9000001, '你出生在演示世界。', 1, 0, '9000010', 0, 0, null),
      9000010: row(9000010, 9000001, '第一年（overlay）：你见到女皇与维多利亚帝国，还有魔王。', 1, 1, '9000020', 0, 0, null),
      9000020: row(9000020, 9000001, '第二年：你获得（力量+1，真气+2）。', 1, 2, '', 2, 1, { effects: { qi: 2 }, resourceEffects: { stone: 3 } }),
      9000030: row(9000030, 9000001, '第三年：你得到（真气+1）。', 1, 3, '', 2, 0, { effects: { qi: 1 }, resourceEffects: { stone: -1 }, gates: { qi: { min: 2 } } }),
    },
  };
  write('web/data/demo.js', 'window.__WORLD_DEMO__=' + JSON.stringify(payload) + ';\n');
  return dir;
}

{
  const dir = makeDemoRepo();
  const demoScript = path.join(dir, 'tools', 'audit_world.mjs');
  try {
    const demoRun = run(['--world', 'demo', '--json', '--seeds', '6'], dir, demoScript);
    assert.equal(demoRun.status, 0, `demo world audit must exit 0: ${demoRun.stderr}`);
    const demo = JSON.parse(demoRun.stdout);
    checkReportShape(demo, 'demo', 'demo');
    assert.equal(demo.summary.P0, 0, 'demo world 0 P0');
    assert.equal(demo.summary.P1, 0, `demo world 0 P1 (got ${JSON.stringify(demo.findings.filter((f) => f.severity !== 'P2'))})`);
    const dCodes = codesOf(demo);
    for (const code of MAGIC_CODES) assert.ok(!dCodes.has(code), `demo generic world must not emit magic-only finding ${code}`);
    assert.ok(!dCodes.has('RETIRED_TERM') && !dCodes.has('DEMON_KING_ACTIVE_SUBJECT'), 'magic canon words in demo text are not flagged');
    assert.equal(demo.profileSource, 'builtin:generic', 'world without profile file uses generic default profile');
    assert.equal(demo.profileFallback, true);
    assert.ok(dCodes.has('PROFILE_GENERIC_FALLBACK'), 'generic fallback emits explicit PROFILE_GENERIC_FALLBACK notice');
    const fallbackFinding = demo.findings.find((f) => f.code === 'PROFILE_GENERIC_FALLBACK');
    assert.equal(fallbackFinding.severity, 'P2');
    assert.ok(fallbackFinding.message.includes('_template.mjs'), 'fallback notice points to profile template');
    assert.deepEqual(demo.scenarios.map((s) => s.name), ['natural', 'noschool'], 'generic fallback exposes natural/noschool scenarios');
    assert.equal(demo.stats.data.mergedEvents, 4);
    assert.equal(demo.stats.data.rebuildDrift, 0, 'demo overlay rebuild fields match payload');
    assert.equal(demo.stats.data.mechanicsScript, 'mechanics/demo_rules.js', 'E3 mechanics script loaded');
    assert.deepEqual(demo.stats.data.attributes, ['str', 'qi']);
    assert.deepEqual(demo.stats.data.resources, ['stone']);
    assert.ok(demo.stats.balance.attributes.qi, 'generic balance stats include custom E2 attribute qi');
    assert.ok(demo.stats.balance.gates.qi.is >= 1, 'E2 gates counted for custom attr');
    assert.equal(demo.simulation.seeds, 6);
    assert.equal(demo.simulation.pass, true, `demo simulation pass: ${JSON.stringify(demo.simulation)}`);
    assert.ok(demo.stats.balance.growthByBand['0-15'].qi !== undefined, 'growth tracks custom attr qi');
    assert.equal(demo.stats.balance.lifespan && Object.keys(demo.stats.balance.lifespan).length, 0);
    assert.equal(demo.stats.probability.routes.length, 0);
    // E2 state is actually applied by the real engine session: run a direct Node check via audit lives is not exposed,
    // so assert the static bracket check passed for the custom attr (no BRACKET_MISMATCH finding).
    assert.ok(!dCodes.has('BRACKET_MISMATCH'), 'custom attribute label 真气 maps to effects.qi in bracket check');

    // Auto-discovered profile file: adding tools/audit-profiles/demo.mjs enables world-specific checks.
    const demoProfilePath = path.join(dir, 'tools', 'audit-profiles', 'demo.mjs');
    fs.writeFileSync(demoProfilePath, [
      "import { genericPolicy } from '../audit-lib/sim.mjs';",
      'export default {',
      "  id: 'demo', title: '演示世界', displayName: '演示世界', rootId: 9000001,",
      "  retiredTerms: ['演示世界'],",
      '  sim: genericPolicy({ rootId: 9000001 }),',
      '};',
      '',
    ].join('\n'), 'utf8');
    const profiledRun = run(['--world', 'demo', '--json', '--seeds', '6'], dir, demoScript);
    assert.equal(profiledRun.status, 0, profiledRun.stderr);
    const profiled = JSON.parse(profiledRun.stdout);
    assert.equal(profiled.profileSource, 'tools/audit-profiles/demo.mjs', 'profile file auto-discovered for any world');
    assert.equal(profiled.profileFallback, false);
    assert.ok(!codesOf(profiled).has('PROFILE_GENERIC_FALLBACK'), 'profiled demo world has no fallback finding');
    assert.ok(codesOf(profiled).has('RETIRED_TERM'), 'auto-loaded demo profile world-specific check runs');
    assert.equal(profiled.stats.data.mergedEvents, 4);
    fs.unlinkSync(demoProfilePath);

    // Rebuild drift: stale generated payload (overlay patch not applied) must be caught as P1.
    const payloadFile = path.join(dir, 'web/data/demo.js');
    const staleText = fs.readFileSync(payloadFile, 'utf8').replace('第一年（overlay）：', '第一年（stale）：');
    fs.writeFileSync(payloadFile, staleText, 'utf8');
    const staleRun = run(['--world', 'demo', '--json', '--seeds', '4'], dir, demoScript);
    assert.equal(staleRun.status, 0, 'stale payload still exits 0 without --strict (P1 only)');
    const stale = JSON.parse(staleRun.stdout);
    assert.ok(codesOf(stale).has('DATA_REBUILD_STALE'), 'stale generated payload reports DATA_REBUILD_STALE');
    const strictStale = run(['--world', 'demo', '--json', '--seeds', '4', '--strict'], dir, demoScript);
    assert.equal(strictStale.status, 1, '--strict fails on P1 rebuild drift');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

console.log(`PASS audit_world self-test v${EXPECTED_VERSION}${FULL ? ' --full' : ''}: schema, magic generic==legacy wrapper, xiuxian generic (no magic false positives), named scenarios, profile template + auto-discovery + generic fallback notice, city WORLD_NO_EVENTS, cwd independence, --out/markdown, demo world (E2 attributes/resources/columns 45..48, E3 script, rebuild drift, no magic rules)`);
