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
import crypto from 'node:crypto';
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
  'apikey', 'api_key', 'clientsecret', 'client_secret',
  'providerkey', 'provider_key', 'openaikey', 'openai_api_key',
  'authorization', 'bearer',
]);
// ADR-0125 M0: activeRun.world is any registered world id (core/content/plugin canonical).
const WORLD_ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const PLUGIN_WORLD_ID_RE = /^px-[0-9a-f]{8}-[a-z0-9][a-z0-9_-]{0,51}$/;
const PACKAGE_PATH_RE = /^[A-Za-z0-9_](?:[A-Za-z0-9._-]|\/(?=[A-Za-z0-9_]))*$/;
const PACKAGE_LIMITS = {
  maxPackageBytes: 8388608,
  maxTotalBytes: 16777216,
  maxFileBytes: 4194304,
  maxFiles: 256,
  maxCompressionRatio: 100,
};
const RUN_SNAPSHOT_MAX_BYTES = 524288;
const WRP_MESSAGE_MAX_BYTES = 262144;
const MIME_BY_EXT = {
  '.json': 'application/json',
  '.js': 'text/javascript',
  '.html': 'text/html',
  '.css': 'text/css',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.webm': 'audio/webm',
};
const EXTENSION_SCHEMAS = new Set([
  'plugin-manifest.schema.json', 'plugin-package.schema.json', 'world-entry.schema.json',
  'world-runtime.schema.json', 'wrp-message.schema.json', 'plugin-run.schema.json',
  'declarative-world.schema.json',
]);
const LEGACY_EXTENSION_KEYS = new Set([
  'eventpack', 'event_pack', 'packsready', 'plugin_state', 'packsready',
]);
const ALLOWED_SECTIONS = new Set([
  'profile', 'active_run', 'lives', 'life_events',
  'award_rains', 'award_balls', 'plugin_state',
]);
const EXPECTED_INVALID_KEYWORD = {
  negative: 'minimum',
  secret: 'additionalProperties',
  network: 'required',
  entry: 'pattern',
  url: 'pattern',
  task: 'enum',
  oversize: 'maxLength',
  api: 'const',
  'data-mode': 'const',
  'too-big': 'maximum',
  path: 'pattern',
  mime: 'enum',
  phase: 'enum',
  terminal: 'required',
  extra: 'additionalProperties',
  'world-permission': 'contains',
  version: 'const',
  nonce: 'minLength',
  result: 'enum',
};

