# 交接单（下一会话从这里开始）

> 这份文件是给**新会话**的，不依赖任何聊天记录。
> 新会话的第一句话可以直接说：**「读 `docs/HANDOVER.md`，接着往下做」**。
>
> 项目已经处于**可玩、可测、文档齐**的状态，下面是「现在在哪」和「接下来做什么」。

> **v2 主线说明（2026-12-14）：** 后续开发以 GitHub 仓库当前 `main` 为准；请优先阅读 `docs/HANDOVER-V2.md`。
> 本地完整 APK 研究目录只作为参考，不要从其中复制原始 APK、解包物、素材、存档或生成资源到公开主线。
>
> **2026-12-15 换会话补充：** 本工作区主线 clone 是 `D:\dshWork\isekai-rebirth-simulator-web`（带 `.git`）；另一环境的本地副本 `D:\dshWork\isekai-rebirth-simulator-full-20261214` 在本工作区不存在，不要按该路径找目录。
> GitHub `main` 已推进到 ADR-0076（2026-12-15；含 ADR-0066 存档导入/导出 + 冲突 UI、M1/M2、SimpleBar、ADR-0067～0076）；最新哈希以 `git log -1` 为准。
> 详细状态、验证结果和下一步见 `docs/HANDOVER-V2.md` 顶部「2026-12-15 换会话状态」。
>
> **2026-12-15 玩法侧全面复原专项：** M0 基线与 M1 开局/主链复原已完成，见 `docs/RESTORATION-MATRIX.md`
> 与 `docs/decisions/ADR-0067-gameplay-restoration-m1.md`。M1 已恢复 世界→天赋(10抽/3选/重抽/全都要)→属性(20点/长按/随机)
> →游玩 流程，修正新档四维=0、`enter_life` 重置、移除一世结束自动经验雨（原版无正常来源）。
> M2 事件引擎部分已完成（ADR-0068）：高门槛/不钳零/权重抽取边界/jump 回退/choice 错误伪事件、负数属性续玩。
> 另完成长文本区 SimpleBar 自定义滚动条（ADR-0069，vendor MIT，原生回退）：日志 + 迁移/导入导出/冲突三个预览面板。
> 已完成 M2 元进度/羁绊（ADR-0070）：SR/SSR 双页签与锁定、每角色 `gift_number/gift_number_max`（默认 5/10，落库 v3/v4）、
> `bonus_today/bonus_text`、`talk_for` 富文本、心形里程碑、`refresh_daily_reset` 精确分支、礼包码 `max`/延时关闭、随机世界按钮；fast gate 30 步。
> 另补 `unUsedTime` 落库（ADR-0071，`profile_state.un_used_time`）；`upDateTime`/`getTalentsCount` 经反汇编偏移扫描确认原版无读写点，不落库。
> 下一步：经验雨 M3 精修、界面规格提取与原版资源接入（游玩 UI 已在 ADR-0072 复原）。
>
> **2026-12-15 游玩 UI 复原专项（ADR-0072，已推送）：** `PlayingController` 行卡（年龄/正文/嵌套 delta/
> 作者开关与面板/行内选项/三角指示）、`next_advance_time` 0.4s 闸门、40 行裁剪、`DeathAnimator`
> 纯 CSS 覆盖层（胜 2.8s / 败 4.2s，可跳过）、`end_view` 分享（Web Share/剪贴板降级）与重生；
> 生成器保留 `author`/`like`/`dislike` 并重建 `web/data/*.js`。新增浏览器回归
> `tools/test_restoration_play_ui.mjs`（全量门禁 `check.mjs --all` 的 `restoration-play-ui` 步骤）。
> 本工作区验证：fast gate 30 步 26 pass / 4 skip（ok=true）；`test_restoration_play_ui`、`e2e`、
> `e2e_run`、`e2e_v4`、`e2e_local`、`test_fallback_mode` 均 PASS。浏览器测试通过 `?fast=1`
> 跳过 0.4s 推进闸门（仅测试钩子，默认仍保留原版节奏）。
>
> **2026-12-15 经验雨 / 灵魂强化 M3（ADR-0073，已推送）：** 逐指令核对 `spawn_award`
> 球值公式（白球 `level_exp*117/(level+117)`、金球 `floor(8*level_exp/100)+5*level`、
> 抖动 `w25=max(floor(level_exp/50),1)`、RNG 顺序、`Math.Round` 取偶），新增
> `Meta.debugTriggerRain` 生成 20–29 颗并还原 `refresh_award` 1–3s 计时与逐颗出现；
> 灵魂强化补 ButtonLongPress 600ms+40ms 连发、进度条、`今日重置次数已用完` 1.5s 提示；
> `collectAward` 保持 v2 原子入账（与原版 `award_exp_flow` 1s+5 段入账的取舍见 ADR）。
> 新增 fast 门禁 `restoration-m3` 与浏览器门禁 `restoration-strengthen`；`e2e_award` 改为
> 校验球值总和并带 `?fast=1`。fast gate 现为 **32 步：27 pass / 5 skip**（缺 `source/*.apk`；ADR-0076 新增 `reverse-m3-tools`）。
>
> **2026-12-15 羁绊对话 / 礼物拖拽（ADR-0074，已推送）：** `SoulBondController` 的
> `talk_root` 在 OnEnable/switch_role 隐藏，`refresh` 只预填 `day_offset=0`，点击聊天时
> `refresh_talk` 先取 `talk_cycle` 再 +1、5 秒 realtime 隐藏；`add_gift_cell` 的
> `GiftDragItem` 以 ghost 拖拽，释放点需在屏幕上方 65%（`position.y > Screen.height*0.35`）
> 才调用 `send_gift`，普通 click 仍送一次；Spine 改为 SR `animation_2` / SSR `animation_1`
> 循环待机、聊天一次 `animation_3`、送礼一次 `animation_4`。新增浏览器门禁
> `restoration-bond-ui`（`tools/test_restoration_bond_ui.mjs`）。未做覆盖层 `gift_panel`、
> 礼物图标与美术贴图。
>
> **2026-12-15 羁绊礼物面板覆盖层（ADR-0075，已推送）：** 将礼物网格从主页面移入
> `#bd-gift-panel` 底部面板，默认隐藏，点「赠送礼物」后才重建（对应 `open_gift_panel`）；
> 标题为原版 `选择礼物拖到白洛竹身上`，计数 `礼物次数：n/m`、关闭按钮 `×`，7 列 × 2 行紧凑
> 礼物格（`Name` / `灵元 Price` / `+Exp(+20%)`）。面板 `max-height:35vh` 保证整个面板位于
> 65% drop 线以下；打开滚到角色并锁页面滚动，`×`/背景层/Escape 关闭并恢复滚动和 `back`
> 音效。主状态与面板内状态分离；修复聊天/随机世界按钮 `data-sfx="click"` 无对应 SFX 键的
> 静音问题。`test_restoration_bond_ui.mjs` 追加面板断言，`e2e_meta.mjs` 先开面板再送礼。
> 未做 `gift_sprite` 礼物图标、`GiftBtn`/`TalkBtn` 贴图与面板背景图。
>
> **2026-12-15 晚 M3 吸收/飞行/浮动/经验雨球（ADR-0076，已推送）：** 按 `REVERSE.md §13.1`
> 完成 `play_absorb` / `absorb_anim` / `piecewise` / `play_fly` / `ExperienceBezierObj` /
> `ExpBallTrail` / `start_float` / `float_loop` / `float_step`，并顺带收尾经验雨球
> `AwardExpBezierObj` / `AwardPulse`。新增 `web/app/strengthen-fx.js`：4.0s 三通道吸收、
> exp_ball 1.0s 贝塞尔 + 3 层拖尾（1.2s 销毁）、四属性「＋」浮动、经验雨球 1.0s 贝塞尔 +
> 0.08/0.7s 脉动；`renderAwardRain` 改 keyed diff；`#btn-strengthen` 先切屏再渲染。
> 从研究目录 `level0` 提取了强化页场景坐标/模板/文案（`REVERSE.md §14.5`，供 M4）。
> 原版贴图仍缺（relay 只镜像 27 个既有文件、新增贴图 404），按规则不自动复制，保持
> CSS 兜底与礼物首字徽章。验证：`test_restoration_m3` / `test_restoration_strengthen` /
> `e2e_award`（两后端各 16 项）/ `e2e_meta` 全部 PASS；fast gate 31 步 27 pass / 4 skip。
> 未做：原版纹理接入、M4 整页重构、经验雨「漏点即销毁/持续刷球」复刻（见 ADR-0076）。
> 反汇编取证工具：`tools/il2cpp_slots.py`（槽位/FieldRVA 常量）、`tools/unity_scene.py`
> （场景锚点/模板/文案/贴图）、`tools/rev_m3_evidence.py`（原始证据重放；审计附录归档
> `docs/reverse-evidence/m3-strengthen/`，原始二进制/逆向产物仍不入库）、
> `tools/test_rev_m3_tools.py`（门禁 `reverse-m3-tools`）；见 `docs/PIPELINE.md §4.5`、
> `REVERSE.md §14.9`。
> 本工作区 full gate：`node tools/check.mjs --all --json` **58 步：53 pass / 5 skip**（skip 为缺
> `source/*.apk`），`ok=true`；顺手修了两处既有测试问题（`restoration-play-ui` 的 seed/pagehide
> 竞态、`restoration-bond` 的周三日期 bug，见 `docs/TESTING.md`）。

