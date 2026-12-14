# ADR-0036：插件 source 存储与文件导入

- 状态：已接受（P8 第三部分）
- 日期：2026-12-14
- 关联：`web/plugins/plugin-source-store.js`、`web/plugins/plugin-manager.js`、`tools/test_plugin_source.mjs`

## 决策

1. 新增 `PluginSourceStore`：IndexedDB `isekai-plugin-sources`，按 pluginId 保存 `{manifest, code, updatedAt}`。
2. `PluginManager` 接受 `sourceStore`：
   - 安装时把 manifest/code 写入 source store；
   - `plugin_state` 的 `isekai.plugin-manager` 只保存 manifest/enabled（不含 code）；
   - restore 从 source store 取回 code；
   - uninstall 同时删除 source。
3. 新增 `installFromFiles([manifest.json, plugin.js])`；UI 增加文件选择与“导入插件”按钮。
4. 未提供 sourceStore 时保留兼容回退：code 仍写入 manager plugin_state（原型兼容模式）。

## 证据

```text
node tools/test_plugin_source.mjs   PLUGIN SOURCE STORE TEST PASS
node tools/test_plugin_manager.mjs  PLUGIN MANAGER TEST PASS
```

覆盖 source put/get/list/delete/clear、文件导入、manager state 不含 code、restore 从 source 恢复 code、uninstall 删除 source。

## 后果

- 插件源码不再默认进入游戏存档 plugin_state。
- 仍未加载进 `index.html`；真实网络、崩溃隔离、签名/来源校验、正式入口未做。
- 下一步：app UI/Runtime 入口切换，或 P9 reverse-kit。
