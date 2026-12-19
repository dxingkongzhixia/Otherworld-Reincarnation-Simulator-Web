# ADR-0125：插件世界包与自定义玩法/界面 —— 引擎运行时化 + 沙箱世界运行时

- 状态：**已接受并全部实施（2026-12-19）；M0–M5 已完成**，交付/限制/验证以 `docs/PLUGIN-WORLDS.md` 为准
- 日期：2026-12-19
- 修订：2026-12-19 —— 引擎可以为插件体系做结构性改造（§3.1、§5.0）；同日定稿并确认**旧插件平台全部废弃、不做兼容/迁移**（§1、§5.1、§7）
- M0 落地记录（2026-12-19）：新增 `world-entry`/`plugin-package`/`world-runtime`/`wrp-message`/`plugin-run` 契约并替换 v1 `plugin-manifest` 为 v2；`save-snapshot.activeRun` 放行 core/content 与 plugin 分支；新增 `web/core/engine/runtime-contract.js`、`web/extensions/contract.js`、`tools/test_extension_contracts.mjs`、`tools/test_m0_baseline.mjs`；旧 `test_plugin_*.mjs` 删除并摘除门禁。真实代码（E5/库/沙箱）从 M1 开始，契约与退役清单以 `docs/PLUGIN-WORLDS.md` 为准。
- M1–M5 落地记录（2026-12-19）：LocalCoreRuntime/StateView 与 SDK 同源内核；PluginLibrary/WorldDirectory/管理面板；SandboxWorldRuntime/WRP/pluginRun/SDK；Declarative World“潮汐港”；M5 的 `slot-host.js` + 四个宿主锚点、世界/槽位心跳 `RUNTIME_CRASHED`、网络重定向拒绝、升级/回滚权限矩阵与终局恢复。旧插件实现/入口/测试已删除，旧 EventPack 文档归档到 `docs/archive/PLUGIN-EVENTPACK.md`。
- 关联：`web/core/content/registry.js`、`web/app.js`、`web/app/play.js`、`web/app/ui/app-shell.js`、`web/plugins/*`、`web/core/engine/engine-core.js`、`contracts/*`、`docs/PLUGIN-EVENTPACK.md`、`docs/CONTENT-WORLDS.md`、`docs/ENGINE-MECHANICS.md`、`docs/ARCHITECTURE.md`、`docs/HANDOVER.md`、ADR-0063、ADR-0111、ADR-0112–0115、ADR-0123、ADR-0124
- **取代/废除**：旧插件平台（ADR-0063 插件正式入口、ADR-0115 EventPack、ADR-0123/0124 的插件状态与持久化路径）整体退役；相关旧文件/旧测试/旧存储在新平台落地时直接删除或替换，不保留兼容层。

## 1. 目标与边界

### 目标

1. 插件可以携带一个或多个**世界包**；安装并启用插件后，世界包出现在世界选择页，可开局、存档、续玩、结算并记入人生流水。
2. 插件世界支持**自定义玩法**：作者自己的规则、状态机、事件循环或资源系统，不必局限于宿主 `base` 机制的十几个钩子。
3. 插件世界支持**自定义界面**：作者可画自己的 HUD、布局、弹窗与交互；另外允许插件向宿主既有页面贡献受限的嵌入式界面。
4. 保留现有安全底线：第三方插件代码不进入宿主主世界，不接触宿主 DOM、Cookie、`Store`、可信 `IsekaiCore` 或登录凭据；通过权限 + 沙箱 iframe + 受控 RPC 获得能力。
5. 不改坏现有内置/内容世界的玩法与旧核心存档；**旧插件体系（v1 插件、EventPack、旧插件状态/源码存储、旧插件面板入口）全部放弃，不读取、不迁移、不双轨兼容、不为它们保留测试或适配层**。
6. **引擎可改**：把引擎从“`app/play.js` 直接同步调用 `Session` 的实现细节”整理成可复用的世界运行时接口、视图模型与适配器；内置世界、内容世界、插件世界同一套流程编排，插件世界可以复用标准流程，也可以完全自定义。引擎改造以 `EXPECTED_ENGINE_DIGEST`、既有玩法测试与旧存档兼容为护栏。

### 非目标（首版明确不做）

- **不做旧插件兼容/迁移**：不导入旧 `plugin_state`/旧 IndexedDB 源码/旧 EventPack/旧 manifest（apiVersion 1）；不保留旧 EventPack 注入、旧 `eventpack.set`、旧 `packsReady` 或旧插件入口作为过渡。旧测试与旧文档随旧实现退休。
- 不把第三方插件 JS 注入宿主主世界执行同步机制钩子（沙箱边界不变）；内置世界的规则改写仍不是第三方插件能力，官方机制/内容扩展继续走 E1–E3 的可信源码管线。引擎的运行时接口允许后续在同一沙箱边界下扩展规则中间件，但不纳入本方案首批范围。
- 不提供跨设备的插件商店、远程下载源、付费/分发、自动更新；首版仍是本地导入包。
- 不把插件世界的结果当作可信竞技成绩（无排行榜/反作弊；宿主视插件提交的摘要为不可信展示数据）。
- 不强制所有插件世界使用宿主的天赋、羁绊、灵魂强化、经验雨、事件投票；通过 Runtime/StateView 与 SDK 让插件**可选**复用标准开局/成长/界面流程，完全自定义的世界不继承这些流程。
- 不改变 `web/mechanics/*.js` 的一方可信机制脚本路线；官方内容型/机制型世界继续走 E1–E3。

## 2. 侦察结论：为什么不能直接扩展 EventPack

### 2.1 世界目录与首页都是宿主核心的静态/半静态快照

- `web/data/worlds.js` 由 `build_web_data.py` 生成 `__WORLDS__`；`web/core/content/registry.js` 只认识这些宿主引擎 payload，`payload()` 是 `rawPayload + PluginEventPack.injectPayload`，没有“这个世界的逻辑由插件运行时提供”的概念。
- `web/app.js:17` 启动时就固定 `WORLD_DATA = Content.payloadMap()`；`web/app/play.js:1206,1221` 的续玩判断只认 `WORLD_DATA[run.world]` 与 `entry.payload()`。
- `web/app/ui/app-shell.js:118-169` 的 `WorldScreen` 只在首次挂载时渲染；`play.js:594` 的 `bindWorldCards` 只绑定当时的 DOM。
- `web/plugins/event-pack.js:350-354` 的 `eventpack.set` 强制 `world` 是注册表里已有且有事件 payload 的世界，并禁止 `id == pid`（根事件）。
- `web/app.js:188-190` 存档读回后立即 `paintResume()`，此时末尾才加载的插件脚本还没启动。

**结论**：插件世界不是“往 payload 里加事件”，需要动态世界目录、统一启动门控、独立启动路径和首页/续玩重绘；`packsReady` 只挡在 `selectWorld/resumeRun`，覆盖不了首页。

### 2.2 引擎钩子是同步的，沙箱 RPC 是异步的

