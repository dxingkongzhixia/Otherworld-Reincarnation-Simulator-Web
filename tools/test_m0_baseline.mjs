#!/usr/bin/env node
/**
 * ADR-0125 M0 behavior-characteristic baseline.
 *
 * Locks the guardrails future E5 / WorldRuntime / StateView refactors must keep:
 *   - deterministic core world event flows (magic + xiuxian, fixed seeds/choices);
 *   - legacy run shape (no kind / pluginRun) round-trips through restore;
 *   - existing engine digest constants stay pinned in test_core_equivalence.mjs;
 *   - standard UI DOM hooks and visible copy remain present in the host sources.
 *
 * If this fails without an intended gameplay/UI change, fix the refactor instead of
 * updating the digest. This baseline must never change for plugin-platform work.
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Magic flow includes the five-discipline overlay and exact-age checkpoints for the 330-year story.
const EXPECTED_MAGIC_FLOW_DIGEST = 'cb00e783cb8a89bbe7388aadfbd8a22af659cae198c94186c3327206a6b914c6'; // 2026-12-27 round-5 audit fixes: Luoben 2F/3F natural chain, signpost trap node, 1210207/1210189, 9020316/weights, typo cleanups (6,912 events)
const EXPECTED_XIUXIAN_FLOW_DIGEST = '4497d33e11387ad1e1f764c95ff6ed02d129060045e3d973aef89cde12fae1fc';
const EXPECTED_META_DIGEST = 'b2ff63d9dbbb2a7623f055dda1082184189074ba8ad74e9150d72cb149beb170';

function loadContext() {
  const ctx = {
    window: {}, console, setTimeout, clearTimeout, Date, Math, JSON, Object, Array,
    Number, String, Boolean, Set, Map, parseInt, parseFloat, isNaN,
  };
  vm.createContext(ctx);
  for (const file of [
    'web/data/magic.js', 'web/data/xiuxian.js', 'web/core/engine/engine-core.js', 'web/app/run-state.js',
  ]) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), ctx, { filename: file });
  }
  return ctx;
}

function digest(value) {
  return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function normalize(value) {
  return JSON.parse(JSON.stringify(value));
}

function runScenario(ctx, worldGlobal, worldKey, rootId, seed) {
  const api = ctx.window.IsekaiCore;
  const AppRunState = ctx.window.AppRunState;
  const world = new api.World(ctx.window[worldGlobal]);
  const session = new api.Session(world, { talents: [] }, seed);
  assert.equal(session.start(rootId), true, `${worldKey}: start failed`);
  let guard = 0;
  const choices = [];
  while (!session.finished && guard++ < 5000) {
    if (session.current && session.current.hasChoice) {
      const yes = (guard % 3) !== 0;
      choices.push(yes);
      session.choose(yes);
    } else if (!session.proceed()) {
      break;
    }
  }
  assert.equal(session.finished, true, `${worldKey}: life did not finish`);
  const run = AppRunState.buildRun(session, worldKey, rootId);
  return {
    api, AppRunState, worldKey, rootId, world, session, run,
    baseline: {
      meta: {
        finished: session.finished,
        reason: session.reason,
        year: session.year,
        eventsPlayed: session.eventsPlayed,
        events: world.events.size,
        seed: session.seed,
        choices,
      },
      state: {
        history: session.history,
        attrs: session.attrs,
        resources: session.resources,
        talentIds: Array.from(session.talentIds).sort((a, b) => a - b),
        save: session.toSaveData(),
      },
      run,
    },
  };
}

async function main() {
  const ctx = loadContext();
  const ctxApi = ctx.window.IsekaiCore;
  const AppRunState = ctx.window.AppRunState;
  assert.ok(ctxApi && AppRunState);

  const scenarios = [
    { name: 'magic', global: '__WORLD_MAGIC__', key: 'magic', rootId: 1000001, digest: EXPECTED_MAGIC_FLOW_DIGEST, source: 'web/data/magic.js' },
    { name: 'xiuxian', global: '__WORLD_XIUXIAN__', key: 'xiuxian', rootId: 2000001, digest: EXPECTED_XIUXIAN_FLOW_DIGEST, source: 'web/data/xiuxian.js' },
  ];
  for (const spec of scenarios) {
    const result = runScenario(ctx, spec.global, spec.key, spec.rootId, 20261219);
    const actual = digest(result.baseline);
    assert.equal(actual, spec.digest, `${spec.name}: core world event flow changed; fix the refactor (or record an intended gameplay ADR). actual=${actual}`);
    assert.equal(result.baseline.meta.events > 1000, true);
    // Legacy restore: old shape (no kind/pluginRun, no mechanicsState) must restore identically.
    const legacyRun = normalize(result.run);
    assert.deepEqual(Object.keys(legacyRun).sort(), ['extras', 'rootId', 'save', 'seed', 'world']);
    assert.equal(legacyRun.kind, undefined);
    assert.equal(legacyRun.pluginRun, undefined);
    const restored = new result.api.Session(new result.api.World(ctx.window[spec.global]), { talents: [] }, 1);
    assert.equal(AppRunState.restoreSession(restored, legacyRun), true, `${spec.name}: legacy run restore failed`);
    const restoredRun = normalize(restored.toRunState(spec.key, spec.rootId));
    assert.equal(restoredRun.world, legacyRun.world);
    assert.equal(restoredRun.rootId, legacyRun.rootId);
    assert.equal(restoredRun.seed, legacyRun.seed);
    assert.deepEqual(restoredRun.extras, legacyRun.extras, `${spec.name}: restored extras changed`);
    assert.equal(restoredRun.save.eventId, legacyRun.save.eventId, `${spec.name}: restored current event changed`);
    const exactYear = spec.key === 'magic';
    assert.equal(legacyRun.extras.exactYear === true, exactYear);
    assert.equal(restoredRun.save.year, legacyRun.save.year + (exactYear ? 0 : 1), `${spec.name}: restore year semantics changed`);
    if (exactYear) {
      delete legacyRun.extras.exactYear;
      assert.equal(AppRunState.restoreSession(restored, legacyRun), true);
      assert.equal(restored.year, legacyRun.save.year + 1, 'unmarked checkpoints still follow the original convention');
    }
    assert.equal(restoredRun.save.ended, false, `${spec.name}: restore ended semantics changed`);
    assert.equal(restored.finished, false);
    assert.deepEqual(normalize(restored.attrs), normalize(result.session.attrs), `${spec.name}: restored attrs differ`);
    assert.deepEqual(normalize(restored.resources), normalize(result.session.resources), `${spec.name}: restored resources differ`);
    assert.deepEqual(Array.from(restored.talentIds).sort((a, b) => a - b), Array.from(result.session.talentIds).sort((a, b) => a - b));
    assert.deepEqual(Array.from(restored.consumed).sort(), Array.from(result.session.consumed).sort());
    // Explicit old-save field checks (14 original save_data fields remain numbers/booleans).
    for (const key of ['version', 'eventId', 'year', 'ended', 'str', 'wit', 'physique', 'fam', 'phy', 'lick', 'agi', 'charm', 'site', 'profession']) {
      assert.ok(key in legacyRun.save, `${spec.name}: save_data missing ${key}`);
    }
    assert.equal(typeof legacyRun.save.eventId, 'number');
  }
  console.log('PASS M0 core world flow baseline (magic + xiuxian digests unchanged)');

  // ---- existing pinned digests must remain in test_core_equivalence.mjs ----
  const equivalence = fs.readFileSync(path.join(ROOT, 'tools', 'test_core_equivalence.mjs'), 'utf8');
  assert.match(equivalence, /const EXPECTED_ENGINE_DIGEST = '[0-9a-f]{64}';/,
    'test_core_equivalence.mjs must retain its pinned engine digest');
  assert.ok(equivalence.includes(EXPECTED_META_DIGEST),
    `test_core_equivalence.mjs lost pinned digest ${EXPECTED_META_DIGEST}`);
  assert.ok(equivalence.includes("'036b51e23ed3df72226eb5fdf46d4c3b63e8e4ffc2345157eb76fa3a12326097'"),
    'test_core_equivalence.mjs lost xiuxian digest');

  // ---- standard UI DOM hooks + copy ----
  const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
  const index = read('web/index.html');
  for (const hook of [
    'id="screen-home"', 'id="screen-world"', 'class="world-panel"', 'id="btn-resume"',
    'id="screen-talents"', 'id="talent-list"', 'id="btn-talent-reroll"', 'id="btn-talent-all"',
    'id="btn-talent-submit"', 'id="btn-talent-back"', 'id="screen-attrs"', 'id="points"',
    'id="attr-list"', 'id="btn-roll"', 'id="btn-attrs-ok"', 'id="btn-attrs-back"',
    'id="screen-play"', 'id="hud"', 'id="log"', 'id="btn-proceed"', 'id="btn-giveup"',
    'id="screen-death"', 'id="death-summary"', 'id="btn-share"', 'id="btn-again"',
  ]) assert.ok(index.includes(hook), `index.html lost standard DOM hook ${hook}`);
  for (const copy of ['选择天赋', '属性分配', '进入转生', '继续', '重开']) {
    assert.ok(index.includes(copy), `index.html lost visible copy ${copy}`);
  }
  const uiChecks = [
    ['web/app/ui/talent-screen.js', ['talent-card rarity-', 'btn-talent-reroll', 'btn-talent-all', 'btn-talent-submit', 'btn-talent-back', '选择天赋', '确认选择', 'talent-status']],
    ['web/app/ui/attrs-screen.js', ['attr-row attr-', 'data-val', 'btn-roll', 'btn-attrs-ok', 'btn-attrs-back', '属性分配', '进入转生', '随机分配', 'talent-preview']],
    ['web/app/ui/play-screen.js', ['age-line', 'id="hud"', 'id="log"', 'btn-proceed', 'btn-giveup', '继续', '重开', '这一世结束了', 'death-summary', 'btn-share', 'btn-again', '再次转生']],
    ['web/app/ui/app-shell.js', ['id="btn-resume"', 'screen-home', 'screen-world', 'world-panel']],
    ['web/app/play.js', ['继续上一世', '岁 · 第', '条事件', 'resumeRun', 'paintResume']],
  ];
  for (const [file, needles] of uiChecks) {
    const source = read(file);
    for (const needle of needles) assert.ok(source.includes(needle), `${file} lost UI contract: ${needle}`);
  }
  console.log('PASS M0 standard UI DOM hook/copy baseline');

  // ---- new contract script is loaded in the host before app scripts ----
  assert.ok(/<script src="core\/engine\/runtime-contract\.js(?:\?v=[^"]+)?"><\/script>/.test(index), 'index.html must load engine runtime-contract.js');
  assert.ok(index.indexOf('core/engine/runtime-contract.js') > index.indexOf('core/engine/engine-entry.js'));
  assert.ok(index.indexOf('core/engine/runtime-contract.js') < index.indexOf('app/play.js'));
  assert.ok(/<script src="core\/engine\/runtime\.js(?:\?v=[^"]+)?"><\/script>/.test(index), 'index.html must load engine runtime.js');
  assert.ok(index.indexOf('core/engine/runtime.js') > index.indexOf('core/engine/runtime-contract.js'));
  assert.ok(index.indexOf('core/engine/runtime.js') < index.indexOf('app/play.js'));

  console.log('PASS M0 baseline complete');
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
});
