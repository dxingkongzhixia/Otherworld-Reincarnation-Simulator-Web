# ADR-0132：桌面游玩页纵向撑满视口，消除底部大块空白

- 状态：已接受
- 日期：2026-12-19
- 关联：`web/style.css`、`web/index.html`、`tools/test_screen_adaptation.mjs`
- 前置：ADR-0085（桌面响应式布局）、ADR-0130（静态脚本/样式版本查询参数）

## 背景

用户截图（1920×1080 屏幕约 150% 缩放，浏览器内容视口约 1707×817）显示：进入游玩页后 HUD、卷轴和「继续」按钮整体偏上，按钮下方到视口底边有一大块只剩蓝色背景的空白。

根因是桌面端卷轴高度用固定的视口减高公式，而 HUD 高度随断点变化：

- `#screen-play` 是普通块级流，内容从顶部依次排列，没有把剩余高度分给卷轴；
- 760–1039px 桌面用 4 列 HUD，会折成两行，因此旧公式预留了较高的 HUD；
- ≥1040px 改为单行 8 列（或在更宽时 HUD 仍受 1120px 限制），HUD 高度比两行时少约 110–140px，但 `@media (min-width:1040px)` 仍用 `height: calc(var(--stage-h) - 310px …)`；
- 1920×1080 这类高视口还叠加 `max-height: 640px` 封顶。

实测修复前（1707×817 视口）：`#screen-play` 高 817px，HUD 底约 69px，卷轴高约 507px，按钮底约 648px，距离视口底部约 169px 空白；1366×768 与 1920×1080 同样复现。

## 决策

只在桌面艺术主题（`@media (min-width: 760px) and (min-height: 540px)` 且 `html.ui-art-ready`）下，把游玩页改成纵向 flex 撑满视口：

- `#screen-play.active`: `display:flex; flex-direction:column; height:var(--stage-h); min-height:var(--stage-h)`；
- `.hud` 与 `.play-footer`: `flex:0 0 auto`（保持原宽度/居中/间距，不参与伸缩）；
- `.log`: `flex:1 1 0; height:auto; min-height:240px; max-height:none`，吃掉 HUD 与按钮之间的全部剩余高度；
- 删除宽屏媒体查询里旧的 `height: calc(var(--stage-h) - 310px …)` 覆盖，避免与 flex 抢高度；
- 桌面原有 `#screen-play` 底部内边距 32px 保持不变：它是视觉安全边距，不再表现为大块空白。

没有改动的部分：

- 手机/竖屏（<760px）仍是原来的块级布局与固定高度公式；异型屏安全区规则保持；
- `.choices.in-row` 仍在当前事件行内，不成为额外 flex 项；`#choices` 为空时 `display:none`；
- 桌面 `play.sidebar` 槽位仍为 `position:fixed`，不占流内高度；
- SimpleBar 滚动机制不变：外层 `#log` 的 flex 高度即真实高度，内部 `.simplebar-content-wrapper` 继续负责滚轮/触摸滚动；
- 仅修改 `web/style.css`，所以 ADR-0130 要求把 `web/index.html` 全部 61 个本地 JS/CSS 的 `?v=` 从 `20261219-8` bump 到 `20261219-9`（AGENTS.md 同步）。

## 验证

- `node tools/test_screen_adaptation.mjs`：新增桌面视口 **1707×817（缩放后浏览器视口）**，并新增两条桌面断言：
  - 「桌面游玩页撑满高度，继续按钮贴近底部安全区」：`8 <= vh - safeBottom - btnBottom <= 56`；
  - 「桌面卷轴吃掉 HUD 与继续按钮之间的剩余高度」：`log.height >= vh*0.5` 且 `6 <= btn.top - log.bottom <= 24`。
- 实测四个桌面视口均通过：1366×768 按钮底 736 / gap 32 / 卷轴高 595.3；1024×768 按钮底 736 / gap 32 / 卷轴高 456.2；1707×817 按钮底 785 / gap 32 / 卷轴高 644.3；1920×1080 按钮底 1048 / gap 32 / 卷轴高 907.3。`logToBtn` 均为 12px。合计 **202/202 PASS**。
- 在 1707×817 真实 Chrome 截图中，卷轴底 727、继续按钮 top 739 / bottom 785、页面 `scrollHeight=817`，底部只剩原设计的 32px 留白；截图存于 `_tmp/play-fixed-1707x817.png`（临时验证产物，不入库）。
- 长篇日志滚动复查（同一视口推进 24 次）：SimpleBar 仍接管，`wrapperClientHeight=640`、`wrapperScrollHeight=1313`，设置 `scrollTop` 后到 673，按钮仍固定在视口内（bottom 785）且不遮住卷轴内容。
- 回归：`node tools/check.mjs --all --json`（结果见交接单）。

## 影响与边界

- 只影响桌面宽度 ≥760px 且高度 ≥540px 的游玩页；其他屏幕、其他页面、游戏逻辑与存档均未改。
- 极矮桌面视口（如高度 540px）下日志最小 240px，底部安全边距仍保留；若未来加入更高的大字号/可选布局，应优先保持 flex 分配而不是恢复按断点猜 HUD 高度的减法公式。
