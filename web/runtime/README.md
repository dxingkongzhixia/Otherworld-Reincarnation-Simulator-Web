# web/runtime

P5 Runtime / Application 入口（ADR-0109 后只有 local / remote 两种模式）。`runtime-context.js` + `runtime-boot.js` 接入 `web/index.html`。

- `store-default.js`：模式判定唯一实现（`window.IsekaiStoreMode.resolve()`）。
  - `?store=remote` → `remote`；其余一律 `local`。
  - 不再有 `browser` 模式、`isekai.store.mode` 记忆或 `file://` 协议默认。
  - `?store=browser` / `?store=v1` / `?store=v4` / `?store=dualwrite` 均回落 `local`；`?localBase=` 仅测试钩子。
- `runtime-boot.js`：创建 StorePort 与 `RuntimeContext`，通过 `StoreCompat` 替换 `window.Store`。
  - local：`LocalSqliteStore`（同源 `/api/v1/store/rpc` 或测试 `localBase`）。
  - remote：`RemoteSqliteStore` + 登录提示位；无会话提示时标记 `__remoteAuthRequired` 并传入 `suspended`（阻止初始化期间 `Meta.save()`/插件恢复自动打开远程 store）。
- `runtime-context.js`：`create`、`boot`、`selectStore`、`toJSON`、`flush/close`。
- `../app/checkpoint-coordinator.js`：`window.CheckpointCoordinator`（app-level checkpoint 防抖、pagehide/visibilitychange flush、critical 先 flush）。

## 入口链（v6 两模式）

```text
web/core/engine/engine-core.js + web/core/meta/meta-core.js + web/app/event-votes.js
        │
   window.Store (StoreCompat facade)
        │ StoreCompat（串行队列 / revision / hydrate / suspended）
        ▼
   StorePort（v6 schema，由 Python Store 维护）
        ├─ 本地一键启动 → LocalSqliteStore（serve.py 同源 /api/v1/store/rpc）
        └─ ?store=remote → RemoteSqliteStore（hosted API + 登录浮层）
```

- 本地默认 `local`；页面只能由 `start-local.bat` / `start-local.sh` → `serve.py`（或测试夹具）提供。
- 直接 `file://`（无 `?localBase=` / `?store=remote&remoteBase=` 测试钩子）立即显示 `#file-blocked` 静态指引，不加载 app/Store、不发请求。
- 打开失败不回退：local 显示 `#boot-error`（可重试）；remote 未登录停在上层登录浮层，不写本地 guest 存档。
- browser/IndexedDB、v1/v4 存档与 `FallbackStorePort` 已删除（ADR-0106 / ADR-0107 / ADR-0109）。

## 测试

```powershell
node tools\test_store_default.mjs
node tools\test_store_compat.mjs
node tools\test_runtime.mjs
node tools\test_local_entry.mjs
node tools\test_remote_entry.mjs
```
