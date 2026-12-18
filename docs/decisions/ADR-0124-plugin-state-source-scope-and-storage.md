# ADR-0124：插件持久化收口 —— EventPack / 源码 scope / 插件 storage

- 状态：**已被 ADR-0125 取代（旧插件平台持久化/scope/storage，整体退役；不迁移、不适配）**
- 历史状态：已接受（本地改动）
- 日期：2026-12-18
- 关联：`web/plugins/plugin-manager.js`、`web/plugins/plugin-host.js`、`web/plugins/plugin-source-store.js`、`web/plugins/plugin-entry.js`、`web/app/play.js`、`tools/test_plugin_*.mjs`、`docs/PLUGIN-EVENTPACK.md`、`web/plugins/README.md`、`ADR-0063`、`ADR-0115`、`ADR-0123`

## 背景

ADR-0123 收口了插件与 E1–E4 的状态/属性对齐，并列出三项需要单独拍板的遗留：

1. EventPack 不持久化，刷新后由插件代码重新注册；若玩家在注册完成前续玩，World 可能缺插件事件，停在插件事件上的存档会被清理。
2. `PluginSourceStore` 仅按 `pluginId` 存源码，不随账号隔离，也不校验源码 manifest 与已授权 manifest 一致。
3. 插件 `storage` 仅在 host 实例内存，不跨刷新。

## 决策

### 1. EventPack 随 `plugin_state` 持久化 + 就绪门控

- `PluginManager` 为每个已启用插件在 `plugin_state` 的 `isekai.plugin-manager` 记录里保存 `eventPack`（`PluginHost` 成功 `eventpack.set` 后的规范化包；`eventpack.clear`/禁用/卸载/启用失败清空）。记录仍不含源码（源码仍在 source store）。
- `restore()` 读取 `plugin_state` 后、启动 host / 发送 `onPacksReady` 前，对 `enabled:true` 且 manifest 含 `content:events` 的插件重新校验并 `PluginEventPack.setPluginPack`；持久化包无效/冲突/缺权限时跳过并记录该插件错误，不阻断其他插件与游戏。
- `plugin-entry.js` 暴露 `PluginEntry.packsReady`（`restore()` 加载并恢复持久化包后 resolve；读取失败也在 `ready` 的 catch 中 resolve），并把 `PluginEntry.sourceScope` 暴露为测试/调试信息。
- `web/app/play.js` 的 `selectWorld()` / `resumeRun()` 在构建 `World` 前等待 `PluginEntry.packsReady`（不存在或失败均不阻塞）。已在进行中的一世仍保持当前 World；刷新/重启后即使插件代码延迟重新 `eventpack.set`，持久化包也已生效。

### 2. 插件源码按账号/模式 scope 隔离 + manifest 一致性校验

- `PluginSourceStore.create({ scope })` 支持静态字符串或函数 scope；有 scope 时 IndexedDB 键为 `scope:<encodeURIComponent(scope)>:<pluginId>`，无 scope（旧调用/测试）保持裸 `pluginId`。
- `plugin-entry.js` 的 scope：hosted 已登录取 `remote:<guestId 或 displayName>`；hosted 未登录取 `remote:unauthenticated`；其余 local 取 `local`（每次读写按当前账号解析）。
- `local` scope 兼容旧版裸 `pluginId` 记录读取，并在下一次 scoped `put`/`delete` 时清理旧记录；remote 不回落裸键，避免跨账号读取。
- `PluginManager.restore()`/`enable()` 取回源码后校验 `source.manifest` 与 `plugin_state` 中已授权 manifest 的规范化 JSON 一致；不一致抛 `PLUGIN_MANIFEST_MISMATCH`，不启动 host、不执行源码。`install`/`uninstall`/`list`/`clear` 都走当前 scope。

### 3. 插件 `storage` 持久化

- `PluginHost` 支持 `initialStorage`（按 JSON 规范化种子值与已用字节数）和 `onStorageChange(pluginId, data)` 回调；存储操作先计算新状态并调用回调，持久化成功后才提交内存 Map（失败不提交并返回错误）；配额仍按 manifest `storage.quotaBytes` 强制，JSON 不可序列化值返回 `PLUGIN_STORAGE_INVALID`。
- `PluginManager` 把 storage 快照写入 `plugin_state` 的插件记录（非空才写），并把 `initialStorage` 传给下次 host；`onStorageChange` 在 host.start 期间（enabled 尚为 false）也能保存；禁用保留 storage，卸载随插件记录删除。
- `PluginManager.save()` 增加链式队列，避免 restore/回调/启停并发调用 `savePluginState` 打乱 revision 顺序。

## 测试

- `tools/test_plugin_eventpack.mjs`：新增 host storage 初始值/回调/删除/配额用例；新增真实 `PluginManager` + 持久化 `eventPack` 的恢复链路（host 不重新注册时仍注入事件、`onPacksReady` 触发、禁用后移除持久化包）。
- `tools/test_plugin_manager.mjs`：新增 storage 持久化并在 restore 时作为 `initialStorage` 传回、manifest 被篡改时 `PLUGIN_MANIFEST_MISMATCH` 且不启动 host。
- `tools/test_plugin_source.mjs`：新增同一 IndexedDB 内 alice/bob/local 三 scope 隔离、动态 scope 函数、local 旧裸键兼容/清理、scoped delete/clear 互不影响。
- `tools/test_plugin_entry.mjs`：harness 插件先读后写 storage，断言首次为空、写入进入 `plugin_state`、刷新/auto-resume 后读到旧值；断言 local scope。
- `tools/test_plugin_eventpack_browser.mjs`：插件 `eventpack.set` 延迟 1.2s，刷新后仅等 `packsReady` 即验证持久化事件已合并且插件代码尚未重新注册；禁用后从 `plugin_state` 移除 eventPack。
- 既有 `test_plugin_host`、`test_plugin_manager_ui` 保持通过。

## 后果与仍存边界

- 插件状态仍全部位于 v6 `save_state.data_json.pluginState`（schema 不变），随存档导出/导入/备份；大 EventPack/storage 会增大 plugin_state，但仍受 EventPack 256 KiB/100 条与 manifest storage 配额约束。
- 插件源码仍是浏览器本地 IndexedDB（不随账号同步、不服务端存储、不随导出包携带）；同账号用户用开发者工具修改本地源码本身无法被阻止，但 manifest 与已授权记录不一致时会被拒绝；其他账号在同源的源码不再被复用/覆盖。
- 旧版 hosted 模式在引入 scope 前以裸键存下的源码不会自动迁移到新 scope（避免跨账号归属错误）；需重新导入一次插件。
- 未改：插件签名/来源校验、崩溃隔离、`ui.register` 实际渲染、消息频率限制等 ADR-0063 已知限制。
