# AI 工作上下文：v2 架构（2026-12-18 对齐 ADR-0109 / ADR-0108）

> 本文曾记录 v2 设计期的多模式/浏览器离线方案；现按当前实现更新。历史设计细节见 `docs/human/V2-*.md`（均为历史文档）与 `docs/decisions/`。

## 当前目标

维护并演进已完成的 APK 网页复刻：两模式（local 一键启动 + remote 服务器）v6 单一 Schema 存储、可扩展插件、预留 AI 边界、可复现逆向证据链与稳定门禁。

## 不可破坏的事实

- `source/` 永不修改；`web/assets/`、`web/data/spine.js`、`saves/`、`_tmp/`、`docs/shots/` 等素材/运行产物不入库；提交前过 `tools/repo_guard.py`。
- `web/data/*.js` 是生成物，不能手改（改 `tools/build_web_*.py` 再重跑）。
- 前端为经典脚本 + IIFE，无构建、无打包器、无 ESM；Preact/htm 等只用 `web/vendor/` 本地 UMD。
- Domain Core（`web/core/engine/`、`web/core/meta/`）不依赖 DOM、fetch、localStorage 或 SQLite。
- **只保留两种模式**（`web/runtime/store-default.js`）：`local`（回环 http(s) 默认；`start-local.bat/.sh` → `serve.py` → `LocalSqliteStore` 同源 RPC，默认库 `saves/isekai-v5.db`，内部 schema v6）与 `remote`（`?store=remote` 或非回环 http(s) 裸入口自动判定，ADR-0126 → `RemoteSqliteStore` → `server/api_v1.py`）；`?store=local` 强制本地，其他显式旧值回落 local。直接 `file://` 显示 `#file-blocked` 静态指引；`?localBase=` 与 `?store=remote&remoteBase=` 仅测试钩子。
- **不要重新引入** `BrowserSqliteStore` / `sql.js` / IndexedDB 存档 / `FallbackStorePort` / v1 localStorage / v4 存档 / `?store=browser|v1|v4` 模式记忆。
- **Schema v6**（`db/schema-v6.sql`）：`save_state.data_json` 存 `{profile, activeRun, awardRain, pluginState}`；`lives`/`life_events`/`save_revisions`/`event_votes`/`event_stats` 关系表；v5 库首开自动迁 v6，v4 及更早拒绝 `MIGRATION_REQUIRED`。普通存档字段只改 `core/meta/meta-core.js` 的 `blank()/normalize()` 与 UI；关系结构变更要同步 `schema-v6.sql`、`store_server.py`、`api_v1.py`、备份/恢复校验与迁移夹具。
- 灵元 ＝ 未使用经验（`unExperience`），没有 `currency`。
- 在线服务采用客户端计算、服务器存档；写入带 revision（`expectedRevision` 冲突 `REVISION_CONFLICT`）、`requestId` 幂等。
- hosted 会话凭证是 `HttpOnly` cookie，不存 localStorage；cookie 写请求必须带 `X-CSRF-Token` 并通过 Origin/Referer 与 Content-Type 闸；登录失败 `(账号, IP)` 指数退避锁定在 Argon2 之前且与密码错同形。
- 事件投票：local 按 `profile:<profileId>`，hosted 按 `ip:<sha256>` 每设备每事件一票，`event_stats` 跨账号聚合增量；hosted 仅 `--trusted-proxy` 内读取 `X-Forwarded-For`（仅投票用）；投票不 bump revision；hosted export 不含全局投票。
- 插件不能接触宿主 DOM/Cookie/Token/密码/SQL，也不能接触 AI 门面；现行 v2 扩展包/世界/槽位在 opaque-origin iframe，包库是 IndexedDB `isekai-plugin-library-v2`（独立于存档）。旧 `isekai-plugin-sources` / EventPack / `plugin_state` 插件记录已退役，不读不写不迁移（见 `docs/PLUGIN-WORLDS.md`）。
- AI 当前只预留接口（`server/ai_service.py` + `web/ai/ai-service.js` + `contracts/ai-*.json`），默认关闭、不接路由、不联网。
- StorePort 异步契约：`loadSnapshot`、`commitCheckpoint`、`recordLife`、`clearRun`、`listLives`、`exportBundle`、`importBundle`、`getEventStats`、`setEventVote` 等；`window.Store` 是 `StoreCompat` facade。
- `recordLife` 事务保证 profile、life、life_events、activeRun 清理与 revision 递增原子完成。
- 详细契约见 `docs/decisions/ADR-0004-v2-runtime-store-contract.md` 与 `docs/ARCHITECTURE.md`、`docs/SAVE-FORMAT.md`。

## AI 执行规则

1. 动手前先读 `AGENTS.md`、`docs/HANDOVER.md` 顶部、`docs/ARCHITECTURE.md` 与相关 ADR。
2. 先判断改动属于 Domain、Application、Adapter、UI、Plugin 还是 reverse-kit；改核心行为同步摘要并写 ADR。
3. 不把逆向推测写成事实；没有动态证据时标为 `unverified`。
4. 不直接修改生成数据、APK 输入或线上数据库。
5. 任何存档字段改动必须同步核心逻辑、schema/迁移（如涉及关系表）、导入导出和测试。
6. 任何插件 API 改动必须更新 manifest、权限和版本契约。
7. 改完必须运行对应测试门禁（至少 `node tools/check.mjs --json`，影响 UI/浏览器时加 `--all` 或对应测试），并记录结果。

## 运行模式

```text
local  → LocalSqliteStore  → tools/serve.py（同源 /api/v1/store/rpc）→ tools/store_server.py → SQLite v6（saves/isekai-v5.db）
remote → RemoteSqliteStore → /api/v1/*（HttpOnly cookie + CSRF）→ server/api_v1.py → SQLite v6（hosted）
```

## 任务输出要求

每个结构化改动应包含：

- 目标和影响范围；
- 修改文件；
- 新增或变更的契约；
- 测试命令和结果；
- 是否需要迁移旧存档；
- 是否需要更新 ADR。
