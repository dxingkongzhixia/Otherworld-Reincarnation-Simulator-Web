# v2 总体设计完成度报告

> 状态：设计阶段完成，尚未进入 v2 代码迁移。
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

1. `tools/contract-check.mjs`；
2. `tools/check.mjs`；
3. BrowserSqliteStore 技术验证 fixture；
4. schema v4 migration；
5. StorePort compat adapter；
6. API v1 服务端；
7. 账号和游客绑定；
8. 插件 iframe 宿主；
9. app/engine/meta/store 渐进拆分；
10. reverse-kit 工具整理；
11. Linux 服务部署脚本；
12. AI Provider（后续阶段）。

## 7. 正式开发顺序

```text
P0  contract-check + schema fixtures
P1  SQLite WASM validation spike
P2  v3 → v4 migration
P3  StorePort compat facade
P4  BrowserSqliteStore / LocalSqliteStore
P5  app/engine/meta/store 模块迁移
P6  API v1 + 游客绑定
P7  RemoteSqliteStore + hosted E2E
P8  插件 sandbox
P9  reverse-kit 整理
P10 运维部署和备份演练
P11 AI Provider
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

以上条件目前已经满足，下一步可以进入 P0 实现阶段。
