# ADR-0059：收紧 hosted 的可带凭证面（回显 Origin、登录锁定、常驻登出）

- 状态：已接受（ADR-0058 之后的实际缺口修补）
- 日期：2026-12-14
- 关联：`server/api_v1.py`、`web/remote-auth.js`、`web/index.html`、`web/style.css`、
  `tools/test_hosted_policy.py`、`tools/check.mjs`、`tools/test_api_v1.mjs`、`tools/test_remote_entry.mjs`、
  ADR-0043、ADR-0058

## 背景

ADR-0058 把 hosted 的凭证从 localStorage 换成了 HttpOnly cookie + 会话绑定 CSRF，但留下了三处
**已经变成事实的缺口**。这一轮只做这三件事，不做装饰性改动。

1. ADR-0058 为了让 `file://` 默认入口能登录，把「Origin 是 `file://` / `null` / 空」直接当成受信来源
   回显精确 Origin + `Allow-Credentials: true`（`dev_origin`）。问题在于这个判定不看服务监听在哪里：
   一台绑到公网、忘了传 `--allow-origin` 的实例，会把「本机磁盘上任意一个 HTML 文件带凭证读
   `/auth/session`」变成合法请求。`/auth/session` 返回账号、余额、库存和 `csrfToken` —— 拿到了它，
   就等于拿到了写权限。这是我自己上一轮引入的。
2. ADR-0043 的「仍未做」里，Cookie/CSRF 划掉之后，下一项是**登录失败锁定**。ADR-0058 把 refresh
   换成了 30 天 cookie，等于把「猜中一次密码」的价值放大了：拿到会话就能一直续期。而当时服务端
   唯一的闸门是 `--auth-rate-limit` 的按 IP 计数，换 IP 即绕过，对单个账号的穷举没有成本。
3. ADR-0058 让会话跨 `location.reload()` 存活，登出入口却仍然只长在浮层里：`remote-auth.js` 的轮询
   一确认会话有效就 `panel.hidden = true`，**登录之后界面里没有任何地方能登出**。公共机器上「登不出的
   登录态」不是安全改进，是回退。

## 决策

### 1. `file://` 回显绑死 loopback Host，并修掉 loopback 判定的真 bug

`dev_origin` 现在只在 `Host` 是回环地址时才承认 `file://` / `null` / 空 Origin：

```python
if origin in ('file://', 'null', ''):
    return is_loopback(request_host(host_header))
```

默认双击入口（`Host: 127.0.0.1:8896`）行为不变；公网部署在没配 `--allow-origin` 时，带凭证的跨源
探测得到的是 403 `ORIGIN_DENIED`，而不是身份 + CSRF token。启动 JSON 的 `warnings` 同步说明了这点。

顺带修的是 `is_loopback()`：原来写的是 `host.startswith('127.')`，于是 `127.example.com`、
`127.0.0.1.evil.com` 都算「回环」。现在要求主机名是点分四段、每段十进制且 ≤255 的 IPv4，或字面
`localhost` / `::1` / `[::1]`。

需要说清范围：这个松散判定当时**没有**打开 `is_private_loopback`（它把 URL 主机名与配置 host 做精确
比对），可利用的是 `dev_origin` 的回显和 `cookie_policy` 的 `Secure` 推导（后者只是让公网登录失效，
不是泄露）。它属于「写起来自然、读起来不明显」的那类错误，靠单元测试钉住而不是靠复盘。

### 2. 登录失败：按 `(账号, IP)` 的指数退避锁定

这不是新发明，是把冻结设计欠下的两条补上：`docs/human/V2-API-SECURITY-PLUGIN.md` §3.2 早就写了
「连续失败按账号+IP+设备指纹限速，指数退避；锁定响应仍统一 `AUTH_INVALID`」，§2.2 早就写了
「不存在用户、错误密码、锁定状态统一返回 `AUTH_INVALID`，避免枚举」。ADR-0043 只在 §9 建了
`auth_audit`，锁定从未落地。**设备指纹没有实现**——协议里至今没有客户端设备标识字段，
所以键只有 `(账号, IP)`。

```text
--login-lock-threshold 5    失败达到几次后开始锁（默认 5）
--login-lock-base 30        首次锁多久（秒，默认 30）
--login-lock-max 3600       单次锁上限（默认 1 小时）
窗口 = min(base * 2**(fails - threshold), max)
```

规则：

- 计数键是 `(login.strip().lower(), client_ip)`。换 IP 不再清零别人账号上的计数，同一个 IP 换着账号撞也
  各算各的。
- **锁检查在 Argon2 之前**。未锁定时每次尝试花 50–200 ms，而一次锁返回是 403→401 的常数时间，攻击者
  付不出哈希的价钱，我们也一样。
- 锁定期内的响应是 `401 AUTH_INVALID`，与「密码错」**完全同形**，`ok:false` 且不带 `retryAfter`：
  可区分的锁定响应本身就是一条免费的用户枚举通道。审计里另记 `login_locked`，运维看得到，调用方看不到。
