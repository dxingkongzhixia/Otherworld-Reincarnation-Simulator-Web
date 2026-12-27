/**
 * AppShell 静态壳组件（ADR-0097 / Phase P5）：
 *   - 主页 HomeScreen（含主页两栏、主菜单、继续上一世、存档工具、人生流水占位）；
 *   - 世界选择 WorldScreen（原版 2×2 面板）；
 *   - 启动健康提示 AdviceScreen / 加载页 LoadingScreen；
 *   - 三个外部脚本驱动的弹窗（save-transfer / store-conflict / remote-auth）外壳。
 *
 * 说明：这些壳只负责首次声明式渲染，保留与 index.html 静态标记完全一致的 id/class/aria/data-* 契约。
 * 外部模块（play.js / meta-ui.js / ui.js / save-transfer.js / store-conflict.js /
 * remote-auth.js）仍在同一批 DOM 节点上做事件绑定与命令式状态更新（resume 文案、storage badge、
 * 云端账号条、流水列表、弹窗文本等），因此壳组件挂载后不会被再次重渲染，避免覆盖外部状态。
 * 无 Preact/htm 时保留 index.html 的静态标记与手写逻辑回退。
 */
(() => {
  const UI = window.IsekaiUI || {};
  const { Preact, html } = UI;
  if (!Preact || !html) {
    window.IsekaiUI = Object.assign(UI, {
      HomeScreen: null, WorldScreen: null, AdviceScreen: null, LoadingScreen: null, mountAppShell: null,
    });
    return;
  }

  function SaveTransferModal() {
    return html`<div class="store-modal-card">
      <h2 id="save-transfer-title">存档导入 / 导出</h2>
      <pre class="store-migrate-body" id="save-transfer-body" data-scrollbar-enhance="transfer-preview" aria-label="????????"></pre>
      <p class="store-migrate-note" id="save-transfer-note"></p>
      <p class="save-transfer-status" id="save-transfer-status"></p>
      <input type="file" id="save-import-file" accept=".sqlite,.db,application/vnd.isekai.save+sqlite" hidden=${true} />
      <div class="store-modal-actions">
        <button class="btn primary" type="button" id="save-export">导出存档</button>
        <button class="btn small" type="button" id="save-import-pick">选择文件导入</button>
        <button class="btn small" type="button" id="save-import-confirm" hidden=${true}>确认导入</button>
        <button class="btn small ghost" type="button" id="save-transfer-close">关闭</button>
      </div>
    </div>`;
  }

  function StoreConflictModal() {
    return html`<div class="store-modal-card">
      <h2>存档冲突</h2>
      <pre class="store-migrate-body" id="store-conflict-body" data-scrollbar-enhance="conflict-preview" aria-label="??????"></pre>
      <p class="store-migrate-note" id="store-conflict-note"></p>
      <div class="store-modal-actions">
        <button class="btn primary" type="button" id="store-conflict-reload">重新载入最新存档</button>
        <button class="btn small" type="button" id="store-conflict-download">下载本地快照</button>
        <button class="btn small ghost" type="button" id="store-conflict-close">关闭</button>
      </div>
    </div>`;
  }

  function RemoteAuthModal() {
    return html`<form class="remote-auth-card" id="remote-auth-form">
      <h2>云端存档</h2>
      <p class="remote-auth-status" id="remote-auth-status">需要登录或绑定账号</p>
      <label>显示名<input id="remote-display" maxlength="32" autocomplete="username" placeholder="2–32 个字符" /></label>
      <label>密码<input id="remote-password" type="password" autocomplete="current-password" placeholder="至少 6 位" /></label>
      <div class="remote-auth-actions">
        <button class="btn primary" type="submit" id="remote-login">登录</button>
        <button class="btn small" type="button" id="remote-bind">绑定新账号</button>
        <button class="btn small ghost" type="button" id="remote-logout" hidden=${true}>退出云端</button>
      </div>
    </form>`;
  }

  function AdviceScreen() {
    return html`<div class="stars"></div>
      <img class="advice-art" id="advice-art" src="assets/健康游戏文案.png" alt="健康游戏提示" />`;
  }

  function LoadingScreen() {
    return html`<div class="stars"></div>
      <img class="loading-logo" src="assets/Game_logo.png" alt="异世界转生模拟器" />
      <p class="loading-status" id="loading-status">事件库更新中<br />（请勿频繁更新，如有异常请退出后重新更新）</p>
      <div class="loading-bar" id="loading-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
        <div class="loading-fill" id="loading-fill"></div>
      </div>
      <span class="loading-percent" id="loading-percent">0%</span>`;
  }

  function HomeScreen() {
    return html`<div class="stars"></div>
      <div class="home-layout">
        <div class="home-hero">
          <div class="home-emblem">
            <div class="home-orbits" aria-hidden="true"></div>
            <h1 class="home-title">异世界转生模拟器</h1>
          </div>
          <p class="home-tagline">一世落幕，下一世由此开始。</p>
        </div>
        <div class="home-side">
          <button class="btn resume" id="btn-resume" type="button" hidden=${true}></button>
          <div class="menu">
            <button class="btn" id="btn-enter" type="button" data-sfx="ui">进入转生</button>
            <button class="btn" id="btn-strengthen" type="button" data-sfx="ui">灵魂强化</button>
            <button class="btn" id="btn-bond" type="button" data-sfx="ui">灵魂羁绊</button>
            <button class="btn" id="btn-giftcode" type="button" data-sfx="ui">礼包兑换</button>
          </div>
          <div class="home-tools">
            <button class="btn small ghost store-mode-btn" id="btn-save-transfer" type="button">存档导入 / 导出</button>
            <div class="remote-account" id="remote-account" hidden=${true}>
              <span class="remote-account-label">云端</span>
              <span class="remote-account-name" id="remote-account-name"></span>
              <button class="btn small ghost" type="button" id="remote-account-logout">退出云端</button>
            </div>
          </div>
          <div class="version"><span class="version-meta">网页复刻 v0.1 · 原版 v1.6.0</span><span class="version-links"><a class="designer-entry" id="btn-designer" href="designer.html">事件设计器</a><span class="version-sep">·</span><a class="repo-link" id="btn-repo" href="https://github.com/dxingkongzhixia/Otherworld-Reincarnation-Simulator-Web" target="_blank" rel="noopener noreferrer">GitHub 仓库</a><span class="version-sep">·</span><a class="repo-link" id="btn-gitee" href="https://gitee.com/marseille1/Otherworld-Reincarnation-Simulator-Web" target="_blank" rel="noopener noreferrer">Gitee 镜像</a></span></div>
          <div class="storage" id="storage-badge"></div>
          <div class="isekai-slot-anchor isekai-slot-home" data-isekai-slot="home.panel"></div>
        </div>
      </div>`;
  }

  function WorldScreen() {
    const C = window.IsekaiContent;
    const D = window.IsekaiWorldDirectory;
    const hasDirectory = !!(D && typeof D.list === 'function' && typeof D.isBuiltinLayout === 'function');
    const entries = hasDirectory ? D.list() : null;
    const worlds = C && C.list ? C.list() : [];
    const builtinLayout = hasDirectory
      ? D.isBuiltinLayout()
      : (!C || !worlds.length || !C.isBuiltinLayout || C.isBuiltinLayout());
    // ADR-0125 M5：槽位锚点由宿主声明，SlotHost 挂载后命令式填充，组件重渲染不得清空。
    const slotAfterList = html`<div class="isekai-slot-anchor isekai-slot-afterlist" data-isekai-slot="world.afterList"></div>`;
    if (builtinLayout) {
      // 基线（magic/xiuxian/city，无额外内容世界）保持原版 2×2 定位卡片结构
      return html`<div class="stars"></div>
        <div class="world-panel">
          <button class="world-back" id="btn-world-back" type="button" data-back="home" aria-label="返回"></button>
          <div class="world-list" role="group" aria-label="选择你要转生的世界">
            <button class="world-card w-xiuxian" data-world="xiuxian" type="button" aria-label="修仙世界">
              <span class="world-card-label"><b>修仙世界</b><small>events_xiuxian · 4554 条事件</small></span>
            </button>
            <button class="world-card w-magic" data-world="magic" type="button" aria-label="魔法世界">
              <span class="world-card-label"><b>魔幻世界</b><small>events_magic · 6188 条事件</small></span>
            </button>
            <button class="world-card w-city disabled" disabled=${true} type="button" aria-label="都市世界：敬请期待">
              <span class="world-card-label"><b>都市世界</b><small>原版「游玩页面待接入」</small></span>
            </button>
            <button class="world-card w-random" id="btn-world-random" type="button" aria-label="随机进入">
              <span class="world-card-label"><b>随机世界</b><small>随机进入魔幻 / 修仙</small></span>
            </button>
          </div>
          ${slotAfterList}
        </div>`;
    }
    // 动态内容/插件世界布局：WorldDirectory 条目 + 可选随机卡
    const dynamicEntries = hasDirectory ? entries : worlds.map((w) => ({
      kind: 'core', id: w.id, name: w.name, description: w.cardDescription || '',
      cardClass: w.cardClass || 'world-card--generic', cardArt: w.cardArt || '',
      cardAria: w.cardAria || w.name, cardDescription: w.cardDescription || '',
      glyph: String(w.name || w.id || '?').slice(0, 1),
      playable: w.playable !== false, available: w.playable !== false, badge: '',
    }));
    const cards = dynamicEntries.map((w) => {
      const disabled = w.playable === false || w.available === false;
      const cls = ['world-card', w.cardClass || 'world-card--generic']
        .concat(disabled ? ['disabled'] : [])
        .join(' ');
      const style = w.cardArt ? { backgroundImage: 'url("' + w.cardArt + '")' } : null;
      const title = disabled && w.unavailableReason && w.unavailableReason.message
        ? w.unavailableReason.message : (w.description || '');
      return html`<button class=${cls} data-world=${w.id} data-kind=${w.kind || 'core'} type="button" disabled=${disabled}
        data-glyph=${String(w.glyph || w.name || w.id || '?').slice(0, 1)}
        aria-label=${w.cardAria || w.name} title=${title} style=${style}>
        ${w.badge ? html`<span class="world-card-badge">${w.badge}</span>` : null}
        <span class="world-card-label"><b>${w.name}</b><small>${w.cardDescription || w.description || ''}</small></span>
      </button>`;
    });
    const cands = hasDirectory && D.randomCandidates
      ? D.randomCandidates()
      : (C.randomCandidates ? C.randomCandidates() : []);
    if (cands.length) {
      cards.push(html`<button class="world-card w-random" id="btn-world-random" type="button" aria-label="随机进入">
        <span class="world-card-label"><b>随机世界</b><small>${hasDirectory && D.randomDescription ? D.randomDescription() : (C.randomDescription ? C.randomDescription() : '随机进入')}</small></span>
      </button>`);
    }
    return html`<div class="stars"></div>
      <div class="world-panel world-panel--dynamic">
        <button class="world-back" id="btn-world-back" type="button" data-back="home" aria-label="返回"></button>
        <div class="world-list world-list--dynamic" role="group" aria-label="选择你要转生的世界">
          ${cards}
        </div>
        ${slotAfterList}
      </div>`;
  }

  function mountInto(selector, vnode) {
    const el = document.querySelector(selector);
    if (!el) return false;
    Preact.render(vnode, el);
    return true;
  }

  function mountAppShell() {
    if (!Preact || !html) return false;
    mountInto('#save-transfer', html`<${SaveTransferModal} />`);
    mountInto('#store-conflict', html`<${StoreConflictModal} />`);
    mountInto('#remote-auth', html`<${RemoteAuthModal} />`);
    mountInto('#screen-advice', html`<${AdviceScreen} />`);
    mountInto('#screen-loading', html`<${LoadingScreen} />`);
    mountInto('#screen-home', html`<${HomeScreen} />`);
    mountInto('#screen-world', html`<${WorldScreen} />`);
    return true;
  }

  function rerenderWorldScreen() {
    if (!Preact || !html) return false;
    return mountInto('#screen-world', html`<${WorldScreen} />`);
  }

  window.IsekaiUI = Object.assign(UI, {
    HomeScreen, WorldScreen, AdviceScreen, LoadingScreen,
    SaveTransferModal, StoreConflictModal, RemoteAuthModal,
    mountAppShell, rerenderWorldScreen,
  });
})();
