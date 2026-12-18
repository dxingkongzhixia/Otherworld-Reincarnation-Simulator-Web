# v3 → v4 存档迁移设计

> **历史文档提示（ADR-0109）**：本文记录的是当时的多模式/浏览器离线设计（browser/IndexedDB、v1/v4 或三模式等），相关内容已被 ADR-0106 / ADR-0107 / ADR-0108 / ADR-0109 取代。当前只保留本地一键启动（`start-local.bat/.sh` → `serve.py`，无系统 Python 时自动使用内置 Windows/Linux x64 运行库）与服务器模式（`?store=remote` + hosted API）；当前口径以 `docs/HANDOVER.md` 顶部与 `docs/decisions/ADR-0109-two-modes-and-embedded-python.md` 为准。

> 状态：设计完成，P0-3 迁移原型已实现并验证；正式应用尚未接入。
>
> 本文把 `docs/human/V2-SCHEMA-V4.md §15` 细化为可执行的、可重试且可回滚的迁移协议。迁移只处理本地 v3 SQLite；旧 localStorage 由 `LegacyLocalStorageImporter` 单独负责。

## 1. 输入与输出

- 输入：schema_version=3 的 v3 数据库，可能包含 `slots`、`player_state`、`bond_roles`、`used_codes`、`run_save`、`lives`、`life_events`。
- 输出：schema_version=4、profile-centric 的数据库；旧表保留为只读备份，直到用户确认迁移成功。
- 原则：不猜测原版未知字段；没有明确语义的值进入 migration extras，不伪造 `currency`。`un_experience` 守恒。

## 2. 迁移前检查

1. 以只读连接执行 `PRAGMA user_version`、`PRAGMA integrity_check`、`PRAGMA foreign_key_check`。
2. 检查 v3 schema 指纹和必需表/列；版本未知返回 `SCHEMA_UNSUPPORTED`。
3. 在同目录创建输入副本和迁移日志，记录源 hash、客户端版本、开始时间。
4. 估算行数与 SQLite page 数，确认可用磁盘空间至少为源库 2 倍；WASM 模式确认 IndexedDB quota。
5. 生成预览：slot 数、active run 数、人生数、事件数、un_experience 总和、丢弃/默认字段列表，等待用户确认。

## 3. 映射规则

| v3 | v4 | 规则 |
|---|---|---|
| `slots` | `profiles` | `profile_id = local:<slot.name>`；名称不符合 `common.id` 或超长时用 `local:slot-<slot.id>`；无 slot 表时建立 `local:main` |
| `player_state` | `profile_state` | 逐列复制；`currency` 若存在只记 warning，不导入；v4 新增的 `play_event_number/local_award_number/award_frequency` 置 0 |
| `bond_roles` | `bond_roles` | 增加 profile_id，按 slot 关联；无 slot 关系映射到 main |
| `used_codes` | `used_codes` | 增加 profile_id，保持 code 去重 |
| `run_save` | `active_runs` | 一 slot 最多一行；extras 数组写入 JSON 列；`world` 为空或不在 `magic/xiuxian/city` 时不生成 active_run，记录 warning 并要求用户确认放弃 |
| `lives` | `lives` | 增加 profile_id，保留 id/world/seed/摘要 |
| `life_events` | `life_events` | 增加 profile_id（必须等于所属 life 的 profile_id）；缺失 delta 默认空串 |

`profiles.revision` 从 v3 当前 revision（若无则 0）开始；迁移本身完成后写入一次 revision 记录，source=`import`。时间字段统一转换为 UTC ISO 8601，无法解析则用迁移时间并记录 warning。

`profiles.guest_id` 必须确定性生成：`local-guest:<slot.id>`；无 slot 表时为 `local-guest:main`。迁移重跑必须得到同一 guest_id，不能使用随机值。`life_events.profile_id` 必须通过 `lives` 反查写入，并在校验阶段断言与 `lives.profile_id` 一致。

## 4. 两阶段事务与重试

### Phase A：构建与校验

在临时数据库 `isekai.v4.pending` 创建 v4 表，按依赖顺序复制数据。每批复制使用事务，但不修改源库。完成后执行：

```text
integrity_check
foreign_key_check
行数对照
un_experience 总和对照
profile/life/active_run 关系对照
guest_id 唯一且重跑一致
life_events.profile_id 与 lives.profile_id 一致
```

### Phase B：提交

1. 关闭读写连接并再次计算 pending hash。
2. 将 pending 原子替换为正式数据库（原子 rename；IndexedDB 则按 WASM validation 的 pending key 协议）。
3. 在 v4 `schema_migrations` 写入版本、名称、脚本 checksum、时间。
4. 设置 `schema_meta.schema_version='4'`。
5. 保留源表/源副本为 `v3_backup_*`，默认只读；用户确认后才允许清理。

进程中断可从 Phase A 重试；Phase B 若发现正式库 hash 不一致，优先保留旧正式库并返回 `MIGRATION_REQUIRED`，禁止覆盖未知库。

## 5. 失败与回滚

- 任意校验失败：删除 pending，源库不变，返回带 path/table 的 `VALIDATION_FAILED`。
- 空间/配额不足：删除 pending，返回 `QUOTA_EXCEEDED`，提示导出备份或清理空间。
- 数据损坏：源库只读保留，返回 `CORRUPT_DATABASE`，不尝试“修复后继续”。
- 提交后启动失败：使用 v3 backup 恢复，写入 migration log，避免自动循环重试。

## 6. 验收不变量

迁移前后必须满足：

```text
profiles 数 = max(slots 数, 1)
profile_state 行数 = profiles 数
profiles.guest_id 非空且唯一，重跑生成结果一致
un_experience 总和相等
bond_roles / used_codes / lives / life_events 行数相等（去除明确重复项）
每个 v3 run_save 至多一个 active_runs，且 world 属于 magic/xiuxian/city
每个 life_event 的 (life_id, seq) 唯一且连续
每个 life_event.profile_id 等于所属 lives.profile_id
v3 没有 award 表，v4 award_rains / award_balls 初始为空
```

额外校验：导出 v4 bundle 后重新导入得到相同 snapshot hash；迁移重复执行必须幂等（检测到 schema_version=4 时直接返回 already migrated）。

## 7. P0-3 原型实现结果（2026-12-14）

实现：

- `db/schema-v4.sql`：v4 DDL。
- `tools/migrate_v3_v4.py`：默认 dry-run；`--apply` 才备份并原子替换；检测 v4 返回 `alreadyMigrated`。
- `tools/test_migrate_v3_v4.py`：独立回归测试，35 项 PASS。

验证：

- `saves/isekai.db` 的副本：1 slot / 1 life / 2 events / 灵元 100；dry-run 后源主库 hash 不变，pending `integrity_check=ok`、FK 为空。
- 合成双 slot：非法名称 fallback `local:slot-2`、缺失 player_state 默认 8/0/8/4、valid active run 保留、empty-world active run 跳过。
- apply：backup 创建、源库替换为 v4、`schema_version=4`、integrity ok。
- 失败：life_events seq `[0,2]` 返回 `EVENT_SEQ`，pending 删除，源库不变。
- 幂等：已是 v4 时 exit 0、文件 hash 不变。

范围限制：尚未接入 `serve.py`、`BrowserSqliteStore`、旧 localStorage importer 或在线导入；正式 `saves/isekai.db` 未迁移。