- `web/core/engine/engine-core.js:750-769` 的 `runHook/notifyHook` 直接调用 `hooks[name]`，要求同步返回；`canUse/branchYearOk/applyEvent/...` 都在一次 `proceed/choose` 的同步调用栈里完成。
- `web/plugins/plugin-host.js` 的现有插件能力通过 `postMessage` 请求/响应，必然异步；插件也不能访问宿主 `IsekaiCore`。

**结论**：把 `registerMechanics` 开放给插件，要么破坏沙箱（把代码放进主世界），要么把引擎整条执行链改成异步（牵动 `Session`、确定性 RNG、模拟器、checkpoint、所有 UI 调用方，性能和回归风险极大）。都不应选。

### 2.3 插件没有真正的界面能力，安装状态也绑在存档里

- `plugin-host.js:341` 的 `ui.register` 只返回 `{ok, slot}`，不渲染；`write:ui` 目前实际只有 `ui.notify`。
- 现有源码在 IndexedDB（`PluginSourceStore`），而 manifest/enabled/eventPack/storage 在 `plugin_state`，即 `save_state.data_json` 的一份；换档案/存档会影响“装了什么”。这适合 v1 小插件，不适合作为跨存档的插件/世界生态。
- `contracts/save-snapshot.schema.json:91` 的 `activeRun.world` 仍是三世界 `enum`（magic/xiuxian/city），`extras` 也是严格封闭对象；内容世界的存档已经实际依赖服务端宽松校验，插件世界需要把契约补齐。
- 导入 UI 只支持一个 `manifest.json` + 一个 `plugin.js`；世界数据、脚本、UI 资源没有多文件包/配额模型。

## 3. 方案比较

| 方案 | 做法 | 自定义玩法 | 自定义 UI | 安全 | 改动/风险 |
|---|---|---|---|---|---|
| A. 声明式 WorldPack | 扩展 JSON 世界包，宿主引擎执行事件；规则只允许声明式效果 | 很有限 | 只能宿主套模板 | 高 | 中 |
| B. 把插件钩子接进宿主引擎 | 插件在主世界跑，或把引擎异步化 | 强 | 强 | **破坏现有沙箱** / 全链路改造 | 极高 |
| C. 声明式 UI/规则 DSL 平台 | 设计一套 UI 与规则 schema，宿主解释 | 中~低（永远追不上作者想写的逻辑） | 受 schema 限制 | 高 | 高且长期受限 |
| **D. 引擎运行时化 + 沙箱世界运行时（推荐）** | 引擎抽出异步 `WorldRuntime` 边界与 `StateView`；内置世界用本地适配器，插件世界用沙箱适配器；SDK 在同一引擎内核上提供标准流程与自绘能力 | **强**（作者在自己的沙箱里写；也可复用标准事件引擎） | **强**（宿主标准界面 / iframe 自绘 / 宿主 slot） | **保持现状边界** | 大；引擎和扩展层都改，但算法语义有 digest/旧存档护栏 |

**采纳 D**。核心判断：插件世界是“宿主容器里的插件应用”，但不是丢掉引擎另起一个黑盒——宿主先把自己的引擎整理出可复用、可异步适配的运行时边界，让内置世界和插件世界在同一个应用流程里共存；自定义逻辑只在沙箱 iframe 内执行。

### 3.1 引擎可以怎么改，以及为什么值得改

允许改引擎之后，**不应该**把 `registerMechanics` 直接交给插件主世界执行，也**不必**只让插件世界做一个与宿主流程割裂的 iframe 小应用。应优先做下面这些结构性改造：

1. **拆出“世界运行时”边界**：引入异步 `WorldRuntime`（`init/start/restore/dispatch/serialize/finish/dispose`）。`app/play.js` 不再直接依赖 `World`/`Session` 的内部结构，而是发玩家命令（开局、选择、继续、放弃）并消费结果/视图。
   - `LocalCoreRuntime`：包一层现有同步 `World/Session`，把返回值 Promise 化，保留原来的快路径与全部行为；内置/内容世界用它。
   - `SandboxWorldRuntime`：同一接口的 iframe 适配器，通过 WRP 把命令发给插件世界、拿回视图/快照。异步边界在**一次玩家操作**，不是每个引擎钩子跨线程 await。
2. **统一视图模型 `StateView`**：当前 `play.js` 大量读取 `state.world.*`、`state.session.*` 并拼 DOM；改为由运行时输出标准化视图（阶段、年份、事件数、属性/资源定义与值、HUD、当前日志/选项、结局信息等），宿主组件只渲染视图。这样数据型/脚本型插件世界可以复用宿主的标准天赋→属性→游玩→结算页面；也可以声明 `flow:"custom"` + `uiMode:"custom"` 使用自绘界面。
3. **让引擎内核可复用**：把纯逻辑（事件解析、随机、状态推进、存档/恢复、E2 属性资源、E1 钩子语义）整理成宿主与沙箱 SDK 共用的经典脚本内核/facade，而不是复制一份长期漂移的实现。插件世界在沙箱内可以正常使用同步机制钩子，因为那一整套 `World/Session` 副本都在 iframe 内；宿主实例永远不交给插件。
4. **宿主能力桥接标准化**：`RunContext`/RPC 可提供有权限约束的宿主服务，例如读取玩家元进度摘要、读脱敏会话、通知、存储、网络。标准 SDK 流程可按用户确认的策略接入宿主天赋/属性加成；完全自定义流程可以忽略。首版先列接口与最小实现，不要求把所有元进度一次性接完。
5. **保持算法兼容**：`World`/`Session` 的规则、随机序列、旧存档/旧 run 格式不变；先在测试保护下做“外观/适配层重构”，再新增插件分支。任何会改变内置世界行为的改动都必须单独 ADR。

这样改完，插件体系不再被迫在“低能力的声明式模板”和“破坏沙箱”之间二选一：**自定义玩法靠沙箱运行时，标准体验靠宿主运行时接口和 SDK，引擎只维护一份规则内核。**

## 4. 目标架构

