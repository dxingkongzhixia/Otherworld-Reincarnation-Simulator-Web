# v2 API、身份安全与插件运行时补充设计

> **历史文档提示（ADR-0109）**：本文记录的是当时的多模式/浏览器离线设计（browser/IndexedDB、v1/v4 或三模式等），相关内容已被 ADR-0106 / ADR-0107 / ADR-0108 / ADR-0109 取代。当前只保留本地一键启动（`start-local.bat/.sh` → `serve.py`，无系统 Python 时自动使用内置 Windows/Linux x64 运行库）与服务器模式（`?store=remote` + hosted API）；当前口径以 `docs/HANDOVER.md` 顶部与 `docs/decisions/ADR-0109-two-modes-and-embedded-python.md` 为准。

> 状态：设计完成，P0-0 契约定版已完成，尚未实现。本文补充 `V2-API-V1.md`、`V2-CONTRACTS.md` 中未冻结的请求/响应字段、安全边界和插件消息协议。
> 范围：在线 hosted 模式；local/standalone 复用 StorePort，但不获得在线身份能力。

## 1. 统一 HTTP 契约

### 1.1 请求头

```text
Authorization: Bearer <access-token>       # 仅 hosted，短期访问令牌
Content-Type: application/json
X-Request-Id: <同 body.requestId>
X-Client-Version: 0.2.0
X-CSRF-Token: <cookie 模式必填>
```

Bearer 令牌和 cookie 二选一，服务端禁止同时接受两个不同身份。跨站请求只允许配置的前端 origin；生产环境不允许 `*`。

### 1.2 成功/失败包络

成功：

```json
{
  "ok": true,
  "requestId": "req_01J...",
  "revision": 19,
  "data": {},
  "meta": {"serverTime": "2026-12-13T15:00:00Z"}
}
```

失败：

```json
{
  "ok": false,
  "requestId": "req_01J...",
  "error": {
    "code": "REVISION_CONFLICT",
    "message": "存档已在另一设备更新",
    "retryable": false,
    "details": {"serverRevision": 20, "clientRevision": 19, "userAction": "review-and-choose"}
  },
  "meta": {"serverTime": "2026-12-13T15:00:00Z"}
}
```

`message` 可展示但不作为程序判断依据；程序只判断稳定的 `error.code`。响应禁止返回 password、passwordHash、accessToken、refreshToken、内部数据库 id。

### 1.3 修改请求公共字段

所有修改游戏数据的 PUT/POST/DELETE 必须包含：

```json
{"requestId":"req_...","clientVersion":"0.2.0","expectedRevision":19}
```

`POST /auth/bind`、`POST /auth/login`、`POST /auth/refresh` 不需要 `expectedRevision`（尚未绑定或刷新 session 时没有档案 revision），但仍必须携带 `requestId` 和 `clientVersion`。

`requestId` 为客户端随机 UUID/ULID，服务端按 `(accountId, requestId, method, path)` 保存 24 小时结果指纹；同指纹重放返回原响应，不重复副作用。`auth/bind` 在绑定前没有 accountId，幂等键使用 `(guestId, requestId, method, path)`。请求体未知字段拒绝（安全字段见 §3.5）。

> 实现落点（ADR-0064）：24 小时窗口现在是**读、写两侧都执行**的——`replay_get` 过滤
> `created_at` 超过 24 小时的行，`cleanup_expired` 在启动时及每次写入机会（默认节流 60 秒）
> 删除过期行；窗口内的行保留，超时重放会重新执行（届时通常因 `expectedRevision` 过期而
> `REVISION_CONFLICT`，不会重复副作用）。`import_tokens` 过期行连临时 `.sqlite` 文件一起清理。

## 2. API v1 具体请求/响应

### 2.1 游客绑定

`POST /api/v1/auth/bind`

请求：

