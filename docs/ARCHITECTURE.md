# 网页版架构（v6 · 两模式，2026-12-21）

> **架构变更状态（2026-12-19，ADR-0125：M0–M5 全部完成）**：现行插件平台是 `web/extensions/*`（v2 契约/护栏、`LocalCoreRuntime`/`StateView`、`PluginLibrary`/`WorldDirectory`/管理面板、`SandboxWorldRuntime`/Declarative、`slot-host.js` UI slots、心跳/崩溃/网络/升级回滚加固），入口见 [PLUGIN-WORLDS.md](PLUGIN-WORLDS.md)。旧 `web/plugins/*`、旧 EventPack、旧 v1 manifest、`plugin_state` 插件记录、`isekai-plugin-sources` 源码库、旧入口/旧测试均已删除或不再读写，不兼容不迁移；历史文档归档在 [archive/PLUGIN-EVENTPACK.md](archive/PLUGIN-EVENTPACK.md)。

> 口径以 `AGENTS.md`、`docs/decisions/ADR-0106`～`ADR-0109` 为准。本文描述**当前代码**；v1/v4 存储、browser/IndexedDB 离线模式与 `FallbackStorePort` 已删除，文中不再作为现行设计介绍。

## 0. 总览

- 纯静态前端：**没有构建、没有打包器、没有 npm 运行时依赖**，全部经典脚本 + IIFE + 全局变量，由 `tools/serve.py`（local）或 Caddy（remote）静态托管。
- 玩法逻辑在 `web/core/engine/` 与 `web/core/meta/`，只读/纯逻辑，不碰 DOM、网络或存储。
- 持久化：**唯一 Schema v6**（`db/schema-v6.sql`），由 Python 侧 `tools/store_server.py`（local）与 `server/api_v1.py`（hosted）读写；前端只有两个 `StorePort` 适配器：`LocalSqliteStore` / `RemoteSqliteStore`。
- 只保留两种运行模式（`web/runtime/store-default.js` 是唯一模式判定）：

| 模式 | 入口 | 存储 | 说明 |
|---|---|---|---|
| `local`（回环宿主默认） | `start-local.bat` / `start-local.sh` → `tools/serve.py`（默认 `127.0.0.1:8787`） | `LocalSqliteStore` → 同源 `POST /api/v1/store/rpc`，落 `saves/isekai-v5.db`（文件名沿用，内部 schema v6） | 启动器优先系统 Python 3.8+ 且可 `import sqlite3`；否则解压 `vendor/python/` 内置 Windows/Linux x64 运行库 |
| `remote` | hosted `server/api_v1.py` + Caddy；页面 `?store=remote`，或非回环 http(s) 裸入口自动判定（ADR-0126；模板 `/` 302 到 `/index.html?store=remote`） | `RemoteSqliteStore` → hosted API v1 | `HttpOnly` cookie 会话 + CSRF；未登录停在登录/绑定浮层，不写本地 guest 存档 |

- 直接打开 `file://`（无测试钩子）→ `index.html` 内联脚本立即设置 `window.__ISEKAI_FILE_BLOCKED__` / `html[data-file-blocked]`，只显示 `#file-blocked` 静态指引；`runtime-boot.js`、`app.js`、`remote-auth.js`、`resource-loader.js`、`fallback.js` 检测标记后直接跳过，不初始化 Store、不发请求。
- `?localBase=` 与 `?store=remote&remoteBase=` 是**仅测试钩子**（`file://` 下供 `tools/lib/test-local-store.mjs` 等夹具使用）。
- 模式判定（ADR-0126）：显式 `?store=remote` 为 remote；其他显式 `?store=` 值（含 `?store=local` 与旧参数 `browser/v1/v4/dualwrite`）回落 `local`；不带 `store` 参数时，回环 http(s) 主机（`localhost` / `127.0.0.0/8` / `::1`）与非 http(s) 为 local，非回环 http(s) 自动 remote。故意经局域网 IP 访问本地启动器时用 `?store=local`。不读写任何模式记忆，也不靠运行时配置注入。

## 1. 目录与职责

