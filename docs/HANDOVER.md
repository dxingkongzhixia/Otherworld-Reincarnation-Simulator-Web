# Current handoff

The documentation-system rebuild has a verified first pass and the test/CI inventory audit is complete: generated code facts and gate inventory are in `docs/knowledge/CODE-MAP.md`; findings and remaining audit work are in `docs/knowledge/DOCUMENTATION-AUDIT.md`.



## Current fiction-content handoff (2026-12-26；2026-12-27 第二轮审计修订)

- 第二轮审计修复（2026-12-27）：只改 `content/events/magic-bellfall.json` 与 `magic-disciplines.json` 并重建 `web/data/*.js`。① 世界之树/白洛竹闭环：`1210201` 移除死重 `1210204`；`9030600`/`9030800` 胜场结算改经 `9023014`（授予路由标记 `9968`）→`1210205`；`9023010` jump 扩为 `9023011,9023012,9023013`，新增 `9023013`（req `9968`，授 `9961`，回 `1210206`），`1210197`/`1210198` 的 `9960`/`205` 分支不变，三条 1210205 路线都能在 `1210206` 清除 `229`。② 202 火炼石与世界之树可达性：`1050203` 直接跳 `1210058`，`1210062` 授予 `202` 后直跳 `1210180`；`1210181` 分组门槛改为 `phy<22 / 22–31 / ≥32`；`1210190` 读取 `203`；场景门槛重标为学院稳守 `wit≥16`、首战 `28/20`、火炼石突袭 `40/34`、兜底 `46/38`（`9030800` w100），场景实际范围 `9030200`–`9030272`/`9030400`–`9030472`/`9030600`–`9030672`/`9030800`–`9030872`。③ 罗本岛：`1000928` 枢纽 `1000929`/`1000932` w100（`1000932` 补 `ismain:1`）、`1000938` w50，到达越狱场景约 82.8%。④ 数值：`1200108 fam -99→-10`（保留 `lick -30`）；通用 250/329 门槛降为 `phy≥100/140`（实测 `phy=24` 约半数独立通过、其余可付代价）；`9956` 明确为通用检查点标记；13 条短支线 57 岁段改 `57-78` 分支窗口（num 12、w4），30/52/54 岁段权重提高到 60；`9020011`/`9020014` 家族 pid 改为 `9022085`/`9022088`。⑤ 设定口径：全事件扫描清除魔王主动施动者表述（`1071009` 改告示、`1060039`/`1060537`/`1071073` 改黑暗世界巫术等），魔王完全封印/从未现身，光明神只作历史与信仰背景；维多利亚统一称“女王”（含 `9021330` 选项）；`9023200` 读取 `9954`，`9950`–`9952`/`9110`–`9115`/`9961`–`9965` 记为记录型标记；`1250033`/`1260033`/`1301599` 标为死池纯文本记录。⑥ 测试与文档：`test_magic_combat` 增真实路线/枢纽权重/边界，`test_magic_bellfall` 增全事件口径扫描、标记闭环与短支线窗口，`test_magic_region_docs` 增文档/世界一致性断言；合并后 **6,906 事件 / 160 根**（engine digest `fb49f56f88b0…`、magic flow digest `87fa32c37bf9…`）；POWER-SYSTEM/总纲/台账/五陆分册/README 同步。
- 以下为各轮历史落盘记录；与上条或 [POWER-SYSTEM.md](magic-regions/POWER-SYSTEM.md) 冲突的门槛/计数/摘要以最新一轮为准，`web/data/meta-data.js` 仍是预先存在的换行差异，不混入剧情提交。
- Phase 4B 数值与战力平衡（2026-12-26）：只改 `content/events/magic-bellfall.json` 与 `magic-disciplines.json` 并重建 `web/data/magic.js`/`worlds.js`；新增 `docs/magic-regions/POWER-SYSTEM.md` 记录八维职责（`phy` 修为/等级/主战力、`str` 体魄、`mag` 体质/抗性、`wit` 术式/解谜、`agi` 身法、`charm` 声望、`fam` 家境、`lick` 仅体力资源）。长线成长：9 条入口弧 54 个结果各 `+1`、27 个里程碑 54 个分支各合计 `+2` 与 9 个汇合各 `+1`、年度填充 `9020004 phy+1`/`9020005 mag+1`/`9022050 phy+1`/`9022051 wit+1`；离群补丁 `1200112 fam -100→-10`、`1804965 mag -26→-5`、`1202218 wit -10→-5`、`1000976 phy +10→+5`。战斗门槛：学院 `phy12`/`wit8`（`9030000`–`9030063`）、越狱 `phy15`/`str10`（`9030200`–`9030263`）、世界之树常规 `160/120`（`9030400`/`9030800`）、火炼石突袭（req `202`）`100/80`（`9030600`）。突破极限五关加门槛与代价分支：通用 `9022000`/`9022010`/`9022020`/`9022030`/`9022040` → 枢纽 `9022066`/`9022069`/`9022073`/`9022077`/`9022081` → 成功事件 `isphy 30/45/75/110/150`（`9022001`/`9022011`/`9022021`/`9022031`/`9022041`），未达标走 `9022067`/`9022071`/`9022075`/`9022079`/`9022082`，可付属性代价 `9022068`/`9022072`/`9022076`/`9022080`/`9022083` 或交棒 `9020009`；主修 110 岁 `9020106`/`9020208`/`9020306`/`9020408`/`9020508` 分考 `wit40`/`wit40`/`mag26`/`str18`/`agi10`，180/250/329 岁 `phy≥55/85/125`（`9022085`/`9022088`/终章 `9020107` 等），未达标走 `9022084`（付代价 `9022093`）、`9022086`（`9022087`）、`9022089`（`9022090`）、`9022091`（`9022092`）。新增 25 个事件 `9022066`–`9022093`（跳过 `9022060`–`9022065`），合并后 **6,904 事件 / 160 根**；`test_magic_bellfall`/`test_magic_combat` 增补门槛、代价、交棒、非 `phy` 与长线成长断言；`test_core_equivalence`（digest `ee99389ea820…`）、`test_m0_baseline`（digest `fc332973c809…`）、`test_restoration_m2`、`test_local_core_runtime` 计数与摘要同步；`node tools/check.mjs --json` ok=true（仅 5 项 APK 依赖 skip）。
- Phase 1B（2026-12-26）：恢复长寿线 66–329 岁根池抽样并解耦共享锚点——`magic-disciplines.json` 新增 6 个事件 `9022050`/`9022051`（年度填充）、`9022056`/`9022057`/`9022059`（路径标记 `9955`/`9956` 与年度池桥接）和 `9022058`（通用 328 岁终局门控）；`9020004`/`9020005` 改写为年度填充，`9020002`/`9022005`/`9022006`/`9020006` 与 `9022010`/`9022020`/`9022030`/`9022058` 改为 110/180/250/328 岁根池门控；9 条长线入口 `9021000`–`9021800` 改为 `pid=1000001`、`branchyears=66-329`、`number=35`、`ismain=1` 的独立根池事件，`1050033`–`1050039` 经 6 个 `years=-1` 自动包装事件 `9022060`–`9022065`（`magic-bellfall.json`）保留原锚点入口与年份；在 17 个长线/里程碑事件补写 NPC 延寿说明（凯撒四世、维多利亚女王、赫铎、罗缇、孟回潮、陶穗等）。合并后 6,879 事件 / 160 根；`test_magic_bellfall` 新增单世 9 入口 + 27 里程碑 + 共享锚点双线断言，`test_core_equivalence`/`test_m0_baseline`/`test_restoration_m2`/`test_local_core_runtime` 计数与摘要值同步。
- Phase 3 切片 5（2026-12-26）：新增 21 条终章标记回声事件 `9031020`–`9031040`（7 组 hub/echo/fallback）：`9011090` 之后依次检查终点标记 `9923`/`9927`/`9931`/`9935`/`9939`/`9943`/`9947`，命中则走对应大陆的收束回声（`w999999`），否则走通用默认（`w1`），链尾回到 `9011091`。合并后 6,867 事件 / 160 根；`test_magic_bellfall` 增加终章断言并把长寿循环步数上限提到 80。
- Phase 3 切片 4（2026-12-26）：罗缇链环桥接——`9021813` 结算后接 `9023300`（req `9945`，是→`9023301` 追查合金与链环两案账目 / 否→`9023302` 只把两案封存备查；两者 grant `9965`，jump `1055000`）。合并后 6,846 事件 / 160 根；`test_magic_bellfall` 增加链环桥接断言，摘要值同步更新。
- Phase 3 切片 3（2026-12-26）：贺迭档案桥接：`9011111` 授予 `9966`（缺页）、`9011113` 授予 `9967`（保全），`9011112`→`9031000`、`9011114`→`9031010`；新增 `9031000`（req `9966`）与 `9031010`（req `9967`）回 `9011120`；合并后 6,843 事件 / 160 根。
- Phase 3 切片 2（2026-12-26）：白洛竹/寒冬骑士桥接——`1210197` 授予 `9960`（女王手刃寒冬骑士），`1210205` 改为 jump `9023010`；新增 `9023010`（req `248`，跳 `9023011`/`9023012`）、`9023011`（req `205`，授予 `9961`，回 `1210206`）、`9023012`（req `9960`，授予 `9961`，回 `1210206`）。`1210206` 仍删除 `229`。合并后 6,841 事件 / 160 根；`test_magic_bellfall` 增加桥接断言，摘要值同步更新。

