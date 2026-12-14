# ADR-0064：hosted 安全状态持久化、过期清理、刷新 CSRF 与 IP 白名单

- 状态：已接受（ADR-0058 / ADR-0059 的收尾补齐）
- 日期：2026-12-14
- 关联：`server/api_v1.py`、`web/adapters/store/remote-sqlite-store.js`、`server/README.md`、
  `docs/human/V2-API-SECURITY-PLUGIN.md`、`tools/test_api_v1.mjs`、`tools/test_hosted_policy.py`、
  `tools/test_remote_store.mjs`、`tools/test_remote_entry.mjs`、`tools/test_hosted_browser.mjs`、
  `tools/test_export_import.mjs`、ADR-0043、ADR-0058、ADR-0059

## 背景

ADR-0059 的「仍未闭合」里有四项是当时明确承认、且有期限可做的：

1. 限速（`rate_allow`）与登录失败锁定（`login_locked` / `login_failed` / `login_succeeded`）都是
   **进程内存态**，重启即清；重启一个刚被锁的实例等于把锁定删掉，换进程也不再共享计数。
2. `auth_sessions`（过期/撤销）、`request_replays`（24 小时幂等窗口）、`import_tokens`（10 分钟）
   只有零散清理：`preview_import` 会删过期的 token 行但不删临时文件，replay 行从不清理，
   过期的 session 行也不会被回收。`commit_import` 失败留下的临时 `.sqlite` 会一直躺在数据目录。
3. `/auth/refresh` 不吃 CSRF。ADR-0058 的理由是「刷新是 access 过期后的自举手段，要求 CSRF 会死锁」；
   代价是任何能通过 Origin 闸的调用方都能让 session 旋转并延长 30 天。
4. 没有 IP 白名单；`--bind` 也没有，服务永远只监听 `127.0.0.1`，白名单即使做了也无从生效。
   设计里的「设备指纹」维度、验证码仍然没有实现。

ADR-0059 同时冻结了登录锁定的同形要求：锁定期响应必须与密码错同为 `401 AUTH_INVALID` 且不带
`retryAfter`，锁检查在 Argon2 之前，未知/停用账号同样计数，成功清零。这一轮**不得放宽**这些行为，
Cookie/CSRF/Origin 的既有断言也不得放宽。ADR-0064 只做上面四项，不加新架构。

## 决策

### 1. 限速与登录锁定改为 SQLite 持久化共享状态

新增两张表（`AUTH_SCHEMA` 里 `CREATE TABLE IF NOT EXISTS`，老库启动时幂等补建）：

```text
auth_rate(id, bucket, key, expires_at REAL)               -- 每次放行写一行，到点即过期
  index (bucket, key, expires_at), (expires_at)
auth_login_fails(login_key, ip_key, fails, locked_until REAL, updated_at REAL)
  primary key (login_key, ip_key)
```

- **限速**：滑动窗口按「每行在被写入后 `window_seconds` 过期」实现，等价于原来内存里的
  `[t for t in hits if ts - t < window]`。`BEGIN IMMEDIATE` 把「清过期 → 数在窗内的行 → 未满才插入」
  做成一个原子事务，因此多线程、以及多个进程打开同一个数据库文件时，计数不会丢更新。
  `bucket` / `key` / `limit` / 窗口都保持原值（`/api/v1/auth/*` 20 次/60 秒；PUT/DELETE 240 次/60 秒），
  超限仍是 `429 RATE_LIMITED`、`retryable: true`。
- **登录锁定**：键仍是 `(login.strip().lower(), client_ip)`；`fails` 与 `locked_until` 落库。
  阈值、翻倍、上限、按 `(账号, IP)` 分键、成功清零、以及「窗口过期不清零计数（至少保留 1），
  下一次失败立刻再次达到阈值」的语义全部保持不变。锁检查仍在 Argon2 之前，锁定期响应仍是
  `401 AUTH_INVALID`（`login()` 里先 `login_locked(key)`，命中就审计 `login_locked` 并返回，
  不碰哈希）；未知账号、停用账号仍走 `login_failed(key)`；`check_password` 抛异常仍返回
  `503 SERVER_UNAVAILABLE` 且不吃计数。
