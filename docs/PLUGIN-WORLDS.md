# 插件世界与扩展平台（ADR-0125）—— M0–M5 现行契约

> 状态：**M0、M1、M2、M3、M4、M5 全部完成（2026-12-19）**。M0 固化契约/护栏；M1 交付 E5 `LocalCoreRuntime`/`StateView`（含 setup 视图）+ `play.js` 流程/呈现接入 + SDK 同源内核 bundle；**M2 交付**独立 `PluginLibrary`（IndexedDB/scope/ZIP 包校验/版本/权限/配额/storage）、`WorldDirectory`（core/content + 插件世界/动态世界卡/续玩缺失插件提示）与新扩展管理面板，并删除旧 `web/plugins/*` 与旧入口标签；**M3 交付** `SandboxWorldRuntime` + WRP v2 主机（opaque-origin iframe、握手/限额/限频/超时/checkpoint ack/宿主服务权限门）、standard/custom 舞台（`#screen-plugin-world`）、`activeRun.pluginRun` 启动/续玩/结算/人生流水、SDK alpha（`web/extensions/sdk/isekai-world-sdk.js`）与 `examples/plugins/` 两个示例包；**M4 交付** `contracts/declarative-world.schema.json`、包内 `worlds/*.json` 导入语义校验、`sdk.flow.createEventFlow()`、iframe 官方事件运行时、无 JS 示例“潮汐港”和标准天赋→属性→游玩→结算链路；**M5 交付** `slot-host.js` + 四个宿主锚点 + `ui/*.html` 小部件（权限门、CSP、握手、尺寸上限、失败降级）、世界/槽位双方心跳（2s × 3 次缺失 → `RUNTIME_CRASHED`，保留 iframe 与已确认 run，宿主只显示错误/重试）、代理网络严格拒绝重定向（`redirect:'error'`，不跟任何未经重新授权的一跳）、升级/回滚权限矩阵、终局 checkpoint 与随后 `recordLife` 失败时的可重试恢复，以及旧 EventPack 文档归档与旧平台残留清理。
> 本文是 ADR-0125 的落地契约/交接入口：引擎边界、manifest/package v2、WRP、plugin-run、默认限制、
> 旧插件退役清单与验收护栏都在这里对齐。决策背景见
> [ADR-0125](decisions/ADR-0125-plugin-world-runtime-and-ui-extension.md)。

## 1. 范围与术语

- **core/content 世界**：宿主引擎 `World/Session` 直接执行的官方/内容世界。永远由 `LocalCoreRuntime` 承载，行为、RNG、`EXPECTED_ENGINE_DIGEST` 与旧核心存档不变。
- **插件世界（plugin world）**：由 v2 插件包声明的世界，运行时在 `sandbox="allow-scripts"` 的不透明源 iframe 中。规范世界 id 只记 `px-...`，不伪装成宿主 payload。
- **三种交付形态共用同一轨道**：
- Scripted World：作者提供 `runtime`（JS），自定义逻辑和/或界面；M3 已支持 standard/custom。
- Declarative World：只提供 `data`（`worlds/*.json`），由官方 SDK 通用事件运行时执行，宿主标准 UI 渲染；M4 已接入。
- UI Slot：插件向宿主既有页面贡献独立 iframe 小部件（M5 已实现；`home.panel` / `world.afterList` / `play.sidebar` / `death.afterSummary`）。
- **flow**：`standard`（宿主驱动命令、渲染 `StateView`）或 `custom`（运行时在自绘舞台主动推进）。
- **uiMode**：`host`（宿主标准组件）或 `custom`（`#screen-plugin-world` 内的 iframe 舞台）。世界条目可声明四种组合，首版重点验收 `standard+host` 与 `custom+custom`。
- **安全底线**：第三方插件 JS 绝不在宿主主世界执行；不接触宿主 DOM、Cookie、`Store`、可信 `IsekaiCore`、登录凭据。宿主只信契约，snapshot/摘要/文本都按不可信数据处理。

## 2. M0 交付物

