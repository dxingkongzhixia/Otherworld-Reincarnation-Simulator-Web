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
  const { ATTRS, rollTalents } = window.Isekai;
  // ADR-0125 E5：游玩/续玩命令与存档走 LocalCoreRuntime，标准呈现层消费 StateView。
  const WorldRuntime = window.IsekaiWorldRuntime || null;
  const LocalCoreRuntime = WorldRuntime && WorldRuntime.LocalCoreRuntime;
  // Preact 10.29.8 + htm 3.1.1（本地 vendor 经典脚本，ADR-0090/0091/0092）。
  // 天赋页/属性页分别由 app/ui/talent-screen.js、attrs-screen.js 组件渲染；缺失时保留手写 DOM 回退。
  const TalentScreenFactory = (window.IsekaiUI && window.IsekaiUI.createTalentScreen) || null;
  const AttrsScreenFactory = (window.IsekaiUI && window.IsekaiUI.createAttrsScreen) || null;
  // ADR-0095 / Phase P4a：游玩页外壳/HUD/底部按钮与结算页组件；缺失时保留手写 DOM 回退。
  const PlayScreenFactory = (window.IsekaiUI && window.IsekaiUI.createPlayScreen) || null;
  const DeathScreenFactory = (window.IsekaiUI && window.IsekaiUI.createDeathScreen) || null;
  // ADR-0096 / Phase P4b：事件日志行卡与行内选项组件；缺失时保留手写 DOM 回退。
  const LogViewFactory = (window.IsekaiUI && window.IsekaiUI.createLogView) || null;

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
  // smoothstep(3t^2-2t^3)，CanvasGroup alpha=1-t 线性淡出，magic 旋转 Disk -360°，
  // xiuxian 左右云层向外滑出（参考分辨率 1080×1920，CanvasScaler Expand）。
  // ADR-0099：改为 rAF 逐帧复现原版坐标/曲线；?fast=1 仅测试钩子跳过过渡层。
  const WORLD_CUT_HOLD_MS = 120;
  const WORLD_CUT_TOTAL_MS = { magic: 1000, xiuxian: 1150 };
  const WORLD_CUT_GEOM = {
    refW: 1080,
    refH: 1920,
    diskW: 1044,          // add_image sizeDelta (0x37704c=1044, 0x377108=1021.5)
    diskH: 1021.5,
    cloudW: 5476.5,       // 0x3770c0
    cloudH: 1920,
    cloudLeftX: -1368,    // Left.anchoredPosition.x 初值
    cloudLeftDelta: -1938, // 0x37710c
    cloudRightX: 1125,    // 0x376f98
    cloudRightDelta: 2187, // 0x377090
  };
  // ADR-0113 E2：属性页/HUD 按世界声明读取；未声明时回退原版四维分配与八维 HUD。
  const LEGACY_PROPERTY_SLOTS = [
    { key: 'powerAtt', attr: 'str', metaKey: 'powerAtt', label: '力量' },
    { key: 'wisdomAtt', attr: 'wit', metaKey: 'wisdomAtt', label: '智慧' },
    { key: 'physiqueAtt', attr: 'mag', metaKey: 'physiqueAtt', label: '体质' },
    { key: 'familyAtt', attr: 'fam', metaKey: 'familyAtt', label: '家境' },
  ];
  const LEGACY_PROPERTY_SLOT_KEYS = ['powerAtt', 'wisdomAtt', 'physiqueAtt', 'familyAtt'];
  const LEGACY_HUD_ATTR_KEYS = ['str', 'wit', 'mag', 'fam', 'phy', 'lick', 'agi', 'charm'];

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
    let playView = null;
    let deathView = null;
    let playProceedDisabled = false;
    let deathShareStatus = '';
    let logView = null;
    let logRows = [];
    let logRowSeq = 0;
    let logCurrentKey = null;
    let logChoices = null;
    let worldCutState = null;
    let selectionSeq = 0;
    let lifeSeq = 0;

    function runtimeErrorText(error) {
      return (error && (error.code || error.message)) || String(error);
    }

    function applyRuntimeResult(runtime, result) {
      if (!result || !result.view || !runtime) return false;
      if (state.runtime && state.runtime !== runtime) return false;
      state.runtime = runtime;
      state.session = runtime.session || null;
      state.world = runtime.world || state.world;
      state.view = result.view;
      state.terminal = result.terminal || null;
      state.lastDeathWin = !!(result.raw && result.raw.deathWin);
      return true;
    }

    function currentViewLog() {
      return (state.view && Array.isArray(state.view.log)) ? state.view.log : [];
    }

    /** Absolute history index for the next event (StateView.log seq is the absolute history index). */
    function nextLogSeq() {
      const log = currentViewLog();
      if (!log.length) return 0;
      const last = log[log.length - 1];
      const seq = Number(last.seq);
      return Number.isFinite(seq) ? seq + 1 : log.length;
    }

    /** StateView.log → legacy renderer row shape (keeps existing row/vote helpers untouched). */
    function viewLogEntries() {
      return currentViewLog().map((entry) => ({
        seq: entry.seq,
        id: entry.eventId,
        year: entry.year,
        content: entry.content == null ? '' : entry.content,
        delta: entry.delta == null ? '' : entry.delta,
        current: !!entry.current,
      }));
    }

    function currentViewEntry() {
      const entries = viewLogEntries();
      if (!entries.length) return null;
      const hit = entries.find((entry) => entry.current);
      return hit || entries[entries.length - 1];
    }

    function worldProperty() {
      const w = state.world;
      if (w && w.property && Array.isArray(w.property.slots) && w.property.slots.length) {
        return { points: Number(w.property.points) || 0, slots: w.property.slots };
      }
      return { points: PROPERTY_START_POINT, slots: LEGACY_PROPERTY_SLOTS };
    }

    function propertySlots() { return worldProperty().slots; }

    function attrInitialFor(attrKey) {
      const defs = (state.world && state.world.attributes) || [];
      const def = defs.find((a) => a.key === attrKey);
      return def ? (Number(def.initial) || 0) : 0;
    }

    function slotInitial(slot) {
      return attrInitialFor(slot.attr || slot.key);
    }

    function hudListsFromView(view) {
      const attrItems = (view && view.attrs) || [];
      const resourceItems = (view && view.resources) || [];
      const attrByKey = {};
      for (const item of attrItems) attrByKey[item.key] = item;
      const resByKey = {};
      for (const item of resourceItems) resByKey[item.key] = item;
      const hud = view && view.hud;
      const attrKeys = hud && Array.isArray(hud.attrs) ? hud.attrs : attrItems.map((item) => item.key);
      const resKeys = hud && Array.isArray(hud.resources) ? hud.resources : resourceItems.map((item) => item.key);
      return {
        attrs: attrKeys.map((key) => {
          const d = attrByKey[key] || { key, label: key, value: 0 };
          return {
            key,
            label: d.label,
            value: Number(d.value) || 0,
            generic: LEGACY_HUD_ATTR_KEYS.indexOf(key) < 0,
          };
        }),
        resources: resKeys.map((key) => {
          const d = resByKey[key] || { key, label: key, value: 0 };
          return {
            key,
            label: d.label,
            value: Number(d.value) || 0,
            generic: true,
          };
        }),
      };
    }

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

    function ensureLogView() {
      if (!LogViewFactory) return null;
      const log = $('#log');
      if (!log) return null;
      const content = (window.AppScrollbars && window.AppScrollbars.contentElement)
        ? window.AppScrollbars.contentElement(log) : log;
      if (!content) return null;
      if (logView && logView.root === content && content.isConnected) return logView;
      if (logView) {
        try { logView.unmount(); } catch (e) { /* root replaced */ }
        logView = null;
      }
      logView = LogViewFactory(content, { onChoose: handleLogChoice });
      return logView;
    }

    function renderLog() {
      if (!LogViewFactory) return false;
      const view = ensureLogView();
      if (!view) return false;
      view.update({ rows: logRows, currentKey: logCurrentKey, choices: logChoices });
      if (window.AppScrollbars) {
        const log = $('#log');
        if (log) window.AppScrollbars.refresh(log);
      }
      return true;
    }

    function makeLogRow(h) {
      const rec = state.world && state.world.get ? state.world.get(String(h.id)) : null;
      const delta = h.delta || '';
      const authorName = rec && rec.author ? String(rec.author).trim() : '';
      return {
        key: 'r' + (++logRowSeq),
        eventId: String(h.id),
        worldKey: state.worldKey || '',
        year: h.year !== undefined && h.year !== null ? h.year : null,
        content: h.content == null ? '' : String(h.content),
        author: authorName,
        authorName,
        baseLike: rec ? Math.max(0, Math.trunc(Number(rec.like) || 0)) : 0,
        baseDislike: rec ? Math.max(0, Math.trunc(Number(rec.dislike) || 0)) : 0,
        delta: delta || '',
        chosen: '',
      };
    }

    async function handleLogChoice(rowKey, yes, text) {
      const runtime = state.runtime;
      if (!runtime || !state.view || state.view.finished || state.commandPending) return;
      const row = logRows.find((r) => r.key === rowKey) || null;
      if (row) row.chosen = text;
      logChoices = null;
      const chosenDom = document.querySelector('#log .event-row.is-current .row-chosen');
      if (chosenDom) {
        chosenDom.textContent = text || '';
        chosenDom.hidden = false;
      }
      const from = nextLogSeq();
      state.commandPending = true;
      let result;
      try {
        result = await runtime.dispatch({ type: 'choose', yes: !!yes });
      } catch (error) {
        if (window.console && console.error) console.error('[app] choose failed:', runtimeErrorText(error));
        return;
      } finally {
        state.commandPending = false;
      }
      if (!applyRuntimeResult(runtime, result)) return;
      armAdvanceDelay();
      renderCurrent(false, from);
    }

    function clearLog() {
      detachChoices();
      if (LogViewFactory) {
        logRows = [];
        logCurrentKey = null;
        logChoices = null;
        state.lastRow = null;
        renderLog();
        return;
      }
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
      if (LogViewFactory) {
        logChoices = null;
        if (logView) {
          logView.update({ choices: null });
          if (window.AppScrollbars) {
            const log = $('#log');
            if (log) window.AppScrollbars.refresh(log);
          }
        }
        return null;
      }
      const el = choicesBox();
      if (el.parentNode) el.parentNode.removeChild(el);
      el.innerHTML = '';
      return el;
    }

    function eventRows() {
      return Array.from(document.querySelectorAll('#log .event-row'));
    }

    function markCurrentRow(entry) {
      const cur = entry || currentViewEntry();
      if (LogViewFactory) {
        let row = null;
        if (cur) {
          for (let i = logRows.length - 1; i >= 0; i--) {
            if (logRows[i].eventId === String(cur.id)) { row = logRows[i]; break; }
          }
        }
        if (!row) row = logRows[logRows.length - 1] || null;
        logCurrentKey = row ? row.key : null;
        state.lastRow = row;
        renderLog();
        return row;
      }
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
      const cur = currentViewEntry();
      const currentId = cur ? String(cur.id) : null;
      if (LogViewFactory) {
        if (logRows.length < ROW_TRIM_THRESHOLD) return;
        if (!logNearBottom()) return;
        let trimmed = 0;
        while (logRows.length > 1 && trimmed < ROW_TRIM_COUNT) {
          if (currentId !== null && logRows[0].eventId === currentId) break;
          logRows.shift();
          trimmed += 1;
        }
        if (trimmed) renderLog();
        return;
      }
      const rows = eventRows();
      if (rows.length < ROW_TRIM_THRESHOLD) return;
      if (!logNearBottom()) return;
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
      if (LogViewFactory) {
        const row = makeLogRow(h);
        logRows.push(row);
        state.lastRow = row;
        renderLog();
        scrollLogToBottom();
        return row;
      }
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

      if (h.delta) {
        const delta = document.createElement('div');
        delta.className = 'entry delta';
        delta.textContent = h.delta;
        body.appendChild(delta);
      }

      const slot = document.createElement('div');
      slot.className = 'row-choice-slot';
      body.appendChild(slot);

      const chosen = document.createElement('div');
      chosen.className = 'row-chosen';
      chosen.hidden = true;
      body.appendChild(chosen);

      const rec = state.world && state.world.get ? state.world.get(String(h.id)) : null;
      let authorBar = null;
      if (rec && rec.author && String(rec.author).trim()) {
        authorBar = document.createElement('div');
        authorBar.className = 'row-author-bar';
        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'author-toggle';
        toggle.setAttribute('aria-expanded', 'false');
        toggle.setAttribute('aria-label', '作者信息');
        toggle.title = '作者信息';
        const triangle = document.createElement('span');
        triangle.className = 'row-triangle';
        triangle.setAttribute('aria-hidden', 'true');
        toggle.appendChild(triangle);
        const panel = document.createElement('div');
        panel.className = 'row-author-panel';
        panel.hidden = true;

        const worldKey = state.worldKey || '';
        const eventId = String(h.id);
        const svc = window.EventVotes;
        const baseLike = Math.max(0, Math.trunc(Number(rec.like) || 0));
        const baseDislike = Math.max(0, Math.trunc(Number(rec.dislike) || 0));

        const nameSpan = document.createElement('span');
        nameSpan.className = 'author-name';
        nameSpan.textContent = '作者：' + (String(rec.author).trim() || '佚名');
        const gap = () => {
          const s = document.createElement('span');
          s.className = 'author-gap';
          s.setAttribute('aria-hidden', 'true');
          s.textContent = '    ';
          return s;
        };
        const makeVoteButton = (kind, label, title) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'event-vote ' + (kind === 'like' ? 'vote-like' : 'vote-dislike');
          btn.dataset.vote = kind;
          btn.title = title;
          btn.appendChild(document.createTextNode(label + ' '));
          const count = document.createElement('span');
          count.className = 'vote-count';
          btn.appendChild(count);
          return { btn, count };
        };
        const like = makeVoteButton('like', '赞', '点赞');
        const dislike = makeVoteButton('dislike', '踩', '点踩');
        const syncVotes = (stats) => {
          const st = stats || { likeDelta: 0, dislikeDelta: 0, myVote: 0 };
          const myVote = st.myVote === 1 || st.myVote === -1 ? st.myVote : 0;
          like.count.textContent = String(baseLike + Math.max(0, Math.trunc(Number(st.likeDelta) || 0)));
          dislike.count.textContent = String(baseDislike + Math.max(0, Math.trunc(Number(st.dislikeDelta) || 0)));
          like.btn.classList.toggle('is-active', myVote === 1);
          dislike.btn.classList.toggle('is-active', myVote === -1);
          like.btn.setAttribute('aria-pressed', myVote === 1 ? 'true' : 'false');
          dislike.btn.setAttribute('aria-pressed', myVote === -1 ? 'true' : 'false');
        };
        const castVote = (kind, ev) => {
          if (ev) ev.stopPropagation();
          if (svc && svc.toggle) {
            svc.toggle(worldKey, eventId, kind).catch((error) => {
              if (typeof console !== 'undefined' && console.warn) console.warn('[event-vote] failed:', error && (error.message || error));
            });
          }
        };
        like.btn.addEventListener('click', (ev) => castVote('like', ev));
        dislike.btn.addEventListener('click', (ev) => castVote('dislike', ev));
        if (svc && svc.get) {
          syncVotes(svc.get(worldKey, eventId));
          if (svc.subscribe) {
            const unsubscribe = svc.subscribe(worldKey, eventId, (stats) => {
              if (!like.btn.isConnected && !dislike.btn.isConnected) {
                if (unsubscribe) unsubscribe();
                return;
              }
              syncVotes(stats);
            });
          }
          if (svc.ensure) svc.ensure(worldKey, eventId);
        } else {
          syncVotes(null);
        }
        panel.appendChild(nameSpan);
        panel.appendChild(gap());
        panel.appendChild(like.btn);
        panel.appendChild(gap());
        panel.appendChild(dislike.btn);

        toggle.addEventListener('click', (ev) => {
          ev.stopPropagation();
          panel.hidden = !panel.hidden;
          toggle.setAttribute('aria-expanded', String(!panel.hidden));
        });
        authorBar.appendChild(toggle);
        authorBar.appendChild(panel);
      }

      card.appendChild(age);
      card.appendChild(body);
      if (authorBar) card.appendChild(authorBar);
      appendToLog(card);
      state.lastRow = card;
      scrollLogToBottom();
      return card;
    }

    function talentPool() {
      return TALENTS[state.worldKey] || [];
    }

    function rootIdForWorld(key) {
      // 内容世界默认根来自 world pack（defaultRootId）；内置世界缺省回退原版常量：
      //   XIUXIAN = 2000001 (0x1E8481), MAGIC = 1000001 (0x0F4241)
      const Content = window.IsekaiContent;
      if (Content && Content.defaultRootId) {
        const id = Content.defaultRootId(key);
        if (id) return id;
      }
      if (key === 'xiuxian') return 2000001;
      if (key === 'magic') return 1000001;
      const roots = state.world && WorldRuntime ? WorldRuntime.playableRoots(state.world) : [];
      return roots.length ? Number(roots[0].root.id) : 0;
    }

    /* ---------------- 世界选择 ---------------- */

    function selectWorld(key) {
      return selectWorldNow(key);
    }

    function selectWorldNow(key) {
      const directory = window.IsekaiWorldDirectory;
      const dentry = directory && typeof directory.get === 'function' ? directory.get(key) : null;
      if (dentry && dentry.kind === 'plugin') return Promise.resolve(false); // M3: WorldLaunchService + SandboxWorldRuntime
      const entry = WORLD_DATA[key] || null;
      const Content = window.IsekaiContent;
      const payload = entry ? entry.payload() : (Content && Content.payload ? Content.payload(key) : null);
      if (!payload) return Promise.resolve(false);
      if (!LocalCoreRuntime) return Promise.resolve(false);
      const seq = ++selectionSeq;
      const runtime = new LocalCoreRuntime({ worldKey: key, payload });
      return runtime.ensureWorld().then((world) => {
        if (seq !== selectionSeq) { runtime.dispose(); return false; }
        state.runtime = runtime;
        state.worldKey = key;
        state.world = world;
        state.worldPayload = payload;
        state.session = null;
        state.view = null;
        state.terminal = null;
        state.rootId = rootIdForWorld(key);
        beginTalentSelection();
        return true;
      }).catch((error) => {
        if (window.console && console.error) {
          console.error('[app] mechanics load failed:', (error && (error.code || error.message)) || error);
        }
        return false;
      });
    }

    /** WorldSelectController.pick_random（VA 0xA9C7F4）：从可随机内容世界里等概率选择 */
    function pickRandomWorld() {
      const Content = window.IsekaiContent;
      let key = '';
      const directory = window.IsekaiWorldDirectory;
      if (directory && typeof directory.randomCandidates === 'function') {
        const cands = directory.randomCandidates();
        if (cands.length) key = cands[Math.floor(Math.random() * cands.length)].id;
      } else if (Content && Content.randomCandidates) {
        const cands = Content.randomCandidates();
        if (cands.length) key = cands[Math.floor(Math.random() * cands.length)].id;
      }
      if (!key) key = Math.floor(Math.random() * 2) === 0 ? 'magic' : 'xiuxian';
      return selectWorld(key);
    }

    function bindWorldCards() {
      document.querySelectorAll('.world-card[data-world]').forEach((card) => {
        if (card.dataset.worldBound === '1') return;
        card.dataset.worldBound = '1';
        card.addEventListener('click', () => selectWorld(card.dataset.world));
      });
      const randomBtn = $('#btn-world-random');
      if (randomBtn && randomBtn.dataset.worldBound !== '1') {
        randomBtn.dataset.worldBound = '1';
        randomBtn.addEventListener('click', pickRandomWorld);
      }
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
      else if (state.chosenTalents.length <= TALENT_MAX_CHOICE - 1) {
        const original = (state.shownTalents || []).find((x) => Number(x.id) === Number(t.id));
        state.chosenTalents.push(original || t);
      }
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

    function talentRarity(t) {
      // TalentData.rarity（VA 0xA7D05C）：weight 截断到 [0, 3]，对应 Border_1..4。
      const w = Math.trunc(Number(t && t.weight) || 0);
      return Math.max(0, Math.min(3, w));
    }

    function renderTalents() {
      const statusText = talentStatusText();
      const canSubmit = canSubmitTalents();
      const shown = (state.shownTalents || []).map((t) => ({
        id: Number(t.id),
        name: t.name || '',
        content: t.content || '',
        rarity: talentRarity(t),
      }));
      const chosenIds = (state.chosenTalents || []).map((t) => Number(t.id));
      state.view = WorldRuntime && typeof WorldRuntime.buildSetupStateView === 'function'
        ? WorldRuntime.buildSetupStateView({
          world: state.world,
          worldKey: state.worldKey,
          setup: {
            step: 'talents',
            statusText,
            talents: { shown, chosenIds, canSubmit, canRefresh: true, canSelectAll: true },
          },
        })
        : null;
      const setup = state.view && state.view.setup && state.view.setup.talents
        ? state.view.setup
        : { statusText, talents: { shown, chosenIds, canSubmit } };
      const viewShown = setup.talents.shown;
      const viewChosenIds = setup.talents.chosenIds;
      const viewCanSubmit = setup.talents.canSubmit;
      if (talentView) {
        // Preact 组件渲染整屏（app/ui/talent-screen.js）：保持 DOM 契约不变。
        const offsets = {};
        const shownTalents = viewShown.map((t) => {
          offsets[String(t.id)] = String(Math.random());
          return {
            id: t.id,
            name: t.name || '',
            content: t.content || '',
            weight: Number(t.rarity) || 0,
            rarity: Number(t.rarity) || 0,
          };
        });
        talentView.update({
          shownTalents,
          chosenIds: viewChosenIds,
          statusText: setup.statusText || '',
          canSubmit: viewCanSubmit,
          offsets,
        });
        return;
      }
      // 非 Preact 环境回退：手写 DOM（VM/裁剪环境仍可运行）。
      const box = $('#talent-list');
      if (!box) return;
      box.innerHTML = '';
      for (const t of viewShown) {
        const card = document.createElement('button');
        card.type = 'button';
        const rarity = Number(t.rarity) || 0;
        const selected = viewChosenIds.indexOf(Number(t.id)) >= 0;
        const label = t.content ? `${t.name || ''}(${t.content})` : (t.name || '');
        card.className = 'talent-card rarity-' + rarity + (selected ? ' selected' : '')
          + (label.length >= 24 ? ' is-long' : '');
        card.dataset.talentId = String(t.id);
        card.dataset.rarity = String(rarity);
        card.setAttribute('aria-label', label);
        card.setAttribute('aria-pressed', selected ? 'true' : 'false');
        // TalentShine.Start：每张卡 offset = Random.value，驱动 2.6s 周期扫光。
        card.style.setProperty('--shine-offset', String(Math.random()));
        card.innerHTML = `<span class="talent-line"><b class="talent-name">${escapeHtml(t.name || '')}</b><span class="talent-desc">${escapeHtml(t.content || '')}</span></span>`;
        card.addEventListener('click', () => toggleTalent(t));
        box.appendChild(card);
      }
      const status = $('#talent-status');
      if (status) status.textContent = setup.statusText || '';
      const submit = $('#btn-talent-submit');
      if (submit) submit.disabled = !viewCanSubmit;
    }

    /* ---------------- 属性分配（PropertyController） ---------------- */

    function enterProperty() {
      const d = Meta.data || {};
      const slots = propertySlots();
      state.propBase = {};
      state.propAdd = {};
      for (const slot of slots) {
        state.propBase[slot.key] = slot.metaKey ? (Number(d[slot.metaKey]) || 0) : 0;
        state.propAdd[slot.key] = 0;
      }
      state.available = worldProperty().points;
      if (!attrsView) {
        const list = $('#attr-list');
        if (list) list.dataset.built = '';
      }
      ensurePropertyRows();
      renderProperty();
      show('attrs');
    }

    function propertyRows(base, add) {
      const b = base || {};
      const a = add || {};
      return propertySlots().map((slot) => ({
        key: slot.key,
        attr: slot.attr || slot.key,
        label: slot.label,
        generic: LEGACY_PROPERTY_SLOT_KEYS.indexOf(slot.key) < 0,
        value: slotInitial(slot) + (Number(b[slot.key]) || 0) + (Number(a[slot.key]) || 0),
        minusDisabled: (Number(a[slot.key]) || 0) < 1,
        plusDisabled: (Number(state.available) || 0) < 1,
      }));
    }

    function ensurePropertyRows() {
      if (attrsView) return; // Preact 组件负责渲染属性行
      const list = $('#attr-list');
      if (!list || list.dataset.built === '1') return;
      list.dataset.built = '1';
      list.innerHTML = '';
      for (const a of propertySlots()) {
        const generic = LEGACY_PROPERTY_SLOT_KEYS.indexOf(a.key) < 0;
        const row = document.createElement('div');
        row.className = 'attr-row attr-' + a.key + (generic ? ' is-generic' : '');
        row.dataset.k = a.key;
        row.innerHTML = `
          <span class="name">${escapeHtml(a.label)}</span>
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
      // PropertyController.random_points：依次 Random.Range(0, remaining) 给前 n-1 行，
      // 剩余全部给最后一行；默认四行时与原版 3 次随机 + 家境拿剩余完全一致。
      const slots = propertySlots();
      let remaining = state.available;
      if (remaining < 1 || !slots.length) return;
      for (let i = 0; i < slots.length - 1; i++) {
        const r = Math.floor(Math.random() * remaining);
        remaining -= r;
        state.propAdd[slots[i].key] += r;
      }
      state.propAdd[slots[slots.length - 1].key] += remaining;
      state.available = 0;
      renderProperty();
    }

    function renderProperty() {
      const base = state.propBase || {};
      const add = state.propAdd || {};
      const rows = propertyRows(base, add).map((row) => ({
        key: row.key,
        label: row.label,
        value: row.value,
        generic: !!row.generic,
        minusDisabled: !!row.minusDisabled,
        plusDisabled: !!row.plusDisabled,
      }));
      const chosenTalents = (state.chosenTalents || []).map((t) => ({
        id: Number(t.id), name: t.name || '', content: t.content || '',
      }));
      const viewPoints = Number(state.available) || 0;
      state.view = WorldRuntime && typeof WorldRuntime.buildSetupStateView === 'function'
        ? WorldRuntime.buildSetupStateView({
          world: state.world,
          worldKey: state.worldKey,
          setup: {
            step: 'attrs',
            attrs: { points: viewPoints, rows, chosenTalents, canRoll: true, canSubmit: true },
          },
        })
        : null;
      const attrsSetup = state.view && state.view.setup && state.view.setup.attrs
        ? state.view.setup.attrs
        : { points: viewPoints, rows, chosenTalents };
      if (attrsView) {
        // Preact 组件渲染整屏（app/ui/attrs-screen.js）：保持 DOM 契约不变。
        attrsView.update({
          points: attrsSetup.points,
          rows: attrsSetup.rows,
          chosenTalents: attrsSetup.chosenTalents || [],
        });
        return;
      }
      // 非 Preact 环境回退：手写 DOM 更新（VM/裁剪环境仍可运行）。
      for (const item of attrsSetup.rows) {
        const val = document.querySelector(`[data-val="${item.key}"]`);
        if (val) val.textContent = String(item.value);
        const row = document.querySelector(`#attr-list .attr-row[data-k="${item.key}"]`);
        if (row) {
          const minus = row.querySelector('button[data-d="-1"]');
          const plus = row.querySelector('button[data-d="1"]');
          if (minus) minus.disabled = !!item.minusDisabled;
          if (plus) plus.disabled = !!item.plusDisabled;
        }
      }
      const pointsEl = $('#points');
      if (pointsEl) pointsEl.textContent = String(attrsSetup.points);
      const preview = $('#talent-preview');
      if (preview) {
        const chosen = attrsSetup.chosenTalents || [];
        preview.innerHTML = chosen.length
          ? chosen.map((t) => `<div class="talent-chip"><b>${escapeHtml(t.name || '')}</b> · ${escapeHtml(t.content || '')}</div>`).join('')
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
     * WorldCutTo.play(world, callback)（VA 0xA8C258）的网页等价物（ADR-0099）：
     * 原版在进入 Playing 前立即调用 callback（切到游玩页），同时创建全屏黑底过渡层，
     * hold 0.12s 后按 world 播放 1.0s 旋转 Disk（魔幻，-360°*smooth）/1.15s 左右云层滑出（修仙），
     * 整层 CanvasGroup.alpha = 1-t 线性淡出并销毁。CanvasScaler 为 1080×1920 Expand
     * （scale=min(vw/1080,vh/1920)），坐标/尺寸已按参考单位换算为视口像素。
     * 原版过渡期间 blocksRaycasts=true；网页保留 pointer-events:none 以免阻塞自动化/快速点击。
     */
    function cancelWorldCutTo() {
      const st = worldCutState;
      worldCutState = null;
      if (!st) return;
      if (st.holdTimer) { window.clearTimeout(st.holdTimer); st.holdTimer = 0; }
      if (st.raf && st.cancelRaf) st.cancelRaf(st.raf);
      st.raf = 0;
      if (st.el && st.el.parentNode) st.el.parentNode.removeChild(st.el);
    }

    function playWorldCutTo(worldKey) {
      if (PLAY_FAST || typeof document === 'undefined' || !document.body) return;
      const Content = window.IsekaiContent;
      const cut = Content && Content.worldCut
        ? Content.worldCut(worldKey)
        : (worldKey === 'xiuxian' ? 'xiuxian' : (worldKey === 'magic' ? 'magic' : 'none'));
      if (cut === 'none') return;
      cancelWorldCutTo();
      const old = document.getElementById('world-cut-to');
      if (old && old.parentNode) old.parentNode.removeChild(old);
      const isXiuxian = cut === 'xiuxian';
      const totalMs = isXiuxian ? WORLD_CUT_TOTAL_MS.xiuxian : WORLD_CUT_TOTAL_MS.magic;
      const geom = WORLD_CUT_GEOM;
      const el = document.createElement('div');
      el.id = 'world-cut-to';
      el.className = 'world-cut-to ' + (isXiuxian ? 'is-xiuxian' : 'is-magic');
      el.setAttribute('aria-hidden', 'true');
      el.style.setProperty('--wct-total', totalMs + 'ms');
      el.innerHTML = isXiuxian
        ? '<div class="wct-black"></div><div class="wct-cloud wct-left"></div><div class="wct-cloud wct-right"></div>'
        : '<div class="wct-black"></div><div class="wct-disk"></div>';
      document.body.appendChild(el);
      const state = {
        el, isXiuxian, totalMs, total: totalMs / 1000, holdTimer: 0, raf: 0, startedAt: 0,
        lastT: 0, lastSmooth: 0, done: false, scale: 0,
        cancelRaf: window.cancelAnimationFrame
          ? (id) => window.cancelAnimationFrame(id)
          : (id) => window.clearTimeout(id),
        requestFrame: window.requestAnimationFrame
          ? (cb) => window.requestAnimationFrame(cb)
          : (cb) => window.setTimeout(cb, 16),
      };
      const apply = (progress) => {
        const t = Math.max(0, Math.min(1, Number(progress) || 0));
        const smooth = 3 * t * t - 2 * t * t * t;
        const vw = window.innerWidth || document.documentElement.clientWidth || geom.refW;
        const vh = window.innerHeight || document.documentElement.clientHeight || geom.refH;
        // CanvasScaler: ScaleWithScreenSize + ScreenMatchMode.Expand → min(w/1080, h/1920)
        const scale = Math.min(vw / geom.refW, vh / geom.refH);
        state.scale = scale;
        state.lastT = t;
        state.lastSmooth = smooth;
        el.style.opacity = String(1 - t);
        if (!isXiuxian) {
          const disk = el.querySelector('.wct-disk');
          if (disk) {
            disk.style.width = (geom.diskW * scale) + 'px';
            disk.style.height = (geom.diskH * scale) + 'px';
            disk.style.transform = 'translate(-50%, -50%) rotate(' + (-360 * smooth) + 'deg)';
          }
        } else {
          const left = el.querySelector('.wct-cloud.wct-left');
          const right = el.querySelector('.wct-cloud.wct-right');
          if (left) {
            left.style.width = (geom.cloudW * scale) + 'px';
            left.style.height = (geom.cloudH * scale) + 'px';
            const lx = geom.cloudLeftX + geom.cloudLeftDelta * smooth;
            left.style.transform = 'translate(-50%, -50%) translateX(' + (lx * scale) + 'px)';
          }
          if (right) {
            right.style.width = (geom.cloudW * scale) + 'px';
            right.style.height = (geom.cloudH * scale) + 'px';
            const rx = geom.cloudRightX + geom.cloudRightDelta * smooth;
            right.style.transform = 'translate(-50%, -50%) translateX(' + (rx * scale) + 'px)';
          }
        }
      };
      state.apply = apply;
      apply(0);
      el._wctState = state;
      worldCutState = state;
      state.holdTimer = window.setTimeout(() => {
        state.holdTimer = 0;
        if (worldCutState !== state) return;
        el.classList.add('wct-run');
        state.startedAt = nowMs();
        const step = () => {
          if (worldCutState !== state) return;
          const elapsed = Math.max(0, (nowMs() - state.startedAt) / 1000);
          const t = Math.min(1, elapsed / state.total);
          apply(t);
          if (t >= 1) {
            el.style.opacity = '0';
            state.done = true;
            state.raf = 0;
            if (el.parentNode) el.parentNode.removeChild(el);
            if (worldCutState === state) worldCutState = null;
            return;
          }
          state.raf = state.requestFrame(step);
        };
        state.raf = state.requestFrame(step);
      }, WORLD_CUT_HOLD_MS);
    }

    async function enterLifeFromProperty() {
      const base = state.propBase || {};
      const add = state.propAdd || {};
      if (!LocalCoreRuntime) return;
      // Session 已按世界属性声明写入 initial；属性页分配的槽位再叠加到对应属性上（经运行时 start 注入）。
      const attrBonuses = {};
      for (const slot of propertySlots()) {
        const attr = slot.attr || slot.key;
        const bonus = (Number(base[slot.key]) || 0) + (Number(add[slot.key]) || 0);
        attrBonuses[attr] = (attrBonuses[attr] || 0) + bonus;
      }
      const talentIds = state.chosenTalents.map((t) => Number(t.id));
      // 羁绊天赋 89–93：friendship_store.apply_talents 在开局前并进本局天赋 id 列表
      for (const id of Meta.bondTalentIds()) if (talentIds.indexOf(Number(id)) < 0) talentIds.push(Number(id));
      // PropertyController.enter_life：重置 level/useProgressExp，并在 unExperience<=0 时补 100
      if (Meta.onEnterLife) Meta.onEnterLife();
      const runtime = (state.runtime && state.runtime.worldKey === state.worldKey && !state.runtime.session && !state.runtime.disposed)
        ? state.runtime
        : new LocalCoreRuntime({ worldKey: state.worldKey, payload: state.worldPayload, world: state.world, talents: talentPool() });
      const seq = ++lifeSeq;
      let result;
      try {
        result = await runtime.start({
          seed: Date.now() & 0x7fffffff,
          rootId: state.rootId,
          talents: talentPool(),
          attrBonuses,
          talentIds,
        });
      } catch (error) {
        if (window.console && console.error) console.error('[app] runtime start failed:', runtimeErrorText(error));
        return;
      }
      if (seq !== lifeSeq) {
        runtime.dispose();
        return;
      }
      applyRuntimeResult(runtime, result);
      state.pendingTalents = state.chosenTalents.slice();
      state.ending = false;
      state.nextAdvanceAt = 0;
      removeDeathAnim();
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
      const view = state.view || null;
      const cells = hudListsFromView(view);
      const year = view ? Number(view.year) || 0 : 0;
      const eventsPlayed = view ? Number(view.eventsPlayed) || 0 : 0;
      const worldName = view && view.world ? String(view.world.name || '') : (state.world ? state.world.name || '' : '');
      if (playView) {
        // 组件模式：HUD/年龄条整屏更新（app/ui/play-screen.js）；#log 保持非托管容器。
        playView.update({
          year,
          eventsPlayed,
          worldName,
          attrs: cells.attrs,
          resources: cells.resources,
          proceedDisabled: playProceedDisabled,
        });
        return;
      }
      const ageLine = document.createElement('div');
      ageLine.className = 'age-line';
      ageLine.innerHTML = `<span>年龄 <b>${year}</b> 岁</span><span class="spacer"></span>` +
        `<span>${escapeHtml(worldName)} · 第 ${eventsPlayed} 条事件</span>`;
      // 年龄条放在属性格上方
      const hud = $('#hud');
      const existing = document.querySelector('.age-line');
      if (existing) existing.replaceWith(ageLine);
      else hud.before(ageLine);
      hud.innerHTML = cells.attrs.map((a) =>
        `<div class="cell attr-${a.key}${a.generic ? ' is-generic' : ''}">${escapeHtml(a.label)}<b>${a.value}</b></div>`).join('') +
        cells.resources.map((r) =>
          `<div class="cell resource-${r.key} is-generic">${escapeHtml(r.label)}<b>${r.value}</b></div>`).join('');
    }

    function setProceedDisabled(disabled) {
      playProceedDisabled = !!disabled;
      if (playView) {
        playView.update({ proceedDisabled: playProceedDisabled });
        return;
      }
      const btn = $('#btn-proceed');
      if (btn) btn.disabled = playProceedDisabled;
    }

    function renderHistory(from) {
      const startSeq = Number(from) || 0;
      const entries = viewLogEntries().filter((h) => {
        const seq = Number(h.seq);
        return !Number.isFinite(seq) || seq >= startSeq;
      });
      if (LogViewFactory) {
        if (!entries.length) return;
        for (const h of entries) {
          const row = makeLogRow(h);
          logRows.push(row);
          state.lastRow = row;
        }
        renderLog();
        scrollLogToBottom();
        return;
      }
      entries.forEach((h) => {
        appendEventRow(h);
      });
    }

    function renderCurrent(initial, historyFrom) {
      const view = state.view;
      if (!view) return;
      renderHud();
      detachChoices();
      const curEntry = currentViewEntry();
      if (historyFrom === undefined) {
        const last = state.lastRow;
        const lastEventId = last && (last.dataset ? last.dataset.eventId : String(last.eventId));
        if (curEntry && (!last || lastEventId !== String(curEntry.id))) appendEventRow(curEntry);
      } else {
        renderHistory(historyFrom);
      }
      const row = markCurrentRow(curEntry);

      if (view.finished || view.phase === 'ended') {
        setProceedDisabled(true);
        setTimeout(() => endLife({ animate: true }), 500);
        return;
      }
      const choiceList = (view.controls && Array.isArray(view.controls.choices)) ? view.controls.choices : [];
      if (choiceList.length) {
        setProceedDisabled(true);
        if (LogViewFactory) {
          const options = choiceList.map((c) => ({
            yes: c.yes !== false,
            text: c.label || (c.yes === false ? '否' : '是'),
          }));
          logChoices = { rowKey: row ? row.key : null, options };
          renderLog();
          scrollLogToBottom();
        } else {
          const choices = choicesBox();
          choices.innerHTML = '';
          const mk = (c) => {
            const yes = c.yes !== false;
            const b = document.createElement('button');
            b.className = 'btn';
            b.textContent = c.label || (yes ? '是' : '否');
            b.addEventListener('click', (ev) => {
              ev.stopPropagation();
              if (!state.runtime || state.view !== view) return;
              const answeredRow = row || state.lastRow;
              if (answeredRow) {
                const chosen = answeredRow.querySelector('.row-chosen');
                if (chosen) {
                  chosen.textContent = b.textContent;
                  chosen.hidden = false;
                }
                answeredRow.classList.remove('is-current');
              }
              detachChoices();
              handleLogChoice(row ? row.key : null, yes, b.textContent);
            });
            return b;
          };
          for (const c of choiceList) choices.appendChild(mk(c));
          choices.className = 'choices in-row';
          const slot = row && row.querySelector('.row-choice-slot');
          if (slot) slot.appendChild(choices);
          else $('#screen-play').appendChild(choices);
        }
      } else {
        logChoices = null;
        setProceedDisabled(false);
      }
      persistRun();
      trimRowsSoon();
    }

    /* ---------------- 进行中的一世（原版 isekai_save.json） ---------------- */

    function persistRun() {
      const runtime = state.runtime;
      const view = state.view;
      if (!runtime || !view || view.finished || view.phase === 'ended' || !Store) return;
      if (!checkpoint && !Store.saveRun) return;
      const run = runtime.snapshotSync ? runtime.snapshotSync() : null;
      if (!run) return;
      state.runSave = run;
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
      const directory = window.IsekaiWorldDirectory;
      if (directory && typeof directory.describeRun === 'function') {
        if (!run || !run.save) { btn.hidden = true; return; }
        const desc = directory.describeRun(run);
        if (desc.kind === 'core') {
          if (!desc.available) { btn.hidden = true; return; }
          const year = run.save.year || 0;
          const played = (run.extras && run.extras.eventsPlayed) || 0;
          btn.hidden = false;
          btn.disabled = false;
          btn.dataset.unavailable = '';
          btn.title = '';
          btn.innerHTML = '继续上一世<small>' + escapeHtml(desc.label) + ' · ' + year + ' 岁 · 第 ' + played + ' 条事件</small>';
          return;
        }
        if (desc.kind === 'plugin') {
          btn.hidden = false;
          btn.disabled = false;
          btn.dataset.unavailable = desc.available ? '' : '1';
          btn.title = desc.available ? '' : (desc.message || '');
          if (desc.available) {
            const summary = (run.pluginRun && run.pluginRun.summary) || {};
            btn.innerHTML = '继续上一世<small>' + escapeHtml(desc.label) + ' · ' + (Number(summary.year) || 0) +
              ' 岁 · 第 ' + (Number(summary.eventsPlayed) || 0) + ' 条事件</small>';
          } else {
            btn.innerHTML = '插件世界不可用<small>' + escapeHtml(desc.message || '需要插件') + '</small>';
          }
          return;
        }
        btn.hidden = true;
        return;
      }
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
      const directory = window.IsekaiWorldDirectory;
      if (run && directory && typeof directory.describeRun === 'function') {
        const desc = directory.describeRun(run);
        if (desc.kind === 'plugin' && !desc.available) {
          if (window.IsekaiExtensionPanel && typeof window.IsekaiExtensionPanel.open === 'function') {
            window.IsekaiExtensionPanel.open();
          }
          paintResume();
          return Promise.resolve(false);
        }
      }
      return resumeRunNow();
    }

    function resumeRunNow() {
      const run = state.runSave;
      if (!run || !run.save || !WORLD_DATA[run.world]) return Promise.resolve(false);
      const payload = WORLD_DATA[run.world].payload();
      if (!payload) return Promise.resolve(false);
      if (!LocalCoreRuntime) return Promise.resolve(false);
      const runtime = new LocalCoreRuntime({ worldKey: run.world, payload, talents: TALENTS[run.world] || [] });
      const seq = ++lifeSeq;
      return runtime.restore(run).then((result) => {
        if (seq !== lifeSeq) { runtime.dispose(); return false; }
        state.worldKey = run.world;
        state.worldPayload = payload;
        state.rootId = Number(run.rootId || 0);
        if (!applyRuntimeResult(runtime, result)) return false;
        state.ending = false;
        state.nextAdvanceAt = 0;
        removeDeathAnim();
        clearLog();
        renderHistory(0);
        renderHud();
        renderCurrent(false, nextLogSeq());
        show('play');
        scrollLogToBottom();
        return true;
      }).catch((error) => {
        runtime.dispose();
        if (error && error.code === 'RUN_RESTORE_FAILED') {
          // Preserve the existing core-world behaviour for an unrestorable run.
          state.session = null;
          state.view = null;
          state.terminal = null;
          state.runSave = null;
          if (Store && Store.clearRun) {
            if (checkpoint && checkpoint.critical) {
              checkpoint.critical('resume-failed', () => Store.clearRun()).catch(() => {});
            } else {
              Store.clearRun();
            }
          }
          paintResume();
        } else if (window.console && console.error) {
          console.error('[app] mechanics load/runtime restore failed:', runtimeErrorText(error));
        }
        return false;
      });
    }

    function attrTextFromView(view) {
      const attrs = (view && view.attrs) || [];
      const resources = (view && view.resources) || [];
      let text = attrs.map((a) => `${a.label} ${a.value}`).join('　');
      if (resources.length) text += '　' + resources.map((r) => `${r.label} ${r.value}`).join('　');
      return text;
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
    function playDeathAnimation(win, year) {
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
          <div class="death-age">${win ? '' : `享年<br><b>${escapeHtml(String(year))}</b>岁`}</div>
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
      const view = state.view;
      if (!view || state.ending) return;
      state.ending = true;
      // 反汇编确认：PlayingController.finish_life/show_end 不发经验，
      // localAwardNumber 只有调试入口 debug_trigger_rain 会写入 20–29；
      // 因此一世结束不自动创建经验雨，lifeRecord 的 expGain 保持 0。
      state.runSave = null;
      const terminal = state.terminal || null;
      const worldKey = state.worldKey;
      const rootId = state.rootId;
      const finish = async () => {
        if (!Store) return;
        if (Store.clearRun) {
          try { await Store.clearRun(); } catch (e) { /* 清 run 失败也要继续记人生流水 */ }
        }
        const record = AppRunState.lifeRecordFromView
          ? AppRunState.lifeRecordFromView(view, terminal, worldKey, rootId, 0)
          : null;
        if (record) Store.recordLife(record);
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
      const talentNames = terminal && Array.isArray(terminal.talents) ? terminal.talents : [];
      const talents = talentNames.length ? talentNames.join('、') : '无';
      const attrText = attrTextFromView(view);
      const log = Array.isArray(view.log) ? view.log : [];
      const lastContent = log.length ? String(log[log.length - 1].content || '') : '';
      const reason = view.reason || (terminal && terminal.reason) || '终';
      const year = Number(view.year) || 0;
      const eventsPlayed = Number(view.eventsPlayed) || 0;
      const seed = terminal && terminal.seed !== undefined ? terminal.seed : '';
      const summaryText = (terminal && terminal.summaryText) || [
        lastContent,
        `享年 ${year} 岁（${reason}）`,
        attrText,
        `天赋：${talents}`,
        `经历事件 ${eventsPlayed} 条 · 种子 ${seed}`,
      ].filter((line) => line !== '').join('\n');
      state.lastSummary = summaryText;
      deathShareStatus = '';
      if (deathView) {
        // 组件模式：结算页整屏更新（app/ui/play-screen.js DeathScreen）。
        deathView.update({
          lastContent,
          year,
          reason,
          attrText,
          talents,
          eventsPlayed,
          seed,
          shareStatus: '',
        });
      } else {
        $('#death-summary').innerHTML = `
          <p>${escapeHtml(lastContent)}</p>
          <p>享年 <b>${year}</b> 岁（${escapeHtml(reason)}）</p>
          <p>${escapeHtml(attrText)}</p>
          <p>天赋：<b>${escapeHtml(talents)}</b></p>
          <p>经历事件 <b>${eventsPlayed}</b> 条 · 种子 ${escapeHtml(String(seed))}</p>`;
        const shareStatus = $('#death-share-status');
        if (shareStatus) shareStatus.textContent = '';
      }
      // PlayingController.show_end（0xA887EC +0x3C）先播 AudioManager.back 再显示 EndView。
      if (window.GameAudio) window.GameAudio.sfx('back');
      show('death');
      removeDeathAnim();
      if (opts.animate) playDeathAnimation(!!state.lastDeathWin, year);
    }

    function setDeathShareStatus(text) {
      deathShareStatus = text || '';
      if (deathView) {
        deathView.update({ shareStatus: deathShareStatus });
        return;
      }
      const status = $('#death-share-status');
      if (status) status.textContent = deathShareStatus;
    }

    async function shareLife() {
      const text = state.lastSummary || '';
      if (!text) return;
      try {
        if (navigator.share) {
          await navigator.share({ title: '异世界转生模拟器', text });
          setDeathShareStatus('已分享');
          return;
        }
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(text);
          setDeathShareStatus('已复制到剪贴板');
          return;
        }
        setDeathShareStatus('当前环境不支持分享');
      } catch (error) {
        setDeathShareStatus('分享失败');
      }
    }

    async function handleProceedClick() {
      const runtime = state.runtime;
      const view = state.view;
      if (!runtime || !view || view.finished || state.commandPending) return;
      // PlayingController.advance: current.has_choice / next_advance_time 闸门。
      if (!view.controls || !view.controls.canProceed) return;
      if (!advanceAllowed()) return;
      const historyFrom = nextLogSeq();
      state.commandPending = true;
      let result;
      try {
        result = await runtime.dispatch({ type: 'proceed' });
      } catch (error) {
        if (window.console && console.error) console.error('[app] proceed failed:', runtimeErrorText(error));
        return;
      } finally {
        state.commandPending = false;
      }
      if (!applyRuntimeResult(runtime, result)) return;
      armAdvanceDelay();
      renderCurrent(false, historyFrom);
    }

    async function handleGiveUpClick() {
      const runtime = state.runtime;
      const view = state.view;
      if (!runtime || !view || view.finished || state.commandPending) return;
      state.commandPending = true;
      let result;
      try {
        result = await runtime.dispatch({ type: 'giveUp' });
      } catch (error) {
        if (window.console && console.error) console.error('[app] giveUp failed:', runtimeErrorText(error));
        return;
      } finally {
        state.commandPending = false;
      }
      if (!applyRuntimeResult(runtime, result)) return;
      endLife({ animate: false });
    }

    function playAgain() {
      removeDeathAnim();
      detachChoices();
      const oldRuntime = state.runtime;
      if (oldRuntime && typeof oldRuntime.dispose === 'function') oldRuntime.dispose();
      state.ending = false;
      state.nextAdvanceAt = 0;
      state.lastRow = null;
      state.session = null;
      state.runtime = null;
      state.view = null;
      state.terminal = null;
      state.lastDeathWin = false;
      state.shownTalents = [];
      state.chosenTalents = [];
      state.needsRoll = true;
      show('home');
    }

    /* ---------------- 绑定 ---------------- */

    function init() {
      bindWorldCards();

      // 游玩页外壳/HUD/底部按钮 + 结算页：优先挂载 Preact 组件（app/ui/play-screen.js）。
      // #log 保持空子节点容器，由 SimpleBar 与 appendEventRow 命令式管理。
      const playSection = $('#screen-play');
      if (playSection && PlayScreenFactory) {
        playView = PlayScreenFactory(playSection, {
          onProceed: handleProceedClick,
          onGiveUp: handleGiveUpClick,
        }, {
          year: 0,
          eventsPlayed: 0,
          worldName: '',
          attrs: ATTRS.map((a) => ({ key: a.key, label: a.label, value: 0 })),
          resources: [],
          proceedDisabled: false,
        });
      }
      const deathSection = $('#screen-death');
      if (deathSection && DeathScreenFactory) {
        deathView = DeathScreenFactory(deathSection, {
          onShare: shareLife,
          onAgain: playAgain,
        }, {});
      }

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

      if (!playView) {
        $('#btn-proceed').addEventListener('click', handleProceedClick);
        $('#btn-giveup').addEventListener('click', handleGiveUpClick);
      }
      if (!deathView) {
        $('#btn-again').addEventListener('click', playAgain);
        const shareBtn = $('#btn-share');
        if (shareBtn) shareBtn.addEventListener('click', shareLife);
      }
      $('#btn-resume').addEventListener('click', () => { resumeRun(); });
    }

    return {
      init,
      persistRun,
      resumeRun,
      paintResume,
      rebindWorldCards: bindWorldCards,
    };
  }

  window.AppPlay = { create };
})();
