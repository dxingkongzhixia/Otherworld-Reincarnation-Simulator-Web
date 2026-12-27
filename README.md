# 异世界转生模拟器 · APK 逆向 + 网页复刻

对 `source/异世界转生模拟器.apk`（33.97 MB）的完整逆向工程，以及在 `web/` 下复刻的可玩网页版。

> **仓库与镜像**：GitHub 主仓库 <https://github.com/dxingkongzhixia/Otherworld-Reincarnation-Simulator-Web> · Gitee 镜像 <https://gitee.com/marseille1/Otherworld-Reincarnation-Simulator-Web>。日常提交推到 `origin`（GitHub），并同步推送到 `gitee` 远端，两个仓库的 `main` 保持一致。

> **开源仓库资源边界**：APK、解包产物、原始素材、`web/assets`、Spine 运行资源、存档和截图不提交；事件/天赋/礼物等文字数据可以直接提交。缺少图片/音频时页面会自动进入程序化「简易模式」，不会白屏。详见 [docs/OPEN-SOURCE-ASSETS.md](docs/OPEN-SOURCE-ASSETS.md)。

**本地开始玩（一键启动，ADR-0109）**：Windows 双击 `start-local.bat`，Linux/macOS 运行 `./start-local.sh`。启动器优先使用系统 Python 3.8+（需可 `import sqlite3`）；没有时自动解压并调用内置的 Windows/Linux x64 Python 运行库（`vendor/python/`，含 sqlite3 与 argon2-cffi），然后启动 `tools/serve.py` 并打开浏览器。直接双击 `web/index.html`（`file://`）不再支持：页面会立即显示静态指引（不加载应用、不发起请求），旧浏览器 IndexedDB 存档按 ADR-0109 不再读取。本地默认 `http://127.0.0.1:8787/`，端口被占用时会明确报错并提示用 `--port` 改端口；macOS 没有系统 Python 时会提示先安装（内置运行库只覆盖 Windows/Linux x64）。

**开源仓库 clone 后**：事件文字可直接提交；如果 `web/assets` 或 `web/data/spine.js` 缺失，页面会进入程序化「简易模式」（占位图、静音、简易事件），不会白屏。恢复完整资源：

```powershell
# 方式 A：从项目 relay 恢复清单内的资源（含 1.5.9 强化、羁绊贴图）
$env:ISEKAI_ASSET_RELAY = "https://relay.strongholdprotocolcsym.top:51695"
python tools/restore_assets.py --auto --relay-base $env:ISEKAI_ASSET_RELAY

# 方式 B：本地有 APK，从 APK 重建（恢复原版 170 个文件；ai-hq 超分变体仅 relay）
python tools/restore_assets.py --from-apk

# 校验资源（然后再运行 start-local.bat / start-local.sh）
python tools/restore_assets.py --verify
```

详细边界见 [docs/OPEN-SOURCE-ASSETS.md](docs/OPEN-SOURCE-ASSETS.md)。

