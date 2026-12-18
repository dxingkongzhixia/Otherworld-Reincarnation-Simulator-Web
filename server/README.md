# server

P6 hosted API v1 原型。**独立进程，不修改 v1 游戏入口、`tools/serve.py` 或正式保存。**

## 运行

服务器模式（ADR-0109）只保留 hosted API；Linux 部署模板通过 `deploy/run-hosted.sh` 自动优先 `.venv`，
否则使用 `vendor/python/linux-x64/python-runtime.tar.gz` 内置 Python（已含 sqlite3 + argon2-cffi），
主机不需要预装 Python。页面入口为 `?store=remote`（`deploy/Caddyfile.example` 会把 `/` 重定向过去）。

本机开发也可以显式使用系统 Python（需先安装 argon2-cffi）：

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

GET  /api/v1/event-stats?world=xiuxian&ids=2000001,2000002   # 聚合增量 + 当前设备(IP)的 myVote
PUT  /api/v1/event-votes                                     # { world, eventId, value: 1|-1|0 }
```

- 单实例 SQLite v6（ADR-0108）；`save_state` 文档 + `lives`/`life_events`/`save_revisions` +
  `event_votes`（hosted 按 IP 哈希每设备每事件一票）+ `event_stats`（跨用户聚合增量），
  `auth_sessions` + `request_replays` + `import_tokens` + `auth_audit`，
  以及 ADR-0064 的 `auth_rate`（限速命中行）与 `auth_login_fails`（登录失败/锁定行）。
  v5 库启动时自动迁移到 v6（`profile.eventVotes` 搬入 `event_votes` 并汇总 `event_stats`），v4 及更早拒绝。
  `init_db` 显式开 `PRAGMA journal_mode=WAL`，每个连接 `foreign_keys=ON`、`busy_timeout=5000`。
- 游客绑定创建 account/profile；密码 Argon2id。
- 会话凭证默认是 HttpOnly cookie（ADR-0058）：`isekai_at`（Path=`/api/v1`，15 分钟）、
  `isekai_rt`（Path=`/api/v1/auth/refresh`，30 天，旋转使用）。cookie 模式下响应体不含
  access/refresh token。
- `--cookie-secure auto|on|off`、`--cookie-samesite auto|none|lax|strict`（默认 auto）：
  auto 在 `X-Forwarded-Proto=https` 或 loopback Host 下取 `Secure; SameSite=None`，
  否则 `SameSite=Lax` 不带 Secure（明文 http 的非 loopback 部署下浏览器不会跨站携带 cookie，请用 HTTPS 反代；产品入口为 `?store=remote` 同源页面，`file://` 仅内部测试钩子）。
- 公网部署必须显式 `--allow-origin https://你的前端源`：默认 `*` 只对 `file://`、loopback 与
  API 自身 host 回显 credentialed CORS，并且启动 JSON 会把这件事写进 `warnings`。
  ADR-0059 起还要再窄一层：**`file://` / `null` 的回显只在 `Host` 是回环地址时才成立**，
  所以公网实例忘配白名单时，本机磁盘上随便打开的 HTML 也读不到 `/auth/session`，只会吃 403。
  回环判定要求主机名是点分四段 IPv4 或 `localhost` / `::1`，`127.example.com` 一类形似地址不算。
- 命令行/非浏览器客户端要拿 Bearer，必须在 `bind`/`login` 的 body 里显式
  `sessionMode: "bearer"`；那样才回 `accessToken` / `refreshToken` 且不种 cookie。
- cookie 认证的修改请求（POST/PUT/DELETE）必须带 `X-CSRF-Token`（bind/login/refresh 响应体里的
  会话 token；带该 token 的 refresh 会旋转它，无 token 的自举 refresh 不旋转）；Origin 或 Referer 必须在允许集内；
  `Content-Type` 必须是 `application/json`（`/save/import/preview` 的存档二进制体除外）。
  对应错误码：`CSRF_FAILED` / `ORIGIN_DENIED` / `CONTENT_TYPE_DENIED`。
  Bearer 与 cookie 同时出现且不是同一会话 → `AUTH_CONFLICT`。
- 登录失败按 `(账号, IP)` 指数退避锁定（ADR-0059/0064）：`--login-lock-threshold`（默认 5）、
  `--login-lock-base`（默认 30 秒）、`--login-lock-max`（默认 3600 秒），
  窗口 = `min(base * 2**(fails - threshold), max)`。锁检查在 Argon2 之前；锁定期内的响应与
  「密码错」同形（`401 AUTH_INVALID`、不带 `retryAfter`），未知账号与停用账号同样计数，
  登录成功清除；审计另记 `login_locked`。状态落在 SQLite 的 `auth_login_fails`：
  **重启进程仍生效，同一个数据库文件上的多个 Api 实例共享**；窗口过期后计数不清零（至少保留 1），
  下一次失败立刻达到阈值。`login_locked()` 返回的剩余秒数向上取整。
