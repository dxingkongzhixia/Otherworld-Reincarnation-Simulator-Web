/**
 * P5 app meta UI: soul strengthen, soul bond, gift codes, award rain, life
 * history and the bond Spine portrait. Classic script IIFE (file:// safe).
 *
 * app.js (assembly entry) creates one instance with the shared UI shell and
 * Meta/Store, and re-exports the pieces the e2e hooks / boot need.
 */
(() => {
  function create(options) {
    const opts = options || {};
    const ui = opts.ui;
    const Meta = opts.Meta;
    const Store = opts.Store;
    const WORLD_DATA = opts.WORLD_DATA || {};
    const $ = ui.$;
    const escapeHtml = ui.escapeHtml;
    const show = ui.show;
    // M3 原版动效（absorb / fly / float / 经验雨贝塞尔 + 脉动）；见 web/app/strengthen-fx.js。
    const FX = window.StrengthenFx || null;
    // Preact 10.29.8 + htm 3.1.1（ADR-0093 / Phase P3a）：强化页整屏组件；缺失时保留手写 DOM 回退。
    const StrengthenScreenFactory = (window.IsekaiUI && window.IsekaiUI.createStrengthenScreen) || null;
    // ADR-0094 / Phase P3b：羁绊页整屏组件；缺失时保留手写 DOM 回退。
    const BondScreenFactory = (window.IsekaiUI && window.IsekaiUI.createBondScreen) || null;

    let bondRole = 0;        // SoulBondController.current_role（UI 状态，不存档）
    let talkCycle = 0;       // SoulBondController.talk_cycle（每次点聊天 +1 天偏移）
    let talkHideTimer = 0;   // SoulBondController.talk_hide（hide_talk 协程）
    let heartTip = -1;       // SoulBondController.heart_tip（0/1/2 选中，-1 隐藏）
    let giftCloseTimer = null;
    let awardTickTimer = null;
    let awardFlowTimer = null;
    let resetTipTimer = null;
    let giftDrag = null;     // GiftDragItem 的拖拽状态（不存档）
    let giftClickSuppressed = false;
    let giftPanelScrollY = 0; // 礼物面板打开前的页面滚动位置（网页适配，不存档）
    let strengthenView = null;
    let strengthenResetTip = '每天回复一点';
    let bondView = null;
    let bondSpineOn = false;
    let giftPanelOpen = false;
    let bondStatusText = '';
    let bondGiftStatusText = '';
    let bondTalkHtml = '';
    let bondTalkVisible = false;
    // SoulStrengthenController.REPEAT_INTERVAL = 0.04f；ButtonLongPress.holdTime 默认 0.6f。
    const UPGRADE_HOLD_MS = 600;
    const UPGRADE_REPEAT_MS = 40;
    const AWARD_TICK_MS = 100;
    const META_FAST = /[?&]fast=1(?:&|$)/.test((window.location && window.location.search) || '');
    // SoulBondController.refresh_talk：hide_talk(5.0f)。?fast=1 仅浏览器回归测试压缩到 100ms。
    const BOND_TALK_HIDE_MS = META_FAST ? 100 : 5000;
    // GiftDragItem.OnEndDrag：eventData.position.y > Screen.height * 0.35f（Unity 坐标自下而上）。
    const BOND_GIFT_DROP_BOTTOM_RATIO = 0.35;
    const BOND_GIFT_DRAG_START_PX = 6;
    // SoulBondController.update_milestones（0xA92C38）+ toggle_heart_tip（0xA943E4）：
    // 阈值 FieldRVA [5,15,20]；SR 文案 修为+3/+5/+8，SSR 文案 羁绊天赋/羁绊天赋/羁绊满。
    const BOND_HEART_LEVELS = [5, 15, 20];
    const BOND_HEART_TIP_SUFFIX = {
      sr: [' 修为+3', ' 修为+5', ' 修为+8'],
      ssr: [' 羁绊天赋', ' 羁绊天赋', ' 羁绊满'],
    };
    function bondHeartTipText(roleId, index) {
      const suffix = (roleId === 1 ? BOND_HEART_TIP_SUFFIX.ssr : BOND_HEART_TIP_SUFFIX.sr)[index] || '';
      return 'Lv.' + BOND_HEART_LEVELS[index] + suffix;
    }
    function applyBondHeartTip() {
      if (bondView) {
        bondView.update({ heartTip });
        return;
      }
      document.querySelectorAll('#bd-hearts .bond-heart').forEach((btn) => {
        const idx = Number(btn.dataset.index);
        const active = idx === heartTip;
        btn.classList.toggle('is-tip-open', active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
      document.querySelectorAll('#bd-heart-tips .bond-heart-tip').forEach((el) => {
        el.hidden = Number(el.dataset.index) !== heartTip;
      });
    }
    /** 原版 toggle_heart_tip：先 click，再在 index 与 -1 间切换，只显示选中的里程碑文案。 */
    function toggleBondHeartTip(index) {
      if (window.GameAudio) window.GameAudio.sfx('ui'); // toggle_heart_tip 0xA943E4 +0x44
      heartTip = heartTip === index ? -1 : index;
      applyBondHeartTip();
    }
    // SoulBondController.gift_sprite (VA 0xA927B4) / docs/REVERSE.md §13.2.
    // 贴图缺失时保留 .gift-mark 首字圆形徽章兜底。
    const BOND_GIFT_SPRITES = [
      'YanZhi', 'YuHu', 'TianChiYuLu', 'ZhuLingDan', 'XiuXianYiWenLu',
      'GuYuanDan', 'YiQiCao', 'JuLingSan', 'item_9', 'BiWuHan',
      'item_11', 'item_12', 'item_13', 'item_14',
    ];
    function bondGiftSprite(giftId) {
      const idx = Number(giftId) - 1;
      if (!Number.isInteger(idx) || idx < 0 || idx >= BOND_GIFT_SPRITES.length) return '';
      return 'assets/l159/' + BOND_GIFT_SPRITES[idx] + '.png';
    }
    function bondGiftIconVar(giftId) {
      const url = bondGiftSprite(giftId);
      return url ? 'url("' + url + '")' : 'none';
    }

    /** 先读 localStorage 那份，保证 Meta.data 永远可用；再处理每日重置 */
    function loadMeta() {
      Meta.load();
      Meta.refreshDaily();
    }

    /* ---------------- 经验雨 ---------------- */

    function stopAwardTick() {
      if (awardTickTimer) {
        window.clearInterval(awardTickTimer);
        awardTickTimer = null;
      }
    }

    // ADR-0101：award_exp_flow 分步入账计时器（原版 1.0s 等待 + 0.1s×5 段 + 第 6 次 rem）；
    // ?fast=1 仅浏览器测试把模拟时间压缩 100 倍。
    function stopAwardFlowTick() {
      if (awardFlowTimer) {
        window.clearInterval(awardFlowTimer);
        awardFlowTimer = null;
      }
    }

    function ensureAwardFlowTick() {
      if (awardFlowTimer) return;
      awardFlowTimer = window.setInterval(() => {
        const st = Meta.awardFlowState && Meta.awardFlowState();
        if (!st || !st.flowing) { stopAwardFlowTick(); return; }
        const res = Meta.tickAwardFlow((AWARD_TICK_MS / 1000) * (META_FAST ? 100 : 1));
        if (res && res.changed) {
          renderAwardRain();
          renderStrengthen();
        }
      }, AWARD_TICK_MS);
    }

    function syncAwardFlowTick() {
      const st = Meta.awardFlowState && Meta.awardFlowState();
      if (st && st.flowing) ensureAwardFlowTick();
      else stopAwardFlowTick();
    }

    function ensureAwardTick() {
      if (awardTickTimer) return;
      awardTickTimer = window.setInterval(() => {
        const activeScreen = document.querySelector('.screen.active');
        if (!activeScreen || activeScreen.id !== 'screen-strengthen') { stopAwardTick(); return; }
        const st = Meta.awardRainState && Meta.awardRainState();
        if (!st || !st.active) { stopAwardTick(); return; }
        if (!st.balls.some((b) => !b.spawned && !b.collected)) { stopAwardTick(); return; }
        // 100ms 真实时间推进 0.1s；?fast=1 仅浏览器回归测试把模拟时间压缩 100 倍。
        const changed = Meta.tickAwardRain((AWARD_TICK_MS / 1000) * (META_FAST ? 100 : 1));
        if (changed) renderAwardRain();
      }, AWARD_TICK_MS);
    }

    function spawnAwardGainFx(value, rect) {
      if (!rect || !document.body) return;
      const fx = document.createElement('div');
      fx.className = 'award-gain-fx';
      fx.textContent = '+' + value;
      fx.style.left = Math.round(rect.left + rect.width / 2) + 'px';
      fx.style.top = Math.round(rect.top) + 'px';
      document.body.appendChild(fx);
      window.setTimeout(() => { if (fx.parentNode) fx.parentNode.removeChild(fx); }, 700);
    }

    /** 经验雨球：外层 button 由 strengthen-fx.js 做贝塞尔位移；内层 .award-orb 做 AwardPulse。 */
    function createAwardBall(ball) {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'award-drop ' + (ball.gold ? 'gold ' : 'white ') + ball.side;
      el.dataset.ballId = String(ball.id);
      el.dataset.exp = String(ball.value);
      el.innerHTML = '<span class="award-orb" aria-hidden="true"></span><span class="award-val">+' +
        escapeHtml(String(ball.value)) + '</span>';
      el.addEventListener('click', () => {
        const rect = el.getBoundingClientRect();
        const result = Meta.collectAward(ball.id);
        if (!result.ok) return;
        window.__lastAwardCollect = result.value;
        el.classList.add('collected');
        renderAwardRain();
        renderStrengthen();
        spawnAwardGainFx(result.value, rect);
      });
      return el;
    }

    /**
     * 按球 id 的差量更新：保留已存在的球（避免每 100ms 整块重建导致飞行重置），
     * 只追加新出现的球、删除已收集/消失的球。新球创建时注册一次贝塞尔飞行。
     */
    function syncAwardBalls(wanted) {
      const stage = $('#award-stage');
      if (!stage) return;
      const wantedIds = {};
      for (const ball of wanted) wantedIds[String(ball.id)] = true;
      Array.prototype.slice.call(stage.children).forEach((el) => {
        if (!wantedIds[el.dataset.ballId] && el.parentNode) el.parentNode.removeChild(el);
      });
      for (const ball of wanted) {
        let el = stage.querySelector('[data-ball-id="' + ball.id + '"]');
        if (!el) {
          el = createAwardBall(ball);
          stage.appendChild(el);
        }
        // 舞台隐藏（display:none）时拿不到布局尺寸；等下次可见的 render 再注册飞行。
        if (!el._fxFlight && FX && FX.startAwardFlight) {
          const stageRect = stage.getBoundingClientRect();
          if (stageRect.width > 0 && stageRect.height > 0) {
            FX.startAwardFlight(el, {
              side: ball.side,
              ballId: ball.id,
              stageWidth: stageRect.width,
              stageHeight: stageRect.height,
            });
          }
        }
      }
    }

    function awardSnapshot() {
      const state = Meta.awardRainState && Meta.awardRainState();
      if (!state || !state.balls.length) {
        return {
          hasRain: false,
          active: false,
          balls: [],
          props: { awardVisible: false, awardStatus: '待收集', awardStartText: '开始收集', awardStartHidden: false },
        };
      }
      const statusText = state.active
        ? `剩余 ${state.remaining} 颗 · 已出现 ${state.spawnedRemaining} · 已收集 +${state.collected}`
        : (state.remaining ? `待收集 ${state.remaining} 颗 · 本轮 +${state.collected}` : `已收集全部 · +${state.collected}`);
      return {
        hasRain: true,
        active: !!state.active,
        balls: state.balls.filter((b) => b.spawned && !b.collected),
        props: {
          awardVisible: true,
          awardStatus: statusText,
          awardStartText: state.collected ? '继续收集' : '开始收集',
          awardStartHidden: state.active || state.remaining === 0,
        },
      };
    }

    function applyAwardSnapshot(snap) {
      const stage = $('#award-stage');
      if (!snap.hasRain) {
        if (stage) stage.textContent = '';
        stopAwardTick();
        return;
      }
      if (stage) syncAwardBalls(snap.balls);
      if (!snap.active) { stopAwardTick(); return; }
      ensureAwardTick();
    }

    function renderAwardRain() {
      if (strengthenView) {
        // 组件模式：只更新奖励面板 props + 非托管球容器（#award-stage 子节点由 syncAwardBalls 管理）。
        const snap = awardSnapshot();
        strengthenView.update(snap.props);
        applyAwardSnapshot(snap);
        return;
      }
      const panel = $('#award-panel');
      const stage = $('#award-stage');
      const status = $('#award-status');
      const start = $('#btn-award-start');
      if (!panel || !stage || !status || !start) return;
      const state = Meta.awardRainState && Meta.awardRainState();
      if (!state || !state.balls.length) {
        panel.hidden = true;
        stage.textContent = '';
        stopAwardTick();
        return;
      }
      panel.hidden = false;
      status.textContent = state.active
        ? `剩余 ${state.remaining} 颗 · 已出现 ${state.spawnedRemaining} · 已收集 +${state.collected}`
        : (state.remaining ? `待收集 ${state.remaining} 颗 · 本轮 +${state.collected}` : `已收集全部 · +${state.collected}`);
      start.hidden = state.active || state.remaining === 0;
      start.textContent = state.collected ? '继续收集' : '开始收集';
      syncAwardBalls(state.balls.filter((b) => b.spawned && !b.collected));
      if (!state.active) { stopAwardTick(); return; }
      ensureAwardTick();
    }

    /* ---------------- 灵魂强化 ---------------- */

    function renderStrengthen() {
      const d = Meta.data || {};
      if (strengthenView) {
        // 组件模式：整屏数据更新（app/ui/strengthen-screen.js），DOM 契约不变。
        const need = Math.max(1, Meta.levelExp());
        const floatRows = (FX && FX.FLOAT) || [];
        const rows = Meta.ATTR_FIELDS.map((f, i) => {
          const fl = floatRows[i];
          return {
            field: f,
            label: Meta.ATTR_LABEL[f],
            value: d[f],
            disabled: (Number(d.attribute) || 0) < 1,
            floatAmp: fl ? fl.cssAmplitude : null,
            floatDur: fl ? Number((fl.duration * 2).toFixed(1)) : null,
          };
        });
        const snap = awardSnapshot();
        strengthenView.update(Object.assign({
          level: d.level,
          unexp: d.unExperience,
          progressText: d.useProgressExp + ' / ' + need,
          progressMax: need,
          progressValue: Math.max(0, Math.min(need, Number(d.useProgressExp) || 0)),
          points: d.attribute,
          reset: d.resetUnmber,
          resetTip: strengthenResetTip,
          rows,
        }, snap.props));
        applyAwardSnapshot(snap);
        syncAwardFlowTick();
        return;
      }
      $('#st-level').textContent = d.level;
      $('#st-unexp').textContent = d.unExperience;
      $('#st-progress').textContent = d.useProgressExp + ' / ' + Meta.levelExp();
      $('#st-points').textContent = d.attribute;
      $('#st-reset').textContent = d.resetUnmber;
      const need = Math.max(1, Meta.levelExp());
      const bar = $('#st-progress-bar');
      if (bar) {
        bar.max = need;
        bar.value = Math.max(0, Math.min(need, Number(d.useProgressExp) || 0));
      }
      const resetTip = $('#st-reset-tip');
      if (resetTip && !resetTipTimer) resetTip.textContent = strengthenResetTip;
      const box = $('#st-attrs');
      box.innerHTML = '';
      const floatRows = (FX && FX.FLOAT) || [];
      for (let i = 0; i < Meta.ATTR_FIELDS.length; i++) {
        const f = Meta.ATTR_FIELDS[i];
        const fl = floatRows[i];
        // start_float / float_loop / float_step（0xA95F50）：四属性按钮线性上下浮动；
        // 周期 = 2×duration（起点→终点→起点），网页把幅度缩到「＋」字形上。
        const floatStyle = fl
          ? ' style="--st-float-amp:' + fl.cssAmplitude + 'px;--st-float-dur:' + (fl.duration * 2).toFixed(1) + 's"'
          : '';
        const row = document.createElement('div');
        row.className = 'attr-row st-attr-row st-' + f;
        row.dataset.f = f;
        row.innerHTML = '<span class="name">' + Meta.ATTR_LABEL[f] + '</span><span></span>' +
          '<span class="val">' + d[f] + '</span>' +
          '<button data-f="' + f + '"' + (d.attribute < 1 ? ' disabled' : '') +
          '><span class="attr-plus"' + floatStyle + '>＋</span></button>';
        box.appendChild(row);
      }
      box.querySelectorAll('button[data-f]').forEach((b) => {
        b.addEventListener('click', () => { Meta.addPoint(b.dataset.f); renderStrengthen(); });
      });
      renderAwardRain();
      syncAwardFlowTick();
    }

    /* ---------------- 灵魂羁绊 ---------------- */

    function bondRichText(raw) {
      return escapeHtml(String(raw || ''))
        .replace(/&lt;color=#([0-9a-fA-F]{3,8})&gt;/g, '<span style="color:#$1">')
        .replace(/&lt;\/color&gt;/g, '</span>');
    }

    function setBondTalkText(role, weekday, dayOffset) {
      const raw = Meta.talkFor(bondRole, role.level, weekday, dayOffset);
      bondTalkHtml = raw ? '「' + bondRichText(raw) + '」' : '';
      if (bondView) {
        bondView.update({ talkHtml: bondTalkHtml });
        return;
      }
      const talkEl = $('#bd-talk');
      if (!talkEl) return;
      talkEl.innerHTML = bondTalkHtml;
    }

    function showBondTalk() {
      bondTalkVisible = true;
      if (bondView) {
        bondView.update({ talkVisible: true });
        return;
      }
      const talkEl = $('#bd-talk');
      if (talkEl) talkEl.hidden = false;
    }

    function hideBondTalk() {
      bondTalkVisible = false;
      if (bondView) {
        bondView.update({ talkVisible: false });
        return;
      }
      const talkEl = $('#bd-talk');
      if (talkEl) talkEl.hidden = true;
    }

    function stopBondTalkHide() {
      if (talkHideTimer) {
        window.clearTimeout(talkHideTimer);
        talkHideTimer = 0;
      }
    }

    /**
     * SoulBondController.refresh：只把 talk_text 预填成 day_offset=0 的内容；
     * talk_root 在 OnEnable / switch_role 时隐藏，等真正点「聊天」才显示。
     */
    function renderBondTalk(role, weekday) {
      setBondTalkText(role, weekday, 0);
    }

    /**
     * SoulBondController.refresh_talk（VA 0xA93A34）：
     * 先取当前 talk_cycle 调 talk_for，再 talk_cycle++；显示 talk_root，
     * 停止旧协程并启动 hide_talk(5.0f)，同时播放 Spine play_talk。原版在这里
     * 还会写 set_status(空串) 和 AudioManager.click（按钮的统一 click 音效已覆盖）。
     */
    function refreshBondTalk() {
      const role = Meta.role(bondRole) || Meta.role(0);
      if (!role) return;
      setBondTalkText(role, new Date().getDay(), talkCycle);
      talkCycle += 1;
      showBondTalk();
      stopBondTalkHide();
      if (window.GameAudio) window.GameAudio.sfx('ui'); // SoulBondController.refresh_talk 0xA93A34 +0x1B0
      talkHideTimer = window.setTimeout(() => {
        talkHideTimer = 0;
        hideBondTalk();
      }, BOND_TALK_HIDE_MS);
      if (window.SpineView && window.SpineView.playTalk) window.SpineView.playTalk(bondRole);
      setStatus('');
    }

    function renderGiftGrid(role, weekday, unlocked) {
      const box = $('#bd-gifts');
      if (!box) return;
      box.innerHTML = '';
      const atMax = role.level >= 20;
      for (const g of Meta.GIFTS) {
        const exp = Meta.giftExp(g, weekday);
        const bonus = Meta.bonusToday ? Meta.bonusToday(g, weekday) : false;
        const soldOut = role.giftNumber <= 0 || atMax || (bondRole === 1 && !unlocked);
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'talent-card gift-card' + (soldOut ? ' is-soldout' : '');
        const mark = String(g.name || '').slice(0, 1) || '礼';
        card.style.setProperty('--gift-icon', bondGiftIconVar(g.id));
        card.dataset.giftSprite = bondGiftSprite(g.id);
        // 原版 add_gift_cell：Name / 灵元 Price / Exp（+exp，bonus 时追加 +20% 并换色）。
        card.innerHTML =
          '<span class="gift-mark" aria-hidden="true">' + escapeHtml(mark) + '</span>' +
          '<b>' + escapeHtml(g.name) + '</b>' +
          '<span class="gift-price">灵元 ' + g.price + '</span>' +
          '<span class="gift-exp' + (bonus ? ' is-bonus' : '') + '">+' + exp + (bonus ? ' +20%' : '') + '</span>';
        card.dataset.giftId = String(g.id);
        card.dataset.giftName = g.name;
        card.title = g.name + '：灵元 ' + g.price + '，今日好感 +' + exp + (bonus ? '（+20%）' : '');
        card.addEventListener('click', () => {
          if (giftClickSuppressed) return;
          giveGift(g.id, bondRole);
        });
        box.appendChild(card);
      }
    }

    /** open_gift_panel（VA 0xA93D3C）：重建网格、显示面板并置于最前。 */
    function openGiftPanel() {
      if (giftPanelOpen) return;
      const role = Meta.role(bondRole) || Meta.role(0);
      if (!role) return;
      if (window.GameAudio) window.GameAudio.sfx('ui'); // SoulBondController.open_gift_panel 0xA93D3C
      renderGiftGrid(role, new Date().getDay(), Meta.ssrUnlocked());
      setGiftStatus('');
      giftPanelScrollY = window.scrollY || window.pageYOffset || 0;
      window.scrollTo(0, 0);
      document.documentElement.classList.add('gift-panel-open');
      document.body.classList.add('gift-panel-open');
      giftPanelOpen = true;
      if (bondView) {
        bondView.update({ giftPanelOpen: true });
      } else {
        const panel = $('#bd-gift-panel');
        if (panel) panel.hidden = false;
      }
    }

    /** close_gift_panel（VA 0xA93E68）：back 音效后隐藏面板；网页同时恢复滚动位置。 */
    function closeGiftPanel(options) {
      const o = options || {};
      if (!giftPanelOpen) return;
      if (!o.silent && window.GameAudio) window.GameAudio.sfx('back');
      cleanupGiftDrag();
      giftPanelOpen = false;
      if (bondView) {
        bondView.update({ giftPanelOpen: false });
      } else {
        const panel = $('#bd-gift-panel');
        if (panel) panel.hidden = true;
      }
      document.documentElement.classList.remove('gift-panel-open');
      document.body.classList.remove('gift-panel-open');
      if (o.restoreScroll !== false) {
        const y = giftPanelScrollY;
        giftPanelScrollY = 0;
        window.scrollTo(0, y);
      } else {
        giftPanelScrollY = 0;
      }
    }

    function renderBond() {
      if (Meta.normalize) Meta.normalize();
      const d = Meta.data;
      const weekday = new Date().getDay();
      const unlocked = Meta.ssrUnlocked();
      if (bondRole === 1 && !unlocked) bondRole = 0;
      const role = Meta.role(bondRole) || Meta.role(0);
      if (!role) return;
      const tier = Meta.bondTier(role.level);

      if (bondView) {
        // 组件模式：整屏数据更新（app/ui/bond-screen.js），保留全部 DOM 契约。
        const need = Meta.needNext(role);
        const bondTalents = Meta.bondTalents();
        const got = bondTalents.filter((t) => t.unlocked);
        const next = bondTalents.find((t) => !t.unlocked);
        const talentsText = (got.length ? got.map((t) => t.name.replace('羁绊天赋 · ', '')).join('、') : '无') +
          (next ? '（下一档 ' + (next.role === 0 ? 'SR' : 'SSR') + ' ' + next.need + ' 级）' : '');
        const rawTalk = Meta.talkFor(bondRole, role.level, weekday, 0);
        bondTalkHtml = rawTalk ? '「' + bondRichText(rawTalk) + '」' : '';
        bondView.update({
          bondRole,
          unlocked,
          roleLevel: role.level,
          heartTip,
          heartLevels: BOND_HEART_LEVELS.slice(),
          heartTipTexts: BOND_HEART_LEVELS.map((lv, index) => bondHeartTipText(bondRole, index)),
          currency: d.unExperience,
          avatarAlt: role.name + '（' + role.rank + '）',
          rankSrc: bondRole === 1 ? 'assets/l159/BaiLuozhuSSR.png' : 'assets/l159/BaiLuozhuSR.png',
          rankAlt: role.rank,
          nameText: role.name + '（' + role.rank + '）',
          tierText: ['陌生', '熟悉', '亲密', '挚爱'][tier] + '（' + tier + '）',
          progressText: need ? role.exp + ' / ' + need : '已满级',
          ssrText: unlocked ? '已解锁' : '未解锁（SR 等级 5 解锁）',
          giftCountText: '礼物次数：' + role.giftNumber + '/' + role.giftNumberMax,
          lockText: (bondRole === 1 && !unlocked) ? '白洛竹 SSR 尚未解锁（SR 好感 5 级解锁）' : '',
          bonusText: Meta.bonusText ? Meta.bonusText(weekday) : '',
          talentsText,
          talkHtml: bondTalkHtml,
          talkVisible: bondTalkVisible,
          statusText: bondStatusText,
          giftStatusText: bondGiftStatusText,
          giftPanelOpen,
          spineOn: bondSpineOn,
        });
        if (giftPanelOpen) renderGiftGrid(role, weekday, unlocked);
        return;
      }

      document.querySelectorAll('.bond-tab').forEach((tab) => {
        const active = Number(tab.dataset.role) === bondRole;
        tab.classList.toggle('is-active', active);
        tab.setAttribute('aria-selected', active ? 'true' : 'false');
        if (tab.dataset.role === '1') {
          tab.classList.toggle('is-locked', !unlocked);
          tab.textContent = '白洛竹 SSR' + (unlocked ? '' : ' 🔒');
        }
      });

      const avatar = $('#bd-avatar');
      if (avatar) avatar.alt = role.name + '（' + role.rank + '）';
      const rank = $('#bd-rank');
      if (rank) {
        rank.src = bondRole === 1 ? 'assets/l159/BaiLuozhuSSR.png' : 'assets/l159/BaiLuozhuSR.png';
        rank.alt = role.rank;
      }

      $('#bd-currency').textContent = d.unExperience;
      $('#bd-name').textContent = role.name + '（' + role.rank + '）';
      $('#bd-level').textContent = role.level;
      $('#bd-tier').textContent = ['陌生', '熟悉', '亲密', '挚爱'][tier] + '（' + tier + '）';
      const need = Meta.needNext(role);
      $('#bd-progress').textContent = need ? role.exp + ' / ' + need : '已满级';
      $('#bd-gift-count').textContent = '礼物次数：' + role.giftNumber + '/' + role.giftNumberMax;
      $('#bd-ssr').textContent = unlocked ? '已解锁' : '未解锁（SR 等级 5 解锁）';

      const lockEl = $('#bd-lock');
      if (lockEl) lockEl.textContent = (bondRole === 1 && !unlocked) ? '白洛竹 SSR 尚未解锁（SR 好感 5 级解锁）' : '';

      // 心形里程碑：5 / 15 / 20 级；点击切换对应 milestone_label（toggle_heart_tip）
      const heartsEl = $('#bd-hearts');
      if (heartsEl) {
        heartsEl.innerHTML = '';
        BOND_HEART_LEVELS.forEach((lv, index) => {
          const tipText = bondHeartTipText(bondRole, index);
          const heart = document.createElement('button');
          heart.type = 'button';
          heart.className = 'bond-heart' + (role.level >= lv ? ' is-on' : '');
          heart.textContent = '♥';
          heart.dataset.level = String(lv);
          heart.dataset.index = String(index);
          heart.title = tipText;
          heart.setAttribute('aria-label', tipText);
          heart.setAttribute('aria-pressed', heartTip === index ? 'true' : 'false');
          heart.addEventListener('click', () => toggleBondHeartTip(index));
          heartsEl.appendChild(heart);
        });
      }
      const heartTipsEl = $('#bd-heart-tips');
      if (heartTipsEl) {
        heartTipsEl.innerHTML = '';
        BOND_HEART_LEVELS.forEach((lv, index) => {
          const tip = document.createElement('span');
          tip.className = 'bond-heart-tip' + (role.level >= lv ? ' is-reached' : '');
          tip.dataset.index = String(index);
          tip.textContent = bondHeartTipText(bondRole, index);
          tip.hidden = heartTip !== index;
          heartTipsEl.appendChild(tip);
        });
      }

      // bonus_text：今日 +20% 的礼物名
      const bonusEl = $('#bd-bonus');
      if (bonusEl) bonusEl.textContent = Meta.bonusText ? Meta.bonusText(weekday) : '';

      // 羁绊天赋 89–93：档位到了就并进每一世的初始天赋 id 列表（apply_talents）
      const bondTalents = Meta.bondTalents();
      const got = bondTalents.filter((t) => t.unlocked);
      const next = bondTalents.find((t) => !t.unlocked);
      const talentsEl = $('#bd-talents');
      if (talentsEl) {
        talentsEl.textContent = (got.length ? got.map((t) => t.name.replace('羁绊天赋 · ', '')).join('、') : '无') +
          (next ? '（下一档 ' + (next.role === 0 ? 'SR' : 'SSR') + ' ' + next.need + ' 级）' : '');
      }

      renderBondTalk(role, weekday);

      const panel = $('#bd-gift-panel');
      if (panel && !panel.hidden) renderGiftGrid(role, weekday, unlocked);
    }

    function setStatus(text) {
      bondStatusText = text || '';
      if (bondView) {
        bondView.update({ statusText: bondStatusText });
        return;
      }
      const main = $('#bd-status');
      if (main) main.textContent = text;
    }

    /** 礼物面板内的反馈行；与主页 status_text 分开，避免 SSR 锁定等主页提示串进面板。 */
    function setGiftStatus(text) {
      bondGiftStatusText = text || '';
      if (bondView) {
        bondView.update({ giftStatusText: bondGiftStatusText });
        return;
      }
      const gift = $('#bd-gift-status');
      if (gift) gift.textContent = text;
    }

    /** SoulBondController.send_gift（0xA93F04）的开始路径：点击与拖拽释放共用。 */
    function giveGift(giftId, roleId) {
      // 原版 send_gift 在拿到非空 gift 后先播 AudioManager.click，再校验/扣费。
      if (window.GameAudio) window.GameAudio.sfx('ui');
      const r = Meta.sendGift(Number(giftId), roleId);
      renderBond();  // send_gift 成功后调用 refresh()：礼物次数/心/进度/预填对话都会刷新
      setStatus(r.msg);
      setGiftStatus(r.msg);
      if (r.ok && r.ups >= 1 && window.GameAudio) window.GameAudio.sfx('upgrade');
      if (r.ok && window.SpineView && window.SpineView.playGift) window.SpineView.playGift(roleId);
      return r;
    }

    function cleanupGiftDrag() {
      if (!giftDrag) return;
      if (giftDrag.ghost && giftDrag.ghost.parentNode) giftDrag.ghost.parentNode.removeChild(giftDrag.ghost);
      if (giftDrag.card) giftDrag.card.classList.remove('is-dragging');
      giftDrag = null;
    }

    function onGiftPointerDown(ev) {
      const card = ev.target && ev.target.closest ? ev.target.closest('#bd-gifts .gift-card') : null;
      if (!card || ev.button > 0) return;
      if (giftDrag) cleanupGiftDrag();
      giftDrag = {
        card,
        roleId: bondRole,
        giftId: Number(card.dataset.giftId),
        giftName: card.dataset.giftName || '',
        pointerId: ev.pointerId,
        startX: ev.clientX,
        startY: ev.clientY,
        active: false,
        armed: false,
        ghost: null,
      };
    }

    function onGiftPointerMove(ev) {
      if (!giftDrag || ev.pointerId !== giftDrag.pointerId) return;
      if (!giftDrag.active) {
        if (Math.hypot(ev.clientX - giftDrag.startX, ev.clientY - giftDrag.startY) < BOND_GIFT_DRAG_START_PX) return;
        giftDrag.active = true;
        giftDrag.card.classList.add('is-dragging');
        const ghost = document.createElement('div');
        ghost.className = 'gift-drag-ghost';
        ghost.style.setProperty('--gift-icon', bondGiftIconVar(giftDrag.giftId));
        ghost.textContent = '赠送 · ' + giftDrag.giftName;
        document.body.appendChild(ghost);
        giftDrag.ghost = ghost;
      }
      giftDrag.ghost.style.left = ev.clientX + 'px';
      giftDrag.ghost.style.top = ev.clientY + 'px';
      // Unity 的 y 从屏幕底部算起；浏览器 clientY 从顶部算起，所以等价于
      // clientY < innerHeight * (1 - 0.35) 才触发 on_drop（send_gift）。
      giftDrag.armed = ev.clientY < window.innerHeight * (1 - BOND_GIFT_DROP_BOTTOM_RATIO);
      giftDrag.ghost.classList.toggle('is-armed', giftDrag.armed);
      ev.preventDefault();
    }

    function onGiftPointerUp(ev) {
      if (!giftDrag || ev.pointerId !== giftDrag.pointerId) return;
      const d = giftDrag;
      const dropped = d.active && d.armed;
      cleanupGiftDrag();
      if (d.active) {
        giftClickSuppressed = true;
        window.setTimeout(() => { giftClickSuppressed = false; }, 0);
      }
      if (dropped) {
        // GiftDragItem.on_drop 也走 send_gift；click 音效由 giveGift 内部统一播放。
        giveGift(d.giftId, d.roleId);
      }
    }

    function onGiftPointerCancel(ev) {
      if (!giftDrag || ev.pointerId !== giftDrag.pointerId) return;
      cleanupGiftDrag();
    }

    /* ---------------- 过往人生 ---------------- */

    async function renderLifeHistory() {
      const panel = $('#life-history');
      const list = $('#life-history-list');
      if (!panel || !list || !Store || Store.backend !== 'sqlite' || !Store.lives) return;
      const lives = await Store.lives();
      if (!lives.length) { panel.hidden = true; return; }
      panel.hidden = false;
      list.innerHTML = lives.slice(0, 10).map((life) => {
        const worldLabel = WORLD_DATA[life.world] ? WORLD_DATA[life.world].label : life.world;
        return `<div class="life-row"><span>${escapeHtml(worldLabel)} · ${life.years || 0}岁</span>` +
          `<b>${life.events_played || 0}条 · +${life.exp_gain || 0}</b></div>`;
      }).join('');
    }

    /**
     * 羁绊页的 Spine 立绘。懒加载 pixi（约 800 KB），第一次进这个页面才加载。
     * 失败就保持静态头像，不影响任何功能。
     */
    let spineTried = false;
    function mountBondSpine() {
      if (!window.SpineView) return;
      if (spineTried && window.SpineView.status === 'ready') return;
      spineTried = true;
      const stage = $('#bd-stage');
      if (!stage) return;
      window.SpineView.mount(stage).then((handle) => {
        if (!handle) {
          console.info('[spine] 立绘退回静态图：' + window.SpineView.lastError);
          return;
        }
        // SpineView.mount 会给 #bd-stage 加 spine-on 并追加 canvas；同步给组件避免后续重渲染丢 class。
        bondSpineOn = true;
        if (bondView) bondView.update({ spineOn: true });
        if (window.SpineView.playIdle) window.SpineView.playIdle(bondRole);
      }).catch((e) => {
        console.info('[spine] 立绘初始化异常：' + e.message);
      });
    }

    /* ---------------- 绑定 ---------------- */

    function showResetTip() {
      if (resetTipTimer) { window.clearTimeout(resetTipTimer); resetTipTimer = null; }
      strengthenResetTip = '今日重置次数已用完';
      if (strengthenView) {
        renderStrengthen();
      } else {
        const el = $('#st-reset-tip');
        if (el) el.textContent = strengthenResetTip;
      }
      resetTipTimer = window.setTimeout(() => {
        resetTipTimer = null;
        strengthenResetTip = '每天回复一点';
        if (strengthenView) {
          renderStrengthen();
        } else {
          const tip = $('#st-reset-tip');
          if (tip) tip.textContent = strengthenResetTip;
        }
      }, 1500);
    }

    /**
     * upgrade_once（0xA972A4）的网页触发：
     *   - unExperience < 1 直接返回（不播 absorb / fly）；
     *   - UpgradeButton.onPress == 0（单点，非长按连发）才 play_absorb()；
     *   - play_fly() 每次成功吸收都播（长按连发同样每 0.04s 一颗）。
     *   - 减少动态效果时，只更新等级与进度。
     * 返回是否仍有经验可继续长按连发。
     */
    function upgradeTick(isHold) {
      const before = Number(Meta.data && Meta.data.unExperience) || 0;
      Meta.upgradeOnce();
      const after = Number(Meta.data && Meta.data.unExperience) || 0;
      if (FX && before - after > 0 && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        if (!isHold) FX.playAbsorb();
        FX.playFly();
      }
      renderStrengthen();
      return !!(Meta.data && (Number(Meta.data.unExperience) || 0) >= 1);
    }

    /**
     * 回退（无 Preact 组件时）：ButtonLongPress（OnPointerDown 600ms 后 press）+
     * SoulStrengthenController.Update 的 0.04s 连发。单次点击走 onClick（upgrade_once 一次）；
     * 长按期间 onPress=true，不触发 onClick，只由 Update 连发。
     */
    function bindUpgradeLongPress() {
      const btn = $('#btn-upgrade');
      if (!btn) return;
      let holdTimer = 0;
      let repeatTimer = 0;
      let pressed = false;
      let held = false;
      let suppressClick = false;

      function stopTimers() {
        if (holdTimer) { window.clearTimeout(holdTimer); holdTimer = 0; }
        if (repeatTimer) { window.clearInterval(repeatTimer); repeatTimer = 0; }
      }
      function suppressNextClick() {
        suppressClick = true;
        window.setTimeout(() => { suppressClick = false; }, 0);
      }
      btn.addEventListener('pointerdown', (ev) => {
        if (ev.pointerType === 'mouse' && ev.button !== 0) return;
        stopTimers();
        pressed = true;
        held = false;
        suppressClick = false;
        holdTimer = window.setTimeout(() => {
          holdTimer = 0;
          if (!pressed) return;
          held = true;
          repeatTimer = window.setInterval(() => { if (!upgradeTick(true)) stopTimers(); }, UPGRADE_REPEAT_MS);
        }, UPGRADE_HOLD_MS);
      });
      btn.addEventListener('pointerup', () => {
        if (!pressed) return;
        pressed = false;
        const wasHeld = held;
        stopTimers();
        if (!wasHeld) upgradeTick(false);
        suppressNextClick();
      });
      function cancelPress() {
        if (!pressed && !holdTimer && !repeatTimer) return;
        pressed = false;
        stopTimers();
        suppressNextClick();
      }
      btn.addEventListener('pointerleave', cancelPress);
      btn.addEventListener('pointercancel', cancelPress);
      btn.addEventListener('click', () => {
        if (suppressClick) { suppressClick = false; return; }
        upgradeTick(false);
      });
    }

    function mountStrengthenView() {
      if (!StrengthenScreenFactory) return;
      const section = $('#screen-strengthen');
      if (!section) return;
      strengthenView = StrengthenScreenFactory(section, {
        onUpgradeTick: upgradeTick,
        onAddPoint: (f) => { Meta.addPoint(f); renderStrengthen(); },
        onAwardStart: () => { if (Meta.startAwardRain()) renderAwardRain(); },
        onReset: () => { if (!Meta.resetPoints()) showResetTip(); renderStrengthen(); },
        onBack: () => { if (FX) FX.reset(); show('home'); },
      }, {});
      renderStrengthen();
    }

    function switchBondRole(rid) {
      rid = Number(rid);
      if (rid === 1 && !Meta.ssrUnlocked()) {
        setStatus('白洛竹 SSR 尚未解锁（SR 好感 5 级解锁）');
        return;
      }
      if (window.GameAudio) window.GameAudio.sfx('ui'); // switch_role 0xA937CC +0x80
      bondRole = rid;
      heartTip = -1; // switch_role 0xA938A8：heart_tip = -1 并隐藏全部 milestone labels
      talkCycle = 0;
      // switch_role（0xA937CC）：停止 hide_talk、隐藏 talk_root、talk_cycle=0。
      stopBondTalkHide();
      hideBondTalk();
      renderBond();
      setStatus('');
      setGiftStatus('');
      if (window.SpineView && window.SpineView.playIdle) window.SpineView.playIdle(bondRole);
    }

    function mountBondView() {
      if (!BondScreenFactory) return;
      const section = $('#screen-bond');
      if (!section) return;
      bondView = BondScreenFactory(section, {
        onTab: switchBondRole,
        onHeartTip: toggleBondHeartTip,
        onTalk: refreshBondTalk,
        onGiftOpen: openGiftPanel,
        onGiftClose: () => closeGiftPanel(),
        onGiftBackdrop: () => { if (giftClickSuppressed) return; closeGiftPanel(); },
        onBack: () => { closeGiftPanel({ silent: true, restoreScroll: false }); show('home'); },
        onAnim: () => { if (window.SpineView) window.SpineView.next(); },
      }, {});
      renderBond();
    }

    function bind() {
      if (!strengthenView) {
        $('#btn-award-start').addEventListener('click', () => {
          if (Meta.startAwardRain()) renderAwardRain();
        });
      }
      $('#btn-strengthen').addEventListener('click', () => {
        if (FX) FX.reset();
        // 先切屏再渲染：renderAwardRain 需要 #award-stage 已有布局尺寸（否则飞行路径会落到 320px 兜底）。
        show('strengthen');
        renderStrengthen();
      });
      $('#btn-bond').addEventListener('click', () => {
        Meta.refreshDaily();
        // OnEnable 同时把 gift_panel 隐藏；这里静默关闭，避免面板仍留在别的屏幕上。
        closeGiftPanel({ silent: true, restoreScroll: false });
        // OnEnable（0xA8CA34）：talk_cycle=0、停止 hide_talk、talk_root 隐藏后再 refresh。
        talkCycle = 0;
        stopBondTalkHide();
        hideBondTalk();
        renderBond();
        show('bond');
        mountBondSpine();
        if (window.SpineView && window.SpineView.playIdle) window.SpineView.playIdle(bondRole);
      });
      if (!bondView) {
        document.querySelectorAll('.bond-tab').forEach((tab) => {
          tab.addEventListener('click', () => switchBondRole(Number(tab.dataset.role)));
        });
        const talkBtn = $('#bd-talk-btn');
        if (talkBtn) {
          talkBtn.addEventListener('click', () => refreshBondTalk());
        }
        const giftOpen = $('#bd-gift-open');
        if (giftOpen) giftOpen.addEventListener('click', openGiftPanel);
        const giftClose = $('#bd-gift-close');
        if (giftClose) giftClose.addEventListener('click', () => closeGiftPanel());
        const giftBackdrop = $('#bd-gift-backdrop');
        if (giftBackdrop) {
          giftBackdrop.addEventListener('click', () => {
            if (giftClickSuppressed) return;
            closeGiftPanel();
          });
        }
      }
      document.addEventListener('keydown', (ev) => {
        if (ev.key !== 'Escape') return;
        if (giftPanelOpen) {
          ev.preventDefault();
          closeGiftPanel();
        }
      });
      const giftBox = $('#bd-gifts');
      if (giftBox) {
        giftBox.addEventListener('pointerdown', onGiftPointerDown);
        // 拖拽结束后浏览器可能补一个 click；在委托层拦掉，避免这次拖拽被当成送礼。
        giftBox.addEventListener('click', (ev) => {
          if (!giftClickSuppressed) return;
          ev.preventDefault();
          ev.stopImmediatePropagation();
        }, true);
      }
      window.addEventListener('pointermove', onGiftPointerMove, { passive: false });
      window.addEventListener('pointerup', onGiftPointerUp);
      window.addEventListener('pointercancel', onGiftPointerCancel);
      if (!strengthenView) {
        $('#btn-st-back').addEventListener('click', () => {
          if (FX) FX.reset();
          show('home');
        });
      }
      $('#btn-giftcode').addEventListener('click', () => {
        if (giftCloseTimer) { window.clearTimeout(giftCloseTimer); giftCloseTimer = null; }
        const box = $('#gift-result');
        if (box) {
          box.textContent = '';
          delete box.dataset.result;
        }
        show('giftcode');
      });
      $('#btn-gift-back').addEventListener('click', () => {
        if (giftCloseTimer) { window.clearTimeout(giftCloseTimer); giftCloseTimer = null; }
        show('home');
      });
      $('#gift-form').addEventListener('submit', (event) => {
        event.preventDefault();
        const input = $('#gift-input');
        const r = Meta.redeemCode(input.value);
        const box = $('#gift-result');
        if (box) {
          box.dataset.result = r.ok ? 'success' : 'error';
          box.textContent = r.msg;
        }
        if (r.ok) {
          input.value = '';
          renderStrengthen();
          // GiftCodeController.close_after_delay：成功后延时自动关闭
          if (giftCloseTimer) window.clearTimeout(giftCloseTimer);
          giftCloseTimer = window.setTimeout(() => {
            giftCloseTimer = null;
            const active = document.querySelector('.screen.active');
            if (active && active.id === 'screen-giftcode') show('home');
          }, 2000);
        }
      });
      if (!bondView) {
        $('#btn-bd-back').addEventListener('click', () => {
          closeGiftPanel({ silent: true, restoreScroll: false });
          show('home');
        });
        $('#bd-anim').addEventListener('click', () => { if (window.SpineView) window.SpineView.next(); });
      }
      if (!strengthenView) {
        bindUpgradeLongPress();
        $('#btn-st-reset').addEventListener('click', () => {
          if (!Meta.resetPoints()) showResetTip();
          renderStrengthen();
        });
      }
    }

    function init() {
      loadMeta();
      mountStrengthenView();
      mountBondView();
      bind();
    }

    return {
      init,
      renderAwardRain,
      renderStrengthen,
      renderBond,
      renderLifeHistory,
      mountBondSpine,
    };
  }

  window.AppMetaUI = { create };
})();
