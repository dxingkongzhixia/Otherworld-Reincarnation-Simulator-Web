# ADR-0114：引擎 E3 机制脚本加载与版本/权限边界

- 状态：已接受（本地改动）
- 日期：2026-12-18
- 关联：`web/core/engine/mechanics-loader.js`、`web/mechanics/README.md`、`web/index.html`、`web/app/play.js`、`tools/simulate.mjs`、`tools/build_web_data.py`、`tools/test_mechanics_script.mjs`、`tools/test_content_world.py`、`tools/test_content_world_browser.mjs`、`tools/check.mjs`、`docs/ENGINE-SCRIPTS.md`、`ADR-0112`、`ADR-0113`

## 背景

E1（ADR-0112）提供 `registerMechanics` 与钩子，E2（ADR-0113）提供自定义属性/资源/HUD，但机制脚本仍需手写 `<script>` 或在页面里手动注册；世界包无法绑定机制脚本、没有注册/版本校验，应用选择世界/续玩/模拟器也不会自动加载，插件权限边界也未说明。

## 决策

### 1. 世界包 `mechanics` 扩展

- `mechanics` 对象新增可选 `script`（`^mechanics/[a-z0-9][a-z0-9_-]{0,63}\.js$`，相对 `web/` 根）与 `minVersion`（正整数，默认 1）；`id` / `config` 保持。
- `tools/build_web_data.py` 严格校验并原样写入 payload 与 `__WORLDS__` 元数据（未声明时内置世界输出不变）。
- 机制脚本是经典脚本 + IIFE，通过 `window.IsekaiCore.registerMechanics(id, def)` 注册声明的 `id`；脚本存放于 `web/mechanics/<name>.js`（新增 `web/mechanics/README.md` 约定与示例）。

### 2. 加载器

- 新增 `web/core/engine/mechanics-loader.js`（经典脚本 + IIFE，`index.html` 在 `engine-entry.js` 后加载）→ `window.IsekaiMechanicsLoader`：
  - `isValidScriptPath` / `scriptForPayload` / `scriptForWorld`；
  - `ensureForPayload(payload)`：无脚本 resolve(false)；已注册且版本满足 resolve(true) 不重复加载；否则插入 async `<script src>`，onload 校验注册 id 与 `minVersion`；同一脚本复用 Promise；失败清缓存并移除节点可重试；错误码 `MECHANICS_SCRIPT_INVALID` / `MECHANICS_ID_REQUIRED` / `MECHANICS_VERSION_MISMATCH` / `MECHANICS_NOT_REGISTERED` / `MECHANICS_SCRIPT_LOAD_FAILED` / `MECHANICS_SCRIPT_NO_DOM`；
  - `ensureForWorld(id)` / `preloadAll()`。
- 加载成功后脚本按页面会话缓存并保持注册；无卸载生命周期（页面级共享注册表，脚本应幂等）。

### 3. 应用与模拟器

- `web/app/play.js`：`selectWorld` / `resumeRun` 变为先 `ensureMechanicsLoaded(payload)` 的 Promise 流程，成功后才构造 `World`；世界选择用递增序号丢弃过期异步结果；失败输出 `[app] mechanics load failed: ...` 并中止，不静默降级。
- `tools/simulate.mjs`：构造 `World` 前按同一白名单读取 `web/<script>` 执行并校验注册 id / `minVersion`；已注册/已执行跳过；机制世界自动进入无头模拟。

### 4. 权限边界

- `web/mechanics/*.js` 属于随 `web/` 分发的一方可信源码（页面全局权限），只能经严格白名单路径由 `<script src>` 加载；拒绝绝对路径、`..`、子目录、query/hash、`data:`/远程 URL；不 `eval` 内容 JSON 字符串。
- 现有插件沙箱边界不变：插件仍在 `sandbox="allow-scripts"` iframe 中，manifest 权限未新增机制/事件能力；插件不能访问 `IsekaiCore.registerMechanics` 或宿主窗口对象；受控插件能力留待 E4。

### 5. 门禁

- 新增 fast 步骤 `mechanics-script`（`tools/test_mechanics_script.mjs`）：路径白名单、缺省/已注册跳过、`minVersion`、并发缓存、未注册/加载失败错误码与重试、world/preload 接口、无 DOM 报错。
- `test_content_world.py`：`mechanics.script`/`minVersion` 透传与非法路径/字段矩阵。
- `test_content_world_browser.mjs`：demo 世界接入真实机制脚本（请求一次、注册 version=2、世界 config 覆盖默认 config、钩子改资源并返回自定义文案）。
- 门禁规模：fast 35 步 / full 59 步；`EXPECTED_ENGINE_DIGEST` 未变。

## 后果

- 机制型世界可以以世界包 + `web/mechanics/<name>.js` 的方式交付：选择世界/续玩/模拟器自动加载机制脚本、校验注册与版本，无需改页面/引擎/模拟器。
- 机制脚本仍是可信代码扩展点（拥有页面权限），不是沙箱化插件能力；插件 EventPack、受控声明式机制/事件注入（E4）和远程/第三方机制分发仍未做。
- 如果脚本未注册声明 id 或版本低于 `minVersion`，选择世界会失败并记录明确错误，不静默回退 `base`。
