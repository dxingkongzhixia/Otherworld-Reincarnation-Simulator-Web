/**
 * Content registry: reads the generated `web/data/worlds.js` (`window.__WORLDS__`)
 * and exposes data-driven world metadata to the app shell, play flow and audio.
 *
 * Classic script + IIFE; no build, no ESM. If the generated registry is absent
 * (procedural fallback mode / unit fixtures) a built-in descriptor for the two
 * original worlds + city placeholder is used.
 */
(() => {
  const BUILTIN = {
    format: 'isekai-world-registry',
    version: 1,
    order: ['xiuxian', 'magic', 'city'],
    worlds: {
      xiuxian: {
        id: 'xiuxian', name: '修仙世界', order: 10, playable: true, randomSelectable: true,
        defaultRootId: '2000001', rootIds: ['2000001'], eventCount: 4554,
        payloadGlobal: '__WORLD_XIUXIAN__', cardClass: 'w-xiuxian', cardAria: '修仙世界',
        cardDescription: 'events_xiuxian · 4554 条事件', audio: { bgmKey: 'xiuxian' },
        theme: { worldCut: 'xiuxian' },
      },
      magic: {
        id: 'magic', name: '魔幻世界', order: 20, playable: true, randomSelectable: true,
        defaultRootId: '1000001', rootIds: ['1000001'], eventCount: 6188,
        payloadGlobal: '__WORLD_MAGIC__', cardClass: 'w-magic', cardAria: '魔法世界',
        cardDescription: 'events_magic · 6188 条事件', audio: { bgmKey: 'magic' },
        theme: { worldCut: 'magic' },
      },
      city: {
        id: 'city', name: '都市世界', order: 30, playable: false, randomSelectable: false,
        defaultRootId: '', rootIds: [], eventCount: 0, payloadGlobal: null,
        cardClass: 'w-city', cardAria: '都市世界：敬请期待',
        cardDescription: '原版「游玩页面待接入」', audio: {}, theme: { worldCut: 'none' },
      },
    },
  };

  function raw() {
    const r = window.__WORLDS__;
    if (r && r.worlds && Array.isArray(r.order)) return r;
    return BUILTIN;
  }

  function get(id) {
    const key = String(id == null ? '' : id);
    const r = raw();
    const w = r.worlds && r.worlds[key];
    if (!w) return null;
    return w.id ? w : Object.assign({ id: key }, w);
  }

  function list() {
    const r = raw();
    const out = [];
    const seen = Object.create(null);
    for (const id of r.order || []) {
      if (seen[id]) continue;
      const w = get(id);
      if (w) { out.push(w); seen[id] = true; }
    }
    for (const id of Object.keys(r.worlds || {})) {
      if (!seen[id]) {
        const w = get(id);
        if (w) out.push(w);
      }
    }
    return out;
  }

  /** 原始 payload（未合并插件事件包；插件 E4 校验/注入时使用） */
  function rawPayload(id) {
    const w = get(id);
    if (!w) return null;
    if (w.payloadGlobal && window[w.payloadGlobal]) return window[w.payloadGlobal];
    return null;
  }

  /** 供应用使用的 payload：无启用插件包时返回原始对象；有则返回合并后的浅拷贝 */
  function payload(id) {
    const w = get(id);
    if (!w) return null;
    const raw = rawPayload(id);
    if (!raw) return null;
    const packs = window.PluginEventPack;
    if (packs && typeof packs.injectPayload === 'function') {
      return packs.injectPayload(w.id || id, raw) || raw;
    }
    return raw;
  }

  function payloadMap() {
    const out = {};
    for (const w of list()) {
      if (!w.playable && !payload(w.id)) continue;
      out[w.id] = {
        payload: () => payload(w.id),
        label: w.name || w.id,
        meta: w,
      };
    }
    return out;
  }

  function playableList() {
    return list().filter((w) => w.playable !== false && !!payload(w.id));
  }

  function randomCandidates() {
    return playableList().filter((w) => w.randomSelectable !== false);
  }

  function defaultRootId(id) {
    const w = get(id);
    if (!w) return 0;
    const n = Number(w.defaultRootId || 0);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  function label(id) {
    const w = get(id);
    return (w && w.name) || String(id || '');
  }

  function bgmKey(id) {
    const w = get(id);
    const audio = (w && w.audio) || {};
    if (audio.bgmKey) return audio.bgmKey;
    if (audio.bgm) return w.id;
    return 'home';
  }

  function registerAudio() {
    const audioApi = window.GameAudio;
    if (!audioApi || typeof audioApi.registerBgm !== 'function') return;
    for (const w of list()) {
      const audio = w.audio || {};
      if (audio.bgm && !audio.bgmKey) audioApi.registerBgm(w.id, audio.bgm);
    }
  }

  function worldCut(id) {
    const w = get(id);
    const cut = w && w.theme && w.theme.worldCut;
    if (cut === 'xiuxian' || cut === 'magic' || cut === 'none') return cut;
    if (id === 'xiuxian') return 'xiuxian';
    if (id === 'magic') return 'magic';
    return 'none';
  }

  function worldTheme(id) {
    const w = get(id);
    return (w && w.theme) || {};
  }

  function randomDescription() {
    const names = randomCandidates().map((w) => String(w.name || w.id).replace(/世界$/, ''));
    if (!names.length) return '随机进入可用世界';
    return '随机进入' + names.join(' / ');
  }

  function isBuiltinLayout() {
    const ids = list().map((w) => w.id).filter((id) => id !== 'random');
    const builtin = ['xiuxian', 'magic', 'city'];
    return ids.length === builtin.length && builtin.every((id) => ids.indexOf(id) >= 0);
  }

  window.IsekaiContent = {
    BUILTIN,
    raw,
    get,
    has: (id) => !!get(id),
    list,
    rawPayload,
    payload,
    payloadMap,
    playableList,
    randomCandidates,
    defaultRootId,
    label,
    bgmKey,
    registerAudio,
    worldCut,
    worldTheme,
    randomDescription,
    isBuiltinLayout,
  };
})();
