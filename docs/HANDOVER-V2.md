# v2 架构重构接手单

> 给下一次会话/接手开发者的入口。
>
> 当前项目已经完成 APK 复刻阶段和 v2 架构设计阶段；v2 主体 + P5/P8 收尾 + hosted 持久化加固 + reverse-kit/运维脚本已完成，P11 AI 目前只保留扩展接口（第二部分按用户决定暂缓），见 §0 与文末 §8。
> 当前已记录至 **ADR-0134**（后续决策见 `docs/decisions/`）；主线远端是 GitHub `origin`（https://github.com/dxingkongzhixia/Otherworld-Reincarnation-Simulator-Web），并同步推送 Gitee 镜像 `gitee`（https://gitee.com/marseille1/Otherworld-Reincarnation-Simulator-Web）；工作目录与 CI/依赖口径见 §7 与 §7.1。最新交接状态见 `docs/HANDOVER.md` 顶部。
> **2026-12-18（最新，ADR-0109）：只保留本地一键启动 + 服务器两种模式**：browser/IndexedDB、sql.js、sqlite-core JS、schema 内嵌、FallbackStorePort 与 `?store=browser` 记忆全部删除；本地由 `start-local.bat`/`start-local.sh` 启动 `serve.py`，主机无系统 Python 时自动解压 `vendor/python` 内置 Windows/Linux x64 运行库（含 sqlite3 + argon2-cffi）；服务器模式用 `?store=remote` + `deploy/run-hosted.sh`（同样优先 .venv、否则内置 Linux 运行库），Caddy 根路径跳转 server 模式。详见 `docs/decisions/ADR-0109-two-modes-and-embedded-python.md` 与 `docs/HANDOVER.md` 顶部。
> **2026-12-18（最新，ADR-0108）：Schema v6 上线**：在 v5 文档模型上新增 `event_votes`（每设备/档案每事件一票）与 `event_stats`（跨用户聚合增量），`profile.eventVotes` 从 `Meta.data` / profile JSON 迁出；v5 库自动迁移到 v6，v4 及更早仍拒绝。`browser`/`local` 按 profile 投票，hosted 按 IP 哈希每设备一票并跨账号聚合；hosted 仅对 `--trusted-proxy`（部署模板为本机 Caddy 回环）读取 `X-Forwarded-For`，鉴权/allowlist/限流仍只看 TCP peer。前端投票改走 `web/app/event-votes.js` + `StoreCompat.getEventStats/setEventVote`；备份/恢复/健康巡检/contracts 统一 schema 6。详见 `docs/decisions/ADR-0108-event-votes-relational-and-ip-limit.md` 与 `docs/HANDOVER.md` 顶部。
> **2026-12-18：v1 与 v4 存储全部废弃，v5 文档型 Schema 上线（ADR-0106 / ADR-0107；现由 ADR-0108 扩展到 v6）**：`save_state.data_json` 存四种状态块 JSON，`lives/life_events` 关系表保留；v1 `store.js` / `LegacyStorePort` / `DualWriteStorePort` / `?store=v1` / `?dualwrite=1` / `serve.py` v1 `/api/*` / `db/schema.sql` / `db/schema-v4.sql` 已删除；**v4→v5 自动迁移、旧 v4 SQLite/IndexedDB/导出包也全部丢弃**，浏览器 IndexedDB 改名 `isekai-wasm-v5`，模式名 `v4` 改为 `browser`（`?store=v1` / `?store=v4` / `?dualwrite=1` 均被忽略）；本地默认 `saves/isekai-v5.db`。下文涉及 v1/v4 与旧入口的历史记录仅作沿革，以 ADR-0106/0107/0108 与 `docs/HANDOVER.md` 顶部为准。
> 最新交接状态（2026-12-17，ADR-0093～0103 已提交并推送 GitHub main）见 `docs/HANDOVER.md` 顶部；
> 2026-12-16 ADR-0077～0092 状态见下方「2026-12-16 M4/M5 状态」；更早的 2026-12-15 换会话状态为历史。
> **美术优化交接（2026-12-17）：** 下一棒 GPT 做视觉/美术优化前先读 **`docs/HANDOVER-ART.md`**
> （美术分层、资源工具链、各屏现状与可优化项、红线与门禁）；本轮 AI 超分资源已同步 relay 并扩展
> `resource-manifest.json` 至 202 文件，详见 `docs/decisions/ADR-0103-ai-upscaled-playing-art-and-row-layout.md`。
> **阅读提示**：§4 按时间记录每个阶段，各节末尾的「未做/下一步」是当时状态；以 §0、文末最新章节（本轮 P5 收尾 / P8 插件正式入口 / Hosted 补齐 / P9-P10 补齐）与 §8 为准，历史口径已被后续 ADR 取代处已在行内标注。
>
> **建议新会话第一句话：**
>
> ```text
> 读 isekai-rebirth-simulator-web/docs/HANDOVER-V2.md，先不要改代码：
> 先看 main 最新提交和 CI，再按文档继续；不要覆盖本地研究目录 isekai-rebirth-simulator。
> ```
>
> 想直接指定下一步，就在后面补一句，例如
> 「把 `?store=local` 提为 http 默认」或「做 P11 AI Provider 的第一部分」。

> **2026-12-15 换会话状态（历史，已被下方 2026-12-16 最新状态取代）：**
> - 本工作区主线 clone：`D:\dshWork\isekai-rebirth-simulator-web`（带 `.git`；ADR-0076 提交后 `main == origin/main`，最新哈希以 `git log -1` 为准；ADR-0072 玩法 UI 复原提交为 `f6d5a68`，ADR-0076 动效提交见 `git log`）；`D:\dshWork\isekai-rebirth-simulator` 仅作本地研究参考。另一环境的本地副本 `D:\dshWork\isekai-rebirth-simulator-full-20261214` 在本工作区不存在，不要按该路径找目录。
> - GitHub 远端 `main` 已推进到 ADR-0076（在 ADR-0066～0075 基础上加入 M3 吸收/飞行/浮动/经验雨球原版动效与强化页场景取证）；旧的 `web/engine.js` / `web/meta.js` 已删除。
> - ADR-0066～0076 均已推送；本工作区无未推送改动。
> - 本工作区验证（2026-12-15/16 ADR-0076 轮）：`python tools/repo_guard.py` PASS；`node tools/check.mjs --json` **32 步：27 pass / 5 skip**，`ok=true`；`node tools/check.mjs --all --json` **58 步：53 pass / 5 skip**，`ok=true`（5 项 skip 均为缺 `source/*.apk` 的 reverse-kit / reverse-evidence / claims / method-evidence / reverse-m3-tools）。本轮另跑了 `test_restoration_m3`、`test_restoration_strengthen`、`e2e_award`（两后端各 16 项）、`e2e_meta`，全部 PASS；`test_rev_m3_tools.py --inputs D:\dshWork\isekai-rebirth-simulator` PASS（工具回归，主线无 source 时门禁 SKIP）。full gate 途中顺手修了两处既有测试问题（与 ADR-0076 无关，基线可复现）：`test_restoration_play_ui` 的 `seedRun()` 先 `flushCheckpoint()` 避免 pagehide 覆盖 seed；`test_restoration_bond` 的 `mondayExp` 改用固定时钟星期（旧测试逢周三必红）。详见 `docs/TESTING.md`。
> - **玩法侧复原进展（2026-12-15，已推送）**：M1 开局/主链（ADR-0067）、M2 事件引擎（ADR-0068）、SimpleBar 长文本滚动条（ADR-0069）、SR/SSR 双页签与每角色礼物次数/每日重置/随机世界/礼包码（ADR-0070）、`unUsedTime` 落库（ADR-0071）；fast gate 30 步（本工作区 26 pass / 4 skip），`web/` schema 新增 `bond_roles.gift_number` 与 `profile_state.un_used_time`（旧库自动 ALTER）。详细交接见 `docs/HANDOVER.md` 顶部「最新交接」与 `docs/RESTORATION-MATRIX.md`。
> - **游玩 UI 复原（2026-12-15，ADR-0072，已推送）**：`PlayingController` 行卡（年龄/正文/嵌套 delta/作者开关与面板/行内选项/三角指示）、`next_advance_time` 0.4s、40 行裁剪、`DeathAnimator` 纯 CSS 覆盖层（胜 2.8s / 败 4.2s，可跳过）、`end_view` 分享与重生；`build_web_data.py` 保留 `author`/`like`/`dislike` 并重建 `web/data/*.js`；浏览器测试用 `?fast=1` 验证。新增 `tools/test_restoration_play_ui.mjs`（full-gate 浏览器步骤）。
> - **经验雨 / 灵魂强化 M3（2026-12-15，ADR-0073，已推送）**：修正 `spawn_award` 球值公式（白球 `level_exp*117/(level+117)`、金球 `floor(8*level_exp/100)+5*level`、抖动 `max(floor(level_exp/50),1)`、RNG 顺序与 `Math.Round` 取偶）；`debugTriggerRain` 生成 20–29 颗，`refresh_award` 1–3s 计时与逐颗出现；灵魂强化 600ms+40ms 长按连发、进度条、`今日重置次数已用完` 1.5s 提示。新增 `tools/test_restoration_m3.mjs`（fast）与 `tools/test_restoration_strengthen.mjs`（full-gate 浏览器）；`e2e_award` 改断言球值总和并带 `?fast=1`。
> - **羁绊对话隐藏 / 礼物拖拽 / Spine 动画（2026-12-15，ADR-0074，已推送）**：`OnEnable` 与 `switch_role` 隐藏 `talk_root`、清 `talk_cycle`；`refresh` 预填 `day_offset=0`，`refresh_talk` 先取 cycle 再 +1、显示后 5 秒自动隐藏；`add_gift_cell` 的 `GiftDragItem` 等价拖拽（ghost、0.35 屏高 drop 阈值、拖拽后 click 抑制），点击仍走 `send_gift`；Spine 改为 SR `animation_2`/SSR `animation_1` 循环待机，聊天一次 `animation_3`、送礼一次 `animation_4`。新增 `tools/test_restoration_bond_ui.mjs`（full-gate 浏览器步骤 `restoration-bond-ui`）；未做覆盖层 `gift_panel`、礼物图标、贴图与对话面板动画。
> - **羁绊礼物面板覆盖层（2026-12-15，ADR-0075，已推送）**：把礼物网格从主页面移入底部面板 `#bd-gift-panel`，默认隐藏、点「赠送礼物」后才重建；面板标题为原版 `选择礼物拖到白洛竹身上`，计数为 `礼物次数：n/m`、关闭按钮 `×`，7 列 × 2 行紧凑礼物格。面板 `max-height:35vh` 保证整体在 65% drop 线以下；打开时滚到角色处并锁页面滚动，关闭（`×`/背景层/Escape）恢复。主状态与面板内状态分离；修正 `data-sfx="click"` 无对应 SFX 键导致聊天/随机世界按钮静音的问题。未做 `gift_sprite` 礼物图标、`GiftBtn`/`TalkBtn` 贴图与面板背景。
> - 推送/CI：本轮 ADR-0075 推送后以 `git log -1` / `git ls-remote origin main` 为准；CI 仍为 push 触发 fast-gate（full-gate 按 workflow 条件 skipped）。
> - **本轮 M3 收尾（2026-12-15 晚，ADR-0076，已推送）：** 按 §13.1 完成了
>   `play_absorb` / `play_fly` / `absorb_anim` / `piecewise` / `start_float` / `float_loop` /
>   `float_step`，并顺带收尾经验雨球 `AwardExpBezierObj` / `AwardPulse` / `ExpBallTrail`；
>   新模块 `web/app/strengthen-fx.js` 落地原版吸收（4.0s 三通道）、经验球飞行（1.0s 贝塞尔 +
>   3 层拖尾，1.2s 销毁）、四属性「＋」浮动（2×duration ping-pong）、经验雨球贝塞尔 + 0.08/0.7s
>   脉动；`renderAwardRain` 改 keyed diff，修复每 100ms 整块重建导致动画重置。证据与取舍见
>   `docs/REVERSE.md §14`、`ADR-0076`。从 `level0` 提取了强化页场景坐标/模板/文案（§14.5），
>   供 M4 使用。反汇编取证工具已归档为 `tools/il2cpp_slots.py`（槽位/FieldRVA 常量）、
>   `tools/unity_scene.py`（场景锚点/模板/文案/贴图）、`tools/rev_m3_evidence.py`（一键重放
>   原始证据；审计附录归档 `docs/reverse-evidence/m3-strengthen/`，`source/`/`unpacked/`/`reverse/`
>   等原始逆向产物仍不入库）与 `tools/test_rev_m3_tools.py`
>   （门禁 `reverse-m3-tools`，缺 source 时 skip）；`docs/PIPELINE.md §4.5`、`REVERSE.md §14.9`。
>   原版贴图（gift 图标、absorb、exp_ball 等）仍缺：relay 只镜像 27 个既有文件、
>   新增贴图 404；按规则不自动复制，保持 CSS 兜底与礼物首字徽章。
> - **下一会话建议方向（未开始）：** ① M4 界面与双轨美化：可按 §14.5 的强化页场景规格先做
>   强化页（属性/进度条/按钮/吸收/飞行位置），再推进其余屏幕；② 若要做礼物图标/美术贴图：
>   先由维护者更新 relay/manifest（或提供可复原的 APK 路径），再评估
>   `restore_assets.py --from-apk --apk <APK>`（会重跑生成链并重建 `web/data/*.js`），
>   当前不得把新条目直接加进 `resource-manifest.json`（`--verify`/full-gate 会失败）；
>   ③ 剩余可深挖项：`SafeArea` 运行时高度、`piecewise` 未内联调用者、经验雨「漏点即销毁/持续
>   刷球」是否值得复刻、`AwardExpBezierObj` 在 1440×2560 设备像素下的实际曲线范围。
>   建议新会话第一句：「读 `docs/HANDOVER-V2.md`、`docs/REVERSE.md` §14 和
>   `docs/RESTORATION-MATRIX.md`，接着做 M4 或先核对剩余未闭合项；不要动研究目录。」
> - 资源中转维持直连 `https://relay.strongholdprotocolcsym.top:51695`；GitHub Runner 不访问 relay，不再使用任何隧道。
> - 正式存档 hash 仍为 `0FF548AC75AE52F8946B5ED38AEB6623A3A551838335184D4708944612129D0F`。

