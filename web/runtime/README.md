# web/runtime

P5 Runtime / Application prototype. `runtime-context.js` + `runtime-boot.js` 已接入 `web/index.html` 的入口桥接。

- `runtime-boot.js`：把 v1 `window.Store` 包成 LegacyStorePort，创建 RuntimeContext，并通过 StoreCompat 替换 `window.Store`。
- `runtime-context.js`：`create`、`boot`、`selectStore`、`toJSON`、`flush/close`。
- `../app/checkpoint-coordinator.js`: `window.CheckpointCoordinator`
  - app-level debounce for profile/run/plugin checkpoints
  - pagehide/visibilitychange flush
  - `critical(name, fn)` flushes first, never merges critical work

P5 presently runs the **bridge + dual-write observation** stage:

```text
v1 engine.js / meta.js
        │
   window.Store (StoreCompat facade)
        │ StoreCompat
        ▼
LegacyStorePort → v1 store.js (localStorage / serve.py)
        │  ?dualwrite=1
        ▼
DualWriteStorePort → BrowserSqliteStore (IndexedDB mirror)

?store=v4   → BrowserSqliteStore primary, legacy mirror
?store=local → LocalSqliteStore primary, legacy mirror + fallback
?store=remote → RemoteSqliteStore primary, auth overlay + legacy mirror/fallback
```

Default path does not load sql.js/WASM. `?store=v4` flips the chain so
BrowserSqliteStore is primary and the legacy store is the compatibility mirror;
first open imports the v1 profile + active run. `?store=local` uses
LocalSqliteStore against `tools/store_server.py`, and `?store=remote` uses
RemoteSqliteStore against `server/api_v1.py` with a login/bind overlay. Both
fall back to legacy when the server/token is unavailable. Still to do:
Cookie/CSRF/refresh hardening, official default switch, and remaining app
UI/checkpoint work.

Test:

```powershell
node tools\test_runtime.mjs
```

The test loads real `web/data/magic.js`, `engine.js`, `meta.js`, the Browser
store, StoreCompat, RuntimeContext and CheckpointCoordinator in one VM; boots
the runtime, hydrates Meta, starts a real Session, saves/loads an active run,
records a life, and checks coordinator checkpoints. It uses fake IndexedDB and
does not touch formal saves.
