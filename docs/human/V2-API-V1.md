# v2 API v1 设计

> **历史文档提示（ADR-0109）**：本文记录的是当时的多模式/浏览器离线设计（browser/IndexedDB、v1/v4 或三模式等），相关内容已被 ADR-0106 / ADR-0107 / ADR-0108 / ADR-0109 取代。当前只保留本地一键启动（`start-local.bat/.sh` → `serve.py`，无系统 Python 时自动使用内置 Windows/Linux x64 运行库）与服务器模式（`?store=remote` + hosted API）；当前口径以 `docs/HANDOVER.md` 顶部与 `docs/decisions/ADR-0109-two-modes-and-embedded-python.md` 为准。

> 状态：设计完成，P0-0 契约定版已完成，尚未实现。
>
> API v1 面向在线 hosted 模式。local 模式继续使用本地服务接口，standalone 模式不调用网络 API。

## 1. 基本约定

```text
Base URL: /api/v1
Transport: HTTPS only
Content-Type: application/json
Time: UTC ISO 8601
ID: string
```

所有修改请求必须带：

```json
{
  "requestId": "client-generated-unique-id",
  "clientVersion": "0.2.0",
  "expectedRevision": 18
}
```

`requestId` 用于幂等和审计。服务器不得信任客户端提交的 `userId`、`accountId`、`profileId` 或权限字段。

统一成功响应：

```json
{
  "ok": true,
  "requestId": "...",
  "revision": 19,
  "data": {},
  "meta": { "serverTime": "2026-12-13T15:00:00Z" }
}
```

统一失败响应见 `contracts/store-error.schema.json`，形如：

```json
{
  "ok": false,
  "requestId": "...",
  "error": { "code": "VALIDATION_FAILED", "message": "...", "retryable": false, "details": {} },
  "meta": { "serverTime": "2026-12-13T15:00:00Z" }
}
```

顶层 `requestId` 和 `meta` 为推荐位置；为兼容旧草案，`error` 内也允许 `requestId`。程序只判断稳定的 `error.code`。

## 2. 身份接口

### POST `/auth/bind`

将本机游客绑定为服务器档案。

请求：

```json
{
  "requestId": "...",
  "clientVersion": "0.2.0",
  "guestId": "guest-generated-id",
  "displayName": "玩家名字",
  "password": "only-over-https"
}
```

规则：

- guestId 必须来自当前浏览器绑定流程；
- displayName 全局唯一；
- 密码只在 HTTPS 请求中传输，服务器只存密码哈希；
- 绑定成功后返回账号摘要和 session，不返回密码；
- 未绑定游客的游戏数据默认不上传，绑定时必须明确确认是否上传本机存档。

### POST `/auth/login`

支持：

```json
{
  "login": "displayName-or-guestId",
  "password": "...",
  "requestId": "...",
  "clientVersion": "0.2.0"
}
```

登录成功返回：

```json
{
  "ok": true,
  "data": {
    "guestId": "...",
    "displayName": "...",
    "accountStatus": "active",
    "sessionExpiresAt": "..."
  }
}
```

错误信息不区分“名字不存在”和“密码错误”。

### POST `/auth/logout`

撤销当前 session。游戏存档不受影响。

### POST `/auth/refresh`

使用 HttpOnly refresh cookie（或启用 refresh token 时的受保护凭据）换取新的短期 access session。请求只需 `requestId`、`clientVersion`；响应返回新的 `sessionExpiresAt`，不返回密码或 refresh token 明文。刷新失败返回 `AUTH_EXPIRED`，客户端必须回到登录页，不能自动重放写请求。

### GET `/auth/session`

只返回当前认证状态、账号摘要、`expiresAt` 和 `sessionId`，不返回令牌本身。

### POST `/auth/sessions/revoke-all`

撤销当前账号全部 session；修改密码或用户主动“退出所有设备”时调用。

## 3. Profile 接口

### GET `/profile`

读取当前登录 profile 和 revision。

返回：

```json
{
  "ok": true,
  "revision": 19,
  "data": {
    "profile": {},
    "activeRun": null,
    "awardRain": null,
    "pluginStateSummary": []
  }
}
```

### PUT `/profile`

用于 checkpoint 保存 profile。请求体只能包含允许的 SaveSnapshot 区段，不能包含账号安全字段。

```json
{
  "requestId": "...",
  "clientVersion": "0.2.0",
  "expectedRevision": 19,
  "profile": {},
  "reason": "soul-strengthen"
}
```

服务器事务：

```text
校验权限
→ 校验 expectedRevision
→ 校验 profile 范围
→ 更新 profile_state / bond_roles / used_codes
→ revision + 1
→ 写入 save_revisions
```

## 4. Active Run 接口

### GET `/run`

读取当前进行中的一世，没有则返回 `null`。

### PUT `/run`

保存 checkpoint：

```json
{
  "requestId": "...",
  "clientVersion": "0.2.0",
  "expectedRevision": 20,
  "activeRun": {},
  "reason": "event-proceeded"
}
```

必须保证一个 profile 最多一份 active run。

### DELETE `/run`

主动放弃当前进行中的一世。需要 `expectedRevision` 和明确 reason。

## 5. 人生接口

### GET `/lives`

返回当前用户最近的人生摘要，默认最近 30 条：

