# ADR-0092：Preact 升级 Phase P2 —— 属性分配页整屏组件化

- 状态：已接受（延续 ADR-0090 / ADR-0091）
- 日期：2026-12-16
- 关联：`web/app/ui/attrs-screen.js`、`web/app/play.js`、`web/index.html`、`tools/test_m4_ui.py`

## 实现

1. **新增 `web/app/ui/attrs-screen.js`**
   - 使用 `Preact.h` + `htm` + `preactHooks`（`useRef`/`useEffect`）实现：
     - `AttrButton`：`button[data-k][data-d="-1"|"1"]`；复现原版 ButtonLongPress 语义
       （pointerdown 600ms 后触发一次，此后每 70ms 连发；pointerup/leave/cancel 停止；
       长按后松开不额外触发 click）；禁用态阻止触发；
     - `AttrRow`：`.attr-row.attr-<key>` + `.name` + 减号 + `[data-val]` + 加号，保持原 DOM 结构；
     - `AttrsScreen`：整屏渲染 `.stars`、标题 `h2.title-bar`、`.attr-head`（`#points` + `#btn-roll`）、
       `#attr-list`、`#talent-preview`（已选天赋 chip，未选显示「未选择天赋」）、
       底部 `#btn-attrs-ok` / `#btn-attrs-back`；
     - `createAttrsScreen(root, handlers, initialProps)` 返回 `{ update(props), unmount() }`，
       事件回调（onStep/onRoll/onOk/onBack）固定注入，update 只更新
       `{ points, rows, chosenTalents }`。
2. **`web/app/play.js` 接入**
   - 保留 PropertyController 业务逻辑（`changeProperty` / `randomPropertyPoints` / `enterLifeFromProperty` /
     `backToTalent`、`state.propBase/propAdd/available`）不动；
   - 新增 `propertyRows(base, add)` 生成行数据；`renderProperty()` 在 `attrsView` 存在时调用
     `attrsView.update({ points, rows, chosenTalents })`，否则走原手写 DOM 更新；
   - `ensurePropertyRows()` 在组件模式下直接返回（行由组件渲染），无组件时保留原逻辑；
   - `init()` 中优先 `AttrsScreenFactory($('#screen-attrs'), callbacks, initialProps)` 挂载组件，
     无 Preact/hooks 时回退到原静态按钮绑定。
3. **`web/index.html`** 在 `talent-screen.js` 之后、`app/ui.js`/`app/play.js` 之前加载 `app/ui/attrs-screen.js`。
4. **测试**：`tools/test_m4_ui.py` 增加 `attrs-screen.js` 加载顺序与组件接线断言。

## 验证

```text
node tools/check.mjs --json              33/33 PASS（fast）
node tools/e2e_local.mjs                 PASS
node tools/e2e_run.mjs                   PASS
node tools/e2e_media.mjs                 PASS
node tools/test_fallback_mode.mjs        PASS
node tools/test_restoration_audio_triggers.mjs PASS
node tools/test_restoration_worldcut.mjs PASS
node tools/test_plugin_entry.mjs         PASS
node tools/test_screen_adaptation.mjs    135/135 PASS
```

浏览器核对：进入属性页渲染 4 行（`.attr-row.attr-powerAtt/...`）、`#points=20`、已选天赋 chip 正确；
点击 `+` 后 `#points` 减 1 / `[data-val]` 加 1 / 减号解除禁用；随机分配清空点数并回填四维且减号可用；
长按 `+` 约 0.9s 连续加点（600ms 后每 70ms 一次）；「返回天赋」重抽并回到天赋页；无控制台错误。

## 后续

- Phase P3：强化页 / 羁绊页组件化（注意 PIXI Spine canvas 与 SimpleBar 用 ref/effect 桥接）；
- Phase P4：游玩日志/选项（最后迁移，需与 SimpleBar 滚动及行内事件委托协同）。
