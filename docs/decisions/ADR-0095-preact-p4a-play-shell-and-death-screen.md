# ADR-0095：Preact 升级 Phase P4a —— 游玩页外壳/HUD/底部按钮与结算页组件化

- 状态：已接受（延续 ADR-0090～0094）
- 日期：2026-12-17
- 关联：`web/app/ui/play-screen.js`、`web/app/play.js`、`web/index.html`、`tools/test_m4_ui.py`

## 实现

### 1. `web/app/ui/play-screen.js`
- **`PlayScreen` / `createPlayScreen`**：
  - 渲染 `#screen-play` 外壳：`.age-line`（年龄/世界/事件数）、`header.hud#hud`（8 个
    `.cell.attr-<key>`，文本 `label + <b>value</b>`）、空 `#log`（`data-scrollbar-enhance="life-log"`）、
    `.play-footer`（`#btn-proceed` 带 `disabled` 受控、`#btn-giveup`）。
  - `#log` 保持空子节点“非托管容器”：SimpleBar 包裹层（`.simplebar-wrapper/.simplebar-content-wrapper/
    .simplebar-content`）、事件行卡、行内选项仍由 `play.js` 的 `appendEventRow/renderCurrent` 命令式管理；
    Preact 更新时保留未托管子节点，确保 SimpleBar 与 `trimRowsSoon` 不被打断。
  - `#choices` 不再由组件渲染，由 `play.js choicesBox()` 按需创建并插入当前行 `.row-choice-slot`
    （或回退 append 到 `#screen-play`，未被 Preact 管理）。
- **`DeathScreen` / `createDeathScreen`**：
  - 渲染 `#screen-death`：`.stars`、标题、`#death-summary`（5 段摘要，文本由 Preact 自动转义）、
    `#death-share-status`、`.death-actions`（`#btn-share` / `#btn-again`）。

### 2. `web/app/play.js` 接入
- 新增 `PlayScreenFactory` / `DeathScreenFactory` 与状态 `playView/deathView/playProceedDisabled/
  deathShareStatus`；
- `renderHud()` 组件模式更新 `{year, eventsPlayed, worldName, attrs, proceedDisabled}`，否则保留原手写 DOM；
- 新增 `setProceedDisabled(flag)` 统一控制 `#btn-proceed.disabled`（替换 renderCurrent 中的直接 DOM 赋值）；
- 抽出 `handleProceedClick()` / `handleGiveUpClick()` / `playAgain()` 供组件回调与无 Preact 回退绑定共用；
- `endLife()` 组件模式 `deathView.update({lastContent, year, reason, attrText, talents, eventsPlayed,
  seed, shareStatus:''})`；`shareLife()` 经 `setDeathShareStatus()` 更新组件或回退 DOM；
- `init()` 在绑定前挂载 `playView`（初始 8 格 0 值）与 `deathView`，组件存在时跳过静态 `#btn-proceed/
  #btn-giveup/#btn-again/#btn-share` 绑定；
- 无 Preact/htm 时全部保留原手写 DOM 与静态按钮绑定回退。

### 3. 加载顺序与测试
- `web/index.html` 在 `bond-screen.js` 后加载 `play-screen.js`（Preact → hooks → htm → 4 屏组件 →
  play-screen → app/ui.js → app/play.js → ... → app.js）。
- `tools/test_m4_ui.py` 增加 `play-screen.js` 加载顺序、`PlayScreen/DeathScreen`、`#log` 非托管容器与
  `play.js` 回退接线断言。

## 验证

```text
node tools/check.mjs --json                       33/33 PASS（fast，含 m4-ui）
node tools/test_restoration_play_ui.mjs           PASS（行卡/作者面板/行内选项/三角/死亡覆盖层/结算/分享）
node tools/e2e_run.mjs                            PASS（file:// + SQLite 续玩/重开/死亡/结束）
node tools/e2e_local.mjs                          PASS
node tools/e2e_media.mjs                          PASS
node tools/test_fallback_mode.mjs                 PASS
node tools/test_screen_adaptation.mjs             135/135 PASS
node tools/test_restoration_worldcut.mjs          PASS
```

浏览器核对：进入游玩页 HUD 8 格渲染、`.age-line` 正常（美术模式 hidden）、`#log` SimpleBar enhanced 且
行卡正常追加、继续按钮禁用态受控、行内选项/作者面板正常；跑完整一世到结算页，摘要文案与分享/再次转生
按钮正常、`#death-share-status` 可更新，无控制台错误。

## 后续（Phase P4b）

- 事件行卡（`.event-row`/`.row-age`/`.row-body`/`.row-author-bar`/`.row-chosen`/`.row-triangle`）与
  行内选项（`#choices`）组件化：需设计 SimpleBar 内容层挂载点（例如在 `.simplebar-content` 内维护
  Preact root）与 `trimRowsSoon`/`markCurrentRow` 的状态同步，列为下一阶段。
- AppShell 收敛：主页/世界选择/弹窗。
