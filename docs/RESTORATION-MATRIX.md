# 玩法侧全面复原 · M0 基线与缺口矩阵

> 日期：2026-12-15（ADR-0066 同步后的 `bca044a` 基线）；**2026-12-18 文档同步更新**。
> 目的：在开始改玩法/界面前，先建立可核对的**玩法矩阵 + 界面矩阵 + 资源矩阵 + 待确认问题 + 优先级**。
> 本轮只做只读审计和文档，不修改代码、生成数据、source、saves 或资源。
> 状态图例：✅ 已对齐/已有证据　🟡 部分实现/简化/待交叉验证　❓ 未确认/原版行为未知　❌ 明确缺失

> **2026-12-18 状态更新（阅读正文前先看）**：本文件正文保持 2026-12-15 基线，其中标为「进行中 / 剩余 / 未完成」的多数项已被后续 ADR 关闭：
> - **M1/M2/M3/M4 玩法与表现**：RNG 已改 Unity Mono `System.Random(seed)` 等价实现（ADR-0098）；`WorldCutTo` rAF 逐帧几何（ADR-0099）；`update_milestones` 直接写色与 7 处 Text Outline 描边（ADR-0100）；`award_exp_flow` wait 1s + 5 段入账（ADR-0101）；数据异常与安全区 CDP 验证（ADR-0102，真实数据回归覆盖孤儿 pid/空正文/type=2），`test_screen_adaptation` 146/146（2026-12-18 天赋页还原新增 9 项断言）。
> - **Preact**：P0～P5 全部完成（ADR-0090～0097），仅保留真实 iOS/Android 真机安全区最终烟测。
> - **美术/资源**：AI 超分游玩/结算贴图 34 个接入 + 行卡布局修正（ADR-0103），`resource-manifest.json` 扩至 **204**（2026-12-18 天赋页还原补入 `Border_2/Border_4`，待 relay 同步）；作者开关改为行底三角（ADR-0104）；事件赞/踩上线（ADR-0105，后由 ADR-0108 迁到 `event_votes`/`event_stats` 关系表）；天赋页按 APK `TalentPage` 还原（单行稀有度卡 `Border_1..4`/选中 `Border_selsected`/原版按钮布局）。12+ 适龄提示入口/弹层已按用户要求移除（ADR-0085，启动健康游戏忠告保留）。
> - **存储/运行模式**：v1/v4 存储与 browser/IndexedDB 全部删除（ADR-0106/0107）；Schema v6 事件投票关系表与 hosted 每 IP 一票（ADR-0108）；收敛为 local 一键启动 + remote 两模式并内置 Windows/Linux Python 运行库（ADR-0109）。
> - **门禁**：§0.2 的 27 步、§5 里的 `test_fallback_mode`/`e2e_v4`/`e2e_run`/`e2e_award`/`e2e_media` 等旧数字/旧测试已过时；现行 fast **31** 步 / full **54** 步（2026-12-18 实测全绿），见 `docs/TESTING.md`。
> - 仍未闭合项：真实 iOS/Android 真机安全区显隐烟测、`describe_delta` 两字面量、`TalentData` 八维消费路径、`piecewise` 未内联调用者/1440×2560 下经验雨曲线范围（可选）。

---

## 0. 基线与验证事实

### 0.1 数据与资源规模

| 项 | 现状 |
|---|---|
| 事件表 | 魔幻 6188 条 / 160 个根；修仙 4554 条 / 3 个根 |
| 有年份推进事件 | 魔幻 139 条；修仙 1684 条 |
| 天赋表 | 魔幻 25（9 个 weight=0）；修仙 49（11 个 weight=0）；都市 13（原版禁用） |
| 礼物 / 对话 / 礼包码 | 14 / 10 等级 × 7 天 / 3 |
| 导出纹理 | `assets/textures/manifest.tsv` 219 条记录（`ASSETS.md` 写 218，差 1 条待核对） |
| 导出音频 | 8 段（3 BGM + 5 SFX） |
| 导出文本资源 | 11 个文件（含 manifest） |
| 当前 `web/assets/` | 26 个文件：15 个顶层图片 + 8 个音频 + 3 个 Spine 文件 |
| 顶层图片被页面 HTML/CSS/JS 实际引用 | 11/15；未引用：`Attribute_title.png`、`BaiLuozhuSSR.png`、`InterGame.png`、`RoleShadow.png` |
| 原始实机截图 | `docs/shots/*.png`，1440×2560 竖屏 |
| 当前网页截图 | `docs/shots/web/*.png`，960×1800 或 480×960 |

### 0.2 现有门禁基线（2026-12-15 快照；最新见顶部状态更新与 `docs/TESTING.md`）

- 本地 `node tools/check.mjs --json`（当时 27 步）：**27/27 PASS**。**2026-12-18 现行**：fast 31/31、full 54/54。
- 2026-12-15 关键玩法测试：`simulate`、`core-equivalence`、`app-boot`、`app-flow`、`e2e`、`e2e_meta`、`e2e_gift`、`e2e_media`、`e2e_run`、`e2e_award`、`e2e_v4`、`e2e_local`（其中 `e2e_media`/`e2e_run`/`e2e_award`/`e2e_v4` 已随 ADR-0109 删除；现行浏览器测试经 `test-local-store.mjs` 走 local 模式）。
- 测试只覆盖“当前实现行为”，**不等于原版行为逐条对齐**；本矩阵中的 ❓/🟡 项需要单独补证据和测试。

### 0.3 现有原版 UI 控制器线索

来自 `reverse/dump.cs` / `docs/API-MAP.md`，作为后续深挖入口：

- `MenuController` / `MenuActionButton` / `MenuAction`：EnterGame、Strengthen、Friendship、Gift、Sound、**AgeTips**
- `WorldSelectController`：Magic / Xiuxian / City / **Random** / Close
- `PropertyController`：Return / Random / Enter、四属性 LongPress +/-、`START_POINT = 20`、`REPEAT_INTERVAL = 0.07`、TalentBorders
- `TalentController`：Return / **Reroll** / Submit / **HaveAllTalentButton**、`MAX_CHOICE = 3`、Borders/SelectedBorder/SubmitDisabledSprite
- `TalentRepository` / `TalentSelection`：`roll(count)`、`shown`、`chosen`、`needs_roll`、`all_mode`
- `PlayingController`：WorldRoots、event row、**author toggle/panel**、choice in row、click_button、end_view、**share_button**、rebirth_button、DeathAnimator、triangle indicator、row trim/scroll
- `SoulStrengthenController`：Unused/Used/Level/Reset UI、ProgressBar、ButtonLongPress Upgrade、四属性按钮、经验雨 Award/White/Gold/Curve/Absorb/Fly 模板、各种吸收/飞行动画
- `SoulBondController`：SR/SSR 双页签、portrait/badge/progress、currency/name/level/talk/footer/status/lock、5 个 milestone hearts、**gift_panel/gift_grid/GiftDragItem**、SoulBondSpine、talk 隐藏协程、bonus_text
- `GiftCodeController`：CodeInput / TipText / ResultText / SendButton / close_after_delay
- `LoadingPage`、`AdvicePage`、`AdaptiveCanvas`