```json
{
  "ok": true,
  "data": {
    "lives": [
      {
        "id": "life-...",
        "world": "xiuxian",
        "years": 72,
        "eventsPlayed": 106,
        "reason": "寿终",
        "expGain": 159,
        "createdAt": "..."
      }
    ]
  }
}
```

支持查询参数：

```text
limit: 1..100
before: cursor
world: magic|xiuxian|city
```

### GET `/lives/:id`

读取一世摘要和完整事件。默认返回完整 `life_events`，允许使用：

```text
?includeEvents=false
```

### POST `/lives/complete`

完成一世的原子接口。请求：

```json
{
  "requestId": "...",
  "clientVersion": "0.2.0",
  "expectedRevision": 21,
  "profile": {},
  "life": {},
  "events": [],
  "awardRain": null
}
```

服务器必须在一个事务中：

```text
校验 revision
写入 lives
写入 life_events
更新 profile_state
写入 award_rain（如有）
删除 active_run
递增 revision
```

重复提交同一 requestId 必须返回同一个结果，不得重复创建人生或重复发经验。

### POST `/awards/collect`

逐颗收集经验雨。请求：

```json
{
  "requestId": "...",
  "clientVersion": "0.2.0",
  "expectedRevision": 21,
  "rainId": "rain-...",
  "ballId": 3
}
```

服务器事务：

```text
校验 revision
→ 校验 rain 属于当前 profile
→ 校验 ball 存在且未收集
→ 标记 collected
→ 增加 profile.un_experience
→ 增加 award_rains.collected_exp
→ 递增 revision
```

响应 `data` 返回 `rainId`、`ballId`、`collectedExp`、`unExperience` 和 `rainStatus`。重复提交同一 `requestId` 或同一颗已收集球必须返回已有结果，不得重复加经验；rain 已结束/取消时返回 `VALIDATION_FAILED`。

## 6. 礼包码接口

### POST `/rewards/redeem`

礼包码由服务器校验和消费：

```json
{
  "requestId": "...",
  "clientVersion": "0.2.0",
  "expectedRevision": 22,
  "code": "test"
}
```

服务器负责：

- 代码是否存在；
- 是否已被当前用户使用；
- 是否达到全局使用限制；
- 写入 used_codes；
- 增加 un_experience 或 giftTalents；
- revision 递增。

客户端不能直接伪造兑换结果。

## 7. 存档导入导出

### GET `/save/export`

返回当前用户完整 SQLite bundle 下载流或二进制响应，响应头包含：

```text
Content-Type: application/vnd.isekai.save+sqlite
Content-Disposition: attachment; filename="isekai-save.sqlite"
X-Save-Revision: 22
```

导出必须覆盖 profile、active_run、lives、life_events、award_rains、award_balls 和 plugin_state；待收集经验雨不能丢失。导出不包含：

```text
密码
session token
AI key
服务器内部认证字段
```

### POST `/save/import`

使用 multipart 上传 SQLite 文件，服务器处理顺序：

```text
文件大小限制
→ SQLite integrity_check
→ schema / format 校验
→ migration
→ 解析允许表
→ 显示预览
→ 用户确认
→ expectedRevision 检查
→ 事务写入当前用户
```

建议拆为两步：

```text
POST /save/import/preview
POST /save/import/commit
```

预览接口不修改数据库；commit 必须携带预览返回的 importToken 和 revision。

## 8. 插件状态接口

### GET `/plugins/state/:pluginId`

读取当前用户的指定插件状态。必须验证插件 manifest 已被用户启用。

### PUT `/plugins/state/:pluginId`

```json
{
  "requestId": "...",
  "clientVersion": "0.2.0",
  "expectedRevision": 23,
  "pluginId": "example.plugin",
  "version": 1,
  "state": {}
}
```

服务器只允许写入当前 pluginId 的 namespace，并执行 quota 检查。

## 9. 服务器不接受的字段

任何客户端请求中出现以下字段都必须拒绝：

```text
userId
accountId
profileId
passwordHash
sessionToken
accessToken
refreshToken
serverInternalId
admin
permissions
network
ownerId
aiKey
```

身份、权限和用户范围从服务器 session 中确定。

> ADR-0058 起 `server/api_v1.py` 对请求 body **顶层**这些字段直接 `400 VALIDATION_FAILED`
> （不再是静默忽略）。`refreshToken` 是唯一例外：bearer 模式的 `POST /auth/refresh` 本就用它作凭证。
> 嵌套结构不扫——插件 state 里 `permissions` / `network` 是 manifest 的正当词汇，由 P8 那层校验。

## 10. 幂等与重试

以下接口必须支持 requestId 幂等：

```text
POST /auth/bind
POST /rewards/redeem
POST /lives/complete
POST /awards/collect
POST /save/import/commit
PUT /profile
PUT /run
PUT /plugins/state/:pluginId
```

网络错误可以重试；revision 冲突必须停止重试并交给用户选择。

## 11. API v1 暂不提供

- 排行榜；
- 多人实时状态；
- AI 接口；
- 远程插件下载；
- 管理员 API；
- 自动合并存档；
- 多实例分布式写入。

> ADR-0060 起，AI 的边界与预留路由（`/api/ai/v1/capability`、`/api/ai/v1/generate`）单独记录在
> `docs/human/V2-AI-PROVIDER.md` 与三份 `contracts/ai-*.schema.json`。`server/api_v1.py` 不路由
> `/api/ai/*`，上面「AI 接口」不属于 API v1 的口径不变；AI 对话也不进入存档（contract-check 有结构守卫）。
