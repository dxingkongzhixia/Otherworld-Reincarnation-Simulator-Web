/**
 * 音频：BGM + 音效
 *
 * 文件来自 APK 里 FMOD 的 8 段 AudioClip（tools/build_web_audio.py 转成 web/assets/audio/）。
 * 分类是按原版 AudioSource 的挂载位置推的：
 *   BGM  MianAuido（主菜单）/ MofaAudio（魔幻世界）/ XiuXianAudio（修仙世界）
 *   SFX  MianBtnAudio（按钮）/ BackOrTanle（返回、切换）/ UpAudio（升级）/
 *        UpProperty（加属性点）/ LaadingAuido（加载）
 *
 * 浏览器的自动播放限制：没有用户手势就 play() 一定会被拒。
 * 所以这里不主动播，先记下「想播哪首」，等第一次 pointerdown/keydown 再补播。
 *
 * file:// 下 <audio> 读同目录文件是允许的（被拦的是 fetch/XHR），所以音频不受影响。
 */
(() => {
  const STORE_KEY = 'isekai.audio.v1';
  const BASE = 'assets/audio/';

  /** 三条 BGM，键名和 app.js 里的世界/页面键一致 */
  const BGM = {
    home: 'MianAuido.wav',
    magic: 'MofaAudio.wav',
    xiuxian: 'XiuXianAudio.wav',
  };

  const SFX = {
    ui: 'MianBtnAudio.wav',
    back: 'BackOrTanle.wav',
    upgrade: 'UpAudio.wav',
    attr: 'UpProperty.wav',
    loading: 'LaadingAuido.wav',
  };

  const BGM_VOLUME = 0.42;
  const SFX_VOLUME = 0.65;

  const state = {
    muted: false,
    unlocked: false,
    wanted: '',      // 想播但还没解锁时记下来
    current: '',     // 正在播的 BGM 键
    bgmPending: null,
  };

  const bgmAudio = {};   // key -> HTMLAudioElement
  const sfxAudio = {};   // key -> HTMLAudioElement

  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) state.muted = !!JSON.parse(raw).muted;
  } catch (e) { /* 隐私模式下读不到就算了 */ }

  function persist() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify({ muted: state.muted })); } catch (e) {}
  }

  function setAudioSource(el, path) {
    if (window.IsekaiResources && window.IsekaiResources.attachAudio) {
      window.IsekaiResources.attachAudio(el, path);
    } else {
      el.src = path;
    }
  }

  function makeBgm(key) {
    if (bgmAudio[key]) return bgmAudio[key];
    const el = new Audio();
    setAudioSource(el, BASE + BGM[key]);
    el.loop = true;
    el.preload = 'none';          // 30MB 的音频别一进页面就全下
    el.volume = state.muted ? 0 : BGM_VOLUME;
    bgmAudio[key] = el;
    return el;
  }

  function makeSfx(key) {
    if (sfxAudio[key]) return sfxAudio[key];
    const el = new Audio();
    setAudioSource(el, BASE + SFX[key]);
    el.preload = 'auto';
    el.volume = state.muted ? 0 : SFX_VOLUME;
    sfxAudio[key] = el;
    return el;
  }

  function stopBgm() {
    for (const key of Object.keys(bgmAudio)) {
      try {
        bgmAudio[key].pause();
        bgmAudio[key].currentTime = 0;
      } catch (e) {}
    }
    state.current = '';
  }

  const Audio_ = {
    /** 调试/测试用 */
    get status() {
      return {
        muted: state.muted,
        unlocked: state.unlocked,
        current: state.current,
        wanted: state.wanted,
        bgmReady: Object.keys(bgmAudio).filter((k) => bgmAudio[k] && bgmAudio[k].readyState > 0),
      };
    },

    /** 第一次用户手势时调用：解除自动播放封锁并补播 BGM */
    unlock() {
      if (state.unlocked) return;
      state.unlocked = true;
      // 用一个极短的静音播放把音频通道「点亮」，不同浏览器策略不一样，失败无所谓
      try {
        const silent = makeSfx('ui');
        const p = silent.play();
        if (p && p.catch) p.catch(() => {});
        silent.pause();
      } catch (e) {}
      if (state.wanted) this.bgm(state.wanted);
    },

    /** 切 BGM；同名不重启 */
    bgm(key) {
      if (!BGM[key]) return;
      state.wanted = key;
      if (state.muted) {
        stopBgm();
        state.wanted = key;
        return;
      }
      if (state.current === key) {
        const el = bgmAudio[key];
        if (el && el.paused && state.unlocked) {
          const p = el.play();
          if (p && p.catch) p.catch(() => {});
        }
        return;
      }
      stopBgm();
      state.current = key;
      const el = makeBgm(key);
      el.volume = state.muted ? 0 : BGM_VOLUME;
      const p = el.play();
      if (p && p.catch) {
        p.catch(() => {
          // 还没解锁：记下来，等 unlock()
          state.current = '';
        });
      }
    },

    /** 播一次音效 */
    sfx(key) {
      if (!SFX[key]) return;
      if (state.muted) return;
      const el = makeSfx(key);
      try {
        el.currentTime = 0;
        const p = el.play();
        if (p && p.catch) p.catch(() => {});
      } catch (e) {}
    },

    /** 静音开关，返回切换后的状态 */
    toggle() {
      state.muted = !state.muted;
      persist();
      for (const el of Object.values(bgmAudio)) el.volume = state.muted ? 0 : BGM_VOLUME;
      for (const el of Object.values(sfxAudio)) el.volume = state.muted ? 0 : SFX_VOLUME;
      if (state.muted) {
        stopBgm();
      } else if (state.wanted) {
        this.bgm(state.wanted);
      }
      return state.muted;
    },

    get muted() { return state.muted; },

    /** 内容包自定义 BGM：file 为 assets/audio/ 下的文件名 */
    registerBgm(key, file) {
      if (!key || !file) return false;
      BGM[String(key)] = String(file);
      return true;
    },

    /** 把静音按钮画成对应状态 */
    paint(button) {
      if (!button) return;
      button.textContent = state.muted ? '🔇' : '🔊';
      button.setAttribute('aria-label', state.muted ? '取消静音' : '静音');
      button.classList.toggle('is-muted', state.muted);
    },
  };

  window.GameAudio = Audio_;
})();
