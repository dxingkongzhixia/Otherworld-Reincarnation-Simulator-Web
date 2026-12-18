# web/compat

StorePort 兼容层（v6，ADR-0109 后只有 local / remote 两种模式）。只保留 `store-compat.js` 接入 `web/index.html`；`fallback-store-port.js` 已删除。

- `store-compat.js`：经典脚本 + IIFE，暴露 `window.StoreCompat` 与旧 `window.Store` 的异步外观。
  - `create(port, options)`：创建串行队列 + 内存 snapshot 缓存的 adapter；`options.suspended` 用于 remote 未登录提示位，阻止 `ready()/open()` 与初始化期间的写自动打开远程 store。
  - `installLegacy(port, options)`：安装兼容 `window.Store` 外观（`init/hydrate/push/save/saveRun/loadRun/clearRun/addLife/lives/recordLife/...`）。
  - 事件投票：adapter/Store 暴露 `getEventStats(world, eventIds)` 与 `setEventVote(world, eventId, value)`，转成 StorePort 的对象入参。
  - `hydrate(data)`：按 snapshot.profile 的所有 key 深拷贝覆盖，不维护字段白名单。
  - 写入规则：普通 profile/activeRun checkpoint 合并；`awardRain` 随 profile 同一事务提交；`recordLife`、经验雨入账、插件状态是 critical，不合并。
  - `REVISION_CONFLICT` 停止队列并置 `blocked`，交给 UI 处理，不自动合并/覆盖。
  - 没有静默回退：local/remote 打开失败返回错误给 `AppBoot`/调用方。

v1 的 `LegacyStorePort`、`DualWriteStorePort`、`store-mode.js`、`fallback-store-port.js` 与 browser IndexedDB 模式已删除（ADR-0106 / ADR-0107 / ADR-0109）。

测试：

```powershell
node tools\test_store_compat.mjs
node tools\test_store_default.mjs
node tools\test_runtime.mjs
node tools\test_local_entry.mjs
node tools\e2e_local.mjs
node tools\test_remote_entry.mjs
```
