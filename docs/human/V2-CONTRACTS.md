# v2 契约设计

> **历史文档提示（ADR-0109）**：本文记录的是当时的多模式/浏览器离线设计（browser/IndexedDB、v1/v4 或三模式等），相关内容已被 ADR-0106 / ADR-0107 / ADR-0108 / ADR-0109 取代。当前只保留本地一键启动（`start-local.bat/.sh` → `serve.py`，无系统 Python 时自动使用内置 Windows/Linux x64 运行库）与服务器模式（`?store=remote` + hosted API）；当前口径以 `docs/HANDOVER.md` 顶部与 `docs/decisions/ADR-0109-two-modes-and-embedded-python.md` 为准。

> 状态：设计完成，P0-0 契约定版已完成，尚未实现。本文定义 Runtime、存档、导入导出、插件和在线 API 的稳定边界。

## 1. 版本规则

所有外部契约带有 `apiVersion`、`formatVersion`、`schemaVersion`、`clientVersion`。

- 主版本变化代表不兼容变更。
- 格式升级必须通过显式 migration。
- 未知字段默认拒绝（`additionalProperties: false`），缺少必填字段拒绝；确需扩展时显式加字段并升版本。
- 数值不接受 NaN、Infinity 或隐式字符串转换。
- 时间统一使用 UTC ISO 8601。
- 不透明记录 ID（事件、根事件、人生、插件、rain 等）统一使用字符串传输；天赋 ID 等小型本地枚举仍可用整数。

## 2. RuntimeContext

```json
{
  "mode": "standalone",
  "apiVersion": 1,
  "clientVersion": "0.2.0",
  "saveFormatVersion": 4,
  "capabilities": {
    "persistentStore": true,
    "remoteStore": false,
    "account": false,
    "importExport": true,
    "plugins": true,
    "ai": false
  },
  "identity": { "kind": "local-guest", "guestId": "local-..." }
}
```

`mode` 只有 `standalone`、`local`、`hosted`。`identity.kind` 为 `local-guest`、`remote-guest` 或 `bound-account`。RuntimeContext 只描述环境，不包含完整游戏存档，插件不能自行修改它。

## 3. SaveSnapshot

```json
{
  "format": "isekai-save-snapshot",
  "formatVersion": 4,
  "revision": 18,
  "updatedAt": "2026-12-13T15:00:00Z",
  "profile": {},
  "activeRun": null,
  "awardRain": null,
  "pluginState": {}
}
```

`profile` 包含元进度、四项基础属性、礼包码使用状态和角色数据；不允许包含密码、passwordHash、sessionToken、aiKey 或服务器内部 ID。

`activeRun` 没有进行中的一世时必须为 `null`，不使用含义不清的空对象。进行中的一世包含 world、rootId、seed、save，以及 talentIds、consumed、eventsPlayed、history 等 extras。`consumed` 是事件 ID 字符串数组；`talentIds` 是整数数组。

`awardRain` 表示当前待收集/进行中的经验雨；没有时为 `null`。已完成的历史经验雨进入 `lives` / 导出 bundle，不塞回 snapshot。经验雨对象包含 id、seed、level、totalExp、collectedExp、status 和 balls；每颗球包含 id、value、kind、side、collectedAt。

`pluginState` 按 plugin id 隔离，插件只能读写自己的命名空间。

## 4. StorePort

所有实现使用异步接口：

```text
open(options) -> StoreStatus
close() -> void
capabilities() -> CapabilityMap
loadSnapshot() -> SnapshotResult
commitCheckpoint(input) -> CommitResult
recordLife(input) -> CommitResult
collectAwardBall(input) -> CommitResult
clearRun(input) -> CommitResult
listLives(options) -> LifeSummary[]
loadLife(lifeId) -> LifeDetail
loadPluginState(pluginId) -> PluginState
savePluginState(pluginId, state, options) -> CommitResult
exportBundle(options) -> Uint8Array
importBundle(bundle, options) -> ImportPreview | CommitResult
getStatus() -> StoreStatus
```

`commitCheckpoint` 接收 `expectedRevision`、脏区段、profile、activeRun、awardRain、pluginState 和保存原因。普通事件使用 checkpoint 防抖保存。

`recordLife` 是原子操作，必须同时完成：

```text
更新 profile
写入人生摘要
写入 life_events
如有经验雨，写入 award_rains / award_balls
删除 active_run
递增 revision
```

`collectAwardBall` 也是原子操作：标记 ball collected、增加 `profile.unExperience`、增加 `award_rains.collectedExp`、递增 revision。重复收集同一 ball 必须幂等返回已有结果，不能重复加经验。

## 5. revision

```text
客户端读取 revision=18
客户端提交 expectedRevision=18
服务器当前 revision=18
→ 成功，返回 revision=19
```

