# web/plugins

P8 插件宿主原型。**未被 `web/index.html` 加载。**

- `plugin-host.js`：`window.PluginHost`
  - `PluginHost.validateManifest(manifest)`：校验 id/version/entry/permissions/network/storage/unknown fields
  - `new PluginHost({ manifest, code, container, context, getSession, listHistory, fetchImpl, onEvent })`
  - `start()`：创建 `sandbox="allow-scripts"` iframe、nonce 握手、等待 `plugin.ready`
  - `stop()`
- `plugin-manager.js`：`window.PluginManager`
  - install / enable / disable / uninstall / restore / mount / installFromFiles
  - 安装清单与启用状态通过 StorePort `plugin_state` 的 `isekai.plugin-manager` 命名空间保存
  - 插件源码并存到独立 `PluginSourceStore`（IndexedDB），不进入游戏存档
  - 提供最小插件卡片 UI（文件导入、启用/禁用、卸载）
- `plugin-source-store.js`：`window.PluginSourceStore`
  - IndexedDB `isekai-plugin-sources`，按 pluginId 保存 manifest + code
- 插件运行在 opaque origin 的 sandbox iframe；不能访问宿主 DOM/cookie/storage/SQLite。
- capability API：`runtime.getContext`、`session.get`、`history.list`、`ui.register`、`ui.notify`、`storage.get/set/delete`、`net.request`。
- `net.request` 只允许 manifest 声明的精确 HTTPS origin 和 GET/POST；宿主代理，限制请求 256 KiB / 响应 1 MiB / 10s。
- storage 按插件实例隔离，超过 manifest quota 返回 `PLUGIN_QUOTA_EXCEEDED`。
- 未知方法返回 `PLUGIN_METHOD_UNSUPPORTED`；权限不足 `PERMISSION_DENIED`；网络拒绝 `PLUGIN_NETWORK_DENIED`。

测试：

```powershell
node tools\test_plugin_manifest.mjs
node tools\test_plugin_host.mjs
node tools\test_plugin_manager.mjs
node tools\test_plugin_manager_ui.mjs
node tools\test_plugin_source.mjs
```

`test_plugin_host` 用真实 `file://` + Puppeteer，验证握手、session/history、storage、ui.notify、network 白名单、quota 和未知方法。`test_plugin_manager` / `_ui` 验证安装、启用、禁用、卸载、文件导入和 plugin_state 保存；`test_plugin_source` 验证独立 IndexedDB source store。当前未接入游戏入口。