- P2 措辞收口（2026-12-26）：底本 `1000788`/`1000789`（白洛竹赠火炼石、约在南大陆相见）中的“南大陆魔王的城堡”统一改为“罗本岛”，与现行罗本岛设定及 `1000970`–`1000977` 的改写一致；事件总数仍为 6,838，摘要值不变。
- Phase 3 切片 1（2026-12-26）：新增 P2 收口桥接 6 事件——尼古拉斯线 `9023100`–`9023102`（接在 `9011091` 后，核对押解/入岛记录或把两说并排封存，均授予 `9962` 后回 `9011100`）；命运之石线 `9023200`–`9023202`（接在 `9020010` 后，投入最后一次撤离授予 `9963`，封存碎石交教会与学馆共管授予 `9964`，均回 `9011090`）。合并后 6,838 事件 / 160 根；`test_magic_bellfall` 新增桥接断言，事件计数与摘要值已同步；全量 `check.mjs --json` ok=True 42 步 0 失败。
- Phase 2B 场景战斗（2026-12-26）：新增 4 个三回合战斗场景（每场景 64 事件，共 256 条）：罗本岛越狱 `9030200`–`9030263`、世界之树首战 `9030400`–`9030463`、火炼石突袭 `9030600`–`9030663`（req `202`）、兜底 `9030800`–`9030863`；补丁 `1000929`/`1000932`→`9030200`、`1210194`→`9030400`、`1210201` jump=`9030600,9030800,1210202,1210203,1210204`、`1210204` weight=1、`1210005` 加入 `1210180`。合并后 6,832 事件 / 160 根；`tools/test_magic_combat.mjs` 扩展 4 场景胜/负/撤退、属性门槛与标记清理断言；摘要值未变。
- Phase 2 首批演武战斗（2026-12-26）：`magic-bellfall.json` 新增 64 条纯事件战斗 `9030000`–`9030063`（25 岁根池入口、记分标记 `9100`–`9103`、胜/负 `9110`/`9111`、`isphy` 门槛 18/12、三轮强攻/稳守、`9030059` 路由、`9030060`–`9030063` 结算回 `1055000`）；新增 `tools/test_magic_combat.mjs`（可达性、8 组属性/策略、记分清理、战斗中途存档恢复）；合并后 6,576 事件 / 160 根；`test_core_equivalence`/`test_m0_baseline`/`test_restoration_m2`/`test_local_core_runtime` 计数与摘要值已同步。
- Phase 1A 突破极限/延寿（2026-12-26）：`magic-disciplines.json` 新增 12 个事件 `9022000`–`9022041` 与标记 `9950`–`9954`；主修延寿/终章与通用无主修路径（70→110→180→250→329 岁，每关可交棒跳 `9020009`）均接到 `9020010`→330 岁终章；`9020010` 记录 `9954`。合并后 6,512 事件 / 160 根；`test_magic_bellfall` 新增通用路径全流程与主修路径标记断言，`test_core_equivalence`/`test_m0_baseline`/`test_restoration_m2`/`test_local_core_runtime` 事件数与摘要值已同步。
- 审计修复与统筹计划（2026-12-26 第五轮）：落地 `CONTINUITY-AUDIT.md` 的 P0/P1 可直接修复项——13 条短支线（`9020800`–`9020975`）由父级子事件改为精确年龄根池事件（`pid=1000001`，30/52/54/57 岁，正权重），overlay 事件全部可达；`9021010`/`9021110` 去掉“第三天/三天后”；重写 22 个里程碑首选项分支并修正 `9021632` 选项错位；底本补 patch 清理罗本岛旧口径（`1220001` 等 7 条 + 7 个占位事件）、东陆“维多利亚帝国/四片大陆”、中央“天使战斗傀儡/雕像”、西陆“魔王派寒冬骑士/失败分支沦陷”、尼古拉斯“魔王斗争”等；东陆勇者法师/国王称谓统一。重建 `magic.js`/`worlds.js`（6,500 事件 / 160 根，空正文 7）。新增 `docs/magic-regions/REMEDIATION-PLAN.md`（Phase 0–4：触发与寿命重构“突破极限”`9950`–`9954`、战斗模板 `9030000` 段、P2 收口、子线程分工）。全量 `node tools/check.mjs --json` ok=true（仅 5 项 APK 依赖 skip）。
- 剧情线矛盾与孤立剧情审计（2026-12-26）：新增 `docs/magic-regions/CONTINUITY-AUDIT.md`。P0：13 条短支线/39 个事件因父级 `jump` 缺项全部不可达；`9021010`「第三天」、`9021110`「停征后三天」与 66–329 窗口冲突；`9021632` 写成相反选项的结果，另有 20+ 个里程碑首选项只复述开场。P1：南陆罗本岛、东陆 `1230010`/`1230011`、中央 `1260015`/`1260016`、西陆 `1050200`–`1050202`、`1303711` 等仍用旧口径；西陆世界之树失败分支与 `9021500` 无隔离；同锚点互斥（`1050033`/`1050035`/`1050037`）；长线窗口跨到 329 岁但王室/枢机仍在位。同步修正文档年龄口径（`9011090`–`9011122` 实际在 330 岁，`9011080`–`9011082` 在 62 岁，长寿线 62→70→110→180→250→329）与入口权重（`9021000`、`9021100` 为 w1）。
- 地区剧情与人物分册（2026-12-26）：新增 `docs/magic-regions/`——`README.md` 为五陆总索引，另按大陆分册：`central-continent.md`、`north-continent.md`、`south-continent.md`、`west-continent.md`、`east-continent.md`。每册含「一分钟速查 / 地区剧情总览 / 详细事件索引（长线逐事件、锚点、主线关联、底本池与 notable 事件、patch 记录）/ 人物（本陆、原版、跨区）/ 待整理问题 / 维护」，把五陆长线与底本池（`1260005`/`1240005`/`1220005`/`1210005`/`1230005`）的查阅入口收在一处，避免每次全量扫数据。新增 `tools/test_magic_region_docs.mjs`：校验五册存在、README 链接、每册覆盖本陆全部长线事件 ID、正文中每个反引号 7 位事件 ID 均存在于合并后的魔幻世界（当前 5 册、717 个引用 ID）。`docs/INDEX.md`、总纲、台账顶部已加入口。
- 五陆／各国长线（2026-12-26）：在 `magic-bellfall.json` 新增 119 条事件（`9021200`–`9021832`），补齐 7 条地区长线——中央大陆帝国线 `9021200`（标记 `9920`–`9923`）、圣城欧若拉线 `9021800`（`9944`–`9947`）、东大陆维多利亚王国线 `9021300`（`9924`–`9927`）、雁潮王国线 `9021400`（`9928`–`9931`）、西大陆精灵王庭线 `9021500`（`9932`–`9935`）、狐族／矮人诸族线 `9021600`（`9936`–`9939`）、南大陆城邦与牛马镇线 `9021700`（`9940`–`9943`）。同时把根池锚点 `1050033`–`1050039` 的 jump 接到各线入口：北陆 `9021000` 与南陆 `9021100` 原先未被任何事件引用，本轮首次可达；`1050038` 已被 `magic-disciplines.json` 的修炼线入口占用，故西陆诸族线挂在 `1050037`。合并后 payload 为 6,500 事件 / 160 根；`tools/test_magic_bellfall.mjs` 增加五陆长线断言（锚点、分支、里程碑、标记、禁词），`test_restoration_m2`／`test_core_equivalence`／`test_local_core_runtime`／`test_m0_baseline` 的事件数与摘要值同步更新；`docs/MAGIC-WORLD-STORY-OUTLINE.md` 新增“五大陆 × 国家／地区剧情线总表”，`docs/MAGIC-STORY-TRACKER.md` 补 7 行台账与锚点表。
- 北大陆剧情整理（2026-12-26 第四轮）：按“每块大陆逐个处理”先理北大陆。北陆长线 `9021000`–`9021042` 改写为 50–51 岁光明顶之战、教会撤离之后的战后语境（研究院设在没收的大教堂旧院、教会中枢流亡、王国接管本地救济）；修复错字（剥窃→剽窃、僀机→傀儡）。原版底本 patch 新增 `1001000`、`1240019`、`1240021`、`1240023`、`1240024`、`1240029`：尼古拉斯改为被黑暗世界巫师与罗本岛前哨军设伏擒下，删除“魔王抓走/魔王大军”措辞。`tools/test_magic_bellfall.mjs` 增加北陆战后一致性与错字断言，同步总纲北陆时间线、台账北陆表与底本清理表（并去掉重复的验收条目）。
- 设定用词更正（2026-12-26 第三轮）：天使＝接受改造的教会成员；改造会使其丢失自身意志，成为纯粹的战争兵器；改造技术来源于光明神和魔王的母世界。已改写 `1260001`／`1050221` 与 `9021802` 正文，并同步总纲、台账、人物设定、写作经验与测试断言（禁词新增“立过誓”“教会成员转化”）。维多利亚称王国、欧若拉为圣城名不变。
- 设定用词更正（2026-12-26 第二轮）：欧若拉是圣城的名字，不是教会的名字（正文统一写“教会”或“圣城欧若拉”）；天使是接受改造的教会成员，改造会使其丢失自身意志，成为纯粹的战争兵器，只听命于教会，改造技术来源于光明神和魔王的母世界（不再写成“立誓的凡人／虔诚信徒”，也不写“转化”）；维多利亚政权统一称“维多利亚王国”。涉及 `1260001`／`1050221`、`1050214`、`9021300`–`9021802` 及总纲、台账、人物文档与测试断言。
- 在原版底本上补做设定清理（`magic-bellfall.json` patch）：`1260001`–`1260004`、`1050221`–`1050223` 改写为中央大陆／帝国／教会表述（欧若拉是圣城名，不是教会名），移除天空之城、天使族等旧设定；`1050214` 改为维多利亚王国；空白事件 `1250033`、`1260033`、`1301599` 补写正文，`1060545`–`1060548` 以 weight 0 停用。合并后 `empty_content` 从 10 降到 7，其余空正文均为不可达控制节点或已停用记录。相关断言已加入 `tools/test_magic_bellfall.mjs`。
- 历史设定清理（2026-12-25）：

