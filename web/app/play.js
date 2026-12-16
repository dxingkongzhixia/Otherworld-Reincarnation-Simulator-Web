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
  // Preact 10.29.8 + htm 3.1.1（本地 vendor 经典脚本，ADR-0090/0091/0092）。
  // 天赋页/属性页分别由 app/ui/talent-screen.js、attrs-screen.js 组件渲染；缺失时保留手写 DOM 回退。
  const TalentScreenFactory = (window.IsekaiUI && window.IsekaiUI.createTalentScreen) || null;
  const AttrsScreenFactory = (window.IsekaiUI && window.IsekaiUI.createAttrsScreen) || null;

  const PROPERTY_START_POINT = 20;   // PropertyController.START_POINT (const)
  const PROPERTY_HOLD_MS = 600;      // ButtonLongPress.holdTime ctor = 0.6f
  const PROPERTY_REPEAT_MS = 70;     // PropertyController.REPEAT_INTERVAL = 0.07f
  const TALENT_ROLL_COUNT = 10;      // TalentController.roll_talents: roll(10)
  const TALENT_MAX_CHOICE = 3;       // TalentController.MAX_CHOICE = 3
  // PlayingController.advance / choose_in_row: next_advance_time = unscaledTime + 0.4f
  // (float const at libil2cpp 0x3770a0 = 0.4). ?fast=1 is a browser-test hook only.
  const PLAY_ADVANCE_DELAY_MS = 400;
  const PLAY_FAST = /[?&]fast=1(?:&|$)/.test((window.location && window.location.search) || '');
  // PlayingController.trim_rows_soon: active rows >= 40, scroll near bottom, remove up to 20.
  const ROW_TRIM_THRESHOLD = 40;
  const ROW_TRIM_COUNT = 20;
  // WorldCutTo.<run>d__9.MoveNext（0xA9BB88）：hold=0.12s，total=world==0?1.0:1.15s；
  // 平滑步进 smoothstep(3t^2-2t^3)，CanvasGroup alpha=1-t 线性淡出，magic 旋转 Disk -360°，
  // xiuxian 左右云层向外滑出。?fast=1 仅测试钩子，跳过过渡层避免拖慢浏览器测试。
  const WORLD_CUT_HOLD_MS = 120;
  const WORLD_CUT_TOTAL_MS = { magic: 1000, xiuxian: 1150 };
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
    let choicesEl = null;
    let talentView = null;
    let attrsView = null;

    function nowMs() {
      return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    }

    function armAdvanceDelay() {
      state.nextAdvanceAt = nowMs() + (PLAY_FAST ? 0 : PLAY_ADVANCE_DELAY_MS);
    }

    function advanceAllowed() {
      if (PLAY_FAST) return true;
      return nowMs() >= (Number(state.nextAdvanceAt) || 0);
    }

    function logScroller() {
      const log = $('#log');
      if (!log) return null;
      const bar = log.__simpleBar;
      if (bar && typeof bar.getScrollElement === 'function') return bar.getScrollElement();
      return log;
    }

    function logNearBottom() {
      const scroller = logScroller();
      if (!scroller) return true;
      const gap = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
      return gap <= Math.max(64, scroller.clientHeight * 0.1);
    }

    function scrollLogToBottom() {
      const log = $('#log');
      if (!log) return;
      if (window.AppScrollbars) window.AppScrollbars.scrollToBottom(log);
      else log.scrollTop = log.scrollHeight;
      if (window.AppScrollbars) window.AppScrollbars.refresh(log);
    }

    function appendToLog(node) {
      const log = $('#log');
      if (!log) return;
      if (window.AppScrollbars) window.AppScrollbars.append(log, node);
      else log.appendChild(node);
    }

    function clearLog() {
      detachChoices();
      const log = $('#log');
      if (!log) return;
      if (window.AppScrollbars) window.AppScrollbars.clear(log);
      else log.innerHTML = '';
      state.lastRow = null;
    }

    function choicesBox() {
      if (!choicesEl) {
        choicesEl = document.getElementById('choices') || document.createElement('div');
        choicesEl.id = 'choices';
        choicesEl.className = 'choices';
      }
      return choicesEl;
    }

    function detachChoices() {
      const el = choicesBox();
      if (el.parentNode) el.parentNode.removeChild(el);
      el.innerHTML = '';
      return el;
    }

    function eventRows() {
      return Array.from(document.querySelectorAll('#log .event-row'));
    }

    function markCurrentRow() {
      const session = state.session;
      const cur = session && session.current;
      const rows = eventRows();
      rows.forEach((row) => row.classList.remove('is-current'));
      let row = null;
      if (cur) {
        for (let i = rows.length - 1; i >= 0; i--) {
          if (rows[i].dataset.eventId === String(cur.id)) { row = rows[i]; break; }
        }
      }
      if (!row) row = rows[rows.length - 1] || null;
      if (row) row.classList.add('is-current');
      state.lastRow = row;
      return row;
    }

    function trimRowsSoon() {
      const rows = eventRows();
      if (rows.length < ROW_TRIM_THRESHOLD) return;
      if (!logNearBottom()) return;
      const cur = state.session && state.session.current;
      const currentId = cur ? String(cur.id) : null;
      for (let i = 0; i < ROW_TRIM_COUNT && rows.length > 1; i++) {
        const row = rows[0];
        if (currentId !== null && row.dataset.eventId === currentId) break;
        row.remove();
        rows.shift();
      }
    }

    function authorPanelText(rec) {
      // PlayingController.create_author_panel: "作者：" + (author or "佚名")
      // + "    赞 " + like + "    踩 " + dislike
      return '作者：' + (rec.author || '佚名') +
        '    赞 ' + rec.like + '    踩 ' + rec.dislike;
    }

    function appendEventRow(h) {
      const card = document.createElement('article');
      card.className = 'entry event-row fresh';
      card.dataset.eventId = String(h.id);

      const age = document.createElement('div');
      age.className = 'row-age';
      age.innerHTML = h.year !== undefined && h.year !== null
        ? `<span class="age">${escapeHtml(String(h.year))}岁：</span>` : '';

      const body = document.createElement('div');
      body.className = 'row-body';

      const content = document.createElement('div');
      content.className = 'row-content';
      content.textContent = h.content == null ? '' : String(h.content);
      body.appendChild(content);

      const rec = state.world && state.world.get ? state.world.get(String(h.id)) : null;
      if (rec && rec.author) {
        const bar = document.createElement('div');
        bar.className = 'row-author-bar';
        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'author-toggle';
        toggle.setAttribute('aria-expanded', 'false');
        toggle.textContent = '作者';
        const panel = document.createElement('div');
        panel.className = 'row-author-panel';
        panel.hidden = true;
        panel.textContent = authorPanelText(rec);
        toggle.addEventListener('click', (ev) => {
          ev.stopPropagation();
          panel.hidden = !panel.hidden;
          toggle.setAttribute('aria-expanded', String(!panel.hidden));
        });
        bar.appendChild(toggle);
        bar.appendChild(panel);
        body.appendChild(bar);
      }

      if (h.delta || (state.session && state.session.current &&
          String(state.session.current.id) === String(h.id) && state.session.lastDeltaText)) {
        const delta = document.createElement('div');
        delta.className = 'entry delta';
        delta.textContent = h.delta || state.session.lastDeltaText;
        body.appendChild(delta);
      }

      const slot = document.createElement('div');
      slot.className = 'row-choice-slot';
      body.appendChild(slot);

      const chosen = document.createElement('div');
      chosen.className = 'row-chosen';
      chosen.hidden = true;
      body.appendChild(chosen);

      const triangle = document.createElement('div');
      triangle.className = 'row-triangle';
      triangle.setAttribute('aria-hidden', 'true');
      body.appendChild(triangle);

      card.appendChild(age);
      card.appendChild(body);
      appendToLog(card);
      state.lastRow = card;
      scrollLogToBottom();
      return card;
    }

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

    function talentStatusText() {
      const chosen = state.chosenTalents.length;
      const shown = (state.shownTalents || []).length;
      return state.allMode
        ? `全都要：已选 ${chosen} 个`
        : `已选 ${chosen} / ${TALENT_MAX_CHOICE}（可选 ${shown} 个天赋；重抽不消耗资源）`;
    }

    function renderTalents() {
      const shown = state.shownTalents || [];
      const statusText = talentStatusText();
      const canSubmit = canSubmitTalents();
      if (talentView) {
        // Preact 组件渲染整屏（app/ui/talent-screen.js）：保持 DOM 契约不变。
        const offsets = {};
        const shownTalents = shown.map((t) => {
          offsets[String(t.id)] = String(Math.random());
          return { id: t.id, name: t.name || '', content: t.content || '' };
        });
        talentView.update({
          shownTalents,
          chosenIds: state.chosenTalents.map((t) => Number(t.id)),
          statusText,
          canSubmit,
          offsets,
        });
        return;
      }
      // 非 Preact 环境回退：手写 DOM（VM/裁剪环境仍可运行）。
      const box = $('#talent-list');
      if (!box) return;
      box.innerHTML = '';
      for (const t of shown) {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'talent-card' + (isTalentChosen(t) ? ' selected' : '');
        card.dataset.talentId = String(t.id);
        // TalentShine.Start：每张卡 offset = Random.value，驱动 2.6s 周期扫光。
        card.style.setProperty('--shine-offset', String(Math.random()));
        card.innerHTML = `<b>${escapeHtml(t.name || '')}</b><p>${escapeHtml(t.content || '')}</p>`;
        card.addEventListener('click', () => toggleTalent(t));
        box.appendChild(card);
      }
      const status = $('#talent-status');
      if (status) status.textContent = statusText;
      const submit = $('#btn-talent-submit');
      if (submit) submit.disabled = !canSubmit;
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

    function propertyRows(base, add) {
      const b = base || {};
      const a = add || {};
      return PROPERTY_ATTRS.map((attr) => ({
        key: attr.key,
        label: attr.label,
        value: (Number(b[attr.key]) || 0) + (Number(a[attr.key]) || 0),
        minusDisabled: (Number(a[attr.key]) || 0) < 1,
        plusDisabled: (Number(state.available) || 0) < 1,
      }));
    }

    function ensurePropertyRows() {
      if (attrsView) return; // Preact 组件负责渲染属性行
      const list = $('#attr-list');
      if (!list || list.dataset.built === '1') return;
      list.dataset.built = '1';
      list.innerHTML = '';
      for (const a of PROPERTY_ATTRS) {
        const row = document.createElement('div');
        row.className = 'attr-row attr-' + a.key;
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
      if (attrsView) {
        // Preact 组件渲染整屏（app/ui/attrs-screen.js）：保持 DOM 契约不变。
        attrsView.update({
          points: state.available,
          rows: propertyRows(base, add),
          chosenTalents: (state.chosenTalents || []).map((t) => ({
            id: t.id, name: t.name || '', content: t.content || '',
          })),
        });
        return;
      }
      // 非 Preact 环境回退：手写 DOM 更新（VM/裁剪环境仍可运行）。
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

    /**
     * WorldCutTo.play(world, callback)（VA 0xA8C258）的网页等价物：
     * 原版在进入 Playing 前立即调用 callback（切到游玩页），同时创建全屏黑底过渡层，
     * hold 0.12s 后按 world 播放 1.0s 旋转 Disk（魔幻）/1.15s 左右云层滑出（修仙）并线性淡出。
     * 原版过渡期间 blocksRaycasts=true；网页用 pointer-events:none 避免阻塞自动化与快速点击。
     */
    function playWorldCutTo(worldKey) {
      if (PLAY_FAST || typeof document === 'undefined' || !document.body) return;
      const old = document.getElementById('world-cut-to');
      if (old && old.parentNode) old.parentNode.removeChild(old);
      const isXiuxian = worldKey === 'xiuxian';
      const totalMs = isXiuxian ? WORLD_CUT_TOTAL_MS.xiuxian : WORLD_CUT_TOTAL_MS.magic;
      const el = document.createElement('div');
      el.id = 'world-cut-to';
      el.className = 'world-cut-to ' + (isXiuxian ? 'is-xiuxian' : 'is-magic');
      el.setAttribute('aria-hidden', 'true');
      el.style.setProperty('--wct-total', totalMs + 'ms');
      el.innerHTML = isXiuxian
        ? '<div class="wct-black"></div><div class="wct-cloud wct-left"></div><div class="wct-cloud wct-right"></div>'
        : '<div class="wct-black"></div><div class="wct-disk"></div>';
      document.body.appendChild(el);
      window.setTimeout(() => {
        if (el.parentNode) el.classList.add('wct-run');
      }, WORLD_CUT_HOLD_MS);
      window.setTimeout(() => {
        if (el.parentNode) el.parentNode.removeChild(el);
      }, WORLD_CUT_HOLD_MS + totalMs + 80);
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
      state.ending = false;
      state.nextAdvanceAt = 0;
      removeDeathAnim();
      session.start(state.rootId);
      clearLog();
      renderHud();
      // start() can autoplay an entire ismain==2 chain.  Render every newly
      // entered event, not only session.current (the final event in the chain).
      renderCurrent(true, 0);
      show('play');
      scrollLogToBottom();
      // PropertyController.enter_life 在 PlayerMod/PlayerDataStore 初始化后调用
      // WorldCutTo.play(world, () => GameFlow.SetState(5))；网页 show('play') 等价 State=5。
      playWorldCutTo(state.worldKey);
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
      hud.innerHTML = ATTRS.map((a) => `<div class="cell attr-${a.key}">${a.label}<b>${session.attrs[a.key]}</b></div>`).join('');
    }

    function renderHistory(from) {
      const session = state.session;
      const entries = session.history.slice(Math.max(0, from));
      entries.forEach((h) => {
        appendEventRow(h);
      });
    }

    function renderCurrent(initial, historyFrom) {
      const session = state.session;
      const cur = session.current;
      renderHud();
      detachChoices();
      if (!cur) { endLife({ animate: false }); return; }
      if (historyFrom === undefined) {
        const last = state.lastRow;
        if (!last || last.dataset.eventId !== String(cur.id)) {
          const h = session.history[session.history.length - 1];
          if (h) appendEventRow(h);
        }
      } else {
        renderHistory(historyFrom);
      }
      const row = markCurrentRow();

      const choices = choicesBox();
      if (session.finished) {
        $('#btn-proceed').disabled = true;
        setTimeout(() => endLife({ animate: true }), 500);
        return;
      }
      if (cur.hasChoice) {
        $('#btn-proceed').disabled = true;
        const mk = (raw, yes) => {
          const b = document.createElement('button');
          b.className = 'btn';
          b.textContent = cur.optionText(raw) || (yes ? '是' : '否');
          b.addEventListener('click', (ev) => {
            ev.stopPropagation();
            if (!state.session || state.session !== session) return;
            const chosenText = b.textContent;
            const answeredRow = row || state.lastRow;
            if (answeredRow) {
              const chosen = answeredRow.querySelector('.row-chosen');
              if (chosen) {
                chosen.textContent = chosenText;
                chosen.hidden = false;
              }
              answeredRow.classList.remove('is-current');
            }
            detachChoices();
            const historyFrom = session.history.length;
            session.choose(yes);
            armAdvanceDelay();
            renderCurrent(false, historyFrom);
          });
          return b;
        };
        if (cur.yes) choices.appendChild(mk(cur.yes, true));
        if (cur.no) choices.appendChild(mk(cur.no, false));
        choices.className = 'choices in-row';
        const slot = row && row.querySelector('.row-choice-slot');
        if (slot) slot.appendChild(choices);
        else $('#screen-play').appendChild(choices);
      } else {
        $('#btn-proceed').disabled = false;
      }
      persistRun();
      trimRowsSoon();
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
      state.ending = false;
      state.nextAdvanceAt = 0;
      removeDeathAnim();
      clearLog();
      renderHistory(0);
      renderHud();
      renderCurrent(false, state.session.history.length);
      show('play');
      scrollLogToBottom();
      return true;
    }

    function deathSummaryText(s, talents, attrText) {
      const lastContent = s.history.length ? s.history[s.history.length - 1].content : '';
      return [
        lastContent,
        `享年 ${s.year} 岁（${s.reason || '终'}）`,
        attrText,
        `天赋：${talents}`,
        `经历事件 ${s.eventsPlayed} 条 · 种子 ${s.seed}`,
      ].filter((line) => line !== '').join('\n');
    }

    function removeDeathAnim() {
      const anim = state.deathAnim;
      if (!anim) return;
      if (anim.timer) clearTimeout(anim.timer);
      if (anim.el && anim.el.parentNode) anim.el.parentNode.removeChild(anim.el);
      state.deathAnim = null;
    }

    /**
     * PlayingController.finish_life -> DeathAnimator.play(age, win, callback)。
     * 反汇编：win = 当前事件 type == 2；lose 2.8s / win 4.2s（0x377510 两档），
     * 点击可跳过，动画结束回调 show_end。
     */
    function playDeathAnimation(s) {
      const win = !!(s.current && s.current.type === 2);
      const duration = win ? 2800 : 4200;
      const overlay = document.createElement('div');
      overlay.id = 'death-anim';
      overlay.className = 'death-anim ' + (win ? 'death-win' : 'death-lose');
      overlay.style.setProperty('--death-duration', duration + 'ms');
      overlay.setAttribute('role', 'button');
      overlay.setAttribute('tabindex', '0');
      overlay.setAttribute('aria-label', '点击继续');
      overlay.innerHTML = `
        <div class="death-scene" aria-hidden="true">
          <div class="death-aura"></div>
          <div class="death-human"></div>
          <div class="death-stele"></div>
          <div class="death-age">${win ? '' : `享年<br><b>${escapeHtml(String(s.year))}</b>岁`}</div>
        </div>
        <div class="death-hint">点击继续</div>`;
      const dismiss = () => removeDeathAnim();
      overlay.addEventListener('click', dismiss);
      overlay.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); dismiss(); }
      });
      document.body.appendChild(overlay);
      state.deathAnim = { el: overlay, timer: setTimeout(dismiss, duration) };
    }

    function endLife(options) {
      const opts = options || {};
      const s = state.session;
      if (!s || state.ending) return;
      state.ending = true;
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
      const summaryText = deathSummaryText(s, talents, attrText);
      state.lastSummary = summaryText;
      $('#death-summary').innerHTML = `
        <p>${escapeHtml(s.history.length ? s.history[s.history.length - 1].content : '')}</p>
        <p>享年 <b>${s.year}</b> 岁（${escapeHtml(s.reason || '终')}）</p>
        <p>${attrText}</p>
        <p>天赋：<b>${escapeHtml(talents)}</b></p>
        <p>经历事件 <b>${s.eventsPlayed}</b> 条 · 种子 ${s.seed}</p>`;
      const shareStatus = $('#death-share-status');
      if (shareStatus) shareStatus.textContent = '';
      // PlayingController.show_end（0xA887EC +0x3C）先播 AudioManager.back 再显示 EndView。
      if (window.GameAudio) window.GameAudio.sfx('back');
      show('death');
      removeDeathAnim();
      if (opts.animate) playDeathAnimation(s);
    }

    async function shareLife() {
      const status = $('#death-share-status');
      const text = state.lastSummary || '';
      if (!text) return;
      try {
        if (navigator.share) {
          await navigator.share({ title: '异世界转生模拟器', text });
          if (status) status.textContent = '已分享';
          return;
        }
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(text);
          if (status) status.textContent = '已复制到剪贴板';
          return;
        }
        if (status) status.textContent = '当前环境不支持分享';
      } catch (error) {
        if (status) status.textContent = '分享失败';
      }
    }

    /* ---------------- 绑定 ---------------- */

    function init() {
      bindWorldCards();

      // 属性分配页：优先挂载 Preact 组件（app/ui/attrs-screen.js）；无 Preact/hooks 时走静态 DOM 回退绑定。
      const attrsSection = $('#screen-attrs');
      if (attrsSection && AttrsScreenFactory) {
        attrsView = AttrsScreenFactory(attrsSection, {
          onStep: changeProperty,
          onRoll: randomPropertyPoints,
          onOk: enterLifeFromProperty,
          onBack: backToTalent,
        }, {
          points: 0,
          rows: propertyRows(state.propBase || {}, state.propAdd || {}),
          chosenTalents: [],
        });
      }
      if (!attrsView) {
        $('#btn-roll').addEventListener('click', randomPropertyPoints);
        $('#btn-attrs-ok').addEventListener('click', enterLifeFromProperty);
        const attrsBack = $('#btn-attrs-back');
        if (attrsBack) attrsBack.addEventListener('click', backToTalent);
      }

      // 天赋页：优先挂载 Preact 组件（app/ui/talent-screen.js）；无 Preact 时走静态 DOM 回退绑定。
      const talentSection = $('#screen-talents');
      if (talentSection && TalentScreenFactory) {
        talentView = TalentScreenFactory(talentSection, {
          onToggle: toggleTalent,
          onReroll: rollShownTalents,
          onAll: selectAllTalents,
          onSubmit: submitTalents,
          onBack: talentBackToStart,
        });
      }
      if (!talentView) {
        const reroll = $('#btn-talent-reroll');
        if (reroll) reroll.addEventListener('click', rollShownTalents);
        const allBtn = $('#btn-talent-all');
        if (allBtn) allBtn.addEventListener('click', selectAllTalents);
        const submit = $('#btn-talent-submit');
        if (submit) submit.addEventListener('click', submitTalents);
        const talentBack = $('#btn-talent-back');
        if (talentBack) talentBack.addEventListener('click', talentBackToStart);
      }

      $('#btn-proceed').addEventListener('click', () => {
        const session = state.session;
        if (!session || session.finished) return;
        // PlayingController.advance: current.has_choice / next_advance_time 闸门。
        if (session.current && session.current.hasChoice) return;
        if (!advanceAllowed()) return;
        const historyFrom = session.history.length;
        session.proceed();
        armAdvanceDelay();
        renderCurrent(false, historyFrom);
      });

      $('#btn-giveup').addEventListener('click', () => {
        if (state.session) state.session.finish('主动重开');
        endLife({ animate: false });
      });

      $('#btn-again').addEventListener('click', () => {
        removeDeathAnim();
        detachChoices();
        state.ending = false;
        state.nextAdvanceAt = 0;
        state.lastRow = null;
        state.session = null;
        state.shownTalents = [];
        state.chosenTalents = [];
        state.needsRoll = true;
        show('home');
      });

      const shareBtn = $('#btn-share');
      if (shareBtn) shareBtn.addEventListener('click', shareLife);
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
