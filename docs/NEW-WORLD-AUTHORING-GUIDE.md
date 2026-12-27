# 新世界制作规范与流程（AI 接手公共参考）

> 适用范围：在 `isekai-rebirth-simulator-web` 中新增内容型世界（`content/worlds/<id>.json` + `content/events/*.json`），以及为现有世界追加/修订剧情 overlay。
> 本文把魔幻世界多轮开发、审计和返工中验证过的流程沉淀为通用规范。具体世界仍以该世界自己的总纲/台账为准；通用工程规则以 `AGENTS.md` 为准。
> **先读**：`AGENTS.md` → `docs/CONTENT-WORLDS.md` → 本文件 → 目标世界的 `docs/<WORLD>-OUTLINE.md` / `TRACKER.md`。
> 通用内容世界自动化辅助审查 `tools/audit_world.mjs`（v4，任意 `content/worlds/<id>.json`，世界专属断言放 `tools/audit-profiles/<id>.mjs`，自动发现 `<id>.mjs`，无 profile 时回退通用默认 profile 并报 `PROFILE_GENERIC_FALLBACK`(P2)；新世界可复制 `tools/audit-profiles/_template.mjs`；命名策略场景由 profile 的 `sim.scenarios` 声明，通用含 `natural`/`noschool`，魔幻另含 `contract200`/`firestone-found`/`firestone-absorb`，用 `--scenario <name>` 运行）属于**测试/质检/新世界验证体系**（fast gate 步骤 `world-audit-selftest` + `world-audit-xiuxian`，full-only 步骤 `world-audit-full`），不属于逆向工具链。魔幻世界的 `tools/audit_magic_world.mjs`（v3）保留为兼容包装，只加载 magic profile（fast gate 步骤 `magic-audit` + `magic-audit-selftest`，full-only 步骤 `magic-audit-full`）；魔幻专属规则（禁词、关键路线、寿限门、战斗场景、POWER 声明、统一口径覆写表）只在 magic profile 生效，其他世界不会误报。可选的高吞吐伴随模拟器 `tools/audit-sim-rs/`（Rust，纯 std，fast gate 步骤 `magic-audit-sim-rs`）同属测试/质检工具链，支持任意基础机制世界（magic / xiuxian / 新世界，默认引擎 + E2 属性/资源/45..48 列；E1 hooks / E3 脚本会明确报错拒绝），通过 `--profile/--policy magic|generic` 选择策略、`--scenario` 支持命名场景、读取 manifest overlay 计算真实 `overlayAddsVisited/Total`，并与 Node 通用审查统一口径逐种子差分对拍；Node 审查仍是默认/CI 回退。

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
4. **专名与称谓统一**：政权、称号、地名只用一个写法（如“维多利亚女王”而不是女皇/女王混用）；旧名/废案名进入禁词表，不能只靠人工记得。**施法者称呼按地区区分**：只在中央大陆（教会体系，含职业鉴定所、教会文书与官方称谓）把这一职业/职称称“魔法师”，北、南、西、东四大陆统一称“法师”；这是职业名称层面的规则，“魔法”“法师塔”“法师学徒”“大法师”“亡灵法师”等普通词与既有人物称号不机械替换，跨大陆叙述按叙述者/所属大陆口径（魔幻样例见 `1260002` 与 `test_magic_bellfall` 的地区术语扫描）。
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

# 2b) 自动化辅助审查（通用 v4；测试/质检工具，不属于逆向工具链）
node tools/audit_world.mjs --world <world> --json        # 任意 content/worlds/<world>.json；fast 模式 60 种子；仅 P0 阻断
node tools/audit_world.mjs --world xiuxian --json        # 修仙世界：只跑通用检查，不套用魔幻专属规则
node tools/audit_world.mjs --world city --json           # 非可玩世界：WORLD_NO_EVENTS(P2)，退出 0
node tools/audit_world.mjs --world <world> --full --json # 重型本地审查（1000 自然 + 500 无主修种子；有实测声明的 profile 才核对）
node tools/audit_world.mjs --world <world> --scenario contract200 --json      # 命名策略场景（魔幻示例；通用含 natural/noschool）
node tools/audit_world.mjs --world magic --scenario firestone-found --json     # 世界之树无 202 分支（另见 firestone-absorb）
node tools/audit_world.mjs --world <world> --format markdown   # stdout 直接输出 Markdown 报告
node tools/test_audit_world.mjs                          # 通用审查自测（magic/xiuxian/city + 命名场景 + profile 模板/自动发现/无 profile 回退 + 临时 demo 世界 E2/E3/重建漂移；fast gate 步骤 world-audit-selftest）
node tools/test_audit_world.mjs --full                   # full gate 步骤 world-audit-full（通用 --full 跑 magic+xiuxian）

# 魔幻专用检查通过兼容包装运行（CLI/JSON 契约与 v3 相同）
node tools/audit_magic_world.mjs                         # 等价于 audit_world --world magic；文本报告；有 P0 退出码 1
node tools/audit_magic_world.mjs --json --out D:\dshWork\_tmp\magic-audit  # JSON + report.json/report.md
node tools/audit_magic_world.mjs --full                  # 重型魔幻审查（1000 自然 + 500 无主修种子，实测声明核对）
node tools/test_audit_magic_world.mjs                    # 审查工具自测（schema/退出码/夹具反例；fast gate 步骤 magic-audit-selftest）

