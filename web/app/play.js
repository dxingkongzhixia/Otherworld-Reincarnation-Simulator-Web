/**
 * P5 app play flow: world pick → attrs → talents → play → death, the active
 * run checkpoint and the "continue last life" entry. Classic script IIFE
 * (file:// safe).
 *
 * DOM rendering and event binding live here; run serialization stays in
 * app/run-state.js and checkpoint scheduling in app/checkpoint-coordinator.js
 * (both injected by app.js, the assembly entry).
 */
(() => {
  const { ATTRS, World, Session, mulberry32 } = window.Isekai;

  function create(options) {
    const opts = options || {};
    const state = opts.state || {};
    const ui = opts.ui;
    const WORLD_DATA = opts.WORLD_DATA || {};
    const TALENTS = opts.TALENTS || {};
    const Meta = opts.Meta;
    const Store = opts.Store;
    const AppRunState = opts.AppRunState;
    const checkpoint = opts.checkpoint || null;
    const $ = ui.$;
    const escapeHtml = ui.escapeHtml;
    const show = ui.show;

    /* ---------------- 世界选择 ---------------- */

    function bindWorldCards() {
      document.querySelectorAll('.world-card[data-world]').forEach((card) => {
        card.addEventListener('click', () => {
          state.worldKey = card.dataset.world;
          const payload = WORLD_DATA[state.worldKey].payload();
          if (!payload) return;
          state.world = new World(payload);
          // 原版由 load_from_file(path, root_id) 指定人生根；取池子里有年份推进的那一个
          const roots = Session.playableRoots(state.world);
          state.rootId = roots.length ? Number(roots[0].root.id) : 0;
          startAttrs();
        });
      });
    }

    /* ---------------- 属性分配 ---------------- */

    function rollTalents() {
      const pool = (TALENTS[state.worldKey] || []).filter((t) => t.weight > 0);
      const rnd = mulberry32(Date.now() & 0xffffffff);
      const copy = pool.slice();
      const picked = [];
      for (let i = 0; i < 3 && copy.length; i++) {
        const total = copy.reduce((s, t) => s + t.weight, 0);
        let n = rnd() * total;
        let idx = copy.length - 1;
        for (let j = 0; j < copy.length; j++) {
          n -= copy[j].weight;
          if (n <= 0) { idx = j; break; }
        }
        picked.push(copy.splice(idx, 1)[0]);
      }
      return picked;
    }

    /** 开局四个基础属性来自存档（powerAtt/wisdomAtt/physiqueAtt/familyAtt） */
    function saveBaseAttrs() {
      const d = Meta.data;
      return { str: d.powerAtt, wit: d.wisdomAtt, mag: d.physiqueAtt, fam: d.familyAtt, phy: 0, lick: 0, agi: 0, charm: 0 };
    }

    function startAttrs() {
      state.session = new Session(state.world, { talents: TALENTS[state.worldKey] || [] }, Date.now() & 0x7fffffff);
      Object.assign(state.session.attrs, saveBaseAttrs());
      state.points = 0;
      state.baseline = { ...state.session.attrs };
      state.pendingTalents = rollTalents();
      renderAttrs();
      show('attrs');
    }

    function renderAttrs() {
      const session = state.session;
      const list = $('#attr-list');
      list.innerHTML = '';
      for (const a of ATTRS) {
        const row = document.createElement('div');
        row.className = 'attr-row';
        row.innerHTML = `
          <span class="name">${a.label}</span>
          <button data-k="${a.key}" data-d="-1">−</button>
          <span class="val">${session.attrs[a.key]}</span>
          <button data-k="${a.key}" data-d="1">＋</button>`;
        list.appendChild(row);
      }
      list.querySelectorAll('button').forEach((b) => {
        b.addEventListener('click', () => {
          const k = b.dataset.k;
          const d = Number(b.dataset.d);
          if (d > 0 && state.points <= 0) return;
          if (d < 0 && session.attrs[k] <= state.baseline[k]) return;
          session.attrs[k] += d;
          state.points -= d;
          renderAttrs();
        });
      });
      $('#points').textContent = state.points;
      $('#talent-preview').innerHTML = state.pendingTalents
        .map((t) => `<div class="talent-chip"><b>${t.name}</b> · ${escapeHtml(t.content)}</div>`)
        .join('');
    }

    /* ---------------- 天赋选择 ---------------- */

    function renderTalents() {
      const box = $('#talent-list');
      box.innerHTML = '';
      if (!state.pendingTalents.length) { beginLife(null); return; }
      for (const t of state.pendingTalents) {
        const card = document.createElement('button');
        card.className = 'talent-card';
        card.innerHTML = `<b>${t.name}</b><p>${escapeHtml(t.content)}</p>`;
        card.addEventListener('click', () => beginLife(t));
        box.appendChild(card);
      }
    }

    function beginLife(talent) {
      const session = state.session;
      if (talent) {
        session.addTalentId(talent.id);
      }
      // 羁绊天赋 89–93：friendship_store.apply_talents 在开局前并进本局天赋 id 列表
      for (const id of Meta.bondTalentIds()) session.addTalentId(id);
      session.start(state.rootId);
      $('#log').innerHTML = '';
      renderHud();
      // start() can autoplay an entire ismain==2 chain.  Render every newly
      // entered event, not only session.current (the final event in the chain).
      renderCurrent(true, 0);
      show('play');
    }

    /* ---------------- 游玩 ---------------- */

    function renderHud() {
      const session = state.session;
      const ageLine = document.createElement('div');
      ageLine.className = 'age-line';
      ageLine.innerHTML = `<span>年龄 <b>${session.year}</b> 岁</span><span class="spacer"></span>` +
        `<span>${state.world.name} · 第 ${session.eventsPlayed} 条事件</span>`;
      // 年龄条放在属性格上方
      const hud = $('#hud');
      hud.previousElementSibling?.classList.contains('age-line') ? null : hud.before(ageLine);
      const existing = document.querySelector('.age-line');
      if (existing) existing.replaceWith(ageLine);
      hud.innerHTML = ATTRS.map((a) => `<div class="cell">${a.label}<b>${session.attrs[a.key]}</b></div>`).join('');
    }

    function addLog(content, year, cls) {
      const div = document.createElement('div');
      div.className = 'entry fresh' + (cls ? ' ' + cls : '');
      const age = year !== undefined ? `<span class="age">${year}岁：</span>` : '';
      div.innerHTML = age + escapeHtml(content);
      const log = $('#log');
      log.appendChild(div);
      log.scrollTop = log.scrollHeight;
    }

    function renderHistory(from) {
      const session = state.session;
      const entries = session.history.slice(Math.max(0, from));
      entries.forEach((h, i) => {
        addLog(h.content, h.year, i === 0 && !from ? 'first' : '');
        if (h.delta) addLog(h.delta, undefined, 'delta');
      });
    }

    function renderCurrent(initial, historyFrom) {
      const session = state.session;
      const cur = session.current;
      renderHud();
      if (!cur) { endLife(); return; }
      // `historyFrom` is supplied by each transition.  This includes all
      // intermediate autoplay events and their individual attribute deltas.
      // Keep the fallback for callers restoring old saves without history.
      if (historyFrom === undefined) {
        const h = session.history[session.history.length - 1];
        if (h) {
          addLog(h.content, h.year, initial ? 'first' : '');
          if (h.delta || session.lastDeltaText) addLog(h.delta || session.lastDeltaText, undefined, 'delta');
        }
      } else {
        renderHistory(historyFrom);
      }

      const choices = $('#choices');
      choices.innerHTML = '';
      if (session.finished) {
        $('#btn-proceed').disabled = true;
        setTimeout(endLife, 500);
        return;
      }
      if (cur.hasChoice) {
        $('#btn-proceed').disabled = true;
        const mk = (raw, yes) => {
          const b = document.createElement('button');
          b.className = 'btn';
          b.textContent = cur.optionText(raw) || (yes ? '是' : '否');
          b.addEventListener('click', () => {
            choices.innerHTML = '';
            const historyFrom = session.history.length;
            session.choose(yes);
            renderCurrent(false, historyFrom);
          });
          return b;
        };
        if (cur.yes) choices.appendChild(mk(cur.yes, true));
        if (cur.no) choices.appendChild(mk(cur.no, false));
      } else {
        $('#btn-proceed').disabled = false;
      }
      persistRun();
    }

    /* ---------------- 进行中的一世（原版 isekai_save.json） ---------------- */

    /**
     * 落一次「进行中的一世」。
     * save 部分是原版 save_data 的 14 个字段（save_system.save 逐字段照抄）；
     * extras 是网页续玩额外要的上下文：原版 restore 之后消耗集合和天赋 id 都会丢，
     * 不带上这些，续玩会把出过的事件再出一遍。
     *
     * 调度权归 CheckpointCoordinator（唯一实现）：markRun 合并普通 checkpoint，
     * pagehide/visibilitychange 会 flush 未落盘的那份；没有 coordinator 时退回
     * Store.saveRun（旧路径，兼容不加载 coordinator 的宿主）。
     */
    function persistRun() {
      const session = state.session;
      if (!session || session.finished || !Store) return;
      if (!checkpoint && !Store.saveRun) return;
      state.runSave = AppRunState.buildRun(session, state.worldKey, state.rootId);
      if (checkpoint) {
        checkpoint.markRun(state.runSave, 'app-run');
      } else {
        Store.saveRun(state.runSave);
      }
    }

    /** 主菜单的「继续上一世」按钮：有存档才显示 */
    function paintResume() {
      const btn = $('#btn-resume');
      if (!btn) return;
      const run = state.runSave;
      if (!run || !run.save || !WORLD_DATA[run.world]) { btn.hidden = true; return; }
      const label = WORLD_DATA[run.world].label;
      const year = run.save.year || 0;
      const played = (run.extras && run.extras.eventsPlayed) || 0;
      btn.hidden = false;
      btn.innerHTML = '继续上一世<small>' + escapeHtml(label) + ' · ' + year + ' 岁 · 第 ' + played + ' 条事件</small>';
    }

    /** game_session.restore：重开一份 Session，按存档回到当时那条事件 */
    function resumeRun() {
      const run = state.runSave;
      if (!run || !run.save || !WORLD_DATA[run.world]) return false;
      const payload = WORLD_DATA[run.world].payload();
      if (!payload) return false;
      state.worldKey = run.world;
      state.world = new World(payload);
      state.rootId = Number(run.rootId || 0);
      state.session = new Session(state.world, { talents: TALENTS[state.worldKey] || [] }, Number(run.seed || 0));
      const ok = AppRunState.restoreSession(state.session, run);
      if (!ok) {
        state.session = null;
        state.runSave = null;
        if (Store && Store.clearRun) {
          // critical: 先 flush 尚未落盘的 run，再清掉它；否则定时器会在清掉后把它写回来
          if (checkpoint && checkpoint.critical) {
            checkpoint.critical('resume-failed', () => Store.clearRun()).catch(() => {});
          } else {
            Store.clearRun();
          }
        }
        paintResume();
        return false;
      }
      $('#log').innerHTML = '';
      // History already contains every event, including autoplay events.  Draw
      // all saved entries; renderCurrent has no new transition to append.
      renderHistory(0);
      renderHud();
      renderCurrent(false, state.session.history.length);
      show('play');
      return true;
    }

    function endLife() {
      const s = state.session;
      if (!s.__awarded) { s.__awarded = true; window.__lastExpGain = Meta.awardLifeExp(s.eventsPlayed); }
      // 这一世结束：进行中的存档作废（原版 save_system.delete 同义）。
      // critical：先 flush 还没落盘的 run checkpoint，再 clearRun / recordLife；
      // 否则 debounce 定时器可能在 clearRun 之后把已完成的一世写回去。
      state.runSave = null;
      const finish = async () => {
        if (!Store) return;
        if (Store.clearRun) {
          try { await Store.clearRun(); } catch (e) { /* 清 run 失败也要继续记人生流水 */ }
        }
        Store.recordLife(AppRunState.lifeRecord(s, state.worldKey, state.rootId, window.__lastExpGain || 0));
      };
      if (checkpoint && checkpoint.critical) {
        checkpoint.critical('end-life', finish).catch((error) => {
          if (typeof console !== 'undefined' && console.warn) {
            console.warn('[app] end-of-life checkpoint failed:', error && (error.code || error.message));
          }
        });
      } else {
        finish();
      }
      paintResume();
      const talents = s.talents.map((t) => t.name).join('、') || '无';
      const attrText = ATTRS.map((a) => `${a.label} ${s.attrs[a.key]}`).join('　');
      $('#death-summary').innerHTML = `
        <p>${escapeHtml(s.history.length ? s.history[s.history.length - 1].content : '')}</p>
        <p>享年 <b>${s.year}</b> 岁（${escapeHtml(s.reason || '终')}）</p>
        <p>${attrText}</p>
        <p>天赋：<b>${escapeHtml(talents)}</b></p>
        <p>经历事件 <b>${s.eventsPlayed}</b> 条 · 种子 ${s.seed}</p>
         <p>经验雨奖励 <b>+${window.__lastExpGain || 0}</b>（回主菜单 → 灵魂强化收集）</p>`;
      show('death');
    }

    /* ---------------- 绑定 ---------------- */

    function init() {
      bindWorldCards();

      $('#btn-roll').addEventListener('click', () => {
        let left = state.points;
        const keys = ATTRS.map((a) => a.key);
        while (left-- > 0) state.session.attrs[keys[Math.floor(Math.random() * keys.length)]] += 1;
        state.points = 0;
        renderAttrs();
      });

      $('#btn-attrs-ok').addEventListener('click', () => {
        renderTalents();
        show('talents');
      });

      $('#btn-proceed').addEventListener('click', () => {
        const session = state.session;
        if (session.finished) return;
        const historyFrom = session.history.length;
        session.proceed();
        renderCurrent(false, historyFrom);
      });

      $('#btn-giveup').addEventListener('click', () => {
        if (state.session) state.session.finish('主动重开');
        endLife();
      });

      $('#btn-again').addEventListener('click', () => {
        state.session = null;
        show('home');
      });

      $('#btn-resume').addEventListener('click', () => { resumeRun(); });
    }

    return {
      init,
      persistRun,
      resumeRun,
      paintResume,
    };
  }

  window.AppPlay = { create };
})();