- **`login_locked` 返回剩余秒数改为向上取整**。原来的 `int(left)` 会让「还剩 0.4 秒」的锁返回 0，
  `login()` 据此放行——这是内存版就存在的小口子，改成 `ceil` 后锁期最后一秒也按锁处理。
- **单写者、不是分布式**：状态在同一个 SQLite 文件里，`init_db` 显式开 `PRAGMA journal_mode=WAL`
  （原实现文档一直写 WAL，但代码里没有设；WAL 让读不被新加的每请求写入阻塞）。SQLite 无论
  是否 WAL 都只有**一个写者**，所以这是「同一台主机、同一个数据库文件上的进程/线程共享」，
  **不是**多节点分布式限速。多实例部署仍需外部共享存储（Redis/独立 auth 服务等），不在本 ADR 范围。
- 内存字典 `self.rate` / `self.login_lock` 及其锁全部移除；`login_state(key)` 作为只读查询给测试
  与运维使用（`(fails, locked_until)`）。

### 2. 过期状态清理

`cleanup_expired(now_epoch=None)` 一次事务里清理五类行，并返回计数：

| 表 | 删除条件 | 保留的「仍然有效」状态 |
|---|---|---|
| `auth_sessions` | `revoked_at IS NOT NULL`，或 `refresh_expires_at <= now`，或（无 refresh 列时）`expires_at <= now` | **access 过期但 refresh 未过期的行必须保留**——这正是 `/auth/refresh` 的用途；撤销的行直接回收（撤销即死，refresh 也已被拒） |
| `request_replays` | `created_at <= now - 24h` | 24 小时窗口内的行；`replay_get` 自己也按同一截止时间过滤 |
| `import_tokens` | `expires_at <= now` | 未过期的行；同时 `os.unlink` 过期行的临时 `.sqlite` 文件（文件已不存在不报错） |
| `auth_rate` | `expires_at <= now` | 窗口内计数行 |
| `auth_login_fails` | `locked_until <= now` **且** `updated_at <= now - 24h` | 生效中的锁、以及 24 小时内刚过期的「累犯记忆」 |

- **启动时**：`init_db()` 建完表后调用 `cleanup_expired()`，任何部署都会经过这里。
- **写入机会（节流）**：POST / PUT / DELETE 进入路由后调 `maybe_cleanup()`，默认最多每 60 秒一次
  （`--cleanup-interval`，默认 60；`0` 表示每次写请求都清，测试用它证明接线）。
  清理失败被吞掉，不会把正常请求变成 500；下一次机会重试。
- **读路径兜底**：`replay_get` 过滤 24 小时窗口、`commit_import` 自己校验 `expires_at`、
  `authenticate`/`refresh` 自己校验撤销与过期，所以清理「还没跑到」不会放宽任何窗口。
- `preview_import` 原来只删过期行不删文件，现在会收集过期行的 `file_path` 并在提交后删除，
  同样只删已过期 token 的文件。
- 幂等窗口没有被缩短：`request_replays` 只在超过 24 小时后才被删，且 24 小时内行为不变。
  过期 token 的文件删除只针对 `expires_at <= now` 的行。

### 3. `/auth/refresh` 的 CSRF：完整旋转要 CSRF，自举只换 access

先看现有流程与约束：`RemoteSqliteStore` 在 cookie 模式下不持有凭证、只在内存里持 `csrfToken`。
三种续期场景：

```text
A. 页面一直开着：access 15 分钟过期 → 内存里有 csrfToken → refresh 带上它
B. 页面 reload 后 access 已过期（refresh 还活着）：新适配器没有 csrfToken → 刷新无 token
C. 真死了：refresh 也过期/被撤销 → refresh 失败 → 重新登录
```

B 是 ADR-0058 说「refresh 不能吃 CSRF」的原因，而它也是唯一无法预先带 token 的路径。
若要求所有 refresh 都带 token，B 会在死锁里失败（页面拿不到 `/auth/session` 的 200，也就拿不到
token）。本轮不改 `/auth/session` 的 401 形态（浏览器测试把 401 噪声多重集钉死、`dead401=2`
也钉死），而是在 refresh 自身做两档：

