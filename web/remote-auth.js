/**
 * Hosted store auth overlay for `?store=remote`.
 * The game still boots on legacy storage until a session token exists; after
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
  if (!panel || !form || !statusEl || !displayEl || !passwordEl) return;

  const SESSION_KEY = 'isekai.remote.session.v1';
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
      (readJson(SESSION_KEY) && readJson(SESSION_KEY).baseUrl) ||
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

  function saveSession(data, displayName) {
    const session = (data && data.session) || {};
    writeJson(SESSION_KEY, {
      baseUrl: baseUrl(),
      accessToken: session.accessToken || null,
      refreshToken: session.refreshToken || null,
      displayName: displayName || (data && data.account && data.account.displayName) || '',
    });
  }

  function show(text) {
    if (panel) panel.hidden = false;
    if (statusEl) statusEl.textContent = text || '需要登录或绑定账号';
    if (displayEl && !displayEl.value) {
      const session = readJson(SESSION_KEY);
      if (session && session.displayName) displayEl.value = session.displayName;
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
      saveSession(data, login);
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
      saveSession(data, displayName);
      location.reload();
    } catch (e) {
      setBusy(false, '绑定失败：' + (e.message || e));
    }
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    doLogin();
  });
  if (bindBtn) bindBtn.addEventListener('click', doBind);
  if (localBtn) {
    localBtn.addEventListener('click', () => {
      panel.hidden = true;
      if (statusEl) statusEl.textContent = '已使用本地模式';
    });
  }

  window.__remoteAuth = {
    sessionKey: SESSION_KEY,
    guestKey: GUEST_KEY,
    baseUrl,
    login: doLogin,
    bind: doBind,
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
