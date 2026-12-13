# v2 契约设计

> 状态：设计完成，尚未实现。本文定义 Runtime、存档、导入导出、插件和在线 API 的稳定边界。

## 1. 版本规则

所有外部契约带有 `apiVersion`、`formatVersion`、`schemaVersion`、`clientVersion`。

- 主版本变化代表不兼容变更。
- 格式升级必须通过显式 migration。
- 未知可选字段忽略，缺少必填字段拒绝。
- 数值不接受 NaN、Infinity 或隐式字符串转换。
- 时间统一使用 UTC ISO 8601。
- ID 统一使用字符串传输，避免 JavaScript 大整数精度问题。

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
  "pluginState": {}
}
```

`profile` 包含元进度、四项基础属性、礼包码使用状态和角色数据；不允许包含密码、passwordHash、sessionToken、aiKey 或服务器内部 ID。

`activeRun` 没有进行中的一世时必须为 `null`，不使用含义不清的空对象。进行中的一世包含 world、rootId、seed、save，以及 talentIds、consumed、eventsPlayed、history 等 extras。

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
clearRun(input) -> CommitResult
listLives(options) -> LifeSummary[]
loadLife(lifeId) -> LifeDetail
loadPluginState(pluginId) -> PluginState
savePluginState(pluginId, state, options) -> CommitResult
exportBundle(options) -> Uint8Array
importBundle(bundle, options) -> ImportPreview | CommitResult
getStatus() -> StoreStatus
```

`commitCheckpoint` 接收 `expectedRevision`、脏区段、profile、activeRun、pluginState 和保存原因。普通事件使用 checkpoint 防抖保存。

`recordLife` 是原子操作，必须同时完成：

```text
更新 profile
写入人生摘要
写入 life_events
删除 active_run
递增 revision
```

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

服务器导入必须映射到当前登录用户，不能信任文件内 user_id，也不能直接挂载上传的 SQLite 文件。

## 7. 错误契约

```json
{
  "ok": false,
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "user-facing message",
    "retryable": false,
    "requestId": "...",
    "details": {}
  }
}
```

标准错误码：

```text
NOT_OPEN / NOT_FOUND / VALIDATION_FAILED / CORRUPT_DATABASE
SCHEMA_UNSUPPORTED / MIGRATION_REQUIRED / REVISION_CONFLICT
AUTH_REQUIRED / PERMISSION_DENIED / NETWORK_ERROR
SERVER_UNAVAILABLE / DATABASE_LOCKED / QUOTA_EXCEEDED
PLUGIN_STATE_INVALID
```

网络错误、服务器不可用和数据库锁可以有限重试；冲突、格式错误、权限错误和 schema 不兼容不能自动重试。

## 8. Plugin Manifest

```json
{
  "id": "example.plugin",
  "name": "Example Plugin",
  "version": "1.0.0",
  "apiVersion": 1,
  "entry": "plugin.js",
  "permissions": ["read:session", "read:history", "write:ui", "network"],
  "network": { "domains": ["https://example.com"] },
  "storage": { "quotaBytes": 262144 }
}
```

第一版允许插件联网，但必须声明 network 和域名，导入时展示权限并要求确认。插件不直接执行 SQL，不读取密码或登录令牌。

## 9. API v1 初稿

```text
POST   /api/v1/auth/bind
POST   /api/v1/auth/login
POST   /api/v1/auth/logout
GET    /api/v1/profile
PUT    /api/v1/profile
GET    /api/v1/run
PUT    /api/v1/run
DELETE /api/v1/run
GET    /api/v1/lives
GET    /api/v1/lives/:id
POST   /api/v1/lives/complete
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
```

下一步是增加合法/非法样例和实际校验器，再实现 StorePort 兼容层。
