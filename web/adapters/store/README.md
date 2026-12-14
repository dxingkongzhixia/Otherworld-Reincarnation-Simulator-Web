# web/adapters/store

P4 StorePort adapters. Loaded by `web/index.html` only for opt-in modes:
`?dualwrite=1` (observation), `?store=v4` (BrowserSqliteStore primary),
`?store=local` (LocalSqliteStore primary) and `?store=remote` (RemoteSqliteStore primary).

| File | Role |
|---|---|
| `sqlite-core.js` | Shared SQL logic over a sql.js database handle: snapshot, checkpoint, recordLife, award collect, lives, plugin state |
| `browser-sqlite-store.js` | `BrowserSqliteStore`: sql.js + IndexedDB, pending-key persistence |
| `local-sqlite-store.js` | `LocalSqliteStore`: HTTP client for `tools/store_server.py` |
| `remote-sqlite-store.js` | `RemoteSqliteStore`: hosted API v1 client (`server/api_v1.py`)，含按用户 export/import |
| `schema-v4.js` | Generated embed of `db/schema-v4.sql` for file:// |

Browser requirements:

```html
<script src="web/vendor/sql.js/sql-wasm.js"></script>
<script src="web/vendor/sql.js/sql-wasm-base64.js"></script>
<script src="web/adapters/store/schema-v4.js"></script>
<script src="web/adapters/store/sqlite-core.js"></script>
<script src="web/adapters/store/browser-sqlite-store.js"></script>
```

`BrowserSqliteStore` never fetches `.wasm` from `file://`; it uses the embedded
base64 asset (`__ISEKAI_SQL_WASM_BASE64__`). P0-2 proved relative fetch is
blocked by CORS.

Local mode:

```powershell
python tools/store_server.py --db _tmp/storeport-p4/local.db --port 8794
```

```js
const local = LocalSqliteStore.create({
  baseUrl: 'http://127.0.0.1:8794/api/v1/store/rpc',
});
```

Since ADR-0061 `http(s)` pages default to local mode and `web/runtime/runtime-boot.js` points it at the
same-origin `location.origin + '/api/v1/store/rpc'` (served by `tools/serve.py`, falling back to v1 when
unreachable); `?localBase=` overrides. `tools/store_server.py` on 8794 stays the `file://` default.

Tests:

```powershell
node tools/test_store_ports.mjs
```

The test uses real sql.js, fake IndexedDB for BrowserSqliteStore, and spawns
`tools/store_server.py` for LocalSqliteStore. It covers profile checkpoint,
active run, checkpoint awardRain, recordLife/events (both `{life, events}` and
v1 flat shape), award rain collect/idempotence, lives, plugin state, export, and
BrowserSqliteStore persistence across close/open.

Real `file://` harness: `_tmp/storeport-p4/run-browser.mjs` (writes, reloads,
verifies IndexedDB persistence without `--allow-file-access-from-files`).
