# ADR-0119：事件设计器清晰缩放（CSS zoom + 外层平移，替代 transform:scale）

- 状态：已接受（本地改动）
- 日期：2026-12-18
- 关联：`web/designer.html`、`web/designer.css`、`web/designer.js`、`tools/test_event_designer_browser.mjs`、`docs/EVENT-DESIGNER.md`、`ADR-0116`、`ADR-0118`

## 背景

用户反馈拖动或放大缩小后节点文字变模糊。原因：画布缩放原先在 `#d-world-layer` 上使用 `transform: translate(...) scale(zoom)` 且带 `will-change: transform`，浏览器把包含文字/SVG 的层按 1x 栅格化成位图后再放大（放大到 148%/219% 时文字和边线发糊）。

## 决策

### 1. 缩放改用 CSS `zoom`
- `#d-world-layer` 不再使用 `scale()`；外层新增 `#d-world-view` 负责平移（整数像素 `left/top`），内层 `#d-world-layer` 用 `zoom: <比例>` 缩放。
- CSS `zoom` 由浏览器按目标比例重新排版并重新栅格化文本/边框/SVG，因此拖动、放大、缩小到任意比例文字都保持清晰（Chrome/Edge/Safari 支持；Firefox 126+ 支持）。
- 保留降级：若 `typeof layer.style.zoom === 'undefined'`（旧浏览器），退回 `transform: scale()` + `transform-origin: 0 0`。
- 去掉 `will-change: transform`，避免图层缓存位图被复用。
- 平移坐标取整（`Math.round`）降低亚像素发虚；指针拖拽/缩放换算仍用未取整的 `state.view.x/y/zoom`，交互精度不变。
- 节点拖拽、滚轮缩放、适应窗口、聚焦居中、小地图坐标计算沿用原 `state.view`（外层平移层坐标 = 画布坐标 + view，节点坐标 × zoom 由 CSS 完成）。

### 2. 验证
- 浏览器 E2E 增加断言：点击放大后 `#d-world-layer` 的 `style.zoom > 1`、`style.transform === 'none'`、`#d-world-view` 的 `style.transform === 'none'` 且 `style.left` 为像素值（确保没有回退到 `transform:scale`）。
- 实测在 1600×900 视口点击放大到 219% 后节点/连线保持锐利；修仙 `#2002036` 148%/219% 手测截图文字清晰。
- 门禁规模不变：fast 37 / full 63；`EXPECTED_ENGINE_DIGEST` 与游戏数据不变。

## 后果

- 拖动/缩放画布不再让节点文字、徽标、连线和 SVG 边框变糊，放大查看细节更清楚。
- 不再使用 `will-change` 合成层，缩放时浏览器需重新栅格化文字（属正常开销，节点数受局部邻域限制，流畅可接受）。
- 仅影响设计器视图变换，不影响事件数据/overlay/引擎/存档。
