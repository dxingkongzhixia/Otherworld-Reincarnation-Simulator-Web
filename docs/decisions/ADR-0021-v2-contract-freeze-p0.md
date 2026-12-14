# ADR-0021：v2 P0-0 契约冻结补丁

- 状态：已接受（设计阶段）
- 日期：2026-12-14
- 关联：`human/V2-CONTRACTS.md`、`human/V2-SCHEMA-V4.md`、`human/V2-MIGRATION-V3-V4.md`、`human/V2-API-V1.md`、`human/V2-API-SECURITY-PLUGIN.md`、`human/V2-CONTRACT-CHECK.md`

## 背景

P0-0 通读发现契约层的文档覆盖面完整，但若干 schema、样例和文字规则彼此不一致：

- 经验雨只存在于 v4 表结构和 `recordLife` 叙述里，没有进入 `SaveSnapshot`、StorePort、API 和 Bundle；
- `life_events.profile_id` 在 schema v4 的表定义和迁移文档之间矛盾；
- v3 没有 `guest_id`，v4 `profiles.guest_id` 却要求 `NOT NULL UNIQUE`；
- `save-snapshot.valid.json` 的 `consumed` 是字符串数组，schema 却引用 `integerArray`；
- API 成功/失败封套、错误码、插件 manifest 与安全文档不一致；
- “未知字段忽略”与 `additionalProperties: false` 冲突。

这些问题会让 P0-1 的 `contract-check` 一落地就产生大量无法判断归属的失败，因此在实现门禁前先做一次只改 `docs/` 和 `contracts/` 的契约冻结。

## 决策

1. **经验雨进入正式契约**：`SaveSnapshot.awardRain` 表示当前待收集/进行中的雨；StorePort 增加 `collectAwardBall(input)`；在线 API 增加 `POST /api/v1/awards/collect`；Bundle sections 增加 `award_rains` / `award_balls`。逐球入账必须原子且幂等。
2. **ID 类型统一**：不透明记录 ID（事件、根事件、人生、插件、rain）使用字符串；天赋 ID 等小型本地枚举仍用整数。`activeRun.rootId` 改为 string，`consumed` 改为 stringArray。
3. **API 封套统一**：成功为 `{ok:true, requestId?, revision?, data?, meta?}`，失败为 `{ok:false, requestId?, error, meta?}`；`meta.serverTime` 使用 UTC ISO 8601。错误对象内仍允许 `requestId`，但顶层是推荐位置。
4. **错误码补全**：加入 `AUTH_INVALID`、`AUTH_EXPIRED`、`GUEST_ALREADY_BOUND` 及 `PLUGIN_*` 系列实际使用的码。
5. **未知字段拒绝**：所有契约默认 `additionalProperties: false`；确需扩展时显式加字段并升版本，不做静默忽略。
6. **插件 manifest 收紧**：移除未定义的 `write:commands`；`network.methods` 只允许 `GET` / `POST`；`entry` 只允许包根目录单文件 `.js`；domains 必须是精确 HTTPS origin；`network`/`storage` 权限与对象双向存在。
7. **v4 schema 修正**：`life_events` 增加 `profile_id`；移除与 `gift_day` 重复的 `reset_date`；明确 `guest_id` 确定性生成、`life_events.profile_id` 与 life 一致、空/未知 world 的 active run 处理、`play_event_number/local_award_number/award_frequency` 迁移置 0。
8. **认证表独立**：`auth_sessions`、`request_replays` 放在 server-only auth 库或独立表，不进入游戏存档和导出；API v1 增加 refresh/session/revoke-all。
9. **新增 `api-life-complete.schema.json`**：给 `/lives/complete` 请求一个明确 schema，样例映射为 `<base>.valid.json` → `<base>.schema.json`。
10. **恢复语义澄清**：`save_revisions.snapshot_hash` 只用于诊断，不是可恢复快照；恢复依赖备份/导出流程。

## 后果

- `contract-check` 有明确、可执行的单一解释，不再需要边写工具边猜契约。
- `SaveSnapshot`、StorePort、API 和 Bundle 都会多一个 award 维度，P4/P6 实现时必须覆盖。
- v4 迁移需要生成确定性 `guest_id`，并给 `life_events` 写 `profile_id`；P0-3 的 fixture 必须覆盖这两个点。
- 插件权限比原草案更窄；未来要放宽必须另开 ADR。
- 未改变游戏领域规则、`source/`、`web/`、`db/schema.sql`、生成数据或正式存档。

## 验证

- `contracts/*.schema.json` 和 `contracts/examples/*.json` 全部可解析；
- 跨文件 `$ref` 全部可解析；
- `valid` 样例通过对应 schema，`invalid` 样例在预期层失败；
- P0-1 的 `contract-check` 以本 ADR 为准实现，不修改契约来“让测试变绿”。
