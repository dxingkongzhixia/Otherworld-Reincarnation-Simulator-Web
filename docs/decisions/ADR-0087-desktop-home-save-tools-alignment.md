# ADR-0087：桌面主页存档工具上移并与主菜单对齐

- 状态：已接受
- 日期：2026-12-16
- 关联：`web/style.css`（M7 桌面层）、`tools/test_screen_adaptation.mjs`

## 问题（用户反馈）

电脑浏览器版主页中，「存档导入 / 导出」与「启用 v4 存档」位于右栏最底部（版本/存档提示下方），
两个按钮按文字宽度自适应、水平和垂直都没有和主菜单对齐，看起来零散。用户要求把它们放到上边并对齐。

## 决策 / 实现

在桌面层 `@media (min-width: 760px) and (min-height: 540px)` 的 `.home-side` flex 列中：

- `.home-tools { order: -1; width: 100%; margin: 0 0 14px; gap: 10px; }` 把存档工具行移动到
  `.menu` 主菜单上方；
- 两个 `.store-mode-btn` 设 `flex: 1 1 0; min-width: 0; min-height: 38px; text-align: center;`，
  等宽平分右栏，左右边缘与主菜单按钮严格对齐；
- `.remote-account`（登录云端时显示）设为整行 `flex: 1 1 100%` 居中，不破坏按钮行对齐；
- 仅桌面布局生效，手机竖屏（`display: contents` 单列布局）保持不变；程序化兜底模式在桌面同样受益。

## 验证

- `tools/test_screen_adaptation.mjs` 新增桌面断言「存档导入/启用放在菜单上方且与菜单左右对齐」，
  1366×768 / 1024×768 / 1920×1080 均通过；共 **126/126 PASS**；
- 1300×870 截图核对：右栏顶部两按钮与下方主菜单等宽对齐，视觉整齐。
