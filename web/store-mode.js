/**
 * Store-mode control with migration preview/report.
 *
 * Since ADR-0057 v4 is the default store for `file://`. Since ADR-0061 (M6) v4
 * writes are no longer mirrored back to legacy localStorage: the first run
 * imports whatever the v1 localStorage holds and the legacy snapshot is then
 * frozen. `回到 v1 存档` therefore returns to the pre-migration v1 copy (or an
 * empty v1 store), not to the progress made while in v4; the v4 data itself is
 * kept, so `启用 v4 存档` brings it back. The outgoing v1 state is snapshotted
 * synchronously at script start, before any async read can race it.
 *
 * Advisory only: `?store=local` / `?store=remote` hide this control (just use
 * `?store=v1` to reach the legacy path on a served page).
 */
(() => {
  const KEY = 'isekai.store.mode';
  const MIGRATE_KEY = 'isekai.store.migrating.v1';
  const BACKUP_KEY = 'isekai.store.backup.v1';
  const REPORT_KEY = 'isekai.store.migration.report.v1';
  const AUTO_KEY = 'isekai.store.autoimport.v1';
  const META_KEY = 'isekai.meta.v1';
  const RUN_KEY = 'isekai.run.v1';
  const btn = document.getElementById('btn-store-mode');
  if (!btn) return;

  const modal = document.getElementById('store-migrate');
  const titleEl = document.getElementById('store-migrate-title');
  const bodyEl = document.getElementById('store-migrate-body');
  const noteEl = document.getElementById('store-migrate-note');
  const confirmBtn = document.getElementById('store-migrate-confirm');
  const cancelBtn = document.getElementById('store-migrate-cancel');
  const closeBtn = document.getElementById('store-migrate-close');
  const rollbackBtn = document.getElementById('store-migrate-rollback');
  const downloadBtn = document.getElementById('store-migrate-download');
  const reportBtn = document.getElementById('store-migrate-report');

  function setBody(text) {
    if (!bodyEl) return;
    if (window.AppScrollbars && window.AppScrollbars.setText) window.AppScrollbars.setText(bodyEl, text);
    else bodyEl.textContent = text;
  }

  const params = new URLSearchParams(location.search);
  const mode = window.IsekaiStoreMode
    ? window.IsekaiStoreMode.resolve(location.search)
    : (params.get('store') || 'v1');
  if (mode === 'dualwrite' || mode === 'local' || mode === 'remote') {
    btn.hidden = true;
    return;
  }

  function writeMode(mode) {
    try { localStorage.setItem(KEY, mode); } catch (e) { /* ignore */ }
  }
  function readJson(key) {
    try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) { return null; }
  }
  function writeJson(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* ignore */ }
  }
  function removeMarker() {
    try { localStorage.removeItem(MIGRATE_KEY); } catch (e) { /* ignore */ }
  }

  function timestamp() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' +
      pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds());
  }

  function buildBackup() {
    const meta = readJson(META_KEY);
    const run = readJson(RUN_KEY);
    const rain = window.Meta && window.Meta.awardRainState ? window.Meta.awardRainState() : null;
    return {
      format: 'isekai-v1-backup',
      version: 1,
      createdAt: new Date().toISOString(),
      meta: meta,
      run: run,
      awardRain: rain,
    };
  }

  function downloadJson(name, data) {
    try {
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        try { document.body.removeChild(a); } catch (e) { /* ignore */ }
        URL.revokeObjectURL(url);
      }, 1000);
    } catch (e) { /* ignore */ }
  }

  const isV4 = mode === 'v4';
  btn.hidden = false;
  btn.textContent = isV4 ? '回到 v1 存档' : '启用 v4 存档';
  let currentBackup = null;
  let currentReport = null;

  // Capture the outgoing v1 state before any v4 write mirrors over it.
  const migrating = Boolean(readJson(MIGRATE_KEY));
  let autoImport = null;
  if (isV4 && !readJson(AUTO_KEY)) {
    if (readJson(META_KEY) || readJson(RUN_KEY)) {
      autoImport = buildBackup();
      writeJson(BACKUP_KEY, { at: new Date().toISOString(), backup: autoImport });
    }
    writeJson(AUTO_KEY, { at: new Date().toISOString() });
  }

  function navigate(store) {
    const url = new URL(location.href);
    if (store) url.searchParams.set('store', store);
    else url.searchParams.delete('store');
    location.href = url.toString();
  }

  function setButtons(kind) {
    if (!confirmBtn) return;
    confirmBtn.hidden = kind !== 'preview';
    cancelBtn.hidden = kind !== 'preview';
    downloadBtn.hidden = kind !== 'preview';
    closeBtn.hidden = kind === 'preview';
    rollbackBtn.hidden = kind !== 'report';
    reportBtn.hidden = kind !== 'report';
  }

  function showPreview() {
    currentBackup = buildBackup();
    const meta = currentBackup.meta || {};
    const run = currentBackup.run;
    const roles = Array.isArray(meta.roles) ? meta.roles : [];
    const roleText = roles.map((r) => `${r.rank || ''} Lv${r.level || 0}`).join(' / ') || '无';
    const rain = currentBackup.awardRain;
    const runText = run
      ? `${run.world === 'xiuxian' ? '修仙世界' : '魔幻世界'} · ${(run.save && run.save.year) || 0} 岁 · 第 ${(run.extras && run.extras.eventsPlayed) || 0} 条事件`
      : '无';
    const lines = [
      '当前 v1 存档',
      `等级：${meta.level || 0}`,
      `灵元：${meta.unExperience || 0}`,
      `属性点：${meta.attribute || 0}`,
      `礼包码：${(meta.usedCodes || []).join('、') || '无'}`,
      `羁绊：${roleText}`,
      `进行中的一世：${runText}`,
      rain ? `经验雨：剩余 ${rain.remaining} 颗 · 已收集 +${rain.collected}` : '经验雨：无进行中的一轮',
    ];
    if (titleEl) titleEl.textContent = '迁移到 v4';
    setBody(lines.join('\n'));
    if (noteEl) noteEl.textContent = '会把当前 v1 存档导入 IndexedDB；此后 v4 写入不再回写 localStorage，v1 副本停留在导入前。';
    setButtons('preview');
    if (modal) modal.hidden = false;
  }

  function showReport(snapshot, imported, lives) {
    const p = snapshot.profile || {};
    const rain = snapshot.awardRain;
    const storedBackup = readJson(BACKUP_KEY);
    currentReport = {
      format: 'isekai-migration-report',
      version: 1,
      createdAt: new Date().toISOString(),
      ok: true,
      imported: Boolean(imported),
      revision: snapshot.revision,
      v1: storedBackup ? storedBackup.backup : null,
      v4: {
        profile: p,
        activeRun: snapshot.activeRun,
        awardRain: rain || null,
        lives: lives || [],
      },
    };
    writeJson(REPORT_KEY, currentReport);
    const lines = [
      `v4 revision：${snapshot.revision}`,
      `导入：${imported ? '首次从 v1 导入' : '使用已有 v4 数据'}`,
      `等级：${p.level || 0}`,
      `灵元：${p.unExperience || 0}`,
      `礼包码：${(p.usedCodes || []).join('、') || '无'}`,
      `人生流水：${lives.length} 条`,
      rain ? `经验雨：${rain.status || 'pending'} · ${rain.collectedExp}/${rain.totalExp}` : '经验雨：无',
    ];
    if (titleEl) titleEl.textContent = 'v4 迁移完成';
    setBody(lines.join('\n'));
    if (noteEl) noteEl.textContent = 'v1 localStorage 迁移前副本已保留；之后 v4 的写入不再镜像回 v1，回到 v1 看到的是迁移前的存档。';
    setButtons('report');
    if (modal) modal.hidden = false;
  }

  function showFailure(message) {
    currentReport = {
      format: 'isekai-migration-report',
      version: 1,
      createdAt: new Date().toISOString(),
      ok: false,
      error: message || '无法打开 v4 存档',
      v1: (readJson(BACKUP_KEY) || {}).backup || null,
      v4: null,
    };
    writeJson(REPORT_KEY, currentReport);
    if (titleEl) titleEl.textContent = 'v4 迁移失败';
    if (bodyEl) bodyEl.textContent = message || '无法打开 v4 存档';
    if (noteEl) noteEl.textContent = '已回退到 v1 localStorage，原有存档仍在。';
    setButtons('report');
    if (rollbackBtn) rollbackBtn.hidden = true;
    if (modal) modal.hidden = false;
  }

  btn.addEventListener('click', () => {
    if (isV4) {
      const ok = window.confirm('回到 v1 存档？\n\nv4 存档会保留，但 v4 期间的新进度不会再写回 v1。\n回到 v1 后会看到迁移前的旧存档（或空档）；想回来请再点「启用 v4 存档」。');
      if (!ok) return;
      writeMode('v1');
      removeMarker();
      navigate(null);
      return;
    }
    showPreview();
  });

  if (confirmBtn) {
    confirmBtn.addEventListener('click', () => {
      if (!currentBackup) currentBackup = buildBackup();
      writeJson(BACKUP_KEY, { at: new Date().toISOString(), backup: currentBackup });
      downloadJson('isekai-v1-backup-' + timestamp() + '.json', currentBackup);
      writeJson(MIGRATE_KEY, { at: new Date().toISOString() });
      writeMode('v4');
      confirmBtn.disabled = true;
      setTimeout(() => navigate('v4'), 500);
    });
  }
  if (downloadBtn) {
    downloadBtn.addEventListener('click', () => {
      if (!currentBackup) currentBackup = buildBackup();
      downloadJson('isekai-v1-backup-' + timestamp() + '.json', currentBackup);
    });
  }
  if (reportBtn) {
    reportBtn.addEventListener('click', () => {
      const data = currentReport || readJson(REPORT_KEY);
      if (data) downloadJson('isekai-migration-report-' + timestamp() + '.json', data);
    });
  }
  if (cancelBtn) cancelBtn.addEventListener('click', () => { if (modal) modal.hidden = true; });
  if (closeBtn) closeBtn.addEventListener('click', () => { removeMarker(); if (modal) modal.hidden = true; });
  if (rollbackBtn) {
    rollbackBtn.addEventListener('click', () => {
      const ok = window.confirm('回到 v1 存档？\n\nv4 存档会保留，但 v4 期间的新进度不会再写回 v1。\n回到 v1 后会看到迁移前的旧存档（或空档）；想回来请再点「启用 v4 存档」。');
      if (!ok) return;
      writeMode('v1');
      removeMarker();
      navigate(null);
    });
  }

  // Wait for async boot; then either show the migration report or fall back.
  let attempts = 0;
  const timer = setInterval(async () => {
    attempts += 1;
    if (isV4 && !window.BrowserSqliteStore && attempts > 5) {
      writeMode('v1');
      btn.textContent = 'v4 不可用，已回退 v1';
      if (migrating) showFailure('当前浏览器未能加载 v4 存储组件');
      clearInterval(timer);
      return;
    }
    if (window.__dualWrite && window.__dualWrite.fellBack) {
      writeMode('v1');
      btn.textContent = 'v4 不可用，已回退 v1';
      if (migrating) showFailure('v4 存储打开失败，已回退');
      clearInterval(timer);
      return;
    }
    if (window.Store && window.Store.getStatus && window.Store.getStatus().status === 'open') {
      clearInterval(timer);
      const imported = Boolean(window.__dualWrite && window.__dualWrite.imported);
      if (isV4 && window.__v4Store && (migrating || autoImport)) {
        try {
          const snapshot = await window.__v4Store.loadSnapshot();
          const lives = await window.__v4Store.listLives();
          showReport(snapshot, imported || Boolean(migrating), lives || []);
        } catch (e) {
          showFailure(e && e.message ? e.message : String(e));
        }
        removeMarker();
      } else if (isV4 && migrating) {
        showFailure('v4 存储未初始化');
        removeMarker();
      }
      return;
    }
    if (attempts > 100) clearInterval(timer);
  }, 200);
})();
