# ADR-0013：SQLite WASM + IndexedDB 技术验证门禁

## 状态

Accepted

## 决策

1. standalone/file:// 使用 SQLite WASM 内存连接，IndexedDB 只持久化数据库二进制和 metadata。
2. 采用 pending-key 两阶段写入，写失败保留旧正式 blob。
3. 第一版单标签页写者，跨标签页通过 BroadcastChannel 暴露 revision 冲突，不做自动合并。
4. 在 W1–W8 矩阵和刷新/回滚证据通过前，不实现正式 BrowserSqliteStore；不得静默回退 localStorage。

## 原因与影响

这条边界同时保留 file:// 能力、SQLite 主格式和统一 StorePort；代价是需要处理 WASM 资源、IndexedDB quota、pagehide flush 和损坏恢复。详见 `V2-SQLITE-WASM-VALIDATION.md`。

## 验证结果

2026-12-14 完成 W1–W8 spike 验证，全部通过；相对 `fetch` 在普通 `file://` 下被 CORS 拒绝，正式实现必须内嵌 WASM。详见 ADR-0022 和 `_tmp/sqlite-wasm-validation/reports/report.json`。
