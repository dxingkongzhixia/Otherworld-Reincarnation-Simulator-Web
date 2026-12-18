# ADR-0063：插件正式入口（自挂载面板 + 权限确认 + plugin_state 接入）

- 状态：**已被 ADR-0125 取代（旧插件平台，整体退役；不迁移、不适配）**
- 历史状态：已接受（P8 正式入口）
- 日期：2026-12-14
- 关联：`web/plugins/plugin-entry.js`、`web/plugins/plugin-manager.js`、
  `web/plugins/plugin-host.js`、`web/plugins/plugin-source-store.js`、
  `web/plugins/README.md`、`tools/test_plugin_entry.mjs`、`tools/test_plugin_*.mjs`、
  `contracts/plugin-manifest.schema.json`、`docs/human/V2-API-SECURITY-PLUGIN.md`、
  ADR-0003、ADR-0034、ADR-0035、ADR-0036、ADR-0060；`web/index.html`（由 Lead 加 script 标签）

## 背景

P8 的三部分（沙箱宿主 / 管理器与 `plugin_state` / 独立 source 存储与文件导入）此前都是
「未加载进入口」的原型：

1. 没有 `plugin-entry.js`：页面不加载任何插件脚本，`runtime-boot.js` 的
   `capabilities.plugins` 仍是 `false`；
2. `PluginManager` 的卡片 UI 没有真正的权限确认（默认 `confirmInstall: () => true`），
   安装文件按钮在未选文件时会抛 `TypeError`，错误只写进 `lastError` 而不显示；
3. `restore()` 从 `plugin_state` 读出 `enabled` 后把它丢掉，刷新后已启用插件显示为未启用；
4. `validateManifest` 与契约 `contracts/plugin-manifest.schema.json` 有若干偏差
   （`name`/`id` 类型与长度、`network`/`storage` 内部未知字段、域名/方法数量与去重）；
5. 没有浏览器用例证明真实入口（`web/index.html` + 真实存储栈）下能安装、启用、
   刷新恢复、卸载，并确认不遮挡/不破坏既有 UI。

本 ADR 把原型接成正式入口：只新增/收紧插件目录内的实现，不动 `index.html`、`app.js`、
`runtime/`、`server/`、`web/ai/` 与中心文档。

## 决策

### 1. 入口脚本与加载顺序

新增 `web/plugins/plugin-entry.js`（经典脚本 + IIFE，`file://` 可用）。Lead 在
`web/index.html` 的 `</body>` 之前（`store-mode.js` 与 remote-auth 条件块之后）按顺序加：

```html
<script src="plugins/plugin-source-store.js"></script>
<script src="plugins/plugin-host.js"></script>
<script src="plugins/plugin-manager.js"></script>
<script src="plugins/plugin-entry.js"></script>
```

- `plugin-entry.js` 必须在 `runtime-boot.js` 之后（读 `window.Store` /
  `window.__isekaiRuntime`），推荐在 `app.js` 之后（`window.__isekai` 会话钩子已就绪）。
- 入口在 `DOMContentLoaded` 后自动启动（已在 body 末尾则立即启动），重复加载有幂等保护。
- **index.html 不需要任何预置 DOM/CSS**：`plugin-entry.js` 自己创建面板、确认框、提示，
  并注入一段全部以 `#isekai-plugin-*` 作用域限定的 `<style>`。
- 浏览器测试 `tools/test_plugin_entry.mjs` 会在运行时复制当前 `web/index.html` 到
  `_tmp/p8-plugin-entry/real-entry/`，加 `<base href>`（让相对资源指回 `web/`）并在
  `</body>` 前注入同样的四个标签（若 index.html 已有则不重复插入），因此现在即可验证
  真实入口，Lead 接入后同一用例自动变成「真实入口带真实标签」的验证。

### 2. 自挂载 UI 与位置

入口 DOM 全部由 `plugin-entry.js` 创建并挂在 `document.body`（不在 `#app` 内）：

- `#isekai-plugin-entry` 根；`#isekai-plugin-toggle` 按钮固定右上角、静音按钮左侧
  （`top:12px; right:56px`；静音按钮占 `right:12px` 宽 34px，两者不重叠；`z-index:60`）。