---

## 最新交接（2026-12-15 玩法侧复原会话结束）

**新会话第一句话：**「读 `docs/HANDOVER.md`、`docs/RESTORATION-MATRIX.md` 和 `docs/HANDOVER-V2.md` 顶部状态，接着做游玩 UI 复原」。

### 当前状态

- 工程目录：`D:\dshWork\isekai-rebirth-simulator-web`（有 `.git`；本轮 ADR-0072 提交并推送后，`main == origin/main` 指向 `f6d5a68`（后随文档提交，最新以 `git log -1` 为准）；上一轮基线为 `812024e`）。
- GitHub `main`：M1/M2、SimpleBar、ADR-0066～0072 已推送；上一轮 CI run `49511878260` 的 fast-gate **success**（full-gate 按该 workflow 条件 skipped）；本轮 push 后以远程 check-runs 为准。
- 本轮新增 ADR：`ADR-0067`（M1 开局/主链）、`ADR-0068`（M2 事件引擎）、`ADR-0069`（SimpleBar 长文本滚动条）、
  `ADR-0070`（SR/SSR 双页签、每角色礼物次数、bonus_text、talk_for、每日重置、随机世界、礼包码）、
  `ADR-0071`（`unUsedTime` 落库；`upDateTime`/`getTalentsCount` 审计为原版无读写点）。
