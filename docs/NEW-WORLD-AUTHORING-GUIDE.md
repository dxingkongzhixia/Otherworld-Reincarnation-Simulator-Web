# 新世界制作规范与流程（AI 接手公共参考）

> 适用范围：在 `isekai-rebirth-simulator-web` 中新增内容型世界（`content/worlds/<id>.json` + `content/events/*.json`），以及为现有世界追加/修订剧情 overlay。
> 本文把魔幻世界多轮开发、审计和返工中验证过的流程沉淀为通用规范。具体世界仍以该世界自己的总纲/台账为准；通用工程规则以 `AGENTS.md` 为准。
> **先读**：`AGENTS.md` → `docs/CONTENT-WORLDS.md` → 本文件 → 目标世界的 `docs/<WORLD>-OUTLINE.md` / `TRACKER.md`。
> 魔幻世界的自动化辅助审查 `tools/audit_magic_world.mjs`（v3）属于**测试/质检/新世界验证体系**（fast gate 步骤 `magic-audit` + `magic-audit-selftest`，full-only 步骤 `magic-audit-full`），不属于逆向工具链。可选的高吞吐伴随模拟器 `tools/audit-sim-rs/`（Rust，纯 std，fast gate 步骤 `magic-audit-sim-rs`）同属测试/质检工具链，与 Node 审查 v3 统一口径逐种子差分对拍；Node 审查仍是默认/CI 回退。

## 一、总原则

1. **设定只有一个源头**：世界总纲是 canon 唯一入口；原版底本、历史草案、旧审计记录只作素材或历史证据，不能覆盖总纲。发现冲突时，先改总纲/口径，再改事件，最后改文档与测试。
2. **内容只改 overlay**：`data/` 底本只读；所有新增、改写、禁用都通过 `content/events/*.json` 的 `add` / `patch` 完成。生成物 `web/data/*.js` 一律由脚本重建，不手改。
3. **所有结论要能验证**：可达性、概率、标记闭环、数值/文案一致性、设定禁词、文档主张都必须有测试或脚本证据；不能只靠“看起来对”。
4. **小步提交**：每个可验证的批次单独提交，附 commit message；推送前等用户明确要求。不要提交 `CODE-MAP.md` 的纯换行/stat 脏 diff、存档、素材、密钥。
5. **AI 协作模式**：主线程负责统一写文件和最终决策；只读审计、调查、方案草案可放子线程并行。同一时间只允许一个写线程，避免互相覆盖。

## 二、标准目录与命名

| 内容 | 位置 | 说明 |
|---|---|---|
| 世界 manifest | `content/worlds/<world>.json` | `id`、`events.base`、`events.overlays`、可选 `mechanics`、`attributes/resources/property/hud` |
| 事件 overlay | `content/events/<world>-*.json` | `isekai-events-overlay` v1，含 `add` / `patch` |
| 天赋/道具数据 | `content/talents/` 或 `data/` | 按世界 manifest 引用 |
| 生成数据 | `web/data/<world>.js`、`web/data/worlds.js` | `python -X utf8 tools/build_web_data.py data web/data` 重建 |
| 设定总纲 | `docs/<WORLD>-WORLD-STORY-OUTLINE.md` | canon 唯一入口 |
| 接入台账 | `docs/<WORLD>-STORY-TRACKER.md` | 哪些事件已接入、入口/标记/窗口 |
| 地区/人物分册 | `docs/<world>-regions/*.md` | 按大陆/地区/国家拆分，含事件索引与人物 |
| 平衡与规则 | `docs/<world>-regions/POWER-SYSTEM.md` 等 | 属性角色、成长、战斗、寿限 |
| 审计/计划 | `CONTINUITY-AUDIT.md`、`REMEDIATION-PLAN.md` | 问题清单、处理状态、后续步骤 |
| 测试 | `tools/test_<world>_*.mjs`、`tools/test_content_world.py` | 见 §八 |

**ID 约定**：新增事件使用内容保留段 `9000000+`；建议按模块分段（如 `9011000` 主线/童年、`9020000` 路线/长线、`9030000` 战斗、`9031000` 终章），并先查重再写入。避免与已有 ID/区间重叠；脚本生成时用断言防重复。

## 三、从 0 到 1 的制作流程

