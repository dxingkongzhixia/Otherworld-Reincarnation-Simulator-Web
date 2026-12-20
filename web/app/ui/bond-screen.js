/**
 * 灵魂羁绊页（SoulBondPage）Preact 组件（ADR-0094 / Phase P3b）。
 *
 * 状态/业务逻辑仍由 web/app/meta-ui.js 的 SoulBondController 逻辑管理，本组件负责声明式渲染：
 *   - 保持既有 DOM 契约：#bd-tab-sr/#bd-tab-ssr、.meta-panel 内 #bd-stage/#bd-avatar/#bd-rank/#bd-anim/
 *     #bd-currency/#bd-name/#bd-level/#bd-tier/#bd-progress/#bd-ssr/#bd-talents/#bd-hearts/#bd-heart-tips、
 *     #bd-lock/#bd-bonus/#bd-talk/#bd-talk-btn/#bd-gift-open/#bd-status/#btn-bd-back、
 *     #bd-gift-panel（#bd-gift-backdrop/#bd-gift-title/#bd-gift-count/#bd-gift-close/#bd-gift-status/#bd-gifts）；
 *   - #bd-stage 的 Spine canvas 由 SpineView 命令式追加（非托管子节点，Preact 更新保留）；
 *     `spineOn` 由 meta-ui 在 SpineView.mount 成功后同步，避免 Preact 重写 class 时丢失 spine-on；
 *   - #bd-gifts 作为非托管容器，礼物卡片由 meta-ui renderGiftGrid 命令式重建（拖拽委托不变）；
 *   - 对话文本 #bd-talk 通过 dangerouslySetInnerHTML 渲染 bondRichText 结果（彩色标签），hidden 由组件控制；
 *   - 文本由 Preact 自动转义；不依赖 JSX/构建链。
 */
