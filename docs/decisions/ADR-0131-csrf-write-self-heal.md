# ADR-0131：hosted 多标签页旧 CSRF 导致写入 403 的自愈

- 状态：已接受
- 日期：2026-12-19
- 关联：`web/adapters/store/remote-sqlite-store.js`、`tools/test_remote_store.mjs`、`tools/test_hosted_browser.mjs`、`web/index.html`
- 前置：ADR-0058（HttpOnly cookie + CSRF）、ADR-0064（refresh 的完整旋转 / 无 CSRF 自举）

## 背景

线上日志曾出现同一浏览器会话 `GET /api/v1/event-stats` 返回 200，紧接着 `PUT /api/v1/checkpoint` 返回 403 `CSRF_FAILED`。此前只在 `refresh()` 路径处理了陈旧 CSRF；普通写请求没有处理。

多标签页共享同一组 HttpOnly cookie，但各自只在自己的内存里保存 `csrfToken`：

1. 标签 A、B 都持有会话令牌 `C1`。
2. A 调带 `X-CSRF-Token: C1` 的 `/auth/refresh`，服务端完整旋转：access cookie、refresh cookie、CSRF 都变为新值 `C2`。同一浏览器 jar 中的 cookie 立刻更新，B 的内存仍是 `C1`。
3. B 的 `GET` 不需要 CSRF，且新的 access cookie 有效，所以仍然 200。
4. B 的下一个 `PUT /checkpoint` 带 `C1`；服务端 `_guard_csrf` 在派发任何写操作之前以 `CSRF_FAILED` 拒绝。
5. ADR-0064 的现有自愈只在 access 失效、触发 `refresh()` 时生效；此时 access 仍有效，`_request` 直接把 403 抛给上层，表现为“存档未确认”。

## 决策

- **服务端不放宽 CSRF 校验**：带缺失或错误 token 的 cookie 写请求仍是 403 `CSRF_FAILED`，不旋转、不落盘、不静默降级。
- **客户端对 cookie 模式的写请求做一次显式自愈**：
  - `RemoteSqliteStore._request` 收到 `CSRF_FAILED`（仅 cookie 模式、非 GET/HEAD、允许续期）时调用 `_recoverCsrf()`。
  - 此时 access cookie 通常仍有效，`_recoverCsrf()` 首选 `GET /auth/session`：它不需要 CSRF，直接返回会话当前 `csrfToken`，且**不旋转 access、refresh 或 CSRF**，不会让其他并发请求的凭证失效。
  - 如果该 GET 返回 `AUTH_REQUIRED` / `AUTH_EXPIRED`（access 恰好也过期），才回落到 `POST /auth/refresh`，**不带** `X-CSRF-Token`，走 ADR-0064 的 access-only 自举：只换 access cookie，不旋转 refresh/CSRF，响应返回会话当前 CSRF。
  - `_setSession` 取回当前 `csrfToken` 后，用同一 body、同一 `requestId` 重放原请求；每个请求最多自愈 2 次，之后仍失败则如实抛错。
  - 同一适配器内用 `_csrfRecovery` 单飞：并发的多个 403 写请求共享一次令牌同步，且各自重放。
- **原始二进制写也走同一规则**：`_requestRaw`（当前仅 `POST /save/import/preview` 是需要 CSRF 的写方法）在 `CSRF_FAILED` 时同样同步令牌并重放原 `Uint8Array` body；`exportBundle` 的 GET 不涉及 CSRF。
- **为什么重放是安全的**：服务端在 `_session_mutation` 的 `_guard_csrf` 就抛出，早于 `_write_replay` / `store.dispatch`，被拒的请求没有任何副作用；写请求本就有 `requestId` 幂等重放缓存。测试同时断言 revision 只增加 1，不会出现重复落盘。
- **不改变凭证模型**：令牌同步仍只靠 HttpOnly cookie；不把 token 写入 localStorage/save/日志，不引入 bearer 回退，也不延长 refresh 凭据过期时间。
- 因修改了 `web/adapters/store/remote-sqlite-store.js`，`web/index.html` 全部 61 个本地 JS/CSS 的 `?v=` 从 `20261219-7` 统一 bump 到 `20261219-8`（ADR-0130）。

## 验证

- `node tools/test_remote_store.mjs`：在 access cookie 仍有效时，由共享 jar 的“兄弟标签页”执行带 CSRF 的完整 refresh，确认另一适配器的写请求自愈成功；断言 CSRF 取到新值、access 与 refresh cookie 均未被恢复动作重命、revision 6→7 仅增一次、unExperience=61；第二轮旋转后 `previewImport(exportBundle)` 原始 POST 也能自愈成功。最后再次旋转并移除 access cookie，直接触发 `_recoverCsrf()`，验证 `GET /auth/session` 401 后会回落到无 CSRF 自举取得当前 token，随后写入 revision 7→8、unExperience=62。
- `node tools/test_hosted_browser.mjs`：真实 Chrome + `file://` 下两个适配器共享 cookie jar；B 的过期 CSRF 写入经一次 `GET /auth/session` 恢复成功（revision 5→6，unExperience 87），未触发额外 refresh。随后第二轮旋转让 A 的旧 token 失效，并发两个投票写请求共同只触发一次 `/auth/session` 读取且都成功（`refreshStatuses = [200,200]` 仅为两次刻意旋转、最终 `myVote` 均为 1）。预期新增 3 条 403 控制台噪声（一次 checkpoint、两次并发投票），无其他错误。
- 回归：`node tools/check.mjs --all --json`（结果见交接单）。

## 影响与边界

- 受影响的是 hosted `RemoteSqliteStore` 的 JSON 写路径（checkpoint、lives/complete、awards/collect、votes、plugin state、import commit 等）和 import preview；本地 `LocalSqliteStore`、bearer 模式及服务端 policy 未改。
- access 仍有效时只读 `/auth/session`；若 access 已失效则回落到自举 refresh，依赖 refresh cookie 仍有效。若会话真的过期，自举失败会清空适配器会话状态并抛出原始认证错误，由上层登录浮层处理。
- 仍会在浏览器控制台看到一次 403 网络日志（浏览器对非 2xx 的固有输出），但业务调用最终成功、存档已确认。不是“静默 403”，也不应通过吞掉控制台日志来掩盖。
