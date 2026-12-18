/**
 * P5/P4 bridge: StorePort adapter around the existing v1 window.Store.
 * This keeps localStorage / tools/serve.py behavior while the app entry runs
 * through Runtime + StoreCompat. It is a bridge, not the final v4 store.
 */
(() => {
  function err(code, message, details) {
    const e = new Error(message || code);
    e.code = code;
    if (details) e.details = details;
    return e;
  }

  function now() {
    return new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  }

  function LegacyStorePort(options) {
    const opts = options || {};
    this.legacy = opts.legacy;
    this.profileId = opts.profileId || 'local:main';
    this.revision = 0;
    this.status = 'closed';
    this.pluginState = new Map();
  }

  LegacyStorePort.prototype.open = async function open() {
    if (!this.legacy) throw err('NOT_OPEN', 'legacy Store is missing');
    const backend = await this.legacy.init();
    this.status = 'open';
    return {
      status: 'open',
      backend,
      detail: this.legacy.detail || '',
      mode: backend === 'sqlite' ? 'local' : 'standalone',
    };
  };

  LegacyStorePort.prototype._profile = function _profile() {
    const snap = this.legacy.snapshot || null;
    const player = (snap && snap.player) || null;
    const meta = (typeof window !== 'undefined' && window.Meta && window.Meta.data) || null;
    const base = player || meta || {};
    const roles = (snap && Array.isArray(snap.roles) && snap.roles) || (Array.isArray(base.roles) ? base.roles : []);
    const usedCodes = (snap && Array.isArray(snap.usedCodes) && snap.usedCodes) || (Array.isArray(base.usedCodes) ? base.usedCodes : []);
    return {
      level: Number(base.level || 0),
      unExperience: Number(base.unExperience || 0),
      useProgressExp: Number(base.useProgressExp || 0),
      attribute: Number(base.attribute || 0),
      resetUnmber: Number(base.resetUnmber || 1),
      powerAtt: Number(base.powerAtt == null ? 8 : base.powerAtt),
      wisdomAtt: Number(base.wisdomAtt || 0),
      physiqueAtt: Number(base.physiqueAtt == null ? 8 : base.physiqueAtt),
      familyAtt: Number(base.familyAtt == null ? 4 : base.familyAtt),
      giftTalents: Number(base.giftTalents || 0),
      giftsToday: Number(base.giftsToday || 0),
      giftDay: base.giftDay || '',
      unUsedTime: base.unUsedTime || '',
      eventVotes: (base.eventVotes && typeof base.eventVotes === 'object' && !Array.isArray(base.eventVotes))
        ? Object.assign({}, base.eventVotes) : {},
      usedCodes: usedCodes.slice(),
      roles: roles.map((r) => Object.assign({}, r)),
    };
  };

  LegacyStorePort.prototype.loadSnapshot = async function loadSnapshot() {
    if (this.status !== 'open') throw err('NOT_OPEN', 'legacy port is not open');
    let activeRun = null;
    if (this.legacy.loadRun) {
      try { activeRun = await this.legacy.loadRun(); } catch (e) { activeRun = null; }
    }
    return {
      format: 'isekai-save-snapshot',
      formatVersion: 4,
      revision: this.revision,
      updatedAt: now(),
      profile: this._profile(),
      activeRun: activeRun || null,
      awardRain: null,
      pluginState: Object.fromEntries(this.pluginState),
    };
  };

  LegacyStorePort.prototype.commitCheckpoint = async function commitCheckpoint(input) {
    if (this.status !== 'open') throw err('NOT_OPEN', 'legacy port is not open');
    if (input && input.profile) this.legacy.push(input.profile);
    if (input && Object.prototype.hasOwnProperty.call(input, 'activeRun')) {
      if (input.activeRun === null || input.activeRun === undefined) {
        if (this.legacy.clearRun) await this.legacy.clearRun();
      } else if (this.legacy.saveRun) {
        this.legacy.saveRun(input.activeRun);
      }
    }
    if (input && input.pluginState) {
      for (const [id, state] of Object.entries(input.pluginState)) this.pluginState.set(id, state);
    }
    this.revision += 1;
    return { ok: true, revision: this.revision };
  };

  LegacyStorePort.prototype.recordLife = async function recordLife(input) {
    if (this.legacy.recordLife) await this.legacy.recordLife(input);
    this.revision += 1;
    return { ok: true, revision: this.revision, lifeId: (input && input.lifeId) || null };
  };

  LegacyStorePort.prototype.clearRun = async function clearRun() {
    if (this.legacy.clearRun) await this.legacy.clearRun();
    this.revision += 1;
    return { ok: true, revision: this.revision };
  };

  LegacyStorePort.prototype.listLives = async function listLives() {
    if (!this.legacy.lives) return [];
    return this.legacy.lives();
  };

  LegacyStorePort.prototype.loadLife = async function loadLife() {
    throw err('SCHEMA_UNSUPPORTED', 'legacy Store has no per-life loader');
  };

  LegacyStorePort.prototype.loadPluginState = async function loadPluginState(pluginId) {
    return this.pluginState.get(pluginId) || null;
  };

  LegacyStorePort.prototype.savePluginState = async function savePluginState(pluginId, state) {
    this.pluginState.set(pluginId, state);
    this.revision += 1;
    return { ok: true, revision: this.revision };
  };

  LegacyStorePort.prototype.collectAwardBall = async function collectAwardBall() {
    throw err('SCHEMA_UNSUPPORTED', 'legacy Store does not persist award balls');
  };

  LegacyStorePort.prototype.exportBundle = async function exportBundle() {
    throw err('SCHEMA_UNSUPPORTED', 'legacy Store has no SQLite bundle export');
  };

  LegacyStorePort.prototype.importBundle = async function importBundle() {
    throw err('SCHEMA_UNSUPPORTED', 'legacy Store has no SQLite bundle import');
  };

  LegacyStorePort.prototype.getStatus = function getStatus() {
    return {
      status: this.status,
      backend: this.legacy ? this.legacy.backend : 'local',
      detail: this.legacy ? this.legacy.detail : '',
      revision: this.revision,
    };
  };

  LegacyStorePort.prototype.capabilities = function capabilities() {
    return {
      persistentStore: true,
      remoteStore: false,
      account: false,
      importExport: false,
      plugins: false,
      ai: false,
    };
  };

  LegacyStorePort.prototype.close = async function close() {
    this.status = 'closed';
  };

  LegacyStorePort.create = function create(options) {
    return new LegacyStorePort(options);
  };

  window.LegacyStorePort = LegacyStorePort;
})();
