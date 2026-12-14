# ADR-0038：双写观察期（DualWriteStorePort）

- 状态：已接受（P5 双写观察阶段）
- 日期：2026-12-14
- 关联：`web/compat/dual-write-store-port.js`、`web/runtime/runtime-boot.js`、`web/index.html`、`tools/test_dual_write*.mjs`、ADR-0037
- 后续：**§5「默认路径不加载 sql.js/WASM」已由 ADR-0057 取代**（`file://` 无参数即 v4）；
  「正式切换前需统一或迁移归一化」那个前置条件，经 ADR-0057 核查已在实现中消除。

## 决策

1. 新增 `DualWriteStorePort`：
   - `primary`：当前权威 StorePort（桥接期为 `LegacyStorePort`）；
   - `secondary`：观察镜像（当前为 `BrowserSqliteStore`）；
   - 所有读写仍以 `primary` 为准，`secondary` 只做镜像和快照比较。
2. `open()` 时打开 secondary，并在 secondary 为空档时用 primary 快照播种（seed）；
3. 每次 `commitCheckpoint / recordLife / clearRun / savePluginState / collectAwardBall` 后：
   - 把同一输入镜像到 secondary；
   - 比较 primary/secondary 快照，记录 observation；
   - secondary 失败只记录 `lastError`，不阻断 primary 写入。
4. observation 区分：
   - `diffs`：所有差异；
   - `valueDiffs`：排除数值/数字字符串互转后的真实差异；
   - `coercion: true`：例如 v1 `rootId` 是 number、v4 列是 TEXT，属于迁移期类型差异。
5. 入口通过 `?dualwrite=1` 显式开启；默认路径不加载 sql.js/WASM，不改变 v1 双击行为。
6. 观察数据暴露在 `window.__dualWriteObservations`，供 E2E 和人工检查。

## 证据

```text
node tools/test_dual_write.mjs          DUAL WRITE TEST PASS
node tools/test_dual_write_browser.mjs  DUAL WRITE BROWSER TEST PASS
node tools/test_dual_write_entry.mjs    DUAL WRITE ENTRY TEST PASS
                                        DEFAULT ENTRY TEST PASS
```

`test_dual_write_entry` 用真实 Chrome 打开 `file://...index.html?dualwrite=1`，走到 `screen-play`，断言：

- `Runtime.store === window.__dualWrite`；
- seed 与 checkpoint observation 存在；
- 无 `valueDiffs`；
- 默认入口（无参数）不创建 dual-write、不加载 sql.js、backend 仍为 `local`。

同时修复 `e2e_run.mjs` 的已知抖动：改为等待 `lastDeltaText` 出现，而不是累计 delta 行数。

## 后果

- 现在可以开始在真实页面里观察 v1 → v4 快照差异。
- `rootId` / `save.eventId` 的 number → TEXT 是已知 coercion；正式切换前需要统一类型或做迁移归一化。
- secondary 仍是 `BrowserSqliteStore`，http 模式也写 IndexedDB；`LocalSqliteStore` 切换尚未开始。
- 默认路径仍是 v1 存储，正式 save hash 不变。
- 下一步：收集 observation、修正差异，再把 primary 切到 Browser/Local StorePort。
