# ADR-0014：v3 → v4 可回滚迁移

## 状态

Accepted

## 决策

1. v3 只读检查后在 pending 数据库构建 v4，校验完成才原子替换。
2. 源库/源表在用户确认前保留为只读 backup；中断可重试，失败不改源库。
3. 迁移必须验证 un_experience 守恒、行数、关系和 life event seq 连续性。
4. 迁移完成写入 schema_migrations/checksum；已是 v4 时幂等返回，不重复复制。

## 原因

避免直接 ALTER TABLE 造成半迁移库，并为 WASM IndexedDB 与原生 SQLite 提供同一套可审计语义。详见 `V2-MIGRATION-V3-V4.md`。
