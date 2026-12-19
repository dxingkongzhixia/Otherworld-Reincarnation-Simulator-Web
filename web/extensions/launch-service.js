/**
 * ADR-0125 M3: WorldLaunchService — the single launch router for core/content and
 * plugin worlds. Core/content entries resolve to LocalCoreRuntime; plugin entries
 * resolve to SandboxWorldRuntime (after reading the immutable package files from
 * PluginLibrary and building the permission-gated host service bridge).
 *
 * Classic script + IIFE; no DOM assumptions beyond the mount element passed in by
 * the play controller for uiMode:"custom".
 */
(() => {
  const Contract = (typeof window !== 'undefined' && window.IsekaiRuntimeContract) || null;
  const Ext = (typeof window !== 'undefined' && window.IsekaiExtensionContract) || null;
  const WorldRuntime = (typeof window !== 'undefined' && window.IsekaiWorldRuntime) || null;
  const SandboxFactory = (typeof window !== 'undefined' && window.IsekaiSandboxWorldRuntimeFactory) || null;

  function launchError(code, message, retryable) {
    const err = new Error(message || code);
    err.code = code || 'WORLD_UNAVAILABLE';
    err.retryable = !!retryable;
    return err;
  }
  function sliceText(v, max) { return String(v == null ? '' : v).slice(0, max); }
  function intOr(v, fallback) { const n = Number(v); return Number.isFinite(n) ? Math.trunc(n) : fallback; }

  /** Sanitized host meta progress summary for host.metaSummary / RunContext.host. */
  function buildMetaSummary(meta) {
    const d = (meta && meta.data) || {};
    const roles = Array.isArray(d.roles) ? d.roles.slice(0, 4).map((r) => ({
      id: intOr(r && r.id, 0), rank: sliceText(r && r.rank, 4), level: Math.max(0, intOr(r && r.level, 0)),
    })) : [];
    return {
      level: Math.max(0, intOr(d.level, 0)),
      unExperience: Math.max(0, intOr(d.unExperience, 0)),
      useProgressExp: Math.max(0, intOr(d.useProgressExp, 0)),
      attribute: Math.max(0, intOr(d.attribute, 0)),
      powerAtt: intOr(d.powerAtt, 0),
      wisdomAtt: intOr(d.wisdomAtt, 0),
      physiqueAtt: intOr(d.physiqueAtt, 0),
      familyAtt: intOr(d.familyAtt, 0),
      roles,
    };
  }

  /** Up to 32 sanitized setup talents from the host's per-world pools (no meta secrets). */
  function buildTalentPool(talents, worldId) {
    const pool = [];
    const seen = new Set();
    const pushList = (list) => {
      for (const t of Array.isArray(list) ? list : []) {
        if (!t || pool.length >= 32) continue;
        const id = intOr(t.id, -1);
        if (id < 0 || seen.has(id)) continue;
        seen.add(id);
        const item = { id, name: sliceText(t.name, 128) };
        if (t.content !== undefined) item.content = sliceText(t.content, 1000);
        const rarity = intOr(t.weight, -1);
        if (rarity >= 0) item.rarity = Math.max(0, Math.min(3, rarity));
        pool.push(item);
      }
    };
    const all = talents && typeof talents === 'object' ? talents : {};
    if (worldId && all[worldId]) {
      pushList(all[worldId]);
    } else {
      for (const key of Object.keys(all).sort()) pushList(all[key]);
    }
    return pool;
  }

  function resolveLibrary(opts) {
    if (opts.library) return opts.library;
    if (opts.getLibrary) {
      const lib = opts.getLibrary();
      if (lib) return lib;
    }
    const directory = typeof opts.directory === 'function' ? opts.directory() : opts.directory;
    if (directory && directory.library) return directory.library;
    if (typeof window !== 'undefined' && window.IsekaiExtensionPanel && window.IsekaiExtensionPanel.library) return window.IsekaiExtensionPanel.library;
    return null;
  }

  function create(options) {
    const opts = options || {};

    /** Core/content launch: local runtime, unchanged behaviour. */
    function createLocalRuntime(entry, extra) {
      if (!WorldRuntime || !WorldRuntime.LocalCoreRuntime) throw launchError('WORLD_UNAVAILABLE', 'LocalCoreRuntime is unavailable', false);
      const ex = extra || {};
      const payload = ex.payload || (entry && entry.meta && entry.meta.payload ? entry.meta.payload() : null) ||
        (typeof window !== 'undefined' && window.IsekaiContent && entry && window.IsekaiContent.payload ? window.IsekaiContent.payload(entry.id) : null);
      if (!payload) throw launchError('WORLD_UNAVAILABLE', 'no payload for world ' + (entry && entry.id), false);
      return new WorldRuntime.LocalCoreRuntime({
        worldKey: entry.id, payload, talents: ex.talents || [], world: ex.world || null,
      });
    }

    /**
     * Build a SandboxWorldRuntime for a plugin world from the immutable package.
     * request: directory entry or {worldId, pluginId, pluginVersion?, localId?}
     * callbacks: {onUpdate, onCheckpoint, onFinish, onExit, confirmGiveUp, onError, onNotification}
     * extra: {mount?: Element, version?: string, baseUrl?: string, limits?: object, csp?: boolean}
     */
    async function preparePluginLaunch(request, callbacks, extra) {
      if (!SandboxFactory) throw launchError('WORLD_UNAVAILABLE', 'SandboxWorldRuntime is not loaded', false);
      const req = request || {};
      const ex = extra || {};
      const cb = callbacks || {};
      const library = resolveLibrary(opts);
      if (!library) throw launchError('PLUGIN_LIBRARY_ERROR', 'PluginLibrary is not available in this mode', true);
      const pluginId = String(req.pluginId || '');
      const worldId = String(req.id || req.worldId || '');
      if (!pluginId || !worldId) throw launchError('WORLD_UNAVAILABLE', 'plugin world launch requires pluginId and worldId', false);
      const plugin = await library.getPlugin(pluginId);
      if (!plugin) throw launchError('PLUGIN_NOT_INSTALLED', `需要插件 ${pluginId}（未安装）`, false);
      if (!plugin.enabled) throw launchError('PLUGIN_DISABLED', `需要插件 ${plugin.name || pluginId}（已禁用）`, false);
      const desired = String(ex.version || req.pluginVersion || plugin.activeVersion || '');
      if (!plugin.versions || plugin.versions.indexOf(desired) < 0) {
        throw launchError('PLUGIN_VERSION_INCOMPATIBLE', `需要插件 ${plugin.name || pluginId}（缺少 v${desired || '?'}）`, false);
      }
      const pkg = await library.getPackage(pluginId, desired);
      if (!pkg) throw launchError('PLUGIN_VERSION_INCOMPATIBLE', `插件 ${plugin.name || pluginId} 的 v${desired} 包缺失`, false);
      const manifest = pkg.descriptor.manifest || {};
      const worlds = Array.isArray(pkg.worlds) ? pkg.worlds : [];
      const world = worlds.find((w) => w.worldId === worldId) || null;
      if (!world) throw launchError('PLUGIN_WORLD_NOT_FOUND', `插件 ${plugin.name || pluginId} 的 v${desired} 不含世界 ${worldId}`, false);
      const entry = world.entry || {};
      if (!entry.runtime && !entry.data) throw launchError('WORLD_UNAVAILABLE', '插件世界缺少 runtime/data 入口', false);
      if (Ext && typeof Ext.compareSemver === 'function') {
        const sdk = Ext.defaultSdkVersion || (Contract && Contract.sdkVersion) || '2.0.0';
        const hostApi = Ext.apiVersion || 2;
        try {
          if (manifest.minSdkVersion && Ext.compareSemver(manifest.minSdkVersion, sdk) > 0) throw launchError('SDK_VERSION_INCOMPATIBLE', `插件需要 SDK ≥ ${manifest.minSdkVersion}`, false);
          if (entry.minSdkVersion && Ext.compareSemver(entry.minSdkVersion, sdk) > 0) throw launchError('SDK_VERSION_INCOMPATIBLE', `插件世界需要 SDK ≥ ${entry.minSdkVersion}`, false);
          if (pkg.apiVersion && pkg.apiVersion !== hostApi) throw launchError('PLUGIN_API_INCOMPATIBLE', '插件包 API 版本不兼容', false);
          if (entry.minApiVersion && entry.minApiVersion > hostApi) throw launchError('PLUGIN_API_INCOMPATIBLE', `插件世界需要 API ≥ ${entry.minApiVersion}`, false);
        } catch (error) {
          if (error && error.code) throw error;
          throw launchError('SDK_VERSION_INCOMPATIBLE', '插件版本声明无效', false);
        }
      }
      let runtimeSource = '';
      let declarativeWorld = null;
      if (entry.runtime) {
        const file = await library.getFile(pluginId, entry.runtime, desired);
        if (!file || !file.data) throw launchError('PLUGIN_PACKAGE_ENTRY_MISSING', `插件包缺少运行时文件 ${entry.runtime}`, false);
        try { runtimeSource = decodeUtf8File(file.data); }
        catch (e) { throw launchError('PLUGIN_PACKAGE_INVALID', '插件运行时文件不是有效的 UTF-8', false); }
      } else {
        const file = await library.getFile(pluginId, entry.data, desired);
        if (!file || !file.data) throw launchError('PLUGIN_PACKAGE_ENTRY_MISSING', `插件包缺少世界数据文件 ${entry.data}`, false);
        try { declarativeWorld = JSON.parse(decodeUtf8File(file.data)); }
        catch (e) { throw launchError('PLUGIN_PACKAGE_INVALID', '声明式世界 JSON 无效', false); }
        let info;
        try { info = validateDeclarativeWorld(declarativeWorld, world.localId || entry.id, '/' + entry.data); }
        catch (e) {
          if (e && e.code) throw e;
          throw launchError('PLUGIN_PACKAGE_INVALID', '声明式世界数据无效', false);
        }
        declarativeWorld.defaultRootId = info.defaultRootId;
        declarativeWorld.runtimeVersion = info.runtimeVersion;
        declarativeWorld.saveSchemaVersion = info.saveSchemaVersion;
      }
      const declared = Array.isArray(manifest.permissions) ? manifest.permissions : [];
      // content:events is a compatibility enum only; M2 retired EventPack and no host
      // service consumes it. Never expose it to a runtime as an effective capability.
      const granted = Array.isArray(plugin.grantedPermissions) ? plugin.grantedPermissions : [];
      const effective = declared.filter((p) => p !== 'content:events' && granted.indexOf(p) >= 0);
      const getMeta = typeof opts.getMeta === 'function' ? opts.getMeta : () => (typeof window !== 'undefined' ? window.Meta : null);
      const getTalents = typeof opts.getTalents === 'function' ? opts.getTalents : () => (typeof window !== 'undefined' ? window.__TALENTS__ || {} : {});
      const hostServices = {
        metaSummary: () => buildMetaSummary(getMeta()),
        talentPool: () => buildTalentPool(getTalents(), worldId),
        bondTalentIds: () => {
          const meta = getMeta();
          if (!meta || typeof meta.bondTalentIds !== 'function') return [];
          try { return meta.bondTalentIds().slice(0, 64); } catch (e) { return []; }
        },
      };
      const baseUrl = ex.baseUrl || (typeof opts.getBaseUrl === 'function' ? opts.getBaseUrl() : '') ||
        (typeof document !== 'undefined' && document.baseURI) || '';
      const flow = entry.flow || 'standard';
      const uiMode = entry.uiMode || 'host';
      const runtime = SandboxFactory.create({
        worldId, localId: world.localId || entry.id, title: entry.name || world.localId,
        pluginId, pluginVersion: desired, flow, uiMode, manifest, grantedPermissions: effective,
        runtimeSource, declarativeWorld, library, hostServices,
        locale: ex.locale || 'zh-CN', themeTokens: ex.themeTokens || {},
        sdkBaseUrl: baseUrl, mount: uiMode === 'custom' ? ex.mount : undefined,
        csp: ex.csp, limits: ex.limits,
        onUpdate: cb.onUpdate, onCheckpoint: cb.onCheckpoint, onFinish: cb.onFinish, onExit: cb.onExit,
        confirmGiveUp: cb.confirmGiveUp, onGiveUpClear: cb.onGiveUpClear, onError: cb.onError, onNotification: cb.onNotification,
        disposeReason: cb.disposeReason || 'host-dispose',
      });
      return {
        runtime, kind: 'plugin', worldId, localId: world.localId || entry.id, pluginId,
        pluginName: plugin.name || manifest.name || pluginId, pluginVersion: desired,
        flow, uiMode, entry, manifest, permissions: effective, packageSha256: pkg.packageSha256 || '',
        worldMode: entry.runtime ? 'scripted' : 'declarative', declarativeWorld,
      };
    }

    return {
      kind: 'WorldLaunchService',
      createLocalRuntime,
      preparePluginLaunch,
      buildMetaSummary,
      buildTalentPool,
    };
  }

  function validateDeclarativeWorld(world, expectedLocalId, sourcePath) {
    const loader = (typeof window !== 'undefined' && window.IsekaiPackageLoader) ||
      (typeof globalThis !== 'undefined' && globalThis.IsekaiPackageLoader) || null;
    if (!loader || typeof loader.validateDeclarativeWorld !== 'function') {
      throw launchError('PLUGIN_LIBRARY_ERROR', 'Declarative world validator is unavailable', true);
    }
    return loader.validateDeclarativeWorld(world, expectedLocalId, sourcePath);
  }

  function decodeUtf8File(data) {
    return typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8', { fatal: false }).decode(data) : String.fromCharCode.apply(null, data);
  }

  const api = { create, buildMetaSummary, buildTalentPool, validateDeclarativeWorld };
  if (typeof window !== 'undefined') window.IsekaiWorldLaunchService = api;
  if (typeof globalThis !== 'undefined') globalThis.IsekaiWorldLaunchService = api;
})();