---

## 1. 玩法复原矩阵

### 1.1 开局流程

| 系统 | 原版/证据线索 | 当前网页实现 | 状态 | 缺口 / 下一步 |
|---|---|---|---|---|
| 主菜单动作 | `MenuAction`：EnterGame/Strengthen/Friendship/Gift/Sound/AgeTips；`MenuController` 有 `AgeTipsPanel`、`apply_friendship_lock()`、`friendship_locked=True` | 主菜单 4 入口 + 静音 + `12+`/AgeTipsPanel（原版占位文案，ADR-0078）；`MenuController.Run` 6 路 switch 与 SoundOn/Off 图标已对齐 | ✅ | `friendship_locked=True` 只是隐藏独立 `FriendshipPanel`；网页羁绊页仍从主菜单按钮进入（保留功能） |
| 世界选择 | `WorldSelectController` 有魔法/修仙/都市/**Random**/Close；`WorldSelection` 常量 0/1/2；`pick_random` 用 `Random.Range(0,2)` 选魔幻/修仙 | 魔法/修仙卡片 + 禁用都市 + **随机世界按钮**（`pickRandomWorld`）+ 返回 | ✅ | 已补随机按钮（ADR-0070）；原版卡片贴图仍待 M4 |
| 人生根选择 | `PropertyController.enter_life` / `PlayingController.begin_life` 常量：魔幻 root_id=1000001 (0x0F4241)、修仙=2000001 (0x1E8481) | M1 已改为按世界固定 rootId；fallback 数据集仍走 `Session.playableRoots` 兜底 | ✅ | 可选再核对 `find_life_root` 完整逻辑 |
| 属性分配 | `PropertyController`：`START_POINT = 20`，四属性 LongPress +/-（hold 0.6s / repeat 0.07s），Return/Random/Enter，TalentBorders | M1 已实现：四维 `base+add`、20 点、长按、随机（三次 Range 后余数给家境）、返回天赋、显示已选天赋；`Meta.onEnterLife()` 按原版重置 `level=1/useProgressExp=0/unExperience<=0→100` | ✅ | 后续接入原版 UI 资源/动效 |
| 基础属性默认值 | `PlayerDataStore.load` 新档只设 `resetUnmber=1`/`resetDate=today`，其余整数字段为 0；四维 = base + 20 点分配 | M1 已改为 0/0/0/0；SQLite `ensureProfile` / `api_v1` / `serve.py` 新档默认同步为 0 | ✅ | 真档交叉验证 `resetDate` 格式与每日重置 |
| 天赋抽取 | `TalentRepository.roll(count)` 只过滤 `hiddent==1`（不按 weight），Fisher-Yates `j∈[0,i-1]`，`TalentController.roll_talents` 传 10；`TalentSelection.begin/clear_choice`；`MAX_CHOICE=3`，all_mode 全都要并立即 submit，reroll 无消耗 | M1 已实现 `Isekai.rollTalents` + `play.js` 10 张展示/重抽/全都要/提交；属性页返回会清选择并重抽 | ✅ | 后续 UI 稀有度边框/动效；确认 `weight` 不参与 roll 是否原版有意 |
| 天赋选择交互 | `TalentController`：列表多选/确认/重抽/全都要/返回/稀有度边框 | M1 已实现列表多选（最多 3）、重抽、全都要立即提交、返回主菜单、按钮禁用态；流程修正为 世界→天赋→属性→游玩 | ✅ | 后续接原版边框/Shine 动效 |
| 天赋八维字段 | `TalentData` 有 str..charm；`enter_life`/`submit` 只注册 id，不读八维 | 正式 `play.js` 与 `tools/simulate.mjs` 均已统一为只登记天赋 id | ✅ | 可在真机开局属性做最终交叉验证 |
| 羁绊天赋 89–93 | `friendship_store.apply_talents`，SR 5/15/20、SSR 5/15；只进 `PlayerMod.talentId` | `Meta.bondTalentIds()` 并入 session | ✅ | 已有证据；后续 UI 改造不要破坏 |

### 1.2 事件引擎

| 系统 | 原版/证据线索 | 当前网页实现 | 状态 | 缺口 / 下一步 |
|---|---|---|---|---|
| 事件池/权重 | `pid == 人生根id`；`weight < 1` 不参与；`pick_weighted` 用 `total+1` 随机上界 + `acc>=roll`（M2 已核对 VA 0xA7825C） | M2 已按反汇编实现 `pickWeighted` 边界；已补 M2 单测 | ✅ | 固定种子差分快照可后续补 |
| 年份与 branchyears | `years == year` 或 `branchYearOk` 区间 + 整数 `Next(0,100) < number` | M2 已改为整数 roll（0xA78780）；区间边界单测通过 | ✅ | 已覆盖端点/99/100 |
| 属性门槛 | `isX` 缺失按 int.MinValue，`lessX` 缺失按 int.MaxValue；显式 `100000/100001/250000` 都是真实门槛；属性可负且不钳零 | M2 已修复 `isFor/lessFor/addAttr/restore`；`canUse` 实现全部八维 + 天赋/职业/地点 | ✅ | 仍需审计 101 条孤儿 pid 数据文本异常？逻辑层已过滤 |
| 跳转 | `jump` 候选过滤存在/未消耗/can_use/weight>=1 后加权；无候选返回 null | M2 已修复 `pickJumpTarget` 去掉 weight=0 兜底 | ✅ | 已覆盖单测 |
| 分支选择 | `yes/no` 文本带 `-目标id`；目标须存在且 is_available；成功 `enter(target,target.years)`；失败进入 `make_error_event`（type0） | M2 已修复选项 Trim/optionId/choose/lastYear/错误伪事件；`proceed/enter` jump 失败回退当年事件池 | ✅ | 错误事件三字面量未解析，先用可读文案；UI 行内选择表现留 UI 专项 |
| 自动连播 | `ismain == 2` 自动进入下一条；`ismain == 1` 消耗后不再出现 | `enter` 循环 + `consumed`；UI 逐条渲染 | ✅ | 需核对自动连播时延（`next_advance_time`）和滚动/三角指示 |
| 死亡/结束 | `type ∈ {1,2}` 立即结束；池耗尽/年份缺口结束 | `isEnd`、`proceed`、`enter` 结束并给 reason | ✅ | 核对 `make_error_event` 文案和结束原因、死亡动画触发 |
| 年份变化 | `year_change(record,last_year)` 区分本世根/负 years/分支 | `yearChange` 实现 | ✅ | 需用原始样例逐条对照 |
| 随机数 | 原版 Unity `Random`/`new Random(seed)`（`game_session.rng`） | ADR-0098：`systemRandom(seed)` 逐位复刻 Unity Mono `System.Random(seed)`（Knuth 减法生成器、int32 回绕/MinValue 特判），Session/restore 均使用 | ✅ | 固定种子与 C# 参考向量已对齐；`mulberry32` 仅保留导出兼容 |
| 属性变化文案 | `describe_delta` 结构已还原；前缀/分隔符字面量未静态拿到 | `DELTA_PREFIX='属性 '`、`DELTA_SEP='，'`；负数现在会真实出现（属性不钳零） | 🟡 | 模拟器/真机跑一条属性变化事件，确认字面量和实际拼接 |
| 作者/互动/图片字段 | 原始事件含 author/like/dislike/islike/isdislike/picture/tag；运行时 `event_record`（3696）只有 46 字段，不包含 picture/tag/islike/isdislike | ADR-0072：生成器保留 author/like/dislike（42–44），行卡作者开关/面板显示作者/赞/踩；ADR-0079 审计确认 picture/tag 原版运行时丢弃（魔幻 picture 全 0、tag 仅 76 死亡事件；修仙 picture=1 仅 2 条、tag 221 条；islike/isdislike 全空） | ✅ | 无需补配图 UI；生成器继续不输出这 4 列 |
| 数据异常 | 修仙原始表 101 条 pid 找不到目标；魔幻 10 条空 content；魔幻 `type=2` 0 条、修仙 2 条 | ADR-0102：`load_from_text` 反汇编确认原版不过滤，数据/引擎保持原样；`test_restoration_m2` §9 回归孤儿 pid、空正文、type=2 边界 | ✅ | 无需修复数据；引擎/UI 不崩溃 |

