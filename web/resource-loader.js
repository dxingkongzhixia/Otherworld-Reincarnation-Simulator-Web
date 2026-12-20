/**
 * Client asset loading chain with persistent browser cache:
 *   local -> IndexedDB cache -> relay -> server -> procedural placeholder
 *
 * Cache works on both http:// and https:// (IndexedDB, not Service Worker).
 *
 * Sources:
 *   window.__ISEKAI_ASSET_SOURCES__ = { relay, server, version }
 *   <meta name="isekai-asset-relay">
 *   <meta name="isekai-asset-server">
 *   <meta name="isekai-asset-version">
 *   ?relayBase=...&serverAssets=...&assetVersion=...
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
  const assetVersion = params.get('assetVersion') || meta('isekai-asset-version') || configured.version || 'v1';

  const CACHE_DB = 'isekai-resource-cache';
  const CACHE_STORE = 'assets';
  const CACHE_DB_VERSION = 1;
  const objectUrls = new Map();
  let cacheDbPromise = null;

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

  function cacheKey(path) {
    return assetVersion + ':' + String(path).replace(/^\/+/, '');
  }

  function openCache() {
    if (cacheDbPromise) return cacheDbPromise;
    cacheDbPromise = new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB unavailable')); return; }
      const req = indexedDB.open(CACHE_DB, CACHE_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(CACHE_STORE)) db.createObjectStore(CACHE_STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
    });
    return cacheDbPromise;
  }

  function idbGet(key) {
    return openCache().then((db) => new Promise((resolve, reject) => {
      const tx = db.transaction(CACHE_STORE, 'readonly');
      const req = tx.objectStore(CACHE_STORE).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error || new Error('cache read failed'));
    }));
  }

  function idbPut(key, value) {
    return openCache().then((db) => new Promise((resolve, reject) => {
      const tx = db.transaction(CACHE_STORE, 'readwrite');
      tx.objectStore(CACHE_STORE).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('cache write failed'));
      tx.onabort = () => reject(tx.error || new Error('cache write aborted'));
    }));
  }

  function idbClear() {
    return openCache().then((db) => new Promise((resolve, reject) => {
      const tx = db.transaction(CACHE_STORE, 'readwrite');
      tx.objectStore(CACHE_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('cache clear failed'));
    }));
  }

  async function cacheGet(path) {
    try {
      const entry = await idbGet(cacheKey(path));
      if (entry && entry.blob instanceof Blob) return entry;
      return null;
    } catch (e) { return null; }
  }

  async function cachePut(path, blob, contentType, source) {
    try {
      await idbPut(cacheKey(path), {
        blob: blob,
        contentType: contentType || blob.type || 'application/octet-stream',
        source: source || 'remote',
        cachedAt: new Date().toISOString(),
      });
      return true;
    } catch (e) { return false; }
  }

  function objectUrl(path, blob) {
    if (objectUrls.has(path)) return objectUrls.get(path);
    const url = URL.createObjectURL(blob);
    objectUrls.set(path, url);
    return url;
  }

  async function fetchBlob(url) {
    const res = await fetch(url, { mode: 'cors', credentials: 'omit', cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + url);
    const blob = await res.blob();
    return { blob, contentType: res.headers.get('content-type') || blob.type || '' };
  }

  async function resolveRemote(path) {
    const cached = await cacheGet(path);
    if (cached) return { url: objectUrl(path, cached.blob), source: 'cache' };
    const remoteUrls = candidates(path, true);
    for (const url of remoteUrls) {
      try {
        const result = await fetchBlob(url);
        const source = relayBase && url.indexOf(relayBase) === 0 ? 'relay' : 'server';
        await cachePut(path, result.blob, result.contentType, source);
        return { url: objectUrl(path, result.blob), source: source };
      } catch (e) { /* try next */ }
    }
    return null;
  }

  function fallback() {
    try { document.dispatchEvent(new CustomEvent('isekai-resource-fallback')); } catch (e) { /* ignore */ }
  }

  const imageStates = new WeakMap();
  const audioStates = new WeakMap();

  async function retryImage(img) {
    const state = imageStates.get(img);
    if (!state || state.resolving) return;
    state.resolving = true;
    const result = await resolveRemote(state.path);
    state.resolving = false;
    if (result && result.url) {
      img.dataset.resourceSource = result.source;
      img.src = result.url;
      return;
    }
    img.dataset.fallback = '1';
    img.src = PLACEHOLDER;
    fallback();
  }

  function attachImage(img) {
    if (!img || img.tagName !== 'IMG' || imageStates.has(img)) return;
    if (img.src && img.src.indexOf('data:') === 0) return;
    const path = img.getAttribute('data-resource') || img.getAttribute('src') || '';
    if (!path) return;
    imageStates.set(img, { path: path, resolving: false });
  }

  function handleImageError(img) {
    if (!img || img.tagName !== 'IMG' || img.dataset.fallback === '1') return;
    if (!imageStates.has(img)) attachImage(img);
    retryImage(img);
  }

  async function retryAudio(el) {
    const state = audioStates.get(el);
    if (!state || state.resolving || state.exhausted) return;
    state.resolving = true;
    const result = await resolveRemote(state.path);
    state.resolving = false;
    if (result && result.url) {
      el.dataset.resourceSource = result.source;
      el.src = result.url;
      try { if (!el.paused) el.play().catch(() => {}); else el.load(); } catch (e) { /* ignore */ }
      return;
    }
    state.exhausted = true;
    fallback();
  }

  function attachAudio(el, path) {
    if (!el) return el;
    audioStates.set(el, { path: path, resolving: false, exhausted: false });
    el.src = path;
    el.addEventListener('error', () => retryAudio(el));
    return el;
  }

  function loadScript(path, options) {
    const opts = options || {};
    const cachePromise = cacheGet(path);
    return cachePromise.then(async (cached) => {
      let url = '';
      if (cached && cached.blob) url = objectUrl(path, cached.blob);
      else {
        const remoteUrls = candidates(path, opts.skipLocal !== false);
        for (const candidate of remoteUrls) {
          try {
            const result = await fetchBlob(candidate);
            const source = relayBase && candidate.indexOf(relayBase) === 0 ? 'relay' : 'server';
            await cachePut(path, result.blob, result.contentType, source);
            url = objectUrl(path, result.blob);
            break;
          } catch (e) { /* next */ }
        }
      }
      if (!url) return false;
      return new Promise((resolve) => {
        const script = document.createElement('script');
        script.src = url;
        script.onload = () => resolve(true);
        script.onerror = () => { script.remove(); resolve(false); };
        document.head.appendChild(script);
      });
    });
  }

  function probeOne(url) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(true);
      img.onerror = () => resolve(false);
      img.src = url;
    });
  }

  async function resolveCssAsset(path) {
    if (await probeOne(path)) return path;
    const remote = await resolveRemote(path);
    return remote ? remote.url : null;
  }

  const CSS_ASSETS = {
    '--asset-enter': 'assets/InterGame.png',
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
      resolveCssAsset(CSS_ASSETS[varName]).then((url) => {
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
    else if (target.tagName === 'AUDIO') retryAudio(target);
  }, true);

  function scanImages() {
    document.querySelectorAll('img').forEach((img) => {
      attachImage(img);
      if (img.complete && img.naturalWidth === 0 && !img.dataset.fallback) handleImageError(img);
    });
  }

  // M4: only hide fallback text under art buttons/titles when the local/browser
  // texture set is actually present. In procedural fallback mode (no assets)
  // the text labels remain visible and clickable.
  const UI_ART_ASSETS = [
    'assets/UpdateBg.png',
    'assets/Attribute_title.png', 'assets/AttributeBg.png',
    'assets/RandomAttributeBtn.png', 'assets/btn_add_gold.png', 'assets/btn_min_gold.png',
    'assets/Talent_title.png', 'assets/Talent_btn.png', 'assets/HaveAllTalent_is.png',
    'assets/Border_1.png', 'assets/Border_2.png', 'assets/Border_3.png', 'assets/Border_4.png',
    'assets/Border_selsected.png',
    'assets/IntoLife.png', 'assets/InterGame.png',
    'assets/UndateExpUi_1.png', 'assets/UndateExpUi_2.png',
    'assets/FriendsShipGold.png', 'assets/TalkBtn.png', 'assets/GiftBtn.png',
    'assets/GiftYesBtn.png', 'assets/XXX.png', 'assets/sharelife.png', 'assets/returnlife.png',
    'assets/xiu_str.png', 'assets/xiu_wit.png', 'assets/xiu_mag.png', 'assets/xiu_fam.png',
    'assets/xiu_quality.png', 'assets/xiu_lick.png', 'assets/xiu_agi.png', 'assets/xiu_charm.png',
    'assets/d3133177-6c40-4294-8b19-866f163cce4f.png',
    // 强化和羁绊的 1.5.9 贴图会替换可见文字，缺图时保留文字版。
    'assets/l159/ReturnUpBtn.png', 'assets/l159/JiyuanTips.png', 'assets/l159/FriendsShipGold.png',
    'assets/l159/Power.png', 'assets/l159/Wisdom.png',
    'assets/l159/Physique.png', 'assets/l159/Family.png',
    'assets/l159/UndateExpUi_1.png', 'assets/l159/UndateExpUi_3.png',
    'assets/l159/BaiLuozhu_SRGrode.png', 'assets/l159/BaiLuozhu_SSRGrode.png', 'assets/l159/LockRole.png',
    'assets/l159/BaiName.png', 'assets/l159/TalkBtn.png', 'assets/l159/GiftSendBtn.png', 'assets/l159/GivrGiftTips.png',
  ];
  // 游玩页贴图只在画面首次显示时由 CSS 背景开始下载；提前按世界预热，
  // 避免“首页/属性页已有美术、刚进入游玩却暂时裸奔”的加载窗口。
  // 预热 style.css 使用的场景背景与原版九宫格行卡。
  const PLAY_ART = {
    xiuxian: [
      'assets/ai-hq/XiuxianBg.png', 'assets/XiuxianBg.png',
      'assets/ai-hq/titlebg.png', 'assets/titlebg.png',
      'assets/ai-hq/cloud.png', 'assets/cloud.png',
      'assets/xiuxian_content.png',
      'assets/boxbgnobtn.png', 'assets/boxxiuxian.png',
      'assets/ai-hq/xiuxian_button.png', 'assets/xiuxian_button.png',
      'assets/ai-hq/click_btn.png', 'assets/click_btn.png',
      'assets/ai-hq/xiu_str.png', 'assets/xiu_str.png',
      'assets/ai-hq/xiu_wit.png', 'assets/xiu_wit.png',
      'assets/ai-hq/xiu_mag.png', 'assets/xiu_mag.png',
      'assets/ai-hq/xiu_fam.png', 'assets/xiu_fam.png',
      'assets/ai-hq/xiu_quality.png', 'assets/xiu_quality.png',
      'assets/ai-hq/xiu_lick.png', 'assets/xiu_lick.png',
      'assets/ai-hq/xiu_agi.png', 'assets/xiu_agi.png',
      'assets/ai-hq/xiu_charm.png', 'assets/xiu_charm.png',
    ],
    magic: [
      'assets/ai-hq/fantasy_bg.png', 'assets/fantasy_bg.png',
      'assets/ai-hq/fantBg.png', 'assets/fantBg.png',
      'assets/fantasy_content.png',
      'assets/conmitbg.png',
      'assets/ai-hq/click_btn.png', 'assets/click_btn.png',
      'assets/ai-hq/str.png', 'assets/str.png',
      'assets/ai-hq/wit.png', 'assets/wit.png',
      'assets/ai-hq/mag.png', 'assets/mag.png',
      'assets/ai-hq/fam.png', 'assets/fam.png',
      'assets/ai-hq/magicpower.png', 'assets/magicpower.png',
      'assets/ai-hq/lick.png', 'assets/lick.png',
      'assets/ai-hq/agi.png', 'assets/agi.png',
      'assets/ai-hq/charm.png', 'assets/charm.png',
    ],
  };
  const playArtJobs = new Map();
  function preloadImage(path) {
    return new Promise((resolve) => {
      if (typeof Image === 'undefined' || !path) { resolve(false); return; }
      const img = new Image();
      img.onload = () => resolve(true);
      img.onerror = () => resolve(false);
      img.src = path;
    });
  }
  function preloadWorldArt(worldKey) {
    const key = String(worldKey || '');
    const list = PLAY_ART[key];
    if (!list || !list.length) return Promise.resolve(true);
    if (playArtJobs.has(key)) return playArtJobs.get(key);
    const job = Promise.all(list.map(preloadImage)).then((results) => results.every(Boolean));
    playArtJobs.set(key, job);
    return job;
  }

  // 完整资源永久化：由同目录 sw.js 把所有 /assets/*（图片/字体/图集/JSON/webp）
  // 与 /data/spine.js 的 GET 响应写入 Cache Storage。首次访问时部分资源可能早于
  // SW 接管，这里在接管后把已加载的资源重新 fetch 一遍，补进当前版本缓存。
  const warmedAssetUrls = new Set();
  function warmLoadedAssets() {
    if (typeof navigator === 'undefined' || !navigator.serviceWorker
      || !navigator.serviceWorker.controller || typeof performance === 'undefined') return;
    const assetPath = new URL('assets/', location.href).pathname;
    const spinePath = new URL('data/spine.js', location.href).pathname;
    const seen = new Set();
    try {
      performance.getEntriesByType('resource').forEach((entry) => {
        let url;
        try { url = new URL(entry.name, location.href); } catch (e) { return; }
        if (url.origin !== location.origin) return;
        if (!url.pathname.startsWith(assetPath) && url.pathname !== spinePath) return;
        if (/\.(?:wav|mp3|ogg|m4a|aac|flac)$/i.test(url.pathname)) return;
        seen.add(url.href);
      });
    } catch (e) { /* old browser */ }
    seen.forEach((url) => {
      if (warmedAssetUrls.has(url)) return;
      warmedAssetUrls.add(url);
      fetch(url, { credentials: 'same-origin' }).catch(() => {});
    });
  }

  function initPersistentAssetCache() {
    if (typeof navigator === 'undefined' || typeof location === 'undefined') return;
    if (location.protocol !== 'http:' && location.protocol !== 'https:') return;
    if (!('serviceWorker' in navigator)) return;
    const swUrl = new URL('sw.js', location.href);
    swUrl.searchParams.set('assetVersion', assetVersion);
    const warmSoon = () => {
      setTimeout(warmLoadedAssets, 250);
      setTimeout(warmLoadedAssets, 1800);
    };
    navigator.serviceWorker.register(swUrl.href).then(() => navigator.serviceWorker.ready).then(() => {
      if (navigator.storage && typeof navigator.storage.persist === 'function') {
        navigator.storage.persist().catch(() => {});
      }
      if (navigator.serviceWorker.controller) warmSoon();
      else navigator.serviceWorker.addEventListener('controllerchange', warmSoon, { once: true });
    }).catch(() => {});
  }

  function probeUiFont() {
    if (!document.fonts || typeof document.fonts.load !== 'function') return Promise.resolve(false);
    return document.fonts.load('16px "Isekai PingFang"')
      .then((faces) => !!(faces && faces.length))
      .catch(() => false);
  }

  function installUiArtFlag() {
    if (typeof Image === 'undefined' || !document.documentElement) return;
    Promise.all(UI_ART_ASSETS.map((path) => probeOne(path))).then((results) => {
      // 贴图未齐时绝不主动请求字体，保证程序化兜底模式零额外网络请求。
      if (!results.every(Boolean)) return false;
      return probeUiFont();
    }).then((ready) => {
      if (ready) document.documentElement.classList.add('ui-art-ready');
    }).catch(() => {});
  }

  window.IsekaiResources = {
    relayBase,
    serverBase,
    assetVersion,
    candidates,
    urls: (path) => candidates(path, false),
    attachImage,
    handleImageError,
    attachAudio,
    loadScript,
    probeImage: probeOne,
    preloadWorldArt,
    placeholder: PLACEHOLDER,
    cache: {
      get: cacheGet,
      put: cachePut,
      clear: idbClear,
      version: assetVersion,
    },
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
    if (window.__ISEKAI_FILE_BLOCKED__) return;
    scanImages(); installCssAssets(); installUiArtFlag();
  });
  } else {
    scanImages();
    installCssAssets();
    installUiArtFlag();
  }
  initPersistentAssetCache();
})();
