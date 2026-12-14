# ADR-0023：v3 → v4 迁移原型与验证

- 状态：已接受（P0-3 原型验证结论）
- 日期：2026-12-14
- 关联：`human/V2-SCHEMA-V4.md`、`human/V2-MIGRATION-V3-V4.md`、`tools/migrate_v3_v4.py`、`db/schema-v4.sql`

## 决策

1. **v4 DDL 落地为 `db/schema-v4.sql`**：包含 profiles/profile_state/life_events.profile_id、award 表、plugin_state、save_revisions；不含 `currency` 和重复的 `reset_date`。
2. **迁移默认 dry-run**：先在 pending 库构建 v4 并校验，源库只读；只有显式 `--apply` 才备份并原子替换。
3. **映射规则**：slot → `local:<slot.name>`（名称非法/超长时 `local:slot-<id>`）；`guest_id=local-guest:<slot.id>`；`life_events.profile_id` 由 lives 反查；`life_events` seq 必须连续；`run_save.world` 为空/未知时跳过并产生 blocking warning，apply 需要 `--allow-skip-invalid-run`。
4. **幂等**：检测到源库已是 v4 时返回 `alreadyMigrated:true`，exit 0，不修改文件。
5. **安全**：apply 前复制 v3 backup；apply 后重新执行 integrity_check/schema_version 检查；失败则恢复 backup。
6. **不改正式存档**：本轮只对 `saves/isekai.db` 的副本和合成 fixture 执行；正式 `saves/isekai.db` 未迁移。

## 证据

`python tools/test_migrate_v3_v4.py`：35 项 PASS，`MIGRATION TEST PASS`。

覆盖：

- 真实 v3 存档副本：1 slot / 1 life / 2 events / 灵元 100；dry-run 后源主库 hash 不变；pending `integrity_check=ok`、FK 为空。
- 合成双 slot：非法名称 fallback、缺失 player_state 默认值、valid active run 保留、empty-world active run 跳过。
- apply：backup 创建、源库替换为 v4、`schema_version=4`、integrity ok。
- 失败：`life_events` seq `[0,2]` 返回 `EVENT_SEQ`，pending 删除，源库不变。
- 幂等：已是 v4 时 `alreadyMigrated:true`，exit 0，文件 hash 不变。

产物：`D:\dshWork\_tmp\migration-v3-v4\README.md`、`isekai-v3.db`、`isekai-v3-apply.db`、`isekai-v3-edge.db`。

## 后果

- P0-3 的迁移逻辑可用于后续 `LocalSqliteStore`/导入流程，但尚未接入 `serve.py` 或游戏启动。
- 迁移工具只处理 v3 SQLite；旧 localStorage、在线导入 bundle、多 GB 库和磁盘满场景仍待实现。
- 正式存档替换必须由用户确认；当前工具不会自动对 `saves/isekai.db` 执行 apply。
- SQLite 只读打开 WAL 模式库可能产生 `-shm`/`-wal` 侧文件；主库 hash 不变，不属于游戏数据写入。
