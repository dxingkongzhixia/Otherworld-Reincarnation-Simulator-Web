/**
 * P8 plugin manager prototype: install / enable / disable / uninstall and
 * persist the plugin index through StorePort plugin_state.
 * Classic script; not loaded by web/index.html yet.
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
    this.container = opts.container || null;
    this.hostContainer = opts.hostContainer || opts.container || null;
    this.hostFactory = opts.hostFactory || ((hostOptions) => new window.PluginHost(hostOptions));
    this.confirmInstall = opts.confirmInstall || (() => true);
    this.context = opts.context || {};
    this.getSession = opts.getSession || (() => null);
    this.listHistory = opts.listHistory || (() => []);
    this.fetchImpl = opts.fetchImpl || null;
    this.plugins = new Map();
    this.lastError = null;
  }

  PluginManager.prototype.install = async function install(input) {
    const manifest = input && input.manifest;
    const validation = window.PluginHost.validateManifest(manifest);
    if (!validation.ok) throw err('VALIDATION_FAILED', 'invalid plugin manifest', { errors: validation.errors });
    if (this.plugins.has(manifest.id)) throw err('VALIDATION_FAILED', 'plugin already installed: ' + manifest.id);
    const approved = await this.confirmInstall(manifest);
    if (!approved) throw err('PERMISSION_DENIED', 'plugin permissions were not approved');
    const code = input.code || '';
    if (this.sourceStore && typeof this.sourceStore.put === 'function') {
      await this.sourceStore.put(manifest.id, { manifest: validation.manifest, code });
    }
    this.plugins.set(manifest.id, {
      manifest: validation.manifest,
      code,
      enabled: false,
      host: null,
      error: null,
    });
    await this.save();
    this.render();
    if (input.autoEnable) await this.enable(manifest.id);
    return this.get(manifest.id);
  };

  PluginManager.prototype.enable = async function enable(pluginId) {
    const plugin = this.plugins.get(pluginId);
    if (!plugin) throw err('NOT_FOUND', 'plugin not installed: ' + pluginId);
    if (plugin.enabled && plugin.host) return plugin;
    if (!plugin.code && this.sourceStore) {
      const source = await this.sourceStore.get(pluginId);
      if (source && source.code) plugin.code = source.code;
    }
    if (!plugin.code) throw err('NOT_FOUND', 'plugin source is missing: ' + pluginId);
    try {
      const host = this.hostFactory({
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
      this.render();
      return plugin;
    } catch (e) {
      plugin.error = { code: e.code || 'PLUGIN_ERROR', message: e.message || String(e) };
      plugin.enabled = false;
      plugin.host = null;
      this.lastError = plugin.error;
      await this.save();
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
    plugin.host = null;
    plugin.enabled = false;
    plugin.error = null;
    await this.save();
    this.render();
    return plugin;
  };

  PluginManager.prototype.uninstall = async function uninstall(pluginId) {
    const plugin = this.plugins.get(pluginId);
    if (!plugin) throw err('NOT_FOUND', 'plugin not installed: ' + pluginId);
    if (plugin.host) {
      try { plugin.host.stop(); } catch (e) { /* ignore */ }
    }
    this.plugins.delete(pluginId);
    if (this.sourceStore && typeof this.sourceStore.delete === 'function') {
      try { await this.sourceStore.delete(pluginId); } catch (e) { /* ignore */ }
    }
    await this.save();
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
    if (!this.store || typeof this.store.loadPluginState !== 'function') return this.list();
    const loaded = await this.store.loadPluginState(MANAGER_ID);
    if (!loaded || !loaded.state || !Array.isArray(loaded.state.plugins)) return this.list();
    this.plugins.clear();
    for (const item of loaded.state.plugins) {
      if (!item || !item.manifest) continue;
      const validation = window.PluginHost.validateManifest(item.manifest);
      if (!validation.ok) continue;
      let code = item.code || '';
      if (this.sourceStore && typeof this.sourceStore.get === 'function') {
        const source = await this.sourceStore.get(item.manifest.id);
        code = source && source.code ? source.code : '';
      }
      this.plugins.set(item.manifest.id, {
        manifest: validation.manifest,
        code,
        enabled: false,
        host: null,
        error: null,
      });
    }
    this.render();
    return this.list();
  };

  PluginManager.prototype.installFromJson = async function installFromJson(manifestText, code, autoEnable) {
    let manifest;
    try { manifest = JSON.parse(manifestText); } catch (e) { throw err('VALIDATION_FAILED', 'manifest is not valid JSON'); }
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
    const list = Array.from(files || []);
    const manifestFile = list.find((f) => /\.json$/i.test(f.name || ''));
    const codeFile = list.find((f) => /\.js$/i.test(f.name || ''));
    if (!manifestFile || !codeFile) throw err('VALIDATION_FAILED', 'select one manifest .json and one .js file');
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
    const title = document.createElement('div');
    title.className = 'plugin-manager-title';
    title.textContent = '插件';
    root.appendChild(title);
    if (this.showImport) {
      const form = document.createElement('div');
      form.className = 'plugin-import';
      const manifestInput = document.createElement('input');
      manifestInput.type = 'file';
      manifestInput.accept = '.json,application/json';
      manifestInput.dataset.role = 'manifest';
      const codeInput = document.createElement('input');
      codeInput.type = 'file';
      codeInput.accept = '.js,text/javascript';
      codeInput.dataset.role = 'code';
      const button = document.createElement('button');
      button.className = 'btn';
      button.textContent = '导入插件';
      button.addEventListener('click', () => {
        this.installFromFiles([manifestInput.files[0], codeInput.files[0]]).catch((e) => {
          this.lastError = { code: e.code || 'VALIDATION_FAILED', message: e.message || String(e) };
          this.render();
        });
      });
      form.appendChild(manifestInput);
      form.appendChild(codeInput);
      form.appendChild(button);
      root.appendChild(form);
    }
    for (const [id, plugin] of this.plugins) {
      const card = document.createElement('div');
      card.className = 'plugin-card';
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
      toggle.textContent = plugin.enabled ? '禁用' : '启用';
      toggle.addEventListener('click', () => {
        (plugin.enabled ? this.disable(id) : this.enable(id)).catch((e) => {
          plugin.error = { code: e.code || 'PLUGIN_ERROR', message: e.message || String(e) };
          this.render();
        });
      });
      const remove = document.createElement('button');
      remove.className = 'btn';
      remove.textContent = '卸载';
      remove.addEventListener('click', () => {
        this.uninstall(id).catch(() => {});
      });
      actions.appendChild(toggle);
      actions.appendChild(remove);
      card.appendChild(name);
      card.appendChild(meta);
      card.appendChild(status);
      card.appendChild(actions);
      root.appendChild(card);
    }
  };

  PluginManager.create = function create(options) {
    return new PluginManager(options);
  };

  window.PluginManager = PluginManager;
})();
