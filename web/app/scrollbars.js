/**
 * Text area scroll enhancement: SimpleBar (MIT) with a native fallback.
 *
 * The log is the main long-text area. SimpleBar adds a draggable, styled
 * scrollbar without changing the text DOM semantics; if the vendor script
 * fails to load or initialization throws, #log keeps its native overflow.
 */
(() => {
  const OPTIONS = {
    autoHide: false,
    clickOnTrack: true,
    scrollbarMinSize: 24,
    tabIndex: 0,
  };

  function init(el) {
    if (!el) return null;
    if (el.__simpleBar) return el.__simpleBar;
    if (!window.SimpleBar) {
      el.classList.add('simplebar-fallback');
      return null;
    }
    try {
      el.__simpleBar = new window.SimpleBar(el, Object.assign({}, OPTIONS, {
        ariaLabel: el.getAttribute('aria-label') || '可滚动文本',
      }));
      el.classList.add('simplebar-enhanced');
      return el.__simpleBar;
    } catch (error) {
      // Keep the native overflow/scrollbar; never block the game.
      el.classList.add('simplebar-fallback');
      return null;
    }
  }

  function initAll(root) {
    const scope = root || document;
    scope.querySelectorAll('[data-scrollbar-enhance]').forEach((el) => init(el));
  }

  function scrollTarget(el) {
    const bar = el && el.__simpleBar;
    if (bar && typeof bar.getScrollElement === 'function') return bar.getScrollElement();
    return el;
  }

  function scrollToBottom(el) {
    const target = scrollTarget(el);
    if (!target) return;
    target.scrollTop = target.scrollHeight;
  }

  function contentElement(el) {
    const bar = el && el.__simpleBar;
    if (bar && typeof bar.getContentElement === 'function') return bar.getContentElement();
    return el;
  }

  function append(el, child) {
    const target = contentElement(el);
    if (!target || !child) return;
    target.appendChild(child);
  }

  function clear(el) {
    const target = contentElement(el);
    if (target) target.innerHTML = '';
  }

  function setText(el, text) {
    const target = contentElement(el);
    if (!target) return;
    target.textContent = text == null ? '' : String(text);
    refresh(el);
    // Modal previews set text before unhiding; recalculate again next frame.
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => refresh(el));
    }
  }

  function refresh(el) {
    const bar = el && el.__simpleBar;
    if (bar && typeof bar.recalculate === 'function') {
      try { bar.recalculate(); } catch (error) { /* layout may be hidden */ }
    }
  }

  function initWhenReady() {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => initAll(), { once: true });
    } else {
      initAll();
    }
  }

  window.AppScrollbars = {
    init,
    initAll,
    clear,
    append,
    setText,
    contentElement,
    refresh,
    scrollToBottom,
    instance: (el) => (el && el.__simpleBar) || null,
  };
  initWhenReady();
})();
