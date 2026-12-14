# ADR-0039：v4 主存储入口（?store=v4）

- 状态：已接受（P5 主存储切换原型）
- 日期：2026-12-14
- 关联：`web/runtime/runtime-boot.js`、`web/compat/dual-write-store-port.js`、`web/index.html`、`tools/test_v4_entry.mjs`、`tools/e2e_v4.mjs`、ADR-0038
- 部分取代：**§5 已由 ADR-0057 取代**——`file://` 无参数打开即为 v4。

## 决策

1. `?store=v4` 时入口使用 `BrowserSqliteStore` 作为 **primary**：
   - `target = BrowserSqliteStore`（IndexedDB + sql.js + schema v4）；
   - `secondary = LegacyStorePort`（v1 localStorage / serve.py）；
   - 仍是 `DualWriteStorePort`，但 `seedFrom: 'secondary'`。
2. 首次打开时，如果 v4 空档而 legacy 有数据，自动导入：
   - profile（含 roles / usedCodes）；
   - active run；
   - plugin state（legacy 桥接期为内存 map）。
3. v4 写入成功后镜像到 legacy；这样保留 localStorage 的 v1 回退和尚未入库的
   Meta 扩展字段（如 award rain 运行时状态）。
4. 读取、revision、生命流水均以 v4 为准；`Store.backend` 显示 `sqlite`。
5. ~~默认路径（无参数）完全不变，不加载 sql.js/WASM。~~ → 已由 ADR-0057 取代。
6. `sqlite-core.recordLife` 现在同时接受：
   - StorePort 契约形状 `{life, events, awardRain}`；
   - StoreCompat 传入的 v1 扁平形状 `{world, events, ...}`。
   修复了 v4 primary 下人生流水被写成默认 `magic` 且事件为空的问题。

## 证据

```text
node tools/test_v4_entry.mjs   V4 ENTRY TEST PASS
node tools/e2e_v4.mjs          V4 E2E PASS
```

`test_v4_entry` 验证：

- 预置 localStorage v1 档案 → `?store=v4` 首次打开自动导入；
- v4 快照含 level / usedCodes / roles / active run；
- legacy localStorage 仍保留完整 meta/run；
- 写 level 6 后 v4 持久化；
- 刷新后不重复导入、v4 数据存活、Meta 从 v4 hydrate。

`e2e_v4` 在真实 Chrome 里走完一生：

- `Store.backend === 'sqlite'`；
- 死亡后 v4 activeRun 清空；
- `lives` 与逐条事件写入 v4；
- 战斗/选择/页面无 JS 错误。

同时保持：

```text
e2e / e2e_meta / e2e_gift / e2e_media / e2e_run / e2e_award  PASS
test_store_ports.mjs（新增 flat recordLife 断言）            PASS
test_remote_store / api_v1 / hosted_browser / export_import  PASS
```

## 后果

- v2 已经有可实际运行的文件模式入口：`index.html?store=v4`。
- 默认双击仍是 v1 存储，避免无提示迁移。（ADR-0057 已改）
- 仍是混合持久化：award rain 运行时状态、部分 Meta 扩展字段只在 legacy 镜像；
  正式切换前需要决定它们的 v4 表结构。
- http/`serve.py` 模式尚未切到 `LocalSqliteStore` primary；hosted 模式尚未接
  `RemoteSqliteStore` primary。
- 下一步：补 award/plugin/Meta 扩展字段的 v4 持久化，再做 http 与 hosted 入口，
  最后决定是否把 `?store=v4` 设为默认并移除旧写路径。
  （前半已由 ADR-0040 / ADR-0041 / ADR-0042 完成；`file://` 默认已由 ADR-0057 完成；
  M6 移除旧写路径仍未做。）