| 文件 | 作用 |
|---|---|
| `contracts/world-entry.schema.json` | 世界条目（runtime/data 恰好一个）、权限枚举、规范世界 id、包内路径、slot contribution |
| `contracts/plugin-manifest.schema.json` | **v2 manifest**（`apiVersion: 2`）；替代旧 v1，旧 `entry` 字段已移除 |
| `contracts/plugin-package.schema.json` | 校验/解包后写入 `PluginLibrary` 的不可变包描述符 |
| `contracts/world-runtime.schema.json` | `RuntimeResult` 根 + `StateView`/`RunContext`/`FinishSummary`/`RunSnapshot`/命令/错误定义 |
| `contracts/wrp-message.schema.json` | WRP v2 全部宿主↔运行时消息（含请求/应答约束） |
| `contracts/plugin-run.schema.json` | `activeRun.pluginRun` 的 checkpoint 记录 |
| `contracts/save-snapshot.schema.json` | `activeRun` 支持 null / engine（旧核心结构，`kind` 可省略或 `"engine"`）/ plugin 分支；`world` 不再限三世界 enum |
| `web/core/engine/runtime-contract.js` | E5/WRP 常量、错误码、消息类型、默认限制（经典脚本，`window.IsekaiRuntimeContract`） |
| `web/core/engine/runtime.js` | **M1 已落地**：`LocalCoreRuntime`（`start/restore/dispatch/serialize/dispose`，Promise 包装现有 `World/Session`）+ `StateView`/`FinishSummary` 映射（`window.IsekaiWorldRuntime`）；`raw` 仅宿主内部使用 |
| `web/extensions/sdk/isekai-engine-v1.js` + `kernel-manifest.json` | **M1 生成的 SDK 同源内核 bundle**（由 `tools/build_sdk_kernel.mjs` 从固定四文件生成；sha256/版本清单见 manifest；`window.IsekaiSDKKernel`） |
| `web/extensions/contract.js` | v2 manifest/package 常量、权限、MIME、路径规则、`pluginWorldId()` / `compareSemver()` 等纯函数 |
| `web/extensions/zip.js` | **M2**：防御性 ZIP 读取（stored/deflate、central/local 校验、路径/符号链接/加密/重复/大小/压缩比/CRC 限制、CRC32） |
| `web/extensions/package-loader.js` | **M2**：`parsePackage` / `validateManifest`（manifest v2 全量 JS 校验、MIME/引用检查、规范世界 id、SHA-256 包/文件哈希） |
| `web/extensions/library.js` | **M2**：`IsekaiPluginLibrary` — IndexedDB `isekai-plugin-library-v2`、scope 隔离、不可变包/文件、版本启用/切换/回滚、权限授权、插件 storage 配额、变更订阅 |
| `web/extensions/directory.js` | **M2**：`WorldDirectory`（core/content + enabled 插件世界、`isBuiltinLayout`、`randomCandidates`、`describeRun` 续玩缺失/禁用/不兼容诊断、订阅刷新） |
| `web/extensions/panel.js` | **M2**：新管理面板 `#isekai-extension-toggle` / `#isekai-extension-panel` / 权限确认 `#isekai-extension-confirm`；导入、启用/禁用、版本切换、卸载；替代旧 `web/plugins/plugin-entry.js` |
| `tools/test_extension_contracts.mjs` | 新契约正反例 + 常量一致性 + 旧 v1/旧 EventPack 拒绝 |
| `tools/test_m0_baseline.mjs` | 核心世界事件流 digest、旧核心 run 恢复、标准 UI DOM/文案护栏 |
| `tools/test_local_core_runtime.mjs` | **M1 一致性**：与旧 `Session` 同步驱动 magic/xiuxian，逐步比对 `StateView`/`serialize()`/终局摘要，并验证中局 restore、giveUp、错误码与 schema 合法性 |
| `tools/test_sdk_kernel.mjs` | **M1 SDK 内核**：bundle 不过期、manifest sha/字节数一致、隔离 window VM 中实跑 `IsekaiSDKKernel`/`LocalCoreRuntime` |
| `tools/test_plugin_package_library.mjs` | **M2**：ZIP/包/MIME/限制/压缩炸弹/路径穿越矩阵 + fake-indexeddb 下库持久化/scope/版本/权限/配额/storage + WorldDirectory 合并与续玩诊断；**M3** 同步断言 runtime 条目可进入、data 条目报 M4 |
| `tools/test_extensions_browser.mjs` | **M2 浏览器 E2E**：真实面板文件导入/权限确认/默认禁用/启用后世界页出现“插件”卡/刷新持久化/坏包拒绝/禁用/卸载/插件 run 的续玩提示；**M3** 断言改为 runtime 插件卡可进入、已启用插件 run 不再显示 M3 占位 |
| `web/extensions/protocol.js` | **M3**：WRP v2 纯校验器（信封/schema/命令/摘要/snapshot JSON 性/字节上限），宿主与测试共用；`window.IsekaiWRPProtocol` |
| `web/extensions/world-runtime-host.js` | **M3**：`SandboxWorldRuntime`（`sandbox="allow-scripts"` opaque-origin iframe + srcdoc 引导页加载同源内核/SDK/包内 runtime；握手/请求-响应/source/nonce/schema/限长/限频/超时/checkpoint 背压+落盘 ack/run.finish critical/run.exit 确认/`runtime.dispose`；host.storage/net/notify/metaSummary/talentPool/bondTalentIds 权限门）；`window.IsekaiSandboxWorldRuntime(Factory)` |
| `web/extensions/launch-service.js` | **M3**：`IsekaiWorldLaunchService` —— 按目录条目 `kind` 构造 `LocalCoreRuntime` 或 `SandboxWorldRuntime`（读取不可变包文件、权限交集、脱敏 host services、baseUrl/mount） |
| `web/extensions/sdk/isekai-world-sdk.js` | **M3**：官方 SDK alpha `window.IsekaiWorldSDK`（沙箱内）：`defineWorld` standard/custom、WRP 客户端、`ctx.run.update/checkpoint/finish/exit`、`ctx.host.*`、`sdk.engine/runtime`（同源内核副本）、`sdk.flow/ui` 辅助；Declarative `sdk.flow.createEventFlow` 属 M4 |
| `web/app/play.js` + `web/index.html` + `web/style.css` | **M3**：插件世界启动/续玩/游玩/结算控制器（standard 复用宿主页面；custom 进入 `#screen-plugin-world` 自绘舞台；返回/放弃/通知/错误重试均为宿主外壳） |
| `examples/plugins/clockwork-standard/` / `examples/plugins/lantern-inn-custom/` | **M3**：可打包示例（standard+host 状态机复用宿主 UI / custom+custom 自绘 DOM 与主动 checkpoint）；`examples/plugins/README.md` 说明打包方式 |
| `tools/test_plugin_world_runtime.mjs` | **M3 fast**：协议正反例 + VM 环回跑真实 SDK/示例（握手、两种 flow、checkpoint ack/背压、finish/exit、权限矩阵、限额/限频/超时、伪造消息、pluginRun/life 纯函数） |
| `tools/test_plugin_world_browser.mjs` | **M3 full**：真实 Chrome 导入 examples 包 → standard/custom 游玩 → 每步保存 → 刷新续玩恢复同一快照 → 结算写人生流水清 run → 禁用/卸载保留 run 并可重装恢复 → 沙箱隔离断言 |
| `contracts/declarative-world.schema.json` + valid example | **M4**：`worlds/*.json` v1 字段边界；root/事件引用、属性资源、HUD、天赋和可玩性由 package-loader做业务语义校验 |
| `web/extensions/package-loader.js`（M4 扩展） | **M4**：声明式包 JSON 解码与语义拒绝矩阵（重复 id、未知 pid/jump/choice、无 root、未声明效果 key、资源/属性冲突、超限文本） |
| `web/extensions/sdk/isekai-world-sdk.js`（M4 扩展） | **M4**：`sdk.flow.createEventFlow()` / `defineDeclarativeWorld()`；在 iframe 内把对象事件表转成同源内核紧凑行，驱动官方 World/Session并输出标准 StateView |
| `examples/plugins/tidal-harbor-declarative/` | **M4**：纯 JSON示例“潮汐港”，无 runtime JS，演示 attributes/resources/property/hud、选项、jump、自定义结局 reason和天赋池 |
| `tools/test_declarative_world.mjs` | **M4 fast**：ZIP/package validation、无 author JS bootstrap、标准 setup、事件选择/jump/terminal、snapshot restore |
| `tools/test_declarative_world_browser.mjs` | **M4 full**：真实 Chrome导入启用 → 宿主天赋/属性页 → SDK Session游玩 → checkpoint → 刷新续玩 → terminal/life record → activeRun cleared |
| `web/extensions/slot-host.js` | **M5**：`IsekaiSlotHost` — enabled + `ui:slots` 插件的 `ui/*.html` 各挂一个 opaque-origin 沙箱 iframe；宿主锚点/几何/CSP 注入，`runtime.init/ready`、`slot.metrics` 高度夹取、`host.storage.get/set`（按 pluginId 隔离）、`host.notify`、有限 network 门、限长/限频/握手与请求超时/心跳，失败只降级该槽位为占位符；SDK 自动握手供纯 HTML 小部件使用 |
| `examples/plugins/lantern-inn-custom/ui/` | **M5**：`inn-corner.html`、`inn-sidebar.html` 纯 HTML 小部件，读取插件 storage 的 `innCorner`，演示 `home.panel` 与 `play.sidebar` |
| `tools/test_slot_host.mjs` | **M5 fast**：SlotHost/src 文档硬化、贡献门控、真实 SDK 握手/尺寸/存储/通知/网络门/拒绝 checkpoint/心跳降级与握手超时、槽位单点失败隔离、锚点重解析与稳定刷新、世界运行时心跳、网络 `redirect:'error'` |
| `contracts/examples/*` | 新契约 valid/invalid 样例（contract-check 逐条校验） |

`node tools/contract-check.mjs --all` 是 JSON Schema 规范校验；`test_extension_contracts.mjs` 额外锁定字节上限、
规范 id 算法、禁止旧协议消息，以及“旧 `test_plugin_*.mjs` 已退役”。M3 起 envelope type pattern
（含 camelCase 段以支持 `host.metaSummary` / `host.talentPool` / `host.bondTalentIds`）与冻结的 WRP
词汇表由 contract-check 业务阶段交叉核对。

## 3. 引擎契约（E5：WorldRuntime / StateView）

