# web/adapters/store

v6 StorePort 客户端适配器（ADR-0109 后只有两种模式）。`web/index.html` 静态加载两个适配器，运行时由 `store-default.js` 决定。

| File | Role |
|---|---|
| `local-sqlite-store.js` | `LocalSqliteStore`：本地一键启动（`tools/serve.py`）同源 `/api/v1/store/rpc` 客户端；不缓存 IndexedDB，不落本地 guest 假存档 |
| `remote-sqlite-store.js` | `RemoteSqliteStore`：hosted API v1 客户端（`server/api_v1.py`），含按用户 export/import 与 event-votes/event-stats |

已删除（ADR-0109）：`browser-sqlite-store.js`、`sqlite-core.js`、`schema-v6.js`、`web/vendor/sql.js/*`、`web/compat/fallback-store-port.js`。SQLite Schema（`db/schema-v6.sql`）只由 Python 存储实现（`tools/store_server.py` / `server/api_v1.py`）读写，不再有两份 JS/Python 核心。

## Schema v6（由 Python Store 维护）

- `profiles`：身份与 `revision`
- `save_state(profile_id, data_json, updated_at)`：`{ profile, activeRun, awardRain, pluginState }` 一份 JSON（不含投票）
- `lives` / `life_events`：人生历史关系表
- `save_revisions`：revision 审计
- `event_votes(voter_key, world, event_id, value)`：每设备/档案每事件一票（±1；取消即删行）
- `event_stats(world, event_id, like_delta, dislike_delta)`：聚合增量，不保存原版静态基数
- `accounts` 与 hosted 认证表

只接受 `schema_version = 6`；打开 v5 库会自动补齐两张投票表并把 `profile.eventVotes` 迁出（`schema_version` 变 6）。旧 v1/v3/v4 存档、browser IndexedDB `isekai-wasm-v5` 全部废弃、不迁移；v4 及更早数据库会返回/抛出 `MIGRATION_REQUIRED`。v5 DDL 只保留在 `tools/fixtures/schema-v5.sql` 供迁移测试。

StorePort 投票方法（对象入参）：`getEventStats({ world, eventIds })` / `setEventVote({ world, eventId, value })`；`StoreCompat` 的 `window.Store` 外观把它们包装成位置参数 `getEventStats(world, eventIds)` / `setEventVote(world, eventId, value)` 供 `web/app/event-votes.js` 使用。

## 模式

- **local**：`start-local.bat` / `start-local.sh` 启动 `tools/serve.py`；页面同源 `/api/v1/store/rpc`，落本地 `saves/isekai-v5.db`（文件名沿用，schema 自动 v6）。`?localBase=` 仅保留给测试夹具。
- **remote**：`?store=remote` + hosted `server/api_v1.py`；登录由 `web/remote-auth.js` 处理。
- local RPC 不可达：`AppBoot` 返回错误，`app.js` 显示 `#boot-error` 重试层；不再回退 IndexedDB。
- 直接 `file://`（无测试钩子）：`index.html` 立即显示 `#file-blocked` 静态指引，不初始化 Store、不发请求；`?localBase=` / `?store=remote&remoteBase=` 只作内部测试钩子。
- remote 未登录/会话失效：停在 `RemoteSqliteStore`（closed）+ 登录浮层；不再有 browser guest 或“先用本地”按钮。

## Tests

```powershell
node tools/test_store_ports.mjs      # LocalSqliteStore（临时 store_server）+ 投票/导出导入
node tools/test_local_entry.mjs      # 本地一键入口 + 断连错误层 + serve.py
node tools/e2e_local.mjs             # 真实 Chrome 走完一生（serve.py）
python tools/test_embedded_python.py # 内置 Python 运行库（Windows/Linux）
```