**存储模式（ADR-0109，仅两种）**：
- **本地一键启动（local）**：`start-local.bat` / `start-local.sh` → `tools/serve.py`，自动打开浏览器；同源 `POST /api/v1/store/rpc`，落 `saves/isekai-v5.db`（文件名沿用，schema 自动为 v6；`--db` 可换），后端不可达时显示明确的重试错误层，不回退浏览器离线库。
- **服务器模式（remote）**：`python server/api_v1.py` + Caddy（部署模板见 `deploy/`）；访问页面用 `?store=remote`，或直接访问非回环主机上的 `/`、`/index.html`（自动判定 remote；Caddy 模板还会把 `/` 重定向到 `/index.html?store=remote`），在页面里登录或绑定账号；会话凭证是服务端下发的 `HttpOnly` cookie，页面读不到 token，登录后主页有常驻的「云端 · 退出云端」状态条。部署/局域网使用时请加 `--allow-origin http://你的页面源`，默认 `*` 只用于本地测试（`file://` 的回显仅在 `Host` 为回环地址时成立）。
- **内置 Python**：`vendor/python/` 内置 Windows x64（Python 3.12.10 embeddable）与 Linux x64（python-build-standalone 3.12.16）运行库压缩包及 `argon2-cffi`，首启校验 SHA-256 后解压到 `.runtime/`（systemd 用 `/var/lib/isekai/runtime`）；详见 `vendor/python/README.md`。服务器启动器 `deploy/run-hosted.sh` 优先 `.venv`，否则自动使用内置 Linux 运行库。
- 回环主机（`localhost` / `127.0.0.0/8` / `::1`）不写参数默认 local；非回环 http(s) 不写参数自动 remote（ADR-0126）；`?store=local` 强制本地（例如故意经局域网 IP 访问本地启动器时），`?store=browser` / `?store=v1` / `?store=v4` / 其他显式旧值均回落 local；直接 `file://` 打开不再支持，旧浏览器 IndexedDB 存档不再读取。
- 当前唯一 Schema 是 **v6**（`db/schema-v6.sql`）：`save_state.data_json` 存 `{profile, activeRun, awardRain, pluginState}`，`lives`/`life_events` 保留关系表，`event_votes`/`event_stats` 存事件投票与跨用户聚合增量。v1/v4 存储与 browser 模式已废弃（ADR-0106 / ADR-0107 / ADR-0109），v5 库首次打开自动迁移到 v6，v4 及更早直接拒绝。
- 事件点赞/点踩：本地模式按当前档案保存在本地 SQLite；服务器模式跨用户聚合、按客户端 IP 哈希每设备每事件一票（`deploy/isekai-api.service` 配 `--trusted-proxy 127.0.0.1/32,::1/128` 以信任本机 Caddy 的 `X-Forwarded-For`），页面显示 = 事件静态基数 + 聚合增量。

## 这个项目做到了什么

| 层 | 状态 |
|---|---|
| APK 解包 / 清单 / 数据提取 | ✅ |
| IL2CPP 反汇编（无需 Ghidra） | ✅ 55832 个方法的地址表 |
| 玩法规则还原 | ✅ 全部来自机器码，见 [docs/REVERSE.md](docs/REVERSE.md) |
| 网页版主线（转生） | ✅ 双世界、事件树、分支、结算、中途续玩 |
| 网页版元进度（强化 / 羁绊 / 礼包 / 经验雨） | ✅ 公式与数据均来自 APK |
| 羁绊天赋 89–93 | ✅ `apply_talents` 阈值已还原：SR 5/15/20、SSR 5/15 |
| 属性变化文案 | ✅ 结构还原（前缀/分隔符两个字面量待确认） |
| 美术 | 原版贴图主题及程序化兜底；relay 支持恢复 1.5.9 强化、羁绊贴图。见[资源说明](docs/OPEN-SOURCE-ASSETS.md) |
| 音频 | ✅ 8 段已导出并接入：3 首 BGM + 5 类音效 + 静音开关，触发点按反汇编对齐 |
| Spine 立绘 | ✅ 3.8.99 骨架（78 骨 / 5 段动画）用 pixi-spine 跑起来，超采样 + 一次性动画回待机 |
| 架构 | ✅ 两模式（local 一键启动 + hosted 服务器）、v6 单一 Schema、事件投票跨用户统计、Preact 渐进组件化、插件正式入口、reverse-kit/运维模板（详见 `docs/HANDOVER.md` 与 `docs/ARCHITECTURE.md`） |
| 存档 | ✅ SQLite v6（local/hosted）；browser/IndexedDB、v1 localStorage 与 v4 存档已废弃，v5 自动迁移到 v6 |
| 插件 | ✅ 页面右上角「扩展」面板（ADR-0125）：导入 v2 `.isekai-plugin` ZIP（沙箱世界 / 声明式世界 / UI Slot）、权限确认、启用/禁用/版本切换/卸载、刷新恢复；旧 EventPack 已退役 |
| 自动化门禁 E2E | `node tools/check.mjs --all` 会运行全部浏览器与 hosted 检查；当前步骤清单见 [CODE-MAP.md](docs/knowledge/CODE-MAP.md)，依赖与排障见 [TESTING.md](docs/TESTING.md)。 |