```text
web/
├─ index.html          所有屏幕 <section class="screen"> + 弹窗根节点 + 脚本加载顺序
├─ style.css           全部样式（基础/原版主题 M4/程序化兜底/响应式与桌面多栏/Text Outline）
├─ app.js              装配入口：只创建 state/Coordinator/模块实例并 boot()
├─ designer.html/.css/.js/.core.js  事件设计器（ADR-0116：可视化节点图/检查器/校验/试玩/overlay 导入导出/管理员 Key 门）
├─ audio.js            window.GameAudio：BGM/音效/静音
├─ spine.js            window.SpineView：白洛竹 Spine 立绘（pixi + pixi-spine）
├─ resource-loader.js  window.IsekaiResources：贴图/字体探测、资源恢复、缓存、ui-art-ready
├─ fallback.js         缺资源/文字数据时的程序化简易模式
├─ remote-auth.js      ?store=remote 登录/绑定浮层与常驻云端状态条 #remote-account
├─ core/
│  ├─ content/         registry.js：数据驱动世界注册表（window.IsekaiContent，读 __WORLDS__）
│  ├─ engine/          engine-core.js（事件库/一世状态机/RNG + E1 Mechanics 注册表/钩子 + E2 属性/资源）+ engine-entry.js → window.Isekai + mechanics-loader.js（E3 白名单脚本加载/注册校验）+ runtime-contract.js（ADR-0125 M0：E5/WRP 常量/错误码/限制）
│  └─ meta/            meta-core.js（强化/羁绊/礼包码/经验雨）+ meta-entry.js → window.Meta
├─ extensions/         contract.js（ADR-0125 v2 manifest/package 常量/规范世界 id/SemVer 纯函数；M1+ 扩展库/运行时/SDK 落此目录）
├─ adapters/store/     local-sqlite-store.js / remote-sqlite-store.js（唯二 StorePort）
├─ compat/             store-compat.js：StorePort → window.Store facade
├─ runtime/            store-default.js（模式判定）/ runtime-context.js / runtime-boot.js
├─ app/
│  ├─ run-state.js     进行中一世序列化/恢复/人生流水纯函数（window.AppRunState）
│  ├─ boot.js          启动/存档探测（window.AppBoot.bootPersistence）
│  ├─ checkpoint-coordinator.js  run checkpoint 唯一调度者
│  ├─ event-votes.js   事件赞/踩服务（window.EventVotes）
│  ├─ ui.js            屏幕切换/BGM/音频解锁/主菜单导航（window.AppUI）
│  ├─ play.js          Screen and runtime flow coordinator (window.AppPlay)
│  ├─ play-log.js      Event rows, choices, votes and scrolling (window.AppPlayLog)
│  ├─ plugin-play.js   Plugin checkpoint/result and WRP callbacks (window.PluginPlay)
│  ├─ play-setup.js    World/talent/property setup + WorldCutTo (window.PlaySetup)
│  ├─ meta-ui.js       强化/羁绊/礼包码/经验雨/人生流水/Spine 装配（window.AppMetaUI）
│  ├─ strengthen-fx.js 吸收/飞行/浮动/经验雨球动画（window.StrengthenFx）
│  ├─ scrollbars.js    SimpleBar 封装（window.AppScrollbars）
│  ├─ save-transfer.js 存档包导出/preview/导入 UI（window.SaveTransfer）
│  ├─ store-conflict.js revision 冲突提示（window.StoreConflict）
│  └─ ui/              Preact 组件：html.js / app-shell.js / talent-screen.js / attrs-screen.js /
│                      strengthen-screen.js / bond-screen.js / play-screen.js / log-view.js
├─ extensions/         v2 插件平台：contract / zip / package-loader / library（IndexedDB isekai-plugin-library-v2）/
│                      directory / protocol / world-runtime-host / slot-host / launch-service / panel；sdk/ 为沙箱同源内核与 SDK
├─ ai/                 ai-service.js（预留客户端门面，index.html 不加载）
├─ vendor/             pixi 7.4.2 + pixi-spine 4.0.6（MIT）、Preact 10.29.8 + hooks（MIT）、
│                      htm 3.1.1（Apache-2.0）、SimpleBar 6.3.3（MIT）
├─ data/               magic.js / xiuxian.js / talents.js / worlds.js / meta-data.js / spine.js（生成物；spine.js 不入库）
└─ assets/             运行时游戏资源（本地生成/恢复，不入库）

content/worlds/        世界包 manifest（magic/xiuxian/city + 新内容世界，ADR-0111）
content/events/        事件 overlay / 新世界事件（add/patch/remove 或原始数组）
content/talents/       可选新世界天赋
docs/CONTENT-WORLDS.md 内容型新世界接入说明
docs/ENGINE-MECHANICS.md 引擎机制接口（E1：Mechanics 注册表 / 钩子 / 世界 payload.mechanics）
docs/ENGINE-ATTRIBUTES.md 引擎数据驱动属性/资源/HUD（E2：attributes/resources/property/hud + 事件通用字段）
docs/ENGINE-SCRIPTS.md 机制脚本加载（E3：mechanics.script/minVersion 白名单、IsekaiMechanicsLoader、可信脚本边界）
docs/PLUGIN-WORLDS.md   插件世界/扩展平台（ADR-0125）现行契约：M0–M5 交付、限制/错误码、退役清单与验证命令
docs/archive/PLUGIN-EVENTPACK.md [已归档·已退役] 旧插件声明式事件包（E4，仅历史参考）
docs/EVENT-DESIGNER.md 事件设计器（独立 designer.html、节点图/检查器/校验/试玩/overlay、管理员 Key 门）
web/mechanics/        机制脚本目录（mechanics/<name>.js，可信一方经典脚本，ADR-0114）

db/schema-v6.sql       唯一 Schema（Python Store 读取；JS 不再内嵌 schema）
tools/serve.py         local 静态托管 + GET /api/health + POST /api/v1/store/rpc
tools/store_server.py  local Store 实现（v6 schema、v5→v6 迁移、RPC dispatch）
server/api_v1.py       hosted API v1（认证/存档/人生/投票/导入导出/插件状态）
deploy/                Caddy / systemd / 备份恢复 / 健康巡检 / 告警模板
vendor/python/         内置 Windows/Linux x64 Python 运行库压缩包 + manifest
```

