# 文档索引

> 🔁 **新会话 / 刚接手 → 先读 [HANDOVER.md](HANDOVER.md) 顶部（最新交接）与 `AGENTS.md`（规则/红线）**。
> 当前口径：**ADR-0109（local 一键启动 + remote 服务器两模式，内置 Python 运行库）**、**ADR-0108（Schema v6）**。下面是按目的分流的导航。

## 我想……

| 你的目的 | 读这些 |
|---|---|
| **直接玩网页版** | Windows 双击 `start-local.bat`，Linux/macOS 运行 `./start-local.sh`（自动开浏览器，默认 `http://127.0.0.1:8787/`）。不要直接双击 `web/index.html`（`file://` 只显示静态指引） |
| **看项目全貌 / 功能清单与评价** | [PROJECT-OVERVIEW.md](PROJECT-OVERVIEW.md) |
| **改网页版 / 加功能** | [ARCHITECTURE.md](ARCHITECTURE.md) → [TESTING.md](TESTING.md) → `AGENTS.md` |
| **存档 / 数据模型 / 迁移** | [SAVE-FORMAT.md](SAVE-FORMAT.md)（原版三文件 + 网页 v6 SQLite 表结构/接口/迁移） |
| **跑测试 / 门禁 / 依赖** | [TESTING.md](TESTING.md)、[CI.md](../deploy/CI.md) |
| **开源资源边界 / 恢复素材** | [OPEN-SOURCE-ASSETS.md](OPEN-SOURCE-ASSETS.md)、`tools/restore_assets.py` |
| **服务器部署 / 运维** | [deploy/README.md](../deploy/README.md)、[server/README.md](../server/README.md)、[CI.md](../deploy/CI.md) |
| **美术/UI 优化** | [HANDOVER-ART.md](HANDOVER-ART.md) → [UI-SPEC.md](UI-SPEC.md) |
| **新增内容型新世界 / 事件 overlay** | [CONTENT-WORLDS.md](CONTENT-WORLDS.md)（world pack / overlay / 注册表 / 步骤） |
| **改造引擎 / 机制钩子（E1）** | [ENGINE-MECHANICS.md](ENGINE-MECHANICS.md)（Mechanics 注册表 / 世界 `mechanics` / 钩子契约 / E2-E4 路线） |
| **自定义属性 / 资源 / HUD（E2）** | [ENGINE-ATTRIBUTES.md](ENGINE-ATTRIBUTES.md)（世界包 attributes/resources/property/hud、事件通用字段、存档与页面适配） |
| **机制脚本加载 / 版本与权限边界（E3）** | [ENGINE-SCRIPTS.md](ENGINE-SCRIPTS.md)（mechanics.script 白名单、加载器 API/错误码、应用/模拟器集成、可信脚本边界） |
| **插件世界包 / 自定义玩法与界面（ADR-0125）** | [PLUGIN-WORLDS.md](PLUGIN-WORLDS.md)（**M0–M3 已完成**：契约/护栏 + LocalCoreRuntime/StateView + play.js 接入 + SDK 同源内核 + ZIP 包校验/PluginLibrary/WorldDirectory/新管理面板/旧插件删除 + SandboxWorldRuntime/WRP/plugin-run 启动、续玩、结算与 SDK alpha/examples；**下一步 M4**：Declarative World 与标准能力桥接，M5 UI slot/加固待实施）→ [ADR-0125](decisions/ADR-0125-plugin-world-runtime-and-ui-extension.md) |
| 旧插件声明式事件包（E4，**已废弃**） | [PLUGIN-EVENTPACK.md](PLUGIN-EVENTPACK.md)（仅历史参考；旧插件平台整体退役，不兼容/不迁移） |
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
| `../README.md` | 项目门面：是什么、怎么跑、快速命令 | 人工 |
| `../AGENTS.md` | **项目规则**：目录职责、改动禁令、测试命令、已知偏差 | 人工 |
| `HANDOVER.md` | **交接单**：最新交接在顶部（2026-12-18 ADR-0109）；下方旧会话记录为历史 | 人工（每轮结束更新顶部） |
| `HANDOVER-V2.md` | v2 架构重构史（顶部有最新口径；§4 起为阶段记录） | 人工 |
| `ENGINE-REMEDIATION-2026-12-18.md` | 引擎整改报告（ADR-0122）：性能热点、schema 一致性门禁、Rec 解析视图、运行态收口与验证结果 | 人工 |
| `HANDOVER-ART.md` | 美术优化交接：分层、资源工具链、各屏可优化项、红线与门禁 | 人工 |
| `INDEX.md` | 本文件，导航 | 人工 |
| `PROJECT-OVERVIEW.md` | 整体功能清单与评价（总览） | 人工 |
| `ARCHITECTURE.md` | **网页版现行架构**：两模式、目录职责、加载顺序、引擎/元进度、Preact 边界、v6 存储链路、插件、hosted | 人工 |
| `SAVE-FORMAT.md` | **存档格式**：原版三文件实证 + 网页 v6 Schema、`save_state.data_json`、local RPC / hosted API、迁移 | 人工 |
| `CONTENT-WORLDS.md` | 内容型新世界：World Pack manifest、Overlay、id 保留段、构建/模拟/浏览器测试 | 人工 |
| `ENGINE-MECHANICS.md` | 引擎 E1：Mechanics 注册表、属性定义、钩子契约、世界包 `mechanics` 透传与测试 | 人工 |
| `ENGINE-ATTRIBUTES.md` | 引擎 E2：数据驱动自定义属性/资源/属性页/HUD、事件通用 effects/gates、扩展存档与旧存档兼容 | 人工 |
| `ENGINE-SCRIPTS.md` | 引擎 E3：世界包 mechanics.script/ minVersion、IsekaiMechanicsLoader 白名单加载与校验、模拟器加载、可信脚本权限边界 | 人工 |
| `PLUGIN-WORLDS.md` | **ADR-0125 进展/契约**：M0 契约基线、M1 运行时化、M2 包库/目录/面板、**M3 沙箱世界运行时/WRP/plugin-run/SDK alpha/examples** 的交付、限制、验证与下一步 M4 | 人工 |
| `PLUGIN-EVENTPACK.md` | **已废弃**：旧插件 E4 EventPack（仅历史参考，不迁移） |
| `decisions/ADR-0125-plugin-world-runtime-and-ui-extension.md` | **已接受；M0–M3 已实施（契约、运行时化、包库/目录、沙箱世界与续玩）**：插件世界包/自定义玩法与界面方案（E5 + 沙箱世界运行时 + 新插件库）；实现进度见 `PLUGIN-WORLDS.md` |
| `EVENT-DESIGNER.md` | 事件设计器：designer.html 使用、节点图/检查器/校验/试玩、草稿与 overlay 导出导入、服务器管理员 Key（ISEKAI_DESIGNER_KEY） | 人工 |
| `TESTING.md` | **现行测试矩阵**：fast 39 步（34 pass / 5 skip）/ full 63 步（58 pass / 5 skip；ADR-0125 M0–M3 移除 8 个旧插件专项、新增契约/基线/运行时一致性/SDK 内核/M2 包库、M3 WRP/VM 环回与真实浏览器插件世界 E2E）逐项说明、测试钩子、依赖、CI、常见问题 | 人工 |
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
