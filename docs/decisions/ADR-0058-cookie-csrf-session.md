# ADR-0058：hosted 会话改为 HttpOnly Cookie + 会话绑定 CSRF

- 状态：已接受（P6 安全加固收尾第一步）
- 日期：2026-12-14
- 取代：ADR-0042 §2 的 localStorage 会话存储、ADR-0043「仍未做」第 1 与第 4 条、ADR-0031 §3 的 Bearer-only 口径
- 关联：`server/api_v1.py`、`web/adapters/store/remote-sqlite-store.js`、`web/runtime/runtime-boot.js`、`web/remote-auth.js`、`web/index.html`、`tools/lib/fetch-cookie.mjs`、`tools/test_api_v1.mjs`、`tools/test_remote_store.mjs`、`tools/test_export_import.mjs`、`tools/test_remote_entry.mjs`、`tools/test_hosted_browser.mjs`、`deploy/isekai-api.service`、`server/README.md`、ADR-0019、ADR-0030、ADR-0043、`docs/human/V2-API-SECURITY-PLUGIN.md` §3.3

## 背景

ADR-0043 收尾时把一条写在「仍未做」第一位：token 仍在 `localStorage['isekai.remote.session.v1']`。
ADR-0031 §3 当年声明「Remote 客户端只在内存持有 access/refresh token；不写 localStorage」，
但 ADR-0042 把 remote 提为 primary 入口时，为了让 `location.reload()` 后仍是登录态，实际把
`{baseUrl, accessToken, refreshToken, displayName}` 写进了 localStorage。也就是说：
**冻结设计的意图和落地代码是不一致的**，而 `runtime-boot.js` 是同步执行的，它需要一个同步可读的
「有没有会话」信号——localStorage 就是为这个信号而存在的。本 ADR 要同时解决这两点。

风险具体是什么：存档后端的一切访问权限，等于一段能被 `eval` 出来的字符串。任何一次 XSS、任何
一个被感染的插件脚本、任何在这台机器上读得到 profile 目录的东西，都能拿走 30 天的 refresh 旋转权。
HttpOnly cookie 的意义不是「更安全的存储」，而是**JS 永远读不到凭证本身**，从而让"能发请求"和
"能拿走身份"这两件事分离。

## 前置实测：`file://` 入口决定了 SameSite 的取值

ADR-0057 之后，默认双击入口是 `file://`，而 `?store=remote` 也在这同一个页面上。冻结设计
（V2-API-SECURITY-PLUGIN §3.3）写的是 `SameSite=Lax`。用真实 Chrome（本机 `chrome.exe`，
headless + puppeteer-core）+ 一个探针服务实测：

```text
file:// 页面 → http://127.0.0.1 的 fetch（credentials: 'include'）
  Origin 头字面值 = "file://"（不是 "null"）
  Sec-Fetch-Site  = cross-site
  Set-Cookie: probe=1; SameSite=Lax; Secure; Path=/      → 不进 jar，后续请求不带
  Set-Cookie: probe=1; SameSite=None; Secure; Path=/     → 进 jar，后续请求带上
```

结论：`file://` 的 site-for-cookies 是 opaque，到 `http://127.0.0.1` 就是跨站，
**Lax 永远发不出去**，Cookie 方案在默认入口上直接不成立。而 Chrome 把 loopback 当作可信来源，
所以 `Secure` 在 `http://127.0.0.1` 上可用，`SameSite=None; Secure` 可用。
这就是下面 §决策 2 的取值规则来源，也是对冻结设计的一处有意偏离（见「与设计的偏离」）。

## 决策

1. **凭证只走 cookie，响应体里没有它。**
   `POST /auth/bind`、`/auth/login`、`/auth/refresh` 默认（cookie 模式）返回
   `session: {sessionId, cookieAuth: true, csrfToken, expiresAt, refreshExpiresAt}`，
   **不含 accessToken / refreshToken**。服务端下发两个 cookie：

   ```text
   isekai_at  Path=/api/v1              HttpOnly  15 分钟
   isekai_rt  Path=/api/v1/auth/refresh  HttpOnly  30 天
   ```

   `isekai_rt` 的 Path 收窄到唯一能用它的端点，降低被同域其它路径带上的面积。
   这同时补上了 V2-API-SECURITY-PLUGIN §1.2 承诺却与 §2.1 示例自相矛盾的那一条
   （「响应禁止返回 … accessToken、refreshToken」）。