```text
Origin/Referer 闸（外部站点先挡）→ refresh 凭据有效 → 是否带 X-CSRF-Token
  带且匹配 → 完整旋转：access_hash、refresh_hash、csrf_token、refresh_expires_at 全部更新，下发两个 cookie
  没带     → 自举路径：只换 access_hash；refresh_hash、csrf_token、refresh_expires_at 不动，只下发 isekai_at
  带了但不匹配 → 403 CSRF_FAILED（不静默降级），不旋转、不下发 cookie、不更新
```

- **外部站点不能 CSRF 刷新**：`/auth/refresh` 仍先过 `_guard_origin`（Origin 或 Referer 在允许集内），
  跨站 fetch 带不上允许的 Origin，直接 `403 ORIGIN_DENIED`，在凭据检查之前；因此外站既不能触发
  旋转，也读不到响应体里的 CSRF token（没有 CORS 回显）。
- **自举路径为什么安全**：无 token 的调用方只能让 access cookie 换一个新值，拿不到新值也读不到
  响应体；long-lived 的 refresh hash 与 CSRF token 不变，refresh 过期时间不延长。即便某个
  已获准 Origin 的页面漏带 CSRF，它也只能做这件事——不能旋转、不能延长、不能拿到 CSRF token
  （响应体只有白名单 Origin 可读，与 `/auth/session` 返回 CSRF token 的信任前提相同）。
- **客户端拿得到下一步要用的 CSRF token**：自举响应仍返回当前 `csrfToken`；随后重试的
  `GET /auth/session` 也返回同一个值。B 本身**不需要改客户端**：`RemoteSqliteStore` 原有逻辑
  （`_setSession` 更新 `csrfToken`，401 后自动 refresh 再重放一次）就能走通：
  - 新适配器 `GET /auth/session` → 401 → `refresh()`（内存无 token，不带 `X-CSRF-Token`）→ 200 +
    `csrfToken` → `_setSession` 设置 → 重试 `GET /auth/session` 或原请求成功；之后写请求带这个 token。
- **多标签页 / 陈旧 token 的恢复**（客户端唯一的改动）：若内存里的 `csrfToken` 已被另一个标签页的
  完整旋转换掉，`refresh()` 会拿到 `403 CSRF_FAILED`。适配器此时**只重试一次**无 token refresh，
  走自举路径拿回当前 CSRF token；重试仍失败才把错误抛给上层。服务端对「带了错 token」仍是
  `403 CSRF_FAILED`，不静默降级；降级只发生在客户端明确地去掉头部重试一次。
- **为什么不用「`/auth/session` 的 401 响应里发 CSRF bootstrap token」**：那会把错误响应变成
  token 下发通道，并要改客户端只在 401 路径解析它的特殊逻辑；两档 refresh 把「无 token」限制在
  「只能换短期 access」这一件事上，语义更窄、也更容易测。两条路都依赖同一个前提：
  响应体只对允许的 Origin 可读。
- **代价（如实记录）**：只有带 CSRF 的 refresh 才会旋转 refresh token 并顺延 30 天过期。
  一个用户如果每次都只在 access 过期后 reload（自举 refresh）、而从不在一页里用满 15 分钟后触发
  带 token 的 refresh，那么 refresh 过期时间不会顺延，到登录后第 30 天需要重新登录。
  正常游玩会在 access 过期时触发带 token 的 refresh；该边界可接受，且比「任何人都能触发旋转」
  更保守。
- Bearer 模式不变：body 里的 `refreshToken` 就是凭据，不吃 CSRF，响应返回新 token 对、不种 cookie。

### 4. 可选 IP 白名单与 `--bind`

