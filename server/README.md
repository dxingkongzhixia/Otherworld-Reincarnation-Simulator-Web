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
- Bearer access token 15 分钟；refresh token 30 天，旋转使用。
- `expectedRevision` 冲突返回 `REVISION_CONFLICT`。
- 写接口按 `requestId` 缓存响应；profile/run/life/award/reward/plugin 幂等。
- 客户端不能提交 `accountId/profileId/permissions` 等安全字段；身份从 session 解析。
- export 只包含当前 profile 的数据，不包含 accounts/password/token；import 先 preview，再按 revision 事务替换当前用户数据。

## 测试

```powershell
node tools\test_api_v1.mjs
```

覆盖 bind/login/refresh/logout、session、profile/run、recordLife、award、reward、lives、plugin、revision 冲突、未认证和错误密码。

## 暂未实现

- Cookie/CSRF 模式（当前只用 Bearer）。
- 速率限制、审计日志、session/replay 清理、账户锁定。
- 多实例部署；当前只支持单实例 SQLite WAL。
- 生产 CORS（当前为 `*` 原型配置）。
