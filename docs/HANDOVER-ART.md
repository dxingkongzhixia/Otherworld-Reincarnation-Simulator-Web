# 美术优化交接文档

- 日期：2026-12-17 初稿，2026-12-18 对齐 ADR-0109（两模式 + v6）
- 工作区：`D:\dshWork\isekai-rebirth-simulator-full-20261214`（本地完整研究工作区，**无 `.git`**）
- 现状：玩法/组件/测试基线已闭环；下一阶段目标是在现有「原版美术主题 + 程序化兜底主题」上做视觉优化。
- 远端同步：ADR-0077～0109 已提交并推送 GitHub `main`（2026-12-18 基线 `0527b3d6`，CI success）；改完是否推送以用户指示为准，不要自行 `git init` 或改写 git 历史。

---

## 0. 先读哪些文件

1. `docs/HANDOVER.md` 顶部「最新交接」（代码/玩法/测试全局状态）
2. 本文件 `docs/HANDOVER-ART.md`
3. `docs/UI-SPEC.md`（由原版 `level0` 场景生成的屏幕规格表，**改界面前必查**）
4. `docs/RESTORATION-MATRIX.md`（玩法/界面复原矩阵与残留项）
5. 美术相关 ADR：
   - `ADR-0077` 原版 UI 规格提取与贴图接入
   - `ADR-0081` 原版字体、TalentShine、WorldCutTo、程序化兜底主题
   - `ADR-0083` 游玩页明亮主题与修仙 HUD 变体
   - `ADR-0084/0085/0086/0087/0088/0089` 屏幕适配、桌面多栏、世界选择美术、主页/天赋页/礼包对齐
   - `ADR-0090～0097` Preact 渐进迁移（美术改动要避免破坏组件边界）
   - `ADR-0099/0100` WorldCutTo 逐帧坐标、`update_milestones` 直接写色与 Text Outline 描边
   - `ADR-0103` AI 超分游玩/结算贴图（`web/assets/ai-hq/`）与行卡布局；`ADR-0104/0105` 作者三角开关与事件赞/踩
6. `docs/OPEN-SOURCE-ASSETS.md`（资源边界与恢复流程）
7. `docs/TESTING.md`（门禁与各浏览器测试断言）、`docs/ARCHITECTURE.md`（现行两模式/v6 架构）

---

## 1. 红线（必须遵守）

1. **无构建前端**：无打包器、无 ES Module、无 CDN；全部 `web/*.js` 保持经典脚本 IIFE；Preact 10.29.8 + hooks + htm 3.1.1 仅用 `web/vendor/` 本地 UMD。入口是 `start-local.bat/.sh` → `serve.py`（local，ADR-0109）；直接 `file://` 只显示静态指引，测试夹具用 `file://` + `?localBase=` 钩子。
2. **不修改 `source/`**；**不要手改 `web/data/*.js`**（由 `tools/build_web_*.py` 生成；这是文字数据，不是美术资源，但同样别手改）。
3. **不提交游戏资源**：`web/assets/`、`web/data/spine.js`、`source/`、`unpacked/`、`reverse/`、`assets/`、`docs/shots/`、`_tmp/` 等都在 `.gitignore`。提交前跑 `python tools/repo_guard.py --staged`（本机无 `.git` 时按文档/白名单同步流程走）。
4. **保留双主题**：
   - 原版主题只作用于 `html.ui-art-ready`（由 `web/resource-loader.js` 在关键贴图探测 + 字体加载成功后加类）；
   - `html:not(.ui-art-ready)` 的**程序化兜底主题必须一直可玩**（禁止破坏 fallback 样式/文字按钮可见性/不让 fallback 额外请求字体；`tools/test_m4_ui.py` 有 `html.ui-art-ready` 作用域静态断言，`tools/test_resource_chain.mjs` 覆盖占位图/兜底横幅；原 `test_fallback_mode.mjs` 已随 browser 模式删除，缺资源场景需人工核对）。
