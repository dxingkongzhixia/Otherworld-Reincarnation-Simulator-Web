# ADR-0100：`update_milestones` 直接写值与原版 Text Outline 描边

- 状态：已接受（收尾遗留项：`update_milestones` 逐帧补间、字体描边细节）
- 日期：2026-12-17
- 关联：`web/style.css`、`web/app/meta-ui.js`、`web/app/ui/attrs-screen.js`、`web/app/ui/log-view.js`、
  `tools/test_m4_ui.py`

## 1. update_milestones 无逐帧补间（反汇编核对）

重新反汇编 `SoulBondController.update_milestones`（0xA92C38，320 条指令）确认：

- 只有对 `milestone_hearts[i].color`（Image.Graphic.color，0xA92DE0 附近）与
  `milestone_labels[i].color`（Text.Graphic.color）各一次直接 setter 调用，以及标签 `text` 设置；
- 没有协程/Update/时间插值/动画曲线调用；原版刷新时就是立即写最终颜色，不存在“逐帧补间”。

网页调整：删除 `.bond-heart` 的 color/opacity/filter 过渡与 `.bond-heart-tip` 的 color 过渡，
使达标状态切换为直接写色（保留 clickable 心形的交互 transform/背景过渡，属于网页可达性增强）。
颜色值保持原版：
- 心形未达 `(0.35,0.35,0.4,0.8)` / 达标 `(1,1,1,1)`；
- 标签未达 `(0.5,0.5,0.5,1)` / 达标 `(1,0.84,0.55,1)`（`#808080` / `#ffd68c`）。

## 2. 原版 Text Outline 组件（level0 场景）

从原版 `level0` 场景 MonoBehavior（脚本 `Outline`，uGUI Outline 字段：`m_EffectColor` 16 bytes、
`m_EffectDistance` 8 bytes、`m_UseGraphicAlpha` bool）解出全部 7 个 Outline 组件（仅 4 类 Text）：

| 对象路径 | Text.fontSize | Outline color | Outline distance | useGraphicAlpha |
|---|---|---|---|---|
| `Pages/PropertyPage/.../CanAttT`（可用属性） | 44px | (0, 0, 0, 0.9) | (2.5, -2.5) | 1 |
| `PlayingPage/FantasyWorld/.../MsgChoice/Ctrl/Yes_Btn/Text` | 42px | (0.251, 0.243, 0.243, 1) | (1.545, -1.65) | 1 |
| `PlayingPage/FantasyWorld/.../MsgChoice/Ctrl/No_Btn/Text` | 42px | (0.251, 0.243, 0.243, 1) | (1.545, -1.65) | 1 |
| `PlayingPage/XiuxianPage/.../MsgChoice/Ctrl/Yes_Btn/Text` | 39px | (0.545, 0.443, 0.31, 1) | (3, 3) | 1 |
| `PlayingPage/XiuxianPage/.../MsgChoice/Ctrl/No_Btn/Text` | 39px | (0.545, 0.443, 0.31, 1) | (3, 3) | 1 |
| `PlayingPage/FantasyWorld/Content/EndView/Btn_1/Text`（分享人生） | 48px | (0, 0, 0, 0.8) | (2, -2) | 1 |
| `PlayingPage/FantasyWorld/Content/EndView/Btn_2/Text`（重入轮回） | 48px | (0, 0, 0, 0.8) | (2, -2) | 1 |

uGUI Outline 以四向副本 (±dx, ±dy) 绘制零模糊描边，CSS 用四向 `text-shadow` 0 模糊还原，距离按
原字号换算为 `em`：

- `#screen-attrs .attr-head > span`：`.057em` ×4，`rgba(0,0,0,.9)`；
- 游玩行内选项按钮：默认魔幻 `.037em/.039em` ×4，`rgba(64,62,62,1)`；修仙
  `[data-world="xiuxian"]` `.077em` ×4，`rgba(139,113,79,1)`；文字色对齐原版 Text.color = `#fff`；
- 结算页按钮：美术模式文字烘焙在 `sharelife/returnlife` 贴图中（font-size:0）；兜底模式
  `#screen-death .death-actions .btn` 应用 `.042em` ×4 `rgba(0,0,0,.8)`。

## 验证

- `python tools/test_m4_ui.py` 增加 Outline CSS 常量与 `.bond-heart-tip` 无 transition 静态断言，PASS。
- `node tools/test_restoration_audio_triggers.mjs`（心形提示/颜色类行为）PASS；
  `node tools/test_restoration_play_ui.mjs`、`node tools/e2e.mjs`、`node tools/test_fallback_mode.mjs` PASS。
