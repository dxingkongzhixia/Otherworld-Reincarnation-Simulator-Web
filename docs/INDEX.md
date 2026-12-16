# 文档索引

> 🔁 **新会话 / 刚接手 → 先读 [HANDOVER.md](HANDOVER.md)**（现状、下一步、环境事实、别踩的坑）。
> 下面是按目的分流的完整导航。

## 我想……

| 你的目的 | 读这些 |
|---|---|
| **直接玩网页版** | 双击 `web/index.html`。不用读文档 |
| **看项目全貌 / 功能清单与评价** | [PROJECT-OVERVIEW.md](PROJECT-OVERVIEW.md) |
| **存档进 SQLite / 看历史** | 跑 `python tools/serve.py`，然后读 [SAVE-FORMAT.md](SAVE-FORMAT.md) |
| **搞清原版怎么存盘** | [SAVE-FORMAT.md](SAVE-FORMAT.md)（三个存档文件、字段、偏移、单货币证据） |
| **改网页版 / 加功能** | [ARCHITECTURE.md](ARCHITECTURE.md) → [TESTING.md](TESTING.md) |
| **重跑整个逆向流程** | [PIPELINE.md](PIPELINE.md) |
| **了解游戏原本怎么设计的** | [ANALYSIS.md](ANALYSIS.md) → [DATA-MODEL.md](DATA-MODEL.md) |
| **查某个游戏规则/公式的出处** | [REVERSE.md](REVERSE.md) |
| **找某个类有什么方法** | [API-MAP.md](API-MAP.md) |
| **找素材（图/音/文本）** | [ASSETS.md](ASSETS.md) |

## 文档清单

| 文件 | 内容 | 谁维护 |
|---|---|---|
| `../README.md` | 项目门面：是什么、怎么跑 | 人工 |
| `PROJECT-OVERVIEW.md` | 整体功能清单与评价（总览，含已完成/已搁置状态） | 人工 |
| `RESTORATION-MATRIX.md` | 玩法侧全面复原 M0 基线：玩法/界面/资源缺口矩阵、待确认问题与里程碑 | 人工（2026-12-15 专项，2026-12-16 M4 更新） |
| `UI-SPEC.md` | 原版 `level0` UI 规格：1080×1920 页面坐标/尺寸/贴图/文案、模板与 M4 贴图实现映射 | `tools/ui_spec.py` 生成（ADR-0077） |
| `HANDOVER.md` | **交接单**：现状、下一步任务、环境事实、最近的坑 | 人工（每轮任务结束更新） |
| `HANDOVER-V2.md` | v2 架构重构接手单：冻结决策、设计状态、P0 实施顺序 | 人工（v2 主入口） |
| `../AGENTS.md` | **项目规则**：目录职责、改动禁令、测试命令、已知偏差 | 人工 |
| `INDEX.md` | 本文件，导航 | 人工 |
| `ARCHITECTURE.md` | 网页版代码结构、数据流、扩展点 | 人工 |
| `PIPELINE.md` | APK → 网页 的完整流水线与命令 | 人工 |
| `TESTING.md` | 自动化测试与门禁各测什么（v1 玩法 + v2 存储/API/插件/AI 边界/反向/运维） | 人工 |
| `SAVE-FORMAT.md` | **存档格式**：原版三个存档文件 + SQLite 表结构与接口 | 人工 |
| `ASSETS.md` | 导出的美术/音频/文本/Spine 清单与导出方法 | 半自动（清单来自 manifest） |
| `ANALYSIS.md` | APK 技术分析：引擎、包结构、权限、数据形态 | 人工 |
| `DATA-MODEL.md` | 事件表 51 个字段、属性映射、规模统计 | 人工 |
| `REVERSE.md` | **核心**：逐方法的反汇编伪代码与公式 | 人工 |
| `reverse-evidence/` | 反汇编审计附录（M3 原始证据 `raw.md` + `summary.json`；`source/`/`unpacked/`/`reverse/` 本身仍不入库） | `tools/rev_m3_evidence.py` |
| `human/V2-DEVELOPMENT.md` | v2 浏览器服务化、SQLite、插件和 AI 开发方案 | 人工 |
| `human/V2-CONTRACTS.md` | v2 Runtime、Store、存档、插件和 API 契约 | 人工 |
| `human/V2-SCHEMA-V4.md` | SQLite schema v4 表结构、事务和 v3 迁移设计 | 人工 |
| `human/V2-API-V1.md` | 在线 API v1 认证、存档、人生、导入导出和插件接口 | 人工 |
| `human/V2-API-SECURITY-PLUGIN.md` | API 请求/响应包络、游客绑定/密码/session 安全、插件沙箱/权限/联网/postMessage 协议 | 人工 |
| `human/V2-AI-PROVIDER.md` | AI Provider 边界：预留路由、三份 `ai-*.schema.json`、凭证/配额/幂等、不进存档（P11 第一部分，ADR-0060） | 人工 |
| `human/V2-VALIDATION.md` | v2 契约校验分层、样例和测试门禁设计 | 人工 |
| `human/V2-CONTRACT-CHECK.md` | contract-check 命令、输出、退出码和 CI 门禁设计 | 人工 |
| `human/V2-TEST-GATES.md` | tools/check.mjs 分层测试门禁和报告设计 | 人工 |
| `human/V2-FINAL-DESIGN-STATUS.md` | v2 全部设计域、冻结边界和正式实施路线汇总 | 人工 |
| `human/V2-MIGRATION-OPS-UX.md` | app/engine/meta/store 迁移、reverse-kit、Linux 运维、导入导出 UX | 人工 |
| `human/V2-SQLITE-WASM-VALIDATION.md` | SQLite WASM + IndexedDB 技术验证矩阵和持久化协议 | 人工 |
| `human/V2-MIGRATION-V3-V4.md` | v3 → v4 可回滚迁移、映射和验收不变量 | 人工 |
| `human/V2-STOREPORT-COMPAT.md` | StorePort 与现有 window.Store 的兼容层和分阶段切换 | 人工 |
| `../contracts/README.md` | v2 JSON Schema 契约目录和校验规则 | 人工 |
| `ai/V2-CONTEXT.md` | v2 AI 工作上下文、不可破坏事实和任务门禁 | 人工 |
| `decisions/` | ADR 决策记录，保证架构可回溯 | 人工 |
| `API-MAP.md` | 434 个业务类的字段/方法签名（脚本生成） | `tools/dump_to_api.py` |
| `AndroidManifest.txt` | 解码后的清单 | `tools/axml.py` |
| `shots/` | 实机截图（原版 APK）+ 网页版截图 | 人工 |

## 一句话历史

1. APK 解包 → 发现是 Unity 2022.3.62f1 + IL2CPP
2. 从 SerializedFile 直接抠出明文 JSON 事件表（10742 条）
3. Il2CppDumper + capstone 反汇编出全部玩法规则
4. 用原生 JS 复刻引擎与四个界面
5. UnityPy 导出美术/音频/三张关键数据表（礼物、对话、兑换码）
6. 音频与 Spine 立绘接进网页版；存档改为 SQLite（本地服务）+ localStorage 双后端
7. 反汇编发现「灵元＝未使用经验」是同一个字段，推翻早期的双货币实现
8. 第七轮：扫调用点定位到 `PlayerMod.talentId`（天赋真容器）→ 接上羁绊天赋 89–93；
   修掉 `number` / `istalent_id` 两个引擎暗坑；还原 `describe_delta` 与 `restore`，
   发现原版 `save_system.save` 从没被调用过，网页版据此接出「继续上一世」