### 3.1 `WorldRuntime` 接口

所有世界共用同一异步接口；异步边界只在一次玩家操作/存档/结束，不在每个同步引擎钩子里 await。

| 成员 | 形态 | 说明 |
|---|---|---|
| `start(options)` | `Promise<RuntimeResult>` | 开一局；`options.seed` 必填，`options.context?` 为脱敏 `RunContext` |
| `restore(run, options)` | `Promise<RuntimeResult>` | 用 `activeRun` 恢复；插件世界由 `pluginRun.snapshot/summary` 恢复，失败保留 run 并报可读错误 |
| `dispatch(command)` | `Promise<RuntimeResult>` | 玩家命令：`choose` / `proceed` / `giveUp` / `setup` / `custom`（schema 见 `runtimeCommand`） |
| `serialize()` | `Promise<RunSnapshot>` | 返回可 `JSON.parse(JSON.stringify())` 的宿主 checkpoint 数据（≤ 512 KiB） |
| `dispose()` | `Promise<void>` | 释放本地状态/iframe；不删除已保存的 run |

`RuntimeResult = { view: StateView, terminal?: FinishSummary, snapshot?: RunSnapshot, raw?: object }`。
`raw` **仅限宿主内部 `LocalCoreRuntime` 使用**，不跨 WRP、不交给插件。WRP 的 `runtime.result` 只允许 `view/snapshot/terminal/summary`。

`RunContext`（M4 起可选宿主能力桥接，当前只固化形状）可包含 `locale`、`themeTokens`、`host.metaSummary`、
`host.talentPool`、`host.bondTalentIds`；未声明/未授权时字段不出现，授权与否由 manifest 权限 + 用户确认决定。

### 3.2 `StateView`

`StateView` 是宿主标准呈现层唯一数据源（完整 schema 在 `world-runtime.schema.json#/definitions/stateView`）：

```text
{
  phase: "setup" | "playing" | "ended" | "error",
  world: { id, name }, year, eventsPlayed, finished, reason,
  attrs: [{ key, label, value, initial?, min?, max?, generic? }],
  resources: [{ key, label, value, initial?, min?, max? }],
  hud?: { attrs?: [...keys], resources?: [...keys] },
  log: [{ seq?, year?, eventId?, content, delta?, current?, choices?: [{id,label,yes?}] }],
  controls: { canProceed, choices: [{id,label,yes?}], canGiveUp },
  setup?: {
    step: "talents" | "attrs" | "custom", statusText?,
    talents?: { shown, chosenIds, canSubmit, canRefresh?, canSelectAll? },
    attrs?: { points, rows, chosenTalents?, canRoll?, canSubmit? },
    custom?: {...}
  },
  uiMode: "host" | "custom",
  error?: { code, message }
}
```

约束：`finished === true` 当且仅当 `phase === "ended"`；`terminal` 只允许出现在 ended 视图且 `terminal.worldId === view.world.id`；
`log` 最多 1000 条、当前日志最多一条 `current:true`；`log.choices` 与 `controls.choices` 用同一 `choiceView`。
`StateView.setup` 的 talents/attrs 形状直接对应宿主现有天赋/属性 Preact 组件的 props（视图化后组件不再读 `Session`）。
自定义 `uiMode:"custom"` 时宿主只用 `phase/terminal/RunSnapshot`，可玩区域交给 iframe。

### 3.3 `LocalCoreRuntime` 映射与兼容要求

M1 实现 `LocalCoreRuntime`，内部继续同步调用现有 `World/Session`，对外返回 Promise：

| WorldRuntime | 现有引擎映射（行为不变） |
|---|---|
| `start(options)` | `await IsekaiMechanicsLoader.ensureForPayload(payload)` → `new World(payload)` → `new Session(world, {talents}, seed)` → `session.start(rootId)` → `toView(session)` |
| `restore(run, options)` | 按 `run.world` 找 core/content payload → 载入机制脚本 → 新建 `World/Session` → `AppRunState.restoreSession(session, run)`（失败不清 run，由控制器决定） |
| `dispatch(command)` | `choose(yes)` / `proceed()` / `giveUp`（`session.finish` + 结束流程）/ `setup`（映射天赋/属性操作）→ 返回新 `RuntimeResult` |
| `serialize()` | `session.toRunState(worldKey, rootId)`，保持旧 `{world,rootId,seed,save,extras}` 精确形状（不带 `kind`） |
| `dispose()` | 释放引用；不触碰存档 |

`StateView.attrs/resources` 由 `session.attrDefs/resourceDefs/attrs/resources/hud` 映射；`log` 由 `session.history/current` 映射；
`terminal` 由 `AppRunState.lifeRecord` 同源信息生成。`Session`/`World` 的规则、RNG、存档序列化不改；内置/内容世界行为以
`EXPECTED_ENGINE_DIGEST`、`EXPECTED_XIUXIAN_DIGEST`、`EXPECTED_META_DIGEST` 与 `test_m0_baseline.mjs` 的事件流 digest 为护栏。

**Cell / UI 兼容要求**（M1 必须保持）：

- 天赋页：`#screen-talents`、`#talent-status`、`#talent-list .talent-card[data-talent-id][data-rarity]`、`#btn-talent-reroll`、`#btn-talent-all`、`#btn-talent-submit`、`#btn-talent-back`；文案「选择天赋」「确认选择」等不变。
- 属性页：`#screen-attrs`、`#points`、`#attr-list .attr-row[data-k]`、`button[data-d="-1"|"1"]`、`[data-val]`、`#talent-preview .talent-card[data-talent-id][data-rarity]`（已选天赋复用天赋选择的稀有度卡美术，只展示不可交互；空前缀用 `.talent-chip` 占位）、`#btn-roll`、`#btn-attrs-ok`、`#btn-attrs-back`；`#btn-attrs-ok` 在 `#points > 0` 时禁用，属性点全部分配完才可进入；文案「属性分配」「进入转生」「随机分配」等不变。
- 游玩页：`#screen-play`、`.age-line`、`#hud .cell.attr-<key>` / `.cell.resource-<key>`、`#log`、`#btn-proceed`、`#btn-giveup`；文案「继续」「重开」不变；`#log` 仍由 SimpleBar/命令式行卡管理（组件只更新外壳与 HUD）。
- 结算页：`#screen-death`、`#death-summary`、`#death-share-status`、`#btn-share`、`#btn-again`；文案「这一世结束了」「再次转生」等不变。
- 世界/主页：`#screen-world .world-panel`、`.world-card[data-world]`、`#btn-resume`；主菜单「继续上一世」标签规则不变（插件世界增补见 §4.5）。
- 组件全部继续走 `StateView` props / `update`，保留无 Preact 回退；所有 DOM id/class/aria/data-* 与可见文案由 `test_m0_baseline.mjs` 与既有浏览器 E2E 锁定。

### 3.4 SDK 分发方式（M0 拍板；M1 已落地内核 bundle）