```text
┌──────────────────────────── 宿主主世界（可信） ───────────────────────────────────────────────┐
│  Store / Meta / 账号 scope / 生命周期与 checkpoint 编排                                       │
│                                                                                               │
│  引擎内核（纯经典脚本，可复用）：World / Session / 事件与属性规则 / RNG / 存档序列化            │
│        │ 把规则执行包成异步 WorldRuntime 接口（边界在一次玩家命令，不在每个同步钩子）          │
│        ├─ LocalCoreRuntime（宿主内包 World/Session；内置、内容世界）                            │
│        └─ SandboxWorldRuntime（RPC → iframe；插件世界）                                        │
│                                                                                               │
│  WorldDirectory ── core/content 条目（来自 IsekaiContent）                                    │
│                 └─ plugin 世界条目（来自 PluginLibrary 目录，首页渲染不启动 iframe）           │
│                                                                                               │
│  App Flow / 呈现层（按 StateView 与 flow 模式渲染）                                           │
│    ├─ core/content：宿主标准流程（行为与现状一致）                                             │
│    ├─ plugin + flow="standard"：宿主标准页面 / SDK 通用事件运行时（可使用宿主 UI）              │
│    ├─ plugin + flow="custom"：PluginWorldController → #screen-plugin-world 自绘舞台            │
│    └─ 可选 UI SlotHost → iframe 小部件（宿主定位置/尺寸，不覆盖宿主 chrome）                    │
└───────────────────────────────────────────────┬───────────────────────────────────────────────┘
                                                │ postMessage（nonce、schema、限额、超时）
┌───────────────────────────────────────────────▼───────────────────────────────────────────────┐
│ 沙箱 iframe（opaque origin，sandbox="allow-scripts"）                                         │
│ · 官方 SDK：Engine 内核副本 + WorldRuntime 适配 + 可选标准 UI/流程；对宿主没有权限             │
│ · 插件 runtime.js：自定义规则/状态机/事件循环/自绘 DOM/HUD（同步 hooks 只发生在这里）          │
│ · 或数据型 world.json：由 SDK 通用运行时执行并渲染（无需作者写 JS）                            │
└───────────────────────────────────────────────────────────────────────────────────────────────┘
```

关键点：

- **不推翻宿主引擎的规则语义**：`engine-core.js` 默认世界与内容世界的同步执行、`simulate.mjs`、行为 digest 全部保持；插件世界通过同一个 `WorldRuntime` 接口的沙箱适配器接入。
- **引擎做结构性改造、不改内置算法**：`app/play.js` 从直接依赖 `Session` 改为依赖 `WorldRuntime` + `StateView`；`LocalCoreRuntime` 包住现有 `World/Session` 保证行为不变。官方 SDK 使用同一引擎内核的沙箱副本，供插件世界用标准事件/属性/技能钩子；这里的钩子只跑在插件自己的副本/状态中，和宿主实例隔离。钩子仍是同步的，因为整个调用都发生在 iframe 里。
- **宿主只信契约，不信插件状态**：插件提交的 checkpoint 是受大小限制的 JSON 快照（宿主视为不透明 blob）；结局摘要按 schema 校验、当作文本转义展示；不解析执行。
- **两种世界形态共用一条轨道**：
  - **Scripted World**：自带 runtime，自定义玩法与 UI。
  - **Declarative World**：只交 `world.json` 数据，宿主加载官方通用事件运行时（SDK 的一部分）在 iframe 内执行并生成通用界面，无需作者写 JS。

## 5. 核心设计

### 5.0 引擎改造：运行时边界、状态视图与流程模式

这是本次“大改”的引擎部分（暂称 **E5：Runtime & View Layer**），先于插件世界实现，也服务于以后的玩法扩展。

**运行时接口（示意；M0 固化为经典脚本/契约）**

```js
// 所有世界共用；实现可以同步逻辑包成 Promise，也可以 RPC 到 iframe
interface WorldRuntime {
  // new: 开一局；resume: 用 run 恢复（每次命令返回一份新的宿主视图）
  start(options): Promise<RuntimeResult>;
  restore(run, options): Promise<RuntimeResult>;
  dispatch(command): Promise<RuntimeResult>;   // choose / proceed / giveUp / 插件自定义命令
  serialize(): Promise<RunSnapshot>;            // 宿主 checkpoint 用
  dispose(): Promise<void>;
}

// 宿主的一次操作结果
RuntimeResult = {
  view: StateView,             // 渲染/状态展示所需（见下）
  terminal?: FinishSummary,    // 已结束时的标准摘要
  raw?: object                 // 仅 core 适配器内部使用，不交给插件消费
};
```

- `LocalCoreRuntime` 内部仍调用现有同步 `Session`，返回结果包成 Promise；`EXPECTED_ENGINE_DIGEST` 与核心事件 RNG/存档不变。允许为了接口清晰把 `engine-core.js` 中的纯状态/规则/序列化拆文件或加 facade，但先以行为等价测试锁住。
- `SandboxWorldRuntime` 实现同一接口，将 `start/restore/dispatch/serialize` 映射到 WRP；宿主 app 不关心背后是本地同步引擎还是 iframe 插件。
- 异步点只有**玩家操作/存档/结束**这些本来就异步或用户驱动的边界；不会把 `canUse/applyEvent/...` 变成跨 iframe 的逐钩子 await。

**`StateView`：宿主标准呈现层的数据契约**

建议字段（M0 固化，按需要裁剪）：

```text
view = {
  phase: "setup" | "playing" | "ended" | "error",
  world: { id, name }, year, eventsPlayed, finished, reason,
  attrs: [{ key, label, value, min?, max? }],
  resources: [{ key, label, value, ... }],
  hud: { attrs: [...keys], resources: [...keys] },        // 可省略，按 attrs/resources 默认
  log: [{ seq?, year?, eventId?, content, delta?, current?, choices?: [{ id, label }] }],
  controls: { canProceed, choices: [...], canGiveUp },
  setup?: { ... }                                         // 可选：天赋/属性等标准开局步骤的视图
  uiMode: "host" | "custom",
  error?: { code, message }
}
```

- 标准界面（天赋、属性、游玩日志卡片、HUD、结算）改为渲染 `StateView`，不再直接读 `Session`/`World`；保留 DOM id/布局与 Preact 组件外观，回归测试锁行为与截图/可见文案。
- core/content 的 `LocalCoreRuntime` 把 `Session` 映射为同一个 `StateView`，等于顺带把 `app/play.js` 的 1500 行流程拆成“运行时 + 控制器 + 组件”；这是大改的主要工程量，也是插件能复用宿主标准流程的前提。
- 对纯自定义界面：运行时声明 `uiMode:"custom"`，宿主只用它的 `phase/terminal` 与 `RunSnapshot`，可玩区域交给 iframe 舞台；这就是 §5.4 的 `flow:"custom"`。
- 对希望省 UI 的 Scripted World：可选 `flow:"standard"`，作者在 iframe 里用自己的规则/状态机实现 `WorldRuntime` 协议并返回 `StateView`，宿主直接用标准界面渲染；可复用 SDK 的标准事件运行时，也可以只借界面。
- 对 Declarative World：由 SDK 通用事件运行时在 iframe 中算出 `StateView`；宿主标准 UI 渲染。之后若作者想定制局部，再走 slot/自定义运行时覆盖，而不是重写整套页面。

**流程与宿主能力**

- 新流程编排以 `WorldRuntime` 为轴：`WorldDirectory` 选出条目的 `runtimeKind`、`flow`（`standard`/`custom`）、`uiMode`，`PluginWorldController` 负责建立运行时适配器并驱动 `StateView` 或自绘舞台。
- 可选的标准能力包（按 manifest/世界声明 + 权限确认）：`host.metaSummary`（脱敏的强化/羁绊加成）、`host.bondTalentIds`、`host.talentPool` 等，经 `RunContext` 或宿主 RPC 提供。标准 SDK 可用它们实现“像内置世界一样”的开局；不需要的插件世界不请求、不获取。首版先做 `host.metaSummary`/基础开局参数，完整元进度与经验雨接入另列里程碑。
- 引擎拆分/适配不改变 `EngineCore` 公开 API 对 `tools/simulate.mjs` 与 E1–E3 测试的兼容；新增的运行时/视图接口是附加层。