```json
{
  "requestId":"req_...", "clientVersion":"0.2.0",
  "guestId":"guest_...", "displayName":"玩家名字",
  "password":"至少 12 个 Unicode 字符",
  "uploadLocalSave":true,
  "localSaveSha256":"hex-64",
  "confirm":"bind-and-upload"
}
```

响应（201）：

```json
{
  "ok":true,"requestId":"req_...",
  "data":{
    "account":{"displayName":"玩家名字","guestId":"guest_...","status":"active"},
    "session":{"accessToken":"短期值","expiresAt":"...","sessionId":"sid_..."},
    "import":{"accepted":true,"revision":1}
  }
}
```

`guestId` 必须是本机生成且与待绑定的本地 profile 绑定的 opaque id，服务端不能接受任意 account/user id。未勾选上传时仅创建空远程档案；本地数据保持本机。

### 2.2 登录/登出/会话

`POST /api/v1/auth/login`：`{login,password,requestId,clientVersion}`，成功返回同 §2.1 的 `session` 和 `account`。不存在用户、错误密码、锁定状态统一返回 `AUTH_INVALID`，避免枚举。

`POST /api/v1/auth/logout`：撤销当前 session（幂等 204 或成功包络）。`POST /api/v1/auth/sessions/revoke-all`：密码修改或用户确认后撤销全部 session。

`POST /api/v1/auth/refresh`：使用 HttpOnly refresh cookie（或启用 refresh token 时的受保护凭据）换取新的短期 access session；失败返回 `AUTH_EXPIRED`，客户端必须重新登录，不能自动重放写请求。

> 实现落点（ADR-0064）：cookie 模式的 refresh 分两档——带匹配的 `X-CSRF-Token` 时完整旋转
> （refresh hash、CSRF token、refresh 过期时间全部更新并重发两个 cookie）；不带 token 时只换
> access cookie（自举路径，refresh 与 CSRF 不动）；带了错 token 返回 `403 CSRF_FAILED` 且不降级。
> 两档都先过 Origin/Referer 闸。Bearer 模式仍以 body 里的 `refreshToken` 为凭据、不吃 CSRF。
> 客户端在 refresh 得 `CSRF_FAILED`（如另一标签页已轮换）时会去掉 token 重试一次自举路径。

`GET /api/v1/auth/session`：只返回 `authenticated、account摘要、expiresAt、sessionId`，不返回令牌本身。

### 2.3 Profile/Run checkpoint

`PUT /profile`：请求包含 `expectedRevision、profile、reason`；响应 `data:{saved:"profile", revision, updatedAt}`。

`PUT /run`：请求包含 `expectedRevision、activeRun、reason`；`activeRun` 必须为对象且通过 world/event/属性范围校验。响应返回 `data:{saved:"run", revision}`。

`DELETE /run`：请求包含 `expectedRevision、reason`，响应 `data:{cleared:true,revision}`。

### 2.4 一世结算

`POST /lives/complete` 请求：

```json
{"requestId":"req_...","clientVersion":"0.2.0","expectedRevision":21,
 "profile":{},"life":{},"events":[],"awardRain":null}
```

事务成功响应：`data:{lifeId, revision, profile, activeRun:null}`。重复 requestId 必须返回相同 `lifeId`，不得重复经验、礼包或 life_events。

### 2.5 导入/导出

`POST /save/import/preview` 使用 multipart（单文件 ≤ 16 MiB），响应 `{importToken,expiresAt,sourceRevision,diff,validationWarnings}`；不修改数据库。

`POST /save/import/commit` 请求 `{requestId,importToken,expectedRevision,confirm:"replace"}`，响应 `{revision,backupId,imported}`。importToken 单次、10 分钟过期，并绑定 session、文件 hash 和预览结果。

`GET /save/export` 返回 `application/vnd.isekai.save+sqlite`，带 `X-Save-Revision`；导出覆盖 profile、active_run、lives、life_events、award_rains、award_balls、plugin_state，不含任何身份密钥。

### 2.6 经验雨收集

