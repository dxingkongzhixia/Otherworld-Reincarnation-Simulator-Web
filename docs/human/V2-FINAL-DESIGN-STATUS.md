# v2 总体设计完成度报告

> **历史文档提示（ADR-0109）**：本文记录的是当时的多模式/浏览器离线设计（browser/IndexedDB、v1/v4 或三模式等），相关内容已被 ADR-0106 / ADR-0107 / ADR-0108 / ADR-0109 取代。当前只保留本地一键启动（`start-local.bat/.sh` → `serve.py`，无系统 Python 时自动使用内置 Windows/Linux x64 运行库）与服务器模式（`?store=remote` + hosted API）；当前口径以 `docs/HANDOVER.md` 顶部与 `docs/decisions/ADR-0109-two-modes-and-embedded-python.md` 为准。

> 状态：设计阶段完成，P0-0～P0-4 + P4 完成，P5 engine/meta/run-state/boot + Runtime 入口桥接 + 双写观察 + `?store=v4` / `?store=local` / `?store=remote` 主存储 + 经验雨持久化 + 默认 v4 迁移确认/备份报告 + `file://` 默认切到 v4（ADR-0057）+ **http(s) 默认切到 local v4 + M6 镜像收窄（ADR-0061）+ app.js 拆分 / checkpoint 接入 / 删旧 engine-meta 副本（ADR-0062）** 完成，P6 API v1 + 安全加固（CORS/限速/审计 + **HttpOnly Cookie + CSRF，ADR-0058** + **回显 Origin 收紧与登录失败锁定，ADR-0059** + **SQLite 持久化限速/锁定与清理 + refresh 两档 CSRF + 可选 IP 白名单，ADR-0064**）完成，P7 RemoteStore/hosted E2E/export-import 完成，P8 插件沙箱/管理器/source 存储 + **正式入口（ADR-0063）** 完成，P9 reverse-kit 复现门禁 + APK 预检 + stage executor + evidence + claim registry + method claims + **IL2CPP/反汇编/字符串包装命令**、P10 运维模板/备份恢复 + **健康巡检/告警模板与演练 runbook（ADR-0065）**、统一 check 门禁、CI fast/full gate、开源资源守卫/恢复、**P11 AI Provider 第一部分（边界契约 + 预留接口 + 门禁，ADR-0060）** 完成；P11 其余（路由/真实适配器/UI，第二部分暂缓）、`remote` 默认晋升、彻底删镜像代码、多节点分布式限速/锁定与真实 Linux 演练未完成。
>
> 本文是所有 v2 设计文档的汇总入口。设计阶段没有修改现有游戏代码、正式 saves、source 或生成数据。

## 1. 已完成的设计域

| 设计域 | 状态 | 主文档 |
|---|---|---|
| 总体架构 | 完成 | `V2-DEVELOPMENT.md` |
| Runtime / StorePort | 完成 | `V2-CONTRACTS.md`、`ADR-0004` |
| SQLite schema v4 | 完成 | `V2-SCHEMA-V4.md` |
| SQLite WASM + IndexedDB | 完成 | `V2-SQLITE-WASM-VALIDATION.md` |
| v3 → v4 迁移 | 完成 | `V2-MIGRATION-V3-V4.md` |
| StorePort 兼容层 | 完成 | `V2-STOREPORT-COMPAT.md` |
| JSON Schema 契约 | 完成 | `contracts/`、`ADR-0007` |
| API v1 | 完成 | `V2-API-V1.md` |
| API 安全 / 游客绑定 / session | 完成 | `V2-API-SECURITY-PLUGIN.md` |
| 插件沙箱 / 权限 / 网络 | 完成 | `V2-API-SECURITY-PLUGIN.md` |
| 导入导出 UX | 完成 | `V2-MIGRATION-OPS-UX.md` |
| 代码渐进迁移 | 完成 | `V2-MIGRATION-OPS-UX.md` |
| reverse-kit | 完成 | `V2-MIGRATION-OPS-UX.md` |
| Linux / Caddy / systemd 运维 | 完成 | `V2-MIGRATION-OPS-UX.md` |
| 导入导出 UX / 冲突恢复 | 完成 | `V2-MIGRATION-OPS-UX.md` |
| contract-check | 完成 | `V2-CONTRACT-CHECK.md` |
| 总测试门禁 | 完成 | `V2-TEST-GATES.md` |
| 决策记录 | 完成 | `docs/decisions/` |

