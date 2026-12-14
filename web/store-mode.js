/**
 * P5 default-store chooser with migration preview/report.
 * Default remains v1 until the user confirms; once confirmed, v4 is remembered.
 */
(() => {
  const KEY = 'isekai.store.mode';
  const MIGRATE_KEY = 'isekai.store.migrating.v1';
  const BACKUP_KEY = 'isekai.store.backup.v1';
  const REPORT_KEY = 'isekai.store.migration.report.v1';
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

  const params = new URLSearchParams(location.search);
  const explicit = params.get('store');
  const dualwrite = params.get('dualwrite') === '1';
  if (dualwrite || explicit === 'local' || explicit === 'remote') {
    btn.hidden = true;
    return;
  }

  function readMode() {
    try { return localStorage.getItem(KEY) || 'v1'; } catch (e) { return 'v1'; }
  }
  function writeMode(mode) {
    try { localStorage.setItem(KEY, mode); } catch (e) { /* ignore */ }
  }
  function readJson(key) {
    try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) { return null; }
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
    const meta = readJson('isekai.meta.v1');
    const run = readJson('isekai.run.v1');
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

  const isV4 = explicit === 'v4' || (!explicit && readMode() === 'v4');
  btn.hidden = false;
  btn.textContent = isV4 ? '回到 v1 存档' : '启用 v4 存档';
  let currentBackup = null;
  let currentReport = null;

  function navigate(store) {
    const url = new URL(location.href);
    if (store) url.searchParams.set('store', store);
    else url.searchParams.delete('store');
    location.href = url.toString();
  }

  function setButtons(mode) {
    if (!confirmBtn) return;
    confirmBtn.hidden = mode !== 'preview';
    cancelBtn.hidden = mode !== 'preview';
    downloadBtn.hidden = mode !== 'preview';
    closeBtn.hidden = mode === 'preview';
    rollbackBtn.hidden = mode !== 'report';
    reportBtn.hidden = mode !== 'report';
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
    if (bodyEl) bodyEl.textContent = lines.join('\n');
    if (noteEl) noteEl.textContent = '会把当前 v1 存档导入 IndexedDB，并继续保留 localStorage 镜像。';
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
    try { localStorage.setItem(REPORT_KEY, JSON.stringify(currentReport)); } catch (e) { /* ignore */ }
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
    if (bodyEl) bodyEl.textContent = lines.join('\n');
    if (noteEl) noteEl.textContent = 'v1 localStorage 镜像仍保留，可随时回到 v1。';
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
    try { localStorage.setItem(REPORT_KEY, JSON.stringify(currentReport)); } catch (e) { /* ignore */ }
    if (titleEl) titleEl.textContent = 'v4 迁移失败';
    if (bodyEl) bodyEl.textContent = message || '无法打开 v4 存档';
    if (noteEl) noteEl.textContent = '已回退到 v1 localStorage，原有存档仍在。';
    setButtons('report');
    if (rollbackBtn) rollbackBtn.hidden = true;
    if (modal) modal.hidden = false;
  }

  btn.addEventListener('click', () => {
    if (isV4) {
      const ok = window.confirm('回到 v1 存档？\n\nv1 localStorage 副本仍在，但 v4 之后新增的经验雨状态不会写回旧格式。');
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
      try {
        localStorage.setItem(BACKUP_KEY, JSON.stringify({ at: new Date().toISOString(), backup: currentBackup }));
      } catch (e) { /* ignore */ }
      downloadJson('isekai-v1-backup-' + timestamp() + '.json', currentBackup);
      try {
        localStorage.setItem(MIGRATE_KEY, JSON.stringify({ at: new Date().toISOString() }));
      } catch (e) { /* ignore */ }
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
      const ok = window.confirm('回到 v1 存档？\n\nv4 之后新增的经验雨状态不会写回旧格式。');
      if (!ok) return;
      writeMode('v1');
      removeMarker();
      navigate(null);
    });
  }

  // Wait for async boot; then either show the migration report or fall back.
  const pending = readJson(MIGRATE_KEY);
  let attempts = 0;
  const timer = setInterval(async () => {
    attempts += 1;
    if (isV4 && !window.BrowserSqliteStore && attempts > 5) {
      writeMode('v1');
      btn.textContent = 'v4 不可用，已回退 v1';
      if (pending) showFailure('当前浏览器未能加载 v4 存储组件');
      clearInterval(timer);
      return;
    }
    if (window.__dualWrite && window.__dualWrite.fellBack) {
      writeMode('v1');
      btn.textContent = 'v4 不可用，已回退 v1';
      if (pending) showFailure('v4 存储打开失败，已回退');
      clearInterval(timer);
      return;
    }
    if (window.Store && window.Store.getStatus && window.Store.getStatus().status === 'open') {
      clearInterval(timer);
      if (isV4 && pending && window.__v4Store) {
        try {
          const snapshot = await window.__v4Store.loadSnapshot();
          const lives = await window.__v4Store.listLives();
          showReport(snapshot, Boolean(window.__dualWrite && window.__dualWrite.imported), lives || []);
        } catch (e) {
          showFailure(e && e.message ? e.message : String(e));
        }
        removeMarker();
      } else if (isV4 && pending) {
        showFailure('v4 存储未初始化');
        removeMarker();
      }
      return;
    }
    if (attempts > 100) clearInterval(timer);
  }, 200);
})();