1. **立项与世界观**：写清世界名、地理、势力、时代、力量体系、主要冲突、结局/终章。先落总纲大纲，再写事件。
2. **确认世界观边界**：列出“绝不会发生/绝不能出现”的设定（如本世界：魔王只被封印、从未现身，光明神只是背景；相关说法只能作为战报、谣言、告示、旧传说、伪造文书）。边界要写进总纲和测试禁词表。
3. **划分路线与阶段**：主线、出生/童年、职业/修行、地区长线、支线、战斗、寿限/终章；每条线写清入口、阶段标记、年龄窗口、权重、回池。
4. **先写设计文档**：总纲 + 台账 + 地区分册骨架 + 测试计划。不要先写一堆事件再补文档。
5. **实现事件**：按 §四触发规则写 overlay；每批只做一个闭环。
6. **重建与测试**：每批执行 §八流程；未通过不进入下一批。
7. **文档同步**：台账/分册/人物/平衡/历史记录与测试断言同步更新；审计发现的每条问题都有状态和证据。
8. **交付**：全门禁通过 → 本地提交 → 等用户确认后推送。

## 四、事件与触发模型（必须先懂）

- **岁数根池**：`pid=1000001` 的事件由 `pickFatherEvent(year)` 每年最多抽 1 条。`years` 是精确年龄；`branchyears="a-b"` + `number` 是宽窗口概率事件（`floor(rng*100) < number`）。
- **权重**：`weight>=1` 才参与抽取；`weight=0` 仅记录/停用。极端权重注意：`2147483647` 用于“优先/必中”分支时，兜底分支仍保留 `1` 即可；不要用 `999999` + 无门控 `w1` 兜底，最大随机数会漏到兜底（`pickWeighted` 最大值可越过 `w999999`）。
- **entry 与入口**：长线入口可设为 `pid=1000001`、`branchyears=66-329`、`number=35`、`ismain=1`；锚点只做首次引导时，用 `years=-1` 包装事件承接并回跳，注意净年份不变。
- **跳转与门控**：`jump` 列表选取可用目标时按 `canUse`（属性门、`talent_id`、`isprofession`、`site`、资源门）+ `isAvailable`（未消耗）+ `weight>=1` 过滤。门控是 **AND**；做二选一/多选一时用互补条件（`isphy>=X` vs `lessphy=X`）保证唯一命中，不要留无门控权重 1 的分支当兜底（除非是明确的兜底）。
- **标记**：`talent_id` 进入条件，`istalent_id` 完成后授予，`deltalent` 移除。`ismain=1` 进入已消耗集合（整局一次）；`ismain=2` 自动连播（不消耗）。切换状态用 one-hot 标记（如 9100→9101→9102），结算必须清掉临时标记；持久标记仅作记录的要写进文档。
- **闭合跳转链陷阱**：如果一条长链全部靠 `jump` 串起来，`pickFatherEvent` 永远不会被调用，根池的宽窗口里程碑/短支线全部失效。需要定期回到根池采样（用可回池的 filler/年龄门或直接事件抽样设计），并模拟验证。
- **双选/消耗陷阱**：同一年只能抽一个根池事件；但同一 hub 的多个跳转子事件可能在后续年份被再次抽到；`ismain=1` 或 `deltalent` 必须保证不会二次跳已消耗目标，否则会出现 `事件目标不可用` 伪事件或静默回池。

## 五、叙事与文本规范

1. **事件正文/选项/结果一致**：选项写“接受/拒绝/换一个/去 A/去 B”时，目标节点必须真的做对应动作；不能选项说“换一个”却跳进“接受并领奖”。批量写脚本前后都做 label→target 校验。
2. **奖励与文案一致**：正文写“（体质+1）”必须有 `mag:+1`（注意本作属性键：`mag`=体质、`phy`=修为/等级、`charm`=声望、`lick`=体力/运气）；没有数值的承诺删掉或补数值。结算文案不要复用其他场景模板（如“裁判与观众”出现在越狱/世界之树场景）。
3. **世界观用词**：维护一份禁用/敏感词表并全量扫描 **合并后的 content/yes/no**（含底本 patch，不能只扫 overlay）。不要只查固定词：主动施动句（“魔王派/魔王魔化/魔王单挑/魔王建造/魔王下令”）用正则+分句扫描，人工复核是否已有“战报/谣言/告示/传说/伪造”框架。
4. **专名与称谓统一**：政权、称号、地名只用一个写法（如“维多利亚女王”而不是女皇/女王混用）；旧名/废案名进入禁词表，不能只靠人工记得。
5. **时间线/年龄**：事件阶段年龄写清楚（如 59–62 病案、250 岁揭示、330 终章），改事件年龄时同步总纲/台账/分册/测试；注意 `branchyears` 会在门控年 +1，终章跳转不要依赖会逐年漂移的年份。
6. **长寿/继任**：长线窗口跨到数百年时，必须交代 NPC 长寿/继任/退场；不能让 300 岁文本里仍是 50 岁时的“年轻国王/病重女皇”。
7. **伏笔与孤立线**：每个入口、桥接、旁支都要有可达路径；孤儿链（无入边）、近死池（一个 w999999 压死其余 38 个）、只有合成 checkpoint 才能到的路线都算未完成。