### 5.1 插件包 v2 与 manifest v2（`apiVersion: 2`）

- 包是单文件 ZIP（建议扩展名 `.isekai-plugin` / `.zip`），根目录有一个 `manifest.json`；包含 runtime JS、世界 JSON、UI 资源等。
- 导入时在内存解压/校验：拒绝 `..`、绝对路径、符号链接、重复条目、过高压缩比与超限文件；限制总解压大小、文件数、单文件大小与允许的 MIME 类型（实现可选用本地 vendored 小型解压库或浏览器 `DecompressionStream`，不引入构建链）。
- 校验后包内容不可变地按 `scope + pluginId + version` 存入库；包声明内容 hash。更新是“安装新版本 → 原子切换启用版本”，保留旧版本记录供回滚/存档提示用，避免中途文件不一致。
- v2 manifest 草案：

```json
{
  "format": "isekai-plugin",
  "apiVersion": 2,
  "id": "author.arcadia",
  "name": "阿卡迪亚合集",
  "version": "1.2.0",
  "permissions": ["content:worlds", "world:runtime", "storage"],
  "storage": { "quotaBytes": 1048576 },
  "worlds": [
    { "id": "arcadia", "name": "阿卡迪亚", "description": "蒸汽与魔法",
      "icon": "assets/arcadia.png", "runtime": "runtime/arcadia.js",
      "flow": "custom", "uiMode": "custom" },
    { "id": "lantern", "name": "长夜灯会",
      "runtime": "runtime/sdk-standard.js", "flow": "standard", "uiMode": "host" },
    { "id": "tiny", "name": "纸片小镇", "data": "worlds/tiny.json" }
  ],
  "ui": []
}
```

  字段仅为示意，M0 用 JSON Schema 固化。
- 新权限（与现有 `read:session` / `read:history` / `write:ui` / `storage` / `network` / `content:events` 并列）：
  - `content:worlds`：声明世界并加入目录；数据型世界必需。
  - `world:runtime`：以可执行 runtime 在世界舞台承载自定义玩法/界面；Scripted World 必需。
  - `ui:slots`：向宿主既有页面贡献 iframe 小部件。
  - 权限确认框必须用用户能懂的话解释：“该插件可在自己的沙箱页面内绘制任意界面并运行任意逻辑；仍不能访问宿主页面/存档，除非授予对应宿主机能力”。网络、storage 权限仍单独申请。
- 一个插件可贡献多个世界；世界在包内用局部 id，**宿主规范世界 id** = `px-<hash8(pluginId)>-<localWorldId>`（符合 `^[a-z0-9][a-z0-9_-]{0,63}$`，截断到 64 内），跨插件零碰撞、重装稳定，存档只记规范 id。显示名不参与身份。
- **旧插件平台全部废弃**：旧 manifest/entry/EventPack/storage/notify 入口、旧 `web/plugins/*` 实现、旧 `plugin_state` 与旧 IndexedDB 源码数据都不进入新系统；不做数据迁移或双轨共存。新平台只认本 ADR 的 `apiVersion: 2`、包格式与安装库。

### 5.2 安装库与存档解耦

新增 **PluginLibrary**（IndexedDB 新库，沿用现有账号/模式 scope 规则；local 为 `local`，hosted 为账号 scope），替代“把插件定义塞进存档”：

| 归属 | 内容 |
|---|---|
| PluginLibrary（B 端/本机账号级） | 已安装包（不可变文件 + hash + 版本）、启用状态与启用版本、解析后的世界目录元数据、权限授权记录、插件全局 storage、兼容/SDK 版本 |
| 每份存档 `activeRun`（存档级） | 正在进行的插件世界运行快照：世界规范 id、插件 id/版本、不透明 JSON snapshot、摘要/时间等 |
| 人生流水 `lives` | 结束时的标准摘要（world、年数、事件数、原因、属性、展示文本等，沿用现有列） |

- **安装/禁用/卸载不再随切换存档改变**；禁用/卸载也不应自动清空已有 `activeRun`。
- 不再读写旧 `plugin_state` 里的插件记录（旧记录随旧存档字段存在即可，不迁移、不嗅探、不导入）；新平台不再把世界定义/源码/大 event pack 抄进每份存档。旧插件源码 IndexedDB 库同样不迁移。
- 首版不跨设备同步库：换设备需重新导入插件包；之后可做账号级服务端库同步（需要大小配额与下载校验），不在首版承诺里。
- 目录元数据（世界卡片）持久化在库里，**首页渲染/续玩按钮不依赖 iframe 启动**；只有进入世界才启动 runtime iframe。

### 5.3 WorldDirectory 与统一启动路径

- 新增宿主侧 `WorldDirectory` 门面，统一给 UI：
  - `kind: 'core'`：来自 `IsekaiContent`（内置 + 内容世界）；`runtimeKind:"local"`，宿主构造 `LocalCoreRuntime`。
  - `kind: 'plugin'`：来自 PluginLibrary 世界目录：规范 id、插件 id/版本、显示名/描述/图标、排序、randomSelectable、`runtimeKind:"sandbox"`、`flow:"standard"|"custom"`、`uiMode:"host"|"custom"`、可用性/不可用原因、所需能力/最小 SDK 版本。
- `IsekaiContent.payloadMap()` / `WORLD_DATA` 只保留 core/content 的 payload；插件世界不伪装成宿主 payload。玩家流程统一由 `WorldLaunchService` 依据目录条目构造运行时与呈现适配器，不再为插件世界复制一套世界→游玩流程。
- `IsekaiContent.isBuiltinLayout()` 判断“只有核心三世界”；只要目录里出现插件世界，世界页切动态卡片布局（复用现有 `world-panel--dynamic`，插件卡片加“插件”徽标）。
- 新增 `WorldLaunchService`（或同类中央路由）：卡片/随机/续玩点击按 `kind` 分流：
  - core：`LocalCoreRuntime` + 现有标准流程；不再存在 EventPack 注入与 `packsReady` 等待，引擎/流程回归以 E5 等价测试为准。
  - plugin：`SandboxWorldRuntime` + `flow/uiMode` 对应控制器；standard 模式复用宿主标准页面，custom 模式进入 `#screen-plugin-world` 自绘舞台。
- 世界卡片与“继续上一世”要做成**可重绘**：
  - 插件库目录就绪/安装/启用/禁用/升级后通知目录变化，重新渲染世界页与 `paintResume()`。
  - `app.js` 的启动顺序改为：Store open → PluginLibrary/catalog 加载（不等 iframe）→ 渲染首页与续玩；world entry 需要时才懒启动运行时。
  - `paintResume()` 的 label/kind 查 `WorldDirectory`；插件世界缺少插件/被禁用/版本不兼容时**不要隐藏或删除 run**，显示“需要插件 X（未安装/已禁用/需 vN）”的不可用状态与处理入口。

