#!/usr/bin/env node
/**
 * ADR-0125 M0: extension contracts (manifest v2 / package v2 / world entry /
 * WRP v2 / StateView / plugin-run) and shared contract constants.
 *
 * Fast, no browser. Uses Ajv from the same dependency folder as contract-check.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONTRACTS = path.join(ROOT, 'contracts');
const EXAMPLES = path.join(CONTRACTS, 'examples');
const DEPS_DIR = process.env.CONTRACT_DEPS
  ? path.resolve(process.env.CONTRACT_DEPS)
  : path.resolve(ROOT, '..', '_tmp', 'contract-check');

function loadContracts() {
  const ctx = {
    window: {}, console, crypto: globalThis.crypto, TextEncoder, TextDecoder, Promise,
    Object, Array, Number, String, Boolean, JSON, Set, Map, Error, Math, Reflect,
  };
  vm.createContext(ctx);
  for (const file of ['web/core/engine/runtime-contract.js', 'web/extensions/contract.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), ctx, { filename: file });
  }
  return {
    runtime: ctx.window.IsekaiRuntimeContract,
    ext: ctx.window.IsekaiExtensionContract,
    ctx,
  };
}

function readSchema(name) {
  return JSON.parse(fs.readFileSync(path.join(CONTRACTS, `${name}.schema.json`), 'utf8'));
}

function readExample(name) {
  return JSON.parse(fs.readFileSync(path.join(EXAMPLES, name), 'utf8'));
}

function makeAjv() {
  const pkg = path.join(DEPS_DIR, 'package.json');
  assert.ok(fs.existsSync(pkg), `contract dependencies missing at ${DEPS_DIR}`);
  const req = createRequire(pkg);
  const Ajv = req('ajv');
  const addFormats = req('ajv-formats');
  const ajv = new Ajv({ allErrors: true, strict: false, validateFormats: true });
  addFormats(ajv);
  for (const file of fs.readdirSync(CONTRACTS).filter((f) => f.endsWith('.schema.json')).sort()) {
    const schema = JSON.parse(fs.readFileSync(path.join(CONTRACTS, file), 'utf8'));
    ajv.addSchema(schema, schema.$id);
  }
  return ajv;
}

async function main() {
  const { runtime, ext } = loadContracts();
  assert.ok(runtime && ext, 'contract scripts must expose window globals');
  assert.equal(runtime.apiVersion, 2);
  assert.equal(runtime.wrpVersion, 2);
  assert.equal(runtime.worldRuntimeVersion, 1);
  assert.equal(runtime.sdkVersion, '2.0.0');
  assert.equal(ext.apiVersion, 2);
  assert.equal(ext.manifestFormat, 'isekai-plugin');
  assert.equal(ext.packageFormat, 'isekai-plugin-package');

  const manifest = readSchema('plugin-manifest');
  const worldEntry = readSchema('world-entry');
  const pkgSchema = readSchema('plugin-package');
  const runtimeSchema = readSchema('world-runtime');
  const wrpSchema = readSchema('wrp-message');
  const runSchema = readSchema('plugin-run');

  // ---- constants vs schema ----
  assert.equal(manifest.properties.apiVersion.const, 2, 'manifest apiVersion must be 2');
  assert.equal(manifest.properties.format.const, ext.manifestFormat);
  assert.equal(manifest.properties.entry, undefined, 'v1 manifest entry field must stay gone');
  assert.equal(pkgSchema.properties.format.const, ext.packageFormat);
  assert.equal(pkgSchema.properties.formatVersion.const, ext.packageFormatVersion);
  assert.equal(pkgSchema.properties.apiVersion.const, 2);
  assert.deepEqual(worldEntry.definitions.permission.enum, Array.from(ext.permissions), 'permission list must match schema');
  assert.deepEqual(manifest.allOf.length, 10, 'manifest permission consistency clauses changed');
  for (const p of ['content:worlds', 'world:runtime', 'ui:slots', 'content:events']) {
    assert.ok(ext.permissions.includes(p), `permission ${p} must be declared`);
  }
  assert.ok(!ext.permissions.includes('eventpack.set'), 'old EventPack capability must not return');

  assert.deepEqual(Array.from(runtime.errorCodes), runtimeSchema.definitions.extensionErrorCode.enum, 'error codes must match schema');
  for (const code of ['WORLD_UNAVAILABLE', 'RUNTIME_HANDSHAKE_TIMEOUT', 'RUN_SNAPSHOT_TOO_LARGE', 'RUNTIME_PROTOCOL_ERROR', 'PLUGIN_VERSION_INCOMPATIBLE']) {
    assert.ok(runtime.errorCodes.includes(code), `missing required error code ${code}`);
  }
  assert.equal(runtime.limits.snapshotMaxBytes, 524288);
  assert.equal(runtime.limits.messageMaxBytes, 262144);
  assert.equal(runtime.limits.handshakeTimeoutMs, 10000);
  assert.equal(runtime.limits.requestTimeoutMs, 15000);
  assert.equal(runtime.limits.checkpointInFlight, 1);
  assert.equal(runtime.limits.rateLimitPerSecond, 60);
  assert.equal(runtime.limits.rateBurst, 120);
  assert.equal(runtime.limits.maxLogEntries, runtimeSchema.definitions.stateView.properties.log.maxItems);

  assert.equal(ext.limits.package.maxPackageBytes, pkgSchema.properties.packageBytes.maximum);
  assert.equal(ext.limits.package.maxTotalBytes, pkgSchema.properties.totalBytes.maximum);
  assert.equal(ext.limits.package.maxFileBytes, pkgSchema.properties.files.items.properties.bytes.maximum);
  assert.equal(ext.limits.package.maxFiles, pkgSchema.properties.files.maxItems);
  assert.equal(ext.limits.package.maxPathLength, worldEntry.definitions.packagePath.maxLength);
  assert.equal(ext.limits.manifest.maxWorlds, manifest.properties.worlds.maxItems);
  assert.equal(ext.limits.manifest.maxUiContributions, manifest.properties.ui.maxItems);
  assert.equal(ext.limits.manifest.maxDescriptionLength, manifest.properties.description.maxLength);
  assert.equal(ext.limits.manifest.maxStorageQuotaBytes, manifest.properties.storage.properties.quotaBytes.maximum);
  assert.equal(ext.limits.manifest.maxNetworkDomains, manifest.properties.network.properties.domains.maxItems);

  const wrpTypes = wrpSchema.oneOf.map((entry) => {
    const name = entry.$ref.split('/').pop();
    const def = wrpSchema.definitions[name];
    assert.ok(def, `missing WRP definition ${name}`);
    const typed = def.allOf.find((part) => part.properties && part.properties.type && part.properties.type.const);
    assert.ok(typed, `WRP definition ${name} must pin its type`);
    return typed.properties.type.const;
  });
  assert.deepEqual(wrpTypes, Array.from(runtime.wrpTypes), 'WRP type list must match schema');
  for (const legacy of ['eventpack.set', 'eventpack.clear', 'ui.register', 'runtime.packsReady']) {
    assert.ok(!wrpTypes.includes(legacy), `legacy WRP type must not exist: ${legacy}`);
  }
  assert.ok(wrpTypes.includes('run.checkpoint') && wrpTypes.includes('run.finish') && wrpTypes.includes('run.exit'));
  for (const def of ['stateView', 'runtimeResult', 'runContext', 'finishSummary', 'runtimeCommand']) {
    assert.ok(runtimeSchema.definitions[def], `world-runtime schema missing definition ${def}`);
  }

  // ---- canonical world ids ----
  const hash8 = crypto.createHash('sha256').update('author.arcadia').digest('hex').slice(0, 8);
  const id = await ext.pluginWorldId('author.arcadia', 'arcadia');
  assert.equal(id, `px-${hash8}-arcadia`);
  assert.ok(ext.isPluginWorldId(id) && ext.isWorldId(id));
  assert.equal(ext.canonicalWorldId(hash8, 'arcadia'), id);
  const longId = 'a'.repeat(64);
  const longCanonical = await ext.pluginWorldId('author.arcadia', longId);
  assert.equal(longCanonical.length, 64);
  assert.ok(ext.isPluginWorldId(longCanonical));
  await assert.rejects(() => ext.pluginWorldId('author.arcadia', 'Bad Id'));
  assert.equal(ext.isPackagePath('runtime/world.js'), true);
  for (const bad of ['../evil.js', '/abs.js', 'a//b.js', 'a/b/', 'a/../b.js', 'runtime\\x.js', '']) {
    assert.equal(ext.isPackagePath(bad), false, `path must be rejected: ${bad}`);
  }
  assert.equal(ext.compareSemver('1.2.0', '1.10.0'), -1);
  assert.equal(ext.compareSemver('2.0.0', '2.0.0'), 0);
  assert.equal(ext.compareSemver('2.0.0', '2.0.0-rc.1'), 1);
  assert.equal(ext.compareSemver('2.0.0-rc.2', '2.0.0-rc.10'), -1);

  // ---- schema positive / negative validation ----
  const ajv = makeAjv();
  const byId = (name) => ajv.getSchema(`https://isekai-rebirth.local/contracts/${name}.schema.json`);
  const ref = (file, pointer) => ajv.compile({ $ref: `https://isekai-rebirth.local/contracts/${file}#/definitions/${pointer}` });
  const validateManifest = byId('plugin-manifest');
  const validateWrp = byId('wrp-message');
  const validateRuntimeResult = byId('world-runtime');
  const validatePluginRun = byId('plugin-run');
  const validateStateView = ref('world-runtime.schema.json', 'stateView');
  const validateCommand = ref('world-runtime.schema.json', 'runtimeCommand');
  const validateContext = ref('world-runtime.schema.json', 'runContext');
  const validateSummary = ref('world-runtime.schema.json', 'finishSummary');

  assert.equal(validateManifest(readExample('plugin-manifest-multi.valid.json')), true);
  assert.equal(validateManifest({
    id: 'example.old', name: '旧版', version: '1.0.0', apiVersion: 1, entry: 'plugin.js', permissions: ['read:session'],
  }), false, 'v1 manifest must be rejected');
  assert.equal(validateManifest({
    ...readExample('plugin-manifest-multi.valid.json'),
    permissions: ['content:worlds', 'storage'],
  }), false, 'runtime world without world:runtime must be rejected');

  const viewResult = readExample('world-runtime.valid.json');
  assert.equal(validateRuntimeResult(viewResult), true);
  assert.equal(validateStateView(viewResult.view), true);
  assert.equal(validateStateView({ ...viewResult.view, phase: 'dead' }), false);
  assert.equal(validateStateView({ ...viewResult.view, unknown: true }), false);
  assert.equal(validateRuntimeResult(readExample('world-runtime-setup.valid.json')), true);
  assert.equal(validateRuntimeResult(readExample('world-runtime-ended.valid.json')), true);
  const ended = readExample('world-runtime-ended.valid.json');
  assert.equal(validateSummary(ended.terminal), true);
  assert.equal(validateSummary({ ...ended.terminal, worldId: undefined }), false);

  for (const command of [
    { type: 'choose', yes: true }, { type: 'proceed' }, { type: 'giveUp' },
    { type: 'setup', step: 'talents', action: 'toggle', payload: { id: 89 } },
    { type: 'custom', name: 'forge', args: { count: 2 } },
  ]) assert.equal(validateCommand(command), true, `valid command rejected: ${JSON.stringify(command)}`);
  for (const command of [
    { type: 'eventpack.set' }, { type: 'choose' }, { type: 'proceed', extra: true },
    { type: 'setup', step: 'talents' }, { type: 'custom', name: 'bad name' },
  ]) assert.equal(validateCommand(command), false, `invalid command accepted: ${JSON.stringify(command)}`);

  assert.equal(validateContext({ locale: 'zh-CN', themeTokens: { accent: '#fff' }, host: { metaSummary: { powerAtt: 8 }, talentPool: [{ id: 89, name: '剑心' }], bondTalentIds: [90] } }), true);
  assert.equal(validateContext({ host: { secret: 'nope' } }), false);

  assert.equal(validatePluginRun(readExample('plugin-run.valid.json')), true);
  assert.equal(validatePluginRun({ ...readExample('plugin-run.valid.json'), apiVersion: 1 }), false);

  assert.equal(validateWrp(readExample('wrp-message-init.valid.json')), true);
  assert.equal(validateWrp(readExample('wrp-message-result.valid.json')), true);
  assert.equal(validateWrp(readExample('wrp-message-checkpoint.valid.json')), true);
  assert.equal(validateWrp(readExample('wrp-message-host-request.valid.json')), true);
  assert.equal(validateWrp(readExample('wrp-message.invalid-legacy.json')), false);
  const legacyField = readExample('wrp-message-init.valid.json');
  legacyField.payload.packsReady = true;
  assert.equal(validateWrp(legacyField), false, 'init payload must reject legacy fields');
  const wrongNonce = readExample('wrp-message-init.valid.json');
  wrongNonce.nonce = 'short';
  assert.equal(validateWrp(wrongNonce), false);

  // ---- every valid manifest example is v2 ----
  const manifestExamples = fs.readdirSync(EXAMPLES).filter((f) => f.startsWith('plugin-manifest') && f.endsWith('.valid.json'));
  assert.ok(manifestExamples.length >= 3);
  for (const file of manifestExamples) {
    const data = readExample(file);
    assert.equal(data.apiVersion, 2, `${file} must be apiVersion 2`);
    assert.equal(validateManifest(data), true, `${file} must validate`);
  }

  // ---- old plugin platform artifacts are retired from the gate ----
  const RETIRED_PLUGIN_TESTS = /^test_plugin_(manifest|eventpack|eventpack_browser|host|manager|manager_ui|source|entry)\.mjs$/;
  const oldTests = fs.readdirSync(path.join(ROOT, 'tools')).filter((f) => RETIRED_PLUGIN_TESTS.test(f));
  assert.deepEqual(oldTests, [], 'legacy test_plugin_*.mjs must be removed/retired (ADR-0125 M0)');
  const checkSource = fs.readFileSync(path.join(ROOT, 'tools', 'check.mjs'), 'utf8');
  const retiredInGate = checkSource.split('\n').filter((line) => RETIRED_PLUGIN_TESTS.test(line));
  assert.deepEqual(retiredInGate, [], 'check.mjs must not schedule legacy plugin tests');

  console.log('PASS extension contracts v2 (manifest/package/world-entry/WRP/StateView/plugin-run)');
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
});
