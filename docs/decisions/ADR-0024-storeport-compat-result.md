# ADR-0024：StorePort 兼容层原型（P0-4）

- 状态：已接受（P0-4 原型验证结论）
- 日期：2026-12-14
- 关联：`human/V2-STOREPORT-COMPAT.md`、`web/compat/store-compat.js`、`tools/test_store_compat.mjs`

## 决策

1. 新增 `web/compat/store-compat.js` 作为 StorePort 兼容层原型，经典脚本 + IIFE，暴露 `window.StoreCompat`。
2. `create(port, options)` 返回异步队列 + 快照缓存 adapter；`installLegacy(port, options)` 安装 `window.Store` 兼容外观。
3. 普通 profile/activeRun checkpoint 在 microtask 中合并；`recordLife`、经验雨入账、插件状态为 critical，先 flush 再排队，不合并。
4. `REVISION_CONFLICT` 停止队列并记录 `conflict`；后续写入继续拒绝，直到 UI 调用 `resetAfterConflict()`。
5. 可重试错误保留 dirty sections，避免网络失败丢写；冲突不自动重试。
6. 兼容层不读写 localStorage、不执行 SQL、不访问 DOM；所有写入经 StorePort。
7. **本文件尚未被 `web/index.html` 加载**，因此当前不改变 v1 行为。

## 证据

`node tools/test_store_compat.mjs`：10 项 PASS。

覆盖：

- open/load/hydrate；
- 普通 save/saveRun 合并为一个 checkpoint；
- `recordLife` 先 flush profile，再 critical recordLife；
- 重复 `clearRun`；
- `REVISION_CONFLICT` 停队列 + reset；
- open 失败向 `load()` 传播；
- plugin state / award collection critical 顺序；
- 可重试错误保留 dirty；
- `installLegacy` 的 `init/hydrate/push/saveRun/recordLife/lives/clearRun` 形状；
- close flush。

## 后果

- P0-4 只是桥接期原型；尚未接入 Runtime、`serve.py`、`BrowserSqliteStore` 或 `window.Meta`/`app.js` 的实际加载顺序。
- 正式接入时必须保证 `window.Isekai`、`window.Meta`、`window.Store` 兼容和 file:///本地 SQLite E2E 不退化。
- 不得长期双写两套数据库；下一阶段 P4 需要把 compat 指向真实 StorePort 实现，而不是继续扩展现有 `web/store.js`。