> **2026-12-16 M4/M5 最新状态（本工作区 `isekai-rebirth-simulator-full-20261214`，ADR-0077～0092，已提交 GitHub main；基线 `6d1c152`）：**
> - 工作区/仓库：本地完整研究工作区无 `.git`；远端 `dxingkongzhixia/Otherworld-Reincarnation-Simulator-Web`
>   最新提交以 GitHub `main` 为准；本机 `git fetch/push` 到 github.com 不通，使用 `gh api`（已登录
>   `dxingkongzhixia`）或临时 clean clone + 白名单同步；资源（`web/assets`、`web/data/spine.js`、`source`、
>   `assets`、`_scan` 等）不入库。
> - 验证基线：fast gate `node tools/check.mjs --json` **33/33 PASS**；`test_screen_adaptation.mjs`
>   **137/137 PASS**（ADR-0102 起安全区用 CDP 覆盖真实 `env()` 管线）；全量门禁计划 63 步
>   （本机未完整跑 63 步）；`e2e_local`、`e2e_run`、`e2e_media`、
>   `test_fallback_mode`、`test_restoration_intro_ui`、`test_restoration_audio_triggers`、
>   `test_restoration_worldcut`、`test_restoration_play_ui`、`test_restoration_bond_ui`、
>   `test_restoration_strengthen`、`test_plugin_entry`、`test_m4_ui.py`、`test_resource_guard.py` 均 PASS。
> - **后续本地改动（ADR-0093/0094，尚未提交远端）**：Preact Phase P3a/P3b 已完成——
>   `web/app/ui/strengthen-screen.js` 灵魂强化页整屏组件化（长按升级 600ms+40ms；经验雨面板/球容器与
>   `#st-fly-layer` 非托管）；`web/app/ui/bond-screen.js` 灵魂羁绊页整屏组件化（#bd-stage Spine canvas
>   非托管 + bondSpineOn 同步；#bd-gifts 礼物网格命令式重建；心形/对话/礼物面板 hidden 受控）；
>   `meta-ui.js` 保留无 Preact 回退。`test_restoration_strengthen`、`test_restoration_bond_ui`、`e2e_meta`、
>   `e2e_award`、`e2e_media`、`test_screen_adaptation` 均通过。
> - **ADR-0095（本地改动）**：Preact Phase P4a 已完成——`web/app/ui/play-screen.js` 组件化游玩页外壳/
>   年龄条/HUD 8 格/继续重开按钮与结算页（摘要/分享状态/分享与再次转生）；`#log` 为非托管容器（SimpleBar +
>   事件行卡/选项仍由 `play.js` 命令式管理）；相关 `test_restoration_play_ui`、`e2e_run`、`e2e_local`、
>   `e2e_media`、`test_fallback_mode`、`test_screen_adaptation`、`test_restoration_worldcut` 通过。
> - **ADR-0096（本地改动）**：Preact Phase P4b 已完成——`web/app/ui/log-view.js` 事件行卡/作者面板/行内
>   选项组件化，Preact root 挂 SimpleBar `.simplebar-content`；`play.js` 维护 `logRows/logCurrentKey/
>   logChoices` 模型并保留无 Preact 回退；至此 **Phase P0～P4 升级完成**，动态 UI 全部组件化。
> - **ADR-0097（本地改动）**：Preact Phase P5 AppShell 收敛完成——`web/app/ui/app-shell.js` 组件化
>   主页/世界选择/健康游戏忠告/加载页与四个弹窗壳，`app.js` 在 `play.init()` 前 `mountAppShell()`；
>   外部模块继续在原 DOM 节点更新状态（不回写 Preact 重渲染），无 Preact 回退静态标记；相关 E2E 全部通过。
> - **ADR-0098～0102（本地改动，收尾剩余项）**：
>   - **RNG**：引擎改用 Unity Mono `System.Random(seed)` 等价实现（`systemRandom`，32 位回绕/MinValue 特判），
>     `EXPECTED_ENGINE_DIGEST` 更新为 `61a4dd4c…`，与 C# 参考序列逐项一致。
>   - **WorldCutTo**：改为 rAF 逐帧精确复刻（1080×1920 Expand，Disk 1044×1021.5 转 -360°*smooth，
>     云层 5476.5×1920，Left/Right x=-1368-1938s / 1125+2187s，alpha=1-t）；删除 CSS keyframes。
>   - **update_milestones / Text Outline**：反汇编确认原版直接写 Color 无补间（删除 CSS 颜色过渡）；
>     按场景 7 个 Outline 组件为属性可用点/行内选项/结算按钮补四向 text-shadow 描边。
>   - **award_exp_flow**：`collectAward` 入队，`tickAwardFlow` 复刻 wait 1.0s + step×5（0.1s）+ rem + save；
>     `meta-ui` 100ms 计时器（`?fast=1` 压缩），`e2e_award` 等 flow 完成再验账本。
>   - **数据异常 / 安全区**：`load_from_text` 反汇编确认不过滤异常记录，真实数据回归覆盖孤儿 pid/空正文/type=2；
>     `test_screen_adaptation` 用 CDP `Emulation.setSafeAreaInsetsOverride` 验证 `env(safe-area-inset-*)`，现 **137/137 PASS**。
> - 至此 ADR-0090 规划与剩余遗留项全部关闭，仅剩真实 iOS/Android 真机安全区最终烟测（环境相关）；
>   其余已完成项见下方 ADR-0077～0092 摘要与 `docs/HANDOVER.md` 顶部交接。
> - 主菜单/世界/属性/天赋/游玩/结算/强化/羁绊/礼包码已接入原版贴图主题层（`web/style.css` 末尾 M4 层；
>   资源探测 `html.ui-art-ready` 才隐藏文字/图片文字按钮，缺图仍走程序化兜底）；`docs/UI-SPEC.md` 由
>   `tools/ui_spec.py` 从 `level0` 生成；`tools/ui_textures.py` 映射 155 个贴图并已同步到本地 `web/assets/`。
> - 启动流程（`ADR-0078`）：真实浏览器默认 `AdvicePage`（健康游戏文案 3.0s）→ `LoadingPage`（0.4s 等待 +
>   2.0s 进度 + 0.3s 收尾 + `LaadingAuido`）→ `StartPage`；`?intro=0` 跳过、`?intro=1` 强制、webdriver 默认跳过；
>   `AgeTipsPanel`（`#btn-age-tips` 12+ 按钮 + 占位弹层）已接入。
> - 音频触发点对齐（`ADR-0079`）：`AudioManager` 全量 BL 调用点还原（`property_up`/`stop_bgm` 无调用者）；
>   主菜单 6 入口 click、羁绊页 switch/talk/open_gift/send_gift click + close/back + 升级 level_up、
>   Loading `LaadingAuido`、`show_end` back；`bgmFor` 仅 play/death 播世界 BGM（其余主菜单）；网页不再给所有按钮默认播 ui；
>   心形里程碑可点并切换 SR/SSR 提示文案（`toggle_heart_tip`/`update_milestones`），切页签重置隐藏；
>   新增全量门禁 `restoration-audio-triggers`；`picture`/`tag` 审计确认原版运行时丢弃、无需配图 UI。
> - 修复 `tools/restore_assets.py` 的 relay 下载对路径做 URL 百分号编码，兼容 `健康游戏文案.png`；
>   `tools/test_resource_guard.py` 新增非 ASCII 路径回归；`tools/test_m4_ui.py` 校验 155 贴图全部在 manifest；
>   `resource-manifest.json` 现 **168 条**（1 spine.js + 155 PNG + 1 font + 8 audio + 3 spine），relay 已镜像全部文件；
>   `--verify`、`test_resource_guard.py`、`test_m4_ui.py`、外部 relay 160+ 文件恢复校验均 PASS。
> - 原版字体/动画/兜底（`ADR-0081`）：提取 `pingfang_bold.ttf`（10.9MB，Font 137）上传 relay + 接入
>   `@font-face "Isekai PingFang"`（贴图+字体均就绪才 `ui-art-ready`）；`update_milestones` 颜色/过渡对齐；
>   TalentShine 卡片扫光（2.6s/随机相位/22°）；WorldCutTo 世界切换过渡（hold 0.12s + 1.0/1.15s，`?fast=1` 跳过）；
>   完整 `html:not(.ui-art-ready)` 程序化兜底主题（主页 CSS 标题/菜单标签、世界圆徽等）；
>   `ui_textures` **155**、manifest **168**（含字体、3 张 WorldCutTo 贴图与 8 张修仙 HUD `xiu_*` 变体），
>   新增全量门禁 `restoration-worldcut`；游玩页明亮主题已按 `docs/shots` 修正（ADR-0083）。
> - 三档屏幕适配（`ADR-0084`）：`viewport-fit=cover` + `--safe-* = env(safe-area-inset-*)` + `--stage-h` 100vh/100dvh；
>   电脑居中 9:16 舞台（1366×768→432 宽、1920×1080→600 宽）、手机铺满、异型屏全页面/游玩/固定控件/弹层
>   叠加安全区并支持左右非对称安全区；主页按 `max-height: 1200/920/680px` 三档压缩保证一屏内且 `12+`
>   不被遮；游玩页 `min-height/卷轴高度/插件面板` 改用 `var(--stage-h)`；新增全量门禁 `screen-adaptation`
>   （`tools/test_screen_adaptation.mjs`，62 项断言 PASS；已由 ADR-0085 改为桌面全屏多栏 + 114 项断言）。
> - 桌面全屏多栏布局 + 移除适龄提示 + Spine 立绘修复（`ADR-0085`）：
>   - 桌面 `@media (min-width:760px) and (min-height:540px)`：`--stage-w:100vw` 全屏铺满、内容 1120px 居中；
>     主页左右两栏（`.home-layout > .home-hero + .home-side`，手机 `display:contents` 不变）、世界三列、
>     天赋/属性两列、强化两栏、游玩 ≥1040px 单行 8 列 HUD + 880px 卷轴、羁绊面板左大立绘右信息一屏内、
>     健康游戏忠告/加载页居中收窄；844×390 等矮屏继续走居中 9:16 + 侧边安全区；
>   - 删除 12+ 适龄提示按钮与 `#age-tips-panel` / `bindAgeTips`（`index.html`、`ui.js`），相关测试改为断言不存在；
>   - `spine.js`：画布 `min(3,max(2,dpr*1.25))` 超采样 + LINEAR/mipmap；一次性动画（聊天/送礼/换动作）
>     播完经 `state.addListener({complete})` 回到当前角色待机循环（修复卡在最后一帧）；手机立绘舞台
>     `clamp(280px,36vh,340px)`；`file://` 下 WebGL 本地图片纹理跨源限制改为静态头像降级（`status='failed'`）；
>   - `test_screen_adaptation.mjs` 改用临时静态 HTTP 服务（避开 file:// WebGL 限制），断言桌面两栏/
>     两列/8 列 HUD/羁绊一屏内/2× 超采样/待机+聊天 5.33s 后恢复待机+换动作动画帧比对，114/114 PASS；
>     `e2e_media.mjs` 同步 file:// 降级断言；全量门禁仍 63 步，fast 33 步。
> - 世界选择页原版美术复刻（`ADR-0086`）：按 `WorldSelectPanel` 场景改为 `MohuBg` 全屏模糊背景 +
>   `ChoseWorldBg` 居中面板 + 2×2 原版卡片（修仙左上/魔法右上/都市左下/随机右下，卡片贴图自带文字）+
>   面板左上 `ReturnUpBtn`；禁用旧 `::before` 暗色渐变与 `::after` 角标；保留 `#btn-world-random` id 与
>   兜底模式文字卡片；`test_screen_adaptation.mjs` 更新为原版面板断言，现 **129/129 PASS**。
> - 天赋选择页按钮统一与比例修正（`ADR-0088`）：`Talent_title.png` 等比放大（641:216，不再压成小条导致
>   文字发虚）；底部四按钮统一 `Talent_btn.png` 紫金风格与 330:68 比例（桌面 4 列 261×54、手机 2×2
>   170×35），「返回」同风格，「刷新天赋」按原版比例居中显示四个书法图标，「获取所有天赋」保留整图等比。
> - 桌面主页右栏齐平与礼包图标修复（`ADR-0089`）：主菜单飘带按原图比例铺满右栏宽
>   （`aspect-ratio:405/75`、`background-size:100% 100%`），与顶部存档工具/继续上一世左右齐平；
>   礼包图标 1:1 完整显示（去掉负 margin 与按钮盒裁切），手机/短屏同步改 `contain`；测试现 **135/135 PASS**。
> - 引入 Preact 10.29.8 渐进式迁移（`ADR-0090`）：vendor `web/vendor/preact/preact.min.umd.js`（11.3KB）
>   + `hooks.umd.js`（3.7KB）+ LICENSE（MIT），经典 UMD 无构建/无网络，`index.html` 在 app 脚本前同步加载；
>   试点 `renderTalents()` 用 `Preact.h`/`Preact.render` 渲染天赋卡（DOM 契约不变，保留无 Preact 回退）；
>   `test_m4_ui.py` 增加 vendor/加载顺序/接线断言；后续按 ADR 路线逐屏迁移。
> - Preact 升级 P1（`ADR-0091`）：新增 vendor htm 3.1.1（Apache-2.0）与 `web/app/ui/html.js`
>   （`IsekaiUI.html = htm.bind(h)`）+ `web/app/ui/talent-screen.js`（TalentScreen 整屏组件：标题/状态/10 张卡/
>   底部四按钮，保留全部 DOM 契约与 `--shine-offset`）；`play.js` 保留状态逻辑与原生回退，`renderTalents`
>   改为 `talentView.update`；`index.html` 加载顺序 Preact→hooks→htm→app/ui→play；旧 E2E 与适配测试全绿。
> - Preact 升级 P2（`ADR-0092`）：新增 `web/app/ui/attrs-screen.js`（AttrButton/AttrRow/AttrsScreen，
>   useRef/useEffect 复现 600ms 长按 + 70ms 连发），整屏渲染属性分配页；`play.js` 保留 PropertyController
>   逻辑与原生回退，`renderProperty` 改走 `attrsView.update`；加载顺序更新为 talent-screen → attrs-screen → play。
> - 桌面主页存档工具上移对齐（`ADR-0087`）：`.home-side` 中 `.home-tools { order:-1; width:100%; margin:0 0 14px }`
>   把「存档导入 / 导出」「启用 v4 存档」移到主菜单上方，两按钮 `flex:1 1 0` 等宽，与主菜单左右边缘对齐；
>   `.remote-account` 整行居中；手机布局不变。
> - 本地验证：`node tools/check.mjs --json` **33/33 PASS**（fast；`--all` 63 步）；`test_restoration_intro_ui.mjs`、
>   `test_restoration_audio_triggers.mjs`、`test_restoration_worldcut.mjs`、`e2e_media.mjs`、`e2e_meta.mjs`、
>   `test_restoration_bond_ui.mjs`、`test_restoration_play_ui.mjs`、`test_fallback_mode.mjs`、
>   `test_screen_adaptation.mjs`、`test_m4_ui.py`、`test_resource_guard.py`、`extract_font.py --check` 均 PASS。
> - 未做：`AgeTipsPanel` 文案按原版场景占位（其余 `update_milestones`/WorldCutTo/RNG/award_exp_flow/数据异常/
>   字体描边已由 ADR-0098～0102 处理）。
> - 资源恢复双通道（`ADR-0082`）：relay 由项目开发者 d星空之下 长期提供（160 文件）；APK 解析路径已补
>   `extract_font.py` 与字体 `apkSource=assets/fonts/pingfang_bold.ttf`，两条路均可恢复完整 160 文件。
> - 远端 `main` 上一同步基线为 `6d1c152`（ADR-0076）；ADR-0077～0092 提交尚未推送（推送需用 GitHub API/`gh`）。

