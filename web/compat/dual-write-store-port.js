/**
 * P5 dual-write port: primary StorePort + optional secondary StorePort.
 *
 * Two shapes share this class (ADR-0061 / M6):
 *   - migration / import-only (`mirror: false`): the legacy secondary is read
 *     once to seed an empty v4 primary, then detached. No write is mirrored back
 *     to localStorage; the v1 copy stays frozen at the pre-migration snapshot.
 *     runtime-boot uses this for every v4-primary entry (v4 / local / remote).
 *   - observation (`mirror` left true, the default): primary stays authoritative,
 *     secondary is mirrored and snapshot diffs are recorded. This is now only
 *     the explicit `?dualwrite=1` mode and the unit tests that pin it.
 *
 * `fallback` keeps the legacy store usable when the primary cannot open, so an
 * unreachable local RPC or a blocked IndexedDB degrades to v1 instead of a blank
 * page. Classic script + IIFE; no DOM, no localStorage, no SQL here.
 */
(() => {
  function err(code, message, details) {
    const e = new Error(message || code);
    e.code = code;
    if (details) e.details = details;
    return e;
  }

  function isObject(value) {
    return value && typeof value === 'object' && !Array.isArray(value);
  }

  function isCoercion(a, b) {
    const aNumber = typeof a === 'number';
    const bNumber = typeof b === 'number';
    if (aNumber === bNumber) return false;
    if (!aNumber && typeof a !== 'string') return false;
    if (!bNumber && typeof b !== 'string') return false;
    return String(a) === String(b);
  }

  function diff(a, b, path, out) {
    if (a === b) return;
    if (a === null || a === undefined || b === null || b === undefined) {
      if (a !== b) out.push({ path, primary: a, secondary: b });
      return;
    }
    if (isCoercion(a, b)) {
      // Legacy v1 keeps ids as numbers; schema v4 stores TEXT. Record this as
      // a coercion, not a value mismatch, so observation stays actionable.
      out.push({ path, primary: a, secondary: b, coercion: true });
      return;
    }
    if (Array.isArray(a) || Array.isArray(b)) {
      if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
        out.push({ path, primary: a, secondary: b });
        return;
      }
      for (let i = 0; i < a.length; i++) diff(a[i], b[i], path + '/' + i, out);
      return;
    }
    if (isObject(a) || isObject(b)) {
      if (!isObject(a) || !isObject(b)) {
        out.push({ path, primary: a, secondary: b });
        return;
      }
      const keys = new Set(Object.keys(a).concat(Object.keys(b)));
      for (const key of keys) diff(a[key], b[key], path + '/' + key, out);
      return;
    }
    out.push({ path, primary: a, secondary: b });
  }

  function snapshotDiff(primary, secondary) {
    const out = [];
    diff(primary.profile, secondary.profile, '/profile', out);
    diff(primary.activeRun, secondary.activeRun, '/activeRun', out);
    diff(primary.awardRain, secondary.awardRain, '/awardRain', out);
    diff(primary.pluginState, secondary.pluginState, '/pluginState', out);
    return out;
  }

  function valueDiffs(diffs) {
    return (diffs || []).filter((item) => !item.coercion);
  }

  function isEmptySnapshot(snapshot) {
    if (!snapshot || snapshot.activeRun) return false;
    const profile = snapshot.profile;
    if (!profile) return true;
    if (Number(profile.level || 0) !== 0) return false;
    if (Number(profile.unExperience || 0) !== 0) return false;
    if (Number(profile.useProgressExp || 0) !== 0) return false;
    if (Number(profile.attribute || 0) !== 0) return false;
    if (Number(profile.giftTalents || 0) !== 0) return false;
    if (Number(profile.giftsToday || 0) !== 0) return false;
    if (Number(profile.resetUnmber == null ? 1 : profile.resetUnmber) !== 1) return false;
    if (Array.isArray(profile.usedCodes) && profile.usedCodes.length) return false;
    if (profile.eventVotes && typeof profile.eventVotes === 'object' && Object.keys(profile.eventVotes).length) return false;
    if (Array.isArray(profile.roles)) {
      for (const role of profile.roles) {
        if (Number(role.level || 0) !== 0 || Number(role.exp || 0) !== 0) return false;
      }
    }
    return true;
  }

  function DualWriteStorePort(options) {
    const opts = options || {};
    this.primary = opts.primary;
    this.secondary = opts.secondary;
    this.onObservation = opts.onObservation || null;
    this.maxObservations = opts.maxObservations || 100;
    // 'primary' (observation: seed the mirror) or 'secondary' (migration:
    // seed the new primary from the legacy store on first run).
    this.seedFrom = opts.seedFrom === 'secondary' ? 'secondary' : 'primary';
    // ADR-0061 (M6): mirroring writes into the secondary is now opt-in. The
    // explicit ?dualwrite=1 observer keeps it on; v4/local/remote pass false,
    // which turns the secondary into a one-time import source.
    this.mirror = opts.mirror !== false;
    this.seeding = opts.seeding !== false;
    this.fallback = opts.fallback || null;
    this.fellBack = false;
    this.observations = [];
    this.secondaryReady = false;
    this.secondaryRevision = 0;
    this.imported = false;
    this.lastError = null;
    this.status = 'closed';
  }

  DualWriteStorePort.prototype._observe = function _observe(context, primary, secondary, error) {
    const diffs = primary && secondary ? snapshotDiff(primary, secondary) : [];
    const item = {
      at: new Date().toISOString(),
      context,
      primaryRevision: primary && primary.revision,
      secondaryRevision: secondary && secondary.revision,
      diffs,
      valueDiffs: valueDiffs(diffs),
      error: error || null,
    };
    this.observations.push(item);
    if (this.observations.length > this.maxObservations) this.observations.shift();
    if (this.onObservation) this.onObservation(item);
    return item;
  };

  DualWriteStorePort.prototype._secondaryOpen = async function _secondaryOpen() {
    if (!this.secondary) return false;
    try {
      await this.secondary.open({});
      this.secondaryReady = true;
      return true;
    } catch (e) {
      this.lastError = { code: e.code || 'SECONDARY_OPEN_FAILED', message: e.message || String(e) };
      this.secondaryReady = false;
      this._observe('secondary-open-error', null, null, this.lastError);
      return false;
    }
  };

  DualWriteStorePort.prototype._seed = async function _seed() {
    if (!this.seeding || !this.secondaryReady) return;
    try {
      let primary = await this.primary.loadSnapshot();
      let secondary = await this.secondary.loadSnapshot();
      if (this.seedFrom === 'secondary') {
        if (isEmptySnapshot(primary) && !isEmptySnapshot(secondary)) {
          const result = await this.primary.commitCheckpoint({
            expectedRevision: primary.revision,
            profile: secondary.profile,
            activeRun: secondary.activeRun,
            pluginState: secondary.pluginState,
            reason: 'bootstrap-import',
          });
          this.imported = true;
          this.lastImportResult = result;
          primary = await this.primary.loadSnapshot();
        }
        this.secondaryRevision = secondary.revision;
        this._observe('seed', primary, secondary);
        return;
      }
      if (isEmptySnapshot(secondary)) {
        const result = await this.secondary.commitCheckpoint({
          expectedRevision: secondary.revision,
          profile: primary.profile,
          activeRun: primary.activeRun,
          pluginState: primary.pluginState,
          reason: 'dualwrite-seed',
        });
        this.secondaryRevision = result.revision;
        secondary = await this.secondary.loadSnapshot();
      } else {
        this.secondaryRevision = secondary.revision;
      }
      this._observe('seed', primary, secondary);
    } catch (e) {
      this.lastError = { code: e.code || 'SECONDARY_SEED_FAILED', message: e.message || String(e) };
      this._observe('seed-error', null, null, this.lastError);
    }
  };

  DualWriteStorePort.prototype.open = async function open(options) {
    let status;
    try {
      status = await this.primary.open(options || {});
    } catch (e) {
      if (!this.fallback) throw e;
      this.lastError = { code: e.code || 'PRIMARY_OPEN_FAILED', message: e.message || String(e) };
      status = await this.fallback.open(options || {});
      this.primary = this.fallback;
      this.secondary = null;
      this.secondaryReady = false;
      this.seedFrom = 'primary';
      this.fellBack = true;
      this.status = 'open';
      this._observe('primary-fallback', null, null, this.lastError);
      return Object.assign({}, status, { fallback: true });
    }
    this.status = 'open';
    if (await this._secondaryOpen()) {
      await this._seed();
      // M6: import-only ports stop here. The legacy mirror is detached so no
      // later checkpoint can leak v4 progress back into localStorage.
      if (!this.mirror) await this._detachSecondary('secondary-detached');
    }
    return status;
  };

  DualWriteStorePort.prototype._mirror = async function _mirror(context, fn) {
    if (!this.mirror || !this.secondaryReady) return null;
    try {
      const result = await fn();
      this.secondaryRevision = result && typeof result.revision === 'number' ? result.revision : this.secondaryRevision;
      return result;
    } catch (e) {
      this.lastError = { code: e.code || 'SECONDARY_WRITE_FAILED', message: e.message || String(e) };
      this._observe(context + '-error', null, null, this.lastError);
      return null;
    }
  };

  DualWriteStorePort.prototype._compare = async function _compare(context) {
    if (!this.mirror || !this.secondaryReady) return;
    try {
      const primary = await this.primary.loadSnapshot();
      const secondary = await this.secondary.loadSnapshot();
      this._observe(context, primary, secondary);
    } catch (e) {
      this._observe(context + '-compare-error', null, null, { code: e.code || 'COMPARE_FAILED', message: e.message || String(e) });
    }
  };

  // M6: after the one-time import the secondary is closed and dropped. A clean
  // closed state cannot be mistaken for "mirror is just temporarily down", and
  // it stops any later code path from resurrecting the legacy write mirror.
  DualWriteStorePort.prototype._detachSecondary = async function _detachSecondary(context) {
    const secondary = this.secondary;
    this.secondary = null;
    this.secondaryReady = false;
    if (secondary && typeof secondary.close === 'function') {
      try { await secondary.close(); } catch (e) { /* ignore */ }
    }
    this._observe(context || 'secondary-detached', null, null, null);
  };

  DualWriteStorePort.prototype.loadSnapshot = function loadSnapshot() {
    return this.primary.loadSnapshot();
  };

  DualWriteStorePort.prototype.commitCheckpoint = async function commitCheckpoint(input) {
    const result = await this.primary.commitCheckpoint(input);
    await this._mirror('checkpoint', () => this.secondary.commitCheckpoint(Object.assign({}, input, {
      expectedRevision: this.secondaryRevision,
    })));
    await this._compare('checkpoint');
    return result;
  };

  DualWriteStorePort.prototype.recordLife = async function recordLife(input) {
    const result = await this.primary.recordLife(input);
    await this._mirror('recordLife', () => this.secondary.recordLife(Object.assign({}, input, {
      expectedRevision: this.secondaryRevision,
    })));
    await this._compare('recordLife');
    return result;
  };

  DualWriteStorePort.prototype.collectAwardBall = async function collectAwardBall(input) {
    const result = await this.primary.collectAwardBall(input);
    await this._mirror('collectAwardBall', () => this.secondary.collectAwardBall(Object.assign({}, input, {
      expectedRevision: this.secondaryRevision,
    })));
    await this._compare('collectAwardBall');
    return result;
  };

  DualWriteStorePort.prototype.clearRun = async function clearRun(input) {
    const result = await this.primary.clearRun(input);
    await this._mirror('clearRun', () => this.secondary.clearRun(Object.assign({}, input, {
      expectedRevision: this.secondaryRevision,
    })));
    await this._compare('clearRun');
    return result;
  };

  DualWriteStorePort.prototype.listLives = function listLives(options) {
    return this.primary.listLives(options);
  };

  DualWriteStorePort.prototype.loadLife = function loadLife(lifeId) {
    return this.primary.loadLife(lifeId);
  };

  DualWriteStorePort.prototype.loadPluginState = function loadPluginState(pluginId) {
    return this.primary.loadPluginState(pluginId);
  };

  DualWriteStorePort.prototype.savePluginState = async function savePluginState(pluginId, state, options) {
    const result = await this.primary.savePluginState(pluginId, state, options);
    await this._mirror('savePluginState', () => this.secondary.savePluginState(pluginId, state, Object.assign({}, options, {
      expectedRevision: this.secondaryRevision,
    })));
    await this._compare('savePluginState');
    return result;
  };

  DualWriteStorePort.prototype.exportBundle = function exportBundle(options) {
    return this.primary.exportBundle(options);
  };

  DualWriteStorePort.prototype.previewImport = function previewImport(bundle) {
    if (typeof this.primary.previewImport === 'function') return this.primary.previewImport(bundle);
    return Promise.resolve({ preview: false, bytes: bundle && bundle.length ? bundle.length : 0 });
  };

  DualWriteStorePort.prototype.importBundle = function importBundle(bundle, options) {
    return this.primary.importBundle(bundle, options);
  };

  DualWriteStorePort.prototype.getStatus = function getStatus() {
    return Object.assign({
      dualWrite: true,
      mirror: this.mirror,
      seedFrom: this.seedFrom,
      imported: this.imported,
      fellBack: this.fellBack,
      secondaryReady: this.secondaryReady,
      observations: this.observations.length,
    }, this.primary.getStatus ? this.primary.getStatus() : {});
  };

  DualWriteStorePort.prototype.capabilities = function capabilities() {
    return this.primary.capabilities ? this.primary.capabilities() : {};
  };

  DualWriteStorePort.prototype.close = async function close() {
    await this.primary.close();
    if (this.secondary) {
      try { await this.secondary.close(); } catch (e) { /* ignore */ }
    }
    this.status = 'closed';
  };

  DualWriteStorePort.create = function create(options) {
    if (!options || !options.primary) throw err('NOT_OPEN', 'DualWriteStorePort requires primary');
    return new DualWriteStorePort(options);
  };

  window.DualWriteStorePort = DualWriteStorePort;
})();