- 新增 `--ip-allowlist`：逗号分隔的 IP 或 CIDR（IPv4/IPv6，单地址按 `/32`、`/128` 处理）；
  **空值 = 不限制（默认，行为与之前完全一致）**。配置后只有匹配的 TCP 对端能通过；
  **回环地址始终放行**（本机健康检查、同机反代/管理；`127.0.0.0/8`、`::1`，IPv4-mapped
  `::ffff:127.0.0.1` 先归一回 IPv4 再判断），IPv4-mapped 的普通地址（如 `::ffff:10.1.2.3`）
  同样会匹配 IPv4 CIDR。非法条目在构造 `Api` 时就抛 `ValueError`，CLI 以 `parser.error`
  退出（启动失败、不会静默放行或静默全拒）。
- 新增 `--bind`（默认 `127.0.0.1`，不变）：没有它，白名单永远只看到回环地址、没有意义。
  带 `:` 的绑定地址选择 `AF_INET6`。非回环监听会在启动 `warnings` 里明确警告
  （要 TLS 在前、`--allow-origin` 要显式）。
- 拒绝发生在**最外层**：`_guard_ip()` 在每个 `do_*` 的第一行，先于限速、Origin、认证、CSRF；
  拒绝返回 `403 IP_DENIED`，并审计 `ip_denied`。`/health` 同样受白名单约束（回环始终可用，
  监控若不在白名单里需把其来源加入，或从本机探测）。
- **不信任 `X-Forwarded-For`**。白名单匹配的是 TCP 对端地址；在反代后面它看到的是反代地址。
  因此「限制终端用户 IP」要么在反代/防火墙做，要么把反代地址加进白名单。`--trusted-proxy`
  语义**没有实现**（需要先定义受信代理列表、跳数与 XFF 解析规则，容易写成可伪造的假安全）。
  `--allow-origin` / `file://` 回显的既有规则不因此改变。
- `--ip-allowlist` 非空时启动 JSON 的 `warnings` 会说明「只看 TCP 对端、不信任 XFF」。
- 启动 JSON 新增 `bind` / `ipAllowlist` / `persistence`（引擎、共享表、replay TTL、清理间隔）。
- 拒绝会写一条 `ip_denied` 审计（与既有 `origin_denied` / `rate_limit` 审计一致）；若实例直接
  暴露在公网，仍应在外层防火墙/反代先封，避免被拒请求放大 `auth_audit` 写入。

### 5. 明确不做

- **设备指纹**：协议里没有设备标识字段，锁定键只有 `(账号, IP)`；不做伪指纹。
- **验证码**：没有前端/第三方接入，也不在协议里；不做装饰性占位。
- **多节点分布式限速/锁定**：单 SQLite 文件共享只覆盖同主机同库；跨主机需要外部共享状态。
- **TLS/HSTS、X-Forwarded-For / trusted proxy**：仍由部署层负责，和 ADR-0043/0059 一样。
- **`/auth/session` 的 401 形态、Cookie 属性、`file://` 回显规则**：本轮不动。

## 与冻结要求的关系（没有放宽）

| 冻结项 | 本轮之后 |
|---|---|
| 锁定期响应与密码错同形：`401 AUTH_INVALID`、无 `retryAfter` | 不变；审计仍另记 `login_locked` |
| 锁检查在 Argon2 之前 | 不变（仍先 `login_locked`） |
| 未知/停用账号同样计数；成功清零；哈希异常 503 不吃计数 | 不变 |
| 窗口过期后不清零、下一次失败仍达阈值 | 不变（计数原样保留，至少 1） |
| cookie 修改请求必须 `X-CSRF-Token`（bind/login/refresh 之外） | 不变；refresh 新增「带 token 才完整旋转」，带错 token 也 `CSRF_FAILED` |
| Origin/Referer 闸；`Content-Type: application/json`；`AUTH_CONFLICT` | 不变；refresh 仍先过 Origin 闸 |
| Cookie 属性与 Path 收窄：`isekai_at` `/api/v1`、`isekai_rt` `/api/v1/auth/refresh`、HttpOnly、Secure/SameSite 推导 | 不变；自举 refresh 只下发 `isekai_at`，不重发 `isekai_rt` |
| 响应体不返回 access/refresh token（cookie 模式） | 不变（自举响应同样不含） |
| `--allow-origin *` 只在回环 Host 下承认 `file://`/loopback 回显 | 不变 |
| 登录锁定的 CLI 参数与默认值（5 / 30 / 3600） | 不变 |