// ADR-0060: the AI boundary is text in / text out, and the credential stays
// server-side. These sets turn those two sentences into gates.
const AI_SCHEMAS = new Set([
  'ai-capability.schema.json', 'ai-request.schema.json', 'ai-response.schema.json',
]);
const AI_SAVE_BANNED = new Set([
  'ai', 'aistate', 'aichat', 'aiconversation', 'aiprompt', 'aimessages',
  'llm', 'gpt', 'prompt', 'prompts', 'systemprompt', 'completion', 'completions',
  'model', 'models', 'provider', 'providerid', 'usage', 'tokenusage',
]);
const AI_BOUNDARY_SCHEMAS = ['save-snapshot.schema.json', 'save-bundle.schema.json'];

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
  const worlds = Array.isArray(manifest.worlds) ? manifest.worlds : [];
  const ui = Array.isArray(manifest.ui) ? manifest.ui : [];
  if (worlds.length && !perms.includes('content:worlds')) {
    phaseErrors.push(fail('worlds require content:worlds', { path: '/permissions' }));
  }
  if (perms.includes('content:worlds') && !worlds.length) {
    phaseErrors.push(fail('content:worlds requires at least one world', { path: '/worlds' }));
  }
  const hasRuntimeWorld = worlds.some((w) => w && typeof w.runtime === 'string');
  if (hasRuntimeWorld && !perms.includes('world:runtime')) {
    phaseErrors.push(fail('a runtime world requires world:runtime', { path: '/permissions' }));
  }
  if (perms.includes('world:runtime') && !hasRuntimeWorld) {
    phaseErrors.push(fail('world:runtime requires at least one runtime world', { path: '/worlds' }));
  }
  if (ui.length && !perms.includes('ui:slots')) {
    phaseErrors.push(fail('ui contributions require ui:slots', { path: '/permissions' }));
  }
  if (perms.includes('ui:slots') && !ui.length) {
    phaseErrors.push(fail('ui:slots requires at least one ui contribution', { path: '/ui' }));
  }
  const localIds = new Set();
  const canonicalIds = new Set();
  const hash8 = crypto.createHash('sha256').update(String(manifest.id || '')).digest('hex').slice(0, 8);
  for (const [i, world] of worlds.entries()) {
    const at = `/worlds/${i}`;
    if (!world || typeof world !== 'object') continue;
    if (localIds.has(world.id)) {
      phaseErrors.push(fail(`duplicate local world id: ${world.id}`, { path: `${at}/id` }));
    }
    localIds.add(world.id);
    const canonical = `px-${hash8}-${String(world.id || '')}`.slice(0, 64);
    if (canonicalIds.has(canonical)) {
      phaseErrors.push(fail(`canonical world id collision after truncation: ${canonical}`, { path: `${at}/id` }));
    }
    canonicalIds.add(canonical);
    for (const field of ['runtime', 'data', 'icon']) {
      if (typeof world[field] === 'string' && !PACKAGE_PATH_RE.test(world[field])) {
        phaseErrors.push(fail(`unsafe package path in worlds[${i}].${field}`, { path: `${at}/${field}` }));
      }
    }
    if (typeof world.data === 'string') {
      if (world.flow !== undefined && world.flow !== 'standard') {
        phaseErrors.push(fail('declarative worlds must use flow=standard', { path: `${at}/flow` }));
      }
      if (world.uiMode !== undefined && world.uiMode !== 'host') {
        phaseErrors.push(fail('declarative worlds must use uiMode=host', { path: `${at}/uiMode` }));
      }
      if (world.runtime !== undefined) {
        phaseErrors.push(fail('a world cannot declare both runtime and data', { path: at }));
      }
    }
  }
  const slotIds = new Set();
  for (const [i, item] of ui.entries()) {
    const at = `/ui/${i}`;
    if (!item || typeof item !== 'object') continue;
    if (slotIds.has(item.id)) {
      phaseErrors.push(fail(`duplicate ui contribution id: ${item.id}`, { path: `${at}/id` }));
    }
    slotIds.add(item.id);
    if (typeof item.entry === 'string' && !PACKAGE_PATH_RE.test(item.entry)) {
      phaseErrors.push(fail(`unsafe package path in ui[${i}].entry`, { path: `${at}/entry` }));
    }
  }
}

function mimeForPath(file) {
  const lower = String(file || '').toLowerCase();
  const dot = lower.lastIndexOf('.');
  return dot >= 0 ? MIME_BY_EXT[lower.slice(dot)] || null : null;
}

function checkPackagePath(p, at, phaseErrors) {
  if (typeof p !== 'string') return;
  if (!PACKAGE_PATH_RE.test(p) || p.length > 200) {
    phaseErrors.push(fail(`${at}: unsafe or invalid package path`, { path: at }));
  }
}