- `#isekai-plugin-panel` 面板固定右上角（`top:56px; right:12px`；宽
  `min(380px, 100vw - 24px)`；最大高 `calc(100vh - 72px)`，内部滚动），默认 `hidden`；
  `z-index:60` 低于 `remote-auth`（1000）、`store-migrate`（1001）、`fallback-banner`
  （1500）、`resource-missing`（2000），因此既有遮罩/兜底横幅仍在其上。
- 面板内：标题 + 关闭按钮、管理器容器 `#isekai-plugin-body`、宿主通知区
  `#isekai-plugin-host`、持久化提示 `#isekai-plugin-store-hint`。
- 位置取舍：页面没有「设置」屏；底部已有随内容滚动的 `play-footer` 与固定
  `fallback-banner`，固定底部按钮会遮住「继续/重开」或与兜底横幅打架；右上角静音按钮旁是
  既有固定控件位，因此入口按钮放在它左侧（不动现有布局、不加全局 padding）。测试断言
  480×900 下与 `#btn-mute` 不重叠、在视口内；面板展开只覆盖右上角一块，可随时关闭。
- 权限确认框 `#isekai-plugin-confirm`（`position:fixed; inset:0; z-index:80`）挂在 body；
  列出插件名/版本/ID/entry/apiVersion、权限含义、网络域名与方法、storage 配额、sandbox 与
  联网边界说明。聚焦「允许并安装」；取消/遮罩/Esc/关闭面板都解析为拒绝。
- 管理器卡片：`.plugin-card[data-plugin-id]`、`.plugin-status`（`已启用` / `未启用` /
  `错误：CODE`）、`.plugin-actions` 两个按钮（启用/禁用、卸载）；导入表单保持
  `input[data-role="manifest"]`、`input[data-role="code"]` 与「导入插件」按钮。
- 错误以 `.plugin-error[data-code]` 渲染在导入表单下方（含 `code`、`message` 与 manifest
  字段路径）；成功后清除；禁用/卸载会清掉宿主通知。

### 3. 状态与持久化接线

- `PluginSourceStore`：IndexedDB `isekai-plugin-sources`，安装时写入校验后的 manifest +
  code；卸载时删除；`plugin_state` 里不含 code（沿用 ADR-0036）。
- `plugin_state`：解析顺序 `window.Store.adapter`（StoreCompat，与 app 写入共用
  `expectedRevision`）→ `window.Store` 自身的 `load/savePluginState` → 兜底
  `window.__isekaiRuntime.store`；命名空间仍是 `isekai.plugin-manager`，由
  `PluginManager.save/restore` 使用。
- 安装：`validateManifest` → 重复检查 → `confirmInstall` 权限确认 → sourceStore.put →
  `plugin_state` 保存 → 渲染；任一步失败都不落半截状态（确认前失败不写任何存储）。
- 刷新恢复：`restore()` 重建列表、按 id 从 source store 取 code；`enabled:true` 的插件在
  列表重建后自动 `enable()`（`autoResume`，默认开启；`plugin-entry` 显式传 `true`）。
  单个插件恢复失败只记录该插件 `error` 与 `lastError`，不阻断其它插件，也不阻断游戏。
  每次 `enable()` 成功后仍回写 `plugin_state`，所以「启用的插件刷新后仍在运行」与持久化
  一致。
- 持久化边界：`file://` 默认 v4（BrowserSqliteStore/IndexedDB）、可用的 local store、
  已登录的 remote 会真正落盘 `plugin_state`；`?store=v1`、`?dualwrite=1`、local 回退 v1、
  云端未登录时索引只在内存里——这是 v1 legacy bridge 没有 `plugin_state` 持久化的既有
  事实。面板底部会在这些模式下显示明确提示（`#isekai-plugin-store-hint`），不假装已持久化；
  提示在 `restore()` 之后重算一次（打开失败的 `fellBack` 或读取索引失败都纳入），避免挂载时
  「尚未尝试打开 store」的乐观判断漏报。

### 4. 宿主能力与安全边界