## 2. 脚本加载顺序（`web/index.html` 末尾，不可调换）

```text
data/magic.js → xiuxian.js → talents.js → worlds.js（内容注册表 + 新世界 payload）→ meta-data.js → spine.js
→ vendor/preact/preact.min.umd.js → hooks.umd.js → vendor/htm/htm.umd.js
→ resource-loader.js → fallback.js → core/content/registry.js
→ core/engine/engine-core.js → engine-entry.js → core/engine/mechanics-loader.js → core/engine/runtime-contract.js
→ audio.js
→ runtime/store-default.js
→ adapters/store/local-sqlite-store.js → remote-sqlite-store.js
→ spine.js
→ compat/store-compat.js
→ runtime/runtime-context.js → runtime/runtime-boot.js
→ extensions/contract.js → zip.js → package-loader.js → library.js → directory.js
→ extensions/protocol.js → world-runtime-host.js → slot-host.js → launch-service.js → panel.js
→ core/meta/meta-core.js → meta-entry.js
→ app/event-votes.js → app/run-state.js → app/boot.js → app/checkpoint-coordinator.js
→ app/ui/html.js → talent-screen.js → attrs-screen.js → strengthen-screen.js
→ bond-screen.js → play-screen.js → log-view.js → app-shell.js
→ app/play-log.js → app/ui.js → app/plugin-play.js → app/play-setup.js → app/play.js
→ app/strengthen-fx.js → app/meta-ui.js
→ vendor/simplebar/simplebar.min.js → app/scrollbars.js
→ app.js → app/save-transfer.js → app/store-conflict.js → remote-auth.js
```

- 所有文件都包在 `(() => { ... })()` 中，通过 `window.Xxx` 暴露接口；保持经典脚本，不引入 `import/export` 或打包器。
- 全局：`__WORLD_MAGIC__` / `__WORLD_XIUXIAN__` / `__WORLD_<ID>__` / `__TALENTS__` / `__WORLDS__` / `__META_DATA__` / `__SPINE__`、`window.Isekai`、`window.IsekaiContent`、`window.Meta`、`window.GameAudio`、`window.SpineView`、`window.IsekaiResources`、`window.IsekaiStoreMode`、`window.StoreCompat`、`window.IsekaiRuntime`、`window.IsekaiRuntimeContract`、`window.IsekaiWorldRuntime`、`window.Store`（StoreCompat facade）、`window.App*`、`window.IsekaiUI`（Preact 组件桥）、`window.IsekaiPluginLibrary` / `IsekaiWorldDirectory` / `IsekaiSlotHost` 等扩展平台全局。旧 `window.Plugin*` 已删除。
- `meta-core.js` 必须在 `store-compat.js` / `runtime-boot.js` 之后；`data/spine.js` 必须在 `spine.js` 之前；UI 组件脚本必须在 `app/ui/html.js` 之后、`app/play.js`/`meta-ui.js` 之前。

## 3. 数据格式（`core/engine/engine-core.js` 的 `F` 常量）

事件被压成定长数组以省体积，下标见 `F`：

```js
pid, content, weight, years, jump, yes, no, type, ismain, site, issite, isprofession, profession,
talent_id, istalent_id, deltalent, branchyears, str..charm, lessstr..lesscharm, isstr..ischarm, number, ...
```