- 现行设定入口：`docs/MAGIC-WORLD-STORY-OUTLINE.md`；接入状态：`docs/MAGIC-STORY-TRACKER.md`。原版人物与原版事件表是历史素材参考，早期续写侦察只保留方案演变，两者不覆盖现行总纲。
- 北陆与南陆地区线跨多年低频推进，不限于 60 岁前。北陆主对峙点是中央大陆的北陆王国飞地，工业化由魔力驱动并包含劳动、健康、泄漏、污染与治理代价；南陆城邦各自掌兵、各自下令，巫师不直接统领联盟。
- 中央大陆政权本地正式称“帝国”，没有专名；其他大陆称“中央帝国”。它几乎直接隶属教会并受教会完全控制。魔王始终被封印，不能说话、传讯或下令。
- 五条主修标记已按实际事件校正：`9901` 王国魔法、`9902` 教会神术、`9903` 黑暗世界巫术、`9904` 力宗、`9905` 气宗。
- 已修复 `content/events/magic-bellfall.json` 的 11 处坏 Unicode 片段、4 个被问号覆盖的原版事件正文，以及出生事件中的旧政权名；已重建 `web/data/magic.js`。生成 payload 为 6,381 条事件。
- `web/data/meta-data.js` 仍是预先存在的用户工作区改动，内容与 HEAD 的 JSON 一致，仅换行差异；不要混入剧情提交。
- 每次剧情内容变更后运行 `node tools/test_magic_bellfall.mjs`、`node tools/build_knowledge.mjs --check` 和 `git diff --check`；内容构建使用 `python tools/build_web_data.py data web/data`。