## 2. 已冻结的关键边界

```text
file://          → SQLite WASM + IndexedDB
本地服务         → 原生 SQLite
在线服务         → HTTPS API + 服务器 SQLite

游戏计算         → 浏览器
长期存档         → SQLite
礼包码/账号      → 服务器
插件运行         → 浏览器 sandbox iframe
AI               → 后续服务端 Provider
```

## 3. 已冻结的安全规则

- 未绑定游客只在本机运行，不上传服务器；
- 绑定上传必须用户明确确认；
- 密码使用 Argon2id 哈希；
- access token 短期有效，refresh token 只存 hash；
- cookie 模式使用 HttpOnly/Secure/SameSite 和 CSRF 校验；
- 客户端不得提交安全字段、内部 ID 或权限字段；
- 插件不得读取密码、Token、cookie、SQLite 或宿主 DOM；
- 插件联网必须声明域名并经过宿主代理；
- revision 冲突不自动合并；
- 导入文件不直接挂载，必须校验、预览、确认、事务写入。

## 4. 已冻结的迁移策略

```text
旧代码
  ↓ compat facade
StorePort
  ↓
BrowserSqliteStore / LocalSqliteStore / RemoteSqliteStore
```

代码迁移阶段：

```text
M0 契约冻结
M1 Store facade
M2 engine 提纯
M3 meta 提纯
M4 app 流程拆分
M5 三 Store
M6 移除旧写路径
```

任何阶段都保持：

- `window.Isekai`、`window.Meta`、`window.Store` 兼容；
- file://、本地服务和现有 E2E 可用；
- `source/` 不变；
- `web/data/*.js` 不手改；
- `unExperience` 单一字段语义不变。

## 5. 已冻结的验证矩阵

### 契约

```text
schema syntax
$ref resolution
valid/invalid examples
sensitive fields
plugin permission dependency
```

### 存档

```text
SQLite integrity_check
foreign_key_check
snapshot round-trip
v3 → v4 migration
revision conflict
recordLife atomicity
award ball idempotence
plugin state isolation
```

### 浏览器

```text
file:// SQLite WASM + IndexedDB
本地 SQLite
在线 RemoteStore
导入导出
断网/恢复
多标签 revision 冲突
```

### 运维

```text
Caddy TLS
systemd restart
SQLite backup/restore
WAL and disk alerts
migration failure rollback
```

## 6. 设计阶段尚未实现的内容

以下是实现任务，不再属于架构设计缺口：

1. `tools/contract-check.mjs`（已完成）；
2. `tools/check.mjs`；
3. BrowserSqliteStore 技术验证 fixture（已完成，见 `_tmp/sqlite-wasm-validation/`）；
4. schema v4 migration（已完成原型，见 `tools/migrate_v3_v4.py`）；
5. StorePort compat adapter（已完成原型，见 `web/compat/store-compat.js`）；
6. API v1 服务端（已完成原型，见 `server/api_v1.py`）；
7. 账号和游客绑定（已完成，Argon2id + HttpOnly cookie 会话 + 会话绑定 CSRF + 登录失败指数退避锁定；Bearer 仅显式 `sessionMode: 'bearer'`，ADR-0058、ADR-0059）；
8. 插件 iframe 宿主（已完成沙箱/capability/管理器/source 存储 + 正式入口 `plugin-entry.js`，ADR-0063）；
9. app/engine/meta/store 渐进拆分（engine/meta/run-state/boot + Runtime 入口桥接 + 双写观察 + v4/local/remote 主存储 + 经验雨持久化 + http 默认 local/M6 + app 拆分/checkpoint 接入/旧副本删除，ADR-0061/0062 完成）；
10. reverse-kit 工具整理（IL2CPP/反汇编/字符串包装命令已迁入，ADR-0065）；
11. Linux 服务部署脚本（模板 + 健康巡检/告警/演练 runbook，ADR-0065；真实目标机演练未做）；
12. AI Provider（P11 第一部分已完成：三份 `ai-*.schema.json`、`server/ai_service.py`、`web/ai/ai-service.js`、两个 fast-gate 测试；路由/真实适配器/UI 未做，ADR-0060）；
13. `collectAwardBall` / `/awards/collect` 的经验雨收集实现（已完成 P4 原型）；
14. BrowserSqliteStore / LocalSqliteStore（已完成 P4 原型，见 `web/adapters/store/`）。

