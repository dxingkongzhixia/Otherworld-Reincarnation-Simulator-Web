# ADR-0006：SQLite schema v4

## 状态

Accepted

## 背景

v3 schema 以单用户 slots 为中心，能够支持当前本地服务，但不能直接表达游客身份、在线账号、完整经验雨、插件状态、revision 和完整的多用户存档隔离。

## 决策

v4 采用 profile-centric 结构：

```text
accounts
  └─ profiles
      ├─ profile_state
      ├─ bond_roles
      ├─ used_codes
      ├─ active_runs
      ├─ lives
      │   └─ life_events
      ├─ award_rains
      │   └─ award_balls
      ├─ plugin_state
      └─ save_revisions
```

关键决定：

1. `profile_id` 替代固定 slot 作为存档范围主键。
2. 本地游客可以没有 account，在线绑定档案必须有 account。
3. 原版 PlayerSaveData 字段继续保留语义，`un_experience` 不拆成 currency。
4. 经验雨单独保存奖励轮次和奖励球，支持完整复盘和幂等入账。
5. 一世结算、经验雨入账和 revision 更新使用事务。
6. 插件状态统一进入 `plugin_state`，第一版不允许插件创建任意主表。
7. 使用 migration 将 v3 slots/player_state/run_save 映射到 v4。

## 备选方案

### 继续扩展 slots

放弃。slots 适合单用户本地库，不适合账号、游客和多 profile 语义。

### 所有数组都拆成规范化子表

暂缓。事件历史和运行上下文包含大量网页额外字段，全部拆表会增加迁移和查询复杂度；稳定查询字段保留列，数组暂存 JSON。

### 经验雨只保存汇总值

放弃。无法支持逐球幂等、断点恢复和完整复盘。

## 影响

- 需要实现 v3→v4 migration；
- 现有 serve.py 和 Store 字段映射需要适配 profile_id；
- 本地浏览器 SQLite WASM 和服务器 SQLite 必须通过同一 schema 契约测试；
- 在线 accounts 的密码哈希和登录 session 不应混入游戏存档导出文件。

## 验证

- v3 数据迁移后关键计数和 un_experience 守恒；
- 本地和在线多个 profile 互不读取；
- recordLife 原子性测试；
- award ball 重复收集幂等测试；
- plugin_state 命名空间隔离测试；
- schema integrity_check 和 foreign_key_check 通过。