- 官方 SDK **只以宿主同源静态经典脚本**形式分发，目录 `web/extensions/sdk/`（`minSdkVersion` 语义化版本校验；当前 `sdkVersion = "2.0.0"`）。**M1 已生成内核复用包**：`tools/build_sdk_kernel.mjs` 把固定四文件（`engine-core.js`/`engine-entry.js`/`runtime-contract.js`/`runtime.js`）拼成 `isekai-engine-v1.js`，并写 `kernel-manifest.json`（`kernelVersion:1`、`format:"isekai-sdk-kernel"`、逐文件/整包 SHA-256、`bundleBytes`）。运行 `node tools/build_sdk_kernel.mjs --check` 或 `tools/test_sdk_kernel.mjs` 校验未过期；改任何固定源文件后必须重跑生成器。bundle 暴露 `window.IsekaiSDKKernel = { format, manifestVersion, kernelVersion, sdkVersion, apiVersion, engine, runtime, contract }`（冻结）。
- 兼容规则：`apiVersion` 是插件/WRP 协议主版本（当前 2）；`sdkVersion` 是官方 SDK 语义化版本（当前 2.0.0）；`kernelVersion` 只在内核复用接口/适配层发生不兼容变化时递增；引擎规则/算法修复不改变接口时保持内核版本，但 bundle hash 会更新。宿主对声明了 `minApiVersion`/`minSdkVersion` 的世界做兼容校验，不满足时目录标记不可用且不启动。
- 插件世界 iframe 由宿主编排的 `srcdoc` 引导页创建，`sandbox="allow-scripts"`（**不透明源**，不加 `allow-same-origin`、`allow-popups`、`allow-forms`、`allow-top-navigation`）；引导页通过绝对同源 URL 的 `<script src>` 加载官方 SDK，再加载宿主注入的包内 runtime 代码。宿主主世界绝不 `<script>`/`import`/`eval` 插件内容；`world.json` 等数据只作为 JSON 交给 iframe 内 SDK 解析，宿主不 `eval`。
- SDK 是官方内核的沙箱副本入口（`IsekaiWorldSDK`：`defineWorld` / `sdk.engine` / `sdk.flow` / `sdk.ui` 及 WRP 适配），其同步钩子/机制注册只存在于 iframe 内；**宿主实例永远不交给插件**。M3 alpha 已交付：引导页按顺序加载同源内核 bundle、`isekai-world-sdk.js` 与包内 runtime，再调用 `__boot(config)` 开始握手；standard 的 `onCommand(command, ctx)` 返回 `{view, snapshot?, terminal?, summary?}`，custom 的 `mount(root, ctx)` 自绘 DOM 并用 `ctx.run.update/checkpoint/finish/exit` 主动推进；`ctx.host.*` 只在权限放行时可用。Declarative World共用的 `sdk.flow.createEventFlow(world.json)` 已在 M4交付；宿主只传校验后的 JSON，作者代码不进入主世界。
- `apiVersion`（插件/协议）与 `sdkVersion`（官方 SDK）分开版本化：宿主记录包/世界要求的 `minApiVersion`/`minSdkVersion`，不满足时目录标记不可用且不启动。

## 4. 扩展契约（v2）

### 4.1 manifest v2

文件 `contracts/plugin-manifest.schema.json` 根约束（旧 v1 不再接受）：

- 必填：`format: "isekai-plugin"`、`apiVersion: 2`、`id`、`name`、`version`（SemVer）、`permissions`。
- 可选：`description`、`minSdkVersion`、`network {domains, methods?}`、`storage {quotaBytes?}`、`worlds[1..32]`、`ui[1..32]`。
- `permissions` 枚举：`read:session`、`read:history`、`write:ui`、`storage`、`network`、`content:events`（保留位，首版不授予任何旧 EventPack 通道）、`content:worlds`、`world:runtime`、`ui:slots`。
- 一致性（schema allOf + business）：`storage` ↔ `storage` 权限、`network` ↔ `network` 权限、`worlds` 非空 ↔ `content:worlds`、任一 `runtime` 世界 ↔ `world:runtime`、`ui` 非空 ↔ `ui:slots`。
- 世界条目字段：`id`（包内局部 id）、`name`、`description?`、`icon?`（`assets/*.png|jpg|jpeg|webp|gif`）、`runtime?`（`runtime/*.js`）、`data?`（`worlds/*.json`）、`flow?`、`uiMode?`、`minSdkVersion?`、`minApiVersion?`、`randomSelectable?`、`order?`。
- **`runtime` 与 `data` 恰好一个**；`data` 世界只能 `flow:"standard"` + `uiMode:"host"`（缺省即该值）。
- 包内路径统一 POSIX 相对路径：无前导 `/`、无 `.`/`..` 段、无反斜杠、无空段、无尾随 `/`，≤200 字符；允许字符集见 `world-entry.schema.json#/definitions/packagePath`。
- **规范世界 id**：`px-<hash8>-<localWorldId 截断到 52 字符>`，总长 ≤64；`hash8` = `SHA-256(UTF-8 pluginId)` 的前 8 位小写十六进制；由 `IsekaiExtensionContract.pluginWorldId(pluginId, localId)` 计算。显示名不参与身份；同插件截断后碰撞在导入校验拒绝。

### 4.2 插件包 v2（`plugin-package.schema.json`）

- 单文件 ZIP（`.isekai-plugin` / `.zip`），根目录必须有 `manifest.json`。导入在内存校验/解压，产出不可变 `PluginPackageDescriptor`：
  `{ format:"isekai-plugin-package", formatVersion:1, apiVersion:2, manifest, files:[{path, bytes, sha256, mime}], packageBytes, totalBytes, packageSha256 }`。
- `files` 按路径唯一、包含 `manifest.json`；所有 manifest 引用的 `runtime/data/icon/ui.entry` 必须存在，MIME 必须与扩展名匹配。
- 允许扩展名/MIME：`.json`→`application/json`、`.js`→`text/javascript`、`.html`→`text/html`（**仅允许 `ui/*.html`**，用于 M5 slot 小部件；其他位置 HTML 拒绝）、`.css`→`text/css`、`.png`→`image/png`、`.jpg/.jpeg`→`image/jpeg`、`.webp`→`image/webp`、`.gif`→`image/gif`、`.mp3`→`audio/mpeg`、`.ogg`→`audio/ogg`、`.wav`→`audio/wav`、`.webm`→`audio/webm`。
- 拒绝：`..`/绝对路径/符号链接/重复条目/超限文件/未知 MIME/超压缩比/损坏 ZIP/包 hash 不符；包本体不入存档，不跨设备同步。

### 4.3 PluginLibrary 与 scope（M2）

- **M2 已落地** `web/extensions/library.js`：独立 IndexedDB `isekai-plugin-library-v2`（object stores `packages`/`plugins`；不复用旧 `isekai-plugin-sources`、不读写 `plugin_state` 的旧插件记录、不迁移旧数据）。`PluginLibrary.resolveScope(runtime, remoteStore)` 解析 `local` / `remote:<guestId|displayName>`，hosted 未登录返回 `null`（面板提示先登录，不落 guest 库）。
- scope 沿用账号/模式规则：local = `local`；hosted 已登录 = 账号 scope（如 `remote:<accountId>`），未登录不落 guest 插件库；切换账号不串库。
- 库中按 `scope + pluginId + version` 不可变保存包与文件（文件 blobs 为 ArrayBuffer）；启用状态/启用版本/世界目录元数据/权限授权/插件全局 storage/兼容版本独立于存档。`install` 默认**禁用**，同版本不同 hash 报 `PLUGIN_PACKAGE_CONFLICT`；新版本安装不静默切换 activeVersion，`activate`/`enable(version)` 原子切换，可回滚；`enable` 要求 manifest 声明的全部权限已授权（授权是声明的子集）；`uninstall(version?)` 保留其他版本，删空后移除插件记录。storage 按 manifest quota（缺省 1 MiB）计量并拒绝超限。
- 运行快照属于每份存档 `activeRun`（见 §4.7）；人生流水属于 `lives`。禁用/卸载不自动清 `activeRun`。