function checkPluginPackage(pkg, phaseErrors) {
  const files = Array.isArray(pkg.files) ? pkg.files : [];
  if (files.length > PACKAGE_LIMITS.maxFiles) {
    phaseErrors.push(fail(`too many package files (max ${PACKAGE_LIMITS.maxFiles})`, { path: '/files' }));
  }
  const seen = new Set();
  let total = 0;
  for (const [i, file] of files.entries()) {
    const at = `/files/${i}`;
    if (!file || typeof file !== 'object') continue;
    checkPackagePath(file.path, `${at}/path`, phaseErrors);
    if (seen.has(file.path)) {
      phaseErrors.push(fail(`duplicate package entry: ${file.path}`, { path: `${at}/path` }));
    }
    seen.add(file.path);
    total += Number(file.bytes) || 0;
    if (file.bytes > PACKAGE_LIMITS.maxFileBytes) {
      phaseErrors.push(fail(`file exceeds ${PACKAGE_LIMITS.maxFileBytes} bytes`, { path: `${at}/bytes` }));
    }
    const expectedMime = mimeForPath(file.path);
    if (!expectedMime || file.mime !== expectedMime) {
      phaseErrors.push(fail(`mime does not match extension for ${file.path}`, { path: `${at}/mime` }));
    }
    if (file.mime === 'text/html' && !/^ui\/[A-Za-z0-9_](?:[A-Za-z0-9._-]|\/(?=[A-Za-z0-9_]))*\.html$/.test(file.path)) {
      phaseErrors.push(fail(`HTML files are only allowed under ui/: ${file.path}`, { path: `${at}/path` }));
    }
  }
  if (!seen.has('manifest.json')) {
    phaseErrors.push(fail('package must contain root manifest.json', { path: '/files' }));
  }
  const manifestEntry = files.find((f) => f && f.path === 'manifest.json');
  if (manifestEntry && manifestEntry.mime !== 'application/json') {
    phaseErrors.push(fail('manifest.json must be application/json', { path: '/files' }));
  }
  if (total !== pkg.totalBytes) {
    phaseErrors.push(fail(`totalBytes ${pkg.totalBytes} must equal sum of file bytes ${total}`, { path: '/totalBytes' }));
  }
  if (pkg.totalBytes > PACKAGE_LIMITS.maxTotalBytes) {
    phaseErrors.push(fail(`totalBytes exceeds ${PACKAGE_LIMITS.maxTotalBytes}`, { path: '/totalBytes' }));
  }
  if (pkg.packageBytes > PACKAGE_LIMITS.maxPackageBytes) {
    phaseErrors.push(fail(`packageBytes exceeds ${PACKAGE_LIMITS.maxPackageBytes}`, { path: '/packageBytes' }));
  }
  if (pkg.packageBytes > 0 && pkg.totalBytes > pkg.packageBytes * PACKAGE_LIMITS.maxCompressionRatio) {
    phaseErrors.push(fail(`compression ratio exceeds ${PACKAGE_LIMITS.maxCompressionRatio}:1`, { path: '/totalBytes' }));
  }
  const manifest = pkg.manifest || {};
  const referenced = new Set();
  for (const world of manifest.worlds || []) {
    for (const field of ['runtime', 'data', 'icon']) {
      if (world && typeof world[field] === 'string') referenced.add(world[field]);
    }
  }
  for (const item of manifest.ui || []) {
    if (item && typeof item.entry === 'string') referenced.add(item.entry);
  }
  for (const ref of referenced) {
    if (!seen.has(ref)) {
      phaseErrors.push(fail(`manifest references a file missing from package: ${ref}`, { path: '/files' }));
    }
  }
}

function checkRunSnapshot(snapshot, at, phaseErrors) {
  if (snapshot === undefined) return;
  let bytes;
  try {
    bytes = Buffer.byteLength(JSON.stringify(snapshot), 'utf8');
  } catch {
    phaseErrors.push(fail(`${at}: snapshot is not JSON serializable`, { path: at }));
    return;
  }
  if (bytes > RUN_SNAPSHOT_MAX_BYTES) {
    phaseErrors.push(fail(`${at}: snapshot exceeds ${RUN_SNAPSHOT_MAX_BYTES} bytes`, { path: at }));
  }
}

function checkRuntimeResult(result, phaseErrors) {
  checkRunSnapshot(result.snapshot, '/snapshot', phaseErrors);
  const view = result.view;
  if (!view || typeof view !== 'object') return;
  if ((view.phase === 'ended') !== (view.finished === true)) {
    phaseErrors.push(fail('view.finished must be true exactly when phase=ended', { path: '/view/finished' }));
  }
  if (view.phase !== 'playing' && view.phase !== 'setup' && view.phase !== 'error') {
    // enum failures are reported by schema validation
  }
  if (result.terminal) {
    if (result.terminal.worldId !== view.world?.id) {
      phaseErrors.push(fail('terminal.worldId must equal view.world.id', { path: '/terminal/worldId' }));
    }
    if (view.phase !== 'ended' || !view.finished) {
      phaseErrors.push(fail('terminal is only valid for an ended view', { path: '/terminal' }));
    }
  }
  if (view.phase === 'playing') {
    const current = (view.log || []).filter((e) => e && e.current === true);
    if (current.length > 1) {
      phaseErrors.push(fail('at most one log entry may be current', { path: '/view/log' }));
    }
  }
}

