# web/plugins

> **已废弃（ADR-0125，2026-12-19）**：本目录是旧插件平台（v1 manifest / EventPack / 旧 `plugin_state` / 旧源码库）的遗留实现，整体退役，**不做兼容、不迁移、不双轨**。新会话落地新平台时应直接删除或替换本目录及旧测试，不得据此保留旧入口。新方案见 [ADR-0125](../../docs/decisions/ADR-0125-plugin-world-runtime-and-ui-extension.md)。

P8 插件正式入口。由 `web/index.html` 在 `runtime-boot.js` / `app.js` 之后加载四个脚本；
加载后自动在页面右上角挂载一个「插件」按钮和插件管理面板，不需要 index.html 预置任何
DOM 标记或额外 CSS（`plugin-entry.js` 自己创建 DOM 并注入作用域样式）。

## 文件与职责

| 文件 | 全局名 | 职责 |
|---|---|---|
| `event-pack.js` | `window.PluginEventPack` | E4：声明式插件事件包校验（`isekai-eventpack` v1，add-only，ID 保留段）+ 运行期注入到世界 payload |
| `plugin-source-store.js` | `window.PluginSourceStore` | IndexedDB `isekai-plugin-sources`，按 scope + pluginId 存 `{manifest, code}`（插件源码不进游戏存档） |
| `plugin-host.js` | `window.PluginHost` | manifest 校验、`sandbox="allow-scripts"` iframe、nonce 握手、postMessage capability API；EventPack/storage 变更回调 |
| `plugin-manager.js` | `window.PluginManager` | install / enable / disable / uninstall / restore、`plugin_state` 索引 + 持久化 EventPack/storage、源码 manifest 校验、卡片 UI |
| `plugin-entry.js` | `window.PluginEntry` | 正式入口：自挂载面板、权限确认对话框、把真实 StorePort/会话/历史/网络接到 host，自动 restore |

## 接入 index.html（由 Lead 完成）

在 `web/index.html` 的 `</body>` 之前（`remote-auth.js` 之后）按顺序加入：

```html
<script src="plugins/event-pack.js"></script>
<script src="plugins/plugin-source-store.js"></script>
<script src="plugins/plugin-host.js"></script>
<script src="plugins/plugin-manager.js"></script>
<script src="plugins/plugin-entry.js"></script>
```

- 顺序要求：source-store / host / manager 先于 entry；entry 必须在 `runtime-boot.js` 之后
  （需要 `window.Store` 与 `window.__isekaiRuntime`），推荐在 `app.js` 之后，这样
  `window.__isekai` 会话钩子已就绪。
- **不需要**任何 index.html DOM 标记或 `<link>`：面板、确认框、提示和样式都由 entry 注入。
- 若 index.html 尚未加这些标签，`tools/test_plugin_entry.mjs` 会复制真实 `index.html` 到
  `_tmp/` 并注入同样的四个标签来跑真实入口用例；加过之后用例直接验证真实入口。

## 界面在哪里

- 入口按钮：固定右上角、静音按钮左侧（`#isekai-plugin-toggle`，`top:12px; right:56px`，
  不遮挡静音按钮；`z-index:60`，低于 `remote-auth` 1000、
  `fallback-banner` 1500、`resource-missing` 2000）。
  选这里的理由：页面没有「设置」屏，底部已有随内容滚动的 `play-footer` 与固定
  `fallback-banner`，右上角静音按钮旁是既有固定控件位，不需要改现有布局。
- 面板：点「插件」后在右上角展开（`#isekai-plugin-panel`，`top:56px; right:12px`，
  宽 `min(380px, 100vw - 24px)`，内部滚动，默认关闭）。面板内从上到下：
  文件选择（`manifest.json` + `plugin.js`）与「导入插件」、错误条（`.plugin-error`）、
  插件卡片、宿主通知区（`#isekai-plugin-host`）、持久化提示（`#isekai-plugin-store-hint`）。
- 权限确认框：`#isekai-plugin-confirm`（`z-index:80`，整页遮罩），列出插件名/ID/版本、
  权限、网络域名与方法、storage 配额、沙箱与联网说明；默认焦点在「允许并安装」。
  点「取消」、点遮罩或按 Esc 均视为拒绝；关闭面板也会取消未决的确认。
- 卡片操作：`启用` / `禁用`（第一个按钮）与 `卸载`（第二个按钮）。启用后宿主 iframe 挂在
  面板内的 `#isekai-plugin-host`（1px 透明）；`ui.notify` 文本显示在该区域的
  `.plugin-notice`；禁用/卸载会停掉 iframe 并清掉通知。