### 5.4 世界运行时协议（WRP）与官方 SDK

**宿主 ↔ iframe 的消息协议**（WRP，示例，M0 固化 schema）：

```text
共用握手与宿主服务：
  host → runtime: runtime.init  { apiVersion, sdkVersion, worldId, pluginId, flow, uiMode, permissions, locale, themeTokens }
  runtime → host: runtime.ready { worldId, runtimeVersion, saveSchemaVersion, capabilities }
  host → runtime: host.resize / host.visibility / runtime.dispose / runtime.serialize
  runtime → host: host.storage.get/set   （需 storage 权限）
  runtime → host: host.net.request       （需 network 权限，现有代理规则）
  runtime → host: host.notify / host.metaSummary / host.talentPool / host.bondTalentIds（按能力与权限）

flow="standard"（宿主驱动流程、渲染 StateView）：
  host → runtime: runtime.start   { seed, context? }
  host → runtime: runtime.restore { snapshot, summary, pluginVersion }
  host → runtime: runtime.dispatch{ command:{ type:"choose"|"proceed"|"setup"|"giveUp"|自定义, ...args } }
  runtime → host: { result:true, view:StateView, snapshot?:RunSnapshot, terminal?:FinishSummary }
  host 每次拿到 view 后渲染，并将随结果给出的 snapshot 交给 checkpoint 队列

flow="custom"（插件自绘完整玩法/界面、主动推进）：
  host → runtime: runtime.start / runtime.restore
  runtime → host: run.update    { view?:StateView, summary?:CheckpointSummary, snapshot?:RunSnapshot }
  runtime → host: run.checkpoint{ snapshot, summary }
  runtime → host: run.finish    { summary:FinishSummary }
  runtime → host: run.exit      { reason:"home"|"give-up"|"error", message? }
```

- 所有消息带 `v:2`、channel、surface id、一次性/会话 nonce；校验 `event.source === iframe.contentWindow`；每次有 256 KiB 单消息上限、速率限制、请求超时；host 对 checkpoint 做背压（同一时刻至多一笔在途，合并/拒绝过频写入）。
- `runtime.init/ready` 握手超时（例如 10s）报可重试错误；iframe 崩溃/无心跳不会杀死宿主，显示错误层并保留上一次已确认 checkpoint。
- **Run 操作全部异步**：`WorldRuntime.dispatch` 对应 standard 模式的 RPC 请求；custom 模式由 runtime 主动上报。宿主只做“把快照落盘/返回 ack”“记录人生/清 run/显示结算”；世界内部如何推进、是否用事件引擎，完全由插件/世界包决定。
- standard 模式只要返回合法的 `StateView` 就能直接复用宿主天赋/属性/游玩/结算页面；它背后可以是 SDK 标准事件引擎，也可以是作者自己的状态机。custom 模式的 `uiMode:"custom"` 由插件在舞台 iframe 自绘；两者不是互斥的代码形态，而是世界声明的工作模式。

**SDK（宿主的官方副本，加载到 iframe 内）**：

- 暴露 `IsekaiWorldSDK`（经典脚本或 iframe 内 bundle；不要求宿主构建链）：
  - `defineWorld(localId, definition)`：根据 `flow` 选择实现方式：
    - standard：`init(ctx)`、`onCommand(command, ctx)` 返回 `{view, snapshot?, terminal?}`，或直接用 `sdk.flow.createEventFlow(worldData, rules?)` 得到标准流程；
    - custom：`mount(root, ctx)`、`restore(snapshot, ctx)`、`dispose(ctx)`，用 `ctx.run.checkpoint/finish/exit` 主动推进；
  - `sdk.engine`：宿主同版本引擎内核的沙箱副本与适配器（事件/属性/资源/机制钩子/序列化）；这里的同步 hooks/`registerMechanics` 只存在于 iframe 副本，不影响宿主。
  - `sdk.flow`：把标准事件状态转成 `StateView`、处理命令与存档的通用流程层；Declarative World 直接由它驱动。
  - `sdk.ui`：custom 模式可选的 DOM 辅助与主题 token；作者也可直接操作自己 iframe 内的 `document` 画任意布局/Canvas/表单。
- 对 Declarative World：不需要作者提供 runtime；宿主启动官方通用 runtime（在 iframe 中），加载包内 `world.json`（事件/属性/资源/HUD/主题/初始规则），用 `sdk.flow` + `sdk.engine` 产出 `StateView`，由宿主标准界面渲染。世界 JSON 沿用现有内容世界字段并加 v2 打包（字段在 M0 固化），因此已有内容世界数据可复用为新插件世界数据（新平台仍只接受 v2 包）。
- SDK 只是便利层：没有 SDK 的第三方也可直接实现 WRP；宿主不解析执行作者传来的代码/规则，iframe 内代码由浏览器 sandbox 隔离。
- SDK 与宿主 `apiVersion` 分开版本化；库中记录每世界所需 `minSdkVersion`/`minApiVersion`，不满足时在目录中标记不可用，不启动。

**界面归属**：

- `uiMode:"host"`：宿主用标准组件渲染 `StateView`（可带 `sdk.ui` 主题），可按 §5.6 在标准页面中嵌入插件 slot；`uiMode:"custom"`：插件世界的可玩区域由 iframe 自绘（`#screen-plugin-world` 内的 stage），支持自定义 HUD、按钮、动画、音频（首 gesture 后 iframe 自己处理）、Canvas 等。
- 宿主仍拥有不可覆盖的外壳：顶部返回/主页、加载态、错误态、插件标识、权限提示、宿主自己的确认对话框（z-index 永远高于 iframe）；iframe 只在自己的矩形内显示，不能 fullscreen 覆盖宿主或改变 URL/打开弹窗（sandbox 不加 `allow-same-origin/allow-top-navigation/allow-popups/allow-forms`；需要外链由宿主提供受控 RPC，首版可不提供）。
- `run.finish`/标准结果 `terminal` 后由宿主显示结算并记账（复用现有结算页风格），`run.exit` 返回主页但保留当前 run；只有显式“放弃/重开”经宿主确认后才清 run（具体交互在实施里程碑定稿）。

### 5.5 存档、续玩与结局

**`activeRun` v2（示意，M0 固化）**：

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

