# ADR-0071：unUsedTime 落库，upDateTime / getTalentsCount 审计结论

- 状态：已接受
- 日期：2026-12-15
- 关联：`web/core/meta/meta-core.js`、`db/schema.sql`、`db/schema-v4.sql`、`web/adapters/store/`、
  `tools/serve.py`、`tools/store_server.py`、`server/api_v1.py`、`tools/migrate_v3_v4.py`

## 反汇编审计

- `SoulStrengthenController.reset_points`（VA 0xA97DBC）：
  - `resetUnmber(0x30) > 0` 时：`resetUnmber -= 1`、四属性清零、`attribute += 四属性之和`；
  - 写 `unUsedTime(0x38) = DateTime.Now.ToString()`（无参重载，本地文化字符串）；
  - `PlayerDataStore.save(data)`。
- 对 `PlayerDataStore` / `PlayerSaveData` / `SoulStrengthenController` / `SoulBondController` /
  `GiftCodeController` / `PlayingController` / `PropertyController` / `menu` / `game_session` /
  `friendship_store` / `friendship_gift` 全部方法做偏移扫描：
  - 只有 `migrate_legacy_rewards`（VA 0xA7C800）与 `GiftCodeController.send`（VA 0xA832D8）写
    `upDateTalentsCount(0x4C)`；
  - `upDateTime(0x40)` 与 `getTalentsCount(0x48)` 在以上方法里**没有任何读写点**，属于原版遗留/未使用字段；
    不新增数据库列，也不伪造消费路径。
- `reset_points` 的 `unUsedTime` 之前只在 `REVERSE.md §5.1` 记录、网页未实现；本轮补齐。

## 决策

1. `Meta.data` 增加 `unUsedTime: ''`；`Meta.resetPoints()` 成功时写 `new Date().toISOString()` 并保存。
   原版是 `DateTime.Now.ToString()`（依赖本机 culture）；网页字段没有消费方，用 ISO UTC 保证 Windows/Linux/CI 可复现，语义仍是“上次重置时间”。
2. SQLite v3 `player_state` / v4 `profile_state` 增加列 `un_used_time TEXT NOT NULL DEFAULT ''`；
   - `tools/serve.py`、`tools/store_server.py`、`server/api_v1.py` 启动时对旧库自动 `ALTER TABLE` 补列；
   - `BrowserSqliteStore._migrateColumns()` 对旧 IndexedDB 库自动补列；
   - `sqlite-core.js`、`web/store.js`、`web/compat/*`、`tools/migrate_v3_v4.py` 全链路映射 `unUsedTime`。
3. `upDateTime` / `getTalentsCount` 不落库；`getTalentsCount` 列为已审计未使用字段，后续若新证据出现再补。

## 证据 / 回归

```text
node tools/check.mjs --json        30/30 PASS
node tools/test_core_equivalence.mjs PASS（meta digest 更新为 56c9e2b12c2b75f876ba62d561202c928c52cf372b79468a7255030dd4454700）
node tools/test_restoration_bond.mjs PASS（新增 resetPoints 写 unUsedTime 断言）
node tools/e2e_meta.mjs PASS（重置后 unUsedTime 非空）
python tools/test_migrate_v3_v4.py PASS
```

## 后果

- 每日重置字段清单（`resetDate` / `unUsedTime` / `upDateTalentsCount`）均已对齐；`upDateTime` / `getTalentsCount` 保持不落库。
- 需注意 `test_core_equivalence.mjs` 的 meta digest 因 `blank()` 新增 `unUsedTime` 与 `resetPoints` 写入而再次更新。
