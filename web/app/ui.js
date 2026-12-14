/**
 * P5 app UI shell: DOM helpers, screen switching, BGM/audio unlock and the
 * generic menu navigation (enter / back). Classic script IIFE (file:// safe).
 *
 * app.js (assembly entry) creates one instance with the shared app state and
 * injects it into the play / meta UI modules.
 */
(() => {
  const SFX = window.GameAudio;

  const $ = (sel) => document.querySelector(sel);
  const allScreens = () => document.querySelectorAll('.screen');

  function escapeHtml(s) {
    return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  }

  function create(options) {
    const state = (options && options.state) || {};
    let audioUnlocked = false;

    /* ---------------- 音频 ---------------- */

    /** 每个页面配一条 BGM：主菜单/选世界一首，进入某个世界就换成该世界的曲子 */
    function bgmFor(screenId) {
      if (state.worldKey && ['attrs', 'talents', 'play', 'death'].indexOf(screenId) !== -1) return state.worldKey;
      return 'home';
    }

    function unlockAudio() {
      if (audioUnlocked || !SFX) return;
      audioUnlocked = true;
      SFX.unlock();
    }

    function initAudio() {
      if (!SFX) return;
      const muteBtn = $('#btn-mute');
      SFX.paint(muteBtn);
      if (muteBtn) {
        muteBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          SFX.toggle();
          SFX.paint(muteBtn);
        });
      }
      // 第一次交互解锁自动播放（浏览器策略），顺手把 BGM 补上
      document.addEventListener('pointerdown', unlockAudio, { once: true });
      document.addEventListener('keydown', unlockAudio, { once: true });
      // 统一音效：默认按钮是 ui，data-sfx 可覆盖
      document.addEventListener('click', (ev) => {
        const el = ev.target && ev.target.closest ? ev.target.closest('button') : null;
        if (!el || el.id === 'btn-mute') return;
        const kind = el.dataset && el.dataset.sfx;
        if (kind === 'none') return;
        unlockAudio();
        SFX.sfx(kind || 'ui');
      }, true);
    }

    /* ---------------- 屏幕切换 ---------------- */

    function show(id) {
      allScreens().forEach((s) => s.classList.toggle('active', s.id === 'screen-' + id));
      window.scrollTo(0, 0);
      if (SFX) SFX.bgm(bgmFor(id));
    }

    /** 主菜单「进入转生」与通用返回按钮（data-back） */
    function bindNavigation() {
      $('#btn-enter').addEventListener('click', () => show('world'));
      document.querySelectorAll('[data-back]').forEach((b) => {
        b.dataset.sfx = 'back';
        b.addEventListener('click', () => show(b.dataset.back));
      });
    }

    /** 初始化顺序与拆分前一致：先音频/导航，再由 app.js 决定首个屏幕 */
    function init() {
      initAudio();
      bindNavigation();
    }

    return {
      $,
      allScreens,
      escapeHtml,
      show,
      bgmFor,
      unlockAudio,
      initAudio,
      bindNavigation,
      init,
    };
  }

  window.AppUI = { create, $, allScreens, escapeHtml };
})();
