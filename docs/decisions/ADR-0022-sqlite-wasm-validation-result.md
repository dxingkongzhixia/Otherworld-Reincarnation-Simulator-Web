# ADR-0022：SQLite WASM + IndexedDB P0-2 验证结论

- 状态：已接受（spike 验证结论）
- 日期：2026-12-14
- 关联：`human/V2-SQLITE-WASM-VALIDATION.md`、ADR-0013、`_tmp/sqlite-wasm-validation/reports/report.json`

## 背景

P0-2 需要在普通 `file://` 页面验证 SQLite WASM + IndexedDB 能否作为 v2 standalone 主存档，且不得依赖网络或 `--allow-file-access-from-files`。验证产物只写 `_tmp/sqlite-wasm-validation/`。

## 决策

1. **WASM 必须内嵌**：相对 `fetch('vendor/sql-wasm.wasm')` 在普通 `file://` 下被 CORS 拒绝；正式 BrowserSqliteStore 必须把 WASM 以 base64/字节形式随代码分发，并通过 `wasmBinary` 初始化，不依赖运行时相对路径 fetch。
2. **允许进入 BrowserSqliteStore 实现**：W1–W8 的 spike 级验证全部通过；IndexedDB 二进制持久化、v4 fixture、事务回滚、pagehide 有界 flush、单写者锁、配额/损坏映射和 WASM→原生 SQLite 互操作均有可复现证据。
3. **W6 使用 IndexedDB 单写者锁作为兜底**：若 BroadcastChannel 在该环境不可用或不可靠，使用 readwrite 事务 + owner lock record 暴露 `REVISION_CONFLICT`；不做 last-writer-wins。
4. **关键写入仍必须 await**：`pagehide` 只做有界 flush；普通 checkpoint 可以防抖，但一世结算、经验雨入球、导入覆盖等关键操作必须 `await commitCheckpoint` / `collectAwardBall`。
5. **P4 需补生产级验证**：真实浏览器关闭、真实 quota 耗尽、真实多标签竞争、低端设备冷启动性能，不在本轮 spike 结论内。

## 证据

- 8/8 通过：W1 WASM、W2 IndexedDB、W3 schema v4、W4 回滚、W5 pagehide flush、W6 多标签冲突、W7 quota/损坏、W8 原生 SQLite 互操作。
- SQLite WASM：`sql.js 1.13.0`，SQLite `3.49.1`，WASM `659,806` 字节。
- W2：0 / 1 / 1,048,699 字节，刷新后 hash 与长度一致。
- W3：14 张表，`integrity_check=ok`，`foreign_key_check` 为空。
- W8：147,456 字节导出库由 Python 原生 `sqlite3` 打开，30 项断言通过。

## 后果

- `BrowserSqliteStore` 可以实现，但必须先解决 WASM 打包/内嵌和 IndexedDB pending-key 协议。
- `file://` 模式继续保持可用；不得因为 WASM 加载失败而静默降级到 localStorage。
- W5/W6/W7 的实现不能只引用本 spike 的模拟结果；P4 必须补真实场景测试。
- 本轮未修改游戏代码、`db/schema.sql`、正式存档或生成数据。
