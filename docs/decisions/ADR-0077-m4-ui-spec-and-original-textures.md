# ADR-0077：M4 界面规格提取与原版贴图接入

- 状态：已接受
- 日期：2026-12-16
- 关联：`tools/ui_spec.py`、`tools/ui_textures.py`、`tools/test_m4_ui.py`、`docs/UI-SPEC.md`、
  `web/style.css`、`web/resource-loader.js`、`web/app/{ui,play,meta-ui}.js`、`tools/check.mjs`、
  `docs/OPEN-SOURCE-ASSETS.md`、`docs/RESTORATION-MATRIX.md`

## 场景规格提取

- 输入：`unpacked/assets/bin/Data/level0`（`tools/unity_scene.py` 读取 CanvasScaler、RectTransform、
  Image/Sprite、Text、脚本组件）。
- 结果：
  - CanvasScaler 参考分辨率 **1080×1920**；页面坐标原点为屏幕中心，x→右、y→上；
    CSS 换算 `left%=(x+W/2)/W`、`top%=(H/2-y)/H`；
  - `level0` 共 **355** 个节点；静态引用 **105** 个唯一 `Image.sprite`，全部对应
    `assets/textures/<name>.png`（无缺口）；
  - 页面范围：`StartPage`（主菜单/世界/强化/羁绊/礼包占位）、`TalentPage`、`PropertyPage`、
    `PlayingPage`（魔幻/修仙/都市三套世界页 + MsgRow/MsgChoice/EndView 模板）、`SoulStrengthenPage`、
    `LoadingPage`、`AdvicePage`、`AgeTipsPanel`；
  - 关键文案/字号/颜色（主要 42/48px，标题金色/白色）与 `Message` 模板、奖励球/Fly 模板一并提取。
- `tools/ui_spec.py` 生成 `docs/UI-SPEC.md`（515 行，可 `--check` 对比）：
  - 每页对象表（CSS 中心、尺寸、Image.sprite、Text 文案/字号/颜色、active）；
  - MsgRow/MsgChoice/EndView 模板表；
  - 非空文案清单、场景贴图清单（尺寸/引用页面）与动态羁绊/14 个 gift_sprite 映射；
  - M4 网页实现映射表。

## 原版贴图接入

- `tools/ui_textures.py` 维护**按屏幕分组的显式贴图映射**：10 组、**144** 个唯一贴图
  （105 个场景 sprite + 14 个礼物图标 + 强化/羁绊/礼包/加载动态贴图）；
  - `--sync`：从本地 `assets/textures/*.png` 复制到 `web/assets/`（`web/assets` 仍在 `.gitignore`，不入库）；
  - `--check`：确认本地映射文件齐全；`--list --json` 输出映射清单；缺源/缺目标只报告不破坏页面；
  - `resource-manifest.json` **保持 27 个 relay 已镜像文件不变**：新贴图暂不写 manifest，
    避免 relay 未上传前 `restore_assets.py --verify` 在 full-gate 失败。
- `web/style.css` 末尾新增 M4 原版主题层，按页面接入：
  - 主菜单：`UpdateBg` 背景、`Game_logo`、`InterGame/Experience/FriendShip/GiftBtn` 菜单图、
    `12+` 角标、Sound 图标；
  - 世界选择：`ChoseWorldBg` 面板、`choseWorld_Mohuan/Xiuxian/Random`、都市 `PleaseWait_1`、`ReturnUpBtn`；
  - 属性：`UpdateBg/Attribute_title/AttributeBg/RandomAttributeBtn`、四维图标
    `iocn_str/icon_wit/icon_phy/icon_fam`、`btn_add_gold/btn_min_gold`、`IntoLife`、`Border_1`；
  - 天赋：`UpdateBg/Talent_title/ReturnUpBtn/ContentTalent/Border_3/Border_selsected`、
    `Talent_btn/HaveAllTalent_is`、重抽四字 `Shua/Xin/Tian/Fu`；
  - 游玩/结算：世界背景 `fantasy_bg/XiuxianBg/city_bg`、`fantBg/titlebg/cloud`、
    日志底图 `fantasy_content/xiuxian_content/city_box`、行卡 `conmitbg`、HUD 图标八套 + 修仙/都市替换、
    选项/继续 `click_btn`、死亡 `Lose_death/Win_death/Stele`、结束页 `sharelife/returnlife`；
  - 强化：`UpdateBg/TitleBgNoLine/usedAttBg/UnderLine/ResetAttTxtBg/ProgressBarBg/ProgressBar`、
    `BodyIm/BodyUnder/Garde`、四属性 `Power/Wisdom/Physique/Family`、
    `UndateExpUi_1/2`、`absorb/exp_ball/JiyuanTextW/JiyuanTextG/Waward/Gaward`；
  - 羁绊：`FriendsShipGold` 标题、`RoleContentBg/RoleShadow` 舞台、`BaiName`、`LockRole`、`TalkBtn`、
    `GiftBtn`、`ProgressHeart/Level5/15/20/ProgressLine*`、`GivrGiftTips`、14 个礼物图标
    （`--gift-icon` 背景；缺图回退首字圆形徽章）；
  - 礼包码：`dcd1b1fe…` 背景、`ActivationBg`、`InputTextBg`、`GiftYesBtn`、`XXX`、`ReturnUpBtn`；
  - 加载/健康提示：规格与贴图映射保留（`UpdateBg/Game_logo/ProgressBarBg/PleaseWait_1/健康游戏文案`），
    当前启动流程未强制插入。
