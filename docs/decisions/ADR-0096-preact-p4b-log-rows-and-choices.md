# ADR-0096：Preact 升级 Phase P4b —— 游玩日志行卡与行内选项组件化

- 状态：已接受（延续 ADR-0090～0095，关闭 Phase P4）
- 日期：2026-12-17
- 关联：`web/app/ui/log-view.js`、`web/app/play.js`、`web/index.html`、`tools/test_m4_ui.py`

## 实现

### 1. `web/app/ui/log-view.js`
- `LogView` / `LogRow` / `AuthorBar` / `createLogView`：
  - 行卡保持既有 DOM 契约：`article.entry.event-row.fresh(.is-current)[data-event-id]` >
    `.row-age`（有年份时含 `span.age`「N岁：」，无年份为空）、`.row-body` >
    `.row-content`、可选 `.row-author-bar`（`button.author-toggle[aria-expanded]` +
    `div.row-author-panel[hidden]`）、可选 `.entry.delta`、`.row-choice-slot`、
    `.row-chosen[hidden]`、`.row-triangle[aria-hidden="true"]`；
  - 作者面板开关为每行局部状态（`useState`），`stopPropagation` 保留；文本由 Preact 自动转义；
  - 行内选项：当 `props.choices.rowKey === row.key` 时在 `.row-choice-slot` 内渲染
    `div#choices.choices.in-row` + `button.btn`，点击 `stopPropagation` 后回调 `onChoose(row.key, yes, text)`；
  - 行 key 使用 `r<seq>` 稳定 key，行裁剪只移除前缀行，剩余行节点复用不重挂载。

### 2. `web/app/play.js`
- 新增 `LogViewFactory` 与状态：`logView/logRows/logRowSeq/logCurrentKey/logChoices`；
- **挂载点**：`ensureLogView()` 取 `#log` 的 SimpleBar 内容元素（`AppScrollbars.contentElement(log)`，
  即 `.simplebar-content`；无 SimpleBar 时为 `#log`）作为 Preact root，直接在该 flex 容器下渲染行卡
  （不额外包一层 wrapper，保持 `.log .simplebar-content { display:flex; gap:10px }` 的间距语义）；
  root 被替换/断连时自动 unmount 并重建；
- `clearLog()`：组件模式清空 `logRows/logCurrentKey/logChoices` 后 `renderLog()`（不再用
  `AppScrollbars.clear` 清空 `.simplebar-content`，避免移除 Preact root）；保留旧 DOM 回退；
- `renderHistory()` / `appendEventRow()`：组件模式建行模型（`makeLogRow`）批量/单条推入后 `renderLog()`；
- `markCurrentRow()`：按当前事件 id 从后往前匹配行模型，否则取最后一行，设置 `logCurrentKey` 并渲染，
  返回行模型（回退模式仍返回 DOM 行）；
- `trimRowsSoon()`：组件模式按 `logRows` 裁剪最旧行（跳过当前行）→ `renderLog()`；保留 40 行阈值/20 行裁剪；
- `detachChoices()`：组件模式清空 `logChoices` 并更新视图；回退模式保留原 DOM 操作；
- `renderCurrent()`：组件模式把选项模型 `{ rowKey, options:[{yes,text}] }` 交给 LogView；
  点击由 `handleLogChoice(rowKey, yes, text)` 更新行模型 `chosen`、清空选项、调用 `session.choose` 并
  `renderCurrent(false, historyFrom)`；作者/选项/三角/DOM 结构不变；
- 无 Preact/htm/hooks 时全部保留原手写 DOM 回退。

### 3. 加载顺序与测试
- `web/index.html` 在 `play-screen.js` 后加载 `log-view.js`（Preact → hooks → htm → 各屏组件 →
  play-screen → log-view → app/ui.js → app/play.js → ... → app.js）。
- `tools/test_m4_ui.py` 增加 `log-view.js` 加载顺序与组件/SimpleBar 内容层/回退接线断言。

## 验证

```text
node tools/check.mjs --json                       33/33 PASS（fast，含 m4-ui）
node tools/test_restoration_play_ui.mjs           PASS（行卡/作者面板/行内选项/三角/死亡覆盖层/结算/分享）
node tools/e2e_run.mjs                            PASS（续玩/重开/delta 行/死亡/结束）
node tools/e2e_local.mjs                          PASS
node tools/e2e_media.mjs                          PASS
node tools/test_fallback_mode.mjs                 PASS
node tools/test_screen_adaptation.mjs             135/135 PASS
node tools/test_restoration_worldcut.mjs          PASS
```

浏览器核对：进入游玩页 `#log.simplebar-enhanced` 且 `.simplebar-content` 内由 Preact 渲染
`.event-row`；首行 `data-event-id/age/content/author-toggle/row-choice-slot/row-chosen/row-triangle` 正常；
点击作者开关 `aria-expanded=true` 且面板显示；带选项事件在行内 `.row-choice-slot` 生成
`#choices.choices.in-row`，点击后行内 `.row-chosen` 显示所选文本、后续行继续追加、当前行 `is-current`
正确；跑完整一世到结算页正常，无控制台错误。

## 剩余

- AppShell 收敛：主页 / 世界选择 / 弹窗等静态壳逐步组件化（非游玩流程阻塞项）；
- 记录在案的已知遗留（逐帧补间、WorldCutTo 像素坐标、真机安全区等）不变。
