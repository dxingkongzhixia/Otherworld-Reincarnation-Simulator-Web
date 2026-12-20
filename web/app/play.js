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
  // ADR-0125 M3：按目录条目的 kind 选择 LocalCoreRuntime 或 SandboxWorldRuntime。
  const LaunchFactory = window.IsekaiWorldLaunchService || null;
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
  // APK 1.5.9 PlayingUI.OnPointCdTime checks 0.5s. Keep the extension runtime's existing pacing.
  const CORE_ADVANCE_DELAY_MS = 500;
  const PLUGIN_ADVANCE_DELAY_MS = 400;
  const PLAY_FAST = /[?&]fast=1(?:&|$)/.test((window.location && window.location.search) || '');
  // PlayingController.trim_rows_soon: active rows >= 40, scroll near bottom, remove up to 20.
  const ROW_TRIM_THRESHOLD = 40;
  const ROW_TRIM_COUNT = 20;
  const WORLD_ART_WAIT_MS = 8000;

  // 游玩页的背景/HUD/卷轴贴图只在 play 屏显示时才由 CSS 请求。选世界后先预热，
  // 真正切入 play 前最多等 8s，避免初入游玩时出现无美术的半成品画面。
  function preloadWorldArt(worldKey) {
    const resources = window.IsekaiResources;
    if (!resources || typeof resources.preloadWorldArt !== 'function') return Promise.resolve(true);
    return Promise.resolve(resources.preloadWorldArt(worldKey)).catch(() => false);
  }

  function waitForWorldArt(worldKey) {
    return new Promise((resolve) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        resolve(false);
      }, WORLD_ART_WAIT_MS);
      preloadWorldArt(worldKey).then((ok) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(ok);
      });
    });
  }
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
    let hudChangeSeq = 0;
    let hudChanges = {};
    let deathShareStatus = '';
    let logView = null;
    let logRows = [];
    let logRowSeq = 0;
    let logCurrentKey = null;
    let logChoices = null;
    let worldCutState = null;
    let selectionSeq = 0;
    let lifeSeq = 0;
    let pluginNotifyTimer = 0;
    let pluginRetryAction = null;
    let pendingFinishPromise = null;
    let deferredTerminalRun = null;
    let terminalFinishFailed = false;

    const launchService = LaunchFactory ? LaunchFactory.create({
      directory: () => window.IsekaiWorldDirectory,
      getMeta: () => Meta,
      getTalents: () => TALENTS,
    }) : null;

    function isPluginRuntime(runtime) {
      return !!(runtime && runtime.kind === 'sandbox');
    }

    function pluginErrorText(error) {
      if (!error) return '未知错误';
      return (error.code ? error.code + '：' : '') + (error.message || String(error));
    }

    function showHostNotice(text) {
      const el = document.getElementById('isekai-plugin-notify-region');
      if (!el) return;
      el.textContent = String(text == null ? '' : text).slice(0, 500);
      el.hidden = false;
      if (pluginNotifyTimer) clearTimeout(pluginNotifyTimer);
      pluginNotifyTimer = setTimeout(() => { el.hidden = true; }, 4000);
    }

    function hostConfirmGiveUp(message) {
      return new Promise((resolve) => {
        const modal = document.getElementById('isekai-plugin-confirm');
        const body = document.getElementById('isekai-plugin-confirm-body');
        const cancel = document.getElementById('isekai-plugin-confirm-cancel');
        const accept = document.getElementById('isekai-plugin-confirm-accept');
        if (!modal || !cancel || !accept || typeof modal.addEventListener !== 'function') {
          resolve(typeof window.confirm === 'function' ? !!window.confirm('放弃本局插件世界？本局进度会被清除。') : false);
          return;
        }
        if (body) {
          body.textContent = (message ? ('插件请求放弃本局：' + String(message).slice(0, 200) + '。') : '') +
            '放弃后本局进度会被清除；插件本身和其它存档不受影响。';
        }
        modal.hidden = false;
        const cleanup = () => {
          modal.hidden = true;
          cancel.removeEventListener('click', onCancel);
          accept.removeEventListener('click', onAccept);
          modal.removeEventListener('click', onBackdrop);
          document.removeEventListener('keydown', onKey);
        };
        const onCancel = () => { cleanup(); resolve(false); };
        const onAccept = () => { cleanup(); resolve(true); };
        const onBackdrop = (ev) => { if (ev.target === modal) onCancel(); };
        const onKey = (ev) => { if (ev.key === 'Escape') onCancel(); };
        cancel.addEventListener('click', onCancel);
        accept.addEventListener('click', onAccept);
        modal.addEventListener('click', onBackdrop);
        document.addEventListener('keydown', onKey);
        try { accept.focus(); } catch (e) { /* ignore */ }
      });
    }

    function showPluginError(error, retry) {
      const modal = document.getElementById('isekai-plugin-error');
      const text = pluginErrorText(error);
      if (!modal) { showHostNotice(text); return; }
      pluginRetryAction = typeof retry === 'function' ? retry : null;
      const msg = document.getElementById('isekai-plugin-error-message');
      if (msg) msg.textContent = text;
      const retryBtn = document.getElementById('isekai-plugin-error-retry');
      if (retryBtn) retryBtn.hidden = !pluginRetryAction;
      modal.hidden = false;
    }

    function hidePluginError() {
      const modal = document.getElementById('isekai-plugin-error');
      if (modal) modal.hidden = true;
      pluginRetryAction = null;
    }

    function disposeRuntime(runtime) {
      if (!runtime || typeof runtime.dispose !== 'function') return;
      try {
        const ret = runtime.dispose();
        if (ret && typeof ret.catch === 'function') ret.catch(() => {});
      } catch (e) { /* disposal must never break navigation */ }
    }

    function clearPluginStage() {
      const holder = document.getElementById('plugin-stage-frame');
      if (holder) {
        while (holder.firstChild) holder.removeChild(holder.firstChild);
      }
      const status = document.getElementById('plugin-stage-status');
      if (status) status.textContent = '';
    }

    function disposeActivePluginRuntime() {
      const runtime = state.runtime;
      if (isPluginRuntime(runtime)) disposeRuntime(runtime);
      if (isPluginRuntime(state.pendingPluginRuntime)) disposeRuntime(state.pendingPluginRuntime);
      state.pendingPluginRuntime = null;
      state.pendingPluginSetup = false;
      clearPluginStage();
    }

    function updatePluginStageTitle(runtime, view) {
      const title = document.getElementById('plugin-stage-title');
      if (!title || !runtime) return;
      const name = (runtime.options && runtime.options.title) || runtime.localId || runtime.worldId;
      const year = view && Number.isFinite(Number(view.year)) ? ' · 第 ' + Number(view.year) + ' 年' : '';
      title.textContent = name + year;
    }

    function pluginSummaryFor(runtime, view, explicit) {
      const prev = state.pluginSummary || null;
      if (explicit !== undefined && explicit !== null) {
        return AppRunState && AppRunState.normalizeCheckpointSummary
          ? AppRunState.normalizeCheckpointSummary(explicit, view, prev)
          : explicit;
      }
      if (AppRunState && AppRunState.checkpointSummaryFromView) {
        return AppRunState.checkpointSummaryFromView(view || state.view, prev);
      }
      const v = view || state.view || {};
      return { year: Math.max(0, Math.trunc(Number(v.year) || 0)), eventsPlayed: Math.max(0, Math.trunc(Number(v.eventsPlayed) || 0)), reason: String(v.reason || '').slice(0, 200) };
    }

    function buildPluginActiveRun(runtime, snapshot, summary, previousSummary) {
      if (!runtime || !AppRunState || !AppRunState.buildPluginRun) return null;
      const info = runtime.readyInfo || {};
      return AppRunState.buildPluginRun({
        worldId: runtime.worldId, pluginId: runtime.pluginId, pluginVersion: runtime.pluginVersion,
        runtimeVersion: info.runtimeVersion || '1.0.0',
        snapshotVersion: Number.isInteger(info.saveSchemaVersion) ? info.saveSchemaVersion : 0,
        snapshot, summary, previousSummary: previousSummary || state.pluginSummary,
        seed: Number.isFinite(Number(state.pluginSeed)) ? Number(state.pluginSeed) : 0,
        view: state.view,
      });
    }

    function persistPluginRun(runtime, snapshot, summary) {
      if (!isPluginRuntime(runtime) || runtime.disposed) return Promise.resolve(false);
      const run = buildPluginActiveRun(runtime, snapshot, summary);
      if (!run) return Promise.resolve(false);
      state.runSave = run;
      if (!Store) return Promise.resolve(false);
      let commit;
      if (checkpoint && typeof checkpoint.markRun === 'function') {
        checkpoint.markRun(run, 'plugin-run');
        commit = typeof checkpoint.flush === 'function' ? checkpoint.flush() : Promise.resolve(true);
      } else if (typeof Store.saveRun === 'function') {
        commit = Promise.resolve(Store.saveRun(run)).then(() => (Store.flush ? Store.flush() : true));
      } else {
        return Promise.resolve(false);
      }
      return Promise.resolve(commit).then((res) => res !== false).catch((error) => {
        if (window.console && console.warn) console.warn('[app] plugin checkpoint failed:', runtimeErrorText(error));
        return false;
      });
    }

    async function snapshotFromPluginResult(runtime, result) {
      if (result && result.snapshot && typeof result.snapshot === 'object') return result.snapshot;
      return runtime.serialize();
    }

    /**
     * Commit the latest snapshot for a plugin standard result. Ended views are never
     * checkpointed: the life record clears activeRun atomically.
     */
    async function commitPluginResult(runtime, result) {
      if (!isPluginRuntime(runtime)) return true;
      const view = (result && result.view) || state.view;
      if (view && (view.finished || view.phase === 'ended')) return true;
      try {
        const snapshot = await snapshotFromPluginResult(runtime, result);
        const summary = pluginSummaryFor(runtime, view, result && result.summary);
        state.pluginSummary = summary;
        return await persistPluginRun(runtime, snapshot, summary);
      } catch (error) {
        if (window.console && console.warn) console.warn('[app] plugin snapshot failed:', runtimeErrorText(error));
        return false;
      }
    }

    /* ---------------- 插件世界（ADR-0125 M3：SandboxWorldRuntime + WRP） ---------------- */

    function renderPluginHostView(runtime) {
      if (!isPluginRuntime(runtime) || state.runtime !== runtime) return;
      if (runtime.uiMode !== 'host') { updatePluginStageTitle(runtime, state.view); return; }
      if (!state.view) return;
      clearLog();
      renderHistory(0);
      renderHud();
      renderCurrent(false, nextLogSeq());
      scrollLogToBottom();
    }

    function handlePluginUpdate(runtime, payload) {
      if (!isPluginRuntime(runtime) || state.runtime !== runtime || !payload) return;
      if (payload.summary !== undefined) {
        try { state.pluginSummary = pluginSummaryFor(runtime, state.view, payload.summary); } catch (e) { /* ignore malformed summary */ }
      }
      if (payload.snapshot !== undefined) state.pluginSnapshot = payload.snapshot;
      if (payload.view !== undefined) {
        state.view = payload.view;
        state.terminal = null;
        updatePluginStageTitle(runtime, payload.view);
        if (runtime.uiMode === 'host') renderPluginHostView(runtime);
      }
    }

    async function handlePluginCheckpoint(runtime, payload) {
      if (!isPluginRuntime(runtime) || state.runtime !== runtime) {
        const err = new Error('checkpoint belongs to a stale plugin runtime');
        err.code = 'CHECKPOINT_REJECTED'; err.retryable = true;
        throw err;
      }
      const summary = pluginSummaryFor(runtime, state.view, payload.summary);
      state.pluginSummary = summary;
      const ok = await persistPluginRun(runtime, payload.snapshot, summary);
      if (!ok) {
        const err = new Error('checkpoint was not persisted by the host');
        err.code = 'CHECKPOINT_REJECTED'; err.retryable = true;
        throw err;
      }
      if (runtime.uiMode === 'custom') {
        const status = document.getElementById('plugin-stage-status');
        if (status) status.textContent = '存档已确认';
      }
      paintResume();
      return { saved: true };
    }

    async function handlePluginFinish(runtime, summary) {
      if (!isPluginRuntime(runtime) || state.runtime !== runtime) {
        const err = new Error('finish belongs to a stale plugin runtime');
        err.code = 'CHECKPOINT_REJECTED'; err.retryable = false;
        throw err;
      }
      if (!summary || typeof summary !== 'object') {
        const err = new Error('finish summary is missing');
        err.code = 'CHECKPOINT_REJECTED'; err.retryable = false;
        throw err;
      }
      const baseView = state.view && typeof state.view === 'object' ? state.view : {
        world: { id: runtime.worldId, name: (runtime.options && runtime.options.title) || runtime.worldId },
        year: 0, eventsPlayed: 0, reason: '', attrs: [], resources: [], log: [],
        controls: { canProceed: false, choices: [], canGiveUp: false }, uiMode: runtime.uiMode,
      };
      const endedView = Object.assign({}, baseView, {
        phase: 'ended',
        finished: true,
        world: baseView.world || { id: runtime.worldId, name: runtime.worldId },
        year: Math.max(0, Math.trunc(Number(summary.year) || 0)),
        eventsPlayed: Math.max(0, Math.trunc(Number(summary.eventsPlayed) || 0)),
        reason: String(summary.reason || baseView.reason || '终').slice(0, 500),
        controls: { canProceed: false, choices: [], canGiveUp: false },
        uiMode: runtime.uiMode,
      });
      delete endedView.error;
      state.view = endedView;
      state.terminal = summary;
      state.pluginSummary = {
        year: endedView.year, eventsPlayed: endedView.eventsPlayed,
        reason: String(summary.reason || '').slice(0, 200),
        label: summary.label ? String(summary.label).slice(0, 200) : (endedView.world.name || ''),
      };
      state.ending = false;
      await endLife({ animate: false, pluginFinish: true });
      // Let the host.result ack for run.finish leave the iframe before it is removed.
      setTimeout(() => {
        if (state.runtime === runtime) {
          state.runtime = null;
          disposeRuntime(runtime);
          clearPluginStage();
        }
      }, 600);
      return { recorded: true };
    }

    async function clearPluginRunForGiveUp() {
      const clear = async () => { if (Store && typeof Store.clearRun === 'function') await Store.clearRun(); };
      if (checkpoint && typeof checkpoint.critical === 'function') await checkpoint.critical('plugin-give-up', clear);
      else await clear();
      state.runSave = null;
      state.pluginSummary = null;
    }

    async function handlePluginExit(runtime, info) {
      if (!isPluginRuntime(runtime) || state.runtime !== runtime) return { ignored: true };
      const reason = info && info.reason;
      if (reason === 'error') {
        showHostNotice('插件世界报告错误：' + String((info && info.message) || '').slice(0, 200));
      }
      state.runtime = null;
      state.view = null;
      state.terminal = null;
      state.session = null;
      state.ending = false;
      state.commandPending = false;
      disposeRuntime(runtime);
      clearPluginStage();
      show('home');
      paintResume();
    }

    function makePluginCallbacks(box) {
      return {
        onUpdate: (payload) => handlePluginUpdate(box.runtime, payload),
        onCheckpoint: (payload) => handlePluginCheckpoint(box.runtime, payload),
        onFinish: (summary) => handlePluginFinish(box.runtime, summary),
        onExit: (info) => handlePluginExit(box.runtime, info),
        confirmGiveUp: (info) => hostConfirmGiveUp(info && info.message),
        onGiveUpClear: () => clearPluginRunForGiveUp(),
        onNotification: (text) => showHostNotice(text),
        onError: (error) => {
          // Non-fatal protocol errors stay on runtime.errors. A heartbeat crash needs
          // a visible host-owned error with a retry path; the saved run is preserved.
          if (error && error.code === 'RUNTIME_CRASHED') showPluginError(error, box.retry);
        },
      };
    }

    /**
     * Start a new plugin world or restore an existing plugin activeRun through
     * WorldLaunchService → SandboxWorldRuntime. On failure the run is never deleted.
     */
    async function launchPluginWorld(entry, restoreRun) {
      if (!launchService) { showPluginError({ code: 'WORLD_UNAVAILABLE', message: 'WorldLaunchService 未加载' }); return false; }
      const seq = ++lifeSeq;
      hidePluginError();
      disposeActivePluginRuntime();
      const stageMount = document.getElementById('plugin-stage-frame');
      if (stageMount) stageMount.innerHTML = '';
      const box = { runtime: null };
      const callbacks = makePluginCallbacks(box);
      const target = {
        id: entry.id || entry.worldId,
        worldId: entry.id || entry.worldId,
        pluginId: entry.pluginId,
        pluginVersion: entry.pluginVersion,
        name: entry.name || '',
      };
      box.retry = () => (restoreRun ? resumeRunNow() : launchPluginWorld(target));
      state.runtime = null;
      state.world = null;
      state.worldPayload = null;
      state.session = null;
      state.view = null;
      state.terminal = null;
      state.ending = false;
      state.commandPending = false;
      let info;
      try {
        info = await launchService.preparePluginLaunch(target, callbacks, {
          mount: stageMount,
          version: restoreRun && restoreRun.pluginRun ? restoreRun.pluginRun.pluginVersion : entry.pluginVersion,
        });
      } catch (error) {
        if (seq !== lifeSeq) return false;
        showPluginError(error, () => (restoreRun ? resumeRunNow() : launchPluginWorld(target)));
        return false;
      }
      if (seq !== lifeSeq) { disposeRuntime(info.runtime); return false; }
      const runtime = info.runtime;
      box.runtime = runtime;
      state.runtime = runtime;
      state.runtimeKind = 'sandbox';
      state.worldKey = runtime.worldId;
      state.rootId = 0;
      state.pluginSummary = null;
      state.pluginLaunchInfo = info;
      state.runSave = restoreRun || null;
      state.pluginSeed = restoreRun ? (Number(restoreRun.seed) || 0) : 0;
      state.pendingPluginRuntime = null;
      state.pendingPluginSetup = false;
      if (info.uiMode === 'custom') {
        updatePluginStageTitle(runtime, null);
        const status = document.getElementById('plugin-stage-status');
        if (status) status.textContent = restoreRun ? '正在恢复存档…' : '正在启动沙箱世界…';
        show('plugin-world');
      }
      try {
        let result;
        if (restoreRun) {
          result = await runtime.restore(restoreRun, {});
        } else {
          const seed = (Date.now() & 0x7fffffff) || 1;
          state.pluginSeed = seed;
          result = await runtime.start({ seed });
        }
        if (seq !== lifeSeq) { disposeRuntime(runtime); return false; }
        state.view = result.view;
        state.terminal = result.terminal || null;
        state.lastDeathWin = false;
        state.ending = false;
        state.nextAdvanceAt = 0;
        state.pluginSummary = pluginSummaryFor(runtime, result.view, result.summary);
        if (!restoreRun && info.worldMode === 'declarative' && result.view && result.view.phase === 'setup') {
          state.pendingPluginRuntime = runtime;
          state.pendingPluginSetup = true;
          state.runtimeKind = 'sandbox';
          state.worldKey = runtime.worldId;
          state.rootId = Number(result.snapshot && result.snapshot.rootId || result.view.setup && result.view.setup.attrs && result.view.setup.attrs.defaultRootId) || 0;
          state.worldPayload = null;
          state.world = declarativeWorldHandle(result.view, info);
          const sdkSetup = result.view.setup && result.view.setup.talents;
          state.shownTalents = (sdkSetup && Array.isArray(sdkSetup.shown) ? sdkSetup.shown : []).map((t) => ({ id: Number(t.id), name: t.name, content: t.content, weight: Number(t.rarity) || 0 }));
          state.chosenTalents = [];
          state.allMode = false;
          state.needsRoll = false;
          show('talents');
          renderTalents();
          paintResume();
          return true;
        }
        if (info.uiMode === 'custom') {
          const status = document.getElementById('plugin-stage-status');
          if (status) status.textContent = restoreRun ? '已恢复存档' : '';
          updatePluginStageTitle(runtime, result.view);
        } else {
          show('play');
          clearLog();
          renderHistory(0);
          renderHud();
          renderCurrent(false, nextLogSeq());
          scrollLogToBottom();
        }
        if (!restoreRun) {
          const saved = await commitPluginResult(runtime, result);
          if (!saved) showHostNotice('自动保存尚未确认，请检查存档服务');
        }
        paintResume();
        return true;
      } catch (error) {
        if (seq !== lifeSeq) return false;
        state.runtime = null;
        state.view = null;
        state.terminal = null;
        state.session = null;
        state.ending = false;
        state.pendingPluginRuntime = null;
        state.pendingPluginSetup = false;
        disposeRuntime(runtime);
        clearPluginStage();
        showPluginError(error, () => (restoreRun ? resumeRunNow() : launchPluginWorld(target)));
        paintResume();
        return false;
      }
    }

    function declarativeWorldHandle(view, info) {
      const worldData = (info && info.declarativeWorld) || {};
      const attrs = (view && view.attrs) || [];
      const resources = (view && view.resources) || [];
      const slots = ((worldData.property && worldData.property.attrs) || []).map((row) => ({
        key: row.metaKey || row.attr, attr: row.attr, metaKey: row.metaKey || null,
        label: (attrs.find((a) => a.key === row.attr) || {}).label || row.attr,
      }));
      const defaultSlots = !slots.length ? attrs.slice(0, 4).map((a) => ({ key: a.key, attr: a.key, metaKey: null, label: a.label })) : slots;
      return {
        name: view && view.world && view.world.name || info && info.entry && info.entry.name || '',
        attributes: attrs.map((a) => ({ key: a.key, label: a.label, initial: Number(a.initial) || 0, min: a.min == null ? null : a.min, max: a.max == null ? null : a.max })),
        resources: resources.map((r) => ({ key: r.key, label: r.label, initial: Number(r.initial) || 0, min: r.min == null ? null : r.min, max: r.max == null ? null : r.max })),
        property: { points: Number(worldData.property && worldData.property.points), slots: defaultSlots },
        hud: view && view.hud || { attrs: attrs.map((a) => a.key), resources: resources.map((r) => r.key) },
        talents: Array.isArray(worldData.talents) ? worldData.talents.slice() : [],
        plugin: true,
      };
    }

    function leavePluginToHome() {
      const runtime = state.runtime || state.pendingPluginRuntime;
      if (isPluginRuntime(runtime) || isPluginRuntime(state.pendingPluginRuntime)) {
        state.runtime = null;
        state.view = null;
        state.terminal = null;
        state.session = null;
        state.ending = false;
        state.commandPending = false;
        state.pendingPluginRuntime = null;
        state.pendingPluginSetup = false;
        disposeRuntime(runtime);
        if (state.pendingPluginRuntime && state.pendingPluginRuntime !== runtime) disposeRuntime(state.pendingPluginRuntime);
        clearPluginStage();
        show('home');
        paintResume();
        return;
      }
      show('home');
    }

    async function giveUpPluginFromShell() {
      const runtime = state.runtime || state.pendingPluginRuntime;
      if (!isPluginRuntime(runtime) || state.ending || state.commandPending) return;
      const confirmed = await hostConfirmGiveUp('');
      if (!confirmed) return;
      state.commandPending = true;
      try {
        await clearPluginRunForGiveUp();
        state.runtime = null;
        state.view = null;
        state.terminal = null;
        state.session = null;
        state.ending = false;
        state.pendingPluginRuntime = null;
        state.pendingPluginSetup = false;
        disposeRuntime(runtime);
        if (state.pendingPluginRuntime && state.pendingPluginRuntime !== runtime) disposeRuntime(state.pendingPluginRuntime);
        clearPluginStage();
        show('home');
        paintResume();
      } catch (error) {
        showHostNotice('放弃失败：' + runtimeErrorText(error));
      } finally {
        state.commandPending = false;
      }
    }

    function runtimeErrorText(error) {
      return (error && (error.code || error.message)) || String(error);
    }

    function applyRuntimeResult(runtime, result) {
      if (!result || !result.view || !runtime) return false;
      if (state.runtime && state.runtime !== runtime) return false;
      const before = state.runtime === runtime && state.view && state.view.attrs;
      if (before && !isPluginRuntime(runtime)) {
        const previous = new Map(before.map((attr) => [attr.key, Number(attr.value)]));
        hudChanges = {};
        for (const attr of result.view.attrs || []) {
          const change = Number(attr.value) - previous.get(attr.key);
          if (Number.isFinite(change) && change !== 0) hudChanges[attr.key] = change;
        }
        hudChangeSeq += 1;
      } else {
        hudChanges = {};
      }
      state.runtime = runtime;
      state.runtimeKind = runtime.kind || 'local';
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
      const delay = isPluginRuntime(state.runtime) ? PLUGIN_ADVANCE_DELAY_MS : CORE_ADVANCE_DELAY_MS;
      state.nextAdvanceAt = nowMs() + (PLAY_FAST ? 0 : delay);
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
        if (isPluginRuntime(runtime)) showHostNotice('选择失败：' + runtimeErrorText(error));
        else if (window.console && console.error) console.error('[app] choose failed:', runtimeErrorText(error));
        return;
      } finally {
        state.commandPending = false;
      }
      if (!applyRuntimeResult(runtime, result)) return;
      armAdvanceDelay();
      renderCurrent(false, from);
      if (isPluginRuntime(runtime)) {
        const saved = await commitPluginResult(runtime, result);
        if (!saved) showHostNotice('选择已生效，但存档尚未确认');
        paintResume();
      }
    }

    function clearLog() {
      hudChanges = {};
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
      if (dentry && dentry.kind === 'plugin') {
        if (!dentry.playable || !dentry.available) return Promise.resolve(false);
        selectionSeq += 1; // cancel any in-flight core-world ensureWorld
        return launchPluginWorld(dentry);
      }
      if (dentry && dentry.kind === 'core' && dentry.playable === false) return Promise.resolve(false);
      const entry = WORLD_DATA[key] || null;
      const Content = window.IsekaiContent;
      const payload = entry ? entry.payload() : (Content && Content.payload ? Content.payload(key) : null);
      if (!payload) return Promise.resolve(false);
      if (!LocalCoreRuntime) return Promise.resolve(false);
      lifeSeq += 1; // cancel any in-flight plugin launch
      if (isPluginRuntime(state.runtime)) {
        disposeActivePluginRuntime();
        state.runtime = null;
        state.view = null;
        state.terminal = null;
        state.session = null;
        state.ending = false;
        state.commandPending = false;
      }
      const seq = ++selectionSeq;
      const runtime = new LocalCoreRuntime({ worldKey: key, payload });
      return runtime.ensureWorld().then((world) => {
        if (seq !== selectionSeq) { runtime.dispose(); return false; }
        state.runtime = runtime;
        state.worldKey = key;
        state.world = world;
        preloadWorldArt(key);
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
      // Delegated once on the stable #screen-world container. Preact rerenders the
      // world screen in place (and reuses DOM nodes across builtin/dynamic layouts),
      // so per-card listeners keyed by dataset flags would keep stale handlers
      // (e.g. the old random card becoming a plugin card). Delegation always reads
      // the current data-world / id at click time and survives rebinds.
      const screen = document.getElementById('screen-world');
      if (!screen || screen.dataset.worldDelegated === '1') return;
      screen.dataset.worldDelegated = '1';
      screen.addEventListener('click', (ev) => {
        const target = ev.target && ev.target.closest ? ev.target : null;
        if (!target) return;
        const randomBtn = target.closest('#btn-world-random');
        if (randomBtn) {
          if (!randomBtn.disabled) pickRandomWorld();
          return;
        }
        const card = target.closest('.world-card[data-world]');
        if (!card || card.disabled) return;
        selectWorld(card.dataset.world);
      });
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
      const pendingSetupTalents = state.pendingPluginSetup && state.view && state.view.setup && state.view.setup.talents;
      const pool = pendingSetupTalents && Array.isArray(pendingSetupTalents.shown) ? pendingSetupTalents.shown :
        (state.pendingPluginSetup && state.world && Array.isArray(state.world.talents) ? state.world.talents : talentPool());
      state.shownTalents = rollTalents(pool, TALENT_ROLL_COUNT);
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
      return state.allMode
        ? `全都要：已选 ${chosen} 个`
        : `已选 ${chosen} / ${TALENT_MAX_CHOICE} · ${chosen < TALENT_MAX_CHOICE ? `还可选 ${TALENT_MAX_CHOICE - chosen} 个` : '可以确认选择'}`;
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
      let remaining = slots.reduce((total, slot) => total + state.propAdd[slot.key], state.available);
      if (remaining < 1 || !slots.length) return;
      for (let i = 0; i < slots.length - 1; i++) {
        const r = Math.floor(Math.random() * remaining);
        remaining -= r;
        state.propAdd[slots[i].key] = r;
      }
      state.propAdd[slots[slots.length - 1].key] = remaining;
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
        rarity: talentRarity(t), weight: talentRarity(t),
      }));
      const viewPoints = Number(state.available) || 0;
      const canSubmit = viewPoints === 0;
      state.view = WorldRuntime && typeof WorldRuntime.buildSetupStateView === 'function'
        ? WorldRuntime.buildSetupStateView({
          world: state.world,
          worldKey: state.worldKey,
          setup: {
            step: 'attrs',
            attrs: { points: viewPoints, rows, chosenTalents, canRoll: true, canSubmit },
          },
        })
        : null;
      const attrsSetup = state.view && state.view.setup && state.view.setup.attrs
        ? state.view.setup.attrs
        : { points: viewPoints, rows, chosenTalents, canSubmit };
      if (attrsView) {
        // Preact 组件渲染整屏（app/ui/attrs-screen.js）：保持 DOM 契约不变。
        attrsView.update({
          points: attrsSetup.points,
          rows: attrsSetup.rows,
          chosenTalents: attrsSetup.chosenTalents || [],
          canSubmit,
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
          ? chosen.map((t) => {
            const rarity = Math.max(0, Math.min(3, Math.trunc(Number(t.rarity != null ? t.rarity : t.weight) || 0)));
            const name = t.name || '';
            const content = t.content || '';
            const label = content ? name + '(' + content + ')' : name;
            const cls = 'talent-card rarity-' + rarity + (label.length >= 24 ? ' is-long' : '');
            return `<div class="${cls}" data-talent-id="${Number(t.id)}" data-rarity="${rarity}" aria-label="${escapeHtml(label)}">`
              + `<span class="talent-line"><b class="talent-name">${escapeHtml(name)}</b><span class="talent-desc">${escapeHtml(content)}</span></span></div>`;
          }).join('')
          : '<div class="talent-chip">未选择天赋</div>';
      }
      const okBtn = $('#btn-attrs-ok');
      if (okBtn) {
        okBtn.disabled = !canSubmit;
        okBtn.title = canSubmit ? '' : '请先分配完所有可用属性';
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
      if (Number(state.available) > 0) return;
      const base = state.propBase || {};
      const add = state.propAdd || {};
      const pendingPlugin = state.pendingPluginSetup && isPluginRuntime(state.pendingPluginRuntime) ? state.pendingPluginRuntime : null;
      if (!pendingPlugin && !LocalCoreRuntime) return;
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
      const runtime = pendingPlugin || ((state.runtime && state.runtime.worldKey === state.worldKey && !state.runtime.session && !state.runtime.disposed)
        ? state.runtime
        : new LocalCoreRuntime({ worldKey: state.worldKey, payload: state.worldPayload, world: state.world, talents: talentPool() }));
      const seq = ++lifeSeq;
      let result;
      try {
        if (pendingPlugin) {
          result = await runtime.dispatch({
            type: 'setup', step: 'attrs', action: 'submitAttrs',
            payload: { rootId: state.rootId, attrBonuses, talentIds },
          });
        } else {
          result = await runtime.start({
            seed: Date.now() & 0x7fffffff,
            rootId: state.rootId,
            talents: talentPool(),
            attrBonuses,
            talentIds,
          });
        }
      } catch (error) {
        if (window.console && console.error) console.error('[app] runtime start failed:', runtimeErrorText(error));
        return;
      }
      if (seq !== lifeSeq) {
        runtime.dispose();
        return;
      }
      if (pendingPlugin) {
        state.pendingPluginSetup = false;
        state.pendingPluginRuntime = null;
        state.runtime = runtime;
        state.runtimeKind = 'sandbox';
        state.terminal = result.terminal || null;
        state.view = result.view;
        state.pluginSummary = pluginSummaryFor(runtime, result.view, result.summary);
        show('play');
        clearLog();
        renderHistory(0);
        renderHud();
        renderCurrent(false, nextLogSeq());
        scrollLogToBottom();
        const saved = await commitPluginResult(runtime, result);
        if (!saved) showHostNotice('自动保存尚未确认，请检查存档服务');
        paintResume();
        playWorldCutTo(state.worldKey);
        return;
      }
      applyRuntimeResult(runtime, result);
      if (state.view && (state.view.finished || state.view.phase === 'ended')) {
        // The first proceed chain already ended this life: settle through the death
        // flow instead of parking on an empty play screen.
        Promise.resolve(endLife({ animate: true })).catch((error) => {
          if (window.console && console.warn) console.warn('[app] immediate end-of-life failed:', runtimeErrorText(error));
        });
        return;
      }
      state.pendingTalents = state.chosenTalents.slice();
      state.ending = false;
      state.nextAdvanceAt = 0;
      removeDeathAnim();
      clearLog();
      renderHud();
      // start() can autoplay an entire ismain==2 chain.  Render every newly
      // entered event, not only session.current (the final event in the chain).
      renderCurrent(true, 0);
      await waitForWorldArt(state.worldKey);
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
          hudChanges,
          hudChangeSeq,
          tapToProceed: !!state.runtime && !isPluginRuntime(state.runtime),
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
        setTimeout(() => {
          Promise.resolve(endLife({ animate: true })).catch((error) => {
            if (isPluginRuntime(state.runtime)) showHostNotice('结算保存失败：' + runtimeErrorText(error));
          });
        }, 500);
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
      if (!runtime || !view || view.finished || view.phase === 'ended' || !Store) return false;
      // Sandbox runtimes checkpoint asynchronously through commitPluginResult / run.checkpoint.
      if (isPluginRuntime(runtime)) return false;
      if (!checkpoint && !Store.saveRun) return false;
      const run = runtime.snapshotSync ? runtime.snapshotSync() : null;
      if (!run) return false;
      state.runSave = run;
      if (checkpoint) {
        checkpoint.markRun(state.runSave, 'app-run');
      } else {
        return Store.saveRun(state.runSave);
      }
      return true;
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
      if (!run) return Promise.resolve(false);
      if (run.kind === 'plugin' || run.pluginRun) {
        const directory = window.IsekaiWorldDirectory;
        const desc = directory && typeof directory.describeRun === 'function' ? directory.describeRun(run) : null;
        if (!desc || desc.kind !== 'plugin' || !desc.available) {
          if (window.IsekaiExtensionPanel && typeof window.IsekaiExtensionPanel.open === 'function') window.IsekaiExtensionPanel.open();
          paintResume();
          return Promise.resolve(false);
        }
        const pr = run.pluginRun || {};
        const worldName = (desc.worldInfo && desc.worldInfo.entry && desc.worldInfo.entry.name) || desc.label || run.world;
        return launchPluginWorld({
          id: run.world, worldId: run.world, pluginId: pr.pluginId,
          pluginVersion: pr.pluginVersion, name: worldName,
        }, run);
      }
      if (!run.save || !WORLD_DATA[run.world]) return Promise.resolve(false);
      const payload = WORLD_DATA[run.world].payload();
      if (!payload) return Promise.resolve(false);
      if (!LocalCoreRuntime) return Promise.resolve(false);
      if (isPluginRuntime(state.runtime)) {
        disposeActivePluginRuntime();
        state.runtime = null;
        state.view = null;
        state.terminal = null;
        state.session = null;
        state.ending = false;
        state.commandPending = false;
      }
      const runtime = new LocalCoreRuntime({ worldKey: run.world, payload, talents: TALENTS[run.world] || [] });
      const seq = ++lifeSeq;
      preloadWorldArt(run.world);
      return runtime.restore(run).then(async (result) => {
        if (seq !== lifeSeq) { runtime.dispose(); return false; }
        state.worldKey = run.world;
        state.worldPayload = payload;
        state.rootId = Number(run.rootId || 0);
        if (!applyRuntimeResult(runtime, result)) return false;
        state.ending = false;
        state.nextAdvanceAt = 0;
        removeDeathAnim();
        if (state.view && (state.view.finished || state.view.phase === 'ended')) {
          // M5 deferred finish: this run was checkpointed already ended (recordLife
          // had failed before a refresh/switch), because extras.finished restored an
          // ended Session with its reason. Show the death screen instead of the play
          // page and re-attempt recordLife so the life lands in the history.
          state.lastDeathWin = !!runtime.session && runtime.session.current && runtime.session.current.type === 2;
          renderDeathScreen(state.view, state.terminal, { animate: false });
          Promise.resolve(endLife({ animate: false })).catch(() => {});
        } else {
          await waitForWorldArt(run.world);
          clearLog();
          renderHistory(0);
          renderHud();
          renderCurrent(false, nextLogSeq());
          show('play');
          scrollLogToBottom();
        }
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
      anim.screen.classList.remove('is-transitioning');
      anim.screen.inert = false;
      state.deathAnim = null;
    }

    function deathRewardText(amount, status) {
      const n = Math.max(0, Math.trunc(Number(amount) || 0));
      if (!n) return '';
      return status === 'credited'
        ? `获得灵元 +${n}（已入账）`
        : `本局灵元 +${n}（结算保存后入账）`;
    }

    function setDeathRewardStatus(amount, status) {
      const text = deathRewardText(amount, status);
      if (deathView) {
        deathView.update({ rewardText: text });
        return;
      }
      const el = $('#death-reward');
      if (el) el.textContent = text;
    }

    /**
     * PlayingController.finish_life -> DeathAnimator.play(age, win, callback)。
     * 反汇编：win = 当前事件 type == 2；lose 2.8s / win 4.2s（0x377510 两档），
     * 点击可跳过，动画结束回调 show_end。
     */
    function playDeathAnimation(win, year) {
      const duration = win ? 2000 : 1600;
      const screen = $('#screen-death');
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
      const dismiss = () => {
        removeDeathAnim();
        if (screen.classList.contains('active')) screen.querySelector('h2')?.focus({ preventScroll: true });
      };
      overlay.addEventListener('click', dismiss);
      overlay.addEventListener('keydown', (ev) => {
        if (['Enter', ' ', 'Escape'].includes(ev.key)) { ev.preventDefault(); dismiss(); }
      });
      screen.classList.add('is-transitioning');
      screen.inert = true;
      document.body.appendChild(overlay);
      state.deathAnim = { el: overlay, screen, timer: setTimeout(dismiss, duration) };
      overlay.focus({ preventScroll: true });
    }

    function renderDeathScreen(view, terminal, opts) {
      const options = opts || {};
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
      // 正式版结算的灵元回馈（按本局经历事件数）；插件世界保留 expGain=0，不套核心奖励。
      const reward = !isPluginRuntime(state.runtime) && Meta && Meta.data && typeof Meta.lifeReward === 'function'
        ? Meta.lifeReward(eventsPlayed) : 0;
      const rewardText = deathRewardText(reward, 'pending');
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
          rewardText,
          shareStatus: '',
        });
      } else {
        $('#death-summary').innerHTML = `
          <p class="death-age-summary">享年 <b>${year}</b> 岁（${escapeHtml(reason)}）</p>
          <p class="death-last-event">${escapeHtml(lastContent)}</p>
          <p>${escapeHtml(attrText)}</p>
          <p>天赋：<b>${escapeHtml(talents)}</b></p>
          <p>经历事件 <b>${eventsPlayed}</b> 条 · 种子 ${escapeHtml(String(seed))}</p>`;
        const rewardEl = $('#death-reward');
        if (rewardEl) rewardEl.textContent = rewardText;
        const shareStatus = $('#death-share-status');
        if (shareStatus) shareStatus.textContent = '';
      }
      // PlayingController.show_end（0xA887EC +0x3C）先播 AudioManager.back 再显示 EndView。
      if (window.GameAudio) window.GameAudio.sfx('back');
      show('death');
      removeDeathAnim();
      if (options.animate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        playDeathAnimation(!!state.lastDeathWin, year);
      } else {
        $('#screen-death h2')?.focus({ preventScroll: true });
      }
    }

    async function endLife(options) {
      const opts = options || {};
      const view = state.view;
      if (!view) return false;
      if (state.ending) {
        if (isPluginRuntime(state.runtime)) {
          if (pendingFinishPromise) { try { await pendingFinishPromise; } catch (e) { /* reported there */ } }
          return !state.ending;
        }
        // A deferred core finish stays re-enterable while its earlier attempt settles
        // (renderCurrent's timer must not permanently swallow the retry), but never in
        // parallel: wait for the previous attempt to settle before restarting it.
        if (pendingFinishPromise) { try { await pendingFinishPromise; } catch (e) { /* handled there */ } }
        // A settled success keeps state.ending=true for the death screen but must
        // never be committed a second time. Only a failed attempt is retryable.
        if (!state.ending || !terminalFinishFailed) return true;
        state.ending = false;
      }
      state.ending = true;
      terminalFinishFailed = false;
      const runtime = state.runtime;
      const plugin = isPluginRuntime(runtime);
      // 提供的 0.1.0 APK 中 PlayingController.finish_life/show_end 不发经验雨，
      // localAwardNumber 也只有调试入口写入，所以一世结束仍不自动创建经验雨。
      // 正式版 1.0+ 结算会回馈灵元（随经历事件数增长）；这里按 Meta.lifeReward
      // 把本局灵元随 recordLife 一并入账，插件世界维持 expGain=0。
      // M5: the core path persists the ended run until recordLife commits
      // (persistTerminalRun below); the plugin path lets recordLife clear it atomically.
      const terminal = state.terminal || null;
      const worldKey = state.worldKey;
      const rootId = state.rootId;
      const reward = plugin ? 0 : Meta.lifeReward(view && view.eventsPlayed);
      let rewardCredit = null;
      const finish = async () => {
        if (!Store) return true;
        const record = AppRunState && AppRunState.lifeRecordFromView
          ? AppRunState.lifeRecordFromView(view, terminal, worldKey, rootId, 0)
          : null;
        if (plugin) {
          // 插件世界：先 flush 已排队 checkpoint，再由 recordLife 原子清 activeRun 并记流水。
          if (!record) return false;
          await Store.recordLife(record);
          return true;
        }
        // 灵元与人生流水在同一次 recordLife 里提交：失败时内存余额不变，
        // 重试仍从同一个旧余额 + 同一份确定性奖励计算，不会重复发。
        if (record && reward > 0 && Meta && Meta.data) {
          const base = Math.max(0, Math.trunc(Number(Meta.data.unExperience) || 0));
          const balance = base + reward;
          record.profile = Object.assign({}, Meta.data, { unExperience: balance });
          record.expGain = reward;
          rewardCredit = { reward, balance };
        }
        if (Store.clearRun) {
          try { await Store.clearRun(); } catch (e) { /* 清 run 失败也要继续记人生流水 */ }
        }
        if (record) {
          const saved = await Store.recordLife(record);
          if (rewardCredit && Meta && Meta.data) {
            const savedProfile = saved && saved.snapshot && saved.snapshot.profile;
            Meta.data.unExperience = savedProfile && Number.isFinite(Number(savedProfile.unExperience))
              ? Math.max(0, Math.trunc(Number(savedProfile.unExperience)))
              : rewardCredit.balance;
          }
        }
        return true;
      };
      let commitPromise;
      if (checkpoint && typeof checkpoint.critical === 'function') commitPromise = checkpoint.critical('end-life', finish);
      else commitPromise = Promise.resolve().then(finish);
      if (plugin) {
        try {
          const ok = await commitPromise;
          if (ok === false) {
            const err = new Error('life record was not written');
            err.code = 'CHECKPOINT_REJECTED';
            throw err;
          }
        } catch (error) {
          state.ending = false;
          if (typeof console !== 'undefined' && console.warn) {
            console.warn('[app] plugin end-of-life checkpoint failed:', error && (error.code || error.message));
          }
          throw error;
        }
        // recordLife atomically cleared activeRun in the store; drop the in-memory
        // copy too so the home "continue" button does not point at a finished run.
        state.runSave = null;
        paintResume();
        renderDeathScreen(view, terminal, opts);
        return true;
      }
      // ADR-0125 M5 deferred finish: keep the ended run persisted until recordLife
      // succeeds, so a refresh/resume returns to the same death screen instead of
      // silently losing this life's record. On failure the death screen stays up and
      // re-clicking 再次转生 / resuming retries the write first.
      // Show the death screen synchronously: the player must never see or click the
      // ended play screen while the terminal checkpoint / recordLife write is pending.
      renderDeathScreen(view, terminal, opts);
      const attempt = (async () => {
        const persistTerminalRun = async () => {
          try {
            const snapshot = runtime && typeof runtime.serializeTerminal === 'function'
              ? await runtime.serializeTerminal()
              : (runtime && typeof runtime.serialize === 'function' ? await runtime.serialize() : null);
            if (!snapshot) return;
            const terminalRun = buildEngineTerminalRun(runtime, snapshot);
            if (terminalRun && Store) {
              if (checkpoint && typeof checkpoint.markRun === 'function') checkpoint.markRun(terminalRun, 'terminal-run');
              else if (typeof Store.saveRun === 'function') await Store.saveRun(terminalRun);
              if (Store.flush) await Store.flush();
              // Keep the durable copy separate from live state so a recordLife failure
              // still leaves resume able to find this ended run after a refresh.
              deferredTerminalRun = terminalRun;
            }
          } catch (e) { /* persistence best-effort; commit below is the gate */ }
        };
        // Flush the terminal snapshot before recordLife clears activeRun; if that
        // critical write fails, resume later returns to the same death screen.
        await persistTerminalRun().catch(() => {});
        let finishError = null;
        commitPromise.catch(() => {});
        try {
          const ok = await commitPromise;
          if (ok === false) finishError = new Error('life record was not written');
        } catch (error) {
          finishError = error;
        }
        const settledOk = !finishError;
        if (finishError) {
          state.ending = false;
          terminalFinishFailed = true;
          // Resume must be able to reopen this death screen after a refresh.
          state.runSave = deferredTerminalRun || state.runSave;
          if (typeof console !== 'undefined' && console.warn) {
            console.warn('[app] end-of-life commit failed (run kept for retry):', finishError && (finishError.code || finishError.message));
          }
          const status = $('#death-share-status');
          if (status) status.textContent = '结算保存未确认，请稍后点击「再次转生」重试';
          paintResume();
        }
        if (settledOk) {
          // recordLife (critical) already cleared activeRun atomically on success; just
          // drop the in-memory terminal run so resume/again leave a settled state.
          state.runSave = null;
          deferredTerminalRun = null;
          terminalFinishFailed = false;
          if (rewardCredit) setDeathRewardStatus(rewardCredit.reward, 'credited');
          paintResume();
        }
      })();
      pendingFinishPromise = attempt.then(() => { pendingFinishPromise = null; }, () => { pendingFinishPromise = null; });
      return true;
    }

    /** Retry the deferred finish after a failed commit (death screen 再次转生 path). */
    async function retryPendingFinish() {
      while (pendingFinishPromise) {
        try { await pendingFinishPromise; } catch (e) { /* handled in attempt */ }
      }
      const view = state.view;
      if (terminalFinishFailed && view && (view.finished || view.phase === 'ended')) {
        await endLife({ animate: false, retry: true });
      }
      return !terminalFinishFailed;
    }


    /** Ended engine run shaped like activeRun (world/rootId/seed/save/extras). */
    function buildEngineTerminalRun(runtime, snapshot) {
      if (!snapshot || typeof snapshot !== 'object') return null;
      const kind = runtime && runtime.kind === 'sandbox' ? 'plugin' : 'engine';
      const base = {
        kind,
        world: String(snapshot.world || state.worldKey || ''),
        rootId: Number(snapshot.rootId || state.rootId || 0) || 0,
        seed: Number(snapshot.seed) || 0,
        save: snapshot.save || {},
        extras: Object.assign({}, snapshot.extras || {}),
      };
      if (base.extras.history) base.extras.history = base.extras.history.slice(-80);
      return base;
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
        if (isPluginRuntime(runtime)) showHostNotice('推进失败：' + runtimeErrorText(error));
        else if (window.console && console.error) console.error('[app] proceed failed:', runtimeErrorText(error));
        return;
      } finally {
        state.commandPending = false;
      }
      if (!applyRuntimeResult(runtime, result)) return;
      armAdvanceDelay();
      if (isPluginRuntime(runtime)) {
        const saved = await commitPluginResult(runtime, result);
        if (!saved) showHostNotice('操作已生效，但存档尚未确认');
        paintResume();
        // Ended views must not repaint the play screen: endLife renders death instead.
        if (state.view && (state.view.finished || state.view.phase === 'ended')) {
          Promise.resolve(endLife({ animate: true })).catch((error) => {
            showHostNotice('结算保存失败：' + runtimeErrorText(error));
          });
          return;
        }
        renderCurrent(false, historyFrom);
        return;
      }
      if (state.view && (state.view.finished || state.view.phase === 'ended')) {
        // The engine already ended this life (type 1/2 or exhausted pool): settle now;
        // renderCurrent would only double-trigger endLife through its timer.
        Promise.resolve(endLife({ animate: true })).catch((error) => {
          if (window.console && console.warn) console.warn('[app] end-of-life failed:', runtimeErrorText(error));
        });
        return;
      }
      renderCurrent(false, historyFrom);
    }

    async function handleExitWorldClick() {
      const runtime = state.runtime;
      const view = state.view;
      if (!runtime || !view || view.finished || view.phase === 'ended' || state.commandPending || state.ending) return;
      const button = $('#btn-exit-world');
      state.commandPending = true;
      if (button) button.disabled = true;
      try {
        if (isPluginRuntime(runtime)) {
          if (!await commitPluginResult(runtime)) throw new Error('存档未确认');
          leavePluginToHome();
        } else {
          const saved = await persistRun();
          if (saved === false) throw new Error('存档未确认');
          const flushed = checkpoint ? await checkpoint.flush() : await Store.flush?.();
          if (flushed === false) throw new Error('存档未确认');
          if (state.runtime !== runtime) return;
          returnToHome();
          paintResume();
        }
      } catch (error) {
        showHostNotice('保存退出失败，请重试：' + runtimeErrorText(error));
      } finally {
        state.commandPending = false;
        if (button) button.disabled = false;
      }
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
        if (isPluginRuntime(runtime)) showHostNotice('放弃失败：' + runtimeErrorText(error));
        else if (window.console && console.error) console.error('[app] giveUp failed:', runtimeErrorText(error));
        return;
      } finally {
        state.commandPending = false;
      }
      if (!applyRuntimeResult(runtime, result)) return;
      try {
        await endLife({ animate: false });
      } catch (error) {
        if (isPluginRuntime(runtime)) showHostNotice('结算保存失败：' + runtimeErrorText(error));
      }
    }

    function playAgain() {
      const coreEnded = !!(state.view && !isPluginRuntime(state.runtime) &&
        (state.view.finished || state.view.phase === 'ended'));
      // M5 deferred finish: while the terminal commit is pending or previously failed,
      // 再次转生 first retries recordLife; only a confirmed write leaves the death screen.
      if (coreEnded && (pendingFinishPromise || terminalFinishFailed)) {
        Promise.resolve(retryPendingFinish()).then((done) => {
          if (!done) {
            const status = $('#death-share-status');
            if (status) status.textContent = '结算仍未保存，请检查存档服务后重试';
          } else {
            show('home');
            paintResume();
          }
        });
        return;
      }
      // Deferred run kept after a failed commit but the session moved on: clear the
      // durable copy before leaving so resume does not reopen a stale death screen.
      if (deferredTerminalRun) {
        deferredTerminalRun = null;
        state.runSave = null;
        if (Store && Store.clearRun) {
          Promise.resolve(checkpoint && checkpoint.critical ? checkpoint.critical('deferred-clear', () => Store.clearRun()) : Store.clearRun()).catch(() => {});
        }
      }
      returnToHome();
    }

    function returnToHome() {
      removeDeathAnim();
      detachChoices();
      const oldRuntime = state.runtime;
      disposeRuntime(oldRuntime);
      if (isPluginRuntime(oldRuntime)) clearPluginStage();
      state.runtimeKind = null;
      state.pluginSummary = null;
      state.pluginSeed = 0;
      state.pluginLaunchInfo = null;
      state.ending = false;
      terminalFinishFailed = false;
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

      // ADR-0125 M3：插件自绘舞台的宿主外壳按钮 / 错误重试 / 页面卸载时释放 iframe。
      const pluginHomeBtn = document.getElementById('btn-plugin-home');
      if (pluginHomeBtn) pluginHomeBtn.addEventListener('click', leavePluginToHome);
      const pluginGiveUpBtn = document.getElementById('btn-plugin-giveup');
      if (pluginGiveUpBtn) pluginGiveUpBtn.addEventListener('click', giveUpPluginFromShell);
      const pluginErrorRetry = document.getElementById('isekai-plugin-error-retry');
      if (pluginErrorRetry) pluginErrorRetry.addEventListener('click', () => {
        const fn = pluginRetryAction;
        hidePluginError();
        if (typeof fn === 'function') {
          Promise.resolve().then(fn).catch((error) => showPluginError(error, fn));
        }
      });
      const pluginErrorHome = document.getElementById('isekai-plugin-error-home');
      if (pluginErrorHome) pluginErrorHome.addEventListener('click', () => {
        hidePluginError();
        show('home');
        paintResume();
      });
      window.addEventListener('pagehide', () => {
        if (isPluginRuntime(state.runtime)) disposeRuntime(state.runtime);
      });

      // 游玩页外壳/HUD/底部按钮 + 结算页：优先挂载 Preact 组件（app/ui/play-screen.js）。
      // #log 保持空子节点容器，由 SimpleBar 与 appendEventRow 命令式管理。
      const playSection = $('#screen-play');
      if (playSection && PlayScreenFactory) {
        playView = PlayScreenFactory(playSection, {
          onProceed: handleProceedClick,
          onExit: handleExitWorldClick,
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
          canSubmit: false,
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
        $('#btn-exit-world').addEventListener('click', handleExitWorldClick);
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