- 改字段顺序 = **同时改 `tools/build_web_data.py` 的 `FIELDS`** 并重跑生成器，否则数据全错。
- `web/data/*.js` 全是生成物，不手改：
  - `magic.js` / `xiuxian.js` / `talents.js` / `worlds.js` ← `tools/build_web_data.py`（输入 `content/worlds/*.json` + overlay；旧 `magic.js`/`xiuxian.js`/`talents.js` 无 overlay 时保持字节不变）
  - `meta-data.js` ← `tools/build_web_meta.py`
  - `spine.js` ← `tools/build_web_spine.py`
- 内容型新世界/事件 overlay 规范与步骤见 `docs/CONTENT-WORLDS.md`（ADR-0111）；内置三世界同样由 `content/worlds/{magic,xiuxian,city}.json` 描述，`window.__WORLDS__` 注册表由构建生成，运行期经 `web/core/content/registry.js` 消费。
- 引擎机制接口（E1，ADR-0112）见 `docs/ENGINE-MECHANICS.md`：`engine-core.js` 内置不可替换的 `base` 机制与 `window.IsekaiCore.Mechanics` 注册表；世界 payload 可选 `mechanics`（字符串 id 或 `{id, config}`，内联定义仅运行期 JS），世界包同名字段由构建校验并透传；无 `mechanics` 的默认世界仍走 `base` 原逻辑（digest 不变）。
- 数据驱动属性/资源/HUD（E2，ADR-0113）见 `docs/ENGINE-ATTRIBUTES.md`：世界 payload 可选 `attributes/resources/property/hud`，事件可选 `effects/resourceEffects/gates/resourceGates`（紧凑行仅含扩展字段时追加 45..48 列）；`play.js` / `attrs-screen.js` / `play-screen.js` 按 `world.*` 与 `session.attrDefs/resourceDefs` 渲染属性页与 HUD，默认世界仍是四维属性页 + 8 格 HUD，存档仅在自定义属性/资源世界追加 `attrs/resources`。

## 4. 引擎（`core/engine/engine-core.js`）

- `World`：事件库（id → Rec、pid → 池、roots）；`Rec`：只读事件包装；`Session`：一世状态（attrs、year、talentIds、talents、consumed、current、history）。
- **Rec 解析快照（ADR-0122）**：`Rec` 在构造时一次性解析不可变字段（标量、`_isForArr/_lessForArr/_deltaArr`、`_branchRange`、`_jumpIds`，空 gates/effects 标记）；`row` 构造后只读，需改数据请重建 `World`。`Session` 缓存 `_hooks`，未注册钩子直接走 `base*`；空 gates/effects 跳过查询。
- 关键方法对应原版：`canUse` / `branchYearOk` / `pickFatherEvent` / `pickJumpTarget` / `applyEvent` / `yearChange` / `enter`（`ismain==2` 自动连播）/ `start` / `choose` / `proceed` / `snapshotAttrs` / `describeDelta` / `hasTalent` / `addTalentId` / `removeTalentId` / `toSaveData` / `restore`。
- RNG 为 Unity Mono `System.Random(seed)` 等价实现（`systemRandom`，含 int32 回绕与 `MinValue` 特判，ADR-0098）。
- 天赋有两套表示：`session.talentIds`（`Set<int>`，等价原版 `PlayerMod.talentId`，`canUse` 判它）与 `session.talents`（天赋表中确有记录的项，显示用）；羁绊天赋 89–93 只进前者。
- **运行态与机制状态（ADR-0122）**：`Session.toRunState(worldKey, rootId)` / `restoreRunState(run)` 负责 `activeRun` 整包（`AppRunState.buildRun/restoreSession` 仅委托）；`session.mechanicsState` 必须可 JSON 序列化，非空时随 `activeRun.extras.mechanicsState` 持久化，`start()` 重置、`restore()` 恢复/旧 run 回落 `{}`。
- 引擎只读、不写存储、不碰 DOM；`tools/simulate.mjs` 直接加载它跑无头模拟。
- 事件列 schema 在 `engine-core.js`、`tools/build_web_data.py`、`web/designer-core.js` 三处保持一致，由 `tools/schema_consistency.mjs`（`test_core_equivalence` 内）自动比对（旧 `web/plugins/event-pack.js` 已删除）。

## 5. 元进度（`core/meta/meta-core.js`）

