# SQLite WASM + IndexedDB 技术验证设计

> **历史文档提示（ADR-0109）**：本文记录的是当时的多模式/浏览器离线设计（browser/IndexedDB、v1/v4 或三模式等），相关内容已被 ADR-0106 / ADR-0107 / ADR-0108 / ADR-0109 取代。当前只保留本地一键启动（`start-local.bat/.sh` → `serve.py`，无系统 Python 时自动使用内置 Windows/Linux x64 运行库）与服务器模式（`?store=remote` + hosted API）；当前口径以 `docs/HANDOVER.md` 顶部与 `docs/decisions/ADR-0109-two-modes-and-embedded-python.md` 为准。

> 状态：设计完成，W1–W8 已完成 spike 级验证（2026-12-14）；正式 BrowserSqliteStore 尚未实现。
>
> 目标：在不改变现有游戏规则和 `file://` 双击入口的前提下，验证浏览器端 SQLite WASM + IndexedDB 是否能作为 v2 standalone 主存档实现。

## 1. 验证范围与非目标

验证范围：SQLite WASM 初始化、schema v4 建库、事务读写、二进制持久化、刷新/关闭恢复、配额和损坏处理，以及与 `StorePort` 契约的互操作。

不在本轮验证：在线 API、账号绑定、插件执行、性能调优到最终实现、修改现有 `web/` 代码。验证产物必须放在 `_tmp/`，不得写入正式 `saves/`。

## 2. 目标运行链路

```text
file:// 启动
  → 打开 IndexedDB 数据库 isekai-wasm-v1
  → 读取 profile/main 的 SQLite Uint8Array（无则创建 v4）
  → 初始化 SQLite WASM 内存连接
  → StorePort 事务操作
  → 导出 SQLite 二进制（checkpoint 防抖）
  → IndexedDB 原子替换 blob + metadata
```

IndexedDB 只保存 SQLite 数据库二进制和少量元数据，不保存领域对象散列副本；SQLite 仍是唯一主存档格式。IndexedDB object store 建议为 `databases`（key=`profileId`）和 `meta`（key=`profileId`），metadata 包含 `schemaVersion`、`revision`、`byteLength`、`sha256`、`updatedAt`。

## 3. P0 技术问题与验证方法

| 编号 | 问题 | 验证方法 | 通过标准 |
|---|---|---|---|
| W1 | WASM 在 `file://` 可加载 | 内嵌 base64 + `wasmBinary` 启动普通 `file://` 页面；同时确认相对 `fetch` 被拒 | 不依赖网络，初始化成功 |
| W2 | IndexedDB 可保存二进制 | 写入 0、1、>1 MiB 数据并刷新读取 | 字节级 hash 一致 |
| W3 | v4 schema 可在 WASM 建库 | 执行 schema、`foreign_key_check`、`integrity_check` | 无错误且版本为 4 |
| W4 | 事务回滚可用 | 故意在 `recordLife` 中途抛错 | profile/lives/active_run 均保持旧状态 |
| W5 | 防抖不会丢最后一次写入 | 连续 checkpoint 后触发 `pagehide`/显式 flush | 最后 revision 可恢复 |
| W6 | 多标签页行为可控 | 两个页面写同一 profile | 版本冲突或单写者锁可观察，不静默覆盖 |
| W7 | 配额/损坏可诊断 | 模拟 `QuotaExceededError`、截断 blob、坏 schema | 映射为统一错误码并保留旧 blob |
| W8 | StorePort 互操作 | 运行通用契约测试向量 | 与 Local/Remote 结果相同 |

## 4. 最小验证矩阵

矩阵维度为 Chrome 当前支持版本、`file://`/静态 HTTP、空库/已有库、正常/异常事务。每个组合至少执行：

1. `open → loadSnapshot` 空档案初始化；
2. `commitCheckpoint` 两次并验证 revision 递增；
3. active run 保存、刷新恢复、`recordLife` 原子结算；
4. 导出 bytes，删除 IndexedDB，重新导入并比较 snapshot hash；
5. 注入坏 bytes，确认原数据仍可打开并返回 `CORRUPT_DATABASE`；
6. 重复 award ball、错误 expectedRevision、超额 plugin state。