- 未知账号、已停用账号同样计数（否则「锁定只发生在存在的账号上」又是一条枚举信号）。
- 登录成功清除该键的计数。
- 窗口过期后失败计数**回到 `threshold` 而不是 0**：归零等于允许按窗口节奏稳定试探（每 30 秒一次永不被锁
  第二次）。`rate_limited` 的桶过期是归零的，那是另一种东西——它要按墙钟放行，这里要的是累犯记忆。
- `check_password` 抛异常（哈希损坏等）时返回 `503 SERVER_UNAVAILABLE`，**不吃失败计数**：服务端自己的
  故障不该烧掉调用方的账号。
- 锁定是内存态、单实例，重启即清。它是抬高成本的闸门，不是账号安全的解决方案；分布式状态仍然欠着
  （见「仍未闭合」）。

### 3. 主页常驻「云端 · 名字 · 退出云端」状态条

`web/index.html` 在 home 屏的存档徽标旁加 `#remote-account`（含 `#remote-account-name` 与
`#remote-account-logout`），`remote-auth.js` 在会话确认时点亮它，登出时熄灭。名字依次取
`__remoteStore.account` → `Store.getStatus().account` → UI 状态里的 `displayName`，
**一个都取不到时也要显示**（退回「已登录」）：这个控件的意义是「能登出」，名字只是装饰。

顺带修掉同一处的时序缺陷：轮询原来在第 50 次（10 秒）就 `clearInterval` 并放弃。慢网络下快照确实可能
加载超过 10 秒，那样一来会话最终变成了 open，浮层却留着「连接超时」、状态条永远是隐藏的——又是登不出去。
现在 10 秒只是**提示**的时限，观察窗口拉到 60 秒，期间会话一旦 open 就收浮层、亮状态条。

## 证据

```text
python tools/test_hosted_policy.py        # 新增，纯逻辑，无 DB / 无浏览器 / 无 argon2
  PASS file:// 只在 loopback Host 下被回显；命名主机与 LAN 主机拒绝
  PASS 127.example.com / 127.0.0.1.evil.com 不算回环（旧实现的 startswith('127.') 会放行）
  PASS 带凭证响应永不回显 '*'；回环主机回显精确 origin + Vary: Origin
  PASS 显式白名单里写 file:// 也不生效；Referer 回退；两个都没有时拒绝
  PASS Secure/SameSite 推导（auto/on/off × loopback/https/公网）
  PASS Set-Cookie 属性、HttpOnly、两个 Path 的分工、Max-Age=0 的登出清除
  PASS 登录锁定阈值/翻倍/上限/成功清除/按 (账号,IP) 分键/过期后重锁
  PASS 12 个禁用顶层字段逐个拒绝；auth/login 的 refreshToken 例外；嵌套对象不被扫描

node tools/test_api_v1.mjs
  PASS --login-lock-threshold 3：两次错密码后第三次仍为正常失败，第四次起即使密码正确也 401 AUTH_INVALID
  PASS auth_audit 新增 login_locked 事件

node tools/test_remote_entry.mjs
  PASS 登录后状态条可见、显示绑定名；点状态条登出 → cookie 清除
  PASS 登出后的那次启动 boot401=0 / reload401=0（同步弹层，一个凭证请求都不发）
  PASS 页面上仍然没有任何可读凭证

node tools/test_remote_store.mjs / test_export_import.mjs / test_hosted_browser.mjs   PASS
node tools/check.mjs --all      ok=true（45 步：40 pass / 5 skip，skip 全是缺 APK 的 reverse 步骤；
                                fast gate 23 步：18 pass / 5 skip，hosted-policy 在内）
```

状态条断言第一次跑是红的（`the chip must be visible while a session is live`），我先给出的解释是
「10 秒就放弃观察」——**那只是它可能红的理由之一，不是这次的红**。真正原因是测试在
`Store.getStatus()` 翻成 `open` 的同一 tick 就读了 DOM，而页面是 200 毫秒轮询对齐的。
处理方式是把两者分开：测试改为等待状态条（对齐真实用户看到的延迟），10 秒放弃这个真缺陷单独修。
如果当时只是把断言放宽让它变绿，§3 那个「登录后登不出去」的时序洞会一路留在代码里。

## 仍未闭合

- 锁定与限速都是内存态、单实例；多实例部署需要共享状态。IP 白名单、验证码、正式 TLS/HSTS 仍欠。
- 设计里的「设备指纹」维度没有落地：协议目前不携带设备标识，锁定键只有 `(账号, IP)`，
  换 IP 的慢速穷举仍只能靠账号侧强密码兜住。
- 默认 `--allow-origin '*'` 依旧是开发便利，只是现在只在回环 Host 下承认 `file://`。公网部署必须显式白名单。
- `/auth/refresh` 仍然不吃 CSRF token（否则 access 过期后无法自举），靠 Origin 闸 + cookie Path 收窄 +
  auth 限速兜底。
- 状态条的名字取自会话/绑定响应；服务端 `/auth/session` 的 `account` 字段若因版本差异缺失，界面显示
  「已登录」而不是猜测的用户名。
