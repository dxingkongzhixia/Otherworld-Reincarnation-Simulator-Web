(() => {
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
const WORLD_DATA = {
  magic: { payload: () => window.__WORLD_MAGIC__, label: '魔幻世界' },
  xiuxian: { payload: () => window.__WORLD_XIUXIAN__, label: '修仙世界' },
};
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
 *    实测 v4 一次 checkpoint 约 2–4ms；若设 400ms，事件后 400ms 内刷新会回退到
 *    上一条事件（pagehide 的 async flush 赶不上 IndexedDB 在 unload 前完成）。
 *  - 普通 profile/plugin checkpoint 按后端防抖：v1 legacy 0ms（store.js 已同步写
 *    localStorage 并自带 400ms SQLite 防抖）/ v4·local·remote 400ms。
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

/* e2e 测试钩子：只读/驱动用，不参与业务逻辑（tools/e2e_run.mjs 依赖） */
window.__isekai = {
  get session() { return state.session; },
  get runSave() { return state.runSave; },
  get worldKey() { return state.worldKey; },
  get rootId() { return state.rootId; },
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
 * 双击 index.html（file://）时这里几乎立刻返回 local；
 * 用 tools/serve.py 打开（http://）时会探测到 SQLite，然后用库里的存档覆盖内存那份。
 */
async function boot() {
  const result = await AppBoot.bootPersistence({ store: Store, meta: Meta });
  if (!result.ok) return;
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

  const badge = document.querySelector('#storage-badge');
  if (badge) {
    badge.textContent = '存档：' + (backend === 'sqlite'
      ? 'SQLite（' + Store.detail + '）'
      : '浏览器本地（双击打开）');
    badge.classList.toggle('is-sqlite', backend === 'sqlite');
  }
  window.__storageBackend = backend;
  document.documentElement.dataset.storage = backend;
  metaUi.renderLifeHistory();
}

boot();
})();
