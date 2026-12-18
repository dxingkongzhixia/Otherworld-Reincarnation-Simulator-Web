/**
 * P8 plugin formal entry: self-mounting plugin panel that wires the real page's
 * StorePort (plugin_state), PluginSourceStore, PluginManager and PluginHost.
 *
 * Classic script + IIFE: `file://` must keep working. Load it AFTER
 * runtime-boot.js / app.js (so window.Store and window.__isekaiRuntime exist)
 * and after plugin-source-store.js, plugin-host.js and plugin-manager.js:
 *
 *   <script src="plugins/plugin-source-store.js"></script>
 *   <script src="plugins/plugin-host.js"></script>
 *   <script src="plugins/plugin-manager.js"></script>
 *   <script src="plugins/plugin-entry.js"></script>
 *
 * The entry owns its DOM (toggle button + panel + permission-confirm dialog) and
 * injects its own scoped CSS, so index.html needs no pre-existing markup or
 * stylesheet and no IDs other than the ones this file creates.
 *
 * Security boundary (unchanged from plugin-host):
 *   - plugin code runs in a `sandbox="allow-scripts"` iframe (opaque origin);
 *   - capabilities are checked per call against the manifest permissions;
 *   - network goes through the host proxy and the manifest's exact HTTPS origins;
 *   - no access to the game save, account/token, localStorage or IndexedDB;
 *   - the AI facade (web/ai/) is NOT exposed to plugins: capabilities.ai stays false.
 */
