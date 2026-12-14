# ADR-0043：Hosted API 安全加固（CORS / 限速 / 审计 / refresh）

- 状态：已接受（P6/P7 安全加固原型）
- 日期：2026-12-14
- 关联：`server/api_v1.py`、`web/adapters/store/remote-sqlite-store.js`、`web/runtime/runtime-boot.js`、`tools/test_api_v1.mjs`、`tools/test_remote_store.mjs`、ADR-0042

## 决策

1. **CORS 可配置**
   - 新增 `--allow-origin`，逗号分隔白名单；
   - 默认 `*` 仅用于本地/测试；
   - 命中白名单时回显 Origin 并设置 `Vary: Origin`，未命中不返回 CORS 头。
2. **限速**
   - 内存级按 IP 计数（单实例原型）：
     - `/api/v1/auth/*`：20 次 / 60 秒；
     - PUT/DELETE 写入：240 次 / 60 秒；
   - 超限返回 `429 RATE_LIMITED`，`retryable=true`。
3. **审计**
   - 新增 `auth_audit` 表：时间、事件、成功/失败、账号、session、IP、UA、detail JSON；
   - 记录 `bind / login / refresh / logout / auth_failed / rate_limit`；
   - 失败路径不泄露密码，只记录路径和错误码。
4. **Access token 自动续期**
   - `RemoteSqliteStore` 遇到 `AUTH_REQUIRED` / `AUTH_EXPIRED` 时自动用 refreshToken 调 `/auth/refresh` 并重试一次；
   - 新增 `onSession` 回调；runtime-boot 用它把新 token 写回
     `localStorage['isekai.remote.session.v1']`；
     （ADR-0058 起：续期凭证改为 HttpOnly cookie，`onSession` 只回传非敏感会话元数据，
     该 localStorage 键在开机时被删除）
   - refresh 失败则清空 token、标记 closed，页面回退 v1 并提示重新登录。

## 证据

```text
node tools/test_api_v1.mjs
  PASS CORS 白名单回显 / 非白名单无头
  PASS auth 限速触发 429
  PASS auth_audit 含 bind/login/refresh/logout/auth_failed/rate_limit

node tools/test_remote_store.mjs
  PASS access token 失效后自动 refresh 并重试
  PASS onSession 收到新 session

node tools/test_remote_entry.mjs  PASS
node tools/test_hosted_browser.mjs PASS
node tools/test_export_import.mjs PASS
```

## 仍未做

- ~~HttpOnly Cookie + CSRF；当前 token 仍在 localStorage。~~ 已由 ADR-0058 完成：会话凭证是
  `HttpOnly` 的 `isekai_at` / `isekai_rt` cookie，页面拿不到，写请求必须带会话绑定的 `X-CSRF-Token`。
- 分布式限速/审计（多实例需要 Redis/DB 共享）。
- ~~登录失败锁定~~ 已由 ADR-0059 完成：按 `(账号, IP)` 的指数退避锁定，默认 5 次起锁、30 秒翻倍、
  上限 1 小时，锁定期内响应与「密码错」同形（不给枚举信号）。**仍是单实例内存态，重启即清。**
  IP 白名单、验证码仍未做。
- CORS 默认仍是 `*`，部署时必须显式传 `--allow-origin`。ADR-0058 起 `*` 不再等于「谁都能带凭证」：
  只有 `file://`、loopback 与 API 自身 host 能拿到精确 Origin 回显 + `Allow-Credentials`，
  启动 JSON 会打印警告；显式白名单仍是公网部署的硬性要求。
  ADR-0059 起还要再窄一层：`file://` / `null` 的回显**只在 `Host` 是回环地址时**成立，
  公网实例忘配白名单时得到的是 403 而不是身份 + CSRF token。
- 正式默认切换、TLS、反向代理、备份演练仍未做。

这些限制意味着当前 hosted API 仍不能直接暴露公网。