## 六、战斗与数值设计

### 战斗（纯事件模板）
- 原版没有独立战斗引擎；战斗用事件+标记+属性门模拟即可，不轻易改 E3 mechanics（会破坏直接构造 `new World` 的测试）。
- 模板：入口确认（迎战/撤退）→ 初始化（one-hot 记分）→ 3 回合姿态选择 → 每回合按门槛分胜负结果 → 结算路由 → 胜/负/撤退结算（发故事标记、`deltalent` 清记分、加属性、回池）。所有 add 节点显式 `weight:1`；失败不要用 `type=1/2` 直接结束人生。
- 门槛用真实触发年龄的属性分布校准，不要用测试里随手写的 `phy=40/50`；测试必须覆盖自然入口与真实属性区间。
- 每个战斗都要测：高/低属性、胜/负/撤退、四档结算、临时标记清零、完整真实入口链（含 hub 权重与桥接），并检查 0 个 `事件目标不可用`。

### 属性/成长/寿限
- 先定义属性角色（主战力/体魄/体质/术式/身法/声望/家境/体力），避免所有门都只查 `phy`。
- 成长：根池/overlay 的每点属性都要有账；检查异常值（单个事件 ±100 家境、-26 体质）；控制年增幅与等级/评级门槛匹配。
- 寿限/突破：门槛建议有 pass / pay-cost / retire 三种出口；门槛要按真实轨迹校准（太高=永远付代价，太低=形同虚设）；文档写清实测通过率/代价率，不写拍脑袋百分比。
- 设计后用模拟统计真实分布再改数；保留 `POWER-SYSTEM.md` 作为数值唯一参考，并让测试锁定关键数字/文案。

## 七、文档规范

- 每个大陆/地区一份分册：一分钟速查 → 剧情总览 → 详细事件索引（入口/分支/里程碑/结算逐条）→ 人物（本陆/原版/跨区）→ 待整理问题 → 维护。
- 总纲只写现行设定；台账只写接入状态；分册写查阅索引；审计文档写历史问题时标注“已修复/历史作废”，避免旧结论被当现行。
- 文档里的 ID、窗口、权重、标记、门槛、场景范围、HEAD/推送状态必须与数据一致；文档漂移也要当 bug 修。
- `HANDOVER.md` 顶部用时间倒序记录每轮改动、commit、验证结果、遗留项；`docs/INDEX.md` 加导航入口；`AGENTS.md` 的规则/步数若变化要同步。
- 生成文档/测试如依赖行号或固定计数，修改后跑 `node tools/build_knowledge.mjs --check` 并重建。

## 八、测试流程（每批必跑）