- `Meta.load()` / `Meta.save()`（经 `Store` facade 走 v6 checkpoint）、`upgradeOnce`、`addPoint`、`resetPoints`、`sendGift`、`redeemCode`、`onEnterLife`、`awardLifeExp`、`beginAwardRain`/`debugTriggerRain`/`spawnAwardBall`/`startAwardRain`/`tickAwardRain`/`collectAward`（入队与 `tickAwardFlow` 分步入账，ADR-0101）、`adoptAwardRain`/`awardRainState`。
- 羁绊：`ssrUnlocked`、`bondTalents`、`bondTalentIds`（SR 5/15/20 → 89/90/91；SSR 5/15 → 92/93）、`giftExp`、`bonusToday`、`bonusGifts`、`bonusText`、`talkStage`、`talkFor`、`refreshDaily`。
- 数据结构见 `blank()`：`level / unExperience / useProgressExp / attribute / resetUnmber / powerAtt / wisdomAtt / physiqueAtt / familyAtt / usedCodes / giftTalents / giftDay / unUsedTime / roles[]`。`eventVotes` 已迁出到关系表，**没有 `currency`**（灵元 = 未使用经验 = `unExperience`）。

## 6. 界面与 Preact 边界

- 流程：`advice → loading → home`，`home → world → talents → attrs → play → death`，另有 `strengthen` / `bond` / `giftcode`；`home` 上有「继续上一世」（有进行中一世时显示）、存档导入/导出、云端账号条。
- 启动动画：`Advice` 3.0s → `Loading` 0.4+2.0+0.3s（`LaadingAuido`）→ Start；`?intro=0` 跳过、`?intro=1` 强制、`webdriver` 默认跳过。
- 组件化（ADR-0090～0097）：`app/ui/app-shell.js` 首次渲染主页/世界/健康游戏/加载页与四个弹窗壳；`talent-screen` / `attrs-screen` / `strengthen-screen` / `bond-screen` / `play-screen`（含 `DeathScreen`）/ `log-view` 为整屏组件；`html.js` 暴露 `IsekaiUI = { Preact, hooks, h, html, render, HAS_PREACT }`。
- 业务逻辑与命令式适配仍在 `app/ui.js` / `play.js` / `meta-ui.js`，无 Preact 时保留手写 DOM 回退。
- **非托管命令式容器**不能被 Preact 重渲染清掉：`#log` 的 SimpleBar `.simplebar-content`（Preact LogView root 挂在其下）、`#bd-stage`（Spine canvas）、`#bd-gifts`（礼物网格）、`#award-stage`（雨球）、`#st-fly-layer`（飞行层）、`#bd-gift-panel` 等。
- 外部脚本继续在原 DOM 节点上命令式更新：`resume` 文案、storage badge、`#remote-account`、人生流水、弹窗文本、loading 进度（`app.js`、`save-transfer.js`、`store-conflict.js`、`remote-auth.js`、`ui.js`）。
- 日志滚动走 `AppScrollbars`（SimpleBar 6.3.3，本地 vendor，原生滚动回退）：`#log` 与迁移/导入导出/冲突预览 `pre` 通过 `AppScrollbars.append/clear/setText/scrollToBottom` 更新，不要直接 `innerHTML`/`textContent` 覆盖 SimpleBar 包装结构。
- 视觉分两套：原版主题只在 `html.ui-art-ready` 下生效（`resource-loader.js` 探测关键贴图 + 字体成功后加类）；`html:not(.ui-art-ready)` 是程序化兜底主题，缺资源时仍可玩、不白屏。`docs/UI-SPEC.md` 是原版 `level0` 规格。

## 7. 扩展点什么

