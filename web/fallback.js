/**
 * Open-source fallback mode: when web/data or web/assets are missing, generate
 * a tiny procedural world, placeholder talent/meta data and placeholder images.
 * The game stays runnable; restore_assets.py can replace this with real data.
 */
(() => {
  const fallback = { data: [], assets: false };
  const ATTRS = ['str', 'wit', 'mag', 'fam', 'phy', 'lick', 'agi', 'charm'];
  window.__ISEKAI_RESOURCE_CHAIN__ = location.protocol === 'file:'
    ? 'local -> fallback (restore via APK/relay)'
    : 'same-origin -> fallback (server does not use relay)';

  function row(id, pid, years, content, opts) {
    const o = opts || {};
    const r = new Array(45).fill(null);
    r[0] = String(pid);
    r[1] = content;
    r[2] = 100;
    r[3] = years;
    r[4] = o.jump || '';
    r[5] = o.yes || '';
    r[6] = o.no || '';
    r[7] = o.type || 0;
    r[8] = o.ismain || 0;
    for (let i = 0; i < ATTRS.length; i++) {
      r[17 + i] = o[ATTRS[i]] || 0;
      r[25 + i] = '100000';
      r[33 + i] = null;
    }
    r[41] = 0;
    // 作者面板字段（ADR-0072）；简易模式没有作者/点赞数据。
    r[42] = o.author || '';
    r[43] = o.like || '0';
    r[44] = o.dislike || '0';
    return [String(id), r];
  }

  function makeWorld(key, label, base) {
    const root = base;
    const events = {};
    const add = (pair) => { events[pair[0]] = pair[1]; };
    add(row(root, root, 0, `你进入了${label}的简易模式。这里没有正式游戏数据，只有程序化占位事件。`, { jump: String(root + 1), ismain: 2 }));
    add(row(root + 1, root, 1, '你醒来，发现自己还能继续走下去。'));
    add(row(root + 2, root, 2, '路边有一棵普通的树，你从树下走过。', { str: 1 }));
    add(row(root + 3, root, 3, '你遇到一个路人，简单聊了几句。', { wit: 1 }));
    add(row(root + 4, root, 4, '你吃了一顿简单的饭，恢复了一点体力。', { phy: 1 }));
    add(row(root + 5, root, 5, '你继续赶路，天色渐渐暗了下来。'));
    add(row(root + 6, root, 6, '你在简易世界里度过了平静的一天。'));
    add(row(root + 7, root, 7, '你回头看了看走过的路，准备结束这一段旅程。'));
    add(row(root + 8, root, 8, '简易世界的一生结束了。恢复正式资源后可以体验完整内容。', { type: 1 }));
    return { name: label + '（简易模式）', world: key, roots: [root], events };
  }

  if (typeof window.__WORLD_MAGIC__ === 'undefined') {
    window.__WORLD_MAGIC__ = makeWorld('magic', '魔幻世界', 9000001);
    fallback.data.push('magic');
  }
  if (typeof window.__WORLD_XIUXIAN__ === 'undefined') {
    window.__WORLD_XIUXIAN__ = makeWorld('xiuxian', '修仙世界', 9100001);
    fallback.data.push('xiuxian');
  }
  if (typeof window.__TALENTS__ === 'undefined') {
    const talent = (id, name, attr, value) => {
      const t = { id, name, content: '缺少正式资源时的程序化占位天赋', weight: 1, hidden: 0 };
      for (const a of ATTRS) t[a] = a === attr ? value : 0;
      return t;
    };
    window.__TALENTS__ = {
      magic: [talent(1, '简易之力', 'mag', 1), talent(2, '简易之智', 'wit', 1)],
      xiuxian: [talent(1, '简易根骨', 'phy', 1), talent(2, '简易悟性', 'wit', 1)],
      city: [talent(1, '简易天赋', 'str', 1)],
    };
    fallback.data.push('talents');
  }
  if (typeof window.__META_DATA__ === 'undefined') {
    window.__META_DATA__ = {
      gifts: [{ id: 1, name: '简易礼物', price: 0, exp: [1, 1, 1, 1, 1, 1, 1] }],
      talks: [{ id: 1, days: ['缺少正式资源，这里是简易对话。'] }],
      codes: [{ code: 'DEMO', experience: 100, talents: 0 }],
    };
    fallback.data.push('meta');
  }
  if (typeof window.__SPINE__ === 'undefined') {
    window.__SPINE__ = null;
    fallback.data.push('spine');
    if (window.IsekaiResources && window.IsekaiResources.loadScript) {
      window.IsekaiResources.loadScript('data/spine.js', { skipLocal: true });
    }
  }

  const PLACEHOLDER = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180" viewBox="0 0 320 180">' +
    '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#1b2440"/><stop offset="1" stop-color="#3b2b56"/></linearGradient></defs>' +
    '<rect width="320" height="180" fill="url(#g)"/><rect x="1" y="1" width="318" height="178" fill="none" stroke="#7d8bb5" stroke-width="2"/>' +
    '<text x="160" y="88" text-anchor="middle" fill="#dfe6ff" font-size="18" font-family="sans-serif">简易模式</text>' +
    '<text x="160" y="114" text-anchor="middle" fill="#9ba7c2" font-size="12" font-family="sans-serif">缺少正式资源</text></svg>'
  );

  function showBanner() {
    fallback.assets = true;
    if (document.getElementById('fallback-banner')) return;
    const el = document.createElement('div');
    el.id = 'fallback-banner';
    el.className = 'fallback-banner';
    el.textContent = '简易模式：正式游戏资源未恢复，事件/图片/音频为程序化占位。运行 tools/restore_assets.py 可恢复完整内容。';
    document.body.appendChild(el);
  }

  function markImage(img) {
    if (!img || img.tagName !== 'IMG' || img.dataset.fallback === '1') return;
    img.dataset.fallback = '1';
    img.src = PLACEHOLDER;
    showBanner();
  }

  document.addEventListener('error', (event) => {
    if (window.IsekaiResources) return;
    const target = event.target;
    if (!target) return;
    if (target.tagName === 'IMG') markImage(target);
    else if (target.tagName === 'AUDIO' || target.tagName === 'SOURCE') showBanner();
  }, true);

  document.addEventListener('isekai-resource-fallback', () => {
    fallback.assets = true;
    showBanner();
  });

  window.addEventListener('DOMContentLoaded', () => {
    if (window.__ISEKAI_FILE_BLOCKED__) return;
    if (!window.IsekaiResources) {
      document.querySelectorAll('img').forEach((img) => {
        if (img.complete && img.naturalWidth === 0) markImage(img);
      });
    }
    if (fallback.data.length) showBanner();
  });

  window.__ISEKAI_FALLBACK_MODE__ = fallback;
})();