### 4.4 WorldDirectory 与启动路径（M2）

- **M2 已落地** `web/extensions/directory.js`：`window.IsekaiWorldDirectoryFactory.create({content, library})` 生成实例，app 把就绪实例挂到 `window.IsekaiWorldDirectory`；合并 `IsekaiContent` 的 core 条目与 `PluginLibrary` 的**已启用**插件世界。条目带 `kind`、`runtimeKind`、`flow`、`uiMode`、显示名/描述/排序/`randomSelectable`/`playable`/`available`/`unavailableReason`/`badge`。仅 core/content 时保持原版 2×2 世界布局；出现插件世界后切换动态网格，插件卡带“插件”徽标。**M3/M4 起 runtime 与 declarative 插件世界均可启动/续玩**：声明了 `runtime/*.js` 的条目加载作者运行时；只声明 `data` 的 Declarative World 不加载任何作者 JS，由宿主把校验后的 JSON交给官方 SDK通用事件运行时。两类条目都按包内容标记 playable/available并可加入随机候选，点击卡片经 `WorldLaunchService`构造 `SandboxWorldRuntime`。
- `WorldScreen`（`app-shell.js`）从目录渲染世界卡；app 订阅目录变化后重绘世界页、重绑世界卡并刷新续玩入口；`bindWorldCards` 幂等防重复监听。
- `WorldDirectory.describeRun(run)` 给出续玩诊断：core 未知/不可用不显示；插件 run 的 `pluginRun.pluginId/pluginVersion/apiVersion` 会分别报 `PLUGIN_NOT_INSTALLED`（未安装）/`PLUGIN_DISABLED`（已禁用）/`PLUGIN_VERSION_INCOMPATIBLE`（缺少该版本）/`PLUGIN_API_INCOMPATIBLE`/`SDK_VERSION_INCOMPATIBLE`/`PLUGIN_WORLD_NOT_FOUND`；M3/M4 起 runtime 与 declarative世界均按包内容判定可用并可续玩；缺失/禁用/版本/API/SDK/world not found诊断保持不变。`paintResume` 对插件 run 显示“继续上一世 + 摘要”或“插件世界不可用 + 原因”而非隐藏；不可用时点击打开扩展面板。
- **M3 已落地**：`web/extensions/launch-service.js`（`IsekaiWorldLaunchService`）按目录条目 `kind` 分流——core/content 走 `LocalCoreRuntime` + 现有标准流程；plugin runtime 世界读取不可变包文件后构造 `SandboxWorldRuntime`，standard 复用宿主游玩/结算页面渲染 `StateView`，custom 进入 `#screen-plugin-world` 自绘舞台。`web/app/play.js` 的 `selectWorldNow` / `resumeRun` / `paintResume` 与 M2 禁用态替换为真实启动/续玩；世界卡点击使用 `#screen-world` 委托监听（Preact 重渲染不丢绑定）。
- `IsekaiContent.payloadMap()` / `WORLD_DATA` **只保留 core/content**；插件世界不伪装宿主 payload，不进入 `tools/simulate.mjs`/官方行为 digest。
- 首页/世界页/续玩按钮从 `WorldDirectory` 读取，目录变化可重绘（安装/启用/禁用/升级后通知）。`WorldLaunchService` 按条目 `kind` 构造 `LocalCoreRuntime` 或 `SandboxWorldRuntime` 与对应控制器；core 不再有 EventPack 注入/`packsReady` 等待。

### 4.5 WRP v2（`wrp-message.schema.json`）

所有消息外封必填：`v: 2`、`channel: "isekai-wrp"`、`type`、`surfaceId`（`world:<id>` 或 `slot:<id>`）、`nonce`（16–128 位 `[A-Za-z0-9_-]`，每 surface 会话随机）、`payload`；请求带 `id`，应答带 `replyTo`。宿主每次校验 `event.source === iframe.contentWindow`、nonce、channel/version、schema、字节上限与速率。

| 方向 | 消息 | 说明 |
|---|---|---|
| host→runtime | `runtime.init` | 必带 `id`；`payload`: apiVersion 2、sdkVersion、worldId、pluginId、pluginVersion、flow、uiMode、permissions、locale、themeTokens、storageQuotaBytes?、network? |
| runtime→host | `runtime.ready` | 必须 `replyTo` init 的 `id`；`payload`: worldId、runtimeVersion、saveSchemaVersion、capabilities |
| host→runtime | `runtime.start` / `runtime.restore` / `runtime.dispatch` / `runtime.serialize` | 必带 `id` 等 `runtime.result`；start `{seed, context?}`（context 只在已授权时携带脱敏字段）；restore `{snapshot, summary, pluginVersion, snapshotVersion?}`；dispatch `{command}`；serialize `{}` |
| runtime→host | `runtime.result` | 必须 `replyTo`；`payload ok:true` 的 `result` 至少含 `view` 或 `snapshot`（serialize 仅 snapshot）；失败 `ok:false + error` |
| host→runtime | `host.resize` / `host.visibility` / `runtime.dispose` | 通知（禁止 `id`）；dispose 可带 reason |
| host→runtime | `runtime.ping` | **M5** 心跳通知（禁止 `id/replyTo`，空 payload）；SDK 槽位/世界运行时在 `runtime.ready` 后每 2s 应答一条 `runtime.pong` |
| runtime→host | `run.update` | 通知（禁止 `id`），至少 `view/summary/snapshot` 之一（custom 主动推进） |
| runtime→host | `run.checkpoint` | 必带 `id` 等 `host.result` ack；payload `{snapshot, summary?}`，宿主确认落盘后才 ack |
| runtime→host | `run.finish` | 必带 `id`；payload `{summary: FinishSummary}`，宿主走 critical 记账后 ack |
| runtime→host | `run.exit` | 必带 `id`；`{reason:"home"|"give-up"|"error", message?}`；home/error 可直接回主页并保留最近已确认快照，`give-up` 须宿主确认且成功清 run 才 ack |
| runtime→host | `host.storage.get` / `host.storage.set` | 必带 `id`，需已授予 `storage`；`host.result` 返回 `{version?, value?}` / ack |
| runtime→host | `host.net.request` | 必带 `id`，需已授予 `network`；仅声明 origin 的 HTTPS、GET/POST |
| runtime→host | `host.notify` | 必带 `id`，`{text ≤500}`；写宿主通知区（不直接碰宿主 DOM） |
| runtime→host | `host.metaSummary` / `host.talentPool` / `host.bondTalentIds` | 必带 `id`，仅当 manifest/世界声明并被授权；未授权返回 `CAPABILITY_NOT_GRANTED`/`PLUGIN_PERMISSION_DENIED` |
| runtime→host | `runtime.pong` | **M5** 心跳应答通知（禁止 `id/replyTo`），任何有效入站消息也会刷新存活标记 |
| runtime→host | `slot.metrics` | **M5** 槽位 notify（禁止 `id/replyTo`），payload `{height(1..4096), width?(1..8192)}`；宿主按 `inline:80..480` / `card:120..720` / `drawer:160..900` 夹取高度 |
| host→runtime | `host.result` | 必须 `replyTo`；`payload ok:true {result?}` 或 `ok:false {error: RuntimeError}` |