---

## 0. 当前结论（2026-12-18，ADR-0109 后）

```text
v1：APK 逆向 + 网页复刻                 已完成，可玩
v2：结构化、存储、在线服务、插件、AI 预留   已完成并收敛为「两模式 + v6 单一 Schema」
```

- **现行存储（ADR-0106/0107/0108/0109）**：只保留 **local 一键启动**（`start-local.bat/.sh` → `serve.py` → `LocalSqliteStore`，无系统 Python 时用 `vendor/python/` 内置运行库，落 `saves/isekai-v5.db`，schema v6）与 **remote**（`?store=remote` → `RemoteSqliteStore` → `server/api_v1.py`）。v1/v4 存储、browser/IndexedDB 模式、sql.js、FallbackStorePort、双写观察与模式记忆均已删除。
- **Schema v6**：`save_state.data_json` 存 `{profile, activeRun, awardRain, pluginState}`；`lives`/`life_events`/`save_revisions`/`event_votes`/`event_stats`（hosted 另有认证表）；v5 库首开自动迁移，v4 及更早拒绝。
- **前端/玩法**：Preact 渐进组件化 P0～P5 完成（ADR-0090～0097）；原版 UI 贴图/字体/音频触发/屏幕适配/桌面多栏/世界选择页/天赋页等已对齐（ADR-0077～0105）；RNG 为 Unity Mono `System.Random` 等价实现（ADR-0098）；作者开关/事件赞踩按 APK 修正（ADR-0104/0105）。
- **门禁**：fast 31 步 / full 54 步，2026-12-18 本机实测全绿（见 `docs/TESTING.md`）。远端 `main` 基线 `0527b3d6`（CI success）。
- 下文 §2～§8 中出现的 standalone/browser、`?store=v4`、`?dualwrite=1`、v1→v4 迁移、33/33 等均为历史阶段记录，以顶部最新口径与本段为准。

**项目定位与搁置决定（同人项目）**：已交付范围即主线；以下剩余项**非必要，已搁置**，不再作为主线待办：
P11 AI 后续（路由/真实适配器/审计/UI/成本告警）、多节点分布式限速/锁定、设备指纹/验证码/TLS-HSTS 真实演练、插件签名/来源校验/崩溃隔离/`ui.register` slot/storage 跨刷新持久化、真实 iOS/Android 真机安全区烟测。

---

## 1. 必读文档顺序（2026-12-18）

1. `AGENTS.md` —— 项目规则/红线
2. `docs/HANDOVER.md` 顶部 —— 最新交接
3. `docs/INDEX.md` —— 导航
4. `docs/ARCHITECTURE.md`、`docs/SAVE-FORMAT.md`、`docs/TESTING.md` —— 现行架构/存档/测试（权威活文档）
5. `docs/decisions/` —— ADR-0001 至 ADR-0109（最新 0106～0109 为存储收敛/两模式/内置运行库）
6. `docs/ai/V2-CONTEXT.md` —— AI 工作规则（已对齐当前口径）
7. 历史设计记录（仅供追溯，顶部均有 ADR-0109 历史提示）：`docs/human/V2-*.md`（V2-FINAL-DESIGN-STATUS / V2-DEVELOPMENT / V2-CONTRACTS / V2-SCHEMA-V4 / V2-API-V1 / V2-API-SECURITY-PLUGIN / V2-AI-PROVIDER / V2-SQLITE-WASM-VALIDATION / V2-MIGRATION-V3-V4 / V2-STOREPORT-COMPAT / V2-MIGRATION-OPS-UX / V2-CONTRACT-CHECK / V2-TEST-GATES）

---

## 2. v2 已冻结的关键决定

### 运行模式（已由 ADR-0109 收敛为两模式；以下为历史设计，现行口径见顶部）

```text
（历史）standalone/file:// → SQLite WASM + IndexedDB     ← 已删除
local  → 一键启动 start-local.bat/.sh → tools/serve.py → LocalSqliteStore（同源 RPC）
remote → ?store=remote → RemoteSqliteStore → server/api_v1.py（hosted SQLite）
```

不做桌面客户端，主入口是浏览器。

### 存档（以下为原则；现行实现为 v6 单一 Schema，见 `docs/SAVE-FORMAT.md`）

- SQLite 是主存档格式（v6：`save_state.data_json` + `lives`/`life_events`/`save_revisions`/`event_votes`/`event_stats`）；
- JSON 只用于调试、交换和迁移；
- localStorage 不保存游戏数据/凭证，只允许极小运行缓存与非敏感 UI 提示位；
- 本地和在线存档相互独立；旧 v1/v4 本地库与 browser IndexedDB 存档已按 ADR-0106/0107/0109 放弃，v5 库首开自动迁 v6；
- 跨设备/在线使用导入、导出、覆盖进行人工迁移；
- 在线写入使用 revision 冲突检测，不自动合并；
- 经验雨以 `awardRain` 进入 v6 `save_state.data_json`，逐球入账原子且幂等，local 导出包含投票/奖励状态。

### 身份

- 首次访问生成游客 ID；
- 未绑定游客只保存在本机，不上传服务器；
- 用户填写唯一名字和密码后绑定；
- 绑定后支持名字+密码或游客 ID+密码登录；
- 密码只存 Argon2id 哈希；
- 导出文件不包含密码、Token、AI Key 或服务器内部 ID。

### 在线服务

浏览器负责：

```text
事件推进
Session
属性变化
经验雨
普通插件
UI
```

服务器负责：

```text
账号绑定
名字唯一性
存档保存
revision
礼包码
导入导出
插件状态
```

在线部署：

```text
Linux
Caddy
systemd
单实例 SQLite WAL
定时备份和恢复检查
```

### 插件

- 第一版允许玩家导入本地插件；
- 插件运行在 sandbox iframe；
- 插件可以联网，但必须声明 network 权限和 HTTPS 域名；
- 插件不能直接访问宿主 DOM、Cookie、Token、SQLite 或密码；
- 插件状态按 pluginId 隔离；
- 插件通过 postMessage 和 capability API 通信。

### AI

- 当前不实现玩家 AI；
- 预留 AiProvider / AiService；
- 未来由服务端统一持有 Key；
- 后续可接 OpenAI 兼容接口、OpenCode 等 Provider；
- AI 对话暂不进入游戏存档。

---

## 3. v2 设计完成状态

已完成设计：

```text
总体架构
Runtime / StorePort
SQLite schema v4
SQLite WASM + IndexedDB 验证矩阵
v3 → v4 迁移
StorePort 兼容层
JSON Schema 契约
API v1
游客/密码/Session 安全
插件沙箱和 postMessage
导入导出 UX
代码渐进迁移
reverse-kit
Linux/Caddy/systemd 运维
contract-check
总测试门禁
ADR 决策记录
```

契约目录：

```text
contracts/
├─ common.schema.json
├─ runtime-context.schema.json
├─ save-snapshot.schema.json
├─ save-bundle.schema.json
├─ store-error.schema.json
├─ plugin-manifest.schema.json
├─ api-v1.schema.json
├─ api-life-complete.schema.json
└─ examples/
```

ADR 当前连续编号：

```text
ADR-0001 ～ ADR-0076
```

---

## 4. 下一步：P0 实现顺序

不要直接修改 `app.js` 或 `store.js`。按以下顺序：

### P0-0：契约定版（已完成）

2026-12-14 已完成一轮只改 `docs/` 和 `contracts/` 的契约冻结，详见 `docs/decisions/ADR-0021-v2-contract-freeze-p0.md`。关键结果：