## 安装与权限确认流程

1. 选一个 `*.json` manifest 与一个 `*.js` 插件源码，点「导入插件」。
2. `PluginHost.validateManifest` 静态校验（对齐 `contracts/plugin-manifest.schema.json`：
   id/name/version/apiVersion/entry、未知字段、permissions 枚举与去重、network 精确 HTTPS
   origin/GET-POST/数量与去重、storage quota 0..10 MiB、对象 keys）。失败直接显示
   `VALIDATION_FAILED` 与字段路径，不弹确认框、不写 source、不写 `plugin_state`。
3. 校验通过后弹权限确认框；用户点「允许并安装」才继续。拒绝返回 `PERMISSION_DENIED`，
   同样不落任何持久化。
4. 批准后源码写入 `PluginSourceStore`，索引写入 StorePort `plugin_state` 的
   `isekai.plugin-manager` 命名空间（只含 manifest 与 enabled，不含 code）。
5. 首次安装后插件是「未启用」；点「启用」才创建 sandbox iframe 并握手。

## 宿主能力（沿用 plugin-host 协议）

插件通过 `window.isekaiPlugin.request(method, payload)` 调用；每次调用都按 manifest
permissions 检查，权限不足 `PERMISSION_DENIED`，未知方法 `PLUGIN_METHOD_UNSUPPORTED`。
**不给插件新增绕过 manifest 的通道；不加载 `web/ai/`，插件上下文里 `capabilities.ai`
恒为 `false`。**

| 方法 | 权限 | 入口接法（plugin-entry.js） |
|---|---|---|
| `runtime.getContext` | 无 | 来自 `window.__isekaiRuntime.toJSON()`，覆盖 `plugins:true`、`ai:false`；返回 mode/apiVersion/clientVersion/capabilities |
| `session.get` | `read:session` | 只读脱敏快照：`{active, world, rootId, year, eventsPlayed, finished, attrs, resources, hasSavedRun}`；`attrs`/`resources` 是脱敏标量副本（含 E2 自定义属性与资源）；无账号/令牌/存档字段 |
| `history.list` | `read:history` | 当前一世事件摘要分页：请求 `{offset?, limit?}`（limit 1..100，默认 20），返回 `{items:[{index, year, eventId, content(≤500), delta(≤200)}], total, offset, limit}` |
| `ui.notify` | `write:ui` | 文本（截断 500）写入 `#isekai-plugin-host .plugin-notice`；每个插件一个通知节点（按 pluginId 区分），互不覆盖 |
| `ui.register` | `write:ui` | 仅回执 `{ok:true, slot}`；**不真正渲染** slot（见未做） |
| `storage.get/set/delete` | `storage` | 按插件隔离，按 manifest `storage.quotaBytes` 限额（`PLUGIN_QUOTA_EXCEEDED`）；值须可 JSON 序列化（否则 `PLUGIN_STORAGE_INVALID`）；成功写入随 `plugin_state` 持久化，刷新/重载/禁用后保留，卸载删除 |
| `net.request` | `network` | 宿主代理（页面自己的 `fetch`）：只允许 manifest 声明的精确 HTTPS origin 与 GET/POST，请求体 ≤256 KiB、响应 ≤1 MiB、10s 超时；未声明 origin/method 在校验阶段直接 `PLUGIN_NETWORK_DENIED` |
| `eventpack.set` | `content:events` | E4 声明式事件包（`isekai-eventpack` v1，仅 `add`）：先经 `IsekaiMechanicsLoader` 尝试加载目标世界机制脚本，再校验结构/保留 ID 段 `900000000–999999999`/`pid` 引用/冲突/E2 属性与资源 key（`attributes` 优先，否则 `mechanics.attrs`，再退原版八维）后注册或替换该插件自己的包，并把规范化包写入 `plugin_state`；结果 `{ok, pluginId, world, events}`；错误码 `EVENTPACK_INVALID`/`EVENTPACK_CONFLICT`/`EVENTPACK_WORLD_NOT_FOUND`/`EVENTPACK_UNAVAILABLE` |
| `eventpack.clear` | `content:events` | 清除该插件事件包及 `plugin_state` 里的持久化副本；`PluginHost.stop()`（禁用/卸载）也会自动清除 |

