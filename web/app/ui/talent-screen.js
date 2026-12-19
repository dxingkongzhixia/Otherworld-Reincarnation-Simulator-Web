/**
 * 天赋选择页（TalentPage）Preact 组件（ADR-0091 / Phase P1）。
 *
 * 状态仍由 web/app/play.js 的 TalentController 逻辑管理，本组件只负责声明式渲染：
 *   - 保持既有 DOM 契约：#talent-status / #talent-list .talent-card /
 *     #btn-talent-reroll / #btn-talent-all / #btn-talent-submit / #btn-talent-back；
 *   - 卡片扫光变量 --shine-offset 由 ref 回调写入（TalentShine）；
 *   - 文本由 Preact 自动转义；不依赖 JSX/构建链（htm 模板字面量）。
 */
(() => {
  const UI = window.IsekaiUI || {};
  const { Preact, html } = UI;
  if (!Preact || !html) {
    window.IsekaiUI = Object.assign(UI, { createTalentScreen: null, TalentScreen: null, TalentCard: null });
    return;
  }

  function talentRarity(talent) {
    const w = Math.trunc(Number(talent && talent.weight) || 0);
    return Math.max(0, Math.min(3, w));
  }

  function TalentCard(props) {
    const { talent, selected, offset, onToggle, interactive } = props;
    // 原版 TalentData.rarity = clamp(weight, 0, 3)，对应 Border_1..4；
    // 选中态用 Border_selsected，且 title = display_name = name(content)。
    const rarity = Math.max(0, Math.min(3, Math.trunc(Number(talent.rarity != null ? talent.rarity : talentRarity(talent)) || 0)));
    const name = (talent && talent.name) || '';
    const content = (talent && talent.content) || '';
    const label = content ? name + '(' + content + ')' : name;
    const cls = 'talent-card rarity-' + rarity + (selected ? ' selected' : '') + (label.length >= 24 ? ' is-long' : '');
    if (interactive === false) {
      // 属性页已选天赋摘要：同一套稀有度卡美术，但不可点击/不可聚焦。
      return html`<div
        class=${cls}
        data-talent-id=${String(talent.id)}
        data-rarity=${String(rarity)}
        aria-label=${label}
        ref=${(el) => { if (el) el.style.setProperty('--shine-offset', String(offset == null ? 0 : offset)); }}
      >
        <span class="talent-line"><b class="talent-name">${name}</b><span class="talent-desc">${content}</span></span>
      </div>`;
    }
    return html`<button
      type="button"
      class=${cls}
      data-talent-id=${String(talent.id)}
      data-rarity=${String(rarity)}
      aria-label=${label}
      aria-pressed=${selected ? 'true' : 'false'}
      ref=${(el) => { if (el) el.style.setProperty('--shine-offset', String(offset == null ? 0 : offset)); }}
      onClick=${() => { if (onToggle) onToggle(talent); }}
    >
      <span class="talent-line"><b class="talent-name">${name}</b><span class="talent-desc">${content}</span></span>
    </button>`;
  }

  function TalentScreen(props) {
    const shownTalents = props.shownTalents || [];
    const chosenIds = props.chosenIds || [];
    const offsets = props.offsets || {};
    const chosen = new Set(chosenIds.map((id) => Number(id)));
    return html`<${Preact.Fragment}>
      <div class="stars"></div>
      <button class="btn small ghost" id="btn-talent-back" type="button" aria-label="返回"
        onClick=${() => { if (props.onBack) props.onBack(); }}>返回</button>
      <h2 class="title-bar">选择天赋</h2>
      <p class="talent-status" id="talent-status" aria-live="polite">${props.statusText || ''}</p>
      <div class="talent-list" id="talent-list">
        ${shownTalents.map((t) => html`<${TalentCard}
          key=${String(t.id)}
          talent=${t}
          selected=${chosen.has(Number(t.id))}
          offset=${offsets[String(t.id)]}
          onToggle=${props.onToggle}
        />`)}
      </div>
      <div class="play-footer">
        <button class="btn small" id="btn-talent-all" type="button" aria-label="获取所有天赋"
          onClick=${() => { if (props.onAll) props.onAll(); }}>全都要</button>
        <button class="btn small" id="btn-talent-reroll" type="button" aria-label="刷新天赋"
          onClick=${() => { if (props.onReroll) props.onReroll(); }}>重抽</button>
        <button class="btn primary" id="btn-talent-submit" type="button" aria-label="确认选择" disabled=${!props.canSubmit}
          onClick=${() => { if (props.onSubmit) props.onSubmit(); }}>确认选择</button>
      </div>
    </${Preact.Fragment}>`;
  }

  /**
   * 挂载天赋页组件并返回 { update(props), unmount() }。
   * 事件回调在创建时固定注入，后续 update 只更新数据（shownTalents/chosenIds/statusText/canSubmit/offsets）。
   */
  function createTalentScreen(root, handlers) {
    if (!root || !Preact) return null;
    const callbacks = handlers || {};
    let stateProps = {
      shownTalents: [],
      chosenIds: [],
      statusText: '',
      canSubmit: false,
      offsets: {},
    };
    const bound = {
      onToggle: callbacks.onToggle,
      onReroll: callbacks.onReroll,
      onAll: callbacks.onAll,
      onSubmit: callbacks.onSubmit,
      onBack: callbacks.onBack,
    };
    function paint() {
      Preact.render(html`<${TalentScreen} ...${stateProps} ...${bound} />`, root);
    }
    function update(next) {
      stateProps = Object.assign({}, stateProps, next || {});
      paint();
    }
    paint();
    return {
      root,
      update,
      unmount() { Preact.render(null, root); },
    };
  }

  window.IsekaiUI = Object.assign(UI, { TalentScreen, TalentCard, createTalentScreen });
})();
