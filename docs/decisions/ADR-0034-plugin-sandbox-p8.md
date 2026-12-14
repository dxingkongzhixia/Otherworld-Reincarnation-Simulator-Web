# ADR-0034：P8 插件沙箱与 postMessage 宿主原型

- 状态：已接受（P8 第一部分）
- 日期：2026-12-14
- 关联：`web/plugins/plugin-host.js`、`tools/test_plugin_manifest.mjs`、`tools/test_plugin_host.mjs`、ADR-0020

## 决策

1. 新增 `web/plugins/plugin-host.js`，不加载进 `index.html`。
2. 插件运行在 `sandbox="allow-scripts"` 的 iframe（无 allow-same-origin），origin 为 opaque/null；宿主校验 `event.source`、`origin === 'null'`、nonce 和 pluginId。
3. manifest 在宿主侧静态校验：id/version/entry/permissions/network/storage/unknown fields；network 只允许精确 HTTPS origin + GET/POST；entry 只允许根目录 `.js`；storage quota ≤10 MiB。
4. capability API：`runtime.getContext`、`session.get`、`history.list`、`ui.register/notify`、`storage.get/set/delete`、`net.request`。
5. 插件不能直接 fetch；`net.request` 由宿主代理，限制 request 256 KiB、response 1 MiB、10s，并拒绝未声明 origin/method。
6. storage 按 host 实例隔离并执行 quota；未知方法/权限不足/网络拒绝返回稳定错误码。
7. 第一版不提供 `write:save`、任意 SQL、密码/token/account 读取。

## 证据

```text
node tools/test_plugin_manifest.mjs   PLUGIN MANIFEST TEST PASS
node tools/test_plugin_host.mjs       PLUGIN HOST TEST PASS
```

真实 `file://` + Puppeteer 验证：

- nonce 握手与 `plugin.ready`；
- runtime context / session / history；
- storage.get/set；
- quota 超限 `PLUGIN_QUOTA_EXCEEDED`；
- 未知方法 `PLUGIN_METHOD_UNSUPPORTED`；
- ui.notify；
- 白名单 network 成功；
- 未声明 origin 被 `PLUGIN_NETWORK_DENIED`；
- 无页面 JS 错误。

## 后果

- P8 沙箱/capability 骨架可用；插件安装/启用 UI、持久化状态、崩溃隔离和网络真实端点仍待实现。
- 未加载进 `index.html`，游戏入口不变。
- 下一步：插件安装/启用 UI + StorePort plugin_state 接入，或 app UI 入口切换。
