# ADR-0075：羁绊礼物面板覆盖层（build_gift_panel / open_gift_panel / close_gift_panel）

- 状态：已接受
- 日期：2026-12-15
- 关联：`web/app/meta-ui.js`、`web/index.html`、`web/style.css`、
  `tools/test_restoration_bond.mjs`、`tools/test_restoration_bond_ui.mjs`、`tools/e2e_meta.mjs`、
  `docs/REVERSE.md §12`

## 反汇编证据（`libil2cpp.so` + `script.json`）

- `SoulBondController.build_gift_panel`（`0xA91514`）：
  - 新建 `GameObject("GiftPanel")`（名称字面量槽 `0x15FC4F0`），挂到 `page_root`（字段 0x38）；
    `RectTransform` 锚点 `(0.5, 0)`、pivot `(0.5, 0)`、`sizeDelta = (1080, 400)`、
    `anchoredPosition = (0, 220)`，是贴底面板而不是全屏弹窗；
  - 标题文本 `GiftTitle` 的值为 `选择礼物拖到白洛竹身上`（字面量 `0x165D9E0`），字号 30；
  - `GiftCount` 文本初始为空，刷新时写入；`GiftClose` 按钮的文字是 `×`（字面量
    `0x165D3D0`），字号 40；
  - `GiftGrid`（字面量槽 `0x15FC4E0`）为子节点，`sizeDelta = (1000, 270)`、
    `anchoredPosition = (0, -25)`；
  - 方法结尾对 `GiftPanel` 调 `SetActive(false)`（`0xA91A80..8C`）。
- `rebuild_gift_grid`（`0xA91D04`）：先销毁 `GiftGrid` 的全部子节点，再 `load_gifts()`；
  用除以 7 的 magic 数 `0x24924925` 算出 `row = i / 7`、`col = i % 7`；
  `add_gift_cell` 的位置为 `x = col * 150 - 450`、`y = row * (-135) + 65`。
  这对应 **7 列 × 2 行**、共 14 个礼物格，格大小 140×125。
- `add_gift_cell`（`0xA91EBC`）：
  - 礼物格同时挂 `Button`（点击送礼）和 `GiftDragItem`（拖拽释放送礼）；
  - 图标取 `gift_sprite(item.id)`，`preserveAspect = true`；
  - 三个文本：`Name`（`item.name`，字号 16）、`Price`（`灵元 ` + `item.price`，
    字号 14）、`Exp`（`+` + `exp_today`，bonus 日追加 ` +20%` 并换色，字号 14）。
- `refresh`（`0xA8F994`）：
  - `gift_count_text` 的格式为 `礼物次数：` + `gift_number` + `/` + `gift_number_max`
    （字面量 `0x165D980`、`0x1653228`）；
  - `gift_stock_text` 若存在，格式为 `礼物 ` + `gift_number`（字面量 `0x165D968`）；
    当前 `build_gift_panel` 只给 `gift_count_text` 赋值，`gift_stock_text` 在构建出的面板里为空；
  - 方法末尾检查 `gift_panel.activeSelf`，为真才调用 `rebuild_gift_grid`
    （`0xA9043C..4C`）。
- `open_gift_panel`（`0xA93D3C`）：`AudioManager.click()` → `rebuild_gift_grid()` →
  `gift_panel.SetActive(true)` → `SetAsLastSibling()`；随后在 controller 的 transform 下
  `Find("Close")`（字面量槽 `0x15FC220`），找到就再 `SetAsLastSibling`。
  这个根级 `Close` 对象的具体形态未单独反汇编确认，按关闭点击区/关闭按钮理解。
- `close_gift_panel`（`0xA93E68`）：`AudioManager.back()` → `gift_panel.SetActive(false)`。
- `build` 里两个图标按钮：
  - `GiftButton`（名称字面量槽 `0x15FC1C0`、sprite `GiftBtn`，`0xA8EF3C`）；
  - `TalkButton`（名称槽 `0x15FC2A0`、sprite `TalkBtn`，`0xA8F06C`）。
  结合 `open_gift_panel` 无其它入口，可确认羁绊页有独立的礼物与聊天入口按钮。

## 决策