5. **保留 DOM 契约**：所有 `id` / class / `data-*` / `data-sfx` / `aria-*` 被组件与测试依赖（见 `tools/test_screen_adaptation.mjs`、`test_restoration_*`、`e2e*.mjs`、`test_m4_ui.py`）。样式优化不能改名/删节点。
6. **不要重渲染外部模块更新的节点**：AppShell 壳只首次渲染；`resume` 文案、storage badge、云端账号条、人生流水、弹窗文本、loading 进度由外部模块命令式更新（`web/app.js`、`web/app/save-transfer.js`、`web/app/store-conflict.js`、`web/remote-auth.js`、`web/app/ui.js` 等）。
7. **非托管命令式容器**不能被 Preact 更新清掉：`#log` 的 SimpleBar `.simplebar-content`（Preact LogView root）、`#bd-stage` 内 Spine canvas、`#bd-gifts` 礼物网格、`#award-stage` 雨球、`#st-fly-layer` 飞行层、`#bd-gift-panel` 等。
8. **不要恢复 12+ 适龄提示入口/弹层**（已按用户要求移除：`#btn-age-tips`/`#age-tips-panel` 不存在，测试断言如此）；健康游戏忠告启动页保留。
9. **relay 由项目开发者 d星空之下长期提供**，不是临时依赖；本机无推送权限/网络直连不稳定时不要擅自改 relay 地址。新增资源必须遵循「先上传 relay（或 APK 离线恢复路径）→ 再更新 `resource-manifest.json`」；**不要直接把未上传的文件加进 manifest**，否则 `restore_assets.py --verify` / full-gate 会失败。
10. **资源版权**：只用于本地研究，不对外分发素材。

---

## 2. 当前基线与工具环境

- fast gate：`node tools/check.mjs --json` → **31/31 PASS**（2026-12-18 实测）
- 全量门禁：`node tools/check.mjs --all --json` → **54/54 PASS**（2026-12-18 实测，含浏览器/hosted）
- 屏幕适配：`node tools/test_screen_adaptation.mjs` → **146/146 PASS**
  （桌面 1366×768 / 1024×768 / 1920×1080、手机 390×844、异型屏 393×852、横屏 844×390；安全区用 CDP `Emulation.setSafeAreaInsetsOverride` 验证真实 `env(safe-area-inset-*)`）
- 当前浏览器流程（均在 `check.mjs --all`）：`e2e.mjs`、`test_screen_adaptation.mjs`、`test_restoration_play_ui.mjs`、`test_restoration_intro_ui.mjs`、`test_restoration_audio_triggers.mjs`、`test_restoration_worldcut.mjs`、`test_restoration_strengthen.mjs`、`test_restoration_bond_ui.mjs`、`e2e_meta.mjs`、`e2e_gift.mjs`、`e2e_local.mjs`、`test_resource_chain.mjs`、`test_resource_cache_protocols.mjs`、`test_local_entry.mjs`、`test_remote_entry.mjs`、`test_hosted_browser.mjs`、`test_plugin_host.mjs`、`test_plugin_manager_ui.mjs`、`test_plugin_entry.mjs`
- 测试依赖：`puppeteer-core` 在 `D:\dshWork\_tmp\e2e`；Chrome 在 `C:\Program Files\Google\Chrome\Application\chrome.exe`
- 本地改动状态：截至 2026-12-18 本地工作区与远端 `main`（`0527b3d6`）一致，无未推送改动。

### 本地预览

```powershell
python tools/serve.py --port 8899 --no-open --db _tmp/preview-isekai-v5.db
```

