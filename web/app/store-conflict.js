/**
 * Revision-conflict UI. StoreCompat calls onConflict; writes stay blocked until
 * the user reloads the latest snapshot. No automatic merge or overwrite.
 */
(() => {
  function codeOf(error) {
    if (!error) return 'REVISION_CONFLICT';
    return error.code || error.message || 'REVISION_CONFLICT';
  }

  function show(error) {
    if (typeof document === 'undefined') return;
    const modal = document.getElementById('store-conflict');
    const body = document.getElementById('store-conflict-body');
    const note = document.getElementById('store-conflict-note');
    if (body) {
      const text = [
        '存档版本冲突，写入已暂停。',
        '错误：' + codeOf(error),
        '本地缓存和服务器/revision 已经不一致，系统不会自动覆盖任何一方。',
      ].join('\n');
      if (window.AppScrollbars && window.AppScrollbars.setText) window.AppScrollbars.setText(body, text);
      else body.textContent = text;
    }
    if (note) note.textContent = '建议先下载本地未保存快照，再重新载入最新存档。';
    if (modal) modal.hidden = false;
    const badge = document.getElementById('storage-badge');
    if (badge) badge.textContent = '存档冲突：写入已暂停';
  }

  function hide() {
    if (typeof document === 'undefined') return;
    const modal = document.getElementById('store-conflict');
    if (modal) modal.hidden = true;
  }

  function downloadSnapshot() {
    if (typeof document === 'undefined' || typeof Blob === 'undefined') return;
    const store = window.Store;
    const snapshot = store && store.snapshot ? store.snapshot : null;
    const data = {
      format: 'isekai-conflict-local-snapshot',
      version: 1,
      createdAt: new Date().toISOString(),
      snapshot: snapshot,
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'isekai-conflict-local-' + Date.now() + '.json';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      try { document.body.removeChild(a); } catch (error) { /* ignore */ }
      try { URL.revokeObjectURL(url); } catch (error) { /* ignore */ }
    }, 1000);
  }

  async function reloadLatest() {
    const store = window.Store;
    if (!store || !store.adapter || typeof store.adapter.resetAfterConflict !== 'function') {
      location.reload();
      return;
    }
    const status = document.getElementById('store-conflict-note');
    if (status) status.textContent = '正在载入最新存档…';
    try {
      await store.adapter.resetAfterConflict();
      location.reload();
    } catch (error) {
      if (status) status.textContent = '载入失败：' + codeOf(error);
    }
  }

  window.StoreConflict = { show, hide };

  if (typeof document === 'undefined') return;
  const modal = document.getElementById('store-conflict');
  if (!modal) return;
  const reloadBtn = document.getElementById('store-conflict-reload');
  const downloadBtn = document.getElementById('store-conflict-download');
  const closeBtn = document.getElementById('store-conflict-close');
  if (reloadBtn) reloadBtn.addEventListener('click', reloadLatest);
  if (downloadBtn) downloadBtn.addEventListener('click', downloadSnapshot);
  if (closeBtn) closeBtn.addEventListener('click', hide);

  if (window.Store && window.Store.adapter) {
    window.Store.adapter.onConflict = (error) => show(error);
  }
})();