### 每批内容改动后
```powershell
# 1) 重建生成物（只改 content/events/*.json 后）
python -X utf8 tools/build_web_data.py data web/data

# 2) 内容/世界专项测试
node tools/test_<world>_bellfall.mjs        # 剧情主测试（按实际名称）
node tools/test_<world>_combat.mjs          # 战斗/场景测试（如有）
node tools/test_<world>_region_docs.mjs     # 文档索引/引用 ID/断言
python tools/test_content_world.py          # overlay 构建、逐字节重建、lint

# 2b) 自动化辅助审查（魔幻世界 v3；测试/质检工具，不属于逆向工具链）
node tools/audit_magic_world.mjs            # fast 模式（60 种子）；文本报告；有 P0 退出码 1
node tools/audit_magic_world.mjs --json --out D:\dshWork\_tmp\magic-audit  # JSON + report.json/report.md
node tools/audit_magic_world.mjs --format markdown   # stdout 直接输出 Markdown 报告
node tools/audit_magic_world.mjs --full     # 重型本地审查（1000 自然 + 500 无主修种子，实测声明核对）
node tools/test_audit_magic_world.mjs       # 审查工具自测（schema/退出码/夹具反例；fast gate 步骤 magic-audit-selftest）

# 2c) 可选 Rust 高吞吐模拟器（测试/质检工具链，非逆向工具；cargo 缺失时测试脚本明确 SKIP）
cd tools\audit-sim-rs && cargo test --release && cd ..\..
node tools/test_audit_sim_rs.mjs             # 构建 Rust + cargo test + 与 Node 引擎/审查 v3 逐种子差分（fast gate 步骤 magic-audit-sim-rs）
node tools/test_audit_sim_rs.mjs --update-fixtures  # 引擎语义/统一口径变更后，从 Node 重新生成 fixtures/*.json 的 expected

# 3) 全量 digest/count 测试（改事件数/内容摘要后按需更新）
node tools/test_core_equivalence.mjs
node tools/test_m0_baseline.mjs
node tools/test_restoration_m2.mjs
node tools/test_local_core_runtime.mjs

# 4) 快速门禁（fast）
node tools/check.mjs --json                  # 当前基线：45 步，40 pass / 5 skip（仅 APK 缺失）/ 0 fail

# 5) 交付前全量门禁（full，含浏览器/hosted 与 magic-audit-full）
node tools/check.mjs --all --json            # 当前基线：71 步，66 pass / 5 skip / 0 fail
node tools/build_knowledge.mjs --check
git diff --check
python tools/repo_guard.py --staged
```

### 自动化辅助审查（魔幻世界 v3）
`tools/audit_magic_world.mjs` 是测试/质检体系里的**辅助**工具（不是逆向工具，也不替代人工/子线程审计）。它读取合并后的 `web/data/magic.js`、`content/worlds/magic.json`、`content/events/magic-*.json` 与 `docs/magic-regions/*.md`，按 P0/P1/P2 输出八段报告：数据完整性 / 可达性与权重 / 标记 / 模拟 / 文本与数值一致性 / 平衡统计 / 文档漂移 / 结论。只依赖 Node 标准库，可从任意 cwd 运行，不依赖 `_tmp` 或未跟踪数据。
- **CI/门禁集成**：fast gate 跑 `magic-audit`（默认 fast 模式 60 种子，约 2–4 秒；仅 P0 阻断，`--strict` 才阻断 P1）、`magic-audit-selftest`（自测 + 夹具反例）与 `magic-audit-sim-rs`（Rust 差分测试，见下）；全量门禁（`--all`）另跑 full-only 的 `magic-audit-full`（`--full --json`，1000 自然 + 500 无主修种子，约 6–10 秒）。`tools/check.mjs` 的步骤清单与计数以 `docs/knowledge/CODE-MAP.md` 为准（当前 fast 45 步 / 全量 71 步）。
- **选项**：`--full`（别名 `--all-gates`；默认 1000 种子并启用 POWER-SYSTEM 实测声明核对）、`--strict`、`--json`、`--format text|json|markdown`、`--out <dir>`（写 `report.json` + `report.md`，默认不落盘）、`--seeds N`（1..2000；>=500 启用实测核对）、`--help`。
- **JSON 契约与退出码**：`schema: "isekai-magic-audit-report"`、`schemaVersion: 1`、`version: 3`、`mode: "fast"|"full"`；finding 形状 `{severity, code, section, message, ids?, files?}`，`code` 为稳定大写标识。退出码：0 通过；1 存在 P0（或 `--strict` 下存在 P1）；2 参数/写入错误；3 内部异常。
- **v2/v3 检查项**：
  - 完整性：底本/overlay 计数与重复 ID、jump/yes/no 缺失目标、branchyears/number、空正文（忽略 w0/死池，并条目化死池）、孤儿 pid、overlay add 从根池静态可达、overlay patch 字段/格式/id 合法性、overlay add 的 pid 自根/祖先一致性、w999999 最大 roll 漏出（overlay 逐条、底本遗留聚合）、INT_MAX 优先分支 + 低权重兜底的最大 roll 边界复核。
  - 概率/稀有路线：火炼石 202、罗本岛 2F/3F（`1220142`/`1220175` 与 `1220028`–`1220042`）、世界之树/白洛竹桥接 `9023010`–`9023014`、终章回声、短支线、九条长线入口/里程碑、寿限门、战斗入口的静态可达性 + 自然模拟到达数 + 根池解析概率近似；ismain=1 多父级线索与 max-roll/min-roll/备选策略边界模拟（已消耗双抽/伪事件/残留）。
  - 标记：授予/需求/移除/白名单闭合（记录型白名单见脚本注释）；只授予未登记、无来源门槛、仅在不可达事件授予、移除未授予、白名单过期。
  - 模拟：统一口径自然种子（与 POWER-SYSTEM §顶部一致）的伪事件/死循环/超年/临时标记残留；`--full` 另跑无主修 500 种子。
  - 文本/语义：退役词与「魔王」主动句启发式、错字、括号奖励文案↔数值字段（含全角括号/正负号）、选项 label→target 一致性（“换一个”→`1071002`；否定/肯定标签不得指向结束事件或带奖励结果；已登记有意案例见脚本 `INTENTIONAL_OPTION_CASES`）。
  - 平衡/声明：属性正负统计与 |Δ|>20 离群、门槛使用与年龄覆盖、战斗动作胜/负门槛键与阈值一致性、寿限门槛单调性、按年龄段的属性成长、寿限 pass/pay/retire 比例、战斗触发年龄属性分布与门槛通过率、属性成长事件排行、POWER-SYSTEM.md 数值声明核对（静态声明精确核对；实测声明仅在 `--full`/`--seeds>=500` 时按容差核对，失配记 P2）。
  - 文档：分册 7 位 ID/相对链接/HANDOVER HEAD 漂移。