**不存在**旧 `eventpack.set/clear`、`ui.register`、`packsReady` 等消息/字段；示例与 schema 中的旧协议会被 `test_extension_contracts` 拒绝。M3 起 envelope type pattern 接受 camelCase 段（`host.metaSummary` / `host.talentPool` / `host.bondTalentIds`），由 contract-check 业务阶段与冻结词汇表交叉核对；宿主侧同口径校验见 `web/extensions/protocol.js`。

M3 主机实现补充：`SandboxWorldRuntime` 对每条入站消息先做 `event.source === iframe.contentWindow` + opaque-origin（`origin === "null"`）+ nonce/surface/channel/version 检查，再过 schema/字节上限/速率令牌桶；请求超时分别按握手 10s / 单请求 15s / checkpoint ack 15s；`run.checkpoint` 同一时刻只允许一笔在途且只有宿主落盘成功才回 ack；`run.finish` 走 critical 记账后才 ack；`run.exit` 的 `give-up` 必须由宿主确认并成功清 run 才 ack，home/error 保留最近已确认快照；失败/崩溃/超时会显示宿主错误层并提供重试，不删除 run。

M5 主机实现补充：`SlotHost` 为每个贡献创建独立 `SlotSurface`（`surfaceId = slot:<pluginId>:<id>`）。宿主的 `buildSlotSrcdoc` 把包内 `ui/*.html` 放进宿主根节点并注入 CSP、SDK 与小部件 bridge；`slot.metrics` 只接受整数高度/宽度并按模式夹取。手动 `runtime.init` 由官方 SDK 自动应答 `runtime.ready`，纯 HTML 作者只需 `window.IsekaiSlot.storageGet/storageSet/notify/resize/close`。世界运行时在 ready 后启动 2s 心跳；任何有效入站刷新存活，`runtime.pong` 应答 ping；连续 `heartbeatMisses`（默认 3）次缺失后进入 `crashed`，立即以 `RUNTIME_CRASHED` 拒绝在途请求、停止心跳但保留 iframe、lastCheckpoint 与 activeRun，play 层以宿主错误层提供重试；隐藏页/标签暂停计失。`SlotHost.refresh` 对贡献签名与锚点做比较：仅 storage 变化时保留 live iframe，Preact 重绘替换锚点后把同一贡献重新挂到新节点。网络代理在槽位和世界运行时都使用 `redirect:'error'`，不跟随重定向，3xx 直接 `PLUGIN_NETWORK_DENIED`。

### 4.6 默认限制与超时（M0 冻结）

| 项 | 默认值 | 说明 |
|---|---|---|
| WRP 单消息 | 256 KiB（262144 bytes，JSON UTF-8） | 超限 `RUNTIME_MESSAGE_TOO_LARGE` |
| 握手指纹超时 | 10 s | 超时 `RUNTIME_HANDSHAKE_TIMEOUT`，显示可重试错误，保留最近 checkpoint |
| 单请求超时 | 15 s | `RUNTIME_TIMEOUT` |
| checkpoint ack 超时 | 15 s | 不 ack 不假装成功；`CHECKPOINT_REJECTED` 或超时错误 |
| checkpoint 背压 | 同一时刻 1 笔在途 | 合并/拒绝过频写入，runtime 等 ack 后才发下一笔 |
| 消息速率 | 60 条/秒，突发 120 | 超限 `RUNTIME_RATE_LIMITED`（丢弃并记录） |
| 心跳/崩溃（M5 加固） | 2 s 间隔，连续 3 次缺失视为异常 | 槽位降级为占位符；世界运行时标记 `crashed`、立即以 `RUNTIME_CRASHED` 拒绝在途请求、只显示宿主错误/重试，不杀宿主、不删 run；隐藏页暂停计失 |
| RunSnapshot | 512 KiB（524288 bytes）/次 | 单 run 只保留最新确认快照；超限 `RUN_SNAPSHOT_TOO_LARGE` |
| 包体 | 压缩包 ≤ 8 MiB；解压总量 ≤ 16 MiB；单文件 ≤ 4 MiB；≤ 256 个文件；总压缩比 ≤ 100:1 | `PLUGIN_PACKAGE_*` / manifest 错误（M2） |
| manifest | 世界 ≤ 32；UI contribution ≤ 32；名称 ≤128；描述 ≤500；storage quota ≤10 MiB（默认 1 MiB） | 见 schema |
| storage 全局库 | 按 manifest `storage.quotaBytes`（0..10 MiB） | 配额错误显式上报，不假装成功 |
| 网络代理 | 请求体 ≤256 KiB；响应 ≤1 MiB；超时 10 s；仅显式 HTTPS origin GET/POST | 不带宿主 Cookie（`credentials:'omit'`）、危险头剥离、精确声明 origin/method、流式大小闸；**M5 收口**：`redirect:'error'` 严格不跟重定向，3xx 同样按 `PLUGIN_NETWORK_DENIED` 失败，因此不存在绕过白名单的后续跳转（空白逐跳白名单的拒绝式实现） |

### 4.7 `activeRun` v2 与人生流水

- core/content：`{ world, rootId, seed, save, extras }` 完全沿用现行结构；可带 `kind:"engine"`（旧存档无 `kind` 同样读取）。`world` 改为世界 id 正则（core/content 兼容），不再三世界 enum。
- plugin：新增独立分支：

```json
{
  "kind": "plugin",
  "world": "px-1a2b3c4d-arcadia",
  "rootId": 0,
  "seed": 123456,
  "save": {},
  "extras": { "talentIds": [], "consumed": [], "eventsPlayed": 7, "history": [] },
  "pluginRun": {
    "pluginId": "author.arcadia",
    "pluginVersion": "1.2.0",
    "apiVersion": 2,
    "runtimeVersion": "arcadia-2026-12",
    "snapshotVersion": 3,
    "snapshot": { "opaque": "plugin state JSON" },
    "summary": { "year": 19, "eventsPlayed": 7, "reason": "", "label": "第 19 年 · 酒馆" }
  }
}
```

