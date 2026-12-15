# ADR-0066：SQLite 存档导入/导出与冲突 UI

- 状态：已接受（app UI 收尾补充）
- 日期：2026-12-14（2026-12-15 合入远端 app 拆分后重编号）
- 关联：`web/app/save-transfer.js`、`web/app/store-conflict.js`、`web/compat/store-compat.js`、`web/compat/dual-write-store-port.js`、`web/index.html`、`tools/test_save_transfer.mjs`、`tools/test_v4_entry.mjs`、ADR-0062、ADR-0063

## 决策

1. `StoreCompatAdapter` 暴露 `exportBundle` / `previewImport` / `importBundle`，继续遵守“先 flush，再操作”的队列规则；`window.Store` 同步暴露三个方法。
2. `DualWriteStorePort` 的 `previewImport` 委托 primary，避免 remote 模式重新实现一遍预览协议。
3. `web/app/save-transfer.js` 提供：
   - 导出：`Store.exportBundle()` → `isekai-save-<时间>.sqlite`；
   - 导入：选择文件 → `previewImport` → 显示大小/summary/来源 revision → 确认；
   - 确认前自动导出当前存档作为回滚备份；
   - remote 模式沿用 `/save/import/preview` + `/save/import/commit`；
   - legacy localStorage 模式明确提示不支持 SQLite bundle。
4. `StoreCompat` revision 冲突时调用 `onConflict` 回调，不自动覆盖、不自动合并。
5. `web/app/store-conflict.js` 显示冲突弹窗：
   - “重新载入最新存档”调用 `adapter.resetAfterConflict()` 后刷新；
   - “下载本地快照”把当前内存快照下载成 JSON；
   - 关闭弹窗后写入仍保持暂停，直到用户重新载入。
6. 导入完成后强制刷新页面，让 StorePort 重新打开并按新 revision 读取。

## 证据

```text
node tools/test_store_compat.mjs  PASS
node tools/test_save_transfer.mjs  PASS
node tools/test_v4_entry.mjs       PASS
node tools/test_local_entry.mjs    PASS
node tools/test_remote_entry.mjs   PASS
```

`test_v4_entry` 现在覆盖真实浏览器中的 export → preview → import → 冲突弹窗入口。

## 后果

- 浏览器 v4、local、remote 三种 SQLite 存储都可在 UI 内导入/导出；
- legacy localStorage 模式保持只读提示，不冒险把 JSON 当 SQLite；
- 冲突处理是保守策略：先暂停写入，不静默丢数据；
- 本功能独立于 ADR-0062 的 `web/app/{ui,play,meta-ui}.js` 拆分，通过 `web/index.html` 末尾脚本加载并复用 `StoreCompatAdapter`。
