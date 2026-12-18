# ADR-0106：废弃 v1 存储并升级 v5 文档型存档

- 状态：已接受；其中 v4→v5 自动迁移与 `v4` 模式名已被 ADR-0107 取代（v4 亦全盘丢弃）
- 关联：`db/schema-v5.sql`、`web/adapters/store/*`、`web/compat/*`、`web/runtime/*`、`tools/serve.py`、`tools/store_server.py`、`server/api_v1.py`、`tools/backup_hosted.py`、`tools/restore_hosted.py`、`docs/HANDOVER.md`

## 背景

v1（localStorage + `serve.py` `/api/*` + schema v3）是前期试验版本，与 v4/v5 StorePort 并存后带来四层复杂度：

1. 两套 schema（v3 `schema.sql` 与 v4 `schema-v4.sql`）与两套本地接口；
2. `LegacyStorePort` / `DualWriteStorePort` / `?store=v1` / `?dualwrite=1` / `store-mode.js` 迁移与双写链路；
3. profile / activeRun / awardRain 在 SQLite 中按字段拆成多张表，新增字段要在 JS、Python、SQL 多处同步；
4. 回退路径把 local RPC、remote、legacy v1 交织在一起。

用户决定：**v1 正式废弃；已有 v1 localStorage 存档彻底丢弃，不做迁移**。

## 决策

### 1. 删除 v1 存储

- 删除 `web/store.js`、`web/store-mode.js`、`web/compat/legacy-store-port.js`、`web/compat/dual-write-store-port.js`、`db/schema.sql`、`tools/migrate_v3_v4.py`、`tools/test_migrate_v3_v4.py` 及 dual-write / store-mode 测试；
- `web/index.html` 移除 v1 迁移弹窗、`btn-store-mode` 与相关脚本，静态加载全部 v5 适配器；
- `tools/serve.py` 仅保留静态托管、`GET /api/health` 与同源 `POST /api/v1/store/rpc`；删除 `/api/save|/api/run|/api/life|/api/lives` 与 `--db`（统一 `--db` 指向 v5 SQLite，默认 `saves/isekai-v5.db`）；
- `web/runtime/store-default.js` 只接受 `v4` / `local` / `remote`；`?store=v1` 与 `?dualwrite=1` 回落到协议默认（`file://` → v4，`http(s)` → local）；
- `Meta.load()` 不再读取 `isekai.meta.v1`，`Meta.save()` 不再写 localStorage。

### 2. 保留三种 v5 落盘位置

同一个 StorePort 契约，同一种逻辑数据：

- `file://` → `BrowserSqliteStore`（sql.js + IndexedDB）
- `http(s)` → `LocalSqliteStore`（同源 `/api/v1/store/rpc`）
- `?store=remote` → `RemoteSqliteStore`（hosted API）

新增轻量 `web/compat/fallback-store-port.js`：local/remote 打开失败时回退 `BrowserSqliteStore`（离线 v5），不再回退 v1。remote 未登录时使用浏览器 v5 作为本地 guest 存储。

### 3. Schema v5：四块状态存一份 JSON 文档

`db/schema-v5.sql` 是唯一游戏 Schema：

- `profiles`：身份、账号、`revision`
- `save_state(profile_id, data_json, updated_at)`：存 `{ profile, activeRun, awardRain, pluginState }` 整份 JSON
- `lives` / `life_events`：保留关系表用于人生历史列表/详情
- `save_revisions`：每次写入的 revision 审计
- `accounts` + hosted 认证表（`auth_*`）保留

新增普通业务字段只需改 `meta-core.js` 的 `blank()` / `normalize()` 与 UI，无需改 SQL 列、Python 字段映射或 `ALTER TABLE`。

### 4. 迁移与容错

- 只保留 **v4 → v5** 自动迁移：
  - JS：`web/adapters/store/sqlite-core.js` 的 `ensureSchema()`，供 `BrowserSqliteStore` 打开旧 IndexedDB 字节与导入旧 bundle 时执行；
  - Python：`tools/store_server.py` 的 `migrate_v4_to_v5()` / `ensure_database()`，供 `serve.py`、`LocalSqliteStore` 与 `server/api_v1.py` 启动时执行；
  - 迁移读取 v4 `profile_state` / `bond_roles` / `used_codes` / `active_runs` / `award_rains` / `award_balls` / `plugin_state` 生成 `save_state.data_json`，保留 `lives` / `life_events`，删除旧业务表并将 `schema_version` 置为 `5`。
- hosted 导出/导入、备份/恢复改为 v5；hosted 导入与本地导入也兼容自动迁移 v4 bundle；
- `StoreCompat.hydrate()` 改为整块拷贝 snapshot.profile，不再维护 `PROFILE_KEYS` 字段清单；
- `CheckpointCoordinator` 移除 legacy 0ms 分支：v5 的 browser/local/remote 统一普通 checkpoint 400ms 防抖，run checkpoint 仍 eager 0ms。

### 5. 测试与旧 e2e

- 删除 v1 专用 `e2e_media.mjs` / `e2e_run.mjs` / `e2e_award.mjs`（由 `e2e_v4` / `e2e_local` / `test_restoration_play_ui` / `test_runtime` / `test_store_ports` / `test_remote_entry` 覆盖对应 v5 行为）；
- 其余浏览器测试改为 `?store=v4`，并通过 v5 StorePort/IndexedDB 种子与校验，不再读取 `isekai.meta.v1` / `isekai.run.v1`；
- 新增 `test_migrate_v4_v5.mjs` 与 `test_migrate_v4_v5.py` 覆盖 JS/Python 迁移；`test_store_default`、`test_runtime`、`test_local_entry`、`test_v4_entry`、`test_remote_entry`、`test_fallback_mode`、`test_plugin_entry` 同步更新；
- `tools/fixtures/schema-v4.sql` 仅作为迁移测试夹具保留。

## 验证

- 快 gate `node tools/check.mjs --json` → `ok=true`（含 `migration-v5-js` / `migration-v5-py`、`store-ports`、`store-compat`、`store-runtime`、`backup-restore`、`export-import` 等）。
- 浏览器：`e2e.mjs`、`e2e_v4.mjs`、`e2e_local.mjs`、`e2e_meta.mjs`、`e2e_gift.mjs`、`test_v4_entry.mjs`、`test_local_entry.mjs`、`test_remote_entry.mjs`、`test_restoration_play_ui.mjs`、`test_screen_adaptation.mjs`、`test_plugin_entry.mjs`、`test_fallback_mode.mjs`、`test_resource_chain.mjs`、`test_resource_cache_protocols.mjs`、hosted/API 测试均 PASS。
- 手工：v4 旧库（JS/Python）自动迁移到 v5；v5 StorePort 全流程（profile/run/life/award/plugin/export/import）通过；`serve.py` 旧 `/api/*` 返回 404。

## 后果

- 只保留一套游戏 Schema、三种落盘位置、零字段级 SQL 映射；后续加普通存档字段只改核心逻辑。
- 旧 v1 localStorage 与 v3 本地 SQLite 数据不再读取/迁移；需要保留的 v1 数据必须使用旧版本自行导出。
- `StoreCompat` / `window.Store` 同步外观仍保留（应用层无痛），但底层不再接任何 legacy v1 端口；后续可再评估是否彻底异步化。
- 无资源/manifest 变化，relay 无需更新。