- 打开 `http://127.0.0.1:8899/?intro=0`（桌面建议 Ctrl+F5 强刷；local 默认模式，无需 `?store=` 参数）
- `?intro=0` 跳过启动流程；`?intro=1` 强制启动流程；`?fast=1` 跳过 0.4s 推进闸门、WorldCutTo、加速经验雨/对话隐藏等（**仅测试钩子**）
- 直接 `file://` 打开只显示 `#file-blocked` 静态指引；做 file:// 夹具时带 `?localBase=http://127.0.0.1:<port>`（`tools/lib/test-local-store.mjs` 的做法）
- 默认存档：local → SQLite v6（`saves/isekai-v5.db`，文件名沿用）；remote → `?store=remote` + hosted API；旧 `?store=v1|v4|browser` 一律回落 local
- 页面状态：不要用旧会话的临时服务假设，测试脚本大多自起临时端口；改完样式请用 `test_screen_adaptation` 和对应 E2E 复核

---

## 3. 美术系统结构（改哪里）

### 3.1 渲染结构

- `web/index.html`：静态壳 + 屏幕 `<section class="screen" id="screen-...">` + 弹窗根节点 + 脚本加载顺序。
- `web/app/ui/app-shell.js`：Preact 首次渲染 `HomeScreen` / `WorldScreen` / `AdviceScreen` / `LoadingScreen` + 四个弹窗壳；挂载到已有根节点内部，不换根节点。
- 各屏幕 Preact 组件：
  - `talent-screen.js` 天赋页
  - `attrs-screen.js` 属性分配页
  - `strengthen-screen.js` 灵魂强化页
  - `bond-screen.js` 灵魂羁绊页
  - `play-screen.js` 游玩页外壳/HUD/底部按钮 + 结算 `DeathScreen`
  - `log-view.js` 事件行卡/作者面板/行内选项（root 挂在 SimpleBar `.simplebar-content`）
  - `html.js` 暴露 `IsekaiUI = { Preact, hooks, h, html, render, HAS_PREACT }`
- 各屏幕的**业务逻辑和命令式适配**仍在 `web/app/play.js`、`web/app/meta-ui.js`、`web/app/ui.js`；无 Preact 时保留旧手写 DOM 回退。
- 视觉优化优先只改 **`web/style.css`**（和必要的 `web/app/ui/*.js` 类名/结构，但必须同步检查 DOM 契约）。

### 3.2 `web/style.css` 分层（约 3930 行，按注释搜索定位）

1. **基础主题/布局**（开头～约 1320 行）：通用变量（`--safe-*`、`--stage-h`、`--stage-w`、`--stage-left`）、各屏 DOM 基础样式、游玩行卡/结算/DeathAnimator/强化动效。
2. **原版贴图主题层（M4）**（约 1322～2305 行，关键注释「原版美术资源」等）：所有覆盖多以 `html.ui-art-ready` 开头，按屏幕应用 `url("assets/...")`、`background-size`、比例、隐藏文字等。
3. **程序化兜底主题**（约 2306～3012 行）：统一以 `html:not(.ui-art-ready)` 前缀隔离，纯 CSS 渐变/伪元素/`attr(aria-label)`；**不要删/合并到原版层**。
4. **响应式/桌面多栏**（约 3013～3810 行）：`@media (min-width:760px) and (min-height:540px)` 桌面全屏多栏、`@media (min-width:1040px)` 游玩 8 列 HUD、`@media max-height:1200/920/680px` 主页紧凑档、手机/横屏安全区等。
5. **原版 Text Outline 描边**（文件末尾，ADR-0100）：7 个 uGUI `Outline` 组件映射的四向 `text-shadow`（属性可用点、行内选项魔幻/修仙、兜底结算按钮）。

> 行号会随改动漂移，以注释/选择器搜索为准。

### 3.3 原版资源闸门与兜底

- `web/resource-loader.js`：探测关键 UI 贴图（约 21 张）与字体 `Isekai PingFang`，全部通过后才给 `<html>` 加 `ui-art-ready`；另处理 `--asset-*` 等资源变量和失败事件。
- `web/fallback.js`：数据/资源缺失时给出 `fallback-banner`、图片兜底；fallback 模式下不应额外请求 `web/assets` 字体。
- `web/style.css` 的兜底主题依赖 `html:not(.ui-art-ready)`；`tools/test_m4_ui.py` 校验隐藏文字/图片文字规则都带 `html.ui-art-ready` 前缀；改兜底主题时人工以资源缺失方式核对主页/菜单/按钮可读与简易模式。
- 原版字体：`web/assets/fonts/pingfang_bold.ttf`（`@font-face "Isekai PingFang"`，仅 `html.ui-art-ready` 启用）；由 `tools/extract_font.py` 提取。