| 想加 | 改哪 |
|---|---|
| 内容型新世界 | 新增 `content/worlds/<id>.json` + `content/events/`（overlay 或原始事件数组）+ 可选 `content/talents/`，重跑 `python tools/build_web_data.py data web/data`；无需改 JS/引擎/`index.html`（详见 `docs/CONTENT-WORLDS.md`）。可选 `mechanics: {id, config?}` 可引用已注册机制（E1，ADR-0112） |
| 机制型新世界（E1+E2+E3）与第三方扩展 | 世界包声明 `mechanics`（`{id, config?, script?, minVersion?}` + 可选 `attributes/resources/property/hud`），机制脚本放 `web/mechanics/<name>.js` 并由 `IsekaiMechanicsLoader` 在构造 `World` 前按白名单加载/校验；脚本内调用 `Isekai.registerMechanics(id, {version?, attrs?, config?, hooks})` 注册条件/效果/结局/生命周期钩子；自定义属性/资源/HUD 数据驱动（E2）。第三方玩法/界面只走 `web/extensions/` 的 v2 沙箱世界与 `slot-host.js`（见 `docs/PLUGIN-WORLDS.md`），不进入 `WORLD_DATA`/可信机制脚本；旧 EventPack 已退役 |
| 新界面 | `index.html` 加 `<section class="screen" id="screen-xxx">`；`app/ui.js` 的 `show()`；对应屏幕逻辑放 `app/{play,meta-ui}.js` 或新组件（`app/ui/*.js` 并加入 `index.html` 加载顺序、`html.js` 之后） |
| 新普通存档字段（`profile` 内） | `core/meta/meta-core.js` 的 `blank()` / `normalize()` 与 UI；v6 整体写进 `save_state.data_json`，不改 SQL 列、不改 Python 字段映射、不需要 `ALTER TABLE` |
| 新关系表/索引（`lives`/`life_events`/`event_votes`/`event_stats`/hosted 认证） | `db/schema-v6.sql`，并同步 `tools/store_server.py`、`server/api_v1.py`、备份/恢复校验与迁移夹具 |
| 新音效 | 放入 `web/assets/audio/`，`audio.js` 的 `SFX` 表加键，按钮写 `data-sfx="键名"` |
| 换美术 | 覆盖 `web/assets/*.png`（或按 `tools/ui_textures.py` 映射 + `--sync`）；新增资源先同步 relay/APK 再改 `resource-manifest.json` |
| 换 Spine | 替换 `assets/textassets` 原件，重跑 `tools/build_web_spine.py` |

## 8. 存储链路（v6）

```text
核心/UI/插件
   │  window.Store（StoreCompat facade：串行队列 / revision / hydrate / suspended / 事件投票参数转换）
   ▼
StorePort（对象入参）
   ├─ LocalSqliteStore  → 同源 POST /api/v1/store/rpc → tools/serve.py → tools/store_server.py → saves/isekai-v5.db
   └─ RemoteSqliteStore → /api/v1/*（Cookie + X-CSRF-Token）→ server/api_v1.py → hosted.db
```

- `runtime-boot.js`：`local` 创建 `LocalSqliteStore`（`http(s)` 用 `location.origin + '/api/v1/store/rpc'`，`?localBase=` 覆盖）；`remote` 创建 `RemoteSqliteStore`，用非敏感提示位 `isekai.remote.ui.v1.sessionId` 决定是否探测会话；无提示位时置 `__remoteAuthRequired` 并传 `suspended`（阻止初始化期间 `Meta.save()` / 插件恢复自动 `open()` 触发 401）。启动时删除遗留 `localStorage['isekai.remote.session.v1']`。
- 失败语义：**不静默回退**。local 不可达 → `AppBoot.bootPersistence()` 返回 `ok:false`，`app.js` 显示 `#boot-error`（可重试）；remote 未登录/会话失效 → 停在 `RemoteSqliteStore`(closed) + 登录浮层（无「先用本地」按钮）。`StoreCompatAdapter.suspended` 持久化提示/插件状态时阻止自动打开，登录后重载解除。
- schema v6：`save_state.data_json` 存 `{profile, activeRun, awardRain, pluginState}` 一份 JSON；`lives` / `life_events` / `save_revisions` 关系表保留；`event_votes(voter_key, world, event_id, value)` + `event_stats(world, event_id, like_delta, dislike_delta)` 存投票与聚合增量；v5 库首次打开自动迁移到 v6（把 `profile.eventVotes` 搬进关系表并补两表），v4 及更早拒绝 `MIGRATION_REQUIRED`。
- 版本（revision）：`expectedRevision` 冲突返回 `REVISION_CONFLICT`，`app/store-conflict.js` 弹出重新载入/下载本地快照；写请求按 `requestId` 幂等。
- 事件投票：`event_votes` 每 voter 每事件一行（value ±1，取消删行）；local 的 `voter_key = profile:<profileId>`，hosted 为 `ip:<sha256>` 每设备一票；展示 = 事件静态 `like/dislike` + `event_stats` 增量。`web/app/event-votes.js` 批量拉 stats、乐观更新、按 key 串行提交、失败回滚；投票不 bump revision；hosted export 不含全局投票/统计。
- 存档导入/导出：`app/save-transfer.js` 走 StorePort `exportBundle/importBundle`；hosted `/save/import/preview` + commit token；导出不含密码/token/内部 ID。

## 9. 音频（`web/audio.js`）