# 2c) 可选 Rust 高吞吐模拟器（测试/质检工具链，非逆向工具；cargo 缺失时测试脚本明确 SKIP）
cd tools\audit-sim-rs && cargo test --release && cd ..\..
node tools/test_audit_sim_rs.mjs             # 构建 Rust + cargo test + 与 Node 引擎/通用审查逐种子差分（magic + xiuxian + 命名场景 + --profile generic；fast gate 步骤 magic-audit-sim-rs）
node tools/test_audit_sim_rs.mjs --update-fixtures  # 引擎语义/统一口径变更后，从 Node 重新生成 fixtures/<world>/*.json 的 expected

# 3) 全量 digest/count 测试（改事件数/内容摘要后按需更新）
node tools/test_core_equivalence.mjs
node tools/test_m0_baseline.mjs
node tools/test_restoration_m2.mjs
node tools/test_local_core_runtime.mjs

# 4) 快速门禁（fast）
node tools/check.mjs --json                  # 当前基线：47 步，42 pass / 5 skip（仅 APK 缺失）/ 0 fail

# 5) 交付前全量门禁（full，含浏览器/hosted、magic-audit-full 与 world-audit-full）
node tools/check.mjs --all --json            # 当前基线：74 步，69 pass / 5 skip / 0 fail
node tools/build_knowledge.mjs --check
git diff --check
python tools/repo_guard.py --staged
```

### 自动化辅助审查（通用 v4 + 世界 profile；魔幻兼容包装 v3）
`tools/audit_world.mjs` 是测试/质检体系里的**通用辅助**工具（不是逆向工具，也不替代人工/子线程审计）。它按 `--world <id>` 读取 `content/worlds/<id>.json`、`web/data/<id>.js`（或 `<id>.json`；`web/data/worlds.js` 作注册表）与合并后的真实引擎核心，按 P0/P1/P2 输出八段报告：数据完整性/重建漂移 / 可达性与权重 / 标记 / 模拟 / 文本与数值一致性 / 平衡统计 / 文档漂移 / 结论。只依赖 Node 标准库，可从任意 cwd 运行，不依赖 `_tmp` 或未跟踪数据。
- **世界无关的核心检查**：manifest 合法性；底本/overlay 计数、重复 ID、patch 字段/格式/id、`remove`；overlay add/patch 触及字段与生成 payload 的**重建漂移**（`DATA_REBUILD_STALE`）；jump/yes/no 缺失目标（overlay 覆盖事件 P0，底本遗留聚合为 P1 `*_LEGACY`）；branchyears/number/weight、空正文（忽略 w0/死池，并条目化死池）、孤儿 pid、overlay add 从默认人生根静态可达、overlay add 的 pid 自根/祖先一致性、w999999 最大 roll 漏出、INT_MAX 优先分支最大 roll 边界；标记授予/需求/移除闭合（记录型白名单由 profile 提供，可空）；统一口径自然/无主修/边界模拟（真实 `Session`，支持 E2 属性/资源与事件 45..48 扩展列、可选 E3 白名单机制脚本）；括号奖励文案↔数值字段（属性词表由世界属性 label 推导，魔幻沿用旧词表）、选项 label→target 通用启发式；属性正负统计/离群/门槛计数/年龄覆盖/战斗模板门槛一致性；profile 文档目录的 7 位 ID/相对链接与 HANDOVER HEAD 漂移。
- **世界专属断言放 profile**（`tools/audit-profiles/<id>.mjs`）：`tools/audit_world.mjs` 启动时自动发现 `tools/audit-profiles/*.mjs`（`_` 开头文件忽略），`--world <id>` 即加载同名 profile；**没有 profile 文件的世界自动回退通用默认 profile**，仍执行通用数据/可达/标记/模拟/文本/平衡/文档检查，跳过世界专属 canon/关键路线/声明/寿限门/战斗场景检查，并输出显式 `PROFILE_GENERIC_FALLBACK`(P2) finding，报告顶层带 `profileSource`/`profileFallback`（`builtin:generic`）。新世界复制 `tools/audit-profiles/_template.mjs` 为 `<id>.mjs` 即可补自己的检查（字段全部可选，带注释）。魔幻 `magic.mjs` 承载禁词/「魔王」主动句/错字表、关键路线（火炼石 202、1220005、罗本岛 2F/3F、9023010–9023014、终章回声、短支线、九条长线/27 里程碑、寿限门、战斗入口）、记录型标记白名单、寿限门槛单调性、POWER-SYSTEM 静态/实测声明、统一口径覆写表（`simOverrides`）、寿限门/战斗场景/临时残留标记与进度计数、`换一个→1071002` 规则、`docs/magic-regions` 文档目录；修仙 `xiuxian.mjs` 只声明 rootId 与通用策略（无魔幻规则，不会误报魔幻禁词/路线/POWER 声明）。profile 可提供 `retiredTerms`/`hardTypos`/`keyRoutes`/`recordOnlyMarkers`/`optionLabelRules`/`deadPoolAllowlist`/`placeholderAllowlist`/`unreachableBasePositiveAudit` + `unreachableBasePositiveAllowlist`（可选：从 payload 全部有效根出发的静态 BFS 检查底本正权重不可达事件，登记理由后未登记/基线变化报 P2）/`markerGateAllowlist`/`markerRemoveAllowlist`/`markerUnreachableGrantAllowlist`/`legacyOptionLabelFalsePositives`/`legacyBracketMismatchWaiver`/`legacyWeightLeakWaiver`/`legacyPunctuationWaiver`（均为 Map/对象并写明理由；未登记的遗留项仍报 P2；括号解析支持无分隔符/缺符号/倒序属性词，`textHeuristics.typoPunctuation` 检查 ASCII `..`/全角重复标点，overlay 覆盖命中报 P2 `TYPO`、底本遗留按基线豁免、基线漂移报 `PUNCTUATION_LEGACY`）/`balance.{staticClaims,measuredClaims,lifespanThresholds,progressionSummary,claimScenarios,claimScenarioDefs}`/`sim.{overrides,lifespanGates,combatScenes,tempMarkers,collectLife,summarizeExtra,scenarios}`/`docsDir`；`balance.claimScenarioDefs` 可声明仅用于 full 实测声明核对的 claim-only 场景（可带 `allocation` 固定加点，不进入 `--scenario`/Rust 场景表）；profile 还可提供 `demonNegationRe`（同分句否定豁免，配合 `demonFrameRe`/`demonActiveRe`）。
- **命名策略场景**：场景在 profile 的 `sim.scenarios` 里声明（`{ description, mode, seeds, overrides, combatThresholdCheck?, rareRouteCheck? }`，`overrides` 可为对象映射或 `(seed, mode, baseOverrides) => patch`），不是硬编码分支；`combatThresholdCheck:false` 用于缺少初始武技属性的特殊路线，`rareRouteCheck:true` 可让命名场景也检查稀有路线未抽样。通用基础场景 `natural`/`noschool` 对所有世界可用；魔幻另声明 `contract200`（无主修 + `9020300` 接受贺迭契约，200 种子，`noschool`，`combatThresholdCheck:false`）、`firestone-found`（`1210058` 选「路上捡的」无 202，500 种子）、`firestone-absorb`（`1210058` 白洛竹送的 → `1210060` 选「吸收能量」无 202，500 种子）。CLI `--scenario <name>` 选择场景（未显式 `--seeds` 时用场景默认种子数，未知或该世界不可用的场景退出 2）；报告顶层暴露 `scenario`（当前场景元数据）与 `scenarios`（可用场景列表），`options.scenario` 记录请求；默认不带 `--scenario` 仍是 `natural`，fast 行为/findings 不变。
- **兼容包装**：`tools/audit_magic_world.mjs` 仍是魔幻世界入口（`--world` 默认/仅允许 `magic`），CLI、文本/Markdown 标题、JSON 顶层契约（`schema: "isekai-magic-audit-report"`、`schemaVersion: 1`、`version: 3`、`options` 不含 `world`）、finding code 与退出码与 v3 相同；新增的 `stats.data` 字段（`available`/`world`/`rootId`/`attributes`/`resources`/`mechanicsScript`/`missingTargetsOverlay`/`missingTargetsLegacy`/`rebuildDrift`）为向后兼容的附加字段。
- **通用 JSON 契约与退出码**：`schema: "isekai-world-audit-report"`、`schemaVersion: 1`、`tool: "audit_world"`、`version: 4`、`profile`、`world`、`mode: "fast"|"full"`；finding 形状 `{severity, code, section, message, ids?, files?}`。退出码：0 通过；1 存在 P0（或 `--strict` 下存在 P1）；2 参数/写入/找不到 manifest；3 内部异常。
- **选项**：`--world <id>`、`--root-id <N>`（覆盖默认人生根；默认取 manifest `defaultRootId`，否则 `payload.roots[0]`）、`--full`（别名 `--all-gates`；默认 1000 种子并启用 profile 的实测声明核对）、`--strict`、`--json`、`--format text|json|markdown`、`--out <dir>`（写 `report.json` + `report.md`，默认不落盘）、`--seeds N`（1..2000；>=500 启用实测核对）、`--scenario <NAME>`（命名策略场景；默认 `natural`）、`--help`。
- **CI/门禁集成**：fast gate 跑 `world-audit-selftest`（`node tools/test_audit_world.mjs`：magic/xiuxian/city + 临时 demo 世界 E2/E3/重建漂移，约 3–5 秒）、`world-audit-xiuxian`（`node tools/audit_world.mjs --world xiuxian --json`，约 1 秒）、`magic-audit`（兼容包装，默认 60 种子，约 2–4 秒；仅 P0 阻断，`--strict` 才阻断 P1）、`magic-audit-selftest` 与 `magic-audit-sim-rs`（Rust 差分测试，见下）；全量门禁（`--all`）另跑 full-only 的 `magic-audit-full`（`--full --json`，1000 自然 + 500 无主修种子 + 额外 claimScenarios 重跑，约 15 秒）与 `world-audit-full`（`node tools/test_audit_world.mjs --full`，通用 `--full` 跑 magic+xiuxian，约 20 秒）。`tools/check.mjs` 的步骤清单与计数以 `docs/knowledge/CODE-MAP.md` 为准（当前 fast 47 步 / 全量 74 步）。
- **结果口径**：魔幻当前干净仓库应为 **0 P0 / 0 P1 / 0 P2**（第七轮起底本遗留问题已在 magic profile 显式登记理由，第十轮保持 0/0/0 并新增底本正权重不可达事件白名单；audit 仅在未登记或基线变化时再报 P2）；修仙当前为 **0 P0 / 5 P1 / 9 P2**——P1 是底本遗留数据缺陷（缺失目标 4 条、branchyears 非法、孤儿 pid、精确年龄>330），默认只阻断 P0 因此 `world-audit-xiuxian` 通过，`--strict` 会阻断。启发式命中只作线索，需人工复核；白名单与误报边界写在脚本/profile 文件头注释里。
- **局限（仍需人工/子线程复核）**：工具无法判断设定/叙事语义、伏笔质量与文风，也不能替代人工通读；选项语义只覆盖机械矛盾，未登记的有意措辞需人工确认；POWER 实测声明在固定种子下按精确计数/±0.05pp 比率核对，full 模式会额外重跑 `claimScenarios`（`contract200`/`firestone-found`/`firestone-absorb`）；模拟结果在 300–330 岁正常终局才检查临时残留（超年只计 `over330`）；`contract200`/`firestone-found`/`firestone-absorb` 已作为魔幻命名场景纳入 `--scenario` 与 Rust 差分（POWER-SYSTEM 里的旧实测数字是历史快照，当前值由 audit 实测声明与测试锁定）；通用 profile 不会自动知道新世界的设定禁词/关键路线/声明，需要作者按上面接口补 profile（缺 profile 时会有 `PROFILE_GENERIC_FALLBACK` 提示）；文档中的历史审计结论、P2 取舍与设定边界仍需人工/只读子线程审计。

### 可选 Rust 高吞吐模拟器（`tools/audit-sim-rs/`，测试/质检工具链）

- **定位**：`tools/audit-sim-rs/` 是通用审查工具的**可选**伴随模拟器（纯 Rust 标准库、无第三方 crate；fast gate 步骤 `magic-audit-sim-rs` = `node tools/test_audit_sim_rs.mjs`）。它只做两件事：大批量 Monte Carlo（十万级种子）与作为独立实现对拍 Node 引擎语义；**不是逆向工具**，不放进 `reverse-kit/`，也不替代 Node 审查——Node 审查仍是默认/CI 回退，所有静态检查、文本/语义/标记/文档/POWER 声明核对只在 Node 侧。
- **世界支持与策略**：`--world <id>` 读取 `web/data/<id>.js`（或 `.json`）+ `content/worlds/<id>.json`（取 `defaultRootId`、检查 `mechanics`、读取 overlay `add` id 计算真实 `overlayAddsVisited/Total`）。策略不再按 `world_id == "magic"` 硬编码：`--profile <magic|xiuxian|generic|default>`（别名 `--policy`）显式选择 profile，缺省时 `magic` → magic、其他世界 → generic；自定义世界可通过 `--profile magic` 复用魔幻覆写表。`magic` profile 使用魔幻策略（`simOverrides` 覆写表、寿限门、战斗场景、临时残留标记、进度计数）；generic profile（`xiuxian` 及任何默认引擎新世界）使用通用策略：同样的开局分配/选项启发式/边界变体，但没有魔幻覆写表、寿限门/战斗/进度计数（extras 只含 `lifespan:{}`、`combat:{}`、`growth`、`topGrowthEvents`、`attrAtAge`）。命名场景 `--scenario natural|noschool|contract200|firestone-found|firestone-absorb`（`contract200`/`firestone-*` 仅 magic profile，其他 profile 退出 2；场景默认 mode/seeds 生效，`--seeds` 可覆盖）；`--overlay-adds <id,id,...>` 可显式提供 overlay add id（缺省从 manifest overlays 读取）。`--input <path>` 仍可显式指定纯 JSON 或生成赋值文件；`--root-id <N>` 可覆盖人生根。payload/manifest 声明 E1 `mechanics` hooks/自定义 attrs 或 E3 `mechanics.script` 时，Rust 以退出码 2 明确报错拒绝（不静默分叉）；E2 `attributes`/`resources` 与事件 45..48 扩展列已移植。
- **语义镜像**：与 `web/core/engine/engine-core.js`（默认 `base` 机制）及 `tools/audit-lib/sim.mjs` + `tools/audit-profiles/magic.mjs` 的统一口径逐项一致：Unity `System.Random(seed)`、紧凑行解析（含 E2 扩展列 JSON 映射）、`pickFatherEvent`（weight≥1 / 已消耗 / `years` 或 `branchyears` 窗口 + `number` / `canUse`：声明属性门槛 + E2 `gates` + 资源 `resourceGates` + `talent_id` / `isprofession` / `site`）、`pickJumpTarget`、`pickWeighted`（含 `total > 0x7ffffffe` 最大值规则）、`applyEvent`（属性/资源效果含 min/max 钳制、`istalent_id`/`deltalent`、`ismain=1` 消耗、职业/地点）、`enter`（`ismain=2` 自动连播与同年回池）、`choose`/`proceed`/`yearChange`/`finish`、`事件目标不可用` 伪事件检测；以及策略 `simAllocation`/`simOverrides`/`simChoice`/`simActionWinsFor`、`natural|noschool` 模式、`natural|maxroll|minroll|alt` 变体、伪事件/死循环/超年/残留计数与 `collect` 平衡统计（寿限门、战斗、成长、attrAtAge；`attrAtAge` 对全部非 `lick` 属性在 15/60/110/180/250/328 岁采样，魔幻另有进度计数）。
- **输入与用法**：`--world <id>`、`--input <web/data/<id>.js 或抽出的纯 JSON>`（自动剥离 `window.__WORLD_<ID>__=...;`）、`--root-id <N>`、`--seeds N`、`--seed-base B`（逻辑种子 `B+1..B+N`，默认 0 即 Node 的 `1..N`；RNG 种子仍为 `seed*7919+13`）、`--mode natural|noschool`、`--variant natural|maxroll|minroll|alt`、`--profile/--policy magic|xiuxian|generic|default`、`--scenario natural|noschool|contract200|firestone-found|firestone-absorb`、`--overlay-adds <ids>`、`--json`、`--strict`（模拟失败或夹具不符退出码 1）、`--no-collect`、`--no-lives`、`--fixtures <dir|file>`（夹具的 `world` 字段必须与已加载世界一致；目录可含 `fixtures/<world>/*.json` 一层子目录）、`--help`。退出码 0 通过 / 1 严格失败 / 2 参数、IO、解析或**不支持特性**错误；JSON 契约 `schema: isekai-audit-sim-rs-report`、`schemaVersion: 1`、`version: 2`、`worldId`、`profile`、`scenario`、`scenarios`、`world: {events, roots}`（夹具模式 `isekai-audit-sim-fixture-run`）。
  ```powershell
  cd tools\audit-sim-rs; cargo build --release; cargo test --release; cd ..\..
  tools\audit-sim-rs\target\release\audit-sim-rs.exe --world magic --seeds 60 --json
  tools\audit-sim-rs\target\release\audit-sim-rs.exe --world xiuxian --seeds 60 --json
  tools\audit-sim-rs\target\release\audit-sim-rs.exe --world magic --scenario contract200 --json
  tools\audit-sim-rs\target\release\audit-sim-rs.exe --world magic --profile generic --seeds 30 --json
  tools\audit-sim-rs\target\release\audit-sim-rs.exe --world xiuxian --seeds 100000 --seed-base 1000 --json --no-lives --no-collect
  tools\audit-sim-rs\target\release\audit-sim-rs.exe --world xiuxian --fixtures tools/audit-sim-rs/fixtures/xiuxian --json --strict
  node tools/test_audit_sim_rs.mjs              # 差分测试（fast gate 步骤 magic-audit-sim-rs）
  ```
- **固定种子夹具与差分**：`tools/audit-sim-rs/fixtures/<world>/*.json` 含 14 个夹具 / 373 条命——魔幻 9 个/287 条（`natural-30`、`noschool-20`、`natural-seedbase500-25`、`maxroll-20`、`minroll-12`（`collect:true`，锁定 minroll extras 对拍）、`alt-20`、`contract200-40`、`firestone-found-60`、`firestone-absorb-60`）与修仙 5 个/86 条（`natural-30`、`noschool-12`、`natural-seedbase500-20`、`maxroll-12`、`alt-12`），`expected` 由 Node 引擎 + 对应 profile 策略生成（`node tools/test_audit_sim_rs.mjs --update-fixtures`）。`cargo test` 离线校验全部夹具（含 overlay add 计数）；`tools/test_audit_sim_rs.mjs` 构建 Rust 二进制、跑 `cargo test`、用 `--fixtures` 分世界对拍每条命的历史/年份/终态/模拟指标/平衡统计（含 `overlayAddsVisited/Total`），并把单次运行结果与 `audit_world.mjs --world <id> --json --seeds 30` 报告的 `simulation` 与 `stats.balance` 统计逐项比较（magic 12 项 extras、xiuxian 5 项通用 extras），另校验魔幻三个命名场景（`--scenario` 默认 200/500/500 种子）与 Node 报告逐项一致、`--profile generic`（含 magic payload 用通用 profile、xiuxian `--policy generic`、自定义世界 `--profile magic` 复用魔幻覆写表）、`audit_magic_world.mjs` 兼容包装与通用 magic 审查结果一致、无学校、`--seed-base 500`、纯 JSON 输入、不支持的 mechanics 报错与 CLI 退出码。Windows 上若缺 MSVC 链接器/Windows SDK，测试脚本自动回退到 `x86_64-pc-windows-gnu` + `rust-lld` + rust-mingw 自带导入库；`cargo` 不存在时脚本打印明确的 `SKIP test_audit_sim_rs` 并退出 0（`--require-rust` 可改为失败）；cargo 存在但构建/测试失败一律失败。
- **同步要求（必须遵守）**：Rust 是镜像不是源头。改动 `engine-core.js` 语义（RNG、`Rec` 解析、抽池/跳转/权重、`canUse`、`applyEvent`、`yearChange`、`enter`、`choose`、`proceed`、错误伪事件文案前缀）或通用/魔幻策略与统计（`tools/audit-lib/sim.mjs`、`tools/audit-profiles/magic.mjs` 的 `simOverrides`/`LIFESPAN_GATES`/`COMBAT_SCENES`/`AGE_BANDS`/`AGE_SNAPSHOTS`/`TEMP_MARKERS`/`summarizeExtras`）时，必须在同一提交里同步 `tools/audit-sim-rs/src/`、用 `--update-fixtures` 重新生成夹具并让 `node tools/test_audit_sim_rs.mjs` 通过；夹具 `expected` 随 Node 改动一起变更是真实内容变更，必须一并提交，不要手改历史。若世界开始使用 E1 hooks/自定义 attrs 或 E3 脚本，Rust 会明确报错拒绝而不是静默分叉——先移植对应特性。
- **边界**：Rust 通过 manifest overlays（或 `--overlay-adds`）读取 overlay add id，`overlayAddsVisited/Total` 与 Node 一致；`minroll` 常量变体按设计会死循环/超过 330 岁，但其 `collect:true` 的边界 extras（含带外年份跳过成长带的语义）已与 Node 对齐并有夹具锁定；Rust 历史只记录 `(year, id)`，不算 UI 变化文案；E1 hooks/自定义 attrs 与 E3 脚本仍明确拒绝（退出 2，仅 Node 支持）；Node 侧独有的静态/文本/标记/文档/POWER 检查不在 Rust 中。详见 `tools/audit-sim-rs/README.md`。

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

## 十、多轮审计复盘 / 增量检查清单（来自魔幻世界第 5–9 轮）

> 适用对象：后续接手 AI、新世界作者、复审子线程。目标是把“审计发现问题 → 批量修复 → 门禁锁定 → 下轮不再复发”固化成可复用流程；魔幻世界的 `POWER-SYSTEM.md`、`tools/audit-profiles/magic.mjs`、`tools/test_magic_region_docs.mjs`、`tools/test_magic_bellfall.mjs` 是活样例。

### 10.1 先摆正工具定位

- `tools/audit_world.mjs`、`tools/audit-profiles/*.mjs`、`tools/audit_magic_world.mjs`（v3 兼容包装）、`tools/audit-sim-rs/` 与 `tools/test_audit_*.mjs` 都属于**测试/质检/新世界验证工具链**，不是逆向工具，不放进 `reverse-kit/`，也不替代人工/只读子线程通读。
- 自动审查只覆盖可机械验证的规则（数据完整性、可达/权重、标记闭合、固定规则模拟、文本启发式、POWER 声明、文档 ID/措辞）；设定语义、伏笔质量、文风、未登记的有意措辞仍需人工复核。启发式命中先当线索，白名单只登记**人工复核过的底本遗留**。
- 新世界专属规则放 `tools/audit-profiles/<world>.mjs`（自动发现）；没有 profile 时回退通用默认 profile 并输出 `PROFILE_GENERIC_FALLBACK`(P2)，不会误套魔幻规则。
- 任何工具/门禁清单变化都要同步 `docs/knowledge/CODE-MAP.md`（`node tools/build_knowledge.mjs --check` 验证）；只改内容/声明/白名单通常不改 CODE-MAP。

### 10.2 权重、优先级与“最大 roll”陷阱

- `w999999` 对 `w1` 兜底并非必中：引擎 `pickWeighted` 的 `int.MaxValue` 上界与最大 roll 可能漏到低权重兜底。需要“必中优先分支”时统一用 `2147483647`（`INT_MAX`），并在 overlay 覆盖事件上保持 **0 处权重漏出**；`tools/audit-profiles/magic.mjs` 的 `INT_MAX` 清单 + `test_magic_bellfall` 最大 roll 回归锁定。
- 底本遗留的 478 处 `w999999` 漏出（13 处漏入终止事件、最大约 1.11%）是历史基线：在 profile 用 `LEGACY_WEIGHT_LEAK_WAIVER` 精确锁定数量/终止数/最大比例并写明理由，理由里的数字必须与 `count` 一致（第九轮修正过 480→478 的口径漂移）。
- 权重调整会改变自然种子分布：改完必须重跑统一口径并同步 `POWER-SYSTEM.md` 与实测声明，不要只改数据不改声明。

### 10.3 文档声明 ↔ 实测数据必须一一对应

- `POWER-SYSTEM.md` 的现行数字（计数、属性分布、门槛通过率、战斗触发属性最大值、特定路线到达人数等）应落入 `balance.staticClaims`（数据/门槛/跳转/文本补丁）、`balance.measuredClaims`（固定种子精确计数或 ±0.05pp 比率）或 `test_magic_region_docs.mjs` 的逐字 needle/banned 断言；三者至少命中其一。
- 实测声明口径必须写清选择规则/种子数/加点/场景覆写（例如魔幻的统一口径：1000 自然 + 500 无主修 + `contract200`/`firestone-found`/`firestone-absorb` 各 200/500/500，以及 claim-only `target1-500` 强制目标 1 的 500 种子）。只在正文写数字、不写口径，下一轮几乎必然漂移（`270`→实测 `272` 即为此类）。
- 历史轮次条目里的数字只作快照并明确标注“历史/已被第 N 轮取代”；不要用旧快照覆盖当前实测值。旧理由/旧门槛（如 `phy≥38`、“火炼石稳守仍可达”）要从现行段落删除并加入 banned 列表，防止复制粘贴复活。
- 固定种子 + 确定性引擎：计数/属性值精确相等，比率允许 `|Δ|<=0.05pp`；容差不要放宽到掩盖真实变化。

### 10.4 战斗门槛按“真实触发年龄/真实路线”重标

- 不要凭设计直觉或合成满属性 checkpoint 设门槛：用统一口径模拟拿到**实际触发该场景时**的属性分布（min/p10/median/p90/max）、进入人数、强攻/稳守通过率、选能赢姿态胜率，再决定门槛。
- 同一动作的强攻/稳守必须用同一属性键的 `isX`（胜）/`lessX`（败），避免两分支都不满足的破口；门槛重标后同步 `POWER-SYSTEM.md` 门槛表、`test_magic_combat` 边界断言、`magic.mjs` 静态声明与 `test_magic_region_docs` 的旧值 banned 列表。
- 特殊路线可能缺开局武技属性（如 `contract200` 不经 `9020400`）：在场景定义里显式 `combatThresholdCheck:false` 并在说明里写清哪些门槛可达/不可达（例：罗本岛稳守 `str≥10`、火炼石稳守 `str≥18` 实测最大均 9 不可达；罗本岛强攻 `phy≥26` 最大 34、火炼石强攻 `phy≥32` 最大 35 可达）。不要把“不可达”写成“仍可达”。

### 10.5 寿限门槛与成长曲线

- 门槛应“有约束但不锁死”：用幸存者实测通过率检验（魔幻主修 110 岁五系 75.3%/56.9%/45.3%/73.3%/79.5%，180/250/329 岁 53.6%/57.7%/55.2%；通用路线 70–329 岁按全 500 种子 11.0%/17.6%/35.8%/76.8%/80.0%），不要出现 100% 通过（等于无门槛）或 0% 通过（等于必死）的关卡。
- 门槛调整后检查代价分支/交棒分支是否真实可达（`9022086`–`9022092`、`9020009` 等），并确认付代价会降低后续余量、不会造成必死局。
- 成长来源按属性职责分配（`phy`=修为/等级/寿限主门槛，`str/wit/mag/agi/charm/fam` 分担体魄/术式/抗性/身法/交涉/家境）；`lick` 只作体力/运气资源，不发放正向成长。后期成长带分布与年度填充占比要写入 POWER 并用实测声明锁定。

### 10.6 场景模式下的审计噪声与边界

- 命名场景（`sim.scenarios`）只应在明确语义下运行；默认 fast 仍是 `natural`。非 `natural`/`noschool` 场景不强制检查 `RARE_ROUTE_UNSAMPLED`（除非 `rareRouteCheck:true`）；特殊路线可声明 `combatThresholdCheck:false`。
- 临时残留只在完成且 `300 <= year <= 330` 的人生里统计；`minroll` 等常量边界变体允许死循环/超年，只计 `over330`/边界失败，不算正常路线回归。
- 需要“claim-only”口径（例如强制目标 1 的 500 种子）时，用 `balance.claimScenarioDefs` + `allocation` 固定加点，不要污染公开 `--scenario`/Rust 场景表；公开场景表变化则必须同步 Rust 与差分测试。
- 边界夹具（maxroll/minroll/alt）用来锁引擎/策略边界，不要用它们推断自然路线平衡。

### 10.7 legacy allowlist 必须显式、精确、带理由

- 底本（`data/`）只读；所有历史遗留问题在 profile 中显式登记，未登记或基线变化仍报 P2。每项写清：**计数/事件数（必要时 ids）+ 为什么保留 + overlay 覆盖事件必须为 0**。
- 魔幻当前基线：死池 `1050212`/`1050221`；占位 `1000923`–`1000925`、`1001042`–`1001045`；不可满足前置 `407/501/245`；未授予移除 `10/407`；仅不可达授予 `425/426/431`；选项误报 6 条；括号失配 120 处/99 条（含 9 条无分隔符/缺符号/倒序括号共 21 个属性词；`1302114` 已在第十轮 patch 并于第十一轮对齐字段后退出基线）；权重漏出 478 处/13 终止/最大 1.11%；重复标点 114 条/132 处（第十二轮 `1100112`/`1100113` 术语 patch 后由 116/136 更新）；按设计不可达 `9103` 节点 6 条；底本正权重不可达事件 6 条（`1050101`、`1050211`、`1220104`、`1210211`–`1210213`，`LEGACY_UNREACHABLE_BASE_POSITIVE`）。
- 括号/标点等文本启发式要覆盖无分隔符写法（`智慧+1家境+1`）、缺符号（`等级1`）、倒序（`＋1智慧＋1体质`）与 ASCII `..`/全角重复标点；overlay 覆盖事件出现即报 P1/P2，底本遗留按基线豁免。
- 不要用“宽泛禁词”掩盖问题：例如“魔王”扫描要区分主动施动/传闻/否定框架；白名单只放人工复核过的具体 ID，不放整类模式。

### 10.8 标记、占位、死池与伪事件

- 每次批量改动后检查：授予/需求/移除标记闭环（记录型白名单只含“只授予不读取”的标记，且白名单不得含已失效条目 `MARKER_WHITELIST_STALE`）；空正文（忽略 w0/死池并逐条列出）；死池/占位；孤儿 `pid`；`ismain:1` 被多父级跳转导致的“事件目标不可用”伪事件；`branchyears` 与 `number` 冗余/非法。
- 真实入口测试优先于手写 checkpoint：罗本岛 1F→2F→3F、世界之树 202/无 202 退路、白洛竹桥接、终章回声等必须用自然出生或真实路线回归（`test_magic_bellfall`/`test_magic_combat`），不要只测注入 `site`/标记的合成存档。
- 停用事件保留 `weight=0` 与记录身份；死池纯文本记录保留原文并写明不可达原因。

### 10.9 Node / Rust 对拍与夹具

- `tools/audit-sim-rs/` 是 Node 统一口径的镜像，不是源头。改动 `engine-core.js` 语义、`audit-lib/sim.mjs` 或 profile 的 `simOverrides`/`LIFESPAN_GATES`/`COMBAT_SCENES`/`AGE_BANDS`/`AGE_SNAPSHOTS`/`TEMP_MARKERS`/`summarizeExtras` 时，必须在同一提交同步 `tools/audit-sim-rs/src/`，用 `node tools/test_audit_sim_rs.mjs --update-fixtures` 重新生成夹具并跑 `node tools/test_audit_sim_rs.mjs`。
- 夹具 `expected` 变化是真实内容变更，不得手改历史；新增公开场景要同步 Rust 的 `Scenario` 枚举/默认种子/覆写与测试期望种子表。仅 Node 的 claim-only 场景或纯文档声明不进入 Rust 场景表。
- Rust 缺失时测试显式 SKIP（`--require-rust` 可强制失败）；有 cargo 但构建/对拍失败即失败。Node 仍是默认/CI 回退。

### 10.10 文档 pin / 防漂移测试

- 总纲/台账/地区分册/POWER/计划/HANDOVER 的关键 ID、范围、年龄、门槛、实测数字、桥接关系都用 `test_magic_region_docs.mjs` 的 needle/banned 断言锁定；旧措辞（旧门槛、旧年龄、旧计数、旧理由）加入 banned，新增正确措辞加入 needle。
- 文档中的相对链接、7 位事件 ID 存在性、长线事件覆盖、HANDOVER 的 `origin/main`/本地领先提交数与门禁步数都应自动校验；HANDOVER 顶部只保留当前状态，历史记录保留并标注“历史快照”。
- 任何“正文数字/理由”修复都要同时补测试或声明，否则视为未完成。

### 10.11 每轮增量检查清单（可直接勾）

- [ ] 读 `AGENTS.md`、`docs/HANDOVER.md` 顶部、目标世界 `POWER-SYSTEM.md` 与上轮审计报告；确认 `git status` 与本地/远程领先关系
- [ ] 只改 `content/events/*.json`（overlay patch/add），不手改 `web/data/*.js`；重建后事件数/根数符合预期
- [ ] 权重：overlay 覆盖 0 漏出；优先分支 `2147483647`；底本漏出基线计数一致且理由数字与 `count` 一致
- [ ] 文本：全 overlay 覆盖事件错字/括号（含无分隔符/缺符号/倒序）/重复标点/属性文案↔数值/选项标签→目标扫描 0 新问题；底本遗留计数与 ids 已登记
- [ ] 标记/占位/死池/伪事件：闭环、白名单无过期、自然/无主修/命名场景 0 伪事件/0 死循环/0 超年
- [ ] 战斗/寿限：按真实触发属性重标；同步门槛表、静态/实测声明、`test_magic_combat` 边界、banned 旧值
- [ ] POWER：所有现行数字有声明或文档 pin；口径写清；历史快照已标注；静态/实测声明 0 mismatch
- [ ] 文档：总纲/台账/分册/POWER/REMEDIATION-PLAN/HANDOVER/AGENTS/TESTING/指南同步；相对链接与事件 ID 存在
- [ ] 门禁：`audit_world --world magic --full --strict --json` 0/0/0；`audit_magic_world --json`；`test_audit_world`/`test_audit_magic_world`/`test_audit_sim_rs`（含 cargo 对拍）；`test_magic_bellfall`/`test_magic_combat`/`test_magic_region_docs`；digest/restore 测试；`check --json`（47 步 42 pass/5 skip）；`PYTHONUTF8=1 node tools/check.mjs --all --json`（74 步 69 pass/5 skip）；`build_knowledge --check`；`git diff --check`；`python tools/repo_guard.py --staged`
- [ ] 只提交本轮相关文件（不含 `docs/knowledge/CODE-MAP.md` 纯换行/stat 脏 diff 与无关脏文件）；不 push，除非用户/主线程授权

## 十一、AI 协作与交付

- **只读审计子线程**：给它明确范围、HEAD、输出目录（如 `D:\dshWork\_tmp\...\auditN`），要求只读、按 P0/P1/P2 输出 ID+证据+修复建议；不要让它改仓库。
- **写入子线程**：一个批次一个写线程，给清 commit message 和门禁要求；完成后主线程核对 git log/status 与关键测试，再交付。
- **提交信息**：`feat(<world>): ...` / `fix(<world>): ...` / `docs(...)`；一个提交只做一类事。
- **绝不提交**：`source/`、`unpacked/`、`reverse/`、`assets/`、`saves/`、`web/assets/`、密钥、`CODE-MAP.md` 的纯换行/stat 脏 diff。
- 用户要求“推送”才 `git push origin main`；推送前确认 `git status` 和全门禁。

## 十二、交付前检查清单

- [ ] 新世界 manifest/overlay/生成物重建通过，`test_content_world.py` PASS
- [ ] 自然模拟 0 伪事件/0 死循环/0 超年；所有主路线/无主修/旁听/结局可达
- [ ] 战斗/寿限/属性平衡与 `POWER-SYSTEM.md` 一致，测试覆盖真实属性
- [ ] 禁词/地理/称谓/时间线/病案年龄/长寿文本与总纲一致
- [ ] 总纲/台账/地区分册/人物/平衡/计划/HANDOVER/INDEX/AGENTS 已同步且测试锁定
- [ ] fast + full 门禁、build_knowledge --check、git diff --check、repo_guard 全通过
- [ ] 本地提交完成，按用户要求推送；工作区无意外脏文件

---

**一句话**：先定 canon 与边界 → 设计入口/窗口/标记/回池 → 写小批 overlay → 立刻重建并跑专项+fast 门禁 → 同步文档/测试锁定 → 审计子线程复查 → 修完再跑 full 门禁 → 提交/按授权推送。
