/**
 * 存档后端：SQLite（本地服务） 或 localStorage（双击打开时的兜底）
 *
 * 为什么是双后端：
 *   浏览器里拿不到真正的 SQLite —— file:// 下不能 fetch .wasm、没有 OPFS，
 *   sql.js / wa-sqlite 都起不来；就算起来了，JS 版 SQLite 也写不回磁盘。
 *   所以 SQLite 只能跑在一个本地进程里（tools/serve.py），页面通过 HTTP 说话。
 *
 *   双击 index.html 打开时（file://）→ 走 localStorage，功能一点不少；
 *   用 tools/serve.py 打开时（http://） → 自动切 SQLite，存档进库、还记每一世流水。
 *
 * 同步/异步的分界线：
 *   Meta 的所有业务逻辑都是同步的（历史原因，也更好写）。所以这里只在
 *   启动时 hydrate 一次、每次 save 后异步 push 一次，业务代码感觉不到后端差异。
 */
(() => {
  const LS_KEY = 'isekai.meta.v1';
  const RUN_KEY = 'isekai.run.v1';
  const PROBE_TIMEOUT_MS = 1500;
  const PUSH_DEBOUNCE_MS = 400;

  const STATE_KEYS = [
    'level', 'unExperience', 'useProgressExp', 'attribute', 'resetUnmber',
    'powerAtt', 'wisdomAtt', 'physiqueAtt', 'familyAtt',
    'giftTalents', 'giftsToday', 'giftDay', 'unUsedTime', 'eventVotes',
  ];

  let pushTimer = null;
  let pending = null;
  let runTimer = null;
  let pendingRun = null;

  function withTimeout(promise, ms) {
    return new Promise((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('timeout')), ms);
      promise.then(
        (v) => { window.clearTimeout(timer); resolve(v); },
        (e) => { window.clearTimeout(timer); reject(e); }
      );
    });
  }

  async function api(path, options) {
    const res = await withTimeout(fetch(path, Object.assign({
      headers: { 'Content-Type': 'application/json' },
    }, options || {})), PROBE_TIMEOUT_MS + 2000);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.json();
  }

  /** Meta.data -> API payload */
  function toPayload(data) {
    const player = {};
    for (const key of STATE_KEYS) player[key] = data[key];
    return {
      player,
      roles: (data.roles || []).map((r) => ({
        id: r.id, name: r.name, rank: r.rank,
        level: r.level, exp: r.exp, giftMax: r.giftMax,
        giftNumber: r.giftNumber, giftNumberMax: r.giftNumberMax,
      })),
      usedCodes: (data.usedCodes || []).slice(),
    };
  }

  const Store = {
    /** 'sqlite' | 'local' */
    backend: 'local',
    /** 探测结果，UI 上会显示一行 */
    detail: '',
    /** 后端把存档发过来时的一次性快照 */
    snapshot: null,
    /** 每一世结束后是否已经记进库 */
    livesRecorded: 0,

    get label() {
      return this.backend === 'sqlite' ? 'SQLite 存档（' + this.detail + '）' : '浏览器 local 存档';
    },

    /**
     * 探测后端。只有当页面是 http(s) 打开、且 /api/health 真的应答时才用 SQLite。
     * 任何失败都安静地退回 localStorage —— 双击打开时不该报错。
     */
    async init() {
      if (location.protocol !== 'http:' && location.protocol !== 'https:') {
        this.backend = 'local';
        this.detail = 'file:// 打开';
        return this.backend;
      }
      try {
        const info = await withTimeout(api('/api/health'), PROBE_TIMEOUT_MS);
        if (info && info.ok && info.backend === 'sqlite') {
          this.backend = 'sqlite';
          this.detail = info.db || 'isekai.db';
          const res = await api('/api/save');
          this.snapshot = res && res.save ? res.save : null;
          return this.backend;
        }
      } catch (e) {
        // 没有本地服务：正常情况，静默降级
      }
      this.backend = 'local';
      this.detail = '未检测到本地服务';
      return this.backend;
    },

    /** 用后端存档覆盖内存里的那份；返回被采纳的字段数，0 表示没动 */
    hydrate(data) {
      const snap = this.snapshot;
      if (!snap) return 0;
      let adopted = 0;
      if (snap.player) {
        for (const key of STATE_KEYS) {
          if (snap.player[key] !== undefined && snap.player[key] !== null) {
            data[key] = key === 'eventVotes'
              ? Object.assign({}, snap.player[key])
              : snap.player[key];
            adopted++;
          }
        }
      }
      if (Array.isArray(snap.roles) && snap.roles.length === 2) {
        data.roles = snap.roles.map((r) => ({
          id: r.id, name: r.name, rank: r.rank,
          level: r.level, exp: r.exp, giftMax: r.giftMax,
          giftNumber: r.giftNumber, giftNumberMax: r.giftNumberMax,
        }));
        adopted++;
      }
      if (Array.isArray(snap.usedCodes)) {
        data.usedCodes = snap.usedCodes.slice();
        adopted++;
      }
      return adopted;
    },

    /** 有改动就把整份存档推上去（防抖），失败只打日志不影响玩 */
    push(data) {
      try { localStorage.setItem(LS_KEY, JSON.stringify(data)); } catch (e) {}
      if (this.backend !== 'sqlite') return;
      pending = data;
      if (pushTimer) window.clearTimeout(pushTimer);
      pushTimer = window.setTimeout(() => {
        pushTimer = null;
        const payload = toPayload(pending);
        api('/api/save', { method: 'PUT', body: JSON.stringify(payload) }).catch((e) => {
          console.warn('[store] 推送存档失败：', e.message);
        });
      }, PUSH_DEBOUNCE_MS);
    },

    /** 一世结束后记一条流水（含逐条事件），只在 SQLite 后端下有效 */
    async recordLife(run) {
      if (this.backend !== 'sqlite') return false;
      try {
        await api('/api/life', { method: 'POST', body: JSON.stringify(run) });
        this.livesRecorded++;
        return true;
      } catch (e) {
        console.warn('[store] 记录人生流水失败：', e.message);
        return false;
      }
    },

    async lives() {
      if (this.backend !== 'sqlite') return [];
      try {
        const res = await api('/api/lives');
        return (res && res.lives) || [];
      } catch (e) {
        return [];
      }
    },

    async reset() {
      try { localStorage.removeItem(LS_KEY); } catch (e) {}
      if (this.backend === 'sqlite') {
        try { await api('/api/save', { method: 'DELETE' }); } catch (e) {}
      }
      this.snapshot = null;
    },

    /* ---------- 进行中的一世（原版 isekai_save.json） ---------- */

    /**
     * 读进行中的一世。列进 run_save 表的是原版 save_data 的字段，
     * 另外带 world / rootId / seed / 消耗集合 / 天赋 id / 日志 —— 原版没有这些，
     * 只靠 save_data 续玩会丢掉「哪些事件已经出过」和「玩家有哪些天赋」。
     */
    async loadRun() {
      if (this.backend === 'sqlite') {
        try {
          const res = await api('/api/run');
          if (res && res.run) return res.run;
        } catch (e) {
          // 没有表或服务不支持：退回 localStorage
        }
      }
      try {
        const raw = localStorage.getItem(RUN_KEY);
        return raw ? JSON.parse(raw) : null;
      } catch (e) {
        return null;
      }
    },

    /** 每条事件后落一次（localStorage 立刻写，SQLite 防抖推） */
    saveRun(run) {
      try { localStorage.setItem(RUN_KEY, JSON.stringify(run)); } catch (e) {}
      if (this.backend !== 'sqlite') return;
      pendingRun = run;
      if (runTimer) window.clearTimeout(runTimer);
      runTimer = window.setTimeout(() => {
        runTimer = null;
        api('/api/run', { method: 'PUT', body: JSON.stringify(pendingRun) }).catch((e) => {
          console.warn('[store] 推送进行中的一世失败：', e.message);
        });
      }, PUSH_DEBOUNCE_MS);
    },

    async clearRun() {
      try { localStorage.removeItem(RUN_KEY); } catch (e) {}
      if (this.backend !== 'sqlite') return;
      try { await api('/api/run', { method: 'DELETE' }); } catch (e) { /* 忽略 */ }
    },
  };

  window.Store = Store;
})();