### 1.3 结算、经验雨与元进度

| 系统 | 原版/证据线索 | 当前网页实现 | 状态 | 缺口 / 下一步 |
|---|---|---|---|---|
| 一世结算经验 | 已还原：`PlayingController.finish_life/show_end` **不发经验**；`localAwardNumber` 只由 `debug_trigger_rain` 写 20–29、`collect_award` 递减；正常流程无写入点 | M1 已从 `play.js` 移除自动 `awardLifeExp`，`lifeRecord.expGain=0`；`beginAwardRain` 保留给显式调试/v2 契约测试 | ✅ | M3 再按 `debug_trigger_rain` 精修经验雨正常入口与 UI |
| 经验雨生成 | 白球/金球公式、间隔 `Random.Range(1,4)`、`which_award_number` 机制已读；`debug_trigger_rain` 写 `localAwardNumber=Random.Range(20,30)` | `buildAwardRain` 仍用总经验按候选权重反推球值；`beginAwardRain` 显式调试入口 | 🟡 | M3 改为原版 `spawn_award` 球值/数量，并保留守恒/幂等测试 |
| 经验雨交互 | `AwardCurve` 曲线飞行、左右起点/终点、`award_exp_queue` 逐颗入账、吸收/飞行特效 | ADR-0076：经验雨球 `AwardExpBezierObj` 1.0s 二次贝塞尔（控制点 ±0.75W / +0.125H）+ `AwardPulse` 0.08/0.7s；单点升级 `play_absorb`（4.0s 三通道）+ `play_fly`（exp_ball 1.0s 贝塞尔 + 3 层拖尾，1.2s 销毁）；ADR-0101：`collectAward` 入队 + `tickAwardFlow` 复刻 wait 1.0s → step×5（0.1s）→ rem+save | ✅ | 原版球 t>=1 销毁/漏点持续刷球未复刻（网页落点保持可点以完成全收集，ADR-0076）；credit 期间新入队自动续跑（安全增强）；原始 `Waward`/`Gaward`/`absorb`/`exp_ball` 贴图仍缺，CSS 兜底 |
| 灵魂强化公式 | `exp_for_level=(5L+3)L+100`；`upgrade_once` VA 0xA972A4 吸收 `floor(level_exp/100)`、升级循环；`enter_life` 重置 `level=1/useProgressExp=0`、`unExperience<=0→100` | 公式与 `onEnterLife` 已对齐；`upgradeOnce` 循环成本已核对；LongPress 600ms+40ms、吸收/飞行/浮动已补（ADR-0073/0076） | ✅ | 原始 `Attribute*`/`ProgressBar*`/`absorb`/`exp_ball` 纹理未接入（M4） |
| 重置/每日 | `refresh_daily_reset` VA 0xA7C90C：跨日 `resetDate=today,resetUnmber=1`；否则 `<0→0, >=2→1`；`reset_points`（VA 0xA97DBC）写 `unUsedTime=DateTime.Now.ToString()` | `refreshDaily` 精确分支（本地时区，`giftDay` 即 `resetDate`）+ `resetPoints` 写 `unUsedTime` 并落库 `profile_state.un_used_time`（ADR-0071）；`upDateTime`/`getTalentsCount` 经偏移扫描确认原版无读写点，不落库 | ✅ | 后续若发现新证据再补遗留字段 |
| 灵魂羁绊公式 | `level_cost`、`need_next`、`add_exp`、`bond_tier`、`ssr_unlocked` 已还原 | `meta-core.js` 实现 | ✅ | 用边界等级 0/19/20 与溢出经验补单测 |
| 羁绊角色/页签 | `SoulBondController`：SR/SSR 双页签、`switch_role`、`current_role`、`lock_text`、`milestone_hearts`、`bonus_text`、`gift_panel` | 已补 SR/SSR 双页签、SSR 锁定提示、双角色独立进度、5/15/20 心形里程碑、`bonus_text`、富文本对话与 `talk_cycle` 轮换（ADR-0070）；ADR-0074 补对话默认隐藏/点聊天 5 秒隐藏、切角色清 cycle、Spine 待机/闲聊/送礼动画映射；ADR-0075 补 `gift_panel` 覆盖层（7×2 网格、原版提示/×/次数、滚动锁） | 🟡 | 行为与 DOM 已对齐；剩余原版贴图、`gift_sprite` 图标、对话面板出现/隐藏动画及触摸拖拽冲突 |
| 礼物/每日次数 | `friendship_role.gift_number/max`；`friendship_gift.exp_today/bonus_today`；`send_gift` 扣 `unExperience`；`add_gift_cell` 同时挂 Button.onClick + GiftDragItem；`build_gift_panel` / `open_gift_panel` / `close_gift_panel` | 每角色 `giftNumber`(默认5)/`giftNumberMax`(默认10) 落库 `bond_roles.gift_number`；`sendGift(giftId, roleId)` 按角色扣次数；`bonusToday/bonusText` 已实现；原版无按天重置礼物次数；ADR-0074 补 `GiftDragItem` 等价拖拽（ghost、0.35 底边比例 drop 区、拖拽后 click 抑制）；ADR-0075 将网格迁入 `#bd-gift-panel`，打开重建、关闭/背景/Escape 收起，次数格式 `礼物次数：n/m` | ✅ | 旧全局 `giftsToday` 仅保留兼容；`gift_sprite` 礼物图标、`GiftBtn`/`TalkBtn` 贴图与面板背景图仍待 M4 |
| 对话 | `talk_for(role_id, level, now, day_offset)`、`talk_stage(level)`、富文本 `<color=#FF0000>`、`talk_cycle`/隐藏协程 | `talkFor(roleId, level, weekday, dayOffset)` 按 `talk_stage` + SR/SSR 行 + 星期偏移；UI 渲染 `<color>` 彩色；ADR-0074 补 OnEnable/switch_role 隐藏、refresh 预填 day_offset=0、refresh_talk 先取 cycle 再 +1、5s realtime 隐藏与自动重启计时 | ✅ | 原版对话面板出现/隐藏动画与贴图待 M4 |
| 礼包码 | `GiftCodeController.send` VA 0xA832D8：`unExperience+=max(exp,0)`；`talents>=1` 加到 `upDateTalentsCount`（非 `giftTalents`）；已用码在 PlayerPrefs；成功后 `close_after_delay` | 已实现 `max(0, exp)`、`max(0, talents)>=1` 写入既有 `giftTalents` 列（语义=upDateTalentsCount）、成功 2 秒后自动关闭 | ✅ | usedCodes 按网页存档后端保存（不再用 PlayerPrefs）；`getTalentsCount` 消费路径待后续 |
| 礼包天赋计数 | `migrate_legacy_rewards` 把 PlayerPrefs 的值加到 `upDateTalentsCount`(0x4C)；`send` 的 `talents` 也写 0x4C | `giftTalents` 承载 `upDateTalentsCount` 并累加；`getTalentsCount` 仍无消费/展示路径 | 🟡 | `getTalentsCount` 来源与消费路径仍待反汇编确认 |
| 人生流水/中途续玩 | 原版 `save_system.save` 无调用者；网页按 `restore` 语义扩展 `extras`；v2 `life_history` 为网页新增；`rebirth` 回主菜单 | 已实现 `run_save`/`lives`/继续上一世；结束页已补分享/重生与 DeathAnimator 兜底（ADR-0072） | ✅ | 保持兼容；原版结束页纹理待 M4 |

