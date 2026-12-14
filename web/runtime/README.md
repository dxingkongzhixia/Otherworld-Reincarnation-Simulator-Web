# web/runtime

P5 Runtime / Application prototype. `runtime-context.js` + `runtime-boot.js` 已接入 `web/index.html` 的入口桥接。

- `runtime-boot.js`：把 v1 `window.Store` 包成 LegacyStorePort，创建 RuntimeContext，并通过 StoreCompat 替换 `window.Store`。
- `runtime-context.js`：`create`、`boot`、`selectStore`、`toJSON`、`flush/close`。
- `store-default.js`：模式判定的唯一实现（`window.IsekaiStoreMode.resolve()`）。
- `../app/checkpoint-coordinator.js`: `window.CheckpointCoordinator`
  - app-level debounce for profile/run/plugin checkpoints
  - pagehide/visibilitychange flush
  - `critical(name, fn)` flushes first, never merges critical work

当前的入口链（ADR-0057 + ADR-0061）：

```text
web/core/engine/engine-core.js + web/core/meta/meta-core.js
        │
   window.Store (StoreCompat facade)
        │ StoreCompat
        ▼
LegacyStorePort → v1 store.js (localStorage / serve.py)   ← ?store=v1（唯一完整 legacy 路径）
        │
        ▼  仅 v4 主路径：首次打开一次性导入 legacy，然后断开 legacy 镜像（M6）
DualWriteStorePort (mirror:false, fallback:legacy)
        │
        ├─ file://      → BrowserSqliteStore（sql.js + IndexedDB）
        ├─ http(s)      → LocalSqliteStore（同源 /api/v1/store/rpc，serve.py 挂载）
        └─ ?store=remote → RemoteSqliteStore（hosted API）

?dualwrite=1 → LegacyStorePort primary + BrowserSqliteStore observation mirror（观察模式，仍保留镜像）
```

默认按协议区分（`store-default.js` 的 `defaultMode()`）：

- `file://` → v4（`BrowserSqliteStore`，不加载 `local-sqlite-store.js`）
- `http(s)` → local（`LocalSqliteStore`，同源 `/api/v1/store/rpc`）

`?store=v1` 是强制旧路径的入口，且完全不加载 sql.js/local 适配器；`?store=v4` /
`?store=local`（`?localBase=` 可覆盖 RPC 地址）/`?store=remote` 仍可显式指定。
`http(s)` 的 local 默认地址由 `runtime-boot.js` 直接指向 `location.origin + '/api/v1/store/rpc'`；
`file://` 下 `?store=local` 不传 `?localBase=` 时仍用 `LocalSqliteStore` 自带的
`http://127.0.0.1:8794/api/v1/store/rpc`（`tools/store_server.py`）。

v4 主路径（v4/local/remote）的 `DualWriteStorePort` 带 `mirror:false`：首次打开把 legacy
存档一次性导入空的主库（`seedFrom:'secondary'`），随后 `_detachSecondary()` 关闭并丢弃 legacy
端口；之后所有写入只进主库（ADR-0061 / M6）。`fallback: legacy` 仍在主库打不开时把页面切回 v1
（local RPC 不可达、IndexedDB 不可用都走这条，不白屏）。

仍待做：`?store=remote` 的 hosted 运维加固（见 ADR-0058/0059）、app UI/checkpoint 细化。

Test:

```powershell
node tools\test_runtime.mjs
```

The test loads real `web/data/magic.js`, `web/core/engine/engine-core.js`,
`web/core/meta/meta-core.js`, the Browser store, StoreCompat, RuntimeContext
and CheckpointCoordinator in one VM; boots
the runtime, hydrates Meta, starts a real Session, saves/loads an active run,
records a life, and checks coordinator checkpoints. It uses fake IndexedDB and
does not touch formal saves.
