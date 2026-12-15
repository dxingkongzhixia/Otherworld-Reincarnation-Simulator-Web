/**
 * SQLite save bundle import/export UI.
 * Classic script; always safe to load on file:// (the panel explains that the
 * legacy localStorage path has no SQLite bundle).
 */
(() => {
  const MAX_BYTES = 16 * 1024 * 1024;

  function err(code, message) {
    const error = new Error(message || code);
    error.code = code;
    return error;
  }

  function currentStore() {
    return typeof window !== 'undefined' ? window.Store : null;
  }

  function currentStatus() {
    const store = currentStore();
    return store && store.getStatus ? store.getStatus() : {};
  }

  function primaryPort() {
    const store = currentStore();
    let port = store && store.adapter ? store.adapter.port : null;
    while (port && port.primary) port = port.primary;
    return port;
  }

  function supportsBundle() {
    const port = primaryPort();
    if (!port || typeof port.exportBundle !== 'function' || typeof port.importBundle !== 'function') return false;
    return !/Legacy/i.test(port.constructor && port.constructor.name ? port.constructor.name : '');
  }

  function modeLabel() {
    const status = currentStatus();
    if (!supportsBundle()) return 'localStorage / 旧版存档';
    if (status.mode === 'hosted' || status.backend === 'remote-sqlite') return '云端 SQLite';
    if (status.backend === 'browser-sqlite') return '浏览器 v4（IndexedDB）';
    if (status.backend === 'local-sqlite') return '本地 SQLite 服务';
    return status.backend || 'SQLite';
  }

  function timestamp(date) {
    const d = date || new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' +
      pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds());
  }

  function fileName(prefix) {
    return (prefix || 'isekai-save') + '-' + timestamp() + '.sqlite';
  }

  function asBytes(value) {
    if (!value) return new Uint8Array(0);
    if (value instanceof Uint8Array) return value;
    if (value instanceof ArrayBuffer) return new Uint8Array(value);
    if (value.buffer instanceof ArrayBuffer) return new Uint8Array(value.buffer, value.byteOffset || 0, value.byteLength);
    return value;
  }

  async function exportCurrent() {
    const store = currentStore();
    if (!store || typeof store.exportBundle !== 'function') {
      throw err('SCHEMA_UNSUPPORTED', '当前存储不支持 SQLite bundle 导出');
    }
    return asBytes(await store.exportBundle());
  }

  async function previewImport(bytes) {
    const bundle = asBytes(bytes);
    if (!bundle.length) throw err('VALIDATION_FAILED', '导入文件为空');
    if (bundle.length > MAX_BYTES) throw err('VALIDATION_FAILED', '导入文件超过 16 MiB');
    const store = currentStore();
    if (!store) throw err('NOT_OPEN', '存档尚未打开');
    if (typeof store.previewImport !== 'function') {
      return { kind: 'local', bytes: bundle.length, preview: { bytes: bundle.length } };
    }
    const preview = await store.previewImport(bundle);
    const remote = Boolean(preview && preview.importToken);
    return {
      kind: remote ? 'remote' : 'local',
      bytes: bundle.length,
      preview: preview || {},
    };
  }

  function commitImport(bytes, options) {
    const bundle = asBytes(bytes);
    const store = currentStore();
    if (!store || typeof store.importBundle !== 'function') {
      return Promise.reject(err('SCHEMA_UNSUPPORTED', '当前存储不支持 SQLite bundle 导入'));
    }
    return store.importBundle(bundle, options || {});
  }

  function download(bytes, name) {
    if (typeof document === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) return false;
    const data = asBytes(bytes);
    const blob = new Blob([data], { type: 'application/vnd.isekai.save+sqlite' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      try { document.body.removeChild(a); } catch (error) { /* ignore */ }
      try { URL.revokeObjectURL(url); } catch (error) { /* ignore */ }
    }, 1000);
    return true;
  }

  function readFile(file) {
    return new Promise((resolve, reject) => {
      if (!file) { reject(err('VALIDATION_FAILED', '没有选择文件')); return; }
      if (file.size > MAX_BYTES) { reject(err('VALIDATION_FAILED', '文件超过 16 MiB')); return; }
      const reader = new FileReader();
      reader.onerror = () => reject(err('VALIDATION_FAILED', '读取文件失败'));
      reader.onload = () => resolve(new Uint8Array(reader.result));
      reader.readAsArrayBuffer(file);
    });
  }

  function summaryLines(result) {
    const lines = [];
    lines.push('文件大小：' + result.bytes + ' 字节');
    const preview = result.preview || {};
    if (preview.summary && typeof preview.summary === 'object') {
      const keys = Object.keys(preview.summary);
      for (const key of keys) lines.push(key + '：' + preview.summary[key]);
    }
    if (preview.sourceRevision !== undefined) lines.push('来源 revision：' + preview.sourceRevision);
    if (preview.expiresAt) lines.push('预览有效期至：' + preview.expiresAt);
    return lines;
  }

  const api = {
    MAX_BYTES,
    supportsBundle,
    modeLabel,
    timestamp,
    fileName,
    asBytes,
    exportCurrent,
    previewImport,
    commitImport,
    download,
    readFile,
    summaryLines,
  };
  window.SaveTransfer = api;

  if (typeof document === 'undefined') return;
  const btn = document.getElementById('btn-save-transfer');
  if (!btn) return;

  const modal = document.getElementById('save-transfer');
  const titleEl = document.getElementById('save-transfer-title');
  const bodyEl = document.getElementById('save-transfer-body');
  const noteEl = document.getElementById('save-transfer-note');
  const statusEl = document.getElementById('save-transfer-status');
  const exportBtn = document.getElementById('save-export');
  const pickBtn = document.getElementById('save-import-pick');
  const confirmBtn = document.getElementById('save-import-confirm');
  const closeBtn = document.getElementById('save-transfer-close');
  const fileInput = document.getElementById('save-import-file');

  let pending = null;

  function setStatus(text) {
    if (statusEl) statusEl.textContent = text || '';
  }

  function setBusy(busy) {
    if (exportBtn) exportBtn.disabled = busy;
    if (pickBtn) pickBtn.disabled = busy;
    if (confirmBtn) confirmBtn.disabled = busy;
    if (closeBtn) closeBtn.disabled = false;
  }

  function showLines(lines, note) {
    if (bodyEl) {
      if (window.AppScrollbars && window.AppScrollbars.setText) window.AppScrollbars.setText(bodyEl, lines.join('\n'));
      else bodyEl.textContent = lines.join('\n');
    }
    if (noteEl) noteEl.textContent = note || '';
  }

  function openPanel() {
    pending = null;
    if (fileInput) fileInput.value = '';
    if (confirmBtn) confirmBtn.hidden = true;
    setStatus('');
    const supported = supportsBundle();
    if (titleEl) titleEl.textContent = '存档导入 / 导出';
    if (exportBtn) exportBtn.disabled = !supported;
    if (pickBtn) pickBtn.disabled = !supported;
    showLines([
      '当前存储：' + modeLabel(),
      supported
        ? '导出会生成一个 SQLite 存档包，包含 profile、进行中的一世、人生历史和经验雨。'
        : '当前是 localStorage 或旧版桥接模式，没有 SQLite 存档包。',
      supported
        ? '导入会替换当前数据；确认前会先下载一份当前存档备份。'
        : '要使用导入/导出，请切到 v4、local 或 remote SQLite 存档。',
    ], supported ? '不会上传文件到第三方；remote 模式由你自己的服务器接收。' : '双击 index.html 时请使用 v4 存档模式。');
    if (modal) modal.hidden = false;
  }

  function closePanel() {
    pending = null;
    if (fileInput) fileInput.value = '';
    if (confirmBtn) confirmBtn.hidden = true;
    if (modal) modal.hidden = true;
  }

  if (btn) btn.addEventListener('click', openPanel);
  if (closeBtn) closeBtn.addEventListener('click', closePanel);

  if (exportBtn) {
    exportBtn.addEventListener('click', async () => {
      if (!supportsBundle()) return;
      setBusy(true);
      setStatus('正在导出当前存档…');
      try {
        const bytes = await exportCurrent();
        const name = fileName('isekai-save');
        download(bytes, name);
        setStatus('已导出 ' + name + '（' + bytes.length + ' 字节）');
      } catch (error) {
        setStatus('导出失败：' + (error.code || error.message || error));
      } finally {
        setBusy(false);
      }
    });
  }

  if (pickBtn && fileInput) {
    pickBtn.addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', async () => {
      const file = fileInput.files && fileInput.files[0];
      if (!file) return;
      setBusy(true);
      setStatus('正在检查导入文件…');
      try {
        const bytes = await readFile(file);
        const preview = await previewImport(bytes);
        pending = { file, bytes, preview };
        const current = currentStatus();
        const currentRevision = current.expectedRevision !== undefined ? current.expectedRevision : current.revision;
        const sourceRevision = preview.preview && preview.preview.sourceRevision;
        const lines = ['文件：' + file.name].concat(summaryLines(preview));
        if (currentRevision !== undefined) lines.push('当前 revision：' + currentRevision);
        if (sourceRevision !== undefined && currentRevision !== undefined && String(sourceRevision) !== String(currentRevision)) {
          lines.push('注意：来源 revision 与当前不同，导入会替换当前存档。');
        }
        if (preview.kind === 'remote') {
          lines.push('云端导入会替换当前账号的存档。');
        } else {
          lines.push('导入会替换当前 SQLite 存档。');
        }
        showLines(lines, '确认后会先下载当前存档备份，再执行替换。');
        if (confirmBtn) confirmBtn.hidden = false;
        setStatus('文件检查通过，可以确认导入。');
      } catch (error) {
        pending = null;
        if (confirmBtn) confirmBtn.hidden = true;
        setStatus('检查失败：' + (error.code || error.message || error));
      } finally {
        setBusy(false);
      }
    });
  }

  if (confirmBtn) {
    confirmBtn.addEventListener('click', async () => {
      if (!pending) return;
      setBusy(true);
      setStatus('正在备份当前存档…');
      try {
        try {
          const backup = await exportCurrent();
          if (backup.length) download(backup, fileName('isekai-before-import'));
        } catch (backupError) {
          // Remote import may be the only way to recover; keep going but warn.
          setStatus('当前存档备份失败，仍继续导入：' + (backupError.code || backupError.message || backupError));
        }
        const status = currentStatus();
        const expected = status.expectedRevision !== undefined ? status.expectedRevision : status.revision;
        setStatus('正在导入…');
        await commitImport(pending.bytes, { expectedRevision: expected });
        pending = null;
        setStatus('导入完成，正在重新载入…');
        setTimeout(() => location.reload(), 400);
      } catch (error) {
        setStatus('导入失败：' + (error.code || error.message || error));
        setBusy(false);
        if (error && error.code === 'REVISION_CONFLICT' && window.StoreConflict) {
          window.StoreConflict.show(error);
        }
      }
    });
  }
})();