### 3.4 资源与资产工具

- 本地美术资源在 `web/assets/`（**ignored，不提交**）：157 张原版 PNG（含 2026-12-18 天赋稀有度边框 `Border_2/Border_4`）+ 34 个 `ai-hq/` 超分变体（33 PNG + `xiuxian_paper.webp`）+ 字体 + 8 音频 + 3 个 Spine 文件。
- `resource-manifest.json` 当前 **204 文件**（1 `web/data/spine.js` + 157 PNG + 34 `ai-hq` 超分变体 + 1 字体 + 8 音频 + 3 spine；`ai-hq` 为 `source=generated:ai-hq-upscale`、无 `apkSource`，仅 relay 恢复；ADR-0103）；relay 已镜像全部 204 个（含 2026-12-18 补传的 `Border_2/Border_4` 与更新后的 manifest）。
- `tools/ui_textures.py`：显式贴图映射（12 组：`common(8), home(9), world(16), attrs(22), talents(16), play(36), strengthen(23), bond(34), giftcode(7), loading(5), worldcut(3), xiu_hud(8)`，唯一 157 张）：
  - `python tools/ui_textures.py --list`
  - `python tools/ui_textures.py --check`
  - `python tools/ui_textures.py --sync`（从本地 `assets/textures/` 同步到 `web/assets/`）
- `tools/extract_ui_variants.py`：提取修仙 HUD 8 张同名变体 `xiu_*.png`（`--check` 逐像素校验）。
- `tools/extract_font.py`：从 APK/sharedassets 提取 `pingfang_bold.ttf`（`--check`）。
- `tools/unity_scene.py` + `tools/ui_spec.py`：从 `unpacked/assets/bin/Data/level0` 生成场景 JSON（本机缓存 `_tmp/scene-full.json`，410KB，**不在仓库**）与 `docs/UI-SPEC.md`（355 节点 / 105 个唯一 sprite）；命令：
  - `python tools/ui_spec.py --scene-json _tmp/scene-full.json --out docs/UI-SPEC.md`
  - `python tools/ui_spec.py --check --scene-json _tmp/scene-full.json --out docs/UI-SPEC.md`
- 资源恢复：
  - `python tools/restore_assets.py --auto`（local → relay → APK → fallback）
  - `python tools/restore_assets.py --verify`
  - `python tools/restore_assets.py --from-apk [--apk ...]`（离线自包含恢复）
  - 清单重建：`python tools/restore_assets.py --write-manifest`（**仅当资源已在本地且已同步 relay/APK 后**）
  - relay 基址：`https://relay.strongholdprotocolcsym.top:51695`（已镜像全部 204 文件，含 2026-12-18 补传的 `Border_2.png` / `Border_4.png` 与更新后的 `resource-manifest.json`）；上传/镜像操作请参考 ADR-0080/0082/0103 与维护者约定，不要随便覆盖。
- 原始纹理清单：`assets/textures/manifest.tsv`（219 条）；原始实机截图 `docs/shots/*.png`（1440×2560 竖屏）；当前网页截图参考 `docs/shots/web/*.png`。

---

## 4. 各页面现状与可优化方向

> 所有页面都已接入原版主题层与兜底主题；下面是现状 + 可继续打磨的视觉点。
> 改任何页面前先对照 `docs/UI-SPEC.md` 对应小节和 `docs/shots` 截图。