2. **Secure / SameSite 按请求上下文自动推导，可显式覆盖。**
   新增 `--cookie-secure auto|on|off`、`--cookie-samesite auto|none|lax|strict`（均默认 `auto`）：

   - `trustworthy = X-Forwarded-Proto == https` **或** `Host` 的 hostname 是 loopback；
   - `auto` 下 Secure 仅当 trustworthy；`SameSite` 在 Secure 时取 `None`、否则取 `Lax`；
   - 选了 `None` 就强制 `Secure`（浏览器本来也这么要求）。

   效果：生产（TLS 反代）拿到 `Secure; SameSite=None`，公网明文 http 的 LAN 部署退化成
   `SameSite=Lax` 且不带 Secure（此时 `file://` 入口自然用不了 hosted，这是正确行为，
   不该为了它把 cookie 降级），本机双击 `file://` 玩云端仍然可用。

3. **CSRF 用服务端会话绑定的 token，不用双提交 cookie。**
   `auth_sessions.csrf_token` 存明文（`access_hash` / `refresh_hash` 仍是 SHA-256），
   随 bind/login/refresh 的响应体交给页面，页面在所有非 GET 请求上带 `X-CSRF-Token`；
   服务端用 `hmac.compare_digest` 比对，**每次 refresh 旋转**。

   为什么不是双提交：双提交要求页面能读到那个 cookie，而 `file://` → `http://127.0.0.1` 是跨源，
   页面的 `document.cookie` 看不见 API 域下的 cookie。要让它能读，就得在**跨源**响应上开
   `Allow-Credentials` 并回显任意 Origin——那恰好把 cookie 的保护拆掉。会话绑定 token 从
   bind/login/refresh 的 body 里出来，跨站页面读不到 body（CORS 拦着），闭环就成立了。

   为什么存明文：这个值本来就要以明文交给页面，存 hash 只会让「页面手里的值」和
   「服务端比对的值」变成两样东西（本次实现第一版就是这么错的，见「证据」后面那段）。
   它单独不构成凭证——没有 cookie 它什么都做不了；有 cookie 的人不需要它。
   数据库泄露时真正的凭证（access/refresh）仍然是 hash，这一点没有放松。

4. **CSRF 只在凭证是 cookie 时强制。** Bearer 请求带不上跨站自动附加的凭据，
   没有可伪造面；强制它只会给非浏览器客户端添无意义的约束。
   `/auth/refresh` 是例外（不吃 CSRF）：它正是页面在 access 过期的 15 分钟窗口后重新拿到会话的
   手段，要求它先有会话会死锁。替代闸门是 Origin/Referer 校验 + Path 收窄的 HttpOnly refresh cookie
   + auth 限速；攻击者最多能让受害者多续一次期，读不到任何东西。

5. **修改类请求的三道闸，顺序固定。**

   ```text
   Origin/Referer 必须在允许集内           → 否则 403 ORIGIN_DENIED
   凭证有效（cookie 或 Bearer）            → 否则 401 AUTH_REQUIRED / AUTH_EXPIRED
   凭证是 cookie 时 X-CSRF-Token 必须匹配  → 否则 403 CSRF_FAILED
   ```

   允许集：显式 `--allow-origin` 命中即放行；否则 `Origin`（缺则取 `Referer` 的 origin）
   与请求 `Host` 同源（同源 hosted 部署无需配置即可用）。没有 Origin 也没有 Referer 的
   修改请求一律拒绝——浏览器在 POST 上总会带一个，不带的就是非浏览器客户端，那些走 Bearer。

   `/auth/bind`、`/auth/login`、`/auth/refresh` 同样过 Origin 闸，挡住登录 CSRF
   （攻击者把受害者登进攻击者的账号，从而让受害者后续写出攻击者的存档）。

6. **`Content-Type` 必须是 `application/json`。** 跨站表单提交设不出这个头，
   于是最简单那类 CSRF（`<form method=POST>`）在解析 body 之前就以 `415 CONTENT_TYPE_DENIED`
   终结。`/save/import/preview` 的存档二进制体走独立的 raw 通道，不受此约束（它自己限 16 MiB）。

7. **一个请求只能有一个身份。** 同时给出 Bearer 与 cookie 时：
   - 两者都解析到同一个 session → 放行（`authVia` 记 bearer，语义等价）；
   - 两者解析到**不同** session → `401 AUTH_CONFLICT`；
   - 其中一个**查无此值**而另一个有效 → 同样 `401 AUTH_CONFLICT`（fail closed）。

   第三条不是教条，是补漏：第一版实现里「假 Bearer + 受害者 cookie」会被静默当成 cookie 身份放过，
   等于允许第三方在自己的请求上盖别人的会话戳。唯一保留的合法不一致是
   「已过期但确实存在过的 cookie + 有效 Bearer」，那是一次正常的续期竞态。

