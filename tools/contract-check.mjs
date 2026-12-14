#!/usr/bin/env node
/**
 * v2 contract-check
 *
 * 只读校验 contracts/ 下的 schema、样例和静态业务规则。
 * 不启动浏览器、不连接网络、不写数据库、不修改契约文件。
 *
 * 用法：
 *   node tools/contract-check.mjs --all
 *   node tools/contract-check.mjs --schemas --strict
 *   node tools/contract-check.mjs --examples --json
 *   node tools/contract-check.mjs --business
 *
 * 依赖：Ajv 8 + ajv-formats，放在项目外的 _tmp/contract-check。
 * 可用 CONTRACT_DEPS 覆盖依赖目录。
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONTRACTS_DIR = path.join(ROOT, 'contracts');
const EXAMPLES_DIR = path.join(CONTRACTS_DIR, 'examples');
const DEPS_DIR = process.env.CONTRACT_DEPS
  ? path.resolve(process.env.CONTRACT_DEPS)
  : path.resolve(ROOT, '..', '_tmp', 'contract-check');
const REPORT_DIR = path.resolve(ROOT, '..', '_tmp', 'contract-check', 'reports');

const SECRET_KEYS = new Set([
  'password', 'passwordhash', 'sessiontoken', 'accesstoken',
  'refreshtoken', 'aikey', 'serverinternalid',
]);
const ALLOWED_WORLDS = new Set(['magic', 'xiuxian', 'city']);
const ALLOWED_SECTIONS = new Set([
  'profile', 'active_run', 'lives', 'life_events',
  'award_rains', 'award_balls', 'plugin_state',
]);
const EXPECTED_INVALID_KEYWORD = {
  negative: 'minimum',
  secret: 'additionalProperties',
  network: 'required',
  entry: 'pattern',
};

const args = process.argv.slice(2);
const options = parseArgs(args);
if (options.help) {
  printHelp();
  process.exit(0);
}

const phases = [];
const errors = [];
const warnings = [];

function parseArgs(argv) {
  const out = {
    help: false, json: false, strict: false,
    schemas: false, examples: false, business: false, all: false,
  };
  for (const arg of argv) {
    if (arg === '--help' || arg === '-h') out.help = true;
    else if (arg === '--json') out.json = true;
    else if (arg === '--strict') out.strict = true;
    else if (arg === '--schemas') out.schemas = true;
    else if (arg === '--examples') out.examples = true;
    else if (arg === '--business') out.business = true;
    else if (arg === '--all') out.all = true;
    else {
      console.error(`[FAIL] unknown argument: ${arg}`);
      console.error('Use --help for usage.');
      process.exit(2);
    }
  }
  const selected = [out.schemas, out.examples, out.business].filter(Boolean).length;
  if (!out.all && selected > 1) {
    console.error('[FAIL] choose only one of --schemas / --examples / --business, or use --all');
    process.exit(2);
  }
  if (!out.all && selected === 0) out.all = true;
  return out;
}

function printHelp() {
  console.log(`v2 contract-check

Usage:
  node tools/contract-check.mjs --all
  node tools/contract-check.mjs --schemas
  node tools/contract-check.mjs --examples
  node tools/contract-check.mjs --business

Options:
  --all        run all gates (default)
  --schemas    check schema JSON, meta and cross-file $ref
  --examples   check valid/invalid examples
  --business   check static business rules
  --json       print machine-readable JSON only
  --strict     treat warnings as failures
  --help       show this help

Dependencies:
  ajv@8 and ajv-formats@3 in _tmp/contract-check (or CONTRACT_DEPS).

Exit codes:
  0 pass, 1 contract failure, 2 argument error,
  3 dependency/environment error, 4 contracts directory missing.
`);
}

function addPhase(name, { ok, checked = 0, phaseErrors = [], phaseWarnings = [] }) {
  for (const e of phaseErrors) errors.push({ phase: name, ...e });
  for (const w of phaseWarnings) warnings.push({ phase: name, ...w });
  phases.push({
    name,
    ok: ok && phaseErrors.length === 0,
    checked,
    errors: phaseErrors,
    warnings: phaseWarnings,
  });
}

function fail(message, details = {}) {
  return { message, ...details };
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function isInside(parent, child) {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function pointerGet(root, pointer) {
  if (!pointer || pointer === '/') return root;
  let cur = root;
  for (const raw of pointer.split('/').filter(Boolean)) {
    const key = raw.replace(/~1/g, '/').replace(/~0/g, '~');
    if (cur === null || cur === undefined || !(key in cur)) return undefined;
    cur = cur[key];
  }
  return cur;
}

function walkRefs(node, cb, trail = '') {
  if (!node || typeof node !== 'object') return;
  if (typeof node.$ref === 'string') cb(node.$ref, trail);
  for (const [key, value] of Object.entries(node)) {
    walkRefs(value, cb, `${trail}/${key}`);
  }
}

function loadDependencies() {
  const pkg = path.join(DEPS_DIR, 'package.json');
  if (!fs.existsSync(pkg)) {
    const err = new Error(
      `dependencies not found in ${DEPS_DIR}; install with: npm --prefix "${DEPS_DIR}" install ajv@8.20.0 ajv-formats@3.0.1`
    );
    err.code = 'DEPENDENCY_MISSING';
    throw err;
  }
  const req = createRequire(pkg);
  try {
    return {
      Ajv: req('ajv'),
      addFormats: req('ajv-formats'),
    };
  } catch (e) {
    const err = new Error(`cannot load ajv/ajv-formats from ${DEPS_DIR}: ${e.message}`);
    err.code = 'DEPENDENCY_MISSING';
    throw err;
  }
}

function makeAjv(schemaFiles) {
  const { Ajv, addFormats } = loadDependencies();
  const ajv = new Ajv({ allErrors: true, strict: false, validateFormats: true });
  addFormats(ajv);
  for (const file of schemaFiles) {
    const schema = readJson(path.join(CONTRACTS_DIR, file));
    try {
      ajv.addSchema(schema, schema.$id);
    } catch (e) {
      throw new Error(`cannot add schema ${file}: ${e.message}`);
    }
  }
  return ajv;
}

function schemaForExample(base, schemaBases) {
  const hit = schemaBases.find((name) => base === name || base.startsWith(`${name}-`));
  return hit ? `${hit}.schema.json` : null;
}

function classifyExample(file) {
  if (file.endsWith('.valid.json')) {
    return { kind: 'valid', base: file.slice(0, -'.valid.json'.length) };
  }
  const marker = file.indexOf('.invalid-');
  if (marker > 0) {
    const tail = file.slice(marker + '.invalid-'.length);
    return { kind: 'invalid', base: file.slice(0, marker), variant: tail.replace(/\.json$/, '') };
  }
  if (file.endsWith('.invalid.json')) {
    return { kind: 'invalid', base: file.slice(0, -'.invalid.json'.length), variant: '' };
  }
  return null;
}

function formatAjvError(err) {
  return {
    path: err.instancePath || '/',
    rule: err.keyword,
    message: err.message || '',
    params: err.params || {},
  };
}

function checkSensitiveFields(value, at = '', hits = []) {
  if (!value || typeof value !== 'object') return hits;
  if (Array.isArray(value)) {
    value.forEach((v, i) => checkSensitiveFields(v, `${at}/${i}`, hits));
    return hits;
  }
  for (const [key, child] of Object.entries(value)) {
    const p = `${at}/${key}`;
    if (SECRET_KEYS.has(key.toLowerCase())) hits.push(p);
    checkSensitiveFields(child, p, hits);
  }
  return hits;
}

function checkAwardRain(rain, at, phaseErrors) {
  if (rain === null || rain === undefined) return;
  if (typeof rain !== 'object') return;
  if ((rain.collectedExp || 0) > (rain.totalExp || 0)) {
    phaseErrors.push(fail(`${at}: collectedExp must be <= totalExp`, { path: at }));
  }
  const balls = Array.isArray(rain.balls) ? rain.balls : [];
  const ids = new Set();
  let collectedSum = 0;
  for (let i = 0; i < balls.length; i++) {
    const ball = balls[i];
    const p = `${at}/balls/${i}`;
    if (ids.has(ball.id)) phaseErrors.push(fail(`${p}: duplicate ball id ${ball.id}`, { path: p }));
    ids.add(ball.id);
    if (ball.collectedAt !== null && ball.collectedAt !== undefined) {
      collectedSum += Number(ball.value) || 0;
    }
  }
  if (collectedSum !== Number(rain.collectedExp || 0)) {
    phaseErrors.push(fail(`${at}: collectedExp must equal sum of collected ball values`, { path: at }));
  }
}

function checkPluginManifest(manifest, phaseErrors) {
  const perms = Array.isArray(manifest.permissions) ? manifest.permissions : [];
  if (perms.includes('network') !== Boolean(manifest.network)) {
    phaseErrors.push(fail('permissions/network object must exist together', { path: '/network' }));
  }
  if (perms.includes('storage') !== Boolean(manifest.storage)) {
    phaseErrors.push(fail('permissions/storage object must exist together', { path: '/storage' }));
  }
  if (manifest.network) {
    const methods = manifest.network.methods || ['GET'];
    if (!Array.isArray(methods) || !methods.every((m) => m === 'GET' || m === 'POST')) {
      phaseErrors.push(fail('network.methods only allows GET/POST', { path: '/network/methods' }));
    }
    for (const domain of manifest.network.domains || []) {
      let u;
      try {
        u = new URL(domain);
      } catch {
        phaseErrors.push(fail(`invalid domain: ${domain}`, { path: '/network/domains' }));
        continue;
      }
      if (domain.includes('*') || u.username || u.password) {
        phaseErrors.push(fail(`domain must not contain wildcard/userinfo: ${domain}`, { path: '/network/domains' }));
      }
      if (u.protocol !== 'https:' || u.origin !== domain || u.pathname !== '/' || u.search || u.hash) {
        phaseErrors.push(fail(`domain must be exact HTTPS origin: ${domain}`, { path: '/network/domains' }));
      }
      if (/^\d{1,3}(\.\d{1,3}){3}$/.test(u.hostname) || u.hostname.includes(':')) {
        phaseErrors.push(fail(`IP literal is not allowed: ${domain}`, { path: '/network/domains' }));
      }
    }
  }
  if (manifest.storage && manifest.storage.quotaBytes > 10 * 1024 * 1024) {
    phaseErrors.push(fail('storage.quotaBytes exceeds 10 MiB', { path: '/storage/quotaBytes' }));
  }
  const entry = String(manifest.entry || '');
  if (entry.includes('..') || entry.includes('/') || entry.includes('\\')) {
    phaseErrors.push(fail('plugin entry must be a basename without traversal', { path: '/entry' }));
  }
}

function checkLifeComplete(body, phaseErrors) {
  const events = Array.isArray(body.events) ? body.events : [];
  for (let i = 0; i < events.length; i++) {
    if (events[i].seq !== i) {
      phaseErrors.push(fail(`events[${i}].seq must be continuous from 0`, { path: `/events/${i}/seq` }));
    }
  }
  checkAwardRain(body.awardRain, '/awardRain', phaseErrors);
}

function runDiscovery() {
  const phaseErrors = [];
  if (!fs.existsSync(CONTRACTS_DIR)) {
    console.error(`[FAIL] contracts directory missing: ${CONTRACTS_DIR}`);
    process.exit(4);
  }
  const schemaFiles = fs.readdirSync(CONTRACTS_DIR)
    .filter((f) => f.endsWith('.schema.json')).sort();
  const exampleFiles = fs.existsSync(EXAMPLES_DIR)
    ? fs.readdirSync(EXAMPLES_DIR).filter((f) => f.endsWith('.json')).sort()
    : [];
  if (schemaFiles.length === 0) phaseErrors.push(fail('no *.schema.json found'));
  if (exampleFiles.length === 0) phaseErrors.push(fail('no examples found'));
  addPhase('discovery', {
    ok: phaseErrors.length === 0,
    checked: schemaFiles.length + exampleFiles.length,
    phaseErrors,
  });
  return { schemaFiles, exampleFiles };
}

function parseAll(schemaFiles, exampleFiles, includeExamples = true) {
  const phaseErrors = [];
  const schemas = new Map();
  const examples = new Map();
  for (const file of schemaFiles) {
    try {
      schemas.set(file, readJson(path.join(CONTRACTS_DIR, file)));
    } catch (e) {
      phaseErrors.push(fail(`${file}: ${e.message}`, { file }));
    }
  }
  if (includeExamples) {
    for (const file of exampleFiles) {
      try {
        examples.set(file, readJson(path.join(EXAMPLES_DIR, file)));
      } catch (e) {
        phaseErrors.push(fail(`examples/${file}: ${e.message}`, { file: `examples/${file}` }));
      }
    }
  }
  addPhase('json-syntax', {
    ok: phaseErrors.length === 0,
    checked: schemaFiles.length + (includeExamples ? exampleFiles.length : 0),
    phaseErrors,
  });
  return { schemas, examples };
}

function runSchemaMeta(schemaFiles, schemas) {
  const phaseErrors = [];
  const ids = new Set();
  for (const file of schemaFiles) {
    const s = schemas.get(file);
    if (!s) continue;
    if (s.$schema !== 'http://json-schema.org/draft-07/schema#' &&
        s.$schema !== 'https://json-schema.org/draft-07/schema#') {
      phaseErrors.push(fail(`${file}: $schema must be Draft-07`, { file }));
    }
    if (typeof s.$id !== 'string' || !s.$id) {
      phaseErrors.push(fail(`${file}: missing $id`, { file }));
    } else {
      if (ids.has(s.$id)) phaseErrors.push(fail(`${file}: duplicate $id ${s.$id}`, { file }));
      ids.add(s.$id);
      if (!s.$id.endsWith(`/${file}`)) {
        phaseErrors.push(fail(`${file}: $id must end with /${file}`, { file }));
      }
    }
    if (typeof s.title !== 'string' || !s.title) {
      phaseErrors.push(fail(`${file}: missing title`, { file }));
    }
    if (s.properties !== undefined && (typeof s.properties !== 'object' || Array.isArray(s.properties))) {
      phaseErrors.push(fail(`${file}: properties must be an object`, { file }));
    }
    if (s.definitions !== undefined && (typeof s.definitions !== 'object' || Array.isArray(s.definitions))) {
      phaseErrors.push(fail(`${file}: definitions must be an object`, { file }));
    }
  }
  addPhase('schema-meta', {
    ok: phaseErrors.length === 0,
    checked: schemaFiles.length,
    phaseErrors,
  });
}

function runRefCheck(schemaFiles, schemas) {
  const phaseErrors = [];
  let refs = 0;
  for (const file of schemaFiles) {
    const s = schemas.get(file);
    if (!s) continue;
    walkRefs(s, (ref, trail) => {
      refs++;
      if (ref.startsWith('http://') || ref.startsWith('https://')) {
        phaseErrors.push(fail(`${file}${trail}: remote $ref is not allowed: ${ref}`, { file, ref }));
        return;
      }
      const hash = ref.indexOf('#');
      const refFile = hash >= 0 ? ref.slice(0, hash) : ref;
      const pointer = hash >= 0 ? ref.slice(hash + 1) : '';
      let target = s;
      if (refFile) {
        target = schemas.get(refFile);
        if (!target) {
          const abs = path.resolve(CONTRACTS_DIR, refFile);
          if (!isInside(CONTRACTS_DIR, abs) || !fs.existsSync(abs)) {
            phaseErrors.push(fail(`${file}${trail}: unresolved $ref ${ref}`, { file, ref }));
            return;
          }
          try {
            target = readJson(abs);
          } catch (e) {
            phaseErrors.push(fail(`${file}${trail}: cannot read $ref target ${ref}: ${e.message}`, { file, ref }));
            return;
          }
        }
      }
      if (pointer && pointerGet(target, pointer) === undefined) {
        phaseErrors.push(fail(`${file}${trail}: unresolved $ref pointer ${ref}`, { file, ref }));
      }
    });
  }
  addPhase('schema-ref', {
    ok: phaseErrors.length === 0,
    checked: refs,
    phaseErrors,
  });
}

function runExamples(exampleFiles, schemas, schemaFiles) {
  const phaseErrors = [];
  let ajv;
  try {
    ajv = makeAjv(schemaFiles);
  } catch (e) {
    if (e.code === 'DEPENDENCY_MISSING') {
      console.error(`[FAIL] ${e.message}`);
      process.exit(3);
    }
    phaseErrors.push(fail(e.message));
    addPhase('examples', { ok: false, checked: 0, phaseErrors });
    return;
  }
  const schemaBases = schemaFiles
    .map((f) => f.replace(/\.schema\.json$/, ''))
    .sort((a, b) => b.length - a.length);
  let checked = 0;
  for (const file of exampleFiles) {
    const cls = classifyExample(file);
    if (!cls) {
      phaseErrors.push(fail(`examples/${file}: name must be *.valid.json or *.invalid-*.json`, { file }));
      continue;
    }
    const schemaFile = schemaForExample(cls.base, schemaBases);
    if (!schemaFile) {
      phaseErrors.push(fail(`examples/${file}: no matching schema for ${cls.base}`, { file }));
      continue;
    }
    const schema = schemas.get(schemaFile);
    if (!schema) {
      phaseErrors.push(fail(`examples/${file}: schema missing: ${schemaFile}`, { file }));
      continue;
    }
    const validate = ajv.getSchema(schema.$id);
    if (typeof validate !== 'function') {
      phaseErrors.push(fail(`examples/${file}: cannot compile schema ${schemaFile}`, { file }));
      continue;
    }
    const data = readJson(path.join(EXAMPLES_DIR, file));
    const ok = validate(data);
    checked++;
    if (cls.kind === 'valid' && !ok) {
      for (const err of validate.errors || []) {
        phaseErrors.push(fail(`examples/${file}: expected valid`, { file, ...formatAjvError(err) }));
      }
    } else if (cls.kind === 'invalid' && ok) {
      phaseErrors.push(fail(`examples/${file}: expected invalid but passed`, { file }));
    } else if (cls.kind === 'invalid') {
      const expected = EXPECTED_INVALID_KEYWORD[cls.variant];
      if (expected && !(validate.errors || []).some((e) => e.keyword === expected)) {
        phaseErrors.push(fail(`examples/${file}: failed for unexpected reason; expected ${expected}`, {
          file,
          actual: (validate.errors || []).map((e) => e.keyword),
        }));
      }
    }
  }
  addPhase('examples', {
    ok: phaseErrors.length === 0,
    checked,
    phaseErrors,
  });
}

function runBusiness(exampleFiles, schemas) {
  const phaseErrors = [];
  const storeErrorSchema = schemas.get('store-error.schema.json');
  const bundleSchema = schemas.get('save-bundle.schema.json');
  const errorCodes = new Set(
    storeErrorSchema?.properties?.error?.properties?.code?.enum || []
  );
  const bundleSections = new Set(
    bundleSchema?.properties?.sections?.items?.enum || []
  );
  let checked = 0;
  for (const file of exampleFiles) {
    const cls = classifyExample(file);
    if (!cls || cls.kind !== 'valid') continue;
    const data = readJson(path.join(EXAMPLES_DIR, file));
    checked++;

    const hits = checkSensitiveFields(data);
    for (const hit of hits) {
      phaseErrors.push(fail(`examples/${file}: sensitive field not allowed`, { file, path: hit }));
    }

    const schemaFile = schemaForExample(cls.base, [...schemas.keys()]
      .filter((f) => f.endsWith('.schema.json'))
      .map((f) => f.replace(/\.schema\.json$/, ''))
      .sort((a, b) => b.length - a.length));
    if (schemaFile === 'save-snapshot.schema.json') {
      checkAwardRain(data.awardRain, '/awardRain', phaseErrors);
      if (data.activeRun && !ALLOWED_WORLDS.has(data.activeRun.world)) {
        phaseErrors.push(fail(`examples/${file}: invalid activeRun.world`, { file, path: '/activeRun/world' }));
      }
      if (data.activeRun && Array.isArray(data.activeRun.extras?.consumed)) {
        for (const [i, id] of data.activeRun.extras.consumed.entries()) {
          if (typeof id !== 'string') {
            phaseErrors.push(fail(`examples/${file}: consumed[${i}] must be a string`, { file, path: `/activeRun/extras/consumed/${i}` }));
          }
        }
      }
    }
    if (schemaFile === 'plugin-manifest.schema.json') {
      checkPluginManifest(data, phaseErrors);
    }
    if (schemaFile === 'store-error.schema.json') {
      if (!errorCodes.has(data.error?.code)) {
        phaseErrors.push(fail(`examples/${file}: unknown error code ${data.error?.code}`, { file, path: '/error/code' }));
      }
    }
    if (schemaFile === 'save-bundle.schema.json') {
      for (const [i, section] of (data.sections || []).entries()) {
        if (!ALLOWED_SECTIONS.has(section) || !bundleSections.has(section)) {
          phaseErrors.push(fail(`examples/${file}: invalid section ${section}`, { file, path: `/sections/${i}` }));
        }
      }
    }
    if (schemaFile === 'api-life-complete.schema.json') {
      checkLifeComplete(data, phaseErrors);
    }
  }
  addPhase('business', {
    ok: phaseErrors.length === 0,
    checked,
    phaseErrors,
  });
}

// ---------------------------------------------------------------------------

const { schemaFiles, exampleFiles } = runDiscovery();
const includeExamples = options.all || options.examples || options.business;
const { schemas } = parseAll(schemaFiles, includeExamples ? exampleFiles : [], includeExamples);

const wantSchemas = options.all || options.schemas;
const wantExamples = options.all || options.examples;
const wantBusiness = options.all || options.business;

if (wantSchemas) {
  runSchemaMeta(schemaFiles, schemas);
  runRefCheck(schemaFiles, schemas);
}
if (wantExamples) {
  runExamples(exampleFiles, schemas, schemaFiles);
}
if (wantBusiness) {
  runBusiness(exampleFiles, schemas);
}

const strictFailure = options.strict && warnings.length > 0;
const ok = errors.length === 0 && !strictFailure;
const report = {
  ok,
  tool: 'contract-check',
  version: 1,
  phases,
  errors,
  warnings,
  strict: options.strict,
};

function printHuman() {
  const labels = {
    discovery: 'file discovery',
    'json-syntax': 'schema/example JSON syntax',
    'schema-meta': 'schema meta',
    'schema-ref': 'schema $ref',
    examples: 'valid/invalid examples',
    business: 'business rules',
  };
  for (const phase of phases) {
    const status = phase.ok ? 'PASS' : 'FAIL';
    console.log(`[${status}] ${labels[phase.name] || phase.name}${phase.checked ? `  ${phase.checked} checked` : ''}`);
    for (const err of phase.errors) {
      console.log(`       ${err.file || ''}${err.path ? ` path=${err.path}` : ''}${err.rule ? ` rule=${err.rule}` : ''}`);
      console.log(`       ${err.message}`);
    }
  }
  for (const w of warnings) {
    console.log(`[WARN] ${w.phase}: ${w.message}`);
  }
  if (ok) {
    console.log('\nCONTRACT CHECK PASS');
  } else {
    console.log(`\nCONTRACT CHECK FAIL (${errors.length} error${errors.length === 1 ? '' : 's'}${strictFailure ? ', strict warnings' : ''})`);
  }
}

if (options.json) {
  console.log(JSON.stringify(report, null, 2));
} else {
  printHuman();
}

try {
  fs.mkdirSync(REPORT_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  fs.writeFileSync(path.join(REPORT_DIR, `contract-check-${stamp}.json`), JSON.stringify(report, null, 2) + '\n');
  fs.writeFileSync(path.join(REPORT_DIR, 'latest.json'), JSON.stringify(report, null, 2) + '\n');
} catch {
  // 报告落盘失败不影响门禁结果；stdout 仍是权威结果。
}

process.exitCode = ok ? 0 : 1;