- core/content run 不带 `kind` 或 `kind:"engine"`，结构与现行完全一致；插件 run 用独立分支，旧存档读入零迁移。
- `snapshot` 必须 JSON 可序列化、宿主可 `JSON.parse(JSON.stringify(...))` 校验；首版上限建议 512 KiB/次、单 run 仅保留最新确认快照，超限回 `RUN_SNAPSHOT_TOO_LARGE`。
- 宿主 checkpoint 复用 `CheckpointCoordinator.markRun` / `StoreCompat` 的串行写链；`run.checkpoint` 只有在宿主确认落盘后才回 ack；`run.finish` 走 `critical`：先 flush 已排队 checkpoint，再 `recordLife` 原子地清 activeRun（沿用现有 `Store.recordLife` 清 run 的语义）。
- `Store.recordLife` 的摘要由宿主归一化：`world` 用规范 id；`years` 来自受校验的非负整数；`events` 截断/限长；任意展示文本只当文本；保留现有 `lives` / `life_events` 列，**不改 SQLite 表**。人生流水的世界名查目录；插件已卸载时回退显示规范 id（可选以后存 `world_label` 的展示快照，另议）。
- 续玩条件：插件已启用、包版本存在、API/SDK 兼容；运行时 `world.restore(snapshot, summary)` 返回成功/失败。失败时保留 run 并显示原因，让用户重试/启用插件；不得自动清 run。
- 版本迁移：runtime 声明 `saveSchemaVersion`；SDK/宿主把 `snapshotVersion` 传给 `restore`，由插件在 `restore` 里自行迁移；需要宿主协助迁移时可加可选 `migrate` 命令（后续）。无法迁移则保留存档并提示，不丢数据。
- 存档导入/导出包沿用 `activeRun`、`lives` 等现有结构（新增字段在 `contracts/save-snapshot.schema.json`、`save-bundle.schema.json` 中放行，并把 `activeRun.world` 从三值 enum 改为世界 id 正则/分支）。插件包本体不随存档导出；目标设备缺插件时显示缺失状态。
- `AppRunState.buildRun/restoreSession/lifeRecord` 增补分支：core 继续委托 `Session.toRunState`；plugin 由 `PluginWorldController` 构造/消费 run 与摘要，不触碰 `World/Session`。

### 5.6 宿主页面 UI Slot（补充能力）

- 除“插件世界内的完整自定义界面”外，`ui:slots` 允许插件为既有页面贡献小部件；宿主持有**槽位目录与几何**。
- 首版槽位宜少而稳（M5 再结合布局定稿），例如：`home.panel`、`world.afterList`、`play.sidebar`、`death.afterSummary`；每项是独立 sandbox iframe，宿主播送尺寸/主题/可见性，插件只在自己框内渲染，不能覆盖宿主按钮/对话框。
- 每个 slot contribution 在 manifest 中声明 id、slot、entry、尺寸模式（`inline`/`card`/`drawer`）、标题；只能读明确授予的上下文（如 `read:session` 的脱敏摘要），写操作只经宿主 RPC（如 `ui.notify`/storage/network），不能直接操作宿主 DOM。
- 槽位加载失败/插件禁用只影响该槽位，并显示降级占位，不阻塞宿主页面；宿主对 slot iframe 同样应用消息限额、超时与心跳。

### 5.7 安全与资源模型

- 所有插件 iframe：`sandbox="allow-scripts"`（opaque origin），无 `allow-same-origin`、`allow-popups`、`allow-forms`、`allow-top-navigation`。iframe 内无宿主 cookie、localStorage、IndexedDB、`window.parent` 文档访问。
- 宿主主世界绝不 `eval`/`import`/`<script>` 加载插件内容；只把包文件和官方 SDK 交给 iframe。
- 消息：nonce + `source` 校验、版本/shape 校验、限长、限频、超时；未知方法拒绝并记录插件错误。
- 网络：继续走宿主 `fetch` 代理，但补齐：重定向后 origin 复验（`redirect:'error'` 或手动逐跳白名单）、无宿主 Cookie（`credentials:'omit'`）、速率/大小限制；CORS 不作为安全边界。
- 存储：插件全局 storage 配额沿用 manifest；run 快照单次/总量限额；IndexedDB 配额错误显式上报，不假装保存成功。
- 生命周期：安装/启用/升级/禁用/卸载有明确状态；运行时崩溃/握手超时/连续错误显示“重试/返回主页”；不自动删 run。签名/来源校验仍未做——包 hash 只防损坏不防恶意作者；商店签名/信任源不在首版。
- 防 UI 欺骗：插件 iframe 外框与“插件内容”标识由宿主渲染；任何宿主确认按钮不在 iframe 内由插件绘制。

## 6. 对现有代码的影响面（大改落点）

| 区域 | 变更 |
|---|---|
| 新增 `web/extensions/`（建议目录） | `manifest-v2.js`、`package-loader.js`（ZIP/校验）、`library.js`（IndexedDB 安装库/scope）、`world-directory.js`、`world-runtime-host.js`、`world-controller.js`、`slot-host.js`、`protocol.js`、`sdk/*`（沙箱内 SDK/通用运行时）；具体文件拆分 M0/M1 定 |
| **引擎层（允许改）** | 新增运行时/内核边界模块（建议 `web/core/engine/runtime.js`、`view.js`，必要时把纯状态/规则/序列化从 `engine-core.js` 拆出并在 `engine-entry.js` 聚合）；引擎公开 API 与默认算法兼容；`LocalCoreRuntime` 包装同步 `World/Session`，`StateView` 映射；沙箱内用同一内核源码的 SDK 副本 |
| `web/index.html` / `web/app.js` | 新扩展脚本需在 `app.js` 之前加载；启动改为“Store → PluginLibrary 目录与 LocalCoreRuntime 装配 → 首页/续玩 → 插件运行时按需启动”；目录变化重绘；默认核心三世界的启动与交互不变 |
| `web/app/ui/app-shell.js`、`web/app/play.js`、`web/app/ui/*` | 世界页数据源换 `WorldDirectory`；`play.js` 拆成流程控制器 + 运行时调用 + `StateView` 呈现，不再直接依赖 `Session` 内部字段；设置流程按 `flow/uiMode` 路由；新增插件舞台/错误态（`app/ui/` 可加 Preact 组件）；标准 UI 的 DOM/文案/布局保持兼容 |
| `web/app/run-state.js`、`contracts/*`、`tools/contract-check.mjs` | `activeRun` 支持 plugin 分支；修正 `activeRun.world` 旧 enum 与 `extras` 封闭 schema；run/life 摘要校验；不改 `db/schema-v6.sql` |
| `web/plugins/*` | **旧整套插件实现/入口/EventPack/源码存储/测试退休并移除**，新平台用 `web/extensions/` 与管理面板替换；不保留任何旧插件兼容分支或自动迁移 |
| 工具与测试 | `tools/simulate.mjs`、E1–E3、引擎 digest、核心/内容世界 e2e/flow 回归必须继续通过；旧 E4 EventPack/旧 `test_plugin_*.mjs` 随旧平台一并删除/替换；新增运行时一致性测试与 WRP/SDK/浏览器 E2E |
| `web/adapters/store/*`、`tools/store_server.py`、`server/api_v1.py` | `activeRun` 是 JSON blob，理论无需 SQL 变更；只需确保新字段透传、契约/测试沿用；若后续做账号库同步才加服务端 API |
| 测试/文档 | 新增扩展协议/包/SDK/浏览器 E2E；新增 `docs/PLUGIN-WORLDS.md`（或等价现行文档）；旧 `docs/PLUGIN-EVENTPACK.md`、`web/plugins/README.md` 标记/移除为历史；更新 `ARCHITECTURE.md`、`INDEX.md`、`HANDOVER.md`、AGENTS 红线 |

