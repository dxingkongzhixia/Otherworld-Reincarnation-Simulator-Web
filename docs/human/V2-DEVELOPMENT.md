# v2 开发方案（浏览器服务化 + SQLite 存档）

> **历史文档提示（ADR-0109）**：本文记录的是当时的多模式/浏览器离线设计（browser/IndexedDB、v1/v4 或三模式等），相关内容已被 ADR-0106 / ADR-0107 / ADR-0108 / ADR-0109 取代。当前只保留本地一键启动（`start-local.bat/.sh` → `serve.py`，无系统 Python 时自动使用内置 Windows/Linux x64 运行库）与服务器模式（`?store=remote` + hosted API）；当前口径以 `docs/HANDOVER.md` 顶部与 `docs/decisions/ADR-0109-two-modes-and-embedded-python.md` 为准。

> 状态：已确认，P0-0 契约定版和 P0-1 `contract-check` 已完成，游戏代码尚未实施。
>
> 本文是 v2 的真人开发入口。当前 APK 复刻成果继续保留，v2 只调整架构、存档、在线服务、插件和 AI 扩展边界。

## 1. 目标

v2 要同时支持三种浏览器运行模式：

```text
file:// 离线       → SQLite WASM + IndexedDB
本地服务离线       → tools/serve.py + 服务端 SQLite（现实现 v4，经同源 /api/v1/store/rpc，ADR-0061）
在线服务           → HTTPS API + 服务器 SQLite
```

三种模式共用游戏领域逻辑和存档协议，不做桌面客户端。

## 2. 已冻结的架构决策

### 2.1 存档

- SQLite 是唯一主存档格式。
- JSON 只用于调试、交换、迁移和人工查看。
- 不再使用 localStorage 保存游戏数据。
- 允许保留极小的浏览器缓存：运行模式、UI 偏好、资源缓存、SQLite WASM 缓存索引。
- file:// 使用 SQLite WASM，并通过 IndexedDB 保存数据库二进制。
- 本地服务和在线服务使用原生 SQLite。

### 2.2 在线服务

- 游戏计算由浏览器承担，服务器主要作为存档保险箱。
- 在线 SQLite 为单实例部署，开启 WAL 和定时备份。
- 所有服务器保存使用 `revision` 做乐观并发控制。
- 不做自动存档合并；冲突时由玩家选择下载、覆盖或放弃本地版本。
- 服务器负责账号绑定、名字唯一性、礼包码、导入导出和存档校验。

### 2.3 身份

- 首次访问生成游客 ID。
- 未绑定游客只在本机游玩，不上传服务器数据库。
- 玩家填写名字和密码后完成绑定。
- 绑定后可使用名字+密码，或游客 ID+密码登录。
- 密码只存哈希，导出文件不包含密码和登录令牌。

### 2.4 本地与在线

- 本地和在线存档相互独立。
- 通过 SQLite 导入/导出手动迁移。
- 支持本机覆盖服务器，也支持服务器导出到本机。
- 覆盖服务器前必须备份旧版本并通过 revision 检查。

### 2.5 插件

- 第一版允许玩家导入本地插件。
- 插件可以联网，但必须在 manifest 中声明权限和域名。
- 插件不得直接读取密码、登录令牌或其他账号数据。
- 插件通过插件 API 访问会话、历史、UI 和插件状态。
- 插件不直接执行 SQL。

### 2.6 AI

- 当前阶段不接入玩家 AI 功能。
- 预留 `AiProvider` / `AiService` 接口。
- 未来由服务端统一持有 AI Key。
- 后续支持 OpenAI 兼容接口、OpenCode 等 Provider Adapter。
- AI 对话暂不进入游戏存档。

## 3. 目标分层

```text
UI Shell
  └─ 页面、组件、动画、输入输出
Application Services
  └─ 开局流程、结算流程、存档流程、插件流程
Domain Core
  └─ World、Session、Meta、AwardRain、规则
Ports
  └─ Store、Clock、RNG、Audio、Plugin、AI
Adapters
  └─ Browser SQLite、Local SQLite、Remote SQLite、DOM、HTTP
```