---

## 2. 界面复原矩阵

### 2.1 现有页面与原始控制器对照

| 网页 screen | 原版控制器/线索 | 当前实现 | 状态 | 缺口 / 原版资源线索 |
|---|---|---|---|---|
| `screen-home` | `MenuController`、4 个主菜单按钮、SoundIcon、AgeTipsPanel、WorldSelectPanel | 原版 UpdateBg/Logo/菜单图/12+/sound 图标 + 静音 + AgeTips 占位弹层（ADR-0077/0078）；保留存读档/插件附加控件 | 🟡 | 仅剩 v2 存档面板视觉统一与 `SoundOn/SoundOff` 独立贴图（目前用 sound 图标 + 静音态）；原版跨页 crossfade 未做 |
| `screen-world` | `WorldSelectController`：魔法/修仙/都市/随机/Close | 3 张文字卡片（都市禁用）+ 返回 | 🟡 | 缺随机按钮；未用 `ChoseWorldBg`、`choseWorld_Mohuan`、`choseWorld_Xiuxian`、`choseWorld_Random`；卡片用文字而非原版构图 |
| `screen-attrs` | `PropertyController`：四属性消耗 20 点、长按加减、随机、返回、已选天赋预览 | M1 已实现四维 20 点/长按/随机/返回/预览（以基础 DOM 样式） | 🟡 | 未用 `AttributeBg`、`Attribute_title`、`Family/Wisdom/Physique/Power`、`isAttribute`/`unAttribute`、`RandomAttributeBtn`、`TalentBorders` 等原版资源 |
| `screen-talents` | `TalentController`：10 抽、3 选、Reroll、Submit、HaveAllTalent、边框/选中态 | M1 已实现 10 卡片多选/重抽/全都要/提交/返回与选中态 | 🟡 | 未用 `Talent_title`、`ContentTalent`、`Talent_btn`、`HaveAllTalent_is` 等原版资源 |
| `screen-play` | `PlayingController`：行式日志、行内选项、作者展开、点击推进、死亡动画、分享/重生、三角指示、滚动/裁剪 | ADR-0072：行卡（年龄/正文/嵌套 delta/作者开关/行内选项/三角）、`next_advance_time` 0.4s、40 行裁剪、DeathAnimator 覆盖层；旧 `#choices button` 选择器保留 | 🟡 | 行为/结构已对齐；剩余原版纹理 `ContentText`/`TitleBgNoLine`/`Triangle` 等与精确排版、`picture` 配图 |
| `screen-death` | `PlayingController.end_view` + `DeathAnimator` + `share_button/rebirth_button` + `Lose_death/Win_death/end_btn` | ADR-0072：结果面板 + 分享（Web Share/剪贴板）+ 再次转生；自然结束叠加纯 CSS DeathAnimator（胜 2.8s / 败 4.2s，可跳过） | 🟡 | 原版 `Lose_death`/`Win_death`/`sharelife`/`returnlife` 纹理与构图待 M4；动画改为先切屏后叠加（有意偏差） |
| `screen-strengthen` | `SoulStrengthenController`：等级/经验条/重置/长按吸收/四属性/粒子与吸收动画 | ADR-0073：进度条 + 600ms+40ms 长按连发 + 重置提示 + 逐颗出现；ADR-0076：4.0s 三通道吸收、exp_ball 1.0s 贝塞尔 + 3 层拖尾、四属性「＋」浮动、经验雨球贝塞尔/脉动 | 🟡 | 行为/结构已对齐；剩余原版纹理 `Attribute*`、`ProgressBar*`、`absorb`、`exp_ball`、`Waward`/`Gaward` 等（CSS 兜底），以及 `SafeArea`/M4 整页规格 |
| `screen-bond` | `SoulBondController`：SR/SSR 页签、心形里程碑、立绘、礼物面板/拖拽、对话/隐藏、状态/锁定 | 双页签/角色切换、心形里程碑、每角色礼物次数、加成文本；ADR-0074：对话默认隐藏/点击 5s 隐藏、GiftDragItem 拖拽送礼、Spine 待机/闲聊/送礼动画；ADR-0075：GiftButton 文本入口、底部礼物面板（原版提示 `选择礼物拖到白洛竹身上`、`×`、7×2 网格、滚动锁与恢复） | 🟡 | 缺原版贴图/`gift_sprite` 图标/对话面板动画、`ProgressHeart` 等美术资源；按钮暂为文字而非 `TalkBtn`/`GiftBtn` 图标 |
| `screen-giftcode` | `GiftCodeController`：输入框/提示/结果/发送/延时关闭 | 简单输入 + 按钮 + 结果文本 | 🟡 | 缺原版 `InputTextBg`/按钮/关闭时序与视觉 |
| 加载/公告/健康游戏提示 | `LoadingPage`、`AdvicePage`、`AdaptiveCanvas`；资源 `PleaseWait_1`、`健康游戏文案`、`UpdateBg`、`Update?`、`Tip_1` 等 | 已恢复原版启动流程（ADR-0078）：`AdvicePage` 3.0s（健康游戏文案）→ `LoadingPage` 0.4s+2.0s+0.3s（加载音效 + 进度条/百分比）→ Start；`?intro=0` 可跳过；自动化 webdriver 默认跳过 | ✅ | 更新公告/页面 Tip_1 非显示流程；跨页 crossfade 曲线保留为直接切屏 |
| v2 附加弹窗 | 非原版：迁移、存档导入导出、冲突、remote 登录、插件面板 | 已有，风格偏工程 UI | ✅(功能) | 不属于 APK 还原范围，但应在视觉统一时保留功能与可访问性 |

