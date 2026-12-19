/**
 * 属性分配页（PropertyPage）Preact 组件（ADR-0092 / Phase P2）。
 *
 * 状态仍由 web/app/play.js 的 PropertyController 逻辑管理，本组件只负责声明式渲染：
 *   - 保持既有 DOM 契约：#points / #attr-list .attr-row[data-k] /
 *     button[data-d="-1"|"1"] / [data-val] / #talent-preview .talent-card /
 *     #btn-roll / #btn-attrs-ok / #btn-attrs-back；
 *   - +/- 长按连发（ButtonLongPress）：按住 600ms 后每 70ms 重复，与 play.js 原常量一致；
 *   - 文本由 Preact 自动转义；不依赖 JSX/构建链。
 */
(() => {
  const UI = window.IsekaiUI || {};
  const { Preact, html, hooks } = UI;
  if (!Preact || !html || !hooks || typeof hooks.useRef !== 'function') {
    window.IsekaiUI = Object.assign(UI, { createAttrsScreen: null, AttrsScreen: null, AttrRow: null, AttrButton: null });
    return;
  }
  const { useRef, useEffect } = hooks;
  const TalentCard = UI.TalentCard;
  const HOLD_MS = 600;     // ButtonLongPress.holdTime = 0.6f
  const REPEAT_MS = 70;    // PropertyController.REPEAT_INTERVAL = 0.07f

  function AttrButton(props) {
    const { attrKey, delta, disabled, onStep } = props;
    const holdTimer = useRef(null);
    const repeatTimer = useRef(null);
    const didLong = useRef(false);
    const latest = useRef({ onStep, disabled });
    latest.current = { onStep, disabled };

    const stop = () => {
      if (holdTimer.current !== null) {
        clearTimeout(holdTimer.current);
        holdTimer.current = null;
      }
      if (repeatTimer.current !== null) {
        clearInterval(repeatTimer.current);
        repeatTimer.current = null;
      }
    };
    useEffect(() => () => stop(), []);

    const onPointerDown = (ev) => {
      if (ev.button !== undefined && ev.button !== 0) return;
      didLong.current = false;
      stop();
      holdTimer.current = setTimeout(() => {
        holdTimer.current = null;
        didLong.current = true;
        if (!latest.current.disabled && latest.current.onStep) latest.current.onStep(attrKey, delta);
        repeatTimer.current = setInterval(() => {
          if (!latest.current.disabled && latest.current.onStep) latest.current.onStep(attrKey, delta);
        }, REPEAT_MS);
      }, HOLD_MS);
    };
    const onClick = () => {
      if (didLong.current) {
        didLong.current = false;
        return;
      }
      if (!disabled && onStep) onStep(attrKey, delta);
    };

    return html`<button
      type="button"
      data-k=${attrKey}
      data-d=${String(delta)}
      disabled=${!!disabled}
      onPointerDown=${onPointerDown}
      onPointerUp=${stop}
      onPointerLeave=${stop}
      onPointerCancel=${stop}
      onClick=${onClick}
    >${delta >= 1 ? '＋' : '−'}</button>`;
  }

  function AttrRow(props) {
    const { attr, value, minusDisabled, plusDisabled, onStep } = props;
    return html`<div class=${'attr-row attr-' + attr.key + (attr.generic ? ' is-generic' : '')} data-k=${attr.key}>
      <span class="name">${attr.label}</span>
      <${AttrButton} attrKey=${attr.key} delta=${-1} disabled=${minusDisabled} onStep=${onStep} />
      <span class="val" data-val=${attr.key}>${String(value)}</span>
      <${AttrButton} attrKey=${attr.key} delta=${1} disabled=${plusDisabled} onStep=${onStep} />
    </div>`;
  }

  function AttrsScreen(props) {
    const rows = props.rows || [];
    const chosenTalents = props.chosenTalents || [];
    const preview = chosenTalents.length
      ? chosenTalents.map((t) => {
        const rarity = Math.max(0, Math.min(3, Math.trunc(Number(t.rarity != null ? t.rarity : t.weight) || 0)));
        const name = t.name || '';
        const content = t.content || '';
        if (TalentCard) {
          return html`<${TalentCard}
            key=${String(t.id)}
            talent=${{ id: t.id, name, content, rarity, weight: rarity }}
            selected=${false}
            interactive=${false}
          />`;
        }
        const label = content ? name + '(' + content + ')' : name;
        return html`<div class="talent-card rarity-${rarity}" key=${String(t.id)} data-talent-id=${String(t.id)} data-rarity=${String(rarity)} aria-label=${label}>
          <span class="talent-line"><b class="talent-name">${name}</b><span class="talent-desc">${content}</span></span>
        </div>`;
      })
      : html`<div class="talent-chip">未选择天赋</div>`;
    const canSubmit = props.canSubmit === true && Number(props.points) === 0;
    return html`<${Preact.Fragment}>
      <div class="stars"></div>
      <h2 class="title-bar">属性分配</h2>
      <div class="attr-head">
        <span>可用属性：<b id="points">${String(props.points == null ? 0 : props.points)}</b></span>
        <button class="btn small" id="btn-roll" type="button" onClick=${() => { if (props.onRoll) props.onRoll(); }}>随机分配</button>
      </div>
      <div class="attr-list" id="attr-list">
        ${rows.map((row) => html`<${AttrRow}
          key=${row.key}
          attr=${{ key: row.key, label: row.label, generic: !!row.generic }}
          value=${row.value}
          minusDisabled=${row.minusDisabled}
          plusDisabled=${row.plusDisabled}
          onStep=${props.onStep}
        />`)}
      </div>
      <div class="talents-preview" id="talent-preview">${preview}</div>
      <div class="play-footer">
        <button class="btn primary" id="btn-attrs-ok" type="button" disabled=${!canSubmit}
          title=${canSubmit ? undefined : '请先分配完所有可用属性'}
          onClick=${() => { if (props.onOk) props.onOk(); }}>进入转生</button>
        <button class="btn small ghost" id="btn-attrs-back" type="button" onClick=${() => { if (props.onBack) props.onBack(); }}>返回天赋</button>
      </div>
    </${Preact.Fragment}>`;
  }

  function createAttrsScreen(root, handlers, initialProps) {
    if (!root || !Preact) return null;
    const callbacks = handlers || {};
    const bound = { onStep: callbacks.onStep, onRoll: callbacks.onRoll, onOk: callbacks.onOk, onBack: callbacks.onBack };
    let stateProps = Object.assign({
      rows: (initialProps && initialProps.rows) || [],
      points: (initialProps && initialProps.points) || 0,
      chosenTalents: (initialProps && initialProps.chosenTalents) || [],
      canSubmit: false,
    }, initialProps || {});
    function paint() {
      Preact.render(html`<${AttrsScreen} ...${stateProps} ...${bound} />`, root);
    }
    function update(next) {
      stateProps = Object.assign({}, stateProps, next || {});
      paint();
    }
    paint();
    return { root, update, unmount() { Preact.render(null, root); } };
  }

  window.IsekaiUI = Object.assign(UI, { AttrsScreen, AttrRow, AttrButton, createAttrsScreen });
})();
