# 机制脚本加载与版本/权限边界（E3）

> ADR-0114。E3 把 E1 的机制钩子与 E2 的属性/资源/HUD 串成可交付的机制型世界链路：世界包声明机制脚本 → 加载器在构造 `World` 前按白名单加载并校验注册/版本 → 应用与模拟器自动使用。
> 插件 EventPack/沙箱内的声明式能力仍属 E4；当前插件不能注册机制。

## 1. 世界包绑定

```json
{
  "mechanics": {
    "id": "demo_rules",
    "config": { "bonus": 2 },
    "script": "mechanics/demo_rules.js",
    "minVersion": 2
  }
}
```

- `id`：必填，机制 id（`^[a-z0-9][a-z0-9_-]{0,63}$`）。
- `config`：可选，世界级配置（覆盖机制默认 `config`）。
- `script`：可选，相对 `web/` 根的经典脚本路径，仅允许 `^mechanics/[a-z0-9][a-z0-9_-]{0,63}\.js$`；对应文件 `web/mechanics/<name>.js`。绝对路径、`..`、子目录、query/hash、非 `.js` 一律拒绝。
- `minVersion`：可选，正整数（默认 1）；加载后要求注册机制的 `version >= minVersion`，否则失败。
- `build_web_data.py` 严格校验并原样透传到世界 payload 与 `__WORLDS__` 元数据；未声明脚本的世界产物/行为不变。
- 机制脚本是经典脚本 + IIFE，调用 `window.IsekaiCore.registerMechanics(id, { version?, description?, config?, attrs?, hooks? })` 注册声明的 `id`（钩子契约见 `docs/ENGINE-MECHANICS.md`，自定义属性/资源 API 见 `docs/ENGINE-ATTRIBUTES.md`）。脚本可放在 `web/mechanics/`，示例见 `web/mechanics/README.md`。

## 2. 加载器 `window.IsekaiMechanicsLoader`

`web/core/engine/mechanics-loader.js`（`index.html` 在 `engine-entry.js` 之后加载）暴露：

| 方法 | 说明 |
|---|---|
| `SCRIPT_RE` / `isValidScriptPath(path)` | 校验脚本路径白名单 |
| `scriptForPayload(payload)` / `scriptForWorld(id)` | 读取 `mechanics.script`（相对 web 根） |
| `ensureForPayload(payload)` | Promise：无 `mechanics/script` → `resolve(false)`；机制 id 已注册且版本满足 → `resolve(true)`（不重复加载）；否则插入 `<script src="mechanics/...js" async>`，onload 后校验 `getMechanics(id)` 与 `minVersion`。同一脚本并发/重复调用复用同一 Promise；失败时清除缓存并移除 script 节点，可重试。 |
| `ensureForWorld(id)` | 优先用 `IsekaiContent.payload(id)`，否则用注册表元数据 `__WORLDS__.worlds[id].mechanics` |
| `preloadAll()` | 预加载所有声明了脚本的世界；永不 reject，返回 `{ loaded:[id], skipped:[id], errors:[{id, code, message}] }` |

错误码（`Error.code`）：
- `MECHANICS_SCRIPT_INVALID`：路径不在白名单；
- `MECHANICS_ID_REQUIRED`：有 `script` 但缺 `mechanics.id`；
- `MECHANICS_VERSION_MISMATCH`：已注册/加载后的机制 `version < minVersion`；
- `MECHANICS_NOT_REGISTERED`：脚本 onload 后没有注册声明的 `id`；
- `MECHANICS_SCRIPT_LOAD_FAILED`：`<script>` 加载失败（404/网络/CSP 等）；
- `MECHANICS_SCRIPT_NO_DOM`：无 `document` 环境无法动态加载脚本（Node 模拟器走自己的同步加载）。

## 3. 应用 / 模拟器集成

- `web/app/play.js`：`selectWorld(key)` 与 `resumeRun()` 现在先 `await ensureMechanicsLoaded(payload)`，成功后才 `new World(payload)` 并进入天赋/恢复流程；选择世界使用递增序号，异步期间被后一次选择覆盖时放弃旧结果；加载失败在控制台输出 `[app] mechanics load failed: <code/message>` 并中止选择，不静默降级。无脚本世界只是微任务后照常继续。
- `web/app.js` 暴露的 `window.__isekai.resumeRun` 返回 Promise；按钮点击照常工作。
- `tools/simulate.mjs`：`runWorld` 在 `new World(payload)` 前用同一白名单读取 `web/<script>` 并执行经典脚本，再校验声明的机制 id / `minVersion`；已注册则跳过；同一脚本只执行一次。机制世界自动进入无头模拟，无需改模拟器。
- 生命周期：成功加载的脚本按页面会话缓存并保持注册（没有世界卸载/脚本卸载概念）；世界之间共享同一注册表；脚本应保持幂等（正常由加载器缓存/已注册跳过保证只执行一次）。

## 4. 权限边界

- **可信一方脚本**：`web/mechanics/*.js` 是随网页一起分发的源码，拥有页面全局权限；只能通过严格路径白名单被 `<script src>` 加载，不加载远程 URL，不 `eval` 世界内容 JSON 中的字符串，不接受 `data:`/query/hash/路径穿越。
- **不可信插件隔离不变**：旧 `web/plugins/` 已整体退役；现行 `web/extensions/` 的第三方世界/槽位在 `sandbox="allow-scripts"` opaque-origin iframe 中运行，manifest 权限枚举未新增机制注册能力，插件不能访问 `Isekai.registerMechanics`、宿主 `window.IsekaiCore` 或宿主 Store。第三方玩法只走 v2 沙箱世界/声明式世界/UI Slot（见 `docs/PLUGIN-WORLDS.md`），不进入可信机制脚本链。
- 内容作者应像审查代码一样审查 `web/mechanics/*.js`；世界包 JSON 只声明路径/配置，不携带可执行代码。

## 5. 测试

- `tools/test_mechanics_script.mjs`（fast gate step `mechanics-script`）：路径白名单、缺省/已注册跳过、`minVersion` 校验、并发缓存、未注册/加载失败错误码与重试、`scriptForPayload/scriptForWorld/ensureForWorld/preloadAll`、无 DOM 报错。
- `tools/test_content_world.py`：世界包 `mechanics.script` / `minVersion` 透传与非法路径/字段矩阵。
- `tools/test_content_world_browser.mjs`：合成 `demo` 世界声明 `mechanics: {id:'demo_rules', config:{bonus:2}, script:'mechanics/demo_rules.js', minVersion:2}`，真实浏览器由加载器请求一次脚本、注册 version=2 机制、钩子在事件中按世界 config 修改资源并返回自定义文案；同时断言页面无 JS/控制台错误。
- 门禁规模：fast 35 步 / full 59 步。