1. **面板化**：将礼物网格从主页面移入 `#bd-gift-panel` 底部覆盖层；`GiftButton` 的网页
   对应物是 `#bd-gift-open` 文本按钮（原版贴图 `GiftBtn` 未恢复）。面板默认隐藏，
   进入羁绊页时隐藏（对应 `OnEnable`），点「赠送礼物」才重建礼物格并显示
   （对应 `open_gift_panel` 的 `rebuild_gift_grid`）。刷新时只有面板打开才重建网格
   （对应 `refresh` 的 `activeSelf` 判断）。
2. **内容与原版对齐**：面板标题使用 `选择礼物拖到白洛竹身上`；计数使用
   `礼物次数：n/m`（去掉此前 `5 / 10` 的空格）；关闭按钮使用 `×`。布局采用原版
   7 列 × 2 行（14 个礼物格），每格显示名称、`灵元 价格`、`+今日好感(+20%)`。
   由于 `gift_sprite` 对应的 14 个图标贴图不在当前开源资源里，图标位用礼物名首字的
   圆形占位徽章；`Name`/`Price`/`Exp` 三行与颜色规则保留。
3. **关闭与网页适配**：原版 `close_gift_panel` 播 `back` 后隐藏。网页支持 `×`、
   背景层点击和 Escape 三种关闭方式，音效均为 `GameAudio.sfx('back')`；`×`/背景层用
   `data-sfx="none"` 避免与统一 click 音重复。打开时把页面滚到羁绊角色处并锁定
   `html/body` 滚动，关闭时恢复打开前的滚动位置，保证拖拽时角色可见。
   `open_gift_panel` 里的根级 `Close` 查找用背景关闭区近似。
4. **拖拽语义保持**：面板整体 `max-height: 35vh`，顶边始终不高于浏览器
   `clientY = 65vh` 的 `GiftDragItem` drop 线（原版 `position.y > Screen.height * 0.35`），
   所以松手在面板上不会送礼，必须把 ghost 拖到角色所在的屏幕上方 65% 区域。原有
   ghost、6px 启动阈值、拖后 click 抑制、普通 click 送礼和 `send_gift` 仍保留。
5. **状态行分离**：主页面保留 `#bd-status`（对应 `status_text`），面板内新增
   `#bd-gift-status` 只显示送礼反馈；面板每次打开清空自己的状态，避免 SSR 锁定提示等
   主页信息串入。两份状态由 `giveGift` 同步写入。
6. **音效修复**：`#bd-talk-btn` 与 `#btn-world-random` 原先的 `data-sfx="click"` 在
   `web/audio.js` 的 SFX 表里没有对应键，导致这两个按钮实际无声；改为默认 `ui`
   音效（`MianBtnAudio.wav`），与 `AudioManager.click` 对齐。礼物打开按钮也走默认
   `ui` 音效，关闭统一走 `back`。
7. **本轮不做**：`gift_sprite` 14 张礼物图标、`GiftBtn`/`TalkBtn` 原版贴图、面板背景
   图（`Image` 组件引用的 sprite 名未解析）、原版 1080×400 的精确 Unity 坐标/字号、
   根级 `Close` 对象的真实层级；触摸端拖拽与页面/面板滚动的手势冲突仍留待后续。

## 验证

```text
node tools/test_restoration_bond.mjs      PASS
node tools/test_restoration_bond_ui.mjs   PASS
node tools/e2e_meta.mjs                   PASS
node tools/check.mjs --json               31 steps: 27 pass / 4 skip, ok=true（本工作区缺 source/*.apk）
python tools/repo_guard.py                PASS
```

`test_restoration_bond_ui.mjs` 现在覆盖：进入时面板隐藏且网格尚未构建、礼物次数文本
已预填、点击 GiftButton 后面板显示并重建完整 14 格、网格为 7 列、面板顶边在
65% drop 线以下、打开时滚动锁、拖拽成功/拖拽到下方/普通点击、面板内计数和状态更新、
`×`/背景层/Escape 关闭并释放滚动锁、关闭后恢复滚动位置。`e2e_meta` 在送礼前打开面板、
在返回主页前关闭，并在 SSR 页签测试中重新打开面板。

## 并发/数据注意

- 未改存档字段、schema、SQLite 或 `web/data/*.js`；`test_core_equivalence` 的 meta
  digest 不变。
- 没有新增 `check.mjs` 步骤；`restoration-bond-ui` 仍是既有 full-gate 浏览器步骤。
