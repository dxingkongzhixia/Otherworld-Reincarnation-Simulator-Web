/**
 * 灵魂强化页（SoulStrengthenPage）Preact 组件（ADR-0093 / Phase P3a）。
 *
 * 状态/业务逻辑仍由 web/app/meta-ui.js 的 SoulStrengthenController 逻辑管理，本组件负责声明式渲染：
 *   - 保持既有 DOM 契约：#st-level/#st-unexp/#st-progress/#st-progress-bar/#st-points/#st-reset、
 *     #award-panel/#award-status/#award-stage/#btn-award-start、#btn-upgrade、#st-reset-tip、
 *     #st-attrs .attr-row.st-attr-row.st-<field> button[data-f]、.attr-plus、
 *     #btn-st-reset/#btn-st-back、#st-fly-layer；
 *   - #award-stage 与 #st-fly-layer 为“非托管容器”：Preact 不渲染子节点，留给经验雨/FX 命令式追加；
 *   - #btn-upgrade 长按（ButtonLongPress）：600ms 后每 40ms 连发，单点/长按语义与原版一致；
 *   - 文本由 Preact 自动转义；不依赖 JSX/构建链。
 */
(() => {
  const UI = window.IsekaiUI || {};
  const { Preact, html, hooks } = UI;
  if (!Preact || !html || !hooks || typeof hooks.useRef !== 'function') {
    window.IsekaiUI = Object.assign(UI, { createStrengthenScreen: null, StrengthenScreen: null });
    return;
  }
  const { useRef, useEffect } = hooks;
  const HOLD_MS = 600;     // ButtonLongPress.holdTime = 0.6f
  const REPEAT_MS = 40;    // SoulStrengthenController.REPEAT_INTERVAL = 0.04f

  function UpgradeButton(props) {
    const onTick = props.onTick;
    const holdTimer = useRef(null);
    const repeatTimer = useRef(null);
    const pressed = useRef(false);
    const held = useRef(false);
    const suppressClick = useRef(false);
    const latest = useRef(onTick);
    latest.current = onTick;

    const stopTimers = () => {
      if (holdTimer.current !== null) { clearTimeout(holdTimer.current); holdTimer.current = null; }
      if (repeatTimer.current !== null) { clearInterval(repeatTimer.current); repeatTimer.current = null; }
    };
    useEffect(() => () => stopTimers(), []);

    const suppressNextClick = () => {
      suppressClick.current = true;
      setTimeout(() => { suppressClick.current = false; }, 0);
    };
    const onPointerDown = (ev) => {
      if (ev.pointerType === 'mouse' && ev.button !== 0) return;
      stopTimers();
      pressed.current = true;
      held.current = false;
      suppressClick.current = false;
      holdTimer.current = setTimeout(() => {
        holdTimer.current = null;
        if (!pressed.current) return;
        held.current = true;
        repeatTimer.current = setInterval(() => {
          const keep = latest.current ? latest.current(true) : false;
          if (keep === false) stopTimers();
        }, REPEAT_MS);
      }, HOLD_MS);
    };
    const onPointerUp = () => {
      if (!pressed.current) return;
      pressed.current = false;
      const wasHeld = held.current;
      stopTimers();
      if (!wasHeld && latest.current) latest.current(false);
      suppressNextClick();
    };
    const cancelPress = () => {
      if (!pressed.current && holdTimer.current === null && repeatTimer.current === null) return;
      pressed.current = false;
      stopTimers();
      suppressNextClick();
    };
    const onClick = () => {
      if (suppressClick.current) { suppressClick.current = false; return; }
      if (latest.current) latest.current(false);
    };

    return html`<button
      class="btn primary"
      id="btn-upgrade"
      type="button"
      onPointerDown=${onPointerDown}
      onPointerUp=${onPointerUp}
      onPointerLeave=${cancelPress}
      onPointerCancel=${cancelPress}
      onClick=${onClick}
    >升级灵魂</button>`;
  }

  function StrengthenScreen(props) {
    const rows = props.rows || [];
    const awardVisible = !!props.awardVisible;
    return html`<${Preact.Fragment}>
      <div class="stars"></div>
      <div class="st-scene">
        <header class="st-top">
          <button class="btn ghost st-back" id="btn-st-back" type="button"
            onClick=${() => { if (props.onBack) props.onBack(); }}>返回</button>
          <div class="st-heading">
            <h2 class="title-bar">灵魂强化</h2>
            <div class="st-top-line" aria-hidden="true"></div>
          </div>
          <div class="st-currency">
            <div class="meta-row st-unexp-row"><span>灵元</span><b id="st-unexp">${String(props.unexp == null ? 0 : props.unexp)}</b></div>
            <div class="meta-row st-points-row"><span>可用属性点</span><b id="st-points">${String(props.points == null ? 0 : props.points)}</b></div>
          </div>
        </header>
        <div class="st-arena">
          <div class="st-figure" aria-hidden="true">
            <img src="assets/l159/BodyIm.png" alt="" />
          </div>
          <div class="st-level-row meta-row" aria-live="polite" aria-atomic="true">
            <span>等级</span><b id="st-level">${String(props.level == null ? 0 : props.level)}</b>
          </div>
          <div class="attr-list" id="st-attrs">
            ${rows.map((row) => html`<div class=${'attr-row st-attr-row st-' + row.field} data-f=${row.field} key=${row.field}>
              <span class="name">${row.label}</span>
              <span class="val">${String(row.value)}</span>
              <button data-f=${row.field} type="button" disabled=${!!row.disabled}
                aria-label=${'给' + row.label + '加一点'}
                onClick=${() => { if (props.onAddPoint) props.onAddPoint(row.field); }}>
                <span class="attr-plus"
                  ref=${(el) => {
                    if (!el) return;
                    if (row.floatAmp != null) el.style.setProperty('--st-float-amp', row.floatAmp + 'px');
                    if (row.floatDur != null) el.style.setProperty('--st-float-dur', row.floatDur + 's');
                  }}>＋</span>
              </button>
            </div>`)}
          </div>
        </div>
        <div class="st-side">
          <div class="st-progress">
            <div class="meta-row st-progress-row"><span>本级进度</span><b id="st-progress">${String(props.progressText || '0 / 100')}</b></div>
            <progress class="progress-bar" id="st-progress-bar" max=${props.progressMax == null ? 100 : props.progressMax} value=${props.progressValue == null ? 0 : props.progressValue} aria-label="本级经验进度"></progress>
            <div class="st-reset-line">
              <div class="meta-row st-reset-row"><span>重置次数</span><b id="st-reset">${String(props.reset == null ? 0 : props.reset)}</b></div>
              <p class="reset-tip" id="st-reset-tip">${String(props.resetTip || '每天回复一点')}</p>
            </div>
          </div>
          <div class="st-actions play-footer">
            <${UpgradeButton} onTick=${props.onUpgradeTick} />
            <button class="btn" id="btn-st-reset" type="button"
              onClick=${() => { if (props.onReset) props.onReset(); }}>重置属性点</button>
          </div>
          <div class="award-panel" id="award-panel" hidden=${!awardVisible}>
            <div class="award-head"><span>机缘</span><span id="award-status">${String(props.awardStatus || '待收集')}</span></div>
            <div class="award-stage" id="award-stage" aria-label="机缘奖励球"></div>
            <button class="btn primary" id="btn-award-start" type="button" hidden=${!!props.awardStartHidden}
              onClick=${() => { if (props.onAwardStart) props.onAwardStart(); }}>${String(props.awardStartText || '开始收集')}</button>
          </div>
        </div>
      </div>
      <div class="st-fly-layer" id="st-fly-layer" aria-hidden="true"></div>
    </${Preact.Fragment}>`;
  }

  function createStrengthenScreen(root, handlers, initialProps) {
    if (!root || !Preact) return null;
    const callbacks = handlers || {};
    const bound = {
      onUpgradeTick: callbacks.onUpgradeTick,
      onAddPoint: callbacks.onAddPoint,
      onAwardStart: callbacks.onAwardStart,
      onReset: callbacks.onReset,
      onBack: callbacks.onBack,
    };
    let stateProps = Object.assign({ rows: [] }, initialProps || {});
    function paint() {
      Preact.render(html`<${StrengthenScreen} ...${stateProps} ...${bound} />`, root);
    }
    function update(next) {
      stateProps = Object.assign({}, stateProps, next || {});
      paint();
    }
    paint();
    return { root, update, unmount() { Preact.render(null, root); } };
  }

  window.IsekaiUI = Object.assign(UI, { StrengthenScreen, UpgradeButton, createStrengthenScreen });
})();