**不动的部分**：既有世界的玩法语义/`EXPECTED_ENGINE_DIGEST`、旧核心/内容世界存档与 run 的读取结果、内容世界构建管线与 E1–E3 既有契约、v6 SQLite 表结构。**可以动的部分**：引擎内部结构、运行时接口/视图层、`app/play.js` 等宿主流程代码、世界注册与首页渲染时序、插件安装/存储模型；**必须移除的部分**：旧插件平台（E4 EventPack 与旧 `web/plugins/*` 插件体系）。

## 7. 分阶段实施计划

> 原则：先把引擎运行时边界和安装库/目录两块地基做稳，再打通“iframe 世界运行时 + 存档/续玩”，最后补无代码数据世界、宿主标准流程/界面与 UI 槽位。M1（引擎）与 M2（库/目录）在 M0 契约确定后可并行，M3 同时依赖两者。每个里程碑独立验证，避免一次性改到无法回归。

### M0：拍板与契约

- 本 ADR 已接受；M0 不再重新拍板路线，直接落实契约、删除清单与验收基线。明确列出**旧插件平台退役清单**：`web/plugins/*`、`docs/PLUGIN-EVENTPACK.md`、`contracts/plugin-manifest.schema.json`（旧 v1，替换为 v2）、旧 `plugin_state`/源码库读写、旧 `test_plugin_*.mjs`、`play.js` 的 `packsReady`/EventPack 等待、`index.html` 旧插件脚本标签。旧数据不迁移。
- 固化引擎契约：`WorldRuntime`、`StateView`、`RunContext`、`RuntimeResult`/`FinishSummary`；列出 `LocalCoreRuntime` 的映射与 `Cell`/UI 兼容要求。
- 固化扩展契约：`plugin-manifest.v2`、`plugin-package`、`world-entry`、WRP 消息、`plugin-run`（activeRun 新分支）；统一状态/错误码（`WORLD_UNAVAILABLE`、`RUNTIME_HANDSHAKE_TIMEOUT`、`RUN_SNAPSHOT_TOO_LARGE`、`RUNTIME_PROTOCOL_ERROR`、`PLUGIN_VERSION_INCOMPATIBLE` 等）。
- 确定 SDK 分发方式（宿主同源静态文件注入/iframe 内 `<script src>`）与默认限制数值。
- 先补/锁定行为特征测试（`EXPECTED_ENGINE_DIGEST`、核心世界事件流、旧存档恢复、标准界面文案与 DOM 钩子），作为后续重构护栏。
- 验收：契约测试可校验正反例；现有核心/内容世界 fast/full 门禁通过（旧插件专项测试按退役清单标记/移除，不作为兼容验收）；交接文档无歧义。

### M1：引擎运行时化（E5 基础改造）

- 在 `core/engine` 增加纯内核 facade / 运行时接口；实现 `LocalCoreRuntime`（内部仍用现有 `World/Session`，同步逻辑包成 `WorldRuntime` Promise 接口），确保内置/内容世界行为、随机序列、toSaveData/restore、simulate 全部不变。
- 将 `StateView` 映射与呈现层接上：逐步把 `app/play.js` 的流程控制从直接访问 `state.world/state.session` 拆出，标准天赋/属性/游玩/结算组件改为接收 `StateView`（保留既有 DOM 结构/文案兼容）。此阶段先用 `LocalCoreRuntime`，所有旧流程与测试应保持等价。
- 为沙箱 SDK 提供同源内核复用入口（可从已验证的内核/适配层生成或按固定文件集合注入）；明确内核 API 版本与兼容规则。
- 验收：核心世界/内容世界 E2E 与核心旧存档测试全绿；`EXPECTED_ENGINE_DIGEST` 和 core/content 行为摘要不变；fast/full 中保留的门禁不回归；新运行时一致性测试覆盖 `start/dispatch/serialize/restore/finish` 与旧 `Session` 的一致结果。旧插件测试不计入。

### M2：插件库 + 世界目录 + 包导入

- 新 `PluginLibrary` IndexedDB 库：ZIP 导入/校验/解压、包 hash、版本记录、scope、启用/禁用/卸载/升级、容量错误；与旧 `plugin_state`/旧插件源码库完全不共用、不迁移。
- 新 `WorldDirectory`：合并内置/内容世界与插件世界目录；支持 entry 的 `flow`/`uiMode`/可用性字段；动态卡片、随机候选、续玩标签、目录变更通知与重绘；`paintResume` 对缺失插件世界显示不可用而非隐藏。
- 替换旧插件面板为新的扩展管理入口；旧 `web/plugins/*` 与旧入口/文档在本阶段或 M5 完成删除（不保留“旧插件”标签页或兼容开关）。
- 验收：可导入含多世界的示例包并出现在世界页；不进入世界；刷新/切换存档安装态不变；坏包/路径穿越/超限/冲突 id 被拒；旧插件专项测试已删除/替换；核心/内容世界门禁全绿。

### M3：沙箱世界运行时 + standard/custom 舞台 + 存档/续玩（核心风险）

- 新增 `SandboxWorldRuntime` / `world-runtime-host.js`（iframe、握手、消息限额、错误/重试、dispose）并与 `WorldRuntime` 同接口；`PluginWorldController` 依据 `flow`/`uiMode` 选择宿主标准视图或 `#screen-plugin-world` 自绘舞台。
- 实现 WRP standard 通道（`runtime.start/restore/dispatch` → `StateView`）与 custom 通道（`run.update/checkpoint/finish/exit`）；宿主按 `runtimeKind` 统一驱动，不再在 `play.js` 写插件专属玩法逻辑。
- `activeRun` plugin 分支 + 契约更新 + `AppRunState`/checkpoint 接入；`WorldScreen`/`paintResume` 动态重绘。
- SDK alpha：`defineWorld`（standard/custom 两种 handler）、`ctx.run.checkpoint/finish/exit`、DOM 根；附两个示例：① standard 模式自写状态机但复用宿主 UI；② custom 模式自绘界面与玩法。
- 验收：安装插件→选世界→standard/custom 世界均可玩→每步保存→刷新后主页出现续玩→恢复同一快照→结束写入人生流水并清 run；禁用/卸载后世界卡消失、run 保留并显示缺失插件；重新启用可恢复；core/内容世界与保留门禁全绿；仓库不再有旧插件入口/旧 EventPack 注入路径。

### M4：Declarative World + 宿主标准流程/SDK

