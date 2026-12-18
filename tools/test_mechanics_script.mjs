/**
 * ADR-0114 E3 mechanics script loader test (fast gate step `mechanics-script`).
 * Covers path whitelist, registration/version verification, caching/retry,
 * missing DOM, world/registry lookup and preloadAll without a real browser.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function createEnv() {
  const scripts = [];
  const head = {
    children: [],
    appendChild(el) {
      el.parentNode = head;
      this.children.push(el);
      scripts.push(el);
    },
    removeChild(el) {
      const idx = this.children.indexOf(el);
      if (idx >= 0) this.children.splice(idx, 1);
      el.parentNode = null;
    },
  };
  const document = {
    head,
    createElement(tag) {
      return { tagName: String(tag).toUpperCase(), async: false, src: '', onload: null, onerror: null, parentNode: null };
    },
  };
  const ctx = {
    window: {},
    document,
    console,
    Math, JSON, Object, Array, Number, String, Boolean, Set, Map, Promise, Error, Date,
    parseInt, parseFloat, isNaN,
  };
  vm.createContext(ctx);
  for (const f of ['web/core/engine/engine-core.js', 'web/core/engine/mechanics-loader.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  }
  assert.ok(ctx.window.IsekaiCore, 'IsekaiCore missing');
  assert.ok(ctx.window.IsekaiMechanicsLoader, 'IsekaiMechanicsLoader missing');
  return { ctx, api: ctx.window.IsekaiCore, loader: ctx.window.IsekaiMechanicsLoader, scripts, head };
}

async function rejectsWith(promise, code) {
  let error = null;
  try {
    await promise;
  } catch (e) {
    error = e;
  }
  assert.ok(error, 'expected rejection with ' + code);
  assert.equal(error.code, code, 'expected ' + code + ', got ' + error.code + ': ' + error.message);
  return error;
}

async function main() {
  const { ctx, api, loader, scripts, head } = createEnv();

  /* 1. Path whitelist */
  assert.equal(loader.isValidScriptPath('mechanics/demo_rules.js'), true);
  assert.equal(loader.isValidScriptPath('mechanics/a.js'), true);
  assert.equal(loader.isValidScriptPath('mechanics/A.js'), false);
  assert.equal(loader.isValidScriptPath('mechanics/../evil.js'), false);
  assert.equal(loader.isValidScriptPath('mechanics/sub/x.js'), false);
  assert.equal(loader.isValidScriptPath('/mechanics/x.js'), false);
  assert.equal(loader.isValidScriptPath('other/x.js'), false);
  assert.equal(loader.isValidScriptPath('mechanics/x.js?x=1'), false);
  assert.equal(loader.isValidScriptPath('mechanics/x.js#h'), false);
  assert.equal(loader.isValidScriptPath('mechanics/x.txt'), false);
  assert.equal(loader.isValidScriptPath('mechanics/.js'), false);
  assert.equal(loader.isValidScriptPath('mechanics/' + 'a'.repeat(65) + '.js'), false);
  assert.equal(loader.isValidScriptPath('mechanics/' + 'a'.repeat(64) + '.js'), true);
  assert.equal(loader.isValidScriptPath(''), false);
  assert.equal(loader.isValidScriptPath(null), false);

  /* 2. No mechanics / no script -> resolved false without touching DOM */
  assert.equal(await loader.ensureForPayload({}), false);
  assert.equal(await loader.ensureForPayload(null), false);
  assert.equal(await loader.ensureForPayload({ mechanics: 'demo_mech' }), false);
  assert.equal(await loader.ensureForPayload({ mechanics: { id: 'demo_mech', config: {} } }), false);
  assert.equal(scripts.length, 0);

  /* 3. Invalid path / missing id reject before DOM */
  await rejectsWith(
    loader.ensureForPayload({ mechanics: { id: 'demo_mech', script: '../evil.js' } }),
    'MECHANICS_SCRIPT_INVALID');
  await rejectsWith(
    loader.ensureForPayload({ mechanics: { script: 'mechanics/no_id.js' } }),
    'MECHANICS_ID_REQUIRED');
  assert.equal(scripts.length, 0);

  /* 4. Already-registered mechanics skip script load; minVersion is enforced */
  api.registerMechanics('manual_mech', { version: 2 });
  assert.equal(await loader.ensureForPayload({
    mechanics: { id: 'manual_mech', script: 'mechanics/manual.js', minVersion: 2 },
  }), true);
  assert.equal(scripts.length, 0, 'already registered mechanics must not load script again');
  await rejectsWith(loader.ensureForPayload({
    mechanics: { id: 'manual_mech', script: 'mechanics/manual.js', minVersion: 3 },
  }), 'MECHANICS_VERSION_MISMATCH');
  assert.equal(scripts.length, 0);

  /* 5. Script element load + registration verification + cache */
  const demoPayload = { mechanics: { id: 'demo_mech', script: 'mechanics/demo_rules.js', minVersion: 2 } };
  assert.equal(loader.scriptForPayload(demoPayload), 'mechanics/demo_rules.js');
  assert.equal(loader.scriptForPayload({}), null);
  const p1 = loader.ensureForPayload(demoPayload);
  const p2 = loader.ensureForPayload(demoPayload);
  assert.equal(scripts.length, 1);
  assert.equal(scripts[0].tagName, 'SCRIPT');
  assert.equal(scripts[0].async, true);
  assert.equal(scripts[0].src, 'mechanics/demo_rules.js');
  // registration happened in the loaded script; then onload fires
  api.registerMechanics('demo_mech', { version: 2 });
  scripts[0].onload();
  assert.equal(await p1, true);
  assert.equal(await p2, true);
  assert.equal(await loader.ensureForPayload(demoPayload), true);
  assert.equal(scripts.length, 1, 'successful script load must be reused');
  assert.equal(head.children.length, 1);

  /* 6. Script that fails to register -> MECHANICS_NOT_REGISTERED, cache cleared, node removed */
  const missingPayload = { mechanics: { id: 'missing_mech', script: 'mechanics/missing.js' } };
  const pMissing = loader.ensureForPayload(missingPayload);
  assert.equal(scripts.length, 2);
  scripts[1].onload();
  await rejectsWith(pMissing, 'MECHANICS_NOT_REGISTERED');
  assert.equal(head.children.length, 1, 'failed script element should be removed');
  assert.equal(scripts[1].parentNode, null);
  // retry creates a new script because cache was cleared
  const pRetry = loader.ensureForPayload(missingPayload);
  assert.equal(scripts.length, 3);
  scripts[2].onerror();
  await rejectsWith(pRetry, 'MECHANICS_SCRIPT_LOAD_FAILED');
  assert.equal(head.children.length, 1);
  assert.equal(scripts[2].parentNode, null);

  /* 7. Registered but version below minVersion -> MECHANICS_VERSION_MISMATCH */
  const verPayload = { mechanics: { id: 'ver_mech', script: 'mechanics/ver.js', minVersion: 3 } };
  const pVer = loader.ensureForPayload(verPayload);
  assert.equal(scripts.length, 4);
  api.registerMechanics('ver_mech', { version: 2 });
  scripts[3].onload();
  await rejectsWith(pVer, 'MECHANICS_VERSION_MISMATCH');

  /* 8. World lookup / ensureForWorld / preloadAll */
  ctx.window.IsekaiContent = {
    get(id) {
      if (id === 'demo') return { id: 'demo', mechanics: { id: 'demo_mech', script: 'mechanics/demo_rules.js', minVersion: 2 } };
      if (id === 'plain') return { id: 'plain' };
      if (id === 'broken') return { id: 'broken', mechanics: { id: 'broken_mech', script: 'mechanics/broken.js' } };
      return null;
    },
    payload(id) {
      if (id === 'demo') return demoPayload;
      if (id === 'broken') return { mechanics: { id: 'broken_mech', script: 'mechanics/broken.js' } };
      return null;
    },
    list() {
      return [{ id: 'demo' }, { id: 'plain' }, { id: 'broken' }];
    },
  };
  assert.equal(loader.scriptForWorld('demo'), 'mechanics/demo_rules.js');
  assert.equal(loader.scriptForWorld('plain'), null);
  assert.equal(loader.scriptForWorld('nope'), null);
  assert.equal(await loader.ensureForWorld('plain'), false);
  assert.equal(await loader.ensureForWorld('nope'), false);
  assert.equal(await loader.ensureForWorld('demo'), true);
  const preP = loader.preloadAll();
  // preloadAll needs to load 'broken' -> find its pending script and fail it
  const brokenEl = scripts[scripts.length - 1];
  assert.equal(brokenEl.src, 'mechanics/broken.js');
  brokenEl.onerror();
  const pre = await preP;
  assert.deepEqual(Array.from(pre.loaded), ['demo']);
  assert.deepEqual(Array.from(pre.skipped), ['plain']);
  assert.equal(pre.errors.length, 1);
  assert.equal(pre.errors[0].id, 'broken');
  assert.equal(pre.errors[0].code, 'MECHANICS_SCRIPT_LOAD_FAILED');

  /* 9. Missing document fails loudly for a pending script */
  const env2 = createEnv();
  delete env2.ctx.document;
  vm.runInContext('document = undefined;', env2.ctx);
  const noDom = env2.loader.ensureForPayload({ mechanics: { id: 'x_mech', script: 'mechanics/x.js' } });
  await rejectsWith(noDom, 'MECHANICS_SCRIPT_NO_DOM');

  console.log('MECHANICS SCRIPT TEST PASS');
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
});