## Latest remote update (2026-12-23)

- Remote commit `4c55487` adds four regional childhood evidence branches and five magic disciplines through Aurora's fall; generated magic payload was 6,308 events at that historical checkpoint.
- Magic checkpoints now preserve exact age across multi-decade jumps; legacy snapshots retain their previous restore convention.
- Run `node tools/test_magic_bellfall.mjs` for the added story routes, and rebuild web data after edits to the magic overlays.

## Verified current state

- HEAD was `e2d1c9da02f756311409deafb65dfc6fe4256f16` (`2026-12-22`, death-screen extraction); local fiction-content history advanced through `fef2050` (`2026-12-26` rebalance) and the `2026-12-27` second-audit fix commit on top of it (not pushed).
- AppPlay has separate log, plugin, setup, and death presentation modules.
- Storage uses local/remote modes with Schema v6; extension platform ADR-0125 M0-M5 is implemented.
- Magic source pack has 6,188 events; merged playable magic payload is now **6,906 events / 160 roots** (after `magic-bellfall.json` + `magic-disciplines.json` overlays; earlier checkpoints 6,308/6,500/6,576/6,832/6,879/6,904 are historical). Xiuxian payload has 4,554.
- `web/data/meta-data.js` has a pre-existing working-tree change and is outside this documentation task.