- **结果口径**：当前干净仓库应为 **0 P0 / 0 P1**；P2 是待人工判断的遗留或卫生项（底本 w999999 聚合、overlay 权重漏出、底本括号奖励/选项语义、死池、无来源/移除未授予标记、HANDOVER HEAD 声明滞后等）。启发式命中只作线索，需人工复核；白名单与误报边界写在脚本文件头注释里。
- **局限（仍需人工/子线程复核）**：工具无法判断设定/叙事语义、伏笔质量与文风，也不能替代人工通读；选项语义只覆盖机械矛盾，未登记的有意措辞需人工确认；POWER 实测声明按容差核对，模拟随机流细节可能与文档实测略有差异；`stone=found`/`absorb` 各 500 种子与 200 种子契约路线不由审查脚本模拟（由 `test_magic_bellfall` 等专项覆盖）；文档中的历史审计结论、P2 取舍与设定边界仍需人工/只读子线程审计。

### 可选 Rust 高吞吐模拟器（`tools/audit-sim-rs/`，测试/质检工具链）

- **定位**：`tools/audit-sim-rs/` 是魔幻世界审查工具的**可选**伴随模拟器（纯 Rust 标准库、无第三方 crate；fast gate 步骤 `magic-audit-sim-rs` = `node tools/test_audit_sim_rs.mjs`）。它只做两件事：大批量 Monte Carlo（十万级种子）与作为独立实现对拍 Node 引擎语义；**不是逆向工具**，不放进 `reverse-kit/`，也不替代 Node 审查 v3——Node 审查仍是默认/CI 回退，所有静态检查、文本/语义/标记/文档/POWER 声明核对只在 Node 侧。
- **语义镜像**：与 `web/core/engine/engine-core.js`（默认 `base` 机制）及 `tools/audit_magic_world.mjs` 的统一口径逐项一致：Unity `System.Random(seed)`、紧凑行解析、`pickFatherEvent`（weight≥1 / 已消耗 / `years` 或 `branchyears` 窗口 + `number` / `canUse`：八维门槛 + `talent_id` / `isprofession` / `site`）、`pickJumpTarget`、`pickWeighted`（含 `total > 0x7ffffffe` 最大值规则）、`applyEvent`（属性、`istalent_id`/`deltalent`、`ismain=1` 消耗、职业/地点）、`enter`（`ismain=2` 自动连播与同年回池）、`choose`/`proceed`/`yearChange`/`finish`、`事件目标不可用` 伪事件检测；以及审查策略 `simAllocation`/`simOverrides`/`simChoice`/`simActionWinsFor`、`natural|noschool` 模式、`natural|maxroll|minroll|alt` 变体、伪事件/死循环/超年/残留计数与 `collect` 平衡统计（寿限门、战斗、成长、attrAtAge、路线计数）。
- **输入与用法**：`--input <web/data/magic.js 或抽出的纯 JSON>`（自动剥离 `window.__WORLD_MAGIC__=...;`）、`--seeds N`、`--seed-base B`（逻辑种子 `B+1..B+N`，默认 0 即 Node 的 `1..N`；RNG 种子仍为 `seed*7919+13`）、`--mode natural|noschool`、`--variant natural|maxroll|minroll|alt`、`--json`、`--strict`（模拟失败或夹具不符退出码 1）、`--no-collect`、`--no-lives`、`--fixtures <dir|file>`、`--help`。退出码 0 通过 / 1 严格失败 / 2 参数或 IO 错误；JSON 契约 `schema: isekai-audit-sim-rs-report`、`schemaVersion: 1`、`version: 1`（夹具模式 `isekai-audit-sim-fixture-run`）。
  ```powershell
  cd tools\audit-sim-rs; cargo build --release; cargo test --release; cd ..\..
  tools\audit-sim-rs\target\release\audit-sim-rs.exe --input web/data/magic.js --seeds 60 --json
  tools\audit-sim-rs\target\release\audit-sim-rs.exe --input web/data/magic.js --seeds 100000 --seed-base 1000 --json --no-lives --no-collect
  tools\audit-sim-rs\target\release\audit-sim-rs.exe --input web/data/magic.js --fixtures tools/audit-sim-rs/fixtures --json --strict
  node tools/test_audit_sim_rs.mjs              # 差分测试（fast gate 步骤 magic-audit-sim-rs）
  ```