- `SaveSnapshot` 增加 `awardRain`；StorePort 增加 `collectAwardBall`；API 增加 `/awards/collect`；Bundle sections 增加 award 表；
- `save-snapshot.valid.json` 的 `consumed` 改为字符串 ID 数组，`rootId` 统一字符串；
- 新增 `contracts/api-life-complete.schema.json`，给 `/lives/complete` 样例一个明确 schema；
- API envelope 统一允许顶层 `requestId` / `meta`，补全 auth/plugin 错误码；
- 插件 manifest：移除未定义的 `write:commands`，增加 `network.methods`，收紧 `entry` 和 domains，权限与对象双向约束；
- v4 schema：`life_events` 增加 `profile_id`；移除重复的 `reset_date`；明确 `guest_id` 确定性生成、`life_events.profile_id` 一致性、空 world 处理和 auth 表落点；
- 未知字段统一拒绝。
- 未修改游戏代码、`db/schema.sql`、生成数据或正式存档。

### P0-1：实现 contract-check（已完成）

2026-12-14 已实现 `tools/contract-check.mjs`，`node tools/contract-check.mjs --all` 通过：8 个 schema、10 个样例、28 处 `$ref`。依赖 `ajv@8.20.0` + `ajv-formats@3.0.1` 放 `_tmp/contract-check`；安装方式见 `docs/TESTING.md §9`。

目标：

```text
node tools/contract-check.mjs --all
```

需要：

- 解析所有 schema；
- 解析跨文件 `$ref`；
- 验证 valid/invalid 样例；
- 检查敏感字段；
- 检查插件 network 权限；
- 输出人类报告和 JSON 报告；
- 返回统一退出码。

### P0-2：SQLite WASM 技术验证（已完成）

2026-12-14 完成 spike 验证，产物在 `D:\dshWork\_tmp\sqlite-wasm-validation\`，结论见 `docs/decisions/ADR-0022-sqlite-wasm-validation-result.md`。

结果：W1–W8 全部 PASS。

- W1：普通 `file://` 下相对 `fetch` WASM 被 CORS 拒绝；内嵌 base64 + `wasmBinary` 成功。**正式实现必须内嵌 WASM。**
- W2：IndexedDB 保存 0 / 1 / 1,048,699 字节，刷新后 hash 与长度一致。
- W3：v4 validation fixture 14 张表，`integrity_check=ok`、`foreign_key_check` 为空。
- W4：`BEGIN IMMEDIATE` 中抛错回滚后，lives/active_run/un_experience 保持旧值。
- W5：`pagehide` + 500ms IDB 窗口恢复 revision 5；这是 spike，关键操作仍需 `await commitCheckpoint`。
- W6：IndexedDB 单写者锁得到 1 个 writer + 1 个可观察冲突；未验证真实双标签 SQLite 竞争。
- W7：注入 `QuotaExceededError` 保留旧 blob；截断 64 字节库映射为 `CORRUPT_DATABASE`。
- W8：WASM 导出的 147,456 字节库由 Python 原生 `sqlite3` 打开，30 项断言通过。

未验证：真实浏览器关闭、真实 quota 耗尽、真实多标签竞争、低端设备冷启动性能；这些留给 P4 生产实现验收。

### P0-3：v3 → v4 migration（已完成）

2026-12-14 完成迁移原型，产物在 `D:\dshWork\_tmp\migration-v3-v4\`，结论见 `docs/decisions/ADR-0023-v3-v4-migration-result.md`。

实现：

- `db/schema-v4.sql`：v4 DDL；
- `tools/migrate_v3_v4.py`：默认 dry-run，`--apply` 才备份并原子替换；
- `tools/test_migrate_v3_v4.py`：35 项 PASS。

验证：

- `saves/isekai.db` 副本：1 slot / 1 life / 2 events / 灵元 100；dry-run 后源主库 hash 不变；
- pending `integrity_check=ok`、FK 为空；
- 合成双 slot：非法名称 fallback、缺失 player_state 默认 8/0/8/4、valid active run 保留、empty-world active run 跳过；
- apply：backup 创建、源库替换为 v4、`schema_version=4`；
- 失败：life_events seq `[0,2]` 返回 `EVENT_SEQ`，pending 删除、源库不变；
- 幂等：已是 v4 时 `alreadyMigrated:true`、exit 0、文件不变。

未做：接入 `serve.py`/`BrowserSqliteStore`、旧 localStorage importer、在线导入、正式存档替换。

### P0-4：StorePort compat facade（已完成）

2026-12-14 完成兼容层原型，结论见 `docs/decisions/ADR-0024-storeport-compat-result.md`。

实现：

- `web/compat/store-compat.js`：`window.StoreCompat.create()` + `installLegacy()`；
- `tools/test_store_compat.mjs`：10 项 PASS；
- **尚未被 `web/index.html` 加载**，当前不改变 v1 行为。

已覆盖：

- open/load/hydrate；
- 普通 save/saveRun 合并为一个 checkpoint；
- recordLife 先 flush profile 再 critical recordLife；
- 重复 clearRun；
- REVISION_CONFLICT 停队列并可 reset；
- open 失败向 load 传播；
- plugin state / award collection critical 顺序；
- 可重试错误保留 dirty；
- installLegacy 的 v1 Store 形状；
- close flush。

迁移顺序仍为：

```text
桥接期
→ 双写观察期
→ StorePort 主路径
→ 删除旧写路径
```

不得长期双写两套数据库。下一步 P4：把 compat 指向真实 `BrowserSqliteStore` / `LocalSqliteStore`。

### P4：BrowserSqliteStore / LocalSqliteStore（已完成）

2026-12-14 完成 StorePort 适配器原型，结论见 `docs/decisions/ADR-0025-store-adapters-p4.md`。

实现：

- `web/adapters/store/sqlite-core.js`：共享 SQLite StorePort 核心；
- `web/adapters/store/browser-sqlite-store.js`：sql.js + 内嵌 WASM + IndexedDB，pending-key 持久化；
- `web/adapters/store/local-sqlite-store.js`：`tools/store_server.py` 的 HTTP StorePort 客户端；
- `tools/store_server.py`：v4 本地 JSON-RPC 服务；
- `web/vendor/sql.js/`：sql-wasm + base64 + LICENSE；
- `tools/test_store_ports.mjs`：Browser/Local 双适配器测试。

验证：

```text
PASS BrowserSqliteStore (sql.js + fake IndexedDB)
PASS LocalSqliteStore (tools/store_server.py)
STORE PORT TEST PASS
```

覆盖 profile/activeRun/plugin checkpoint、recordLife、award collect 幂等、lives、导出、Browser store close/open 后 revision/灵元/collectedExp 恢复。另有真实 `file://` 浏览器验证：写入后刷新恢复 revision 1 / level 5 / 灵元 77，未使用 `--allow-file-access-from-files`（`_tmp/storeport-p4/run-browser.mjs`）。

P4 当时未做：加载进 `index.html`、Runtime 集成、checkpoint 防抖、正式 E2E。P5 已完成 Runtime、engine/meta 入口切换；`app.js` 拆分仍待做。

### P5：Runtime / Checkpoint 接入原型（第一部分完成）

2026-12-14 完成 Runtime/Coordinator 接入原型，结论见 `docs/decisions/ADR-0026-runtime-checkpoint-p5.md`。

实现：

- `web/runtime/runtime-context.js`：`IsekaiRuntime`、mode、capabilities、identity、`boot()`、`selectStore()`；
- `web/app/checkpoint-coordinator.js`：app 级 debounce、pagehide/visibilitychange flush、critical；
- `tools/test_runtime.mjs`：真实 magic 数据 + engine.js + meta.js + BrowserStore + StoreCompat + Runtime/Coordinator 集成测试。

验证：

```text
PASS RuntimeContext + CheckpointCoordinator + v1 engine/meta/Store bridge
```

覆盖 RuntimeContext、`window.Store` 兼容替换、Meta.load/hydrate、真实 Session 开局、saveRun/loadRun、recordLife/lives、Coordinator checkpoint。

P5 第一部分当时未做文件拆分；P5 第二部分已把 engine/meta 拆到 `web/core/` 并切换 `web/index.html`。剩余：`app.js` 应用流程拆分。

### P5 第二部分：engine/meta core 拆分 + 入口切换（已完成）

2026-12-14 完成，结论见 `docs/decisions/ADR-0027-core-split-entry-p5.md`。

- `web/core/engine/engine-core.js`：engine 等价实现，暴露 `window.IsekaiCore`；
- `web/core/engine/engine-entry.js`：映射回 `window.Isekai`；
- `web/core/meta/meta-core.js`：meta 等价实现，暴露 `window.MetaCore`；
- `web/core/meta/meta-entry.js`：映射回 `window.Meta`；
- `web/index.html` 已切到 core + entry；
- 旧 `web/engine.js` / `web/meta.js` 保留给 `simulate` / 旧脚本，暂不删除。

等价性：

```text
node tools/test_core_equivalence.mjs
PASS engine-core equivalence (40 seeds)
PASS meta-core equivalence (upgrade/add/reset/bond/code/award/gift)
```

浏览器 E2E：

```text
e2e.mjs xiuxian      PASS
e2e_meta.mjs         PASS
e2e_gift.mjs         PASS
e2e_media.mjs        PASS
e2e_run.mjs          PASS（delta 断言偶发，已提高推进上限）
e2e_award.mjs        PASS
```

剩余：`app.js` 的应用流程/checkpoint orchestration 仍未拆到 `web/app/`；旧 engine/meta 兼容副本仍与 core 重复。（已由 ADR-0062 完成）

### P5 第三部分：app run-state 抽取（已完成）

2026-12-14 完成，结论见 `docs/decisions/ADR-0028-app-run-state-p5.md`。

- `web/app/run-state.js`：`buildRun` / `restoreSession` / `lifeRecord`；
- `app.js` 的 `persistRun` / `resumeRun` / `endLife` 改调纯函数；
- `lifeRecord.events` 同时输出 `id` 和 `eventId`，兼容 v1 serve.py 与 v2 StorePort；
- `web/index.html` 增加 `app/run-state.js`。

验证：

```text
node tools/test_app_flow.mjs   APP FLOW TEST PASS
e2e.mjs / e2e_meta / e2e_gift / e2e_media / e2e_run / e2e_award 全部 PASS
```

剩余：`app.js` 的屏幕切换/渲染/boot/checkpoint 仍在内；`checkpoint-coordinator.js` 尚未接入入口。下一步可继续拆 boot/checkpoint，或转 P6 API v1。（已由 ADR-0062 完成）

### P5 第四部分：app boot 抽取（已完成）

2026-12-14 完成，结论见 `docs/decisions/ADR-0029-app-boot-p5.md`。

- `web/app/boot.js`：`bootPersistence({store, meta})`，返回 backend/adopted/livesPlayed/run；
- `app.js` 的 `boot()` 只负责 badge、`paintResume`、`renderLifeHistory` 和全局状态；
- `web/index.html` 增加 `app/boot.js`。

验证：

```text
node tools/test_app_boot.mjs   APP BOOT TEST PASS
e2e.mjs / e2e_media.mjs / e2e_run.mjs  PASS
```

剩余：屏幕切换/渲染/事件绑定仍在 `app.js`；`checkpoint-coordinator.js` 未接入；旧 engine/meta 副本仍未删除。

### P6：API v1 + 游客绑定（第一部分完成）

2026-12-14 完成 hosted API v1 原型，结论见 `docs/decisions/ADR-0030-api-v1-p6.md`。

实现：

- `server/api_v1.py`：单实例 SQLite v4 + `auth_sessions` + `request_replays`；
- Argon2id 密码、Bearer access token 15 分钟、refresh 30 天旋转；
- 游客 bind / login / refresh / logout / session；
- profile / run / lives / award / reward / plugin state；
- `expectedRevision` 冲突、`requestId` 幂等；
- `server/requirements.txt`、`server/README.md`。

验证：

```text
node tools/test_api_v1.mjs   API V1 TEST PASS
```

覆盖 bind/login/refresh/logout、profile/run、recordLife、award、reward、lives、plugin、revision 冲突、未认证、错误密码。

未做：`/save/export|import`、Cookie/CSRF、限速/审计/清理、多实例、前端 RemoteSqliteStore。下一步可做 RemoteSqliteStore + hosted E2E，或先补按用户隔离导出。

### P7：RemoteSqliteStore 客户端（已完成原型）

2026-12-14 完成，结论见 `docs/decisions/ADR-0031-remote-store-p7.md`。

