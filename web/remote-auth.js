/**
 * Hosted store auth overlay for `?store=remote`.
 * ADR-0058: the session credential is an HttpOnly cookie the page cannot read,
 * so nothing here stores a token. What stays in localStorage is non-secret UI
 * state (which API host, which display name) used to prefill the form. After
 * login/bind the page reloads and runtime-boot promotes RemoteSqliteStore.
 */
(() => {
  const params = new URLSearchParams(location.search);
  if (params.get('store') !== 'remote') return;
  const panel = document.getElementById('remote-auth');
  const form = document.getElementById('remote-auth-form');
  const statusEl = document.getElementById('remote-auth-status');
  const displayEl = document.getElementById('remote-display');
  const passwordEl = document.getElementById('remote-password');
  const loginBtn = document.getElementById('remote-login');
  const bindBtn = document.getElementById('remote-bind');
  const localBtn = document.getElementById('remote-local');
  const logoutBtn = document.getElementById('remote-logout');
  if (!panel || !form || !statusEl || !displayEl || !passwordEl) return;

  const UI_KEY = 'isekai.remote.ui.v1';
  const GUEST_KEY = 'isekai.remote.guest.v1';
  const DEFAULT_BASE = (location.protocol === 'http:' || location.protocol === 'https:')
    ? location.origin + '/api/v1'
    : 'http://127.0.0.1:8896/api/v1';

  function readJson(key) {
    try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) { return null; }
  }

  function writeJson(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* ignore */ }
  }

  function baseUrl() {
    return params.get('remoteBase') ||
      (window.__remoteAuthConfig && window.__remoteAuthConfig.baseUrl) ||
      (readJson(UI_KEY) && readJson(UI_KEY).baseUrl) ||
      DEFAULT_BASE;
  }

  function guestId() {
    let id = localStorage.getItem(GUEST_KEY);
    if (!id) {
      id = 'guest-web-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
      try { localStorage.setItem(GUEST_KEY, id); } catch (e) { /* ignore */ }
    }
    return id;
  }

  function setBusy(busy, text) {
    if (loginBtn) loginBtn.disabled = busy;
    if (bindBtn) bindBtn.disabled = busy;
    if (statusEl) statusEl.textContent = text || '';
  }

  function saveUi(data, displayName) {
    const session = (data && data.session) || {};
    writeJson(UI_KEY, {
      baseUrl: baseUrl(),
      displayName: displayName || (data && data.account && data.account.displayName) || '',
      sessionId: session.sessionId || null,
      expiresAt: session.expiresAt || null,
    });
  }

  function show(text) {
    if (panel) panel.hidden = false;
    if (statusEl) statusEl.textContent = text || '需要登录或绑定账号';
    if (displayEl && !displayEl.value) {
      const ui = readJson(UI_KEY);
      if (ui && ui.displayName) displayEl.value = ui.displayName;
    }
    if (logoutBtn) {
      // Only useful when a session is actually live; a stale cookie still lands
      // here after the server revokes it.
      logoutBtn.hidden = !window.__remoteStore || !window.__remoteStore.authenticated;
    }
  }

  async function doLogin() {
    if (!window.RemoteSqliteStore) {
      setBusy(false, 'RemoteSqliteStore 未加载');
      return;
    }
    const login = displayEl.value.trim();
    const password = passwordEl.value;
    if (!login || !password) {
      setBusy(false, '请填写显示名和密码');
      return;
    }
    setBusy(true, '登录中…');
    try {
      const remote = window.RemoteSqliteStore.create({ baseUrl: baseUrl() });
      const data = await remote.login({ login, password });
      saveUi(data, login);
      location.reload();
    } catch (e) {
      setBusy(false, '登录失败：' + (e.message || e));
    }
  }

  async function doBind() {
    if (!window.RemoteSqliteStore) {
      setBusy(false, 'RemoteSqliteStore 未加载');
      return;
    }
    const displayName = displayEl.value.trim();
    const password = passwordEl.value;
    if (!displayName || password.length < 12) {
      setBusy(false, '显示名必填，密码至少 12 位');
      return;
    }
    setBusy(true, '绑定中…');
    try {
      const remote = window.RemoteSqliteStore.create({ baseUrl: baseUrl() });
      const data = await remote.bind({
        guestId: guestId(),
        displayName,
        password,
        confirm: 'bind-and-upload',
        uploadLocalSave: false,
      });
      saveUi(data, displayName);
      location.reload();
    } catch (e) {
      setBusy(false, '绑定失败：' + (e.message || e));
    }
  }

  async function doLogout() {
    setBusy(true, '退出中…');
    try {
      if (window.__remoteStore) await window.__remoteStore.logout();
      writeJson(UI_KEY, Object.assign({}, readJson(UI_KEY), { sessionId: null, expiresAt: null }));
      location.reload();
    } catch (e) {
      // The cookie may already be gone server-side; drop the local hints either
      // way so the next load starts from the login form.
      writeJson(UI_KEY, Object.assign({}, readJson(UI_KEY), { sessionId: null, expiresAt: null }));
      setBusy(false, '已清除本机登录状态：' + (e.message || e));
    }
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    doLogin();
  });
  if (bindBtn) bindBtn.addEventListener('click', doBind);
  if (logoutBtn) logoutBtn.addEventListener('click', doLogout);
  if (localBtn) {
    localBtn.addEventListener('click', () => {
      panel.hidden = true;
      if (statusEl) statusEl.textContent = '已使用本地模式';
    });
  }

  window.__remoteAuth = {
    uiKey: UI_KEY,
    guestKey: GUEST_KEY,
    baseUrl,
    login: doLogin,
    bind: doBind,
    logout: doLogout,
    show,
  };

  // runtime-boot is synchronous, but RemoteSqliteStore.open() is async. Poll
  // briefly so a failed token can surface the panel without blocking the game.
  let attempts = 0;
  const timer = setInterval(() => {
    attempts += 1;
    if (window.__remoteAuthRequired) {
      show('需要登录或绑定账号');
      clearInterval(timer);
      return;
    }
    if (window.__dualWrite && window.__dualWrite.fellBack) {
      show('云端不可用，已回退本地；可重新登录');
      clearInterval(timer);
      return;
    }
    if (window.__dualWrite && window.Store && window.Store.getStatus && window.Store.getStatus().status === 'open') {
      panel.hidden = true;
      clearInterval(timer);
      return;
    }
    if (attempts > 50) {
      show('云端连接超时，可重试或使用本地');
      clearInterval(timer);
    }
  }, 200);
})();