(() => {
  const UI = window.IsekaiUI || {};
  const { Preact, html } = UI;
  if (!Preact || !html) {
    window.IsekaiUI = Object.assign(UI, { createBondScreen: null, BondScreen: null });
    return;
  }

  function BondScreen(props) {
    const bondRole = Number(props.bondRole) || 0;
    const unlocked = !!props.unlocked;
    const roleLevel = Number(props.roleLevel) || 0;
    const heartTip = props.heartTip == null ? -1 : Number(props.heartTip);
    const levels = props.heartLevels || [5, 15, 20];
    const tipTexts = props.heartTipTexts || [];
    const onTab = props.onTab;
    const onHeartTip = props.onHeartTip;
    const ssrText = '白洛竹 SSR' + (unlocked ? '' : ' 🔒');
    return html`<${Preact.Fragment}>
      <div class="stars"></div>
      <div class="bd-scene">
        <header class="bd-top">
          <button class="btn ghost bd-back" id="btn-bd-back" type="button" data-sfx="back"
            onClick=${() => { if (props.onBack) props.onBack(); }}>返回</button>
          <div class="bd-heading">
            <h2 class="title-bar">灵魂羁绊</h2>
            <div class="bd-top-line" aria-hidden="true"></div>
          </div>
          <div class="bd-currency-row">
            <span>灵元</span><b id="bd-currency">${String(props.currency == null ? 0 : props.currency)}</b>
          </div>
        </header>
        <div class="bond-tabs" role="tablist" aria-label="羁绊角色">
          <button class=${'btn small bond-tab bond-tab-sr' + (bondRole === 0 ? ' is-active' : '')}
            id="bd-tab-sr" data-role="0" role="tab" type="button"
            aria-label="白洛竹 SR"
            aria-selected=${bondRole === 0 ? 'true' : 'false'}
            onClick=${() => { if (onTab) onTab(0); }}>白洛竹 SR</button>
          <button class=${'btn small bond-tab bond-tab-ssr' + (bondRole === 1 ? ' is-active' : '') + (unlocked ? '' : ' is-locked')}
            id="bd-tab-ssr" data-role="1" role="tab" type="button"
            aria-label=${ssrText}
            aria-selected=${bondRole === 1 ? 'true' : 'false'}
            onClick=${() => { if (onTab) onTab(1); }}>${ssrText}</button>
        </div>
        <div class="panel meta-panel">
          <div class=${'bond-stage' + (props.spineOn ? ' spine-on' : '')} id="bd-stage">
            <img class="bond-avatar" id="bd-avatar" src="assets/l159/BaiLuozhu_SRP.png" alt=${props.avatarAlt || ''} />
            <img class="bond-rank" id="bd-rank" src=${props.rankSrc || 'assets/l159/BaiLuozhuSR.png'} alt=${props.rankAlt || ''} />
            <button class="btn small ghost bond-anim" id="bd-anim" type="button"
              onClick=${() => { if (props.onAnim) props.onAnim(); }}>换动作</button>
          </div>
          <div class="bond-info">
            <div class="meta-row bd-name-row"><span>角色</span><b id="bd-name">${String(props.nameText || '')}</b></div>
            <div class="bd-stat-grid">
              <div class="meta-row"><span>好感等级</span><b id="bd-level">${String(roleLevel)}</b></div>
              <div class="meta-row"><span>羁绊档位</span><b id="bd-tier">${String(props.tierText || '0（0）')}</b></div>
              <div class="meta-row"><span>下级进度</span><b id="bd-progress">${String(props.progressText || '0 / 0')}</b></div>
              <div class="meta-row"><span>SSR 解锁</span><b id="bd-ssr">${String(props.ssrText || '')}</b></div>
              <div class="meta-row bd-talents-row"><span>羁绊天赋</span><b id="bd-talents">${String(props.talentsText || '无')}</b></div>
            </div>
            <div class="bond-hearts" id="bd-hearts" aria-label="好感里程碑">
              ${levels.map((lv, index) => html`<button
                type="button"
                class=${'bond-heart' + (roleLevel >= Number(lv) ? ' is-on' : '') + (heartTip === index ? ' is-tip-open' : '')}
                data-level=${String(lv)}
                data-index=${String(index)}
                title=${tipTexts[index] || ''}
                aria-label=${tipTexts[index] || ''}
                aria-pressed=${heartTip === index ? 'true' : 'false'}
                onClick=${() => { if (onHeartTip) onHeartTip(index); }}
              >♥</button>`)}
            </div>
            <div class="bond-heart-tips" id="bd-heart-tips" aria-live="polite">
              ${levels.map((lv, index) => html`<span
                class=${'bond-heart-tip' + (roleLevel >= Number(lv) ? ' is-reached' : '')}
                data-index=${String(index)}
                hidden=${heartTip !== index}
              >${tipTexts[index] || ''}</span>`)}
            </div>
            <p class="bond-lock" id="bd-lock">${String(props.lockText || '')}</p>
            <p class="bonus-line bond-bonus" id="bd-bonus">${String(props.bonusText || '')}</p>
            <div class="bond-talk-row">
              <p class="bond-talk" id="bd-talk" hidden=${!props.talkVisible}
                dangerouslySetInnerHTML=${{ __html: props.talkHtml || '' }}></p>
              <div class="bond-talk-buttons">
                <button class="btn small ghost" id="bd-talk-btn" type="button"
                  onClick=${() => { if (props.onTalk) props.onTalk(); }}>聊天</button>
                <button class="btn small ghost" id="bd-gift-open" type="button"
                  aria-haspopup="dialog" aria-controls="bd-gift-panel"
                  onClick=${() => { if (props.onGiftOpen) props.onGiftOpen(); }}>送礼物</button>
              </div>
            </div>
            <p class="bond-status" id="bd-status" aria-live="polite">${String(props.statusText || '')}</p>
          </div>
        </div>
      </div>
      <div class="bond-gift-panel" id="bd-gift-panel" role="dialog" aria-modal="true"
        aria-labelledby="bd-gift-title" hidden=${!props.giftPanelOpen}>
        <button class="bond-gift-backdrop" id="bd-gift-backdrop" type="button" tabindex="-1"
          data-sfx="none" aria-label="关闭礼物面板"
          onClick=${() => { if (props.onGiftBackdrop) props.onGiftBackdrop(); }}></button>
        <div class="bond-gift-sheet">
          <div class="bond-gift-head">
            <div class="bond-gift-heading">
              <h3 class="bond-gift-title" id="bd-gift-title">点选礼物送给白洛竹，也可拖到她身上</h3>
              <p class="bond-gift-count" id="bd-gift-count">${String(props.giftCountText || '')}</p>
            </div>
            <button class="btn small ghost bond-gift-close" id="bd-gift-close" type="button"
              data-sfx="none" aria-label="关闭礼物面板"
              onClick=${() => { if (props.onGiftClose) props.onGiftClose(); }}>×</button>
          </div>
          <p class="bond-gift-status" id="bd-gift-status" aria-live="polite">${String(props.giftStatusText || '')}</p>
          <div class="talent-list bond-gift-grid" id="bd-gifts"></div>
        </div>
      </div>
    </${Preact.Fragment}>`;
  }

  function createBondScreen(root, handlers, initialProps) {
    if (!root || !Preact) return null;
    const callbacks = handlers || {};
    const bound = {
      onTab: callbacks.onTab,
      onHeartTip: callbacks.onHeartTip,
      onTalk: callbacks.onTalk,
      onGiftOpen: callbacks.onGiftOpen,
      onGiftClose: callbacks.onGiftClose,
      onGiftBackdrop: callbacks.onGiftBackdrop,
      onBack: callbacks.onBack,
      onAnim: callbacks.onAnim,
    };
    let stateProps = Object.assign({
      bondRole: 0,
      unlocked: false,
      roleLevel: 0,
      heartTip: -1,
      heartLevels: [5, 15, 20],
      heartTipTexts: [],
      currency: 0,
      talkVisible: false,
      talkHtml: '',
      statusText: '',
      giftStatusText: '',
      giftPanelOpen: false,
      spineOn: false,
    }, initialProps || {});
    function paint() {
      Preact.render(html`<${BondScreen} ...${stateProps} ...${bound} />`, root);
    }
    function update(next) {
      stateProps = Object.assign({}, stateProps, next || {});
      paint();
    }
    paint();
    return { root, update, unmount() { Preact.render(null, root); } };
  }

  window.IsekaiUI = Object.assign(UI, { BondScreen, createBondScreen });
})();
