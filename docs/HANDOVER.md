# 交接单（下一会话从这里开始）

> 这份文件是给**新会话**的，不依赖任何聊天记录。
> 新会话的第一句话可以直接说：**「读 `docs/HANDOVER.md`，接着往下做」**。
>
> 项目已经处于**可玩、可测、文档齐**的状态，下面是「现在在哪」和「接下来做什么」。

## 2026-12-22 交接：魔幻剧情第二批

- 《钟停之后》新增四地童年和欧若拉病案的四条取证支线；[五条主修](MAGIC-WORLD-STORY-OUTLINE.md#第三批五条主修与-330-岁终章) 接入成年、传承、延寿与 330 岁坠城。再玩一世时可走法师、教会、巫师、力宗或气宗；110 岁也可交棒结束。
- [病案](../content/events/magic-bellfall.json)与[主修](../content/events/magic-disciplines.json) overlay 构建后，魔幻共 6,308 条。`node tools/test_magic_bellfall.mjs` 覆盖八种童年选择、32 套终章路径、五条主修、交棒及可走完 330 年的新一世。

## 2026-12-22 交接：AppPlay 模块化与知识库

- 资源中继已补传 350 张 `l159` 贴图，清单共 554 项。服务器端逐图 SHA-256、本地完整清单校验和公网关键贴图抽查均通过。资源说明见 [OPEN-SOURCE-ASSETS.md](OPEN-SOURCE-ASSETS.md)。

- 已同步 GitHub 主线的 AppPlay 拆分（代码基线 `e2d1c9d`）。[拆分记录](APP-PLAY-MODULARIZATION-PLAN.md)列出模块边界和验证记录：日志、开局准备、插件存档/回调适配、结算展示已经拆出；插件生命周期协调与终局入账/重试仍由 `play.js` 负责。
- 接手按 [知识库索引](INDEX.md)查现行说明；完整脚本顺序查 [web/index.html](../web/index.html)。浏览器结果区分[程序化兜底与原版美术验收](TESTING.md#程序化界面与原版美术分别验收)。本地预览已退出，需要时用项目启动脚本重开；这里的 GitHub 同步不代表线上站点已部署。
- 剧情工作继续暂停。恢复扩写时从 [魔幻剧情大纲](MAGIC-WORLD-STORY-OUTLINE.md)的接入状态接手。

## 2026-12-21 交接：魔幻剧情第一批，暂停扩写

- 《钟停之后》已接入「魔幻世界」：新增 39 条、改写 17 条。四地等概率出生；学院与航海加入轻松插曲；原 59 岁王宫病案接留守／奔港、欧若拉坠落和去留尾声。魔王的封印没有解除。设定、原版依据和扩写边界见[剧情大纲](MAGIC-WORLD-STORY-OUTLINE.md)与[原版剧情整理](MAGIC-STORY-AND-CHARACTERS.md)。
- 修改 [事件 overlay](../content/events/magic-bellfall.json) 后用 `python tools/build_web_data.py data web/data` 重建。原始表和引擎未改。`node tools/test_magic_bellfall.mjs` 验证四个出生地、带存档恢复的 16 种晚年选择组合，以及固定种子完整一世；`node tools/e2e_local.mjs magic` 验证浏览器结算与 SQLite 入账。内容重建、运行时及核心回归也已通过。
- 用户要求当前先暂停。恢复扩写时从四地独立童年与旧友回访开始；当前籍贯只影响开场，尚无独立的籍贯取证路线。涉及前史的对白要按该世经历区分，旧档保留中立入口。
- 此轮同时归档[首页与局内美术调整](VISUAL-DIRECTION-2026-12-20.md)和 [APK 版式证据](LATEST-APK-1.5.9-REVERSE.md)。网页缓存版本 `20261221-1`。本地预览 `http://127.0.0.1:8787/?intro=0`；本轮仅归档到 GitHub，没有部署到线上站点。APK、贴图、存档仍留本机。

> **此前交接（2026-12-20 凌晨：按 1.5.9 美术重做灵魂强化 / 灵魂羁绊，ADR-0134）**
>
> - 从 `_staging/isekai-official-1.5.9-reverse/unpacked/assets/bin/Data/data.unity3d` 解析出 259 张 Texture2D 与 344 个 Sprite（`textures159/`、`sprites159/`，只在暂存区）；`level1` 场景确认强化 `Experience` 页与羁绊 `FriendShip` 页的 720×1280 布局/节点。
> - `web/app/ui/strengthen-screen.js` 重排为 1.5.9 星盘式强化：顶部 `JiyuanTips/ReturnUpBtn/UnderLine`，中央 `BodyIm/BodyUnder/Garde` + 四个圆徽属性按钮（`Power/Wisdom/Physique/Family`），右侧 `ProgressBarBg/ProgressBar` 与 `UndateExpUi_1` / 无广告 `UndateExpUi_3` 按钮；保留全部 `#st-*` id、`#st-attrs .attr-row`、长按与经验球飞行契约。
> - `web/app/ui/bond-screen.js` 重排为 1.5.9 角色舞台：`FriendsShipGold` 标题、`BaiLuozhu_SRGrode/SSRGrode` 圆徽切换（锁定 `LockRole`）、`RoleShadow` 舞台、`BaiName`、`Level5/15/20` 心形、`TalkBtn/GiftSendBtn` 与 1.5.9 礼物图标；保留 Spine 原骨架、聊天/送礼/拖拽、7×2 底部礼物弹层和全部 `#bd-*` id。
> - 机制未改：`Meta.upgradeOnce/addPoint/resetPoints/sendGift` 与经验公式保持原样；不接广告三倍/重置/机缘服务器参数。新贴图仅在本地 `web/assets/l159/`，未提交、未同步 relay；旧 manifest 资源未改写，`resource-manifest.json` 未新增条目。线上部署需要同时上传 `index.html/style.css/app/meta-ui.js/app/ui/{strengthen,bond}-screen.js` 及 `web/assets/l159/`；缺少 l159 素材时页面可打开但新美术会缺图。
> - `web/index.html` 61 处 `?v=` 已 bump 到 **`20261220-1`**，AGENTS.md 同步。已在本地验证：strengthen/bond UI、e2e_meta、restoration_m3、audio、m4_ui、screen_adaptation（202/202）全通过；全量门禁可在提交前再跑。
> - **线上已部署**（2026-12-20 00:30 +0800）：上传 `index.html`、`style.css`、`app/meta-ui.js`、`app/ui/strengthen-screen.js`、`app/ui/bond-screen.js` 与 `web/assets/l159/`（350 个 PNG）到 `/opt/isekai/web/`；备份在 `/opt/isekai/web-backups/20261220-003051`。HTTPS 逐文件 SHA-256 与本地一致（抽查 index/style/两个 UI JS/5 张贴图），线上 index 61 处 `?v=20261220-1`、CSS 含 ADR-0134、`/health` 返回 hosted-sqlite v6；未重启 API/nginx。全量门禁 `--all`：**66 步，61 pass / 5 skip，ok=true**。
> - 本次报告 `docs/LATEST-APK-1.5.9-REVERSE.md §8`、ADR-0134；线上站点 `https://relay.strongholdprotocolcsym.top:57251/`。新素材仍未上 relay、未改 manifest（只在站点静态根与本地 `web/assets/l159/`）。

> **最新交接（2026-12-19 近午夜：补全正式版结算灵元回馈，打通灵魂强化闭环，ADR-0133）**
>
> **现在在哪**
> - 工作目录 `D:\dshWork\isekai-rebirth-simulator-web`；实现提交 `1051035` 已推送 `origin/main`，本交接随后单独提交并推送。
> - 用户截图：一局结束后灵魂强化停在 Lv1 / 未使用经验 68 / 进度 32/108 / 可用属性点 0，四个加号都不可点，反馈「机制没做完」。
> - 调查结论：提供的 `versionName 0.1.0` APK 是早期构建，正常流程确实没有结算灵元（`finish_life/show_end` 不写 `PlayerSaveData`；`localAwardNumber` 只有调试 `debug_trigger_rain` 写 20–29，全库 `PlayerDataStore.load/save` 调用点已重新扫描确认）。但正式版 1.0+ 并非如此：官方简介/截图/玩家实测表明每局结算回馈灵元，数量随经历/点击事件数增长；另拉了公开镜像官方 1.5.9（`com.DefaultCompany.RebirthWorld`、MD5 `1bb2e28aa6e31525e05600b88bb86431`）只读对照，`ModlUI.LeftBtnListener/RightBtnListener` 会把弹窗奖励值加到 `unExperience` 并保存，`ExperienceUI.UpgradeBtn` 公式与现有网页一致；1.3.4+ 的「机缘」气泡和广告单倍/三倍是后续版本机制。详见 ADR-0133 与 `REVERSE.md §26`。
> - 本次补全：`Meta.lifeReward(eventsPlayed)=max(0, trunc(eventsPlayed))`（核心世界每条经历事件回馈 1 点灵元，依据正式版表现的可解释规则）；核心 `recordLife` 同次提交 `expGain=reward` 与 `profile.unExperience=旧余额+reward`；死亡页 `#death-reward` 保存中显示「本局灵元 +N（结算保存后入账）」，成功后显示「获得灵元 +N（已入账）」。旧经验雨逻辑不变（仍不自动创建）。
>
> **1. 当前行为与代码规则**
> - **奖励只发一次/随结算成功入账**：`play.js` 的 `endLife` 核心 `finish` 里计算 `reward` 并把 `profile` 放进 `Store.recordLife(record)`；`recordLife` 成功后才写内存 `Meta.data.unExperience`（优先取返回快照），失败不改余额、保留终局 run，重试仍由同一旧余额 + 同一确定性奖励重算，不重复发。不要在 `recordLife` 前单独 `Meta.save()` 奖励。
> - `lifeRecord.expGain` 现在记录本局结算灵元（核心世界）；插件世界 `reward=0`、`expGain=0` 的契约不变。`tools/test_plugin_world_runtime.mjs` 的断言仍应通过。
> - 死亡页组件（`web/app/ui/play-screen.js`）与静态回退（`index.html`）均有 `#death-reward`；`play.js` 的 `deathRewardText/setDeathRewardStatus` 负责 pending/credited 文案。`#death-summary` 仍保留「经历事件 N 条」，e2e 以它核对奖励。
> - `Meta.lifeReward` 是**正式版补全规则**，不是 0.1.0 二进制里直接读出的公式：86 条经历↔v1.0.0 截图 86 点、玩家实测每多点击事件就多给，采用 1 条=1 点；官方 1.5.9 `ModlUI` 证实显示值入账 `unExperience`，但奖励数值上游唯一闭式未找到。
> - 未实现：广告单倍/三倍领取（网页无广告 SDK，不模拟广告）、1.3.4+ 机缘气泡及其服务器 `RedEnvelopeRainSaveData/awardData`（`triggerNum/frequency/wAwardPro/gAwardPro`）、每周次数限制。若用户要「完全按 1.5.9 含机缘」，需另立 ADR 设计无广告单机规则；当前已把「结算得灵元 → 强化升级 → 获得并分配属性点」核心闭环打通。
> - 改了 4 个被 `index.html` 引用的文件（`core/meta/meta-core.js`、`app/play.js`、`app/ui/play-screen.js`、`style.css`），全部 61 处 `?v=` 已从 `20261219-9` bump 到 **`20261219-10`**；AGENTS.md 已同步。以后继续遵守 ADR-0130。
>
> **2. 验证**
> - `node tools/test_restoration_m3.mjs` → **PASS**：新增 `lifeReward` 边界与闭环数值：Lv1、68 灵元、32/108 进度 + 86 奖励 = 154；再按 76 次（Lv1 每次吸收 1）到 Lv2、余 78 灵元、进度清零、`attribute=1`；`addPoint('powerAtt')` 成功、属性点归 0、力量 +1。
> - `node tools/e2e_local.mjs xiuxian` → **PASS**（真实 Chrome + `serve.py`/SQLite）：本局 85 次推进 + 39 次选择 = 124 条经历；死亡页显示「获得灵元 +124（已入账）」；开局 100 灵元→224，`lives[0].expGain=124`、`eventsPlayed=124`、`activeRun=null`；随后真实 `Meta.upgradeOnce` 升到 Lv2 并 `Meta.addPoint('powerAtt')`，flush 后 SQLite 的 level=2/powerAtt=1/unExperience 与内存一致。
> - 全量门禁 `node tools/check.mjs --all --json`：**ok=true，66 步，61 pass / 5 skip**；报告 `_tmp/check/check-2026-12-19_15-51-14-079/report.json`（含 `e2e_local`、`e2e_meta`、hosted 浏览器与插件测试）。5 skip 仍为缺 `source/*.apk` 的 reverse 步骤。
> - **线上已部署**（2026-12-19 23:54 +0800）：上传 `index.html`、`style.css`、`core/meta/meta-core.js`、`app/play.js`、`app/ui/play-screen.js` 到 `/opt/isekai/web/`；备份 `/opt/isekai/web-backups/20261219-235426/`；HTTPS 下载 5 文件 SHA-256 与本地一致，线上 index 61 处 `?v=20261219-10`，`/health` 正常；未重启 API/nginx（纯静态）。用户强刷后旧存档余额 68 不会自动补发历史奖励，下一局结算开始按新规则入账。
>
> **3. 下会话开头**
> 1. 读 `D:\dshWork\AGENTS.md` → 项目 `AGENTS.md` → 本交接 → ADR-0133 + `REVERSE.md §26`。
> 2. 跑 `git status -sb; git log -5 --oneline`，确认工作区干净且包含 `1051035` 及本交接提交。
> 3. 回归：`node tools/test_restoration_m3.mjs`、`node tools/e2e_local.mjs xiuxian`，需要全量时 `node tools/check.mjs --all --json`。若用户继续要求「灵魂强化完全体」，下一步是单独设计并实现无广告版机缘气泡（可参考 `ExperienceUI` 的反汇编字段），不要直接照搬广告三倍。
>
> 参考网页：官方简介 https://a.4399.cn/game-id-217002.html ；v1.0.0 结算截图转录 https://m.okemu.com/newgame/852636.html ；玩家实测 https://www.9game.cn/wenda/1264374.html ；机缘系统 https://www.taptap.cn/moment/254255595786342380 。

> **此前交接（2026-12-19 深夜：桌面游玩页纵向撑满视口，消除底部大块空白，ADR-0132）**
>
> **现在在哪**
> - 工作目录 `D:\dshWork\isekai-rebirth-simulator-web`；实现提交 `635fc94` 已推送 `origin/main`，本交接随后单独提交并推送。
> - 用户截图显示 hosted 修仙游玩页（1920×1080 屏约 150% 缩放，浏览器内容视口约 1707×817）HUD、卷轴和「继续」按钮整体偏上，按钮下方约 169px 只剩蓝色背景。
> - 根因：桌面 `#screen-play` 是普通块级流，`.log` 用固定减高公式（<1040 用 `stage-h - 388`，≥1040 用 `stage-h - 310`，还有 `max-height:640`）。≥1040 时 HUD 从 4 列两行切成 8 列单行，高度少约 110–140px，但公式仍按两行 HUD 预留，于是宽屏底部空出来；1366×768、1920×1080 同样可复现。
> - 修复只在 `web/style.css` 的桌面媒体查询：`#screen-play.active` 改纵向 flex 并 `height/min-height: var(--stage-h)`；HUD 与 `.play-footer` `flex:0 0 auto`；`.log` `flex:1 1 0; height:auto; min-height:240px; max-height:none`；删除宽屏媒体里旧的 `height: calc(var(--stage-h) - 310px …)`。新增 ADR-0132。
> - **已部署**：2026-12-19 23:34 +0800 用户提供 SSH 凭据后，已把 `index.html`、`style.css`、`adapters/store/remote-sqlite-store.js` 上传到 `103.205.254.40:/opt/isekai/web/`（静态文件，未重启 API/nginx）。旧文件备份在服务器 `/opt/isekai/web-backups/20261219-233407/`；凭据不写入仓库/文档。
>
> **1. 当前行为与代码规则（下会话必须知道）**
> - 仅桌面（`min-width:760px` 且 `min-height:540px`）且 `html.ui-art-ready` 生效。桌面 `#screen-play` 底部 32px 内边距是保留的安全留白，不再是“大块空白”；不要恢复按断点猜 HUD 高度的固定减法，HUD 单行/双行、安全区或字号变化都由 flex 自动吸收到卷轴高度。
> - 竖屏/手机（<760px）的原有固定高度、块级布局、安全区规则未改。`.choices.in-row` 在事件行内部、桌面 `play.sidebar` 槽位 fixed，都不占额外 flex 高度；SimpleBar 仍接管日志内部滚动（实测 wrapper 高 640、内容 1313、可滚到 673）。
> - 实测四个桌面视口按钮底距视口底均 32px，卷轴到按钮间距 12px：1366×768 卷轴高 595.3；1024×768 456.2；1707×817 644.3；1920×1080 907.3。
> - 改了 `web/style.css`，`web/index.html` 全部 61 个本地 JS/CSS 的 `?v=` 已从 `20261219-8` bump 到 **`20261219-9`**（AGENTS.md 同步）。后续继续遵守 ADR-0130。
>
> **2. 验证**
> - `node tools/test_screen_adaptation.mjs` → **202/202 PASS**：新增 `desktop 1707×817（缩放后浏览器视口）`；新增桌面断言「游玩页撑满高度，继续按钮贴近底部安全区」（gap 8..56px）与「卷轴吃掉 HUD 与按钮间剩余高度」（卷轴 ≥50% 视口高、log 到按钮 6..24px）。修复前旧布局在这些视口 gap 约 169–267px，会被新断言拦住。
> - 真实 Chrome 1707×817 截图（`_tmp/play-fixed-1707x817.png`，临时验证产物不入库）：HUD 底 68.8、卷轴 82.8..727（高 644.3）、按钮 739..785、screen 817、文档 scrollHeight 817；底部只剩设计的 32px。推进 24 次后日志仍能滚动且按钮固定可见。
> - 线上 HTTPS 实测（2026-12-19 23:35 +0800）：下载的 `index.html?store=remote`、`style.css?v=20261219-9`、`remote-sqlite-store.js?v=20261219-9` 的 SHA-256 与本地部署文件逐一相等（`56b7b1ea…` / `967ea14c…` / `c199cb62…`）；线上 index 的 61 处 `?v=` 全为 `20261219-9`，CSS 含 `flex:1 1 0`、JS 含 `_recoverCsrf`；`/health` 返回 `{"ok":true,"backend":"hosted-sqlite","schema":"6"}`。
> - 全量门禁 `node tools/check.mjs --all --json`：**ok=true，66 步，61 pass / 5 skip**；报告 `_tmp/check/check-2026-12-19_15-18-26-793/report.json`。5 个 skip 仍为缺 `source/*.apk` 的 reverse 步骤；ADR-0131 的 remote-store / hosted-browser 回归也包含在内并通过。
> - `python tools/repo_guard.py --staged` → PASS（5 个实现提交文件）。
>
> **3. 未做 / 下一步**
> - 线上临时 hosted 站已部署本轮布局修复与上一轮 CSRF 修复（见顶部）。用户浏览器需要普通刷新/强刷一次即可离开旧的缓存 HTML/脚本；之后应看到 `style.css?v=20261219-9` 与 `remote-sqlite-store.js?v=20261219-9`，游玩页按钮贴近底部，结算保存不再因旧 CSRF 报“结算保存未确认”（其它网络/会话过期错误仍按原逻辑如实提示并重试）。
> - 下次再改这些静态文件：先备份 `/opt/isekai/web` 对应文件到 `/opt/isekai/web-backups/<时间戳>/`，上传并核对 SHA-256；只改 `web/` 不需要重启 `isekai-api.service`。SSH 凭据不写仓库，需要用户再次提供。
> - 其余可选方向未变：字体/音频持久缓存、完整 PWA、临时站备份/CI-CD；没有强制下一里程碑，不要重开旧 EventPack。
>
> **4. 下会话开头**
> 1. 读 `D:\dshWork\AGENTS.md` → 项目 `AGENTS.md` → 本交接 → ADR-0132（如需查 CSRF 再看 ADR-0131）。
> 2. 跑 `git status -sb; git log -5 --oneline`，确认工作区干净且包含 `635fc94` 及本交接提交。
> 3. 回归：`node tools/test_screen_adaptation.mjs`、`node tools/test_remote_store.mjs`、`node tools/test_hosted_browser.mjs`；需要全量时 `node tools/check.mjs --all --json`。

> **此前交接（2026-12-19 深夜：hosted 多标签旧 CSRF 写入 403 自愈，ADR-0131）**
>
> **现在在哪**
> - 工作目录 `D:\dshWork\isekai-rebirth-simulator-web`；实现提交 `bbbb663` 已推送 `origin/main`，本交接随后单独提交并推送。
> - 本轮接着上一条交接的“观察项”做了：同一 hosted 会话出现 `GET /event-stats` 200 后 `PUT /checkpoint` 403。根因是多标签共享 HttpOnly cookie jar，但各自内存里的 CSRF token 不同步：标签 A 带 CSRF 做完整 refresh 后 cookie 中的 access/refresh/CSRF 全轮换，标签 B 的 access cookie 仍有效（所以 GET 仍 200），可内存里的 `csrfToken` 还是旧值，写请求被服务端 `_guard_csrf` 以 403 `CSRF_FAILED` 拒绝。
> - 修复只改 hosted 客户端 `web/adapters/store/remote-sqlite-store.js`，服务端 CSRF 语义不变；新增 `docs/decisions/ADR-0131-csrf-write-self-heal.md`。
>
> **1. 当前行为与代码规则（下会话必须知道）**
> - cookie 模式的写请求（非 GET/HEAD，包括 JSON 的 `_request` 和原始二进制的 `_requestRaw` / import preview）收到 `CSRF_FAILED` 时调用 `_recoverCsrf()` 并重放原请求：同一 body、同一 `requestId`，每个请求最多自愈 2 次。
> - `_recoverCsrf()` **首选 `GET /auth/session`**（access cookie 仍有效时直接返回当前 `csrfToken`，不旋转任何 cookie；这避免自举 refresh 换 access cookie 导致并发在途请求额外 401/403）。只有 GET 报 `AUTH_REQUIRED` / `AUTH_EXPIRED` 时才回落到无 CSRF 的 `POST /auth/refresh`（access-only 自举，不轮换 refresh/CSRF）。不要改回“先无 CSRF refresh”作为首选，否则并发写会多出一次 refresh 403；虽然也能自愈，但噪声和竞态窗口更大。
> - 同一适配器并发多个 403 写共享 `_csrfRecovery` 单飞：一次令牌同步、各自重放。跨标签仍各自同步（cookie jar 共享，内存不共享）。
> - 服务端仍严格拒绝缺失/错误 CSRF；`_guard_csrf` 在 `_write_replay` / `store.dispatch` 之前执行，被拒请求无副作用，重放安全。不要通过把 token 写 localStorage、放宽服务端校验、或改成 bearer 来“修”这个问题。
> - 本地 `LocalSqliteStore`、bearer 模式、服务端 policy 均未改。`_requestRaw` 的 AUTH 过期自动续期仍沿既有行为（本轮只补 CSRF，不扩展到 raw 的 401 refresh）。
> - 改了 `remote-sqlite-store.js`，当时 `web/index.html` 全部 61 个本地 JS/CSS 的 `?v=` 从 `20261219-7` 统一 bump 到 `20261219-8`（现由 ADR-0132 bump 到 `20261219-9`，见顶部）；以后继续遵守 ADR-0130。
>
> **2. 验证**
> - `node tools/test_remote_store.mjs` → **PASS**：共享 jar 的兄弟标签页完整 refresh 后，另一适配器写请求自愈；断言 access/refresh cookie 都未被恢复动作重命、CSRF 取到新值、revision 6→7 只增一次、unExperience=61；第二轮 `previewImport(exportBundle)` 原始 POST 成功；再移除 access cookie，`_recoverCsrf()` 从 GET session 401 回落到无 CSRF refresh 成功，写入 revision 7→8、unExperience=62。
> - `node tools/test_hosted_browser.mjs` → **PASS**（真实 Chrome + `file://` + hosted API）：B 的过期 CSRF checkpoint 自愈成功（revision 5→6、unExperience 87，仅一次 `/auth/session` 读取）；第二轮旋转后 A 的并发两个旧 token 投票共享一次 `/auth/session` 读取并都成功。`refreshStatuses=[200,200]` 仅为两次刻意旋转；新增预期控制台 403 噪声 3 条（一次 checkpoint、两次并发投票），无其他错误。
> - 全量门禁 `node tools/check.mjs --all --json`：**ok=true，66 步，61 pass / 5 skip**；报告 `_tmp/check/check-2026-12-19_14-55-24-262/report.json`。5 个 skip 仍为缺 `source/*.apk` 的 reverse 步骤。fast 与三个 digest（`61a4dd4c…` / `036b51e2…` / `b2ff63d9…`）未受此客户端修复影响。
> - `python tools/repo_guard.py --staged` → PASS（6 个提交文件）。
>
> **3. 未做 / 下一步**
> - **当时尚未部署到临时 hosted 站**；后来已由顶部最新交接在 2026-12-19 23:34 一并部署 `index.html`、`style.css`、`remote-sqlite-store.js`，线上现在已包含本轮的 CSRF 自愈。
> - 字体/音频持久离线缓存、完整 PWA 离线启动仍未做（与上条交接相同）；临时站仍无自动备份/CI-CD。
> - 没有强制下一里程碑；不要重开旧 EventPack。若用户再报 hosted 403/存档未确认，先看控制台失败请求是 `CSRF_FAILED` 还是认证类，并确认线上 `remote-sqlite-store.js` 已是新版本（当前目标 `?v=20261219-9`）。
>
> **4. 下会话开头**
> 1. 读 `D:\dshWork\AGENTS.md` → 项目 `AGENTS.md` → 本交接 → ADR-0131。
> 2. 跑 `git status -sb; git log -5 --oneline`，确认工作区干净且包含 `bbbb663` 及本交接提交。
> 3. 回归：`node tools/test_remote_store.mjs`、`node tools/test_hosted_browser.mjs`、需要全量时 `node tools/check.mjs --all --json`。

> **此前交接（2026-12-19 晚，M5 后：临时部署 + UI/资源/浏览器缓存修复，ADR-0126～0130）**
>
> **现在在哪**
> - 工作目录 `D:\dshWork\isekai-rebirth-simulator-web`；`main...origin/main` 对齐，工作区干净；最新提交 `af43915`。
> - M0–M5 仍全部完成；本轮在 M5 之后做了 6 个修复提交：`ecd8634`（hosted 密码最短 6 位）→ `ab8a570`（非回环裸入口自动 remote，ADR-0126）→ `92c234c`（属性页天赋卡美术 + 必须分完属性点，ADR-0127）→ `61ca4b3`（恢复天赋选择页布局 + 游玩贴图预热，ADR-0128）→ `e90b91c`（Service Worker 持久缓存同源素材，ADR-0129）→ `af43915`（静态脚本 `?v=` 缓存击穿 + 天赋边框加入美术就绪门禁，ADR-0130）。
>
> **1. 临时 hosted 测试站（仍在运行）**
> - 地址：`https://relay.strongholdprotocolcsym.top:57251/`；`/` 302 到 `/index.html?store=remote`；直接打开裸 `/index.html` 也会由前端按非回环主机自动判定 remote。`/health` 正常，schema v6。
> - 服务器：`103.205.254.40`（SSH 端口 `57435`，root 密码由用户在会话中提供，**未写入仓库**；下会话继续操作需重新确认凭据）。公网 NAT `57251` → 内网 `8787`；UFW 放行 `8787/tcp`。
> - 代码在 `/opt/isekai`；nginx vhost 为 `/www/server/panel/vhost/nginx/isekai-app.conf`（SSL 8787，静态 `root /opt/isekai/web`，`/api/` 反代到 `127.0.0.1:8896`，`/health` 反代；保留了原 relay 的 8081/51695 不动）。
> - API：systemd `isekai-api.service`，由 `deploy/run-hosted.sh` 使用内置 Linux Python 运行；SQLite 在 `/var/lib/isekai/hosted.db`；`/etc/isekai/api.env` 的 `ISEKAI_ORIGIN=https://relay.strongholdprotocolcsym.top:57251`。
> - 当前 DB 只有 **1 个真实测试账号**（**不要删除**），本轮所有 `smoke-*` 账号已清理；测试期间的真实数据未被覆盖。
> - 该临时服务没有多节点/生产级高可用/自动备份任务；只是测试。静态改动上传到 `/opt/isekai/web/...` 即可；改 `server/` 后 `systemctl restart isekai-api.service`；改 nginx 后先 `nginx -t` 再 reload。SSH 凭据不写这里。
>
> **2. 当前行为与代码规则（下会话必须知道）**
> - 存储模式（ADR-0126）：`store-default.js` 无显式 `store` 时，非回环 http(s) 自动 `remote`，回环（`localhost`/`127.0.0.0/8`/`::1`）和非 http(s) 为 `local`；`?store=remote` 强制 remote，`?store=local` 强制 local（如从局域网 IP 访问本地启动器时）；其他显式旧值回落 local。`remote-auth.js` 也使用 `IsekaiStoreMode.resolve()`，不要退回只查 `?store=remote`。
> - hosted 密码最短 **6 位**（前端占位/校验、`server/api_v1.py` 的 `bind`、`docs/human/V2-API-SECURITY-PLUGIN.md`、`test_api_v1` 密码长度阶段同步）。
> - 属性页（ADR-0127）：`renderProperty` 传 `rarity/weight`；`AttrsScreen` 复用 `TalentCard({interactive:false})`，输出不可点的 `DIV.talent-card.rarity-N`（不加 `.selected`，保留各自稀有度配色）；桌面 `.talents-preview` 两列、移动单列；`#btn-attrs-ok` 仅当 `#points` 为 0 且 `canSubmit` 时启用，`enterLifeFromProperty()` 还有 `if (Number(state.available) > 0) return;` 防御；“随机分配”一次分完即可进入。所有进入游戏的标准/内容/声明式测试都要先分完点再点按钮。
> - 天赋选择页的 CSS 独立于属性页预览：**不要用 `:is()` 或 `:where()` 合并 `#screen-talents` 与 `#screen-attrs .talents-preview` 的规则**。`:is()` 会抬高稀有度背景优先级盖掉 `Border_selsected`；`:where()` 会压低天赋页单行规则优先级，导致 `.talent-desc` 变块级两行（本轮已发生并修复）。`test_screen_adaptation` 已锁定“天赋选择页 `.talent-desc` 必须 inline、行高单行；属性页卡片为 2 列 `DIV`、Border_n 背景、不可交互；属性点未分完按钮 disabled”。
> - 游玩美术（ADR-0128）：`IsekaiResources.preloadWorldArt(world)` 预热 `xiuxian`/`magic`；`play.js` 选世界与恢复时启动预热，`show('play')` 前 `await waitForWorldArt(worldKey)`（最多 8s）；清单同时包含 `assets/ai-hq/*` 与 `assets/*` 两层。`UI_ART_ASSETS` 已含 `Border_1..4.png` 和 `Border_selsected.png`，`ui-art-ready` 会等它们与其它公共 UI 贴图、字体；新增公共关键贴图时补进这个数组，否则首屏可能出现短暂无美术。
> - 浏览器资源持久化（ADR-0129）：`web/sw.js` 只在同目录 http(s) scope 接管 `assets/**` 与 `data/spine.js` 的 GET（无 Range、非音频）；cache-first，Cache Storage 名 `isekai-assets-<assetVersion>`，默认 `v1`；activate 删除旧 `isekai-assets-*` 并 `clients.claim`。`resource-loader.js` 在 http/https 注册 SW、`navigator.storage.persist()` 尽力申请持久化、在接管后补暖 SW 接管前已加载的资源（250ms/1800ms）。音频、HTML、应用 JS/CSS、API **不进** SW 缓存；这是素材持久缓存，不是完整 PWA 离线启动。浏览器清站点数据/无痕关闭/配额驱逐仍会清缓存。换素材需 bump `assetVersion`（query/meta/`__ISEKAI_ASSET_SOURCES__.version`）；`isekai-assets-v1` 当前由首访/游玩素材共享。
> - 应用脚本缓存（ADR-0130）：当时 `web/index.html` 所有 61 个本地 JS/CSS 引用统一带 `?v=20261219-7`（现已由 ADR-0131/0132 依次 bump 到 `20261219-9`，见顶部）；**以后改任何被 `index.html` 引用的 JS/CSS（含 `style.css`、`resource-loader.js`、`app/*`、vendor）都要把所有 `?v=` 同步 bump**，否则浏览器 HTTP 缓存可能继续执行旧脚本（与服务 Worker 无关）。`test_core_equivalence`/`test_m0_baseline` 的加载断言已允许 `?v=`。`web/sw.js` 只按 pathname 匹配 `data/spine.js`，带 query 仍会缓存。
> - 测试稳定性：`test_restoration_play_ui.mjs` 已加 `ui-art-ready` 等待与点击 `#btn-again` 后等 `screen-home`（旧固定 sleep 曾造成全量门禁偶发失败）；`test_resource_cache_protocols.mjs` 新增 `runPersistentAssetCacheCheck`（首次 cache、reload 71/71 从 SW、离线 fetch、cache 版本），并在 finally `closeAllConnections` + 2s 上限避免测试挂死。
>
> **3. 验证（本轮最后一次全量统计）**
> - `node tools/check.mjs --all --json`：**66 步，61 pass / 5 skip，ok=true**；报告 `_tmp/check/check-2026-12-19_14-36-01-397/report.json`；5 个 skip 仍是缺 `source/*.apk` 的 reverse 步骤。
> - fast：41 步，36 pass / 5 skip。三个 digests 未变（`EXPECTED_ENGINE_DIGEST = 61a4dd4c…`、`EXPECTED_XIUXIAN_DIGEST = 036b51e2…`、`EXPECTED_META_DIGEST = b2ff63d9…`）。
> - 线上 Chrome 已实测：密码 6 位绑定；属性页卡片美术与必须分完点；全量素材 Service Worker 持久缓存（首访 32 条 → reload 71/71 来自 SW → 进游玩 78 条；断网可读 `Game_logo.png`、`ai-hq/xiu_str.png`、`XiuxianBg.png`）；天赋选择页单行布局恢复；游玩页进入后 HUD/卷轴/背景美术齐全。
> - 所有 smoke 账号已清理；`git status` 干净；最新 `af43915` 已推送 origin/main。
>
> **4. 未做 / 观察项**
> - 没有强制下一里程碑；持久目标已暂停。可选仍是 M5 后边界（插件签名/商店/跨设备同步等），不要重开旧 EventPack。
> - 字体/音频的持久离线缓存未做（音频明确排除在 SW 外）；完整 PWA 离线启动（HTML/JS/CSS）未做。
> - 历史访问日志里曾看到同一浏览器会话 `GET /api/v1/event-stats` 200 但 `PUT /api/v1/checkpoint` 403 的现象，本轮未复现也未改动；若用户继续报告“存档未确认/403”，优先排查多标签页刷新后 CSRF token 轮换/旧页面缓存，再查 `remote-sqlite-store` 的 refresh 重试路径。
> - 临时测试站由本轮手动部署到中继，**未自动备份/未纳入 CI/CD**；关闭或迁移需另处理。本文件只记录部署概览，不存任何 SSH 密码。
>
> **5. 下会话开头**
> 1. 读 `D:\dshWork\AGENTS.md` → 项目 `AGENTS.md` → 本交接 → 对应 ADR-0126～0130。
> 2. 跑 `git status -sb; git log -5 --oneline`，确认 `af43915` 且工作区干净。
> 3. 若用户报告页面未更新：先确认 `index.html` 的 `?v=` 已 bump，再 `Ctrl+F5`；若资源变更：先 bump `assetVersion` 并确认 SW cache 名改变；不要用删除 `sw.js` 的方法“修缓存”。
> 4. 常规回归：`node tools/check.mjs --all --json`；缓存专项：`node tools/test_resource_cache_protocols.mjs`。

> **历史交接：2026-12-19 M5 完成时（ADR-0125：M0–M5 全部完成）**
>
> 以下为 M5 完成时快照；最新状态与规则以本页顶部各条交接和 ADR-0126～0133 为准。

> **新会话怎么开始**
> 1. 工作目录 `D:\dshWork\isekai-rebirth-simulator-web`；依次读 `D:\dshWork\AGENTS.md` → 项目 `AGENTS.md` → 本交接 → `docs/PLUGIN-WORLDS.md`（契约/限制/错误码/API/测试命令总入口）；需要决策背景时读 `docs/decisions/ADR-0125-plugin-world-runtime-and-ui-extension.md`。
> 2. 先跑 `git status -sb; git log -3 --oneline`，确认工作区干净并找到本交接顶部记录的最新提交。
> 3. 后续路线：ADR-0125 的 M0–M5 已全部完成，没有未完成的强制里程碑；旧插件平台已整体退役，不恢复 EventPack、`web/plugins/*`、旧 manifest、旧 `plugin_state` 或任何双轨兼容。持久目标此前已暂停；需要自动续轮时在新会话重新建立 goal。

> **当前状态（2026-12-19，M5 完成后）**
> - 分支/提交：`main` 与 `origin/main` 对齐；M0 `168dc77`、M1 `f9e6812`、M2 `0fa30f8`、M3 `c14061a`、M4 `751d66c`，M4 交接 `314d7d2`；M5 实现/交接 `ccfa7eb` 已推送，本条状态记录随后单独提交。
> - **2026-12-19 后续修订（ADR-0126）**：非回环 http(s) 的裸 `/`、`/index.html` 自动判定 `remote`（回环主机仍默认 `local`，`?store=local` 可强制本地）；hosted 密码最短长度改为 6 位（实现提交 `ecd8634`）。
> - 门禁实测（M5 完成时）：fast 选中 41 步 **36 pass / 5 skip**，报告 `_tmp/check/check-2026-12-19_11-46-39-143/report.json`；full 选中 66 步 **61 pass / 5 skip**，报告 `_tmp/check/check-2026-12-19_11-43-49-205/report.json`。5 个 skip 仍是缺 `source/*.apk` 的 reverse 步骤。三个行为摘要 `EXPECTED_ENGINE_DIGEST = 61a4dd4c…` / `EXPECTED_XIUXIAN_DIGEST = 036b51e2…` / `EXPECTED_META_DIGEST = b2ff63d9…` 均未变。
> - **M0 已交付**：`contracts/` v2 契约（`plugin-manifest`、`plugin-package`、`world-entry`、`world-runtime`、`wrp-message`、`plugin-run`、`save-snapshot` 的 core/plugin 分支），`contract-check` 业务校验，旧 8 个 `test_plugin_*.mjs` 已删除。
> - **M1 已交付**：`web/core/engine/runtime.js`（`LocalCoreRuntime`、`StateView`、`FinishSummary`、setup 视图）、`web/app/play.js` 运行时化；SDK 同源内核 `web/extensions/sdk/isekai-engine-v1.js` 由 `tools/build_sdk_kernel.mjs` 从固定四文件（`engine-core.js` / `engine-entry.js` / `runtime-contract.js` / `runtime.js`）生成。改这四文件后必须重跑 `node tools/build_sdk_kernel.mjs` 并过 `test_sdk_kernel`。
> - **M2 已交付**：
>   - 新模块：`web/extensions/zip.js`（防御性 ZIP：stored/deflate、central/local 校验、路径/符号链接/加密/重复/限制/压缩比/CRC）、`package-loader.js`（`validateManifest` v2 全量校验 + `parsePackage`：MIME/引用/规范世界 id/文件与包 SHA-256；`.html` 仅允许 `ui/*.html`）、`library.js`（`IsekaiPluginLibrary`，独立 IndexedDB **`isekai-plugin-library-v2`**，stores `packages`/`plugins`）、`directory.js`（`IsekaiWorldDirectoryFactory.create({content, library})`）、`panel.js`（`#isekai-extension-toggle` / `#isekai-extension-panel` / `#isekai-extension-confirm`，权限说明+警告，导入/启用/禁用/版本切换/卸载）。
>   - 加载顺序（M2 当时）：`web/index.html` 在 `runtime-boot.js` 之后、`app.js` 之前依次加载 contract → zip → package-loader → library → directory → panel；M3 后在 directory 与 panel 之间加入 protocol → world-runtime-host → launch-service。旧 `web/plugins/*`（6 文件）和 index 旧 5 个标签已删除；`core/content/registry.js` 不再注入 `PluginEventPack`；`tools/schema_consistency.mjs` 只比 engine/build/designer 三处；`tools/test_screen_adaptation.mjs` 使用 `#isekai-extension-toggle`。
>   - `PluginLibrary` 行为：scope `local` / `remote:<guestId|displayName>`（hosted 未登录 `resolveScope` 返回 `null`，不落 guest 库）；安装默认**禁用**；同版本不同 hash 报 `PLUGIN_PACKAGE_CONFLICT`；新版本不自动切 activeVersion；`activate`/`enable(version)` 原子切换可回滚；`enable` 要求 manifest 声明的权限全部已授权（授权是声明的子集）；`uninstall(version?)` 保留其他版本；插件 storage 按 manifest quota（缺省 1 MiB）计量并拒绝超限；安装/启用/权限/storage 独立于存档，刷新与重开保持。
>   - `WorldDirectory` / UI：合并 core/content 与**已启用**插件世界；core/content 保持原版 2×2 布局，有插件世界时切换动态网格 + “插件”徽标；M2 历史实现曾让插件卡暂时禁用并由 `selectWorldNow` 拒绝，**M3 已把 runtime 条目改为 playable/available 并进入沙箱启动**；`randomCandidates` 只含可用/可随机条目；`app.js` 订阅目录变化后执行 `IsekaiUI.rerenderWorldScreen()` + `play.rebindWorldCards()`（M3 起为 `#screen-world` 委托绑定）+ `play.paintResume()`。
>   - 续玩诊断：`WorldDirectory.describeRun(run)` 对插件 run 分别给出 `PLUGIN_NOT_INSTALLED` / `PLUGIN_DISABLED` / `PLUGIN_VERSION_INCOMPATIBLE` / `PLUGIN_API_INCOMPATIBLE` / `SDK_VERSION_INCOMPATIBLE` / `PLUGIN_WORLD_NOT_FOUND`；M3 起 runtime 世界可按包恢复，data-only 世界报 `WORLD_UNAVAILABLE`（M4）。`paintResume` 可用时显示“继续上一世”，不可用时显示“插件世界不可用 + 原因”而不隐藏并打开扩展面板；core 未知世界仍按旧逻辑隐藏。
>   - 测试：fast 新增 `plugin-package-library`（`tools/test_plugin_package_library.mjs`，fake-indexeddb），full 新增 `extensions-browser`（`tools/test_extensions_browser.mjs`，真实 Chrome 面板 E2E）；夹具 `tools/lib/plugin-fixture.mjs`。`test_extension_contracts.mjs` 的旧测试正则已排除新的 `test_plugin_package_library.mjs`。

> **M3 已交付（2026-12-19）**
> - 新模块：`web/extensions/protocol.js`（WRP v2 信封/schema/command/summary/snapshot/字节上限纯校验器）、`world-runtime-host.js`（`SandboxWorldRuntime`）、`launch-service.js`（`IsekaiWorldLaunchService`）、`sdk/isekai-world-sdk.js`（SDK alpha）；加载顺序加入 contract → zip → package-loader → library → directory → protocol → world-runtime-host → launch-service → panel，示例通过 `examples/plugins/` 提供。
> - iframe 只使用 `sandbox="allow-scripts"`（opaque origin），srcdoc 依次加载同源 `isekai-engine-v1.js`、`isekai-world-sdk.js`、包内 runtime 文本和 `__boot(config)`；CSP `connect-src 'none'` 阻止沙箱直连网络。每条入站消息检查 `event.source === contentWindow`、`origin === "null"`、nonce/surface/channel/version/schema/大小/速率；握手 10s、请求 15s、checkpoint ack 15s；未知类型与伪造消息只记录并拒绝。
> - standard 复用 `#screen-play` / `#screen-death` 渲染 `StateView`；custom 进入 `#screen-plugin-world`，其返回主页、放弃确认、通知区和错误重试层全部位于宿主 chrome。iframe 不能覆盖宿主按钮或读取 parent DOM/Store/localStorage/IndexedDB（真实 Chrome 已断言）。
> - 启动：`selectWorldNow` 经 WorldDirectory 的 plugin entry 调 `preparePluginLaunch`；标准结果优先采用 result.snapshot，缺失才 `serialize()`，再 `markRun + flush` 确认。custom 通过 `run.checkpoint` 同一写链；同刻仅一笔在途，落盘失败回 `CHECKPOINT_REJECTED`，不假装成功。结束视图不保存快照，terminal/finish critical flush 后 recordLife 原子清 run。切换/退出/pagehide 均 dispose 并移除 iframe。
> - host services：storage/network/notify/metaSummary/talentPool/bondTalentIds 只放行 manifest 声明且用户授权的权限；未声明 `PLUGIN_PERMISSION_DENIED`，声明但未授权按配置报 denied/capability not granted；network 仅精确 HTTPS origin + GET/POST + body ≤256 KiB + response ≤1 MiB + timeout 10s + `credentials:'omit'` + `redirect:'error'` + Cookie 等头剥离。
> - SDK alpha：`defineWorld(localId, {flow:'standard'|'custom', ...})`；standard `init/onCommand/snapshot/dispose`，custom `start/restore/mount/getView/snapshot/dispose`；`ctx.run.update/checkpoint/finish/exit` 和 `ctx.host.storageGet/storageSet/request/notify/metaSummary/talentPool/bondTalentIds`。示例：`clockwork-standard`（自写状态机复用宿主 UI）与 `lantern-inn-custom`（沙箱自绘 DOM、主动 checkpoint/finish/home/give-up、权限自检）。Declarative `createEventFlow` 留 M4。
> - 测试：fast 新增 `plugin-world-runtime`（Node VM 环回，不依赖 Chrome）；full 新增 `plugin-world-browser`（导入 examples ZIP、两种 flow、刷新续玩、人生流水、禁用/卸载/重装、沙箱隔离）。`plugin-package-library` 与 `extensions-browser` 已从 M2 禁用态断言切到 M3 可进入/可续玩断言；data-only 世界仍明确提示 M4。
> - 契约修正：WRP envelope type pattern 允许 camelCase 段（否则冻结词汇中的 `host.metaSummary` / `host.talentPool` / `host.bondTalentIds` 被误拒），contract-check business 阶段现交叉核对完整 WRP 词表与非法形状。
> - 已知边界：`ui:slots` 仍未渲染（M5）；心跳/崩溃连续检测与逐跳 redirect 白名单仍属 M5；declarative data world 尚未接入（M4）；签名/商店/跨设备库同步不在 M3。

> **M4 已交付（2026-12-19）**
> - 新契约：`contracts/declarative-world.schema.json`与 valid样例；package-loader在 ZIP导入阶段执行世界语义校验，拒绝重复/未知事件 id、pid/jump/choice断链、无人生根、未声明 effects/gates key、属性资源冲突、HUD未知 key和超限文本。
> - SDK：`sdk.flow.createEventFlow()` / `defineDeclarativeWorld()`把对象事件表转换成同源内核紧凑行，在 opaque-origin iframe内运行官方 World/Session并输出标准 StateView；宿主不 eval/import JSON，不写入 `WORLD_DATA`，插件世界仍不进入 simulate/核心 digest。
> - UI流程：声明式 standard世界首次 start返回 setup；复用现有天赋→属性页，最终提交通过 `setup.submitAttrs`启动 Session。runtime/declarative/custom三种目录条目现在可共存并可续玩。
> - 示例：`examples/plugins/tidal-harbor-declarative/`是纯 JSON“潮汐港”，没有 runtime JS；覆盖自定义属性/资源/HUD、选项、jump、reason结局和包内天赋池。
> - 测试：fast新增 `declarative-world`（Node VM环回，7个 PASS块）；full新增 `declarative-world-browser`（真实 Chrome安装启用、标准 setup/play/checkpoint/reload resume/life record/clear run、沙箱无 author JS）。门禁实测 fast 40 selected **35 pass / 5 skip**；full 65 selected **60 pass / 5 skip**，三个核心行为摘要均未变。
> - 已知边界：UI slot渲染、心跳崩溃、逐跳 redirect白名单和升级回滚安全矩阵仍属 M5；经验雨/投票/完整元进度不会默认注入声明式世界。

> **M5 已交付（2026-12-19）**
> - 新模块：`web/extensions/slot-host.js`（`IsekaiSlotHost` / `SlotSurface`）与示例 `examples/plugins/lantern-inn-custom/ui/inn-corner.html`、`inn-sidebar.html`。宿主锚点：`home.panel`、`world.afterList`、`play.sidebar`、`death.afterSummary`；`web/index.html` 加载 `slot-host.js`，`app.js` 装配并在目录变化/屏幕切换时刷新可见性，`app-shell.js`/静态 HTML 保留锚点。
> - 槽位：仅 enabled 且授予 `ui:slots` 的插件贡献挂载；每个 `ui/*.html` 独立 `sandbox="allow-scripts"`（opaque origin）iframe；宿主生成 srcdoc，CSP 禁 fetch/XHR/嵌套框，允许包内内联小部件脚本/样式但只在沙箱内；SDK 自动完成 `runtime.init/ready`、`runtime.ping/pong`、`window.IsekaiSlot` bridge；`slot.metrics` 高度按 inline 80..480 / card 120..720 / drawer 160..900 夹取；`host.storage.*` 按 pluginId 隔离，支持 notify/受控 network；拒绝 checkpoint/finish 等运行态消息；失败只把该槽位降级为占位。
> - 心跳/崩溃：世界运行时与槽位均在 ready 后 2s 发 `runtime.ping`，连续 3 次无 `runtime.pong`/有效入站 → `RUNTIME_CRASHED`（隐藏页暂停计失）。槽位移除 iframe 并显示占位；世界运行时标记 `crashed`、立即拒绝在途请求、保留 iframe/已确认 run，play 显示宿主错误层与重试，不自动删 run。
> - 网络：`redirect:'error'` 严格不跟随重定向；3xx 同样 `PLUGIN_NETWORK_DENIED`；`credentials:'omit'`、危险头剥离、精确 origin/method、请求/响应大小、超时等原策略保留并新增 fast 断言（不引入逐跳手动跟随）。
> - 升级/回滚安全矩阵：`PluginLibrary.activate` 在启用态要求目标版本声明的权限已经授权，失败保持旧 activeVersion/enabled；`enable(pid,{version,permissions})` 一次性按目标版本校验授权；卸载当前版本后自动选择最高剩余版本时，若缺少所需权限则自动禁用而非带缺口运行。fast 测试覆盖安装不切换、未授权切换失败不改状态、重新授权、回滚、自动降级禁用、卸载非活动版本保留活动版本。
> - 终局恢复：core 结束前保存终局 run（`serializeTerminal` + `extras.finished/reason`，旧 run/摘要不受影响）；`recordLife` 失败时保留死亡页与可重试终局 run，`再次转生` 重试成功后才离开；插件 standard 终局也走同一结束流程并清理内存 `runSave`。Declarative 终局快照恢复保持 ended 视图与自定义结局 reason。
> - 安全/回归测试：新增 fast 门禁 `slot-host`（`tools/test_slot_host.mjs`）；`test_plugin_world_browser.mjs` 新增真实 Chrome `home.panel` 小部件渲染、锚点内几何、opaque-origin 隔离、宿主扩展面板遮挡、撤销 `ui:slots` 后小部件移除而世界/run 保留；`test_plugin_package_library.mjs` 新增升级/回滚矩阵；`test_declarative_world.mjs` 新增终局恢复。
> - 退役/文档：`docs/PLUGIN-EVENTPACK.md` 归档到 `docs/archive/PLUGIN-EVENTPACK.md` 并标注退役；README/INDEX/ARCHITECTURE/AGENTS/TESTING/PROJECT-OVERVIEW 与各引擎文档更新为 M0–M5 现行口径；旧 `web/plugins/*` 无实现/入口/测试残留。
> - 已知边界：`ui/*.html` 内联 JS 仍是作者代码（只允许在 opaque-origin iframe 运行）；签名/商店/跨设备插件库同步不在 M0–M5；网络代理是“拒绝一切重定向”的安全收紧，不是跟随重定向的白名单实现。

> **下一步（M5 已完成后的可选方向）**
> 无强制下一阶段。后续若要扩展生态，优先单独评审：插件签名/信任源、跨设备库同步、更多槽位或受控重定向跟随；不得重开旧 EventPack 或让第三方代码进入宿主主世界。

> **常用命令（在项目根执行）**
> ```powershell
> node tools/check.mjs --json          # fast（当前 41 步：36 pass / 5 skip）
> node tools/check.mjs --all --json    # 全量（当前 66 步：61 pass / 5 skip）
> node tools/test_plugin_package_library.mjs
> node tools/test_plugin_world_runtime.mjs
> node tools/test_plugin_world_browser.mjs
> node tools/test_declarative_world.mjs
> node tools/test_declarative_world_browser.mjs
> node tools/test_extensions_browser.mjs
> node tools/test_sdk_kernel.mjs
> node tools/build_sdk_kernel.mjs --check
> node tools/contract-check.mjs --all
> ```

---

## 历史交接（按时间倒序，仅供追溯）

> 过期状态以前面“2026-12-19 换会话交接”与 `docs/PLUGIN-WORLDS.md` 为准。

> **2026-12-18 最新交接（ADR-0124：插件持久化收口 —— EventPack / 源码 scope / 插件 storage）**
> - **EventPack 持久化 + 就绪门控**：`PluginManager` 将启用插件的规范化事件包存入 `plugin_state`（`isekai.plugin-manager` 记录的 `eventPack`，禁用/卸载/清包移除），`restore()` 在启动 host 前重新校验注册；`PluginEntry.packsReady` 在持久化包注册后 resolve，`play.js` 的 `selectWorld` / `resumeRun` 建 World 前等待它，刷新后即使插件代码延迟 `eventpack.set` 也不会丢插件事件/误清停在该事件上的 run。
> - **源码按账号/模式隔离 + manifest 校验**：`PluginSourceStore` 支持 scope（键 `scope:<encoded>:<pluginId>`）；`plugin-entry` 按 `remote:<guestId|displayName>` / `remote:unauthenticated` / `local` 解析；local 兼容旧裸键并下次写入清理，remote 不回落裸键。读取源码时与 `plugin_state` 已授权 manifest 规范化比对，不一致 `PLUGIN_MANIFEST_MISMATCH`，不启动 host。
> - **插件 storage 持久化**：`PluginHost` 支持 `initialStorage` 与先持久化后提交的 `onStorageChange`；`PluginManager` 将其写入 `plugin_state` 的 `storage`（非空才写）并串行化 `save()`；刷新/禁用后保留、卸载随记录删除；仍受 `storage.quotaBytes` 限制。
> - **验证**：`test_plugin_eventpack`（持久化恢复/`packsReady`/host storage/配额）、`test_plugin_manager`（storage 恢复、manifest 篡改拒绝）、`test_plugin_source`（alice/bob/local scope 隔离、旧裸键兼容）、`test_plugin_entry`（storage 跨刷新、local scope）、`test_plugin_eventpack_browser`（插件延迟 1.2s 时刷新后 `packsReady` 前事件已注入、禁用清持久化包）、`test_plugin_host`、`test_plugin_manager_ui` 均通过；`node tools/check.mjs --json` → **ok=true，32 pass / 5 skip**；`node tools/check.mjs --all --json` → **ok=true，58 pass / 5 skip**（skip 为缺 `source/*.apk` 的 reverse 步骤）。
> - **提交**：`297dbad` 已推送 `main`，CI run `50327595402` **success**。
> - **边界**：插件源码仍只在浏览器 IndexedDB（不同步/不入导出包）；旧版 hosted 裸键源码不自动迁移到 scope（防跨账号归属错误，需重装一次）；插件签名/崩溃隔离/`ui.register` 实际渲染/消息频率限制仍按 ADR-0063 未做。详见 `docs/decisions/ADR-0124-plugin-state-source-scope-and-storage.md`。

> **2026-12-18 最新交接（ADR-0123：插件与引擎 E1–E4 能力对齐，见 `docs/decisions/ADR-0123-plugin-engine-alignment.md`）**
> - **结论**：插件保持独立目录/沙箱/权限边界，不需要并入引擎或给插件开放机制注册；只需把引擎新增状态与属性解析口径同步到插件侧。
> - **`session.get`**：新增脱敏 `resources` 标量副本（E2 自定义资源；与 `attrs` 同样过滤非标量），不暴露定义/存档/账号/mechanicsState。
> - **EventPack 属性 key**：`event-pack.js` 对齐 `World` 解析顺序：`payload.attributes` → 可解析的 `payload.mechanics` 的 `mechanics.attrs` → 原版八维；`plugin-host.js` 处理 `eventpack.set` 前通过 `IsekaiMechanicsLoader.ensureForPayload(basePayload)` 尝试加载目标世界的 E3 机制脚本，加载失败时按回落规则校验。
> - **文档**：同步 `PLUGIN-EVENTPACK.md`、`web/plugins/README.md`，并修正 `ENGINE-MECHANICS.md`/`ENGINE-ATTRIBUTES.md`/`CONTENT-WORLDS.md`/`ARCHITECTURE.md` 中仍把 E3/E4 写成“待做”的说明。
> - **验证**：`node tools/check.mjs --json` → **ok=true，32 pass / 5 skip**；`test_plugin_eventpack`（新增 mechanics-only 属性世界与 Host 延迟加载机制用例）、`test_plugin_entry`（harness + real page，新增 `resources` 脱敏断言）、`test_plugin_eventpack_browser`、`test_plugin_host`、`test_plugin_manager`、`test_plugin_manager_ui` 均 PASS。
> - **未改（当时待拍板，三项均已由 ADR-0124 实现）**：① EventPack 持久化与续玩竞态；② 插件源码按账号隔离与 manifest 校验；③ 插件 `storage` 持久化。
> - **提交**：`d105d08` 已推送 `main`，CI run `50321016285` **success**。

> **2026-12-18 最新交接（CI 复核 + 本地全量门禁修复）**
> - **CI**：最新 `main`（`f5835ed`）的 `ci` 工作流已 **success**（Actions run `50300766438`）；`eb02624` 的 run 因随后提交被取消，以最新提交结果为准。
> - **本地资源**：按 `README.md` 从项目 relay 补回缺失的 165 个文件；`python tools/restore_assets.py --verify` → **204/204 ok**。此前因本机只有 15/204 资源而失败的两个浏览器测试（`test_restoration_play_ui.mjs`、`test_plugin_eventpack_browser.mjs`）在资源齐全后均 **PASS**。
> - **Chrome 158 测试兼容**：Chrome 158 + puppeteer-core 26 下 `handle.click({clickCount:3})` 不再触发 `textarea` 全选，导致 `event-designer-browser` 在编辑正文断言处失败；测试改为点击后 `el.select()` 再替换文本，并在 `docs/TESTING.md` 常见问题补充。产品行为未改。
> - **验证**：`node tools/check.mjs --all --json` → **ok=true，58 pass / 5 skip**（skip 为缺 `source/*.apk` 的 reverse 步骤）；`fast` 仍为 32 pass / 5 skip（ok=true）。
> - **改动**：`tools/test_event_designer_browser.mjs`、`docs/TESTING.md`、本交接；提交 `a477358` 已推送 `main`，CI run `50307522278` **success**。

> **2026-12-18 最新交接（ADR-0122：引擎扩展基础 + 性能整改，见 `docs/ENGINE-REMEDIATION-2026-12-18.md`）**
> - **性能（行为不变）**：`Rec` 构造期预解析不可变字段（解析数组/分支区间/jump id/标量），`Session` 缓存 `_hooks` 无钩子直接走 `base*`，空 `gates/effects` 跳过查询；第二轮 `pickFatherEvent`/`pickJumpTarget`/`proceed` 内联 fast path + `World.poolOf` 缓存；headless 1000 局实测 `magic` 0.75→0.12 ms/局（约 6.2×）、`xiuxian` 5.4→0.49 ms/局（约 11×）。
> - **结构（持续扩展世界/机制/插件）**：新增 `tools/schema_consistency.mjs`（由 `test_core_equivalence.mjs` 调用，不改门禁步数）比对 engine `F` / `build_web_data.py` / `event-pack.js` / `designer-core.js` 的事件列与旧八维 key；`Rec.row` 明确为构造后只读快照，`test_restoration_m2.mjs` 改为重建 payload/Rec 而非改 row。
> - **运行态收口**：`Session.toRunState(worldKey, rootId)` / `restoreRunState(run)` 成为 `activeRun` 整包约定，`AppRunState.buildRun/restoreSession` 改为委托；新增 `Session.mechanicsState`（可 JSON 序列化）随 `activeRun.extras.mechanicsState` 持久化（空则省略，默认世界/旧存档 JSON 结构不变）；`contracts/save-snapshot.schema.json` 允许该可选字段。`Session.start()` 重置、`restore()` 恢复/旧 run 回落 `{}`。
> - **校验复用 / 回归**：`mechanics-loader.js` 导出 `verifyRegistered`，`tools/simulate.mjs` 复用同一 loader 的白名单/版本校验；`test_core_equivalence.mjs` 新增 `EXPECTED_XIUXIAN_DIGEST = 036b51e2…`（40 seeds），原 `EXPECTED_ENGINE_DIGEST = 61a4dd4c…`、`EXPECTED_META_DIGEST = b2ff63d9…` 不变。
> - **验证**：`test_core_equivalence`、`test_restoration_m2`、`test_engine_mechanics`、`test_engine_attributes`、`test_app_flow`、`test_mechanics_script`、`test_plugin_eventpack`、`simulate 60`、`contract-check --all`、`e2e_local` 均 PASS。本机 `test_restoration_play_ui` / `test_plugin_eventpack_browser` 整改前后同因（选项几何断言 / 资源 404 控制台断言）失败，与本次无关（本机 `web/assets` 仅 15/204 个清单文件，缺 177 个素材）。新增 `.gitattributes` 固定 `web/data/*.js` 为 LF，`content-world` 已 PASS；本机 fast gate `check.mjs --json` **ok=true，32 pass / 5 skip**（skip 为缺 `source/*.apk` 的 reverse 步骤）。
> - **已提交并推送**：`eb02624` 已推到 `dxingkongzhixia/Otherworld-Reincarnation-Simulator-Web` `main`；本交接记录随后单独提交。下一步可查看 `eb02624` CI 的 `fast-gate` 结果。P2 项（拆分 `engine-core.js`、多机制叠加、`pickFatherEvent` 年份索引）按报告明确不做。

> **2026-12-18 最新交接（ADR-0121：天赋页底部按钮按贴图原生像素显示，修复模糊）：**
> - **GitHub 同步**：内容世界 + E1–E4 + 事件设计器 + 按钮修复已推送 `dxingkongzhixia/Otherworld-Reincarnation-Simulator-Web` `main`：功能 commit `e45c310e`，CI 修复 commit `91855a71`（build_web_data 统一 LF 换行 + content-world 测试只强制 committed JS）；CI `fast-gate` 与 `embedded-python-windows` 均 success。
> - 用户反馈天赋选择页底部按钮（获取所有天赋/刷新天赋/分配属性）发糊：贴图仅 330×68（Talent_btn/HaveAllTalent_is）与 262×68（isAttribute/unAttribute），CSS 却按参考布局 470×102 与 393×102 放大约 1.42–1.5 倍。
> - `web/style.css`：`#screen-talents .play-footer` 最大宽 960→680px，顶部按钮 `aspect-ratio:330/68`（桌面 330×68 原生 1:1），提交按钮 `min(262px,41%)` + 262/68（原生 262×68）；窄屏等比缩小。不改贴图/资源清单/其他页面（`UI-SPEC.md` 为生成的 APK 参考布局文档，保持原样）。
> - `tools/test_screen_adaptation.mjs` 更新按钮比例/原生尺寸断言；`screen-adaptation` 146/146 通过；文档 `docs/decisions/ADR-0121-talent-buttons-native-size.md`；fast 37 / full 63 保持通过。

> **2026-12-18 交接（ADR-0120：事件设计器按归属年龄/支线剧情分组，修复 0 岁 2800+ 条）：**
> - 用户指出修仙 0 岁 2870 条不对：原版 `years=0` 的 2867 条非根事件是 jump/yes/no 支线（真年龄随来源），魔幻还有 159 个独立剧情根（`years=0`）整棵支线树。
> - `DesignerCore.effectiveAges(events, {defaultRootId})` 解析归属：`years>0` 用自身；默认主根 0 岁；非默认根整树 `branch`；非根 `years=0` 继承父链/入边来源年龄，断链无来源归 `branch`（防环/深度 40/memo）。UI 分组、节点年龄徽标、选中/AI/新增自动切组按归属显示，`branch` 显示「支线剧情」排最后；原版 `years` 字段/引擎/overlay 不变。
> - 实测：修仙 0 岁 2870→1、支线剧情 31、800 岁 86；魔幻 0 岁 5318→1、支线剧情 5317（159 独立根树）。`test_designer_core.mjs` 覆盖父链/来源/独立根/断链；fast 37 / full 63 保持通过。文档 `docs/decisions/ADR-0120-designer-effective-age-grouping.md`。

> **2026-12-18 交接（ADR-0119：事件设计器清晰缩放 —— CSS zoom 替代 transform:scale）：**
> - 用户反馈拖动/缩放后模糊：画布改为外层 `#d-world-view` 整数像素 `left/top` 平移 + 内层 `#d-world-layer` CSS `zoom`（浏览器按目标比例重栅格化文本/SVG），去掉 `will-change: transform`；不支持 `zoom` 的旧浏览器回退 `transform: scale()`。
> - 浏览器 E2E 增加断言（放大后 layer.style.zoom > 1、layer/view transform 为 none、view.left 为 px）；实测 219% 节点文字与连线清晰。文档 `docs/decisions/ADR-0119-designer-crisp-zoom.md`。

> **2026-12-18 交接（ADR-0118：事件设计器舒适主题 + 可读字号 + 局部图紧凑布局）：**
> - 用户反馈颜色难受、字体太小：`designer.css` 重写为低饱和墨紫夜色底（`#17151f/#211e2e`）+ 柔和暖金（`#e3b873`）+ 亮文本（`#f1eee7`），去掉发光/模糊/高对比边框；基础字号 15px，节点正文 15px（节点 276×118）、列表 14px、输入框 15px、标签页 15px、折叠标题 14px、提示 13px。
> - 大世界局部邻域减负：子/兄弟默认 6、「显示更多 (+4)」、入边引用最多 4；`autoLayout` 新增 `{maxDepth}`（局部图 maxDepth=2 最多 3 列，列 308/行 144）；`fitView` 缩放 88%–100%，不缩小到看不清，聚焦变化自动 fitView / 保持聚焦居中。实测修仙 `#2500407` 9 节点在 1920 宽下 100% 完整显示、无裁切。
> - 测试：`test_event_designer_browser.mjs` 增加字号/新背景色断言；`test_designer_core.mjs` 覆盖 maxDepth 布局；fast 37 / full 63 保持通过。文档 `docs/decisions/ADR-0118-designer-comfortable-theme-and-typography.md`、`docs/EVENT-DESIGNER.md`。

> **2026-12-18 交接（ADR-0117：事件设计器减负 + 按岁展示 + AI 助手）：**
> - **减负**：左侧事件库按 `years` 分组折叠，默认只展开选中事件所在年龄组且组内只渲染前 8 条（「显示更多」每次 +12，不一次性全显示）；大世界节点图局部邻域子节点 28→8（画布「显示更多 (+8)」），autoLayout 每列最多 5 行换列、fit 最大缩放 98%；右侧检查器只常驻正文+年龄/权重，选项/属性/高级字段收进默认折叠的 `<details class="d-fold">`（summary 摘要 + 展开全部）；`weight<1` 保留事件降为 `info` 不进问题计数/节点告警/筛选（魔幻问题 2142→10）；紧凑统计条/列表/节点样式。
> - **AI 助手（本地语义解析，无外部模型/联网）**：`designer-core.js` 新增 `parseAiSearch/aiSearchEvents/planAiEvent`；顶栏「✦ AI」(Ctrl+K) 与检查器「✦ AI 添加」：AI 检索支持自然语言 id/年龄/作者/权重/属性资源效果/门槛/标志/关键词并点击结果跳转；AI 添加接手以选中事件为父事件解析年龄/选项/jump/属性资源效果/正文，先生成草稿预览（含警告），确认后才写入并进撤销历史；不联网、不直接写库、不绕过 overlay 构建校验。
> - **修仙世界显示修复**：局部邻域加入同组兄弟与入边引用（父事件缺失的原版断链事件如 #2500407 现在显示同组兄弟 + 指回支线的 #2500400），图例提示「父事件缺失 · 同组 8/67」；聚焦变化自动 fitView 保证可见节点全在视口；年龄组窗口自动居中到选中事件并滚动可见；原版基线异常（修仙 101 孤儿 pid / 魔幻空正文等）与 `weight<1` 统一降级为 info，初始问题徽标从 107/2142 降为 0，检查页折叠显示原版提示。\n> - **测试**：扩展 `test_designer_core.mjs`（AI 解析/门槛/警告/多列布局）与 `test_event_designer_browser.mjs`（按岁分组默认单组/8 条、折叠检查器按需展开、AI 检索/添加确认、AI 事件 overlay round-trip）；门禁仍 fast 37 / full 63。文档见 `docs/decisions/ADR-0117-designer-declutter-and-ai-assistant.md`、`docs/EVENT-DESIGNER.md`。

> **2026-12-18 交接（ADR-0116：事件设计器 Event Studio + 服务器管理员 Key 门）：**
> - **入口**：独立 `web/designer.html`（经典脚本 + IIFE，无构建/ESM/CDN）；本地一键启动主界面 `.home-tools` 新增 `#btn-designer`「事件设计器」入口直接进入；服务器模式（非 loopback / `?store=remote` / `?hosted=1`）显示管理员 Key 门，经 `POST /api/v1/admin/designer/verify` 校验，Key 仅存 `sessionStorage`，右上角可「锁定」。
> - **管理员 Key**：`server/api_v1.py` 新增 `--designer-key` / `ISEKAI_DESIGNER_KEY`（`deploy/api.env.example` 注释模板），`Api.verify_designer_key` 常量时间比较；未配置 503、错误 403、Origin 守卫、20/min 限流、审计 `designer_verify`；`hosted-policy` 已覆盖单测与真实 loopback HTTP 路由。
> - **设计器核心/界面**：新增 `web/designer-core.js`（紧凑行↔可读事件、overlay diff/apply、choice、nextEventId 9,000,000+、lint、autoLayout、preview payload）与 `designer.js` / `designer.css` / `designer.html`：三栏布局（事件库/节点图/属性-检查-导出）、深紫暗金主题；大世界（>350 事件）局部邻域 + 搜索跳转、小世界全图；节点拖拽/平移/缩放/自动布局/小地图；八维与 E2 属性/资源编辑、选项/跳转、实时校验、撤销重做（1.4s 同字段合并）、真实引擎 `World/Session` 试玩、localStorage 草稿自动恢复、overlay 下载/复制/导入/重置基线。
> - **测试/文档**：新增 fast `event-designer`（`tools/test_designer_core.mjs`）与 full browser `event-designer-browser`（`tools/test_event_designer_browser.mjs`：真实浏览器编辑/新增/校验/撤销/拖拽/试玩/草稿/导出经 `build_web_data.py` round-trip/Key 门/主界面入口）；新增 `docs/EVENT-DESIGNER.md`、`docs/decisions/ADR-0116-event-designer.md`；`fast 37/37`、`full 63/63`。

> **2026-12-18 交接（ADR-0115：插件 E4 声明式 EventPack 受控事件注入）：**
> - **权限/协议**：manifest 新增权限 `content:events`（`contracts/plugin-manifest.schema.json`、`PluginHost.PERMISSIONS`、`plugin-entry` 权限说明/确认警告）；sandbox 插件通过 `request('eventpack.set', pack)` / `request('eventpack.clear', {})` 注册/清除，未授权 `PERMISSION_DENIED`；`PluginHost.stop()`（禁用/卸载）自动清包。
> - **EventPack v1**：`web/plugins/event-pack.js`（`window.PluginEventPack`）实现 `isekai-eventpack` v1（`{format,version:1,world,add}`，add-only，无 patch/remove/钩子/脚本/根事件）；新增事件 `id` 必须 `900000000–999999999`、`pid` 必须指向基础已有事件或同包新增事件、不得与基础/其他启用插件冲突、E2 effects/gates key 必须已声明；单包 ≤100 事件/≤256 KiB/content ≤4000 字符；同插件再次 set 覆盖自己，失败不改旧包。
> - **注入/生命周期**：`registry.js` 新增 `rawPayload(id)`，`payload(id)` 在有生效插件包时返回合并事件行的浅拷贝（无包返回原对象；base payload 不变）；应用下次选择世界/续玩构建 `World` 时生效，不写存档 schema；刷新后插件 autoResume 重新注册；禁用/卸载后新 `World` 不再注入；存档停在已移除插件事件时续玩走既有失败清理路径。
> - **测试**：新增 fast `plugin-eventpack`（`tools/test_plugin_eventpack.mjs`）与 full browser `plugin-eventpack-browser`（`tools/test_plugin_eventpack_browser.mjs`：真实 index + sandbox iframe 插件、确认框权限说明、注入/合并、无权限拒绝、真实魔幻世界含插件事件、刷新 re-inject、禁用移除）；`fast 36/36`、`full 61/61`。文档见 `docs/PLUGIN-EVENTPACK.md`、`docs/decisions/ADR-0115-plugin-eventpack.md`。
> - **收尾**：E1–E4 引擎/插件路线已齐；已推送 GitHub `main`（`91855a71`，CI fast-gate + embedded-python-windows success；详见顶部最新交接）。

> **2026-12-18 交接（ADR-0114：引擎 E3 机制脚本加载与版本/权限边界）：**
> - **世界包绑定**：`mechanics` 对象新增可选 `script`（仅 `^mechanics/[a-z0-9][a-z0-9_-]{0,63}\.js$`，文件在 `web/mechanics/`）与 `minVersion`（正整数默认 1）；构建校验并透传 payload/`__WORLDS__`，内置世界字节不变。
> - **加载器**：新增 `web/core/engine/mechanics-loader.js`（`index.html` 在 `engine-entry.js` 后加载）→ `window.IsekaiMechanicsLoader`：`isValidScriptPath/scriptForPayload/scriptForWorld/ensureForPayload/ensureForWorld/preloadAll`；白名单 `<script src>` 加载、已注册跳过、onload 校验注册 id 与 `minVersion`、同脚本复用 Promise、失败清缓存移除节点可重试，错误码 `MECHANICS_SCRIPT_INVALID/ID_REQUIRED/VERSION_MISMATCH/NOT_REGISTERED/SCRIPT_LOAD_FAILED/SCRIPT_NO_DOM`。
> - **应用/模拟器**：`play.js` 的 `selectWorld` / `resumeRun` 先 `await ensureMechanicsLoaded(payload)` 再 `new World`（选择序号防过期异步覆盖，失败输出 `[app] mechanics load failed: ...` 并中止）；`tools/simulate.mjs` 在 `new World` 前按同一白名单读取执行脚本并校验 id/minVersion。
> - **权限边界**：`web/mechanics/*.js` 是随 `web/` 分发的一方可信源码（页面全局权限），按源码审查；不加载远程 URL、不 eval 内容 JSON；插件沙箱与 manifest 权限不变，插件不能注册机制（EventPack/受控声明式扩展留 E4）。
> - **测试**：新增 fast `mechanics-script`（`tools/test_mechanics_script.mjs`）；`test_content_world.py` 覆盖 script/minVersion 透传与非法路径矩阵；`test_content_world_browser.mjs` 合成 `demo` 世界通过加载器请求一次脚本、注册 version=2 机制、世界 config 覆盖默认 config、钩子修改资源并返回自定义文案；`fast 35/35`、`full 59/59`。文档见 `docs/ENGINE-SCRIPTS.md`、`docs/decisions/ADR-0114-engine-mechanism-scripts.md`。
> - **下一步**：E4 插件 EventPack / 沙箱内受控声明式机制/事件注入（权限确认、ID 保留段、冲突/卸载/存档兼容）。

> **2026-12-18 交接（ADR-0113：引擎 E2 数据驱动属性/资源/HUD）：**
> - **世界包 schema**：可选 `attributes`（`{key,label,initial?,min?,max?}` 数组，任意唯一 key，省略默认八维）、`resources`（同构，key 不能与属性重名）、`property`（`{points, attrs:[{attr, metaKey?}]}`，省略时按已声明旧四维或前≤4 属性推导）、`hud`（`{attrs?, resources?}` 子集/重排）；`build_web_data.py` 严格校验并仅声明时写入 payload 与 `__WORLDS__`，内置世界字节不变。
> - **事件通用字段**：`effects` / `resourceEffects`（key→int，资源/属性增减，内核八维旧字段叠加）、`gates` / `resourceGates`（`{min?,max?}`，min 含边界、max 排他，与旧 `isX/lessX` 同时生效）；紧凑行仅事件含扩展字段时追加 45..48 列（历史行保持 45 列）。构建校验结构（含原始数组事件）与引用 key 必须已声明。
> - **引擎/存档**：`World` 暴露 `attributes/attrKeys/resources/resourceKeys/property/hud`；`Session` 按 `initial` 初始化并钳制 `attrs/resources`，支持 `addAttrByKey/addResourceByKey/getResource/snapshotResources`；变化文案追加 `资源 ...` 段；`toSaveData()` 仅含自定义属性 key/资源的世界追加 `attrs/resources`，`restore()` 兼容旧存档回退 `initial`；`EXPECTED_ENGINE_DIGEST` 未变。
> - **页面**：`play.js` 属性页（行/基础值/随机分配/开局叠加）与 HUD 按 `world.property.slots` / `world.hud` / `session.attrDefs/resourceDefs` 读取；`attrs-screen.js` / `play-screen.js` 支持通用槽位与资源格（`is-generic` 隐藏缺省图标）；旧世界仍是四维行 key 与原 8 格 HUD。天赋加载器对自定义属性世界保留同名数值字段（旧八维字段不变，仍按原版不直接加属性）。
> - **测试**：新增 fast `engine-attributes`（`tools/test_engine_attributes.mjs`）；`test_content_world.py` 覆盖 E2 透传/扩展列/非法矩阵；`test_content_world_browser.mjs` 合成 `demo` 世界升级为自定义属性/资源/属性页/HUD 浏览器断言；`fast 34/34`、`full 58/58`。文档见 `docs/ENGINE-ATTRIBUTES.md`、`docs/decisions/ADR-0113-data-driven-attributes-resources-hud.md`。
> - **下一步**：E3 机制型世界脚本/插件加载与权限边界；E4 插件 EventPack 注入。

> **2026-12-18 交接（ADR-0112：引擎 E1 内核接口化 —— Mechanics 注册表 / 属性定义 / 钩子层）：**
> - **机制注册表**：`web/core/engine/engine-core.js` 内置不可替换的 `base` 机制；`window.IsekaiCore` 暴露 `Mechanics` 命名空间与 `registerMechanics(id, {version?, description?, attrs?, config?, hooks?}, {replace?})` / `getMechanics` / `listMechanics` / `unregisterMechanics` / `resolveMechanicsSpec`；id 规则 `^[a-z0-9][a-z0-9_-]{0,63}$`，未知钩子名/非函数钩子/非法 attrs 直接抛错。
> - **钩子**：判定/取值型 `canUse` / `branchYearOk` / `describeDelta` / `isEnd`（返回非空覆盖；`undefined` 回落记忆化 `base()`；`branchYearOk` 覆盖不消耗 RNG）；替换型 `applyEvent` / `yearChange`（需显式调用 `base()` 保留默认）；通知型 `onStart` / `onEnter` / `onChoose` / `onFinish` / `onRestore`；`ctx = {session, world, mechanics, config}`，配置=机制默认+世界 `mechanics.config` 合并。E1 的 `attrs` 仅允许重排/改 8 个内核 key 的显示名（自定义属性属 E2）。
> - **世界包**：可选 `mechanics: "id"` 或 `{id, config}`；`build_web_data.py` 校验并写入 payload 的 `payload.mechanics` 与 `__WORLDS__` 元数据；未声明时 `magic.js`/`xiuxian.js`/`talents.js`/`worlds.js` 仍字节一致。内联定义对象（含 hooks）仅运行期有效；未知机制在 `new World(payload)` 显式抛错。
> - **兼容**：无 `mechanics` 的世界走 `base`，`EXPECTED_ENGINE_DIGEST` 未变（`61a4dd4c…`）；`Rec` 新增 `deltaByKey/isForByKey/lessForByKey`，原下标方法保留。
> - **测试**：新增 fast `engine-mechanics`（`tools/test_engine_mechanics.mjs`）；`test_content_world.py` 增加世界包 `mechanics` 校验与透传断言；`fast 33/33`、`full 57/57`。文档见 `docs/ENGINE-MECHANICS.md`、`docs/decisions/ADR-0112-engine-mechanics-interface.md`。
> - **下一步**：E2 数据驱动自定义属性/资源/HUD；E3 机制脚本/插件加载与权限边界；E4 插件 EventPack 注入。

> **2026-12-18 交接（ADR-0111：内容型新世界 —— World Pack / Overlay / 数据驱动世界注册表）：**
> - **世界包**：新增 `content/worlds/*.json`（内置 `magic/xiuxian/city` 已迁移为世界包）、`content/events/*.json`（原始数组或 `isekai-events-overlay` v1：`remove→add→patch`）、可选 `content/talents/*.json`；改完运行 `python tools/build_web_data.py data web/data`。新世界无需改 JS/Python 引擎或 `index.html`。
> - **构建/运行期**：`build_web_data.py` 输出 `web/data/worlds.js`（`window.__WORLDS__` 注册表 + 新世界内嵌 payload；`magic.js`/`xiuxian.js`/`talents.js` 无 overlay 时字节不变）；`web/core/content/registry.js`（`window.IsekaiContent`）驱动世界选择（额外世界自动切动态网格布局）、`defaultRootId`、随机候选、BGM（`audio.bgmKey`/`audio.bgm` 注册/回落 home）、WorldCut（`theme.worldCut`）、主题 CSS 变量；新世界通用游玩主题回退 `fantasy_bg/fantBg/fantasy_content` + 通用 HUD 图标。
> - **存储**：`tools/store_server.py`（hosted `api_v1.py` 复用）世界 id 校验改为 `^[a-z0-9][a-z0-9_-]{0,63}$`，新世界 `activeRun`/投票/人生流水不再 400；v6 Schema 无变更；v5→v6 旧投票迁移仍只导历史三世界。
> - **模拟器**：`tools/simulate.mjs` 自动加载 `worlds.js` 并模拟所有可玩世界（magic/xiuxian 保持输出顺序）。
> - **测试**：新增 fast `content-world`（`tools/test_content_world.py`）与 full browser `content-world-browser`（`tools/test_content_world_browser.mjs`，合成 `demo` 世界走通动态世界卡→新世界游玩）；`fast 32/32`、`full 56/56`。文档见 `docs/CONTENT-WORLDS.md`、`docs/decisions/ADR-0111-world-pack-and-content-registry.md`。
> - **未做**：机制型新世界（新属性/新事件机制，需要引擎显式升级）、插件事件注入（EventPack）、世界专属原版级皮肤。

> **2026-12-18 交接（ADR-0110：天赋选择页按 APK `TalentPage` 还原）：**
> - **页面**：单行 `名称(描述)` 卡片；`weight → rarity = clamp(weight, 0, 3)` 对应 `Border_1..4`（银蓝菱形 / 青绿星 / 紫格菱形 / 橙红皇冠）；选中 `Border_selsected` + 白字；未选中 rarity 0/1 黑字、2/3 白字（`TalentController.refresh_views` @ `0xA9A22C`）；`TalentData.get_display_name` = `name(content)`（`0xA7CFD0`），`get_rarity` @ `0xA7D05C`；文字居中 BestFit（`render_list` @ `0xA998A4`）。
> - **按钮/布局**：左「获取所有天赋」`HaveAllTalent_is.png`、右「刷新天赋」`Talent_btn.png`+`Shua/Xin/Tian/Fu`、下方居中「分配属性」`isAttribute.png`（禁用 `unAttribute.png`）；返回改为左上角 `ReturnUpBtn.png`；手机单列、桌面两列单行卡（保持一屏内）；ART 模式隐藏网页额外状态行（节点保留 aria-live）；无 Preact 回退同步更新。
> - **资源**：`Border_2.png` / `Border_4.png` 纳入 `tools/ui_textures.py`（155→157）、`web/assets/`、`resource-manifest.json`（202→204）、`docs/UI-SPEC.md`。relay 已补传 `Border_2.png` / `Border_4.png` 与新的 `resource-manifest.json`，204 个文件全部镜像；本地 `--verify` 与 `--from-apk` 通过。
> - **截图差异**：用户截图中的「锁定卡（白发立绘+挂锁）」与「刷新天赋(剩余 N 次)」不在本 APK v0.1.0 的贴图/代码里（`sharedassets0` 无挂锁贴图，`TalentItemView` 仅 data/border/label，metadata 无“锁定”），需截图对应的新版 APK 再挖。
> - **测试**：`test_screen_adaptation` 137→**146/146 PASS**（新增稀有度/黑白字色/按钮布局/返回/选中态断言），`test_m4_ui` 155→157，`fast 31/31`、`full 54/54` 通过；详见 `docs/decisions/ADR-0110-talent-page-apk-rarity-cards.md`。

> **2026-12-18 交接（ADR-0109：只保留本地一键启动 + 服务器两种模式，并内置 Windows/Linux Python 运行库）：**
> - **两模式**：`local`（本地 `start-local.bat` / `start-local.sh` → `tools/serve.py` → `LocalSqliteStore` 同源 RPC，默认 `127.0.0.1:8787`，数据 `saves/isekai-v5.db` 文件名沿用但 schema v6）与 `remote`（hosted `server/api_v1.py`，页面 `?store=remote` → `RemoteSqliteStore` + 登录浮层，Caddy `/` 重定向）。`web/runtime/store-default.js` 仅 `?store=remote` 返回 remote，其余 local；不再读写 `isekai.store.mode`。
> - **删除**：`BrowserSqliteStore`、`sqlite-core.js`、`schema-v6.js`、`fallback-store-port.js`、`web/vendor/sql.js/`、`tools/test_browser_entry.mjs`、`tools/e2e_browser.mjs`、`tools/test_fallback_mode.mjs`；`web/index.html` 不再加载这些脚本。browser 模式旧 IndexedDB 存档按用户决定直接放弃（不迁移）。
> - **失败/未登录状态**：local 断连显示 `#boot-error` 重试层（不再静默回退）；remote 无会话提示时停在 `RemoteSqliteStore`(closed) + 登录浮层，不发 401、不再有“先用本地”按钮；`StoreCompatAdapter.suspended` 阻止初始化期间 `Meta.save()`/插件恢复自动打开远程 store；登录/绑定后重载解除。
> - **内置 Python**：`vendor/python/windows-x64/python-runtime.zip`（11.4 MB，官方 3.12.10 embeddable + argon2-cffi 离线包）与 `vendor/python/linux-x64/python-runtime.tar.gz`（30.5 MB，python-build-standalone 3.12.16 stripped + argon2-cffi 离线包），`runtime-manifest.json` 记录 id/sha256/bytes；`tools/embedded-python.ps1` / `.sh` 首启校验并解压到 `.runtime/python/<platform>`（systemd 用 `ISEKAI_RUNTIME_ROOT=/var/lib/isekai/runtime`，`.runtime/` 已 ignore）。
> - **启动器**：`start-local.bat` / `start-local.sh` 优先系统 Python 3.8+，没有则自动调用内置运行库；`deploy/run-hosted.sh` 优先 `.venv`，否则内置 Linux Python 运行 `server/api_v1.py`；`deploy/isekai-api.service` 改为 `/bin/sh /opt/isekai/deploy/run-hosted.sh ...` + `Environment=ISEKAI_RUNTIME_ROOT=/var/lib/isekai/runtime`；`deploy/Caddyfile.example` 根路径 `redir / /index.html?store=remote 302`。
> - **讨论定稿补充**：`file://` 立即显示 `#file-blocked` 静态指引（不加载 app/Store、不发请求；`?localBase=` 与 `?store=remote&remoteBase=` 保留为内部测试钩子）；本地启动探测系统 Python 需同时满足 ≥3.8 且可 `import sqlite3`，`serve.py` 遇端口占用（默认 `127.0.0.1:8787`）明确报错退出并提示 `--port`，macOS 无系统 Python 给安装提示；`.runtime` 不可写时提示设 `ISEKAI_RUNTIME_ROOT`；`.github/workflows/ci.yml` 新增 `embedded-python-windows` job 真实验证 Windows 运行库与 `start-local.bat` 强制内置路径。
> - **测试**：浏览器 UI 测试改用 `tools/lib/test-local-store.mjs` 启动临时 `store_server.py` + `?localBase=` 走真实 local 模式（不再用 `?store=browser`）；`test_store_ports` 只测 local，`test_runtime` 用临时 local store，`test_local_entry` 验 `file://` 静态指引 + HTTP 断连错误层，`test_remote_entry` 验未登录停在 remote closed + 登录浮层；新增 fast 步骤 `tools/test_embedded_python.py`（manifest/压缩包校验 + 当前平台真实解压 import sqlite3/argon2 + Windows `start-local.bat` 强制内置路径）。`tools/check.mjs --all` 已移除 `e2e-browser`/`fallback-mode`/`browser-entry` 步骤。
> - 详细决策见 `docs/decisions/ADR-0109-two-modes-and-embedded-python.md`（含“讨论定稿细节”一节）；运行库说明见 `vendor/python/README.md`。

> **2026-12-18 交接（ADR-0108：事件投票独立关系表 + hosted 跨用户统计/每设备一票，Schema v6；三模式口径中的 browser/local/remote 已由 ADR-0109 收敛为 local/remote）：**
> - **Schema v6**：`db/schema-v6.sql`（生成 `web/adapters/store/schema-v6.js`）成为唯一游戏 Schema；在 v5 的 `save_state.data_json` + `lives`/`life_events`/`save_revisions` 基础上新增 `event_votes(voter_key, world, event_id, value, updated_at)`（PK 为三者，value ±1; 取消即删行）与 `event_stats(world, event_id, like_delta, dislike_delta, updated_at)`（只存增量，页面显示=静态基数+delta）。`db/schema-v5.sql` / `schema-v5.js` 已移除，v5 DDL 仅留在 `tools/fixtures/schema-v5.sql` 供迁移测试。
> - **v5→v6 自动迁移**：`sqlite-core.js` / `store_server.py` / `api_v1.py` 首次打开 v5 库时补齐两表，把每个 profile JSON 的 `profile.eventVotes` 搬进 `event_votes` 并汇总 `event_stats`，然后从 JSON 删除 `eventVotes`；Browser 打开迁移后会立即写回 IndexedDB。v4 及更早仍拒绝（`MIGRATION_REQUIRED`）。`formatVersion` / `schema_version` 均升到 **6**；备份/恢复脚本校验 6；`hosted_healthcheck.py` 默认期望 schema 6；contracts 样例同步 6。
> - **投票语义**：`Meta.data.eventVotes` 与 `Meta.toggleEventVote/getEventVote/eventVoteCounts` 已删除，`EXPECTED_META_DIGEST` 更新为 `b2ff63d9dbbb2a7623f055dda1082184189074ba8ad74e9150d72cb149beb170`。前端新服务 `web/app/event-votes.js`（`window.EventVotes`）批量拉 stats、乐观更新、失败回滚、按事件串行提交；`AuthorBar` 与无 Preact 回退均接它。`StoreCompat` facade 暴露 `getEventStats(world, ids)` / `setEventVote(world, eventId, value)`，底层三个适配器接收 `{world,eventIds}` / `{world,eventId,value}` 对象。
> - **三种模式口径**：`browser`/`file://` 用 `voter_key='profile:<profileId>'`（本机 SQLite 内聚合）；`local` 同样按本地 profile；`?store=remote` 的 hosted `voter_key='ip:'+sha256(规范化IP)`，所以**同一 IP 的所有账号共享一票**，不同 IP 各一票，`event_stats` 在 hosted SQLite 中跨账号聚合。投票不 bump `profiles.revision`；hosted export bundle 只导出账号存档，不带全局 `event_votes`/`event_stats`。
> - **hosted 真实 IP**：新增 `--trusted-proxy <IP/CIDR,...>`；仅当 TCP peer 在列表内时，投票 voter key 才读取 `X-Forwarded-For`（从右向左跳过受信代理；auth/ip-allowlist/限流仍只看 TCP peer，未改变 ADR-0058/0064 边界）。Caddy 反代默认从回环连接并设置 XFF，`deploy/isekai-api.service` 已加 `--trusted-proxy 127.0.0.1/32,::1/128`。不配该项时 hosted 投票按 TCP peer IP 计（本机测试会全部落 127.0.0.1）。
> - **测试**：fast gate 30/30；`test_store_ports`（Browser/Local 投票 CRUD/幂等/取消、导出导入、v5→v6 迁移）、`test_store_compat` facade、`test_hosted_policy` trusted-proxy 逻辑、`test_remote_store` 适配器、`test_browser_entry`、`test_local_entry`、`test_remote_entry`、`test_hosted_browser`、`e2e_browser/local`、`test_export_import`、`test_restoration_play_ui`、`test_api_v1` 均 PASS；新增 `node tools/test_hosted_votes.mjs`（跨账号/IP 聚合、幂等、切换/取消、XFF 右侧解析、导出隔离、DB 内无原始 IP）已加入全量门禁。
> - **文件名兼容**：IndexedDB 库名仍为 `isekai-wasm-v5`、本地默认库仍为 `saves/isekai-v5.db`（内部 schema 自动迁移到 v6，避免丢 v5 存档）；文档提到这些名字时以实际文件名为准。
> - 资源/manifest/relay 无变化；本次只改代码、Schema、部署模板、测试与文档。详细决策见 `docs/decisions/ADR-0108-event-votes-relational-and-ip-limit.md`。

> **2026-12-18 最新交接（ADR-0106 / ADR-0107：v1 与 v4 全部废弃，只保留 v5 文档型存档；现已被 ADR-0108 的 v6 迁移扩展，历史保留）：**
> - v1 存储正式删除：`web/store.js`、`web/store-mode.js`、`LegacyStorePort`、`DualWriteStorePort`、`?store=v1`、`?dualwrite=1`、`db/schema.sql`、`tools/migrate_v3_v4.py`、v1 `/api/save|run|life|lives`、`--v4-db` 均移除；旧 `isekai.meta.v1` / `isekai.run.v1` localStorage 存档**不迁移、彻底丢弃**。
> - **v4 也全盘丢弃（ADR-0107）**：v4→v5 自动迁移代码与测试已删除；旧 v4 SQLite、旧 v4 IndexedDB（`isekai-wasm-v2`）、v4 导出包均不再读取/迁移；浏览器改用新 IndexedDB 名 `isekai-wasm-v5`；非 v5 数据库直接 `MIGRATION_REQUIRED`（需重建库）；导入只接受 v5 bundle。
> - v5 单一 Schema：`db/schema-v5.sql`（生成 `web/adapters/store/schema-v5.js`）。`save_state.data_json` 存 `{profile, activeRun, awardRain, pluginState}` 一份 JSON；`lives` / `life_events` 保留关系表；`profiles.revision` + `save_revisions` 保留。
> - 三种落盘位置：`file://` → `BrowserSqliteStore`（sql.js + IndexedDB，**模式名 `browser`**）；`http(s)` → `LocalSqliteStore`（`tools/serve.py` 同源 `/api/v1/store/rpc`，库默认 `saves/isekai-v5.db`，`serve.py --db`）；`?store=remote` → hosted `server/api_v1.py`。local/remote 打开失败由 `web/compat/fallback-store-port.js` 回退 `BrowserSqliteStore`（离线 v5），不再回退 v1/v4。
> - 加普通存档字段（profile/activeRun/awardRain/pluginState 内）只需改 `meta-core.js` 的 `blank()` / `normalize()` 与 UI，不再改 SQL 列 / Python 字段映射 / `ALTER TABLE`；`StoreCompat.hydrate` 改为整块拷贝。
> - 本地预览命令：`python tools/serve.py --port 8899 --no-open --db _tmp/preview-isekai-v5.db`；页面 URL 无需再带 `?store=v1` / `?store=v4`（会被忽略并回落协议默认；`file://` 默认 `browser`，`http(s)` 默认 `local`；强制浏览器离线可用 `?store=browser`，强制本地可用 `?store=local`）。
> - 测试：`test_v4_entry.mjs` → `test_browser_entry.mjs`、`e2e_v4.mjs` → `e2e_browser.mjs`；浏览器测试使用 `?store=browser` 或 `?store=local` 并通过 v5 StorePort 校验；已删除 v1 专用 `e2e_media/e2e_run/e2e_award`、dual-write/store-mode 与 v4→v5 迁移测试。详见 `ADR-0106` / `ADR-0107`。

> **2026-12-17 最新交接（ADR-0093～0103 已提交并推送 GitHub main；relay 202 文件）：**
> - `web/assets/ai-hq/` 新增 34 个游玩/结算 AI 超分变体（33 PNG + `xiuxian_paper.webp`），原图与 `source/`
>   未改；`resource-manifest.json` 168 → **202**（`generated:ai-hq-upscale`，无 `apkSource`，CSS 双层背景回退原图）。
> - `web/style.css`：AI 超分贴图优先 + 原图兜底；修仙卷轴改用裁切宣纸暗纹 + 单层 CSS 细边（去掉双重外框）；
>   修复 SimpleBar inline `overflow:hidden` 导致日志无法上下滚轮/触摸滚动；按 APK `probe-2.png` /
>   `PlayingController` 场景 LayoutGroup 修正行卡内边距与年龄列（左 2.8%、年龄列 17%、正文 18.7%、年龄垂直居中）。
> - relay 已同步全部 202 文件（SHA-256 逐一核对通过）；外部 relay 恢复 202/202 通过；本地 `--verify` 通过。
> - 门禁：fast gate `ok=true`、`test_screen_adaptation` 137/137、`test_m4_ui`、游玩页/音频/启动页/fallback/
>   resource_guard 均 PASS。证据与取舍见 `docs/decisions/ADR-0103-ai-upscaled-playing-art-and-row-layout.md`。
> - 行卡作者开关按 APK 反汇编修正（ADR-0104）：移除网页独立「作者」文字按钮，改为行底整行居中的小三角本身
>   作为 Button；仅作者非空显示，点击旋转 180° 并在三角下方展开作者/赞/踩（默认隐藏、撑高行卡）。
> - 事件点赞/点踩上线（ADR-0105）：`Meta.data.eventVotes` 以 `<world>:<eventId>` 绑定 ±1 投票，展示=事件基数+本人投票；
>   v1 `player_state.event_votes_json` / v4 `profile_state.event_votes_json` + localStorage + StorePort/local/remote 全链路持久化
>   （增量 ALTER 补列，不改 schema_version=4；导出/导入随 profile_state 自动携带）；桌面三角缩至 22×14。
> **美术优化交接（历史入口）：** 先读 **`docs/HANDOVER-ART.md`**（美术分层、资源工具链、各屏现状/门禁）。

> **2026-12-16 最新交接（ADR-0077～0092 已提交 GitHub main，下一会话先看这里）：**
> - **工作区与仓库**
>   - 本地完整研究工作区（含 APK/解包/素材，无 `.git`）：`D:\dshWork\isekai-rebirth-simulator-full-20261214`；
>     `source/`、`unpacked/`、`reverse/`、`assets/`、`web/assets/`、`web/data/spine.js`、`docs/shots/`、
>     `docs/_scan/`、`_tmp/` 等为研究/生成资源，**不入库**；不要修改 `source/` 与手改 `web/data/*.js`。
>   - 远端仓库：`dxingkongzhixia/Otherworld-Reincarnation-Simulator-Web`；上一基线 `6d1c152`（ADR-0076），
>     本轮 ADR-0077～0092 已提交到 `main`（最新提交以 GitHub `main` / `git log -1` 为准）。
>   - 本机直接 `git fetch/push` 到 github.com 网络不可用；可用 `gh api`（`gh auth token` 已登录
>     `dxingkongzhixia`）基于远端 `main` 树做 base_tree + blob + commit + PATCH ref，或使用临时 clean clone +
>     白名单同步；提交前用 `python tools/repo_guard.py --staged` 检查，禁止提交任何游戏资源。
> - **本轮已完成（ADR-0077～0092）**
>   - **M4 原版 UI 主题与资源**：`tools/ui_textures.py` 映射 155 张贴图（144 M4 + `worldcut` 3 + 修仙 HUD 变体
>     `xiu_*` 8），`tools/extract_ui_variants.py` 提取 8 张 150×58 修仙 HUD；原版字体
>     `pingfang_bold.ttf`（`tools/extract_font.py`）；`resource-manifest.json` 现 **168 文件**
>     （1 spine.js + 155 PNG + 1 字体 + 8 音频 + 3 spine），已由项目开发者 **d星空之下** 的长期 relay
>     `https://relay.strongholdprotocolcsym.top:51695` 全量镜像，并保留 `restore_assets.py --from-apk`
>     离线双通道；`docs/UI-SPEC.md` 由 `tools/ui_spec.py` 重建。
>   - **启动流程/音频/适龄提示**：真实浏览器 Advice 3.0s → Loading 0.4+2.0+0.3s（`LaadingAuido`）→ Start
>     （`?intro=0` 跳过、`?intro=1` 强制、webdriver 默认跳过）；音频触发点按 AudioManager BL 调用点对齐；
>     心形里程碑文案与切页签重置；**12+ 适龄提示入口/弹层已按用户要求移除**（健康游戏忠告启动页保留）。
>   - **游玩页明亮主题**：去掉深色遮罩，`XiuxianBg`/`fantasy_bg` 全屏；`titlebg`/`fantBg` + cloud；
>     HUD 双套同名贴图（魔幻绿 155×66 / 修仙米色 `xiu_*` 150×58）；羊皮纸卷轴/行卡/选项；
>     隐藏 `.age-line` 与原生粗滚动条；原版主题模式隐藏网页「重开」按钮。
>   - **三档屏幕适配**（ADR-0084/0085/0087/0089）：`viewport-fit=cover` + `env(safe-area-inset-*)`
>     （左右支持非对称）、`--stage-h` 100vh/100dvh；电脑全屏铺满 + 内容上限 1120px + 多栏布局
>     （主页左右两栏、世界原版 2×2 面板、天赋/属性两列、强化两栏、游玩宽屏单行 8 列 HUD + 880px 卷轴、
>     羁绊左大立绘右信息一屏内）；手机竖屏单列；异型屏安全区；主页存档导入/启用按钮置右栏顶部与主菜单
>     飘带齐平；礼包图标 1:1 完整显示不被裁切。
>   - **世界选择页原版复刻**（ADR-0086）：按 `WorldSelectPanel` 场景改为 `MohuBg` 模糊背景 +
>     `ChoseWorldBg` 居中面板 + 2×2 原版卡片（修仙左上/魔法右上/都市左下/随机右下，卡片贴图自带文字）+
>     左上 `ReturnUpBtn`；移除旧 `::before` 暗色渐变、`::after` 角标与多余覆盖文案。
>   - **天赋选择页**（ADR-0088）：`Talent_title` 按 641:216 等比放大；底部四按钮统一 `Talent_btn`
>     紫金风格与 330:68 比例（「返回」同款；「刷新天赋」按原版比例居中显示 4 个书法图标；
>     「获取所有天赋」整图等比）；1366×768 紧凑档一屏内。
>   - **羁绊 Spine 立绘**（ADR-0085）：画布 `min(3, max(2, dpr×1.25))` 超采样 + LINEAR/mipmap；
>     一次性动画（聊天/送礼/换动作）播完经 `state.addListener({complete})` 恢复当前角色待机循环；
>     `file://` 下 WebGL 本地图片跨源限制降级静态头像（`status='failed'`，http 下正常 Spine）；
>     手机立绘区域加高到 `clamp(280px, 36vh, 340px)`。
>   - **Preact 渐进式升级**（ADR-0090/0091/0092）：vendor **Preact 10.29.8 + hooks**（MIT）+
>     **htm 3.1.1**（Apache-2.0，含 `LICENSE`/`NOTICE`）到 `web/vendor/`，经典 UMD 脚本、无构建、无网络、
>     `file://` 可用；`web/app/ui/html.js` 暴露 `IsekaiUI = { Preact, hooks, h, html, render }`；
>     **天赋选择页**（`app/ui/talent-screen.js`）与**属性分配页**（`app/ui/attrs-screen.js`，用
>     `useRef`/`useEffect` 复现 600ms 长按 + 70ms 连发）已整屏组件化；`play.js` 保留 TalentController/
>     PropertyController 逻辑与无 Preact 手写 DOM 回退。
>   - **Phase P3a（ADR-0093，本地改动）**：新增 `web/app/ui/strengthen-screen.js`
>     ——灵魂强化页整屏组件化（`UpgradeButton` 600ms 长按 + 40ms 连发；`StrengthenScreen` 渲染属性行
>     `.attr-row.st-attr-row.st-*`、float CSS 变量、`#award-panel`/`#award-stage`、`#st-fly-layer`、重置/返回）；
>     `meta-ui.js` 新增 `awardSnapshot`/`applyAwardSnapshot`/`mountStrengthenView`，保留 `renderStrengthen`/
>     `renderAwardRain`/`bindUpgradeLongPress` 无 Preact 回退；`#award-stage`/`#st-fly-layer` 作为非托管容器
>     保留 Preact 之外的球/飞行层子节点。已通过 `test_restoration_strengthen`、`e2e_meta`、`e2e_award`
>     （两后端）验证。
>   - **Phase P3b（ADR-0094，本地改动）**：新增 `web/app/ui/bond-screen.js` ——灵魂羁绊页整屏组件化：
>     页签/信息面板/心形里程碑与提示/对话（`dangerouslySetInnerHTML` 渲染颜色 span）/状态/返回/礼物面板
>     `hidden` 受控；`#bd-stage` 的 Spine canvas 为非托管子节点，`bondSpineOn` 在 `SpineView.mount` 成功后
>     同步给组件避免重渲染丢 `spine-on`；`#bd-gifts` 仍由 `renderGiftGrid` 命令式重建（礼物拖拽/点击不变）；
>     `meta-ui.js` 保留 `renderBond`/`applyBondHeartTip`/`bind` 等无 Preact 回退。已通过
>     `test_restoration_bond_ui`、`e2e_media`、`test_screen_adaptation` 等验证。
> - **验证基线（2026-12-16）**
>   - fast gate：`node tools/check.mjs --json` **33/33 PASS**（含 `m4-ui`）。
>   - 全量门禁计划 63 步（fast 33 + 浏览器/API 等；新增 `screen-adaptation`；本机未完整跑 63 步）。
>   - 关键浏览器测试：`tools/test_screen_adaptation.mjs` **137/137 PASS**（桌面 1366×768 / 1024×768 /
>     1920×1080、手机 390×844、异型屏 393×852、横屏 844×390；覆盖桌面多栏、原版世界面板、天赋按钮、
>     主页齐平/礼包、立绘 2× 超采样与聊天后恢复待机/换动作帧比对；安全区改用 CDP 覆盖真实 `env()` 管线）。
>   - 最近实测 PASS：`e2e_local.mjs`、`e2e_run.mjs`、`e2e_media.mjs`、`test_fallback_mode.mjs`、
>     `test_restoration_intro_ui.mjs`、`test_restoration_audio_triggers.mjs`、
>     `test_restoration_worldcut.mjs`、`test_restoration_play_ui.mjs`、`test_restoration_bond_ui.mjs`、
>     `test_restoration_strengthen.mjs`、`test_plugin_entry.mjs`、`test_m4_ui.py`、
>     `test_resource_guard.py`。
> - **如何本地预览 / 恢复资源**
>   - 预览：`python tools/serve.py --port 8899 --no-open --db _tmp/preview-isekai-v5.db`
>     → `http://127.0.0.1:8899/?store=v1&intro=0`（Ctrl+F5 强刷；真实浏览器不加 `intro=0` 会走约 5.7s
>     启动流程；`?fast=1` 为测试跳过钩子）。
>   - 资源恢复：`python tools/restore_assets.py --auto`（本地→relay→APK→fallback）或 `--verify`；
>     本地 `web/assets/` 已同步 155 PNG + 字体 + 8 音频 + 3 spine。
> - **下一步（Preact 升级继续）**
>   - **Phase P4a（ADR-0095，本地改动）**：新增 `web/app/ui/play-screen.js` ——游玩页外壳/年龄条/
>     HUD 8 格/继续与重开按钮组件化（`PlayScreen`），结算页摘要/分享状态/分享与再次转生按钮组件化
>     （`DeathScreen`）；`#log` 保持非托管容器（SimpleBar 包裹层/行卡/行内选项仍由 `play.js` 命令式管理），
>     `#choices` 由 `choicesBox()` 按需创建并插入当前行 `.row-choice-slot`；`play.js` 保留 `renderHud`/
>     `endLife`/`handleProceedClick`/`playAgain`/`setDeathShareStatus` 无 Preact 回退。
>   - **Phase P4b（ADR-0096，本地改动）**：新增 `web/app/ui/log-view.js` ——事件行卡与行内选项组件化：
>     Preact root 直接挂在 SimpleBar 内容元素 `.simplebar-content`（无 SimpleBar 时 `#log`）下，保持
>     `.log .simplebar-content` flex/gap 语义；`LogRow/AuthorBar/LogView` 保留 `.event-row/.fresh/.is-current`、
>     `data-event-id`、`.row-age/.row-content/.row-author-bar/.row-author-panel/.entry.delta/.row-choice-slot/
>     #choices.choices.in-row/.row-chosen/.row-triangle` 全部契约，作者面板用 `useState` 局部开关；
>     `play.js` 新增 `logView/logRows/logCurrentKey/logChoices`、`makeLogRow/ensureLogView/renderLog/
>     handleLogChoice`，`markCurrentRow/trimRowsSoon/clearLog/detachChoices/renderCurrent` 组件模式与旧 DOM
>     回退并行；`#log` 仍由 SimpleBar 管理滚动，无 Preact 保留原手写 DOM 回退。至此 **Phase P4 完成**。
>   - **Phase P5 / AppShell 收敛（ADR-0097，本地改动）**：新增 `web/app/ui/app-shell.js`，将主页、
>     世界选择、健康游戏忠告、加载页与四个外部脚本驱动弹窗（迁移/存档导入导出/存档冲突/云端账号）
>     的静态壳交由 Preact 首次渲染（保留全部 id/class/data-*/aria 契约，根节点仍为原 section/div）；
>     `web/app.js` 在 `play.init()` 等绑定前调用 `mountAppShell()`；外部模块（resume/storage/云端账号/
>     流水/弹窗文本/loading 进度等）继续在原 DOM 节点上命令式更新，壳组件不再重渲染；无 Preact 时保留
>     `index.html` 静态标记回退。
>   - **剩余（收尾已完成，ADR-0098～0102，本地改动）**：
>     - ADR-0098：引擎 RNG 改为 Unity Mono `System.Random(seed)` 等价实现（`systemRandom`，含 int32 回绕/MinValue 特判，测试向量对照 C#）；`EXPECTED_ENGINE_DIGEST` 更新为 `61a4dd4cd39bad93f83c1b728c7770d3216fa6fba159d66305b44c9f1aa8588f`。
>     - ADR-0099：`WorldCutTo` 改为 rAF 逐帧：CanvasScaler Expand 1080×1920、scale=min(w/1080,h/1920)、Disk 1044×1021.5 旋转 -360°*smooth、Left/Right 云层 5476.5×1920 且 x=-1368-1938*smooth / 1125+2187*smooth、alpha=1-t；移除 CSS keyframes（`pointer-events:none` 保留）。
>     - ADR-0100：反汇编确认 `update_milestones` 无逐帧补间（直接写 Color）；删除心形/提示的 0.2s 颜色过渡；按 level0 场景 7 个 uGUI Outline 组件为属性可用点、行内选项（魔幻/修仙分色）、结算按钮补齐四向 CSS `text-shadow` 描边。
>     - ADR-0101：`collectAward` 改为入队 + `tickAwardFlow` 状态机：wait 1.0s → step=total/5 ×5（每 0.1s）→ 第 6 次 rem + save；`meta-ui` 100ms 计时器（`?fast=1` 压缩 100×），credit 期间新入队自动续跑；e2e_award 等待 flow 完成再校验账本。
>     - ADR-0102：`event_database.load_from_text` 反汇编确认不过滤异常记录；`test_restoration_m2` 新增真实数据回归（修仙 101 孤儿 pid、魔幻 10 空正文、2 条 type=2）；`test_screen_adaptation` 改用 CDP `Emulation.setSafeAreaInsetsOverride` 验证真实 `env(safe-area-inset-*)` 管线，现 **137/137 PASS**。
>     - 更新后门禁：fast gate 33/33 PASS；`test_restoration_m2/m3`、`test_core_equivalence`、`test_restoration_worldcut`、`test_restoration_strengthen`、`test_restoration_audio_triggers`、`test_restoration_bond_ui`、`test_restoration_play_ui`、`e2e_award`、`test_fallback_mode`、`test_screen_adaptation` 137/137 均 PASS。
>   - **剩余**：仅剩真实 iOS/Android 真机安全区显隐的最终烟测（环境相关，CDP `env()` 管线已验证）；
>     Preact 已覆盖全部动态界面与 AppShell 静态壳。
>   - 每步门禁：fast gate 33/33 + 受影响浏览器测试 + `test_screen_adaptation` 137/137，并验证
>     `file://` 与 `http://` 双模式。
> - **已知遗留**：真实 iOS/Android 安全区显隐待真机烟测（`env()` → CSS 变量已由 CDP 覆盖验证）；
>   `AgeTipsPanel` 文案按原版场景占位；其余原遗留项（`update_milestones` 过渡、WorldCutTo 像素坐标、
>   字体描边、`award_exp_flow` 分步入账、RNG、数据异常边界）已在 ADR-0098～0102 处理完毕。
>   详细证据见 `docs/REVERSE.md §15～§25`、`docs/TESTING.md`、`docs/RESTORATION-MATRIX.md`、
>   `docs/decisions/ADR-0077～0102`。

> **v2 主线说明（2026-12-14）：** 后续开发以 GitHub 仓库当前 `main` 为准；请优先阅读 `docs/HANDOVER-V2.md`。
> 本地完整 APK 研究目录只作为参考，不要从其中复制原始 APK、解包物、素材、存档或生成资源到公开主线。
>
> **2026-12-15 换会话补充（历史，已被上方 2026-12-16 最新交接取代）：** 当时主线 clone 是
> `D:\dshWork\isekai-rebirth-simulator-web`（带 `.git`）；当前实际完整研究工作区为
> `D:\dshWork\isekai-rebirth-simulator-full-20261214`（无 `.git`），远端 `main` 已推进到 ADR-0092。
> 详细状态、验证结果和下一步以上方「2026-12-16 最新交接」与 `docs/HANDOVER-V2.md` 顶部为准。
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
>
> **2026-12-16 M4 界面规格 + 原版贴图接入（ADR-0077，本地改动未推送）：**
> - `tools/ui_spec.py` 从 `level0` 生成 `docs/UI-SPEC.md`（1080×1920、355 节点、105 个静态 sprite、
>   MsgRow/MsgChoice/EndView 模板、全部非空文案、贴图尺寸/引用页、实现映射）。
> - `tools/ui_textures.py` 维护 144 个唯一 UI 贴图（105 场景 sprite + 14 礼物图标 + 动态贴图）分组映射；
>   `--sync` 已把 144 张从 `assets/textures/` 复制到本地 `web/assets/`（仍被 `.gitignore` 排除），
>   `--check` 通过；`resource-manifest.json` 保持 relay 已镜像的 27 个文件不变。
> - `web/style.css` 末尾新增 M4 原版主题层：主菜单/世界/属性/天赋/游玩/结算/强化/羁绊/礼包码全部接入对应原版贴图；
>   羁绊 14 个 `gift_sprite` 图标（缺图回退首字徽章）；修仙/都市 HUD 图标与背景变体。
> - `web/resource-loader.js` 新增 `ui-art-ready` 探测（21 张关键图全部加载后才启用隐藏文字/图片文字规则），
>   程序化兜底模式保持文字按钮可读可点；`--asset-enter` 改为 `InterGame.png`。
> - 新增 `tools/test_m4_ui.py` 并加入 fast gate `m4-ui`；fast gate 现为 **33 步**（本地全绿）。
> - 未做：relay 上传新贴图/更新 manifest、原版字体与预置体动画/音频触发逐项对齐、完整程序化兜底视觉主题。
>
> **2026-12-16 启动流程 + 适龄提示（ADR-0078，本地改动未推送）：**
> - 反汇编确认 `GameStates`：Advice=0 / Loading=1 / Start=2；`AdvicePage.Duration=3.0s`，
>   `LoadingPage.Duration=2.0s`（0.4s 起始等待 + 0.3s 100% 收尾，SFX `LaadingAuido`，`%` / `100%` 文案）。
> - `web/app/ui.js` 新增 `INTRO_TIMINGS` / `playIntro()` / `shouldPlayIntro()`；`index.html` 新增
>   `#screen-advice`（健康游戏文案）与 `#screen-loading`（UpdateBg/Game_logo/ProgressBarBg/ProgressBar + 进度/百分比）；
>   `app.js` 首屏按 intro 开关走 Advice→Loading→Start。真实浏览器默认走原版启动；`?intro=0` 跳过，
>   `?intro=1` 强制，`navigator.webdriver` 下默认跳过（保持既有 e2e 快速直达主菜单）。
> - `AgeTipsPanel`：`#btn-age-tips`（12+ 图标按钮，位置同场景）+ `#age-tips-panel`（黑 75% 遮罩 +
>   `适龄提示\n功能待补` + 右上关闭；关闭按钮/遮罩/Escape/切屏自动关闭）；`MenuController.Run` AgeTips=6
>   与 `apply_friendship_lock` 仅隐藏独立 `FriendshipPanel` 的行为记录在 `REVERSE.md §15`。
> - 新增 `tools/test_restoration_intro_ui.mjs`，登记全量门禁 `restoration-intro-ui`；`m4-ui`/fast gate 仍绿。
> - 更新 `docs/REVERSE.md §15`、`docs/RESTORATION-MATRIX.md`、`docs/TESTING.md`、`docs/UI-SPEC.md`。
>
> **2026-12-16 音频触发点对齐 + picture/tag 审计（ADR-0079，本地改动未推送）：**
> - 扫描 `libil2cpp.so` 全部可执行段的 `AudioManager` BL/B 调用点：`click` 只来自 `MenuController.Run`
>   与 `SoulBondController` 的 switch_role/refresh_talk/open_gift_panel/send_gift/toggle_heart_tip；
>   `back` 只来自 `PlayingController.show_end` 与 `SoulBondController.close_page/close_gift_panel`；
>   `level_up` 仅 `SoulBondController.send_gift` 升级；`play_sfx` 仅 LoadingPage `LaadingAuido`+别名；
>   `property_up`/`stop_bgm` 无调用者；`GameFlow.apply_state` 仅 State==5(Playing) 播世界 BGM，其余播主菜单。
> - `web/app/ui.js` 全局 click 改为只播显式 `data-sfx`；主菜单 6 入口（enter/strengthen/bond/giftcode/mute/age-tips）
>   加 `data-sfx="ui"`；`bgmFor()` 仅 `play`/`death` 返回世界 BGM，其余（含 advice/loading/talents/attrs/
>   strengthen/bond/giftcode）返回 `home`；羁绊页合法页签/聊天/开礼物面板/送礼 click、关面板/返回 back、
>   升级 `UpAudio`；`finishLife` 在 `show('death')` 前播 `back`；强化/礼包码/世界/属性/天赋/ClosePanel 恢复静音；
>   移除全局默认 ui、`data-sfx="attr"`、强化 upgrade/back、礼包码 back 等多余音效。
> - `picture`/`tag` 审计：原始 52 字段中 `picture/tag/islike/isdislike/create_time/update_time` 在运行时
>   `event_record`（46 字段）中不存在；统计魔幻 `picture!=0` 0 条、`tag` 76 条（全 type=1），修仙 `picture=1`
>   2 条（2851000、2500400）、`tag` 221 条，`islike/isdislike` 全空 → 原版不消费，生成器继续不输出，无需配图 UI。
> - 心形里程碑（`toggle_heart_tip`/`update_milestones`）：心形改为可点击按钮（`aria-pressed`），点击先 `click`
>   再在选中项与 -1 间切换并显示 `#bd-heart-tips` 对应文案；SR `Lv.5/15/20 修为+3/+5/+8`，SSR
>   `Lv.5/15 羁绊天赋、Lv.20 羁绊满`；`switch_role` 合法切页签时重置 `heart_tip=-1` 并隐藏全部标签。
> - 新增 `tools/test_restoration_audio_triggers.mjs`，登记全量门禁 `restoration-audio-triggers`（`--all` 现 61 步）；
>   `tools/e2e_media.mjs` 改为选世界/天赋/属性保持 `home`、进入游玩才切 `magic` 并缓冲。
> - 验证：fast gate **33/33 PASS**、`test_restoration_audio_triggers`、`e2e_media`、`e2e_meta`、
>   `test_restoration_bond_ui`、`test_restoration_intro_ui`、`test_fallback_mode`、`e2e_local` 均 PASS。
> - 更新 `docs/REVERSE.md §16`、`docs/RESTORATION-MATRIX.md`、`docs/TESTING.md`、`ADR-0079`。
> - **2026-12-16 relay 补齐（ADR-0080，本地改动未推送）：**
>   - 将 144 张 M4 `web/assets/*.png` 上传到 relay（`/srv/sp/public/isekai/web/assets/`，逐文件 SHA-256
>     核对一致）；`python tools/restore_assets.py --write-manifest` 把 `resource-manifest.json`
>     从 27 条扩展到 **156 条**（1 spine.js + 144 PNG + 8 audio + 3 spine；旧 27 条哈希不变，新增 129 条），
>     并上传到 relay，外部 `resource-manifest.json` 返回 41120 字节。
>   - 修复 `tools/restore_assets.py` relay 下载未对路径做 URL 编码的问题（`健康游戏文案.png` 曾触发
>     `'ascii' codec can't encode`）；`tools/test_resource_guard.py` 增加非 ASCII 路径回归。
>   - `tools/test_m4_ui.py` 增加 144 个映射贴图全部在 manifest 中的校验；实测从外部 relay 恢复到
>     临时目录下载 156/156 文件且哈希全部通过；`restore_assets.py --verify`、`test_resource_guard.py` 通过。
>   - 更新 `docs/OPEN-SOURCE-ASSETS.md §4/§6.1/§6.2`、新增 `ADR-0080`；至此 ADR-0077 的 relay 待办关闭。
> - 遗留：原版字体/预置体动画、完整兜底主题、`update_milestones` 过渡动画仍待做（随后 ADR-0081 已补齐）。
>
> **2026-12-16 字体 + 预置体动画 + 兜底主题（ADR-0081，本地改动未推送）：**
> - **原版字体**：从 `sharedassets0.assets` Font 137（`pingfang_bold`，Family `PingFang SC`，
>   10,923,212 字节，SHA-256 `96ec2276…`）提取；新增 `tools/extract_font.py`（`--sync-web`/`--check`），
>   字体上传 relay + 写入 manifest；CSS `@font-face "Isekai PingFang"`，`resource-loader.js` 在 21 贴图探测
>   全通过后 `document.fonts.load` 成功才加 `ui-art-ready`；兜底模式不请求字体。
> - **update_milestones**：按 0xA92C38 对齐颜色——爱心未达 `Color(.35,.35,.4,.8)` / 达标白色，
>   标签未达 `Color(.5,.5,.5,1)` / 达标 `Color(1,.84,.55,1)`；CSS `.is-reached` 金色、心形暗色近似 +
>   0.2s 颜色/透明度/滤镜/缩放过渡。
> - **TalentShine**（0xA9A92C/0xA9ADC8）：`renderTalents` 设置随机 `--shine-offset`；CSS `::after`
>   110/900 宽、110/320 比例、22° 三角 alpha 0.22 扫光，2.6s linear infinite，random negative delay。
> - **WorldCutTo**（0xA8C258/0xA9AFE8/0xA9BB88）：`play.js playWorldCutTo()` 在进入 play 后覆盖黑底过渡层；
>   hold 0.12s，magic 1.0s Disk 旋转 -360°（`mofazhen.png`），xiuxian 1.15s 左右云层外移
>   （`xuixian1/2.png`），整体线性淡出；`pointer-events:none`；`?fast=1` 跳过；新增全量门禁
>   `restoration-worldcut`（`tools/test_restoration_worldcut.mjs`）。
> - **程序化兜底主题**：`html:not(.ui-art-ready)` 下纯 CSS 主题——主页 CSS 标题 + 按钮 `attr(aria-label)`
>   标签、世界圆徽「魔/仙/都」、天赋高亮/扫光、属性/游玩/羁绊「白」剪影/礼包/结算/启动页/提示条全部美化；
>   修复此前兜底模式主页空图标按钮不可读问题；`test_fallback_mode.mjs` 增加断言。
> - **资源**：`tools/ui_textures.py` 新增 `worldcut` 组，映射 144 → **147**；三张贴图 + 字体已上传 relay；
>   manifest 156 → **160**；`tools/ui_spec.py` 改为动态读取分组数量并重新生成 `docs/UI-SPEC.md`。
> - 验证：`node tools/check.mjs --json` **33/33 PASS**；`test_restoration_worldcut`、`test_restoration_audio_triggers`、
>   `test_restoration_bond_ui`、`test_restoration_play_ui`、`e2e_media`、`e2e_meta`、`e2e_local`、
>   `test_fallback_mode`、`test_m4_ui.py`、`test_resource_guard.py` 均 PASS；`extract_font.py --check` PASS。
> - 更新 `docs/REVERSE.md §17`、`docs/OPEN-SOURCE-ASSETS.md`、`docs/RESTORATION-MATRIX.md`、`docs/TESTING.md`、`ADR-0081`。
> - 遗留：`update_milestones` 逐帧补间与 `WorldCutTo` 逐像素坐标适配（当前 CSS 过渡/vw 适配）、字体描边细节。
>
> **2026-12-16 relay 长期定位 + APK 恢复补齐（ADR-0082）：**
> - relay（`https://relay.strongholdprotocolcsym.top:51695`）由项目开发者 **d星空之下** 长期提供，
>   160 文件长期可用；同时 APK 解析路径（`restore_assets.py --from-apk`）保持完整离线恢复能力。
> - 修复 `restore_assets.py --from-apk` 字体恢复：命令链加入 `tools/extract_font.py`，字体 manifest
>   `apkSource` 改为真实产物路径 `assets/fonts/pingfang_bold.ttf`；重新生成并上传 relay manifest（仍 160 条）。
> - `test_resource_guard.py` 断言 APK dry-run 含 `extract_font.py`；`test_m4_ui.py` 校验字体 apkSource/接线；
>   fast gate **33/33 PASS**，`extract_font.py --check`、`restore_assets.py --verify` 均 PASS。
>
> **2026-12-16 PlayingPage 原版明亮主题修正（ADR-0083）：**
> - 对照 `docs/shots/x1.png` 修正游玩页：去掉深色遮罩，铺满 `XiuxianBg`/`fantasy_bg`；顶部
>   `titlebg`/`fantBg` + 修仙 `cloud`；HUD 按世界使用两套同名贴图（魔幻绿色 155×66；
>   新增 `tools/extract_ui_variants.py` 按 Texture2D path_id 提取修仙 150×58 米色 `xiu_*` 8 张）；
>   `.log` 用 `xiuxian_content`/`fantasy_content` 羊皮纸原图，行卡 `boxbgnobtn`/`boxxiuxian`/`conmitbg`，
>   选项 `xiuxian_button`/`click_btn`；隐藏 `.age-line`；插件/静音在游玩页移到底部避免遮挡 HUD；
>   SimpleBar 后隐藏原生滚动条；原版 APK 游玩页无「重开」按钮，原版主题模式下隐藏 `#btn-giveup`
   （`e2e_run.mjs` 的重开场景改用 JS 调试入口），仅保留居中的「继续」`click_btn`。
> - `ui_textures` 映射 147 → **155**，8 张 `xiu_*` 上传 relay，manifest 160 → **168**；`docs/UI-SPEC.md`
>   重新生成（动态 155 张）；`test_m4_ui.py` 同步到 155/168 并校验 `extract_ui_variants.py`。
> - 验证：fast gate 33/33 PASS；`test_m4_ui`、`test_resource_guard`、`test_restoration_play_ui`、
>   `test_restoration_worldcut`、`test_restoration_audio_triggers`、`test_fallback_mode` 均 PASS；
>   480×900 浏览器截图核对修仙/魔幻游玩页与原版风格一致。
> - 远端 `main` 上一同步基线为 `6d1c152`（ADR-0076）；ADR-0077～0083 提交尚未推送（推送需用 GitHub API/`gh`）。
>
> **2026-12-16 三档屏幕适配（ADR-0084）：**
> - `web/index.html` viewport 增加 `viewport-fit=cover` + `theme-color`；`web/style.css` 末尾新增 M6 屏幕适配层：
>   - `--safe-*: env(safe-area-inset-*)`；`--stage-h` 100vh/100dvh 动态视口；`--stage-w = min(100vw, 9/16 高, 600px)`；
>   - 电脑：居中 9:16 舞台 + 星空黑边（1366×768 → 432 宽，1920×1080 → 600 宽）；手机铺满无横向溢出；
>     异型屏所有页面/游玩 HUD/卷轴/底部按钮/固定控件/弹层叠加安全区，支持左右非对称安全区；
>   - 主页按 `max-height: 1200/920/680px` 三档压缩（`vh`+`clamp`），1366×768、1920×1080、390×844、
>     393×852（安全区 47/34）、360×640 均一屏内且 `12+` 不被手势条遮挡；
>   - 游玩页 `min-height: var(--stage-h)`（修正被 `html.ui-art-ready #screen-play { min-height:100vh }`
>     覆盖的问题），`.log` 高度改 `var(--stage-h) - 300px - 安全区`，插件面板 `max-height` 同步用 `--stage-h`；
>   - 固定按钮 `#btn-mute`/`#isekai-plugin-toggle`/插件面板对齐到舞台边缘 + 安全区。
> - 新增 `tools/test_screen_adaptation.mjs` 并登记全量门禁 `screen-adaptation`（`--all` 62 → **63 步**，fast 仍 33 步）：
>   1366×768 / 1920×1080 / 390×844 / 393×852（safe top 47 bottom 34）/ 844×390（safe left/right 21）共 62 项断言 PASS。
> - 文档：新增 `ADR-0084`，更新 `TESTING.md`、`HANDOVER.md`、`HANDOVER-V2.md`、`RESTORATION-MATRIX.md`、`REVERSE.md §19`。
> - 遗留：真实 iOS/Android 浏览器上系统 UI 显隐时的安全区变化待真机验证；横屏/超宽仅居中 9:16 舞台；强化/羁绊长列表在 768 高桌面仍可纵向滚动。
>
> **2026-12-16 桌面全屏多栏布局 + 移除适龄提示 + Spine 立绘修复（ADR-0085）：**
> - 用户反馈：桌面仍是居中 9:16 窄条、两侧大片空黑边；12+ 适龄提示可以不要；羁绊人物发虚、动画卡住。
> - `web/index.html`：主页加 `.home-layout > .home-hero + .home-side` 包装（手机 `display:contents` 保持单列），
>   移除 `#btn-age-tips` 与 `#age-tips-panel`；`web/app/ui.js` 删除 `bindAgeTips`/`closeAgeTips`。
> - `web/style.css` 末尾新增 M7 桌面层（`@media (min-width:760px) and (min-height:540px)`）：
>   `--stage-w:100vw` 全屏铺满 + 内容 1120px 居中；主页左右两栏；世界三列、天赋/属性两列、强化两栏；
>   游玩 ≥1040px 宽时 HUD 单行 8 列 + 880px 居中卷轴；羁绊面板 CSS Grid 左大立绘（340–520px 高）
>   右信息且桌面一屏内；健康游戏忠告/加载页桌面居中收窄；启动阶段隐藏插件按钮；
>   窄高不足（如 844×390）继续走 ADR-0084 的居中 9:16 舞台 + 侧边安全区。
> - `web/spine.js`：画布分辨率 `min(3, max(2, dpr*1.25))` 超采样 + 贴图 LINEAR/mipmap；
>   `state.addListener({complete})` 在聊天/送礼/换动作一次性动画结束后恢复当前角色待机循环；
>   `#bd-anim` 仅待机循环、其余一次性播完回待机；`file://` 下 WebGL 本地图片纹理跨源限制改为静态头像降级
>   （`status='failed'`，不创建画布，避免 `SecurityError` 每帧报错与空白画布）。
> - 测试：`test_screen_adaptation.mjs` 重写为临时静态 HTTP 服务 + 114 项断言 PASS（含两栏/三列/两列布局、
>   立绘 2× 超采样、待机/聊天后恢复待机/换动作动画帧比对）；`test_restoration_intro_ui.mjs` /
>   `test_restoration_audio_triggers.mjs` / `e2e_media.mjs` 同步断言 12+ 移除与 file:// 静态降级；
>   全量门禁仍 63 步，fast 33 步。
> - 验证：fast gate **33/33 PASS**；`test_screen_adaptation` 114/114 PASS；`test_restoration_intro_ui`、
>   `test_restoration_audio_triggers`、`test_restoration_bond_ui`、`test_restoration_play_ui`、`e2e_media`、
>   `e2e_local`、`e2e_run`、`test_fallback_mode`、`test_m4_ui.py`、`test_resource_guard.py` 均 PASS。
> - 文档：新增 `ADR-0085`，更新 `ADR-0084` 状态、`TESTING.md`、`HANDOVER-V2.md`、`RESTORATION-MATRIX.md`、`REVERSE.md §20`。
>
> **2026-12-16 世界选择页原版美术复刻（ADR-0086）：**
> - 用户反馈世界选择美术不像 APK。对照 `level0` `WorldSelectPanel` 重做：
>   - `web/index.html` 世界页改为 `.world-panel > .world-back + .world-list`，4 张原版卡片 2×2：
>     修仙左上 / 魔法右上 / 都市（启用禁用）左下 / 随机（保留 `id="btn-world-random"`）右下；
>     卡片内原文字改 `.world-card-label`（原版模式隐藏，文字由卡片贴图自带；兜底模式仍显示）；
>   - `web/style.css` 原版模式：`MohuBg` 全屏模糊背景 + 居中 `ChoseWorldBg` 面板（半透明黑底金边 +
>     标题）+ 按 873×1254 百分比定位的卡片 + 左上 `ReturnUpBtn`；禁用旧 `::before` 暗色渐变与 `::after`
>     角标；面板尺寸 `min(92vw, (stage-h-安全区)*582/836, 520px)` 使桌面卡片接近 177px 源图、手机缩小采样；
>   - 兜底模式保留文字卡片 + 圆徽，新增「随」字徽/面板标题/返回文字兜底；
>   - `test_screen_adaptation.mjs` 世界断言改为原版 2×2 面板/贴图/无遮罩，现共 **123 项断言 PASS**。
> - 验证：fast gate 33/33 PASS；`test_screen_adaptation` 123/123 PASS；`test_fallback_mode`、
>   `test_restoration_audio_triggers`、`test_plugin_entry`、`e2e_local` 均 PASS；桌面 1300×870 / 1920×1080
>   与手机 390×844 截图核对与原版一致。
>
> **2026-12-16 桌面主页存档工具上移对齐（ADR-0087）：**
> - 桌面层 `.home-side` 中 `.home-tools { order:-1; width:100%; margin:0 0 14px }` 把
>   「存档导入 / 导出」「启用 v4 存档」移到主菜单上方，两按钮 `flex:1 1 0` 等宽，与主菜单左右边缘对齐；
>   `.remote-account` 整行居中；手机布局不变。
> - `test_screen_adaptation.mjs` 新增对齐断言，现 **126/126 PASS**；fast gate 33/33 PASS。
>
> **2026-12-16 天赋选择页按钮统一与比例修正（ADR-0088）：**
> - 用户反馈返回按钮风格不一致、文字和按钮变形。`web/style.css`：
>   - 顶部 `Talent_title.png` 改为 `width:min(88vw,520px); aspect-ratio:641/216; background-size:100% 100%`
>     （桌面 `min(540px,100%)`），说明文字等比放大不再发虚；
>   - 底部四按钮统一 `Talent_btn.png` 紫金风格与 `aspect-ratio:330/68`：桌面 4 列等宽网格（261×54）、
>     手机 2×2 网格（170×35）；「返回」改同款 `Talent_btn` 白字；「刷新天赋」隐藏 DOM 文字、按原版比例
>     居中显示 4 个书法图标（9.25% 宽，位置 33.1/42.7/55.6/66.9%）；「获取所有天赋」保留整图等比；
>   - 桌面矮屏（≤820px 高）压缩标题/卡片间距，1366×768 下 10 张卡 + 底栏一屏内；兜底模式不变。
> - `test_screen_adaptation.mjs` 新增标题等比与四按钮等宽等高/同风格断言，现 **129/129 PASS**；
>   `test_fallback_mode`、`test_restoration_audio_triggers` PASS。
>
> **2026-12-16 桌面主页右栏齐平与礼包图标修复（ADR-0089）：**
> - 桌面 `.menu .img-btn` 改为按原图比例铺满右栏宽（`aspect-ratio:405/75`，进入转生 `431/81`，
>   `background-size:100% 100%`），顶部存档工具、三条飘带、继续上一世左右边缘严格齐平；
> - 礼包图标 `.menu .img-gift` 改为 1:1（`clamp(64px,9vh,80px)`，去掉负 margin 与裁切），六边形与
>   「礼包」文字完整显示并与飘带左缘对齐；手机/短屏同步改 `background-size:contain` + `left center`
>   去掉负 margin，避免按钮盒裁切；
> - `test_screen_adaptation.mjs` 新增齐平/礼包完整显示断言，现 **135/135 PASS**；`test_fallback_mode`、
>   `e2e_local` PASS。
>
> **2026-12-16 引入 Preact 10.29.8（ADR-0090，渐进式）：**
> - 按用户建议评估并引入 **Preact 10.29.8**（锁定 10.29 线最新补丁，不跨到 11.x）：vendor 到
>   `web/vendor/preact/`（`preact.min.umd.js` 11.3KB + `hooks.umd.js` 3.7KB + `LICENSE`，MIT 可随仓库分发，
>   `NOTICE.txt` 记录来源/校验，去掉 sourceMappingURL）；`index.html` 在 `app/*.js` 前以普通 `<script>`
>   同步加载，`file://` 双击与离线均可用、无构建/无网络依赖。
> - 试点：`play.js` 的 `renderTalents()` 改用 `Preact.h` + `Preact.render` 渲染天赋卡，保持完全相同的 DOM
>   契约（`.talent-card`/`.selected`/`data-talent-id`/`b`/`p`/`--shine-offset`），并保留 `window.preact`
>   缺失时的手写 DOM 回退；不引入 JSX/preact-compat/htm。
> - 测试：`tools/test_m4_ui.py` 增加 vendor/UMD、加载顺序、renderTalents 接线断言；`e2e_local`、
>   `test_restoration_worldcut`、`test_screen_adaptation`（135/135）均 PASS；浏览器核对 preact/preactHooks
>   就绪、10 张卡渲染与点击选中正常、无控制台错误。
> - 后续按 ADR-0090 路线逐屏迁移属性行 → 羁绊/强化列表 → 日志（保持 DOM 契约与旧 E2E 全绿）。
>
> **2026-12-16 Preact 升级 Phase P1：htm + 天赋页整屏组件化（ADR-0091）：**
> - 新增 vendor `web/vendor/htm/htm.umd.js`（1.36KB，Apache-2.0，附 `LICENSE` 并更新 `NOTICE.txt`），
>   `index.html` 按 Preact → hooks → htm → `app/ui/*` → `app/play.js` 顺序加载；
> - 新增 `web/app/ui/html.js`（`IsekaiUI = { Preact, hooks, h, html, render, HAS_PREACT }`，`html = htm.bind(h)`）
>   与 `web/app/ui/talent-screen.js`（`TalentCard`/`TalentScreen`/`createTalentScreen`）：整屏渲染星星、标题、
>   `#talent-status`、`#talent-list` 与底部四按钮，保留全部 id/class/`data-talent-id`/`--shine-offset` 契约；
> - `play.js` 保留 TalentController 状态逻辑与无 Preact 时的手写 DOM 回退，`renderTalents()` 改为
>   `talentView.update(...)`，`init()` 优先挂载组件；删除 play.js 中临时试点分支；
> - `test_m4_ui.py` 更新为校验 Preact/hooks/htm vendor、Apache-2.0 LICENSE/NOTICE、加载顺序与组件接线；
>   fast gate **33/33 PASS**；`e2e_local`、`e2e_run`、`e2e_media`、`test_fallback_mode`、
>   `test_restoration_audio_triggers`、`test_restoration_worldcut`、`test_plugin_entry`、
>   `test_screen_adaptation`（135/135）均 PASS；浏览器核对天赋页渲染/选中/重抽/提交/返回正常。
>
> **2026-12-16 Preact 升级 Phase P2：属性分配页组件化（ADR-0092）：**
> - 新增 `web/app/ui/attrs-screen.js`：`AttrButton`（useRef/useEffect 实现原版 600ms 长按 + 70ms 连发，
>   长按后不重复触发 click）、`AttrRow`、`AttrsScreen`、`createAttrsScreen`，整屏渲染标题/可用属性点数/
>   随机分配/四维行/已选天赋预览/进入转生/返回天赋，保持全部 DOM 契约与文本转义；
> - `play.js` 保留 PropertyController 逻辑与无 Preact 回退：新增 `propertyRows()`，`renderProperty` 改走
>   `attrsView.update`，`ensurePropertyRows` 组件模式跳过，`init` 优先挂载组件；
> - `index.html` 在 talent-screen.js 后加载 attrs-screen.js；`test_m4_ui.py` 增加加载顺序与组件接线断言；
> - 验证：fast gate 33/33 PASS；`e2e_local`、`e2e_run`、`e2e_media`、`test_fallback_mode`、
>   `test_restoration_audio_triggers`、`test_restoration_worldcut`、`test_plugin_entry`、
>   `test_screen_adaptation`（135/135）均 PASS；浏览器核对点击加点/禁用态/随机分配/长按连发/返回天赋。

---

## 历史交接存档（2026-12-16 及更早；以下内容仅作沿革，口径以本文件顶部 2026-12-18 交接与 `AGENTS.md` 为准）

> ⚠ 下面从「2026-12-15 玩法侧复原会话结束」到文末的记录均已被后续 ADR（0077～0109）取代：
> browser/IndexedDB、v1/v4 存档与相关测试/脚本已删除；当前为 local 一键启动 + remote 两模式、Schema v6。
> 其中提到的 `isekai-rebirth-simulator-web`、`file://` 双击、`e2e_v4`/`e2e_run`/`e2e_award`/`e2e_media`/`test_fallback_mode` 等路径/命令均已不存在。

### 历史记录：2026-12-15 玩法侧复原会话结束

**新会话第一句话（历史）：**「读 `docs/HANDOVER.md`、`docs/RESTORATION-MATRIX.md` 和 `docs/HANDOVER-V2.md` 顶部状态，接着做游玩 UI 复原」。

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

## 0. 三十秒现状（2026-12-18）

```powershell
cd D:\dshWork\isekai-rebirth-simulator-full-20261214
.\start-local.bat              # Windows 一键启动：优先系统 Python 3.8+（带 sqlite3），否则用 vendor/python 内置运行库
# 或 ./start-local.sh（Linux/macOS）；等价于 python tools/serve.py（默认 http://127.0.0.1:8787）
node tools\check.mjs --json         # fast gate：37/37 PASS
node tools\check.mjs --all --json   # 全量门禁：63/63 PASS（2026-12-18 实测）
```

- 当前只有两种存储模式：**local 一键启动**（`serve.py` → `LocalSqliteStore`，`saves/isekai-v5.db`，内部 schema v6）与 **remote**（`?store=remote` → hosted `server/api_v1.py`）。直接 `file://` 打开只显示 `#file-blocked` 静态指引。
- 远端 `main`：`0527b3d6`（ADR-0109 收尾，CI success）；本地工作区与远端受控文件一致、无 `.git`（推送走 `gh api` 模板，见 `_tmp/push_*.py`）。
- 工作区：`D:\dshWork\isekai-rebirth-simulator-full-20261214`（含 `source/`、`assets/`、`web/assets/` 等研究资源）；`D:\dshWork\isekai-rebirth-simulator` 是空壳历史目录，不要用。
- 旧 `isekai-rebirth-simulator-web` clone 已不存在，不要再按该路径找。

**已经做完的不要重做**：

1. **Spine 立绘加载方式** —— 为 `file://` 测试钩子保留的内存骨架 + 手工 TextureAtlas + `<img>` 贴图写法，改回 URL/pixi fetch 会挂（`web/spine.js`）。
2. **单货币模型** —— 灵元 ＝ 未使用经验（`unExperience`），没有 `currency`。见 `SAVE-FORMAT.md §3`。
3. **两模式 + v6 单一 Schema** —— local/remote 共用 Python Store 实现的 v6；不要再加回 browser/IndexedDB、v1/v4、FallbackStorePort。
4. **「进行中的一世」是 `save_state.data_json.activeRun`** —— 不是单独表或 localStorage；见 `SAVE-FORMAT.md §5`。
5. **天赋有两套表示** —— `session.talentIds` 是纯 id 集合（等价原版 `PlayerMod.talentId`，`can_use` 判它），`session.talents` 只是天赋表里真有记录的那些（显示用）；羁绊解锁的 89–93 只进前者。
6. **Preact 边界与非托管容器** —— `#log`（SimpleBar `.simplebar-content` 内的 LogView root）、`#bd-stage`、`#bd-gifts`、`#award-stage`、`#st-fly-layer` 等不要被组件重渲染清空；无 Preact 回退保留。

---

## 1. 上手要读的四份

| 顺序 | 文件 | 读它干嘛 |
|---|---|---|
| 1 | `AGENTS.md` | 项目规则与红线，先看这个避免踩雷 |
| 2 | `docs/INDEX.md` | 文档导航 |
| 3 | `docs/ARCHITECTURE.md` | 网页版现行两模式/v6 架构、目录职责、加载顺序、改动落点 |
| 4 | `docs/SAVE-FORMAT.md` | 原版三文件 + v6 Schema/`save_state.data_json`/RPC/迁移 |

要改规则/公式时再查 `docs/REVERSE.md`；要跑/加测试看 `docs/TESTING.md`。

---

## 2. 环境事实（2026-12-18）

| 项 | 值 |
|---|---|
| Python | 系统 `python` 3.12（脚本保持 3.8+ 兼容，含 `functools.cache` polyfill）；Pillow 用 `vendor/pylibs` 的 10.4；hosted 测试用 `_tmp/api-v1/pylibs` 的 argon2-cffi |
| 内置运行库 | `vendor/python/windows-x64/python-runtime.zip`（3.12.10）、`vendor/python/linux-x64/python-runtime.tar.gz`（3.12.16）；`python tools/test_embedded_python.py` 校验 |
| Node | v24 |
| Chrome | `C:\Program Files\Google\Chrome\Application\chrome.exe` |
| 测试依赖（不在项目内） | `D:\dshWork\_tmp\e2e`（puppeteer-core）、`_tmp\sqlite-wasm-validation`（fake-indexeddb）、`_tmp\contract-check`（ajv）、`_tmp\api-v1\pylibs`（argon2-cffi）；清空后按 `docs/TESTING.md §1.1` 重装 |
| ffmpeg | 没有；音频降采样用 `wave`+`audioop`（仅 `tools/build_web_audio.py`） |
| 模拟器 | 雷电 14 `D:\leidian\LDPlayer14`，当前未启动（APK 已装过） |
| 推送 | 本机可用 `gh` CLI（`gh auth status` 已登录 `dxingkongzhixia`）；`git fetch/push` 直连不可用，走 `gh api` Git Data API（参考 `_tmp/push_*.py`） |

---

> **以下 §3～§7 为 2026-12-15 及更早的历史记录，命令/数值/结论多已过时，仅作沿革参考；现行口径见顶部与 `AGENTS.md`、`docs/ARCHITECTURE.md`、`docs/TESTING.md`。**

## 3. 接下来做什么（历史）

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