- `web/adapters/store/remote-sqlite-store.js`：StorePort → hosted API v1；
- `PUT /api/v1/checkpoint`：profile + activeRun + pluginState 单事务；
- `RuntimeContext.selectStore('hosted')` 已支持选择 Remote；
- `tools/test_remote_store.mjs`：REMOTE STORE TEST PASS。

验证：bind/open、composite checkpoint、recordLife、award collect、lives、plugin、revision conflict、login/refresh/logout、未认证。

未做：hosted 浏览器 E2E、Cookie/CSRF、export/import、限速/审计、多实例。下一步：hosted E2E 或按用户隔离 export/import。

### P7 第二部分：hosted 浏览器 E2E（已完成）

2026-12-14 完成，结论见 `docs/decisions/ADR-0032-hosted-browser-e2e-p7.md`。

```text
node tools/test_hosted_browser.mjs
HOSTED BROWSER E2E PASS
```

真实 `file://` 页面 + `RemoteSqliteStore` + `server/api_v1.py`：

- bind → 初始 snapshot → composite checkpoint → reload；
- login → snapshot 恢复（revision 1 / level 3 / 灵元 77 / activeRun / plugin state）；
- recordLife → award collect → lives/loadLife；
- 未使用 `--allow-file-access-from-files`；无页面 JS 错误；正式存档不变。

未做：接入 v1 `index.html`、hosted export/import、Cookie/CSRF、限速/审计、多实例。

### P7 第三部分：按用户 export/import（已完成）

2026-12-14 完成，结论见 `docs/decisions/ADR-0033-hosted-export-import.md`。

- `GET /api/v1/save/export`：只导出当前 profile 的 v4 SQLite bundle；
- `POST /api/v1/save/import/preview`：integrity/schema/密码字段检查，返回 importToken、counts；
- `POST /api/v1/save/import/commit`：按 expectedRevision 事务替换当前 profile；
- lives/award rain ID 重映射，支持第二个账号导入同一 bundle；
- RemoteSqliteStore 增加 exportBundle/previewImport/commitImport/importBundle。

验证：

```text
node tools/test_export_import.mjs   EXPORT IMPORT TEST PASS
```

未做：接入 v1 `index.html`、Cookie/CSRF、限速/审计、多实例。下一步：P8 插件沙箱或 app UI 入口切换。

### P8：插件沙箱与 postMessage 宿主（第一部分完成）

2026-12-14 完成，结论见 `docs/decisions/ADR-0034-plugin-sandbox-p8.md`。

- `web/plugins/plugin-host.js`：manifest 校验、sandbox iframe、nonce 握手；
- capability：runtime/session/history/ui/storage/net；
- 网络宿主代理、HTTPS origin/method 白名单、request/response 限额；
- storage quota、unknown method/permission/network 错误码；
- 未加载进 `index.html`。

验证：

```text
node tools/test_plugin_manifest.mjs   PLUGIN MANIFEST TEST PASS
node tools/test_plugin_host.mjs       PLUGIN HOST TEST PASS
```

未做：插件安装/启用 UI、plugin_state 持久化接入、真实网络端点、崩溃隔离、正式入口。下一步：插件安装/启用 UI 或 app UI 入口切换。

### P8 第二部分：插件管理器/安装 UI（已完成）

2026-12-14 完成，结论见 `docs/decisions/ADR-0035-plugin-manager-p8.md`。

- `web/plugins/plugin-manager.js`：install/enable/disable/uninstall/restore/mount；
- 安装前 manifest 校验 + 权限确认；
- 索引/manifest/code/enabled 保存到 `plugin_state` 的 `isekai.plugin-manager`；
- 最小卡片 UI（启用/禁用/卸载）。

验证：

```text
node tools/test_plugin_manager.mjs      PLUGIN MANAGER TEST PASS
node tools/test_plugin_manager_ui.mjs   PLUGIN MANAGER UI TEST PASS
```

未做：插件文件选择/导入、独立 source 存储、真实网络、崩溃隔离、正式入口。下一步：插件文件导入 UI + 独立 source 存储，或 app UI/Runtime 入口切换。

### P8 第三部分：插件 source 存储/文件导入（已完成）

2026-12-14 完成，结论见 `docs/decisions/ADR-0036-plugin-source-p8.md`。

- `web/plugins/plugin-source-store.js`：IndexedDB 独立 source store；
- `PluginManager` 接入 sourceStore，plugin_state 只存 manifest/enabled；
- `installFromFiles([manifest.json, plugin.js])` + UI 文件选择/导入按钮；
- uninstall 同时删除 source。

验证：

```text
node tools/test_plugin_source.mjs   PLUGIN SOURCE STORE TEST PASS
node tools/test_plugin_manager.mjs  PLUGIN MANAGER TEST PASS
```

未做：真实网络、崩溃隔离、签名/来源校验、正式入口。下一步：P9 reverse-kit 或正式入口集成。

### P5 入口桥接：Runtime + LegacyStorePort（已完成）

2026-12-14 完成，结论见 `docs/decisions/ADR-0037-runtime-entry-bridge.md`。

- `web/compat/legacy-store-port.js`：把 v1 `window.Store` 包装成 StorePort；
- `web/runtime/runtime-boot.js`：创建 RuntimeContext，安装 StoreCompat facade；
- `web/index.html` 已切到 `store.js → compat → runtime-boot → app.js`；
- 底层仍是 localStorage / `tools/serve.py`，这是桥接期，不是最终 v2 存储。

验证：全部六套浏览器 E2E 通过。

下一步：双写观察 → Browser/Local StorePort 切换，或继续 app UI/checkpoint 拆分。

### P5 双写观察期：DualWriteStorePort（已完成）

2026-12-14 完成，结论见 `docs/decisions/ADR-0038-dual-write-p5.md`。

- `web/compat/dual-write-store-port.js`：primary=LegacyStorePort，secondary=BrowserSqliteStore；
- `?dualwrite=1` 显式开启；当时默认路径不加载 sql.js/WASM（ADR-0057 起改为「`?store=v1` 与 http 默认不加载」）；
- 快照比较区分 `valueDiffs` 与 `coercion`（rootId/eventId number→TEXT）；
- 观察数据在 `window.__dualWriteObservations`；
- secondary 失败不阻断 primary 写入。

验证：

```text
node tools/test_dual_write.mjs          PASS
node tools/test_dual_write_browser.mjs  PASS
node tools/test_dual_write_entry.mjs    PASS + DEFAULT ENTRY PASS
```

已发现：v1 `rootId` / `save.eventId` 为 number，v4 schema 为 TEXT；正式切换前需统一或迁移归一化。

下一步：修正快照差异，把 primary 切到 Browser/Local StorePort；或继续 app UI/checkpoint 拆分。

### P5 v4 主存储入口：?store=v4（已完成原型）

2026-12-14 完成，结论见 `docs/decisions/ADR-0039-v4-primary-entry.md`。

- `?store=v4`：`BrowserSqliteStore` 成为 primary，legacy 作为兼容镜像；
- 首次打开自动把 localStorage 的 profile + active run 导入 v4；
- v4 写入成功后镜像回 legacy，保留 v1 回退和 Meta 扩展字段；
- 当时默认路径不变，仍不加载 sql.js/WASM（ADR-0057 起 `file://` 无参数即本模式）；
- `sqlite-core.recordLife` 同时接受 `{life, events}` 与 v1 扁平形状。

验证：

```text
node tools/test_v4_entry.mjs  PASS
node tools/e2e_v4.mjs         PASS（真实 Chrome 走完一生，生命流水进 v4）
```

未做：award rain/Meta 扩展字段的 v4 持久化、http/hosted 入口、正式默认切换。

下一步：补 award/plugin/Meta 扩展字段的 v4 持久化，再做 Local/Remote primary 入口。

### P5 经验雨持久化（已完成）

2026-12-14 完成，结论见 `docs/decisions/ADR-0040-award-rain-persistence.md`。

- `Meta.save()` 现在同时提交 profile 与 `awardRain`；
- `StoreCompat` 把两者合并进同一个 checkpoint；
- `sqlite-core`、`tools/store_server.py`、`server/api_v1.py` 的 checkpoint 都接受 `awardRain`；
- 启动时 `AppBoot` 返回 awardRain，`Meta.adoptAwardRain` 恢复 active/collected/balls；
- `?store=v4` 下经验雨可跨刷新继续收集；默认 v1 路径保持旧行为。

验证：

```text
node tools/test_v4_entry.mjs     PASS
node tools/e2e_v4.mjs            PASS
node tools/test_store_compat.mjs PASS
node tools/test_store_ports.mjs  PASS
node tools/test_remote_store.mjs PASS
```

下一步：LocalSqliteStore / RemoteSqliteStore 作为 primary 的入口，或正式默认切换。

### P5 Local 主存储入口：?store=local（已完成原型）

2026-12-14 完成，结论见 `docs/decisions/ADR-0041-local-primary-entry.md`。

- `?store=local`：`LocalSqliteStore` 作为 primary，连接 `tools/store_server.py`；
- 首次打开从 v1 localStorage 导入 profile + active run；
- profile、active run、lives、经验雨都写入 local v4；
- server 不可达时自动 fallback 到 v1，页面不白屏；
- 仅该模式加载 `local-sqlite-store.js`，默认和 `?store=v4` 不加载。

验证：

```text
node tools/test_local_entry.mjs  PASS
node tools/e2e_local.mjs         PASS
```

顺带修复：`StoreCompat` checkpoint 先 `await ready()`，避免 boot 前保存写脏空档；
`store_server.recordLife` 同时接受 `{life, events}` 与 v1 扁平 payload。

下一步：Hosted/Remote primary 入口（已完成，见 ADR-0042）。

### P5 默认入口：v4 首次迁移确认（已完成第一步）

2026-12-14 完成，结论见 `docs/decisions/ADR-0052-default-store-migration.md`。

- 当时默认仍是 v1，不静默迁移（`file://` 的默认已由 ADR-0057 改为 v4，见下一节）；
- 主页按钮：`启用 v4 存档` / `回到 v1 存档`；
- 预览阶段显示 v1 摘要并可下载 `isekai-v1-backup-*.json`，同时写 `isekai.store.backup.v1`；
- 确认后写 `isekai.store.mode=v4`，首次导入 profile/run，之后无参数打开也走 v4；
- 迁移完成显示 v4 revision / 导入结果 / 人生流水 / 经验雨报告，可下载报告并写 `isekai.store.migration.report.v1`；
- 回滚写 `v1`，继续使用 localStorage 镜像；
- v4 打开失败自动回退 v1，显示失败报告。

验证：

```text
node tools/test_store_mode.mjs  PASS
```

未做：全局强制默认、local/remote 一键默认。

### P5 默认入口切换：`file://` 默认 v4（已完成）

2026-12-14 完成，结论见 `docs/decisions/ADR-0057-default-v4-entry.md`（取代 ADR-0052 §1/§9、ADR-0039 §5）。

- 新增 `web/runtime/store-default.js`：模式判定的唯一实现，`index.html` 与 `runtime-boot.js` 共用；
- 优先级 `显式 ?store= > ?dualwrite=1 > 记忆 > 协议默认`；
- **默认按协议区分，不是一刀切全局 v4**：`file://` → v4；`http(s)` → 仍 v1（`serve.py` 原生 SQLite）。（**已被 ADR-0061 取代**：`http(s)` 默认改为 local v4，`serve.py` 同源 RPC，不可达回退 v1；此条为 ADR-0057 当时记录）
  若把 http 默认也改成 `BrowserSqliteStore`，存档会写进 IndexedDB、`saves/isekai.db` 静默不再更新，
  直接推翻 README / AGENTS.md 对 `serve.py` 的承诺；http 侧的 v4 晋升是 `?store=local` 的独立决定；
- 存量 v1 存档自动导入：备份在 `store-mode.js` 脚本头部**同步**捕获（异步回调里取会被 v4→legacy 镜像覆盖），
  落 `isekai.store.backup.v1` + `isekai.store.migration.report.v1`，`isekai.store.autoimport.v1` 保证只提示一次；
- 走默认时不写 `isekai.store.mode`：「没做过选择」必须能与「选择了 v4」区分开，否则以后调整默认会把用户永久钉死；
- 回滚完整保留：`?store=v1` 在任何协议下强制旧路径且完全不下载 sql.js/WASM；
- **切换前核查**：ADR-0038 留的两项 id 类型前置条件经代码核实已消除（事件 id 走 `String()` 归一、
  ball id 三处一致 `toInt()`），详见 ADR-0057「前置核查」；
- M6 未做：旧写路径与 localStorage 镜像保留，v1 仍可读写，属观察期。

