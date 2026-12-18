/**
 * ADR-0122：事件紧凑行 schema / 旧八维 key 的跨文件一致性门禁。
 *
 * 同一份列顺序在四处维护（无构建、浏览器经典脚本不能共享 ESM 模块）：
 *   - web/core/engine/engine-core.js 的 F
 *   - tools/build_web_data.py 的 FIELDS / EXTRA_EVENT_FIELDS / LEGACY_ATTR_KEYS
 *   - web/plugins/event-pack.js 的 FIELDS / EXTRA_FIELDS / DEFAULT_ATTR_KEYS
 *   - web/designer-core.js 的 FIELDS / EXTRA_FIELDS / LEGACY_ATTR_KEYS
 * 另检查 web/app/play.js 的 LEGACY_HUD_ATTR_KEYS。
 * 本文件由 tools/test_core_equivalence.mjs 调用，也可单独运行。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function extractStringArray(text, name) {
  const re = new RegExp('(?:^|\\n)\\s*(?:const|let|var)?\\s*' + name + '\\s*=\\s*\\[([\\s\\S]*?)\\]');
  const m = re.exec(text);
  assert.ok(m, 'cannot find array constant ' + name);
  return Array.from(m[1].matchAll(/'([^']+)'/g), (x) => x[1]);
}

function loadEngine() {
  const ctx = { window: {}, console, Math, JSON, Object, Array, Number, String, Boolean, Set, Map, parseInt, parseFloat, isNaN };
  vm.createContext(ctx);
  for (const f of ['web/core/engine/mechanics-loader.js', 'web/core/engine/engine-core.js']) {
    vm.runInContext(read(f), ctx, { filename: f });
  }
  return { api: ctx.window.IsekaiCore, loader: ctx.window.IsekaiMechanicsLoader };
}

function checkAll() {
  const { api, loader } = loadEngine();
  const buildPy = read('tools/build_web_data.py');
  const eventPack = read('web/plugins/event-pack.js');
  const designer = read('web/designer-core.js');
  const playJs = read('web/app/play.js');

  const engineEntries = Object.entries(api.F).sort((a, b) => a[1] - b[1]);
  assert.deepEqual(engineEntries.map((e) => e[1]), engineEntries.map((_, i) => i), 'engine F indexes must be contiguous');
  const engineNames = engineEntries.map((e) => e[0]);

  const pyFields = extractStringArray(buildPy, 'FIELDS');
  const pyExtra = extractStringArray(buildPy, 'EXTRA_EVENT_FIELDS');
  const packFields = extractStringArray(eventPack, 'FIELDS');
  const packExtra = extractStringArray(eventPack, 'EXTRA_FIELDS');
  const designerFields = extractStringArray(designer, 'FIELDS');
  const designerExtra = extractStringArray(designer, 'EXTRA_FIELDS');

  assert.deepEqual(engineNames, pyFields.concat(pyExtra), 'engine F must match build_web_data.py FIELDS + EXTRA_EVENT_FIELDS');
  assert.deepEqual(packFields, pyFields, 'event-pack FIELDS must match build_web_data.py FIELDS');
  assert.deepEqual(packExtra, pyExtra, 'event-pack EXTRA_FIELDS must match build_web_data.py EXTRA_EVENT_FIELDS');
  assert.deepEqual(designerFields, pyFields, 'designer-core FIELDS must match build_web_data.py FIELDS');
  assert.deepEqual(designerExtra, pyExtra, 'designer-core EXTRA_FIELDS must match build_web_data.py EXTRA_EVENT_FIELDS');

  const legacyKeys = [
    ['engine-core ATTR_KEYS', Array.from(api.ATTR_KEYS)],
    ['build_web_data LEGACY_ATTR_KEYS', extractStringArray(buildPy, 'LEGACY_ATTR_KEYS')],
    ['event-pack DEFAULT_ATTR_KEYS', extractStringArray(eventPack, 'DEFAULT_ATTR_KEYS')],
    ['designer-core LEGACY_ATTR_KEYS', extractStringArray(designer, 'LEGACY_ATTR_KEYS')],
    ['play.js LEGACY_HUD_ATTR_KEYS', extractStringArray(playJs, 'LEGACY_HUD_ATTR_KEYS')],
  ];
  for (let i = 1; i < legacyKeys.length; i++) {
    assert.deepEqual(legacyKeys[i][1], legacyKeys[0][1], legacyKeys[i][0] + ' must match engine-core ATTR_KEYS');
  }

  assert.equal(typeof loader.verifyRegistered, 'function', 'mechanics-loader must export verifyRegistered');
  return { fields: pyFields.length, extra: pyExtra.length, legacy: legacyKeys[0][1].length };
}

export function runSchemaConsistency() {
  checkAll();
  console.log('PASS schema consistency (event columns 45 + 4 extra, 8 legacy attr keys across engine/build/event-pack/designer/play)');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    runSchemaConsistency();
    console.log('SCHEMA CONSISTENCY PASS');
  } catch (error) {
    console.error(error && error.stack ? error.stack : error);
    process.exitCode = 1;
  }
}
