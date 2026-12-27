# 项目知识库

> 🔁 **新会话 / 刚接手 → 先读 [HANDOVER.md](HANDOVER.md) 顶部（最新交接）与 `AGENTS.md`（规则/红线）**。
> 当前口径：**ADR-0109（local 一键启动 + remote 服务器两模式，内置 Python 运行库）**、**ADR-0108（Schema v6）**。下面是按目的分流的导航。
> 仓库：GitHub 主仓库 <https://github.com/dxingkongzhixia/Otherworld-Reincarnation-Simulator-Web> · Gitee 镜像 <https://gitee.com/marseille1/Otherworld-Reincarnation-Simulator-Web>（`origin` 与 `gitee` 双远端，`main` 同步）。

| **Repository / mirror** | [GitHub](https://github.com/dxingkongzhixia/Otherworld-Reincarnation-Simulator-Web) · [Gitee mirror](https://gitee.com/marseille1/Otherworld-Reincarnation-Simulator-Web) |
|---|---|
| **Current code facts / script order / gate inventory** | [Knowledge base](knowledge/README.md) -> [Code map](knowledge/CODE-MAP.md) |
| **Documentation drift findings** | [Audit](knowledge/DOCUMENTATION-AUDIT.md) |
| **Unfinished work and deferred items** | [Project status](PROJECT-STATUS.md) |
| **Project license and third-party notices** | [LICENSE](../LICENSE) / [NOTICE](../NOTICE.md) |

## 我想……

| 你的目的 | 读这些 |
|---|---|
| **直接玩网页版** | Windows 双击 `start-local.bat`，Linux/macOS 运行 `./start-local.sh`（自动开浏览器，默认 `http://127.0.0.1:8787/`）。不要直接双击 `web/index.html`（`file://` 只显示静态指引） |
| **看项目全貌 / 功能清单与评价** | [PROJECT-OVERVIEW.md](PROJECT-OVERVIEW.md) |
| **改网页版 / 加功能** | [ARCHITECTURE.md](ARCHITECTURE.md) → [TESTING.md](TESTING.md) → `AGENTS.md` |
| **改开局、游玩、插件生命周期、结算** | [AppPlay 模块边界](APP-PLAY-MODULARIZATION-PLAN.md) → [应用层入口](../web/app/README.md) |
| **存档 / 数据模型 / 迁移** | [SAVE-FORMAT.md](SAVE-FORMAT.md)（原版三文件 + 网页 v6 SQLite 表结构/接口/迁移） |
| **跑测试 / 门禁 / 依赖** | [TESTING.md](TESTING.md)、[CI.md](../deploy/CI.md) |
| **开源资源边界 / 恢复素材** | [OPEN-SOURCE-ASSETS.md](OPEN-SOURCE-ASSETS.md)、`tools/restore_assets.py` |
| **服务器部署 / 运维** | [deploy/README.md](../deploy/README.md)、[server/README.md](../server/README.md)、[CI.md](../deploy/CI.md) |
| **美术/UI 优化** | [近期视觉调整](VISUAL-DIRECTION-2026-12-20.md) → [1.5.9 版式证据](LATEST-APK-1.5.9-REVERSE.md)；早期规格见 [UI-SPEC.md](UI-SPEC.md) |
| **新增内容型新世界 / 事件 overlay** | [CONTENT-WORLDS.md](CONTENT-WORLDS.md)（world pack / overlay / 注册表 / 步骤）；新世界制作规范、流程与测试清单见 [NEW-WORLD-AUTHORING-GUIDE.md](NEW-WORLD-AUTHORING-GUIDE.md) |
| **魔幻剧情《钟停之后》现行设定** | [剧情总纲](MAGIC-WORLD-STORY-OUTLINE.md) → [五陆地区索引（分大陆剧情/事件/人物）](magic-regions/README.md) → [战力与属性平衡（POWER-SYSTEM）](magic-regions/POWER-SYSTEM.md) → [接入台账](MAGIC-STORY-TRACKER.md) → [原版素材参考](MAGIC-STORY-AND-CHARACTERS.md) → [制作复盘](fiction-content-production-lessons.md) → [通用事件规则](EVENT-AUTHORING-AND-RUNTIME-REVIEW.md)；**通用内容世界辅助审查 v4** `tools/audit_world.mjs --world <id>`（fast gate `world-audit-selftest` + `world-audit-xiuxian`，full-only `world-audit-full`；世界专属断言在 `tools/audit-profiles/`，测试/质检工具，不替代人工审计）；魔幻 v3 兼容包装 `tools/audit_magic_world.mjs`（`magic-audit` + `magic-audit-selftest`，full-only `magic-audit-full`）；可选 Rust 高吞吐模拟器见 `tools/audit-sim-rs/README.md`（fast gate 步骤 `magic-audit-sim-rs`，支持 magic+xiuxian 等基础机制世界并与 Node 审查逐种子差分对拍；测试/质检工具链，非逆向工具，Node 仍为默认回退） |
| **改造引擎 / 机制钩子（E1）** | [ENGINE-MECHANICS.md](ENGINE-MECHANICS.md)（Mechanics 注册表 / 世界 `mechanics` / 钩子契约 / E2–E3 与扩展平台去向） |
| **自定义属性 / 资源 / HUD（E2）** | [ENGINE-ATTRIBUTES.md](ENGINE-ATTRIBUTES.md)（世界包 attributes/resources/property/hud、事件通用字段、存档与页面适配） |
| **机制脚本加载 / 版本与权限边界（E3）** | [ENGINE-SCRIPTS.md](ENGINE-SCRIPTS.md)（mechanics.script 白名单、加载器 API/错误码、应用/模拟器集成、可信脚本边界） |
| **插件世界包 / 自定义玩法与界面（ADR-0125）** | [PLUGIN-WORLDS.md](PLUGIN-WORLDS.md)（**M0–M5 全部完成**：契约/护栏、LocalCoreRuntime/StateView、ZIP 包库/目录/面板、SandboxWorldRuntime/WRP/pluginRun 续玩结算、Declarative World“潮汐港”，以及 **M5 UI slots**、心跳/崩溃降级、网络重定向拒绝、升级/回滚权限矩阵和归档收尾）→ [ADR-0125](decisions/ADR-0125-plugin-world-runtime-and-ui-extension.md) |
| 旧插件声明式事件包（E4，**已归档退役**） | [archive/PLUGIN-EVENTPACK.md](archive/PLUGIN-EVENTPACK.md)（仅历史参考；旧插件平台整体退役，实现/入口/测试已移除） |
| **事件设计器** | [EVENT-DESIGNER.md](EVENT-DESIGNER.md)（独立 designer.html、按岁分组/渐进披露、节点图/检查器/校验/试玩/草稿、AI 检索与 AI 添加、overlay 导出导入、本地入口与服务器管理员 Key 门） |
| **玩法复原矩阵 / 残留项** | [RESTORATION-MATRIX.md](RESTORATION-MATRIX.md) |
| **查某个游戏规则/公式的出处** | [REVERSE.md](REVERSE.md)（逐方法反汇编伪代码与公式） |
| **重跑整个逆向流程** | [PIPELINE.md](PIPELINE.md) |
| **了解游戏原本怎么设计 / 数据字段** | [ANALYSIS.md](ANALYSIS.md) → [DATA-MODEL.md](DATA-MODEL.md) |
| **找某个类有什么方法** | [API-MAP.md](API-MAP.md)（434 个业务类） |
| **找素材（图/音/文本/Spine）** | [ASSETS.md](ASSETS.md) |
| **内置 Python 运行库** | [vendor/python/README.md](../vendor/python/README.md) |

## 文档清单

| 文件 | 内容 | 谁维护 |
|---|---|---|
| `../README.md` | 项目门面：是什么、怎么跑、快速命令、GitHub / Gitee 仓库链接 | 人工 |
| `../AGENTS.md` | **项目规则**：目录职责、改动禁令、测试命令、已知偏差 | 人工 |
| `HANDOVER.md` | **交接单**：最新进度在顶部；下方旧会话记录为历史 | 人工（每轮结束更新顶部） |
| `HANDOVER-V2.md` | v2 架构重构史（顶部有最新口径；§4 起为阶段记录） | 人工 |
| `ENGINE-REMEDIATION-2026-12-18.md` | 引擎整改报告（ADR-0122）：性能热点、schema 一致性门禁、Rec 解析视图、运行态收口与验证结果 | 人工 |
| `HANDOVER-ART.md` | 美术优化交接：分层、资源工具链、各屏可优化项、红线与门禁 | 人工 |
| `INDEX.md` | 本文件，导航 | 人工 |
| `PROJECT-OVERVIEW.md` | 整体功能清单与评价（总览） | 人工 |
| `APP-PLAY-MODULARIZATION-PLAN.md` | AppPlay 实际拆分边界与延期事项 | 人工 |
| `ARCHITECTURE.md` | **网页版现行架构**：两模式、目录职责、加载顺序、引擎/元进度、Preact 边界、v6 存储链路、插件、hosted | 人工 |
| `SAVE-FORMAT.md` | **存档格式**：原版三文件实证 + 网页 v6 Schema、`save_state.data_json`、local RPC / hosted API、迁移 | 人工 |
| `CONTENT-WORLDS.md` | 内容型新世界：World Pack manifest、Overlay、id 保留段、构建/模拟/浏览器测试 | 人工 |
| `NEW-WORLD-AUTHORING-GUIDE.md` | 新世界制作公共规范：设定/事件/触发/战斗/属性平衡/文档/完整测试流程与交付清单；含通用内容世界辅助审查 `tools/audit_world.mjs`（v4，任意 `content/worlds/<id>.json`，世界专属断言放 `tools/audit-profiles/<id>.mjs` 并自动发现、新世界模板 `tools/audit-profiles/_template.mjs`、无 profile 回退 `PROFILE_GENERIC_FALLBACK`、命名场景 `--scenario`；`--full` 按固定种子精确核对 POWER 静态/实测声明（魔幻 73 静态 + 170 实测，含 `claimScenarios` 重跑 `contract200`/`firestone-found`/`firestone-absorb`）并显式登记底本遗留白名单（死池/占位/标记/括号/权重/选项误报）；fast gate 步骤 `world-audit-selftest`/`world-audit-xiuxian`，full-only `world-audit-full`）、魔幻 v3 兼容包装 `tools/audit_magic_world.mjs`（`magic-audit`/`magic-audit-selftest`，full-only `magic-audit-full`）与可选 Rust 高吞吐模拟器 `tools/audit-sim-rs/`（fast gate 步骤 `magic-audit-sim-rs`，支持 magic+xiuxian 等基础机制世界，`--profile/--scenario`、真实 overlay 计数、minroll extras、差分对拍、同步要求；非逆向工具） | 人工 |
| `ENGINE-MECHANICS.md` | 引擎 E1：Mechanics 注册表、属性定义、钩子契约、世界包 `mechanics` 透传与测试 | 人工 |
| `ENGINE-ATTRIBUTES.md` | 引擎 E2：数据驱动自定义属性/资源/属性页/HUD、事件通用 effects/gates、扩展存档与旧存档兼容 | 人工 |
| `ENGINE-SCRIPTS.md` | 引擎 E3：世界包 mechanics.script/ minVersion、IsekaiMechanicsLoader 白名单加载与校验、模拟器加载、可信脚本权限边界 | 人工 |
| `PLUGIN-WORLDS.md` | **ADR-0125 现行契约**：M0 契约、M1 运行时化、M2 包库/目录/面板、M3 沙箱世界/WRP/pluginRun/SDK、M4 Declarative、**M5 UI Slot/心跳/重定向/升级回滚矩阵** 的交付、限制与验证命令 | 人工 |
| `archive/PLUGIN-EVENTPACK.md` | **已归档退役**：旧插件 E4 EventPack（仅历史参考，不迁移） |
| `decisions/ADR-0125-plugin-world-runtime-and-ui-extension.md` | **已接受；M0–M5 已实施**：插件世界包/自定义玩法与界面方案（E5 + 沙箱世界运行时 + 新插件库）；实现进度以 `PLUGIN-WORLDS.md` 为准 |
| `EVENT-DESIGNER.md` | 事件设计器：designer.html 使用、节点图/检查器/校验/试玩、草稿与 overlay 导出导入、服务器管理员 Key（ISEKAI_DESIGNER_KEY） | 人工 |
| `magic-regions/` | **五大陆地区分册**：`README.md` 总索引 + 中央/北/南/西/东五册，含地区剧情总览、长线与底本事件索引、人物、待整理项；另有 `POWER-SYSTEM.md`（属性职责/成长/战斗与寿限门槛数值）与统筹/审计文档；由 `tools/test_magic_region_docs.mjs` 校验编号 | 人工 |
| `TESTING.md` | Gate usage/dependencies/CI and separate procedural-fallback vs original-art acceptance; live inventory is generated from `tools/check.mjs`（含通用审查 `world-audit-selftest`/`world-audit-xiuxian`、魔幻辅助审查 `magic-audit`/`magic-audit-selftest`、可选 Rust 模拟器差分 `magic-audit-sim-rs`，full-only `magic-audit-full` 与 `world-audit-full`） | Manual guide + generated inventory |
| `OPEN-SOURCE-ASSETS.md` | 开源仓库资源边界、repo_guard、relay 恢复、资源加载链 | 人工 |
| `RESTORATION-MATRIX.md` | 玩法/界面/资源复原矩阵与里程碑（2026-12-15 基线；顶部有后续 ADR 状态更新） | 人工 |
| `UI-SPEC.md` | 原版 `level0` UI 规格：1080×1920 页面坐标/尺寸/贴图/文案、模板与 M4 贴图实现映射 | `tools/ui_spec.py` 生成（ADR-0077） |
| `REVERSE.md` | **核心**：逐方法反汇编伪代码与公式、证据索引 | 人工 |
| `reverse-evidence/` | 反汇编审计附录（M3 原始证据 `raw.md` + `summary.json`） | `tools/rev_m3_evidence.py` |
| `PIPELINE.md` | APK → 解包 → 逆向 → 导出 → 生成网页 → 跑起来/验证 | 人工 |
| `ASSETS.md` | 导出的美术/音频/文本/Spine 清单与导出方法 | 半自动（清单来自 manifest） |
| `ANALYSIS.md` | APK 技术分析：引擎、包结构、权限、数据形态 | 人工 |
| `DATA-MODEL.md` | 事件表字段、属性映射、规模统计 | 人工 |
| `API-MAP.md` | 业务类字段/方法签名（脚本生成） | `tools/dump_to_api.py` |
| `AndroidManifest.txt` | 解码后的清单 | `tools/axml.py` |
| `../contracts/README.md` | JSON Schema 契约目录和校验规则 | 人工 |
| `decisions/` | ADR-0001～ADR-0125（按时间；历史决策记录，不代表当前全部仍生效；旧插件 ADR-0063/0115/0123/0124 已被 ADR-0125 取代） | 人工 |
| `human/V2-*.md` | v2 设计期文档（多模式/浏览器离线等旧口径，顶部均有 ADR-0109 历史提示） | 人工（历史） |
| `ai/V2-CONTEXT.md` | AI 工作上下文（已对齐当前两模式/v6 口径） | 人工 |
| `../server/README.md` | hosted API v1 接口、安全、测试与限制 | 人工 |
| `../deploy/README.md` | Caddy/systemd/备份/健康巡检/告警 runbook | 人工 |
| `../deploy/CI.md` | GitHub Actions 工作流与本地等价命令 | 人工 |
| `../vendor/python/README.md` | 内置 Windows/Linux x64 Python 运行库清单与验证 | 人工 |
| `../web/app/README.md` 等 | 各前端子目录模块边界与测试 | 人工 |
| `shots/` | 实机截图（原版 APK）+ 网页版截图（不入库） | 人工 |

## 一句话历史

1. APK 解包 → 发现是 Unity 2022.3.62f1 + IL2CPP
2. 从 SerializedFile 直接抠出明文 JSON 事件表（10742 条）
3. Il2CppDumper + capstone 反汇编出全部玩法规则
4. 用原生 JS 复刻引擎与界面
5. UnityPy 导出美术/音频/三张关键数据表（礼物、对话、兑换码）
6. 音频与 Spine 立绘接进网页版；存档经历 localStorage/SQLite → SQLite WASM+IndexedDB（browser）→ v5/v6 文档模型，最终收敛为 local（serve.py）+ remote（hosted API）两模式
7. 反汇编发现「灵元＝未使用经验」是同一个字段，推翻早期的双货币实现
8. 扫调用点定位到 `PlayerMod.talentId`（天赋真容器）→ 接上羁绊天赋 89–93；还原 `describe_delta` 与 `restore`，据原版 `save_system.save` 从未被调用的事实接出网页版「继续上一世」
9. Preact 渐进组件化（ADR-0090～0097）、原版 UI 美术/字体/音频触发对齐、屏幕适配与桌面多栏
10. Schema v6 + 事件投票关系表/每 IP 一票（ADR-0108）；删除 v1/v4/browser，只保留两模式并内置 Python 运行库（ADR-0109）