- `GameAudio.bgm(key)`：`home` / `magic` / `xiuxian`，同名不重启；`sfx(key)`：按 `data-sfx` 显式触发（仅已对齐的原版触发点，不再给所有按钮默认播 `ui`）。
- 自动播放限制：先记 `wanted`，首次 `pointerdown`/`keydown` 才 `unlock()` 补播；静音偏好存 `localStorage['isekai.audio.v1']`。
- BGM 的 `<audio preload="none">`，避免进页面时全量下载；`bgmFor()` 仅 `play`/`death` 返回世界 BGM，其余返回 `home`。

## 10. Spine 立绘（`web/spine.js`）

- 懒加载 pixi/pixi-spine；骨架 JSON 来自 `web/data/spine.js`，运行时把 `PIXI.settings.ADAPTER.fetch` 伪装成 Response、手工 `new PIXI.spine.TextureAtlas(...)`、`<img>` 加载图集贴图，不请求 `assets/spine/bailuozhu.json`（`file://` 测试钩子下 fetch 仍被拦）。
- 画布超采样 `min(3, max(2, dpr*1.25))` + LINEAR/mipmap；一次性动画（聊天/送礼/换动作）播完经 `state.addListener({complete})` 恢复当前角色待机循环。
- 失败静默降级：`SpineView.status` 变 `'failed'`（不创建画布），显示静态头像/兜底。

## 11. 资源加载与简易模式

- `web/resource-loader.js`：探测关键贴图与字体 `Isekai PingFang`，全部成功后给 `<html>` 加 `ui-art-ready`；缺资源时从 relay / 同源 server 恢复，成功后写入 IndexedDB `isekai-resource-cache`（`assets` store，key 前缀 `assetVersion`）；仍失败进入程序化占位。http/https 下同时注册 `web/sw.js`，把同源 `/assets/**` 与 `/data/spine.js` 按需写入版本化 Cache Storage `isekai-assets-<assetVersion>`（ADR-0129），首次加载的既有素材补暖；选世界后 `preloadWorldArt()` 预热游玩页贴图，进入游玩前最多等 8 秒（ADR-0128）。
- `web/fallback.js`：缺图片/音频/Spine/文字数据时生成程序化占位与极简世界，保证不白屏；`fallback-banner` 提示简易模式。
- 配置资源源：`<meta name="isekai-asset-relay" ...>` / `<meta name="isekai-asset-server" ...>` / URL 参数 `?relayBase=&serverAssets=` / `window.__ISEKAI_ASSET_SOURCES__`。

## 12. 扩展平台（`web/extensions/`；ADR-0125 M0–M5）

- 旧 `web/plugins/*`、旧 EventPack、v1 manifest、旧 `plugin_state` 插件记录、`isekai-plugin-sources` 源码库、旧入口/旧测试均已退役，不兼容、不迁移、不双轨；历史说明只在 [archive/PLUGIN-EVENTPACK.md](archive/PLUGIN-EVENTPACK.md)。现行契约/交付见 [PLUGIN-WORLDS.md](PLUGIN-WORLDS.md)。
- `panel.js` 是唯一扩展管理入口：导入 v2 ZIP、权限确认、启用/禁用、版本切换、卸载；独立 IndexedDB 库 `isekai-plugin-library-v2`，与游戏存档解耦。
- 已启用插件世界经 `WorldDirectory` 进入世界页，`IsekaiWorldLaunchService` 按 `kind/runtimeKind/flow/uiMode` 构造 `LocalCoreRuntime` 或 `SandboxWorldRuntime`：runtime 世界在 opaque-origin iframe 跑作者 JS，declarative 世界只传校验后的 JSON 给同源 SDK 事件运行时；插件世界不进入 `WORLD_DATA`、`simulate.mjs` 或核心行为 digest。
- `protocol.js` 逐条校验 WRP v2；宿主/沙箱双方校验 source、opaque origin、nonce、surface、schema、字节/速率/超时/checkpoint ack。M5 起双方都有 `runtime.ping/pong` 心跳（2s × 3 次缺失 → `RUNTIME_CRASHED`，槽位降级占位；世界运行时保留 iframe 与已确认 run，只显示错误/重试）。
- `slot-host.js` 把 `ui/*.html` 作为独立 opaque-origin iframe 挂到四个宿主锚点（`home.panel` / `world.afterList` / `play.sidebar` / `death.afterSummary`）。宿主持有几何、层级与 CSP；小部件只经 SDK bridge/WRP 访问按插件隔离的 storage、通知与声明网络能力，无法读宿主 DOM/Cookie/Token/Store，也不能覆盖宿主扩展面板/确认框。失败只影响该槽位。
- 网络代理仅 HTTPS、精确声明 origin/method、请求 ≤256 KiB、响应 ≤1 MiB、10s 超时、`credentials:'omit'`；严格 `redirect:'error'` 不跟随任何重定向，3xx 同样失败（`PLUGIN_NETWORK_DENIED`）。
- 版本安全：安装新版本不自动切换；启用态切换版本必须拥有目标版本声明的全部权限，失败保持旧版本与原启用态；可回滚到已授权旧版本；卸载导致自动切换且目标版本缺权限时自动禁用。

