/**
 * 白洛竹 Spine 立绘（WebGL 渲染）
 *
 * 原版立绘是 Spine 3.8.99 骨骼动画（78 骨 / 21 槽 / 26 图集区域 / 5 段动画，
 * 每段 5.333 秒，带换眼.Attachment 关键帧，也就是眨眼）。
 * 这里用 pixi 7 + pixi-spine 4（内置 3.8 加载器）把它跑起来。
 *
 * 为什么绕这么大一圈才能加载：
 *   - 网页版要能双击 file:// 打开，而 file:// 下 fetch/XHR 读本地文件会被 CORS 拦；
 *   - pixi 的 Asset 管线全程用 fetch，连贴图都过 fetch 适配器；
 *   - 所以这里三件事都自己接管：
 *       1. 骨架 JSON —— 已由 tools/build_web_spine.py 打成 data/spine.js 全局变量，
 *          再挂一个 fetch 适配器把内存里的对象伪装成一个 Response；
 *       2. 图集文本 —— 手工 new TextureAtlas，页面图回调直接给现成 BaseTexture；
 *       3. 贴图 PNG —— 用 <img> 标签加载（file:// 不拦 <img>，只拦 fetch/XHR）。
 * 结果是 http:// 和 file:// 两条路都不发任何网络请求。
 *
 * 失败时静默降级：调用方把静态头像留着就行，不抛错、不阻塞界面。
 */