- `pluginRun.snapshot` 必须 JSON 可序列化、宿主只做 `JSON.parse(JSON.stringify())` 与字节上限校验，不解析执行；`summary` 是不可信展示数据（文本转义、长度限制）。`snapshotVersion` 传给 `restore`，插件自行迁移；无法迁移保留 run 并提示 `RUN_SNAPSHOT_VERSION_UNSUPPORTED`/`RUN_RESTORE_FAILED`。
- 续玩条件：插件已启用、版本与包存在、API/SDK 兼容、`world.restore` 成功；失败保留 run，不自动清。禁用/卸载后世界卡消失，但续玩按钮显示“需要插件 X（未安装/已禁用/需 vN）”的不可用状态与处理入口，不隐藏/删除 run。M3/M4 起 `play.js` 对 runtime与 declarative插件条目均走真实启动/恢复；宿主标准 setup流程负责天赋/属性，声明式事件 Session只在 iframe内由官方 SDK运行。
- M3 生命周期：启动时 `runtime.start({seed, context?})`，每步 standard 结果先尝试随包 snapshot，否则 `runtime.serialize()`，经 `CheckpointCoordinator.markRun` + flush 确认后才算保存；custom 模式由 `run.checkpoint` 驱动同一写链。结束视图不再 checkpoint，`run.finish` / terminal 走 critical：flush → `Store.recordLife` 原子清 activeRun。切换世界/返回主页/刷新（pagehide）都会 dispose 当前沙箱运行时并移除 iframe；插件 run 不污染 core `WORLD_DATA`/行为 digest。
- `run.checkpoint` 复用 `CheckpointCoordinator.markRun` / `StoreCompat` 串行写链；只有宿主确认落盘才 ack。`run.finish` 走 `critical`：先 flush 已排队 checkpoint，再 `recordLife` 原子清 `activeRun`（沿用 `Store.recordLife` 语义）。人生流水 `world` 用规范 id；`years` 取受校验非负整数；`events` 截断/限长；任意展示文本当纯文本；不改 SQLite 表结构。
- 存档导入/导出沿用现有 bundle/snapshot 契约：新字段在 `save-snapshot.schema.json` 放行，包本体不随存档导出；缺插件时显示缺失状态。

## 5. 统一错误码

`world-runtime.schema.json#/definitions/extensionErrorCode` 与 `IsekaiRuntimeContract.errorCodes` 逐项一致：

- 世界/运行时：`WORLD_UNAVAILABLE`、`RUNTIME_HANDSHAKE_TIMEOUT`、`RUNTIME_TIMEOUT`、`RUNTIME_PROTOCOL_ERROR`、`RUNTIME_CRASHED`、`RUNTIME_DISPOSED`、`RUNTIME_MESSAGE_TOO_LARGE`、`RUNTIME_RATE_LIMITED`
- 快照/恢复：`RUN_SNAPSHOT_TOO_LARGE`、`RUN_SNAPSHOT_INVALID`、`RUN_RESTORE_FAILED`、`RUN_SNAPSHOT_VERSION_UNSUPPORTED`、`CHECKPOINT_REJECTED`
- 插件/版本：`PLUGIN_NOT_INSTALLED`、`PLUGIN_DISABLED`、`PLUGIN_VERSION_INCOMPATIBLE`、`PLUGIN_API_INCOMPATIBLE`、`SDK_VERSION_INCOMPATIBLE`、`PLUGIN_WORLD_NOT_FOUND`、`PLUGIN_WORLD_CONFLICT`
- 权限/能力：`PLUGIN_PERMISSION_DENIED`、`CAPABILITY_NOT_GRANTED`、`UNKNOWN_METHOD`
- 存储/网络：`PLUGIN_STORAGE_QUOTA_EXCEEDED`、`PLUGIN_STORAGE_INVALID`、`PLUGIN_STORAGE_ERROR`、`PLUGIN_NETWORK_DENIED`、`PLUGIN_NETWORK_TIMEOUT`、`PLUGIN_NETWORK_ERROR`
- 包/manifest：`PLUGIN_PACKAGE_INVALID`、`PLUGIN_PACKAGE_TOO_LARGE`、`PLUGIN_PACKAGE_TOO_MANY_FILES`、`PLUGIN_PACKAGE_RATIO_EXCEEDED`、`PLUGIN_PACKAGE_PATH_INVALID`、`PLUGIN_PACKAGE_TYPE_DENIED`、`PLUGIN_PACKAGE_HASH_MISMATCH`、`PLUGIN_PACKAGE_ENTRY_MISSING`、`PLUGIN_PACKAGE_DUPLICATE_ENTRY`、`PLUGIN_PACKAGE_CONFLICT`、`PLUGIN_MANIFEST_INVALID`、`PLUGIN_LIBRARY_ERROR`

StorePort 自己的 `store-error.schema.json` 保持传输层错误集合；M2 起扩展库操作可在 UI/控制器层返回上述 `RuntimeError` 形状。

## 6. 旧插件平台退役清单（ADR-0125）

| 旧物 | M0 状态 | 退役安排 |
|---|---|---|
| `contracts/plugin-manifest.schema.json`（v1）及 v1 examples | **M0 已替换为 v2**，旧 v1 样例删除/重写为 v2 反例 | 不再接受 `apiVersion:1`、`entry`、`content:events` 旧用法 |
| `tools/test_plugin_*.mjs`（8 个旧专项测试） | **M0 已删除并从 `check.mjs` 摘除** | 不再作为兼容验收；由 `test_extension_contracts` / 后续新测试替代 |
| `web/plugins/*`（`event-pack.js`、`plugin-source-store.js`、`plugin-host.js`、`plugin-manager.js`、`plugin-entry.js`、README） | **M2 已整体删除** | 由 `web/extensions/` 新的 ZIP/包校验/`PluginLibrary`/`WorldDirectory`/`panel.js` 替代 |
| `web/index.html` 末尾 `plugins/*.js` 标签 | **M2 已移除**；改为加载 `extensions/contract.js`、`zip.js`、`package-loader.js`、`library.js`、`directory.js`、`panel.js` | 不再加载任何旧插件脚本 |
| `web/app/play.js` 的 `packsReady` / EventPack 等待 | **M1 已移除**；`web/core/content/registry.js` 的 `PluginEventPack.injectPayload` 也已于 M2 移除 | 旧 EventPack 注入链路已断；schema 一致性检查不再读取旧 event-pack.js |
| 旧 `plugin_state` 插件记录（`isekai.plugin-manager` 等） | 不再作为新平台状态；旧存档中的 `pluginState` 字段仅保留在存档结构中以兼容核心存档 | 不读取、不迁移、不嗅探、不导入；新平台只用自己的库 |
| 旧源码库存（IndexedDB `isekai-plugin-sources`） | 不读不写不迁移 | 新库 `isekai-plugin-library-v2` 使用独立名字；旧库可留待用户清浏览器数据 |
| 旧 EventPack（`isekai-eventpack`、`eventpack.set/clear`、`packsReady`、`content:events` 旧通道） | **M2 已随旧实现删除** | 新 WRP/schema 不包含这些字段/消息；`content:events` 权限位仅保留枚举不授予旧通道 |
| `docs/archive/PLUGIN-EVENTPACK.md` | **M5 已归档并标注退役**（历史决策参考） | 现行文档以本文为准；仓库内不再有旧入口、旧实现、旧测试或旧存储读写 |

仍**必须守住**：核心游戏、内容世界、E1–E3 引擎机制/机制脚本、v6 存储与核心旧存档兼容；`EXPECTED_ENGINE_DIGEST` 与核心/内容世界 E2E 全绿。

## 7. 验收护栏与命令