| 页面 / 区域 | 主要文件 | 当前美术状态 | 可优化方向 / 注意 |
|---|---|---|---|
| 主页 Home | `app-shell.js` `HomeScreen`、`style.css` 主页层/桌面两栏/fallback | `UpdateBg` 背景 + `Game_logo`；4 个主菜单按钮用原版图（`InterGame/Experience/FriendShip/GiftBtn`）；桌面右栏菜单/继续/存档工具/流水；飘带齐平、礼包图标 1:1；12+ 已移除 | 星点/副标题/剧情面板排版与微动效；确保主页一屏内、存档工具与菜单齐平、手机/短屏 `max-height` 三档断言不破；`test_screen_adaptation` 会检查菜单背景 `100% 100%`、礼包 aspect 1:1 |
| 世界选择 World | `app-shell.js` `WorldScreen`、`style.css` 世界层 | 按 `WorldSelectPanel`：`MohuBg` 模糊背景 + `ChoseWorldBg` 2×2 面板 + 4 张原版卡（修仙左上/魔法右上/都市左下禁用 `PleaseWait_1`/随机右下）+ `ReturnUpBtn` | 卡片 hover/press 反馈、过渡动效；保留 `data-world`、`#btn-world-random`、`data-back="home"` 与兜底文字卡 |
| 天赋 Talents | `talent-screen.js`、`style.css` 天赋层 | 2026-12-18 按 APK `TalentPage` 还原：`Talent_title`；单行卡 `name(content)` + `Border_1..4`（rarity=`clamp(weight,0,3)`）+ 选中 `Border_selsected` 白字；未选中 rarity 0/1 黑字、2/3 白字；`TalentShine` 22° 2.6s 扫光（`--shine-offset`）；底部 `HaveAllTalent_is`(左) + `Talent_btn`+`Shua/Xin/Tian/Fu`(右) + `isAttribute`/`unAttribute`(居中下行)；返回 `ReturnUpBtn` 左上；桌面两列/手机单列 | 截图中的“锁定卡（白发立绘+锁）”与“剩余 N 次”不在本 APK v0.1.0 素材/代码里，需新版 APK；勿破坏 `--shine-offset`、按钮 id、禁用态与无 Preact 回退 |
| 属性分配 Attrs | `attrs-screen.js`、`style.css` 属性层 | `UpdateBg/Attribute_title/AttributeBg/RandomAttributeBtn`、四维图标、加减按钮、`IntoLife`、`UseAll` 等；`CanAttT`（可用属性）四向描边；600ms+70ms 长按 | 行距/数值排版/按钮按压反馈；场景中 `Att_fam/Att_magic/Att_power/Att_wit`、`isAttribute` 贴图当前未被 CSS 引用（需要时先核对 UI-SPEC） |
| 游玩 Play | `play-screen.js`、`log-view.js`、`play.js`、`style.css` 游玩层 | 明亮主题；`fantasy_bg/XiuxianBg` 背景、`fantBg/titlebg/cloud`；HUD 双套同名贴图（魔幻绿/修仙 `xiu_*` 米色）；卷轴 `fantasy_content/xiuxian_content`；行卡 `conmitbg/boxbgnobtn/boxxiuxian`；行内选项 `click_btn/xiuxian_button`（魔幻/修仙不同描边色）；作者开关/面板、delta 行、三角、行裁剪/SimpleBar | 行卡纹理拉伸/九宫格观感、长文本换行、选项 hover/点击态、当前行高亮；**`#log`/`.simplebar-content` 是 SimpleBar+Preact 托管边界，不要包 wrapper、不要清空 innerHTML**；行内选项 DOM 契约见 `test_restoration_play_ui` |
| 结算 / 死亡 Death | `play-screen.js` `DeathScreen`、`style.css` DeathAnimator | `Lose_death/Win_death/Stele`；`DeathAnimator` 纯 CSS 覆盖层：败 4.2s / 胜 2.8s，可点击跳过；`sharelife.png`/`returnlife.png` 文字烘焙在图中；兜底模式按钮显示文字并带 Outline | 死亡动画层次/粒子、结算面板排版；保留 `#screen-death`、`#death-anim`、`#btn-share`、`#btn-again`、`#death-summary`、`#death-share-status` 及动画时序测试 |
| 灵魂强化 Strengthen | `strengthen-screen.js`、`strengthen-fx.js`、`meta-ui.js`、`style.css` 强化层 | `UpdateBg/TitleBgNoLine/ProgressBar*`、四属性 `Power/Wisdom/Physique/Family`、`UndateExpUi_1/2`、`absorb/exp_ball/JiyuanTextW/G/JiyuanTextG/Waward/Gaward`；`absorb_anim` 4.0s、`play_fly` 1.0s、四属性浮动、经验雨球贝塞尔+脉动、长按/重置提示 | 强化页层次/动效节奏、雨球与吸收曲线观感；`#award-stage`/`#st-fly-layer` 是非托管容器（`strengthen-fx.js` 逐帧写 transform），不要被组件重渲染清空 |
| 灵魂羁绊 Bond | `bond-screen.js`、`meta-ui.js`、`spine.js`、`style.css` 羁绊层 | `RoleContentBg/RoleShadow` 舞台、`FriendsShipGold*`、`BaiName`、`LockRole`、`TalkBtn/GiftBtn`、`ProgressHeart`+`Level5/15/20`、`ProgressLine*`、`GivrGiftTips`；14 个礼物图标（`--gift-icon` 变量）；Spine 立绘超采样 `min(3,max(2,dpr×1.25))`+LINEAR/mipmap，待机/聊天送礼/换动作动画；底部礼物面板 7×2 网格 | **已知视觉近似**：未达里程碑心形用 `opacity:.8; filter:grayscale(1) brightness(.42)` 近似原版 `Image.color=(0.35,0.35,0.4,0.8)` 乘色，可研究更精确的 CSS 乘色方案；面板背景/对话面板出现隐藏动画可继续对齐；`#bd-stage` canvas、`#bd-gifts` 网格非托管；`file://` 测试钩子下 WebGL 本地图片纹理跨源失败会降级静态头像（预期行为，不要改回导致报错） |
| 礼包码 Giftcode | `app-shell.js`/`ui.js`、`style.css` 礼包层 | `dcd1b1fe…` 背景、`ActivationBg/InputTextBg/GiftYesBtn/XXX/ReturnUpBtn`、提示/失败状态；成功 2s 后自动关闭 | 输入框/按钮焦点态、结果提示层次；保留 `#gift-input`、`#btn-gift-send`、`#gift-result` 等契约 |
| 加载 / 健康游戏 / 启动 | `app-shell.js` `AdviceScreen`/`LoadingScreen`、`ui.js` | `AdvicePage` 3.0s 健康游戏文案图 → `LoadingPage` 0.4s+2.0s+0.3s（`LaadingAuido` + 进度条/百分比）→ Start；`?intro=0` 跳过、webdriver 默认跳过；12+ 相关已删 | 进度条/加载背景质感；不要恢复 12+ 入口；启动时序测试 `test_restoration_intro_ui.mjs` 会断言中间态/100%/静音按钮 |
| 存档/迁移/冲突/云端/插件面板（网页附加） | `app-shell.js` 弹窗、`save-transfer.js`、`store-conflict.js`、`remote-auth.js`、`plugins/plugin-entry.js`、`style.css` | 功能已有，视觉偏工程 UI；SimpleBar 增强迁移/导入/冲突预览 `pre`；云端账号条 `#remote-account` 登录后常驻 | 可统一成与游戏一致的卡片/按钮视觉，但**不要改功能/DOM id/隐藏逻辑/CSRF/存储流程**；SimpleBar 的 `.simplebar-content` 结构不要破坏 |

