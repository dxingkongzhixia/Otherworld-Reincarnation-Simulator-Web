/**
 * 无浏览器跑引擎：批量模拟若干世，检查崩溃 / 事件覆盖 / 数值分布。
 * 用法： node tools/simulate.mjs [局数]
 */
import fs from 'node:fs';

globalThis.window = {};

const root = new URL('../web/', import.meta.url);
// ADR-0062/0111: simulate loads the generated content registry (worlds.js) +
// the same core modules the page loads.
for (const f of ['data/magic.js', 'data/xiuxian.js', 'data/talents.js', 'data/worlds.js', 'core/content/registry.js', 'core/engine/engine-core.js']) {
  (0, eval)(fs.readFileSync(new URL(f, root), 'utf8'));
}
const Content = globalThis.window.IsekaiContent;
const { World, Session, ATTRS, ATTR_KEYS } = globalThis.window.IsekaiCore;

const N = Number(process.argv[2] || 100);
const SEEDS = Array.from({ length: N }, (_, i) => 1000 + i * 7919);
const ROOTS = { magic: 1000001, xiuxian: 2000001 };

// ADR-0114 E3：机制脚本与页面用同一白名单（web/mechanics/<name>.js）与注册校验。
const MECHANICS_SCRIPT_RE = /^mechanics\/[a-z0-9][a-z0-9_-]{0,63}\.js$/;
const loadedMechanicsScripts = new Set();
const IsekaiApi = globalThis.window.IsekaiCore;

function verifyMechanics(id, minVersion) {
  const mech = IsekaiApi.getMechanics(id);
  if (!mech) return null;
  const need = Number(minVersion) || 0;
  if (need > 0 && (Number(mech.version) || 0) < need) {
    throw new Error('mechanics "' + id + '" version below minVersion ' + need);
  }
  return mech;
}

function ensureMechanicsForPayload(payload) {
  const spec = payload && payload.mechanics;
  if (!spec || typeof spec !== 'object' || !spec.script) return;
  const script = String(spec.script);
  const id = String(spec.id || '');
  if (!MECHANICS_SCRIPT_RE.test(script)) throw new Error('invalid mechanics script path: ' + script);
  if (!id) throw new Error('mechanics.script requires mechanics.id');
  if (verifyMechanics(id, spec.minVersion)) return;
  if (!loadedMechanicsScripts.has(script)) {
    const code = fs.readFileSync(new URL(script, root), 'utf8');
    (0, eval)(code);
    loadedMechanicsScripts.add(script);
  }
  if (!verifyMechanics(id, spec.minVersion)) {
    throw new Error('mechanics script ' + script + ' did not register "' + id + '"');
  }
}

function runWorld(key, payload, talents, defaultRoot) {
  ensureMechanicsForPayload(payload);
  const world = new World(payload);
  const st = { lives: 0, events: 0, yearSum: 0, maxYear: 0, err: 0, ids: new Set(), talents: 0, reasons: {} };
  for (let i = 0; i < N; i++) {
    try {
      const s = new Session(world, { talents }, SEEDS[i]);
      const pool = talents.filter((t) => t.weight > 0);
      if (pool.length) {
        const t = pool[i % pool.length];
        // 与原版一样只登记天赋 id，不把 TalentData 八维数值加到开局属性。
        s.addTalentId(Number(t.id));
      }
      s.start(Number(process.env.ROOT_ID || defaultRoot || ROOTS[key]));
      let guard = 0;
      while (!s.finished && guard++ < 5000) {
        if (s.current && s.current.hasChoice) s.choose(guard % 2 === 0);
        else if (!s.proceed()) break;
      }
      if (guard >= 5000) throw new Error('死循环');
      st.lives++;
      st.events += s.eventsPlayed;
      st.yearSum += s.year;
      st.maxYear = Math.max(st.maxYear, s.year);
      st.reasons[s.reason] = (st.reasons[s.reason] || 0) + 1;
      st.talents += s.talents.length;
      for (const h of s.history) st.ids.add(h.id);
    } catch (e) {
      st.err++;
      if (st.err <= 3) console.log('  ERR', key, e.stack.split('\n')[0]);
    }
  }
  console.log(`[${key}] 事件库=${world.events.size} 根=${world.roots.length}`);
  console.log(`  局数=${st.lives} 平均事件=${(st.events / st.lives).toFixed(1)} 平均寿命=${(st.yearSum / st.lives).toFixed(1)} 最长=${st.maxYear}`);
  console.log(`  平均天赋=${(st.talents / st.lives).toFixed(1)} 覆盖事件=${st.ids.size}/${world.events.size} 异常=${st.err}`);
  console.log('  结束原因:', st.reasons);
}

const legacyFirst = ['magic', 'xiuxian'];
const contentWorlds = Content && Content.list ? Content.list() : [];
const runnable = contentWorlds.filter((w) => w.playable !== false && Content.payload(w.id));
runnable.sort((a, b) => {
  const ia = legacyFirst.indexOf(a.id);
  const ib = legacyFirst.indexOf(b.id);
  if (ia >= 0 || ib >= 0) return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  return (a.order || 0) - (b.order || 0);
});
const talentsAll = window.__TALENTS__ || {};
for (const w of runnable) {
  runWorld(w.id, Content.payload(w.id), talentsAll[w.id] || [], Content.defaultRootId(w.id));
}
if (!runnable.length) {
  runWorld('magic', window.__WORLD_MAGIC__, window.__TALENTS__.magic || [], ROOTS.magic);
  runWorld('xiuxian', window.__WORLD_XIUXIAN__, window.__TALENTS__.xiuxian || [], ROOTS.xiuxian);
}
console.log('OK');