- fast gate（本工作区 2026-12-15 实测）：**31 步，27 pass / 4 skip，ok=true**；4 项 skip 为缺 `source/*.apk` 的 reverse-kit / reverse-evidence / claims / method-evidence（另一环境含 `source/` 时记录为 31/31 PASS）。
- 浏览器 E2E（另一环境记录，本轮未重跑）：`e2e.mjs xiuxian`、`e2e_meta.mjs`、`e2e_gift.mjs`、`e2e_media.mjs`、`e2e_run.mjs`、`e2e_v4.mjs`、`e2e_local.mjs`、
  `test_fallback_mode.mjs`；**本轮（ADR-0072）本工作区实测**通过 `test_restoration_play_ui.mjs`、`e2e.mjs xiuxian`、`e2e_run.mjs`、`e2e_v4.mjs`、`e2e_local.mjs`、`test_fallback_mode.mjs`、`e2e_meta.mjs`、`e2e_gift.mjs`、`e2e_award.mjs`；上一轮另通过了 `test_store_mode / test_v4_entry / test_store_compat / test_store_ports / test_dual_write* / test_migrate_v3_v4.py`。
- 已知环境问题（另一环境记录，本工作区未复现）：`tools/test_local_entry.mjs` 固定使用 8900 端口，当时被 `iNodeImg.exe` 占用导致失败（非代码问题）；已用 8911 端口验证 `tools/serve.py` 的健康检查与同源 v4 RPC 正常。
- 受保护文件未动：`source/`、`saves/isekai.db`、`web/assets/` 未修改；`web/data/*.js` 只由生成器重建（ADR-0072 追加 author/like/dislike），未手改。

### 关键实现点 / 改动清单

1. **M1 / M2 规则**：`web/core/engine/engine-core.js`、`web/core/meta/meta-core.js`、`web/app/play.js`、`web/app/ui.js`、
   `web/app/meta-ui.js`、`tools/simulate.mjs`、`tools/test_restoration_m1.mjs`、`tools/test_restoration_m2.mjs`、`tools/test_restoration_bond.mjs`。