`POST /awards/collect` 请求 `{requestId,clientVersion,expectedRevision,rainId,ballId}`。服务器在同一事务中校验 rain 属于当前 profile、ball 未收集，标记 collected、增加 `profile.un_experience` 和 `award_rains.collected_exp`、递增 revision。重复 requestId 或已收集 ball 必须幂等返回已有结果，不得重复加经验。

### 2.7 插件状态

`GET /plugins/state/:pluginId` 返回 `{pluginId,version,state,revision,quota:{usedBytes,maxBytes}}`。

`PUT /plugins/state/:pluginId` 请求必须带 URL pluginId 与 body pluginId 且相等；服务器从已安装 manifest 读取 quota/版本，客户端不可提交 permissions、network 或 owner 字段。

## 3. 游客、密码与 session 安全

### 3.1 游客模型

- 首次启动生成 128-bit 随机 `guestId`，仅存本地 SQLite/IndexedDB；不可由 displayName 推导。
- 游客数据默认不联网；只有用户明确确认绑定上传才发送 snapshot。
- 绑定后 guestId 仍是登录名别名，但不作为秘密；密码是唯一认证因素。
- 绑定冲突返回 `GUEST_ALREADY_BOUND`，不覆盖已有账号。

### 3.2 密码

- 仅 HTTPS；禁止 URL、日志、分析事件和错误详情携带密码。
- 服务端使用 Argon2id（推荐 memory ≥ 64 MiB、iterations ≥ 3、parallelism ≥ 1）及每用户随机 salt；参数写入哈希字符串，便于升级。
- 最低 12 字符，服务端只做长度/拒绝常见泄漏密码，不强制字符类型。
- 连续失败按账号+IP+设备指纹限速，指数退避；锁定响应仍统一 `AUTH_INVALID`。
- 修改密码要求旧密码或已验证的恢复流程；成功后撤销全部旧 session。

> 实现落点（ADR-0059 / ADR-0064）：「设备指纹」维度**没有实现**——协议至今没有设备标识字段，
> 锁定键只有 `(账号, IP)`。阈值/翻倍/上限由 `--login-lock-threshold`（默认 5）、
> `--login-lock-base`（默认 30 秒）、`--login-lock-max`（默认 3600 秒）控制；锁检查在 Argon2
> 之前，锁定期响应与密码错同形（`401 AUTH_INVALID`、无 `retryAfter`），未知/停用账号同样计数，
> 成功清除，窗口过期后计数不清零（下一失败立刻重锁）。状态落在 SQLite 的 `auth_login_fails`
> 与 `auth_rate`：**重启进程仍生效、同一数据库文件上的实例共享**；SQLite 单写者，这不是多节点
> 分布式限速。验证码同样未做。

### 3.3 Session/token

- access token 有效期 15 分钟；refresh token（如启用）最长 30 天、旋转使用、服务端仅存 hash 和 family/reuse 状态。
- 浏览器优先 HttpOnly、Secure、SameSite=Lax cookie；若使用内存 Bearer，禁止写 localStorage。
- session 记录 `sessionId、accountId、createdAt、lastSeenAt、expiresAt、revokedAt、tokenHash`，不记录明文令牌。
- 登出、改密、撤销设备立即使 token 失效；过期返回 `AUTH_EXPIRED`，客户端只能走登录/刷新，不自动重放写请求。
- Cookie 模式所有修改请求校验 CSRF token（双提交或服务端 session token）；检查 Origin/Referer。

