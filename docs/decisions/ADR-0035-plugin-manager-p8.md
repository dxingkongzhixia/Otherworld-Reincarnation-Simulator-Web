# ADR-0035：插件安装/启用管理与 plugin_state

- 状态：已接受（P8 第二部分）
- 日期：2026-12-14
- 关联：`web/plugins/plugin-manager.js`、`tools/test_plugin_manager.mjs`、`tools/test_plugin_manager_ui.mjs`、ADR-0034

## 决策

1. 新增 `PluginManager`：install / enable / disable / uninstall / restore / mount。
2. 安装前静态校验 manifest，并要求 `confirmInstall` 权限确认；未批准返回 `PERMISSION_DENIED`。
3. 插件索引（manifest、code、enabled）保存到 StorePort `plugin_state` 的 `isekai.plugin-manager` 命名空间。
4. enable 创建 `PluginHost` 并 `start()`；disable/uninstall 调用 `host.stop()`。
5. 最小卡片 UI：插件名/版本、权限、状态、启用/禁用、卸载。
6. 当前代码与 manifest 存于 manager plugin_state；这是原型方案，生产应改为独立插件源存储，避免把插件源码塞进游戏存档。

## 证据

```text
node tools/test_plugin_manager.mjs      PLUGIN MANAGER TEST PASS
node tools/test_plugin_manager_ui.mjs   PLUGIN MANAGER UI TEST PASS
```

覆盖 invalid manifest、权限拒绝、install、enable、disable、uninstall、plugin_state 保存/恢复、UI 按钮和 host start/stop。

## 后果

- P8 的安装/启用流程可运行；尚未接入 `index.html`。
- 未实现插件文件选择/导入、真实网络、崩溃隔离、签名/来源校验和独立插件源存储。
- 下一步：插件导入文件 UI + 独立 source 存储，或 app UI/Runtime 入口切换。