8. **`*` 不再等于「谁都可以带凭证」。** 默认 `--allow-origin '*'` 保留（本机开发、六套测试都靠它），
   但 credentialed CORS 只在 Origin 是 `file://`、loopback、或 API 自身 host 时才回显精确 Origin +
   `Access-Control-Allow-Credentials: true`；其余 Origin 在 `*` 下拿不到回显。
   启动 JSON 现在输出 `allowOrigin` / `cookies:{secure,sameSite}` / `warnings[]`，
   把「还在用 `*`」和「cookie 不是 Secure」这两件事打印出来，而不是等人去查文档。

9. **客户端不留凭证，且开机清除历史残留。** `RemoteSqliteStore` 默认 cookie 模式
   （`credentials: 'include'` + 自动带 `X-CSRF-Token`，`getStatus().authMode === 'cookie'`），
   对象上不持有任何 token。`runtime-boot.js` 不再读 localStorage 里的会话，
   而是**无条件 `removeItem('isekai.remote.session.v1')`**：那条记录在升级前可能是活的凭证，
   留着比删掉危险。非敏感 UI 状态（API 地址、显示名、sessionId、到期时间）另存
   `isekai.remote.ui.v1`，写入路径显式 `delete` 掉 token 字段，防止哪天又长回去。

10. **「有没有登录」变成异步判定。** 旧代码同步读 localStorage 就能决定要不要弹登录层；
    现在只有服务端知道 cookie 是否有效。`window.__remoteStore` 仍然在登录前就建好（浮层要拿它
    bind/login/logout），但**是否把 hosted 提为 primary** 由提示位决定（见下）；提升之后探测
    `/auth/session`，错误码属于 `AUTH_REQUIRED` / `AUTH_EXPIRED` / `ORIGIN_DENIED` 时置
    `window.__remoteAuthRequired`。`RemoteSqliteStore.open()` 加了在途去重，
    避免 boot 探测与 StoreCompat 打开各发一次。

    **提示位闸门管的是「要不要把 hosted 提为 primary」，不只是「要不要探测」。**
    第一版是无条件乐观启动：先建 `DualWriteStorePort(primary=RemoteSqliteStore)`，再让它
    open 失败回退。代价是每个从未登录过的 profile 首屏都要发一次 `GET /auth/session` 和一次
    `POST /auth/refresh`，双双拿 401——Chrome 会把每个非 2xx 的 fetch 响应镜像成一条
    `Failed to load resource` console error，于是「正常开机」这件事本身就在用户控制台里写两条错误，
    还白吃 auth 限速额度。第二版只闸住 runtime-boot 自己的探测，`Store.init()` 经由
    DualWrite 的 open 仍然发那对 401（实测 `boot401=2`），治标不治本。
    最终形态是：**没有提示位就不建 DualWrite 包装**，页面纯粹跑 legacy，
    `window.__remoteAuthRequired` 同步置位、一次网络请求都不发（实测 `boot401=0`）。
    提示位是 `isekai.remote.ui.v1.sessionId`：登录成功时写入、logout 清空。
    它认证不了任何东西，只记录「这个 profile 有值得问一句的 hosted 状态」；
    提示位在而 cookie 已死时，探测照发、回退照做、浮层照弹（实测恰好 2 条 401，
    测试把多重集钉成 `[401,401,403,400]`，多一条少一条都红）。

    副作用：`window.__remoteStore` 在登录前就存在（旧测试断言它不存在）。

11. **Bearer 模式保留但显式声明。** body 里 `sessionMode: 'bearer'`（bind/login）才回 token 且不种
    cookie，供非浏览器客户端与命令行使用。浏览器侧的 `RemoteSqliteStore` 只有在调用方
    自己传进 `accessToken` 时才进入 bearer 模式，且该 token 只活在对象内存里，
    reload 即失效——这是设计允许并要求的形态（V2-API-SECURITY-PLUGIN §3.3「若使用内存 Bearer，
    禁止写 localStorage」）。

12. **附带闭合一处既有缺口：客户端提交身份字段改为拒绝。** ADR-0019 §5 与
    `docs/human/V2-API-V1.md` §9 早就写了「`userId/accountId/profileId/permissions/...` 出现即
    `VALIDATION_FAILED`」，但 `api_v1.py` 一直没有实现——这些字段只是被忽略（`store.dispatch` 只取
    白名单键），不构成越权，却让人误以为契约已到位。现在 `_body()` 统一做**顶层**拒绝，
    并明确 `refreshToken` 不在名单内（bearer 模式的 `/auth/refresh` 就该带它），
    嵌套的插件 state 不扫（`permissions` / `network` 是 manifest 的正当词汇，由 P8 那层校验）。
    测试同时钉住这两侧：顶层 `accountId` → 400，嵌套 `permissions` → 200。

