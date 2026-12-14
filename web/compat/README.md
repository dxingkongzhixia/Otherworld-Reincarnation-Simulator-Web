# web/compat

P0-4 StorePort 兼容层。`store-compat.js`、`legacy-store-port.js`、`dual-write-store-port.js` 已接入 `web/index.html`；底层仍是 v1 `store.js`。自 ADR-0057 起 `file://` 默认把 `BrowserSqliteStore` 提为 primary；自 ADR-0061 起 `http(s)` 默认把 `LocalSqliteStore` 提为 primary，`?store=v1` 仍是完整的 legacy 路径。

- `store-compat.js`：经典脚本 + IIFE，暴露 `window.StoreCompat`。
  - `create(port, options)`：创建异步队列 + 快照缓存的 adapter。
  - `installLegacy(port, options)`：安装 `window.Store` 兼容外观。
- `legacy-store-port.js`：把 v1 `window.Store` 包装成 StorePort；profile/run/life/clearRun/listLives 映射，award/plugin/export/import 明确 unsupported。
- `dual-write-store-port.js`：primary StorePort + 可选 secondary StorePort。两种用法（ADR-0061 / M6）：
  - **import-only（`mirror:false`）**：v4 主路径（`?store=v4` / `?store=local` / `?store=remote` 与协议默认）使用。`seedFrom:'secondary'` 只在首次打开时把 legacy 存档一次性导入空的主库；随后 secondary 被关闭并丢弃（`secondaryReady:false`、`secondary:null`），之后所有写入只进主库，**不再镜像回 legacy localStorage**。`fallback` 可在主库打不开时把 primary 切回 legacy，页面继续以 v1 工作。
  - **observation（`mirror` 默认 true）**：只用于显式 `?dualwrite=1`：primary 为 legacy，secondary（`BrowserSqliteStore`）只观察镜像；`seedFrom:'primary'` 时先 seed 镜像；快照比较区分 `valueDiffs` 与 `coercion`（如 `rootId` number → v4 TEXT）；secondary 失败只记录 `lastError`，不阻断 primary。
- 读写规则：普通 profile/activeRun checkpoint 会合并；`awardRain` 与 profile 同事务提交；`recordLife`、经验雨入账、插件状态是 critical，不合并。
- `REVISION_CONFLICT` 会停队列，交给 UI 选择 reload/overwrite/export；不自动合并。
- 不直接读写 localStorage，不执行 SQL，不访问 DOM。

`?dualwrite=1` 仍是 ADR-0038 的观察工具（`mirror` 默认开启）；M6 之后它不再是任何默认路径。
`回到 v1 存档` 现在回到的是**迁移前冻结的 v1 副本**（或空档），不是 v4 期间的新进度；v4 数据保留，
再点 `启用 v4 存档` 会继续用已有 v4 存档（见 `web/store-mode.js` 与 ADR-0061）。

测试：

```powershell
node tools\test_store_compat.mjs
node tools\test_dual_write.mjs
node tools\test_dual_write_browser.mjs
node tools\test_dual_write_entry.mjs
node tools\test_v4_entry.mjs
node tools\e2e_v4.mjs
node tools\test_local_entry.mjs
node tools\e2e_local.mjs
node tools\test_store_mode.mjs
```

当前测试覆盖：空档加载/hydrate、普通 checkpoint 合并、recordLife 顺序、重复 clearRun、revision 冲突停队列、open 失败、插件/经验雨 critical 顺序、可重试错误保留 dirty、installLegacy 旧 Store 形状、close flush、import-only 不镜像、v4/local 默认入口与 fallback。
