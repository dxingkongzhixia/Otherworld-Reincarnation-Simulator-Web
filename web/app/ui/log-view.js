/**
 * 游玩页事件日志行卡与行内选项（PlayingPage Log/Choice）Preact 组件（ADR-0096 / Phase P4b）。
 *
 * 挂载点：由 web/app/play.js 在 SimpleBar 的内容元素（.simplebar-content）内创建 Preact root，
 * 事件行直接作为 Preact 管理的子节点渲染；SimpleBar 只负责外层滚动容器，不会改写行内容。
 * 保留既有 DOM 契约：
 *   article.entry.event-row(.fresh/.is-current)[data-event-id]
 *     > .row-age (.age「N岁：」) + .row-body
 *       > .row-content / .entry.delta / .row-choice-slot > #choices.choices.in-row > button.btn
 *         / .row-chosen[hidden]
 *     > .row-author-bar（仅作者非空）
 *       > .author-toggle[aria-expanded] > .row-triangle[aria-hidden] + .row-author-panel[hidden]
 *   作者开关是行底部居中的小三角（点击展开/收起隐藏的作者、赞、踩），与 APK add_author_toggle 一致。
 * 作者面板开关为行内局部状态（useState），文本全部由 Preact 转义。
 */
(() => {
  const UI = window.IsekaiUI || {};
  const { Preact, html, hooks } = UI;
  if (!Preact || !html || !hooks || typeof hooks.useState !== 'function') {
    window.IsekaiUI = Object.assign(UI, { createLogView: null, LogView: null, LogRow: null });
    return;
  }
  const { useState } = hooks;

  function AuthorBar(props) {
    const [open, setOpen] = useState(false);
    return html`<div class="row-author-bar">
      <button type="button" class="author-toggle" aria-expanded=${open ? 'true' : 'false'}
        aria-label="作者信息" title="作者信息"
        onClick=${(ev) => { if (ev && ev.stopPropagation) ev.stopPropagation(); setOpen(!open); }}>
        <span class="row-triangle" aria-hidden="true"></span>
      </button>
      <div class="row-author-panel" hidden=${!open}>${String(props.text || '')}</div>
    </div>`;
  }

  function LogRow(props) {
    const row = props.row;
    const isCurrent = !!row.key && row.key === props.currentKey;
    const choices = (props.choices && props.choices.rowKey === row.key) ? (props.choices.options || []) : [];
    return html`<article
      class=${'entry event-row fresh' + (isCurrent ? ' is-current' : '')}
      data-event-id=${String(row.eventId)}
      key=${row.key}
    >
      <div class="row-age">${row.year === null || row.year === undefined
        ? null
        : html`<span class="age">${String(row.year)}岁：</span>`}</div>
      <div class="row-body">
        <div class="row-content">${String(row.content == null ? '' : row.content)}</div>
        ${row.delta ? html`<div class="entry delta">${String(row.delta)}</div>` : null}
        <div class="row-choice-slot">${choices.length
          ? html`<div class="choices in-row" id="choices">${choices.map((c, i) => html`<button
              class="btn" type="button" key=${String(i)}
              onClick=${(ev) => {
                if (ev && ev.stopPropagation) ev.stopPropagation();
                if (props.onChoose) props.onChoose(row.key, c.yes, c.text);
              }}>${String(c.text || '')}</button>`)}</div>`
          : null}</div>
        <div class="row-chosen" hidden=${!row.chosen}>${String(row.chosen || '')}</div>
      </div>
      ${row.author ? html`<${AuthorBar} text=${row.author} />` : null}
    </article>`;
  }

  function LogView(props) {
    const rows = props.rows || [];
    return html`<${Preact.Fragment}>
      ${rows.map((row) => html`<${LogRow}
        key=${row.key}
        row=${row}
        currentKey=${props.currentKey}
        choices=${props.choices}
        onChoose=${props.onChoose}
      />`)}
    </${Preact.Fragment}>`;
  }

  function createLogView(root, handlers) {
    if (!root || !Preact) return null;
    const callbacks = handlers || {};
    const bound = { onChoose: callbacks.onChoose };
    let stateProps = { rows: [], currentKey: null, choices: null };
    function paint() {
      Preact.render(html`<${LogView} ...${stateProps} ...${bound} />`, root);
    }
    function update(next) {
      stateProps = Object.assign({}, stateProps, next || {});
      paint();
    }
    paint();
    return { root, update, unmount() { Preact.render(null, root); } };
  }

  window.IsekaiUI = Object.assign(UI, { LogView, LogRow, createLogView });
})();
