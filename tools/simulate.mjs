/**
 * 无浏览器跑引擎：批量模拟若干世，检查崩溃 / 事件覆盖 / 数值分布。
 * 用法： node tools/simulate.mjs [局数]
 */
import fs from 'node:fs';

globalThis.window = {};

const root = new URL('../web/', import.meta.url);
// ADR-0062: the web/engine.js compatibility copy is gone; simulate loads the
// same core module the page loads (core/engine/engine-core.js → window.IsekaiCore).
for (const f of ['data/magic.js', 'data/xiuxian.js', 'data/talents.js', 'core/engine/engine-core.js']) {
  (0, eval)(fs.readFileSync(new URL(f, root), 'utf8'));
}
const { World, Session, ATTRS, ATTR_KEYS } = globalThis.window.IsekaiCore;

const N = Number(process.argv[2] || 100);
const SEEDS = Array.from({ length: N }, (_, i) => 1000 + i * 7919);
const ROOTS = { magic: 1000001, xiuxian: 2000001 };

function runWorld(key, payload, talents) {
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
      s.start(Number(process.env.ROOT_ID || ROOTS[key]));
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

runWorld('magic', window.__WORLD_MAGIC__, window.__TALENTS__.magic || []);
runWorld('xiuxian', window.__WORLD_XIUXIAN__, window.__TALENTS__.xiuxian || []);
console.log('OK');