## 7. 正式开发顺序

```text
P0-0 契约定版（envelope / ID / award rain / plugin manifest）
P0  contract-check + schema fixtures（已完成）
P1  SQLite WASM validation spike（已完成）
P2  v3 → v4 migration（已完成）
P3  StorePort compat facade（已完成）
P4  BrowserSqliteStore / LocalSqliteStore（已完成）
P5  app/engine/meta/store 模块迁移（engine/meta/run-state/boot + 入口桥接 + 双写观察 + v4/local/remote primary + 经验雨持久化 + `file://` 默认 v4 + `http(s)` 默认 local v4 + M6 镜像收窄 + app 拆分/checkpoint 接入 + 旧 engine/meta 副本删除完成，ADR-0061/0062；`remote` 默认晋升与彻底删镜像代码未做）
P6  API v1 + 游客绑定（已完成原型）
P7  RemoteSqliteStore + hosted E2E + export/import（已完成）
P8  插件 sandbox（已完成沙箱/capability/管理器/source 存储 + 正式入口，ADR-0063）
P9  reverse-kit 整理
P10 运维部署和备份演练
P11 AI Provider（边界契约 + 预留接口 + 门禁已完成，路由/真实适配器/UI 未做）
```

## 8. 设计完成判定

v2 设计阶段只有在以下条件均满足时才算完成：

- 核心契约有 schema；
- SQLite v4 有表结构和迁移策略；
- file:// 有 WASM/IndexedDB 验证矩阵；
- StorePort 有兼容和回滚方案；
- API 有认证、幂等、revision 和安全边界；
- 插件有权限、沙箱和 postMessage 协议；
- reverse-kit 有输入/输出/证据规则；
- 运维有备份、恢复和事故流程；
- 测试有分层门禁；
- 每个关键决定有 ADR。

以上条件目前已经满足。P0-0 契约定版、P0-1 `contract-check`、P0-2 SQLite WASM spike、P0-3 migration 原型、P0-4 compat 原型、P4 Store 适配器、P5 Runtime/engine/meta/run-state/boot + 入口桥接 + 双写观察 + `?store=v4` / `?store=local` / `?store=remote` 主存储 + 经验雨持久化 + 默认 v4 迁移确认/备份报告 + `file://` 默认切 v4 + http 默认 local/M6 + app 拆分/checkpoint 接入/删旧副本、P6 API v1 + 安全加固（含 Cookie/CSRF + 持久化限速/锁定/清理 + refresh CSRF + IP 白名单）、P7 RemoteStore/hosted E2E/export-import、P8 插件沙箱/管理器/source 存储 + 正式入口、P9 reverse-kit 复现门禁 + APK 预检 + stage executor + evidence + claim registry + method claims + IL2CPP/反汇编/字符串包装命令、P10 运维模板/备份恢复 + 健康巡检/告警模板/runbook、统一 check 门禁、CI fast/full gate、开源资源守卫/恢复已完成（见 ADR-0021～ADR-0065）。

注意「默认切换」的准确口径（ADR-0057 / ADR-0061）：默认按协议区分——`file://` 双击即 v4（SQLite WASM + IndexedDB），`http(s)` 默认 local v4（`LocalSqliteStore` → `tools/serve.py` 同源 `POST /api/v1/store/rpc`，落 `saves/isekai-v4.db`；store 不可达回退 v1 原生 SQLite）。`?store=v1` 在任何协议下仍强制旧路且不加载 sql.js/WASM。M6 已收窄为 v4/local/remote 主入口 `mirror:false`（一次性导入后断开 legacy 镜像，不再双写）；`?dualwrite=1` 观察模式仍需镜像（`DualWriteStorePort` 默认 `mirror:true`），彻底删镜像代码与 `remote` 默认晋升未做。回滚到 v1 只看到迁移前冻结副本/空档，v4 数据保留。