(() => {
  const VENDOR = 'vendor/';
  const SKELETON_URL = 'assets/spine/bailuozhu.json'; // 只作为 Assets 的 key 用，不真的去请求
  // 原版 SoulBondSpine：play_idle（0xA95514）按角色选 animation_2（SR）/ animation_1（SSR），
  // play_talk（0xA93CCC）播 animation_3，play_gift（0xA94394）播 animation_4。
  // 字符串由 libil2cpp 的 metadata usage 槽 + .rela.dyn 解析；play_anim（0xA953EC）只对
  // animation_1/animation_2 传 loop=true，talk/gift 是一次性动画。
  const ANIM_IDLE_SR = 'animation_2';
  const ANIM_IDLE_SSR = 'animation_1';
  const ANIM_TALK = 'animation_3';
  const ANIM_GIFT = 'animation_4';

  let pixiPromise = null;
  let fetchPatched = false;
  let mounted = null;

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const el = document.createElement('script');
      el.src = src;
      el.async = false;
      el.onload = () => resolve();
      el.onerror = () => reject(new Error('脚本加载失败：' + src));
      document.head.appendChild(el);
    });
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('图片加载失败：' + src));
      img.src = src;
    });
  }

  function ensurePixi() {
    if (window.PIXI && window.PIXI.spine) return Promise.resolve(window.PIXI);
    if (!pixiPromise) {
      pixiPromise = (async () => {
        if (!window.PIXI) await loadScript(VENDOR + 'pixi.min.js');
        if (!window.PIXI) throw new Error('pixi 未就绪');
        if (!window.PIXI.spine) await loadScript(VENDOR + 'pixi-spine.js');
        if (!window.PIXI.spine) throw new Error('pixi-spine 未就绪');
        return window.PIXI;
      })();
      pixiPromise.catch(() => { pixiPromise = null; });
    }
    return pixiPromise;
  }

  /** 把 data/spine.js 里的骨架伪装成一次 fetch 的响应，让 Assets 不用碰网络 */
  function patchFetch(PIXI, skeleton) {
    const adapter = PIXI.settings.ADAPTER;
    const original = adapter.fetch.bind(adapter);
    adapter.fetch = (url, options) => {
      if (String(url).indexOf('bailuozhu.json') !== -1) {
        return Promise.resolve(new Response(JSON.stringify(skeleton), {
          headers: { 'Content-Type': 'application/json' },
        }));
      }
      return original(url, options);
    };
    fetchPatched = true;
    return () => {
      adapter.fetch = original;
      fetchPatched = false;
    };
  }

  async function buildSpineData(PIXI) {
    const S = window.__SPINE__;
    if (!S || !S.skeleton) throw new Error('data/spine.js 未加载');

    const img = await loadImage(S.image);
    const baseTexture = PIXI.BaseTexture.from(img);
    if (!baseTexture || !baseTexture.valid) throw new Error('贴图不可用');
    // 立绘画布通常比图集（1190×777）小很多，线性过滤 + mipmap 让缩小采样更干净；
    // WebGL1 下 NPOT 贴图开 mipmap 可能失败，失败时 pixi 会保留基础贴图，画布仍可用。
    if (PIXI.SCALE_MODES) baseTexture.scaleMode = PIXI.SCALE_MODES.LINEAR;
    if (PIXI.MIPMAP_MODES && 'mipmap' in baseTexture) baseTexture.mipmap = PIXI.MIPMAP_MODES.ON;
    const atlas = new PIXI.spine.TextureAtlas(S.atlas, (pageName, callback) => {
      callback(baseTexture);
    });

    const restore = patchFetch(PIXI, S.skeleton);
    try {
      const resource = await PIXI.Assets.load({
        src: SKELETON_URL,
        data: { spineAtlas: atlas },
      });
      const spineData = resource && (resource.spineData || resource);
      if (!spineData) throw new Error('骨架解析结果为空');
      return spineData;
    } finally {
      restore();
    }
  }

  function fit(spine, app) {
    spine.update(0);
    let box;
    try {
      box = spine.getLocalBounds();
    } catch (e) {
      box = null;
    }
    const w = app.renderer.width / app.renderer.resolution;
    const h = app.renderer.height / app.renderer.resolution;
    let bw = box && box.width > 1 ? box.width : 500;
    let bh = box && box.height > 1 ? box.height : 978;
    const bx = box && box.width > 1 ? box.x : 0;
    const by = box && box.height > 1 ? box.y : 0;

    const scale = Math.min(w / bw, h / bh) * 0.96;
    spine.scale.set(scale);
    spine.position.set(
      w / 2 - (bx + bw / 2) * scale,
      h / 2 - (by + bh / 2) * scale
    );
  }

  const SpineView = {
    /** 'idle' | 'loading' | 'ready' | 'failed' */
    status: 'idle',
    lastError: '',
    animations: [],

    /**
     * 在 container 里挂一块画布并播放立绘。
     * 失败只改 status，不抛异常——调用方继续显示静态头像即可。
     */
    async mount(container) {
      if (mounted && mounted.container === container) return mounted.ready;
      this.destroy();
      this.status = 'loading';
      container.classList.remove('spine-on');

      // file:// 双击打开时 Chrome 会把本地图片视为跨源，WebGL texImage2D 会抛 SecurityError
      // （画布空白且每帧报错）。直接不走 WebGL，保留静态立绘兜底；http(s) 下正常播放 Spine。
      if (typeof location !== 'undefined' && location.protocol === 'file:') {
        this.status = 'failed';
        this.lastError = 'file:// 下 WebGL 不允许上传本地图片纹理，使用静态立绘';
        return null;
      }

      let PIXI;
      try {
        PIXI = await ensurePixi();
      } catch (e) {
        this.status = 'failed';
        this.lastError = e.message;
        return null;
      }
      if (!PIXI.utils || !PIXI.utils.isWebGLSupported()) {
        this.status = 'failed';
        this.lastError = 'WebGL 不可用';
        return null;
      }

      let spineData;
      try {
        spineData = await buildSpineData(PIXI);
      } catch (e) {
        this.status = 'failed';
        this.lastError = e.message;
        return null;
      }

      const canvas = document.createElement('canvas');
      canvas.className = 'spine-canvas';
      container.appendChild(canvas);

      let app;
      let spine;
      try {
        // 超采样：桌面 DPR=1 也至少按 2× 渲染再交给 CSS 缩小，避免人物边缘发虚/锯齿。
        const dpr = window.devicePixelRatio || 1;
        app = new PIXI.Application({
          view: canvas,
          width: Math.max(1, container.clientWidth),
          height: Math.max(1, container.clientHeight),
          backgroundAlpha: 0,
          antialias: true,
          autoDensity: true,
          resolution: Math.min(3, Math.max(2, dpr * 1.25)),
          powerPreference: 'low-power',
        });
        spine = new PIXI.spine.Spine(spineData);
        app.stage.addChild(spine);
        fit(spine, app);
      } catch (e) {
        canvas.remove();
        this.status = 'failed';
        this.lastError = e.message;
        return null;
      }

      // spine 3.8 的 skeletonData.animations 是数组，不是对象
      const names = (spineData.animations || []).map((a) => (a && a.name) || a).filter(Boolean);
      this.animations = names;
      let boundRole = 0;
      const hasAnim = (name) => names.indexOf(name) >= 0;
      const playAnimation = (name, loop) => {
        if (!hasAnim(name)) return false;
        spine.state.setAnimation(0, name, loop);
        return true;
      };
      const idleName = (role) => (Number(role) === 1 ? ANIM_IDLE_SSR : ANIM_IDLE_SR);
      const playIdle = (role) => {
        boundRole = Number(role) === 1 ? 1 : 0;
        const name = idleName(boundRole);
        if (!playAnimation(name, true) && names.length) playAnimation(names[0], true);
      };
      const playOnce = (name, role) => {
        if (role !== undefined) boundRole = Number(role) === 1 ? 1 : 0;
        playAnimation(name, false);
      };
      // 只有 animation_1/2 是循环待机；聊天/送礼等一次性动画播完后回到当前角色待机，
      // 否则 Spine 会把角色停在最后一帧（用户反馈的“动画有问题”）。
      const idleNames = {};
      idleNames[ANIM_IDLE_SR] = true;
      idleNames[ANIM_IDLE_SSR] = true;
      const resumeIdle = () => {
        const idle = idleName(boundRole);
        if (hasAnim(idle)) spine.state.setAnimation(0, idle, true);
        else if (names.length) spine.state.setAnimation(0, names[0], true);
      };
      spine.state.addListener({
        complete: (entry) => {
          const name = entry && entry.animation && entry.animation.name;
          if (!name || idleNames[name]) return;
          resumeIdle();
        },
      });
      // 手动「换动作」按钮用：保留所有 5 段动画的浏览入口。
      let index = Math.max(0, names.indexOf(ANIM_IDLE_SR));
      const cycle = () => {
        if (!names.length) return;
        index = (index + 1) % names.length;
        const name = names[index];
        if (idleNames[name]) {
          playIdle(name === ANIM_IDLE_SSR ? 1 : 0);
        } else {
          spine.state.setAnimation(0, name, false);
        }
      };
      if (names.length) playIdle(0);

      const resize = () => {
        const w = Math.max(1, container.clientWidth);
        const h = Math.max(1, container.clientHeight);
        app.renderer.resize(w, h);
        fit(spine, app);
      };
      let observer = null;
      if (window.ResizeObserver) {
        observer = new ResizeObserver(resize);
        observer.observe(container);
      } else {
        window.addEventListener('resize', resize);
      }

      container.classList.add('spine-on');
      this.status = 'ready';
      this.lastError = '';

      mounted = {
        container,
        app,
        spine,
        canvas,
        next: cycle,
        playIdle,
        playTalk: (role) => playOnce(ANIM_TALK, role),
        playGift: (role) => playOnce(ANIM_GIFT, role),
        ready: { PIXI, app, spine, animations: names },
        destroy() {
          if (observer) observer.disconnect();
          else window.removeEventListener('resize', resize);
        },
      };
      return mounted.ready;
    },

    /** 换下一段动画（给「换动作」按钮用） */
    next() {
      if (mounted && mounted.next) mounted.next();
    },

    /** 进入羁绊页 / 切 SR·SSR 页签：回到该角色的循环待机动画 */
    playIdle(role) {
      if (mounted && mounted.playIdle) mounted.playIdle(role);
    },

    /** 点「聊天」：SoulBondSpine.play_talk -> animation_3（一次） */
    playTalk(role) {
      if (mounted && mounted.playTalk) mounted.playTalk(role);
    },

    /** 送礼成功：SoulBondSpine.play_gift -> animation_4（一次） */
    playGift(role) {
      if (mounted && mounted.playGift) mounted.playGift(role);
    },

    destroy() {
      if (!mounted) return;
      try {
        mounted.destroy();
        mounted.app.destroy(true, { children: true, texture: false, baseTexture: false });
      } catch (e) { /* 销毁失败无所谓 */ }
      if (mounted.canvas) mounted.canvas.remove();
      if (mounted.container) mounted.container.classList.remove('spine-on');
      mounted = null;
      this.status = 'idle';
    },
  };

  window.SpineView = SpineView;
  void fetchPatched;
})();
