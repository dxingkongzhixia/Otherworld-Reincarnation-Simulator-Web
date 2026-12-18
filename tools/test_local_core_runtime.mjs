#!/usr/bin/env node
/**
 * ADR-0125 M1: LocalCoreRuntime consistency against the synchronous Session.
 *
 * For magic + xiuxian, drives a direct Session and a LocalCoreRuntime with the
 * same commands on every step and asserts identical StateView, serialize() run
 * and terminal summary, including mid-run restore. Also covers error paths and
 * schema conformance of the emitted RuntimeResult/StateView.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEPS_DIR = process.env.CONTRACT_DEPS
  ? path.resolve(process.env.CONTRACT_DEPS)
  : path.resolve(ROOT, '..', '_tmp', 'contract-check');

function normalize(value) {
  return JSON.parse(JSON.stringify(value));
}

function loadRuntime() {
  const ctx = {
    window: {}, console, setTimeout, clearTimeout, Date, Math, JSON, Object, Array,
    Number, String, Boolean, Set, Map, Promise, Error, parseInt, parseFloat, isNaN,
  };
  vm.createContext(ctx);
  for (const file of [
    'web/data/magic.js', 'web/data/xiuxian.js', 'web/core/engine/engine-core.js',
    'web/core/engine/runtime-contract.js', 'web/core/engine/runtime.js',
  ]) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), ctx, { filename: file });
  }
  return ctx;
}

function makeValidator() {
  const pkg = path.join(DEPS_DIR, 'package.json');
  if (!fs.existsSync(pkg)) return null;
  const req = createRequire(pkg);
  const Ajv = req('ajv');
  const addFormats = req('ajv-formats');
  const ajv = new Ajv({ allErrors: true, strict: false, validateFormats: true });
  addFormats(ajv);
  const dir = path.join(ROOT, 'contracts');
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.schema.json'))) {
    const schema = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
    ajv.addSchema(schema, schema.$id);
  }
  return ajv.getSchema('https://isekai-rebirth.local/contracts/world-runtime.schema.json');
}

function stripResult(result) {
  // LocalCoreRuntime's raw is host-only and deliberately not part of the wire contract.
  const out = { view: result.view };
  if (result.terminal) out.terminal = result.terminal;
  return out;
}

async function main() {
  const ctx = loadRuntime();
  const api = ctx.window.IsekaiCore;
  const WR = ctx.window.IsekaiWorldRuntime;
  assert.ok(api && WR && typeof WR.LocalCoreRuntime === 'function');
  assert.equal(WR.version, 1);
  const validateResult = makeValidator();
  assert.ok(validateResult, 'contract Ajv deps missing');

  function checkResult(result, label) {
    const wire = normalize(stripResult(result));
    const ok = validateResult(wire);
    assert.equal(ok, true, `${label}: RuntimeResult fails contract: ${JSON.stringify(validateResult.errors)}`);
    assert.ok(result.raw && result.raw.session && result.raw.world, `${label}: raw host handle missing`);
  }

  async function driveBoth(spec, direct, runtime, label) {
    let guard = 0;
    const worldForView = runtime.world || direct.world;
    while (!direct.finished && guard++ < 5000) {
      const cmd = (direct.current && direct.current.hasChoice)
        ? { type: 'choose', yes: (guard % 3) !== 0 }
        : { type: 'proceed' };
      if (cmd.type === 'choose') direct.choose(cmd.yes);
      else direct.proceed();
      const res = await runtime.dispatch(cmd);
      const expectedView = WR.buildStateView(direct, worldForView, spec.key, {});
      assert.deepEqual(normalize(res.view), normalize(expectedView), `${label}: StateView diverged at step ${guard}`);
      assert.deepEqual(normalize(await runtime.serialize()), normalize(direct.toRunState(spec.key, spec.rootId)),
        `${label}: serialize() diverged at step ${guard}`);
      assert.equal(res.view.phase, direct.finished ? 'ended' : 'playing');
      if (direct.finished) {
        assert.ok(res.terminal, `${label}: terminal missing at finish`);
        assert.deepEqual(normalize(res.terminal), normalize(WR.buildFinishSummary(direct, worldForView, spec.key)),
          `${label}: terminal summary diverged`);
      } else {
        assert.equal(res.terminal, undefined);
      }
      if (guard <= 3 || guard % 17 === 0 || direct.finished) checkResult(res, `${label} step ${guard}`);
    }
    assert.equal(direct.finished, true, `${label}: direct session did not finish`);
    assert.equal(runtime.session.finished, true, `${label}: runtime session did not finish`);
    return guard;
  }

  const scenarios = [
    { name: 'magic', global: '__WORLD_MAGIC__', key: 'magic', rootId: 1000001 },
    { name: 'xiuxian', global: '__WORLD_XIUXIAN__', key: 'xiuxian', rootId: 2000001 },
  ];
  for (const spec of scenarios) {
    const payload = ctx.window[spec.global];
    const seed = 20261219;
    const runtime = new WR.LocalCoreRuntime({ worldKey: spec.key, payload, talents: [] });
    const started = await runtime.start({ seed, rootId: spec.rootId });
    checkResult(started, `${spec.name} start`);
    assert.equal(started.view.phase, 'playing');
    assert.equal(started.view.world.id, spec.key);
    assert.ok(started.view.log.length >= 1);
    assert.equal(started.view.log[started.view.log.length - 1].current, true);
    assert.deepEqual(normalize(started.view.hud), { attrs: ['str', 'wit', 'mag', 'fam', 'phy', 'lick', 'agi', 'charm'], resources: [] });

    const direct = new api.Session(runtime.world, { talents: [] }, seed);
    assert.equal(direct.start(spec.rootId), true);
    assert.deepEqual(normalize(started.view), normalize(WR.buildStateView(direct, runtime.world, spec.key, {})),
      `${spec.name}: start view diverged`);

    // Drive lockstep; capture a mid-run checkpoint for restore equality.
    let midRun = null;
    let guard = 0;
    while (!direct.finished && guard++ < 5000) {
      const cmd = (direct.current && direct.current.hasChoice)
        ? { type: 'choose', yes: (guard % 3) !== 0 }
        : { type: 'proceed' };
      if (cmd.type === 'choose') direct.choose(cmd.yes);
      else direct.proceed();
      const res = await runtime.dispatch(cmd);
      assert.deepEqual(normalize(res.view), normalize(WR.buildStateView(direct, runtime.world, spec.key, {})),
        `${spec.name}: StateView diverged at step ${guard}`);
      const serialized = normalize(await runtime.serialize());
      assert.deepEqual(serialized, normalize(direct.toRunState(spec.key, spec.rootId)),
        `${spec.name}: serialize() diverged at step ${guard}`);
      if (direct.finished) {
        assert.deepEqual(normalize(res.terminal), normalize(WR.buildFinishSummary(direct, runtime.world, spec.key)),
          `${spec.name}: terminal summary diverged`);
        checkResult(res, `${spec.name} finish`);
      } else if (guard <= 3 || guard % 17 === 0) {
        checkResult(res, `${spec.name} step ${guard}`);
      }
      if (!midRun && !direct.finished && direct.eventsPlayed >= 5) midRun = serialized;
    }
    assert.equal(direct.finished, true);
    assert.ok(midRun, `${spec.name}: did not capture mid-run checkpoint`);

    // Mid-run restore: both direct Session and LocalCoreRuntime must resume identically.
    const restoredDirect = new api.Session(runtime.world, { talents: [] }, 1);
    assert.equal(restoredDirect.restoreRunState(normalize(midRun)), true);
    const restoredRuntime = new WR.LocalCoreRuntime({ worldKey: spec.key, payload, talents: [] });
    const restoredResult = await restoredRuntime.restore(normalize(midRun));
    checkResult(restoredResult, `${spec.name} restore`);
    assert.equal(restoredResult.view.phase, 'playing');
    assert.deepEqual(normalize(restoredResult.view), normalize(WR.buildStateView(restoredDirect, runtime.world, spec.key, {})),
      `${spec.name}: restored view diverged`);
    assert.deepEqual(normalize(await restoredRuntime.serialize()), normalize(restoredDirect.toRunState(spec.key, spec.rootId)),
      `${spec.name}: restored run diverged`);
    const steps = await driveBoth(spec, restoredDirect, restoredRuntime, `${spec.name} restored`);
    assert.ok(steps > 0);

    // giveUp vs Session.finish parity.
    const quitRuntime = new WR.LocalCoreRuntime({ worldKey: spec.key, payload, talents: [] });
    const qStart = await quitRuntime.start({ seed: 42, rootId: spec.rootId });
    assert.equal(qStart.view.phase, 'playing');
    const directQuit = new api.Session(quitRuntime.world, { talents: [] }, 42);
    directQuit.start(spec.rootId);
    directQuit.finish('主动重开');
    const quitRes = await quitRuntime.dispatch({ type: 'giveUp' });
    checkResult(quitRes, `${spec.name} giveUp`);
    assert.equal(quitRes.view.phase, 'ended');
    assert.equal(quitRes.view.finished, true);
    assert.equal(quitRes.view.reason, '主动重开');
    assert.equal(quitRes.view.controls.canProceed, false);
    assert.equal(quitRes.view.controls.canGiveUp, false);
    assert.equal(quitRes.terminal.reason, '主动重开');
    assert.deepEqual(normalize(await quitRuntime.serialize()), normalize(directQuit.toRunState(spec.key, spec.rootId)),
      `${spec.name}: giveUp run diverged`);
    assert.equal(normalize(await quitRuntime.serialize()).save.ended, true);
    // giveUp on an already finished runtime is idempotent (returns the ended result).
    const quitAgain = await quitRuntime.dispatch({ type: 'giveUp' });
    assert.equal(quitAgain.view.phase, 'ended');
    await quitRuntime.dispose();
  }

  // mechanics loader is awaited before constructing World, even without a declared script.
  const loaderCalls = [];
  const loaderRuntime = new WR.LocalCoreRuntime({
    worldKey: 'magic',
    payload: ctx.window.__WORLD_MAGIC__,
    talents: [],
    mechanicsLoader: { ensureForPayload: async (payload) => { loaderCalls.push(payload); return false; } },
  });
  await loaderRuntime.start({ seed: 7, rootId: 1000001 });
  assert.equal(loaderCalls.length, 1);
  assert.equal(loaderCalls[0], ctx.window.__WORLD_MAGIC__);

  // Error paths.
  const empty = new WR.LocalCoreRuntime({ worldKey: 'magic', payload: ctx.window.__WORLD_MAGIC__ });
  const noWorld = await empty._ensureWorld({});
  assert.ok(noWorld);
  await assert.rejects(() => empty.dispatch({ type: 'proceed' }), (e) => e.code === 'WORLD_UNAVAILABLE');
  await assert.rejects(() => empty.serialize(), (e) => e.code === 'WORLD_UNAVAILABLE');
  await empty.start({ seed: 1, rootId: 1000001 });
  await assert.rejects(() => empty.dispatch({ type: 'bogus' }), (e) => e.code === 'RUNTIME_PROTOCOL_ERROR');
  await assert.rejects(() => empty.dispatch({ type: 'choose' }), (e) => e.code === 'RUNTIME_PROTOCOL_ERROR');
  await assert.rejects(() => empty.dispatch({ type: 'custom', name: 'forge' }), (e) => e.code === 'UNKNOWN_METHOD');
  await assert.rejects(() => empty.dispatch({ type: 'setup', step: 'talents', action: 'toggle' }), (e) => e.code === 'RUNTIME_PROTOCOL_ERROR');
  await assert.rejects(() => empty.restore({}), (e) => e.code === 'RUN_RESTORE_FAILED');
  await assert.rejects(() => empty.restore({ world: 'magic', save: { eventId: 999999999, year: 0, ended: false }, rootId: 1000001, seed: 1, extras: {} }),
    (e) => e.code === 'RUN_RESTORE_FAILED');
  await empty.dispose();
  await assert.rejects(() => empty.dispatch({ type: 'proceed' }), (e) => e.code === 'RUNTIME_DISPOSED');
  await assert.rejects(() => empty.serialize(), (e) => e.code === 'RUNTIME_DISPOSED');
  await empty.dispose(); // idempotent

  const missingPayload = new WR.LocalCoreRuntime({ worldKey: 'magic' });
  await assert.rejects(() => missingPayload.start({ seed: 1, rootId: 1000001 }), (e) => e.code === 'WORLD_UNAVAILABLE');

  const errorView = WR.buildStateView(null, null, 'magic', { error: { code: 'WORLD_UNAVAILABLE', message: 'gone' } });
  assert.equal(errorView.phase, 'error');
  assert.equal(errorView.error.code, 'WORLD_UNAVAILABLE');

  console.log('PASS LocalCoreRuntime consistency with Session (magic + xiuxian: start/choose/proceed/giveUp/serialize/restore/finish)');
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
});