### 场景中当前未被引用的贴图（供参考，不要盲目加）

`level0` 场景 105 个唯一 `Image.sprite`，其中当前 CSS/JS/HTML 未引用（除 `InterGame` 已在 `resource-loader.js` 的 `--asset-enter` 变量中）：
`Att_fam`、`Att_magic`、`Att_power`、`Att_wit`、`Tip_1`、`end_btn`、`isAttribute`、`lizi1`、`lizi3`、`lizi4`。
若要接入，先查 `docs/UI-SPEC.md` 对应页面并确认不会和现有布局/测试冲突。

---

## 5. 已知视觉偏差 / 难点清单

1. **心形里程碑乘色近似**：原版 `Graphic.color` 乘贴图；网页未达态用 `opacity/filter` 近似，达标态恢复原色。优化时注意 `test_restoration_audio_triggers.mjs` 对文案/`aria-pressed`/`hidden` 的断言，以及 `toggle_heart_tip` 行为。
2. **字体描边**：已按 level0 场景 7 个 `Outline` 组件补齐（ADR-0100）；其他 CSS `text-shadow` 有不少是网页为可读性加的增强。若要做严格原版对齐，按 `docs/UI-SPEC.md` 的 Text.color/fontSize 逐项审计，但别破坏兜底与可读性。
3. **响应式是网页适配不是逐像素照搬**：桌面（≥760px 且 ≥540px）强制全屏多栏、手机单列、异型屏 safe-area；`test_screen_adaptation.mjs` 有 146 条几何/布局断言，改宽度/间距/顺序前先跑它。
4. **`safe-area`**：`--safe-*=env(safe-area-inset-*)`；测试用 CDP 覆盖验证真实 `env()` 管线（393×852 top47/bottom34；844×390 left/right21）。真机系统 UI 显隐仍需环境验证，不要用固定 px 覆盖掉 `env()`。
5. **WorldCutTo**：已改为 rAF 逐帧（ADR-0099），CSS 里**没有** `world-cut-fade` / `world-cut-disk-spin` / `world-cut-left-out` 等 keyframes；`tools/test_m4_ui.py` 有静态断言不要加回去；`?fast=1` 跳过过渡；`pointer-events:none` 是已知取舍。
6. **`update_milestones`**：原版直接写颜色无补间，CSS 已移除颜色过渡；不要加回 0.2s 过渡。
7. **Spine `file://` 降级**：Chrome `file://` 下 WebGL 上传本地图片纹理跨源受限 → `SpineView.status='failed'` 并显示静态头像；这是历史 `e2e_media.mjs` 断言（该脚本已随 browser 模式删除），但 `web/spine.js` 仍保留静态降级，别当 bug 修。
8. **`prefers-reduced-motion`**：目前 TalentShine/WorldCutTo 有降级（隐藏扫光/过渡层）；新增动效建议一并考虑。
9. **非原版弹窗和插件面板**：视觉统一时注意它们有各自外部脚本和焦点/键盘逻辑；不要动存储协议（v6 两模式 local/remote）。
10. **新增资源流程**：未经 relay/APK 同步不要改 `resource-manifest.json`；本地 `web/assets/` 改动不会进仓库，且 test_m4_ui 本地有 `_tmp/scene-full.json`/`assets/textures`/`web/assets` 时会校验 105 个场景 sprite 全覆盖与同步。

