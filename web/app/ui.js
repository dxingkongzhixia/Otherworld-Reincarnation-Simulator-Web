/**
 * P5 app UI shell: DOM helpers, screen switching, BGM/audio unlock and the
 * generic menu navigation (enter / back). Classic script IIFE (file:// safe).
 *
 * app.js (assembly entry) creates one instance with the shared app state and
 * injects it into the play / meta UI modules.
 */
(() => {
  const SFX = window.GameAudio;

  // GameFlow initial flow: AdvicePage.Duration = 3.0f (0x40400000);
  // LoadingPage: 0.4f lead + Duration 2.0f (0x40000000) + 0.3f completion.
  const INTRO_TIMINGS = {
    adviceMs: 3000,
    loadingDelayMs: 400,
    loadingDurationMs: 2000,
    loadingEndMs: 300,
  };

  const $ = (sel) => document.querySelector(sel);
  const allScreens = () => document.querySelectorAll('.screen');

  function escapeHtml(s) {
    return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  }

  function create(options) {
    const opts = options || {};
    const state = opts.state || {};
    let audioUnlocked = false;

    /* ---------------- 音频 ---------------- */

    /** GameFlow.apply_state：只有 Playing(5) 用世界 BGM，其余状态都播主菜单 BGM；
       内容世界可从 world pack 的 audio.bgmKey/bgm 取 BGM，缺省回落到主菜单 BGM */
    function bgmFor(screenId) {
      if (state.worldKey && (screenId === 'play' || screenId === 'death')) {
        const Content = window.IsekaiContent;
        if (Content && Content.bgmKey) return Content.bgmKey(state.worldKey);
        return state.worldKey;
      }
      return 'home';
    }

    function worldAssetUrl(value) {
      const s = String(value || '').trim();
      if (!s) return '';
      if (/^(assets\/|https?:|data:)/.test(s)) return s;
      return 'assets/' + s.replace(/\.(png|jpg|jpeg|webp)$/i, '') + '.png';
    }

    function applyWorldThemeVars(app, key) {
      if (!app) return;
      const Content = window.IsekaiContent;
      const theme = (Content && Content.worldTheme && key) ? Content.worldTheme(key) : {};
      const map = {
        playBg: '--world-play-bg',
        titleBg: '--world-title-bg',
        logBg: '--world-log-bg',
      };
      Object.keys(map).forEach((k) => {
        const url = worldAssetUrl(theme[k]);
        if (url) app.style.setProperty(map[k], 'url("' + url + '")');
        else app.style.removeProperty(map[k]);
      });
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
      // 统一音效：只播放显式 data-sfx 的控件（原版 AudioManager 调用点很稀疏，
      // 不是所有按钮都有声音；GameFlow/MenuController/SoulBond/Loading 见 ADR-0079）。
      document.addEventListener('click', (ev) => {
        const el = ev.target && ev.target.closest ? ev.target.closest('button') : null;
        if (!el) return;
        unlockAudio();
        const kind = el.dataset && el.dataset.sfx;
        if (!kind || kind === 'none') return;
        SFX.sfx(kind);
      }, true);
    }

    /* ---------------- 屏幕切换 ---------------- */

    /** 是否走原版启动流程 Advice→Loading→Start；?intro=0/1 可覆盖，webdriver 测试默认跳过 */
    function shouldPlayIntro() {
      try {
        const mode = new URLSearchParams(location.search).get('intro');
        if (mode === '0') return false;
        if (mode === '1') return true;
      } catch (e) { /* ignore */ }
      return !(typeof navigator !== 'undefined' && navigator.webdriver);
    }

    /** 开始原版启动流程：健康游戏提示 3s → 加载页 0.4s + 2s 进度 + 0.3s → Start */
    function playIntro(done) {
      const timings = INTRO_TIMINGS;
      const loading = $('#screen-loading');
      const fill = $('#loading-fill');
      const bar = $('#loading-progress');
      const percent = $('#loading-percent');
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        show('home');
        if (typeof done === 'function') done();
      };
      const renderProgress = (p) => {
        const value = Math.max(0, Math.min(1, p));
        if (fill) fill.style.width = (value * 100).toFixed(2) + '%';
        if (bar) bar.setAttribute('aria-valuenow', String(Math.round(value * 100)));
        if (percent) percent.textContent = Math.round(value * 100) + '%';
      };
      show('advice');
      const timer = window.setTimeout(() => {
        if (finished) return;
        show('loading');
        if (SFX) SFX.sfx('loading');
        renderProgress(0);
        window.setTimeout(() => {
          if (finished) return;
          const startedAt = (window.performance && performance.now) ? performance.now() : Date.now();
          const step = () => {
            if (finished) return;
            const elapsed = ((window.performance && performance.now) ? performance.now() : Date.now()) - startedAt;
            const p = timings.loadingDurationMs > 0 ? elapsed / timings.loadingDurationMs : 1;
            renderProgress(p);
            if (p < 1) {
              window.requestAnimationFrame(step);
            } else {
              renderProgress(1);
              window.setTimeout(finish, timings.loadingEndMs);
            }
          };
          window.requestAnimationFrame(step);
        }, timings.loadingDelayMs);
        // 若页面被隐藏/节流导致 rAF 暂停，仍要在总时长后回主菜单（不留下死锁）
        window.setTimeout(() => {
          if (!finished) {
            renderProgress(1);
            window.setTimeout(finish, timings.loadingEndMs);
          }
        }, timings.loadingDelayMs + timings.loadingDurationMs + 50);
      }, timings.adviceMs);
      return timer;
    }

    let cycleTimer;
    function show(id) {
      if (cycleTimer !== undefined) {
        window.clearTimeout(cycleTimer);
        cycleTimer = undefined;
        $('#screen-home').classList.remove('orbit-tracing');
      }
      allScreens().forEach((s) => s.classList.toggle('active', s.id === 'screen-' + id));
      const app = document.getElementById('app');
      if (app) {
        app.dataset.world = state.worldKey || '';
        applyWorldThemeVars(app, state.worldKey || '');
        app.classList.toggle('intro-mode', id === 'advice' || id === 'loading');
      }
      window.scrollTo(0, 0);
      if (SFX) SFX.bgm(bgmFor(id));
      // ADR-0125 M5：屏幕切换后通知扩展槽位（宿主锚点属于不同 screen）。
      if (typeof opts.onScreenChange === 'function') {
        try { opts.onScreenChange(id); } catch (e) { /* slot observer must not break navigation */ }
      }
    }

    /** 主菜单「进入转生」与通用返回按钮（data-back） */
    function bindNavigation() {
      $('#btn-enter').addEventListener('click', () => {
        if (cycleTimer !== undefined) return;
        if (new URLSearchParams(window.location.search).get('fast') === '1' ||
            window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
          show('world');
          return;
        }
        $('#screen-home').classList.add('orbit-tracing');
        cycleTimer = window.setTimeout(() => show('world'), 660);
      });
      document.querySelectorAll('[data-back]').forEach((b) => {
        b.addEventListener('click', () => show(b.dataset.back));
      });
    }

    /** 初始化顺序与拆分前一致：先音频/导航，再由 app.js 决定首个屏幕 */
    function init() {
      initAudio();
      bindNavigation();
      if (window.IsekaiHomeCycle) window.IsekaiHomeCycle.mount($('#screen-home'));
    }

    return {
      $,
      allScreens,
      escapeHtml,
      show,
      bgmFor,
      shouldPlayIntro,
      playIntro,
      unlockAudio,
      initAudio,
      bindNavigation,
      init,
    };
  }

  window.AppUI = { create, $, allScreens, escapeHtml, INTRO_TIMINGS };
})();