- **渐进增强与兜底**：
  - 所有新背景都用 `url(...)` + 渐变/深色层叠，贴图缺失时仍保留原主题可读性；
  - `web/resource-loader.js` 探测 21 张关键贴图，全部加载后才给 `<html>` 加 `ui-art-ready`；
    CSS 中隐藏文字/改用图片文字的规则全部以 `html.ui-art-ready` 为前提，程序化兜底模式仍显示文字按钮；
  - 礼物图标通过 CSS `--gift-icon` 覆盖在首字徽章上，缺图时首字徽章仍在；
  - `resource-loader.js` 的 CSS 变量 `--asset-enter` 改为 `InterGame.png`（主菜单）与属性页 `IntoLife` 分离。

## 测试与门禁

- 新增 `tools/test_m4_ui.py`（fast gate `m4-ui` 步骤）：
  - 校验 `docs/UI-SPEC.md` 关键页面/场景规格/144 贴图与 14 礼物映射；
  - 校验 `tools/ui_textures.py` 144 个唯一贴图、14 个 gift_sprite、网页对关键贴图的引用；
  - 校验隐藏文字规则都受 `html.ui-art-ready` 控制、`resource-loader.js` 有探测标记；
  - 本地存在 `_tmp/scene-full.json` / `assets/textures` / `web/assets` 时追加校验场景生成文档一致性、
    105 个场景 sprite 全覆盖、本地同步齐全（干净 checkout 自动跳过）。
- 已通过：`python tools/test_m4_ui.py`、`node tools/check.mjs --json`（fast gate 33 步）、
  `test_restoration_bond_ui`、`test_restoration_strengthen`、`test_restoration_play_ui`、
  `e2e_meta`、`test_fallback_mode`、`test_resource_chain` 等。

## 后果 / 未完成

- M4 已建立可重复的界面规格提取与贴图映射/同步流程，覆盖现有全部页面与原版场景 105 个静态 sprite；
- 原版贴图文件仍按开源边界不入库，由本地 `assets/textures` 或后续 relay/APK 恢复；
- 未完成：
  - `asset-manifest`/relay 上传新贴图并在 CI full-gate 验证（当前 full-gate 只恢复 27 文件）；

- 后续更新（2026-12-16，ADR-0080/0081）：relay 已上传全部 147 张贴图（144 张 M4 + 3 张 WorldCutTo）
  与字体 `pingfang_bold.ttf`，`resource-manifest.json` 已由 `--write-manifest` 扩展为 160 文件
  （含 `spine.js`/PNG/font/audio/spine）；relay 下载支持非 ASCII 文件名 URL 编码。
  上述“保持 27 个文件/未上传”仅为本 ADR 当时状态。
  - 加载页/健康游戏提示/适龄提示的实际启动流程；
  - 原版预置体级动画曲线、字体资产（pingfang 等）与音频触发时机的逐项对齐；
  - 礼物图标/强化/羁绊在程序化兜底模式下的程序化美化（当前保持文字/SVG 兜底可玩）。