测试口径变化（重要）：六套 v1 E2E 的导航 URL 已显式钉 `?store=v1`，否则默认切换会让它们悄悄改测 v4；
`test_dual_write_entry` 拆成 `?store=v1` 零下载 + 无参数即 v4 两段；`test_store_mode` 按新语义重写；
新增 `test_store_default.mjs` 进 fast gate 锁住解析器优先级。

验证：

```text
node tools/test_store_default.mjs      STORE DEFAULT TEST PASS
node tools/test_store_mode.mjs         STORE MODE TEST PASS
node tools/test_dual_write_entry.mjs   DUAL WRITE + V1 PINNED + DEFAULT ENTRY V4 PASS
node tools/check.mjs --all --json      ok=true（42 步，5 步因无 source APK skip）
```

未做：`local` / `remote` 默认晋升、M6 删除旧写路径、Cookie/CSRF。
下一步：Cookie/CSRF，或把 `?store=local` 提为 http 默认。

### 统一 check.mjs 总门禁（已完成）

2026-12-14 完成，结论见 `docs/decisions/ADR-0053-check-gate.md`。

- `tools/check.mjs`：默认 20 步 fast gate，`--all` 含浏览器/hosted；
- 分类：contract/logic/storage/api/plugin/reverse/ops/browser；
- `--dry-run`、`--json`、`--only`、`--fail-fast`、`--strict`；
- 报告写 `_tmp/check/<run-id>/report.json`，记录每步状态/耗时/stdout tail；
- 运行前后校验 source APK 与正式 `saves/isekai.db` hash。

验证：

```text
node tools/test_check.mjs  PASS
node tools/check.mjs --json  PASS（21/21）
```

下一步：接 CI、全局默认切换或 Cookie/CSRF。

### CI fast gate（已完成第一阶段）

2026-12-14 完成，结论见 `docs/decisions/ADR-0054-ci-fast-gate.md`。

- `.github/workflows/ci.yml`：ubuntu + Node 24 + Python 3.12；
- 安装 sql.js/fake-indexeddb 到 `_ci_deps`；
- 运行 `node tools/check.mjs --json`；
- 上传 `check-summary.json` 和 `_tmp/check/**`；
- `check.mjs` 支持 `ISEKAI_DEPS_ROOT`、`CHROME_PATH` 和 `requiresSource`；
- 无 `source/` 时 reverse 步骤自动 skip，不会拖垮 fast gate。

验证：

```text
node tools/test_check.mjs  PASS
node tools/check.mjs --json  PASS（21/21）
```

限制：云端 Actions 尚未实际运行；浏览器/hosted 仍本地 `--all`。下一步：参数化浏览器依赖/Windows full job。

### 浏览器依赖参数化 + full browser CI（已完成）

2026-12-14 完成，结论见 `docs/decisions/ADR-0055-browser-ci-paths.md`。

- `tools/paths.mjs`：统一 ROOT/TMP/E2E/SQL/API_LIBS/CHROME；
- 23 个 E2E/测试脚本移除硬编码 Windows 路径；
- 临时 DB 使用 `TMP_ROOT`；
- `check.mjs` 支持 `E2E_DEPS` / `STORE_DEPS` / `API_LIBS`；
- 手动 `full-gate`：安装 puppeteer/sql.js/argon2，跑 `--all`，上传 report + 截图。

验证：

```text
node tools/check.mjs --json  PASS（21/21）
全部入口/E2E/API/plugin 测试 PASS
```

限制：GitHub Actions 云端未实际运行；full gate 手动触发。下一步：跑一次云端 full gate。

### 开源仓库资源守卫（已完成）

2026-12-14 完成，结论见 `docs/decisions/ADR-0056-open-source-assets.md`。

- `.gitignore` 排除 APK/逆向/原始数据/生成资源/存档/截图；
- `tools/repo_guard.py`：CI tracked / pre-commit staged 检查；
- `.githooks/pre-commit`；
- `tools/untrack_resources.py`：只从 git index 移除，不删本地文件；
- `resource-manifest.json`：27 个运行时文件的 path/hash/source；
- `tools/restore_assets.py`：APK 重建或 relay 镜像下载，支持 verify；
- CI 配置 `ISEKAI_ASSET_RELAY` 后自动恢复资源。

验证：

```text
python tools/test_resource_guard.py  PASS
python tools/restore_assets.py --verify  PASS（27 files）
node tools/check.mjs --json  PASS（21/21）
```

下一步：在真实 GitHub 仓库执行 untrack、配置 relay secret、跑 CI。

### P5 Hosted/Remote 主存储入口：?store=remote（已完成原型）

2026-12-14 完成，结论见 `docs/decisions/ADR-0042-remote-primary-entry.md`。

- `?store=remote`：`RemoteSqliteStore` 作为 primary，连接 `server/api_v1.py`；
- 无 token 时先以 v1 启动，并显示登录/绑定浮层；
- 登录或绑定成功后保存 session 到 localStorage 并 reload；
- 首次 remote 打开从 v1 导入 profile + active run；
- profile、active run、lives、经验雨写云端；
- token 无效/网络失败自动回退 v1，浮层允许重新登录。

验证：

```text
node tools/test_remote_entry.mjs  PASS
```

覆盖绑定、登录、导入、写入、经验雨、刷新恢复和无 JS 错误。

安全限制：token 在 localStorage、CORS `*`、无 CSRF/限速/审计，不能直接公网暴露。

下一步：Cookie/CSRF/refresh、正式默认切换与运维加固。

### P6/P7 Hosted API 安全加固（已完成原型）

2026-12-14 完成，结论见 `docs/decisions/ADR-0043-hosted-security-hardening.md`。

- `--allow-origin` CORS 白名单 + `Vary: Origin`；
- auth 20 次/分、写 240 次/分的内存限速；
- `auth_audit` 表记录 bind/login/refresh/logout/auth_failed/rate_limit；
- RemoteSqliteStore 自动 refresh + `onSession` 回写 token；（ADR-0058 起续期走 HttpOnly cookie，`onSession` 不再携带凭证）
- 测试覆盖 CORS、429、审计事件和自动续期。

未做：~~HttpOnly Cookie + CSRF~~（已由 ADR-0058 完成，见下一节）、~~登录锁定~~（已由 ADR-0059 完成，
单实例内存态）、分布式限速/审计、TLS/反向代理、正式默认切换。CORS 默认仍是 `*`，部署必须显式白名单。（限速/锁定持久化与清理、刷新 CSRF 两档已由 ADR-0064 补齐；多节点分布式限速/锁定仍未做）

下一步：Cookie/CSRF 或 P9 reverse-kit / P10 运维。

### P6 Hosted 会话 Cookie 化与 CSRF（已完成）

2026-12-14 完成，结论见 `docs/decisions/ADR-0058-cookie-csrf-session.md`。

- 会话凭证改为服务端下发的两个 `HttpOnly` cookie：`isekai_at`（`Path=/api/v1`，15 分钟）、
  `isekai_rt`（`Path=/api/v1/auth/refresh`，30 天，旋转）；cookie 模式下响应体**不再出现**
  access/refresh token；
- CSRF 用服务端会话绑定的 token（`auth_sessions.csrf_token`，随 refresh 旋转，页面在所有非 GET 上带
  `X-CSRF-Token`），不是双提交 cookie——`file://` 页面读不到 API 域的 cookie，双提交在默认入口上不成立；
- `Secure` / `SameSite` 按请求上下文推导（`--cookie-secure` / `--cookie-samesite`，默认 auto）：
  `X-Forwarded-Proto=https` 或 loopback Host → `Secure; SameSite=None`，否则 `Lax` 不带 Secure。
  这是对冻结设计「SameSite=Lax」的**有意偏离**，依据是真实 Chrome 实测：`file://` → `http://127.0.0.1`
  属于跨站，Lax 的 cookie 根本不会被发送，hosted 在双击入口上会直接失效；
- 三道闸按固定顺序：Origin/Referer 允许集（`ORIGIN_DENIED`）→ 凭证有效性（`AUTH_REQUIRED`/`AUTH_EXPIRED`）
  → CSRF（`CSRF_FAILED`）；写请求还要求 `Content-Type: application/json`（`CONTENT_TYPE_DENIED`），
  一条就挡掉跨站表单提交；
- 一个请求只能有一个身份：Bearer 与 cookie 并存时，不同会话、或其中一个查无此值，都判 `AUTH_CONFLICT`
  （第一版曾静默放过「假 Bearer + 真 cookie」，已修）；
- `--allow-origin '*'` 保留给本机开发，但 `*` 下只对 `file://` / loopback / API 自身 host 回显
  credentialed CORS；启动 JSON 输出解析后的 cookie 策略与 `warnings`；
- 客户端：`RemoteSqliteStore` 默认 cookie 模式、对象上不持有任何 token；`runtime-boot.js` 开机
  **删除** `localStorage['isekai.remote.session.v1']`（升级前它可能是活凭证），非敏感状态改存
  `isekai.remote.ui.v1`；remote 入口用 `ui.sessionId` 这个非敏感提示位决定是否把 hosted 提为
  primary——没有提示位就完全不碰 API（实测干净首屏 `boot401=0`，零 console 错误），
  有提示位才探测、失败照旧回退；新增 `window.__remoteAuth.logout()` 与 `#remote-logout` 按钮；
- 附带闭合一处既有缺口：请求 body 顶层出现 `userId/accountId/profileId/...` 现在直接
  `400 VALIDATION_FAILED`（ADR-0019 §5 早要求，此前只是被忽略；`refreshToken` 例外，嵌套不扫）；
- 新增 `tools/lib/fetch-cookie.mjs`：Node 的 fetch 没有 cookie store，`test_api_v1` /
  `test_remote_store` / `test_export_import` 靠它跑 cookie 流程，且**每个账号一份 jar**。

验证：

```text
node tools/test_api_v1.mjs        API V1 TEST PASS（含 CSRF/Origin/bearer 冲突矩阵）
node tools/test_remote_store.mjs  REMOTE STORE TEST PASS
node tools/test_export_import.mjs EXPORT IMPORT TEST PASS
node tools/test_remote_entry.mjs / node tools/test_hosted_browser.mjs
                                  真实 Chrome：断言 localStorage 与 document.cookie 里都没有凭证
```

未做：分布式限速、TLS/反向代理（部署层负责）、多实例。登录失败锁定已由 ADR-0059 补上。
**本项完成不等于 hosted 可以公网暴露**——仍缺 TLS/HSTS 与运维演练；ADR-0059 之前，默认 `*` 配置下
任何在本机打开的 HTML 都能以 `file://` 身份读到 `/auth/session`，现在该回显只在 `Host` 是回环地址时成立。

下一步：`?store=local` 提为 http 默认，或 P11 AI Provider。

### Hosted 可带凭证面收紧（已完成）

2026-12-14 完成，结论见 `docs/decisions/ADR-0059-credentialed-surface-hardening.md`。这一轮只修
ADR-0058 之后**已经变成事实**的三处缺口，不加新架构：

- `file://` / `null` Origin 的 credentialed 回显改为**只在 `Host` 为回环地址时**成立：公网实例忘配
  `--allow-origin` 时得到 403，而不是账号身份 + CSRF token；
- 顺带修 `is_loopback()` 的真 bug：原来 `host.startswith('127.')` 会把 `127.example.com`、
  `127.0.0.1.evil.com` 当回环，现在要求点分四段 IPv4 或 `localhost` / `::1`；
- 登录失败按 `(账号, IP)` 指数退避锁定（`--login-lock-threshold` 默认 5 / `--login-lock-base` 30 秒 /
  `--login-lock-max` 3600 秒）：锁检查在 Argon2 之前，锁定期响应与「密码错」同形（不给用户枚举信号），
  未知/停用账号同样计数，成功后清零，**窗口过期后计数回到阈值而不是 0**（否则可按窗口节奏稳定试探）；
  哈希损坏一类的服务端异常返回 503 且不吃计数；
- 主页新增常驻云端状态条 `#remote-account`（`云端 · 名字 · 退出云端`）：ADR-0058 让会话跨 reload 存活后，
  登出入口却只在登录浮层里，浮层一确认会话就把自己藏起来，等于**登录之后无法登出**；
- 同一处时序缺陷：浮层轮询原本 10 秒就放弃观察，慢网络下会话最终 open 却再也点不亮状态条，现在 10 秒
  只是提示时限、观察拉到 60 秒；名字取不到也要显示控件（退回「已登录」），因为它的作用是「能登出」。

验证：

