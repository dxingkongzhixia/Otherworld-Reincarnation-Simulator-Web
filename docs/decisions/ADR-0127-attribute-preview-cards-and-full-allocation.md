# ADR-0127：属性页复用天赋选择卡美术，并要求分配完全部属性点才能转生

- 状态：已接受
- 日期：2026-12-19
- 关联：`web/app/ui/attrs-screen.js`、`web/app/ui/talent-screen.js`、`web/app/play.js`、`web/style.css`、`tools/test_screen_adaptation.mjs`、`tools/test_content_world_browser.mjs`、`docs/PLUGIN-WORLDS.md`

## 背景

1. 属性分配页的已选天赋此前是纯文本 `.talent-chip`，没有复用天赋选择页的稀有度卡（`Border_1..4.png`）美术，和同一流程前一步的视觉不一致。
2. 属性点未分配完也能点击「进入转生」，玩家可能带着剩余点数进入游戏，不符合原版流程要求。

## 决策

### 1. 已选天赋用天赋选择卡展示

- `renderProperty` 传递每个已选天赋的 `rarity`/`weight`（`weight` 截断到 0..3，和天赋选择页的 `talentRarity` 一致）。
- `AttrsScreen` 优先复用 `TalentCard`，传 `interactive=false`：渲染为不可点击、不可聚焦的 `div.talent-card[data-talent-id][data-rarity]`，保留 `.talent-line/.talent-name/.talent-desc` 结构。
- 属性页是已选摘要，不加 `.selected` 类：保留各天赋自己的稀有度配色与图标，不把它们统一替换成 `Border_selsected.png`。
- 桌面端（`min-width:760px and min-height:540px`）`.talents-preview` 为两列网格（与天赋页一致），3 个天赋按 2+1 排布；移动端保持单列。卡片仅展示，`pointer-events:none`。
- 无 Preact 回退同步输出相同的 `.talent-card` 标记；空占位仍使用 `.talent-chip`。
- 天赋选择页原有的 `html.ui-art-ready #screen-talents ...` 规则块**原样保留**，属性页新增独立的 `html.ui-art-ready #screen-attrs .talents-preview ...` 规则块，两组选择器不合并。不要用 `:is()` 合并：它会抬高稀有度背景优先级，盖掉 `#screen-talents .talent-card.selected` 的 `Border_selsected`；也不要用 `:where()` 降低天赋页规则优先级，否则 `#screen-talents .talent-desc` 的旧规则会重新生效，把天赋选择页单行文案拆成两行（2026-12-19 实机回归已修复）。

### 2. 必须分配完全部可用属性点

- `state.available`（界面显示的「可用属性：N」）大于 0 时：
  - Preact/回退的 `#btn-attrs-ok` 均设置 `disabled`，并给出「请先分配完所有可用属性」提示；
  - `enterLifeFromProperty()` 入口再做一次防御检查，未分配完直接返回，不发运行时命令、不进入游戏；
  - 所有可用属性点归零（手动加减到 0 或点「随机分配」一次分完）后按钮才可用。
- 世界 `property.points` 为 0 时按钮初始即可用。

## 测试

- `test_screen_adaptation.mjs` 桌面分辨率新增断言：已选天赋为 2 列 `DIV.talent-card`、使用对应 `Border_n`、不可交互；未分配完时按钮 disabled，点随机后 points=0 且按钮启用；天赋选择页卡片单行高度、`.talent-desc` 必须 `display:inline`，防止再次把两行文字塞进单行条；天赋选中态 `Border_selsected` 回归仍通过。
- 所有原有 E2E 在点 `#btn-attrs-ok` 前改为先点 `#btn-roll` 分完剩余点数；内容世界浏览器测试改为确定性把剩余 9 点加到 `mana` 并断言新属性值。