`ui.notify` 之外的自定义事件：插件可 `parent.postMessage({v:1, channel:'isekai-plugin',
type:'event', method:'...', payload:{...}}, '*')`；宿主收到后记入
`PluginEntry.manager.get(id).lastEvent`（当前没有通用事件渲染 UI）。

## 入口 API（调试 / 测试钩子）

`plugin-entry.js` 启动后暴露 `window.PluginEntry`：

- `initialized`（bool）、`ready`（Promise，restore 完成含 autoResume 后 resolve）、`packsReady`（Promise，读取 `plugin_state` 并恢复持久化 EventPack 后 resolve；`play.js` 建 World 前会等待它）、`restoreError`
- `manager`（`PluginManager`）、`sourceStore`、`stateStore`（plugin_state 适配器）
- `context`（给插件宿主的脱敏 context）、`persistence`（`{persistent, reason}`）
- `sourceScope()`：当前源码隔离 scope（hosted 已登录 `remote:<guestId|displayName>`、hosted 未登录 `remote:unauthenticated`、local `local`）
- `root / panel / toggleButton / closeButton / body / hostArea`（DOM 引用）
- `open() / close() / toggle() / isOpen() / refresh() / cancelConfirm()`

测试与手工排障可用 `PluginEntry.manager.get(pluginId)` 读 `enabled/error/lastEvent`。

## 状态持久化

- 索引/manifest/enabled、已启用插件的 EventPack 与插件 storage 走 StorePort `plugin_state`：`window.Store.adapter`
  （StoreCompat，保持与 app 写入同一 revision 序列）→ 若没有则 `window.Store` 上的
  `load/savePluginState` → 再退回 `window.__isekaiRuntime.store`。
- 源码在独立 IndexedDB `PluginSourceStore`，按 `pluginSourceScope()` 命名空间隔离（同源不同账号互不覆盖）；读取时校验源码 manifest 与本账号 `plugin_state` 里已授权 manifest 一致，不一致拒绝启动（`PLUGIN_MANIFEST_MISMATCH`）；卸载同时删除 source 与索引。local scope 兼容旧版裸 pluginId 记录并在下次 scoped 写入时清理。
- 刷新时 `restore()` 从 `plugin_state` 重建列表、按 id 从 source store 取回 code；
  已在 `plugin_state` 持久化的 EventPack 在启用 host / 通知 `packsReady` **之前**重新校验并注册，
  因此插件代码异步重新注册较慢也不会让续玩丢失插件事件。上次处于「已启用」的插件自动重新启用（`autoResume`），失败只标记该插件错误，不影响其它插件与游戏本身。
- **v6 两种模式都持久化 `plugin_state`**：local 本地服务（`LocalSqliteStore`）与 remote hosted
  （`RemoteSqliteStore`）都把 `pluginState` 存进 `save_state.data_json`。本地断连显示错误层、服务器未登录显示登录浮层，
  remote 无会话时 `StoreCompatAdapter.suspended` 阻止初始化期间自动打开远程 store；登录后重载恢复。只有在 StorePort 不可用时才提示不持久化。

## 写一个插件（最小示例）

`manifest.json`：

```json
{
  "id": "example.plugin",
  "name": "示例插件",
  "version": "1.0.0",
  "apiVersion": 1,
  "entry": "plugin.js",
  "permissions": ["read:session", "write:ui"]
}
```

`plugin.js`：

```js
(async () => {
  const api = window.isekaiPlugin;
  const session = await api.request('session.get');
  await api.request('ui.notify', { text: '你好，来自插件：' + (session.world || '未开局') });
  parent.postMessage({
    v: 1, channel: 'isekai-plugin', type: 'event', method: 'hello',
    payload: { world: session.world },
  }, '*');
})().catch((e) => {
  parent.postMessage({ v: 1, channel: 'isekai-plugin', type: 'event', method: 'plugin.error',
    payload: { code: e && e.code, message: e && e.message } }, '*');
});
```

需要 `storage` 时同时给 `storage.quotaBytes`；需要 `network` 时同时给
`network: {domains: ["https://exact-origin.example"], methods: ["GET"]}`（域名必须是精确
HTTPS origin，不允许通配符/IP/路径）。

## 测试