- 限速（`/api/v1/auth/*` 20 次/60 秒；PUT/DELETE 240 次/60 秒）同样落在 SQLite 的 `auth_rate`
  （每行到点过期，`BEGIN IMMEDIATE` 原子地「清过期→计数→未满才插入」），跨重启/跨同库实例共享。
  **注意：这是同一个 SQLite 文件上的单写者共享，不是多节点分布式限速**——SQLite 无论 WAL 与否
  都只有一个写者，状态只对同一主机、同一数据库文件的进程成立；跨主机需外部共享存储。
- 过期状态清理（ADR-0064）：`init_db` 启动时清一次，POST/PUT/DELETE 机会式清理
  （`--cleanup-interval` 秒，默认 60；`0` 表示每次写请求都清）。清理 `auth_sessions`
  （已撤销，或 refresh 已过期——**access 过期但 refresh 仍有效的 session 保留**给 `/auth/refresh`）、
  `request_replays`（超过 24 小时幂等窗口）、`import_tokens`（过期行及其临时 `.sqlite` 文件）、
  `auth_rate`（过期命中行）、`auth_login_fails`（锁早已过期且超过 24 小时没动过的行）。
  读取路径本身也拒绝过期行（`replay_get` 按 24 小时过滤、`commit_import` 校验 token 过期），
  清理没跑到也不会放宽窗口。
- `--bind`（默认 `127.0.0.1`）与可选 `--ip-allowlist`（逗号分隔 IP/CIDR；空值不限制，默认行为不变）。
  配置白名单后，非白名单 TCP 对端在最外层就得到 `403 IP_DENIED` 并审计 `ip_denied`；
  **回环地址始终放行**（`127.0.0.0/8`、`::1`，IPv4-mapped 先归一回 IPv4）。非法条目启动即失败。
  白名单、鉴权与限流只看 TCP 对端，**不信任 `X-Forwarded-For`**；在反代后面看到的是
  反代地址，限制终端 IP 要在反代/防火墙做。`--trusted-proxy IP/CIDR,...`（ADR-0108）只作用于
  **事件投票的 voter IP**：仅当 TCP 对端命中该列表时才解析 `X-Forwarded-For`（从右向左跳过受信代理，
  取第一个非受信跳），用于生成 `ip:<sha256>` voter key；默认空=只用 TCP 对端。部署模板已配
  `--trusted-proxy 127.0.0.1/32,::1/128` 配合本机 Caddy。
- 事件投票（ADR-0108）：`event_votes` 主键 `(voter_key, world, event_id)` 保证同一 IP 每事件只有一票；
  赞↔踩互斥、同向重复幂等、取消删行；`event_stats` 在同一事务里更新增量，页面显示 =
  静态 `like/dislike` 基数 + 增量。`GET /event-stats` 需要登录会话（`max 200` ids），
  `PUT /event-votes` 走 cookie/CSRF/Origin/限流/`requestId` 幂等但不要求 `expectedRevision`，
  且不 bump `profiles.revision`。同一 IP 后的多个账号共享一票，不同 IP 各一票；这是 IP 级而非
  账号级/严格设备指纹级限制。`/save/export` 不携带全局投票/统计。
- `/auth/refresh` 的 CSRF（ADR-0064）：仍先过 Origin/Referer 闸。cookie 模式带匹配的
  `X-CSRF-Token` → **完整旋转**（refresh hash、CSRF token、refresh 过期时间都换，重发两个 cookie）；
  没带 token → **自举路径**：只换 access cookie，refresh hash/CSRF/refresh 过期时间都不动；
  带了但错 → `403 CSRF_FAILED`，不降级、不旋转。这解决了「reload 后 access 过期但 refresh 还在」
  时页面内存丢 CSRF 的死锁，同时外部站点过不了 Origin 闸，无 token 的调用方也无法旋转长期凭据。
  Bearer 模式仍以 body 里的 `refreshToken` 为凭据、不吃 CSRF。客户端 `RemoteSqliteStore` 在
  refresh 得 `CSRF_FAILED`（例如另一标签页已轮换）时会去掉 token 重试一次自举路径，取回当前
  CSRF token。
- `expectedRevision` 冲突返回 `REVISION_CONFLICT`。
- 写接口按 `requestId` 缓存响应；profile/run/life/award/reward/plugin 幂等。
  幂等指纹保留 24 小时（`request_replays.created_at` 超过 24 小时即被清理/忽略）。
