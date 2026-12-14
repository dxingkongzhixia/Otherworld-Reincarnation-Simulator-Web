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

    /** 先读 localStorage 那份，保证 Meta.data 永远可用；再处理每日重置 */
    function loadMeta() {
      Meta.load();
      Meta.refreshDaily();
    }

    /* ---------------- 经验雨 ---------------- */

    function renderAwardRain() {
      const panel = $('#award-panel');
      const stage = $('#award-stage');
      const status = $('#award-status');
      const start = $('#btn-award-start');
      if (!panel || !stage || !status || !start) return;
      const state = Meta.awardRainState && Meta.awardRainState();
      if (!state || !state.balls.length) { panel.hidden = true; return; }
      panel.hidden = false;
      stage.innerHTML = '';
      status.textContent = state.active
        ? `剩余 ${state.remaining} 颗 · 已收集 +${state.collected}`
        : (state.remaining ? `待收集 ${state.remaining} 颗 · 本轮 +${state.collected}` : `已收集全部 · +${state.collected}`);
      start.hidden = state.active || state.remaining === 0;
      start.textContent = state.collected ? '继续收集' : '开始收集';
      if (!state.active) return;
      state.balls.filter((b) => !b.collected).forEach((ball, i) => {
        const el = document.createElement('button');
        el.type = 'button';
        el.className = 'award-drop ' + (ball.gold ? 'gold ' : 'white ') + ball.side;
        el.dataset.ballId = String(ball.id);
        el.dataset.exp = String(ball.value);
        el.style.setProperty('--top', (8 + ((i * 37) % 140)) + 'px');
        el.textContent = '+' + ball.value;
        el.addEventListener('click', () => {
          el.classList.add('collected');
          const result = Meta.collectAward(ball.id);
          if (result.ok) {
            window.__lastAwardCollect = result.value;
            renderAwardRain();
            renderStrengthen();
          }
        });
        stage.appendChild(el);
      });
    }

    /* ---------------- 灵魂强化 ---------------- */

    function renderStrengthen() {
      const d = Meta.data;
      $('#st-level').textContent = d.level;
      $('#st-unexp').textContent = d.unExperience;
      $('#st-progress').textContent = d.useProgressExp + ' / ' + Meta.levelExp();
      $('#st-points').textContent = d.attribute;
      $('#st-reset').textContent = d.resetUnmber;
      const box = $('#st-attrs');
      box.innerHTML = '';
      for (const f of Meta.ATTR_FIELDS) {
        const row = document.createElement('div');
        row.className = 'attr-row';
        row.innerHTML = '<span class="name">' + Meta.ATTR_LABEL[f] + '</span><span></span>' +
          '<span class="val">' + d[f] + '</span>' +
          '<button data-f="' + f + '" data-sfx="attr"' + (d.attribute < 1 ? ' disabled' : '') + '>＋</button>';
        box.appendChild(row);
      }
      box.querySelectorAll('button[data-f]').forEach((b) => {
        b.addEventListener('click', () => { Meta.addPoint(b.dataset.f); renderStrengthen(); });
      });
      renderAwardRain();
    }

    /* ---------------- 灵魂羁绊 ---------------- */

    function renderBond() {
      const d = Meta.data;
      const sr = Meta.role(0);
      const tier = Meta.bondTier(sr.level);
      const weekday = new Date().getDay();

      $('#bd-currency').textContent = d.unExperience;
      $('#bd-name').textContent = sr.name + '（SR）';
      $('#bd-level').textContent = sr.level;
      $('#bd-tier').textContent = ['陌生', '熟悉', '亲密', '挚爱'][tier] + '（' + tier + '）';
      const need = Meta.needNext(sr);
      $('#bd-progress').textContent = need ? sr.exp + ' / ' + need : '已满级';
      $('#bd-ssr').textContent = Meta.ssrUnlocked() ? '已解锁' : '未解锁（SR 等级 5 解锁）';

      // 羁绊天赋 89–93：档位到了就并进每一世的初始天赋 id 列表（apply_talents）
      const bondTalents = Meta.bondTalents();
      const got = bondTalents.filter((t) => t.unlocked);
      const next = bondTalents.find((t) => !t.unlocked);
      const talentsEl = $('#bd-talents');
      if (talentsEl) {
        talentsEl.textContent = (got.length ? got.map((t) => t.name.replace('羁绊天赋 · ', '')).join('、') : '无') +
          (next ? '（下一档 ' + (next.role === 0 ? 'SR' : 'SSR') + ' ' + next.need + ' 级）' : '');
      }

      const talkEl = $('#bd-talk');
      if (talkEl) talkEl.textContent = '「' + Meta.talkFor(sr.level, weekday) + '」';

      const box = $('#bd-gifts');
      box.innerHTML = '';
      for (const g of Meta.GIFTS) {
        const exp = Meta.giftExp(g, weekday);
        const card = document.createElement('button');
        card.className = 'talent-card gift-card';
        const soldOut = d.giftsToday >= sr.giftMax;
        card.innerHTML = '<b>' + g.name + '</b><p>' + g.price + ' 灵元 · 今日好感 +' + exp +
          (soldOut ? ' · 次数已用完' : '') + '</p>';
        card.addEventListener('click', () => {
          const r = Meta.sendGift(g.id);
          renderBond();
          setStatus(r.msg);
        });
        box.appendChild(card);
      }
      const status = document.createElement('p');
      status.id = 'bd-status';
      status.className = 'bond-status';
      box.appendChild(status);
    }

    function setStatus(text) {
      const el = $('#bd-status');
      if (el) el.textContent = text;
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
        if (!handle) console.info('[spine] 立绘退回静态图：' + window.SpineView.lastError);
      }).catch((e) => {
        console.info('[spine] 立绘初始化异常：' + e.message);
      });
    }

    /* ---------------- 绑定 ---------------- */

    function bind() {
      $('#btn-award-start').addEventListener('click', () => {
        if (Meta.startAwardRain()) renderAwardRain();
      });
      $('#btn-strengthen').addEventListener('click', () => { renderStrengthen(); show('strengthen'); });
      $('#btn-bond').addEventListener('click', () => { renderBond(); show('bond'); mountBondSpine(); });
      $('#btn-st-back').dataset.sfx = 'back';
      $('#btn-st-back').addEventListener('click', () => show('home'));
      $('#btn-giftcode').addEventListener('click', () => {
        const box = $('#gift-result');
        if (box) box.textContent = '';
        show('giftcode');
      });
      $('#btn-gift-back').dataset.sfx = 'back';
      $('#btn-gift-back').addEventListener('click', () => show('home'));
      $('#btn-gift-send').addEventListener('click', () => {
        const input = $('#gift-input');
        const r = Meta.redeemCode(input.value);
        const box = $('#gift-result');
        if (box) box.textContent = r.msg;
        if (r.ok) { input.value = ''; renderStrengthen(); }
      });
      $('#btn-bd-back').dataset.sfx = 'back';
      $('#btn-bd-back').addEventListener('click', () => show('home'));
      $('#btn-upgrade').dataset.sfx = 'upgrade';
      $('#btn-upgrade').addEventListener('click', () => { Meta.upgradeOnce(); renderStrengthen(); });
      $('#btn-st-reset').addEventListener('click', () => { Meta.resetPoints(); renderStrengthen(); });
      $('#bd-anim').addEventListener('click', () => { if (window.SpineView) window.SpineView.next(); });
    }

    function init() {
      loadMeta();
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
