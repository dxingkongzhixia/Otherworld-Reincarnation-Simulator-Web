# ADR-0040：经验雨状态写入 StorePort

- 状态：已接受（P5 v4 扩展字段持久化）
- 日期：2026-12-14
- 关联：`web/core/meta/meta-core.js`、`web/meta.js`、`web/compat/store-compat.js`、`web/adapters/store/sqlite-core.js`、`tools/store_server.py`、`server/api_v1.py`、ADR-0039

## 决策

1. `Meta.save()` 现在把 `awardRain` 和 `profile` 一起交给 `Store.push(data, awardRain)`。
2. `StoreCompat` 的 dirty checkpoint 增加 `awardRain`：
   - 与 profile 在同一个 `commitCheckpoint` 里写入；
   - 同一事务、同一次 revision 递增，避免“经验已加、球未标记”的重复领取。
3. `sqlite-core.commitCheckpoint` 接受 `input.awardRain`，复用 `applyAwardRain` 写
   `award_rains` / `award_balls`。
4. `tools/store_server.py` 的 checkpoint 与 `server/api_v1.py` 的 `/checkpoint`
   同步接受 `awardRain`，Local/Hosted StorePort 也能持久化。
5. `apply_award` 兼容两套字段：
   - `totalExp/collectedExp` 或 `total/collected`；
   - `kind` 或 `gold`；
   - `collectedAt` 或 `collected`。
6. `Meta.beginAwardRain/startAwardRain/collectAward` 都会 `save()`；`adoptAwardRain`
   在启动时从快照恢复 active / collected / balls。
7. `awardRainObject` 用 `ORDER BY created_at DESC, rowid DESC`，同秒内以最后写入为准。
8. LegacyStorePort 仍不持久化 award rain，保持 v1 双击行为；只有 v4/Local/Hosted
   StorePort 会保存。

## 证据

```text
node tools/test_v4_entry.mjs     PASS（经验雨写入 v4、刷新恢复 active/collected）
node tools/e2e_v4.mjs            PASS（死亡后 pending rain 写入 v4）
node tools/test_store_compat.mjs PASS（save 携带 awardRain）
node tools/test_store_ports.mjs  PASS（Browser/Local checkpoint awardRain）
node tools/test_remote_store.mjs PASS（Hosted checkpoint awardRain）
node tools/test_core_equivalence.mjs PASS（旧/新 Meta 等价）
e2e / e2e_meta / e2e_gift / e2e_media / e2e_run / e2e_award PASS
```

## 后果

- `?store=v4` 不再是“奖励球状态留在 localStorage”的混合模式；经验雨完整进 v4。
- 默认 v1 路径仍不持久化经验雨，符合旧行为。
- Remote/Local 的 award rain 已可写入，但入口 UI 尚未接 Local/Remote primary。
- 下一步：LocalSqliteStore / RemoteSqliteStore 入口、正式默认切换、剩余 Meta 扩展字段。