> 实现落点（ADR-0058）：本节按「服务端 session token」分支落地，不是双提交——`file://` 页面读不到
> API 域的 cookie，双提交在默认入口上不可用。`Secure`/`SameSite` 取值按请求上下文推导，
> 可信上下文（`X-Forwarded-Proto=https` 或 loopback Host）下用 `Secure; SameSite=None` 而非原文的
> `Lax`，否则 `file://` → 本机 hosted 直接失效。cookie 模式的 bind/login/refresh 响应不再返回
> access/refresh token（同时满足 §1.2 的禁令与 §3.3 的优先项）。
>
> ADR-0064 补充：CSRF token 仍随 bind/login 下发、随**带 CSRF 的** refresh 旋转；无 token 的
> 自举 refresh 不旋转它。cookie 的 Path 收窄保持（`isekai_at` `/api/v1`、`isekai_rt`
> `/api/v1/auth/refresh`）；自举 refresh 只重发 `isekai_at`。过期 session/replay/import token
> 有启动时 + 写入机会式清理；`auth_sessions` 中「access 过期但 refresh 仍有效」的行**保留**。

### 3.4 传输与审计

TLS 1.2+，生产强制 HTTPS/HSTS；拒绝明文 hosted API。审计记录 requestId、accountId、sessionId、结果码和耗时，不记录密码、完整存档、令牌或插件网络响应正文。

> 实现落点（ADR-0043 / 0058 / 0059 / 0064）：`auth_audit` 目前记 `bind / login / refresh / logout /
> auth_failed / rate_limit / login_locked / csrf_failed / origin_denied / ip_denied`；失败路径只记
> 路径与错误码，不记 cookie、CSRF token 或密码。hosted 增加可选的 `--ip-allowlist`（逗号分隔
> IP/CIDR，回环始终放行；拒绝为 `403 IP_DENIED`）与 `--bind`；白名单只看 TCP 对端，
> **不信任 `X-Forwarded-For`**，`--trusted-proxy` 语义未实现。TLS/HSTS 仍由部署层（`deploy/`）负责，
> 本原型不因此变成可直接公网暴露。

### 3.5 禁止客户端字段

`userId/accountId/profileId/passwordHash/sessionToken/accessToken/refreshToken/serverInternalId/admin/permissions/network/ownerId/aiKey` 出现即 `VALIDATION_FAILED`（而非静默覆盖），防止客户端误以为字段生效。

> 实现落点（ADR-0058 / ADR-0064）：顶层扫描的禁用名单**不含 `refreshToken`**——Bearer 模式的
> `POST /auth/refresh` 以 body 里的 `refreshToken` 为凭据（ADR-0058 §决策 11），其余 12 个字段
> 出现即 `400 VALIDATION_FAILED`。嵌套对象不扫描（`permissions` / `network` 是插件 manifest 的
> 正当词汇）。cookie 模式的 refresh 不需要 body 字段；响应体（cookie 模式）仍不返回任何 token。

## 4. 插件运行时与权限

### 4.1 执行模型

插件由本地导入、用户确认后运行；第一版使用 sandboxed iframe：

```text
<iframe sandbox="allow-scripts" src="blob:..." allow=""></iframe>
```

不授予 `allow-same-origin、allow-top-navigation、allow-popups、allow-modals`。插件不能访问父页面 DOM、cookie、localStorage、IndexedDB、SQLite、文件系统或 `window.opener`。宿主负责加载 manifest、版本校验、生命周期和配额。

### 4.2 Manifest 与权限

权限采用最小集合、安装时一次确认：

```json
{"id":"example.plugin","version":"1.0.0","apiVersion":1,
 "entry":"plugin.js","permissions":["read:session","read:history","write:ui","storage","network"],
 "network":{"domains":["https://example.com"],"methods":["GET"]},
 "storage":{"quotaBytes":262144}}
```

权限含义：`read:session` 只读脱敏 RuntimeContext；`read:history` 只读事件摘要（不含账号字段）；`write:ui` 仅注册 UI slot/通知；`storage` 仅自身 namespace；`network` 必须同时声明 HTTPS 域名和方法。第一版不存在 `read:account`、`read:token`、`write:save`、`write:commands`、任意 SQL 权限。

宿主在每次调用检查 capability；manifest 变更需重新确认。网络域名精确匹配 origin（禁止通配符、IP literal、`http:`、重定向到未声明 origin）。`entry` 只允许插件包根目录下的单文件 `.js`，禁止 `../` 或绝对路径。`network.methods` 只允许 `GET` / `POST`，省略时按 `GET` 处理。