不一致时返回 `REVISION_CONFLICT`，带 serverRevision、clientRevision 和 userAction；不做自动合并。

## 6. Save Bundle

主文件格式为 `isekai-save.sqlite`，JSON 只用于调试和交换。导入流程：

```text
文件类型检查 → SQLite integrity_check → 格式检查 → schema migration
→ 内容校验 → 预览差异 → 用户确认 → 事务写入
```

服务器导入必须映射到当前登录用户，不能信任文件内 user_id，也不能直接挂载上传的 SQLite 文件。Bundle 的 `sections` 至少覆盖 profile、active_run、lives、life_events、award_rains、award_balls、plugin_state；导出和导入都不能丢失待收集经验雨。

## 7. 错误契约

```json
{
  "ok": false,
  "requestId": "...",
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "user-facing message",
    "retryable": false,
    "details": {}
  },
  "meta": { "serverTime": "2026-12-13T15:00:00Z" }
}
```

标准错误码：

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

HTTP 包络以 `contracts/api-v1.schema.json` 和 `contracts/store-error.schema.json` 为准：成功为 `{ok:true, requestId?, revision?, data?, meta?}`，失败为 `{ok:false, requestId?, error, meta?}`；`meta.serverTime` 为 UTC ISO 8601。错误对象内的 `requestId` 仍允许，但顶层 `requestId` 是推荐位置。

网络错误、服务器不可用和数据库锁可以有限重试；冲突、格式错误、权限错误和 schema 不兼容不能自动重试。

AI 错误码（ADR-0060）里 `AI_QUOTA_EXCEEDED / AI_TIMEOUT / AI_PROVIDER_ERROR` 可重试，
其余不可；`AI_DISABLED` 表示能力面关闭，`AI_PROVIDER_DENIED` 对未知/禁用/不支持该 task 的 provider 同形。

## 8. Plugin Manifest

```json
{
  "id": "example.plugin",
  "name": "Example Plugin",
  "version": "1.0.0",
  "apiVersion": 1,
  "entry": "plugin.js",
  "permissions": ["read:session", "read:history", "write:ui", "storage", "network"],
  "network": { "domains": ["https://example.com"], "methods": ["GET"] },
  "storage": { "quotaBytes": 262144 }
}
```

第一版允许插件联网，但必须声明 `network` 权限和 HTTPS 域名；`network` / `storage` 对象与对应权限必须双向存在。`methods` 只允许 `GET` / `POST`，省略时按 `GET` 处理。`entry` 必须是插件包根目录下的单文件 `.js`，不允许目录穿越。域名必须是精确 HTTPS origin，不允许通配符、IP 字面量、路径、查询串或 userinfo。插件不直接执行 SQL，不读取密码或登录令牌；第一版不提供 `write:commands` 能力。

## 9. API v1 初稿

```text
POST   /api/v1/auth/bind
POST   /api/v1/auth/login
POST   /api/v1/auth/refresh
POST   /api/v1/auth/logout
GET    /api/v1/auth/session
POST   /api/v1/auth/sessions/revoke-all
GET    /api/v1/profile
PUT    /api/v1/profile
GET    /api/v1/run
PUT    /api/v1/run
DELETE /api/v1/run
GET    /api/v1/lives
GET    /api/v1/lives/:id
POST   /api/v1/lives/complete
POST   /api/v1/awards/collect
POST   /api/v1/rewards/redeem
POST   /api/v1/save/import
GET    /api/v1/save/export
GET    /api/v1/plugins/state/:pluginId
PUT    /api/v1/plugins/state/:pluginId
```

客户端不能指定 user_id、account_id、password_hash 或 server_internal_id；这些由认证上下文或服务器生成。

## 10. 契约测试

每个 Store 实现都必须测试：

```text
open / close、空档案初始化、snapshot 读写、revision 成功和冲突
active_run 保存和清除、人生原子结算、完整人生事件读回
经验雨创建、逐球原子入账、重复收集幂等
插件状态隔离、导出 / 导入、损坏数据库拒绝、旧版本迁移
```

## 11. 旧存档迁移

v2 必须提供 `LegacyLocalStorageImporter` 和 `LegacySqliteMigrator`，迁移旧 `isekai.meta.v1`、`isekai.run.v1` 以及本地 SQLite schema v3。迁移成功后不再继续使用旧 localStorage 存档。

对应的 Draft-07 schema 文件已经建立在 `contracts/`：

```text
common.schema.json
runtime-context.schema.json
save-snapshot.schema.json
save-bundle.schema.json
store-error.schema.json
plugin-manifest.schema.json
api-v1.schema.json
api-life-complete.schema.json
ai-capability.schema.json
ai-request.schema.json
ai-response.schema.json
```

下一步是增加合法/非法样例和实际校验器，再实现 StorePort 兼容层。