- **固定种子夹具与差分**：`tools/audit-sim-rs/fixtures/*.json` 含 6 个夹具 / 127 条命（`natural-30`、`noschool-20`、`natural-seedbase500-25`、`maxroll-20`、`minroll-12`、`alt-20`），`expected` 由 Node 引擎 + 审查统一口径生成（`node tools/test_audit_sim_rs.mjs --update-fixtures`）。`cargo test` 离线校验夹具；`tools/test_audit_sim_rs.mjs` 构建 Rust 二进制、跑 `cargo test`、用 `--fixtures` 对拍每条命的历史/年份/终态/模拟指标/平衡统计，并把单次运行结果与 `audit_magic_world.mjs --json --seeds 30` 报告的 `simulation` 与 `stats.balance` 统计逐项比较（无学校、`--seed-base 500`、纯 JSON 输入、CLI 退出码也在覆盖内）。Windows 上若缺 MSVC 链接器/Windows SDK，测试脚本自动回退到 `x86_64-pc-windows-gnu` + `rust-lld` + rust-mingw 自带导入库；`cargo` 不存在时脚本打印明确的 `SKIP test_audit_sim_rs` 并退出 0（`--require-rust` 可改为失败）；cargo 存在但构建/测试失败一律失败。
- **同步要求（必须遵守）**：Rust 是镜像不是源头。改动 `engine-core.js` 语义（RNG、`Rec` 解析、抽池/跳转/权重、`canUse`、`applyEvent`、`yearChange`、`enter`、`choose`、`proceed`、错误伪事件文案前缀）或审查统一口径/统计（`simAllocation`/`simOverrides`/`simChoice`/`simulate` 循环与计数、`LIFESPAN_GATES`/`COMBAT_SCENES`/`AGE_BANDS`/`AGE_SNAPSHOTS`/`TEMP_MARKERS`/`summarizeExtras`）时，必须在同一提交里同步 `tools/audit-sim-rs/src/`、用 `--update-fixtures` 重新生成夹具并让 `node tools/test_audit_sim_rs.mjs` 通过；夹具 `expected` 随 Node 改动一起变更是真实内容变更，必须一并提交，不要手改历史。若魔幻 payload 开始使用 `mechanics`/`attributes`/`resources` 或 E2 扩展列（45..48），Rust 会明确报错拒绝而不是静默分叉——先移植对应特性。
- **边界**：`overlayAddsVisited/overlayAddsTotal` 在 Rust 侧恒为 0（不读 overlay 文件，overlay 覆盖仍由 Node 审查统计）；`minroll` 常量变体按设计会死循环/超过 330 岁，其边界运行不收集平衡统计（与 Node 审查边界模拟一致）；200 种子契约路线与火炼石 `stone=found|absorb` 不在统一口径内，Node/Rust 都不模拟（仍由 `test_magic_bellfall` 与 POWER 声明覆盖）；Rust 历史只记录 `(year, id)`，不算 UI 变化文案。详见 `tools/audit-sim-rs/README.md`。