2. **SimpleBar 6.3.3（MIT，本地 vendor）**：`web/vendor/simplebar/`、`web/app/scrollbars.js`、`web/index.html`、`web/style.css`；
   接入 `#log` 与迁移/导入导出/版本冲突三个 `pre` 预览。日志/预览文本必须走 `AppScrollbars.append/clear/setText`，不能直接写 `innerHTML`/`textContent`；vendor 失败自动保留原生滚动。
3. **存档 schema 新列（旧库自动 ALTER，不丢档）**：
   - `bond_roles.gift_number INTEGER NOT NULL DEFAULT 5`（原版 `friendship_role.gift_number`，默认 5；`gift_max=10`）
   - `profile_state.un_used_time TEXT NOT NULL DEFAULT ''`（v3 表名 `player_state`）
   - 全链路已改：`db/schema.sql`、`db/schema-v4.sql`、`web/adapters/store/schema-v4.js`（由 `db/schema-v4.sql` 生成，勿手改）、
     `web/adapters/store/sqlite-core.js`、`web/adapters/store/browser-sqlite-store.js`、`tools/serve.py`、`tools/store_server.py`、
     `server/api_v1.py`、`tools/migrate_v3_v4.py`、`web/store.js`、`web/compat/*`。
4. **礼包码**：`redeemCode()` 写 `max(0, experience)`，`max(0, talents) >= 1` 加到既有 `giftTalents` 列（语义=`upDateTalentsCount`），成功后 2 秒自动返回首页。
5. **羁绊 UI**：`#screen-bond` 现有 SR/SSR 双页签、锁定提示、剩余礼物、5/15/20 心形、`bonus_text`、彩色 `talk_for`、聊天轮换；`giftNumber` 持久化已在默认 `file://` v4 IndexedDB 下验证刷新后保持。
6. **测试基线更新**：`tools/test_core_equivalence.mjs` 最新 meta digest = `b2ff63d9dbbb2a7623f055dda1082184189074ba8ad74e9150d72cb149beb170`；任何有意改 meta 行为需同步更新并写 ADR 说明。

### 下一步（按优先级）

1. **游玩 UI / 表现（M2 剩余）**：✅ 行式日志/作者面板/行内选项/三角指示/滚动裁剪/结束页 `share_button`/`death_animator`/`rebirth` 已完成（ADR-0072）；
   `author`/`like`/`dislike` 已由生成器保留并重建 `web/data/*.js`；`picture`/`tag` 与原版纹理仍待 M4。
2. **M3 经验雨/强化**：✅ `debug_trigger_rain` → 20–29 颗、`spawn_award` 球值公式、1–3s 计时与逐颗出现、LongPress 600ms+40ms 连发、进度条/重置提示已完成（ADR-0073）；剩余原版吸收/飞行曲线与纹理、`award_exp_flow` 分步入账取舍。
3. **羁绊/礼包剩余表现**：✅ 对话 5 秒自动隐藏、`talk_cycle` 顺序、切角色清 cycle、`GiftDragItem` 拖拽、Spine 动画名（ADR-0074）与覆盖层 `gift_panel`（ADR-0075）已补；剩余 `gift_sprite` 礼物图标、`ProgressHeart`/`TalkBtn`/`GiftBtn` 贴图、面板背景图与对话面板动画。
4. **M4 界面规格与原版资源**：拆 Unity 场景/prefab 布局坐标、字体/颜色/动效/音频触发；建立 APK 资源模式与程序化兜底双轨；逐屏美化。
5. 同步 GitHub：在本工作区直接 `git pull --ff-only origin main` / `git push`，推完用 `git ls-remote origin main` 确认；不要覆盖本地研究目录 `isekai-rebirth-simulator`。

---

## 0. 三十秒现状

```powershell
cd D:\dshWork\isekai-rebirth-simulator-web
start web\index.html          # 立刻能玩（file:// 默认 v4 IndexedDB；?store=v1 才走 localStorage）
python tools\serve.py         # 或者这条（http:// 默认 local v4，落 saves\isekai-v4.db）
```

**六套浏览器 E2E + 一套无头模拟，全绿**：
`simulate`（无头）/ `e2e` / `e2e_meta` / `e2e_gift` / `e2e_media` / `e2e_run` / `e2e_award`（后两套是第七、八轮加的）。
最后验证时间：2026-12-13。

