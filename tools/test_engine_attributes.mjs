/**
 * ADR-0113 E2 data-driven engine test: custom attributes/resources, generic
 * event effects/gates, property allocation schema, HUD layout, save/restore.
 * Fast gate step `engine-attributes`.
 *
 * Legacy digest behavior is pinned separately by test_core_equivalence.mjs.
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
  for (const f of ['web/core/engine/engine-core.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  }
  assert.ok(ctx.window.IsekaiCore, 'engine-core.js must expose window.IsekaiCore');
  return ctx.window.IsekaiCore;
}

const EXTRA = ['effects', 'resourceEffects', 'gates', 'resourceGates'];

function row(api, fields, extras) {
  const out = new Array(45).fill('');
  for (const key of Object.keys(fields || {})) {
    assert.ok(key in api.F, 'unknown event field ' + key);
    out[api.F[key]] = fields[key];
  }
  if (extras) {
    for (const key of EXTRA) {
      if (key in extras) out[api.F[key]] = JSON.stringify(extras[key]);
    }
  }
  return out;
}

function mkWorld(api, events, extra) {
  const payload = Object.assign({
    name: 'custom-world',
    events: Object.fromEntries(Object.entries(events).map(([id, spec]) => [id, row(api, spec[0], spec[1])])),
  }, extra || {});
  return new api.World(payload);
}

function main() {
  const api = load();

  /* 1. Defaults when attributes/resources/hud/property are absent (legacy worlds) */
  for (const f of ['effects', 'resourceEffects', 'gates', 'resourceGates']) {
    assert.equal(typeof api.F[f], 'number', 'missing F.' + f);
  }
  assert.deepEqual(
    [api.F.effects, api.F.resourceEffects, api.F.gates, api.F.resourceGates],
    [45, 46, 47, 48]);
  const legacy = mkWorld(api, {
    10: [{ pid: '10', content: 'root', weight: '100', years: '0' }],
  });
  assert.deepEqual(Array.from(legacy.attributes, (a) => a.label),
    ['力量', '智慧', '体质', '家境', '修为', '运气', '敏捷', '魅力']);
  assert.equal(legacy.resources.length, 0);
  assert.deepEqual(Array.from(legacy.property.slots, (s) => s.key),
    ['powerAtt', 'wisdomAtt', 'physiqueAtt', 'familyAtt']);
  assert.deepEqual(Array.from(legacy.property.slots, (s) => s.label),
    ['力量', '智慧', '体质', '家境']);
  assert.equal(legacy.property.points, 20);
  assert.deepEqual(Array.from(legacy.hud.attrs), Array.from(api.ATTR_KEYS));
  assert.equal(legacy.hud.resources.length, 0);
  const legacySession = new api.Session(legacy, {}, 7);
  assert.equal(Object.keys(legacySession.resources).length, 0);
  assert.deepEqual(Object.keys(legacySession.attrs), Array.from(api.ATTR_KEYS));
  const legacySave = legacySession.toSaveData();
  assert.equal('attrs' in legacySave, false);
  assert.equal('resources' in legacySave, false);
  assert.deepEqual(Object.keys(legacySave), [
    'version', 'eventId', 'year', 'ended', 'str', 'wit', 'physique', 'fam',
    'phy', 'lick', 'agi', 'charm', 'site', 'profession',
  ]);

  /* 2. Custom attributes + resources + explicit property/hud */
  const world = mkWorld(api, {
    100: [
      { pid: '100', content: 'root', weight: '100', years: '0' },
      { effects: { hp: 20, str: 2 }, resourceEffects: { energy: 20 } },
    ],
    101: [
      { pid: '100', content: 'legacy+generic', weight: '100', years: '1', str: '4' },
      { effects: { str: 2 } },
    ],
    102: [
      { pid: '100', content: 'negative-clamp', weight: '100', years: '2' },
      { effects: { hp: -100, mana: 3 }, resourceEffects: { energy: -100 } },
    ],
  }, {
    attributes: [
      { key: 'hp', label: '生命', initial: 20, min: 0, max: 30 },
      { key: 'mana', label: '魔力', initial: 5, min: 0, max: 10 },
      { key: 'str', label: '武力', initial: 1 },
    ],
    resources: [
      { key: 'energy', label: '能量', initial: 3, min: 0, max: 10 },
    ],
    property: { points: 7, attrs: [{ attr: 'str' }, { attr: 'mana', metaKey: 'wisdomAtt' }] },
    hud: { attrs: ['str', 'hp'], resources: ['energy'] },
  });

  assert.deepEqual(Array.from(world.attrKeys), ['hp', 'mana', 'str']);
  assert.deepEqual(Array.from(world.resourceKeys), ['energy']);
  assert.equal(world.attributes[0].initial, 20);
  assert.equal(world.attributes[0].min, 0);
  assert.equal(world.attributes[0].max, 30);
  assert.equal(world.attributes[1].min, 0);
  assert.equal(world.attributes[2].min, null);
  assert.equal(world.property.points, 7);
  assert.deepEqual(Array.from(world.property.slots, (s) => s.key), ['str', 'wisdomAtt']);
  assert.deepEqual(Array.from(world.property.slots, (s) => s.label), ['武力', '魔力']);
  assert.equal(world.property.slots[1].metaKey, 'wisdomAtt');
  assert.deepEqual(Array.from(world.hud.attrs), ['str', 'hp']);
  assert.deepEqual(Array.from(world.hud.resources), ['energy']);

  const session = new api.Session(world, {}, 42);
  assert.deepEqual({ ...session.attrs }, { hp: 20, mana: 5, str: 1 });
  assert.deepEqual({ ...session.resources }, { energy: 3 });
  assert.equal(session.start(100), true);
  // hp 20+20 clamped to 30 (+10), str +2; energy 3+20 clamped to 10 (+7)
  assert.deepEqual({ ...session.attrs }, { hp: 30, mana: 5, str: 3 });
  assert.deepEqual({ ...session.resources }, { energy: 10 });
  assert.equal(session.lastDeltaText, '属性 生命+10，武力+2，资源 能量+7');
  assert.equal(session.history[0].delta, session.lastDeltaText);

  // event row with legacy field + generic effect (clamped only when def has bounds)
  const rec101 = world.get('101');
  assert.equal(rec101.attrs ? true : true, true);
  assert.equal(rec101.attrEffectFor('str'), 2);
  assert.equal(rec101.deltaByKey('str'), 4);
  session.attrs.str = 3;
  session.applyEvent(rec101);
  assert.equal(session.attrs.str, 9, 'legacy field and generic effects add together');
  // negative clamp + delta text ordering
  session.attrs.hp = 30;
  session.resources.energy = 10;
  const rec102 = world.get('102');
  session.applyEvent(rec102);
  assert.equal(session.attrs.hp, 0);
  assert.equal(session.attrs.mana, 8);
  assert.equal(session.resources.energy, 0);
  assert.equal(session.lastDeltaText, '属性 生命-30，魔力+3，资源 能量-10');

  // addAttrByKey / addResourceByKey respect bounds; unknown keys are no-ops
  session.addAttrByKey('hp', 999);
  assert.equal(session.attrs.hp, 30);
  session.addAttrByKey('hp', -999);
  assert.equal(session.attrs.hp, 0);
  session.addAttrByKey('mana', 4);
  assert.equal(session.attrs.mana, 10);
  session.addAttrByKey('unknown', 5);
  assert.equal('unknown' in session.attrs, false);
  session.addResourceByKey('energy', 4);
  assert.equal(session.resources.energy, 4);
  session.addResourceByKey('energy', 99);
  assert.equal(session.resources.energy, 10);
  session.addResourceByKey('unknown', 1);
  assert.equal('unknown' in session.resources, false);

  /* 3. Generic gates (min inclusive / max exclusive) + resource gates + legacy gates */
  const gateWorld = mkWorld(api, {
    1: [{ pid: '1', content: 'root', weight: '100', years: '0' }],
  }, {
    attributes: [
      { key: 'hp', label: '生命', initial: 20 },
      { key: 'str', label: '武力', initial: 3 },
    ],
    resources: [{ key: 'energy', label: '能量', initial: 5 }],
  });
  const gs = new api.Session(gateWorld, {}, 1);
  const gate = (extras, fields) => new api.Rec('9', row(api, fields || { pid: '1', content: 'g', weight: '100', years: '0' }, extras));
  function withAttrs() {
    gs.attrs = { hp: 20, str: 3 };
    gs.resources = { energy: 5 };
  }
  withAttrs();
  assert.equal(gs.canUse(gate({ gates: { hp: { min: 20 } } })), true, 'min is inclusive');
  assert.equal(gs.canUse(gate({ gates: { hp: { min: 21 } } })), false);
  assert.equal(gs.canUse(gate({ gates: { hp: { max: 21 } } })), true);
  assert.equal(gs.canUse(gate({ gates: { hp: { max: 20 } } })), false, 'max is exclusive');
  assert.equal(gs.canUse(gate({ gates: { hp: { min: 20, max: 21 } } })), true);
  assert.equal(gs.canUse(gate({ gates: { str: { min: 4 } } })), false);
  assert.equal(gs.canUse(gate({ resourceGates: { energy: { min: 5 } } })), true);
  assert.equal(gs.canUse(gate({ resourceGates: { energy: { max: 5 } } })), false);
  // legacy gates and generic gates both apply for kernel keys
  assert.equal(gs.canUse(gate({ gates: { str: { min: 3 } } }, { pid: '1', content: 'g', weight: '100', years: '0', lessstr: '3' })), false);
  assert.equal(gs.canUse(gate({ gates: { str: { min: 4 } } }, { pid: '1', content: 'g', weight: '100', years: '0', lessstr: '4' })), false);
  assert.equal(gs.canUse(gate({ gates: { str: { min: 3 } } }, { pid: '1', content: 'g', weight: '100', years: '0', lessstr: '4' })), true);
  // resource gate blocks pickFatherEvent candidates
  const blockedWorld = mkWorld(api, {
    1: [{ pid: '1', content: 'root', weight: '100', years: '0' }],
    2: [{ pid: '1', content: 'needs energy', weight: '100', years: '1' }, { resourceGates: { energy: { min: 6 } } }],
  }, {
    resources: [{ key: 'energy', label: '能量', initial: 5 }],
  });
  const bs = new api.Session(blockedWorld, {}, 2);
  bs.lifeRoot = blockedWorld.get('1');
  bs.pool = blockedWorld.poolOf(bs.lifeRoot);
  assert.equal(bs.canUse(blockedWorld.get('2')), false);
  bs.resources.energy = 6;
  assert.equal(bs.canUse(blockedWorld.get('2')), true);

  /* 4. Save / restore extended state */
  const sw = new api.Session(world, {}, 9);
  sw.start(100);
  sw.attrs.mana = 2;
  sw.resources.energy = 4;
  const save = sw.toSaveData();
  assert.equal(save.attrs.hp, 30);
  assert.equal(save.attrs.mana, 2);
  assert.equal(save.attrs.str, 3);
  assert.equal(save.str, 3, 'legacy save field mirrors legacy key');
  assert.equal(save.physique, 0, 'absent legacy attr saves as 0');
  assert.deepEqual({ ...save.resources }, { energy: 4 });
  const restored = new api.Session(world, {}, 9);
  const ok = restored.restore(save, { rootId: 100, seed: 9, consumed: [], history: [], eventsPlayed: 1 });
  assert.equal(ok, true);
  assert.deepEqual({ ...restored.attrs }, { hp: 30, mana: 2, str: 3 });
  assert.deepEqual({ ...restored.resources }, { energy: 4 });
  // restoring an old/partial save falls back to legacy fields + declared initials
  const partial = new api.Session(world, {}, 9);
  assert.equal(partial.restore({
    version: 1, eventId: 100, year: 1, ended: false, str: 7,
    site: 0, profession: 0,
  }, { rootId: 100, seed: 9, consumed: [], history: [], eventsPlayed: 0 }), true);
  assert.deepEqual({ ...partial.attrs }, { hp: 20, mana: 5, str: 7 });
  assert.deepEqual({ ...partial.resources }, { energy: 3 });

  /* 5. Default property derivation + custom mechanics attrs + payload precedence */
  const customOnly = mkWorld(api, {
    1: [{ pid: '1', content: 'root', weight: '100', years: '0' }],
  }, {
    attributes: [{ key: 'hp', label: '生命', initial: 10 }, { key: 'mana', label: '魔力', initial: 2 }],
  });
  assert.deepEqual(Array.from(customOnly.property.slots, (s) => s.key), ['hp', 'mana']);
  assert.deepEqual(Array.from(customOnly.property.slots, (s) => s.metaKey), [null, null]);
  // mix of legacy + custom keys without explicit property -> only declared legacy keys auto-map
  const mixed = mkWorld(api, {
    1: [{ pid: '1', content: 'root', weight: '100', years: '0' }],
  }, {
    attributes: [{ key: 'hp', label: '生命' }, { key: 'str', label: '武力' }, { key: 'wit', label: '智力' }],
  });
  assert.deepEqual(Array.from(mixed.property.slots, (s) => s.key), ['powerAtt', 'wisdomAtt']);
  assert.deepEqual(Array.from(mixed.property.slots, (s) => s.attr), ['str', 'wit']);

  api.registerMechanics('custom_mech_attrs', {
    attrs: [{ key: 'mp', label: '魔法', initial: 2 }],
  });
  const mechWorld = mkWorld(api, {
    1: [{ pid: '1', content: 'root', weight: '100', years: '0' }],
  }, { mechanics: 'custom_mech_attrs' });
  assert.equal(mechWorld.mechanics.id, 'custom_mech_attrs');
  assert.deepEqual(Array.from(mechWorld.attrKeys), ['mp']);
  assert.equal(new api.Session(mechWorld, {}, 1).attrs.mp, 2);
  assert.deepEqual(Array.from(mechWorld.property.slots, (s) => s.key), ['mp']);
  // payload attributes win over mechanics.attrs
  const payloadWins = mkWorld(api, {
    1: [{ pid: '1', content: 'root', weight: '100', years: '0' }],
  }, { mechanics: 'custom_mech_attrs', attributes: [{ key: 'bar', label: '气', initial: 4 }] });
  assert.deepEqual(Array.from(payloadWins.attrKeys), ['bar']);
  assert.equal(new api.Session(payloadWins, {}, 1).attrs.bar, 4);
  api.unregisterMechanics('custom_mech_attrs');

  // mechanics hooks see custom attrs/resources
  api.registerMechanics('res_hook_mech', {
    hooks: {
      canUse(ctx, rec, base) {
        if (rec.content === 'needs-energy' && ctx.session.resources.energy < 5) return false;
        return base();
      },
      applyEvent(ctx, rec, base) {
        const text = base();
        if (rec.content === 'gain-hp') ctx.session.addAttrByKey('hp', 2);
        return text;
      },
    },
  });
  const hookWorld = mkWorld(api, {
    1: [{ pid: '1', content: 'root', weight: '100', years: '0' }, { effects: { hp: 1 } }],
    2: [{ pid: '1', content: 'needs-energy', weight: '100', years: '1' }],
  }, {
    mechanics: 'res_hook_mech',
    attributes: [{ key: 'hp', label: '生命', initial: 5 }],
    resources: [{ key: 'energy', label: '能量', initial: 3 }],
  });
  const hs = new api.Session(hookWorld, {}, 3);
  hs.lifeRoot = hookWorld.get('1');
  hs.pool = hookWorld.poolOf(hs.lifeRoot);
  assert.equal(hs.canUse(hookWorld.get('2')), false);
  hs.resources.energy = 5;
  assert.equal(hs.canUse(hookWorld.get('2')), true);
  api.unregisterMechanics('res_hook_mech');

  /* 6. Validation errors */
  const one = { 1: [{ pid: '1', content: 'root', weight: '100', years: '0' }] };
  assert.throws(() => mkWorld(api, one, { attributes: [] }), /non-empty array/);
  assert.throws(() => mkWorld(api, one, { attributes: [{ key: 'Bad Key', label: 'x' }] }), /invalid key/);
  assert.throws(() => mkWorld(api, one, { attributes: [{ key: 'hp', label: 'a' }, { key: 'hp', label: 'b' }] }), /duplicate key/);
  assert.throws(() => mkWorld(api, one, { attributes: [{ key: 'hp', label: 'a', min: 5, max: 1 }] }), /min must be <= max/);
  assert.throws(() => mkWorld(api, one, { resources: { key: 'g' } }), /resources must be an array/);
  assert.throws(() => mkWorld(api, one, {
    attributes: [{ key: 'hp', label: 'a' }], resources: [{ key: 'hp', label: 'b' }],
  }), /collides/);
  assert.throws(() => mkWorld(api, one, { hud: { attrs: ['missing'] } }), /unknown key/);
  assert.throws(() => mkWorld(api, one, { hud: { cells: ['str'] } }), /unknown field/);
  assert.throws(() => mkWorld(api, one, { hud: { attrs: ['str', 'str'] } }), /duplicate key/);
  assert.throws(() => mkWorld(api, one, { property: { attrs: [{ attr: 'missing' }] } }), /unknown attribute/);
  assert.throws(() => mkWorld(api, one, { property: { attrs: [{ attr: 'str', metaKey: 'nope' }] } }), /invalid metaKey/);
  assert.throws(() => mkWorld(api, one, { property: { points: -1, attrs: [{ attr: 'str' }] } }), /points must be >= 0/);
  assert.throws(() => mkWorld(api, one, { property: { attrs: [{ attr: 'str' }, { attr: 'str' }] } }), /duplicate slot/);
  const badRow = new Array(45).fill('');
  badRow[api.F.pid] = '1';
  badRow[api.F.content] = 'bad json';
  badRow[45] = 'not-json';
  const badRec = new api.Rec('5', badRow);
  assert.equal(Object.keys(badRec.effects).length, 0, 'malformed cell falls back to empty map');

  console.log('ENGINE ATTRIBUTES TEST PASS');
}

try {
  main();
} catch (error) {
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
}
