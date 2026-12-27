/**
 * ADR-0125 E5 (M1): WorldRuntime boundary + LocalCoreRuntime + StateView mapping.
 *
 * Classic script + IIFE. Wraps the existing synchronous World/Session with a
 * Promise interface; rule semantics, RNG order and run serialization stay in
 * engine-core.js (LocalCoreRuntime only maps commands and builds views).
 *
 * `raw` on a RuntimeResult is host-internal (LocalCoreRuntime only) and must
 * never cross WRP or be handed to a plugin.
 */
(() => {
  const Core = (typeof window !== 'undefined' && window.IsekaiCore) || null;
  if (!Core || !Core.World || !Core.Session) {
    throw new Error('engine-core.js must load before runtime.js');
  }

  const LEGACY_HUD_ATTR_KEYS = ['str', 'wit', 'mag', 'fam', 'phy', 'lick', 'agi', 'charm'];
  const MAX_LOG_ITEMS = 1000;

  function cloneJson(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function runtimeError(code, message, retryable, details) {
    const err = new Error(message || code);
    err.code = code || 'RUNTIME_PROTOCOL_ERROR';
    err.retryable = !!retryable;
    if (details && typeof details === 'object') err.details = details;
    return err;
  }

  function choiceViews(session) {
    if (!session || session.finished) return [];
    const cur = session.current;
    if (!cur || !cur.hasChoice) return [];
    const out = [];
    if (cur.yes) out.push({ id: 'yes', label: cur.optionText(cur.yes) || '是', yes: true });
    if (cur.no) out.push({ id: 'no', label: cur.optionText(cur.no) || '否', yes: false });
    return out;
  }

  function buildAttrs(session) {
    const defs = session.attrDefs || [];
    const values = session.attrs || {};
    return defs.map((def) => {
      const item = {
        key: def.key,
        label: def.label,
        value: Number(values[def.key]) || 0,
        initial: def.initial === undefined ? 0 : def.initial,
      };
      if (def.min !== undefined) item.min = def.min;
      if (def.max !== undefined) item.max = def.max;
      if (LEGACY_HUD_ATTR_KEYS.indexOf(def.key) < 0) item.generic = true;
      return item;
    });
  }

  function buildResources(session) {
    const defs = session.resourceDefs || [];
    const values = session.resources || {};
    return defs.map((def) => {
      const item = {
        key: def.key,
        label: def.label,
        value: Number(values[def.key]) || 0,
        initial: def.initial === undefined ? 0 : def.initial,
      };
      if (def.min !== undefined) item.min = def.min;
      if (def.max !== undefined) item.max = def.max;
      return item;
    });
  }

  function buildHud(session, world) {
    const attrDefs = session.attrDefs || [];
    const resDefs = session.resourceDefs || [];
    const attrKeys = attrDefs.map((d) => d.key);
    const resKeys = resDefs.map((d) => d.key);
    const hud = world && world.hud;
    return {
      attrs: hud && Array.isArray(hud.attrs) ? hud.attrs.slice() : attrKeys,
      resources: hud && Array.isArray(hud.resources) ? hud.resources.slice() : resKeys,
    };
  }

  function isInternalLogEntry(entry) {
  const content = entry && entry.content != null ? String(entry.content).trim() : '';
  if (!content) return false;
  if (content === '_（传授技能，判定职业）' || content === '（火雷系' || content === '——翻译家天赋判定') return true;
  return /^判定(?:火|冰|雷|剑|盾|刺)系\d+$/.test(content);
}

function buildLog(session) {
    const history = Array.isArray(session.history) ? session.history : [];
    const start = Math.max(0, history.length - MAX_LOG_ITEMS);
    const cur = session.current;
    let currentIndex = -1;
    if (cur) {
      for (let i = history.length - 1; i >= start; i--) {
        if (String(history[i].id) === String(cur.id)) { currentIndex = i; break; }
      }
    }
    const choices = choiceViews(session);
    const out = [];
    for (let i = start; i < history.length; i++) {
      const h = history[i];
      if (isInternalLogEntry(h)) continue;
      const item = {
        seq: i,
        year: Number(h.year) || 0,
        eventId: String(h.id),
        content: h.content == null ? '' : String(h.content),
        delta: h.delta == null ? '' : String(h.delta),
      };
      if (i === currentIndex) {
        item.current = true;
        if (choices.length) item.choices = choices.map((c) => Object.assign({}, c));
      }
      out.push(item);
    }
    return out;
  }

  /**
   * Map a live core Session to the frozen StateView contract. Optional phase/setup/
   * error/uiMode overrides let the host controller represent setup screens
   * without teaching the runtime about DOM.
   */
  function buildStateView(session, world, worldKey, options) {
    const opts = options || {};
    if (!session) {
      return {
        phase: 'error',
        world: { id: worldKey || opts.worldKey || 'unknown', name: (world && world.name) || opts.worldName || '' },
        year: 0,
        eventsPlayed: 0,
        finished: false,
        reason: '',
        attrs: [],
        resources: [],
        log: [],
        controls: { canProceed: false, choices: [], canGiveUp: false },
        uiMode: opts.uiMode || 'host',
        error: opts.error || { code: 'WORLD_UNAVAILABLE', message: 'world runtime has no active session' },
      };
    }
    const finished = !!session.finished;
    const choices = choiceViews(session);
    const phase = opts.phase || (finished ? 'ended' : 'playing');
    const wkey = worldKey || opts.worldKey || '';
    const view = {
      phase,
      world: { id: wkey, name: (world && world.name) || opts.worldName || wkey },
      year: Number(session.year) || 0,
      eventsPlayed: Number(session.eventsPlayed) || 0,
      finished,
      reason: session.reason ? String(session.reason) : '',
      attrs: buildAttrs(session),
      resources: buildResources(session),
      hud: buildHud(session, world),
      log: buildLog(session),
      controls: {
        canProceed: !finished && !!(session.current && !session.current.hasChoice),
        choices,
        canGiveUp: !finished,
      },
      uiMode: opts.uiMode || 'host',
    };
    if (opts.setup) view.setup = opts.setup;
    if (opts.error) view.error = opts.error;
    return view;
  }

  /** Standard terminal summary; also the input to AppRunState.lifeRecord for core worlds. */
  function buildFinishSummary(session, world, worldKey, options) {
    const opts = options || {};
    const attrDefs = session.attrDefs || [];
    const resDefs = session.resourceDefs || [];
    const attrs = {};
    for (const def of attrDefs) attrs[def.key] = Number(session.attrs[def.key]) || 0;
    const resources = {};
    for (const def of resDefs) resources[def.key] = Number(session.resources[def.key]) || 0;
    const history = session.history || [];
    const lastContent = history.length ? String(history[history.length - 1].content || '') : '';
    const talentNames = (session.talents || []).map((t) => String(t.name || t.id || '')).filter(Boolean);
    const attrText = attrDefs.map((a) => `${a.label} ${Number(session.attrs[a.key]) || 0}`).join('　')
      + (resDefs.length ? '　' + resDefs.map((r) => `${r.label} ${Number(session.resources[r.key]) || 0}`).join('　') : '');
    const talentsText = talentNames.length ? talentNames.join('、') : '无';
    const summaryText = [
      lastContent,
      `享年 ${Number(session.year) || 0} 岁（${session.reason || '终'}）`,
      attrText,
      `天赋：${talentsText}`,
      `经历事件 ${Number(session.eventsPlayed) || 0} 条 · 种子 ${session.seed}`,
    ].filter((line) => line !== '').join('\n');
    const out = {
      worldId: worldKey,
      label: (world && world.name) || opts.worldName || worldKey,
      year: Number(session.year) || 0,
      eventsPlayed: Number(session.eventsPlayed) || 0,
      reason: session.reason ? String(session.reason) : '终',
      seed: session.seed,
      attrs,
      talents: talentNames,
      lastContent,
      summaryText,
    };
    if (resDefs.length) out.resources = resources;
    return out;
  }

  /**
   * StateView for the standard setup screens (talents / attrs) before a Session exists.
   * The setup payload is frozen by world-runtime.schema.json#/definitions/setupView.
   */
  function buildSetupStateView(options) {
    const opts = options || {};
    const world = opts.world || null;
    const worldKey = opts.worldKey || '';
    return {
      phase: 'setup',
      world: { id: worldKey, name: (world && world.name) || opts.worldName || worldKey },
      year: 0,
      eventsPlayed: 0,
      finished: false,
      reason: '',
      attrs: [],
      resources: [],
      log: [],
      controls: { canProceed: false, choices: [], canGiveUp: true },
      setup: cloneJson(opts.setup || { step: 'custom' }),
      uiMode: opts.uiMode || 'host',
    };
  }

  function normalizeSeed(seed) {
    if (seed === undefined || seed === null || seed === '') return 0;
    const n = Number(seed);
    return Number.isFinite(n) ? (n | 0) : 0;
  }

  class LocalCoreRuntime {
    /**
     * @param {object} options
     *   worldKey, payload, talents, rootId, seed, world? (host-injected World),
     *   mechanicsLoader?, setupAdapter? (host-only M1 bridge for setup commands)
     */
    constructor(options) {
      const opts = options || {};
      this.worldKey = String(opts.worldKey || '');
      this.payload = opts.payload || null;
      this.talents = Array.isArray(opts.talents) ? opts.talents : [];
      this.rootId = Number(opts.rootId || 0);
      this.seed = normalizeSeed(opts.seed);
      this.world = opts.world || null;
      this.session = null;
      this.mechanicsLoader = opts.mechanicsLoader || null;
      this.setupAdapter = opts.setupAdapter || null;
      this.disposed = false;
      this._worldLoading = null;
      this._phase = 'setup';
      this._setup = null;
      this._error = null;
      this._uiMode = opts.uiMode || 'host';
    }

    _assertAlive() {
      if (this.disposed) throw runtimeError('RUNTIME_DISPOSED', 'world runtime has been disposed', false);
    }

    async _ensureWorld(options) {
      const opts = options || {};
      if (this.world) return this.world;
      if (!this._worldLoading) {
        const payload = opts.payload || this.payload;
        if (!payload) throw runtimeError('WORLD_UNAVAILABLE', 'no world payload for ' + (this.worldKey || 'unknown world'), false);
        const loader = opts.mechanicsLoader || this.mechanicsLoader || window.IsekaiMechanicsLoader;
        this._worldLoading = Promise.resolve()
          .then(() => {
            if (loader && typeof loader.ensureForPayload === 'function') {
              return loader.ensureForPayload(payload);
            }
            return true;
          })
          .then(() => new Core.World(payload))
          .then((world) => { this.world = world; return world; })
          .catch((error) => { this._worldLoading = null; throw error; });
      }
      return this._worldLoading;
    }

    async start(options) {
      this._assertAlive();
      const opts = options || {};
      if (opts.worldKey) this.worldKey = String(opts.worldKey);
      if (opts.payload) this.payload = opts.payload;
      if (opts.world) this.world = opts.world;
      if (Array.isArray(opts.talents)) this.talents = opts.talents;
      if (opts.rootId !== undefined && opts.rootId !== null) this.rootId = Number(opts.rootId) || 0;
      if (opts.seed !== undefined && opts.seed !== null) this.seed = normalizeSeed(opts.seed);
      const world = await this._ensureWorld(opts);
      const session = new Core.Session(world, { talents: this.talents }, this.seed);
      // Host-validated setup bonuses/talents (talent screen + property allocation + bond talents).
      if (opts.attrBonuses && typeof opts.attrBonuses === 'object' && !Array.isArray(opts.attrBonuses)) {
        for (const key of Object.keys(opts.attrBonuses)) {
          if (!Object.prototype.hasOwnProperty.call(session.attrs, key)) continue;
          const bonus = Number(opts.attrBonuses[key]) || 0;
          if (!bonus) continue;
          session.attrs[key] = (Number(session.attrs[key]) || 0) + bonus;
        }
      }
      if (Array.isArray(opts.talentIds)) {
        for (const id of opts.talentIds) {
          const n = Number(id);
          if (Number.isFinite(n) && n >= 1) session.addTalentId(n);
        }
      }
      this.session = session;
      this._phase = 'setup';
      this._setup = null;
      this._error = null;
      session.start(this.rootId);
      this._phase = session.finished ? 'ended' : 'playing';
      return this._result();
    }

    async restore(run, options) {
      this._assertAlive();
      const opts = options || {};
      if (!run || typeof run !== 'object' || !run.save || typeof run.save !== 'object') {
        throw runtimeError('RUN_RESTORE_FAILED', 'activeRun is missing save data', false);
      }
      if (run.world) this.worldKey = String(run.world);
      if (opts.payload) this.payload = opts.payload;
      if (opts.world) this.world = opts.world;
      if (Array.isArray(opts.talents)) this.talents = opts.talents;
      const world = await this._ensureWorld(opts);
      const rootId = Number(run.rootId || 0) || 0;
      const seed = normalizeSeed(run.seed);
      const session = new Core.Session(world, { talents: this.talents }, seed || 1);
      const ok = session.restoreRunState(run);
      if (!ok) {
        throw runtimeError('RUN_RESTORE_FAILED', 'could not restore run in the current world/plugin version', false);
      }
      this.session = session;
      this.rootId = rootId;
      this.seed = seed;
      // M5 deferred finish: a terminal checkpoint restores as an ended Session so the
      // host re-shows the same death screen and retries recordLife. Classic activeRuns
      // never carry extras.finished, so their phase mapping is unchanged.
      const finishedNow = !!session.finished;
      this._phase = finishedNow ? 'ended' : 'playing';
      this._setup = null;
      this._error = null;
      const out = this._result();
      if (finishedNow && !out.terminal) out.terminal = buildFinishSummary(session, this.world, this.worldKey);
      return out;
    }

    async dispatch(command) {
      this._assertAlive();
      const cmd = command || {};
      if (!this.session) throw runtimeError('WORLD_UNAVAILABLE', 'no active session; call start/restore first', false);
      if (this.session.finished) {
        const out = this._result();
        if (!out.terminal) out.terminal = buildFinishSummary(this.session, this.world, this.worldKey);
        return out;
      }
      const type = cmd.type;
      if (type === 'choose') {
        if (cmd.yes !== true && cmd.yes !== false) throw runtimeError('RUNTIME_PROTOCOL_ERROR', 'choose requires boolean yes', false);
        const session = this.session;
        if (!session.current || !session.current.hasChoice) return this._result();
        session.choose(cmd.yes);
        this._phase = session.finished ? 'ended' : 'playing';
        return this._result();
      }
      if (type === 'proceed') {
        const session = this.session;
        if (session.current && session.current.hasChoice) return this._result();
        session.proceed();
        this._phase = session.finished ? 'ended' : 'playing';
        return this._result();
      }
      if (type === 'giveUp') {
        const session = this.session;
        session.finish(typeof cmd.reason === 'string' && cmd.reason ? cmd.reason : '主动重开');
        this._phase = 'ended';
        return this._result();
      }
      if (type === 'setup') {
        if (!this.setupAdapter || typeof this.setupAdapter.dispatchSetup !== 'function') {
          throw runtimeError('RUNTIME_PROTOCOL_ERROR', 'setup commands are not enabled for this runtime instance', false);
        }
        const handled = await this.setupAdapter.dispatchSetup(cmd, { runtime: this, session: this.session, world: this.world });
        this._phase = this.session.finished ? 'ended' : 'playing';
        if (handled && handled.view) return handled;
        return this._result();
      }
      if (type === 'custom') {
        throw runtimeError('UNKNOWN_METHOD', 'LocalCoreRuntime does not support custom commands: ' + String(cmd.name || ''), false);
      }
      throw runtimeError('RUNTIME_PROTOCOL_ERROR', 'unknown runtime command type: ' + String(type), false);
    }

    async serialize() {
      this._assertAlive();
      if (!this.session) throw runtimeError('WORLD_UNAVAILABLE', 'no active session to serialize', false);
      return cloneJson(this.session.toRunState(this.worldKey, this.rootId));
    }

    /**
     * Host-only terminal checkpoint (ADR-0125 M5 deferred finish): persists an ended
     * run together with its reason so a later restore re-shows the same death screen
     * instead of silently losing the life record. In-progress saves keep serialize().
     */
    async serializeTerminal() {
      this._assertAlive();
      if (!this.session) throw runtimeError('WORLD_UNAVAILABLE', 'no active session to serialize', false);
      return cloneJson(this.session.toRunState(this.worldKey, this.rootId, { finished: true }));
    }

    async dispose() {
      if (this.disposed) return;
      this.disposed = true;
      this.session = null;
      this.world = null;
      this._worldLoading = null;
      this.setupAdapter = null;
    }

    /** Host-only: load mechanics + construct World without starting a life (world selection). */
    async ensureWorld(options) {
      this._assertAlive();
      const opts = options || {};
      if (opts.payload) this.payload = opts.payload;
      return this._ensureWorld(opts);
    }

    /** Host-only synchronous checkpoint for the eager run checkpoint path; null before start/restore. */
    snapshotSync() {
      if (!this.session) return null;
      return cloneJson(this.session.toRunState(this.worldKey, this.rootId));
    }

    /** Host-only synchronous view for legacy controllers; asynchronous consumers use start/dispatch results. */
    view(options) {
      const opts = Object.assign({ phase: this._phase, setup: this._setup, error: this._error, uiMode: this._uiMode }, options || {});
      if (!this.session) return buildStateView(null, this.world, this.worldKey, opts);
      return buildStateView(this.session, this.world, this.worldKey, opts);
    }

    terminal() {
      if (!this.session || !this.session.finished) return null;
      return buildFinishSummary(this.session, this.world, this.worldKey);
    }

    _result() {
      const result = { view: this.view() };
      if (this.session && this.session.finished) result.terminal = this.terminal();
      result.raw = {
        runtime: this, session: this.session, world: this.world,
        deathWin: !!(this.session && this.session.current && this.session.current.type === 2),
      };
      return result;
    }
  }

  const api = {
    version: 1,
    LocalCoreRuntime,
    buildStateView,
    buildFinishSummary,
    buildSetupStateView,
    choiceViews,
    playableRoots: (world) => (world && Core.Session.playableRoots ? Core.Session.playableRoots(world) : []),
    runtimeError,
  };
  if (typeof window !== 'undefined') window.IsekaiWorldRuntime = Object.freeze(api);
  if (typeof globalThis !== 'undefined') globalThis.IsekaiWorldRuntime = Object.freeze(api);
})();
