/**
 * ADR-0112 E1 kernel interface test: Mechanics registry, attribute definitions
 * and optional hooks on a world payload. No browser needed; fast gate step
 * `engine-mechanics`.
 *
 * Legacy behavior itself is pinned by test_core_equivalence.mjs (digest);
 * this test proves:
 *   - base mechanics is immutable and worlds without `mechanics` stay base
 *   - registration validates ids / hook names / hook types / attribute defs
 *   - hooks can veto/allow, override year gates, customize delta text, wrap
 *     apply/yearChange, customize isEnd, and observe lifecycle events
 *   - per-world config merges over mechanics defaults; inline defs work
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function load() {
  const ctx = {
    window: {},
    console,
    Math, JSON, Object, Array, Number, String, Boolean, Set, Map, Date,
    parseInt, parseFloat, isNaN,
  };
  vm.createContext(ctx);
  for (const f of ['web/data/magic.js', 'web/core/engine/engine-core.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  }
  assert.ok(ctx.window.IsekaiCore, 'engine-core.js must expose window.IsekaiCore');
  return ctx.window.IsekaiCore;
}

function row(api, fields) {
  const out = new Array(45).fill('');
  for (const key of Object.keys(fields)) {
    assert.ok(key in api.F, 'unknown event field: ' + key);
    out[api.F[key]] = fields[key];
  }
  return out;
}

function makeWorld(api, events, mechanics) {
  const payload = {
    name: 'test-world',
    events: Object.fromEntries(Object.entries(events).map(([id, rec]) => [id, row(api, rec)])),
  };
  if (mechanics !== undefined) payload.mechanics = mechanics;
  return new api.World(payload);
}

function customAttrs(api, labelFor) {
  return api.ATTRS.map((a) => ({ key: a.key, label: (labelFor && labelFor[a.key]) || a.label }));
}

function main() {
  const api = load();

  /* 1. Base mechanics registry */
  assert.equal(api.BASE_MECHANICS_ID, 'base');
  assert.equal(api.Mechanics.BASE_ID, 'base');
  assert.equal(api.Mechanics.VERSION, 1);
  assert.ok(Object.isFrozen(api.Mechanics));
  assert.ok(Array.isArray(api.MECHANICS_HOOKS));
  for (const name of ['canUse', 'branchYearOk', 'applyEvent', 'yearChange', 'isEnd',
    'describeDelta', 'onStart', 'onEnter', 'onChoose', 'onFinish', 'onRestore']) {
    assert.ok(api.MECHANICS_HOOKS.includes(name), 'missing hook ' + name);
  }
  const base = api.getMechanics('base');
  assert.equal(base.id, 'base');
  assert.equal(base.version, 1);
  assert.deepEqual(Array.from(base.attrs, (a) => a.key), Array.from(api.ATTR_KEYS));
  assert.equal(Object.keys(base.hooks).length, 0);
  assert.equal(api.listMechanics().length, 1);
  assert.throws(() => api.registerMechanics('base', {}), /built-in/);
  assert.equal(api.unregisterMechanics('base'), false);
  assert.equal(api.unregisterMechanics('does_not_exist'), false);

  /* 2. World payload without mechanics stays on base (legacy path) */
  const legacyWorld = makeWorld(api, {
    100: { pid: '100', content: 'root', weight: '100', years: '0' },
    101: { pid: '100', content: 'year1', weight: '100', years: '1', str: '2' },
  });
  assert.equal(legacyWorld.mechanics.id, 'base');
  assert.equal(Object.keys(legacyWorld.mechanicsConfig).length, 0);
  const legacySession = new api.Session(legacyWorld, {}, 123);
  assert.equal(legacySession.mechanics.id, 'base');
  assert.deepEqual(Array.from(legacySession.attrKeys), Array.from(api.ATTR_KEYS));
  assert.equal(Object.keys(legacySession.mechanicsConfig).length, 0);

  /* 3. Registration validation */
  assert.throws(() => api.registerMechanics('', {}), /id is required/);
  assert.throws(() => api.registerMechanics('Bad ID', {}), /invalid mechanics id/);
  assert.throws(() => api.registerMechanics('UPPER', {}), /invalid mechanics id/);
  assert.throws(() => api.registerMechanics('ok_id', { hooks: { nope() {} } }), /unknown hook/);
  assert.throws(() => api.registerMechanics('ok_id', { hooks: { canUse: 1 } }), /must be a function/);
  assert.throws(() => api.registerMechanics('ok_id', { hooks: [] }), /hooks must be an object/);
  assert.throws(() => api.registerMechanics('ok_id', { attrs: [] }), /non-empty array/);
  assert.throws(() => api.registerMechanics('ok_id', {
    attrs: customAttrs(api, { str: 'A' }).slice(0, 7).concat([{ key: 'str', label: 'dup' }]),
  }), /duplicate key/);
  assert.throws(() => api.registerMechanics('ok_id', { attrs: [{ key: 'Bad Key', label: 'x' }] }), /invalid key/);
  assert.throws(() => api.registerMechanics('ok_id', {
    attrs: [{ key: 'str', label: '力量', min: 10, max: 1 }],
  }), /min must be <= max/);
  // E2: custom attribute keys are allowed in mechanics.attrs (default 8 remain implicit)
  const customDef = api.registerMechanics('attr_ok', {
    attrs: [{ key: 'mana', label: '法力', initial: 3 }, { key: 'str', label: '力量' }],
  });
  assert.equal(customDef.attrs.length, 2);
  assert.equal(customDef.attrs[0].key, 'mana');
  assert.equal(customDef.attrs[0].initial, 3);
  assert.equal(api.unregisterMechanics('attr_ok'), true);
  assert.equal(api.listMechanics().length, 1, 'failed registrations must not leak');

  const replaced = api.registerMechanics('replace_me', { config: { v: 1 } });
  assert.equal(replaced.config.v, 1);
  assert.throws(() => api.registerMechanics('replace_me', {}), /already registered/);
  assert.equal(api.listMechanics().length, 2);
  const replaced2 = api.registerMechanics('replace_me', { config: { v: 2 } }, { replace: true });
  assert.equal(api.getMechanics('replace_me'), replaced2);
  assert.equal(replaced2.config.v, 2);
  assert.equal(api.unregisterMechanics('replace_me'), true);
  assert.equal(api.listMechanics().length, 1);

  /* 4. Hook behavior end-to-end (registered mechanics + per-world config) */
  const log = [];
  api.registerMechanics('demo_mech', {
    description: 'engine hook test',
    attrs: customAttrs(api, { str: '武力', mag: '根骨' }),
    config: { bonus: 5 },
    hooks: {
      canUse(ctx, rec, base) {
        log.push('canUse:' + rec.id + ':' + ctx.config.bonus);
        if (rec.content === 'blocked') return false;
        return base();
      },
      branchYearOk(ctx, rec, year, base) {
        log.push('branch:' + rec.id + ':' + year);
        if (rec.content === 'custombranch') return year === 7;
        return base();
      },
      applyEvent(ctx, rec, base) {
        const text = base();
        log.push('apply:' + rec.id);
        if (rec.content === 'bonus') {
          ctx.session.attrs.wit = (ctx.session.attrs.wit || 0) + ctx.config.bonus;
          return 'custom-delta';
        }
        return text;
      },
      yearChange(ctx, rec, lastYear, base) {
        log.push('year:' + rec.id + ':' + lastYear);
        if (rec.content === 'freeze-year') return;
        base();
      },
      isEnd(ctx, rec, base) {
        log.push('isEnd:' + rec.id);
        if (rec.content === 'custom-end') return true;
        return base();
      },
      describeDelta(ctx, before, base) {
        const text = base();
        return text ? '[' + text + ']' : text;
      },
      onStart(ctx, root) { log.push('start:' + root.id + ':' + ctx.config.bonus); },
      onEnter(ctx, rec) { log.push('enter:' + rec.id); },
      onChoose(ctx, yes, rec) { log.push('choose:' + rec.id + ':' + yes); },
      onFinish(ctx, reason) { log.push('finish:' + reason); },
      onRestore(ctx, save) { log.push('restore:' + save.eventId); },
    },
  });

  const world = makeWorld(api, {
    100: { pid: '100', content: 'root', weight: '100', years: '0' },
    101: { pid: '100', content: 'year1', weight: '100', years: '1', str: '3' },
    102: { pid: '100', content: 'bonus', weight: '100', years: '2' },
    103: { pid: '100', content: 'blocked', weight: '100', years: '3', str: '9' },
    104: { pid: '100', content: 'custom-end', weight: '100', years: '4' },
  }, { id: 'demo_mech', config: { bonus: 7 } });

  assert.equal(world.mechanics.id, 'demo_mech');
  assert.equal(world.mechanicsConfig.bonus, 7);
  assert.equal(world.mechanics.config.bonus, 5);
  const session = new api.Session(world, {}, 42);
  assert.equal(session.mechanicsConfig.bonus, 7);
  assert.equal(session.mechanics.attrs[0].label, '武力');

  assert.equal(session.start(100), true);
  assert.equal(session.year, 1);
  assert.equal(log.shift(), 'start:100:7');
  assert.equal(log.shift(), 'apply:100');
  assert.equal(log.shift(), 'year:100:0');
  assert.equal(log.shift(), 'enter:100');

  // proceed -> year 1 picks 101 (years gate bypasses branchYearOk); base delta uses custom label
  assert.equal(session.proceed(), true);
  assert.equal(session.current.id, '101');
  assert.equal(session.lastDeltaText, '[属性 武力+3]');
  const firstStepLog = log.splice(0);
  assert.equal(firstStepLog.includes('canUse:101:7'), true);
  assert.equal(firstStepLog.includes('branch:102:1'), true);
  assert.deepEqual(firstStepLog.slice(-3), ['apply:101', 'year:101:1', 'enter:101']);
  assert.equal(session.year, 2);

  // year 2: 102 ('bonus') -> applyEvent hook adds wit +7 and overrides delta text
  assert.equal(session.proceed(), true);
  assert.equal(session.current.id, '102');
  assert.equal(session.attrs.wit, 7);
  assert.equal(session.lastDeltaText, 'custom-delta');
  assert.equal(session.history[session.history.length - 1].delta, 'custom-delta');
  assert.equal(log.includes('canUse:102:7'), true);
  assert.equal(log.includes('apply:102'), true);
  assert.equal(session.year, 3);

  // 103 is blocked by canUse hook even though its years matches 3
  // no event left -> year 3 pool exhausted -> finish('事件池耗尽')
  assert.equal(session.proceed(), false);
  assert.equal(session.finished, true);
  assert.equal(session.reason, '事件池耗尽');
  assert.equal(log.includes('canUse:103:7'), true);
  assert.equal(log.includes('finish:事件池耗尽'), true);

  // isEnd hook: event with type 0 ends when content === 'custom-end'
  const endWorld = makeWorld(api, {
    200: { pid: '200', content: 'root', weight: '100', years: '0' },
    201: { pid: '200', content: 'custom-end', weight: '100', years: '1' },
    202: { pid: '200', content: 'never', weight: '100', years: '2' },
  }, 'demo_mech');
  const endSession = new api.Session(endWorld, {}, 9);
  assert.equal(endSession.start(200), true);
  assert.equal(endSession.proceed(), true);
  assert.equal(endSession.current.id, '201');
  assert.equal(endSession.current.type, 0);
  assert.equal(endSession.proceed(), false);
  assert.equal(endSession.finished, true);
  assert.equal(endSession.reason, '寿终');
  assert.equal(endSession.current.id, '201');
  assert.ok(log.some((l) => l === 'isEnd:201'));

  // yearChange hook replacement: content 'freeze-year' keeps year unchanged
  const freezeWorld = makeWorld(api, {
    300: { pid: '300', content: 'root3', weight: '100', years: '0', yes: 'Go-301', no: 'No-302' },
    301: { pid: '300', content: 'yes-target', weight: '100', years: '5' },
    302: { pid: '300', content: 'no-target', weight: '100', years: '6' },
    303: { pid: '300', content: 'freeze-year', weight: '100', years: '1' },
  }, 'demo_mech');
  log.length = 0;
  const choiceSession = new api.Session(freezeWorld, {}, 11);
  assert.equal(choiceSession.start(300), true);
  assert.equal(choiceSession.year, 1);
  assert.equal(choiceSession.choose(true), true);
  assert.ok(log.includes('choose:300:true'));
  assert.equal(choiceSession.current.id, '301');
  assert.equal(choiceSession.year, 6);
  log.length = 0;
  const freezeSession = new api.Session(freezeWorld, {}, 12);
  freezeSession.year = 0;
  freezeSession.lifeRoot = freezeWorld.get('300');
  const freezeRec = freezeWorld.get('303');
  freezeSession.yearChange(freezeRec, 2);
  assert.equal(freezeSession.year, 0, 'hook replaced yearChange and skipped default');
  assert.ok(log.some((l) => l === 'year:303:2'));

  // branchYearOk hook: custom content ignores base range and returns year === 7
  const branchWorld = makeWorld(api, {
    400: { pid: '400', content: 'root4', weight: '100', years: '0' },
    401: { pid: '400', content: 'custombranch', weight: '100', years: '9', branchyears: '1-2', number: '0' },
  }, 'demo_mech');
  const branchSession = new api.Session(branchWorld, {}, 13);
  const branchRec = branchWorld.get('401');
  assert.equal(branchSession.branchYearOk(branchRec, 7), true);
  assert.equal(branchSession.branchYearOk(branchRec, 1), false);
  assert.ok(log.includes('branch:401:7'));
  assert.ok(log.includes('branch:401:1'));

  // restore hook notification
  log.length = 0;
  const restoreSession = new api.Session(world, {}, 1);
  const save = { ...session.toSaveData(), eventId: 101 };
  restoreSession.mechanicsState = { stale: 1 };
  assert.equal(restoreSession.restore(save, {
    rootId: 100, seed: 5, consumed: [], history: [], mechanicsState: { counter: 4 },
  }), true);
  assert.ok(log.includes('restore:101'));
  assert.equal(JSON.stringify(restoreSession.mechanicsState), '{"counter":4}', 'mechanicsState restores before onRestore');
  restoreSession.start(100);
  assert.equal(JSON.stringify(restoreSession.mechanicsState), '{}', 'start resets mechanicsState before onStart');

  /* 5. describeDelta override, attribute order and inline definition */
  const inlineWorld = makeWorld(api, {
    500: { pid: '500', content: 'root5', weight: '100', years: '0', str: '1', wit: '2', mag: '4' },
  }, {
    id: 'inline_mech',
    attrs: [
      { key: 'wit', label: '智力X' },
      ...customAttrs(api).filter((a) => a.key !== 'wit'),
    ],
    hooks: {
      describeDelta(ctx, before, base) {
        const out = base();
        return out ? '[[' + out + ']]' : '空';
      },
    },
  });
  assert.equal(inlineWorld.mechanics.id, 'inline_mech');
  assert.equal(api.getMechanics('inline_mech'), null, 'inline definitions are not registered globally');
  const inlineSession = new api.Session(inlineWorld, {}, 21);
  assert.equal(inlineSession.attrKeys[0], 'wit');
  inlineSession.start(500);
  assert.deepEqual(Array.from(inlineSession.snapshotAttrs()), [2, 1, 4, 0, 0, 0, 0, 0]);
  // order: wit (+2) first, then str (+1) ... mag (+4) according to inline attr defs order
  assert.equal(inlineSession.lastDeltaText, '[[属性 智力X+2，力量+1，体质+4]]');
  assert.equal(inlineSession.attrs.mag, 4);

  /* 6. Unknown / malformed mechanics spec rejected */
  assert.throws(() => makeWorld(api, { 1: { pid: '1', content: 'x', weight: '1', years: '0' } }, 'missing_mech'), /unknown mechanics/);
  assert.throws(() => makeWorld(api, { 1: { pid: '1', content: 'x', weight: '1', years: '0' } }, { id: 'missing_mech' }), /unknown mechanics/);
  assert.throws(() => makeWorld(api, { 1: { pid: '1', content: 'x', weight: '1', years: '0' } }, 42), /invalid mechanics spec/);

  console.log('ENGINE MECHANICS TEST PASS');
}

try {
  main();
} catch (error) {
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
}