```powershell
node tools/contract-check.mjs --all          # 16 schemas / 正反例 / 业务规则
node tools/test_extension_contracts.mjs      # v2 契约 + 常量一致性 + 旧协议拒绝
node tools/test_m0_baseline.mjs              # 核心事件流 digest、旧 run 恢复、UI DOM/文案
node tools/test_local_core_runtime.mjs       # M1：LocalCoreRuntime 与 Session 的逐步一致性/恢复/错误/schema
node tools/test_sdk_kernel.mjs               # M1：SDK 同源内核 bundle 未过期 + 隔离 VM 实跑
node tools/build_sdk_kernel.mjs [--check]    # 改内核固定四文件后重新生成/检查 SDK bundle
node tools/test_plugin_package_library.mjs   # M2：ZIP/包/manifest/限制 + PluginLibrary/scope/权限/配额/版本 + WorldDirectory
node tools/test_extensions_browser.mjs       # M2 浏览器：面板导入/权限确认/启用后世界卡/刷新持久化/坏包/禁用卸载/续玩提示
node tools/test_plugin_world_runtime.mjs     # M3：WRP 校验 + SandboxWorldRuntime↔SDK alpha VM 环回（standard/custom、限额/超时/权限门）
node tools/test_plugin_world_browser.mjs     # M3 浏览器：examples 包启动游玩/checkpoint/刷新续玩/结算人生流水/禁用卸载重装
node tools/test_declarative_world.mjs         # ADR-0125 M4：声明式 ZIP/世界语义/SDK event flow/snapshot restore（fast）
node tools/test_declarative_world_browser.mjs # ADR-0125 M4：真实 Chrome无 JS世界导入、标准 setup/play/resume/life record（full）
node tools/test_slot_host.mjs                 # ADR-0125 M5：UI slots / 心跳崩溃 / 网络重定向加固 / 升级回滚权限矩阵（fast）
node tools/check.mjs --json                  # fast 门禁（旧插件步骤已移除）
node tools/check.mjs --all --json            # 全量（含浏览器/hosted）
```

M0 落地后的本机实测：**fast 30 pass / 5 skip（ok=true）**；**full 52 pass / 5 skip（ok=true）**。M1 运行时层落地后：**fast 31 pass / 5 skip（选中 36 步）**；**full 53 pass / 5 skip（选中 58 步）**。M1 完成后：**fast 32 pass / 5 skip（选中 37 步）**；**full 54 pass / 5 skip（选中 59 步）**。**M2 完成后：fast 33 pass / 5 skip（选中 38 步，ok=true，新增 `plugin-package-library`）；full 56 pass / 5 skip（选中 61 步，ok=true，新增 `extensions-browser`）**。**M3 完成后：fast 34 pass / 5 skip（选中 39 步，ok=true，新增 `plugin-world-runtime`）；full 58 pass / 5 skip（选中 63 步，ok=true，新增 `plugin-world-browser`）**。**M4 完成后：fast 35 pass / 5 skip（选中 40 步，ok=true，新增 `declarative-world`）；full 60 pass / 5 skip（选中 65 步，ok=true，新增 `declarative-world-browser`）**。**M5 完成后：fast 36 pass / 5 skip（选中 41 步，ok=true，新增 `slot-host`）；full 61 pass / 5 skip（选中 66 步，ok=true，扩展 `plugin-world-browser`/`plugin-package-library`/`declarative-world` 覆盖）**（skip 为缺 `source/*.apk` 的 reverse 步骤）。
`test_core_equivalence.mjs` 中 `EXPECTED_ENGINE_DIGEST = 61a4dd4c…`、`EXPECTED_XIUXIAN_DIGEST = 036b51e2…`、`EXPECTED_META_DIGEST = b2ff63d9…` 保持不变；`test_m0_baseline` 额外锁定 magic/xiuxian 固定种子事件流 digest（`f5c372b5…` / `4497d33e…`）。（以上为 M5 完成时点的历史快照；2026-12-27 剧情轮次后 engine digest 已更新为 `66d4686d…`、magic flow digest 为 `e9ef9e50…`，当前值以 `docs/TESTING.md` §4 与测试源码为准。）

## 8. 下一步（M1→M5）

- **M1（已完成）**：`LocalCoreRuntime`/`StateView`/`FinishSummary`/`buildSetupStateView` 已落地；`play.js` 已用运行时命令与 `StateView`（开局注入 `attrBonuses`/`talentIds`、续玩、choose/proceed/giveUp、`snapshotSync` checkpoint、`lifeRecordFromView` 结算），不再直接 `new World/Session`、不读 `state.session.*`、移除 `packsReady` 等待；天赋/属性 setup 也构建并消费 `StateView.setup`；SDK 同源内核 bundle 已生成并通过隔离 VM 测试。`test_m0_baseline`、`test_core_equivalence`、核心/内容世界 E2E 与 full 门禁全绿。`state.world` 仍作为世界元数据宿主句柄（作者/点赞、属性配置、默认根），M2 目录化时收敛。
- **M2（已完成）**：`web/extensions/zip.js` / `package-loader.js` / `library.js` / `directory.js` / `panel.js` 已落地；ZIP 安全校验 + manifest v2 全量校验 + 包/文件 SHA-256；`PluginLibrary` 独立 IndexedDB `isekai-plugin-library-v2`、scope 隔离、默认禁用、权限确认、版本切换/回滚、storage 配额、包冲突拒绝；`WorldDirectory` 合并 core/content + 已启用插件世界并驱动动态世界卡/随机候选/续玩诊断；`paintResume` 对缺失/禁用插件 run 显示不可用原因（不隐藏）；旧 `web/plugins/*` 与 index 旧标签已删除；`core/content registry` 不再注入 EventPack；`test_plugin_package_library` 与 `test_extensions_browser` 通过，full 门禁全绿。M2 按契约让插件世界卡暂禁用（`WORLD_UNAVAILABLE`，提示 M3），不提前启动 iframe。
- **M3（已完成）**：`SandboxWorldRuntime` + WRP 实测（`sandbox="allow-scripts"`、nonce/来源/schema/限长/限频/超时/`runtime.dispose`）、standard/custom 舞台（`#screen-plugin-world` iframe）、`activeRun.pluginRun` checkpoint/续玩/结算/人生流水接入、host 服务（storage/net/notify/metaSummary/talentPool/bondTalentIds）权限门、SDK alpha + `examples/plugins/` 两个示例；世界卡的 M2 禁用态已替换为可进入。交付细节见 §2 表与顶部状态说明。
- **M4（已完成）**：`world.json` v1契约与 package-loader语义校验；iframe SDK通用事件运行时 `sdk.flow.createEventFlow()`；标准天赋/属性/游玩/结算接入；无 JS示例“潮汐港”；Node VM fast与真实 Chrome full E2E均覆盖启动、checkpoint、刷新续玩、terminal/life record和沙箱隔离。宿主仍不 eval/import世界 JSON，也不把包 payload合入 `WORLD_DATA`或官方 simulate digest。
- **M5（已完成）**：`slot-host.js` + 四个宿主锚点 + SDK 自动握手的 `ui/*.html` 小部件；槽位/世界运行时心跳崩溃检测与宿主错误重试；网络代理严格不跟重定向；`PluginLibrary` 启用态版本切换按目标权限原子拒绝、降级缺权限时自动禁用；终局 checkpoint 可重试恢复；`docs/archive/PLUGIN-EVENTPACK.md` 归档并更新 AGENTS/README/INDEX/ARCHITECTURE/TESTING/HANDOVER。所有门禁通过，旧插件体系实现/入口/测试/存储读写已无残留。

每阶段先过 M0 护栏再合并；核心/内容世界扣除旧插件专项后的门禁不得回归。