**已经做完的不要重做**，下面这些花了很多时间，回头重做纯浪费：

1. **Spine 立绘的加载方式** —— 被 `file://` 逼出来的特殊写法，改回常规 URL 加载会挂。见 `AGENTS.md` 第 6 条。
2. **单货币模型** —— 灵元 ＝ 未使用经验，同一个字段。拆回两个值就是错的。见 `SAVE-FORMAT.md §3`。
3. **双存档后端** —— localStorage 和 SQLite 自动探测，两条路都必须能跑。
4. **「进行中的一世」是第二份独立存档** —— 元进度跨世累积，这一世随生随灭；
   `run_save` 表 / `localStorage['isekai.run.v1']`，别和 `player_state` 混。见 `SAVE-FORMAT.md §5`。
5. **天赋有两套表示** —— `session.talentIds` 是纯 id 集合（等价原版 `PlayerMod.talentId`，`can_use` 判它），
   `session.talents` 只是天赋表里真有记录的那些（显示用）。羁绊解锁的 89–93 只进前者。

---

## 1. 上手要读的四份

按顺序，读完就能干活：

| 顺序 | 文件 | 读它干嘛 |
|---|---|---|
| 1 | `AGENTS.md` | 项目规则 + **8 条禁令**，先看这个避免踩雷 |
| 2 | `docs/INDEX.md` | 文档导航 |
| 3 | `docs/ARCHITECTURE.md` | 网页版每个文件负责什么、加载顺序、想加东西改哪 |
| 4 | `docs/SAVE-FORMAT.md` | 存档格式（原版三文件 + SQLite 表结构 + `/api/run`） |

要改规则/公式时再查 `docs/REVERSE.md`（逐方法反汇编伪代码）。

---

## 2. 环境事实（别猜）

| 项 | 值 |
|---|---|
| Python | **3.8.6**，脚本都做了兼容（`functools.cache` polyfill）；Pillow 太旧，用 `vendor/pylibs` 的 10.4 |
| Node | v24 |
| Chrome | `C:\Program Files\Google\Chrome\Application\chrome.exe` |
| puppeteer-core | `D:\dshWork\_tmp\e2e\node_modules`（**不在项目内**，`_tmp` 清空了要重装，见 `TESTING.md §7`） |
| ffmpeg | **没有**。音频降采样是用 `wave`+`audioop` 自己写的 |
| 模拟器 | 雷电 14 `D:\leidian\LDPlayer14`，**当前未启动**（APK 已装过） |
| 项目体积 | 346 MB（`assets/audio` 30 MB + `web/assets/audio` 16 MB 是两份） |

---

## 3. 接下来做什么

按「性价比」排：

### ① 「经验雨」小游戏（✅ 第八轮完成）

原版在**灵魂强化页**有一阵「奖励球雨」：球从左右两侧飞出、按曲线落到两侧，点中就进灵元池。
网页版已接入 DOM/CSS 经验雨：一世结束把经验拆成 20–29 颗球，进入灵魂强化页后逐颗点击入账。

反汇编已补全，详见 `docs/REVERSE.md §6.1.1`。
反汇编已确认：`award_timer` 在 `refresh_award` 中取 `Random.Range(1,4)` 秒，
`base=max(floor(level_exp/100),1)`，白/金球公式和 `localAwardNumber` 的 20–29 调试注入均已记录。
网页端新增 `tools/e2e_award.mjs`，断言「收集到的 exp 之和 === 灵元增量」及重复点击幂等。

### ② `describe_delta` 的两个字面量（小）

结构已完全还原并实现（`engine.js` 的 `describeDelta`），只有**前缀**和**分隔符**两个字符串拿不到
（IL2CPP 的 metadata usage 槽在 `.bss`、运行时才填，`stringliteral.json` 对不上）。

- 现在网页用 `属性 力量+3，魅力-1`（`DELTA_PREFIX` / `DELTA_SEP` 两个常量，改起来一行）
- 确认办法：模拟器里跑一条会改属性的事件，看日志行 —— **`adb input tap` 在这套 ARM 翻译层下会被丢弃**，
  只能手动点或真机

### ③ 抓一份真实存档做交叉验证（需要启动模拟器）

存档字段是从 `dump.cs` + 反汇编推出来的，**没有拿过真实存档文件**对照：

