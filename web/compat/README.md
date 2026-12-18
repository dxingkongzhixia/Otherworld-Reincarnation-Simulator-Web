# web/compat

StorePort 兼容层（v6）。`store-compat.js` 与 `fallback-store-port.js` 接入 `web/index.html`。

- `store-compat.js`：经典脚本 + IIFE，暴露 `window.StoreCompat` 与旧 `window.Store` 的异步外观。
  - `create(port, options)`：创建串行队列 + 内存 snapshot 缓存的 adapter。
  - `installLegacy(port, options)`：安装兼容 `window.Store` 外观（`init/hydrate/push/save/saveRun/loadRun/clearRun/addLife/lives/recordLife/...`）。
  - 事件投票：adapter/Store 增加 `getEventStats(world, eventIds)` 与 `setEventVote(world, eventId, value)`，转成 StorePort 的对象入参；每个 adapter 还要把 `eventVotes` 排除在 profile JSON 之外（由 v6 核心负责）。
  - `hydrate(data)`：直接按 snapshot.profile 的所有 key 深拷贝覆盖，不再维护字段白名单。
  - 写入规则：普通 profile/activeRun checkpoint 合并；`awardRain` 随 profile 同一事务提交；`recordLife`、经验雨入账、插件状态是 critical，不合并。
  - `REVISION_CONFLICT` 停止队列并置 `blocked`，交给 UI 处理，不自动合并/覆盖。
- `fallback-store-port.js`：主 StorePort 打不开时切换到备用 StorePort（`BrowserSqliteStore` 离线 v6）；切换后 `fellBack=true`，之后所有读写只走备用端口。没有 legacy、没有镜像双写。

v1 的 `LegacyStorePort`、`DualWriteStorePort`、`store-mode.js` 已删除；v4 模式与 v4→v5 迁移也已删除（ADR-0107）。

测试：

```powershell
node tools\test_store_compat.mjs
node tools\test_store_default.mjs
node tools\test_runtime.mjs
node tools\test_browser_entry.mjs
node tools\e2e_browser.mjs
node tools\test_local_entry.mjs
node tools\e2e_local.mjs
```