## 测试改动

- `tools/test_hosted_policy.py`（快 gate，无浏览器/无 argon2；持久化与清理用例使用系统临时目录里的
  一次性 SQLite 文件，脚本结束删除）：
  - 原有 Origin/回显/回环/Secure·SameSite/Set-Cookie/禁用字段断言全部保留；
  - 新增：`--ip-allowlist` 解析/匹配/回环放行/IPv4-mapped/非法条目拒绝，`Handler._guard_ip`
    拒绝非白名单对端（`403 IP_DENIED`）、放行白名单与回环、审计恰好一条 `ip_denied`；
  - 新增：锁定与限速跨 `Api` 实例共享、跨「重启」（同一 DB 新建 `Api` 并 `init_db`）保持、
    成功清除对两个实例都生效、限速窗口过期后重新放行；
  - 新增：`cleanup_expired` 的各类保留/删除矩阵（access 过期 refresh 存活的 session 保留、
    refresh 过期/已撤销的删除；24h 内 replay 保留、25h 前删除；过期 import token 行与文件删除、
    未过期行与文件保留；过期 rate 行删除、未过期保留；长过期锁行删除、近期过期与生效锁保留）；
    `replay_get` 在读路径就拒绝过期行；`init_db` 启动清理；`maybe_cleanup` 节流与
    `cleanup_interval=0` 的即时清理；过期 import token 文件缺失不报错；自举 refresh 的
    `session_cookies` 只发 access cookie；`login_locked` 对不足 1 秒的锁向上取整。
- `tools/test_api_v1.mjs`：
  - 原 refresh 断言改为带 `X-CSRF-Token`：完整旋转、CSRF 轮换、两个 cookie 都重发；
  - 新增 CSRF 矩阵：无 token 自举 refresh（200、CSRF 不变、refresh 过期时间不变、只发
    `isekai_at`、refresh cookie 不变、access cookie 轮换、`/auth/session` 返回同一 CSRF token）；
    带错 token → `403 CSRF_FAILED` 且不旋转；外站 Origin → `403 ORIGIN_DENIED` 且不下发 cookie、
    会话仍可用；bearer refresh 仍不吃 CSRF、返回新 token 对、不种 cookie；
  - 新增独立 `lock.db` 阶段（`--login-lock-threshold 1`）：一次失败即锁 → **另一个同时存活的
    进程**（同库不同端口）也拒绝正确密码 → **重启进程**后正确密码仍 `401 AUTH_INVALID`；
    交替打满两个活进程共享的 auth 限速桶（一个进程报 429 时另一个也 429）→ 重启进程后首个请求
    仍 `429 RATE_LIMITED`；
  - 锁定期响应额外钉住「与密码错同形」：没有 `retryAfter`、`retryable:false`、错误对象字段集合与
    密码错完全一致；
    `--cleanup-interval 0` 下写入前种入过期/有效行，一次真实 `PUT /profile` 后校验过期行被清、
    有效行保留、过期 import 文件被删、有效文件保留；
  - 新增 `--ip-allowlist 10.0.0.0/8,2001:db8::/32` 启动后回环 `/health` 仍 200；非法
    `--ip-allowlist` 启动非零退出且错误信息点名 `ip-allowlist`。
- `tools/test_remote_store.mjs`：
  - 保留原「删掉 `isekai_at`、留下 `isekai_rt`」的自动续期断言（内存有 CSRF → 完整旋转、CSRF 轮换）；
  - 新增「新适配器（无 CSRF 内存态）在 access 丢失后自举续期」：只换 access、CSRF 与 refresh
    cookie 不变、重试成功、随后用拿回的 CSRF 写成功；
  - 新增「陈旧 CSRF」：故意放一个过期 token，refresh 得 `CSRF_FAILED` 后适配器自动无 token 重试，
    恢复当前 CSRF 并完成下一次写。
