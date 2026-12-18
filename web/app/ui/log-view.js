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
 *       > .author-toggle[aria-expanded] > .row-triangle[aria-hidden]
 *       + .row-author-panel[hidden] > .author-name + .event-vote[data-vote=like|dislike] > .vote-count
 *   作者开关是行底部居中的小三角（点击展开/收起隐藏的作者、赞、踩），与 APK add_author_toggle 一致；
 *   赞/踩按钮通过 EventVotes 服务按 "<world>:<eventId>" 读取/提交，显示=事件基数+聚合增量；
 *   v6 起投票与统计存于 event_votes / event_stats 表（hosted 按 IP 每设备一票）。
 * 作者面板开关为行内局部状态（useState），文本全部由 Preact 转义。
 */
(() => {
  const UI = window.IsekaiUI || {};
  const { Preact, html, hooks } = UI;
  if (!Preact || !html || !hooks || typeof hooks.useState !== 'function') {
    window.IsekaiUI = Object.assign(UI, { createLogView: null, LogView: null, LogRow: null });
    return;
  }
  const { useState, useEffect } = hooks;

  function AuthorBar(props) {
    const [open, setOpen] = useState(false);
    const [stats, setStats] = useState(() => {
      const svc = window.EventVotes;
      return svc && svc.get
        ? svc.get(props.worldKey, props.eventId)
        : { likeDelta: 0, dislikeDelta: 0, myVote: 0 };
    });
    useEffect(() => {
      const svc = window.EventVotes;
      if (!svc || !svc.subscribe) return undefined;
      const unsubscribe = svc.subscribe(props.worldKey, props.eventId, (next) => setStats(next));
      if (svc.ensure) svc.ensure(props.worldKey, props.eventId);
      return unsubscribe;
    }, [props.worldKey, props.eventId]);
    const likeBase = Math.max(0, Math.trunc(Number(props.baseLike) || 0));
    const dislikeBase = Math.max(0, Math.trunc(Number(props.baseDislike) || 0));
    const likeDelta = Math.max(0, Math.trunc(Number(stats && stats.likeDelta) || 0));
    const dislikeDelta = Math.max(0, Math.trunc(Number(stats && stats.dislikeDelta) || 0));
    const myVote = stats && (stats.myVote === 1 || stats.myVote === -1) ? stats.myVote : 0;
    const likeCount = likeBase + likeDelta;
    const dislikeCount = dislikeBase + dislikeDelta;
    const castVote = (kind, ev) => {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      const svc = window.EventVotes;
      if (svc && svc.toggle) {
        svc.toggle(props.worldKey, props.eventId, kind).catch((error) => {
          if (typeof console !== 'undefined' && console.warn) console.warn('[event-vote] failed:', error && (error.message || error));
        });
      }
    };
    return html`<div class="row-author-bar">
      <button type="button" class="author-toggle" aria-expanded=${open ? 'true' : 'false'}
        aria-label="作者信息" title="作者信息"
        onClick=${(ev) => { if (ev && ev.stopPropagation) ev.stopPropagation(); setOpen(!open); }}>
        <span class="row-triangle" aria-hidden="true"></span>
      </button>
      <div class="row-author-panel" hidden=${!open}>
        <span class="author-name">${'作者：' + (props.authorName || '佚名')}</span>
        <span class="author-gap" aria-hidden="true">    </span>
        <button type="button" class=${'event-vote vote-like' + (myVote === 1 ? ' is-active' : '')}
          data-vote="like" aria-pressed=${myVote === 1 ? 'true' : 'false'} title="点赞"
          onClick=${(ev) => castVote('like', ev)}>赞 <span class="vote-count">${String(likeCount)}</span></button>
        <span class="author-gap" aria-hidden="true">    </span>
        <button type="button" class=${'event-vote vote-dislike' + (myVote === -1 ? ' is-active' : '')}
          data-vote="dislike" aria-pressed=${myVote === -1 ? 'true' : 'false'} title="点踩"
          onClick=${(ev) => castVote('dislike', ev)}>踩 <span class="vote-count">${String(dislikeCount)}</span></button>
      </div>
    </div>`;
  }

  function LogRow(props) {
    const row = props.row;
    const isCurrent = !!row.key && row.key === props.currentKey;
    const choices = (props.choices && props.choices.rowKey === row.key) ? (props.choices.options || []) : [];
    const authorName = row.authorName || row.author || '';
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
      ${authorName ? html`<${AuthorBar}
        worldKey=${row.worldKey || ''}
        eventId=${row.eventId || ''}
        authorName=${authorName}
        baseLike=${row.baseLike || 0}
        baseDislike=${row.baseDislike || 0}
      />` : null}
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
