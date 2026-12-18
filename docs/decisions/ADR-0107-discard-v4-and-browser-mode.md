# ADR-0107：v4 也全盘丢弃，只保留 v5；模式名改为 browser

- 状态：已接受
- 日期：2026-12-18
- 关联：`db/schema-v5.sql`、`web/adapters/store/*`、`web/runtime/*`、`tools/store_server.py`、`server/api_v1.py`、`docs/decisions/ADR-0106-remove-v1-and-v5-document-state.md`

## 背景

ADR-0106 在删除 v1 的同时保留了 v4→v5 自动迁移（JS/Python 各一份）与 v4 导入兼容。用户随后确认：**v4 也可以全盘丢弃**，不需要再读取/迁移旧 v4 SQLite / IndexedDB / 导出包。

## 决策

1. **删除 v4 → v5 迁移代码与测试**
   - 删除 `web/adapters/store/sqlite-core.js` 的 `migrateV4` / `legacy*` 辅助；
   - 删除 `tools/store_server.py` 的 `migrate_v4_to_v5` / `legacy_*` / `V4_TABLES`；
   - `server/api_v1.py` 启动与导入校验只接受 `schema_version=5`，不再迁移 v4 bundle；
   - 删除 `tools/fixtures/schema-v4.sql`、`tools/test_migrate_v4_v5.mjs`、`tools/test_migrate_v4_v5.py` 与 check.mjs 中的 migration 步骤。
2. **旧 v4 数据不再读取**
   - 浏览器 IndexedDB 数据库名改为 `isekai-wasm-v5`；旧 `isekai-wasm-v2` 数据被完全忽略；
   - 本地/ hosted SQLite 若 `schema_version != 5`，返回/抛出 `MIGRATION_REQUIRED`（提示 v4 及更早存档已丢弃，需要重建库），不会自动写回或迁移；
   - `BrowserSqliteStore.importBundle` / `store_server.import_bundle` / hosted `preview_import` 只接受 v5 bundle。
3. **模式名 `v4` 改为 `browser`**
   - `store-default.js`：`VALID = ['browser', 'local', 'remote']`，`file://` 默认 `browser`，`http(s)` 默认 `local`；记住的选择仅 `browser`/`local`；`?store=v1` / `?store=v4` / `?dualwrite=1` 均忽略并回落协议默认；
   - `runtime-boot.js` 的 browser 分支暴露 `window.__browserStore`（原 `__v4Store` 删除）；
   - 测试文件 `test_v4_entry.mjs` → `test_browser_entry.mjs`，`e2e_v4.mjs` → `e2e_browser.mjs`；所有浏览器测试的种子 URL 改为 `?store=browser`；
   - 存档导入/导出文案的“浏览器 v4”改为“浏览器 v5”。

## 后果

- 代码中只剩 v5 一套 schema、一套迁移无、一个模式名 `browser`；存储实现真正只剩“一个 Schema + 三种落盘位置”。
- 旧 v1 localStorage、旧 v3/v4 SQLite、旧 v4 IndexedDB、旧 v4 导出 bundle 全部不再兼容；需要保留旧档只能使用旧版本。
- ADR-0106 中关于“v4→v5 自动迁移”“`?store=v4` 模式名”的内容由本 ADR 取代；其余 v1 删除与 v5 文档型 schema 决策继续有效。
- 无资源/manifest 变化，relay 无需更新。

## 验证

- `node tools/check.mjs --json`：`ok=true`（32 步，含 storage/browser 之外的全部 fast 步骤）；
- `node tools/check.mjs --all --json`：57 步全部通过（含 `browser-entry`、`e2e-browser`、`e2e-local`、remote/hosted、plugin、backup/restore）；
- 浏览器测试：`e2e.mjs`、`e2e_browser.mjs`、`e2e_local.mjs`、`test_browser_entry.mjs`、`test_local_entry.mjs`、`test_remote_entry.mjs`、`test_restoration_play_ui.mjs`、`test_screen_adaptation.mjs`、`test_plugin_entry.mjs`、`test_fallback_mode.mjs` 等 PASS。
