# web/compat

P0-4 StorePort 兼容层。`store-compat.js`、`legacy-store-port.js`、`dual-write-store-port.js` 已接入 `web/index.html`；底层仍是 v1 `store.js`，但自 ADR-0057 起 `file://` 默认已把 `BrowserSqliteStore` 提为 primary，legacy 退为兼容镜像 + 回退路径（`http(s)` 默认仍是 legacy primary）。

- `store-compat.js`：经典脚本 + IIFE，暴露 `window.StoreCompat`。
  - `create(port, options)`：创建异步队列 + 快照缓存的 adapter。
  - `installLegacy(port, options)`：安装 `window.Store` 兼容外观。
- `legacy-store-port.js`：把 v1 `window.Store` 包装成 StorePort；profile/run/life/clearRun/listLives 映射，award/plugin/export/import 明确 unsupported。
- `dual-write-store-port.js`：双写观察/迁移。`seedFrom:'primary'` 时 primary 为权威、secondary 只镜像；`seedFrom:'secondary'` 时 new primary 首次从 legacy 导入；`fallback` 可把不可用的 primary 切回 legacy。
  - `?dualwrite=1` 创建 observation 方向；`?store=v4` / `?store=local` / `?store=remote` 创建 migration 方向。
  - `file://` 默认即 migration 方向（ADR-0057）；`?store=v1` 与 `http(s)` 默认不加载 sql.js/WASM。
  - observation 区分 `valueDiffs` 与 `coercion`（如 `rootId` number → v4 TEXT）。
  - secondary 失败只记录 `lastError`，不阻断 primary。
- 读写规则：普通 profile/activeRun checkpoint 会合并；`awardRain` 与 profile 同事务提交；`recordLife`、经验雨入账、插件状态是 critical，不合并。
- `REVISION_CONFLICT` 会停队列，交给 UI 选择 reload/overwrite/export；不自动合并。
- 不直接读写 localStorage，不执行 SQL，不访问 DOM。

测试：

```powershell
node tools\test_store_compat.mjs
node tools\test_dual_write.mjs
node tools\test_dual_write_browser.mjs
node tools\test_dual_write_entry.mjs
node tools\test_v4_entry.mjs
node tools\e2e_v4.mjs
```

当前测试覆盖：空档加载/hydrate、普通 checkpoint 合并、recordLife 顺序、重复 clearRun、revision 冲突停队列、open 失败、插件/经验雨 critical 顺序、可重试错误保留 dirty、installLegacy 旧 Store 形状、close flush。

接入顺序仍按 `docs/human/V2-STOREPORT-COMPAT.md`：桥接期 → 双写观察期 → StorePort 主路径 → 删除旧写路径。当前双写观察与 `?store=v4` 主存储已完成，且 `file://` 默认已是 v4（ADR-0057）；最后一步 M6「删除旧写路径」仍未做，localStorage 镜像必须继续保留。
