# ADR-0084：电脑 / 手机 / 异型屏三档屏幕适配（9:16 舞台 + 安全区）

- 状态：已接受（电脑端布局与适龄提示部分已被 ADR-0085 修订：桌面改为全屏多栏布局、移除 12+ 入口；
  手机与异型屏安全区规则继续适用）
- 日期：2026-12-16
- 关联：`web/index.html`、`web/style.css`、`tools/test_screen_adaptation.mjs`、`tools/check.mjs`、
  `docs/TESTING.md`、`docs/REVERSE.md`、`docs/RESTORATION-MATRIX.md`

## 问题

此前网页只做了 `#app { max-width: 520px; margin: 0 auto }` + 大量 `100vh`/`100vw` 写法，没有真正的屏幕适配：

1. **电脑横屏**：`480×900` 竖屏比例只在窄窗口好看；1366×768 上主菜单内容（`830px`）超出视口需要滚动，
   1920×1080 时舞台放大到 520/600 宽后主菜单高达 `1178px` 同样溢出；
2. **手机**：主菜单 `390×844` 也高出视口 `3px`；浏览器地址栏伸缩时 `100vh` 与实际可视高度不一致；
3. **异型屏**：`index.html` 没有 `viewport-fit=cover`，没有读取 `env(safe-area-inset-*)`；刘海/灵动岛/底部指示条
   会遮住 HUD、装饰按钮与底部操作栏；
4. **固定控件**：`#btn-mute`、插件入口用 `right: 12px` 相对视口定位，桌面居中舞台时跑到舞台外的“黑边”上；
5. **游玩页**：`html.ui-art-ready #screen-play { min-height: 100vh }` 优先级高于 `.screen`，未跟随
   `dvh` 与安全区；`.log` 高度写死 `100vh - 300px`。

## 反汇编 / 场景证据

- `level0` 场景：`CanvasScaler` 参考分辨率 **1080×1920**（9:16），全屏页面节点均为 `1080×1920`；
- `SafeArea.Update`（RVA `0xA8C894`）每帧调用 `UnityEngine.Screen$$get_safeArea`，与 `this.LastSafeArea`
  比较，变化时按 `Screen.safeArea` 重新锚定（`SafeArea` 组件挂在 `Canvas/SafeArea`，所有页面都在其下）；
- Android 原版游戏通过 `Screen.safeArea` 获得刘海/挖孔/底部手势条之外的安全矩形，网页对应
  `env(safe-area-inset-*)`。

## 决策 / 实现

1. **视口元信息**（`web/index.html`）：`viewport` 增加 `viewport-fit=cover`，并加 `theme-color=#0b0a1a`。
2. **舞台变量**（`web/style.css` `:root`）：
   - `--safe-top/right/bottom/left: env(safe-area-inset-*, 0px)`；
   - `--stage-h: 100vh`，`@supports (height: 100dvh)` 时切到 `100dvh`（跟随手机浏览器动态工具栏）；
   - `--stage-max: 600px`；`--stage-w: min(100vw, calc(var(--stage-h) * 9 / 16), var(--stage-max))`；
   - `--stage-left: calc((100vw - var(--stage-w)) / 2)`。
3. **三档布局**：
   - **电脑**：`#app` 为居中的 9:16 舞台（1366×768 → 432×768；1920×1080 → 600×1080，受 `--stage-max`
     上限约束），舞台外为深色星空背景 + 细描边/投影；
   - **手机**：`390×844` 等竖屏下舞台铺满宽度（高度由 9:16 决定，超宽时上下留白由视口高度限制）；
   - **异型屏**：所有 `.screen` 内边距、游玩 HUD、内容卷轴、底部按钮、适龄提示、弹层均叠加
     `--safe-*`；侧边有安全区（如横屏刘海/挖孔）时 `.log`/`.play-footer` 用左右外边距单独收窄，支持非对称
     安全区；固定控件 `#btn-mute`/`#isekai-plugin-toggle`/插件面板对齐到舞台边缘并避开底部安全区。
4. **主页垂直自适应**：分三档媒体查询（`max-height: 1200px / 920px / 680px`）按 `vh` + `clamp()` 压缩
   logo、面板、主菜单按钮、继续按钮与底部间距，保证 1366×768、1920×1080、390×844、393×852（安全区
   47/34）、360×640 下主页一屏内且 `12+` 适龄提示不被底部手势条遮挡。
5. **游玩页跟随舞台高度**：M6 层以同等优先级覆盖 `#screen-play { min-height: var(--stage-h) }`；
   `.log` 高度改为 `calc(var(--stage-h) - 300px - var(--safe-top) - var(--safe-bottom))`；
   `#isekai-plugin-panel` 的 `max-height` 统一改用 `var(--stage-h)`。
6. **新增全量门禁** `screen-adaptation`（`tools/test_screen_adaptation.mjs`，浏览器步骤，`--all` 62 → 63 步；
   fast 仍 33 步）：在 1366×768 / 1920×1080 / 390×844 / 393×852（安全区 top 47 / bottom 34）/
   844×390（左右安全区 21/21）下验证舞台宽度与居中、无横向溢出、主页一屏内、游玩 HUD 铺满舞台并避开
   安全区、卷轴/继续按钮/固定按钮在安全区内、重开按钮隐藏、侧边安全区收窄卷轴以及无 JS 报错。

## 验证

- `node tools/test_screen_adaptation.mjs`：**62/62 PASS**；
- 截图核对：桌面 1366×768（居中舞台 + 星空黑边）、1920×1080、手机 390×844、异型屏 393×852 主页/世界/
  天赋/属性/游玩/强化/羁绊均无横向溢出，安全区不遮挡内容；
- `node tools/check.mjs --json` fast gate **33/33 PASS**；`test_m4_ui.py`、`test_resource_guard.py` 均 PASS。

## 剩余

- 原版 `SafeArea.Update` 为每帧按 `Screen.safeArea` 重算锚点，网页用 `env(safe-area-inset-*)` + CSS 变量近似，
  仍需在真实 iOS/Android 浏览器上验证系统 UI 显隐时的变化；
- 超宽/横屏手机使用 9:16 舞台居中，左右由星空背景填充，不做横屏专用布局；
- 强化/羁绊列表页在 768 高桌面下仍可纵向滚动（内容本身超过一屏）。