## Verification through 2026-12-23

- `node tools/check.mjs --json`: latest completed fast-gate run passed before the remote update; five APK-dependent reverse checks skip because `source/*.apk` is absent. Rerun after merge. Current inventory is 67 steps: 42 fast and 25 full-only.
- `node tools/test_magic_bellfall.mjs`: passed against remote commit `4c55487`; five full 330-year lives, eight childhood choices, 32 late paths and retirement.
- `node tools/build_knowledge.mjs --check`: passed as part of the fast gate.
- `python tools/test_m4_ui.py`: passed, including the app module inventory and extracted death UI assertions.
- The archived handover remains a byte-for-byte copy of the tracked original.

## Remaining documentation audit

1. Continue source-by-source review of hosted-auth and resource-recovery security statements in `docs/ARCHITECTURE.md`.
2. Verify historical native RVA/method-count claims against APK/dump inputs when those inputs are available; they are absent from this checkout.
3. Review large historical handovers and domain guides for snapshots presented as current; preserve decision history and evidence.
4. Keep `web/data/meta-data.js` separate from documentation changes when reviewing or committing this work.

## Reading order

1. Read `AGENTS.md` and `docs/INDEX.md`.
2. Read `docs/knowledge/README.md`, the generated `CODE-MAP.md`, and `DOCUMENTATION-AUDIT.md`.
3. Consult the relevant domain guide and ADR for the work being done.