- 插件仍是 `sandbox="allow-scripts"` iframe（opaque origin / `null`），nonce 握手与
  `event.source`/origin/pluginId 校验不变；`allow` 为空。
- 权限每次调用都按 manifest 检查；未新增任何绕过 permissions 的方法或消息类型。
- 入口给 `PluginHost` 的 context：来自 `window.__isekaiRuntime.toJSON()` 的
  mode/apiVersion/clientVersion/capabilities，显式覆盖 `plugins:true`、`ai:false`；
  入口启动时把 runtime 对象的 `capabilities.plugins` 置 true（runtime-boot 在插件脚本
  未加载时仍保持 false），`ai` 保持 false。
- `session.get`：只返回当前一世脱敏摘要
  `{active, world, rootId, year, eventsPlayed, finished, attrs, hasSavedRun}`，来源是
  `app.js` 只读 e2e 钩子 `window.__isekai`；不含存档对象、账号、token、cookie、
  localStorage。未开局时 `active:false`。
- `history.list`：当前一世 `session.history` 的分页摘要
  `{items:[{index, year, eventId, content(≤500), delta(≤200)}], total, offset, limit}`
  （`offset≥0`、`limit` 1..100 默认 20）；不含账号字段；不暴露历史人生库内容。
- `net.request` 仍由宿主代理 + manifest 声明的精确 HTTPS origin 与 GET/POST 白名单、
  请求 256 KiB / 响应 1 MiB / 10s 限制；`fetchImpl` 用页面自己的 `window.fetch`。
  测试中未声明 origin 的请求在校验阶段即返回 `PLUGIN_NETWORK_DENIED`（不发真实请求）。
- **不开放 AI**：`web/ai/` 不被 `plugin-entry.js` 加载或引用；插件 context 与 runtime
  都是 `ai:false`；`PluginHost` 也没有 AI 方法（ADR-0003 / ADR-0060）。
- `PluginHost.validateManifest` 与 `contracts/plugin-manifest.schema.json` 对齐：
  `id/name/version/entry` 必须是正确类型的字符串（name 1..128、entry ≤256），
  `network`/`storage` 必须是对象且无未知字段，domains ≤32 且去重，methods ≤2 且去重，
  quota 为 0..10 MiB 的整数；`contracts/examples` 的正反例纳入 `test_plugin_manifest`。
- `PluginHost` 构造 `srcdoc` 时把插件源码里的 `</script` 转义为 `<\/script>`，避免源码
  提前终止内联脚本；`test_plugin_host` 用含 `'</script>'` 的插件验证。

### 5. 管理器健壮性修正

- 未选文件/只选一个文件时 `installFromFiles` 先过滤空项并抛出
  `VALIDATION_FAILED: select one manifest .json and one .js file`（原先对 `undefined`
  取 `.name` 会抛 `TypeError`）。
- 坏 JSON、坏 manifest、权限拒绝、重复安装、source/state 写入失败、启用/卸载失败都写入
  `lastError` 并在 UI 显示；`lastError.errors` 保留 manifest 字段路径。
- `enable()` 失败路径会 `stop()` 已启动的 host 再清空，避免 `savePluginState` 失败时泄漏
  iframe；错误同时写入 `plugin.error`、`lastError`，并尽量持久化 disabled 状态。
- `ui.notify` 改为每个插件一个 `.plugin-notice[data-plugin-id]` 节点（原原型共用一个节点，
  多插件互相覆盖）；`disable()/uninstall()` 只清掉该插件自己的通知。
  `hostContainer` 与管理器容器分离，避免 `render()` 清空 `innerHTML` 误删正在运行的
  iframe/通知。

### 6. 测试

新增 `tools/test_plugin_entry.mjs`（两段）：

