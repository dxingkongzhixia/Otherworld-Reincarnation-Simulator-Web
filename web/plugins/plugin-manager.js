/**
 * P8 plugin manager: install / enable / disable / uninstall / restore and
 * persist the plugin index through StorePort plugin_state.
 * Classic script + IIFE; wired into the page by plugin-entry.js (which owns the
 * panel, the permission-confirm dialog and the real StorePort / host context).
 */
(() => {
  const MANAGER_ID = 'isekai.plugin-manager';

  function err(code, message, details) {
    const e = new Error(message || code);
    e.code = code;
    if (details) e.details = details;
    return e;
  }

  function PluginManager(options) {
    const opts = options || {};
    this.store = opts.store || null;
    this.sourceStore = opts.sourceStore || null;
    this.showImport = opts.showImport !== false;
    this.showTitle = opts.showTitle !== false;
    this.container = opts.container || null;
    this.hostContainer = opts.hostContainer || opts.container || null;
    this.hostFactory = opts.hostFactory || ((hostOptions) => new window.PluginHost(hostOptions));
    this.confirmInstall = opts.confirmInstall || (() => true);
    // Restore re-enables plugins that were enabled when the page last saved
    // state. plugin-entry passes true explicitly; the default keeps restore
    // resuming by default so an enabled plugin is not silently shown as running.
    this.autoResume = opts.autoResume !== false;
    this.context = opts.context || {};
    this.getSession = opts.getSession || (() => null);
    this.listHistory = opts.listHistory || (() => []);
    this.fetchImpl = opts.fetchImpl || null;
    this.plugins = new Map();
    this.lastError = null;
  }

  /** Record the last user-visible failure (code, message, optional manifest errors). */
  PluginManager.prototype._recordError = function _recordError(error) {
    const source = error && error.error ? error.error : error;
    const info = {
      code: (source && source.code) || 'PLUGIN_ERROR',
      message: (source && source.message) || String(source || 'unknown error'),
    };
    const details = source && source.details;
    if (details && Array.isArray(details.errors) && details.errors.length) {
      info.errors = details.errors.map((item) => ({
        path: item && item.path ? String(item.path) : '',
        message: item && item.message ? String(item.message) : '',
      }));
    }
    this.lastError = info;
    return info;
  };

  /** Drop the notice left by a plugin iframe once it is disabled or uninstalled. */
  PluginManager.prototype._clearNotices = function _clearNotices(pluginId) {
    if (!this.hostContainer || typeof this.hostContainer.querySelectorAll !== 'function') return;
    const nodes = this.hostContainer.querySelectorAll('.plugin-notice');
    for (const node of nodes) {
      if (!node || !node.parentNode) continue;
      if (pluginId === undefined || (node.dataset && node.dataset.pluginId === pluginId)) {
        node.parentNode.removeChild(node);
      }
    }
  };

  PluginManager.prototype.install = async function install(input) {
    const manifest = input && input.manifest;
    const validation = window.PluginHost.validateManifest(manifest);
    if (!validation.ok) {
      const failure = err('VALIDATION_FAILED', 'invalid plugin manifest', { errors: validation.errors });
      this._recordError(failure);
      throw failure;
    }
    if (this.plugins.has(manifest.id)) {
      const failure = err('VALIDATION_FAILED', 'plugin already installed: ' + manifest.id);
      this._recordError(failure);
      throw failure;
    }
    let approved;
    try {
      approved = await this.confirmInstall(manifest);
    } catch (e) {
      this._recordError(e);
      throw e;
    }
    if (!approved) {
      const failure = err('PERMISSION_DENIED', 'plugin permissions were not approved');
      this._recordError(failure);
      throw failure;
    }
    const code = input.code || '';
    if (this.sourceStore && typeof this.sourceStore.put === 'function') {
      try {
        await this.sourceStore.put(manifest.id, { manifest: validation.manifest, code });
      } catch (e) {
        this._recordError(e);
        throw e;
      }
    }
    this.plugins.set(manifest.id, {
      manifest: validation.manifest,
      code,
      enabled: false,
      host: null,
      error: null,
    });
    try {
      await this.save();
    } catch (e) {
      // Do not leave a half-installed plugin behind when the index cannot be
      // persisted: drop the in-memory entry and its source.
      this.plugins.delete(manifest.id);
      if (this.sourceStore && typeof this.sourceStore.delete === 'function') {
        try { await this.sourceStore.delete(manifest.id); } catch (cleanupError) { /* keep the original failure */ }
      }
      this._recordError(e);
      this.render();
      throw e;
    }
    this.lastError = null;
    this.render();
    if (input.autoEnable) await this.enable(manifest.id);
    return this.get(manifest.id);
  };

  PluginManager.prototype.enable = async function enable(pluginId) {
    const plugin = this.plugins.get(pluginId);
    if (!plugin) throw err('NOT_FOUND', 'plugin not installed: ' + pluginId);
    if (plugin.enabled && plugin.host) return plugin;
    let host = null;
    try {
      if (!plugin.code && this.sourceStore) {
        const source = await this.sourceStore.get(pluginId);
        if (source && source.code) plugin.code = source.code;
      }
      if (!plugin.code) throw err('NOT_FOUND', 'plugin source is missing: ' + pluginId);
      host = this.hostFactory({
        manifest: plugin.manifest,
        code: plugin.code,
        container: this.hostContainer,
        context: this.context,
        getSession: this.getSession,
        listHistory: this.listHistory,
        fetchImpl: this.fetchImpl,
        onEvent: (event) => this._onEvent(pluginId, event),
      });
      await host.start();
      plugin.host = host;
      plugin.enabled = true;
      plugin.error = null;
      await this.save();
      this.lastError = null;
      this.render();
      return plugin;
    } catch (e) {
      // A failure after host.start() (e.g. savePluginState) must not leak a
      // running iframe: stop whatever was started and persist the disabled state.
      const running = plugin.host || host;
      if (running && typeof running.stop === 'function') {
        try { running.stop(); } catch (stopError) { /* ignore */ }
      }
      plugin.host = null;
      plugin.error = this._recordError(e);
      plugin.enabled = false;
      try { await this.save(); } catch (saveError) { /* keep the original failure */ }
      this.render();
      throw e;
    }
  };

  PluginManager.prototype.disable = async function disable(pluginId) {
    const plugin = this.plugins.get(pluginId);
    if (!plugin) throw err('NOT_FOUND', 'plugin not installed: ' + pluginId);
    if (plugin.host) {
      try { plugin.host.stop(); } catch (e) { /* ignore */ }
    }
    this._clearNotices(pluginId);
    plugin.host = null;
    plugin.enabled = false;
    plugin.error = null;
    await this.save();
    this.lastError = null;
    this.render();
    return plugin;
  };

  PluginManager.prototype.uninstall = async function uninstall(pluginId) {
    const plugin = this.plugins.get(pluginId);
    if (!plugin) throw err('NOT_FOUND', 'plugin not installed: ' + pluginId);
    if (plugin.host) {
      try { plugin.host.stop(); } catch (e) { /* ignore */ }
    }
    this._clearNotices(pluginId);
    this.plugins.delete(pluginId);
    if (this.sourceStore && typeof this.sourceStore.delete === 'function') {
      try { await this.sourceStore.delete(pluginId); } catch (e) { /* ignore */ }
    }
    await this.save();
    this.lastError = null;
    this.render();
    return true;
  };

  PluginManager.prototype._onEvent = function _onEvent(pluginId, event) {
    const plugin = this.plugins.get(pluginId);
    if (plugin) plugin.lastEvent = event;
  };

  PluginManager.prototype.get = function get(pluginId) {
    return this.plugins.get(pluginId) || null;
  };

  PluginManager.prototype.list = function list() {
    return Array.from(this.plugins.values()).map((p) => ({
      manifest: p.manifest,
      enabled: p.enabled,
      error: p.error,
    }));
  };

  PluginManager.prototype._serialize = function _serialize() {
    return {
      plugins: Array.from(this.plugins.values()).map((p) => {
        const item = { manifest: p.manifest, enabled: p.enabled };
        if (!this.sourceStore) item.code = p.code;
        return item;
      }),
    };
  };

  PluginManager.prototype.save = async function save() {
    if (!this.store || typeof this.store.savePluginState !== 'function') return null;
    return this.store.savePluginState(MANAGER_ID, { version: 1, state: this._serialize() });
  };

  PluginManager.prototype.restore = async function restore() {
    if (!this.store || typeof this.store.loadPluginState !== 'function') {
      this.render();
      return this.list();
    }
    const loaded = await this.store.loadPluginState(MANAGER_ID);
    this.plugins.clear();
    const pending = [];
    if (loaded && loaded.state && Array.isArray(loaded.state.plugins)) {
      for (const item of loaded.state.plugins) {
        if (!item || !item.manifest) continue;
        const validation = window.PluginHost.validateManifest(item.manifest);
        if (!validation.ok) continue;
        let code = item.code || '';
        if (this.sourceStore && typeof this.sourceStore.get === 'function') {
          try {
            const source = await this.sourceStore.get(item.manifest.id);
            code = source && source.code ? source.code : '';
          } catch (e) {
            code = '';
          }
        }
        this.plugins.set(item.manifest.id, {
          manifest: validation.manifest,
          code,
          enabled: false,
          host: null,
          error: null,
        });
        if (item.enabled === true && this.autoResume) pending.push(item.manifest.id);
      }
    }
    this.render();
    // Enabled-before-reload plugins are started again only after the list is
    // rebuilt; a single failing plugin records its own error and does not block
    // the others.
    for (const id of pending) {
      try {
        await this.enable(id);
      } catch (e) { /* plugin.error + lastError are recorded by enable() */ }
    }
    return this.list();
  };

  PluginManager.prototype.installFromJson = async function installFromJson(manifestText, code, autoEnable) {
    let manifest;
    try {
      manifest = JSON.parse(manifestText);
    } catch (e) {
      const failure = err('VALIDATION_FAILED', 'manifest is not valid JSON');
      this._recordError(failure);
      throw failure;
    }
    return this.install({ manifest, code, autoEnable });
  };

  PluginManager.prototype._readFile = function _readFile(file) {
    if (file && typeof file.text === 'function') return file.text();
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(reader.error || new Error('file read failed'));
      reader.readAsText(file);
    });
  };

  PluginManager.prototype.installFromFiles = async function installFromFiles(files, autoEnable) {
    const list = Array.from(files || []).filter(Boolean);
    const manifestFile = list.find((f) => /\.json$/i.test(f.name || ''));
    const codeFile = list.find((f) => /\.js$/i.test(f.name || ''));
    if (!manifestFile || !codeFile) {
      const failure = err('VALIDATION_FAILED', 'select one manifest .json and one .js file');
      this._recordError(failure);
      throw failure;
    }
    const manifestText = await this._readFile(manifestFile);
    const code = await this._readFile(codeFile);
    return this.installFromJson(manifestText, code, autoEnable);
  };

  PluginManager.prototype.mount = function mount(container) {
    this.container = container || this.container;
    this.render();
    return this;
  };

  PluginManager.prototype.render = function render() {
    if (!this.container) return;
    const root = this.container;
    root.innerHTML = '';
    if (this.showTitle) {
      const title = document.createElement('div');
      title.className = 'plugin-manager-title';
      title.textContent = '插件';
      root.appendChild(title);
    }
    if (this.showImport) {
      const form = document.createElement('div');
      form.className = 'plugin-import';
      const manifestInput = document.createElement('input');
      manifestInput.type = 'file';
      manifestInput.accept = '.json,application/json';
      manifestInput.dataset.role = 'manifest';
      manifestInput.title = '选择 manifest.json';
      manifestInput.setAttribute('aria-label', '选择插件清单 manifest.json');
      const codeInput = document.createElement('input');
      codeInput.type = 'file';
      codeInput.accept = '.js,text/javascript';
      codeInput.dataset.role = 'code';
      codeInput.title = '选择 plugin.js';
      codeInput.setAttribute('aria-label', '选择插件代码 plugin.js');
      const button = document.createElement('button');
      button.className = 'btn';
      button.textContent = '导入插件';
      button.type = 'button';
      button.addEventListener('click', () => {
        this.lastError = null;
        this.installFromFiles([manifestInput.files[0], codeInput.files[0]]).catch((e) => {
          this._recordError(e);
          this.render();
        });
      });
      form.appendChild(manifestInput);
      form.appendChild(codeInput);
      form.appendChild(button);
      root.appendChild(form);
    }
    if (this.lastError) {
      const info = this.lastError;
      const box = document.createElement('div');
      box.className = 'plugin-error';
      box.setAttribute('role', 'alert');
      box.dataset.code = info.code || 'PLUGIN_ERROR';
      let text = '操作失败（' + (info.code || 'PLUGIN_ERROR') + '）：' + (info.message || '');
      if (Array.isArray(info.errors) && info.errors.length) {
        text += ' · ' + info.errors.map((item) => (item.path || '') + ' ' + (item.message || '')).join('；');
      }
      box.textContent = text;
      root.appendChild(box);
    }
    for (const [id, plugin] of this.plugins) {
      const card = document.createElement('div');
      card.className = 'plugin-card' + (plugin.enabled ? ' is-enabled' : '') + (plugin.error ? ' is-error' : '');
      card.dataset.pluginId = id;
      const name = document.createElement('div');
      name.className = 'plugin-name';
      name.textContent = plugin.manifest.name + ' · ' + plugin.manifest.version;
      const meta = document.createElement('div');
      meta.className = 'plugin-meta';
      meta.textContent = id + ' · ' + (plugin.manifest.permissions || []).join(', ');
      const status = document.createElement('span');
      status.className = 'plugin-status';
      status.textContent = plugin.enabled ? '已启用' : (plugin.error ? '错误：' + plugin.error.code : '未启用');
      const actions = document.createElement('div');
      actions.className = 'plugin-actions';
      const toggle = document.createElement('button');
      toggle.className = 'btn';
      toggle.type = 'button';
      toggle.textContent = plugin.enabled ? '禁用' : '启用';
      toggle.addEventListener('click', () => {
        (plugin.enabled ? this.disable(id) : this.enable(id)).catch((e) => {
          this._recordError(e);
          this.render();
        });
      });
      const remove = document.createElement('button');
      remove.className = 'btn';
      remove.type = 'button';
      remove.textContent = '卸载';
      remove.addEventListener('click', () => {
        this.uninstall(id).catch((e) => {
          this._recordError(e);
          this.render();
        });
      });
      actions.appendChild(toggle);
      actions.appendChild(remove);
      card.appendChild(name);
      card.appendChild(meta);
      card.appendChild(status);
      card.appendChild(actions);
      root.appendChild(card);
    }
    if (!this.plugins.size) {
      const empty = document.createElement('p');
      empty.className = 'plugin-entry-empty';
      empty.textContent = this.showImport
        ? '尚未安装插件：选择 manifest.json 与 plugin.js 后点击「导入插件」。'
        : '尚未安装插件。';
      root.appendChild(empty);
    }
  };

  PluginManager.create = function create(options) {
    return new PluginManager(options);
  };

  window.PluginManager = PluginManager;
})();