性能只设安全基线，不作最终承诺：冷启动 P95 < 1s、普通 checkpoint P95 < 150ms（不含首次 WASM 下载）、1 MiB 数据导出 P95 < 250ms。超标时记录设备和数据库大小，不因此改变契约。

## 5. 原子持久化协议

1. SQLite 内存事务成功后导出 bytes。
2. 计算 bytes hash 和 revision，与当前 metadata 一致性检查。
3. 在 IndexedDB transaction 中先写临时 key `profileId#pending`，再写正式 key，最后删除 pending。
4. 启动时若存在 pending，比较 hash/revision：完整且更新则提升为正式 blob，否则丢弃 pending 并保留旧 blob。
5. 任何 IndexedDB 写失败都不得删除旧正式 blob，返回 `QUOTA_EXCEEDED` 或 `DATABASE_LOCKED`。

## 6. 退出、刷新与并发策略

- `visibilitychange`/`pagehide` 只触发一次有界 flush，不阻塞卸载；关键操作仍显式 `await commitCheckpoint`。
- 第一版采用单标签页写者：优先通过 BroadcastChannel 暴露 `profile:revision`；若该环境下不可用或不可靠，使用 IndexedDB readwrite 事务 + owner lock record 兜底；发现外部 writer 即标记 `REVISION_CONFLICT`，不自动合并。
- 不支持两个标签页同时写同一 profile 的 last-writer-wins；用户需刷新、导出或覆盖确认。
- WASM worker 可作为后续优化，但 `StorePort` 不暴露 worker 细节。

## 7. 验证交付物与退出条件

验证脚本/fixture 放在 `_tmp/sqlite-wasm-validation/`，至少包含浏览器矩阵报告、schema v4 fixture、损坏 blob fixture、StorePort 向量结果。只有 W1–W8 全部通过、刷新恢复和回滚证据齐全，才允许进入实现阶段；否则保留 LocalSqliteStore，并在 Runtime capabilities 中报告 `persistentStore=false`，不静默降级到 localStorage。

## 8. 验证结果（2026-12-14）

产物：`D:\dshWork\_tmp\sqlite-wasm-validation\`（`reports/report.json`、`reports/report.md`、`w8.sqlite`、`w8.snapshot.json`）。

```text
W1  file:// WASM load (embedded binary)              PASS
W2  IndexedDB binary persistence after reload        PASS
W3  schema v4 build + integrity_check + FK check     PASS
W4  transaction rollback                             PASS
W5  debounce + pagehide last flush                   PASS
W6  multi-tab writer conflict                        PASS
W7  quota/corruption diagnostics                     PASS
W8  StorePort export readable by native SQLite       PASS
```

关键结论：

- **相对 `fetch('vendor/sql-wasm.wasm')` 在普通 `file://` 下被 CORS 拒绝**；必须把 WASM 内嵌为 base64/字节，并通过 `wasmBinary` 初始化。
- `sql.js 1.13.0` / SQLite `3.49.1` / WASM `659,806` 字节；普通 `file://` 初始化成功。
- IndexedDB 对 0 字节、1 字节、1,048,699 字节数据刷新后 hash/长度一致。
- v4 validation fixture 14 张表，`integrity_check=ok`、`foreign_key_check` 为空。
- `BEGIN IMMEDIATE` 中抛错回滚后，lives/active_run/un_experience 保持旧值。
- W5 是 `pagehide` + 500ms IDB 窗口的 spike，不是真实浏览器关闭；关键操作仍需 `await commitCheckpoint`。
- W6 用 IndexedDB readwrite 事务 + owner lock 验证单写者冲突；不是两个独立 SQLite 连接。
- W7 的 quota 是注入的 `QuotaExceededError`，不是真实磁盘配额耗尽；损坏测试使用 64 字节截断库；pending-key 的 promote/discard 已验证。
- W8 将 WASM 导出的 147,456 字节数据库交给 Python 原生 `sqlite3`，30 项断言通过。
- 性能只记录单次初始化约 20–23ms；未做冷启动 P95、低端设备或大库 checkpoint 采样。

以上结果支持进入 BrowserSqliteStore 实现，但 W5/W6/W7 的生产实现仍需真实关闭、真实配额和真实多标签竞争测试；这些是 P4 的验收项，不是本轮 spike 的结论。