- 客户端不能提交 `accountId/profileId/permissions` 等安全字段；身份从 session 解析。
- export 只包含当前 profile 的数据，不包含 accounts/password/token；import 先 preview，再按 revision 事务替换当前用户数据。

## 测试

```powershell
node tools\test_api_v1.mjs
node tools\test_hosted_votes.mjs   # 跨用户聚合、同/不同 IP 一票、XFF 信任边界、导出隔离
python tools\test_hosted_policy.py # 含 vote_client_ip / trusted-proxy 纯逻辑检查
```

覆盖 bind/login/refresh/logout、session、profile/run、recordLife、award、reward、lives、plugin、
revision 冲突、未认证和错误密码，以及 ADR-0058 的 cookie/CSRF 矩阵：cookie 属性、缺/错/已轮换的
CSRF token、外站 Origin、无 Origin 走 Referer、表单 Content-Type、bearer 与 cookie 身份冲突、
logout 清 cookie，以及 ADR-0059 的锁定序列（`--login-lock-threshold 3`：锁住之后正确密码也 401）。
ADR-0064 追加：refresh 的 CSRF 矩阵（带 token 完整旋转 / 无 token 自举只换 access / 错 token
`CSRF_FAILED` / 外站 Origin `ORIGIN_DENIED` / bearer 不吃 CSRF）、独立 `lock.db` 阶段验证
**重启进程后锁定与限速桶仍生效**、`--cleanup-interval 0` 下写入触发清理（过期行/文件清掉、
有效行/文件保留）、`--ip-allowlist` 启动与非法条目报错。
Node 侧没有 cookie store，测试用 `tools/lib/fetch-cookie.mjs` 提供。

```powershell
python tools\test_hosted_policy.py
```

策略单测（不需要浏览器/argon2；持久化、清理与 IP 白名单用例在系统临时目录用一次性 SQLite 文件，
脚本结束删除）：Origin/Referer 允许集与回显、回环判定、cookie 策略推导、`Set-Cookie` 属性、
自举 refresh 只发 access cookie、`--ip-allowlist` 解析/匹配/回环放行与 `Handler._guard_ip`
拒绝审计、登录退避（阈值/翻倍/上限/成功清除/过期重锁/跨实例与重启共享）、限速窗口与跨实例共享、
`cleanup_expired` 的保留/删除矩阵与 `replay_get` 过期过滤、`init_db` 启动清理、
`maybe_cleanup` 节流/即时清理、请求字段拒绝。已在 `tools/check.mjs` 注册为 fast 步骤
`hosted-policy`（约 2.2 秒）。

## 暂未实现

- AI 预留面（`server/ai_service.py`，ADR-0060，P11 第一部分）：**未接路由**（不服务 `/api/ai/v1/*`），
  只提供 `AiService` / provider 归一化 / 请求校验 / 配额与 replay / 出站计划 / 凭据擦除等纯逻辑；
  默认关闭，Key 只从环境变量 `ISEKAI_AI_KEY_<ID>` 读；没有真实 provider adapter、没有出网。
  路由、真实适配器与审计属 P11 后续，边界说明见 `docs/human/V2-AI-PROVIDER.md`。
- **多节点/分布式**限速与锁定未做：ADR-0064 后速率/锁定/清理状态在同一个 SQLite 文件里，
  只对同一主机、同一数据库文件的实例共享（SQLite 单写者）；跨主机需要外部共享存储。
- 受信反代用于鉴权/限流/allowlist 的 `X-Forwarded-For` 未做：这些路径仍只看 TCP 对端；
  `--trusted-proxy` 目前仅用于事件投票的 voter IP（ADR-0108）。
- **验证码**未做；**设备指纹**未做（协议无设备标识，锁定键只有 `(账号, IP)`）。
- 自举（无 CSRF）的 `/auth/refresh` 只换 access、不顺延 30 天 refresh 过期；正常游玩由带 CSRF 的
  refresh 顺延。详见 `docs/decisions/ADR-0064-hosted-persistence-and-refresh.md` §决策 3。
- 多实例部署（跨主机）；当前只支持单实例 SQLite（WAL 单写者）。
- 生产 CORS 仍靠部署方显式配置；TLS/HSTS 由反向代理负责，见 `deploy/README.md`。

## AI 预留面测试

```powershell
python tools\test_ai_policy.py
```

纯逻辑单测（无需数据库/浏览器/argon2/网络）：provider origin 规则与归一化、能力描述一致性、请求拒绝矩阵、
凭证不外泄（capability/响应/错误/启动报告）、配额与 replay 幂等、出站计划与 `public_plan`。
已在 `tools/check.mjs` 注册为 fast 步骤 `ai-policy`。客户端门面对应测试是 `node tools/test_ai_service.mjs`。