- SDK `sdk.engine` + `sdk.flow`：沙箱内执行标准事件引擎，将状态转 `StateView` 交给宿主标准界面；支持 `world.json` 数据包。
- 世界数据 v2 schema（复用内容世界的 events/attributes/resources/property/hud/theme 字段，另加世界元数据、初始状态、可选规则配置），校验器在宿主导入/启用时检查；示例无代码世界包；文档化如何用事件设计器导出数据并打包。
- 可选标准宿主能力桥接：经用户确认的 `host.metaSummary`、`host.talentPool`、`host.bondTalentIds` 等，供 SDK/flows 实现与内置世界相近的开局；暂不默认启用全部元进度/经验雨/投票。
- 验收：只有 JSON 的包安装后可以直接游玩、存档、续玩；standard Scripted、Declarative、custom 世界同目录共存；宿主标准 UI 正确渲染不同世界的 `StateView`。

### M5：宿主 UI Slot + 生命周期加固 + 收尾

- `slot-host.js` + 槽位贡献 manifest + 首批宿主锚点；权限确认、槽位失败降级、消息限频/超时、网络重定向修复、心跳/崩溃提示。
- 升级/回滚/降级路径测试；导入导出与 hosted/local 回归；性能/内存与包体预算；安全测试矩阵。
- 文档与索引、AGENTS 红线、`PLUGIN-EVENTPACK.md`/旧 `web/plugins/README.md` 归档或移除、`CONTENT-WORLDS.md` 关系梳理；确认旧插件体系没有残留入口/测试/存储依赖。
- 验收：自定义 slot 在宿主页面显示且不能越界/覆盖宿主 chrome；无权限拒绝；全量门禁通过；核心/内容世界行为不变；旧插件体系已完整退役。

## 8. 测试/验收矩阵（关键项）

- **引擎重构护栏（Node/fast + 现有 E2E）**：对同一份世界、seed、命令序列，`LocalCoreRuntime` 与旧 `Session` 的 attrs/resources/current/history/consume/结局/序列化结果逐项一致；`EXPECTED_ENGINE_DIGEST` 不变；旧存档/旧 run 读入结果不变；标准界面 DOM 钩子与可见文案不回归。
- **结构化（Node/fast）**：manifest v2、ZIP 安全、世界目录命名/冲突/目录合并、`StateView`/插件命令与 plugin-run 契约、摘要/snapshot 限制、权限矩阵、协议消息校验、版本比较/迁移拒绝。
- **真实浏览器（full）**：
  1. 安装示例包→世界页动态卡→standard 世界复用宿主 UI / custom 世界自定义逻辑与 UI 均生效；
  2. checkpoint → 刷新 → 主页续玩 → 恢复同一状态（刷新早于 iframe ready 也不丢）；
  3. finish → 人生流水与结算 → activeRun 清空；`checkpoint` 被拒/超限/超时不会假装成功；
  4. 禁用/卸载→世界卡消失、续玩入口显示缺失插件、run 未被清除、重新启用可恢复；
  5. 插件包升级/存档版本不兼容/迁移失败→保留 run 与可读错误；
  6. declarative 包无 JS、经 SDK 标准流程游玩并续玩；
  7. custom 模式运行时只拿到声明的能力，`host.metaSummary` 等未授权/未请求不返回敏感数据；
  8. slot iframe 正常显示、无权限拒绝、不能访问宿主 DOM/DOM 覆盖宿主；
  9. 恶意插件尝试读 parent/cookie/localStorage/IndexedDB/Store、发超限/超频消息、未授权 net/storage 均被拒或隔离；
  10. core/content 世界与引擎 digest 无变化；无 console/page error。
- **后端**：local 与 hosted 的真实 Store 透传新 `activeRun` 字段；切换账号 scope 不串插件库；导出/导入带插件 run 的存档；无需改表即可升级。
- **模拟器边界**：`simulate.mjs` 仍只跑 core/content 世界；插件世界不进入官方无头模拟/行为 digest（明确文档化）。

## 9. 已知取舍与风险

1. **插件世界与宿主元进度的接入是“可选、分阶段”**：接口和 SDK 会提供标准流程/宿主能力桥接，方便作者做类似内置世界的体验；但首版不强制自动继承所有天赋/羁绊/强化/经验雨/投票。自定义世界仍可完全自建。这样可以先打通运行时，再扩大宿主能力；要“默认完整继承”需要另行确定范围与成本。
2. **仍不改写内置世界规则**：允许改引擎指的是重构运行时/视图/流程接口与复用内核，不是让第三方代码进主世界替换 `magic/xiuxian` 的规则。旧 EventPack 通道随旧插件平台一起废弃；要新玩法就新增插件世界，第三方对宿主既有页面只保留受控 UI slot。未来若要支持受控规则中间件，应在当前沙箱边界和运行时接口上另立扩展，不在首批范围。
3. **宿主不能验证世界逻辑/防作弊**：插件提交 snapshot、结算摘要、名字文本都要按不可信数据处理；本地单机可接受，公开榜单/竞技必须先做服务端验证，不在本方案。
4. **iframe 资源与体验成本**：每个运行世界一个 iframe；内存/CPU 不可强抢占，崩溃/卡死只能靠心跳与用户重试/禁用。宿主提示与加载态必须健壮。
5. **工作量大，且引擎重构有回归风险**：新增一个扩展平台并改 `app/play.js`/视图呈现，不只是加几个 API；必须先建立行为特征测试与 `LocalCoreRuntime` 等价护栏，再做沙箱适配，否则容易伤到内置世界。M3 完成即可交付“可安装、可玩、可存档的自定义世界”；M4 再兑现无代码世界包与完整标准流程。
6. **跨设备/商店延后**：库只在本浏览器 scope；签名/商店/账号同步是后续独立 ADR，不应阻塞 M1–M3。

## 10. 已确认的决策（新会话按此执行）

1. **路线已确认**：采用“引擎运行时化 + 沙箱世界运行时”；引擎可做结构性改造，插件世界与内置世界共用 `WorldRuntime`/`StateView` 流程编排，但第三方规则与自绘 UI 仍只在沙箱 iframe 中执行。
2. **旧插件平台全部放弃**：旧 v1 manifest/entry、EventPack、旧 `plugin_state`/IndexedDB 源码、旧插件面板与测试直接退役，**不迁移、不适配、不双轨**。不把“旧插件测试是否通过”作为验收条件；旧数据是否还能加载不保证。
3. **新世界包只走 v2**：`apiVersion: 2`、ZIP 包、新 `PluginLibrary`（浏览器/账号 scope）；跨设备同步、商店、签名放后续，不阻塞 M1–M3。
4. **标准流程与元进度**：先提供 `flow:"standard"` + `uiMode:"host"` 与自定义/自绘模式；宿主天赋/羁绊/强化/经验雨/投票通过可选 SDK/宿主能力桥接、分阶段接入，不强制所有插件世界继承。
5. **实施顺序**：M0 契约与退役清单 → M1 引擎运行时化（E5） → M2 新插件库/目录/包导入 → M3 沙箱世界运行时与存档（先交付可玩定制世界）→ M4 无代码数据世界/标准流程 → M5 UI 槽位与加固。M1/M2 在 M0 后可并行，M3 依赖二者；每阶段完成核心/内容世界回归与对应新测试。
