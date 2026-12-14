# ADR-0052：v4 首次迁移确认与默认入口记忆

- 状态：已接受（P5 默认入口第一步）
- 日期：2026-12-14
- 关联：`web/index.html`、`web/runtime/runtime-boot.js`、`web/store-mode.js`、`tools/test_store_mode.mjs`、ADR-0039
- 部分取代：**§1 与 §9 已由 ADR-0057 取代**——`file://` 双击入口现在默认 v4，不再等待用户确认；其余（预览 / 报告 / 备份 / 回滚 / 失败自动回退 / 记忆机制）仍然有效，且被 ADR-0057 复用为自动路径。

## 决策

1. ~~默认入口仍保持 v1，**不静默迁移**。~~ → 已由 ADR-0057 取代：`file://` 默认 v4 并自动导入，`http(s)` 仍默认 v1。
2. 主页增加一个小按钮：
   - 默认：`启用 v4 存档`；
   - 已启用：`回到 v1 存档`。
3. 点击启用时先显示**迁移预览**，不直接 confirm：
   - 当前等级 / 灵元 / 属性点 / 礼包码 / 羁绊；
   - 进行中的一世（世界 / 年份 / 事件数）；
   - 经验雨状态（如当前页面内存中有）；
   - 用户点“确认迁移”后才写 marker 并重载到 `?store=v4`。
4. 迁移完成后显示**迁移报告**：
   - v4 revision；
   - 是否首次从 v1 导入；
   - 等级 / 灵元 / 礼包码；
   - 人生流水数量；
   - 经验雨状态；
   - 提供 `关闭` 和 `回到 v1`。
5. 点击启用确认时：
   - 写入 `localStorage['isekai.store.mode'] = 'v4'`；
   - 写入 `isekai.store.migrating.v1` marker；
   - 重载到 `?store=v4`；
   - `DualWriteStorePort(seedFrom:'secondary')` 首次导入 profile + activeRun。
6. 记住 v4 后：
   - 下次**无参数**打开 `index.html` 也会加载 sql.js 并使用 v4；
   - 仍可用显式 `?store=local` / `?store=remote` / `?store=v4` 覆盖。
7. 回滚：
   - 点击 `回到 v1 存档`，确认后写 `isekai.store.mode='v1'`；
   - 移除 `store` 参数并重载；
   - v1 使用 persistent localStorage 镜像；
   - 明确提示 v4 之后新增的经验雨状态不会写回旧格式。
8. 如果记住的 v4 无法打开：
   - `store-mode.js` 检测 `BrowserSqliteStore` 缺失或 `dual.fellBack`；
   - 自动把 mode 改回 `v1`，按钮显示 `v4 不可用，已回退 v1`，避免循环重试；
   - 如果迁移 marker 存在，同时显示失败报告。
9. ~~默认 double-click 仍不加载 sql.js/WASM，直到用户确认迁移后。~~ → 已由 ADR-0057 取代：`file://` 默认即加载；`?store=v1` 仍完全不下载 sql.js/WASM。
10. 迁移前备份：
    - 预览阶段提供 `下载 v1 备份`；
    - 确认迁移时自动保存 `isekai.store.backup.v1`（含 meta/run/awardRain）；
    - 同时触发 `isekai-v1-backup-<time>.json` 下载。
11. 迁移报告：
    - `isekai.store.migration.report.v1` 保存完整报告；
    - 报告弹窗提供 `下载迁移报告`；
    - 失败时也写 `ok:false` 报告和错误原因。

## 证据

```text
node tools/test_store_mode.mjs  PASS
```

覆盖：

- 初始 mode 为空、backend=local、按钮为“启用 v4”；
- 点击后显示迁移预览（等级 4 / 修仙世界）和下载备份按钮；
- 确认后 mode=v4、backend=sqlite、首次 imported=true、level/world 正确；
- 确认时写入 `isekai.store.backup.v1`；
- 迁移完成报告显示 v4 revision、下载报告按钮，并写入 `isekai.store.migration.report.v1`；
- 无 query 参数再次打开仍使用 v4，且不再重复导入；
- 回滚后 mode=v1、backend=local、localStorage 镜像仍可用；
- 页面无 JS 错误。

同时保持：

```text
e2e / e2e_meta / e2e_gift / e2e_media / e2e_run / e2e_award PASS
dualwrite / v4 / local / remote entry tests PASS
```

## 限制

- 这是**用户级默认**，不是全局强制默认；未点击的用户仍是 v1。
- 迁移预览只读 localStorage/当前内存，不读取 v4 内已有数据做差异对比。
- 备份只保留最近一份 `isekai.store.backup.v1`；多次迁移会覆盖。
- 没有迁移历史记录/远程备份。
- 回滚不会恢复 v4 独有的经验雨进度。
- local/remote 模式没有等价的一键默认切换。
- 正式全局默认切换仍需观察期、迁移报告和回滚演练。
