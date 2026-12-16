# ADR-0086：世界选择页按原版 WorldSelectPanel 美术复刻

- 状态：已接受（修订 ADR-0085 的桌面三列世界选择）
- 日期：2026-12-16
- 关联：`web/index.html`、`web/style.css`、`tools/test_screen_adaptation.mjs`、`docs/UI-SPEC.md`、
  `docs/TESTING.md`、`docs/REVERSE.md`、`docs/RESTORATION-MATRIX.md`

## 问题（用户反馈）

用户反馈「世界选择的美术需要深挖下，apk 没这么丑」。对照 `level0` 场景与 APK 原始贴图发现，网页版之前
并没有按原版做世界选择页：

1. 原版是 **MohuBg 全屏模糊背景 + 居中 ChoseWorldBg 黑金半透明面板 + 2×2 四张原版卡片 + 面板左上
   ReturnUpBtn 返回**；网页却自己做了 3 列卡片 + 独立「随机世界/返回」横条，并把 `ChoseWorldBg` 当成
   列表的底图硬拉；
2. 原版卡片贴图 `choseWorld_Mohuan/Xiuxian/Random`、`PleaseWait_1` 本身已经画好完整卡框与「魔法 / 修仙 /
   随机进入 / 敬请期待」字样；网页又用 `background-size: cover` 裁切、叠加旧 `::before` 深色渐变和
   `::after` 角标（`boxbgnobtn` 等），并另外覆盖 `<b>魔幻世界</b><small>…</small>` 文案；
3. 卡片源图只有 177×208（`PleaseWait_1` 216×255），桌面全宽三列把卡片放到 345px+ 再叠暗色遮罩，
   看起来又暗又糊，和 APK 里清爽明亮的卡面完全不同；
4. 原版返回是面板左上角 `ReturnUpBtn` 图标按钮，不是底部整条返回栏。

## 原版场景证据（`_tmp/scene-full.json` / `docs/UI-SPEC.md`）

`Canvas/SafeArea/Pages/StartPage/WorldSelectPanel`（1080×1920）：

| 节点 | 锚点/位置（相对 Panel 873×1254） | 尺寸 | 贴图 |
|---|---|---|---|
| `Dim` | 全屏 1080×1920 | — | `MohuBg`（720×1280，主页模糊背景） |
| `Panel` | 居中 50%/50% | 873×1254 | `ChoseWorldBg`（582×836，半透明黑底 α153 + 金边 + 标题「选择你要转生的世界」） |
| `Magic` | 右上，right -75 / top -244.5 | 330×387 | `choseWorld_Mohuan`（177×208，内含「魔法」） |
| `Xiuxian` | 左上，left 75 / top -244.5 | 330×387 | `choseWorld_Xiuxian`（178×208，内含「修仙」） |
| `Random` | 右下，right -75 / top -699.09 | 330×387 | `choseWorld_Random`（177×208，内含「随机进入」） |
| `City` | 左下，left 75 / top -699.09 | 324×382.5 | `PleaseWait_1`（216×255，内含「敬请期待」） |
| `Back` | 左上 centre (65, -65) | 73.5×69 | `ReturnUpBtn`（49×46） |

`WorldSelectController`：`pick_magic→select(0)`、`pick_xiuxian→select(1)`、`pick_city→select(2)`、
`pick_random→Random.Range(0,2)`；`show/hide` 只切面板显隐，无额外开场动画。

## 决策 / 实现

1. **HTML 结构**（`web/index.html` `#screen-world`）：
   - `.world-panel` 包裹 `.world-list` 与 `.world-back`；
   - 4 张卡片 DOM 顺序按视觉阅读顺序：`w-xiuxian`、`w-magic`、`w-city`(disabled)、`w-random`（保留
     `id="btn-world-random"`，`play.js` 绑定不用改）；
   - 每张卡片内文字改为 `.world-card-label`（仅兜底模式显示；原版模式隐藏，卡片文字由贴图自带），
     按钮加 `aria-label`；返回按钮 `#btn-world-back[data-back="home"]` 保持原有导航/音效语义。
2. **原版模式 CSS（`html.ui-art-ready`）**：
   - `#screen-world` 背景 `MohuBg` 居中铺满；隐藏 `.stars`；
   - `.world-panel` 宽 `min(92vw, calc((var(--stage-h) - 24px - safe-top - safe-bottom) * 582 / 836), 520px)`，
     `aspect-ratio: 582/836`，背景 `ChoseWorldBg` 100% 100%，`drop-shadow`；
   - 卡片按原版 873×1254 的百分比绝对定位：修仙 `8.59%/19.50%`、魔法 `53.61%/19.50%`、都市
     `8.59%/55.75%`（宽 37.11%）、随机 `53.61%/55.75%`，宽 37.81%，`aspect-ratio: 177/208`，
     `background-size: 100% 100%` 完整显示原图（不再 cover 裁切/加渐变），hover 仅轻微放大+提亮；
   - 面板尺寸上限使桌面卡片约 195px 宽、贴近 177px 源图（1366×768 下几乎 1:1），手机卡片约 136px
     （缩小采样），避免再被拉伸发糊；
   - 禁用旧 `::before` 暗色渐变、`::after` 角标以及 `#btn-world-random::after` 装饰（`content: none`）；
   - 返回按钮 `ReturnUpBtn` 定位于面板左上 `left 3.25% / top 2.45% / width 8.6%`。
3. **程序化兜底模式**（`html:not(.ui-art-ready)`）：保留文字卡片 + 圆形字徽，新增 `.w-random::before`
   「随」字徽、由 `.world-panel::before` 生成标题「选择你要转生的世界」、`.world-back::before` 显示
   「返回」；布局仍为单列卡片。
4. **测试**：`tools/test_screen_adaptation.mjs` 桌面世界选择断言改为：4 张卡片 2×2 位置关系
   （修仙左上/魔法右上/都市左下/随机右下）、面板居中且比例 836/582 并一屏内、四张卡背景为原版贴图且
   `background-color` 透明 + `::before` 为 `none`、`MohuBg` 背景且卡片不超出面板；共 123 项断言。

## 验证

```text
node tools/test_screen_adaptation.mjs    126/126 PASS（含 ADR-0087 桌面存档工具对齐断言）
node tools/test_fallback_mode.mjs        PASS
node tools/test_restoration_audio_triggers.mjs PASS
node tools/test_plugin_entry.mjs         PASS
node tools/e2e_local.mjs                 PASS
node tools/check.mjs --json              33/33 PASS（fast）
```

截图核对：桌面 1300×870 / 1920×1080 与手机 390×844 世界选择页均为原版 MohuBg 模糊背景 +
ChoseWorldBg 黑金面板 + 2×2 明亮原版卡片 + 左上返回箭头，无暗色遮罩与多余文案。

## 剩余

- 原版 `WorldSelectPanel` 的卡片按压/悬停没有独立动画资源，网页只保留轻量 scale/brightness 反馈；
- 都市世界卡片仍按原版「敬请期待」禁用。
