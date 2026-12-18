/**
 * ADR-0114 E3：机制脚本加载器（经典脚本 + IIFE）。
 *
 * 世界包的 `mechanics` 对象可声明 `script`（仅允许 `mechanics/<name>.js`，
 * 相对 web 根，对应 `web/mechanics/<name>.js`）。加载器在构造 `World` 之前
 * 按需插入经典 `<script>` 并验证该脚本确实注册了声明的机制 id / 版本。
 *
 * 权限边界：
 *   - 只接受严格白名单路径（无绝对路径、无 `..`、无 query/hash、只允许
 *     `mechanics/` 下的 `.js`）；不 fetch/eval 世界内容 JSON 中的代码。
 *   - 机制脚本是随 `web/` 一起分发的一方可信代码，拥有页面全局权限；
 *     它不属于不可信用户插件（插件仍在 sandbox iframe 内，E3 不允许插件
 *     注册机制；插件事件注入留到 E4）。
 *   - 未注册/版本低于 `minVersion`/加载失败会显式拒绝，不静默降级。
 */
(() => {
  const SCRIPT_RE = /^mechanics\/[a-z0-9][a-z0-9_-]{0,63}\.js$/;
  const cache = new Map(); // script path -> Promise<boolean>
  const loaded = new Set(); // 已成功加载的 script path

  function err(code, message, details) {
    const e = new Error(message || code);
    e.code = code;
    if (details) e.details = details;
    return e;
  }

  function isValidScriptPath(script) {
    return typeof script === 'string' && SCRIPT_RE.test(script);
  }

  function mechanicsSpecOf(target) {
    if (!target || typeof target !== 'object') return null;
    const spec = target.mechanics;
    return spec && typeof spec === 'object' && !Array.isArray(spec) ? spec : null;
  }

  function scriptForPayload(payload) {
    const spec = mechanicsSpecOf(payload);
    return spec && typeof spec.script === 'string' && spec.script ? spec.script : null;
  }

  function scriptForWorld(id) {
    const Content = window.IsekaiContent;
    if (!Content || typeof Content.get !== 'function') return null;
    const world = Content.get(id);
    const spec = world && world.mechanics && typeof world.mechanics === 'object' && !Array.isArray(world.mechanics)
      ? world.mechanics : null;
    return spec && typeof spec.script === 'string' && spec.script ? spec.script : null;
  }

  function api() {
    return window.IsekaiCore || window.Isekai || null;
  }

  function verifyRegistered(id, minVersion) {
    const core = api();
    if (!core || typeof core.getMechanics !== 'function') return null;
    const mech = core.getMechanics(id);
    if (!mech) return null;
    const need = Number(minVersion) || 0;
    if (need > 0 && (Number(mech.version) || 0) < need) {
      throw err(
        'MECHANICS_VERSION_MISMATCH',
        'mechanics "' + id + '" version ' + (mech.version || 0) + ' is below required minVersion ' + need,
        { id, minVersion: need, version: mech.version || 0 }
      );
    }
    return mech;
  }

  function loadScriptElement(script, id, minVersion) {
    return new Promise((resolve, reject) => {
      if (typeof document === 'undefined' || !document.createElement) {
        reject(err('MECHANICS_SCRIPT_NO_DOM', 'cannot load mechanics script without a document: ' + script));
        return;
      }
      const el = document.createElement('script');
      el.async = true;
      el.src = script;
      let settled = false;
      const fail = (error, removeNode) => {
        if (settled) return;
        settled = true;
        cache.delete(script);
        if (removeNode && el.parentNode && typeof el.parentNode.removeChild === 'function') {
          el.parentNode.removeChild(el);
        }
        reject(error);
      };
      el.onload = () => {
        if (settled) return;
        try {
          if (!verifyRegistered(id, minVersion)) {
            fail(err(
              'MECHANICS_NOT_REGISTERED',
              'mechanics script ' + script + ' did not register "' + id + '"',
              { script, id }
            ), true);
            return;
          }
        } catch (error) {
          fail(error, false);
          return;
        }
        settled = true;
        loaded.add(script);
        resolve(true);
      };
      el.onerror = () => {
        fail(err(
          'MECHANICS_SCRIPT_LOAD_FAILED',
          'failed to load mechanics script: ' + script,
          { script }
        ), true);
      };
      const parent = document.head || document.documentElement || document.body;
      if (!parent || typeof parent.appendChild !== 'function') {
        reject(err('MECHANICS_SCRIPT_NO_DOM', 'cannot load mechanics script without a document root: ' + script));
        return;
      }
      parent.appendChild(el);
    });
  }

  /**
   * 确保 payload 声明的机制已可用。
   * - 未声明 mechanics/script：resolve(false)（无需脚本）
   * - 机制 id 已注册且版本满足：resolve(true)（不重复加载脚本）
   * - 否则按 script 路径加载并验证；同一 script 并发/重复调用复用同一个 Promise
   */
  function ensureForPayload(payload) {
    const spec = mechanicsSpecOf(payload);
    if (!spec || typeof spec.script !== 'string' || !spec.script) return Promise.resolve(false);
    const script = spec.script;
    const id = String(spec.id || '');
    const minVersion = spec.minVersion;
    if (!isValidScriptPath(script)) {
      return Promise.reject(err(
        'MECHANICS_SCRIPT_INVALID',
        'invalid mechanics script path: ' + script + ' (must be mechanics/<name>.js)',
        { script }
      ));
    }
    if (!id) {
      return Promise.reject(err('MECHANICS_ID_REQUIRED', 'mechanics.script requires mechanics.id', { script }));
    }
    try {
      if (verifyRegistered(id, minVersion)) return Promise.resolve(true);
    } catch (error) {
      return Promise.reject(error);
    }
    if (cache.has(script)) return cache.get(script);
    const promise = loadScriptElement(script, id, minVersion);
    cache.set(script, promise);
    return promise;
  }

  /** 按世界 id 确保机制脚本加载（优先用 payload.mechanics，其次注册表元数据）。 */
  function ensureForWorld(id) {
    const key = String(id == null ? '' : id);
    const Content = window.IsekaiContent;
    const payload = Content && typeof Content.payload === 'function' ? Content.payload(key) : null;
    if (payload && payload.mechanics) return ensureForPayload(payload);
    const world = Content && typeof Content.get === 'function' ? Content.get(key) : null;
    if (world && world.mechanics && typeof world.mechanics === 'object') {
      return ensureForPayload({ mechanics: world.mechanics });
    }
    return Promise.resolve(false);
  }

  /**
   * 预加载所有声明了脚本的世界；永不 reject，返回
   * { loaded: [id...], skipped: [id...], errors: [{ id, code, message }] }。
   */
  function preloadAll() {
    const Content = window.IsekaiContent;
    if (!Content || typeof Content.list !== 'function') {
      return Promise.resolve({ loaded: [], skipped: [], errors: [] });
    }
    const result = { loaded: [], skipped: [], errors: [] };
    const jobs = Content.list().map((world) => {
      if (!world || !world.id) return Promise.resolve();
      const script = scriptForWorld(world.id);
      if (!script) {
        result.skipped.push(world.id);
        return Promise.resolve();
      }
      return ensureForWorld(world.id).then(() => {
        result.loaded.push(world.id);
      }).catch((error) => {
        result.errors.push({
          id: world.id,
          code: (error && error.code) || 'MECHANICS_SCRIPT_ERROR',
          message: (error && error.message) || String(error),
        });
      });
    });
    return Promise.all(jobs).then(() => result);
  }

  window.IsekaiMechanicsLoader = {
    SCRIPT_RE,
    isValidScriptPath,
    scriptForPayload,
    scriptForWorld,
    verifyRegistered,
    ensureForPayload,
    ensureForWorld,
    preloadAll,
  };
})();