### 测试设计清单（缺一项就容易返工）
- [ ] **自然流程回归**：从真实出生事件/真实入口开始（不是只手写 checkpoint），覆盖四出生地/童年分支/职业/主修/无主修。
- [ ] **可达性**：静态图从根池可达所有 overlay add；所有长线入口/里程碑/支线/结局可达；近死池检查概率。
- [ ] **权重边界**：用 `rng` 最大值/最小值验证最多/最少随机数不会漏到错误兜底。
- [ ] **标记闭环**：授予/需求成对；临时 one-hot 结算清零；记录型标记在文档登记；全流程结束无残留。
- [ ] **文案/数值**：选项 label→target 语义一致；括号奖励与数值字段一致；全量错字扫描；禁用词扫描覆盖合并后的 base+overlay 的 content/yes/no。
- [ ] **文档防漂移**：关键 ID/权重/年龄/门槛/场景范围/HEAD 声明由测试锁定；文档破链检查。
- [ ] **确定性**：固定种子、无 flaky；不把真实模拟替换成合成 checkpoint（可保留做补充，但必须有自然回归）。

## 九、常见坑清单（来自实际返工）

1. 只改 overlay 文案，却没 patch 到真正可达的底本事件；旧词在底本里仍被自然抽到。
2. 禁用词表只列固定词，漏掉同义变体/主动施动句/地理词（如“四片大陆”“魔将”“被魔王魔化”）。
3. 新建入口但没加进父级 `jump`，或父级 `jump` 被后来 patch 覆盖（短支线全部不可达）。
4. 用 `w999999` 对 `w1` 兜底，以为必中，实际最大 roll 会漏。
5. 长跳链闭合导致根池 66–329 里程碑全军覆没；合成 checkpoint 测不出来。
6. `ismain:1` 事件被多个父级同时跳到：第二次触发“事件目标不可用”。
7. 某条支线只在 `s.site=23` 手写 checkpoint 下可测，真实路线拿不到该 site。
8. 选项“换一个”跳到接受页；奖励文案写 +1 但数值字段没写。
9. 文档写“已修复/已可达/当前 HEAD”，但数据或 git 状态已变；旧审计历史没标“作废”。
10. 只跑 fast 门禁，没跑 full gate；或把环境基线失败当成本轮失败。

## 十、AI 协作与交付

- **只读审计子线程**：给它明确范围、HEAD、输出目录（如 `D:\dshWork\_tmp\...\auditN`），要求只读、按 P0/P1/P2 输出 ID+证据+修复建议；不要让它改仓库。
- **写入子线程**：一个批次一个写线程，给清 commit message 和门禁要求；完成后主线程核对 git log/status 与关键测试，再交付。
- **提交信息**：`feat(<world>): ...` / `fix(<world>): ...` / `docs(...)`；一个提交只做一类事。
- **绝不提交**：`source/`、`unpacked/`、`reverse/`、`assets/`、`saves/`、`web/assets/`、密钥、`CODE-MAP.md` 的纯换行/stat 脏 diff。
- 用户要求“推送”才 `git push origin main`；推送前确认 `git status` 和全门禁。

## 十一、交付前检查清单

- [ ] 新世界 manifest/overlay/生成物重建通过，`test_content_world.py` PASS
- [ ] 自然模拟 0 伪事件/0 死循环/0 超年；所有主路线/无主修/旁听/结局可达
- [ ] 战斗/寿限/属性平衡与 `POWER-SYSTEM.md` 一致，测试覆盖真实属性
- [ ] 禁词/地理/称谓/时间线/病案年龄/长寿文本与总纲一致
- [ ] 总纲/台账/地区分册/人物/平衡/计划/HANDOVER/INDEX/AGENTS 已同步且测试锁定
- [ ] fast + full 门禁、build_knowledge --check、git diff --check、repo_guard 全通过
- [ ] 本地提交完成，按用户要求推送；工作区无意外脏文件

---

**一句话**：先定 canon 与边界 → 设计入口/窗口/标记/回池 → 写小批 overlay → 立刻重建并跑专项+fast 门禁 → 同步文档/测试锁定 → 审计子线程复查 → 修完再跑 full 门禁 → 提交/按授权推送。
