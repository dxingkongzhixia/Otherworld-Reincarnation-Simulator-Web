/* ADR-0125 M3 example: custom flow (the runtime drives its own game loop/UI inside
 * the opaque-origin sandbox iframe). It draws its own DOM under ctx.root, emits
 * run.update notifications and awaits host-acked run.checkpoint / run.finish.
 * Permissions: content:worlds, world:runtime, write:ui, storage (network and
 * read:session are intentionally NOT declared so the permission probe buttons show
 * the host rejecting them).
 */
(() => {
  const sdk = window.IsekaiWorldSDK;
  if (!sdk) throw new Error('IsekaiWorldSDK missing');

  const WORLD_NAME = '纸灯客栈';
  let state = null;
  let ctxRef = null;
  let ui = null;
  let statusText = '尚未保存';
  let busy = false;

  function clone(v) { return JSON.parse(JSON.stringify(v)); }
  function fresh(seed) {
    return {
      version: 1, seed: Number.isInteger(seed) ? seed : 0, day: 1, coins: 8, lamps: 1,
      finished: false, reason: '',
      history: [{ year: 1, content: '你接手了一间亮着纸灯的客栈。先做一天工，或者蒸一笼纸灯再歇业。' }],
    };
  }
  function addHistory(content) {
    state.history.push({ year: state.day, content });
    if (state.history.length > 60) state.history = state.history.slice(-60);
  }

  function view(ctx) {
    const log = state.history.map((h, i) => ({
      seq: i, year: h.year, eventId: 'inn:' + i, content: h.content,
    }));
    if (log.length) log[log.length - 1].current = true;
    const finished = !!state.finished;
    return {
      phase: finished ? 'ended' : 'playing',
      world: { id: ctx.world.id, name: WORLD_NAME },
      year: state.day,
      eventsPlayed: state.history.length,
      finished,
      reason: finished ? (state.reason || '客栈打烊') : '',
      attrs: [
        { key: 'coins', label: '金币', value: state.coins },
        { key: 'lamps', label: '纸灯', value: state.lamps },
      ],
      resources: [],
      hud: { attrs: ['coins', 'lamps'], resources: [] },
      log,
      controls: { canProceed: false, choices: [], canGiveUp: !finished },
      uiMode: 'custom',
    };
  }

  function checkpointSummary(ctx) {
    const v = view(ctx);
    return { year: v.year, eventsPlayed: v.eventsPlayed, reason: v.reason || '经营中', label: `${WORLD_NAME} · 第 ${state.day} 天` };
  }

  function finishSummary(ctx) {
    return sdk.flow.finishSummary(view(ctx), {
      seed: state.seed,
      talents: [],
      summaryText: [
        state.history.length ? state.history[state.history.length - 1].content : '',
        `客栈经营了 ${state.day} 天，留下 ${state.coins} 枚金币和 ${state.lamps} 盏纸灯。`,
        `经历 ${state.history.length} 条记录 · 种子 ${state.seed}`,
      ].join('\n'),
    });
  }

  function setStatus(text) {
    statusText = text;
    if (ui && ui.status) ui.status.textContent = text;
  }

  function redraw() {
    if (!ui || !state) return;
    ui.stats.textContent = `第 ${state.day} 天 · 金币 ${state.coins} · 纸灯 ${state.lamps}`;
    ui.log.textContent = state.history.length ? state.history[state.history.length - 1].content : '';
    ui.status.textContent = statusText;
    const locked = busy || state.finished;
    ui.work.disabled = locked;
    ui.rest.disabled = locked;
    ui.finish.disabled = locked;
    ui.home.disabled = busy;
    ui.giveup.disabled = busy;
  }

  function buildDom(root, ctx) {
    ui = {};
    root.innerHTML = '';
    const wrap = sdk.ui.el('div', {
      style: {
        minHeight: '100vh', boxSizing: 'border-box', padding: '22px 18px 26px',
        fontFamily: '"Microsoft YaHei","PingFang SC",system-ui,sans-serif',
        color: '#f4e9d0', background: 'radial-gradient(ellipse at 50% 0%, #3a2a4a 0%, #171326 62%, #0d0b18 100%)',
      },
    });
    const badge = sdk.ui.el('div', { style: { fontSize: '12px', letterSpacing: '2px', color: '#e3b873' } }, '插件世界 · 自绘界面（custom / custom）');
    const title = sdk.ui.el('h1', { style: { margin: '8px 0 4px', fontSize: '26px', color: '#ffe2a8' } }, WORLD_NAME);
    const sub = sdk.ui.el('p', { style: { margin: '0 0 16px', fontSize: '13px', color: '#c9bce0' } }, '一间只点纸灯的小客栈。每一步都会请宿主确认保存。');
    const panel = sdk.ui.el('div', {
      style: {
        background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(227,184,115,0.4)',
        borderRadius: '14px', padding: '16px', boxShadow: '0 8px 28px rgba(0,0,0,0.3)',
      },
    });
    ui.stats = sdk.ui.el('div', { id: 'inn-stats', style: { fontSize: '17px', fontWeight: '700', color: '#ffe8bb' } });
    ui.log = sdk.ui.el('p', { id: 'inn-log', style: { minHeight: '48px', lineHeight: '1.7', fontSize: '14px', color: '#ece3d0' } });
    const actions = sdk.ui.el('div', { id: 'inn-actions', style: { display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '10px' } });
    const button = (id, label, handler, primary) => sdk.ui.el('button', {
      id, type: 'button', onClick: handler,
      style: {
        padding: '9px 13px', borderRadius: '999px', cursor: 'pointer', fontSize: '13px',
        border: primary ? '1px solid #e3b873' : '1px solid rgba(227,184,115,0.45)',
        background: primary ? '#6a4d23' : 'rgba(58,49,88,0.9)', color: '#f7efdf',
      },
    }, label);
    ui.work = button('act-work', '做工赚 3 金币', () => act('work'), true);
    ui.rest = button('act-rest', '歇业：花 1 金币添一盏纸灯', () => act('rest'));
    ui.finish = button('act-finish', '结束旅程并记入人生流水', () => act('finish'), true);
    ui.home = button('act-home', '回主页（保留本局）', () => leave('home'));
    ui.giveup = button('act-giveup', '放弃并离开', () => leave('give-up'));
    actions.appendChild(ui.work); actions.appendChild(ui.rest); actions.appendChild(ui.finish);
    actions.appendChild(ui.home); actions.appendChild(ui.giveup);
    ui.status = sdk.ui.el('div', { id: 'inn-status', role: 'status', 'aria-live': 'polite', style: { marginTop: '12px', fontSize: '12px', color: '#d8c69a' } }, statusText);
    const permBox = sdk.ui.el('div', { style: { marginTop: '18px', paddingTop: '12px', borderTop: '1px dashed rgba(227,184,115,0.3)', fontSize: '12px', color: '#b9aed0' } });
    permBox.appendChild(sdk.ui.el('div', null, '权限自检（本示例未申请网络与元进度能力，宿主应拒绝）：'));
    const probeRow = sdk.ui.el('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '8px' } });
    const probeNet = button('probe-net', '尝试联网', () => probe('net'));
    const probeMeta = button('probe-meta', '尝试读取元进度', () => probe('meta'));
    probeRow.appendChild(probeNet); probeRow.appendChild(probeMeta);
    const probeResult = sdk.ui.el('div', { id: 'inn-perm-result', style: { marginTop: '8px', wordBreak: 'break-all' } }, '（未测试）');
    permBox.appendChild(probeRow); permBox.appendChild(probeResult);
    panel.appendChild(ui.stats); panel.appendChild(ui.log); panel.appendChild(actions); panel.appendChild(ui.status);
    wrap.appendChild(badge); wrap.appendChild(title); wrap.appendChild(sub); wrap.appendChild(panel); wrap.appendChild(permBox);
    root.appendChild(wrap);
    ui.probeResult = probeResult;
    redraw();
  }

  async function persist(ctx, summary) {
    const snapshot = clone(state);
    ctx.run.update({ view: view(ctx), summary, snapshot });
    redraw();
    await ctx.run.checkpoint(snapshot, summary);
  }

  async function act(kind) {
    if (busy || !state || state.finished || !ctxRef) return;
    const ctx = ctxRef;
    busy = true;
    redraw();
    try {
      if (kind === 'work') {
        setStatus('正在做工…');
        state.day += 1;
        state.coins += 3;
        addHistory('你擦净柜台、烧好热水，又迎了几位夜归的客人，赚到 3 枚金币。');
        await persist(ctx, checkpointSummary(ctx));
      try { await ctx.host.storageSet('bestDay', { day: state.day, coins: state.coins }); } catch (e) { /* optional */ }
      // Shared with the M5 UI slot widgets: a plain ui/*.html iframe can read this.
      try { await ctx.host.storageSet('innCorner', { day: state.day, coins: state.coins, lamps: state.lamps, note: '客栈近况' }); } catch (e) { /* optional */ }
      try { await ctx.host.notify(`纸灯客栈：第 ${state.day} 天，金币 ${state.coins}。`); } catch (e) { /* optional */ }
        setStatus('已保存（宿主已确认落盘）');
      } else if (kind === 'rest') {
        if (state.lamps < 1) { setStatus('没有可用的纸灯了，先去做工吧。'); return; }
        setStatus('正在歇业…');
        state.day += 1;
        state.lamps += 1;
        state.coins = Math.max(0, state.coins - 1);
        addHistory('你歇业半日，用仅剩的一枚金币添了一盏新纸灯，灯光暖了许多。');
        await persist(ctx, checkpointSummary(ctx));
        setStatus('已保存（宿主已确认落盘）');
      } else if (kind === 'finish') {
        state.finished = true;
        state.reason = '客栈打烊，旅程告一段落';
        redraw();
        const sum = finishSummary(ctx);
        await ctx.run.update({ view: view(ctx), summary: checkpointSummary(ctx), snapshot: clone(state) });
        try { await ctx.host.storageSet('innCorner', { day: state.day, coins: state.coins, lamps: state.lamps, note: '已打烊：' + state.reason }); } catch (e) { /* optional */ }
        await ctx.run.finish(sum);
        setStatus('旅程已写入人生流水。');
      }
    } catch (error) {
      setStatus('操作未完成：' + ((error && error.code) || (error && error.message) || error));
    } finally {
      busy = false;
      redraw();
    }
  }

  async function leave(reason) {
    if (busy || !ctxRef) return;
    const ctx = ctxRef;
    busy = true; redraw();
    try {
      const res = await ctx.run.exit(reason, reason === 'give-up' ? '玩家选择放弃本局' : '返回主页');
      if (reason === 'give-up' && res && res.confirmed === false) setStatus('已取消放弃，继续经营。');
      else setStatus(reason === 'give-up' ? '正在放弃本局…' : '正在返回主页…');
    } catch (error) {
      setStatus('操作未完成：' + ((error && error.code) || (error && error.message) || error));
    } finally {
      busy = false; redraw();
    }
  }

  async function probe(kind) {
    if (!ctxRef || !ui) return;
    const ctx = ctxRef;
    try {
      if (kind === 'net') {
        await ctx.host.request({ url: 'https://example.com/', method: 'GET' });
        ui.probeResult.textContent = '联网未预期地被允许';
      } else {
        await ctx.host.metaSummary();
        ui.probeResult.textContent = '元进度未预期地被允许';
      }
    } catch (error) {
      ui.probeResult.textContent = '宿主已拒绝：' + ((error && error.code) || (error && error.message) || error);
    }
  }

  sdk.defineWorld('lantern', {
    name: WORLD_NAME,
    flow: 'custom',
    uiMode: 'custom',
    runtimeVersion: 'lantern-1.0.0',
    saveSchemaVersion: 1,

    start(ctx) {
      if (!state) state = fresh(ctx.seed);
    },

    restore(snapshot, ctx) {
      if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
        const err = new Error('纸灯客栈：存档快照无效');
        err.code = 'RUN_SNAPSHOT_INVALID';
        err.retryable = false;
        throw err;
      }
      if (Number(snapshot.version) > 1) {
        const err = new Error('纸灯客栈：存档版本过新，当前插件无法读取');
        err.code = 'RUN_SNAPSHOT_VERSION_UNSUPPORTED';
        err.retryable = false;
        throw err;
      }
      state = Object.assign(fresh(ctx.seed), clone(snapshot));
      if (!Array.isArray(state.history)) state.history = [];
    },

    mount(root, ctx) {
      ctxRef = ctx;
      if (!state) state = fresh(ctx.seed);
      statusText = ctx.restored ? '已从未完成的存档恢复' : '尚未保存';
      if (root) buildDom(root, ctx);
    },

    getView(ctx) { return state ? view(ctx) : null; },
    snapshot() { return state ? clone(state) : null; },
    checkpointSummary(ctx) { return state ? checkpointSummary(ctx) : null; },

    dispose() {
      state = null; ctxRef = null; ui = null; busy = false; statusText = '尚未保存';
    },
  });
})();