## 12.1 事件设计器（`web/designer.html`，ADR-0116）

- 独立经典脚本页面：`designer-core.js`（紧凑行↔可读事件、overlay diff/apply、lint、autoLayout、preview payload）与 `designer.js`（三栏节点图/检查器/检查/导出、试玩、草稿自动保存、管理员 Key 门）。基线来自 `IsekaiContent.rawPayload(worldId)`；导出为 `isekai-events-overlay` v1，可被 `build_web_data.py` 直接构建。
- 本地主界面 `.home-tools` 有 `#btn-designer` 入口直达；服务器模式（非 loopback / `?store=remote`）必须经 `POST /api/v1/admin/designer/verify` 校验管理员 Key（`ISEKAI_DESIGNER_KEY` / `--designer-key`；常量时间比较、未配置 503、错误 403、Origin 守卫与限流；成功仅返回 `{designer:true}`，Key 仅存 sessionStorage）。详见 `docs/EVENT-DESIGNER.md`。

## 13. Hosted API 与部署

- `server/api_v1.py`：认证（bind/login/refresh/logout/session，Argon2id）、profile/run/checkpoint/lives/awards/rewards/plugins、save export/import、event-stats/event-votes。限速与登录失败锁定持久化在 SQLite（单机同库共享）；登录失败按 `(账号, IP)` 指数退避，锁检查在 Argon2 之前且响应与密码错同形。
- 写请求必须过：Origin/Referer 白名单（`ORIGIN_DENIED`）、凭证有效、cookie 时带匹配 `X-CSRF-Token`（`CSRF_FAILED`）、`Content-Type: application/json`（`CONTENT_TYPE_DENIED`，`/save/import/preview` 二进制体除外）。
- `--trusted-proxy IP/CIDR[,...]` 只作用于事件投票的 voter IP（解析 `X-Forwarded-For`）；鉴权/限流/allowlist 仍只看 TCP 对端。`deploy/isekai-api.service` 配 `--trusted-proxy 127.0.0.1/32,::1/128` 配合本机 Caddy。
- `deploy/`：Caddy（`/` → `?store=remote`）、`run-hosted.sh` / `run-tool.sh`（优先 `.venv`，否则内置 Linux 运行库；`ISEKAI_RUNTIME_ROOT=/var/lib/isekai/runtime`）、systemd（api/backup/health/alert）、备份恢复与巡检模板。
- AI（`server/ai_service.py` + `web/ai/ai-service.js` + `contracts/ai-*.json`）：按决定只保留边界与策略层，默认关闭、不接路由、不发网络。

## 14. 已删除的历史机制（不要再引入）

- `BrowserSqliteStore`、`web/adapters/store/sqlite-core.js`、`schema-v6.js`、`web/vendor/sql.js/`、`web/compat/fallback-store-port.js`、`web/store.js`、`web/store-mode.js`、`web/compat/legacy-store-port.js`、`web/compat/dual-write-store-port.js`、`web/engine.js`、`web/meta.js`。
- `?store=browser`、`?store=v1`、`?store=v4`、`?dualwrite=1`、`isekai.store.mode` 模式记忆、`localStorage['isekai.meta.v1'|'isekai.run.v1']` 存档、IndexedDB `isekai-wasm-v2` / `isekai-wasm-v5` 存档。
- v1/v4 相关测试与迁移脚本（`test_browser_entry` / `e2e_browser` / `test_fallback_mode` / `test_migrate_v4_v5.*` / `migrate_v3_v4.py` 等）。当前测试清单见 `docs/TESTING.md`。


## 2026-12-21 Architecture sync

- Entry loads `core/engine/runtime.js`, `vendor/three/three.min.js`, and `app/ui/home-cycle.js`.
- `home-cycle.js` owns optional home visuals; `resource-loader.js` and `sw.js` manage assets. Game saves remain SQLite v6; the plugin library is separate.
- The magic continuation is content data in `content/events/magic-bellfall.json`; engine and original event table are unchanged.
- AppPlay log, plugin checkpoint adaptation, and setup state live in `play-log.js`, `plugin-play.js`, and `play-setup.js`; terminal completion stays coordinated in `play.js`.
