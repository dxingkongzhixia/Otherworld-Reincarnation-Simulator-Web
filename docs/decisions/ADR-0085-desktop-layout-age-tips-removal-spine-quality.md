# ADR-0085：桌面端全屏多栏布局、移除适龄提示入口、Spine 立绘清晰度与动画修复

- 状态：已接受（修订 ADR-0084 的电脑端布局与 ADR-0078 的 AgeTips 部分；其中世界选择的三列布局已被
  ADR-0086 修订为原版 WorldSelectPanel 2×2 面板）
- 日期：2026-12-16
- 关联：`web/index.html`、`web/style.css`、`web/app/ui.js`、`web/spine.js`、`web/app/meta-ui.js`、
  `tools/test_screen_adaptation.mjs`、`tools/test_restoration_intro_ui.mjs`、
  `tools/test_restoration_audio_triggers.mjs`、`tools/e2e_media.mjs`、`docs/TESTING.md`、
  `docs/REVERSE.md`、`docs/RESTORATION-MATRIX.md`

## 问题（用户反馈）

1. **电脑端适配不对**：ADR-0084 把桌面做成了居中的 9:16 窄条舞台，宽屏下两侧是大片空黑边，
   主页、健康游戏忠告等页面与浏览器窗口比例严重不匹配；
2. **适龄提示多余**：主页左下角的 12+ 角标与占位弹层（AgeTips）用户明确表示可以不要；
3. **羁绊立绘清晰度与动画**：
   - 立绘画布只占 260px 高的小舞台、且 DPR=1 时按 1× 渲染，人物在桌面上发虚/有锯齿；
   - 一次性动画（聊天 `animation_3` / 送礼 `animation_4`）播完后 `Spine` 停在最后一帧，
     待机循环不会恢复，角色看起来“卡死/不动”；
   - 另外在 `file://` 下 Chrome 禁止 WebGL 上传本地 `file://` 图片纹理（`texImage2D` 抛
     `SecurityError`），画布空白但状态仍是 ready、静态头像又被隐藏。

## 决策 / 实现

### 1. 桌面端全屏响应式布局（`@media (min-width: 760px) and (min-height: 540px)`）

- 解除 `--stage-max: 600px` 限制：`--stage-w: 100vw`、`--stage-left: 0px`，`#app` 铺满视口，
  `.screen` 背景全屏铺满（`UpdateBg`/`XiuxianBg`/`fantasy_bg`），内容用
  `padding: calc(max(32px, (100vw - 1120px) / 2) + safe)` 限制在 1120px 内居中；
- 主页新增 `.home-layout > .home-hero + .home-side` 包装层（手机上 `display: contents` 保持原单列）：
  桌面左栏为 logo/副标题/剧情面板，右栏为主菜单/继续上一世/版本/存档工具，左右两栏居中；
- 世界选择：三列卡片同一行（深色渐变改为底部压暗以突出文字），随机/返回按钮居中收窄；
- 属性分配：四维两列网格 + 三列天赋预览；天赋选择：两列网格；强化：左属性面板 + 右加点列表两栏；
- 游玩：世界背景全屏；HUD 在 ≥1040px 宽时改为单行 8 列、宽度上限 1120px；内容卷轴居中宽 880px，
  底部继续按钮 320px 居中；窄桌面（760–1039px）仍是 4×2 HUD + 860px 卷轴；
- 羁绊：`.meta-panel` 内用 CSS Grid 做左右两栏（左立绘舞台 340–520px 高，右信息条目/心形），
  舞台背景 `RoleContentBg` 用 `cover` 避免拉伸，桌面上整页一屏内；
- 礼包码/结算：居中单列 680px；健康游戏忠告：图片垂直水平居中且不超过视口；
  加载页 logo/状态/进度条宽度在桌面收窄居中；启动阶段同时隐藏右上角插件按钮；
- 未达到桌面宽高阈值（如 844×390 横屏手机）仍沿用 ADR-0084 的居中 9:16 舞台 + 侧边安全区。

### 2. 移除适龄提示（12+）入口