Domain Core 不得依赖 DOM、fetch、localStorage、SQLite、window 或 Pixi。

## 4. 目标目录

```text
web/
├─ core/                 # 纯逻辑
│  ├─ engine/
│  ├─ meta/
│  ├─ awards/
│  └─ rules/
├─ app/                  # 应用服务和流程
├─ adapters/             # 浏览器、本地、远程适配器
├─ ui/                   # screens、components、renderers
├─ plugins/              # 内置和导入插件运行时
└─ vendor/

reverse-kit/             # 逆向工具集（后续建立）
docs/human/              # 真人开发文档
docs/ai/                 # AI 工作上下文和门禁
docs/decisions/          # ADR 决策记录
```

迁移采用渐进式方式，保持现有 `window.Isekai`、`window.Meta`、`window.Store` 兼容接口，避免一次性重写。

## 5. SQLite 运行模式

### BrowserSqliteStore

用于 file://：

```text
启动 → IndexedDB 读取数据库二进制
操作 → SQLite WASM 内存数据库
保存 → 防抖导出二进制回 IndexedDB
```

### LocalSqliteStore

用于 `tools/serve.py`：

```text
浏览器 HTTP 请求 → 本地 API → 原生 SQLite
```

### RemoteSqliteStore

用于在线服务：

```text
浏览器 HTTPS 请求 → 账号 API → 服务器 SQLite
```

业务层不得根据运行模式写分支逻辑，运行模式判断只能出现在 Runtime/Store Adapter 层。

## 6. 保存策略

普通事件推进在浏览器内完成，以下节点触发 checkpoint：

- 每 3–5 条事件；
- 做出选择后；
- 进入新年龄；
- 页面隐藏或关闭前；
- 一世结束；
- 经验雨完成；
- 礼物、礼包码、灵魂强化等关键操作。

在线保存携带：

```text
user_id（由服务器身份决定）
revision
client_version
save_format_version
profile
active_run
plugin_state
```

## 7. 导入导出

主文件格式：

```text
isekai-save.sqlite
```

导入必须经过：

```text
文件类型检查 → SQLite integrity_check → schema 校验 → 版本迁移 → 预览 → 用户确认
```

在线服务器不能直接挂载用户上传的数据库，必须解析后在事务中写入当前用户的数据。

## 8. 部署基线

```text
Linux VPS
  ├─ Caddy / Nginx：HTTPS + 静态文件 + 反向代理
  ├─ Python API：只监听 127.0.0.1
  ├─ SQLite WAL：单实例
  ├─ migrations/：数据库迁移
  └─ backups/：自动备份和恢复检查
```

不使用网络文件系统共享 SQLite，不部署多个 API 实例共同写同一个数据库文件。

## 9. 实施顺序

1. 建立 Runtime / StorePort 契约；
2. 拆分 `app.js` 的应用流程；
3. 拆分 `engine.js` / `meta.js` 的领域模块；
4. 接入 SQLite WASM + IndexedDB；
5. 统一本地 SQLite 和远程 SQLite API；
6. 增加游客绑定、导入导出和 revision；
7. 建立插件 manifest、权限和沙箱协议；
8. 整理 `reverse-kit/`；
9. 最后接入 AI Provider。

每一步都必须保持现有复刻测试和 file:// 能力。

## 10. 暂不做

- 桌面客户端；
- PostgreSQL；
- 多实例在线部署；
- 自动合并本地和服务器存档；
- 默认保存 AI 对话；
- 插件市场和远程插件下载；
- 都市世界玩法扩展。

## 11. Runtime / StorePort 正式契约

### 11.1 RuntimeContext

Runtime 表示运行环境，不负责游戏规则：

```text
mode: standalone | local | hosted
clientVersion
saveFormatVersion
capabilities
store
clock
rng
logger
pluginHost
```

