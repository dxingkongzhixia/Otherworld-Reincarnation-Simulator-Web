# web/runtime

P5 Runtime / Application 入口。`runtime-context.js` + `runtime-boot.js` 接入 `web/index.html`。

- `store-default.js`：模式判定唯一实现（`window.IsekaiStoreMode.resolve()`）。
  - 优先级：显式 `?store=browser|local|remote` > 记住的 `browser|local` > 协议默认。
  - 协议默认：`file://` → `browser`，`http(s)` → `local`。
  - 已删除的 `?store=v1` / `?store=v4` / `?dualwrite=1` 会被忽略并回落到协议默认。
- `runtime-boot.js`：创建 StorePort 与 `RuntimeContext`，通过 `StoreCompat` 替换 `window.Store`。
- `runtime-context.js`：`create`、`boot`、`selectStore`、`toJSON`、`flush/close`。
- `../app/checkpoint-coordinator.js`：`window.CheckpointCoordinator`（app-level checkpoint 防抖、pagehide/visibilitychange flush、critical 先 flush）。

## 入口链（v6）

```text
web/core/engine/engine-core.js + web/core/meta/meta-core.js + web/app/event-votes.js
        │
   window.Store (StoreCompat facade)
        │ StoreCompat（串行队列 / revision / hydrate 整份 profile / getEventStats,setEventVote）
        ▼
   StorePort（v6 schema）
        ├─ file://        → BrowserSqliteStore（sql.js + IndexedDB `isekai-wasm-v5`）
        ├─ http(s)        → LocalSqliteStore（同源 /api/v1/store/rpc，serve.py 挂载）
        │                   └─ 打开失败 → FallbackStorePort → BrowserSqliteStore
        └─ ?store=remote  → RemoteSqliteStore（hosted API）
                            ├─ 未登录：BrowserSqliteStore 作为本地 guest
                            └─ 已登录：remote 打开失败 → FallbackStorePort → BrowserSqliteStore
```

- `file://` 默认 `browser`（BrowserSqliteStore）。
- `http(s)` 默认 `local`（LocalSqliteStore，同源 RPC）。
- `?store=local` 在 `file://` 下默认连接 `tools/store_server.py` 的 `http://127.0.0.1:8794/api/v1/store/rpc`，可用 `?localBase=` 覆盖。
- v1/v4 存档（localStorage、旧 SQLite、`isekai-wasm-v2`）已废弃：不读、不写、不迁移。

## 测试

```powershell
node tools\test_store_default.mjs
node tools\test_store_compat.mjs
node tools\test_runtime.mjs
node tools\test_browser_entry.mjs
node tools\test_local_entry.mjs
node tools\test_remote_entry.mjs
```