### 2.2 现状 UI 结构

- 9 个 `<section class="screen">`：`home/world/attrs/talents/play/strengthen/bond/giftcode/death`。
- 3 个存档/冲突 modal + 1 个 remote auth modal + 插件入口。
- `web/style.css` 约 675 行，94 个 CSS 类；**无 `@media` 响应式规则**；只有 3 组 `@keyframes`（fade、左右经验雨）。
- 主界面以 CSS 渐变星空 + 少量原图拼接，和原版 1440×2560 截图在布局、字体、面板、动效上仍有明显差距。
- 当前 `resource-loader.js` 的资源链是 `local -> IndexedDB cache -> relay -> server -> placeholder`；`fallback.js` 只有占位图和简单占位数据。**已有程序化兜底机制，但兜底视觉还只是“简易模式”，不是完整美化主题。**

---

## 3. 资源矩阵

| 类别 | 已导出 | 当前网页已用 | 缺口 |
|---|---|---|---|
| 主菜单/Logo | `Game_logo` | ✅ | 主菜单背景/装饰/音效开关图标待映射 |
| 主菜单按钮 | `IntoLife`、`Experience`、`FriendShip`、`GiftBtn` | ✅ 4 个 | `InterGame` 未引用 |
| 世界选择 | `ChoseWorldBg`、`choseWorld_Mohuan`、`choseWorld_Xiuxian`、`choseWorld_Random`、`city_box` 等 | 仅用 `MohuBg`/`XiuxianBg`/`city_bg` 作卡片背景 | 原版世界卡片/随机按钮资源待接入 |
| 属性页 | `AttributeBg`、`Attribute_title`、`Family/Wisdom/Physique/Power`、`isAttribute`/`unAttribute`、`RandomAttributeBtn`、`Talent_borders?` | 未用或仅静态 | 需按原版重建点数/按钮/标题/预览 |
| 天赋页 | `Talent_title`、`ContentTalent`、`Talent_btn`、`HaveAllTalent_is`、`Borders`（代码内有 Sprite[] 但资源表未见同名细分待核对） | 未用 | 需还原卡片/稀有度/选中态/按钮 |
| 游玩/结束 | `fantasy_bg`（已作背景）、`ContentText`、`TitleBg`/`NoLine`、`sharelife`、`returnlife`、`Lose_death`、`Win_death`、`end_btn` | 仅背景 | 需还原日志行/选择行/作者面板/结束页/分享 |
| 强化/经验雨 | `Attribute*`、`ProgressBar*`、`absorb`、`exp_ball`、`Waward`/`Gaward`、`Level5/15/20`、`ResetAttTxtBg`、`usedAttBg`、`btn_add_gold`/`min` | 已接入（ADR-0077 CSS M4 主题层：属性/进度/吸收/经验球/雨球贴图；ADR-0080 relay 上传 144 PNG + manifest 156） | 程序化兜底仍保留（ADR-0076）；预置体级吸收曲线已按 ADR-0076 反汇编对齐 |
| 羁绊 | `BaiLuozhu*`、`bailuozu`（Spine）、`FriendShipGold*`、`TalkBtn`、`GiftBtn`、`ProgressHeart`、`ProgressLine*`、`LockRole`、`GivrGiftTips`、`Level*`、礼物图标 | 头像/徽章/Spine；ADR-0074 立绘/动画；ADR-0075 礼物面板覆盖层；ADR-0077 接入 ProgressHeart/TalkBtn/GiftBtn/gift_sprite 图标/Level 贴图；ADR-0079 心形按钮切换提示文案 | 剩余面板背景图与对话面板出现/隐藏动画 |
| 礼包/通用 | `InputTextBg`、`GiftYesBtn`、`Tip_1`、`WarningSign`、`Tip_*`、117 张小图标 | 未用 | 需分类映射 |
| 小图标/属性图标 | `mag/lick/wit/magicpower/fam/agi/str/charm/luck/chare/fami/phyi/stre/agim`、`icon_*`、`Att_*` | 未用 | 属性条可用原版图标替换文字 |
| 音频 | 8 段全部在 `web/assets/audio/`；`audio.js` 已映射 3 BGM + 5 SFX | 已接入；ADR-0079 按 AudioManager BL 调用点对齐触发：BGM 仅 Playing(5) 切世界、其余 `MianAuido`；主菜单 6 入口 click、羁绊页 switch/talk/open_gift/send_gift/toggle_heart_tip click + close/back + 升级 level_up、Loading `LaadingAuido`、show_end back；`property_up`/`stop_bgm` 无调用者；心形里程碑按钮可点并显示 SR/SSR 三档提示文案（`toggle_heart_tip`/`update_milestones`）；ADR-0100 确认原版无逐帧补间并删除 CSS 颜色过渡 | ✅ | 音效文件与浏览器自动播放解锁策略已兜底；Text Outline 描边已在 ADR-0100 对齐 |
| Spine | 白洛竹完整 3.8.99 骨架 + 图集 | 已接入羁绊页 | 仅在羁绊页懒加载；需核对动作切换、其他角色/状态是否有多套 |

---

## 4. 待确认问题清单（深挖入口）

按证据优先级排列；每条应产出“反汇编/真机证据 + 结论 + 回归测试”，再改实现。

### P0：玩法主链与数值

1. `PlayingController.finish_life/show_end` 与 `PlayerSaveData`：一世结束到底如何计算经验、何时写 `playEventNumber/localAwardNumber/awardFrequency`？当前 `eventsPlayed * 1.5` 只是推断。
2. `PropertyController`：`START_POINT=20`、`change_*`/`random_points`/`enter_life` 的精确语义；四属性初始值、基础值、是否可回退、天赋在属性页的展示/生效时机。
3. `TalentRepository.roll/get_pool` + `TalentSelection.begin/shown/chosen/needs_roll/all_mode` + `TalentController.roll_talents/reroll/select_all/toggle/submit`：抽取数量、权重、重抽规则、全选模式、确认条件、天赋属性是否参与。
4. `MenuController.Run/apply_friendship_lock`：`friendship_locked=True` 的实际含义，友谊入口何时开放；`AgeTipsPanel` 内容与触发。
5. `WorldSelectController.pick_random/select` 与 `find_life_root(root_id)`：世界与人生根选择规则；魔幻/修仙是否共用固定根。
6. 真实存档交叉验证：清档后 `PlayerData.dat`/`friendship_save.json`（若存在）字段：基础属性初值、`resetUnmber`、`resetDate`、`unUsedTime`、`upDateTime`、`getTalentsCount`、`upDateTalentsCount`、`giftTalents`、`gift_number/gift_number_max`、`localAwardNumber`。