- `tools/test_hosted_browser.mjs`（真实 Chrome + `file://`）：
  - CSRF 带 token 的 `remote.refresh()` 后断言 CSRF 确实轮换；随后从页面直接发一次**不带**
    `X-CSRF-Token` 的 `/auth/refresh`：200、cookie 模式、不泄露 token、CSRF 与 session 不变、
    `/auth/session` 报告同一 token，紧接着的 `savePluginState` 用该 token 成功。
  - 新增真实浏览器自举续期探针：用 CDP 只删掉 `isekai_at`（模拟 15 分钟过期里的 access 丢失），
    以新页面/新适配器重新打开（内存无 CSRF token）→ `GET /auth/session` 401 → 无 token refresh
    走自举路径换 access → 拿回 CSRF token → 用新 token 写 `checkpoint` 成功
    （revision 4→5、unExperience 85→86）；该探针只多一条 `401` 噪声，主流程 `noise` 多重集仍是
    `[401,401,401,403,415]`，整体为 4×401 + 403 + 415。
- `tools/test_export_import.mjs`：原有隔离/导入导出断言不变，新增「`preview_import` 清理过期
  import token 行及其临时文件」断言（先种入过期行与占位文件，再 preview → 文件与行都消失）。
- `tools/test_remote_entry.mjs`：未改断言，作为回归跑通（`boot401=0 / reload401=0 / dead401=2`、
  `statusNoise=[401,401,403,400]` 不变）。

## 证据

```text
python tools/test_hosted_policy.py        HOSTED POLICY TEST PASS（约 2.2s，含临时 SQLite 持久化/清理/IP 白名单）
node tools/test_api_v1.mjs                API V1 TEST PASS（CSRF 刷新矩阵 + 重启锁定/限速 + 清理 + allowlist CLI）
node tools/test_remote_store.mjs          REMOTE STORE TEST PASS（自举续期 + 陈旧 CSRF 恢复）
node tools/test_export_import.mjs         EXPORT IMPORT TEST PASS（含 preview_import 清理过期 token 行与文件）
node tools/test_remote_entry.mjs          REMOTE ENTRY TEST PASS
  {boot401:0, reload401:0, dead401:2, statusNoise:[401,401,403,400], realErrors:0}
node tools/test_hosted_browser.mjs        HOSTED BROWSER E2E PASS
  noise=[401,401,401,401,403,415] / bootstrap.revision=5 / cookieFlags 不变 / errors=[]
python tools/test_backup_restore.py       BACKUP RESTORE TEST PASS（WAL 打开后备份/恢复无回归）
node tools/check.mjs --api --json         ok=true（4 步：api-v1 / hosted-policy / remote-store / export-import）
node tools/check.mjs --all --json         ok=true（本次 47 步：42 pass / 5 skip；skip 全是缺 APK 的 reverse 步骤）
node tools/check.mjs --json               ok=true（fast gate 本次 25 步：20 pass / 5 skip，hosted-policy 在内）
```

## 仍未闭合

- **多节点/分布式限速与锁定**：共享状态只在同一个 SQLite 文件内有效；跨主机需外部存储。
- **受信反代 / `X-Forwarded-For`**：未实现 `--trusted-proxy`；`--ip-allowlist` 只看 TCP 对端。
- **设备指纹、验证码**：不做（协议无设备标识；无前端/第三方验证码）。
- **TLS/HSTS、正式公网暴露**：仍在部署层（`deploy/`），本轮不改变「hosted 原型不能直接公网暴露」。
- **自举 refresh 不顺延 refresh 过期**：见 §决策 3 的代价；正常游玩会由带 CSRF 的 refresh 顺延。
- **`/auth/session` 的 401 不携带 bootstrap token**：这是本 ADR 的取舍（改用两档 refresh），
  不是遗漏。
- `docs/TESTING.md`、`docs/HANDOVER-V2.md` 等中心文档里关于「限速/锁定为内存态」、
  「`test_hosted_policy` 用 `Api(':memory:')`」的表述需要由 Lead 统一更新；本 ADR 不修改中心文档。