const WRP_MESSAGE_TYPES = [
  'runtime.init', 'runtime.ready', 'runtime.dispose', 'runtime.start', 'runtime.restore',
  'runtime.serialize', 'runtime.dispatch', 'runtime.result', 'host.resize', 'host.visibility',
  'host.result', 'run.update', 'run.checkpoint', 'run.finish', 'run.exit',
  'host.storage.get', 'host.storage.set', 'host.net.request', 'host.notify',
  'host.metaSummary', 'host.talentPool', 'host.bondTalentIds',
];

/** M3 guard: envelope type pattern must accept exactly the frozen WRP vocabulary. */
function checkWrpTypePattern(schemas, phaseErrors) {
  const wrp = schemas.get('wrp-message.schema.json');
  const typeName = wrp && wrp.definitions && wrp.definitions.envelope &&
    wrp.definitions.envelope.properties && wrp.definitions.envelope.properties.type;
  if (!typeName || !typeName.pattern) {
    phaseErrors.push(fail('wrp-message schema lost its envelope type pattern', { file: 'wrp-message.schema.json' }));
    return;
  }
  const re = new RegExp(typeName.pattern);
  for (const t of WRP_MESSAGE_TYPES) {
    if (!re.test(t)) phaseErrors.push(fail(`wrp envelope type pattern rejects ${t}`, { file: 'wrp-message.schema.json', path: '/definitions/envelope/properties/type/pattern' }));
  }
  // The frozen type grammar is a shape check; the vocabulary whitelist is the one in
  // runtime-contract.js, cross-checked against schema oneOf by test_extension_contracts.
  for (const bad of ['Host.metaSummary', 'host.', '.ready', 'run_update']) {
    if (re.test(bad)) phaseErrors.push(fail(`wrp envelope type pattern wrongly accepts ${bad}`, { file: 'wrp-message.schema.json', path: '/definitions/envelope/properties/type/pattern' }));
  }
}

function checkWrpMessage(msg, phaseErrors) {
  let bytes;
  try {
    bytes = Buffer.byteLength(JSON.stringify(msg), 'utf8');
  } catch {
    phaseErrors.push(fail('WRP message is not JSON serializable', { path: '/' }));
    return;
  }
  if (bytes > WRP_MESSAGE_MAX_BYTES) {
    phaseErrors.push(fail(`WRP message exceeds ${WRP_MESSAGE_MAX_BYTES} bytes`, { path: '/' }));
  }
  const payload = msg.payload || {};
  checkRunSnapshot(payload.snapshot, '/payload/snapshot', phaseErrors);
  if (payload.result && typeof payload.result === 'object') {
    checkRunSnapshot(payload.result.snapshot, '/payload/result/snapshot', phaseErrors);
  }
  if (msg.type === 'runtime.ready' && payload.worldId !== undefined) {
    // schema validates the id shape
  }
  if (msg.type === 'run.finish' && payload.summary && payload.summary.worldId === undefined) {
    phaseErrors.push(fail('run.finish summary.worldId is required', { path: '/payload/summary' }));
  }
}

function checkLegacyFree(base, data, phaseErrors, file) {
  const visit = (value, at) => {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) {
      value.forEach((v, i) => visit(v, `${at}/${i}`));
      return;
    }
    for (const [key, child] of Object.entries(value)) {
      const lower = key.toLowerCase();
      if (LEGACY_EXTENSION_KEYS.has(lower) || lower.startsWith('eventpack')) {
        phaseErrors.push(fail(`${file}: legacy E4 field is not allowed in the v2 extension contract`, { file, path: `${at}/${key}` }));
      }
      if (typeof child === 'string' && /^(eventpack|packsready)(\.|$)/i.test(child)) {
        phaseErrors.push(fail(`${file}: legacy E4 method is not allowed in the v2 extension contract`, { file, path: `${at}/${key}` }));
      }
      visit(child, `${at}/${key}`);
    }
  };
  visit(data, '');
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