```powershell
adb shell "run-as com.aogenai.isekaisim cat files/PlayerData.dat"
```

能一次性确认 `SAVE-FORMAT.md §10` 里剩下的悬案（四项基础属性初值、`resetUnmber` 新档是不是 1、
`getTalentsCount` 与 `giftTalents` 的关系）。

> 顺便能验证：原版 `isekai_save.json` 是不是真的不存在（我们扫机器码得出「`save_system.save` 无调用者」，
> 文件层面没验证过）。

### ④ 天赋数值字段消费（✅ 当前二进制已核查）

`PropertyController.enter_life` 会把手动分配的基础属性写入 `PlayerMod`，随后只把
`TalentSelection.chosen` 中的天赋 id 加入 `PlayerMod.talentId`；当前 `TalentController.submit`
和整条开局调用链均未读取 `TalentData` 的八维数值字段。因此网页端已移除「选天赋直接加属性」的自定义增强。
数值字段是否在未覆盖的 UI/运行时路径消费，仍可用真机开局属性或事件门槛交叉验证。

### ⑤ 都市世界（**卡死，别碰**）

原版自己都写着「游玩页面待接入」，`world` 表里有数据但没接。网页版同样禁用。要做只能自己编，不算复刻。

### ⑥ 可选打磨

- `ismain == 2` 的自动连播事件：✅ 已补。`Session.enter` 为每条历史记录保留独立属性变化，
  `app.js` 按本次转场新增的 history 区间逐条渲染，因此自动链中的中间事件和 delta 都会出现在日志。
- 世界选择页/结算页历史 `lives`：✅ SQLite 主菜单已显示最近 10 世，file:// 无流水时隐藏。

---

## 4. 第七轮做了什么（2026-12-13）

> 这一轮把 `docs/REVERSE.md §6` 里三条「还没还原」变成了「已还原」，并修掉两个引擎暗坑。

### 4.1 引擎修正（有反汇编证据，影响所有玩法）

| 问题 | 原因 | 修法 |
|---|---|---|
| `branchyears` 的 `number%` 概率从不生效 | `build_web_data.py` 的 `FIELDS` 里没有 `number`，`F.number` 是 undefined → `branch_year_ok` 恒 false | `FIELDS` 末尾加 `number`，`engine.js` 的 `F` 加 `number: 41`，**重跑了数据生成** |
| 事件发的天赋从未生效 | `applyEvent` 里用了不存在的 `rec.isTalentId`（只有 `talentId` 是前置要求） | 加 `get isTalentId()`，天赋改成 `talentIds` 集合，`canUse`/`applyEvent` 都走它 |

→ `web/data/magic.js` / `xiuxian.js` / `talents.js` 已重新生成（生成物，别手改）。
效果：`simulate` 里修仙世界平均事件 66 → 73、覆盖事件 504 → 575（天赋与分支事件真的开始生效了）。

### 4.2 天赋 89–93 接入（`REVERSE.md §5.3`）

- `friendship_store.apply_talents` 完整读出：SR ≥5/15/20 → 89/90/91；SSR ≥5/15 → 92/93；
  `add_talent` = `Contains` 后再 `Add`
- **它们只是 id，天赋表里没有这几条记录**：数据侧验证修仙世界有 20 条事件要求这几个 id
  （89/90/91 各 9 条，92/93 各 1 条），魔幻世界没有
- 落点：`meta.js` 的 `bondTalents()` / `bondTalentIds()`，`app.js` 开局并入，羁绊页多一行「羁绊天赋」

### 4.3 属性变化文案（`REVERSE.md §2.12`）

`game_session.describe_delta` 逐句还原；`Session.describeDelta()` 实现，日志里单独一行 `.entry.delta`。
只剩前缀/分隔符两个字面量（见 §3 ②）。

### 4.4 中途续玩（`REVERSE.md §2.13`、`SAVE-FORMAT.md §5`）

**重要发现：原版 `save_system.save` 全库没有调用者**，`PlayingController.OnEnable` 也没有「继续」分支 ——
`isekai_save.json` 从来没被写过，是作者写了没接线的死代码。网页版按 `game_session.restore` 的语义接上：

- 每条事件后落一份（`extras` 额外带 world/seed/消耗集合/天赋 id/日志——原版 `restore` 会丢这些）
- 主菜单出现「继续上一世」（`#btn-resume`），点进去回到原事件、原属性、原消耗集合
- 一世结束/主动重开 → 存档作废