### 4.3 网络代理

插件不得直接 `fetch`。宿主收到 `net.request` 后校验权限、目标 origin、方法、请求头白名单和大小（请求 256 KiB、响应 1 MiB、超时 10 s），通过宿主代理发出；不转发 Cookie、Authorization、Referer 或游戏 session。响应仅返回 status、白名单 headers、body（文本/JSON）。失败使用 `PLUGIN_NETWORK_DENIED`/`PLUGIN_NETWORK_TIMEOUT`。

### 4.4 状态与配额

插件状态按 `pluginId` 隔离，序列化 JSON ≤ quota；单次消息 ≤ 256 KiB，消息频率 ≤ 30/min（网络另限 10/min）。超额返回 `PLUGIN_QUOTA_EXCEEDED`，不部分写入。卸载插件删除或导出其 namespace 由用户确认。

## 5. postMessage 协议

### 5.1 信封与握手

所有消息均为：

```json
{"v":1,"channel":"isekai-plugin","type":"request","id":"m_...",
 "pluginId":"example.plugin","nonce":"per-load-random","method":"runtime.getContext","payload":{}}
```

宿主创建 iframe 后发送 `host.hello`（含一次性 nonce、apiVersion、allowedOrigin=`null`）；插件必须在 10 秒内回 `plugin.ready`，并回显 nonce。之后每条消息检查 `source === iframe.contentWindow`、`origin === "null"`（sandbox iframe）和 nonce/pluginId；失败静默丢弃并记录安全事件。

### 5.2 方法

| 方法 | 权限 | 说明 |
|---|---|---|
| `runtime.getContext` | 无 | 返回脱敏 mode/capabilities/clientVersion |
| `session.get` | read:session | 返回当前一世只读快照 |
| `history.list` | read:history | 分页返回事件摘要 |
| `ui.register` / `ui.notify` | write:ui | 注册受限 slot 或通知文本 |
| `storage.get/set/delete` | storage | 仅自身 namespace，set 受 quota |
| `net.request` | network | 走宿主代理，见 §4.3 |

插件不能调用 StorePort 的 `commitCheckpoint/recordLife/importBundle`，也不能发任意 API URL。

### 5.3 响应、错误与取消

响应：`{"v":1,"channel":"isekai-plugin","type":"response","id":"m_...","ok":true,"result":{}}`；错误：`ok:false,error:{code,message,retryable}`。宿主 30 秒未完成返回 `PLUGIN_TIMEOUT`；插件可发送 `cancel`，宿主以相同 id 终止请求。事件使用 `type:"event"`、无 request id，插件不得伪造宿主事件。

### 5.4 版本兼容

`v` 是协议主版本；未知 method 返回 `PLUGIN_METHOD_UNSUPPORTED`。新增字段可选，未知字段忽略；主版本不兼容时宿主拒绝加载并展示升级提示。所有实现必须覆盖握手 nonce、错误、超时、来源校验和权限拒绝测试。

## 6. 失败与恢复策略

网络错误/服务不可用/数据库锁可有限指数退避；`REVISION_CONFLICT`、权限错误、schema 不兼容、插件权限拒绝不可自动重试。插件崩溃只重启其 iframe，不影响游戏和 Store；宿主在本 session 标记插件 failed，连续 3 次崩溃自动禁用并要求用户重新启用。

## 7. 与既有文档的关系

- API 路径和 revision 语义继承 `V2-API-V1.md`。
- SaveSnapshot、Plugin Manifest、错误码继承 `V2-CONTRACTS.md`；本文补充不可省略字段、拒绝字段和运行时协议。
- 校验层次继承 `V2-VALIDATION.md`；本文新增 auth/session、插件 quota/network 的 Layer 3/4 规则。
- 本文只写设计，不改变 `web/`、`tools/` 或服务端代码。