1. **entry harness**（`_tmp/p8-plugin-entry/entry-harness.html`）：加载真实存储栈
   （`store.js` + `runtime/store-default.js` + `BrowserSqliteStore` 链 + StoreCompat +
   Legacy/DualWrite + `runtime-boot.js`）与四个插件脚本，外加 `window.__isekai` 会话替身。
   覆盖：自动挂载且面板默认关闭、`stateStore` 来自 `window.Store.adapter`、
   `persistence.persistent=true`；坏 manifest（`VALIDATION_FAILED`，含 `/id`、`/permissions`
   且不弹确认框）与坏 JSON 不安装；权限确认框内容与焦点、取消后 `PERMISSION_DENIED`
   且 source/`plugin_state` 均为空；批准后卡片「未启用」、`plugin_state` 不含 code、
   source 含 code；启用后 iframe 只有 `allow-scripts`，插件拿到 `ctx`/`session`/`history`/
   `storage`/`ui.notify`，未声明 origin 得到 `PLUGIN_NETWORK_DENIED`，`ai:false`；
   禁用后 iframe 与通知清除、`enabled:false` 落盘；重新启用后刷新，卡片/代码/启用状态
   自动恢复并再次运行；卸载后 source、`plugin_state`、iframe/通知全清，刷新仍为空；
   最后用 `?store=v1` 打开同一 harness，确认 `persistence.persistent=false`、面板显示
   `?store=v1` 提示、v4 的插件索引不会串进 v1 路径。
2. **真实入口**（`_tmp/p8-plugin-entry/real-entry/index.html` 为当前 `index.html` 副本 +
   注入的四个标签）：自动挂载在 `body`、不在 `#app` 内、不与 `#btn-mute` 重叠且在
   480×900 视口内、面板默认隐藏；`stateStore` 存在、`persistence.persistent=true`、
   `restoreError=null`、`window.__isekai` 与主菜单仍在；通过真实 UI 安装+启用插件，插件
   在真实页面拿到 `runtime.getContext`（`plugins:true`、`ai:false`）与未开局
   `session.get`；关闭面板后主菜单→选世界→返回仍正常；再开一世（进世界→属性→天赋→
   游玩），禁用/重新启用插件验证 `session.get` 返回 `active:true`、`world:"magic"`、
   `eventsPlayed≥1`、数值化 `attrs` 副本与 `hasSavedRun:true`；刷新后插件自动恢复运行；
  卸载后刷新仍为空；全程无 `pageerror`/`console.error`。
   Phase B 会输出 `indexHasPluginTags`（当前 `index.html` 是否已有四个标签）；接入后可设
   `PLUGIN_ENTRY_REQUIRE_INDEX=1` 让缺少标签直接失败。

既有测试保留并扩充：

- `test_plugin_manifest.mjs`：增加契约示例与类型/长度/嵌套对象/重复/上限反例；
- `test_plugin_host.mjs`：增加插件源码含 `</script>` 的加载验证；
- `test_plugin_manager.mjs`：增加 `autoResume`（恢复启用 / `autoResume:false` 不启动）、
  无文件/坏 JSON 导入错误、`lastError.errors` 路径；
- `test_plugin_manager_ui.mjs`、`test_plugin_source.mjs`：原样通过。

## 证据

```text
node tools/test_plugin_manifest.mjs     PLUGIN MANIFEST TEST PASS
node tools/test_plugin_host.mjs         PLUGIN HOST TEST PASS
node tools/test_plugin_manager.mjs      PLUGIN MANAGER TEST PASS
node tools/test_plugin_manager_ui.mjs   PLUGIN MANAGER UI TEST PASS
node tools/test_plugin_source.mjs       PLUGIN SOURCE STORE TEST PASS
node tools/test_plugin_entry.mjs        PLUGIN ENTRY HARNESS PASS
                                         PLUGIN ENTRY REAL PAGE PASS
                                         PLUGIN ENTRY TEST PASS
```

`test_plugin_entry` 同时输出：
- harness：权限确认框焦点在「允许并安装」，取消后 source 数 0、`plugin_state` 为 null；
  启用后 `payload.ctx.capabilities = {plugins:true, ai:false}`、`netDenied:
  PLUGIN_NETWORK_DENIED`、notice 为「示例插件已就绪」；