hosted 会话的准确口径（ADR-0058）：凭证是 `HttpOnly` 的 `isekai_at` / `isekai_rt` cookie，响应体与
localStorage 里都没有 token；写请求要过 Origin/Referer、CSRF、`application/json` 三道闸；
`Secure`/`SameSite` 按 `X-Forwarded-Proto` 与 Host 是否 loopback 推导，因此在可信上下文下是
`SameSite=None` 而非设计原文的 `Lax`——`file://` 到本机 API 属于跨站，Lax 会让双击入口的 hosted 模式彻底失效。
仍未做：多节点分布式限速/锁定、`--trusted-proxy`/XFF、TLS/HSTS、多实例；这些补齐之前 hosted 仍不该直接公网暴露。

可带凭证面的收紧（ADR-0059）：默认 `*` 下 `file://` / `null` 的回显只在 `Host` 为回环地址时成立，
公网实例忘配 `--allow-origin` 会得到 403 而不是账号身份 + CSRF token；登录失败按 `(账号, IP)`
指数退避锁定（默认 5 次起锁、30 秒翻倍、上限 1 小时），锁定期响应与「密码错」同形，
这是 `V2-API-SECURITY-PLUGIN.md` §3.2/§2.2 早已写明却从未落地的两条（设备指纹维度仍缺，协议没有设备标识）；
主页加了常驻「云端 · 名字 · 退出云端」状态条，因为 ADR-0058 之后会话跨 reload 存活，
登出入口却只长在会自动隐藏的登录浮层里——登录后就登不出去不是改进。

hosted 加固补齐（ADR-0064）：限速与登录失败锁定改为 SQLite 持久化（`auth_rate` / `auth_login_fails`，同主机同库
多进程共享，锁检查仍在 Argon2 前且响应同形）；启动/写请求节流清理过期 sessions/replays/import tokens/rate 行；
`/auth/refresh` 带 CSRF 才完整旋转、无 token 自举只换 access、带错 403 `CSRF_FAILED`；新增 `--bind` 与可选
`--ip-allowlist`（回环始终放行，默认不限制）。设备指纹/验证码协议无依据，未做。

AI Provider 的准确口径（ADR-0060，P11 第一部分）：**只冻结边界与预留接口，不实现玩家 AI，不发网络请求，
不接路由**。`contracts/ai-capability|request|response.schema.json` 冻结了能力描述/有界文本请求/有界响应；
凭证只从服务端环境变量读、不进 capability/响应/错误/日志；请求不收 system prompt/存档/revision/凭据；
`server/api_v1.py` 不路由 `/api/ai/v1/*`（「API v1 暂不提供 AI 接口」仍成立）；AI 不进存档有
`contract-check` 结构守卫；配额与 `requestId` replay 都是单实例内存态。真实 provider adapter、路由、
审计、UI 入口属 P11 后续。

主线状态：v2 已完成上文列出的交付范围；本轮已把 `http(s)` 默认切到 local（ADR-0061）、完成 app 收尾/
插件入口/hosted 加固/reverse-kit 与运维脚本（ADR-0062～0065）。

**搁置决定（2026-12-14，用户确认）**：剩余项对同人项目非必要，已**搁置**，不再作为主线待办——
P11 AI 第二部分（路由/真实适配器/审计/UI/成本告警）、`remote` 默认晋升、彻底删除镜像代码与
`?dualwrite=1` 观察模式去留、多节点分布式限速/锁定与 `--trusted-proxy`/设备指纹/验证码/TLS-HSTS
及真实 Linux/Caddy/systemd 演练、插件签名/来源校验/崩溃隔离/全量限流/`ui.register` slot/storage
跨刷新持久化、真实 APK 上的 Il2CppDumper/反汇编执行证据。未来需要时再单独开。
