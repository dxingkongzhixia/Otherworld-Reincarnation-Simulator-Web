/**
 * 事件设计器界面层（ADR-0116）：可视化节点图 + 检查器 + 实时校验 + 引擎试玩 +
 * overlay 导入/导出 + 草稿自动保存。经典脚本 + IIFE，无构建/无 ESM。
 * 纯数据逻辑在 designer-core.js（window.DesignerCore）。
 */
(() => {
  const Core = window.DesignerCore;
  const Isekai = window.IsekaiCore || window.Isekai;
  const Content = window.IsekaiContent || null;
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  function esc(s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
  }
  function clone(v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); }
  function cloneEvents(map) {
    const out = new Map();
    for (const pair of map) out.set(String(pair[0]), clone(pair[1]));
    return out;
  }
  function numId(id) { const n = Number(id); return Number.isFinite(n) ? n : 0; }
  function nowTime() {
    const d = new Date();
    return d.toTimeString().slice(0, 8);
  }

  const NODE_W = 276;
  const NODE_H = 118;
  const MAX_LIST = 12;
  const LIST_STEP = 24;
  const MAX_CHILDREN = 6;
  const CHILD_STEP = 4;
  const MIN_FIT_ZOOM = 0.88;
  const DRAFT_PREFIX = 'isekai.designer.draft.';
  const LAST_WORLD_KEY = 'isekai.designer.lastWorld';
  const ADMIN_KEY_SESSION = 'isekai.designer.adminKey';

  const state = {
    worlds: [], worldId: '', meta: null, basePayload: null,
    baseEvents: new Map(), events: new Map(),
    positions: new Map(), selectedId: '', focusId: '',
    view: { x: 40, y: 30, zoom: 1 },
    visibleIds: [], scope: { large: false, focus: '', hidden: 0, total: 0 },
    search: '', filter: 'all', tab: 'inspector',
    listLimit: MAX_LIST, ageLimit: 8, openAge: '', childLimit: MAX_CHILDREN,
    issues: [], issueMap: new Map(), baselineIssueKeys: new Set(), ageById: new Map(),
    history: [], redo: [], lastCoalesce: null,
    preview: null, aiTab: 'search', aiPlan: null, hosted: false, ready: false,
    toastTimer: 0, saveTimer: 0, lastSavedText: '',
  };

  /* ------------------------------------------------------------ gate / boot */

  function isLoopbackHost() {
    const h = location.hostname;
    return h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]';
  }

  function isHostedMode() {
    try {
      const q = new URLSearchParams(location.search);
      if (q.get('store') === 'remote' || q.get('hosted') === '1') return true;
    } catch (e) { /* ignore */ }
    if (location.protocol === 'file:') return false;
    return !isLoopbackHost();
  }

  function showGate(message) {
    $('#designer-gate').hidden = false;
    $('#designer-app').hidden = true;
    const err = $('#d-gate-error');
    if (message) { err.textContent = message; err.hidden = false; } else { err.hidden = true; }
    const input = $('#d-gate-key');
    setTimeout(() => { try { input.focus(); } catch (e) { /* ignore */ } }, 30);
  }

  async function verifyAdminKey(key) {
    const res = await fetch('/api/v1/admin/designer/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: String(key || '') }),
    });
    let json = null;
    try { json = await res.json(); } catch (e) { json = null; }
    if (!res.ok || !json || !json.ok) {
      const msg = json && json.error && json.error.message ? json.error.message : ('HTTP ' + res.status);
      const err = new Error(msg);
      err.code = json && json.error ? json.error.code : 'HTTP_' + res.status;
      throw err;
    }
    return json;
  }

  function bootGate() {
    state.hosted = isHostedMode();
    if (!state.hosted) {
      $('#designer-gate').hidden = true;
      $('#designer-app').hidden = false;
      initDesigner();
      return;
    }
    $('#d-lock').hidden = false;
    let saved = '';
    try { saved = sessionStorage.getItem(ADMIN_KEY_SESSION) || ''; } catch (e) { saved = ''; }
    if (saved) {
      verifyAdminKey(saved).then(() => {
        $('#designer-gate').hidden = true;
        $('#designer-app').hidden = false;
        initDesigner();
      }).catch(() => {
        try { sessionStorage.removeItem(ADMIN_KEY_SESSION); } catch (e) { /* ignore */ }
        showGate('');
      });
    } else {
      showGate('');
    }
    $('#d-gate-form').addEventListener('submit', (ev) => {
      ev.preventDefault();
      const input = $('#d-gate-key');
      const btn = $('#d-gate-submit');
      const key = input.value.trim();
      if (!key) return;
      btn.disabled = true;
      $('#d-gate-error').hidden = true;
      verifyAdminKey(key).then(() => {
        try { sessionStorage.setItem(ADMIN_KEY_SESSION, key); } catch (e) { /* ignore */ }
        input.value = '';
        btn.disabled = false;
        $('#designer-gate').hidden = true;
        $('#designer-app').hidden = false;
        initDesigner();
      }).catch((error) => {
        btn.disabled = false;
        const code = error && error.code ? error.code : '';
        let msg = error && error.message ? error.message : '验证失败';
        if (code === 'ADMIN_KEY_INVALID') msg = '管理员 Key 不正确';
        if (code === 'SERVER_UNAVAILABLE') msg = '服务器未配置管理员 Key（ISEKAI_DESIGNER_KEY）或服务不可用：' + msg;
        showGate(msg);
      });
    });
  }

  function initDesigner() {
    if (state.ready) return;
    state.ready = true;
    bindGlobalUI();
    populateWorlds();
    const params = new URLSearchParams(location.search);
    let wanted = params.get('world') || '';
    if (!wanted || !state.worlds.some((w) => w.id === wanted)) {
      try { wanted = localStorage.getItem(LAST_WORLD_KEY) || ''; } catch (e) { wanted = ''; }
    }
    if (!wanted || !state.worlds.some((w) => w.id === wanted)) {
      const first = state.worlds.find((w) => w.playable !== false && rawPayload(w.id));
      wanted = first ? first.id : (state.worlds[0] ? state.worlds[0].id : '');
    }
    if (wanted) loadWorld(wanted);
    else toast('没有可用世界（缺少 data/worlds.js）', true);
  }

  function rawPayload(id) {
    if (!Content) return null;
    try {
      if (Content.rawPayload) return Content.rawPayload(id);
      return Content.payload(id);
    } catch (e) { return null; }
  }

  function populateWorlds() {
    const list = Content && Content.list ? Content.list() : [];
    state.worlds = list.filter((w) => w && w.id);
    const sel = $('#d-world-select');
    sel.innerHTML = state.worlds.map((w) => {
      const disabled = !rawPayload(w.id) ? ' disabled' : '';
      return '<option value="' + esc(w.id) + '"' + disabled + '>' + esc(w.name || w.id) + '（' + esc(w.id) + '）</option>';
    }).join('');
  }

  /* ------------------------------------------------------------- world load */

  function draftKey(worldId) { return DRAFT_PREFIX + worldId; }

  function loadWorld(worldId) {
    const meta = Content && Content.get ? Content.get(worldId) : null;
    const payload = rawPayload(worldId);
    if (!meta || !payload || !payload.events) {
      toast('无法加载世界 ' + worldId + '（缺少 payload）', true);
      return;
    }
    state.worldId = worldId;
    state.meta = meta;
    state.basePayload = payload;
    state.baselineIssueKeys = new Set();
    state.history = []; state.redo = []; state.lastCoalesce = null;
    state.preview = null;
    state.search = '';
    $('#d-search').value = '';
    state.filter = 'all';
    const baseEvents = new Map();
    try {
      for (const id of Object.keys(payload.events)) {
        baseEvents.set(String(id), Core.rowToEvent(Isekai, id, payload.events[id]));
      }
    } catch (e) {
      toast('事件数据解析失败：' + (e && e.message ? e.message : e), true);
      return;
    }
    state.baseEvents = baseEvents;
    try {
      const baseAttrs = attrDefs().map((a) => a.key);
      const baseRes = resourceDefs().map((r) => r.key);
      const dr = meta.defaultRootId ? String(meta.defaultRootId) : '';
      const baseIssues = Core.lintEvents(baseEvents, { attrKeys: baseAttrs, resourceKeys: baseRes, defaultRootId: dr });
      state.baselineIssueKeys = new Set(baseIssues.map(issueKey));
    } catch (e) { state.baselineIssueKeys = new Set(); }
    let work = cloneEvents(baseEvents);
    let draft = null;
    try {
      const raw = localStorage.getItem(draftKey(worldId));
      if (raw) draft = JSON.parse(raw);
    } catch (e) { draft = null; }
    state.positions = new Map();
    let selected = '';
    let focus = '';
    if (draft && draft.format === 'isekai-designer-draft' && String(draft.world) === String(worldId) && draft.overlay) {
      try {
        work = Core.applyOverlay(baseEvents, draft.overlay, { worldId });
        if (draft.positions && typeof draft.positions === 'object') {
          for (const id of Object.keys(draft.positions)) {
            const p = draft.positions[id];
            if (p && Number.isFinite(Number(p.x)) && Number.isFinite(Number(p.y))) {
              state.positions.set(String(id), { x: Number(p.x), y: Number(p.y) });
            }
          }
        }
        selected = draft.selectedId ? String(draft.selectedId) : '';
        focus = draft.focusId ? String(draft.focusId) : '';
        if (draft.filter) state.filter = String(draft.filter);
      } catch (e) {
        draft = null;
        work = cloneEvents(baseEvents);
        state.positions = new Map();
      }
    }
    state.events = work;
    if (!state.events.has(selected)) {
      const dr = meta.defaultRootId ? String(meta.defaultRootId) : '';
      if (dr && state.events.has(dr)) selected = dr;
      else {
        selected = '';
        for (const pair of state.events) {
          if (String(pair[1].pid) === String(pair[0])) { selected = String(pair[0]); break; }
        }
        if (!selected && state.events.size) selected = String(state.events.keys().next().value);
      }
    }
    state.selectedId = selected;
    state.focusId = (focus && state.events.has(focus)) ? focus : selected;
    state.view = { x: 40, y: 30, zoom: 1 };
    state.listLimit = MAX_LIST;
    state.ageLimit = 8;
    state.openAge = '';
    state.childLimit = MAX_CHILDREN;
    state.aiPlan = null;
    try { localStorage.setItem(LAST_WORLD_KEY, worldId); } catch (e) { /* ignore */ }
    $('#d-world-select').value = worldId;
    $('#d-world-meta').textContent = (meta.name || worldId) + ' · ' + worldId + (draft ? ' · 已恢复草稿' : ' · 世界基线');
    recomputeIssues();
    computeVisible();
    renderAll();
    fitView(false);
    updateSaveStatus();
    if (draft) toast('已恢复上次自动草稿');
  }

  /* ------------------------------------------------------------- history */

  function clearRedo() { state.redo = []; state.lastCoalesce = null; }

  function recordEdit(id, field, before, after) {
    const now = Date.now();
    const last = state.history.length ? state.history[state.history.length - 1] : null;
    if (last && last.type === 'edit' && last.id === id && last.field === field && state.lastCoalesce &&
        now - state.lastCoalesce.time < 1400 && state.redo.length === 0) {
      last.after = clone(after);
      state.lastCoalesce.time = now;
      return;
    }
    state.history.push({ type: 'edit', id: String(id), field: String(field), before: clone(before), after: clone(after), time: now });
    if (state.history.length > 200) state.history.shift();
    state.redo = [];
    state.lastCoalesce = { time: now };
  }

  function recordAdd(id, ev) {
    state.history.push({ type: 'add', id: String(id), event: clone(ev), time: Date.now() });
    if (state.history.length > 200) state.history.shift();
    state.redo = [];
    state.lastCoalesce = null;
  }

  function recordRemove(id, ev) {
    state.history.push({ type: 'remove', id: String(id), event: clone(ev), time: Date.now() });
    if (state.history.length > 200) state.history.shift();
    state.redo = [];
    state.lastCoalesce = null;
  }

  function undo() {
    const entry = state.history.pop();
    if (!entry) return;
    if (entry.type === 'edit') {
      if (state.events.has(entry.id)) state.events.set(entry.id, clone(entry.before));
      state.selectedId = entry.id;
    } else if (entry.type === 'add') {
      state.events.delete(entry.id);
      if (state.selectedId === entry.id) state.selectedId = state.focusId || '';
    } else if (entry.type === 'remove') {
      state.events.set(entry.id, clone(entry.event));
      state.selectedId = entry.id;
    }
    state.redo.push(entry);
    state.lastCoalesce = null;
    afterHistoryChange();
  }

  function redo() {
    const entry = state.redo.pop();
    if (!entry) return;
    if (entry.type === 'edit') {
      if (state.events.has(entry.id)) state.events.set(entry.id, clone(entry.after));
      state.selectedId = entry.id;
    } else if (entry.type === 'add') {
      state.events.set(entry.id, clone(entry.event));
      state.selectedId = entry.id;
    } else if (entry.type === 'remove') {
      state.events.delete(entry.id);
      if (state.selectedId === entry.id) state.selectedId = state.focusId || '';
    }
    state.history.push(entry);
    state.lastCoalesce = null;
    afterHistoryChange();
  }

  function afterHistoryChange() {
    if (!state.selectedId || !state.events.has(state.selectedId)) {
      const dr = state.meta && state.meta.defaultRootId ? String(state.meta.defaultRootId) : '';
      if (dr && state.events.has(dr)) state.selectedId = dr;
      else {
        state.selectedId = '';
        for (const pair of state.events) {
          if (String(pair[1].pid) === String(pair[0])) { state.selectedId = String(pair[0]); break; }
        }
      }
    }
    if (!state.focusId || !state.events.has(state.focusId)) state.focusId = state.selectedId;
    recomputeIssues();
    computeVisible();
    renderAll();
    scheduleSave();
  }

  /* ------------------------------------------------------------- issues */

  function attrDefs() { return Core.attrKeysOf(state.basePayload); }
  function resourceDefs() { return Core.resourceDefsOf(state.basePayload); }

  function issueKey(issue) {
    return String(issue.eventId || '') + '|' + String(issue.code || '') + '|' + String(issue.message || '');
  }

  /** 列表/节点/年龄组统一使用「实际年龄」：支线 years=0 事件继承父/来源事件年龄。 */
  function ageOf(id, ev) {
    const eff = state.ageById.get(String(id));
    if (eff !== undefined && eff !== null) return String(eff);
    return normAge(ev && ev.years);
  }

  function rawAgeOf(id, ev) {
    return normAge(ev && ev.years);
  }

  function isBranchOnly(id, ev) {
    return String(ev && ev.pid) !== String(id) && rawAgeOf(id, ev) === '0';
  }

  function recomputeIssues() {
    const defaultRootId = state.meta && state.meta.defaultRootId ? String(state.meta.defaultRootId) : '';
    state.ageById = Core.effectiveAges(state.events, { defaultRootId });
    const attrs = attrDefs().map((a) => a.key);
    const resources = resourceDefs().map((r) => r.key);
    const raw = Core.lintEvents(state.events, { attrKeys: attrs, resourceKeys: resources, defaultRootId });
    state.issues = raw.map((issue) => {
      // 原版 APK 自带断链/空正文/停用事件：保留但降级为 info，不当作新编辑错误/问题计数。
      if (state.baselineIssueKeys && state.baselineIssueKeys.has(issueKey(issue))) {
        return Object.assign({}, issue, { severity: 'info', baseline: true, message: '原版数据：' + issue.message });
      }
      return issue;
    });
    const map = new Map();
    for (const issue of state.issues) {
      if (!issue.eventId) continue;
      // weight<1 / 原版数据提示不刷屏、不显示节点告警；只在检查页折叠展示。
      if (issue.severity === 'info') continue;
      if (!map.has(issue.eventId)) map.set(issue.eventId, []);
      map.get(issue.eventId).push(issue);
    }
    state.issueMap = map;
  }

  function issueCounts() {
    let errors = 0, warnings = 0, info = 0;
    for (const issue of state.issues) {
      if (issue.severity === 'error') errors += 1;
      else if (issue.severity === 'info') info += 1;
      else warnings += 1;
    }
    return { errors, warnings, info, total: errors + warnings };
  }

  /* ---------------------------------------------------------- visible graph */

  function computeVisible() {
    const events = state.events;
    const large = events.size > 350;
    let focus = state.focusId && events.has(state.focusId) ? state.focusId : '';
    if (!focus && state.selectedId && events.has(state.selectedId)) focus = state.selectedId;
    if (!focus) {
      const dr = state.meta && state.meta.defaultRootId ? String(state.meta.defaultRootId) : '';
      if (dr && events.has(dr)) focus = dr;
      else {
        for (const pair of events) {
          if (String(pair[1].pid) === String(pair[0])) { focus = String(pair[0]); break; }
        }
      }
      if (!focus && events.size) focus = String(events.keys().next().value);
    }
    const scope = { large, focus, hidden: 0, total: events.size, parentMissing: '', siblingsShown: 0, siblingsTotal: 0 };
    let ids;
    if (!large) {
      ids = Array.from(events.keys());
    } else {
      const set = new Set();
      if (focus) {
        set.add(focus);
        const f = events.get(focus);
        const pid = f ? String(f.pid || '') : '';
        const parentExists = !!(pid && pid !== focus && events.has(pid));
        if (parentExists) set.add(pid);
        else if (pid && pid !== focus) scope.parentMissing = pid;
        // 兄弟事件：正常父事件时取前后邻居；父事件缺失（原版断链）时兼取同组开头，帮助接入整条支线。
        const limit = Math.max(MAX_CHILDREN, Number(state.childLimit) || MAX_CHILDREN);
        const siblings = [];
        if (pid && pid !== focus) {
          for (const pair of events) {
            if (String(pair[0]) !== focus && String(pair[1].pid) === pid) siblings.push(String(pair[0]));
          }
          siblings.sort((a, b) => numId(a) - numId(b) || a.localeCompare(b));
          const focusNum = numId(focus);
          const before = siblings.filter((id) => numId(id) < focusNum || (numId(id) === focusNum && id.localeCompare(focus) < 0));
          const after = siblings.filter((id) => !(numId(id) < focusNum || (numId(id) === focusNum && id.localeCompare(focus) < 0)));
          let chosen = [];
          if (!parentExists) chosen = chosen.concat(siblings.slice(0, 4), before.slice(-2), after.slice(0, 2));
          else chosen = chosen.concat(before.slice(-3), after.slice(0, 3));
          chosen = Array.from(new Set(chosen.filter((id) => id !== focus && events.has(id)))).slice(0, limit);
          chosen.forEach((id) => set.add(id));
          scope.siblingsShown = chosen.length;
          scope.siblingsTotal = siblings.length;
          if (siblings.length > chosen.length) scope.hidden += siblings.length - chosen.length;
        }
        const children = [];
        for (const pair of events) {
          if (String(pair[1].pid) === focus && String(pair[0]) !== focus) children.push(String(pair[0]));
        }
        children.sort((a, b) => {
          const ya = parseInt(events.get(a).years, 10) || 0;
          const yb = parseInt(events.get(b).years, 10) || 0;
          return ya - yb || numId(a) - numId(b);
        });
        const shownChildren = children.slice(0, limit);
        shownChildren.forEach((id) => set.add(id));
        if (children.length > limit) scope.hidden += children.length - limit;
        if (f) {
          for (const t of Core.jumpTargets(f.jump)) if (events.has(t) && t !== focus) set.add(t);
          for (const key of ['yes', 'no']) {
            const ch = Core.parseChoice(f[key]);
            if (ch.target && events.has(ch.target) && ch.target !== focus) set.add(ch.target);
          }
        }
        // 入边引用：只补少量指向当前事件/同组兄弟的引用事件（便于把断链接回主线），避免邻域爆炸。
        const refTargets = new Set([focus]);
        for (const pair of events) {
          if (set.has(String(pair[0])) && String(pair[0]) !== focus && pid && String(pair[1].pid) === pid) {
            refTargets.add(String(pair[0]));
          }
        }
        let incoming = 0;
        for (const pair of events) {
          const id = String(pair[0]);
          if (id === focus || set.has(id)) continue;
          const ev = pair[1];
          let refs = false;
          for (const t of Core.jumpTargets(ev.jump)) if (refTargets.has(t)) { refs = true; break; }
          if (!refs) {
            for (const key of ['yes', 'no']) {
              const ch = Core.parseChoice(ev[key]);
              if (ch.target && refTargets.has(ch.target)) { refs = true; break; }
            }
          }
          if (refs) {
            set.add(id);
            incoming += 1;
            if (incoming >= 4) break;
          }
        }
      }
      ids = Array.from(set);
    }
    const auto = Core.autoLayout(events, ids, { maxDepth: large ? 2 : 24 });
    for (const id of ids) {
      if (!state.positions.has(id)) {
        const p = auto.get(id);
        state.positions.set(id, p ? { x: p.x, y: p.y } : { x: 72, y: 64 });
      }
    }
    state.visibleIds = ids;
    state.scope = scope;
  }

  function nodePos(id) {
    let pos = state.positions.get(id);
    if (!pos) {
      pos = { x: 72, y: 64 };
      state.positions.set(id, pos);
    }
    return pos;
  }

  function fitView(animate) {
    const ids = state.visibleIds;
    if (!ids.length) return;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const id of ids) {
      const p = nodePos(id);
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x + NODE_W);
      maxY = Math.max(maxY, p.y + NODE_H);
    }
    const canvas = $('#d-canvas');
    const w = Math.max(200, canvas.clientWidth);
    const h = Math.max(160, canvas.clientHeight);
    const pad = 48;
    const bw = Math.max(1, maxX - minX);
    const bh = Math.max(1, maxY - minY);
    // 不为了塞下全部邻域把节点缩到看不清：低于最小可读缩放时保持 1:1 左右并把聚焦节点居中。
    const rawZoom = Math.min((w - pad * 2) / bw, (h - pad * 2) / bh);
    const zoom = Math.max(MIN_FIT_ZOOM, Math.min(1, rawZoom));
    state.view.zoom = zoom;
    if (rawZoom < MIN_FIT_ZOOM && state.scope && state.scope.focus) {
      const fp = nodePos(state.scope.focus);
      state.view.x = w / 2 - (fp.x + NODE_W / 2) * zoom;
      state.view.y = h / 2 - (fp.y + NODE_H / 2) * zoom;
    } else {
      state.view.x = (w - bw * zoom) / 2 - minX * zoom;
      state.view.y = (h - bh * zoom) / 2 - minY * zoom;
    }
    applyViewTransform();
    if (animate) { /* CSS transition not required; immediate is deterministic */ }
  }

  function applyViewTransform() {
    const view = $('#d-world-view');
    const layer = $('#d-world-layer');
    if (!view || !layer) return;
    // 平移：外层的整数像素 left/top（不缩放，保持文字清晰）
    view.style.transform = 'none';
    view.style.left = Math.round(state.view.x) + 'px';
    view.style.top = Math.round(state.view.y) + 'px';
    if (typeof layer.style.zoom !== 'undefined') {
      // 缩放：CSS zoom 按目标比例重新排布/栅格化文本与 SVG，避免 transform:scale 的位图放大模糊
      layer.style.transform = 'none';
      layer.style.zoom = state.view.zoom.toFixed(4);
    } else {
      // 旧浏览器回退：transform 缩放（可能较糊）
      layer.style.transform = 'scale(' + state.view.zoom.toFixed(4) + ')';
      layer.style.transformOrigin = '0 0';
    }
    const pct = Math.round(state.view.zoom * 100) + '%';
    $('#d-zoom-label').textContent = pct;
    $('#d-status-zoom').textContent = '缩放 ' + pct;
    drawMinimap();
  }

  function zoomAt(clientX, clientY, factor) {
    const canvas = $('#d-canvas');
    const rect = canvas.getBoundingClientRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;
    const oldZoom = state.view.zoom;
    const newZoom = Math.max(0.15, Math.min(2.6, oldZoom * factor));
    if (Math.abs(newZoom - oldZoom) < 1e-4) return;
    const wx = (mx - state.view.x) / oldZoom;
    const wy = (my - state.view.y) / oldZoom;
    state.view.zoom = newZoom;
    state.view.x = mx - wx * newZoom;
    state.view.y = my - wy * newZoom;
    applyViewTransform();
  }

  function centerOnNode(id) {
    const p = nodePos(id);
    const canvas = $('#d-canvas');
    const w = Math.max(200, canvas.clientWidth);
    const h = Math.max(160, canvas.clientHeight);
    state.view.x = w / 2 - (p.x + NODE_W / 2) * state.view.zoom;
    state.view.y = h / 2 - (p.y + NODE_H / 2) * state.view.zoom;
    applyViewTransform();
  }

  /* -------------------------------------------------------------- selection */

  function selectEvent(id, options) {
    const opts = options || {};
    const key = String(id || '');
    if (!state.events.has(key)) return;
    const changed = state.selectedId !== key;
    const prevFocus = state.focusId;
    state.selectedId = key;
    const selEv = state.events.get(key);
    if (selEv) {
      const age = ageOf(key, selEv);
      if (state.openAge !== age) { state.openAge = age; state.ageLimit = 8; }
    }
    if (opts.focus) {
      state.focusId = key;
      if (prevFocus !== key) state.childLimit = MAX_CHILDREN;
    }
    if (opts.focus || changed) computeVisible();
    if (opts.render === false) return;
    if (opts.center) {
      renderAll();
      if (opts.focus && prevFocus !== key) fitView(false);
      else centerOnNode(key);
    } else {
      renderGraph();
      renderList();
      renderInspector();
      renderIssuesPanel();
      updateStatus();
      scheduleSave();
    }
    scrollActiveIntoList();
  }

  /* --------------------------------------------------------------- render */

  function renderAll() {
    recomputeIssues();
    renderStats();
    renderFilters();
    renderList();
    renderGraph();
    renderInspector();
    renderIssuesPanel();
    renderExportPanel();
    updateUndoButtons();
    updateTabs();
    updateStatus();
    updateAiAddContext();
  }

  function renderStats() {
    const events = state.events;
    let roots = 0, endings = 0;
    for (const pair of events) {
      const ev = pair[1];
      if (String(ev.pid) === String(pair[0])) roots += 1;
      if (String(ev.type) === '1' || String(ev.type) === '2') endings += 1;
    }
    const ic = issueCounts();
    $('#d-stats').innerHTML =
      '<div class="d-stat is-gold"><b>' + events.size + '</b><span>事件</span></div>' +
      '<div class="d-stat"><b>' + roots + '</b><span>根事件</span></div>' +
      '<div class="d-stat"><b>' + endings + '</b><span>结局</span></div>' +
      '<div class="d-stat ' + (ic.errors ? 'is-err' : (ic.warnings ? 'is-warn' : '')) + '"><b>' + ic.total + '</b><span>问题</span></div>';
    const badge = $('#d-issues-badge');
    badge.textContent = String(ic.total);
    badge.classList.toggle('zero', ic.total === 0);
  }

  const FILTERS = [
    ['all', '全部'], ['roots', '根'], ['endings', '结局'], ['choices', '选项'],
    ['jumps', '跳转'], ['issues', '有问题'],
  ];

  function renderFilters() {
    $('#d-filters').innerHTML = FILTERS.map((f) =>
      '<button class="d-chip' + (state.filter === f[0] ? ' active' : '') + '" data-filter="' + f[0] + '" type="button">' + f[1] + '</button>'
    ).join('');
  }

  function filteredEvents() {
    const q = state.search.trim().toLowerCase();
    const out = [];
    for (const pair of state.events) {
      const id = String(pair[0]);
      const ev = pair[1];
      if (state.filter === 'roots' && String(ev.pid) !== id) continue;
      if (state.filter === 'endings' && String(ev.type) !== '1' && String(ev.type) !== '2') continue;
      if (state.filter === 'choices' && !String(ev.yes || '').trim() && !String(ev.no || '').trim()) continue;
      if (state.filter === 'jumps' && !Core.jumpTargets(ev.jump).length) continue;
      if (state.filter === 'issues' && !state.issueMap.has(id)) continue;
      if (q) {
        const hay = (id + ' ' + (ev.content || '') + ' ' + (ev.author || '')).toLowerCase();
        if (hay.indexOf(q) < 0) continue;
      }
      out.push(pair);
    }
    out.sort((a, b) => numId(a[0]) - numId(b[0]));
    return out;
  }

  function eventTags(ev) {
    const tags = [];
    if (String(ev.pid) === String(ev.id)) tags.push('<span class="d-tag root">根</span>');
    if (String(ev.type) === '1' || String(ev.type) === '2') tags.push('<span class="d-tag end">' + (String(ev.type) === '2' ? '胜利' : '结局') + '</span>');
    if (String(ev.ismain) === '2') tags.push('<span class="d-tag auto">自动</span>');
    return tags.join('');
  }

  function normAge(raw) {
    const s = String(raw === null || raw === undefined ? '' : raw).trim();
    if (s === '') return '0';
    return /^-?\d+$/.test(s) ? String(parseInt(s, 10)) : s;
  }

  function ageLabel(age) {
    if (age === 'branch') return '支线剧情';
    return /^-?\d+$/.test(String(age)) ? String(age) + ' 岁' : String(age);
  }

  function renderEventItem(pair) {
    const id = String(pair[0]);
    const ev = pair[1];
    const issues = state.issueMap.get(id) || [];
    const err = issues.some((i) => i.severity === 'error');
    const warn = !err && issues.length > 0;
    const tags = eventTags(ev) + (isBranchOnly(id, ev) ? '<span class="d-tag branch">支线</span>' : '');
    return '<button class="d-item' + (state.selectedId === id ? ' active' : '') + '" data-id="' + esc(id) + '" type="button" role="listitem">' +
      '<span class="d-item-id">' + esc(id) + '</span>' +
      '<span class="d-item-main"><span class="d-item-text">' + esc(Core.eventLabel(ev)) + '</span>' +
      '<span class="d-item-tags">' + tags + '</span></span>' +
      (err ? '<i class="d-item-dot" title="有错误"></i>' : (warn ? '<i class="d-item-dot warn" title="有警告"></i>' : '')) +
      '</button>';
  }

  function renderList() {
    const all = filteredEvents();
    const list = $('#d-event-list');
    const foot = $('#d-list-foot');
    const total = state.events.size;
    if (!all.length) {
      list.innerHTML = '<div class="d-empty">没有匹配的事件<br><small>试试切换筛选或清空搜索</small></div>';
      foot.textContent = '世界共 ' + total + ' 条';
      $('#d-add-child').disabled = !state.selectedId;
      return;
    }
    // 按实际年龄分组（years=0 的 jump/choice 支线事件归入来源/父事件的年龄，而不是 0 岁）；
    // 默认只展开一个年龄组，且组内默认只渲染 8 条窗口，避免一次性全显示。
    const groups = new Map();
    for (const pair of all) {
      const age = ageOf(pair[0], pair[1]);
      if (!groups.has(age)) groups.set(age, []);
      groups.get(age).push(pair);
    }
    const ages = Array.from(groups.keys()).sort((a, b) => {
      const branchA = a === 'branch' ? 1 : 0;
      const branchB = b === 'branch' ? 1 : 0;
      if (branchA !== branchB) return branchA - branchB; // 「支线剧情」排最后
      const na = /^-?\d+$/.test(a) ? parseInt(a, 10) : 99998;
      const nb = /^-?\d+$/.test(b) ? parseInt(b, 10) : 99998;
      return na - nb || a.localeCompare(b);
    });
    let openAge = state.openAge;
    if (openAge === '' || !groups.has(openAge)) {
      const selEv = state.selectedId ? state.events.get(state.selectedId) : null;
      const selAge = selEv ? ageOf(state.selectedId, selEv) : '';
      if (selAge && groups.has(selAge)) openAge = selAge;
      else openAge = ages[0];
    }
    state.openAge = openAge;
    const limit = Math.max(8, Number(state.ageLimit) || 8);
    let shownCountOpen = 0;
    let openStart = 0;
    let openEnd = 0;
    let openTotal = 0;
    list.innerHTML = ages.map((age) => {
      const items = groups.get(age);
      const open = age === openAge;
      let body = '';
      if (open) {
        const selIdx = state.selectedId ? items.findIndex((p) => String(p[0]) === state.selectedId) : -1;
        let start = 0;
        if (selIdx >= limit) {
          start = Math.max(0, Math.min(items.length - limit, selIdx - Math.floor(limit / 2)));
        }
        const end = Math.min(items.length, start + limit);
        const shown = items.slice(start, end);
        openStart = start; openEnd = end; openTotal = items.length; shownCountOpen = shown.length;
        const hiddenBefore = start;
        const hiddenAfter = items.length - end;
        body = '<div class="d-age-items">' +
          (hiddenBefore > 0 ? '<div class="d-list-window-note">… 前面还有 ' + hiddenBefore + ' 条（点下方「显示更多」展开）</div>' : '') +
          shown.map(renderEventItem).join('') +
          (hiddenAfter > 0 ? '<div class="d-list-window-note">… 后面还有 ' + hiddenAfter + ' 条（点下方「显示更多」展开）</div>' : '') +
          (hiddenBefore + hiddenAfter > 0
            ? '<button class="d-btn small d-list-more" data-more-age="1" type="button">显示更多（还有 ' + (hiddenBefore + hiddenAfter) + ' 条）</button>'
            : '') + '</div>';
      }
      return '<section class="d-age-group' + (open ? ' is-open' : '') + '" data-age-group="' + esc(age) + '">' +
        '<button class="d-age-head" type="button" data-age-toggle="' + esc(age) + '" aria-expanded="' + (open ? 'true' : 'false') + '">' +
        '<span class="d-age-caret">' + (open ? '▾' : '▸') + '</span>' +
        '<span class="d-age-name">' + esc(ageLabel(age)) + '</span>' +
        '<span class="d-age-count">' + items.length + ' 条</span>' +
        '</button>' + body + '</section>';
    }).join('');
    foot.textContent = '按岁分组 · ' + ageLabel(openAge) + ' 显示 ' + shownCountOpen + '/' + openTotal +
      ' 条 · 匹配共 ' + all.length + ' 条 · 世界共 ' + total + ' 条' +
      (state.scope.large ? ' · 搜索可跨年龄跳转' : '');
    $('#d-add-child').disabled = !state.selectedId;
  }

  function scrollActiveIntoList() {
    const el = $('#d-event-list .d-item.active');
    if (!el || !el.scrollIntoView) return;
    try { el.scrollIntoView({ block: 'nearest' }); } catch (e) { try { el.scrollIntoView(false); } catch (e2) { /* ignore */ } }
  }

  function edgeAnchor(from, to) {
    const a = nodePos(from);
    const b = nodePos(to);
    if (from === to) {
      const x = a.x + NODE_W * 0.65;
      const y = a.y;
      return {
        d: 'M ' + x + ' ' + y + ' C ' + (x + 90) + ' ' + (y - 74) + ', ' + (x - 90) + ' ' + (y - 74) + ', ' + (a.x + NODE_W * 0.35) + ' ' + y,
        lx: a.x + NODE_W / 2, ly: a.y - 44,
      };
    }
    const aRight = a.x + NODE_W / 2 <= b.x + NODE_W / 2;
    let ax, ay, bx, by;
    if (aRight) {
      ax = a.x + NODE_W; ay = a.y + NODE_H / 2;
      bx = b.x; by = b.y + NODE_H / 2;
    } else {
      ax = a.x; ay = a.y + NODE_H / 2;
      bx = b.x + NODE_W; by = b.y + NODE_H / 2;
    }
    const dx = Math.max(46, Math.abs(bx - ax) * 0.42);
    const c1x = aRight ? ax + dx : ax - dx;
    const c2x = aRight ? bx - dx : bx + dx;
    const c1y = ay; const c2y = by;
    let lx = (ax + bx) / 2;
    let ly = (ay + by) / 2 - 7;
    if (Math.abs(ay - by) < 26) ly = ay - 9;
    return { d: 'M ' + ax + ' ' + ay + ' C ' + c1x + ' ' + c1y + ', ' + c2x + ' ' + c2y + ', ' + bx + ' ' + by, lx, ly };
  }

  function buildEdges(ids) {
    const vis = new Set(ids);
    const edges = [];
    const explicit = new Set();
    for (const id of ids) {
      const ev = state.events.get(id);
      if (!ev) continue;
      for (const key of ['yes', 'no']) {
        const ch = Core.parseChoice(ev[key]);
        if (!ch.target) continue;
        if (vis.has(ch.target)) {
          edges.push({ from: id, to: ch.target, kind: key, label: ch.text || (key === 'yes' ? '是' : '否') });
          explicit.add(id + '>' + ch.target);
        }
      }
      for (const t of Core.jumpTargets(ev.jump)) {
        if (vis.has(t)) {
          edges.push({ from: id, to: t, kind: 'jump', label: 'jump' });
          explicit.add(id + '>' + t);
        }
      }
    }
    for (const id of ids) {
      const ev = state.events.get(id);
      if (!ev) continue;
      const pid = String(ev.pid || '');
      if (pid && pid !== id && vis.has(pid) && !explicit.has(pid + '>' + id)) {
        edges.push({ from: pid, to: id, kind: 'parent', label: '' });
      }
    }
    return edges;
  }

  function renderEdges() {
    const svg = $('#d-edges');
    if (!svg) return;
    const defs = '<defs>' +
      ['parent:#9a83d6', 'yes:#66c7ff', 'no:#ff8c9c', 'jump:#bb9aff'].map((item) => {
        const parts = item.split(':');
        return '<marker id="d-arrow-' + parts[0] + '" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="' + parts[1] + '"/></marker>';
      }).join('') + '</defs>';
    const edges = buildEdges(state.visibleIds);
    const paths = edges.map((e) => {
      const g = edgeAnchor(e.from, e.to);
      const marker = 'url(#d-arrow-' + e.kind + ')';
      const label = e.label ? '<text class="d-edge-label ' + e.kind + '" x="' + g.lx.toFixed(1) + '" y="' + g.ly.toFixed(1) + '" text-anchor="middle">' + esc(e.label.length > 26 ? e.label.slice(0, 26) + '…' : e.label) + '</text>' : '';
      return '<path class="d-edge ' + e.kind + '" d="' + g.d + '" marker-end="' + marker + '"/>' + label;
    }).join('');
    svg.innerHTML = defs + paths;
  }

  function renderGraph() {
    const nodesEl = $('#d-nodes');
    if (!nodesEl) return;
    const ids = state.visibleIds;
    $('#d-canvas-empty').hidden = ids.length > 0;
    const html = ids.map((id) => {
      const ev = state.events.get(id);
      if (!ev) return '';
      const p = nodePos(id);
      const issues = state.issueMap.get(id) || [];
      const hasErr = issues.some((i) => i.severity === 'error');
      const hasWarn = !hasErr && issues.length > 0;
      const root = String(ev.pid) === String(id);
      const isEnd = String(ev.type) === '1' || String(ev.type) === '2';
      const cls = ['d-node'];
      if (state.selectedId === id) cls.push('is-selected');
      if (root) cls.push('is-root');
      if (isEnd) cls.push('is-end');
      if (hasErr) cls.push('has-error');
      else if (hasWarn) cls.push('has-warning');
      const keys = ['str', 'wit', 'mag', 'fam', 'phy', 'lick', 'agi', 'charm'];
      const deltas = [];
      for (const k of keys) {
        const v = parseInt(ev[k], 10);
        if (Number.isFinite(v) && v !== 0) deltas.push(k + (v > 0 ? '+' : '') + v);
      }
      if (ev.effects && typeof ev.effects === 'object') {
        for (const k of Object.keys(ev.effects)) {
          const v = parseInt(ev.effects[k], 10);
          if (Number.isFinite(v) && v !== 0) deltas.push(k + (v > 0 ? '+' : '') + v);
        }
      }
      const tags = [];
      if (root) tags.push('<span class="d-node-badge root">根</span>');
      if (String(ev.type) === '2') tags.push('<span class="d-node-badge end">胜利</span>');
      else if (String(ev.type) === '1') tags.push('<span class="d-node-badge end">结局</span>');
      if (String(ev.ismain) === '2') tags.push('<span class="d-node-badge">自动</span>');
      if (isBranchOnly(id, ev) && ageOf(id, ev) !== 'branch') tags.push('<span class="d-node-badge">支线</span>');
      if (hasErr) tags.push('<span class="d-node-badge err">错误</span>');
      else if (hasWarn) tags.push('<span class="d-node-badge">警告</span>');
      const foot = [];
      if (String(ev.yes || '').trim()) foot.push('<span class="d-node-tag yes">Yes</span>');
      if (String(ev.no || '').trim()) foot.push('<span class="d-node-tag no">No</span>');
      if (Core.jumpTargets(ev.jump).length) foot.push('<span class="d-node-tag jump">Jump</span>');
      if (deltas.length) foot.push('<span class="d-node-tag effect">' + esc(deltas.slice(0, 3).join(' ')) + (deltas.length > 3 ? '…' : '') + '</span>');
      return '<article class="' + cls.join(' ') + '" data-id="' + esc(id) + '" style="left:' + p.x.toFixed(1) + 'px;top:' + p.y.toFixed(1) + 'px" title="' + esc(ev.content || '') + '">' +
        '<div class="d-node-head"><span class="d-node-id">#' + esc(id) + '</span>' +
        '<span class="d-node-badge" title="' + (ageOf(id, ev) === 'branch' ? '独立剧情/支线根下的注年来事件（不在常规年龄主线里）' : (isBranchOnly(id, ev) ? '支线事件（原件 years=0），显示继承的实际年龄 ' + esc(ageOf(id, ev)) + ' 岁' : '年龄 years')) + '">' + esc(ageOf(id, ev) === 'branch' ? '支线' : ageOf(id, ev) + '岁') + '</span>' +
        '<span class="d-node-badge">w' + esc(ev.weight === '' ? '0' : ev.weight) + '</span>' + tags.join('') +
        '</div>' +
        '<div class="d-node-text">' + esc(Core.eventLabel(ev)) + '</div>' +
        (foot.length ? '<div class="d-node-foot">' + foot.join('') + '</div>' : '') +
        '</article>';
    }).join('');
    nodesEl.innerHTML = html;
    renderEdges();
    const scopeLabel = $('#d-scope-label');
    if (state.scope.large) {
      let txt = '局部 · #' + (state.scope.focus || '—');
      if (state.scope.parentMissing) txt += ' · 父事件缺失';
      if (state.scope.siblingsTotal) txt += ' · 同组 ' + state.scope.siblingsShown + '/' + state.scope.siblingsTotal;
      if (state.scope.hidden) txt += ' · 另有 ' + state.scope.hidden + ' 条';
      scopeLabel.textContent = txt;
    } else {
      scopeLabel.textContent = '全部 · ' + state.scope.total + ' 条';
    }
    const moreBtn = $('#d-scope-more');
    if (moreBtn) {
      const hidden = state.scope.large ? (state.scope.hidden || 0) : 0;
      moreBtn.hidden = hidden <= 0;
      if (hidden > 0) moreBtn.textContent = '显示更多 (+' + Math.min(CHILD_STEP, hidden) + ')';
    }
    applyViewTransform();
  }

  function updateMinimapCanvas() {
    const wrap = $('#d-minimap');
    if (!wrap || wrap.hidden) return;
    const canvas = $('#d-minimap-canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(10,8,24,0.85)';
    ctx.fillRect(0, 0, W, H);
    const ids = state.visibleIds;
    if (!ids.length) return;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const id of ids) {
      const p = nodePos(id);
      minX = Math.min(minX, p.x); minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x + NODE_W); maxY = Math.max(maxY, p.y + NODE_H);
    }
    const pad = 6;
    const scale = Math.min((W - pad * 2) / Math.max(1, maxX - minX), (H - pad * 2) / Math.max(1, maxY - minY));
    const ox = pad - minX * scale;
    const oy = pad - minY * scale;
    for (const id of ids) {
      const p = nodePos(id);
      const ev = state.events.get(id);
      const issues = state.issueMap.get(id) || [];
      let color = 'rgba(154,131,214,0.6)';
      if (issues.some((i) => i.severity === 'error')) color = 'rgba(255,125,143,0.85)';
      else if (String(ev && ev.pid) === String(id)) color = '#d9b46a';
      if (id === state.selectedId) color = '#f0d79c';
      ctx.fillStyle = color;
      ctx.fillRect(ox + p.x * scale, oy + p.y * scale, Math.max(3, NODE_W * scale), Math.max(2, NODE_H * scale));
    }
    const canvasEl = $('#d-canvas');
    const cw = canvasEl.clientWidth, ch = canvasEl.clientHeight;
    const vx = state.view.x, vy = state.view.y, vz = state.view.zoom;
    const vx1 = ox + (-vx / vz) * scale;
    const vy1 = oy + (-vy / vz) * scale;
    const vw = (cw / vz) * scale;
    const vh = (ch / vz) * scale;
    ctx.strokeStyle = 'rgba(240,215,156,0.85)';
    ctx.lineWidth = 1;
    ctx.strokeRect(vx1, vy1, vw, vh);
  }

  function drawMinimap() {
    try { updateMinimapCanvas(); } catch (e) { /* ignore */ }
  }

  /* ------------------------------------------------------------- inspector */

  function eventOptionsHtml(selectedId, currentPid) {
    const set = new Set();
    const add = (id) => { if (id !== undefined && id !== null && state.events.has(String(id))) set.add(String(id)); };
    if (state.meta && state.meta.defaultRootId) add(state.meta.defaultRootId);
    if (currentPid) add(currentPid);
    if (selectedId) add(selectedId);
    for (const id of state.visibleIds) add(id);
    let count = 0;
    for (const pair of state.events) {
      if (String(pair[1].pid) === String(pair[0])) add(pair[0]);
      if (++count > 400 && set.size > 80) break;
    }
    return Array.from(set).sort((a, b) => numId(a) - numId(b)).map((id) => {
      const ev = state.events.get(id);
      return '<option value="' + esc(id) + '">' + esc(id + ' · ' + Core.eventLabel(ev)) + '</option>';
    }).join('');
  }

  function val(v) { return v === null || v === undefined ? '' : String(v); }

  function attrRowsHtml(ev) {
    const defs = attrDefs();
    const rows = ['<div class="d-attr-table">',
      '<div class="d-at-head">属性</div><div class="d-at-head">变化</div><div class="d-at-head">下限 is</div><div class="d-at-head">上限 less</div>'];
    for (const def of defs) {
      const key = def.key;
      const legacy = Core.LEGACY_ATTR_KEYS.indexOf(key) >= 0;
      if (legacy) {
        const delta = val(ev[key]);
        const isV = ev['is' + key] === null || ev['is' + key] === undefined ? '' : val(ev['is' + key]);
        const lessRaw = val(ev['less' + key]);
        const lessV = (lessRaw === '' || lessRaw === Core.DEFAULT_LESS) ? '' : lessRaw;
        rows.push(
          '<div class="d-at-name"><span>' + esc(def.label) + '</span><code>' + esc(key) + '</code></div>' +
          '<input class="d-input" type="text" inputmode="numeric" data-attr-kind="delta" data-attr-key="' + esc(key) + '" data-legacy="1" value="' + esc(delta) + '" placeholder="0">' +
          '<input class="d-input" type="text" inputmode="numeric" data-attr-kind="min" data-attr-key="' + esc(key) + '" data-legacy="1" value="' + esc(isV) + '" placeholder="无">' +
          '<input class="d-input" type="text" inputmode="numeric" data-attr-kind="max" data-attr-key="' + esc(key) + '" data-legacy="1" value="' + esc(lessV) + '" placeholder="默认">'
        );
      } else {
        const fx = ev.effects && ev.effects[key] !== undefined ? val(ev.effects[key]) : '';
        const gate = ev.gates && ev.gates[key] ? ev.gates[key] : {};
        const mn = gate.min !== undefined ? val(gate.min) : '';
        const mx = gate.max !== undefined ? val(gate.max) : '';
        rows.push(
          '<div class="d-at-name"><span>' + esc(def.label) + '</span><code>' + esc(key) + '</code></div>' +
          '<input class="d-input" type="text" inputmode="numeric" data-attr-kind="delta" data-attr-key="' + esc(key) + '" data-legacy="0" value="' + esc(fx) + '" placeholder="0">' +
          '<input class="d-input" type="text" inputmode="numeric" data-attr-kind="min" data-attr-key="' + esc(key) + '" data-legacy="0" value="' + esc(mn) + '" placeholder="无">' +
          '<input class="d-input" type="text" inputmode="numeric" data-attr-kind="max" data-attr-key="' + esc(key) + '" data-legacy="0" value="' + esc(mx) + '" placeholder="无">'
        );
      }
    }
    rows.push('</div>');
    return rows.join('');
  }

  function resourceRowsHtml(ev) {
    const defs = resourceDefs();
    if (!defs.length) return '';
    const rows = ['<div class="d-res-box"><div class="d-res-title">世界资源（resourceEffects / resourceGates）</div><div class="d-attr-table">',
      '<div class="d-at-head">资源</div><div class="d-at-head">变化</div><div class="d-at-head">下限 min</div><div class="d-at-head">上限 max</div>'];
    for (const def of defs) {
      const key = def.key;
      const fx = ev.resourceEffects && ev.resourceEffects[key] !== undefined ? val(ev.resourceEffects[key]) : '';
      const gate = ev.resourceGates && ev.resourceGates[key] ? ev.resourceGates[key] : {};
      const mn = gate.min !== undefined ? val(gate.min) : '';
      const mx = gate.max !== undefined ? val(gate.max) : '';
      rows.push(
        '<div class="d-at-name"><span>' + esc(def.label) + '</span><code>' + esc(key) + '</code></div>' +
        '<input class="d-input" type="text" inputmode="numeric" data-res-kind="delta" data-res-key="' + esc(key) + '" value="' + esc(fx) + '" placeholder="0">' +
        '<input class="d-input" type="text" inputmode="numeric" data-res-kind="min" data-res-key="' + esc(key) + '" value="' + esc(mn) + '" placeholder="无">' +
        '<input class="d-input" type="text" inputmode="numeric" data-res-kind="max" data-res-key="' + esc(key) + '" value="' + esc(mx) + '" placeholder="无">'
      );
    }
    rows.push('</div></div>');
    return rows.join('');
  }

  function choiceRowHtml(ev, kind, label) {
    const parsed = Core.parseChoice(ev[kind]);
    const cls = kind === 'yes' ? '' : ' no';
    return '<div><div class="d-choice-label' + cls + '">' + label + '</div>' +
      '<div class="d-choice-row">' +
      '<input class="d-input" type="text" data-choice="' + kind + '" data-part="text" value="' + esc(parsed.text) + '" placeholder="选项文案">' +
      '<input class="d-input mono" type="text" inputmode="numeric" list="d-event-options" data-choice="' + kind + '" data-part="target" value="' + esc(parsed.target) + '" placeholder="目标id">' +
      '</div></div>';
  }

  function inlineIssuesHtml(id) {
    const issues = state.issueMap.get(id) || [];
    if (!issues.length) return '<div class="d-inline-ok">✓ 当前事件无明显问题</div>';
    const errs = issues.filter((i) => i.severity === 'error');
    const cls = errs.length ? 'bad' : 'warn';
    return '<div class="d-issue-inline ' + cls + '">发现问题：<ul>' +
      issues.map((i) => '<li>' + (i.severity === 'error' ? '错误' : '警告') + '：' + esc(i.message) + '</li>').join('') +
      '</ul></div>';
  }

  function branchSummaryText(ev) {
    const parts = [];
    for (const key of ['yes', 'no']) {
      const raw = String(ev[key] || '').trim();
      if (!raw) continue;
      const ch = Core.parseChoice(raw);
      parts.push((key === 'yes' ? 'Yes' : 'No') + ' ' + (ch.text || '选项') + (ch.target ? '→' + ch.target : '（缺目标）'));
    }
    const jumps = Core.jumpTargets(ev.jump);
    if (jumps.length) parts.push('跳转 ' + jumps.length + ' 个');
    return parts.length ? parts.join(' · ') : '无分支';
  }

  function attrSummaryText(ev) {
    const parts = [];
    for (const def of attrDefs()) {
      const key = def.key;
      const legacy = Core.LEGACY_ATTR_KEYS.indexOf(key) >= 0;
      const dv = legacy ? parseInt(ev[key], 10) : (ev.effects && ev.effects[key] !== undefined ? parseInt(ev.effects[key], 10) : 0);
      if (Number.isFinite(dv) && dv !== 0) parts.push(def.label + (dv > 0 ? '+' : '') + dv);
    }
    for (const def of resourceDefs()) {
      const key = def.key;
      const dv = ev.resourceEffects && ev.resourceEffects[key] !== undefined ? parseInt(ev.resourceEffects[key], 10) : 0;
      if (Number.isFinite(dv) && dv !== 0) parts.push(def.label + (dv > 0 ? '+' : '') + dv);
    }
    let gateCount = 0;
    for (const def of attrDefs()) {
      const key = def.key;
      if (Core.LEGACY_ATTR_KEYS.indexOf(key) >= 0) {
        if ((ev['is' + key] !== null && ev['is' + key] !== undefined && String(ev['is' + key]).trim() !== '') ||
            (String(ev['less' + key] || '').trim() !== '' && String(ev['less' + key]).trim() !== Core.DEFAULT_LESS)) gateCount += 1;
      } else if (ev.gates && ev.gates[key]) gateCount += 1;
    }
    if (ev.resourceGates && Object.keys(ev.resourceGates).length) gateCount += 1;
    if (gateCount) parts.push('门槛 ' + gateCount);
    return parts.length ? parts.join(' · ') : '未设置变化/门槛';
  }

  function renderInspector() {
    const panel = $('#d-panel-inspector');
    const id = state.selectedId;
    const ev = id ? state.events.get(id) : null;
    if (!ev) {
      panel.innerHTML = '<div class="d-empty">在左侧事件库、搜索或节点图中选择一个事件开始编辑。<br><br>也可以点击左下角「新增根事件」或右上角「✦ AI」用自然语言添加。</div>';
      return;
    }
    const jumpChips = Core.jumpTargets(ev.jump).map((t) =>
      '<span class="d-tag jump">' + esc(t) + (state.events.has(t) ? '' : ' ✕') + '</span>'
    ).join('');
    const typeText = String(ev.type) === '1' ? '结局' : (String(ev.type) === '2' ? '胜利' : '普通');
    const mainText = String(ev.ismain) === '2' ? '自动' : (String(ev.ismain) === '1' ? '消耗' : '普通');
    panel.innerHTML =
      '<div class="d-inspector-head">' +
        '<span class="d-id-pill">#' + esc(id) + '</span>' +
        '<button class="d-btn small" data-action="focus-parent" type="button" title="跳到父事件">父事件</button>' +
        '<button class="d-btn small" data-action="toggle-details" type="button" title="展开/收起全部折叠区">展开全部</button>' +
      '</div>' +
      '<div class="d-inspector-actions">' +
        '<button class="d-btn small primary" data-action="add-child" type="button">＋ 子事件</button>' +
        '<button class="d-btn small" data-action="duplicate" type="button">复制</button>' +
        '<button class="d-btn small danger" data-action="delete" type="button">删除</button>' +
        '<button class="d-btn small ai" data-action="ai-add" type="button" title="用 AI 助手在此事件下添加">✦ AI 添加</button>' +
      '</div>' +
      '<div class="d-field"><label>正文 content</label><textarea class="d-textarea" data-field="content" placeholder="事件正文。选项/效果会在引擎里自动展示。">' + esc(ev.content) + '</textarea></div>' +
      '<div class="d-grid c2">' +
        '<div class="d-field"><label>年龄 years</label><input class="d-input mono" type="text" inputmode="numeric" data-field="years" value="' + esc(ev.years) + '"></div>' +
        '<div class="d-field"><label>权重 weight</label><input class="d-input mono" type="text" inputmode="numeric" data-field="weight" value="' + esc(ev.weight) + '"></div>' +
      '</div>' +
      '<div class="d-hint" style="margin:2px 0 9px">其余细节按需展开：类型「' + typeText + '」· 展示「' + mainText + '」' +
        (ageOf(id, ev) === 'branch'
          ? ' · <span title="原版中不属于默认主根、years=0 的独立剧情树，归入支线剧情分组">独立剧情/支线剧情（不按主年龄分组）</span>'
          : (isBranchOnly(id, ev) ? ' · <span title="jump/选项 支线事件在引擎里以 years=0 存储，设计器按来源继承显示 ' + esc(ageOf(id, ev)) + ' 岁，编辑 years 仍修改原字段">支线事件，实际年龄随来源 ≈ ' + esc(ageOf(id, ev)) + ' 岁</span>' : '')) +
      '</div>' +
      '<details class="d-fold" data-section="branch">' +
        '<summary>选项与分支 <span class="d-fold-summary">' + esc(branchSummaryText(ev)) + '</span></summary>' +
        '<div class="d-fold-body">' +
          choiceRowHtml(ev, 'yes', 'Yes 选项（文本 + 目标事件）') +
          choiceRowHtml(ev, 'no', 'No 选项（文本 + 目标事件）') +
          '<div class="d-field"><label>跳转 jump（逗号分隔的目标 id）</label><input class="d-input mono" type="text" data-field="jump" value="' + esc(ev.jump) + '" placeholder="例如 2000002,2000003"></div>' +
          (jumpChips ? '<div class="d-item-tags d-jump-chips">' + jumpChips + '</div>' : '') +
          '<div class="d-hint">选项文本会保存为「文案-目标id」；引擎按最后一个连字符解析目标。</div>' +
        '</div>' +
      '</details>' +
      '<details class="d-fold" data-section="attrs">' +
        '<summary>属性效果与门槛 <span class="d-fold-summary">' + esc(attrSummaryText(ev)) + '</span></summary>' +
        '<div class="d-fold-body">' +
          attrRowsHtml(ev) +
          resourceRowsHtml(ev) +
          '<div class="d-hint">变化可为负数；下限 is 含边界（≥），上限 less 排他（&lt;）；留空表示不限制 / 默认值。</div>' +
        '</div>' +
      '</details>' +
      '<details class="d-fold" data-section="more">' +
        '<summary>基础与高级字段 <span class="d-fold-summary">父 #' + esc(ev.pid) + ' · 作者 ' + esc(ev.author || '—') + '</span></summary>' +
        '<div class="d-fold-body">' +
          '<div class="d-grid c2">' +
            '<div class="d-field"><label>父事件 pid</label><input class="d-input mono" type="text" list="d-event-options" data-field="pid" value="' + esc(ev.pid) + '" placeholder="事件 id"></div>' +
            '<div class="d-field"><label>作者 author</label><input class="d-input" type="text" data-field="author" value="' + esc(ev.author) + '" placeholder="可选"></div>' +
          '</div>' +
          '<div class="d-grid c3">' +
            '<div class="d-field"><label>类型 type</label><select class="d-select" data-field="type">' +
              '<option value="0"' + (String(ev.type) === '0' || ev.type === '' ? ' selected' : '') + '>0 普通</option>' +
              '<option value="1"' + (String(ev.type) === '1' ? ' selected' : '') + '>1 结局</option>' +
              '<option value="2"' + (String(ev.type) === '2' ? ' selected' : '') + '>2 胜利</option>' +
            '</select></div>' +
            '<div class="d-field"><label>展示 ismain</label><select class="d-select" data-field="ismain">' +
              '<option value="0"' + (String(ev.ismain) === '0' || ev.ismain === '' ? ' selected' : '') + '>0 普通</option>' +
              '<option value="1"' + (String(ev.ismain) === '1' ? ' selected' : '') + '>1 消耗</option>' +
              '<option value="2"' + (String(ev.ismain) === '2' ? ' selected' : '') + '>2 自动连播</option>' +
            '</select></div>' +
            '<div class="d-field"><label>概率 number</label><input class="d-input mono" type="text" inputmode="numeric" data-field="number" value="' + esc(ev.number) + '"></div>' +
          '</div>' +
          '<div class="d-field"><label>分支 branchyears</label><input class="d-input mono" type="text" data-field="branchyears" value="' + esc(ev.branchyears) + '" placeholder="a-b"></div>' +
          '<details class="d-details"><summary>高级字段（天赋 / 职业 / 地点 / 互动）</summary>' +
          '<div class="d-grid c3">' +
            '<div class="d-field"><label>talent_id</label><input class="d-input mono" type="text" inputmode="numeric" data-field="talent_id" value="' + esc(ev.talent_id) + '"></div>' +
            '<div class="d-field"><label>istalent_id</label><input class="d-input mono" type="text" inputmode="numeric" data-field="istalent_id" value="' + esc(ev.istalent_id) + '"></div>' +
            '<div class="d-field"><label>deltalent</label><input class="d-input mono" type="text" inputmode="numeric" data-field="deltalent" value="' + esc(ev.deltalent) + '"></div>' +
          '</div>' +
          '<div class="d-grid c3">' +
            '<div class="d-field"><label>profession</label><input class="d-input mono" type="text" inputmode="numeric" data-field="profession" value="' + esc(ev.profession) + '"></div>' +
            '<div class="d-field"><label>isprofession</label><input class="d-input mono" type="text" inputmode="numeric" data-field="isprofession" value="' + esc(ev.isprofession) + '"></div>' +
            '<div class="d-field"><label>site</label><input class="d-input mono" type="text" inputmode="numeric" data-field="site" value="' + esc(ev.site) + '"></div>' +
          '</div>' +
          '<div class="d-grid c4">' +
            '<div class="d-field"><label>issite</label><input class="d-input mono" type="text" inputmode="numeric" data-field="issite" value="' + esc(ev.issite) + '"></div>' +
            '<div class="d-field"><label>like</label><input class="d-input mono" type="text" inputmode="numeric" data-field="like" value="' + esc(ev.like) + '"></div>' +
            '<div class="d-field"><label>dislike</label><input class="d-input mono" type="text" inputmode="numeric" data-field="dislike" value="' + esc(ev.dislike) + '"></div>' +
            '<div class="d-field"><label>id（只读）</label><input class="d-input mono" type="text" value="' + esc(id) + '" readonly></div>' +
          '</div>' +
          '</details>' +
        '</div>' +
      '</details>' +
      '<div class="d-issue-inline-wrap" id="d-inline-issues">' + inlineIssuesHtml(id) + '</div>' +
      '<datalist id="d-event-options">' + eventOptionsHtml(id, ev.pid) + '</datalist>';
  }

  function renderInlineIssues() {
    const wrap = $('#d-inline-issues');
    if (!wrap || !state.selectedId) return;
    wrap.innerHTML = inlineIssuesHtml(state.selectedId);
  }

  /* --------------------------------------------------------------- editing */

  function mutateEvent(id, fieldKey, mutate, opts) {
    const options = opts || {};
    const before = state.events.get(id);
    if (!before) return;
    const after = clone(before);
    mutate(after);
    state.events.set(id, after);
    if (options.history !== false) recordEdit(id, fieldKey, before, after);
    recomputeIssues();
    if (options.structural) computeVisible();
    refreshAfterEdit(options);
  }

  function refreshAfterEdit(options) {
    const opts = options || {};
    renderStats();
    renderFilters();
    renderList();
    renderGraph();
    renderInlineIssues();
    renderIssuesPanel();
    renderExportPanel();
    updateUndoButtons();
    updateTabs();
    updateStatus();
    scheduleSave();
  }

  function cleanIntInput(input, raw) {
    let v = String(raw || '').replace(/[^0-9-]/g, '');
    v = v.replace(/(?!^)-/g, '');
    if (input && input.value !== v) input.value = v;
    return v;
  }

  function onInspectorInput(ev) {
    const target = ev.target;
    if (!target || !state.selectedId) return;
    if (ev.type === 'change' && target.tagName !== 'SELECT') return;
    const id = state.selectedId;
    if (!state.events.has(id)) return;
    if (target.dataset.choice) {
      const kind = target.dataset.choice;
      const part = target.dataset.part;
      const current = state.events.get(id);
      const parsed = Core.parseChoice(current[kind]);
      let text = parsed.text;
      let targetId = parsed.target;
      if (part === 'text') text = target.value;
      else targetId = cleanIntInput(target, target.value);
      const next = Core.formatChoice(text, targetId);
      mutateEvent(id, 'choice:' + kind + ':' + part, (e) => { e[kind] = next; }, { structural: true, graphOnly: false });
      return;
    }
    if (target.dataset.field) {
      const field = target.dataset.field;
      let value = target.value;
      if (field !== 'content' && field !== 'author' && field !== 'jump' && field !== 'branchyears') {
        if (field === 'pid') value = String(value).trim();
        else value = cleanIntInput(target, value);
      }
      if (field === 'pid' && value && !/^[0-9]+$/.test(value)) return;
      mutateEvent(id, field, (e) => { e[field] = value; }, { structural: field === 'pid' || field === 'jump' });
      return;
    }
    if (target.dataset.attrKind) {
      const kind = target.dataset.attrKind;
      const key = target.dataset.attrKey;
      const legacy = target.dataset.legacy === '1';
      const value = cleanIntInput(target, target.value);
      mutateEvent(id, 'attr:' + kind + ':' + key, (e) => {
        if (legacy) {
          if (kind === 'delta') e[key] = value;
          else if (kind === 'min') e['is' + key] = value === '' ? null : value;
          else e['less' + key] = value;
        } else if (kind === 'delta') {
          const map = Object.assign({}, e.effects || {});
          if (value === '' || value === '-') delete map[key]; else map[key] = value;
          if (Object.keys(map).length) e.effects = map; else delete e.effects;
        } else {
          const map = Object.assign({}, e.gates || {});
          const gate = Object.assign({}, map[key] || {});
          if (value === '' || value === '-') delete gate[kind]; else gate[kind] = value;
          if (Object.keys(gate).length) map[key] = gate; else delete map[key];
          if (Object.keys(map).length) e.gates = map; else delete e.gates;
        }
      });
      return;
    }
    if (target.dataset.resKind) {
      const kind = target.dataset.resKind;
      const key = target.dataset.resKey;
      const value = cleanIntInput(target, target.value);
      mutateEvent(id, 'res:' + kind + ':' + key, (e) => {
        if (kind === 'delta') {
          const map = Object.assign({}, e.resourceEffects || {});
          if (value === '' || value === '-') delete map[key]; else map[key] = value;
          if (Object.keys(map).length) e.resourceEffects = map; else delete e.resourceEffects;
        } else {
          const map = Object.assign({}, e.resourceGates || {});
          const gate = Object.assign({}, map[key] || {});
          if (value === '' || value === '-') delete gate[kind]; else gate[kind] = value;
          if (Object.keys(gate).length) map[key] = gate; else delete map[key];
          if (Object.keys(map).length) e.resourceGates = map; else delete e.resourceGates;
        }
      });
    }
  }

  function addEvent(parentId) {
    const parent = parentId && state.events.has(String(parentId)) ? state.events.get(String(parentId)) : null;
    const id = Core.nextEventId(state.events);
    const years = parent ? String(Math.min(99, ((String(parent.pid) === String(parent.id) ? 0 : (parseInt(parent.years, 10) || 0)) + 1))) : '0';
    const raw = {
      id, pid: parent ? parent.id : id,
      content: parent ? '新事件' : '新根事件',
      weight: '100', years, type: '0', ismain: '0',
    };
    const ev = Core.canonicalEvent(raw);
    state.events.set(id, ev);
    recordAdd(id, ev);
    if (parent) {
      const pp = state.positions.get(String(parent.id));
      if (pp) {
        let y = pp.y + 40;
        for (const pair of state.positions) {
          if (pair[1].x === pp.x + 308 && Math.abs(pair[1].y - y) < NODE_H) y += 20;
        }
        state.positions.set(id, { x: pp.x + 308, y });
      }
    }
    state.search = '';
    $('#d-search').value = '';
    state.filter = 'all';
    state.selectedId = id;
    state.focusId = id;
    state.openAge = '';
    state.ageLimit = 8;
    recomputeIssues();
    computeVisible();
    renderAll();
    fitView(false);
    scrollActiveIntoList();
    scheduleSave();
    const ta = $('#d-panel-inspector textarea[data-field="content"]');
    if (ta) { try { ta.focus(); ta.select(); } catch (e) { /* ignore */ } }
    toast('已新增事件 #' + id);
    return id;
  }

  function duplicateEvent(id) {
    const src = state.events.get(String(id));
    if (!src) return;
    const newId = Core.nextEventId(state.events);
    const copy = clone(src);
    copy.id = newId;
    copy.content = String(copy.content || '') + '（副本）';
    state.events.set(newId, copy);
    recordAdd(newId, copy);
    const sp = state.positions.get(String(id));
    if (sp) state.positions.set(newId, { x: sp.x, y: sp.y + NODE_H + 28 });
    state.selectedId = newId;
    state.focusId = newId;
    recomputeIssues();
    computeVisible();
    renderAll();
    fitView(false);
    scheduleSave();
    toast('已复制为 #' + newId);
  }

  function deleteEvent(id) {
    const key = String(id || '');
    const ev = state.events.get(key);
    if (!ev) return;
    const parentId = String(ev.pid || '');
    state.events.delete(key);
    recordRemove(key, ev);
    if (state.selectedId === key) {
      state.selectedId = (parentId && state.events.has(parentId)) ? parentId : '';
    }
    if (state.focusId === key) state.focusId = state.selectedId;
    afterHistoryChange();
    toast('已删除 #' + key + '（可撤销）');
  }

  function focusParent() {
    const ev = state.events.get(state.selectedId);
    if (!ev) return;
    const pid = String(ev.pid || '');
    if (!pid || pid === state.selectedId) { toast('当前事件是根事件'); return; }
    if (!state.events.has(pid)) { toast('父事件不存在：' + pid, true); return; }
    selectEvent(pid, { focus: true, center: true });
  }

  /* --------------------------------------------------------------- tabs */

  function updateTabs() {
    $$('.d-tab').forEach((btn) => btn.classList.toggle('active', btn.dataset.tab === state.tab));
    ['inspector', 'issues', 'export'].forEach((name) => {
      const panel = $('#d-panel-' + name);
      if (panel) panel.classList.toggle('active', state.tab === name);
    });
    renderIssuesTabVisibility();
  }

  function renderIssuesTabVisibility() {
    if (state.tab === 'issues') renderIssuesPanel();
  }

  function activateTab(name) {
    state.tab = name;
    updateTabs();
    if (name === 'issues') renderIssuesPanel();
    if (name === 'export') renderExportPanel();
  }

  /* ------------------------------------------------------------- issues tab */

  function renderIssuesPanel() {
    const panel = $('#d-panel-issues');
    if (!panel) return;
    const actionable = state.issues.filter((i) => i.severity !== 'info');
    const infoCount = state.issues.length - actionable.length;
    const ic = issueCounts();
    const infoBlock = infoCount > 0
      ? '<details class="d-issue-info"><summary>另有 ' + infoCount + ' 条原版数据提示（weight&lt;1 停用事件 / 原版断链 / 空正文等，不计入检查）</summary>' +
        '<div class="d-hint" style="margin-top:5px">这些是 APK 原始数据自带的情况（如修仙 101 条孤儿 pid、魔幻 2000+ 停用事件），不是本次编辑造成的问题；只有新引入的问题才会计入上方检查结果。</div></details>'
      : '';
    if (!actionable.length) {
      panel.innerHTML = '<div class="d-empty">✓ 没有需要处理的问题<br><small>当前事件库通过结构与门槛检查</small></div>' + infoBlock;
      return;
    }
    let html = '<div class="d-section">' +
      '<div class="d-section-title">检查结果 <small>' + ic.errors + ' 错误 · ' + ic.warnings + ' 警告</small></div>' +
      '<div class="d-hint">以 build_web_data.py 校验规则为准，并补充设计器提示；点击事件 id 定位。</div>' +
      '<div class="d-issue-list">';
    const shown = actionable.slice(0, 300);
    shown.forEach((issue) => {
      html += '<div class="d-issue ' + esc(issue.severity) + '">' +
        (issue.eventId
          ? '<button class="d-issue-id" data-jump="' + esc(issue.eventId) + '" type="button">#' + esc(issue.eventId) + '</button>'
          : '<span class="d-issue-id">全局</span>') +
        '<div><span>' + esc(issue.message) + '</span><span class="d-issue-code">' + esc(issue.code) + '</span></div>' +
        '</div>';
    });
    if (actionable.length > shown.length) {
      html += '<div class="d-hint">仅显示前 ' + shown.length + ' / ' + actionable.length + ' 条，可先修复错误。</div>';
    }
    html += '</div></div>' + infoBlock;
    panel.innerHTML = html;
  }

  /* ------------------------------------------------------------- export tab */

  function currentOverlay() {
    return Core.buildOverlay(state.baseEvents, state.events, state.worldId);
  }

  function renderExportPanel() {
    const panel = $('#d-panel-export');
    if (!panel) return;
    const overlay = currentOverlay();
    const sum = Core.overlaySummary(overlay);
    const json = JSON.stringify(overlay, null, 2);
    const jsonText = json.length > 60000 ? json.slice(0, 60000) + '\n…（内容较长，下载文件包含完整 JSON）' : json;
    panel.innerHTML =
      '<div class="d-section">' +
        '<div class="d-section-title">Overlay 导出 <small>isekai-events-overlay v1</small></div>' +
        '<div class="d-export-summary">' +
          '<div class="d-export-stat"><b>' + sum.add + '</b><span>新增 add</span></div>' +
          '<div class="d-export-stat"><b>' + sum.patch + '</b><span>修改 patch</span></div>' +
          '<div class="d-export-stat"><b>' + sum.remove + '</b><span>删除 remove</span></div>' +
        '</div>' +
        '<div class="d-export-actions">' +
          '<button class="d-btn primary small" data-action="download-overlay" type="button">⇩ 下载 overlay JSON</button>' +
          '<button class="d-btn small" data-action="copy-overlay" type="button">复制 JSON</button>' +
          '<button class="d-btn small" data-action="import-file" type="button">⇧ 导入 JSON</button>' +
          '<button class="d-btn small danger" data-action="reset-draft" type="button">重置为世界基线</button>' +
          '<input class="d-file-input" id="d-import-file" type="file" accept=".json,application/json">' +
        '</div>' +
        '<div class="d-hint">将下载的 <code>' + esc(state.worldId) + '.overlay.json</code> 放入 <code>content/events/</code>，在世界包 <code>events.overlays</code> 中引用后运行 <code>python tools/build_web_data.py data web/data</code>。也可导入已有 overlay / 事件数组继续编辑。</div>' +
      '</div>' +
      '<div class="d-section">' +
        '<div class="d-section-title">JSON 预览 <small>' + esc(state.worldId) + '.overlay.json</small></div>' +
        '<pre class="d-code-preview" id="d-overlay-json">' + esc(jsonText) + '</pre>' +
      '</div>';
  }

  function downloadOverlay() {
    const overlay = currentOverlay();
    const text = JSON.stringify(overlay, null, 2) + '\n';
    const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = state.worldId + '.overlay.json';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { try { URL.revokeObjectURL(a.href); a.remove(); } catch (e) { /* ignore */ } }, 500);
    toast('已生成下载：' + state.worldId + '.overlay.json');
  }

  async function copyOverlay() {
    const text = JSON.stringify(currentOverlay(), null, 2);
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      toast('已复制 overlay JSON');
    } catch (e) {
      toast('复制失败：' + (e && e.message ? e.message : e), true);
    }
  }

  function importText(text) {
    let parsed;
    try { parsed = JSON.parse(text); } catch (e) { toast('导入失败：不是有效 JSON', true); return; }
    let next;
    try {
      next = Core.applyOverlay(state.events, parsed, { worldId: state.worldId });
    } catch (e) {
      toast('导入失败：' + (e && e.message ? e.message : e), true);
      return;
    }
    state.events = next;
    state.history = []; state.redo = []; state.lastCoalesce = null;
    state.selectedId = '';
    const dr = state.meta && state.meta.defaultRootId ? String(state.meta.defaultRootId) : '';
    if (dr && state.events.has(dr)) state.selectedId = dr;
    else {
      for (const pair of state.events) {
        if (String(pair[1].pid) === String(pair[0])) { state.selectedId = String(pair[0]); break; }
      }
      if (!state.selectedId && state.events.size) state.selectedId = String(state.events.keys().next().value);
    }
    state.focusId = state.selectedId;
    const oldView = state.view;
    state.view = oldView;
    recomputeIssues();
    computeVisible();
    renderAll();
    centerOnNode(state.selectedId);
    saveDraftNow();
    toast('已导入：' + (Array.isArray(parsed) ? '事件数组' : Array.isArray(parsed.add) ? 'overlay' : '数据') +
      '（新增 ' + state.events.size + ' 条事件库）');
  }

  function resetDraft() {
    state.events = cloneEvents(state.baseEvents);
    state.positions = new Map();
    state.history = []; state.redo = []; state.lastCoalesce = null;
    const dr = state.meta && state.meta.defaultRootId ? String(state.meta.defaultRootId) : '';
    state.selectedId = dr && state.events.has(dr) ? dr : '';
    if (!state.selectedId) {
      for (const pair of state.events) {
        if (String(pair[1].pid) === String(pair[0])) { state.selectedId = String(pair[0]); break; }
      }
    }
    state.focusId = state.selectedId;
    state.view = { x: 40, y: 30, zoom: 1 };
    try { localStorage.removeItem(draftKey(state.worldId)); } catch (e) { /* ignore */ }
    recomputeIssues();
    computeVisible();
    renderAll();
    fitView(false);
    updateSaveStatus();
    toast('已重置为世界基线');
  }

  /* ---------------------------------------------------------- AI 助手（本地语义） */

  const AI_SEARCH_EXAMPLES = [
    '2岁 家境+2 的事件',
    '作者 ydd 有选项的结局',
    '有跳转的根事件',
    '正文包含父亲的事件',
    '有问题的事件',
    'id 1000001',
  ];
  const AI_ADD_EXAMPLES = [
    '在选中事件下新增 3岁事件，正文：你在村口遇到一位旅人，力量+1',
    '新增一个 5岁结局：你成为了勇者，体质+2',
    '在 #1000001 下新增 2岁事件，正文：你捡到一枚戒指，选项：戴上-1000002 / 丢掉-1000003',
  ];

  function aiOptions() {
    return { attrDefs: attrDefs(), resourceDefs: resourceDefs() };
  }

  function updateAiAddContext() {
    const el = $('#d-ai-add-context');
    if (!el) return;
    el.textContent = state.selectedId ? ('当前父事件：#' + state.selectedId) : '当前未选中事件（可在描述里写“在 #事件id 下新增”）';
  }

  function renderAiExamples() {
    const searchBox = $('#d-ai-search-examples');
    if (searchBox) {
      searchBox.innerHTML = AI_SEARCH_EXAMPLES.map((ex) =>
        '<button class="d-ai-chip" type="button" data-ai-example="search" data-text="' + esc(ex) + '">' + esc(ex) + '</button>'
      ).join('');
    }
    const addBox = $('#d-ai-add-examples');
    if (addBox) {
      addBox.innerHTML = AI_ADD_EXAMPLES.map((ex) =>
        '<button class="d-ai-chip" type="button" data-ai-example="add" data-text="' + esc(ex) + '">' + esc(ex) + '</button>'
      ).join('');
    }
  }

  function switchAiTab(tab) {
    state.aiTab = tab === 'add' ? 'add' : 'search';
    $$('.d-ai-tab').forEach((btn) => btn.classList.toggle('active', btn.dataset.aiTab === state.aiTab));
    $('#d-ai-pane-search').classList.toggle('active', state.aiTab === 'search');
    $('#d-ai-pane-add').classList.toggle('active', state.aiTab === 'add');
    updateAiAddContext();
    const target = state.aiTab === 'search' ? $('#d-ai-search-input') : $('#d-ai-add-input');
    if (target) setTimeout(() => { try { target.focus(); } catch (e) { /* ignore */ } }, 30);
  }

  function openAi(tab) {
    renderAiExamples();
    updateAiAddContext();
    $('#d-ai-modal').hidden = false;
    switchAiTab(tab || 'search');
  }

  function closeAi() {
    $('#d-ai-modal').hidden = true;
    state.aiPlan = null;
    const res = $('#d-ai-add-result');
    if (res) res.innerHTML = '';
  }

  function runAiSearch() {
    const input = $('#d-ai-search-input');
    const box = $('#d-ai-search-result');
    const text = String((input && input.value) || '').trim();
    if (!text) { box.innerHTML = '<div class="d-ai-explain is-error">请输入想检索的描述</div>'; return; }
    const issueIds = new Set(state.issueMap.keys());
    const res = Core.aiSearchEvents(state.events, text, Object.assign(aiOptions(), { issueIds, limit: 50 }));
    if (!res.ok) {
      box.innerHTML = '<div class="d-ai-explain is-error">' + esc(res.error) + '</div>';
      return;
    }
    let html = '<div class="d-ai-explain">' + esc(res.explanation) + ' · 匹配 <b>' + res.total + '</b> 条' +
      (res.total > res.items.length ? '（显示前 ' + res.items.length + ' 条）' : '') + '</div>';
    if (!res.items.length) {
      html += '<div class="d-empty" style="margin-top:6px">没有匹配的事件<br><small>试试减少条件或换个说法</small></div>';
    } else {
      html += '<div class="d-ai-list">' + res.items.map((item) => {
        const ev = state.events.get(String(item.id));
        if (!ev) return '';
        return '<button class="d-ai-result-item" type="button" data-ai-select="' + esc(item.id) + '">' +
          '<span class="id">#' + esc(item.id) + '</span>' +
          '<span class="text">' + esc(Core.eventLabel(ev)) + '</span>' +
          '<span class="meta">' + esc(ev.years === '' ? '0' : ev.years) + '岁 · w' + esc(ev.weight === '' ? '0' : ev.weight) + '</span>' +
          '</button>';
      }).join('') + '</div>';
    }
    box.innerHTML = html;
  }

  function runAiAddPlan() {
    const input = $('#d-ai-add-input');
    const box = $('#d-ai-add-result');
    const text = String((input && input.value) || '').trim();
    if (!text) {
      box.innerHTML = '<div class="d-ai-explain is-error">请输入想添加的事件描述</div>';
      return;
    }
    const plan = Core.planAiEvent(text, Object.assign(aiOptions(), {
      parentId: state.selectedId, selectedId: state.selectedId, events: state.events,
    }));
    state.aiPlan = plan.ok ? plan : null;
    if (!plan.ok) {
      box.innerHTML = '<div class="d-ai-explain is-error">' + esc(plan.error || '无法生成草稿') + '</div>';
      return;
    }
    const nextId = Core.nextEventId(state.events);
    const ev = plan.event;
    const summary = plan.summary || [];
    let html = '<div class="d-ai-plan">' +
      '<div class="d-ai-plan-title">草稿预览 · 将新增为 #' + esc(nextId) + (plan.root ? '（新根事件）' : '（父事件 #' + esc(plan.parentId) + '）') + '</div>' +
      '<div class="d-ai-plan-summary">' + summary.map((s) => '<span class="d-tag">' + esc(s) + '</span>').join('') + '</div>' +
      '<div class="d-ai-plan-event">' + esc(ev.content || '（空正文）') + '</div>';
    if ((plan.warnings || []).length) {
      html += '<div class="d-ai-warn">' + plan.warnings.map((w) => '⚠ ' + esc(w)).join('<br>') + '</div>';
    }
    html += '<div class="d-ai-plan-actions">' +
      '<button class="d-btn primary small" id="d-ai-add-confirm" type="button">确认添加到事件库</button>' +
      '<button class="d-btn small" id="d-ai-add-cancel" type="button">取消草稿</button>' +
      '</div></div>';
    box.innerHTML = html;
  }

  function confirmAiAdd() {
    const plan = state.aiPlan;
    if (!plan || !plan.ok) { toast('请先生成草稿', true); return; }
    const id = Core.nextEventId(state.events);
    const raw = clone(plan.event);
    raw.id = id;
    raw.pid = plan.root ? id : String(plan.parentId || state.selectedId || '');
    const ev = Core.canonicalEvent(raw);
    state.events.set(id, ev);
    recordAdd(id, ev);
    state.search = '';
    $('#d-search').value = '';
    state.filter = 'all';
    state.selectedId = id;
    state.focusId = id;
    state.openAge = '';
    state.ageLimit = 8;
    state.childLimit = MAX_CHILDREN;
    recomputeIssues();
    computeVisible();
    renderAll();
    fitView(false);
    scrollActiveIntoList();
    scheduleSave();
    closeAi();
    toast('✦ AI 已添加事件 #' + id);
  }

  /* ---------------------------------------------------------------- preview */

  function openPreview() {
    if (!state.events.size) { toast('没有事件可试玩', true); return; }
    try {
      const payload = Core.buildPreviewPayload(state.basePayload, state.events);
      const world = new Isekai.World(payload);
      const session = new Isekai.Session(world, { talents: [] }, 12345);
      const dr = state.meta && state.meta.defaultRootId ? String(state.meta.defaultRootId) : '';
      let rootId = dr && world.get(dr) ? dr : '';
      if (!rootId) {
        for (const pair of state.events) {
          if (String(pair[1].pid) === String(pair[0])) { rootId = String(pair[0]); break; }
        }
      }
      if (!rootId) { toast('没有根事件可开始试玩', true); return; }
      const ok = session.start(Number(rootId));
      if (!ok) { toast('试玩启动失败：' + (session.reason || '未知原因'), true); return; }
      state.preview = { world, session };
      $('#d-preview-modal').hidden = false;
      renderPreview();
    } catch (e) {
      toast('试玩初始化失败：' + (e && e.message ? e.message : e), true);
    }
  }

  function closePreview() {
    state.preview = null;
    $('#d-preview-modal').hidden = true;
    $('#d-preview-body').innerHTML = '';
    $('#d-preview-actions').innerHTML = '';
  }

  function renderPreview() {
    const p = state.preview;
    if (!p) return;
    const s = p.session;
    const cur = s.current;
    const body = $('#d-preview-body');
    const actions = $('#d-preview-actions');
    const cells = [];
    if (s.attrDefs) {
      for (const d of s.attrDefs) cells.push('<span class="d-preview-cell">' + esc(d.label) + '<b>' + esc(s.attrs[d.key] === undefined ? 0 : s.attrs[d.key]) + '</b></span>');
    }
    if (s.resourceDefs) {
      for (const d of s.resourceDefs) cells.push('<span class="d-preview-cell">' + esc(d.label) + '<b>' + esc(s.resources[d.key] === undefined ? 0 : s.resources[d.key]) + '</b></span>');
    }
    let html = '<div class="d-preview-head">' +
      '<span>世界：' + esc(state.meta ? state.meta.name : state.worldId) + '</span>' +
      '<span>年龄：<b>' + esc(s.year) + '</b> 岁</span>' +
      '<span>第 ' + esc(s.eventsPlayed) + ' 条事件</span>' +
      '<span>种子 ' + esc(s.seed) + '</span></div>' +
      '<div class="d-preview-hud">' + cells.join('') + '</div>';
    if (cur) {
      html += '<div class="d-preview-event">' + esc(cur.content || '（空正文）') + '</div>';
      const delta = s.lastDeltaText || (s.history.length ? s.history[s.history.length - 1].delta : '');
      if (delta) html += '<div class="d-preview-delta">' + esc(delta) + '</div>';
      html += '<div class="d-hint">事件 #' + esc(cur.id) + ' · 类型 ' + esc(cur.type) + ' · 权重 ' + esc(cur.weight) + ' · 年份 ' + esc(cur.years) + '</div>';
    }
    if (s.finished) {
      html += '<div class="d-preview-end">这一世结束了：' + esc(s.reason || '终') + '（享年 ' + esc(s.year) + ' 岁）</div>';
    }
    body.innerHTML = html;

    let btns = [];
    if (s.finished) {
      btns.push('<button class="d-btn primary" data-preview="restart" type="button">重新开始</button>');
    } else if (cur && cur.hasChoice) {
      const yes = Core.parseChoice(cur.yes);
      const no = Core.parseChoice(cur.no);
      if (String(cur.yes || '').trim()) btns.push('<button class="d-btn primary" data-preview="yes" type="button">' + esc(yes.text || '是') + '</button>');
      if (String(cur.no || '').trim()) btns.push('<button class="d-btn" data-preview="no" type="button">' + esc(no.text || '否') + '</button>');
    } else {
      btns.push('<button class="d-btn primary" data-preview="proceed" type="button">继续 →</button>');
    }
    btns.push('<button class="d-btn" data-preview="restart" type="button">重新开始</button>');
    btns.push('<button class="d-btn ghost" data-preview="close" type="button">关闭</button>');
    actions.innerHTML = btns.join('');
  }

  function onPreviewAction(action) {
    const p = state.preview;
    if (!p) return;
    if (action === 'close') { closePreview(); return; }
    if (action === 'restart') { closePreview(); openPreview(); return; }
    const s = p.session;
    if (action === 'yes') s.choose(true);
    else if (action === 'no') s.choose(false);
    else if (action === 'proceed') s.proceed();
    renderPreview();
  }

  /* ---------------------------------------------------------------- save */

  function scheduleSave() {
    if (!state.ready) return;
    updateSaveStatus('保存中…', 'dirty');
    if (state.saveTimer) clearTimeout(state.saveTimer);
    state.saveTimer = setTimeout(() => {
      state.saveTimer = 0;
      saveDraftNow();
    }, 320);
  }

  function saveDraftNow() {
    if (!state.worldId) return;
    const positions = {};
    for (const pair of state.positions) positions[String(pair[0])] = { x: Math.round(pair[1].x), y: Math.round(pair[1].y) };
    const draft = {
      format: 'isekai-designer-draft', version: 1, world: state.worldId,
      overlay: currentOverlay(),
      positions,
      selectedId: state.selectedId, focusId: state.focusId, filter: state.filter,
      updatedAt: Date.now(),
    };
    try {
      localStorage.setItem(draftKey(state.worldId), JSON.stringify(draft));
      state.lastSavedText = nowTime();
      updateSaveStatus('草稿已自动保存 ' + state.lastSavedText, 'saved');
    } catch (e) {
      updateSaveStatus('草稿保存失败（存储空间不足？）', 'dirty');
    }
  }

  function updateSaveStatus(text, cls) {
    const el = $('#d-status-save');
    if (!el) return;
    if (text !== undefined) {
      el.textContent = text;
      el.classList.toggle('dirty', cls === 'dirty');
      el.classList.toggle('saved', cls === 'saved');
    }
  }

  function updateStatus() {
    const ic = issueCounts();
    $('#d-status-world').textContent = (state.meta ? state.meta.name : state.worldId) + ' · ' + state.events.size + ' 事件' +
      (state.selectedId ? ' · 选中 #' + state.selectedId : '') +
      (ic.total ? ' · ' + ic.errors + ' 错误 / ' + ic.warnings + ' 警告' : ' · 无问题');
  }

  function updateUndoButtons() {
    $('#d-undo').disabled = state.history.length === 0;
    $('#d-redo').disabled = state.redo.length === 0;
  }

  /* ---------------------------------------------------------------- toast */

  function toast(message, isError) {
    const el = $('#d-toast');
    if (!el) return;
    el.textContent = String(message || '');
    el.classList.toggle('is-error', !!isError);
    el.hidden = false;
    if (state.toastTimer) clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => { el.hidden = true; state.toastTimer = 0; }, 2400);
  }

  /* ---------------------------------------------------------------- events */

  let dragState = null;
  let panState = null;

  function onNodePointerDown(ev) {
    const node = ev.target && ev.target.closest ? ev.target.closest('.d-node') : null;
    if (!node) return;
    if (ev.button !== undefined && ev.button !== 0) return;
    const id = node.dataset.id;
    const pos = nodePos(id);
    dragState = {
      id, node,
      startX: ev.clientX, startY: ev.clientY,
      origX: pos.x, origY: pos.y,
      moved: false,
    };
    ev.preventDefault();
  }

  function onCanvasPointerDown(ev) {
    if (ev.button !== undefined && ev.button !== 0) return;
    if (ev.target && ev.target.closest && ev.target.closest('.d-node')) return;
    if (ev.target && ev.target.closest && ev.target.closest('.d-zoom')) return;
    panState = { startX: ev.clientX, startY: ev.clientY, origX: state.view.x, origY: state.view.y, moved: false };
    $('#d-canvas').classList.add('is-panning');
    ev.preventDefault();
  }

  function onPointerMove(ev) {
    if (dragState) {
      const dx = (ev.clientX - dragState.startX) / state.view.zoom;
      const dy = (ev.clientY - dragState.startY) / state.view.zoom;
      if (!dragState.moved && Math.abs(ev.clientX - dragState.startX) + Math.abs(ev.clientY - dragState.startY) > 4) {
        dragState.moved = true;
        dragState.node.classList.add('is-dragging');
      }
      if (dragState.moved) {
        const p = { x: dragState.origX + dx, y: dragState.origY + dy };
        state.positions.set(dragState.id, p);
        dragState.node.style.left = p.x.toFixed(1) + 'px';
        dragState.node.style.top = p.y.toFixed(1) + 'px';
        renderEdges();
        drawMinimap();
      }
    } else if (panState) {
      const dx = ev.clientX - panState.startX;
      const dy = ev.clientY - panState.startY;
      if (!panState.moved && Math.abs(dx) + Math.abs(dy) > 2) panState.moved = true;
      if (panState.moved) {
        state.view.x = panState.origX + dx;
        state.view.y = panState.origY + dy;
        applyViewTransform();
      }
    }
  }

  function onPointerUp(ev) {
    if (dragState) {
      const d = dragState;
      dragState = null;
      d.node.classList.remove('is-dragging');
      if (d.moved) {
        scheduleSave();
      } else {
        selectEvent(d.id, { center: false });
      }
      return;
    }
    if (panState) {
      panState = null;
      $('#d-canvas').classList.remove('is-panning');
    }
  }

  function bindGlobalUI() {
    $('#d-world-select').addEventListener('change', (ev) => {
      if (state.saveTimer) { clearTimeout(state.saveTimer); state.saveTimer = 0; saveDraftNow(); }
      loadWorld(ev.target.value);
    });
    $('#d-search').addEventListener('input', (ev) => {
      state.search = ev.target.value;
      state.listLimit = MAX_LIST;
      renderList();
    });
    $('#d-search').addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        const all = filteredEvents();
        if (all.length) {
          ev.preventDefault();
          const id = String(all[0][0]);
          selectEvent(id, { focus: true, center: true });
        }
      }
    });
    $('#d-filters').addEventListener('click', (ev) => {
      const chip = ev.target.closest ? ev.target.closest('[data-filter]') : null;
      if (!chip) return;
      state.filter = chip.dataset.filter;
      state.listLimit = MAX_LIST;
      renderFilters();
      renderList();
      scheduleSave();
    });
    $('#d-event-list').addEventListener('click', (ev) => {
      const ageToggle = ev.target.closest ? ev.target.closest('[data-age-toggle]') : null;
      if (ageToggle) {
        state.openAge = ageToggle.dataset.ageToggle;
        state.ageLimit = 8;
        renderList();
        return;
      }
      const more = ev.target.closest ? ev.target.closest('[data-more-events],[data-more-age]') : null;
      if (more) {
        state.ageLimit = Math.max(8, state.ageLimit) + 12;
        renderList();
        return;
      }
      const item = ev.target.closest ? ev.target.closest('.d-item') : null;
      if (!item) return;
      selectEvent(item.dataset.id, { focus: true, center: true });
    });
    $('#d-undo').addEventListener('click', undo);
    $('#d-redo').addEventListener('click', redo);
    $('#d-layout').addEventListener('click', () => {
      const auto = Core.autoLayout(state.events, state.visibleIds);
      for (const id of state.visibleIds) {
        const p = auto.get(id);
        if (p) state.positions.set(id, { x: p.x, y: p.y });
      }
      renderGraph();
      fitView(false);
      scheduleSave();
      toast('已自动布局当前视图');
    });
    $('#d-fit').addEventListener('click', () => fitView(false));
    $('#d-preview').addEventListener('click', openPreview);
    $('#d-lock').addEventListener('click', () => {
      try { sessionStorage.removeItem(ADMIN_KEY_SESSION); } catch (e) { /* ignore */ }
      location.reload();
    });
    $('#d-zoom-in').addEventListener('click', () => {
      const c = $('#d-canvas'); const r = c.getBoundingClientRect();
      zoomAt(r.left + r.width / 2, r.top + r.height / 2, 1.2);
    });
    $('#d-zoom-out').addEventListener('click', () => {
      const c = $('#d-canvas'); const r = c.getBoundingClientRect();
      zoomAt(r.left + r.width / 2, r.top + r.height / 2, 1 / 1.2);
    });
    $('#d-minimap-toggle').addEventListener('click', () => {
      const mm = $('#d-minimap');
      mm.hidden = !mm.hidden;
      drawMinimap();
    });
    $('#d-add-child').addEventListener('click', () => {
      if (!state.selectedId) { toast('请先选择一个事件', true); return; }
      addEvent(state.selectedId);
    });
    $('#d-add-root').addEventListener('click', () => addEvent(null));
    $('#d-scope-more').addEventListener('click', () => {
      state.childLimit = Math.max(MAX_CHILDREN, state.childLimit) + CHILD_STEP;
      computeVisible();
      renderGraph();
      fitView(false);
    });
    $('#d-ai-open').addEventListener('click', () => openAi('search'));
    $('#d-ai-close').addEventListener('click', closeAi);
    $('#d-ai-modal').addEventListener('click', (ev) => {
      if (ev.target === $('#d-ai-modal')) closeAi();
    });
    $$('.d-ai-tab').forEach((btn) => btn.addEventListener('click', () => switchAiTab(btn.dataset.aiTab)));
    $('#d-ai-search-run').addEventListener('click', runAiSearch);
    $('#d-ai-search-input').addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') { ev.preventDefault(); runAiSearch(); }
    });
    $('#d-ai-search-examples').addEventListener('click', (ev) => {
      const chip = ev.target.closest ? ev.target.closest('[data-ai-example]') : null;
      if (!chip) return;
      $('#d-ai-search-input').value = chip.dataset.text;
      runAiSearch();
    });
    $('#d-ai-add-plan').addEventListener('click', runAiAddPlan);
    $('#d-ai-add-input').addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); runAiAddPlan(); }
    });
    $('#d-ai-add-examples').addEventListener('click', (ev) => {
      const chip = ev.target.closest ? ev.target.closest('[data-ai-example]') : null;
      if (!chip) return;
      $('#d-ai-add-input').value = chip.dataset.text;
      runAiAddPlan();
    });
    $('#d-ai-search-result').addEventListener('click', (ev) => {
      const item = ev.target.closest ? ev.target.closest('[data-ai-select]') : null;
      if (!item) return;
      const id = item.dataset.aiSelect;
      closeAi();
      selectEvent(id, { focus: true, center: true });
    });
    $('#d-ai-add-result').addEventListener('click', (ev) => {
      const confirmBtn = ev.target.closest ? ev.target.closest('#d-ai-add-confirm') : null;
      if (confirmBtn) { confirmAiAdd(); return; }
      const cancelBtn = ev.target.closest ? ev.target.closest('#d-ai-add-cancel') : null;
      if (cancelBtn) {
        state.aiPlan = null;
        $('#d-ai-add-result').innerHTML = '';
      }
    });

    $('#d-tab-inspector').addEventListener('click', () => activateTab('inspector'));
    $('#d-tab-issues').addEventListener('click', () => activateTab('issues'));
    $('#d-tab-export').addEventListener('click', () => activateTab('export'));

    const inspectPanel = $('#d-panel-inspector');
    inspectPanel.addEventListener('input', onInspectorInput);
    inspectPanel.addEventListener('change', onInspectorInput);
    inspectPanel.addEventListener('click', (ev) => {
      const btn = ev.target.closest ? ev.target.closest('[data-action]') : null;
      if (!btn) return;
      const action = btn.dataset.action;
      if (action === 'add-child') addEvent(state.selectedId);
      else if (action === 'duplicate') duplicateEvent(state.selectedId);
      else if (action === 'delete') deleteEvent(state.selectedId);
      else if (action === 'focus-parent') focusParent();
      else if (action === 'focus-neighborhood') selectEvent(state.selectedId, { focus: true, center: true });
      else if (action === 'ai-add') openAi('add');
      else if (action === 'toggle-details') {
        const folds = $$('.d-fold', inspectPanel);
        const anyClosed = folds.some((d) => !d.open);
        folds.forEach((d) => { d.open = anyClosed; });
        btn.textContent = anyClosed ? '收起全部' : '展开全部';
      }
    });

    $('#d-panel-issues').addEventListener('click', (ev) => {
      const jump = ev.target.closest ? ev.target.closest('[data-jump]') : null;
      if (!jump) return;
      selectEvent(jump.dataset.jump, { focus: true, center: true });
    });

    $('#d-panel-export').addEventListener('click', (ev) => {
      const btn = ev.target.closest ? ev.target.closest('[data-action]') : null;
      if (!btn) return;
      const action = btn.dataset.action;
      if (action === 'download-overlay') downloadOverlay();
      else if (action === 'copy-overlay') copyOverlay();
      else if (action === 'import-file') { const f = $('#d-import-file'); if (f) f.click(); }
      else if (action === 'reset-draft') resetDraft();
    });
    $('#d-panel-export').addEventListener('change', (ev) => {
      const input = ev.target;
      if (!input || input.id !== 'd-import-file' || !input.files || !input.files[0]) return;
      const file = input.files[0];
      const reader = new FileReader();
      reader.onload = () => { importText(String(reader.result || '')); input.value = ''; };
      reader.onerror = () => { toast('读取文件失败', true); input.value = ''; };
      reader.readAsText(file);
    });

    $('#d-nodes').addEventListener('pointerdown', onNodePointerDown);
    $('#d-nodes').addEventListener('dblclick', (ev) => {
      const node = ev.target.closest ? ev.target.closest('.d-node') : null;
      if (!node) return;
      ev.preventDefault();
      selectEvent(node.dataset.id, { focus: true, center: true });
    });
    $('#d-canvas').addEventListener('pointerdown', onCanvasPointerDown);
    $('#d-canvas').addEventListener('wheel', (ev) => {
      ev.preventDefault();
      const factor = ev.deltaY < 0 ? 1.12 : 1 / 1.12;
      zoomAt(ev.clientX, ev.clientY, factor);
    }, { passive: false });
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    window.addEventListener('resize', () => { drawMinimap(); });

    $('#d-preview-close').addEventListener('click', closePreview);
    $('#d-preview-modal').addEventListener('click', (ev) => {
      if (ev.target === $('#d-preview-modal')) closePreview();
    });
    $('#d-preview-actions').addEventListener('click', (ev) => {
      const btn = ev.target.closest ? ev.target.closest('[data-preview]') : null;
      if (!btn) return;
      onPreviewAction(btn.dataset.preview);
    });

    window.addEventListener('keydown', (ev) => {
      const mod = ev.ctrlKey || ev.metaKey;
      if (state.preview && ev.key === 'Escape') { ev.preventDefault(); closePreview(); return; }
      if (!$('#d-ai-modal').hidden && ev.key === 'Escape') { ev.preventDefault(); closeAi(); return; }
      if (mod && ev.key.toLowerCase() === 'k') {
        ev.preventDefault();
        openAi(state.selectedId ? 'add' : 'search');
        return;
      }
      if (mod && ev.key.toLowerCase() === 'z') {
        ev.preventDefault();
        if (ev.shiftKey) redo(); else undo();
      } else if (mod && ev.key.toLowerCase() === 'y') {
        ev.preventDefault();
        redo();
      } else if (mod && ev.key.toLowerCase() === 'f') {
        ev.preventDefault();
        const s = $('#d-search');
        if (s) { s.focus(); s.select(); }
      } else if (mod && ev.key.toLowerCase() === 's') {
        ev.preventDefault();
        if (state.worldId) downloadOverlay();
      }
    });
  }

  /* 测试/调试钩子（只读 + 少量驱动，不参与业务） */
  window.__isekaiDesigner = {
    state,
    getWorldId: () => state.worldId,
    getSelectedId: () => state.selectedId,
    exportOverlay: () => currentOverlay(),
    getEvents: () => cloneEvents(state.events),
    selectEvent: (id, opts) => selectEvent(id, opts || { focus: true, center: true }),
    addEvent: (parentId) => addEvent(parentId),
    saveDraftNow,
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootGate);
  else bootGate();
})();