function walkSchemaPropertyNames(node, visit, trail = '#', seen = new Set()) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i++) walkSchemaPropertyNames(node[i], visit, `${trail}/${i}`, seen);
    return;
  }
  if (seen.has(node)) return;
  seen.add(node);
  for (const [key, value] of Object.entries(node)) {
    if (key === 'properties' && value && typeof value === 'object' && !Array.isArray(value)) {
      for (const name of Object.keys(value)) {
        visit(name, `${trail}.properties.${name}`);
        walkSchemaPropertyNames(value[name], visit, `${trail}.properties.${name}`, seen);
      }
    } else {
      walkSchemaPropertyNames(value, visit, `${trail}.${key}`, seen);
    }
  }
}

// ADR-0060 schema-level rules: the AI contracts may never describe a place for a
// credential, and the save contracts may never describe a place for AI text.
function checkAiSchemaBoundary(schemaFiles, schemas, phaseErrors) {
  for (const file of schemaFiles) {
    const schema = schemas.get(file);
    if (!schema) continue;
    const isAi = AI_SCHEMAS.has(file);
    const isSave = AI_BOUNDARY_SCHEMAS.includes(file);
    if (!isAi && !isSave) continue;
    walkSchemaPropertyNames(schema, (name, at) => {
      const key = name.toLowerCase();
      if (isAi && SECRET_KEYS.has(key)) {
        phaseErrors.push(fail(`${file}: AI contract must not declare a credential field`, { file, path: at }));
      }
      if (isSave && AI_SAVE_BANNED.has(key)) {
        phaseErrors.push(fail(`${file}: save contract must stay AI-free (ADR-0060)`, { file, path: at }));
      }
    });
    if (!isSave) continue;
    const sections = schema.properties?.sections?.items?.enum;
    if (Array.isArray(sections)) {
      for (const section of sections) {
        if (AI_SAVE_BANNED.has(String(section).toLowerCase())) {
          phaseErrors.push(fail(`${file}: bundle section ${section} would persist AI text into the save`, { file, path: '/sections/items' }));
        }
      }
    }
  }
}

function checkAiCapability(cap, phaseErrors) {
  const providers = Array.isArray(cap.providers) ? cap.providers : [];
  const tasks = new Set(cap.tasks || []);
  const ids = new Set();
  for (const p of providers) {
    const at = `/providers/${p.id}`;
    if (ids.has(p.id)) phaseErrors.push(fail(`duplicate provider id ${p.id}`, { path: at }));
    ids.add(p.id);
    for (const t of p.tasks || []) {
      if (!tasks.has(t)) phaseErrors.push(fail(`provider ${p.id} offers ${t} outside capability.tasks`, { path: `${at}/tasks` }));
    }
    if (p.baseUrl) {
      let url = null;
      try {
        url = new URL(p.baseUrl);
      } catch {
        url = null;
      }
      if (!url || url.protocol !== 'https:' || url.username || url.password
          || url.pathname !== '/' || url.search || url.hash) {
        phaseErrors.push(fail(`provider ${p.id} baseUrl must be a bare HTTPS origin`, { path: `${at}/baseUrl` }));
      }
    }
    if (p.defaultModel && !(p.models || []).includes(p.defaultModel)) {
      phaseErrors.push(fail(`provider ${p.id} defaultModel is not in models`, { path: `${at}/defaultModel` }));
    }
  }
  if (cap.defaultProviderId !== undefined) {
    const hit = providers.find((p) => p.id === cap.defaultProviderId);
    if (!hit || !hit.enabled) {
      phaseErrors.push(fail('defaultProviderId must name an enabled provider', { path: '/defaultProviderId' }));
    }
  }
  const anyEnabled = providers.some((p) => p.enabled);
  if (cap.enabled && !anyEnabled) {
    phaseErrors.push(fail('an enabled capability must advertise at least one enabled provider', { path: '/enabled' }));
  }
  if (!cap.enabled && anyEnabled) {
    phaseErrors.push(fail('a disabled capability must not advertise an enabled provider', { path: '/enabled' }));
  }
}

