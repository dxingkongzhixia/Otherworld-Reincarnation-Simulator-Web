/**
 * ADR-0125 M2: new extension management panel (replaces the retired web/plugins panel).
 * Imports v2 ZIP packages into PluginLibrary, shows permissions, enables/disables/
 * uninstalls, and wires WorldDirectory into the app shell/play resume labels.
 * Classic script + IIFE; DOM is created here (no index.html markup needed).
 */
(() => {
  const Library = window.IsekaiPluginLibrary;
  const DirectoryFactory = window.IsekaiWorldDirectoryFactory;
  const Loader = window.IsekaiPackageLoader;
  if (!Library || !DirectoryFactory || !Loader) throw new Error('extension library/directory/package-loader must load before panel.js');

  const PERMISSION_TEXT = {
    'content:worlds': '向世界列表添加本插件声明的世界',
    'world:runtime': '在世界舞台运行本插件的沙箱页面（可绘制自己的界面与逻辑；不能访问宿主页面/存档）',
    'ui:slots': '向宿主指定页面位置添加沙箱小部件（不能覆盖宿主按钮/弹窗）',
    storage: '在本插件的独立存储区保存数据（受配额限制）',
    network: '通过宿主的受限代理请求声明的 HTTPS 站点（不含宿主 Cookie）',
    'read:session': '读取当前这一世的脱敏摘要（不含账号/令牌/存档）',
    'read:history': '读取当前这一世的事件摘要（分页、截断）',
    'write:ui': '向宿主通知区发送文本通知',
    'content:events': '保留权限位（首版不授予旧 EventPack 能力）',
  };
  const WARNING_TEXT = '该插件可在自己的沙箱页面内绘制任意界面并运行任意逻辑；仍不能访问宿主页面/存档，除非授予对应宿主机能力。';

  function el(tag, attrs, text) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v === undefined || v === null || v === false) continue;
        if (k === 'className') node.className = v;
        else if (k === 'dataset') Object.assign(node.dataset, v);
        else if (k === 'style') node.style.cssText = v;
        else node.setAttribute(k, v === true ? '' : String(v));
      }
    }
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function injectStyle() {
    if (document.getElementById('isekai-extension-style')) return;
    const style = document.createElement('style');
    style.id = 'isekai-extension-style';
    style.textContent = [
      '#isekai-extension-toggle{position:fixed;top:calc(12px + var(--safe-top,0px));right:calc(var(--stage-left,0px) + 56px + var(--safe-right,0px));z-index:60;padding:7px 12px;border-radius:999px;border:1px solid rgba(227,184,115,.55);background:rgba(24,20,38,.88);color:#f1e7d0;font-size:13px;cursor:pointer;box-shadow:0 2px 10px rgba(0,0,0,.28)}',
      '#isekai-extension-toggle:hover{border-color:#e3b873}',
      '#isekai-fullscreen-toggle{position:fixed;top:calc(12px + var(--safe-top,0px));right:calc(var(--stage-left,0px) + 116px + var(--safe-right,0px));z-index:60;padding:7px 12px;border-radius:999px;border:1px solid rgba(227,184,115,.55);background:rgba(24,20,38,.88);color:#f1e7d0;font-size:13px;cursor:pointer;box-shadow:0 2px 10px rgba(0,0,0,.28);white-space:nowrap}',
      '#isekai-fullscreen-toggle:hover{border-color:#e3b873}',
      '#isekai-extension-panel{position:fixed;top:calc(54px + var(--safe-top,0px));right:calc(var(--stage-left,0px) + 12px + var(--safe-right,0px));z-index:61;width:min(420px,calc(var(--stage-w,100vw) - 24px - var(--safe-left,0px) - var(--safe-right,0px)));max-height:min(70vh,620px);overflow:auto;background:#1e1a2e;color:#f1eee7;border:1px solid rgba(227,184,115,.4);border-radius:12px;padding:12px;box-shadow:0 12px 36px rgba(0,0,0,.5);font-size:13px;line-height:1.55}',
      'body:has(#screen-play.active) #isekai-extension-toggle,body:has(#screen-play.active) #isekai-fullscreen-toggle{top:auto;bottom:calc(12px + var(--safe-bottom,0px))}',
      'body:has(#screen-play.active) #isekai-extension-panel{top:auto;bottom:calc(56px + var(--safe-bottom,0px));max-height:calc(100dvh - 120px - var(--safe-top,0px) - var(--safe-bottom,0px))}',
      '#isekai-extension-panel[hidden]{display:none}',
      '.isekai-ext-head{display:flex;align-items:center;justify-content:space-between;font-weight:700;font-size:15px;margin-bottom:8px}',
      '.isekai-ext-head button{background:transparent;border:0;color:#d9c9a6;font-size:18px;cursor:pointer}',
      '.isekai-ext-row{display:flex;gap:8px;align-items:center;margin:8px 0}',
      '.isekai-ext-row input[type=file]{flex:1;min-width:0;color:#e9e2d0;font-size:12px}',
      '.isekai-ext-btn{background:#3a3158;color:#f1eee7;border:1px solid rgba(227,184,115,.4);border-radius:8px;padding:6px 10px;cursor:pointer;font-size:12px}',
      '.isekai-ext-btn:hover{border-color:#e3b873}',
      '.isekai-ext-btn.primary{background:#6a4d23;border-color:#e3b873}',
      '.isekai-ext-btn.ghost{background:transparent}',
      '.isekai-ext-error{color:#ffb4a8;background:rgba(120,30,30,.25);border:1px solid rgba(255,150,130,.35);border-radius:8px;padding:6px 8px;margin:6px 0;word-break:break-word}',
      '.isekai-ext-status{color:#c8bda6;font-size:12px;margin:4px 0}',
      '.isekai-plugin-card{border:1px solid rgba(255,255,255,.12);border-radius:10px;padding:10px;margin:8px 0;background:rgba(255,255,255,.03)}',
      '.isekai-plugin-card h4{margin:0 0 3px;font-size:14px;color:#ffe8bb}',
      '.isekai-plugin-meta{color:#b7accf;font-size:11px;word-break:break-all;margin-bottom:4px}',
      '.isekai-plugin-worlds{color:#d8cdea;font-size:12px;margin:4px 0 6px}',
      '.isekai-plugin-actions{display:flex;gap:6px;flex-wrap:wrap;align-items:center}',
      '#isekai-extension-confirm{position:fixed;inset:0;z-index:80;background:rgba(10,8,18,.7);display:flex;align-items:center;justify-content:center;padding:16px}',
      '#isekai-extension-confirm[hidden]{display:none}',
      '.isekai-ext-dialog{width:min(480px,100%);max-height:80vh;overflow:auto;background:#221d34;color:#f1eee7;border:1px solid rgba(227,184,115,.45);border-radius:12px;padding:16px;font-size:13px;line-height:1.6}',
      '.isekai-ext-dialog h3{margin:0 0 6px;font-size:16px;color:#ffe8bb}',
      '.isekai-ext-dialog ul{margin:6px 0 8px;padding-left:20px}',
      '.isekai-ext-dialog .warn{color:#ffd6a0;background:rgba(120,80,20,.25);border-radius:8px;padding:7px 9px;margin:8px 0}',
      '.isekai-ext-dialog .actions{display:flex;justify-content:flex-end;gap:8px;margin-top:10px}',
    ].join('\n');
    (document.head || document.documentElement).appendChild(style);
  }

  let booted = false;
  const state = {
    initialized: false,
    scope: null,
    library: null,
    directory: null,
    error: '',
    pending: null,
    confirmResolve: null,
    options: null,
    dom: null,
  };

  function setError(message) {
    state.error = message || '';
    if (!state.dom) return;
    state.dom.error.textContent = state.error;
    state.dom.error.hidden = !state.error;
  }

  function closeConfirm(accepted) {
    if (state.dom) state.dom.confirm.hidden = true;
    const resolve = state.confirmResolve;
    state.confirmResolve = null;
    state.pending = null;
    if (resolve) resolve(!!accepted);
  }

  function showConfirm(manifest, parsed) {
    return new Promise((resolve) => {
      state.confirmResolve = resolve;
      state.pending = parsed;
      const box = state.dom.confirmBody;
      box.innerHTML = '';
      box.appendChild(el('h3', null, '允许安装此扩展？'));
      box.appendChild(el('div', null, `${manifest.name} · ${manifest.id} · v${manifest.version}`));
      const permTitle = el('div', { style: 'margin-top:8px;font-weight:700' }, '此扩展申请的权限：');
      box.appendChild(permTitle);
      const list = el('ul');
      for (const p of manifest.permissions || []) {
        list.appendChild(el('li', null, `${PERMISSION_TEXT[p] || p}`));
      }
      box.appendChild(list);
      if ((manifest.permissions || []).length) box.appendChild(el('div', { className: 'warn' }, WARNING_TEXT));
      else box.appendChild(el('div', { className: 'warn' }, '此扩展不申请任何宿主能力。'));
      if (manifest.network && manifest.network.domains && manifest.network.domains.length) {
        box.appendChild(el('div', { className: 'isekai-plugin-meta' }, '网络域名：' + manifest.network.domains.join('、')));
      }
      if (manifest.storage && manifest.storage.quotaBytes !== undefined) {
        box.appendChild(el('div', { className: 'isekai-plugin-meta' }, '存储配额：' + manifest.storage.quotaBytes + ' 字节'));
      }
      const actions = el('div', { className: 'actions' });
      const cancel = el('button', { type: 'button', className: 'isekai-ext-btn', id: 'isekai-extension-confirm-cancel' }, '取消');
      const accept = el('button', { type: 'button', className: 'isekai-ext-btn primary', id: 'isekai-extension-confirm-accept' }, '允许并安装');
      cancel.addEventListener('click', () => closeConfirm(false));
      accept.addEventListener('click', () => closeConfirm(true));
      actions.appendChild(cancel);
      actions.appendChild(accept);
      box.appendChild(actions);
      state.dom.confirm.hidden = false;
    });
  }

  async function refresh() {
    if (!state.dom) return;
    const listEl = state.dom.list;
    listEl.innerHTML = '';
    if (!state.library) {
      listEl.appendChild(el('div', { className: 'isekai-ext-status' }, '请先登录云端账号后再管理扩展（登录后刷新页面）。'));
      return;
    }
    let plugins = [];
    try {
      plugins = await state.library.listPlugins();
    } catch (e) {
      setError((e.code || 'PLUGIN_LIBRARY_ERROR') + ': ' + (e.message || e));
      return;
    }
    state.dom.status.textContent = plugins.length
      ? `已安装 ${plugins.length} 个扩展 · 数据范围：${state.scope}`
      : `尚未安装扩展 · 数据范围：${state.scope}`;
    for (const plugin of plugins) {
      let summary = null;
      try { summary = await state.library.getSummary(plugin.pluginId); } catch (e) { /* show card without summary */ }
      const card = el('div', { className: 'isekai-plugin-card', dataset: { pluginId: plugin.pluginId } });
      const manifest = summary && summary.package ? summary.package.manifest : null;
      card.appendChild(el('h4', null, (manifest && manifest.name) || plugin.name || plugin.pluginId));
      card.appendChild(el('div', { className: 'isekai-plugin-meta' },
        `${plugin.pluginId} · 启用版本 v${plugin.activeVersion || '-'} · ${plugin.enabled ? '已启用' : '未启用'} · 已安装 ${ (plugin.versions || []).join(' / ') }`));
      const worldsText = summary && summary.package && summary.package.worlds
        ? summary.package.worlds.map((w) => `${w.entry.name}（${w.worldId} · ${w.entry.runtime ? 'runtime' : 'data'} · ${w.entry.flow || 'standard'}/${w.entry.uiMode || 'host'}）`).join('；')
        : '';
      if (worldsText) card.appendChild(el('div', { className: 'isekai-plugin-worlds' }, '世界：' + worldsText));
      // ADR-0125 M5：显示该包贡献的宿主 UI 槽位（含 SDK 兼容判定）。
      const uiList = manifest && Array.isArray(manifest.ui) ? manifest.ui : [];
      if (uiList.length) {
        const Ext = window.IsekaiExtensionContract;
        const sdkVer = (Ext && Ext.defaultSdkVersion) || '2.0.0';
        const parts = uiList.map((item) => {
          let blocked = false;
          try {
            if (item.minSdkVersion && Ext && typeof Ext.compareSemver === 'function' && Ext.compareSemver(item.minSdkVersion, sdkVer) > 0) blocked = true;
          } catch (e) { blocked = true; }
          return `${item.title || item.id}→${item.slot}${blocked ? '（需 SDK ≥' + item.minSdkVersion + '，暂不挂载）' : ''}`;
        });
        card.appendChild(el('div', { className: 'isekai-plugin-worlds' }, '界面槽位：' + parts.join('；')));
      }
      const actions = el('div', { className: 'isekai-plugin-actions' });
      if (!plugin.enabled) {
        const enable = el('button', { type: 'button', className: 'isekai-ext-btn primary', dataset: { action: 'enable' } }, '启用');
        enable.addEventListener('click', async () => {
          setError('');
          try {
            await state.library.enable(plugin.pluginId);
            state.dom.status.textContent = `已启用 ${plugin.pluginId}`;
          } catch (e) { setError((e.code || 'PLUGIN_LIBRARY_ERROR') + ': ' + (e.message || e)); }
          await refresh();
        });
        actions.appendChild(enable);
      } else {
        const disable = el('button', { type: 'button', className: 'isekai-ext-btn', dataset: { action: 'disable' } }, '禁用');
        disable.addEventListener('click', async () => {
          setError('');
          try { await state.library.disable(plugin.pluginId); state.dom.status.textContent = `已禁用 ${plugin.pluginId}`; }
          catch (e) { setError((e.code || 'PLUGIN_LIBRARY_ERROR') + ': ' + (e.message || e)); }
          await refresh();
        });
        actions.appendChild(disable);
      }
      if ((plugin.versions || []).length > 1) {
        const select = el('select', { dataset: { action: 'version' }, 'aria-label': '启用版本' });
        for (const v of plugin.versions) {
          const opt = el('option', { value: v }, 'v' + v);
          if (v === plugin.activeVersion) opt.selected = true;
          select.appendChild(opt);
        }
        select.addEventListener('change', async () => {
          setError('');
          try { await state.library.activate(plugin.pluginId, select.value); }
          catch (e) { setError((e.code || 'PLUGIN_LIBRARY_ERROR') + ': ' + (e.message || e)); }
          await refresh();
        });
        actions.appendChild(select);
      }
      const uninstall = el('button', { type: 'button', className: 'isekai-ext-btn ghost', dataset: { action: 'uninstall' } }, '卸载');
      uninstall.addEventListener('click', async () => {
        setError('');
        try { await state.library.uninstall(plugin.pluginId); state.dom.status.textContent = `已卸载 ${plugin.pluginId}`; }
        catch (e) { setError((e.code || 'PLUGIN_LIBRARY_ERROR') + ': ' + (e.message || e)); }
        await refresh();
      });
      actions.appendChild(uninstall);
      card.appendChild(actions);
      listEl.appendChild(card);
    }
  }

  async function importFromFile(file) {
    setError('');
    if (!file) { setError('请选择 .zip / .isekai-plugin 文件'); return; }
    let buffer;
    try { buffer = await file.arrayBuffer(); } catch (e) { setError('无法读取文件：' + (e.message || e)); return; }
    if (!state.library) { setError('当前模式需要登录云端账号后才能安装扩展'); return; }
    let parsed;
    try {
      parsed = await Loader.parsePackage(buffer);
    } catch (e) {
      setError((e.code || 'PLUGIN_PACKAGE_INVALID') + ': ' + (e.message || e));
      return;
    }
    const manifest = parsed.descriptor.manifest;
    const accepted = await showConfirm(manifest, parsed);
    if (!accepted) {
      state.dom.status.textContent = '已取消安装 ' + manifest.name;
      return;
    }
    try {
      const res = await state.library.install(buffer);
      if (res.version && (manifest.permissions || []).length) {
        await state.library.grantPermissions(manifest.id, manifest.permissions);
      }
      state.dom.status.textContent = res.idempotent
        ? `已存在 ${manifest.name} v${manifest.version}（未改动）`
        : `已安装 ${manifest.name} v${manifest.version}（默认未启用）`;
    } catch (e) {
      setError((e.code || 'PLUGIN_LIBRARY_ERROR') + ': ' + (e.message || e));
    }
    await refresh();
  }

  function buildDom() {
    injectStyle();
    const toggle = el('button', { type: 'button', id: 'isekai-extension-toggle', 'aria-label': '扩展管理' }, '扩展');
    const fullscreen = el('button', { type: 'button', id: 'isekai-fullscreen-toggle', 'aria-label': '进入全屏', 'aria-pressed': 'false' }, '全屏');
    const fsElement = () => document.fullscreenElement || document.webkitFullscreenElement || null;
    const syncFullscreen = () => {
      const on = !!fsElement();
      fullscreen.textContent = on ? '退出全屏' : '全屏';
      fullscreen.setAttribute('aria-label', on ? '退出全屏' : '进入全屏');
      fullscreen.setAttribute('aria-pressed', on ? 'true' : 'false');
    };
    const isTouchMobile = () => {
      try {
        return window.matchMedia('(pointer: coarse)').matches || /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
      } catch (e) { return false; }
    };
    // 全屏只铺满浏览器窗口，不进入横屏模式：触屏设备进入全屏后锁定竖屏，退出时解除。
    const lockPortraitFullscreen = async () => {
      const orientation = screen.orientation;
      if (!isTouchMobile() || !orientation || typeof orientation.lock !== 'function') return;
      try { await orientation.lock('portrait'); } catch (e) { /* 桌面/浏览器不支持时忽略 */ }
    };
    const unlockOrientation = () => {
      const orientation = screen.orientation;
      if (!isTouchMobile() || !orientation || typeof orientation.unlock !== 'function') return;
      try { orientation.unlock(); } catch (e) { /* ignore */ }
    };
    fullscreen.addEventListener('click', async () => {
      const root = document.documentElement;
      try {
        if (fsElement()) {
          const exit = document.exitFullscreen || document.webkitExitFullscreen;
          if (exit) await exit.call(document);
          unlockOrientation();
        } else {
          const request = root.requestFullscreen || root.webkitRequestFullscreen;
          if (request) {
            await request.call(root);
            await lockPortraitFullscreen();
          }
        }
      } catch (e) { /* 浏览器拒绝全屏时保持原状态 */ }
      syncFullscreen();
    });
    document.addEventListener('fullscreenchange', syncFullscreen);
    document.addEventListener('webkitfullscreenchange', syncFullscreen);
    syncFullscreen();
    const panel = el('aside', { id: 'isekai-extension-panel', hidden: true, 'aria-label': '扩展管理面板' });
    const head = el('div', { className: 'isekai-ext-head' });
    head.appendChild(el('span', null, '扩展管理'));
    const close = el('button', { type: 'button', id: 'isekai-extension-close', 'aria-label': '关闭扩展面板' }, '×');
    head.appendChild(close);
    panel.appendChild(head);
    const status = el('div', { className: 'isekai-ext-status', id: 'isekai-extension-status' }, '正在加载扩展库…');
    panel.appendChild(status);
    const importRow = el('div', { className: 'isekai-ext-row' });
    const fileInput = el('input', { type: 'file', id: 'isekai-extension-file', accept: '.zip,.isekai-plugin,application/zip' });
    const importBtn = el('button', { type: 'button', className: 'isekai-ext-btn primary', id: 'isekai-extension-import' }, '导入扩展包');
    importRow.appendChild(fileInput);
    importRow.appendChild(importBtn);
    panel.appendChild(importRow);
    const error = el('div', { className: 'isekai-ext-error', id: 'isekai-extension-error', role: 'alert', hidden: true });
    panel.appendChild(error);
    const list = el('div', { id: 'isekai-extension-list' });
    panel.appendChild(list);
    const confirm = el('div', { id: 'isekai-extension-confirm', role: 'dialog', 'aria-modal': 'true', hidden: true });
    const confirmBody = el('div', { className: 'isekai-ext-dialog' });
    confirm.appendChild(confirmBody);
    document.body.appendChild(toggle);
    document.body.appendChild(fullscreen);
    document.body.appendChild(panel);
    document.body.appendChild(confirm);
    toggle.addEventListener('click', () => { panel.hidden = !panel.hidden; if (!panel.hidden) refresh(); });
    close.addEventListener('click', () => { panel.hidden = true; });
    importBtn.addEventListener('click', () => importFromFile(fileInput.files && fileInput.files[0]));
    fileInput.addEventListener('change', () => { if (fileInput.files && fileInput.files[0]) importFromFile(fileInput.files[0]); });
    confirm.addEventListener('click', (ev) => { if (ev.target === confirm) closeConfirm(false); });
    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        if (!confirm.hidden) closeConfirm(false);
        else panel.hidden = true;
      }
    });
    state.dom = { toggle, fullscreen, panel, status, fileInput, importBtn, error, list, confirm, confirmBody, close };
  }

  async function init(options) {
    if (booted) return api.ready;
    booted = true;
    state.options = options || {};
    buildDom();
    const scope = Library.resolveScope(window.__isekaiRuntime, window.__remoteStore);
    state.scope = scope;
    if (!scope) {
      state.library = null;
      state.directory = DirectoryFactory.create({ content: state.options.content || window.IsekaiContent, library: null });
      await state.directory.ready;
      window.IsekaiWorldDirectory = state.directory;
      await refresh();
      state.initialized = true;
      api.ready = Promise.resolve(api);
      return api;
    }
    try {
      const library = new Library({ scope });
      await library.open();
      state.library = library;
      const directory = DirectoryFactory.create({ content: state.options.content || window.IsekaiContent, library });
      state.directory = directory;
      window.IsekaiWorldDirectory = directory;
      directory.subscribe(() => {
        if (typeof state.options.onDirectoryChange === 'function') {
          try { state.options.onDirectoryChange(directory); } catch (e) { /* host callback error */ }
        }
      });
      await directory.ready;
      await refresh();
    } catch (e) {
      setError((e.code || 'PLUGIN_LIBRARY_ERROR') + ': ' + (e.message || e));
    }
    state.initialized = true;
    api.ready = Promise.resolve(api);
    return api;
  }

  const api = {
    init,
    ready: Promise.resolve(null),
    open() { if (state.dom) { state.dom.panel.hidden = false; refresh(); } },
    close() { if (state.dom) state.dom.panel.hidden = true; },
    toggle() { if (state.dom) { state.dom.panel.hidden = !state.dom.panel.hidden; if (!state.dom.panel.hidden) refresh(); } },
    refresh,
    isOpen() { return !!(state.dom && !state.dom.panel.hidden); },
    get library() { return state.library; },
    get directory() { return state.directory; },
    get scope() { return state.scope; },
    get error() { return state.error; },
    get initialized() { return state.initialized; },
  };
  if (typeof window !== 'undefined') window.IsekaiExtensionPanel = api;
})();
