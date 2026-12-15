/**
 * P5 app play flow: world pick → talents → attrs → play → death, the active
 * run checkpoint and the "continue last life" entry. Classic script IIFE
 * (file:// safe).
 *
 * Restored original flow (GameFlow states 2→3→4→5, ADR-0066 之后 M1 复原):
 *   WorldSelectController.select -> TalentSelection.begin -> Talent page (10选3)
 *   TalentController.submit -> Property page (四维 + START_POINT=20)
 *   PropertyController.enter_life -> PlayerDataStore 初始化 -> Playing page
 *
 * DOM rendering and event binding live here; run serialization stays in
 * app/run-state.js and checkpoint scheduling in app/checkpoint-coordinator.js
 * (both injected by app.js, the assembly entry).
 */
(() => {
  const { ATTRS, World, Session, rollTalents } = window.Isekai;

  const PROPERTY_START_POINT = 20;   // PropertyController.START_POINT (const)
  const PROPERTY_HOLD_MS = 600;      // ButtonLongPress.holdTime ctor = 0.6f
  const PROPERTY_REPEAT_MS = 70;     // PropertyController.REPEAT_INTERVAL = 0.07f
  const TALENT_ROLL_COUNT = 10;      // TalentController.roll_talents: roll(10)
  const TALENT_MAX_CHOICE = 3;       // TalentController.MAX_CHOICE = 3
  const PROPERTY_ATTRS = [
    { key: 'powerAtt', label: '力量' },
    { key: 'wisdomAtt', label: '智慧' },
    { key: 'physiqueAtt', label: '体质' },
    { key: 'familyAtt', label: '家境' },
  ];
  const PROPERTY_SESSION_KEYS = {
    powerAtt: 'str',
    wisdomAtt: 'wit',
    physiqueAtt: 'mag',
    familyAtt: 'fam',
  };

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

    function talentPool() {
      return TALENTS[state.worldKey] || [];
    }

    function rootIdForWorld(key) {
      // PlayingController.begin_life / PropertyController.enter_life 的 root_id 常量：
      //   XIUXIAN = 2000001 (0x1E8481), MAGIC = 1000001 (0x0F4241)
      if (key === 'xiuxian') return 2000001;
      if (key === 'magic') return 1000001;
      const roots = state.world ? Session.playableRoots(state.world) : [];
      return roots.length ? Number(roots[0].root.id) : 0;
    }

    /* ---------------- 世界选择 ---------------- */

    function selectWorld(key) {
      state.worldKey = key;
      const payload = WORLD_DATA[state.worldKey] && WORLD_DATA[state.worldKey].payload();
      if (!payload) return false;
      state.world = new World(payload);
      state.rootId = rootIdForWorld(state.worldKey);
      beginTalentSelection();
      return true;
    }

    /** WorldSelectController.pick_random（VA 0xA9C7F4）：Random.Range(0, 2) → 魔幻 / 修仙 */
    function pickRandomWorld() {
      const key = Math.floor(Math.random() * 2) === 0 ? 'magic' : 'xiuxian';
      return selectWorld(key);
    }

    function bindWorldCards() {
      document.querySelectorAll('.world-card[data-world]').forEach((card) => {
        card.addEventListener('click', () => selectWorld(card.dataset.world));
      });
      const randomBtn = $('#btn-world-random');
      if (randomBtn) randomBtn.addEventListener('click', pickRandomWorld);
    }

    /* ---------------- 天赋选择（TalentRepository/TalentController） ---------------- */

    function beginTalentSelection() {
      state.needsRoll = true;
      state.shownTalents = [];
      state.chosenTalents = [];
      state.allMode = false;
      show('talents');
      rollShownTalents();
    }

    function rollShownTalents() {
      state.shownTalents = rollTalents(talentPool(), TALENT_ROLL_COUNT);
      state.chosenTalents = [];
      state.allMode = false;
      state.needsRoll = false;
      renderTalents();
    }

    function canSubmitTalents() {
      // TalentController.can_submit:
      //   all_mode -> chosen.Count > 0
      //   shown.Count < 10 -> true (pool 不够 10 条时避免死锁)
      //   else -> chosen.Count == 3
      if (state.allMode) return state.chosenTalents.length > 0;
      if (state.shownTalents.length < TALENT_ROLL_COUNT) return true;
      return state.chosenTalents.length === TALENT_MAX_CHOICE;
    }

    function isTalentChosen(t) {
      return state.chosenTalents.some((x) => Number(x.id) === Number(t.id));
    }

    function toggleTalent(t) {
      // TalentController.toggle:
      //   all_mode 时先清空 chosen/all_mode；
      //   chosen 已包含 -> Remove；
      //   否则 chosen.Count <= 2 时 Add（最多 3 个）。
      if (state.allMode) {
        state.chosenTalents = [];
        state.allMode = false;
      }
      const idx = state.chosenTalents.findIndex((x) => Number(x.id) === Number(t.id));
      if (idx >= 0) state.chosenTalents.splice(idx, 1);
      else if (state.chosenTalents.length <= TALENT_MAX_CHOICE - 1) state.chosenTalents.push(t);
      renderTalents();
    }

    function selectAllTalents() {
      // TalentController.select_all: chosen = shown, all_mode = 1, 然后立即 submit。
      if (!state.shownTalents.length) return;
      state.chosenTalents = state.shownTalents.slice();
      state.allMode = true;
      renderTalents();
      submitTalents();
    }

    function submitTalents() {
      if (!canSubmitTalents()) return false;
      state.needsRoll = false;
      enterProperty();
      return true;
    }

    function talentBackToStart() {
      // TalentController.back_to_start -> GameStates.Start (主菜单)
      state.chosenTalents = [];
      state.allMode = false;
      state.needsRoll = true;
      show('home');
    }

    function renderTalents() {
      const box = $('#talent-list');
      if (!box) return;
      box.innerHTML = '';
      for (const t of state.shownTalents) {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'talent-card' + (isTalentChosen(t) ? ' selected' : '');
        card.dataset.talentId = String(t.id);
        card.innerHTML = `<b>${escapeHtml(t.name || '')}</b><p>${escapeHtml(t.content || '')}</p>`;
        card.addEventListener('click', () => toggleTalent(t));
        box.appendChild(card);
      }
      const status = $('#talent-status');
      if (status) {
        const chosen = state.chosenTalents.length;
        status.textContent = state.allMode
          ? `全都要：已选 ${chosen} 个`
          : `已选 ${chosen} / ${TALENT_MAX_CHOICE}（可选 ${state.shownTalents.length} 个天赋；重抽不消耗资源）`;
      }
      const submit = $('#btn-talent-submit');
      if (submit) submit.disabled = !canSubmitTalents();
    }

    /* ---------------- 属性分配（PropertyController） ---------------- */

    function enterProperty() {
      const d = Meta.data || {};
      state.propBase = {
        powerAtt: Number(d.powerAtt) || 0,
        wisdomAtt: Number(d.wisdomAtt) || 0,
        physiqueAtt: Number(d.physiqueAtt) || 0,
        familyAtt: Number(d.familyAtt) || 0,
      };
      state.propAdd = { powerAtt: 0, wisdomAtt: 0, physiqueAtt: 0, familyAtt: 0 };
      state.available = PROPERTY_START_POINT;
      ensurePropertyRows();
      renderProperty();
      show('attrs');
    }

    function ensurePropertyRows() {
      const list = $('#attr-list');
      if (!list || list.dataset.built === '1') return;
      list.dataset.built = '1';
      list.innerHTML = '';
      for (const a of PROPERTY_ATTRS) {
        const row = document.createElement('div');
        row.className = 'attr-row';
        row.dataset.k = a.key;
        row.innerHTML = `
          <span class="name">${a.label}</span>
          <button type="button" data-k="${a.key}" data-d="-1">−</button>
          <span class="val" data-val="${a.key}">0</span>
          <button type="button" data-k="${a.key}" data-d="1">＋</button>`;
        list.appendChild(row);
        row.querySelectorAll('button').forEach((btn) => {
          const key = btn.dataset.k;
          const delta = Number(btn.dataset.d);
          attachLongPress(btn, () => changeProperty(key, delta));
        });
      }
    }

    function attachLongPress(el, action) {
      let holdTimer = null;
      let repeatTimer = null;
      let didLong = false;
      const stop = () => {
        if (holdTimer !== null) { clearTimeout(holdTimer); holdTimer = null; }
        if (repeatTimer !== null) { clearInterval(repeatTimer); repeatTimer = null; }
      };
      el.addEventListener('pointerdown', (ev) => {
        if (ev.button !== undefined && ev.button !== 0) return;
        didLong = false;
        stop();
        holdTimer = setTimeout(() => {
          holdTimer = null;
          didLong = true;
          action();
          repeatTimer = setInterval(action, PROPERTY_REPEAT_MS);
        }, PROPERTY_HOLD_MS);
      });
      el.addEventListener('pointerup', stop);
      el.addEventListener('pointerleave', stop);
      el.addEventListener('pointercancel', stop);
      el.addEventListener('click', () => {
        if (didLong) { didLong = false; return; }
        action();
      });
    }

    function changeProperty(key, delta) {
      if (!(key in state.propAdd)) return;
      if (delta >= 1) {
        if (state.available < 1) return;
        state.available -= 1;
        state.propAdd[key] += 1;
      } else if (delta < 0) {
        if (state.propAdd[key] < 1) return;
        state.propAdd[key] -= 1;
        state.available += 1;
      } else {
        return;
      }
      renderProperty();
    }

    function randomPropertyPoints() {
      // PropertyController.random_points:
      // 依次 Random.Range(0, remaining) 三次，剩余全部给家境；保留已有 add_*。
      let remaining = state.available;
      if (remaining < 1) return;
      const r1 = Math.floor(Math.random() * remaining);
      remaining -= r1;
      const r2 = Math.floor(Math.random() * remaining);
      remaining -= r2;
      const r3 = Math.floor(Math.random() * remaining);
      remaining -= r3;
      state.propAdd.powerAtt += r1;
      state.propAdd.wisdomAtt += r2;
      state.propAdd.physiqueAtt += r3;
      state.propAdd.familyAtt += remaining;
      state.available = 0;
      renderProperty();
    }

    function renderProperty() {
      const base = state.propBase || {};
      const add = state.propAdd || {};
      for (const a of PROPERTY_ATTRS) {
        const val = document.querySelector(`[data-val="${a.key}"]`);
        if (val) val.textContent = String((Number(base[a.key]) || 0) + (Number(add[a.key]) || 0));
        const row = document.querySelector(`#attr-list .attr-row[data-k="${a.key}"]`);
        if (row) {
          const minus = row.querySelector('button[data-d="-1"]');
          const plus = row.querySelector('button[data-d="1"]');
          if (minus) minus.disabled = (Number(add[a.key]) || 0) < 1;
          if (plus) plus.disabled = state.available < 1;
        }
      }
      const points = $('#points');
      if (points) points.textContent = String(state.available);
      const preview = $('#talent-preview');
      if (preview) {
        preview.innerHTML = state.chosenTalents.length
          ? state.chosenTalents.map((t) => `<div class="talent-chip"><b>${escapeHtml(t.name || '')}</b> · ${escapeHtml(t.content || '')}</div>`).join('')
          : '<div class="talent-chip">未选择天赋</div>';
      }
    }

    function backToTalent() {
      // PropertyController.back_to_talent: clear_choice + needs_roll=1 -> Talent 页重抽。
      state.chosenTalents = [];
      state.allMode = false;
      state.needsRoll = true;
      show('talents');
      rollShownTalents();
    }

    function enterLifeFromProperty() {
      const base = state.propBase || {};
      const add = state.propAdd || {};
      const session = new Session(state.world, { talents: talentPool() }, Date.now() & 0x7fffffff);
      session.attrs = {
        str: (Number(base.powerAtt) || 0) + (Number(add.powerAtt) || 0),
        wit: (Number(base.wisdomAtt) || 0) + (Number(add.wisdomAtt) || 0),
        mag: (Number(base.physiqueAtt) || 0) + (Number(add.physiqueAtt) || 0),
        fam: (Number(base.familyAtt) || 0) + (Number(add.familyAtt) || 0),
        phy: 0, lick: 0, agi: 0, charm: 0,
      };
      for (const t of state.chosenTalents) session.addTalentId(Number(t.id));
      // 羁绊天赋 89–93：friendship_store.apply_talents 在开局前并进本局天赋 id 列表
      for (const id of Meta.bondTalentIds()) session.addTalentId(id);
      // PropertyController.enter_life：重置 level/useProgressExp，并在 unExperience<=0 时补 100
      if (Meta.onEnterLife) Meta.onEnterLife();
      state.session = session;
      state.pendingTalents = state.chosenTalents.slice();
      session.start(state.rootId);
      if (window.AppScrollbars) window.AppScrollbars.clear($('#log')); else $('#log').innerHTML = '';
      renderHud();
      // start() can autoplay an entire ismain==2 chain.  Render every newly
      // entered event, not only session.current (the final event in the chain).
      renderCurrent(true, 0);
      show('play');
      if (window.AppScrollbars) window.AppScrollbars.refresh($('#log'));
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
      const existing = document.querySelector('.age-line');
      if (existing) existing.replaceWith(ageLine);
      else hud.before(ageLine);
      hud.innerHTML = ATTRS.map((a) => `<div class="cell">${a.label}<b>${session.attrs[a.key]}</b></div>`).join('');
    }

    function addLog(content, year, cls) {
      const div = document.createElement('div');
      div.className = 'entry fresh' + (cls ? ' ' + cls : '');
      const age = year !== undefined ? `<span class="age">${year}岁：</span>` : '';
      div.innerHTML = age + escapeHtml(content);
      const log = $('#log');
      if (window.AppScrollbars) window.AppScrollbars.append(log, div);
      else log.appendChild(div);
      if (window.AppScrollbars) window.AppScrollbars.scrollToBottom(log);
      else log.scrollTop = log.scrollHeight;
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
          if (checkpoint && checkpoint.critical) {
            checkpoint.critical('resume-failed', () => Store.clearRun()).catch(() => {});
          } else {
            Store.clearRun();
          }
        }
        paintResume();
        return false;
      }
      if (window.AppScrollbars) window.AppScrollbars.clear($('#log')); else $('#log').innerHTML = '';
      renderHistory(0);
      renderHud();
      renderCurrent(false, state.session.history.length);
      show('play');
      return true;
    }

    function endLife() {
      const s = state.session;
      // 反汇编确认：PlayingController.finish_life/show_end 不发经验，
      // localAwardNumber 只有调试入口 debug_trigger_rain 会写入 20–29；
      // 因此一世结束不自动创建经验雨，lifeRecord 的 expGain 保持 0。
      state.runSave = null;
      const finish = async () => {
        if (!Store) return;
        if (Store.clearRun) {
          try { await Store.clearRun(); } catch (e) { /* 清 run 失败也要继续记人生流水 */ }
        }
        Store.recordLife(AppRunState.lifeRecord(s, state.worldKey, state.rootId, 0));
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
        <p>经历事件 <b>${s.eventsPlayed}</b> 条 · 种子 ${s.seed}</p>`;
      show('death');
    }

    /* ---------------- 绑定 ---------------- */

    function init() {
      bindWorldCards();

      $('#btn-roll').addEventListener('click', randomPropertyPoints);
      $('#btn-attrs-ok').addEventListener('click', enterLifeFromProperty);
      const attrsBack = $('#btn-attrs-back');
      if (attrsBack) attrsBack.addEventListener('click', backToTalent);

      const reroll = $('#btn-talent-reroll');
      if (reroll) reroll.addEventListener('click', rollShownTalents);
      const allBtn = $('#btn-talent-all');
      if (allBtn) allBtn.addEventListener('click', selectAllTalents);
      const submit = $('#btn-talent-submit');
      if (submit) submit.addEventListener('click', submitTalents);
      const talentBack = $('#btn-talent-back');
      if (talentBack) talentBack.addEventListener('click', talentBackToStart);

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
        state.shownTalents = [];
        state.chosenTalents = [];
        state.needsRoll = true;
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