---

## 6. 推荐工作流与验证

### 改 CSS / 组件
1. 对照 `docs/UI-SPEC.md` + `docs/shots` 确认视觉目标；先看对应屏幕 DOM 与现有 CSS 选择器。
2. 原版主题视觉改动优先写在 `html.ui-art-ready` 作用域内；需要兜底也好看时改 `html:not(.ui-art-ready)` 块，保持两套隔离。
3. 尽量只改 CSS；若必须改 `web/app/ui/*.js`/`web/index.html`/`web/app/*.js`，保持全部 id/class/data-* 与 Preact/非托管边界，保留无 Preact 回退。
4. 只改静态视觉规则时不必改玩法逻辑；如果调整了视觉契约（如新增必须固化的比例/纹理/Outline），同步更新 `tools/test_m4_ui.py` 或对应浏览器测试断言。

### 必跑门禁

```powershell
node tools/check.mjs --json                       # fast gate：31/31 PASS
node tools/check.mjs --all --json                 # 全量门禁：54/54 PASS（约 2m20s）
python tools/test_m4_ui.py                        # 贴图映射/manifest/主题接线/静态断言
node tools/test_screen_adaptation.mjs             # 146/146 PASS（几何/多栏/安全区/Spine）
node tools/test_resource_chain.mjs                # 资源链 local → relay → server → placeholder
node tools/test_restoration_play_ui.mjs           # 游玩行卡/选项/死亡/结算
node tools/test_restoration_bond_ui.mjs           # 羁绊页/礼物/心形
node tools/test_restoration_strengthen.mjs        # 强化页/经验雨/动效
node tools/test_restoration_audio_triggers.mjs    # 字体/心形提示/音频触发
node tools/test_restoration_worldcut.mjs          # WorldCutTo rAF 精确几何
node tools/e2e.mjs xiuxian                        # 真实 Chromium 走完一生
node tools/test_restoration_intro_ui.mjs          # 启动流程 3s+2s
node tools/e2e_meta.mjs / e2e_gift.mjs / e2e_local.mjs / test_local_entry.mjs
```

