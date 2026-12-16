/**
 * Preact 10.29.8 + htm 3.1.1 基础封装（经典脚本 IIFE；file:// 可用，无构建无网络）。
 * 全局：window.preact / window.preactHooks / window.htm 由 vendor 经典脚本提供。
 * 暴露：window.IsekaiUI = { Preact, hooks, h, html, render, HAS_PREACT }
 */
(() => {
  const Preact = window.preact || null;
  const htm = window.htm || null;
  const h = Preact ? Preact.h : null;
  const html = (Preact && htm && h) ? htm.bind(h) : null;

  function render(vnode, container) {
    if (!Preact || !container) return false;
    Preact.render(vnode, container);
    return true;
  }

  window.IsekaiUI = Object.assign(window.IsekaiUI || {}, {
    Preact,
    hooks: window.preactHooks || null,
    h,
    html,
    render,
    HAS_PREACT: !!(Preact && htm && h),
  });
})();
