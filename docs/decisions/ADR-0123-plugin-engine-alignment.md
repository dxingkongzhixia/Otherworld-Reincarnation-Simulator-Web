# ADR-0123：插件与引擎 E1–E4 能力对齐（session 资源 + EventPack 属性解析）

- 状态：**已被 ADR-0125 取代（旧插件平台对齐，整体退役；不迁移、不适配）**
- 历史状态：已接受（本地改动）
- 日期：2026-12-18
- 关联：`web/plugins/plugin-entry.js`、`web/plugins/plugin-host.js`、`web/plugins/event-pack.js`、`tools/test_plugin_eventpack.mjs`、`tools/test_plugin_entry.mjs`、`docs/PLUGIN-EVENTPACK.md`、`web/plugins/README.md`、`docs/ENGINE-*.md`、`docs/CONTENT-WORLDS.md`、`docs/ARCHITECTURE.md`、`ADR-0112`、`ADR-0113`、`ADR-0114`、`ADR-0115`

## 背景

插件仍应保持独立沙箱与声明式 EventPack，不需要并入引擎或新增机制权限；但引擎 E1–E4 引入的两类信息此前没有完全反映到插件侧：

1. E2 自定义资源已进入 `Session.resources`，但插件 `session.get` 只返回 `attrs`，插件无法读取当前资源值。
2. `World` 的属性定义优先取 `payload.attributes`，否则取 `mechanics.attrs`（含 E3 机制脚本注册的自定义属性）；`PluginEventPack.validateForWorld` 却只认 `payload.attributes` 或原版八维，会误拒机制属性事件或误放行未声明键。
3. `ENGINE-MECHANICS.md` / `ENGINE-ATTRIBUTES.md` / `CONTENT-WORLDS.md` / `ARCHITECTURE.md` 仍把 E3/E4 写成“待做”，与现状不符。

## 决策

### 1. 插件 `session.get` 增加脱敏 `resources`

- `plugin-entry.js` 的 `readSession()` 在 `attrs` 外增加 `resources`：仅保留 number/string/boolean 标量，非对象/嵌套值丢弃；未开局或无资源时为空对象/null，与 `attrs` 一致。
- 不暴露资源/属性定义、存档对象、账号、token 或 `mechanicsState`；`plugin-host.js` 的 `read:session` 权限边界不变。

### 2. EventPack 属性 key 解析与引擎一致

- `event-pack.js` 的 `attrKeysOf(basePayload)`：`payload.attributes` 非空时用其 key；否则若 `payload.mechanics` 可由 `window.IsekaiCore.resolveMechanicsSpec` 解析，则用解析出的 `mechanics.attrs` key；仍不可解析时回落原版八维（与无机制世界一致）。
- `plugin-host.js` 处理 `eventpack.set` 时，先按 `payload.world` 取 `IsekaiContent.rawPayload(world)`，调用 `IsekaiMechanicsLoader.ensureForPayload(basePayload)` 尝试加载该世界的 E3 机制脚本并校验版本；加载成功/失败都不改变 EventPack 的错误语义，失败时后续校验按上面的回落规则处理。
- 资源 key 仍只认世界声明的 `resources`；插件仍不能注册机制、不能修改 `payload.attributes/resources/mechanics`。

### 3. 文档同步

- 更新上述引擎文档中 E3/E4 的完成状态与指向；`PLUGIN-EVENTPACK.md`、`web/plugins/README.md` 同步 key 解析与 `session.get` 字段。

## 测试

- `tools/test_plugin_eventpack.mjs`：新增 mechanics-only 属性世界（`mechanics.attrs` 自定义 `hp/str`）校验与真实 `World`/`Rec` 解析；新增 `PluginHost` 在 `eventpack.set` 前调用 `IsekaiMechanicsLoader` 注册延迟机制的用例。
- `tools/test_plugin_entry.mjs`：harness 会话桩增加 `resources` 与嵌套脏值，断言 `session.get.resources` 只保留脱敏标量。
- 验证：`node tools/check.mjs --json` → **ok=true，32 pass / 5 skip**；`test_plugin_eventpack`、`test_plugin_entry`（harness + real page）、`test_plugin_eventpack_browser`、`test_plugin_host`、`test_plugin_manager`、`test_plugin_manager_ui` 均 PASS。

## 明确未改（后续单独决策；三项均已由 ADR-0124 实现）

- **EventPack 仍不持久化到 `plugin_state`**：刷新后由插件 autoResume 重新注册。若玩家在插件 iframe/代码完成注册前点击「继续上一世」，World 可能缺少插件事件；若存档正停在插件事件上会走既有失败路径清 run。修复需要持久化已校验事件包或给世界构建加插件就绪门控，会改 ADR-0115 的存档/生命周期约定。
- **插件源码仍按 `pluginId` 存在浏览器 IndexedDB（`isekai-plugin-sources`）**，不随存档/账号隔离；不同账号/档案安装同 id 插件可能互相覆盖源码而沿用本账号持久化的 manifest 授权。修复需要按账号/清单指纹命名空间化或校验源码 manifest 一致性。
- 插件 `storage` 仍只在 host 实例内存中，不跨刷新。