## 与冻结设计的偏离

| 设计原文 | 本实现 | 原因 |
|---|---|---|
| `SameSite=Lax`（§3.3:165） | 可信上下文下 `None; Secure`，否则 `Lax` | 实测 `file://` → `http://127.0.0.1` 是跨站，Lax 永远不发；ADR-0057 之后 `file://` 是默认入口 |
| 「双提交**或**服务端 session token」（§3.3:168） | 服务端会话绑定 token | 跨源页面读不到 API 域的 cookie，双提交在默认入口上不可用 |
| access token 走 `Authorization` 头（§1.1） | 默认走 HttpOnly cookie，头仅用于显式 bearer 客户端 | §1.2 明文禁止响应返回 accessToken；§3.3 要求浏览器优先 cookie |

`docs/human/V2-API-SECURITY-PLUGIN.md` 与 ADR-0019 的意图（cookie 优先、CSRF 必做、
禁止响应回 token）全部落地，上面三条是实现取值上的偏离，不是放松要求。

## 挡住什么、没挡住什么

挡住：XSS 与本机文件读取拿长期凭证（cookie 读不到、`isekai_rt` 只在 refresh 端点发）；
跨站表单 CSRF（Content-Type 闸）；跨站 fetch 携带会话写数据（SameSite + Origin + CSRF 三重）；
登录 CSRF（Origin 闸）；一个请求冒充两个身份（AUTH_CONFLICT）。

没挡住，仍然欠：

- **CSRF token 的 XSS 泄漏**：它能被脚本读到（本来就要给页面）。缓解全靠它不是凭证——
  攻击者仍需受害者的浏览器替他发请求，那正是 CSRF token 存在的意义。
- **`file://` 下的 credentialed CORS 回显**：任何本地打开的 HTML 都以 `file://` 身份存在，
  在 `*` 模式下能读到 `/auth/session` 的响应。这是本机开发环境的既有信任边界（服务端本来就只
  bind 127.0.0.1，ADR-0043 已声明不能直接暴露公网）。**公网部署必须显式 `--allow-origin`**，
  `deploy/isekai-api.service` 已按此配置。
  （ADR-0059 已收紧：该回显现在只在 `Host` 是回环地址时成立，公网实例忘配白名单时得到 403。）
- refresh 端点不吃 CSRF（理由见 §决策 4），攻击者可反复触发续期；受 auth 限速 20/60s 约束。
- 登录失败锁定、验证码、分布式限速/审计、TLS/HSTS：仍是 ADR-0043 里未完成的部分。
  （其中**登录失败锁定**已由 ADR-0059 完成，为单实例内存态；验证码、分布式限速/审计、TLS/HSTS 仍欠。）
  **本 ADR 不把 hosted 变成可公网部署的充分条件。**

## 测试改动

- 新增 `tools/lib/fetch-cookie.mjs`：undici 没有 cookie store，Node 侧要跑 cookie 流程必须有它。
  它按 host + Path 保存、支持 `Max-Age=0` 删除、可 pin/关闭 Origin、可共享 jar。
- `tools/test_api_v1.mjs`：改为 cookie 流程为主，并补齐负向矩阵——
  绑定响应不含 token、两个 cookie 的属性（HttpOnly / Secure / SameSite=None / Path 分工）、
  缺 CSRF / 错 CSRF / 轮换后用旧值 → `CSRF_FAILED`，
  外站 Origin → `ORIGIN_DENIED`，表单 Content-Type → `CONTENT_TYPE_DENIED`，
  无 Origin 有 Referer → 放行，两者皆无 → 拒绝，
  `sessionMode: 'bearer'` 仍发 token 且不种 cookie，
  假 Bearer 骑真 cookie / 两会话并存 → `AUTH_CONFLICT`，
  logout 下发 `Max-Age=0` 后 cookie 消失、会话 401，
  审计新增 `csrf_failed` / `origin_denied` 事件，并断言 `auth_audit.detail_json` 里不含 cookie 或 CSRF 值。
- `tools/test_remote_store.mjs` / `tools/test_export_import.mjs`：
  **每个账号一份独立 jar**（共用会让第二次登录悄悄顶掉第一个会话，隔离断言就成了假断言）；
  「access 失效自动续期」的触发方式从「篡改 `remote.accessToken`」改为
  「只从 jar 里删掉 `isekai_at`、留下 `isekai_rt`」——这才是 cookie 模式下 15 分钟到期的真实形状；
  新增断言：adapter 对象上 `accessToken` / `refreshToken` 恒为 null。
