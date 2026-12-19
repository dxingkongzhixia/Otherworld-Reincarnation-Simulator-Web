/**
 * ADR-0125 M2/M3: WorldDirectory — merges core/content worlds with enabled plugin worlds.
 * Home/world cards and resume labels read this facade; plugin worlds never masquerade
 * as host payloads and are not required to boot an iframe just to render cards.
 *
 * M3/M4: enabled runtime and declarative worlds become playable/available (standard or
 * custom flow) and join randomCandidates when randomSelectable !== false. Missing,
 * disabled, package-shape, version, API and SDK diagnostics for resume are preserved.
 * Classic script + IIFE; factory exposed as window.IsekaiWorldDirectoryFactory.
 */
(() => {
  const C = (typeof window !== 'undefined' && window.IsekaiExtensionContract) || null;

  function pluginWorldAvailability(entry, manifest, apiVersion) {
    const e = entry || {};
    const m = manifest || {};
    const sdkVersion = (C && C.defaultSdkVersion) || '2.0.0';
    const hostApi = (C && C.apiVersion) || 2;
    if (apiVersion !== undefined && apiVersion !== null && apiVersion !== hostApi) {
      return { available: false, code: 'PLUGIN_API_INCOMPATIBLE', message: '插件存档 API 版本不兼容' };
    }
    if (C && typeof C.compareSemver === 'function') {
      try {
        if (e.minApiVersion !== undefined && e.minApiVersion > hostApi) {
          return { available: false, code: 'PLUGIN_API_INCOMPATIBLE', message: `插件世界需要 API ≥ ${e.minApiVersion}` };
        }
        if (e.minSdkVersion && C.compareSemver(e.minSdkVersion, sdkVersion) > 0) {
          return { available: false, code: 'SDK_VERSION_INCOMPATIBLE', message: `插件世界需要 SDK ≥ ${e.minSdkVersion}` };
        }
        if (m.minSdkVersion && C.compareSemver(m.minSdkVersion, sdkVersion) > 0) {
          return { available: false, code: 'SDK_VERSION_INCOMPATIBLE', message: `插件需要 SDK ≥ ${m.minSdkVersion}` };
        }
      } catch (err) {
        return { available: false, code: 'SDK_VERSION_INCOMPATIBLE', message: '插件版本声明无效' };
      }
    }
    if (e.runtime) return { available: true, code: '', message: '' };
    if (e.data) return { available: true, code: '', message: '' };
    return { available: false, code: 'WORLD_UNAVAILABLE', message: '插件世界缺少运行时入口' };
  }

  function pluginEntriesFromLibraryWorlds(list) {
    return (list || []).map((raw) => {
      const entry = raw.entry || {};
      const pluginName = raw.pluginName || (raw.manifest && raw.manifest.name) || raw.pluginId;
      const name = entry.name || raw.localId || raw.id;
      const description = entry.description || (pluginName + ' · 插件世界');
      const availability = pluginWorldAvailability(entry, raw.manifest || {}, raw.apiVersion);
      const flow = entry.flow || 'standard';
      const uiMode = entry.uiMode || 'host';
      return {
        kind: 'plugin',
        id: raw.id,
        localId: raw.localId || entry.id,
        name,
        description,
        order: 1000 + (Number(raw.order) || 0),
        runtimeKind: 'sandbox',
        pluginId: raw.pluginId,
        pluginName,
        pluginVersion: raw.pluginVersion,
        apiVersion: raw.apiVersion || 2,
        flow,
        uiMode,
        runtimePath: entry.runtime || null,
        dataPath: entry.data || null,
        worldMode: entry.runtime ? 'scripted' : entry.data ? 'declarative' : 'unknown',
        icon: entry.icon || null,
        playable: availability.available,
        available: availability.available,
        randomSelectable: availability.available && entry.randomSelectable !== false,
        unavailableReason: availability.available ? null : { code: availability.code, message: availability.message },
        badge: '插件',
        cardClass: 'world-card--plugin world-card--generic',
        cardAria: name + '（插件世界）',
        cardDescription: description,
        glyph: String(name || '?').slice(0, 1),
        manifest: raw.manifest || null,
      };
    });
  }

  function coreEntriesFromContent(content) {
    if (!content || typeof content.list !== 'function') return [];
    return content.list().map((w) => {
      const id = w.id;
      const playable = w.playable !== false && !!(content.payload && content.payload(id));
      return {
        kind: 'core',
        id,
        name: w.name || id,
        description: w.cardDescription || '',
        order: Number(w.order) || 0,
        runtimeKind: 'local',
        playable,
        available: playable,
        randomSelectable: playable && w.randomSelectable !== false,
        badge: '',
        cardClass: w.cardClass || 'world-card--generic',
        cardArt: w.cardArt || '',
        cardAria: w.cardAria || w.name || id,
        cardDescription: w.cardDescription || '',
        glyph: String(w.name || id || '?').slice(0, 1),
        meta: w,
      };
    });
  }

  function create(options) {
    const opts = options || {};
    const content = opts.content || (typeof window !== 'undefined' && window.IsekaiContent) || null;
    const library = opts.library || null;
    let core = coreEntriesFromContent(content);
    let plugins = [];
    let pluginMeta = new Map();
    const listeners = new Set();
    let refreshSeq = 0;
    let disposed = false;
    let lastError = null;
    let unsubscribeLibrary = null;

    function emit(event) {
      for (const fn of Array.from(listeners)) {
        try { fn(event); } catch (e) { /* listener errors must not break directory */ }
      }
    }

    async function refresh() {
      if (disposed) return list();
      const seq = ++refreshSeq;
      const nextMeta = new Map();
      let nextPlugins = [];
      let error = null;
      try {
        if (library) {
          const pluginList = typeof library.listPlugins === 'function' ? await library.listPlugins() : [];
          for (const plugin of pluginList) {
            let summary = null;
            if (typeof library.getSummary === 'function') summary = await library.getSummary(plugin.pluginId);
            const packagesByVersion = new Map();
            for (const version of plugin.versions || []) {
              try {
                const pkg = await library.getPackage(plugin.pluginId, version);
                if (pkg) {
                  packagesByVersion.set(version, {
                    manifest: pkg.descriptor.manifest,
                    worlds: pkg.worlds || [],
                    version: pkg.version,
                  });
                }
              } catch (e) { /* a missing version is diagnosed by describeRun */ }
            }
            nextMeta.set(plugin.pluginId, { plugin, package: summary ? summary.package : null, packagesByVersion });
          }
          nextPlugins = typeof library.listWorlds === 'function' ? await library.listWorlds() : [];
        }
      } catch (e) {
        error = e;
      }
      if (seq !== refreshSeq || disposed) return list();
      lastError = error;
      pluginMeta = nextMeta;
      plugins = pluginEntriesFromLibraryWorlds(nextPlugins);
      emit({ type: 'refresh', error });
      return list();
    }

    function list() {
      core = coreEntriesFromContent(content);
      return core.concat(plugins).sort((a, b) => (a.order - b.order) || String(a.name).localeCompare(String(b.name)));
    }

    function get(id) {
      return list().find((entry) => entry.id === String(id)) || null;
    }

    function pluginEntries() {
      return plugins.slice();
    }

    function isBuiltinLayout() {
      if (plugins.length) return false;
      const ids = core.map((w) => w.id);
      return ids.length === 3 && ['xiuxian', 'magic', 'city'].every((id) => ids.indexOf(id) >= 0);
    }

    function randomCandidates() {
      return list().filter((entry) => entry.playable !== false && entry.available !== false && entry.randomSelectable !== false);
    }

    function randomDescription() {
      const names = randomCandidates().map((w) => String(w.name || w.id).replace(/世界$/, ''));
      return names.length ? '随机进入' + names.join(' / ') : '随机进入可用世界';
    }

    function label(id) {
      const entry = get(id);
      return (entry && entry.name) || String(id || '');
    }

    function findPluginWorld(worlds, worldId) {
      if (!Array.isArray(worlds)) return null;
      return worlds.find((w) => w.worldId === worldId) || null;
    }

    function describeRun(run) {
      if (!run || typeof run !== 'object' || !run.world) {
        return { kind: 'unknown', available: false, label: '', code: 'WORLD_UNAVAILABLE', message: '没有进行中的存档' };
      }
      const worldId = String(run.world);
      const isPlugin = run.kind === 'plugin' || !!run.pluginRun;
      if (!isPlugin) {
        const entry = core.find((e) => e.id === worldId);
        if (entry && entry.available) {
          return { kind: 'core', available: true, entry, label: entry.name, code: '', message: '' };
        }
        return {
          kind: 'core', available: false, entry: entry || null,
          label: entry ? entry.name : worldId,
          code: 'WORLD_UNAVAILABLE', message: '世界不可用',
        };
      }
      const pr = run.pluginRun || {};
      const pluginId = String(pr.pluginId || '');
      const pluginVersion = String(pr.pluginVersion || '');
      const meta = pluginMeta.get(pluginId) || null;
      const installedPlugin = meta ? meta.plugin : null;
      const versionMeta = meta && meta.packagesByVersion && meta.packagesByVersion.get(pluginVersion);
      const activeManifest = (meta && meta.package && meta.package.manifest) || {};
      const pluginName = (installedPlugin && installedPlugin.name) || activeManifest.name || pluginId || '未知插件';
      const worldInfo = versionMeta ? findPluginWorld(versionMeta.worlds, worldId) : null;
      const worldName = (worldInfo && worldInfo.entry && worldInfo.entry.name) || '';
      const labelText = worldName ? `${pluginName} · ${worldName}` : pluginName;
      if (!installedPlugin) {
        return {
          kind: 'plugin', available: false, label: labelText, pluginId, pluginVersion, worldId,
          code: 'PLUGIN_NOT_INSTALLED', message: `需要插件 ${pluginName}（未安装）`,
        };
      }
      if (!installedPlugin.enabled) {
        return {
          kind: 'plugin', available: false, label: labelText, pluginId, pluginVersion, worldId,
          code: 'PLUGIN_DISABLED', message: `需要插件 ${pluginName}（已禁用）`,
        };
      }
      if (!(installedPlugin.versions || []).includes(pluginVersion)) {
        return {
          kind: 'plugin', available: false, label: labelText, pluginId, pluginVersion, worldId,
          code: 'PLUGIN_VERSION_INCOMPATIBLE', message: `需要插件 ${pluginName}（缺少 v${pluginVersion || '?'}）`,
        };
      }
      if (pr.apiVersion !== undefined && pr.apiVersion !== 2) {
        return {
          kind: 'plugin', available: false, label: labelText, pluginId, pluginVersion, worldId,
          code: 'PLUGIN_API_INCOMPATIBLE', message: `插件 ${pluginName} 的存档 API 版本不兼容`,
        };
      }
      if (!versionMeta) {
        return {
          kind: 'plugin', available: false, label: labelText, pluginId, pluginVersion, worldId,
          code: 'PLUGIN_VERSION_INCOMPATIBLE', message: `需要插件 ${pluginName}（缺少 v${pluginVersion || '?'} 的包）`,
        };
      }
      if (!worldInfo) {
        return {
          kind: 'plugin', available: false, label: labelText, pluginId, pluginVersion, worldId,
          code: 'PLUGIN_WORLD_NOT_FOUND', message: `需要插件 ${pluginName}（该版本不含此世界）`,
        };
      }
      const availability = pluginWorldAvailability(worldInfo.entry, versionMeta.manifest, pr.apiVersion);
      if (!availability.available) {
        const prefix = availability.code === 'SDK_VERSION_INCOMPATIBLE' || availability.code === 'PLUGIN_API_INCOMPATIBLE'
          ? `需要插件 ${pluginName}：` : `需要插件 ${pluginName}：`;
        return {
          kind: 'plugin', available: false, label: labelText, pluginId, pluginVersion, worldId, worldInfo,
          code: availability.code, message: prefix + availability.message,
        };
      }
      return {
        kind: 'plugin', available: true, label: labelText, pluginId, pluginVersion, worldId,
        pluginName, version: pluginVersion, flow: worldInfo.entry.flow || 'standard',
        uiMode: worldInfo.entry.uiMode || 'host', code: '', message: '', worldInfo,
      };
    }

    function subscribe(listener) {
      if (typeof listener !== 'function') return () => {};
      listeners.add(listener);
      return () => listeners.delete(listener);
    }

    function dispose() {
      disposed = true;
      if (unsubscribeLibrary) unsubscribeLibrary();
      unsubscribeLibrary = null;
      listeners.clear();
    }

    if (library && typeof library.subscribe === 'function') {
      unsubscribeLibrary = library.subscribe(() => { refresh(); });
    }

    const api = {
      kind: 'WorldDirectory',
      content,
      library,
      refresh,
      list,
      get,
      pluginEntries,
      isBuiltinLayout,
      randomCandidates,
      randomDescription,
      label,
      describeRun,
      subscribe,
      dispose,
      get lastError() { return lastError; },
    };
    api.ready = refresh();
    return api;
  }

  const factory = Object.freeze({ create, pluginEntriesFromLibraryWorlds, coreEntriesFromContent, pluginWorldAvailability });
  if (typeof window !== 'undefined') {
    window.IsekaiWorldDirectoryFactory = factory;
    if (!window.IsekaiWorldDirectory) window.IsekaiWorldDirectory = null;
  }
  if (typeof globalThis !== 'undefined') globalThis.IsekaiWorldDirectoryFactory = factory;
})();