- 删除 `web/index.html` 的 `#btn-age-tips` 与 `#age-tips-panel` DOM；删除 `web/app/ui.js` 的
  `bindAgeTips`/`closeAgeTips` 逻辑；对应 CSS 保留但不再有匹配元素；
- 健康游戏忠告（AdvicePage）与加载页启动流程保留（ADR-0078），仅移除 12+ 入口；
- 相关回归更新：`test_restoration_intro_ui.mjs` 改为断言 12+ 按钮/弹层不存在；
  `test_restoration_audio_triggers.mjs` 改为断言主页不存在 `#btn-age-tips`；`test_screen_adaptation.mjs`
  同样断言不存在。

### 3. 羁绊 Spine 立绘清晰度与动画

- `web/spine.js`：
  - 画布分辨率改为 `Math.min(3, Math.max(2, devicePixelRatio * 1.25))`，桌面 DPR=1 也按 2× 超采样，
    再由 CSS 缩小显示；基础贴图设 `scaleMode = LINEAR` 并开启 `mipmap`（WebGL2 下缩小采样更干净）；
  - `spine.state.addListener({ complete })`：非待机动画（`animation_3/4/5`）播放完成后自动回到当前角色
    的待机循环（`animation_2` SR / `animation_1` SSR）；`#bd-anim`「换动作」只在待机动画上循环，
    其余按一次性播放后回待机；解决聊天/送礼后角色冻结在最后一帧的问题；
  - `file://` 协议下直接返回 `status='failed'`（`lastError` 说明原因），不创建 WebGL 画布，
    保留静态头像 `#bd-avatar` 兜底，避免空白画布与 `SecurityError` 每帧报错；
- `web/style.css`：手机立绘舞台由固定 260px 加高为 `clamp(280px, 36vh, 340px)`；桌面舞台随右栏
  高度拉伸到 340–520px，人物大约放大 1.5–2 倍；
- `tools/e2e_media.mjs`：`file://` 模式断言降级为静态头像且无画布/`spine-on`；`http://` 模式继续断言
  Spine ready、5 段动画、画布尺寸与静态头像隐藏。

### 4. 测试更新

- `tools/test_screen_adaptation.mjs` 改为自起临时静态 HTTP 服务（避免 `file://` 下 WebGL 降级干扰），
  覆盖 1366×768 / 1024×768 / 1920×1080（桌面全屏 + 左右两栏主页 + 三列世界 + 两列天赋/属性 +
  宽 HUD/卷轴 + 羁绊两栏一屏内 + 立绘 2× 超采样 + 待机/聊天 5.33s 后恢复待机/换动作动画）、
  390×844 手机（单列 + 立绘超采样）、393×852 安全区、844×390 横屏侧边安全区；共 **114 项断言 PASS**；
- 全量门禁仍为 63 步（未新增步骤），fast gate 仍为 33 步。

## 验证

```text
node tools/test_screen_adaptation.mjs          123/123 PASS（ADR-0086 补充世界选择原版美术断言后）
node tools/check.mjs --json                   33/33 PASS（fast）
node tools/test_restoration_intro_ui.mjs       PASS
node tools/test_restoration_audio_triggers.mjs PASS
node tools/test_restoration_bond_ui.mjs        PASS
node tools/e2e_media.mjs                       PASS
node tools/e2e_local.mjs / e2e_run.mjs         PASS
node tools/test_fallback_mode.mjs              PASS
node tools/test_restoration_play_ui.mjs        PASS
python tools/test_m4_ui.py / test_resource_guard.py PASS
```

截图核对：1300×870 / 1920×1080 / 1024×768 主页两栏、世界三列、天赋两列、属性两列、游玩 8 列 HUD +
宽卷轴、强化两栏、羁绊左大立绘右信息、健康游戏忠告全屏居中、加载页居中；390×844 主页一屏内且无 12+
角标，羁绊立绘变大且边缘清晰。

## 剩余

- 手机横屏（<540px 高）仍用居中 9:16 舞台，不做横屏专用布局；
- `file://` 下 Spine 为静态头像降级（浏览器安全限制，不改动 `web/data/spine.js` 资源与 relay manifest）；
- 真机 iOS/Android 系统 UI 显隐时安全区变化仍待验证。