```text
python tools/test_hosted_policy.py   PASS（新增，纯逻辑；已进 fast gate，1.4s）
node tools/test_api_v1.mjs           PASS（含 --login-lock-threshold 3 的锁定序列 + login_locked 审计）
node tools/test_remote_entry.mjs     PASS（状态条可见→点击登出→ cookie 清除→那次启动 401 增量为 0）
node tools/test_remote_store.mjs / test_export_import.mjs / test_hosted_browser.mjs   PASS
node tools/check.mjs --all           ok=true（45 步：40 pass / 5 skip，skip 全是缺 APK 的 reverse 步骤）
```

仍未闭合：限速与锁定都是单实例内存态（重启即清）；`/auth/refresh` 仍不吃 CSRF（否则 access 过期后无法自举），（**已被 ADR-0064 更新**：限速/锁定已落 SQLite、refresh 改为带 CSRF 完整旋转/无 token 自举只换 access；此段为 ADR-0059 当时记录）
靠 Origin 闸 + cookie Path 收窄 + auth 限速兜底；IP 白名单、验证码、TLS/HSTS、多实例共享状态仍欠。

### P10 运维模板与备份恢复（已完成）

2026-12-14 完成，结论见 `docs/decisions/ADR-0044-p10-ops-backup.md`。

- `deploy/`：Caddy、systemd API、每日备份 timer、env 模板、部署/恢复手册；
- `tools/backup_hosted.py`：SQLite backup API + integrity/foreign key/schema 校验 + SHA-256 + 轮换；
- `tools/restore_hosted.py`：校验 sidecar、安全副本、原子替换、清理旧 WAL；
- 同源部署时 `?store=remote` 自动使用 `location.origin + '/api/v1'`。

验证：

```text
python tools/test_backup_restore.py  PASS
```

未做：真实 Linux/Caddy 演练、监控告警自动化、Cookie/CSRF、正式默认切换。

下一步：Cookie/CSRF 或 P9 reverse-kit。

### P9 reverse-kit 复现门禁（已完成第一阶段）

2026-12-14 完成，结论见 `docs/decisions/ADR-0045-p9-reverse-kit.md`。

- `reverse-kit/`：manifest/evidence schema、hash 工具、reproduce/verify 命令；
- 在 `_tmp/reverse-kit/<run-id>/` 重跑 `build_web_data/meta/spine`；
- 与已提交 `web/data/*.js`、Spine 贴图逐字节比较；
- 记录 source/input/output hash、命令、Python/平台版本、evidence；
- `tools/test_reverse_kit.py` 连续两次复现，输出 hash 稳定，source 与正式存档 hash 不变。

验证：

```text
python tools/test_reverse_kit.py  PASS
```

范围：网页生成数据复现；APK 解包/IL2CPP/反汇编命令仍待迁入。下一步：Cookie/CSRF 或 P11 AI。

### P9 APK 流水线预检（已完成第二阶段）

2026-12-14 完成，结论见 `docs/decisions/ADR-0046-p9-apk-pipeline.md`。

- `reverse-kit/pipelines/apk-to-web.json`：10 个阶段声明；
- `unpack-apk.py --info`：只读 APK hash/条目/必需文件；
- `unpack-apk.py --out`：安全解包，拒绝写 source/，非空需 --force；
- `plan.py`：检查输入/输出/工具，标记 done/ready/blocked，不执行重命令；
- `tools/test_reverse_kit.py` 增加 APK info + pipeline 预检。

验证：

```text
python tools/test_reverse_kit.py  PASS
```

APK：182 entries / 165 Data files / 33,972,697 bytes / sha256 3b81fcc6e956f0c09250fb519a880eee4d505798fe409f2bf86f8566367a160d。当前 pipeline 10/10 done。

### P9 stage executor（已完成第三阶段）

2026-12-14 完成，结论见 `docs/decisions/ADR-0047-p9-stage-executor.md`。

- `reverse-kit/commands/run-pipeline.py`：默认 dry-run，`--execute` 才运行；
- 支持 stage/from/to、跳过 done、`--rerun-done`、destructive guard；
- 每阶段校验 source/save hash、inputs tree hash，记录 command/stdout/stderr/evidence；
- `unity-export` 拆成 texture/audio/text 三段；
- 报告写 `_tmp/reverse-kit/reports/pipeline-<run>.json`。

验证：

```text
python tools/test_pipeline_executor.py  PASS
python reverse-kit/commands/run-pipeline.py --json  dry-run 12 stages
```

下一步：逆向结论级 evidence，或 Cookie/CSRF。

### P9 evidence 生成（已完成第四阶段）

2026-12-14 完成，结论见 `docs/decisions/ADR-0048-p9-evidence.md`。

- `reverse-kit/commands/evidence.py`：默认基础证据 + `--grep` 行扫描；
- 记录 APK hash/entries、dump.cs 行数、script.json 方法数、API-MAP/生成物/contract gate；
- `--grep` 输出 file/line/text，无匹配标记 `unresolved`；
- JSON + Markdown 报告写 `_tmp/reverse-kit/reports/`；
- `tools/test_reverse_evidence.py` 覆盖基础证据与 greps。

验证：

```text
python tools/test_reverse_evidence.py  PASS
dumpLines 246173 / scriptMethods 55832
```

下一步：claim registry，或 Cookie/CSRF。

### P9 claim registry（已完成第五阶段）

2026-12-14 完成，结论见 `docs/decisions/ADR-0049-p9-claims.md`。

- `reverse-kit/claims/core.json`：8 条 claim（文件/查询/结果策略）；
- `reverse-kit/commands/claims.py`：评估 expectedFiles + grep，输出 JSON/Markdown；
- 结果策略 `pass / file / hypothesis / unresolved`，缺文件一律 unresolved；
- 首批结果：pass 7 / hypothesis 1 / unresolved 0；
- `tools/test_claims.py` 覆盖 summary、关键 claim 和匹配行。

验证：

```text
python reverse-kit/commands/claims.py --json
python tools/test_claims.py  PASS
```

下一步：方法地址/偏移级 evidence，或 Cookie/CSRF。

### P9 method evidence（已完成第六阶段）

2026-12-14 完成，结论见 `docs/decisions/ADR-0050-p9-method-evidence.md`。

- `reverse-kit/commands/method-evidence.py`：script.json + ELF PT_LOAD → VA/offset/signature/bytes；
- 纯标准库解析 ELF64，不依赖 pyelftools；
- `--disassemble` 可选，capstone/pyelftools 缺失时标记 unresolved；
- 输出 JSON + Markdown；
- `tools/test_method_evidence.py` 覆盖真实方法、offset/bytes 和未知方法。

验证：

```text
pick_father_event: VA 0xa7847c, offset 0xa7447c, 32 bytes
python tools/test_method_evidence.py  PASS
```

下一步：把 method evidence 挂到 claim registry，或 Cookie/CSRF。

### P9 claim × method evidence（已完成第七阶段）

2026-12-14 完成，结论见 `docs/decisions/ADR-0051-p9-method-claims.md`。

- claim schema 增加 `method` / `methodRequired`；
- `lib/methods.py` 提供 script.json + ELF VA→offset + byte slice；
- `claims.py` 对 method claim 自动生成 method evidence；
- 10 条 claim：pass 9 / hypothesis 1 / unresolved 0；
- method claim：PlayerSaveData.ctor / game_session.proceed / save_system.load / event_database.get_life_root。

验证：

```text
python reverse-kit/commands/claims.py --json
python tools/test_claims.py  PASS
```

下一步：安装 capstone 增加 instruction window，或 Cookie/CSRF。

### P11：AI Provider 第一部分（已完成）

2026-12-14 完成，结论见 `docs/decisions/ADR-0060-ai-provider-contract.md`，边界说明见
`docs/human/V2-AI-PROVIDER.md`。**只冻结边界与预留接口：不实现玩家 AI、不发网络请求、不接路由。**

- 三份契约：`contracts/ai-capability.schema.json`（能力描述：provider/task/styleTag/限额，不含 Key）、
  `contracts/ai-request.schema.json`（有界文本请求，无 system prompt/存档/revision/凭据字段）、
  `contracts/ai-response.schema.json`（outputs/usage/cached）；
- 7 个 AI 错误码进 `contracts/store-error.schema.json`（`AI_DISABLED` / `AI_PROVIDER_DENIED` /
  `AI_INPUT_DENIED` / `AI_QUOTA_EXCEEDED` / `AI_TIMEOUT` / `AI_PROVIDER_ERROR` / `AI_OUTPUT_DENIED`）；
- `tools/contract-check.mjs`：凭据字段名扩充（apiKey/api_key/clientSecret…），`schema-meta` 新增结构性守卫
  （AI 契约不得声明凭据字段；save-snapshot/save-bundle 不得出现 AI 词名字段或 AI section），
  业务规则新增 AI 校验（provider/task/style 一致性、裸 HTTPS origin、控制字符、stop+truncated 矛盾、凭据形状输出）；
- `server/ai_service.py`：预留服务端（纯标准库、Python 3.8+、无网络/数据库）——`AiService`、`clean_provider`、
  `build_capability`、`validate_shape`、`pick_provider`、`Quota`（单实例内存态）、`ReplayCache`（requestId 600s）、
  `plan_request`/`public_plan`、`redact`/`find_secret_material`；Key 只从 `ISEKAI_AI_KEY_<ID>` 读；
  默认关闭（`ISEKAI_AI_ENABLED`）；`startup_report()` 输出 `routed:false`；
- `web/ai/ai-service.js`：预留客户端门面（经典脚本 IIFE，`window.IsekaiAiService`），**未**被 `web/index.html` 加载；
  请求里带凭据/身份/存档字段在 fetch 之前拒绝；cookie + `X-CSRF-Token` 走 ADR-0058 会话规则；
- 两个 fast-gate 测试：`python tools/test_ai_policy.py`、`node tools/test_ai_service.mjs`；
- **未改** `web/index.html`、`server/api_v1.py`、`web/runtime/*` 与存档 schema；API v1 仍不路由 `/api/*`，
  「API v1 暂不提供 AI 接口」成立；无迁移需求。

验证：

```text
node tools/contract-check.mjs --all     CONTRACT CHECK PASS（31 文件 / 20 样例）
python tools/test_ai_policy.py          AI POLICY TEST PASS
node tools/test_ai_service.mjs          AI SERVICE TEST PASS
node tools/check.mjs --json             ok=true（25 步：20 pass / 5 skip，skip 全是缺 APK 的 reverse）
node tools/check.mjs --all              ok=true（含浏览器/hosted）
```

未做（P11 后续）：路由挂载、真实 openai-compatible/opencode 适配器与超时重试、AI 审计落库、
配额/replay 持久化与多实例、提示词版本管理、输出过滤、UI 入口、插件可达性、成本告警。

**状态决定（2026-12-14，用户确认）**：P11 第二部分**暂缓**——目前只保留上面这套扩展接口
（三份契约 + `server/ai_service.py` + `web/ai/ai-service.js` + 两个 fast-gate 门禁），
不接路由、不上玩家 UI、不发网络请求；AI 后续需要时再启动第二部分。后续主线回到
「把 `?store=local` 提为 http 默认」或其他任务。

### P5 收尾：http 默认 local + M6 + app 拆分（ADR-0061 / ADR-0062，已完成）

- `web/runtime/store-default.js`：协议默认改为 `file:// → v4`、`http(s) → local`；优先级仍
  `显式 ?store= > ?dualwrite=1 > 记忆 > 协议默认`；`?store=v1` 仍强制旧路且不下载 sql.js/WASM；
  local store 不可达时自动回退 v1。
- `tools/serve.py` 同源挂载 `POST /api/v1/store/rpc`（复用 `store_server.Store/dispatch`），新增
  `--v4-db`（默认 `saves/isekai-v4.db`；与 `--db` 同路径启动即报错；惰性建库）；`file://` 的
  `?store=local` 仍连 `tools/store_server.py`（或 `?localBase=`）；同源 RPC 不加 CORS `*`。
- M6 收窄：v4/local/remote 主入口 `mirror:false`，一次性导入后断开 legacy 镜像，不再长期双写；
  `?dualwrite=1` 观察模式仍需镜像（`DualWriteStorePort` 默认 `mirror:true`）；`回到 v1 存档`
  只看到迁移前冻结副本/空档，v4 数据保留、可再启用（ADR-0061）。旧写路径对本轮指 v4 主路径
  镜像 legacy，`?store=v1` 与 fallback 路径保留；彻底删镜像代码/观察模式未做。