### 4.5 测试与文档

- 新增 `tools/e2e_run.mjs`（39 条断言，file:// + SQLite 两种后端，自带 `serve.py:8793`、库在 `_tmp`）
- `tools/e2e_meta.mjs` 加了羁绊天赋阶梯断言
- 更新了 `REVERSE.md`（§2.5b / §2.12 / §2.13 / §5.3 / §6 / §6.1）、`SAVE-FORMAT.md`（§5/§7/§8/§9/§10）、
  `ARCHITECTURE.md`、`TESTING.md`、`AGENTS.md`

---

## 5. 最近踩过的坑（省点时间）

| 现象 | 原因 |
|---|---|
| `pixi.Assets.load('x.json')` 报 `Failed to fetch` | `file://` 下 fetch 被 CORS 拦。**别再改回 URL 加载** |
| Spine 报 `Animation not found: 0` | spine 3.8 的 `skeletonData.animations` 是**数组**，要用 `a.name` |
| 页面 `file://` 下白屏 | 用了 `type="module"` 或没包 IIFE |
| 存档写不进库 | 没跑 `serve.py`，或页面是 `file://` 打开的（看页脚） |
| `no such column: currency` | 旧 v1 库。删掉 `saves\isekai.db` 重建（v2 已取消该列） |
| PowerShell 里 `'Class$$method'` 匹配不到 | **一定要加引号**，`$$` 会被当成 PowerShell 自动变量 |
| 反汇编里字符串常量解析不出来 | metadata usage 槽在 `.bss`，运行时才填；`stringliteral.json` 的地址是**另一张**字面量表，对不上。别在这上面耗超过 20 分钟 |
| 扫调用点只扫 `bl` 会漏 | `b`（尾调用）也要扫；`tools/a64dis.py` 只按方法反汇编，交叉引用得自己扫机器码 |
| `spawn_award` 这类大函数一次反汇编截断 | `a64dis.py` 第 6 个参数是**起始偏移**（十六进制，会加到 VA 上），分段读 |
| e2e 断言「玩 6 步必出现属性变化」会随机挂 | 事件路径取决于种子；要断言就**循环推进直到出现**，别写死步数 |

---

## 6. 改之前先看这几条

1. **加元进度字段要改四处**：`meta.js` 的 `blank()`、`store.js` 的 `STATE_KEYS`、
   `serve.py` 的 `PLAYER_COLS`/`DEFAULTS`、`db/schema.sql`（并升 `schema_version`）
2. **加「进行中的一世」字段要改四处**：`engine.js` 的 `toSaveData`/`restore`、`store.js` 的
   `loadRun`/`saveRun`、`serve.py` 的 `read_run`/`write_run`、`db/schema.sql` 的 `run_save`
3. **`web/data/*.js` 全是生成物**，改脚本重跑，别手改
4. **`source/` 里的 APK 永不修改**
5. 素材版权归原作者（aogenai），**本地研究用，不外发、不提交仓库**
6. `schema_version` 现在是 **3**（v3 只是新增 `run_save` 表，`CREATE TABLE IF NOT EXISTS` 幂等，旧库不用迁移）

---

## 7. 为什么上一轮慢，下一轮怎么快

上一轮 60% 的时间花在「探路」而不是「写码」上：

- Spine 那套加载链路是**读 pixi-spine 压缩源码 + 浏览器里反复试**试出来的（试了 5 种策略）
- 存档格式纠正靠**逐条反汇编 + 交叉验证三个方法**才对上
- 音频降采样是因为发现没有 ffmpeg，临时用标准库造了个替代方案

第七轮的经验：**先扫调用点再读函数**最快。`apply_talents` 本来没人知道在哪调用，
扫一遍 `bl` 就落到 `PlayingController.begin_life`，顺带发现 `PlayerMod.talentId` 是天赋的真容器、
`save_system.save` 一个调用点都没有 —— 三个结论一次拿到。
扫机器码的小脚本思路见 `REVERSE.md §2.13` 的结论（脚本本身是临时件，要的话十几行重写一个）。

这些结论现在都写进文档了，**下一轮直接引用，不要重新推导**。
如果新任务又要探路，建议先估一下「这个不确定性值不值得花时间」，超过 20 分钟没有进展就先记录并换路。