- 真实入口：480×900 下 toggle 矩形 `left:370,right:424,top:12,bottom:43`，mute
  `left:434,right:468,top:12,bottom:46`，`overlap:false`；`storeOpen:true`、
  `stateStore:true`、`persistence:{persistent:true}`、`runtimePlugins:true`；
  真实开一世后 `session.get` 返回 `{active:true, world:"magic", rootId:1000001,
  year:1, eventsPlayed:1, finished:false, attrs:{str:8, ...}, hasSavedRun:true}`；
  各段 `errors: []`。
- 当前 `web/index.html` 尚未含插件标签（Phase B 输出 `indexHasPluginTags:false`，
  由测试副本注入后通过）；Lead 接入后该字段应变为 `true`，此时可设
  `PLUGIN_ENTRY_REQUIRE_INDEX=1` 让缺少标签直接失败（已验证当前严格模式会按预期报错）。

（以上为本机 2026-12-14 在 Windows + Chrome + `D:\dshWork\_tmp\e2e` 的 puppeteer-core 跑出；
`test_plugin_entry` 的 Phase B 依赖当前 `web/index.html` 能正常启动，最终整合后应在 Lead
合并完 app 拆分/存储默认值改动后再跑一次。）

## 未做与遗留风险

- **签名/来源校验未做**：插件是本地文件导入，安装前只有 manifest 校验与用户确认；
  不验证作者、hash、签名或发布源。提示文案已明说「请只安装你信任的插件源码」。
  源码/`plugin_state` 都存于本浏览器 origin 的存储；能改本机 IndexedDB 的人也能改源码，
  但宿主始终按持久化的已确认 manifest 授权，不会因 source manifest 被改而提权。
- **崩溃隔离有限**：sandbox iframe 隔离 DOM/JS/存储访问，但没有崩溃检测、自动重启、
  连续崩溃禁用（设计里的 3 次）；iframe 与宿主同浏览器进程模型，会共享 CPU/内存压力，
  没有资源上限。
- **消息/请求限制未补齐**：无 30s 通用请求超时、无 `cancel`、无消息频率上限
  （设计 30/min，网络 10/min）与单条消息 256 KiB 上限；`postMessage` 负载不受限。
  网络请求的 256 KiB / 1 MiB / 10s 限制与握手 10s 超时已实现。
- **`ui.register` 只回执**：返回 `{ok:true, slot}`，不真正渲染插件 UI slot；当前可见的
  只有 `ui.notify` 通知文本。插件若需要自定义界面，目前只能通过展示文本或宿主后续扩展。
- **插件 `storage` 不持久化**：`PluginHost` 的 storage 是 host 实例内存 Map，
  禁用/刷新即失；与「插件索引 `plugin_state`」是两回事。设计里按 pluginId 持久化的
  plugin storage 尚未实现。
- **网络代理**：`fetchImpl` 是页面自己的 `fetch`，真实端点是否可用取决于目标站 CORS；
  当前只返回 `{status, body}`（没有响应头白名单）；`fetch` 自动跟随重定向，未显式校验
  重定向后的 origin（跨域响应会被 CORS 拦住，但请求可能已发出）。真实外部端点未随仓库
  提供，不做联网冒烟。
- **`?store=v1` / `?dualwrite=1` / 回退 v1 / remote 未登录**：插件索引不跨刷新保留，
  面板会提示；这是 legacy bridge 没有 `plugin_state` 的既有边界。若产品要求这些模式也
  保留插件，需要先把 `plugin_state` 落到对应存储，而不是在插件层另开 localStorage 通道。
  这些模式里装过插件后源码可能留在 `PluginSourceStore` 而索引丢失；重装同 id 会覆盖，
  不构成残留安装。
- **不开放 AI**：`web/ai/` 未接入、`ai:false`；P11 第二部分若接入必须另立 ADR 并先过契约/
  权限边界。
- **其他**：插件源码大小/数量无额外上限（仅浏览器 IndexedDB 配额）；导入时不校验上传
  文件名与 `manifest.entry` 一致（入口只存 manifest 声明的 entry，不按文件名加载）；
  `runtime-boot.js` 仍写 `capabilities.plugins:false`，由本入口启动时置 true（`runtime/`
  不在本任务写入范围）；真实入口测试在 480×900 视口验证位置，未做广色域/超窄屏视觉矩阵。