### P0/P1：表现层与体验规则

7. `PlayingController`：✅ 行结构/作者面板/行内选项/三角/`next_advance_time`/`death_animator`/`share_button`/`row` 裁剪已按反汇编复原（ADR-0072）；✅ `picture`/`tag` 经 ADR-0079 审计确认原版运行时丢弃；剩余原版纹理（M4 已接主题层）。
8. `SoulStrengthenController`：✅ 数值/计时/长按/进度条/重置提示/逐颗出现已还原（ADR-0073）；✅ `absorb_anim` 4.0s 三通道、`play_fly` 1.0s 贝塞尔 + `ExpBallTrail` 3 层（1.0s 隐藏/1.2s 销毁）、`start_float` 四属性按钮 ping-pong、`AwardExpBezierObj`/`AwardPulse` 经验雨球（ADR-0076，见 `REVERSE.md §14`）；✅ ADR-0101：`award_exp_flow` 分步入账（1.0s 等待 + step×5 + rem + save）；经验雨「漏点即销毁/持续刷球」未复刻。
9. `SoulBondController`：✅ 规则与交互已对齐（ADR-0070：双页签/次数/富文本/`bonus_text`；ADR-0074：`talk_root` 隐藏、`refresh_talk` 5s、`switch_role` 清 cycle、GiftDragItem 拖拽、Spine 动画名；ADR-0075：`gift_panel` 覆盖层/7×2 网格/原版提示与关闭）；剩余 `gift_sprite` 礼物图标、`GiftBtn`/`TalkBtn` 贴图与对话面板动画。
10. `GiftCodeController.send`：`talents` 写回哪个字段，`getTalentsCount/upDateTalentsCount` 如何被消费；兑换成功后的延时关闭/提示。
11. ✅ `AudioManager` 触发已在 ADR-0079 对齐：AudioManager 仅 click/back/level_up/property_up/play_menu/play_world/play_sfx/stop_bgm；BL 调用点限 GameFlow/Playing/Loading/MenuController/SoulBondController；`property_up`/`stop_bgm` 无调用者；网页不再全局默认播 ui。
12. 数据异常处理：✅ ADR-0102：`load_from_text` 反汇编确认原版不过滤；修仙 101 孤儿 pid、魔幻 10 空正文、修仙 `type=2` 2 条边界已由 `test_restoration_m2` §9 覆盖；`picture`/`tag` 原版丢弃（ADR-0079）。
13. 原版随机数：✅ ADR-0098：`game_session.rng = new System.Random(seed)`（Mono/Unity）已由 `systemRandom(seed)` 逐位复刻，C# 参考序列见 `test_restoration_m2` §8。

### P1：UI 规格与资源

14. 原版 UI 场景/prefab 层级、RectTransform 坐标、锚点、图集切图、字体、字号、颜色、描边、九宫格、按钮状态、动画参数尚未从 Unity 场景/分片系统提取；目前只有截图和纹理清单。
15. `AdaptiveCanvas` 的参考分辨率/适配策略；原版 1440×2560 截图的布局比例与安全区。
16. 加载页/健康游戏提示/更新公告是否属于正式启动流程；`LoadingPage`/`AdvicePage` 反汇编。
17. `friendship_locked=True` 与 `LockRole`/`Level5` 等资源对应的实际锁定逻辑。
18. 资源清单计数差异：`ASSETS.md` 写 218 张纹理，`manifest.tsv` 219 条记录（核对是否含 Font Texture/内置资源）。
19. 程序化兜底视觉规格：无 APK 资源时必须覆盖所有屏幕并保持可玩，不与本地资源模式产生功能差异。

---

## 5. 优先级与里程碑（M0 → M4）

### M0（已完成）
- ✅ 建立本文件：玩法矩阵、界面矩阵、资源矩阵、待确认问题、里程碑、验收口径。

### M1：开局/主链规则对齐（2026-12-15 已完成，ADR-0067）
1. ✅ `PropertyController` 20 点属性分配 + 四属性 + 长按 + 返回/随机。
2. ✅ `TalentRepository.roll` / `TalentSelection` / `TalentController` 10 抽-重抽-最多 3 选-全都要-提交流程；流程改为 世界→天赋→属性→游玩。
3. ✅ 反汇编确认 `finish_life` 不发经验、`localAwardNumber` 只有调试入口写；移除一世结束自动经验雨。
4. ✅ 反汇编确认新档四维全 0、`resetUnmber=1`、`enter_life` 重置；`refresh_daily_reset` 分支已记录，字段映射放下步。
5. ✅ 统一 `simulate.mjs` 与 `play.js` 口径；新增 `tools/test_restoration_m1.mjs`，fast gate 28 步。

### M2：事件引擎与表现玩法对齐（进行中）
1. ✅ 事件引擎逐字段核对完成（ADR-0068）：门槛默认值/高门槛、不钳零、权重抽取边界、branchyear 整数、jump weight 过滤/失败回退、choice 目标/错误事件/lastYear、option 文本 Trim；新增 `tools/test_restoration_m2.mjs`。
2. ✅ 羁绊/每日/礼包码/随机世界对齐（ADR-0070）：SR/SSR 双页签与锁定、每角色 `gift_number/gift_number_max`（默认 5/10，落库 v3/v4）、`bonus_today/bonus_text`、`talk_for(role,level,now,day_offset)` 富文本、心形里程碑、`refresh_daily_reset` 精确分支（本地时区）、礼包码 `max` 与 `upDateTalentsCount` 映射/延时关闭、`pick_random` 随机世界按钮；新增 `tools/test_restoration_bond.mjs`，fast gate 30 步。
3. ⏳ RNG 仍为 `mulberry32` vs 原版 `System.Random`；是否复刻触发序列待定。
4. ✅ 补原版 `PlayingController` 行式 UI/作者面板/结束页/分享/死亡动画（ADR-0072；生成器保留 author/like/dislike；ADR-0079 审计 `picture`/`tag` 原版不消费）；纹理已由 ADR-0077 接主题层。
5. ✅ `unUsedTime` 落库（ADR-0071）；`upDateTime`/`getTalentsCount` 经偏移扫描确认原版无读写点、不落库。⏳ 剩余：礼包码/强化剩余美术表现与礼物图标/贴图。
6. ✅ 羁绊对话 5s 自动隐藏 / `talk_cycle` 先取后增 / 切角色重置 / `GiftDragItem` 拖拽 / Spine 动画名（ADR-0074）；✅ `gift_panel` 覆盖层 / 7×2 网格 / 原版提示与 `×` / 滚动锁与恢复（ADR-0075）；新增浏览器门禁 `restoration-bond-ui`；剩余 `gift_sprite` 图标与美术贴图。

