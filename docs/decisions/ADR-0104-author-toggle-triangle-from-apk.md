# ADR-0104：行卡作者开关改为 APK 原版小三角（点击展开作者/赞/踩）

- 状态：已接受
- 日期：2026-12-17
- 关联：`web/app/ui/log-view.js`、`web/app/play.js`、`web/style.css`、`tools/test_restoration_play_ui.mjs`、`docs/REVERSE.md §9.1`

## 背景

网页版此前在每条有作者的事件行内放了一个独立的「作者」下划线文字按钮，并在行底放了一个始终存在、仅作装饰的 `.row-triangle`（`aria-hidden="true"`）。用户指出作者信息位置不对，应该点击小三角展开隐藏的作者、点赞、点踩数。

## APK 反汇编侦察（libil2cpp.so / PlayingController）

- `PlayingController.add_author_toggle`（`0xA873A0`）：
  - 先在行 `row.transform` 下创建全宽、高 `42` 的条带（`ForAuthor`），再在其下创建 `48×31.5` 的三角 Image（静态 `triangle_sprite`，`Resources.Load` 缓存）；三角设 `preserveAspect=true`。
  - 读取 `record.author`（`+0x48`），`Trim()` 后判断是否为空：空作者时把三角 Image `enabled=false`，且**不挂 Button**（提前返回）；非空作者才给**三角 GameObject** `AddComponent<Button>()`，`Selectable.targetGraphic = 三角 Image`、`transition=None`，并给 `onClick` 添加监听闭包 `<>c__DisplayClass30_0.<add_author_toggle>b__0`（`0xA88A98`）。
  - 点击闭包：若作者面板尚未创建则调用 `create_author_panel`（`0xA88010`）并缓存；`panelVisible` 取反后 `SetActive`；读取行高常量 `0x376eac = π`，把三角 `localRotation` 在 `z=0` / `z=180°` 间切换（无插值）。
- `PlayingController.create_author_panel`（`0xA88010`）：
  - 面板 GameObject 以 `row.transform` 为父物体（因此位于行内容与三角条带之后，由行 `VerticalLayoutGroup` 排在下方并撑高整行）。
  - 文本 = `作者：` + (`author` 或 `佚名`) + `    赞 ` + `like`（`+0x50`）+ `    踩 ` + `dislike`（`+0x58`）。
  - `Text`：`fontSize=20`、颜色 `(0.62,0.55,0.47,1)`、`alignment=MiddleLeft(3)`、`horizontalOverflow=Wrap`、`verticalOverflow=Overflow`、`supportRichText=true`；面板高度约 34。
- 原版实机截图 `probe-2.png` / `07-choice.png` 中行内不存在独立「作者」文字；每行只有底部居中的金色小三角。

## 决策

1. **三角本身就是开关**：`AuthorBar` 的 `<button class="author-toggle">` 内只有一个 `<span class="row-triangle" aria-hidden="true"></span>`，不再显示「作者」文字；增加 `aria-label="作者信息"` 与 `aria-expanded`。
2. **仅作者非空显示三角**：Preact `LogRow` 与无 Preact 的 `appendEventRow` 都只在 `row.author` / `rec.author` 非空时渲染 `AuthorBar`；移除了原本始终存在的独立 `.row-triangle`。
3. **位置对齐原版**：`.row-author-bar` 从 `.row-body` 移出，成为 `.event-row` 的整行网格子项（`grid-column: 1 / -1`），使三角在整行宽度内居中（不再偏向正文列）；点在正文、delta、选项/已选文本之后。点击展开后，作者面板在三角下方显示并撑高行卡。
4. **展开态与样式**：`aria-expanded="true"` 时三角 `rotate(180deg)`（指向展开方向）；三角尺寸按宽度缩放（桌面约 30×19，手机约 16×11，保留透明按钮命中区 44×34）；面板去边框/去底色，文字使用原版颜色 `rgba(158,140,120,1)`、`MiddleLeft` 左对齐、允许换行。
5. **保持 DOM 契约**：`.row-author-bar`、`.author-toggle`、`.row-author-panel[hidden]`、`.row-triangle[aria-hidden]` 类名全部保留；`AuthorBar` 仍用 `useState` 局部开关并 `stopPropagation`，无 Preact 回退同步实现。

## 验证

- `node tools/test_restoration_play_ui.mjs`：新增断言「三角位于 `.author-toggle` 内」「按钮有 aria-label」「初始三角形 transform=none」「点击后 aria-expanded=true、三角已旋转、面板文本含作者/赞/踩」；PASS。
- `node tools/test_screen_adaptation.mjs`：137/137 PASS。
- `python tools/test_m4_ui.py`、`node tools/test_fallback_mode.mjs`：PASS。
- 桌面/手机截图：`_tmp/ai-hq-samples/author-desktop-closed.png`、`author-desktop-open.png`、`author-mobile-closed.png`、`author-mobile-open.png`。

## 后果

- 作者/赞/踩信息默认隐藏，只有点小三角才展开；未挂作者的行不再显示多余三角。
- 没有资源/manifest 变化；relay 无需更新。