function checkAiRequest(req, phaseErrors) {
  const texts = [];
  if (req.input && typeof req.input.prompt === 'string') texts.push(['/input/prompt', req.input.prompt]);
  for (const v of (req.input && req.input.vars) || []) {
    if (typeof v.text === 'string') texts.push([`/input/vars/${v.key}`, v.text]);
  }
  for (const [at, text] of texts) {
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) {
      phaseErrors.push(fail(`${at}: control characters are not allowed in AI text`, { path: at }));
    }
  }
}

function checkAiResponse(res, phaseErrors) {
  if (res.finishReason === 'stop' && res.truncated === true) {
    phaseErrors.push(fail('a stopped response must not be marked truncated', { path: '/truncated' }));
  }
  const joined = (res.outputs || []).join('\n');
  if (/\bBearer\s|api[_-]?key|sk-[A-Za-z0-9_-]{8,}/i.test(joined)) {
    phaseErrors.push(fail('AI output must not carry credential-shaped text; the server redacts it', { path: '/outputs' }));
  }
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
  checkAiSchemaBoundary(schemaFiles, schemas, phaseErrors);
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
      const run = data.activeRun;
      if (run) {
        const isPlugin = run.kind === 'plugin';
        const worldRe = isPlugin ? PLUGIN_WORLD_ID_RE : WORLD_ID_RE;
        if (!worldRe.test(run.world)) {
          phaseErrors.push(fail(`examples/${file}: invalid activeRun.world`, { file, path: '/activeRun/world' }));
        }
        if (isPlugin) {
          if (!run.pluginRun || run.pluginRun.snapshot === undefined) {
            phaseErrors.push(fail(`examples/${file}: plugin run requires pluginRun.snapshot`, { file, path: '/activeRun/pluginRun' }));
          } else {
            checkRunSnapshot(run.pluginRun.snapshot, '/activeRun/pluginRun/snapshot', phaseErrors);
          }
        } else if (run.pluginRun !== undefined) {
          phaseErrors.push(fail(`examples/${file}: non-plugin run cannot carry pluginRun`, { file, path: '/activeRun/pluginRun' }));
        }
        if (Array.isArray(run.extras?.consumed)) {
          for (const [i, id] of run.extras.consumed.entries()) {
            if (typeof id !== 'string') {
              phaseErrors.push(fail(`examples/${file}: consumed[${i}] must be a string`, { file, path: `/activeRun/extras/consumed/${i}` }));
            }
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
    if (schemaFile === 'ai-capability.schema.json') {
      checkAiCapability(data, phaseErrors);
    }
    if (schemaFile === 'ai-request.schema.json') {
      checkAiRequest(data, phaseErrors);
    }
    if (schemaFile === 'ai-response.schema.json') {
      checkAiResponse(data, phaseErrors);
    }
    if (schemaFile === 'plugin-package.schema.json') {
      checkPluginPackage(data, phaseErrors);
      checkPluginManifest(data.manifest || {}, phaseErrors);
    }
    if (schemaFile === 'world-entry.schema.json') {
      for (const field of ['runtime', 'data', 'icon']) {
        if (typeof data[field] === 'string') checkPackagePath(data[field], `/${field}`, phaseErrors);
      }
    }
    if (schemaFile === 'plugin-run.schema.json') {
      checkRunSnapshot(data.snapshot, '/snapshot', phaseErrors);
    }
    if (schemaFile === 'world-runtime.schema.json') {
      checkRuntimeResult(data, phaseErrors);
    }
    if (schemaFile === 'wrp-message.schema.json') {
      checkWrpMessage(data, phaseErrors);
    }
    if (!schemaFile) continue;
    const baseName = path.basename(schemaFile, '.schema.json');
    if (EXTENSION_SCHEMAS.has(schemaFile) && /^(plugin-|world-|wrp-|declarative-)/.test(baseName)) {
      checkLegacyFree(baseName, data, phaseErrors, `examples/${file}`);
    }
  }
  // M3: the envelope type pattern must accept exactly the frozen WRP vocabulary
  // (camelCase segments like host.metaSummary included), checked once per run.
  if (checked > 0) checkWrpTypePattern(schemas, phaseErrors);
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
