(() => {
  const LogViewFactory = (window.IsekaiUI && window.IsekaiUI.createLogView) || null;
  const ROW_TRIM_THRESHOLD = 40;
  const ROW_TRIM_COUNT = 20;

  function create(options) {
    const opts = options || {};
    const state = opts.state || {};
    const $ = opts.$ || ((selector) => document.querySelector(selector));
    const escapeHtml = opts.escapeHtml || ((value) => String(value == null ? '' : value));
    const logViewFactory = opts.logViewFactory || LogViewFactory;
    const eventVotes = opts.eventVotes || window.EventVotes;
    const scrollbars = opts.scrollbars || window.AppScrollbars;
    const getWorld = opts.getWorld || (() => state.world);
    const getWorldKey = opts.getWorldKey || (() => state.worldKey || '');
    const onChoose = opts.onChoose || (() => {});

    let choicesEl = null;
    let logView = null;
    let rows = [];
    let rowSeq = 0;
    let currentKey = null;
    let choices = null;

    function entries(view) {
      const source = view && Array.isArray(view.log) ? view.log : [];
      return source.map((entry) => ({
        seq: entry.seq,
        id: entry.eventId,
        year: entry.year,
        content: entry.content == null ? '' : entry.content,
        delta: entry.delta == null ? '' : entry.delta,
        current: !!entry.current,
      }));
    }

    function currentEntry(view) {
      const list = entries(view || state.view);
      if (!list.length) return null;
      return list.find((entry) => entry.current) || list[list.length - 1];
    }

    function nextSeq(view) {
      const list = view ? entries(view) : entries(state.view);
      if (!list.length) return 0;
      const last = list[list.length - 1];
      const seq = Number(last.seq);
      return Number.isFinite(seq) ? seq + 1 : list.length;
    }

    function scroller() {
      const log = $('#log');
      if (!log) return null;
      const bar = log.__simpleBar;
      return bar && typeof bar.getScrollElement === 'function' ? bar.getScrollElement() : log;
    }

    function nearBottom() {
      const element = scroller();
      if (!element) return true;
      const gap = element.scrollHeight - element.scrollTop - element.clientHeight;
      return gap <= Math.max(64, element.clientHeight * 0.1);
    }

    function scrollToBottom() {
      const log = $('#log');
      if (!log) return;
      if (scrollbars) scrollbars.scrollToBottom(log);
      else log.scrollTop = log.scrollHeight;
      if (scrollbars) scrollbars.refresh(log);
    }

    function appendNode(node) {
      const log = $('#log');
      if (!log) return;
      if (scrollbars) scrollbars.append(log, node);
      else log.appendChild(node);
    }

    function ensureView() {
      if (!logViewFactory) return null;
      const log = $('#log');
      if (!log) return null;
      const root = scrollbars && scrollbars.contentElement ? scrollbars.contentElement(log) : log;
      if (!root) return null;
      if (logView && logView.root === root && root.isConnected) return logView;
      if (logView) {
        try { logView.unmount(); } catch (error) { /* root replaced */ }
      }
      logView = logViewFactory(root, { onChoose: choose });
      return logView;
    }

    function render() {
      if (!logViewFactory) return false;
      const view = ensureView();
      if (!view) return false;
      view.update({ rows, currentKey, choices });
      const log = $('#log');
      if (scrollbars && log) scrollbars.refresh(log);
      return true;
    }

    function makeRow(entry) {
      const world = getWorld();
      const rec = world && world.get ? world.get(String(entry.id)) : null;
      const authorName = rec && rec.author ? String(rec.author).trim() : '';
      return {
        key: 'r' + (++rowSeq),
        eventId: String(entry.id),
        worldKey: getWorldKey(),
        year: entry.year !== undefined && entry.year !== null ? entry.year : null,
        content: entry.content == null ? '' : String(entry.content),
        author: authorName,
        authorName,
        baseLike: rec ? Math.max(0, Math.trunc(Number(rec.like) || 0)) : 0,
        baseDislike: rec ? Math.max(0, Math.trunc(Number(rec.dislike) || 0)) : 0,
        delta: entry.delta || '',
        chosen: '',
      };
    }

    function choicesBox() {
      if (!choicesEl) {
        choicesEl = document.getElementById('choices') || document.createElement('div');
        choicesEl.id = 'choices';
        choicesEl.className = 'choices';
      }
      return choicesEl;
    }

    function clearChoices() {
      choices = null;
      if (logViewFactory) {
        if (logView) {
          logView.update({ choices: null });
          const log = $('#log');
          if (scrollbars && log) scrollbars.refresh(log);
        }
        return null;
      }
      const element = choicesBox();
      if (element.parentNode) element.parentNode.removeChild(element);
      element.innerHTML = '';
      return element;
    }

    function choose(rowKey, yes, text) {
      const row = rows.find((item) => item.key === rowKey) || null;
      if (row) row.chosen = text;
      const chosen = document.querySelector('#log .event-row.is-current .row-chosen');
      if (chosen) {
        chosen.textContent = text || '';
        chosen.hidden = false;
      }
      const answered = row || state.lastRow;
      if (answered && answered.classList) answered.classList.remove('is-current');
      clearChoices();
      Promise.resolve(onChoose(rowKey, !!yes, text)).catch((error) => {
        if (window.console && console.error) console.error('[app] log choice failed:', error && (error.message || error));
      });
    }

    function fallbackChoices(row, choiceList) {
      const element = choicesBox();
      element.innerHTML = '';
      for (const choice of choiceList) {
        const yes = choice.yes !== false;
        const button = document.createElement('button');
        button.className = 'btn';
        button.textContent = choice.label || (yes ? '\u662f' : '\u5426');
        button.addEventListener('click', (event) => {
          event.stopPropagation();
          if (!state.runtime || !state.view || state.view.finished) return;
          choose(row ? row.key : null, yes, button.textContent);
        });
        element.appendChild(button);
      }
      element.className = 'choices in-row';
      const slot = row && row.querySelector('.row-choice-slot');
      if (slot) slot.appendChild(element);
      else $('#screen-play').appendChild(element);
    }

    function showChoices(entry, choiceList) {
      if (!Array.isArray(choiceList) || !choiceList.length) {
        clearChoices();
        return;
      }
      const row = markCurrent(entry);
      if (logViewFactory) {
        choices = {
          rowKey: row ? row.key : null,
          options: choiceList.map((choice) => ({
            yes: choice.yes !== false,
            text: choice.label || (choice.yes === false ? '\u5426' : '\u662f'),
          })),
        };
        render();
        scrollToBottom();
        return;
      }
      fallbackChoices(row, choiceList);
    }

    function markCurrent(entry) {
      const current = entry || currentEntry();
      if (logViewFactory) {
        let row = null;
        if (current) {
          for (let index = rows.length - 1; index >= 0; index--) {
            if (rows[index].eventId === String(current.id)) { row = rows[index]; break; }
          }
        }
        if (!row) row = rows[rows.length - 1] || null;
        currentKey = row ? row.key : null;
        state.lastRow = row;
        render();
        return row;
      }
      const eventRows = Array.from(document.querySelectorAll('#log .event-row'));
      eventRows.forEach((item) => item.classList.remove('is-current'));
      let row = null;
      if (current) {
        for (let index = eventRows.length - 1; index >= 0; index--) {
          if (eventRows[index].dataset.eventId === String(current.id)) { row = eventRows[index]; break; }
        }
      }
      if (!row) row = eventRows[eventRows.length - 1] || null;
      if (row) row.classList.add('is-current');
      state.lastRow = row;
      return row;
    }

    function append(entry, shouldScroll) {
      if (logViewFactory) {
        const row = makeRow(entry);
        rows.push(row);
        state.lastRow = row;
        render();
        if (shouldScroll !== false) scrollToBottom();
        return row;
      }
      const card = document.createElement('article');
      card.className = 'entry event-row fresh';
      card.dataset.eventId = String(entry.id);
      const age = document.createElement('div');
      age.className = 'row-age';
      age.innerHTML = entry.year !== undefined && entry.year !== null
        ? `<span class="age">${escapeHtml(String(entry.year))}\u5c81\uff1a</span>` : '';
      const body = document.createElement('div');
      body.className = 'row-body';
      const content = document.createElement('div');
      content.className = 'row-content';
      content.textContent = entry.content == null ? '' : String(entry.content);
      body.appendChild(content);
      if (entry.delta) {
        const delta = document.createElement('div');
        delta.className = 'entry delta';
        delta.textContent = entry.delta;
        body.appendChild(delta);
      }
      const slot = document.createElement('div');
      slot.className = 'row-choice-slot';
      body.appendChild(slot);
      const chosen = document.createElement('div');
      chosen.className = 'row-chosen';
      chosen.hidden = true;
      body.appendChild(chosen);
      const world = getWorld();
      const rec = world && world.get ? world.get(String(entry.id)) : null;
      if (rec && rec.author && String(rec.author).trim()) {
        const authorBar = makeAuthorBar(rec, String(entry.id));
        card.appendChild(age);
        card.appendChild(body);
        card.appendChild(authorBar);
      } else {
        card.appendChild(age);
        card.appendChild(body);
      }
      appendNode(card);
      state.lastRow = card;
      if (shouldScroll !== false) scrollToBottom();
      return card;
    }

    function makeAuthorBar(rec, eventId) {
      const bar = document.createElement('div');
      bar.className = 'row-author-bar';
      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'author-toggle';
      toggle.setAttribute('aria-expanded', 'false');
      toggle.setAttribute('aria-label', '\u4f5c\u8005\u4fe1\u606f');
      toggle.title = '\u4f5c\u8005\u4fe1\u606f';
      const triangle = document.createElement('span');
      triangle.className = 'row-triangle';
      triangle.setAttribute('aria-hidden', 'true');
      toggle.appendChild(triangle);
      const panel = document.createElement('div');
      panel.className = 'row-author-panel';
      panel.hidden = true;
      const worldKey = getWorldKey();
      const service = eventVotes;
      const baseLike = Math.max(0, Math.trunc(Number(rec.like) || 0));
      const baseDislike = Math.max(0, Math.trunc(Number(rec.dislike) || 0));
      const author = document.createElement('span');
      author.className = 'author-name';
      author.textContent = '\u4f5c\u8005\uff1a' + (String(rec.author).trim() || '\u4f6f\u540d');
      const gap = () => {
        const item = document.createElement('span');
        item.className = 'author-gap';
        item.setAttribute('aria-hidden', 'true');
        item.textContent = '    ';
        return item;
      };
      const makeButton = (kind, label, title) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'event-vote ' + (kind === 'like' ? 'vote-like' : 'vote-dislike');
        button.dataset.vote = kind;
        button.title = title;
        button.appendChild(document.createTextNode(label + ' '));
        const count = document.createElement('span');
        count.className = 'vote-count';
        button.appendChild(count);
        return { button, count };
      };
      const like = makeButton('like', '\u8d5e', '\u70b9\u8d5e');
      const dislike = makeButton('dislike', '\u8e29', '\u70b9\u8e29');
      const sync = (stats) => {
        const value = stats || { likeDelta: 0, dislikeDelta: 0, myVote: 0 };
        const myVote = value.myVote === 1 || value.myVote === -1 ? value.myVote : 0;
        like.count.textContent = String(baseLike + Math.max(0, Math.trunc(Number(value.likeDelta) || 0)));
        dislike.count.textContent = String(baseDislike + Math.max(0, Math.trunc(Number(value.dislikeDelta) || 0)));
        like.button.classList.toggle('is-active', myVote === 1);
        dislike.button.classList.toggle('is-active', myVote === -1);
        like.button.setAttribute('aria-pressed', myVote === 1 ? 'true' : 'false');
        dislike.button.setAttribute('aria-pressed', myVote === -1 ? 'true' : 'false');
      };
      const cast = (kind, event) => {
        if (event) event.stopPropagation();
        if (service && service.toggle) {
          service.toggle(worldKey, eventId, kind).catch((error) => {
            if (window.console && console.warn) console.warn('[event-vote] failed:', error && (error.message || error));
          });
        }
      };
      like.button.addEventListener('click', (event) => cast('like', event));
      dislike.button.addEventListener('click', (event) => cast('dislike', event));
      if (service && service.get) {
        sync(service.get(worldKey, eventId));
        if (service.subscribe) {
          let unsubscribe = null;
          unsubscribe = service.subscribe(worldKey, eventId, (stats) => {
            if (!like.button.isConnected && !dislike.button.isConnected) {
              if (unsubscribe) unsubscribe();
              return;
            }
            sync(stats);
          });
        }
        if (service.ensure) service.ensure(worldKey, eventId);
      } else {
        sync(null);
      }
      panel.appendChild(author);
      panel.appendChild(gap());
      panel.appendChild(like.button);
      panel.appendChild(gap());
      panel.appendChild(dislike.button);
      toggle.addEventListener('click', (event) => {
        event.stopPropagation();
        panel.hidden = !panel.hidden;
        toggle.setAttribute('aria-expanded', String(!panel.hidden));
      });
      bar.appendChild(toggle);
      bar.appendChild(panel);
      return bar;
    }

    function appendEntries(list) {
      if (!list.length) return;
      if (logViewFactory) {
        for (const entry of list) {
          const row = makeRow(entry);
          rows.push(row);
          state.lastRow = row;
        }
        render();
        scrollToBottom();
        return;
      }
      list.forEach((entry) => append(entry, false));
      scrollToBottom();
    }

    function trimSoon(view) {
      const current = currentEntry(view || state.view);
      const currentId = current ? String(current.id) : null;
      if (logViewFactory) {
        if (rows.length < ROW_TRIM_THRESHOLD || !nearBottom()) return;
        let trimmed = 0;
        while (rows.length > 1 && trimmed < ROW_TRIM_COUNT) {
          if (currentId !== null && rows[0].eventId === currentId) break;
          rows.shift();
          trimmed += 1;
        }
        if (trimmed) render();
        return;
      }
      const eventRows = Array.from(document.querySelectorAll('#log .event-row'));
      if (eventRows.length < ROW_TRIM_THRESHOLD || !nearBottom()) return;
      for (let index = 0; index < ROW_TRIM_COUNT && eventRows.length > 1; index++) {
        const row = eventRows[0];
        if (currentId !== null && row.dataset.eventId === currentId) break;
        row.remove();
        eventRows.shift();
      }
    }

    function reset() {
      clearChoices();
      rows = [];
      currentKey = null;
      choices = null;
      state.lastRow = null;
      if (logViewFactory) {
        render();
        return;
      }
      const log = $('#log');
      if (!log) return;
      if (scrollbars) scrollbars.clear(log);
      else log.innerHTML = '';
    }

    return {
      append,
      appendEntries,
      entries,
      clearChoices,
      currentEntry,
      forgetLastRow: () => { state.lastRow = null; },
      getLastRow: () => state.lastRow,
      markCurrent,
      nextSeq,
      render,
      reset,
      scrollToBottom,
      showChoices,
      trimSoon,
    };
  }

  window.AppPlayLog = { create };
})();