三种实现：

```text
standalone → BrowserSqliteStore → SQLite WASM + IndexedDB
local      → LocalSqliteStore   → tools/serve.py 同源 store RPC → 服务端 SQLite（v4；不可达回退 v1）
hosted     → RemoteSqliteStore  → HTTPS API + 服务器 SQLite
```

业务层不能根据 `file://`、`http://` 或具体数据库类型写分支；运行模式判断只能出现在 Runtime/Adapter 层。

### 11.2 StorePort

v2 StorePort 统一使用异步接口：

```text
open(options)
close()
capabilities()
loadSnapshot()
commitCheckpoint(input)
recordLife(input)
collectAwardBall(input)
clearRun(options)
listLives(options)
loadLife(lifeId)
loadPluginState(pluginId)
savePluginState(pluginId, state, options)
exportBundle(options)
importBundle(bundle, options)
getStatus()
```

核心保存对象为 `SaveSnapshot`：

```text
format
formatVersion
profile
activeRun
awardRain
pluginState
revision
updatedAt
```

### 11.3 保存和事务

普通事件推进在浏览器内完成，并按 checkpoint 策略防抖保存。礼包码、送礼、灵魂强化、一世结束、导入覆盖等关键操作必须立即保存。

`recordLife()` 必须在一个事务中完成：

```text
写入人生记录
写入 life_events
更新 profile
如有经验雨，写入 award_rains / award_balls
删除 active_run
递增 revision
```

不能出现经验已增加但人生未记录，或人生已记录但 active_run 仍存在的部分成功状态。

`collectAwardBall()` 必须在一个事务中完成：

```text
校验 rain/ball 存在且未收集
标记 ball collected
增加 profile.un_experience
增加 award_rains.collected_exp
递增 revision
```

重复收集同一 ball 必须幂等，不能重复加经验。

### 11.4 错误契约

实现必须使用统一错误码：

```text
NOT_OPEN / NOT_FOUND / VALIDATION_FAILED / CORRUPT_DATABASE
SCHEMA_UNSUPPORTED / MIGRATION_REQUIRED / REVISION_CONFLICT
AUTH_REQUIRED / AUTH_INVALID / AUTH_EXPIRED / GUEST_ALREADY_BOUND
PERMISSION_DENIED / NETWORK_ERROR / SERVER_UNAVAILABLE
DATABASE_LOCKED / QUOTA_EXCEEDED / PLUGIN_STATE_INVALID
PLUGIN_NETWORK_DENIED / PLUGIN_NETWORK_TIMEOUT
PLUGIN_QUOTA_EXCEEDED / PLUGIN_TIMEOUT / PLUGIN_METHOD_UNSUPPORTED
AI_DISABLED / AI_PROVIDER_DENIED / AI_INPUT_DENIED / AI_QUOTA_EXCEEDED
AI_TIMEOUT / AI_PROVIDER_ERROR / AI_OUTPUT_DENIED
```

网络错误、服务器不可用和数据库锁可以有限重试；revision 冲突、格式错误、权限错误和 schema 不兼容不能自动重试，必须交给界面处理。

### 11.5 导入导出

主文件格式为 `isekai-save.sqlite`，JSON 只用于调试和交换。导入必须经过：

```text
文件检查 → integrity_check → schema 校验 → 版本迁移 → 预览 → 用户确认
```

服务器不能直接挂载用户上传的 SQLite 文件，必须解析后映射到当前用户并在事务中写入。Bundle 必须覆盖 profile、active_run、lives、life_events、award_rains、award_balls、plugin_state，不能丢失待收集经验雨。

### 11.6 旧存档迁移

v2 必须提供：

```text
LegacyLocalStorageImporter
LegacySqliteMigrator
```

旧 `isekai.meta.v1`、`isekai.run.v1` 和本地 SQLite schema v3 只能迁移一次，迁移成功后不再继续使用旧 localStorage 存档。