## 目录

```
isekai-rebirth-simulator\
├─ source\       原始 APK（唯一不可再生）
├─ unpacked\     解包结果
├─ reverse\      Il2CppDumper 产物（dump.cs / script.json / DummyDll）
├─ data\         从 Unity 抠出的原始 JSON（只读基线）
├─ content\      内容型世界包 / 事件 overlay / 天赋（可编辑文字数据，ADR-0111）
├─ assets\       导出的纹理 / 音频 / TextAsset
├─ db\           SQLite 建表脚本（schema-v6.sql，当前唯一 Schema）
├─ saves\        运行期存档库（isekai-v5.db，可删，不入库）
├─ web\          ★ 网页复刻版（含 vendor\ 里的 pixi/preact/htm/simplebar）
├─ server\       hosted API v1（api_v1.py / ai_service.py 预留）
├─ deploy\       Caddy / systemd / 备份恢复 / 健康巡检 / 告警模板
├─ contracts\    JSON Schema 契约与样例
├─ vendor\       python\ 内置 Windows/Linux 运行库；pylibs\ 私有 Pillow 10.4
├─ reverse-kit\  可复现逆向流水线与 evidence 门禁
├─ tools\        全部脚本与测试
├─ docs\         文档系统
└─ start-local.bat / start-local.sh  本地一键启动
```

## 内容型新世界（ADR-0111）

新增内容型世界只需在 `content/worlds/` 写世界包 manifest、在 `content/events/` 写事件（overlay 或原始数组），可选 `content/talents/`，然后运行 `python tools/build_web_data.py data web/data`；无需修改页面/引擎代码，`web/core/content/registry.js` 会让世界选择、开局根、随机世界、BGM、主题与存档自动适配。详见 [docs/CONTENT-WORLDS.md](docs/CONTENT-WORLDS.md)。

## 引擎机制接口（E1 · ADR-0112）

`web/core/engine/engine-core.js` 已把默认规则收口为不可替换的 `base` 机制，并新增 `window.IsekaiCore.registerMechanics(id, def)` 注册表与钩子层（`canUse` / `branchYearOk` / `applyEvent` / `yearChange` / `isEnd` / `describeDelta` / 生命周期通知），`World` 从 payload 的可选 `mechanics` 字段解析机制（世界包同名可选字段由构建透传）。未声明 `mechanics` 的世界仍走 `base`，行为与原实现一致（`EXPECTED_ENGINE_DIGEST` 不变）。详见 [docs/ENGINE-MECHANICS.md](docs/ENGINE-MECHANICS.md)。

## 数据驱动属性 / 资源 / HUD（E2 · ADR-0113）

世界包可声明 `attributes`（自定义属性，含 `initial/min/max`）、`resources`（世界资源）、`property`（属性分配页槽位与点数）与 `hud`（显示哪些属性/资源及顺序）；事件可用通用字段 `effects` / `resourceEffects` / `gates` / `resourceGates` 读写任意属性与资源。省略这些字段时仍是原版八维、四维属性页与 8 格 HUD；历史世界产物/存档与 `EXPECTED_ENGINE_DIGEST` 不变。详见 [docs/ENGINE-ATTRIBUTES.md](docs/ENGINE-ATTRIBUTES.md)。

## 机制脚本加载与权限边界（E3 · ADR-0114）

世界包 `mechanics` 可声明 `script`（仅 `mechanics/<name>.js`，对应 `web/mechanics/<name>.js`）与 `minVersion`；`IsekaiMechanicsLoader` 在选择世界/续玩前按白名单加载经典脚本并校验注册 id/版本，`tools/simulate.mjs` 对机制世界同样自动加载。机制脚本是随 `web/` 分发的一方可信代码；不可信插件仍在 sandbox iframe 内，E3 不开放插件注册机制；旧 EventPack 已随旧插件平台退役。详见 [docs/ENGINE-SCRIPTS.md](docs/ENGINE-SCRIPTS.md)。

