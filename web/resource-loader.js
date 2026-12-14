/**
 * Client asset loading chain:
 *   local -> relay -> server -> procedural placeholder.
 *
 * Sources are configured by:
 *   window.__ISEKAI_ASSET_SOURCES__ = { relay: '...', server: '...' }
 *   or <meta name="isekai-asset-relay"> / <meta name="isekai-asset-server">
 *   or query params ?relayBase=...&serverAssets=...
 *
 * Server deployments default `server` to same-origin and can leave relay empty.
 */
(() => {
  const params = new URLSearchParams(location.search);
  const meta = (name) => {
    const el = document.querySelector('meta[name="' + name + '"]');
    return el ? (el.getAttribute('content') || '') : '';
  };
  const configured = window.__ISEKAI_ASSET_SOURCES__ || {};
  const relayBase = params.get('relayBase') || meta('isekai-asset-relay') || configured.relay || '';
  let serverBase = params.get('serverAssets') || meta('isekai-asset-server') || configured.server || '';
  if (!serverBase && (location.protocol === 'http:' || location.protocol === 'https:')) serverBase = location.origin;

  const PLACEHOLDER = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180" viewBox="0 0 320 180">' +
    '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#1b2440"/><stop offset="1" stop-color="#3b2b56"/></linearGradient></defs>' +
    '<rect width="320" height="180" fill="url(#g)"/><rect x="1" y="1" width="318" height="178" fill="none" stroke="#7d8bb5" stroke-width="2"/>' +
    '<text x="160" y="88" text-anchor="middle" fill="#dfe6ff" font-size="18" font-family="sans-serif">简易模式</text>' +
    '<text x="160" y="114" text-anchor="middle" fill="#9ba7c2" font-size="12" font-family="sans-serif">资源加载失败</text></svg>'
  );

  function join(base, path) {
    if (!base) return '';
    return base.replace(/\/+$/, '') + '/' + String(path).replace(/^\/+/, '');
  }

  function dedupe(list) {
    const seen = new Set();
    return list.filter((url) => {
      if (!url || seen.has(url)) return false;
      seen.add(url);
      return true;
    });
  }

  function candidates(path, skipLocal) {
    const list = [];
    if (!skipLocal) list.push(path);
    if (relayBase) list.push(join(relayBase, path));
    if (serverBase) list.push(join(serverBase, path));
    return dedupe(list);
  }

  function fallback() {
    try { document.dispatchEvent(new CustomEvent('isekai-resource-fallback')); } catch (e) { /* ignore */ }
  }

  const imageStates = new WeakMap();
  const audioStates = new WeakMap();

  function nextImage(img) {
    const state = imageStates.get(img);
    if (!state) return;
    if (state.index + 1 >= state.urls.length) {
      img.dataset.fallback = '1';
      img.src = PLACEHOLDER;
      fallback();
      return;
    }
    state.index += 1;
    img.src = state.urls[state.index];
  }

  function attachImage(img) {
    if (!img || img.tagName !== 'IMG' || imageStates.has(img)) return;
    if (img.src && img.src.indexOf('data:') === 0) return;
    const path = img.getAttribute('data-resource') || img.getAttribute('src') || '';
    if (!path) return;
    imageStates.set(img, { urls: candidates(path, false), index: 0 });
  }

  function handleImageError(img) {
    if (!img || img.tagName !== 'IMG' || img.dataset.fallback === '1') return;
    if (!imageStates.has(img)) attachImage(img);
    const state = imageStates.get(img);
    if (!state) { img.dataset.fallback = '1'; img.src = PLACEHOLDER; return; }
    nextImage(img);
  }

  function nextAudio(el) {
    const state = audioStates.get(el);
    if (!state) return;
    if (state.index + 1 >= state.urls.length) {
      state.exhausted = true;
      fallback();
      return;
    }
    state.index += 1;
    el.src = state.urls[state.index];
    try { el.load(); } catch (e) { /* ignore */ }
  }

  function attachAudio(el, path) {
    if (!el) return el;
    const urls = candidates(path, false);
    const state = { urls, index: 0, exhausted: false };
    audioStates.set(el, state);
    if (urls.length) el.src = urls[0];
    el.addEventListener('error', () => nextAudio(el));
    return el;
  }

  function loadScript(path, options) {
    const opts = options || {};
    const urls = candidates(path, opts.skipLocal !== false);
    return new Promise((resolve) => {
      let index = 0;
      function tryNext() {
        if (index >= urls.length) { resolve(false); return; }
        const url = urls[index++];
        const script = document.createElement('script');
        script.src = url;
        script.onload = () => resolve(true);
        script.onerror = () => { script.remove(); tryNext(); };
        document.head.appendChild(script);
      }
      tryNext();
    });
  }

  function probeImage(path) {
    const urls = candidates(path, false);
    return new Promise((resolve) => {
      let index = 0;
      function tryNext() {
        if (index >= urls.length) { resolve(null); return; }
        const url = urls[index++];
        const img = new Image();
        img.onload = () => resolve(url);
        img.onerror = () => tryNext();
        img.src = url;
      }
      tryNext();
    });
  }

  const CSS_ASSETS = {
    '--asset-enter': 'assets/IntoLife.png',
    '--asset-strengthen': 'assets/Experience.png',
    '--asset-bond': 'assets/FriendShip.png',
    '--asset-gift': 'assets/GiftBtn.png',
    '--asset-magic': 'assets/MohuBg.png',
    '--asset-xiuxian': 'assets/XiuxianBg.png',
    '--asset-city': 'assets/city_bg.png',
    '--asset-fantasy': 'assets/fantasy_bg.png',
  };

  function installCssAssets() {
    if (!document.documentElement) return;
    Object.keys(CSS_ASSETS).forEach((varName) => {
      const path = CSS_ASSETS[varName];
      probeImage(path).then((url) => {
        if (url) {
          document.documentElement.style.setProperty(varName, 'url("' + url + '")');
        } else {
          document.documentElement.style.setProperty(varName, 'url("' + PLACEHOLDER + '")');
          fallback();
        }
      });
    });
  }

  document.addEventListener('error', (event) => {
    const target = event.target;
    if (!target) return;
    if (target.tagName === 'IMG') handleImageError(target);
    else if (target.tagName === 'AUDIO') nextAudio(target);
  }, true);

  function scanImages() {
    document.querySelectorAll('img').forEach((img) => {
      attachImage(img);
      if (img.complete && img.naturalWidth === 0 && !img.dataset.fallback) handleImageError(img);
    });
  }

  window.IsekaiResources = {
    relayBase,
    serverBase,
    candidates,
    urls: (path) => candidates(path, false),
    attachImage,
    handleImageError,
    attachAudio,
    loadScript,
    probeImage,
    placeholder: PLACEHOLDER,
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => { scanImages(); installCssAssets(); });
  } else {
    scanImages();
    installCssAssets();
  }
})();