- `tools/test_remote_entry.mjs` / `tools/test_hosted_browser.mjs`（真实 Chrome）：
  不再往 localStorage 预置会话，改走真实 bind/login 让浏览器拿 cookie；
  退出改为 `window.__remoteStore.logout()`；
  新增两条本 ADR 的核心断言——运行期 `localStorage['isekai.remote.session.v1'] === null` 且
  `document.cookie` 不含 `isekai_at`，以及 `page.cookies()` 里那个 cookie 确实
  读属性时 `page.cookies(url)` 传根路径查不到，**原因只是 cookie 的 `Path` 是 `/api/v1`**：
  实测这两个 cookie 的 `partitionKey` 为 `null`，就是普通的 host-only cookie，与三方分区无关
  （`file://` 顶帧下也没有分区）。测试改用 CDP `Network.getAllCookies` 是为了**一次看全**——
  `isekai_rt` 的 Path 是 `/api/v1/auth/refresh`，不在页面当前 URL 子树下——并顺带钉住
  `partitionKey === null`。写成「page.cookies 天生看不见」会把下一个接手的人带偏。
  干净首屏另外断言「没有 401 噪声行」，守的是提示位闸门不被改回无条件探测。

## 证据

```text
node tools/test_api_v1.mjs                 API V1 TEST PASS
node tools/test_remote_store.mjs           REMOTE STORE TEST PASS
node tools/test_export_import.mjs          EXPORT IMPORT TEST PASS
node tools/check.mjs --json                ok=true（fast gate）
```
```text
node tools/test_remote_entry.mjs           REMOTE ENTRY TEST PASS
   {boot401:0, reload401:0, dead401:2, statusNoise:[401,401,403,400], realErrors:0}
node tools/test_hosted_browser.mjs         HOSTED BROWSER E2E PASS
   authMode=cookie / revision=4 / errors=[] / noise=[403,415,401,401,401]
   cookieFlags={httpOnly:true, secure:true, sameSite:"None", path:"/api/v1"}
```

`boot401=0` 是提示位闸门的验收数字：从未登录过的 profile 首屏**一次凭证请求都不发**。
`dead401=2` 钉的是相反一侧：提示位在、cookie 已失效时，那一对探测必须发生并回退——
两个数字同时非零或同时为零都是回归。

同一份 CSRF/Origin 矩阵在实现过程中先以一次性冒烟脚本跑通过，再落进 `test_api_v1.mjs`。
另外用真实 Chrome（headless + puppeteer-core，`file://` 顶帧打 `http://127.0.0.1:8913`）独立跑了一遍端到端：
`bind 201` 且响应体无 access/refresh token、`GET /auth/session` 靠 cookie 认人（`authVia=cookie`，
返回的 csrfToken 与 bind 给的是同一个值）、不带 `X-CSRF-Token` 的写 → `403 CSRF_FAILED`、
带上 → `200 revision 1` 并能读回、`document.cookie === ''` 且 localStorage 全空。
这个顺序是有意的：第一版实现里 `csrf_token` 被 `token_hash()` 写库、却把明文交给页面，
而 `GET /auth/session` 又把库里的 hash 回给页面——于是「页面带的值」恰好等于「服务端比对的值」，
正向用例全绿，直到 refresh 轮换后两边才分叉暴露问题。**一个只测正路径的 CSRF 用例挡不住这种错**：
hash 与明文在单点闭环里是不可区分的，只有"从响应体拿 token"与"从 session 端点拿 token"两条路径
交叉时才会漏。现在的测试同时断言这两处返回同一个值（`session.json.data.csrfToken === csrf`）。

## 后果

- hosted 登录态跨 `reload` 与跨会话保持（cookie 30 天），**必须有退出入口**：
  新增 `window.__remoteAuth.logout()` 与 `#remote-logout` 按钮（未认证时 hidden）。
  已登录状态下的登出控件目前没有常驻位置，属已知 UX 缺口。
  （该缺口由 ADR-0059 闭合：主页常驻 `#remote-account` 状态条承载登出入口。）
- 旧的 localStorage 会话在下次开机时被删除，那次升级需要重新登录一次。
  研发阶段无真实用户数据，接受。
- ADR-0042 里「把 token 写入 localStorage」的步骤作废，ADR-0043「仍未做」第 1、4 条闭合。
- 六套测试的 hosted 端口、`--allow-origin` 传参方式有变，见各文件；`server/README.md` 与
  `deploy/isekai-api.service` 已同步部署口径。
- M6、`local`/`remote` 默认晋升、P11 仍然未做，与本 ADR 无关。