## 插件世界与扩展平台（ADR-0125 · M0–M5已完成）

新平台按 ADR-0125 实施：E5 引擎运行时化（`WorldRuntime` / `StateView`）+ 沙箱世界运行时（iframe/WRP v2）+ `PluginLibrary` / `WorldDirectory` / v2 插件包。**M0–M5 已完成**：契约与护栏、`LocalCoreRuntime`/SDK内核 bundle、ZIP包库/目录/管理面板、SandboxWorldRuntime/standard/custom舞台/pluginRun checkpoint续玩结算、**M4 Declarative World**（`declarative-world.schema.json`、无 JS ZIP导入语义校验、iframe内 `sdk.flow.createEventFlow()`官方事件运行时、标准天赋→属性→游玩→结算链路和“潮汐港”示例），以及 **M5 UI Slot 与加固**（`slot-host.js` + `home.panel`/`world.afterList`/`play.sidebar`/`death.afterSummary` 锚点、独立 opaque-origin 小部件、心跳/崩溃降级、网络重定向拒绝、升级/回滚权限矩阵、终局 checkpoint 可重试恢复）。实现进度、限制/错误码、旧插件退役清单与验证命令见 [docs/PLUGIN-WORLDS.md](docs/PLUGIN-WORLDS.md)。旧插件平台整体退役、不兼容不迁移，实现/入口/测试已移除。

> 旧文档 [docs/archive/PLUGIN-EVENTPACK.md](docs/archive/PLUGIN-EVENTPACK.md) 仅作历史参考（已归档并标注退役）。

## 事件设计器（Event Studio · ADR-0116）

独立页面 `web/designer.html`：可视化节点图（局部邻域/搜索跳转/拖拽/缩放/自动布局/小地图）、按岁分组折叠事件库、折叠式渐进披露检查器、实时校验（`weight<1` 保留事件降为 info 不刷屏）、撤销重做、真实引擎试玩、草稿自动保存、overlay 导入/导出（与 `build_web_data.py` 兼容），以及本地 AI 助手（自然语言 AI 检索 + AI 添加接手草稿预览确认）。本地一键启动主界面「事件设计器」入口免 Key 直接进入；服务器模式需要管理员 Key（服务端 `/api/v1/admin/designer/verify`，`ISEKAI_DESIGNER_KEY` / `--designer-key`）。详见 [docs/EVENT-DESIGNER.md](docs/EVENT-DESIGNER.md)。

## 文档怎么读

**先看 [项目知识库](docs/INDEX.md)**，按目的分流：

| 目的 | 文档 |
|---|---|
| 看项目全貌 / 功能清单与评价 | [PROJECT-OVERVIEW.md](docs/PROJECT-OVERVIEW.md) |
| 改网页版 | [ARCHITECTURE.md](docs/ARCHITECTURE.md) → [TESTING.md](docs/TESTING.md) |
| 新增内容型新世界 / 事件 overlay | [CONTENT-WORLDS.md](docs/CONTENT-WORLDS.md) |
| 改造引擎 / 注册机制钩子（E1） | [ENGINE-MECHANICS.md](docs/ENGINE-MECHANICS.md) |
| 自定义属性 / 资源 / HUD（E2） | [ENGINE-ATTRIBUTES.md](docs/ENGINE-ATTRIBUTES.md) |
| 机制脚本加载 / 版本与权限边界（E3） | [ENGINE-SCRIPTS.md](docs/ENGINE-SCRIPTS.md) |
| 插件世界/扩展平台（ADR-0125 · M0–M5 已完成） | [PLUGIN-WORLDS.md](docs/PLUGIN-WORLDS.md) |
| 旧插件声明式事件包（E4，已归档退役） | [archive/PLUGIN-EVENTPACK.md](docs/archive/PLUGIN-EVENTPACK.md) |
| 事件设计器 / 可视化编辑事件 | [EVENT-DESIGNER.md](docs/EVENT-DESIGNER.md) |
| 存档格式 / v6 数据模型 | [SAVE-FORMAT.md](docs/SAVE-FORMAT.md) |
| 跑测试 / 门禁 | [TESTING.md](docs/TESTING.md) |
| 重跑逆向 | [PIPELINE.md](docs/PIPELINE.md) |
| 查游戏规则出处 | [REVERSE.md](docs/REVERSE.md) |
| 美术优化 | [HANDOVER-ART.md](docs/HANDOVER-ART.md) → [UI-SPEC.md](docs/UI-SPEC.md) |
| 素材 | [ASSETS.md](docs/ASSETS.md)、[OPEN-SOURCE-ASSETS.md](docs/OPEN-SOURCE-ASSETS.md) |
| 交接 / 接手 | [HANDOVER.md](docs/HANDOVER.md) 顶部、[AGENTS.md](AGENTS.md) |