测试脚本多数会自起临时端口和临时 DB（经 `tools/lib/test-local-store.mjs` 起 `store_server.py`，页面走 `file://` + `?localBase=` 或真实 `serve.py` HTTP）；Chrome/puppeteer 路径见 `tools/paths.mjs`（依赖在 `D:\dshWork\_tmp\e2e`）。完整步骤与依赖见 `docs/TESTING.md`。

### 新增/调整贴图的流程（谨慎）
1. 确认素材在本地 `assets/textures/`（由逆向导出）或需要从 APK 提取；**不要改 `source/`**。
2. 在 `tools/ui_textures.py` 对应组加入映射；`python tools/ui_textures.py --sync --only <group>`（或 `--sync`）同步到 `web/assets/`；`--check` 确认。
3. 若要进入运行时/CI 恢复链：必须先把文件同步到 relay（或确保 `--from-apk` 可生成），再 `python tools/restore_assets.py --write-manifest`，跑 `python tools/restore_assets.py --verify --json` 与 `python tools/test_resource_guard.py`。**未完成 relay 同步前不要把新文件写进 `resource-manifest.json`**。
4. 新增隐藏文字/图片按钮规则务必以 `html.ui-art-ready` 为前提，并保留 `aria-label`/文字 fallback。

### 提交/推送
- 本工作区无 `.git`，不要为了提交自行 `git init` 或改写远端；是否推送按用户指示。
- 需要推送时：用 `gh api`（已登录 `dxingkongzhixia`）或干净 clone + 白名单同步到 `dxingkongzhixia/Otherworld-Reincarnation-Simulator-Web` 的 `main`（参考 `_tmp/push_*.py` 模板）；提交前 `python tools/repo_guard.py --staged`；排除 `web/assets/`、`web/data/spine.js`、`source/`、`unpacked/`、`reverse/`、`assets/`、`saves/`、`_tmp/`、`docs/shots/`。

---

## 7. 接手后的建议第一步

1. 先跑 `node tools/check.mjs --json` 和 `node tools/test_screen_adaptation.mjs` 确认基线（应分别为 31/31、146/146）。
2. 启动本地预览，在桌面 1366×768 / 1920×1080 和手机 390×844 下各截一次图，对照 `docs/UI-SPEC.md` 与 `docs/shots` 列出 3～5 个最明显的视觉问题。
3. 优先处理“高收益、低风险”的 CSS 视觉优化（间距、排版、层次、hover/active/过渡、低风险贴图对齐），每次改完跑 `test_m4_ui.py` + `test_screen_adaptation.mjs` + 受影响屏幕测试。
4. 涉及心形乘色、羁绊面板动画、缺失贴图接入等难点时，先写小 ADR（放 `docs/decisions/`，下一个可用编号为 ADR-0111）记录证据/取舍，再实现并补测试。
5. 每次交接/暂停时更新 `docs/HANDOVER.md` 顶部与 `docs/HANDOVER-V2.md` 的当前状态，保持「测试基线 + 未提交改动 + 剩余项」清晰。
