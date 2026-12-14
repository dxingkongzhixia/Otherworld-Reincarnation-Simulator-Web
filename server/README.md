# server

P6 hosted API v1 原型。**独立进程，不修改 v1 游戏入口、`tools/serve.py` 或正式保存。**

## 运行

```powershell
python -m pip install -r server\requirements.txt
python server\api_v1.py --db _tmp\api-v1\api.db --port 8896
```

测试依赖可以装在项目外：

```powershell
python -m pip install --target D:\dshWork\_tmp\api-v1\pylibs argon2-cffi
$env:PYTHONPATH = "D:\dshWork\_tmp\api-v1\pylibs"
```

## 已实现

```text
POST /api/v1/auth/bind
POST /api/v1/auth/login
POST /api/v1/auth/refresh
POST /api/v1/auth/logout
GET  /api/v1/auth/session

GET  /api/v1/profile
PUT  /api/v1/profile
PUT  /api/v1/checkpoint   # StorePort composite: profile + activeRun + pluginState
GET  /api/v1/run
PUT  /api/v1/run
DELETE /api/v1/run

GET  /api/v1/lives
GET  /api/v1/lives/:id
POST /api/v1/lives/complete

POST /api/v1/awards/collect
POST /api/v1/rewards/redeem

GET  /api/v1/save/export
POST /api/v1/save/import/preview
POST /api/v1/save/import/commit

GET  /api/v1/plugins/state/:pluginId
PUT  /api/v1/plugins/state/:pluginId
```

- 单实例 SQLite v4；v4 表 + `auth_sessions` + `request_replays` + `import_tokens`。
- 游客绑定创建 account/profile；密码 Argon2id。
- 会话凭证默认是 HttpOnly cookie（ADR-0058）：`isekai_at`（Path=`/api/v1`，15 分钟）、
  `isekai_rt`（Path=`/api/v1/auth/refresh`，30 天，旋转使用）。cookie 模式下响应体不含
  access/refresh token。
- `--cookie-secure auto|on|off`、`--cookie-samesite auto|none|lax|strict`（默认 auto）：
  auto 在 `X-Forwarded-Proto=https` 或 loopback Host 下取 `Secure; SameSite=None`，
  否则 `SameSite=Lax` 不带 Secure（明文 http 的非 loopback 部署因此无法使用 `file://` 入口）。
- 公网部署必须显式 `--allow-origin https://你的前端源`：默认 `*` 只对 `file://`、loopback 与
  API 自身 host 回显 credentialed CORS，并且启动 JSON 会把这件事写进 `warnings`。
- 命令行/非浏览器客户端要拿 Bearer，必须在 `bind`/`login` 的 body 里显式
  `sessionMode: "bearer"`；那样才回 `accessToken` / `refreshToken` 且不种 cookie。
- cookie 认证的修改请求（POST/PUT/DELETE）必须带 `X-CSRF-Token`（bind/login/refresh 响应体里的
  会话 token，每次 refresh 旋转）；Origin 或 Referer 必须在允许集内；
  `Content-Type` 必须是 `application/json`（`/save/import/preview` 的存档二进制体除外）。
  对应错误码：`CSRF_FAILED` / `ORIGIN_DENIED` / `CONTENT_TYPE_DENIED`。
  Bearer 与 cookie 同时出现且不是同一会话 → `AUTH_CONFLICT`。
- `expectedRevision` 冲突返回 `REVISION_CONFLICT`。
- 写接口按 `requestId` 缓存响应；profile/run/life/award/reward/plugin 幂等。
- 客户端不能提交 `accountId/profileId/permissions` 等安全字段；身份从 session 解析。
- export 只包含当前 profile 的数据，不包含 accounts/password/token；import 先 preview，再按 revision 事务替换当前用户数据。

## 测试

```powershell
node tools\test_api_v1.mjs
```

覆盖 bind/login/refresh/logout、session、profile/run、recordLife、award、reward、lives、plugin、
revision 冲突、未认证和错误密码，以及 ADR-0058 的 cookie/CSRF 矩阵：cookie 属性、缺/错/已轮换的
CSRF token、外站 Origin、无 Origin 走 Referer、表单 Content-Type、bearer 与 cookie 身份冲突、
logout 清 cookie。Node 侧没有 cookie store，测试用 `tools/lib/fetch-cookie.mjs` 提供。

## 暂未实现

- 速率限制与审计已有内存/单实例版本（`auth_audit`，含 `csrf_failed` / `origin_denied`），
  但 session/replay 清理、账户锁定、分布式限速未做。
- 多实例部署；当前只支持单实例 SQLite WAL。
- 生产 CORS 仍靠部署方显式配置；TLS/HSTS 由反向代理负责，见 `deploy/README.md`。
