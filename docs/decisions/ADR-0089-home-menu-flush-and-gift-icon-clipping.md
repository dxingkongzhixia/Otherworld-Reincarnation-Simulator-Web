# ADR-0089：桌面主页右栏齐平与礼包图标裁切修复

- 状态：已接受
- 日期：2026-12-16
- 关联：`web/style.css`、`tools/test_screen_adaptation.mjs`

## 问题（用户反馈）

1. **右栏不齐平**：上一版顶部「存档导入 / 导出」「启用 v4 存档」工具行铺满右栏容器宽度（465px），
   但主菜单飘带按钮用 `background-size: contain` 在容器内水平居中，实际可见飘带只有约 362–367px，
   比顶部工具行每边窄约 50px，视觉上工具栏、主菜单飘带、继续按钮不在同一左右边界；
2. **礼包图标被裁切**：`GiftBtn.png` 是 128×128 方形（六边形 + 底部「礼包」文字），之前 `.img-gift`
   按钮盒高度被压到 40–52px、背景图却固定 68–74px，CSS 背景被按钮自身 border-box 裁切；再把负
   margin 叠在「继续上一世」上方，导致「礼包」文字显示不全。

## 决策 / 实现

桌面层 `@media (min-width: 760px) and (min-height: 540px)`：

- `#screen-home .menu .img-btn`：`width:100%; height:auto; aspect-ratio:405/75`（进入转生
  `431/81`）`background-size:100% 100%`，飘带按原图比例铺满右栏宽，与顶部工具行、继续上一世按钮
  左右边缘严格齐平；`#screen-home .menu .img-gift`：`width:clamp(64px, 9vh, 80px); aspect-ratio:1;
  margin-top:0; background-size:100% 100%`，图标与「礼包」文字完整显示且左缘与飘带齐平。
- 手机/短屏（非桌面）通用修复：`max-height:1200/920/680px` 档位把 `.img-gift` 背景改为
  `contain` + `left center`、去掉负 margin，使按钮盒高度与图标一致，不再裁切。
- `tools/test_screen_adaptation.mjs` 新增断言：主菜单飘带 `background-size:100% 100%` 且宽度/左右
  边界与顶部工具行、继续按钮一致；礼包按钮 1:1（宽高相等且 ≥60px）且 background-size 100% 100%。

## 验证

```text
node tools/test_screen_adaptation.mjs    135/135 PASS
node tools/test_fallback_mode.mjs        PASS
node tools/e2e_local.mjs                 PASS
```

截图核对：1300×870 / 1366×768 桌面主页——顶部存档工具、三条紫金飘带、继续上一世左右边缘齐平；
礼包六边形与「礼包」文字完整显示、与飘带左缘对齐；手机 390×844 主页一屏内且礼包文字完整。
