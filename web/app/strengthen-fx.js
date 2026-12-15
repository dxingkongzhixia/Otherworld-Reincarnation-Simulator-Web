/**
 * 灵魂强化页 M3 原版动效（ADR-0076）
 *
 * 反汇编证据见 docs/REVERSE.md §14：
 *   - absorb_anim（0xA9815C）：4.0s、3 个通道、scale0→scale1→scale2、
 *     alpha0→1→0 的三角曲线；
 *   - ExperienceBezierObj（0xA82278/0xA82324）+ play_fly（0xA96D60）：
 *     exp_ball 沿二次贝塞尔从 FlyStart 飞到 FlyEnd，1.0s，1.2s 后销毁；
 *   - AwardExpBezierObj / AwardPulse（0xA7DD64/0xA7DF98）：经验雨球 1.0s 贝塞尔
 *     飞行、AwardImage 以 0.08 幅度 / 0.7s 周期脉动；
 *   - start_float（0xA95F50）+ float_loop/float_step：四个属性按钮上下浮动
 *     （幅度 45/60/30/45、单程 1.4/1.6/1.2/1.3s）。
 *
 * 主线没有原版贴图（absorb / exp_ball / Waward / Gaward 等），按
 * docs/OPEN-SOURCE-ASSETS.md 不自动从研究目录复制，因此这里全部用
 * CSS/SVG 程序化兜底；资源存在时也不改变本模块的坐标/时序。
 *
 * 纯函数（piecewise / absorbFrame / 贝塞尔 / 曲线随机 / 脉动 / 浮动相位）不碰
 * DOM，`tools/test_restoration_m3.mjs` 在 Node vm 里直接校验。
 * DOM 编排只在浏览器里调用；classic script + IIFE，file:// 可用。
 */
