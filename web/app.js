(() => {
if (window.__ISEKAI_FILE_BLOCKED__) return;
/**
 * 异世界转生模拟器 · 网页复刻版 —— 装配入口
 *
 * P5 收尾后这里只做装配，不再放屏幕/渲染/事件绑定：
 *   app/ui.js           屏幕切换、BGM/音频、DOM 工具、主菜单导航
 *   app/play.js         世界选择 → 属性 → 天赋 → 游玩 → 结算、续玩、run checkpoint
 *   app/meta-ui.js      灵魂强化 / 灵魂羁绊 / 礼包码 / 经验雨 / 人生流水 / Spine 立绘
 *   app/run-state.js    run 序列化 / 恢复 / 人生流水（纯函数）
 *   app/boot.js         启动时探测存档后端
 *   app/checkpoint-coordinator.js  app 级 run checkpoint 调度（debounce / pagehide / critical）
 */
/* 世界列表来自内容注册表（web/data/worlds.js → window.__WORLDS__ → IsekaiContent）；
   缺省回退内置 magic/xiuxian/city。新内容世界无需改这里。 */
const Content = window.IsekaiContent || null;
const WORLD_DATA = Content && Content.payloadMap ? Content.payloadMap() : {
  magic: { payload: () => window.__WORLD_MAGIC__, label: '魔幻世界' },
  xiuxian: { payload: () => window.__WORLD_XIUXIAN__, label: '修仙世界' },
};
if (Content && Content.registerAudio) Content.registerAudio();
const TALENTS = window.__TALENTS__ || {};

const Store = window.Store;
const Meta = window.Meta;
const AppRunState = window.AppRunState;
const AppBoot = window.AppBoot;
const CheckpointCoordinator = window.CheckpointCoordinator;

/** 界面流程共享状态：app.js 持有，模块通过注入的 state 读写 */
const state = {
  world: null,
  worldKey: '',
  rootId: 0,
  session: null,
  pendingTalents: [],
  points: 0,
  baseline: {},
  /** 进行中的一世（原版 isekai_save.json：save_data + 续玩上下文） */
  runSave: null,
};

const ui = window.AppUI.create({ state });

/**
 * run checkpoint 的唯一调度者：
 *  - markRun 在所有后端都 eager（0ms）：当前这一世必须扛得住立刻刷新/关页。
 *    实测 v6 一次 checkpoint 约 2–4ms；若设 400ms，事件后 400ms 内刷新会回退到
 *    上一条事件。
 *  - 普通 profile/plugin checkpoint 按后端防抖：v6 的 local·remote 统一 400ms。
 *  - pagehide / visibilitychange 作为同一 tick 的兜底 flush；endLife 用 critical
 *    保证先 flush 再 clearRun / recordLife。
 */
const checkpoint = Store && Store.adapter && CheckpointCoordinator
  ? CheckpointCoordinator.create(Store.adapter)
  : null;
if (checkpoint) checkpoint.bindPageLifecycle(window);

const play = window.AppPlay.create({
  state,
  ui,
  WORLD_DATA,
  TALENTS,
  Meta,
  Store,
  AppRunState,
  checkpoint,
  onScreenChange: () => { const host = window.__isekaiSlotHost; if (host && typeof host.refreshVisibility === 'function') { try { host.refreshVisibility(); } catch (e) { /* slots must not break navigation */ } } },
});
const metaUi = window.AppMetaUI.create({
  ui,
  Meta,
  Store,
  WORLD_DATA,
});

// AppShell（ADR-0097）：Home/World/Advice/Loading + 四个弹窗静态壳交由 Preact 首次渲染；
// 必须在 play/metaUi/ui 绑定与外部脚本查询节点之前挂载。
if (window.IsekaiUI && window.IsekaiUI.mountAppShell) window.IsekaiUI.mountAppShell();

// 初始化顺序：play 绑定 → Meta.load/refreshDaily + meta 绑定 → initAudio/导航 → 首屏
play.init();
metaUi.init();
ui.init();
if (ui.shouldPlayIntro()) ui.playIntro();
else ui.show('home');

/* ADR-0125 M2：新扩展平台（PluginLibrary + WorldDirectory + 管理面板）在首屏后异步装配。
   目录就绪/安装/启用/禁用/卸载后重绘世界页、重绑世界卡并刷新续玩入口。 */
  function onExtensionDirectoryChange() {
    try {
      if (window.IsekaiUI && typeof window.IsekaiUI.rerenderWorldScreen === 'function') {
        window.IsekaiUI.rerenderWorldScreen();
      }
    } catch (error) { /* DOM re-render must not break extensions */ }
    if (play && typeof play.rebindWorldCards === 'function') play.rebindWorldCards();
    if (play && typeof play.paintResume === 'function') play.paintResume();
    refreshSlotHost();
  }

  /* ADR-0125 M5：宿主 UI 槽位（home.panel / world.afterList / play.sidebar / death.afterSummary）。
     SlotHost 失败只降级对应槽位；这里任何异常都不得影响扩展面板与游戏流程。 */
  let slotHost = null;
  function refreshSlotHost() {
    const factory = window.IsekaiSlotHost;
    const panel = window.IsekaiExtensionPanel;
    if (!factory || !panel || !panel.library) return;
    try {
      if (!slotHost) {
        slotHost = factory.create({
          library: panel.library,
          directory: () => panel.directory || window.IsekaiWorldDirectory,
          getBaseUrl: () => (document.baseURI || location.href),
          hostServices: {
            storage: {
              get: (key, pluginId) => panel.library.storageGet(pluginId, key),
              set: (key, value, pluginId) => panel.library.storageSet(pluginId, key, value),
            },
            notify: (text) => {
              const el = document.getElementById('isekai-plugin-notify-region');
              if (el) {
                el.textContent = String(text == null ? '' : text).slice(0, 500);
                el.hidden = false;
                clearTimeout(refreshSlotHost._timer);
                refreshSlotHost._timer = setTimeout(() => { el.hidden = true; }, 4000);
              }
            },
          },
        });
        window.__isekaiSlotHost = slotHost;
        document.addEventListener('visibilitychange', () => { if (slotHost && typeof slotHost.refreshVisibility === 'function') slotHost.refreshVisibility(); });
      }
      Promise.resolve(slotHost.refresh()).catch((error) => {
        if (window.console && console.warn) console.warn('[app] slot host refresh failed:', error && (error.code || error.message));
      });
    } catch (error) {
      if (window.console && console.warn) console.warn('[app] slot host init failed:', error && (error.code || error.message));
    }
  }

  function initExtensions() {
    const panel = window.IsekaiExtensionPanel;
    if (!panel || typeof panel.init !== 'function') return Promise.resolve(null);
    return Promise.resolve()
      .then(() => panel.init({
        content: window.IsekaiContent,
        onDirectoryChange: onExtensionDirectoryChange,
      }))
      .then(() => {
        window.__isekaiExtensions = panel;
        onExtensionDirectoryChange();
        return panel;
      })
      .catch((error) => {
        if (window.console && console.warn) console.warn('[app] extension panel init failed:', error && (error.code || error.message));
        return null;
      });
  }
  window.__isekaiExtensionsReady = initExtensions();

/* e2e 测试钩子：只读/驱动用，不参与业务逻辑（tools/e2e_run.mjs 依赖） */
window.__isekai = {
  get session() { return state.session; },
  get runSave() { return state.runSave; },
  get worldKey() { return state.worldKey; },
  get rootId() { return state.rootId; },
  get runtime() { return state.runtime; },
  get runtimeKind() { return state.runtimeKind || (state.runtime && state.runtime.kind) || 'local'; },
  get view() { return state.view; },
  get terminal() { return state.terminal; },
  get pluginSummary() { return state.pluginSummary || null; },
  resumeRun: play.resumeRun,
  persistRun: play.persistRun,
  get awardRain() { return Meta.awardRainState ? Meta.awardRainState() : null; },
  startAwardRain: () => { const ok = Meta.startAwardRain(); metaUi.renderAwardRain(); return ok; },
  collectAward: (id) => { const r = Meta.collectAward(id); metaUi.renderAwardRain(); metaUi.renderStrengthen(); return r; },
  get checkpoint() { return checkpoint; },
  flushCheckpoint: async () => {
    if (checkpoint) await checkpoint.flush();
    if (Store && Store.flush) await Store.flush();
  },
};

/* ---------------- 启动：探测存档后端 ---------------- */
/**
 * 启动存档：Store.init() 打开当前 v6 StorePort（只有 local 本地服务 / remote 云端两种模式）。
 * 失败不再静默回退浏览器离线库：需要登录时交给 remote-auth 浮层，其余错误显示
 * 可重试的错误层，避免“看似保存、实际写进另一个库”。
 */
function setStorageBadge(text, ok) {
  const badge = document.querySelector('#storage-badge');
  if (!badge) return;
  badge.textContent = text;
  badge.classList.toggle('is-sqlite', !!ok);
}

function showBootError(title, message, detail) {
  let overlay = document.getElementById('boot-error');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'boot-error';
    overlay.className = 'boot-error';
    overlay.setAttribute('role', 'alertdialog');
    overlay.setAttribute('aria-modal', 'true');
    const card = document.createElement('div');
    card.className = 'boot-error-card';
    const h = document.createElement('h2');
    h.id = 'boot-error-title';
    const p = document.createElement('p');
    p.id = 'boot-error-message';
    const extra = document.createElement('p');
    extra.id = 'boot-error-detail';
    extra.className = 'boot-error-detail';
    const actions = document.createElement('div');
    actions.className = 'boot-error-actions';
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'btn primary';
    retry.id = 'boot-error-retry';
    retry.textContent = '重试';
    retry.addEventListener('click', () => location.reload());
    actions.appendChild(retry);
    card.appendChild(h);
    card.appendChild(p);
    card.appendChild(extra);
    card.appendChild(actions);
    overlay.appendChild(card);
    document.body.appendChild(overlay);
  }
  document.getElementById('boot-error-title').textContent = title;
  document.getElementById('boot-error-message').textContent = message;
  document.getElementById('boot-error-detail').textContent = detail || '';
}

async function boot() {
  if (window.__remoteAuthRequired || window.__storeBootMissing) {
    setStorageBadge(window.__storeBootMissing ? '存档：模式未就绪' : '存档：需要登录云端账号', false);
    window.__storageBackend = 'error';
    document.documentElement.dataset.storage = 'error';
    return;
  }
  const result = await AppBoot.bootPersistence({ store: Store, meta: Meta });
  if (!result.ok) {
    const err = result.error || {};
    const code = err.code || 'STORE_INIT_FAILED';
    if (code === 'AUTH_REQUIRED' || code === 'AUTH_EXPIRED' || code === 'ORIGIN_DENIED') {
      window.__remoteAuthRequired = true;
      setStorageBadge('存档：需要登录云端账号', false);
    } else {
      const local = window.__storageMode === 'local' || !window.__storageMode;
      const title = local ? '无法连接本地存档服务' : '无法连接云端存档服务';
      const message = local
        ? '请通过项目根目录的 start-local.bat（Windows）或 start-local.sh（Linux/macOS）启动本地版，然后重试。'
        : '请检查网络连接和服务器地址后重试；如果尚未登录，请先登录或绑定账号。';
      setStorageBadge(local ? '存档：本地服务连接失败' : '存档：云端连接失败', false);
      showBootError(title, message, code + (err.message ? ' · ' + err.message : ''));
    }
    window.__storageBackend = 'error';
    document.documentElement.dataset.storage = 'error';
    return;
  }
  const backend = result.backend;

  if (result.livesPlayed) {
    window.__livesPlayed = result.livesPlayed;
  }
  if (result.loadRunSupported) {
    state.runSave = result.run;
    play.paintResume();
  }
  if (result.awardRain && Meta.adoptAwardRain) {
    Meta.adoptAwardRain(result.awardRain);
  }

  setStorageBadge('存档：' + (backend === 'sqlite'
    ? 'SQLite v6（' + Store.detail + '）'
    : '存储不可用'), backend === 'sqlite');
  window.__storageBackend = backend;
  document.documentElement.dataset.storage = backend;
  metaUi.renderLifeHistory();
}

boot();
})();
