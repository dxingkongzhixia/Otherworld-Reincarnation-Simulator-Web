/**
 * 游玩页（PlayingPage）外壳 + HUD + 底部按钮 + 结算页（EndView）Preact 组件
 * （ADR-0095 / Phase P4a）。
 *
 * 边界说明：
 *   - #screen-play 外壳、.age-line、#hud 属性格及底部按钮由 Preact 渲染；
 *   - #log 保持空子节点的“非托管容器”，SimpleBar 包裹层 / 事件行卡 / 行内选项仍由
 *     web/app/play.js 的 appendEventRow/renderCurrent 命令式管理（保证 SimpleBar 与行裁剪逻辑稳定）；
 *   - #choices 不再由组件渲染，由 play.js choicesBox() 按需创建并插入当前行 .row-choice-slot；
 *   - #screen-death 结算页由 DeathScreen 组件渲染（摘要、分享状态、分享/再次转生按钮）；
 *   - 文本由 Preact 自动转义；不依赖 JSX/构建链。
 */
(() => {
  const UI = window.IsekaiUI || {};
  const { Preact, html } = UI;
  if (!Preact || !html) {
    window.IsekaiUI = Object.assign(UI, {
      createPlayScreen: null, PlayScreen: null, createDeathScreen: null, DeathScreen: null,
    });
    return;
  }

  function PlayScreen(props) {
    const attrs = props.attrs || [];
    const resources = props.resources || [];
    return html`<${Preact.Fragment}>
      <div class="age-line">
        <span>年龄 <b>${String(props.year == null ? 0 : props.year)}</b> 岁</span>
        <span class="spacer"></span>
        <span>${String(props.worldName || '')} · 第 ${String(props.eventsPlayed == null ? 0 : props.eventsPlayed)} 条事件</span>
      </div>
      <header class="hud" id="hud">
        ${attrs.map((a) => {
          const change = props.hudChanges?.[a.key];
          return html`<div class=${'cell attr-' + a.key + (a.generic ? ' is-generic' : '')} key=${a.key}>
            ${a.label}<b>${String(a.value == null ? 0 : a.value)}</b>
            ${change ? html`<span key=${props.hudChangeSeq} class=${'hud-change' + (change < 0 ? ' is-loss' : '')}
              aria-hidden="true">${change > 0 ? '+' + change : String(change)}</span>` : null}
          </div>`;
        })}
        ${resources.map((r) => html`<div class=${'cell resource-' + r.key + ' is-generic'} key=${'res-' + r.key}>${r.label}<b>${String(r.value == null ? 0 : r.value)}</b></div>`)}
      </header>
      <div class="log" id="log" data-scrollbar-enhance="life-log" aria-label="人生经历"
        onClick=${(event) => {
          if (props.tapToProceed && !props.proceedDisabled && props.onProceed &&
              !event.target.closest('button, a, .simplebar-track') && !window.getSelection()?.toString()) {
            props.onProceed();
          }
        }}></div>
      <div class="play-footer">
        <button class="btn" id="btn-proceed" type="button" disabled=${!!props.proceedDisabled}
          onClick=${() => { if (props.onProceed) props.onProceed(); }}>继续</button>
        <button class="btn" id="btn-exit-world" type="button" onClick=${props.onExit}>保存退出</button>
        <button class="btn small ghost" id="btn-giveup" type="button"
          onClick=${() => { if (props.onGiveUp) props.onGiveUp(); }}>重开</button>
      </div>
    </${Preact.Fragment}>`;
  }

  function createPlayScreen(root, handlers, initialProps) {
    if (!root || !Preact) return null;
    const callbacks = handlers || {};
    const bound = { onProceed: callbacks.onProceed, onExit: callbacks.onExit, onGiveUp: callbacks.onGiveUp };
    let stateProps = Object.assign({
      year: 0, eventsPlayed: 0, worldName: '', attrs: [], resources: [], proceedDisabled: false,
    }, initialProps || {});
    function paint() {
      Preact.render(html`<${PlayScreen} ...${stateProps} ...${bound} />`, root);
    }
    function update(next) {
      stateProps = Object.assign({}, stateProps, next || {});
      paint();
    }
    paint();
    return { root, update, unmount() { Preact.render(null, root); } };
  }

  function DeathScreen(props) {
    const onShare = props.onShare;
    const onAgain = props.onAgain;
    return html`<${Preact.Fragment}>
      <div class="stars"></div>
      <h2 class="title-bar" tabindex="-1">这一世结束了</h2>
      <div class="panel" id="death-summary">
        <p class="death-age-summary">享年 <b>${String(props.year == null ? 0 : props.year)}</b> 岁（${String(props.reason || '终')}）</p>
        <p class="death-last-event">${String(props.lastContent || '')}</p>
        <p>${String(props.attrText || '')}</p>
        <p>天赋：<b>${String(props.talents || '无')}</b></p>
        <p>经历事件 <b>${String(props.eventsPlayed == null ? 0 : props.eventsPlayed)}</b> 条 · 种子 ${String(props.seed == null ? 0 : props.seed)}</p>
      </div>
      <p class="death-reward" id="death-reward" role="status">${String(props.rewardText || '')}</p>
      <div class="death-actions">
        <button class="btn" id="btn-share" type="button"
          onClick=${() => { if (onShare) onShare(); }}>分享这一世</button>
        <button class="btn primary" id="btn-again" type="button"
          onClick=${() => { if (onAgain) onAgain(); }}>再次转生</button>
      </div>
      <p class="death-share-status" id="death-share-status" role="status">${String(props.shareStatus || '')}</p>
    </${Preact.Fragment}>`;
  }

  function createDeathScreen(root, handlers, initialProps) {
    if (!root || !Preact) return null;
    const callbacks = handlers || {};
    const bound = { onShare: callbacks.onShare, onAgain: callbacks.onAgain };
    let stateProps = Object.assign({
      lastContent: '', year: 0, reason: '终', attrText: '', talents: '无', eventsPlayed: 0, seed: 0,
      rewardText: '', shareStatus: '',
    }, initialProps || {});
    function paint() {
      Preact.render(html`<${DeathScreen} ...${stateProps} ...${bound} />`, root);
    }
    function update(next) {
      stateProps = Object.assign({}, stateProps, next || {});
      paint();
    }
    paint();
    return { root, update, unmount() { Preact.render(null, root); } };
  }

  window.IsekaiUI = Object.assign(UI, { PlayScreen, DeathScreen, createPlayScreen, createDeathScreen });
})();