- app 拆分：`web/app.js` 616 → 125 行，屏幕/渲染/事件拆到 `web/app/{ui,play,meta-ui}.js`（经典脚本 IIFE，
  行为等价）；`web/app/checkpoint-coordinator.js` 接入入口成为 run checkpoint 唯一调度者：run 全后端
  eager（0ms；实测 commit 2–4ms，400ms 防抖会让事件后 80/150/300ms 刷新回退到上一条事件，证据写入
  ADR-0062）；profile/plugin 按后端 0/400ms debounce；pagehide/visibilitychange 兜底；
  `endLife` 用 critical 先 flush 再 clearRun/recordLife；`e2e_run` 追加同 tick 重开断言。
- 删除 `web/engine.js` / `web/meta.js` 旧副本；`tools/simulate.mjs`、`test_runtime.mjs` 切
  `web/core/...`；`test_core_equivalence.mjs` 改为 core 行为摘要自检（固定时钟 + SHA-256 摘要）。

验证：

```text
node tools/test_store_default.mjs / test_store_mode / test_v4_entry / test_local_entry   PASS
node tools/e2e_v4.mjs / e2e_local.mjs / test_dual_write_entry.mjs / test_fallback_mode.mjs PASS
node tools/simulate.mjs 60 / test_core_equivalence.mjs / test_app_boot.mjs / test_app_flow.mjs / test_runtime.mjs PASS
六套 v1 E2E（?store=v1）PASS
```

### P8 插件正式入口（ADR-0063，已完成）

- 新增 `web/plugins/plugin-entry.js`：自挂载右上角插件面板（`#isekai-plugin-toggle/panel/confirm`，无
  index.html 预置标记），串起 `PluginSourceStore` + `PluginManager` + `PluginHost`：文件导入
  manifest+js、安装前权限确认、启用/禁用/卸载、刷新自动恢复、真实 StorePort/session/history/fetch 接线。
- `web/index.html` 末尾按 `plugin-source-store.js → plugin-host.js → plugin-manager.js → plugin-entry.js`
  加载（在 runtime-boot / app.js 之后）。
- `plugin-host.js` manifest 校验对齐 `contracts/plugin-manifest.schema.json`、`srcdoc` 转义 `</script`、
  `ui.notify` 每插件独立节点；`restore()` 自动恢复已启用插件；`?store=v1` 下 plugin_state 不落盘会提示。
- 测试：`node tools/test_plugin_entry.mjs`（harness + 真实 index.html，
  `PLUGIN_ENTRY_REQUIRE_INDEX=1` 严格模式）；现有插件测试全 PASS。

未做（ADR-0063 已列）：签名/来源校验、崩溃检测与自动重启、消息/请求全量限流与上限、`ui.register` slot
渲染、插件 storage 跨刷新持久化、真实外部网络端点冒烟、`?store=v1`/`?dualwrite=1`/local 回退 v1 下
plugin_state 不落盘（已提示）。

### Hosted 安全加固补齐（ADR-0064，已完成）

- 限速与登录失败锁定改为 SQLite 持久化（`auth_rate` / `auth_login_fails`），跨重启/同库多进程共享；
  锁检查仍在 Argon2 前、锁定期响应与密码错同形（`AUTH_INVALID`、无 retryAfter）；显式设置
  `PRAGMA journal_mode=WAL`。**单 SQLite 写者，仅同主机同库共享，不是多节点分布式限速**。
- `cleanup_expired()`：启动清理 + 写请求节流清理（`--cleanup-interval`，0=每次）；清理过期 auth_sessions
  （access 过期但 refresh 仍有效的保留）/request_replays（24h）/import_tokens 及临时文件/过期 rate 行/
  过期登录失败记忆（生效锁保留）。
- `/auth/refresh` CSRF 两档：带且匹配 `X-CSRF-Token` → 完整旋转（access/refresh/CSRF/refresh 过期）；
  不带 → 自举只换 access、不动 CSRF/refresh；带错 → 403 `CSRF_FAILED`。`RemoteSqliteStore` 遇
  `CSRF_FAILED` 去掉 token 重试一次自举；外部站点仍先吃 Origin 闸。
- 新增 `--bind`（默认 `127.0.0.1`）与可选 `--ip-allowlist`（IP/CIDR，回环始终放行，默认不限制），
  最外层 `_guard_ip` → 403 `IP_DENIED` + 审计；不信任 X-Forwarded-For。
- 验证：`python tools/test_hosted_policy.py` / `node tools/test_api_v1.mjs`（含两进程共享锁定、两次重启
  仍锁、`--cleanup-interval 0` 清理）/ `test_remote_store.mjs` / `test_remote_entry.mjs` /
  `test_export_import.mjs` / `test_hosted_browser.mjs`（CDP 删 access → 无 token 自举 → 写成功）全 PASS。

仍未闭合：多节点分布式限速/锁定、`--trusted-proxy`/XFF、设备指纹（协议无设备标识）、验证码、
TLS/HSTS（部署层）、自举 refresh 不顺延 30 天 refresh 过期、`ip_denied` 审计的写入放大。

### P9/P10 补齐（ADR-0065，已完成可本地验证部分）

- reverse-kit 新增包装命令：`commands/il2cpp-dump.py`、`commands/disassemble.py`、
  `commands/scan-strings.py` + `lib/cliutil.py`（默认 plan；缺输入 blocked(2)、缺工具/依赖 unresolved(3)；
  `--execute` 才运行；拒绝写 `source/` 与仓库外）；`apk-to-web.json` 的 `il2cpp-dump` 改走包装命令，
  `nonStages` 记录 disassemble/scan-strings 为何不列 stage；`tools/a64dis.py` 惰性导入 + `--plan`。
- 测试改为无 APK 可跑：`test_reverse_kit.py` 始终跑包装命令 fixture 测试；`test_pipeline_executor.py` 用
  zip fixture（不再需要 source，check.mjs 已去掉其 requiresSource）；evidence/claims/method 缺 source
  时打印 SKIP 退出 0。
- deploy：新增 `tools/hosted_healthcheck.py`（`/health` + 匿名 `/api/v1/auth/session` 401、`--json`、
  退出码 0/1/2/3）、`deploy/isekai-health.{service,timer}`（5 分钟，`OnFailure=isekai-alert@%n.service`）、
  `isekai-alert@.service`/`alert-hook.sh`/`alert.env.example`、api/backup 单元加 `OnFailure`；
  `deploy/README.md` 增演练 runbook/告警阈值/监控指标；`tools/test_deploy_templates.py` 静态模板 +
  dummy server 巡检测试。本地 `/health` 冒烟已做（api_v1 起在本地端口 → 200；停服务后 healthcheck exit 1）。
- 未做：真实 Linux/Caddy/systemd 演练、真实 Il2CppDumper/反汇编（仓库无 source）、真实 webhook/on-call
  投递与去重。

### App 存档导入/导出 + 冲突 UI（ADR-0066，已完成）

- `StoreCompat` 新增 `exportBundle` / `previewImport` / `importBundle` 并暴露到 `window.Store`；
- `DualWriteStorePort.previewImport` 委托 primary，remote 模式可显示 preview summary；
- 主页“存档导入 / 导出”：导出 `isekai-save-<时间>.sqlite`；导入前 preview，确认时先导出当前备份；
  v4 / local / remote 三种 SQLite 存储可用；legacy localStorage 模式明确提示不支持；
- revision 冲突弹窗：重新载入最新存档、下载本地快照、关闭后保持写入暂停；导入完成自动刷新；
- 验证：`node tools/test_store_compat.mjs` / `test_save_transfer.mjs` / `test_v4_entry.mjs` /
  `test_local_entry.mjs` / `test_remote_entry.mjs` PASS；fast gate 新增 `save-transfer` 步骤。

### 本轮总验证

```text
node tools/check.mjs --json         ok=true（27 步：23 pass / 4 skip；新增 deploy-templates + save-transfer）
node tools/check.mjs --all --json   ok=true（50 步）
```

---

## 5. v1 代码不变量

禁止：

- 修改 `source/`；
- 手改 `web/data/*.js`；
- 把 `unExperience` 拆成 currency；
- 把 active run 和 profile 合并；
- 在 Domain Core 引入 DOM/fetch/SQLite/window；
- 直接让插件执行 SQL；
- 让客户端提交 userId/accountId/权限字段；
- 让导入文件直接挂载到服务器；
- 让 revision 冲突自动覆盖；
- 把逆向假设写成确定事实；
- 将临时产物放到项目根目录。

---

## 6. 现有 v1 验证基线

在 v2 迁移任何阶段都必须保持：

```powershell
node tools/simulate.mjs 60
node tools/e2e.mjs xiuxian
node tools/e2e_meta.mjs
node tools/e2e_gift.mjs
node tools/e2e_media.mjs
node tools/e2e_run.mjs
node tools/e2e_award.mjs
```

浏览器子进程启动受限时，使用已配置的终端环境运行，不要把失败误判为代码失败。

---

## 7. 主线仓库与本地工作区（2026-12-18）

- 远端主线：`https://github.com/dxingkongzhixia/Otherworld-Reincarnation-Simulator-Web`（`main`，基线 `0527b3d6`）。
- **本地完整研究工作区**（含 APK/解包/逆向/素材/`web/assets`，无 `.git`）：`D:\dshWork\isekai-rebirth-simulator-full-20261214`。研究资源不入库，`source/`、`unpacked/`、`reverse/`、`assets/`、`saves/`、`web/assets/`、`web/data/spine.js`、`docs/shots/`、`_tmp/` 等由 `.gitignore` 与 `tools/repo_guard.py` 保护。
- `D:\dshWork\isekai-rebirth-simulator` 只是空的旧目录（仅 `docs/shots/web`），不要在其中开发。
- 旧的 `D:\dshWork\isekai-rebirth-simulator-web` clone 已不存在。
- 公开资源边界由 `AGENTS.md`、`.gitignore`、`tools/repo_guard.py`、`docs/OPEN-SOURCE-ASSETS.md` 控制；文字数据（`data/`、`web/data/*.js` 除 spine）与 `vendor/python/` 运行库压缩包允许提交。

### 7.1 本机环境与推送/CI 核查（2026-12-18 实测）

- **测试依赖在项目外** `D:\dshWork\_tmp`：`e2e`（puppeteer-core）、`contract-check`（ajv/ajv-formats）、`sqlite-wasm-validation`（fake-indexeddb；sql.js 已无运行时消费者）、`api-v1\pylibs`（argon2-cffi）。缺了就按 `docs/TESTING.md §1.1` 重装，**不要**装进仓库内。
- Chrome：`C:\Program Files\Google\Chrome\Application\chrome.exe`（headless）；`tools/paths.mjs` 可用环境变量覆盖。端口占用只按端口定位 PID 再处理，不要全局杀 node/python。
- **`gh` CLI 可用**（已登录 `dxingkongzhixia`）：查看远端提交/CI 用 `gh api repos/dxingkongzhixia/Otherworld-Reincarnation-Simulator-Web/commits` / `.../actions/runs`；本机 `git fetch/push` 直连 github.com 不通，推送用 `gh api` 的 Git Data API（base_tree + blob + commit + PATCH ref，模板见 `_tmp/push_*.py`），或临时 clean clone + 白名单同步。提交前 `python tools/repo_guard.py --staged`。
- CI：push 触发 `fast-gate`（ubuntu）与 `embedded-python-windows`（windows）两个 job，应 success；`full-gate` 只在 `workflow_dispatch` 且 `inputs.full=true` 时运行，普通 push 上 skipped 是设计如此。
- 本地验证：`node tools/check.mjs --json`（fast 31 步）、`node tools/check.mjs --all --json`（54 步）；报告落在 `_tmp/check/`（已 gitignore）。
- 推送后核对本地受控文件与远端 `main` 一致（逐 blob SHA 比对，本地应 diff 0 / missing 0）。

---

## 8. 接手时的标准回复（2026-12-18）

```text
已读 AGENTS.md / docs/HANDOVER.md 顶部 / docs/HANDOVER-V2.md / docs/ARCHITECTURE.md / docs/SAVE-FORMAT.md / docs/TESTING.md。
当前口径：ADR-0109 两模式（local 一键启动 start-local.bat/.sh → serve.py → LocalSqliteStore，无系统 Python 时用 vendor/python 内置运行库；remote ?store=remote → RemoteSqliteStore → server/api_v1.py），Schema v6（db/schema-v6.sql），v1/v4/browser/IndexedDB 已删除。
本地工作区 D:\dshWork\isekai-rebirth-simulator-full-20261214（无 .git），远端 main 基线 0527b3d6，CI success；fast 31/31、full 54/54 已实测 PASS。
AI 只保留边界门禁、不接路由；其余搁置项按同人项目定位不再作为主线待办。下一步按用户指示进行，先看远端 main 最新提交与文档。
```

然后读取对应文档和 ADR，再开始行动。
