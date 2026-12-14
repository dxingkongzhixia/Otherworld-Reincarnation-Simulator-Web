# ADR-0030：P6 hosted API v1 原型与游客绑定

- 状态：已接受（P6 第一部分）
- 日期：2026-12-14
- 关联：`server/api_v1.py`、`tools/test_api_v1.mjs`、ADR-0019、ADR-0025

## 决策

1. 新增独立 `server/api_v1.py`，使用单实例 SQLite v4 + `auth_sessions` + `request_replays`；不修改 `tools/serve.py`、v1 游戏入口或正式存档。
2. 游客绑定创建 server account + profile；密码只存 Argon2id，access token 15 分钟、refresh token 30 天并旋转；session 只存 token hash。
3. Bearer token 认证；客户端不能提交 accountId/profileId/permissions 等字段。
4. 复用 `tools/store_server.py` 的 `Store`（已参数化 profile_id/account_id/guest_id/kind/source），API 层只做认证、revision、idempotency 和路由。
5. 已实现 profile/run/life/award/reward/lives/plugin；写接口按 `requestId` 缓存响应。
6. `GET/POST /save/export|import` 延后：单库多账户时不能直接导出整库，需要按用户隔离导出。
7. 当前 CORS `*`、Bearer-only、无速率限制/审计/清理；这是原型，不是生产部署。

## 证据

`node tools/test_api_v1.mjs`：PASS。

覆盖：

- 游客 bind → session → login/refresh/logout；
- profile checkpoint + revision；
- run 保存；
- lives/complete + life_events；
- award collect；
- rewards/redeem；
- plugins state；
- revision conflict、未认证、错误密码；
- requestId 重放缓存（6 条）。

数据库检查：

- `schema_version=4`、`store_kind=hosted`；
- `accounts.password_hash` 为 `$argon2id$...`，无明文；
- `profiles.kind=bound-account`；
- `auth_sessions` 只存 hash；`request_replays` 有记录。

## 后果

- P6 的账号/存档服务骨架可运行；尚未接前端 hosted 客户端。
- 导出/导入、Cookie/CSRF、限速、审计、清理和多实例仍待实现。
- 下一步 P6 剩余：RemoteSqliteStore/hosted E2E，或先补 export/import。