## 快速命令

```powershell
node tools/check.mjs --json          # fast gate; inventory in docs/knowledge/CODE-MAP.md
node tools/check.mjs --all --json    # full gate (browser/hosted); inspect the current report
node tools/simulate.mjs 60           # 引擎无头模拟（120 世）
node tools/e2e.mjs xiuxian           # 主流程 E2E（真实 Chrome）
node tools/e2e_meta.mjs              # 灵魂强化 / 灵魂羁绊
node tools/e2e_gift.mjs              # 礼包码
node tools/e2e_local.mjs             # local serve.py 走完一生
python tools/test_content_world.py   # 内容型新世界：世界包/overlay/注册表门禁
node tools/test_engine_mechanics.mjs  # 引擎 E1：Mechanics 注册表/钩子门禁
node tools/test_engine_attributes.mjs # 引擎 E2：属性/资源/HUD/事件通用字段
node tools/test_mechanics_script.mjs    # 引擎 E3：机制脚本加载/版本校验/权限边界
node tools/test_extension_contracts.mjs  # ADR-0125 M0：v2 manifest/package/world-entry/WRP/StateView/plugin-run 契约与常量
node tools/test_m0_baseline.mjs        # ADR-0125 M0：核心事件流 digest、旧核心 run 恢复、标准 UI DOM/文案护栏
node tools/test_local_core_runtime.mjs  # ADR-0125 M1：LocalCoreRuntime 与旧 Session 逐步一致性/恢复/错误/schema
node tools/test_sdk_kernel.mjs        # ADR-0125 M1：SDK 同源内核 bundle 未过期 + 隔离 VM 实跑（改内核固定四文件后先跑 node tools/build_sdk_kernel.mjs）
node tools/test_plugin_package_library.mjs  # ADR-0125 M2：ZIP/包/manifest + PluginLibrary/scope/权限/storage/版本 + WorldDirectory（fast）
node tools/test_extensions_browser.mjs      # ADR-0125 M2 浏览器 E2E：面板导入/权限确认/世界卡/刷新持久化/坏包/禁用卸载/续玩提示（full）
node tools/test_plugin_world_runtime.mjs    # ADR-0125 M3：WRP 校验 + SandboxWorldRuntime↔SDK alpha VM 环回（standard/custom、限额/超时/权限门、fast）
node tools/test_plugin_world_browser.mjs    # ADR-0125 M3 浏览器 E2E：examples/plugins 示例包启动游玩/checkpoint/刷新续玩/结算人生流水/禁用卸载（full）
node tools/test_declarative_world.mjs       # ADR-0125 M4 fast：声明式 ZIP语义校验 + iframe SDK事件运行时 + snapshot restore
node tools/test_declarative_world_browser.mjs # ADR-0125 M4 full：无 JS示例包真实 Chrome安装启用、标准 setup/play/resume/life record
node tools/test_designer_core.mjs      # 事件设计器核心：转换/overlay/lint/布局/预览
node tools/test_event_designer_browser.mjs  # 事件设计器真实浏览器 E2E
node tools/test_content_world_browser.mjs  # 内容型新世界浏览器 E2E
node tools/test_screen_adaptation.mjs  # 屏幕适配 146 项断言
node tools/test_core_equivalence.mjs   # engine/meta 冻结摘要
python tools/test_embedded_python.py   # 内置 Windows/Linux 运行库校验 + 当前平台解压/import
python tools/test_hosted_policy.py     # hosted 安全策略纯逻辑单测（fast）
python tools/test_m4_ui.py             # UI 贴图/manifest/主题接线
python tools/test_resource_guard.py    # 开源资源守卫/relay/APK dry-run
python tools/test_deploy_templates.py  # 部署模板静态检查 + 健康巡检单测
python tools/test_backup_restore.py    # hosted SQLite 备份/恢复（schema v6）
```