(() => {
  /* ---------------- 反汇编数值（严禁凭截图改） ---------------- */

  // absorb_anim MoveNext：t = clamp01(elapsed * 0.25)；scale*/alpha0 为三通道常量。
  const ABSORB = Object.freeze({
    duration: 4.0,
    channels: ['1', '2', '3'],
    scale0: [8.830709, 3.719849, 0.96657],
    scale1: [1.192919, 0.466651, 0.314725],
    scale2: [0.163382, 0.373456, 0.107903],
    // 通道 2/3 的起始 alpha 不是 0（MoveNext 初始化块内联常量）。
    alpha0: [0, 0.1882352977991104, 0.05098039284348488],
    // 三个通道的 RectTransform anchoredPosition（设计像素，AbsorbPoint 861×337.5）：
    // "1" (16.5,0)、"2" (13.5,0)、"3" (15,49.5)；y 在 Unity 里向上。
    offset: [
      { dx: 16.5, dy: 0 },
      { dx: 13.5, dy: 0 },
      { dx: 15, dy: 49.5 },
    ],
    baseWidth: 861,
    baseHeight: 337.5,
  });

  // ExperienceBezierObj / play_fly：1.0s 二次贝塞尔；1.2s 后 Destroy。
  // random_curve：x ∈ center ± 0.75*Screen.width；y ∈ [center, center + 0.25*Screen.height]（Unity y 向上）。
  const FLY = Object.freeze({
    duration: 1.0,
    destroyDelay: 1.2,
    curveX: 0.75,
    curveY: 0.25,
    // ExpBallTrail.Start：3 个 Trail1/2/3，sizeDelta 90/72/54（球 150）；
    // 颜色 lerp(start,end,(i+1)/3)，alpha = 0.55 - 0.16*i；
    // LateUpdate：history[2+5i]（约 2/7/12 帧前），t>=1 后冻结，1.2s 随 Destroy 清掉。
    orbSize: 56,
    trailDesignSizes: [90, 72, 54],
    trailLags: [2 / 60, 7 / 60, 12 / 60],
    trailColors: [
      [0.592, 0.393333, 0.848],
      [0.345, 0.288667, 0.720],
      [0.098, 0.184, 0.592],
    ],
    trailAlphas: [0.55, 0.39, 0.23],
  });

  // AwardExpBezierObj / AwardPulse：1.0s；curve y ∈ [0, 0.125*Screen.height]；
  // pulse = 1 + 0.08 * (0.5*sin(2π*time/0.7) + 0.5)。
  const AWARD = Object.freeze({
    duration: 1.0,
    curveX: 0.75,
    curveY: 0.125,
    pulseScale: 0.08,
    pulseDuration: 0.7,
  });

  // start_float：四个属性按钮的浮动幅度（设计像素 y+）与单程时长。
  // 网页里属性按钮是 32px 的「＋」，不是原版 252px 图标按钮，所以视觉幅度按
  // 32/252 ≈ 0.127 缩到字形上（按钮本体不动，避免影响点击命中），周期保持 2×duration。
  const FLOAT = Object.freeze([
    { key: 'powerAtt', amplitude: 45, duration: 1.4, cssAmplitude: 5.7 },
    { key: 'wisdomAtt', amplitude: 60, duration: 1.6, cssAmplitude: 7.6 },
    { key: 'physiqueAtt', amplitude: 30, duration: 1.2, cssAmplitude: 3.8 },
    { key: 'familyAtt', amplitude: 45, duration: 1.3, cssAmplitude: 5.7 },
  ]);

  /* ---------------- 纯数学 ---------------- */

  function clamp01(v) {
    const n = Number(v);
    if (!(n > 0)) return 0;
    return n > 1 ? 1 : n;
  }

  /**
   * SoulStrengthenController.piecewise(t,a,b,c)（0xA96D00）：
   *   t < 0.5 : a + (b-a) * clamp01(2t)
   *   t >= 0.5: b + (c-b) * clamp01(2(t-0.5))
   * 即断点 (0,a) (0.5,b) (1,c) 的分段线性；t 不在 [0,1] 时按 clamp 延伸。
   */
  function piecewise(t, a, b, c) {
    if (t < 0.5) {
      const u = clamp01(t + t);
      return a + (b - a) * u;
    }
    const u = clamp01((t - 0.5) + (t - 0.5));
    return b + (c - b) * u;
  }

  /** 二次贝塞尔（ExperienceBezierObj.bezier 0xA823FC）：a*(1-t)^2 + b*2t(1-t) + c*t^2 */
  function bezier2(a, b, c, t) {
    const u = 1 - t;
    return u * u * a + 2 * u * t * b + t * t * c;
  }

  function bezierPoint(a, b, c, t) {
    return { x: bezier2(a.x, b.x, c.x, t), y: bezier2(a.y, b.y, c.y, t) };
  }

  /** absorb_anim 单通道第 index 个通道在 elapsed 秒时的 localScale / alpha。 */
  function absorbFrame(index, elapsed) {
    const i = Math.max(0, Math.min(ABSORB.channels.length - 1, Number(index) || 0));
    const t = clamp01((Number(elapsed) || 0) * 0.25);
    if (t < 0.5) {
      const u = clamp01(t + t);
      const s0 = ABSORB.scale0[i];
      const s1 = ABSORB.scale1[i];
      const a0 = ABSORB.alpha0[i];
      return { scale: s0 + (s1 - s0) * u, alpha: a0 + (1 - a0) * u };
    }
    const u = clamp01((t - 0.5) + (t - 0.5));
    const s1 = ABSORB.scale1[i];
    const s2 = ABSORB.scale2[i];
    return { scale: s1 + (s2 - s1) * u, alpha: 1 - u };
  }

  /**
   * random_curve / random_curve(ExperienceBezierObj)：x ∈ center ± xRatio*width，
   * y ∈ [center, center + yRatio*height]（Unity y 向上）。返回 CSS 坐标（y 向下）。
   * rand 需返回 [0,1)；先取 x 的随机数再取 y 的随机数（与原版 Random.Range 调用顺序一致）。
   */
  function randomCurve(center, rand, width, height, xRatio, yRatio) {
    const r = typeof rand === 'function' ? rand : Math.random;
    const rx = r();
    const ry = r();
    return {
      x: center.x + (rx * 2 - 1) * xRatio * width,
      y: center.y - ry * yRatio * height,
    };
  }

  function flyControl(center, rand, width, height) {
    return randomCurve(center, rand, width, height, FLY.curveX, FLY.curveY);
  }

  function awardControl(center, rand, width, height) {
    return randomCurve(center, rand, width, height, AWARD.curveX, AWARD.curveY);
  }

  /** AwardPulse.Update（0xA7DFC8）：scale = 1 + scale_amount*(0.5*sin(2π*t/duration)+0.5)。 */
  function awardPulse(elapsed) {
    const t = (Number(elapsed) || 0) / AWARD.pulseDuration;
    return 1 + AWARD.pulseScale * (0.5 * Math.sin(2 * Math.PI * t) + 0.5);
  }

  /** float_loop/float_step：线性 ping-pong，返回 0..1 相位（0=起点，1=终点）。 */
  function floatPhase(elapsed, duration) {
    const d = Number(duration) || 1;
    const cycle = d * 2;
    let p = ((Number(elapsed) || 0) % cycle) / d;
    if (p > 1) p = 2 - p;
    return clamp01(p);
  }

  /** float_step 的位置（CSS y 向下；原版终点 y 更高 → 屏幕上向上）。 */
  function floatOffset(elapsed, duration, amplitude) {
    return -amplitude * floatPhase(elapsed, duration);
  }

  /**
   * 经验雨球在网页舞台内的飞行路径（改编，非原版全屏坐标）：
   * 原版 start/end 在 1080×1920 页面的屏幕外（左/右 ±0.9W、y≈54%/72%），
   * 落点也在屏幕外，且 1.0s 后 Destroy；网页的奖励舞台只有 190px 高，且
   * 采用「预生成 N 颗、全部收集才算完成」的模型（ADR-0073），所以把起点
   * 放在舞台外、落点铺在舞台内（保证未收集的球始终可点、且 20–29 颗时
   * 尽量不互相遮挡：10 列 × 3 行，36px 球）。
   * 控制点仍按 AwardExpBezierObj.random_curve 的 ±0.75W / 0.125H 取随机。
   * 同一侧（side）决定从左/右屏外飞入；落点只由 ballId 决定（确定性）。
   */
  function awardFlightPath(stage, side, rand, ballId) {
    const w = Math.max(1, Number(stage && stage.width) || 1);
    const h = Math.max(1, Number(stage && stage.height) || 1);
    const left = side !== 'right';
    const id = Math.max(1, Number(ballId) || 1);
    const col = (id - 1) % 10;
    const row = Math.floor((id - 1) / 10) % 3;
    const start = { x: left ? -0.15 * w : 1.15 * w, y: 0.16 * h };
    const jitterX = (((id * 13) % 7) - 3) * 0.6;
    const jitterY = (((id * 29) % 5) - 2) * 0.5;
    const end = {
      x: (0.10 + col * (0.80 / 9)) * w + jitterX,
      y: (0.30 + row * 0.20) * h + jitterY,
    };
    const curve = awardControl({ x: w / 2, y: h / 2 }, rand, w, h);
    return { start, curve, end, side: left ? 'left' : 'right' };
  }

  /* ---------------- DOM 编排（仅浏览器） ---------------- */

  const state = {
    screen: null,
    absorb: null,
    flights: [],
    awards: [],
    raf: 0,
    lastTick: 0,
  };

  function now() {
    return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
  }

  function raf(cb) {
    if (typeof requestAnimationFrame === 'function') return requestAnimationFrame(cb);
    return setTimeout(() => cb(now()), 16);
  }

  function strengthenScreen() {
    return document.getElementById('screen-strengthen');
  }

  function layerIn(screen, id, cls) {
    let el = screen.querySelector('#' + id);
    if (!el) {
      el = document.createElement('div');
      el.id = id;
      el.className = cls;
      el.setAttribute('aria-hidden', 'true');
      screen.appendChild(el);
    }
    return el;
  }

  function requestTick() {
    if (state.raf) return;
    state.raf = raf(tick);
  }

  function clearAbsorbDom() {
    const screen = strengthenScreen();
    if (screen) {
      const old = screen.querySelector('#st-absorb');
      if (old && old.parentNode) old.parentNode.removeChild(old);
    }
    state.absorb = null;
  }

  function clearFlightsDom() {
    const screen = strengthenScreen();
    if (screen) {
      const layer = screen.querySelector('#st-fly-layer');
      if (layer) layer.textContent = '';
    }
    state.flights = [];
  }

  function reset() {
    clearAbsorbDom();
    clearFlightsDom();
  }

  function rayEl(index) {
    const el = document.createElement('span');
    el.className = 'st-absorb-ray';
    el.dataset.channel = String(index);
    el.style.opacity = '0';
    return el;
  }

  /**
   * play_absorb + absorb_anim（0xA96AE0 / 0xA9815C）：
   * 新特效会先销毁旧的；3 个 absorb 通道从大到小收缩，4.0s 后移除。
   */
  function playAbsorb() {
    const screen = strengthenScreen();
    if (!screen || typeof document === 'undefined') return null;
    // play_absorb：先 Destroy 旧的 absorb_fx。
    clearAbsorbDom();
    const screenRect = screen.getBoundingClientRect();
    const attrs = document.getElementById('st-attrs');
    const attrsRect = attrs ? attrs.getBoundingClientRect() : screenRect;
    const width = Math.max(160, screenRect.width * 0.80);          // 861 / 1080 ≈ 0.80
    const height = width * (337.5 / 861);                          // AbsorbPoint 861×337.5
    const cy = (attrsRect.top + attrsRect.height / 2) - screenRect.top;
    const el = document.createElement('div');
    el.id = 'st-absorb';
    el.className = 'st-absorb';
    el.setAttribute('aria-hidden', 'true');
    el.style.left = Math.round(screenRect.width / 2 - width / 2) + 'px';
    el.style.top = Math.round(cy - height / 2) + 'px';
    el.style.width = Math.round(width) + 'px';
    el.style.height = Math.round(height) + 'px';
    for (let i = 0; i < ABSORB.channels.length; i++) el.appendChild(rayEl(i));
    screen.appendChild(el);
    const startedAt = now();
    state.absorb = { el, startedAt, duration: ABSORB.duration, width, height };
    requestTick();
    return state.absorb;
  }

  function setTransform(el, p) {
    el.style.transform = 'translate(' + p.x.toFixed(2) + 'px,' + p.y.toFixed(2) + 'px) translate(-50%,-50%)';
  }

  function rgba(c, a) {
    const r = Math.round(c[0] * 255);
    const g = Math.round(c[1] * 255);
    const b = Math.round(c[2] * 255);
    return 'rgba(' + r + ',' + g + ',' + b + ',' + Math.max(0, Math.min(1, a)).toFixed(3) + ')';
  }

  /**
   * play_fly（0xA96D60）：从 FlyStart（灵元行）飞到 FlyEnd（进度条），
   * 路径是 start→curve→end 的二次贝塞尔，1.0s；轨迹尾迹来自 ExpBallTrail；
   * 1.0s 时隐藏（ExperienceBezierObj 的 SetActive(false)），1.2s 后移除（Destroy(clone, 1.2f)）。
   * 长按连发时每 0.04s 一次，会同时存在多颗（与原版一致）。
   */
  function playFly(opts) {
    const screen = strengthenScreen();
    if (!screen || typeof document === 'undefined') return null;
    const options = opts || {};
    const screenRect = screen.getBoundingClientRect();
    const W = screenRect.width;
    const H = screenRect.height;
    const local = (r) => ({ x: r.left + r.width / 2 - screenRect.left, y: r.top + r.height / 2 - screenRect.top });
    const unexp = options.startEl || document.getElementById('st-unexp');
    const bar = options.endEl || document.getElementById('st-progress-bar');
    const row = unexp && unexp.closest ? (unexp.closest('.meta-row') || unexp) : null;
    const startRect = row ? row.getBoundingClientRect() : null;
    const endRect = bar ? bar.getBoundingClientRect() : null;
    if (!startRect || !endRect || !startRect.width || !endRect.width) return null;
    const start = local(startRect);
    const end = local(endRect);
    const center = { x: W / 2, y: H / 2 };            // FlyCurve 在页面中心 (0,0)
    const rand = typeof options.rand === 'function' ? options.rand : Math.random;
    const curve = flyControl(center, rand, W, H);
    const layer = layerIn(screen, 'st-fly-layer', 'st-fly-layer');
    const orb = document.createElement('span');
    orb.className = 'st-fly-orb';
    orb.setAttribute('aria-hidden', 'true');
    layer.appendChild(orb);
    const trails = [];
    for (let i = 0; i < FLY.trailDesignSizes.length; i++) {
      const t = document.createElement('span');
      t.className = 'st-fly-trail';
      t.dataset.trail = String(i);
      const sz = Math.round(FLY.orbSize * FLY.trailDesignSizes[i] / 150);
      t.style.width = sz + 'px';
      t.style.height = sz + 'px';
      layer.appendChild(t);
      trails.push(t);
    }
    setTransform(orb, start);
    trails.forEach((tr) => setTransform(tr, start));
    const startedAt = now();
    const flight = {
      el: orb, trails, start, curve, end,
      side: options.side || 'upgrade',
      startedAt, duration: FLY.duration, destroyDelay: FLY.destroyDelay,
      hidden: false,
    };
    orb._fxFlight = { start, curve, end, duration: FLY.duration, destroyDelay: FLY.destroyDelay };
    state.flights.push(flight);
    requestTick();
    return flight;
  }

  function removeFlight(flight) {
    if (flight.el && flight.el.parentNode) flight.el.parentNode.removeChild(flight.el);
    flight.trails.forEach((tr) => { if (tr.parentNode) tr.parentNode.removeChild(tr); });
  }

  /**
   * 经验雨球（AwardExpBezierObj / AwardPulse）：舞台内二次贝塞尔飞行 1.0s，
   * 到点后停在落点（原版 t>=1 会 Destroy；网页保留可点，见上面 awardFlightPath 注释）。
   * 返回的 el._fxFlight 供 e2e 校验路径参数（start/curve/end）。
   */
  function startAwardFlight(el, opts) {
    if (!el || typeof document === 'undefined') return null;
    const options = opts || {};
    const stageEl = options.stageEl || (el.closest ? el.closest('.award-stage') : null);
    let stageRect = stageEl ? stageEl.getBoundingClientRect() : null;
    if (!stageRect || !stageRect.width || !stageRect.height) {
      stageRect = { width: options.stageWidth || 320, height: options.stageHeight || 190 };
    }
    const rand = typeof options.rand === 'function' ? options.rand : Math.random;
    const side = options.side === 'right' ? 'right' : (options.side === 'left' ? 'left' : (el.classList.contains('right') ? 'right' : 'left'));
    const path = awardFlightPath({ width: stageRect.width, height: stageRect.height },
      side, rand, options.ballId);
    const startedAt = now();
    const flight = {
      el, ballId: options.ballId || null,
      start: path.start, curve: path.curve, end: path.end,
      startedAt, duration: AWARD.duration, done: false,
    };
    el._fxFlight = {
      start: path.start, curve: path.curve, end: path.end,
      duration: AWARD.duration, side: path.side, ballId: flight.ballId,
      startedAt, done: false,
    };
    setTransform(el, path.start);
    state.awards.push(flight);
    requestTick();
    return flight;
  }

  /** 收集/重绘后从状态里去掉已不在 DOM 里的球。 */
  function pruneAwards() {
    state.awards = state.awards.filter((f) => f.el && f.el.isConnected !== false);
  }

  function tick() {
    state.raf = 0;
    state.lastTick = now();
    const t = state.lastTick;
    const screen = strengthenScreen();
    if (!screen) { state.absorb = null; state.flights = []; return; }
    let busy = false;

    // ---- absorb：4.0s，逐帧按 absorbFrame 写 scale/opacity ----
    if (state.absorb) {
      const a = state.absorb;
      const elapsed = (t - a.startedAt) / 1000;
      const rays = a.el.querySelectorAll('.st-absorb-ray');
      for (let i = 0; i < rays.length; i++) {
        const frame = absorbFrame(i, elapsed);
        const off = ABSORB.offset[i];
        const dx = off.dx / ABSORB.baseWidth * a.width;
        const dy = -off.dy / ABSORB.baseHeight * a.height;   // Unity y 向上 → CSS 向下取负
        rays[i].style.transform = 'translate(' + dx.toFixed(2) + 'px,' + dy.toFixed(2) + 'px) scale(' +
          frame.scale.toFixed(4) + ')';
        rays[i].style.opacity = frame.alpha.toFixed(4);
      }
      if (elapsed >= a.duration) {
        clearAbsorbDom();
      } else {
        busy = true;
      }
    }

    // ---- fly：1.0s 贝塞尔；1.2s 移除 ----
    if (state.flights.length) {
      const keep = [];
      for (const f of state.flights) {
        const elapsed = (t - f.startedAt) / 1000;
        const t01 = clamp01(elapsed / f.duration);
        if (!f.hidden) setTransform(f.el, bezierPoint(f.start, f.curve, f.end, t01));
        // t>=1 后球隐藏，但 ExpBallTrail 已停更 → 拖尾冻结在最后一帧位置，直到 1.2s Destroy。
        const e = Math.min(elapsed, f.duration);
        for (let i = 0; i < f.trails.length; i++) {
          const ti = clamp01((e - FLY.trailLags[i]) / f.duration);
          const p = bezierPoint(f.start, f.curve, f.end, ti);
          const tr = f.trails[i];
          setTransform(tr, p);
          const col = FLY.trailColors[i];
          tr.style.background = 'radial-gradient(circle, ' + rgba(col, 1) + ' 0%, ' + rgba(col, 0.55) + ' 42%, ' + rgba(col, 0) + ' 72%)';
          tr.style.opacity = FLY.trailAlphas[i].toFixed(3);
        }
        if (elapsed >= f.duration && !f.hidden) {
          // ExperienceBezierObj.Update：t>=1 → SetActive(false)（球消失；拖尾由 sibling 保留到 Destroy）。
          f.hidden = true;
          f.el.style.visibility = 'hidden';
        }
        if (elapsed >= f.destroyDelay) {
          removeFlight(f);
        } else {
          keep.push(f);
          busy = true;
        }
      }
      state.flights = keep;
    }

    // ---- award flights：1.0s，到点停在落点 ----
    if (state.awards.length) {
      pruneAwards();
      for (const f of state.awards) {
        if (f.done) continue;
        const elapsed = (t - f.startedAt) / 1000;
        const t01 = clamp01(elapsed / f.duration);
        setTransform(f.el, bezierPoint(f.start, f.curve, f.end, t01));
        if (elapsed >= f.duration) {
          f.done = true;
          if (f.el._fxFlight) f.el._fxFlight.done = true;
        } else {
          busy = true;
        }
      }
    }

    if (busy) state.raf = raf(tick);
  }

  /** 测试/调试快照（只读）：当前活跃动效的参数与进度。 */
  function debugState() {
    const t = now();
    const screen = strengthenScreen();
    const screenRect = screen ? screen.getBoundingClientRect() : null;
    return {
      screen: screenRect ? { width: screenRect.width, height: screenRect.height } : null,
      absorb: state.absorb ? {
        elapsed: (t - state.absorb.startedAt) / 1000,
        duration: state.absorb.duration,
        channels: ABSORB.channels.map((_, i) => absorbFrame(i, (t - state.absorb.startedAt) / 1000)),
      } : null,
      flights: state.flights.map((f) => ({
        elapsed: (t - f.startedAt) / 1000,
        duration: f.duration,
        start: f.start, curve: f.curve, end: f.end,
        hidden: !!f.hidden,
      })),
      awards: state.awards.map((f) => ({
        ballId: f.ballId,
        elapsed: (t - f.startedAt) / 1000,
        duration: f.duration,
        done: !!f.done,
        start: f.start, curve: f.curve, end: f.end,
      })),
    };
  }

  window.StrengthenFx = {
    ABSORB,
    FLY,
    AWARD,
    FLOAT,
    clamp01,
    piecewise,
    bezier2,
    bezierPoint,
    absorbFrame,
    randomCurve,
    flyControl,
    awardControl,
    awardPulse,
    floatPhase,
    floatOffset,
    awardFlightPath,
    playAbsorb,
    playFly,
    startAwardFlight,
    reset,
    debugState,
  };
})();