```powershell
node tools\test_plugin_manifest.mjs     # manifest 校验（含 contracts/examples 与收紧项）
node tools\test_plugin_host.mjs         # sandbox/postMessage/能力（Puppeteer；页面经测试钩子连临时 local store）
node tools\test_plugin_manager.mjs      # 安装/启用/禁用/卸载/restore/autoResume/文件错误
node tools\test_plugin_manager_ui.mjs   # 管理器卡片 UI
node tools\test_plugin_source.mjs       # IndexedDB source store
node tools\test_plugin_entry.mjs        # 正式入口 E2E：harness + 真实 index.html 副本
node tools\test_plugin_eventpack.mjs    # E4 EventPack 校验/注入/权限/清理（无浏览器）
node tools\test_plugin_eventpack_browser.mjs  # E4 真实 index + sandbox iframe 插件 EventPack E2E
```

`test_plugin_entry.mjs` 依赖 `D:\dshWork\_tmp\e2e` 的 puppeteer-core 与本机 Chrome，分两段：

1. **entry harness**：通过测试夹具临时 `store_server.py` + `?localBase=` 加载真实 v6 local 存储栈
   （`LocalSqliteStore` + StoreCompat + `runtime-boot.js`）和四个插件脚本（含 `window.__isekai` 会话替身），走完整 UI：
   坏 manifest / 坏 JSON 不安装、权限取消不安装、安装→启用→禁用→重新启用→刷新自动恢复→
   卸载→刷新仍为空；并验证 session/history/storage/notify 与未声明 origin 被拒。
   最后用遗留参数 `?store=v1` 打开同一 harness，确认其回落到 `local`（ADR-0109 旧值一律回落 local）且插件持久化正常。
2. **真实入口**：把当前 `web/index.html` 复制到 `_tmp/p8-plugin-entry/real-entry/`，加
   `<base href>` 与插件 `<script>`（已存在则不重复插入），在真实 app 页面上安装并启用插件、
   开一世后验证 `session.get` 返回活跃会话、刷新后自动恢复、卸载，并确认主菜单/选世界仍在
   工作、入口按钮不与静音按钮重叠、无页面错误。
   输出里的 `indexHasPluginTags` 标明 `web/index.html` 是否已含插件标签；接入完成后可设
   `PLUGIN_ENTRY_REQUIRE_INDEX=1` 让用例在缺少标签时直接失败（严格模式）。

## 与 E3 机制脚本的边界 / E4 EventPack

`web/mechanics/*.js` 的世界机制脚本（ADR-0114）是可信一方经典脚本，拥有页面全局权限；插件不是机制脚本，仍在 `sandbox="allow-scripts"` iframe 内，**不能注册机制、不能注入脚本/钩子、不能访问 `IsekaiCore`/DOM/Store/Cookie**。

E4（ADR-0115）给插件一个受控声明式通道：申请 `content:events` 权限后调用 `eventpack.set` 提交 `isekai-eventpack` v1 JSON（只允许 `add` 事件、ID 保留段 `900000000–999999999`、`pid` 必须指向已有事件或同包事件、禁止根事件、禁止改删基础事件、冲突拒绝）；宿主 `PluginEventPack` 校验后通过 `IsekaiContent.payload()` 在下次选择世界/续玩构建 `World` 时合并（原始 payload 不变），并持久化到 `plugin_state`（ADR-0124）供刷新后先于插件代码生效；禁用/卸载/`host.stop()` 清除持久化副本。详见 `docs/PLUGIN-EVENTPACK.md`。

## 未做 / 已知限制

详见 `docs/decisions/ADR-0063-plugin-formal-entry.md`。E4 补充：EventPack 仅 `add`（不支持 patch/remove/根事件/跨插件 pid）；已持久化到 `plugin_state`（ADR-0124）；只在下次构建 `World` 生效；若存档当前事件来自已禁用/卸载的插件事件，续玩走既有失败路径清理 run。其他要点：无插件签名/来源校验；无崩溃检测/
自动重启与崩溃计数禁用；无消息频率限制（30/min）与单条消息 256 KiB 上限；无 30s 请求超时/
`cancel`；`ui.register` 只回执不渲染 slot；插件 `storage` 随 `plugin_state` 持久化（仍只存当前账号/存档，不同步到其他设备）；
网络代理走浏览器 fetch，受 CORS 约束且未显式拦截重定向到未声明 origin；不加载/不开放 AI
门面（按 ADR-0003 / ADR-0060）；插件源码大小/数量没有额外上限（仅浏览器 IndexedDB 配额；旧版 hosted 的裸键源码不自动迁移到 scope，需重装一次）；
导入时不校验上传文件名与 manifest.entry 一致。
