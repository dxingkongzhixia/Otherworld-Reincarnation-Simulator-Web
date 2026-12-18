# ADR-0115：插件 E4 —— 声明式 EventPack 受控事件注入

- 状态：**已被 ADR-0125 取代（旧插件 EventPack v1/旧插件平台，整体退役；不迁移、不适配）**
- 历史状态：已接受（本地改动）
- 日期：2026-12-18
- 关联：`web/plugins/event-pack.js`、`web/plugins/plugin-host.js`、`web/plugins/plugin-entry.js`、`web/core/content/registry.js`、`web/index.html`、`contracts/plugin-manifest.schema.json`、`tools/test_plugin_eventpack.mjs`、`tools/test_plugin_eventpack_browser.mjs`、`tools/check.mjs`、`docs/PLUGIN-EVENTPACK.md`、`web/plugins/README.md`、`ADR-0112`、`ADR-0113`、`ADR-0114`

## 背景

E1～E3 让世界包/机制脚本具备属性、资源、HUD、钩子与可信脚本加载；不可信用户插件仍只能读会话/历史、发通知、自存数据与受限联网，不能影响玩法内容。E4 需要一个不破坏插件沙箱边界的受控内容注入通道：声明式、可校验、可覆盖/清理、不破坏基础事件与存档。

## 决策

### 1. 权限与协议

- manifest 权限枚举新增 `content:events`（`contracts/plugin-manifest.schema.json`、`PluginHost.PERMISSIONS`）；权限确认框新增说明与警告。插件在 sandbox iframe 通过 `request('eventpack.set', pack)` / `request('eventpack.clear', {})` 使用；`PluginHost` 在调用前 `_require('content:events')`，拒绝时 `PERMISSION_DENIED`。
- `PluginHost.stop()`（禁用/卸载/宿主停止）清理该插件已注册的事件包；事件包不写入 `plugin_state`，刷新后由 autoResume 启动插件重新注册（插件入口执行注册调用）。

### 2. EventPack 格式与校验（`web/plugins/event-pack.js`）

- `isekai-eventpack` v1：`{format, version:1, world, add:[events]}`，**add-only**（拒绝 `patch`/`remove`/未知顶层字段）。
- 事件字段白名单与构建器一致（`FIELDS` 45 + 原版兼容 6 + `id` + E2 通用 4）；`content` 非空 ≤4000 字符；标量 string/number 有限；E2 maps 结构/整数/`min<=max` 校验；单包 ≤100 条事件、≤256 KiB。
- 插件事件 ID 保留段 `[900000000, 999999999]`；不能 `id==pid`（禁止根）；`pid` 必须指向基础世界已有事件或同包新增事件；不能与基础/其他启用插件 ID 冲突（`EVENTPACK_CONFLICT`）；E2 key 必须已声明。同一插件再次 set 覆盖自己的包；失败不修改旧包。
- `validateShape` 纯结构校验；`validateForWorld` 对照世界 payload 校验引用/冲突/E2 key；`setPluginPack/clearPluginPack/getPluginPack/listPluginPacks/injectPayload` 运行期存储与注入；`injectPayload` 按构建器规则转换为紧凑行（有 E2 字段时 49 列），只返回合并后的浅拷贝、不修改原始 payload；无生效包返回原对象。

### 3. 注册表与页面结合

- `web/core/content/registry.js` 新增 `rawPayload(id)`；`payload(id)` 在存在 `window.PluginEventPack` 且该世界有生效插件包时注入合并事件，否则返回原始对象。应用 `WORLD_DATA.payload()` 因此自动拿到合并后的世界；`play.js` 选择世界/续玩构建 `World` 时生效；已进行中的一世不变，下次选择/续玩/刷新生效。`tools/simulate.mjs` 不加载插件。
- 禁用/卸载插件 → host.stop 清除包 → 新构建 World 不再含插件事件；原始 payload 始终不变。v6 存档结构不变；插件事件按普通事件 id 记录在历史/consumed；若存档当前事件来自被移除的插件，恢复走既有失败路径清理 run（不伪造事件）。停留在基础事件的运行可在插件禁用后继续恢复。

### 4. 权限边界

- 插件只能提交声明式 JSON，不执行钩子/脚本/表达式；不能 patch/remove 基础事件或自造根；仍不能访问 `IsekaiCore`/`registerMechanics`/DOM/Store/Cookie；E3 机制脚本仍为 `web/mechanics/` 下可信一方代码，与插件隔离。
- 确认框显式说明 EventPack 范围（只追加、保留 ID 段、下次进入世界生效、禁用/卸载后不再注入）。

### 5. 门禁

- 新增 fast `plugin-eventpack`（`tools/test_plugin_eventpack.mjs`）：结构/ID/引用/冲突/E2/限制矩阵、set/覆盖/clear、registry raw/payload、引擎 World/Rec 解析、PluginHost 权限/set/clear/stop/未知方法。
- 新增 full browser `plugin-eventpack-browser`（`tools/test_plugin_eventpack_browser.mjs`）：真实 index + PluginEntry + sandbox iframe 插件；确认框权限说明、注入/合并、无权限拒绝、真实开局魔幻世界含插件事件、刷新 autoResume 重新注入、禁用后移除、无页面/控制台错误。
- 门禁规模：fast 36 步 / full 61 步；`EXPECTED_ENGINE_DIGEST` 与内置世界产物不变。

## 后果

- 插件首次能通过受控声明式通道向已有世界追加事件，并与 E2 属性/资源/事件通用字段兼容；生命周期/冲突/权限/卸载边界清晰。
- 限制：EventPack 仅 add；不能修改/删除基础事件、不能新增根事件/新世界、不能跨插件引用 pid；包不持久化到 `plugin_state`（由插件启用时重新注册）；插件事件只在下次构建 World 生效；存档停在已移除插件事件上时续玩会失败并清理。
- 后续可选：EventPack 版本迁移/持久化、多包/命名空间、受控 patch（不推荐）、插件事件来源元数据与 UI 标识、机制插件沙箱声明式规则（若需要）。