### M3：元进度/经验雨深挖与功能补齐（基本完成，ADR-0073/0076）
1. ✅ 灵魂强化长按连发、吸收/升级循环、每日重置/日期字段完整对齐（ADR-0073：长按 600ms+40ms、进度条、重置提示、每日字段）；✅ ADR-0076：`absorb_anim` 4.0s 三通道、`play_fly` 1.0s 贝塞尔 + 3 层 `ExpBallTrail`（1.0s 隐藏/1.2s 销毁）、`start_float` 四属性按钮 ping-pong。剩余原版纹理（CSS 兜底）。
2. ✅ 经验雨曲线/吸收/飞行队列与动画；核对球数/球值来源并补守恒/幂等测试（ADR-0073：球数 20–29、`spawn_award` 公式、1–3s 计时、逐颗出现）；✅ ADR-0076：经验雨球 `AwardExpBezierObj` 1.0s 贝塞尔 + `AwardPulse` 0.08/0.7s。保留取舍：`award_exp_flow` 1s+5 段 → 原子入账 + UI 浮字；原版球 t>=1 销毁/漏点持续刷球未复刻（网页落点保持可点以完成全收集）。
3. 礼包码 `talents` 言义与天赋计数、关闭时序。
4. ✅ 加载/健康提示/年龄提示原版流程已补齐（ADR-0078）：Advice 3.0s → Loading 2.7s（0.4+2.0+0.3s）→ Start；AgeTipsPanel 占位弹层 + 12+ 按钮；`?intro=0`/webdriver 跳过。

### M4：界面设计与双轨美化（进行中，ADR-0077）
1. ✅ 从 `level0` 场景系统提取 UI 规格（ADR-0077）：`tools/unity_scene.py` + `tools/ui_spec.py` → `docs/UI-SPEC.md`（515 行）；
   CanvasScaler **1080×1920**、355 节点、105 个唯一 Image.sprite（全部对应 `assets/textures`）、
   主菜单/世界/属性/天赋/游玩三世界/MsgRow/MsgChoice/EndView/强化/羁绊/礼包/加载/健康提示的坐标、尺寸、贴图、文案与字号。
2. ✅ 设计令牌 + 资源提供器：CSS M4 主题层用统一深色/金色层 + 原版贴图背景；`html.ui-art-ready` 闸门区分资源模式与程序化兜底模式；
   原版字体 `pingfang_bold`（`Isekai PingFang`）已提取并接入（ADR-0081）；音频触发已在 ADR-0079 对齐。
   剩余：预置体级动画曲线仅补 TalentShine/WorldCutTo，其他逐帧曲线待继续审计。
3. ✅ 逐屏重构：主菜单/世界/属性/天赋/游玩/结算/强化/羁绊/礼包码已接入对应原版贴图（主菜单→礼包码 9 屏）；
   加载页/健康游戏提示启动流程与适龄提示弹层已按原版实现（ADR-0078；`?intro=0` 或 webdriver 可跳过）。
4. ✅ 程序化兜底主题（ADR-0081）：`html:not(.ui-art-ready)` 下纯 CSS 完整主题（主页标题/菜单标签、世界圆徽、天赋高亮/扫光、
   属性/游玩/羁绊剪影/礼包/结算/启动页/提示条），修复兜底模式主页空图标按钮不可读；`test_fallback_mode` 增加断言。
5. ✅ 双模式 E2E 与回归（`test_fallback_mode`/`test_m4_ui`/各浏览器测试）保持；可选视觉回归截图基线未建。
   贴图文件按开源边界仍不入库，本地 `python tools/ui_textures.py --sync` 从 `assets/textures` 同步 155 张到 `web/assets/`。
6. ✅ 音频触发点对齐 + picture/tag 审计（ADR-0079）：`AudioManager` 全量 BL 调用点还原；主菜单 6 入口 click、羁绊页路径音效、
   `GameFlow` BGM（仅 Playing 世界 BGM，其余主菜单）、加载 `LaadingAuido`、`show_end` back；`property_up`/`stop_bgm` 无调用者；
   新增全量门禁 `restoration-audio-triggers`（`tools/test_restoration_audio_triggers.mjs`），并更新 `e2e_media` 的 BGM 时机断言；
   心形里程碑改为可点击按钮，按 `toggle_heart_tip` 切换显示 SR `Lv.5/15/20 修为+3/+5/+8` 或 SSR
   `Lv.5/15 羁绊天赋、Lv.20 羁绊满`，切页签重置隐藏。
7. ✅ relay 补齐 + manifest 扩展（ADR-0080，后续 ADR-0081/0083 扩至 168 条）：155 张贴图（含 worldcut 3 张、xiu_hud 8 张）与字体
   `pingfang_bold.ttf` 上传到 relay，`resource-manifest.json` 27→**168** 条（1 spine.js + 155 PNG + 1 font + 8 audio + 3 spine）；
   `restore_assets.py` relay 下载路径 URL 编码修复（`健康游戏文案.png`）；`test_resource_guard.py` 加非 ASCII 路径回归、
   `test_m4_ui.py` 校验 155 贴图全在 manifest；外部 relay 恢复校验通过。relay 由项目开发者 d星空之下 长期提供，
   APK 解析路径同步补齐 `extract_font.py` 与字体 `apkSource`，两条路都能恢复完整 160 文件（ADR-0082）。
8. ✅ 字体 + 预置体动画 + 兜底主题（ADR-0081）：`tools/extract_font.py` 提取 `pingfang_bold`（Font 137，10.9MB）并
   经 relay/manifest 恢复，`Isekai PingFang` 仅在贴图+字体探测都通过后启用；`update_milestones` 颜色对齐 + 0.2s 过渡；
   TalentShine 卡片扫光（2.6s/随机相位/22°/alpha .22）；WorldCutTo 世界过渡（hold .12s + 1.0/1.15s，Disk/云层，`?fast=1` 跳过）；
   新增全量门禁 `restoration-worldcut`。
9. ✅ PlayingPage 原版明亮主题修正（ADR-0083）：去掉深色遮罩，`XiuxianBg`/`fantasy_bg` 全屏背景 +
   `titlebg`/`fantBg`/`cloud`；`tools/extract_ui_variants.py` 提取 8 张 150×58 修仙 HUD 同名变体 `xiu_*`；
   羊皮纸 `.log` + `boxbgnobtn`/`boxxiuxian`/`conmitbg` 行卡 + `xiuxian_button`/`click_btn` 选项；
   插件/静音在游玩页移到底部，隐藏 SimpleBar 原生滚动条；原版 APK 无「重开」按钮，原版主题模式隐藏
   `#btn-giveup`（`e2e_run.mjs` 改用 JS 调试点击），映射 155 / manifest 168。

### 验收口径（每项都适用）

- 规则类：有 `REVERSE.md`/`SAVE-FORMAT.md` 证据（方法 VA/字段/伪代码/真机截图任选其一并注明） + 固定种子/边界单测。
- 界面类：APK 资源模式与程序化兜底模式均通过 E2E；竖屏布局/触摸可用；无控制台错误；旧测试不回归。
- 数据类：不改 `source/`、不手改 `web/data/*.js`；改生成逻辑则重跑脚本并保留 `repo_guard` 通过。
- 文档类：更新本矩阵、`TESTING.md`、必要时补 ADR/REVERSE/SAVE-FORMAT。