完整步骤清单、各测试覆盖内容与依赖安装见 [docs/TESTING.md](docs/TESTING.md)。

## 本地服务

```powershell
start-local.bat                        # Windows 一键（优先系统 Python，否则内置运行库）
python tools/serve.py                  # 直接启动：http://127.0.0.1:8787
python tools/serve.py --port 9000 --no-open --db saves/test.db
```

接口：`GET /api/health`（schema/backend 状态）与同源 v6 StorePort RPC `POST /api/v1/store/rpc`（默认库 `saves/isekai-v5.db`，`--db` 可换）；旧 v1 `/api/save|run|life|lives` 已删除。
详见 [docs/SAVE-FORMAT.md](docs/SAVE-FORMAT.md) 与 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。

## 玩法规则速查（全部反汇编所得）

- 事件池 = `pid` 等于「人生根 id」的记录；每年只抽 `years == 当前年龄` 的
- `branchyears="a-b"` 用区间 + `number%` 概率兜底
- 属性门槛：`isX` 是下限（`>=`）、`lessX` 是上限（`<`）
- `type ∈ {1,2}` 结束一世；`ismain == 2` 自动连播；`ismain == 1` 只出现一次
- `talent_id` 前置要求 / `istalent_id` 获得 / `deltalent` 移除
- 天赋 89–93 由羁绊等级解锁（SR 5/15/20、SSR 5/15），只进 id 列表，天赋表里没有这几条
- `exp_for_level(L) = 5L² + 3L + 100`
- 羁绊升级：SR `13x³+9x²+100`、SSR `18x³+10x²+800`（`x = level+1`）
- 属性变化文案：`属性 力量+3，魅力-2`（`game_session.describe_delta`）
- 引擎 RNG 为 Unity Mono `System.Random(seed)` 等价实现（ADR-0098）

## 已知未做 / 边界

- `describe_delta` 的前缀 / 分隔符两个字面量
- `TalentData` 八维数值字段：当前 native 开局调用链没有读取证据，网页按天赋 id 处理；仍可用真机动态验证
- 都市世界：原版自身「游玩页面待接入」，网页同样禁用
- 真实 iOS/Android 真机安全区最终烟测（CDP 已覆盖 `env()` 管线）
- hosted 多节点分布式限速/TLS-HSTS 真机演练、AI 真实 provider/路由（按决定搁置）

完整清单见 [docs/REVERSE.md](docs/REVERSE.md)、[docs/HANDOVER.md](docs/HANDOVER.md) 与 [docs/PROJECT-OVERVIEW.md](docs/PROJECT-OVERVIEW.md)。

## 版权

素材版权归原作者。本仓库仅本地研究，不对外分发。

Project status and unfinished work: [`docs/PROJECT-STATUS.md`](docs/PROJECT-STATUS.md). License: [`LICENSE`](LICENSE) (GPL-3.0-only for original project code; see [`NOTICE.md`](NOTICE.md) for scope and third-party notices).