(() => {
  if (window.PluginEntry && window.PluginEntry.__booted) return;

  const VERSION = 1;
  const ENTRY_ID = 'isekai-plugin-entry';
  const PANEL_TITLE = '插件管理';
  const PERMISSION_LABELS = {
    'read:session': '读取当前一世只读摘要（世界/年龄/事件数/属性）',
    'read:history': '读取当前一世事件摘要（分页，不含账号字段）',
    'write:ui': '显示插件通知（ui.notify）；注册 UI 槽位（ui.register）',
    'storage': '保存插件自身数据（按清单配额）',
    'network': '通过宿主代理发起网络请求（仅清单声明的 HTTPS 域名与 GET/POST）',
    'content:events': '向世界追加声明式插件事件（EventPack，仅新增 event id 900000000–999999999；不得修改/删除基础事件；下次进入世界生效）',
  };

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function formatBytes(value) {
    const n = Number(value) || 0;
    if (n >= 1024 * 1024) return (n / (1024 * 1024)).toFixed(1) + ' MiB';
    if (n >= 1024) return (n / 1024).toFixed(1) + ' KiB';
    return n + ' B';
  }

  /* ---------------------------------------------------------------- styles */

  const CSS = `
#isekai-plugin-entry { font-family: "Songti SC", "STSong", "SimSun", "Noto Serif SC", serif; color: var(--text, #e8e2d6); }
#isekai-plugin-entry [hidden] { display: none !important; }
#isekai-plugin-toggle {
  position: fixed; top: 12px; right: 56px; z-index: 60;
  width: auto; padding: 7px 12px;
  font-family: inherit; font-size: 13px; letter-spacing: 1px;
  color: var(--text, #e8e2d6);
  background: rgba(20, 14, 42, 0.82);
  border: 1px solid var(--gold-dim, #8a7038);
  border-radius: 3px;
  cursor: pointer;
}
#isekai-plugin-toggle:hover { filter: brightness(1.2); }
#isekai-plugin-panel {
  position: fixed; top: 56px; right: 12px; z-index: 60;
  width: min(380px, calc(100vw - 24px));
  max-height: calc(100vh - 72px);
  overflow-y: auto;
  padding: 12px 14px 14px;
  border: 1px solid var(--gold-dim, #8a7038);
  border-radius: 8px;
  background: #140f2b;
  color: var(--text, #e8e2d6);
  box-shadow: 0 18px 48px rgba(0, 0, 0, 0.55);
  font-size: 13px; line-height: 1.55;
}
#isekai-plugin-entry .plugin-entry-head {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  color: var(--gold, #d9b46a); font-size: 15px; letter-spacing: 2px; margin-bottom: 6px;
}
#isekai-plugin-entry .plugin-entry-close {
  width: 28px; height: 28px; padding: 0;
  background: transparent; border: 1px solid #4a3f6e; border-radius: 50%;
  color: var(--text-dim, #9d94b8); font-size: 15px; line-height: 1; cursor: pointer;
}
#isekai-plugin-entry .plugin-import {
  display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 8px 0 6px;
}
#isekai-plugin-entry .plugin-import input[type="file"] {
  max-width: 100%; font-size: 11px; color: var(--text-dim, #9d94b8);
}
#isekai-plugin-entry .plugin-import .btn,
#isekai-plugin-entry .plugin-actions .btn {
  width: auto; padding: 6px 12px;
  font-family: inherit; font-size: 12px; letter-spacing: 1px; cursor: pointer;
  color: var(--text, #e8e2d6);
  background: linear-gradient(180deg, #241a46, #150e2c);
  border: 1px solid var(--gold-dim, #8a7038);
  border-radius: 3px;
}
#isekai-plugin-entry .plugin-import .btn:hover,
#isekai-plugin-entry .plugin-actions .btn:hover { filter: brightness(1.2); }
#isekai-plugin-entry .plugin-import .btn:disabled,
#isekai-plugin-entry .plugin-actions .btn:disabled { opacity: 0.5; cursor: default; }
#isekai-plugin-entry .plugin-card {
  margin-top: 8px; padding: 10px;
  border: 1px solid #3a2f66; border-radius: 6px;
  background: rgba(28, 20, 58, 0.72);
}
#isekai-plugin-entry .plugin-name { color: #efe6ff; font-size: 14px; letter-spacing: 0.5px; }
#isekai-plugin-entry .plugin-meta {
  margin: 2px 0 4px; color: var(--text-dim, #9d94b8); font-size: 11px;
  overflow-wrap: anywhere;
}
#isekai-plugin-entry .plugin-status { display: block; font-size: 12px; color: var(--text-dim, #9d94b8); }
#isekai-plugin-entry .plugin-card.is-enabled .plugin-status { color: #8fd19e; }
#isekai-plugin-entry .plugin-card.is-error .plugin-status { color: #ff9d9d; }
#isekai-plugin-entry .plugin-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
#isekai-plugin-entry .plugin-error {
  margin: 8px 0; padding: 8px 10px;
  border: 1px solid rgba(255, 125, 125, 0.45); border-radius: 6px;
  background: rgba(80, 20, 30, 0.35); color: #ffc9c9;
  font-size: 12px; line-height: 1.55; overflow-wrap: anywhere;
}
#isekai-plugin-entry .plugin-entry-empty { margin: 8px 0 0; color: var(--text-dim, #9d94b8); font-size: 12px; }
#isekai-plugin-entry .plugin-entry-host { margin-top: 8px; }
#isekai-plugin-entry .plugin-notice {
  margin-top: 6px; padding: 6px 8px;
  border: 1px solid #4a3f6e; border-radius: 6px;
  background: rgba(140, 108, 255, 0.12); color: #e8e2d6;
  font-size: 12px; overflow-wrap: anywhere;
}
#isekai-plugin-entry .plugin-entry-hint {
  margin: 10px 0 0; padding-top: 8px; border-top: 1px dashed #3a2f66;
  color: #d9b46a; font-size: 11px; line-height: 1.55;
}
#isekai-plugin-confirm {
  position: fixed; inset: 0; z-index: 80;
  display: flex; align-items: center; justify-content: center;
  padding: 20px; background: rgba(6, 8, 18, 0.78);
  font-family: "Songti SC", "STSong", "SimSun", "Noto Serif SC", serif;
  color: var(--text, #e8e2d6);
}
#isekai-plugin-confirm .plugin-confirm-card {
  width: min(420px, 100%); max-height: calc(100vh - 40px); overflow-y: auto;
  display: flex; flex-direction: column; gap: 10px;
  padding: 20px; border-radius: 12px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: #151a2b; box-shadow: 0 24px 60px rgba(0, 0, 0, 0.45);
  font-size: 13px; line-height: 1.65;
}
#isekai-plugin-confirm h2 { margin: 0; font-size: 18px; color: var(--gold, #d9b46a); letter-spacing: 2px; }
#isekai-plugin-confirm p { margin: 0; }
#isekai-plugin-confirm .plugin-confirm-name { font-size: 15px; color: #efe6ff; }
#isekai-plugin-confirm .plugin-confirm-id { color: var(--text-dim, #9d94b8); font-size: 12px; overflow-wrap: anywhere; }
#isekai-plugin-confirm .plugin-confirm-label { color: #d9b46a; font-size: 12px; }
#isekai-plugin-confirm ul { margin: 0; padding-left: 18px; }
#isekai-plugin-confirm li { margin: 3px 0; }
#isekai-plugin-confirm code {
  padding: 1px 5px; border-radius: 4px; background: #0d1220;
  color: #f2f5ff; font-size: 11px; font-family: Consolas, "Courier New", monospace;
}
#isekai-plugin-confirm .plugin-confirm-warn {
  padding: 8px 10px; border-radius: 8px;
  border: 1px solid rgba(255, 210, 120, 0.35); background: rgba(60, 44, 18, 0.45);
  color: #ffe5ad; font-size: 12px;
}
#isekai-plugin-confirm .plugin-confirm-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 4px; }
#isekai-plugin-confirm .plugin-confirm-actions button {
  width: auto; padding: 8px 14px;
  font-family: inherit; font-size: 13px; letter-spacing: 1px; cursor: pointer;
  color: var(--text, #e8e2d6); background: transparent;
  border: 1px solid #4a3f6e; border-radius: 3px;
}
#isekai-plugin-confirm .plugin-confirm-actions button[data-action="approve"] {
  border-color: var(--gold, #d9b46a);
  background: linear-gradient(180deg, #6a4b55, #2a1a5e);
  color: #fff;
}
`;

  function injectStyle() {
    if (document.getElementById(ENTRY_ID + '-style')) return;
    const style = document.createElement('style');
    style.id = ENTRY_ID + '-style';
    style.textContent = CSS;
    (document.head || document.documentElement).appendChild(style);
  }

  /* ------------------------------------------------------- host data bridge */

  /**
   * plugin_state persistence goes through the existing StorePort surface. The
   * StoreCompat facade exposes the adapter that keeps revision tracking in sync
   * with the app's own writes; fall back to a direct StorePort only if needed.
   */
  function resolvePluginStateStore() {
    const store = window.Store;
    if (store) {
      const adapter = store.adapter;
      if (adapter && typeof adapter.loadPluginState === 'function' && typeof adapter.savePluginState === 'function') return adapter;
      if (typeof store.loadPluginState === 'function' && typeof store.savePluginState === 'function') return store;
    }
    const runtime = window.__isekaiRuntime;
    if (runtime && runtime.store && typeof runtime.store.loadPluginState === 'function' && typeof runtime.store.savePluginState === 'function') {
      return runtime.store;
    }
    return null;
  }

  /**
   * Describes whether plugin_state survives a reload under the current store
   * mode. Used only for an honest hint in the panel; all v6 StorePort backends
   * (local SQLite service / hosted remote) persist pluginState.
   */
  function pluginStatePersistence() {
    if (!resolvePluginStateStore()) {
      return { persistent: false, reason: '未找到 StorePort：本次会话内可管理插件，但插件索引不会跨刷新保留。' };
    }
    return { persistent: true, reason: '' };
  }

  /**
   * Source-code namespace for the browser-side PluginSourceStore. The hosted
   * store is per account, so plugin code must not be shared between accounts
   * on the same origin. RemoteSqliteStore.account is filled once the store has
   * opened (before plugin_state/restore reads the source store).
   */
  function pluginSourceScope() {
    const remote = window.__remoteStore;
    if (remote && remote.account) {
      const who = remote.account.guestId || remote.account.displayName || '';
      if (who) return 'remote:' + String(who);
    }
    const runtime = window.__isekaiRuntime;
    if (runtime && runtime.mode === 'hosted') return 'remote:unauthenticated';
    return 'local';
  }

  /** Read-only snapshot of the current life. No account/token/save fields. */
  function readSession() {
    const app = window.__isekai || null;
    const session = app && app.session ? app.session : null;
    const runSave = app && app.runSave ? app.runSave : null;
    let attrs = null;
    if (session && session.attrs && typeof session.attrs === 'object') {
      attrs = {};
      for (const key of Object.keys(session.attrs)) {
        const value = session.attrs[key];
        if (typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean') attrs[key] = value;
      }
    }
    // E2 custom resources are part of the live session state; expose a
    // sanitized scalar copy just like attrs (never definitions/assets/save).
    let resources = null;
    if (session && session.resources && typeof session.resources === 'object') {
      resources = {};
      for (const key of Object.keys(session.resources)) {
        const value = session.resources[key];
        if (typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean') resources[key] = value;
      }
    }
    // `rootId` is 0 before a life starts, even when a saved run is waiting to be
    // resumed; fall back to the run's root in that case.
    const rootId = app && app.rootId ? Number(app.rootId)
      : (runSave && runSave.rootId != null ? Number(runSave.rootId) : null);
    return {
      active: Boolean(session),
      world: app && app.worldKey ? String(app.worldKey) : (runSave && runSave.world ? String(runSave.world) : null),
      rootId,
      year: session && typeof session.year === 'number' ? session.year : null,
      eventsPlayed: session && typeof session.eventsPlayed === 'number' ? session.eventsPlayed : null,
      finished: session ? Boolean(session.finished) : null,
      attrs,
      resources,
      hasSavedRun: Boolean(runSave),
    };
  }

  /** Paginated event summaries of the current life; never includes account data. */
  function readHistory(payload) {
    const app = window.__isekai || null;
    const session = app && app.session ? app.session : null;
    const history = session && Array.isArray(session.history) ? session.history : [];
    const rawOffset = Number(payload && payload.offset);
    const rawLimit = Number(payload && payload.limit);
    const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.min(history.length, Math.floor(rawOffset))) : 0;
    const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(100, Math.floor(rawLimit))) : 20;
    const items = history.slice(offset, offset + limit).map((entry, index) => ({
      index: offset + index,
      year: entry && typeof entry.year === 'number' ? entry.year : null,
      eventId: entry && entry.id != null ? Number(entry.id) : null,
      content: String(entry && entry.content != null ? entry.content : '').slice(0, 500),
      delta: entry && entry.delta != null ? String(entry.delta).slice(0, 200) : null,
    }));
    return { items, total: history.length, offset, limit };
  }

  function buildHostContext() {
    let base = null;
    try {
      const runtime = window.__isekaiRuntime;
      if (runtime && typeof runtime.toJSON === 'function') base = runtime.toJSON();
    } catch (e) { base = null; }
    base = base || {};
    // `plugins` is true because this entry is loaded; `ai` stays false: the AI
    // facade is not reachable from plugins (ADR-0003 / ADR-0060).
    const capabilities = Object.assign({}, base.capabilities || {}, { plugins: true, ai: false });
    return {
      mode: base.mode || 'local',
      apiVersion: base.apiVersion || 1,
      clientVersion: base.clientVersion || '0.2.0',
      capabilities,
    };
  }

  /**
   * runtime-boot ships `capabilities.plugins:false` because it cannot know
   * whether the plugin scripts were loaded. Once this entry boots the capability
   * is real, so reflect it on the runtime object too (no runtime-boot edit).
   * `ai` stays false: the AI facade is not wired to plugins.
   */
  function markRuntimePluginsAvailable() {
    try {
      const runtime = window.__isekaiRuntime;
      if (runtime && runtime.capabilities && typeof runtime.capabilities === 'object') {
        runtime.capabilities.plugins = true;
        runtime.capabilities.ai = false;
      }
    } catch (e) { /* ignore */ }
  }

  function hostFetch(url, init) {
    if (typeof window.fetch !== 'function') return Promise.reject(new Error('fetch is unavailable'));
    return window.fetch(url, init);
  }

  /* ------------------------------------------------------ confirm dialog UI */

  let pendingConfirm = null;

  function cancelPendingConfirm() {
    if (pendingConfirm) {
      const cancel = pendingConfirm;
      pendingConfirm = null;
      cancel();
    }
  }

  function summarizePermissions(manifest) {
    const rows = [];
    for (const perm of manifest.permissions || []) {
      let detail = PERMISSION_LABELS[perm] || '';
      if (perm === 'storage' && manifest.storage) {
        detail = '保存插件自身数据（配额 ' + formatBytes(manifest.storage.quotaBytes) + '）';
      }
      if (perm === 'network' && manifest.network) {
        const domains = (manifest.network.domains || []).join(', ');
        const methods = (manifest.network.methods || ['GET']).join(' / ');
        detail = '通过宿主代理请求 ' + domains + '（' + methods + '）';
      }
      rows.push({ perm, detail });
    }
    return rows;
  }

  /**
   * Asked by PluginManager.install BEFORE anything is persisted. Resolves true
   * only when the user explicitly approves the manifest's permissions.
   */
  function confirmInstall(manifest) {
    cancelPendingConfirm();
    return new Promise((resolve) => {
      const overlay = el('div', 'plugin-confirm-overlay');
      overlay.id = 'isekai-plugin-confirm';
      overlay.setAttribute('role', 'dialog');
      overlay.setAttribute('aria-modal', 'true');
      overlay.setAttribute('aria-labelledby', 'isekai-plugin-confirm-title');

      const card = el('div', 'plugin-confirm-card');
      const title = el('h2', 'plugin-confirm-title', '确认安装插件');
      title.id = 'isekai-plugin-confirm-title';
      card.appendChild(title);
      card.appendChild(el('p', 'plugin-confirm-name', String(manifest.name || '') + ' · ' + String(manifest.version || '')));
      card.appendChild(el('p', 'plugin-confirm-id',
        'ID: ' + String(manifest.id || '') + ' · 入口: ' + String(manifest.entry || '') +
        ' · apiVersion ' + String(manifest.apiVersion)));

      const rows = summarizePermissions(manifest);
      if (!rows.length) {
        card.appendChild(el('p', '', '此插件未申请任何权限。'));
      } else {
        card.appendChild(el('p', 'plugin-confirm-label', '安装后将授予以下权限：'));
        const list = el('ul', 'plugin-confirm-perms');
        for (const row of rows) {
          const li = el('li');
          li.appendChild(el('code', '', row.perm));
          li.appendChild(document.createTextNode(' ' + row.detail));
          list.appendChild(li);
        }
        card.appendChild(list);
      }

      card.appendChild(el('p', 'plugin-confirm-warn',
        '插件将运行在 sandbox iframe（sandbox="allow-scripts"，opaque origin）中，不能直接访问页面 DOM、' +
        '游戏存档、Cookie、登录凭据、localStorage 或 IndexedDB。联网只能走宿主代理，且仅限清单声明的 HTTPS 域名与 GET/POST。'));
      if ((manifest.permissions || []).includes('content:events')) {
        card.appendChild(el('p', 'plugin-confirm-warn',
          '事件包是声明式 JSON（只能向已有世界追加事件，ID 保留段 900000000–999999999，pid 必须指向已有事件或本包新增事件）；' +
          '不能修改/删除基础事件、不能注入脚本；只在下次进入世界/续玩构建世界时合并，禁用或卸载插件后不再注入。'));
      }
      card.appendChild(el('p', 'plugin-confirm-warn',
        '当前版本没有插件签名/来源校验，也不向插件开放 AI 能力。请只安装你信任的插件源码。'));

      const actions = el('div', 'plugin-confirm-actions');
      const cancelButton = el('button', '', '取消');
      cancelButton.type = 'button';
      cancelButton.dataset.action = 'cancel';
      cancelButton.dataset.sfx = 'none';
      const approveButton = el('button', '', '允许并安装');
      approveButton.type = 'button';
      approveButton.dataset.action = 'approve';
      approveButton.dataset.sfx = 'none';
      actions.appendChild(cancelButton);
      actions.appendChild(approveButton);
      card.appendChild(actions);
      overlay.appendChild(card);

      let settled = false;
      let settledValue = false;
      function finish(value) {
        if (settled) return;
        settled = true;
        settledValue = Boolean(value);
        document.removeEventListener('keydown', onKey, true);
        overlay.remove();
        if (pendingConfirm === cancel) pendingConfirm = null;
        resolve(settledValue);
      }
      function cancel() { finish(false); }
      function onKey(event) {
        if (event.key === 'Escape') {
          event.preventDefault();
          finish(false);
        }
      }

      cancelButton.addEventListener('click', () => finish(false));
      approveButton.addEventListener('click', () => finish(true));
      overlay.addEventListener('click', (event) => { if (event.target === overlay) finish(false); });
      document.addEventListener('keydown', onKey, true);

      pendingConfirm = cancel;
      document.body.appendChild(overlay);
      try { approveButton.focus(); } catch (e) { /* ignore */ }
    });
  }

  /* --------------------------------------------------------------- mounting */

  function mountDom() {
    injectStyle();
    const root = el('div', 'plugin-entry-root');
    root.id = ENTRY_ID;
    root.dataset.pluginEntry = 'root';

    const toggle = el('button', 'plugin-entry-toggle', '插件');
    toggle.type = 'button';
    toggle.id = 'isekai-plugin-toggle';
    toggle.title = '插件管理';
    toggle.setAttribute('aria-controls', 'isekai-plugin-panel');
    toggle.setAttribute('aria-expanded', 'false');
    toggle.dataset.sfx = 'none';

    const panel = el('div', 'plugin-entry-panel');
    panel.id = 'isekai-plugin-panel';
    panel.hidden = true;
    panel.setAttribute('role', 'region');
    panel.setAttribute('aria-label', PANEL_TITLE);

    const head = el('div', 'plugin-entry-head');
    head.appendChild(el('span', 'plugin-entry-title', PANEL_TITLE));
    const close = el('button', 'plugin-entry-close', '×');
    close.type = 'button';
    close.id = 'isekai-plugin-close';
    close.title = '关闭';
    close.setAttribute('aria-label', '关闭插件面板');
    close.dataset.sfx = 'none';
    head.appendChild(close);

    const body = el('div', 'plugin-entry-body');
    body.id = 'isekai-plugin-body';
    const host = el('div', 'plugin-entry-host');
    host.id = 'isekai-plugin-host';
    const hint = el('p', 'plugin-entry-hint');
    hint.id = 'isekai-plugin-store-hint';
    hint.hidden = true;

    panel.appendChild(head);
    panel.appendChild(body);
    panel.appendChild(host);
    panel.appendChild(hint);
    root.appendChild(toggle);
    root.appendChild(panel);
    document.body.appendChild(root);
    return { root, toggle, panel, close, body, host, hint };
  }

  function boot() {
    if (window.__ISEKAI_FILE_BLOCKED__) return;
    if (window.PluginEntry && window.PluginEntry.__booted) return;
    if (!window.PluginManager || !window.PluginHost) {
      if (typeof console !== 'undefined' && console.warn) {
        console.warn('[plugin-entry] prerequisites missing: load plugin-host.js, plugin-manager.js and plugin-source-store.js before plugin-entry.js');
      }
      return;
    }

    let dom;
    try {
      dom = mountDom();
    } catch (e) {
      if (typeof console !== 'undefined' && console.warn) console.warn('[plugin-entry] mount failed:', e && e.message ? e.message : e);
      return;
    }

    let resolvePacksReady = null;
    let packsReadySettled = false;
    const packsReady = new Promise((resolve) => { resolvePacksReady = resolve; });
    function signalPacksReady() {
      if (packsReadySettled) return;
      packsReadySettled = true;
      try { if (resolvePacksReady) resolvePacksReady(); } catch (e) { /* ignore */ }
    }

    const sourceStore = window.PluginSourceStore
      ? window.PluginSourceStore.create({ scope: pluginSourceScope })
      : null;
    const stateStore = resolvePluginStateStore();
    markRuntimePluginsAvailable();
    const hostContext = buildHostContext();

    let manager;
    try {
      manager = window.PluginManager.create({
        store: stateStore,
        sourceStore,
        container: dom.body,
        hostContainer: dom.host,
        showTitle: false,
        autoResume: true,
        confirmInstall,
        context: hostContext,
        getSession: () => readSession(),
        listHistory: (payload) => readHistory(payload),
        fetchImpl: hostFetch,
        onPacksReady: signalPacksReady,
      });
    } catch (e) {
      dom.body.appendChild(el('p', 'plugin-error', '插件管理器初始化失败：' + (e && e.message ? e.message : e)));
      return;
    }

    let isOpen = false;
    let initialized = false;
    let restoreError = null;

    function setOpen(next) {
      isOpen = Boolean(next);
      dom.panel.hidden = !isOpen;
      dom.toggle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
      if (!isOpen) cancelPendingConfirm();
    }

    const persistence = pluginStatePersistence();
    if (!persistence.persistent && persistence.reason) {
      dom.hint.textContent = persistence.reason;
      dom.hint.hidden = false;
    }

    function onKeyDown(event) {
      if (event.key !== 'Escape') return;
      if (pendingConfirm) return; // the confirm dialog handles its own Escape
      if (isOpen) setOpen(false);
    }

    dom.toggle.addEventListener('click', () => setOpen(!isOpen));
    dom.close.addEventListener('click', () => setOpen(false));
    document.addEventListener('keydown', onKeyDown);

    const api = {
      version: VERSION,
      __booted: true,
      initialized: false,
      restoreError: null,
      manager,
      sourceStore,
      stateStore,
      context: hostContext,
      persistence,
      root: dom.root,
      panel: dom.panel,
      toggleButton: dom.toggle,
      closeButton: dom.close,
      body: dom.body,
      hostArea: dom.host,
      ready: null,
      packsReady,
      sourceScope: pluginSourceScope,
      isOpen: () => isOpen,
      open: () => setOpen(true),
      close: () => setOpen(false),
      toggle: () => setOpen(!isOpen),
      /** Re-render the current list (e.g. after an external manager call). */
      refresh: () => { if (manager) manager.render(); },
      /** Cancel an open permission-confirm dialog (resolves it as refused). */
      cancelConfirm: cancelPendingConfirm,
      /** E4 event pack runtime store (debug/test hook; same object as window.PluginEventPack) */
      eventPacks: window.PluginEventPack || null,
    };
    window.PluginEntry = api;

    /**
     * Re-evaluate persistence after restore: an open failure (local RPC
     * unreachable, remote session invalid / auth overlay up) makes the restore
     * fail, so the hint computed at mount time can be stale.
     */
    function refreshPersistenceHint() {
      const next = pluginStatePersistence();
      api.persistence = next;
      if (!next.persistent && next.reason) {
        dom.hint.textContent = next.reason;
        dom.hint.hidden = false;
      } else {
        dom.hint.textContent = '';
        dom.hint.hidden = true;
      }
      return next;
    }

    api.ready = (async () => {
      try {
        await manager.restore();
      } catch (e) {
        restoreError = { code: (e && e.code) || 'PLUGIN_ERROR', message: (e && e.message) || String(e) };
        api.restoreError = restoreError;
        if (typeof manager._recordError === 'function') manager._recordError(e);
        else manager.lastError = restoreError;
        try { manager.render(); } catch (renderError) { /* ignore */ }
      }
      signalPacksReady();
      if (restoreError) {
        const reason = '读取插件索引失败（' + restoreError.code + '）：' + restoreError.message +
          '；本次会话内仍可管理插件，但不会跨刷新保留。';
        dom.hint.textContent = reason;
        dom.hint.hidden = false;
        api.persistence = { persistent: false, reason };
      } else {
        refreshPersistenceHint();
      }
      initialized = true;
      api.initialized = true;
      return api;
    })();

    return api;
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();