---

## 6. M1/M2 后重点缺口摘要

M1 已完成（2026-12-15，ADR-0067）：属性分配 20 点/四维/长按/随机；天赋 10 抽/3 选/重抽/全都要/提交；流程改为 世界→天赋→属性→游玩；`enter_life` 初始化；移除一世结束自动发经验雨（原版确认无正常来源）；`simulate.mjs` 不再加天赋属性。

M2 事件引擎部分已完成（2026-12-15，ADR-0068）：门槛默认值与真实高门槛、属性不钳零/负数续玩、`pick_weighted` 边界、`branch_year_ok` 整数 roll、`pick_jump_target` 权重过滤、`choose` 可用性与错误伪事件/`lastYear`、`proceed/enter` jump 失败回退、选项文本 Trim。

M2 元进度/羁绊部分已完成（2026-12-15，ADR-0070）：世界随机按钮；SR/SSR 双页签与锁定；每角色 `gift_number/gift_number_max`（默认 5/10，落库 `bond_roles.gift_number`）；`bonus_today/bonus_text`；`talk_for` 原版签名与富文本；心形里程碑；`refresh_daily_reset` 精确分支（本地时区）；礼包码 `max(0,*)`、`upDateTalentsCount` 映射与成功延时关闭。

仍未完成（后续 M2–M4）：

1. ~~**世界选择缺随机按钮**~~ ✅ 已补（ADR-0070）。
2. **羁绊系统剩余**：✅ 对话 5 秒隐藏、`talk_cycle` 顺序、切角色重置、`GiftDragItem` 等价拖拽、Spine 动画名（ADR-0074）、覆盖层 `gift_panel`（ADR-0075）、ProgressHeart/TalkBtn/GiftBtn/gift_sprite 贴图（ADR-0077）与心形提示文案（ADR-0079）已补；剩余面板背景图、对话面板出现/隐藏动画与 `update_milestones` 过渡动画。
3. **灵魂强化/每日字段剩余**：长按连发、吸收/飞行/浮动、经验雨球曲线与脉动已补（ADR-0073/0076）；`unUsedTime` 已落库，`upDateTime`/`getTalentsCount` 确认原版无读写点不落库；礼包码字段映射和延时关闭已完成；原版纹理（`absorb`/`exp_ball`/`Waward`/`Gaward` 等）已由 ADR-0077 接入、ADR-0080 上传 relay。
4. **游玩界面/表现**：行为与 DOM 结构已补（ADR-0072）；✅ M4 已接入原版 UI 贴图（主菜单/世界/属性/天赋/游玩/结算/强化/羁绊/礼包码；ADR-0077）；✅ 加载/健康/适龄流程（ADR-0078）；✅ 音频触发点对齐 + `picture`/`tag` 审计（ADR-0079）；✅ 屏幕适配（ADR-0084/0085）：电脑桌面端全屏铺满 + 多栏布局（主页左右两栏、世界三列、天赋/属性两列、强化两栏、游玩宽 HUD 8 列 + 880px 卷轴、羁绊左大立绘右信息一屏内、健康游戏忠告/加载页居中）、手机竖屏铺满、异型屏 `env(safe-area-inset-*)` 安全区（含左右非对称），主页三档垂直压缩一屏内，游玩 HUD/卷轴/底部按钮/固定控件/弹层全部叠加安全区；✅ 适龄提示（12+）入口/弹层按用户要求移除（ADR-0085，启动健康游戏忠告保留）；✅ 羁绊 Spine 立绘 2× 超采样 + mipmap、一次性动画播完恢复待机循环（ADR-0085），✅ 世界选择页按原版 `WorldSelectPanel` 复刻（ADR-0086）：`MohuBg` 模糊背景 + `ChoseWorldBg` 居中黑金面板 + 2×2 原版卡片（修仙/魔法/都市敬请期待/随机进入）+ 左上 `ReturnUpBtn`，去掉旧暗色渐变与角标遮罩，全量门禁 `screen-adaptation`（135 项断言）；桌面主页存档工具置于主菜单上方并等宽对齐（ADR-0087），主菜单飘带按原比例铺满右栏与工具/继续按钮齐平、礼包图标 1:1 完整显示（ADR-0089）；天赋选择页标题保持 641:216 等比、底部四按钮统一 Talent_btn 风格与 330:68 比例（返回同风格，刷新天赋四字图标居中，ADR-0088）；Preact 10.29.8 + htm 3.1.1 渐进升级（ADR-0090～0096）：天赋页、属性分配页、灵魂强化页、灵魂羁绊页、游玩页外壳/HUD/底部按钮/结算页与事件行卡/行内选项均已组件化并保留原生回退（PIXI canvas / 经验雨球 / 礼物网格 / SimpleBar 内容层等命令式边界保持非托管，Preact 更新不破坏）；AppShell 静态壳（主页/世界选择/健康提示/加载页/四个弹窗）也已由 `app/ui/app-shell.js` 首次渲染并由外部模块在原节点更新状态（ADR-0097）；Preact 渐进式升级 P0～P5 完成，剩余为已知遗留项。
5. **界面规格**：✅ `docs/UI-SPEC.md` 已提取 level0 全页面规格（ADR-0077；1080×1920、355 节点、105 sprite）；剩余 Unity 预置体级动画曲线、字体资产（pingfang 等）与音频触发时机逐项对齐。
6. **程序化兜底**：保留文字/渐变/SVG 占位且隐藏文字受 `html.ui-art-ready` 控制；还不是“缺资源也完整好看的程序化主题”，需单独做双轨视觉兜底层。
7. **经验雨精修（M3）**：✅ 已替换为非分摊模型（ADR-0073）：`debug_trigger_rain` 生成 20–29 颗、`spawn_award` 逐指令球值公式/抖动/金球计数、`refresh_award` 1–3s 计时、逐颗出现；✅ ADR-0076：经验雨球 1.0s 贝塞尔 + `AwardPulse`，升级吸收 4.0s 三通道 + exp_ball 飞行 1.0s/1.2s，四属性「＋」浮动；保留全收集守恒/重复点击幂等测试。剩余：`award_exp_flow` 分步入账（既有取舍）、原版球体 1s 后销毁/漏点刷球（未复刻）、原版纹理。
8. **数据异常/表现审计**：✅ `picture=1`（修仙 2 条）经 ADR-0079 审计确认原版运行时无 field/消费；仍需核对修仙 101 条孤儿 pid、魔幻 10 条空正文、`type=2` 2 条的运行边界；作者字段已在 ADR-0072 接入；音频触发已在 ADR-0079 对齐；✅ `SafeArea.Update`（0xA8C894）已反汇编确认每帧读取 `Screen.safeArea` 并按变化重锚点，网页以 `viewport-fit=cover` + `env(safe-area-inset-*)` 对应（ADR-0084，真机系统 UI 显隐待验证）；`piecewise` 未内联调用者、1440×2560 设备像素下 `random_curve` 实际范围仍待确认。
