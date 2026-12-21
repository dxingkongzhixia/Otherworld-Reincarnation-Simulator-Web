(() => {
  const WORLD_CUT_HOLD_MS = 120;
  const WORLD_CUT_TOTAL_MS = { magic: 1000, xiuxian: 1150 };
  const WORLD_CUT_GEOM = { refW: 1080, refH: 1920, diskW: 1044, diskH: 1021.5, cloudW: 5476.5, cloudH: 1920, cloudLeftX: -1368, cloudLeftDelta: -1938, cloudRightX: 1125, cloudRightDelta: 2187 };
  function create(options) {
    const opts = options || {};
    const state = opts.state || {};
    const talents = opts.talents || {};
    const rollTalents = opts.rollTalents;
    const runtime = opts.worldRuntime;
    const legacySlots = opts.legacyPropertySlots || [];
    const legacySlotKeys = new Set(opts.legacyPropertySlotKeys || []);
    const rollCount = Number(opts.talentRollCount) || 10;
    const maxChoices = Number(opts.talentMaxChoice) || 3;
    const random = opts.random || Math.random;
    const fast = !!opts.fast;
    let worldCutState = null;

    function worldProperty() {
      const world = state.world;
      if (world && world.property && Array.isArray(world.property.slots) && world.property.slots.length) {
        return { points: Number(world.property.points) || 0, slots: world.property.slots };
      }
      return { points: Number(opts.propertyStartPoint) || 20, slots: legacySlots };
    }

    function propertySlots() { return worldProperty().slots; }
    function talentPool() { return talents[state.worldKey] || []; }

    function rootIdForWorld(key) {
      const content = typeof window !== 'undefined' ? window.IsekaiContent : null;
      if (content && content.defaultRootId) {
        const id = content.defaultRootId(key);
        if (id) return id;
      }
      if (key === 'xiuxian') return 2000001;
      if (key === 'magic') return 1000001;
      const roots = state.world && runtime ? runtime.playableRoots(state.world) : [];
      return roots.length ? Number(roots[0].root.id) : 0;
    }

    function beginTalentSelection() {
      state.needsRoll = true;
      state.shownTalents = [];
      state.chosenTalents = [];
      state.allMode = false;
    }

    function resetTalentSelectionForBack() {
      state.chosenTalents = [];
      state.allMode = false;
      state.needsRoll = true;
    }

    function submitTalents() {
      if (!canSubmitTalents()) return false;
      state.needsRoll = false;
      return true;
    }

    function rollShownTalents() {
      const setupTalents = state.pendingPluginSetup && state.view && state.view.setup && state.view.setup.talents;
      const pool = setupTalents && Array.isArray(setupTalents.shown) ? setupTalents.shown
        : (state.pendingPluginSetup && state.world && Array.isArray(state.world.talents) ? state.world.talents : talentPool());
      state.shownTalents = rollTalents(pool, rollCount);
      state.chosenTalents = [];
      state.allMode = false;
      state.needsRoll = false;
      return state.shownTalents;
    }

    function canSubmitTalents() {
      if (state.allMode) return state.chosenTalents.length > 0;
      if (state.shownTalents.length < rollCount) return true;
      return state.chosenTalents.length === maxChoices;
    }

    function toggleTalent(talent) {
      if (state.allMode) {
        state.chosenTalents = [];
        state.allMode = false;
      }
      const index = state.chosenTalents.findIndex((item) => Number(item.id) === Number(talent.id));
      if (index >= 0) state.chosenTalents.splice(index, 1);
      else if (state.chosenTalents.length < maxChoices) {
        const original = (state.shownTalents || []).find((item) => Number(item.id) === Number(talent.id));
        state.chosenTalents.push(original || talent);
      }
      return state.chosenTalents;
    }

    function selectAllTalents() {
      if (!state.shownTalents.length) return false;
      state.chosenTalents = state.shownTalents.slice();
      state.allMode = true;
      return true;
    }

    function enterProperty(metaData) {
      const data = metaData || {};
      const slots = propertySlots();
      state.propBase = {};
      state.propAdd = {};
      for (const slot of slots) {
        state.propBase[slot.key] = slot.metaKey ? (Number(data[slot.metaKey]) || 0) : 0;
        state.propAdd[slot.key] = 0;
      }
      state.available = worldProperty().points;
      return propertyRows();
    }

    function attrInitialFor(attrKey) {
      const attributes = (state.world && state.world.attributes) || [];
      const definition = attributes.find((item) => item.key === attrKey);
      return definition ? (Number(definition.initial) || 0) : 0;
    }

    function propertyRows(base, add) {
      const baseValues = base || state.propBase || {};
      const additions = add || state.propAdd || {};
      return propertySlots().map((slot) => ({
        key: slot.key,
        attr: slot.attr || slot.key,
        label: slot.label,
        generic: !legacySlotKeys.has(slot.key),
        value: attrInitialFor(slot.attr || slot.key) + (Number(baseValues[slot.key]) || 0) + (Number(additions[slot.key]) || 0),
        minusDisabled: (Number(additions[slot.key]) || 0) < 1,
        plusDisabled: (Number(state.available) || 0) < 1,
      }));
    }

    function changeProperty(key, delta) {
      if (!(key in state.propAdd)) return false;
      if (delta >= 1) {
        if (state.available < 1) return false;
        state.available -= 1;
        state.propAdd[key] += 1;
      } else if (delta < 0) {
        if (state.propAdd[key] < 1) return false;
        state.propAdd[key] -= 1;
        state.available += 1;
      } else return false;
      return true;
    }

    function randomPropertyPoints() {
      const slots = propertySlots();
      let remaining = slots.reduce((total, slot) => total + state.propAdd[slot.key], state.available);
      if (remaining < 1 || !slots.length) return false;
      for (let index = 0; index < slots.length - 1; index++) {
        const amount = Math.floor(random() * remaining);
        remaining -= amount;
        state.propAdd[slots[index].key] = amount;
      }
      state.propAdd[slots[slots.length - 1].key] = remaining;
      state.available = 0;
      return true;
    }

    function attrBonuses() {
      const bonuses = {};
      for (const slot of propertySlots()) {
        const key = slot.attr || slot.key;
        const amount = (Number(state.propBase[slot.key]) || 0) + (Number(state.propAdd[slot.key]) || 0);
        bonuses[key] = (bonuses[key] || 0) + amount;
      }
      return bonuses;
    }

    let selectionSeq = 0;

    async function selectWorld(key, options) {
      const config = options || {};
      const directory = config.directory;
      const directoryEntry = directory && typeof directory.get === 'function' ? directory.get(key) : null;
      if (directoryEntry && directoryEntry.kind === 'plugin') {
        if (!directoryEntry.playable || !directoryEntry.available) return false;
        if (config.onPlugin) return config.onPlugin(directoryEntry, () => { selectionSeq += 1; });
        return false;
      }
      if (directoryEntry && directoryEntry.kind === 'core' && directoryEntry.playable === false) return false;
      const content = config.content;
      const entries = config.worldData || {};
      const entry = entries[key] || null;
      const payload = entry ? entry.payload() : (content && content.payload ? content.payload(key) : null);
      if (!payload || !config.createRuntime) return false;
      if (typeof config.onCoreBeforeStart === 'function') config.onCoreBeforeStart();
      const sequence = ++selectionSeq;
      const runtime = config.createRuntime(key, payload);
      try {
        const world = await runtime.ensureWorld();
        if (sequence !== selectionSeq) {
          runtime.dispose();
          return false;
        }
        state.runtime = runtime;
        state.worldKey = key;
        state.world = world;
        state.worldPayload = payload;
        state.session = null;
        state.view = null;
        state.terminal = null;
        state.rootId = rootIdForWorld(key);
        if (typeof config.onCoreSelected === 'function') config.onCoreSelected({ key, payload, world, runtime });
        return true;
      } catch (error) {
        runtime.dispose();
        if (typeof config.onError === 'function') config.onError(error);
        return false;
      }
    }

    function pickRandomWorld(directory, content) {
      let candidates = [];
      if (directory && typeof directory.randomCandidates === 'function') candidates = directory.randomCandidates();
      else if (content && typeof content.randomCandidates === 'function') candidates = content.randomCandidates();
      if (candidates.length) return candidates[Math.floor(random() * candidates.length)].id;
      return Math.floor(random() * 2) === 0 ? 'magic' : 'xiuxian';
    }

    /**
     * WorldCutTo.play(world, callback)（VA 0xA8C258）的网页等价物（ADR-0099）：
     * 原版在进入 Playing 前立即调用 callback（切到游玩页），同时创建全屏黑底过渡层，
     * hold 0.12s 后按 world 播放 1.0s 旋转 Disk（魔幻，-360°*smooth）/1.15s 左右云层滑出（修仙），
     * 整层 CanvasGroup.alpha = 1-t 线性淡出并销毁。CanvasScaler 为 1080×1920 Expand
     * （scale=min(vw/1080,vh/1920)），坐标/尺寸已按参考单位换算为视口像素。
     * 原版过渡期间 blocksRaycasts=true；网页保留 pointer-events:none 以免阻塞自动化/快速点击。
     */
    function cancelWorldCutTo() {
      const st = worldCutState;
      worldCutState = null;
      if (!st) return;
      if (st.holdTimer) { window.clearTimeout(st.holdTimer); st.holdTimer = 0; }
      if (st.raf && st.cancelRaf) st.cancelRaf(st.raf);
      st.raf = 0;
      if (st.el && st.el.parentNode) st.el.parentNode.removeChild(st.el);
    }

    function playWorldCutTo(worldKey) {
      if (fast || typeof document === 'undefined' || !document.body) return;
      const Content = window.IsekaiContent;
      const cut = Content && Content.worldCut
        ? Content.worldCut(worldKey)
        : (worldKey === 'xiuxian' ? 'xiuxian' : (worldKey === 'magic' ? 'magic' : 'none'));
      if (cut === 'none') return;
      cancelWorldCutTo();
      const old = document.getElementById('world-cut-to');
      if (old && old.parentNode) old.parentNode.removeChild(old);
      const isXiuxian = cut === 'xiuxian';
      const totalMs = isXiuxian ? WORLD_CUT_TOTAL_MS.xiuxian : WORLD_CUT_TOTAL_MS.magic;
      const geom = WORLD_CUT_GEOM;
      const el = document.createElement('div');
      el.id = 'world-cut-to';
      el.className = 'world-cut-to ' + (isXiuxian ? 'is-xiuxian' : 'is-magic');
      el.setAttribute('aria-hidden', 'true');
      el.style.setProperty('--wct-total', totalMs + 'ms');
      el.innerHTML = isXiuxian
        ? '<div class="wct-black"></div><div class="wct-cloud wct-left"></div><div class="wct-cloud wct-right"></div>'
        : '<div class="wct-black"></div><div class="wct-disk"></div>';
      document.body.appendChild(el);
      const state = {
        el, isXiuxian, totalMs, total: totalMs / 1000, holdTimer: 0, raf: 0, startedAt: 0,
        lastT: 0, lastSmooth: 0, done: false, scale: 0,
        cancelRaf: window.cancelAnimationFrame
          ? (id) => window.cancelAnimationFrame(id)
          : (id) => window.clearTimeout(id),
        requestFrame: window.requestAnimationFrame
          ? (cb) => window.requestAnimationFrame(cb)
          : (cb) => window.setTimeout(cb, 16),
      };
      const apply = (progress) => {
        const t = Math.max(0, Math.min(1, Number(progress) || 0));
        const smooth = 3 * t * t - 2 * t * t * t;
        const vw = window.innerWidth || document.documentElement.clientWidth || geom.refW;
        const vh = window.innerHeight || document.documentElement.clientHeight || geom.refH;
        // CanvasScaler: ScaleWithScreenSize + ScreenMatchMode.Expand → min(w/1080, h/1920)
        const scale = Math.min(vw / geom.refW, vh / geom.refH);
        state.scale = scale;
        state.lastT = t;
        state.lastSmooth = smooth;
        el.style.opacity = String(1 - t);
        if (!isXiuxian) {
          const disk = el.querySelector('.wct-disk');
          if (disk) {
            disk.style.width = (geom.diskW * scale) + 'px';
            disk.style.height = (geom.diskH * scale) + 'px';
            disk.style.transform = 'translate(-50%, -50%) rotate(' + (-360 * smooth) + 'deg)';
          }
        } else {
          const left = el.querySelector('.wct-cloud.wct-left');
          const right = el.querySelector('.wct-cloud.wct-right');
          if (left) {
            left.style.width = (geom.cloudW * scale) + 'px';
            left.style.height = (geom.cloudH * scale) + 'px';
            const lx = geom.cloudLeftX + geom.cloudLeftDelta * smooth;
            left.style.transform = 'translate(-50%, -50%) translateX(' + (lx * scale) + 'px)';
          }
          if (right) {
            right.style.width = (geom.cloudW * scale) + 'px';
            right.style.height = (geom.cloudH * scale) + 'px';
            const rx = geom.cloudRightX + geom.cloudRightDelta * smooth;
            right.style.transform = 'translate(-50%, -50%) translateX(' + (rx * scale) + 'px)';
          }
        }
      };
      state.apply = apply;
      apply(0);
      el._wctState = state;
      worldCutState = state;
      state.holdTimer = window.setTimeout(() => {
        state.holdTimer = 0;
        if (worldCutState !== state) return;
        el.classList.add('wct-run');
        state.startedAt = (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());
        const step = () => {
          if (worldCutState !== state) return;
          const elapsed = Math.max(0, ((typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now()) - state.startedAt) / 1000);
          const t = Math.min(1, elapsed / state.total);
          apply(t);
          if (t >= 1) {
            el.style.opacity = '0';
            state.done = true;
            state.raf = 0;
            if (el.parentNode) el.parentNode.removeChild(el);
            if (worldCutState === state) worldCutState = null;
            return;
          }
          state.raf = state.requestFrame(step);
        };
        state.raf = state.requestFrame(step);
      }, WORLD_CUT_HOLD_MS);
    }

    return {
      attrBonuses, beginTalentSelection, canSubmitTalents, cancelWorldCutTo, changeProperty, enterProperty, pickRandomWorld, playWorldCutTo, resetTalentSelectionForBack, selectWorld, submitTalents,
      propertyRows, propertySlots, randomPropertyPoints, rootIdForWorld, rollShownTalents,
      selectAllTalents, talentPool, toggleTalent, worldProperty,
    };
  }

  window.PlaySetup = Object.freeze({ create });
})();
