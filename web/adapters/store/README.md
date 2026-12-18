# web/adapters/store

v5 StorePort 适配器。`web/index.html` 静态加载全部适配器，运行时由 `store-default.js` 决定 primary。

| File | Role |
|---|---|
| `sqlite-core.js` | v5 SQLite 核心：schema 初始化、`save_state.data_json` 读写、checkpoint/life/award/plugin、lives |
| `browser-sqlite-store.js` | `BrowserSqliteStore`：sql.js + IndexedDB `isekai-wasm-v5`，pending-key 持久化 |
| `local-sqlite-store.js` | `LocalSqliteStore`：`tools/store_server.py` / `serve.py` 的 `/api/v1/store/rpc` 客户端 |
| `remote-sqlite-store.js` | `RemoteSqliteStore`：hosted API v1 客户端（`server/api_v1.py`），含按用户 export/import |
| `schema-v5.js` | 由 `db/schema-v5.sql` 生成的 file:// 内嵌 DDL |

## Schema v5

- `profiles`：身份与 `revision`
- `save_state(profile_id, data_json, updated_at)`：`{ profile, activeRun, awardRain, pluginState }` 一份 JSON
- `lives` / `life_events`：人生历史关系表
- `save_revisions`：revision 审计
- `accounts` 与 hosted 认证表

只接受 `schema_version = 5`。旧 v1/v3/v4 存档（localStorage、旧 SQLite、旧 IndexedDB `isekai-wasm-v2`、旧 v4 导出包）全部废弃、不迁移；非 v5 数据库会返回/抛出 `MIGRATION_REQUIRED`。

## Browser requirements

```html
<script src="web/vendor/sql.js/sql-wasm.js"></script>
<script src="web/vendor/sql.js/sql-wasm-base64.js"></script>
<script src="web/adapters/store/schema-v5.js"></script>
<script src="web/adapters/store/sqlite-core.js"></script>
<script src="web/adapters/store/browser-sqlite-store.js"></script>
```

`BrowserSqliteStore` 不 fetch `.wasm`，使用内嵌 base64（`__ISEKAI_SQL_WASM_BASE64__`），因此 `file://` 可用。

## Local mode

```powershell
python tools/store_server.py --db _tmp/storeport-v5/local.db --port 8794
```

`http(s)` 页面默认 `local`，`runtime-boot.js` 将地址指向同源 `location.origin + '/api/v1/store/rpc'`（`serve.py` 挂载）；`file://` 的 `?store=local` 默认连 `tools/store_server.py` 的 8794（`?localBase=` 覆盖）。打开失败由 `FallbackStorePort` 回退 `BrowserSqliteStore`，不回退旧存储。

## Tests

```powershell
node tools/test_store_ports.mjs
node tools/test_browser_entry.mjs
node tools/test_local_entry.mjs
```
