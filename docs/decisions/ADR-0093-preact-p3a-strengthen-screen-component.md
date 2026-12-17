# ADR-0093：Preact 升级 Phase P3a —— 灵魂强化页整屏组件化

- 状态：已接受（延续 ADR-0090 / ADR-0091 / ADR-0092）
- 日期：2026-12-17
- 关联：`web/app/ui/strengthen-screen.js`、`web/app/meta-ui.js`、`web/index.html`、`tools/test_m4_ui.py`

## 实现

1. **新增 `web/app/ui/strengthen-screen.js`**
   - `UpgradeButton`：用 `useRef`/`useEffect` 复现 ButtonLongPress + 0.04s 连发：
     pointerdown 600ms 后每 40ms 调用 `onUpgradeTick(true)`；若返回 `false`（unExperience < 1）停止连发；
     pointerup 时非长按调用 `onUpgradeTick(false)`；长按后/离开/取消抑制随后的 click，避免重复触发。
   - `StrengthenScreen`：整屏渲染 `.stars`、标题 `h2.title-bar`、`.meta-panel`（`#st-level` / `#st-unexp` /
     `#st-progress` / `progress#st-progress-bar` / `#st-points` / `#st-reset`）、`#award-panel`
     （`#award-status`、`#award-stage`、`#btn-award-start`）、`#btn-upgrade`、`#st-reset-tip`、
     `#st-attrs .attr-row.st-attr-row.st-<field>`（含 `button[data-f]` 与 `.attr-plus`，通过 ref 写入
     `--st-float-amp` / `--st-float-dur`）、`.play-footer`（`#btn-st-reset` / `#btn-st-back`）、
     `#st-fly-layer`。
   - `#award-stage` 与 `#st-fly-layer` 保持空子节点，作为“非托管容器”留给经验雨球与 `strengthen-fx.js`
     （orb/trail 与 `#st-absorb` 由命令式代码追加；Preact 更新时保留未托管子节点与根级 `#st-absorb`）。
   - `createStrengthenScreen(root, handlers, initialProps)` 返回 `{ update(props), unmount() }`。
2. **`web/app/meta-ui.js` 接入**
   - 新增 `awardSnapshot()` / `applyAwardSnapshot(snap)`：统一计算经验雨面板状态与待渲染球列表；
   - `renderStrengthen()`：组件模式走 `strengthenView.update({...基础数据, rows, resetTip, ...awardProps})` +
     `applyAwardSnapshot`；否则走原手写 DOM 回退；
   - `renderAwardRain()`：组件模式仅更新 award props 并同步球容器；否则保留原 DOM 回退；
   - `upgradeTick(isHold)` 从 `bindUpgradeLongPress` 中抽为共享逻辑并返回是否可继续连发；无组件时仍由
     `bindUpgradeLongPress` 绑定；
   - `showResetTip()` 维护 `strengthenResetTip`（今日重置次数已用完 1.5s 后恢复「每天回复一点」），
     组件模式经 `renderStrengthen()` 更新；
   - `mountStrengthenView()` 在 `init()` 中 `loadMeta()` 之后、`bind()` 之前挂载组件并渲染；
     `bind()` 在组件存在时跳过强化页的静态按钮/长按绑定，避免重复事件；`#btn-strengthen` 切换流程不变。
3. **`web/index.html`** 在 `attrs-screen.js` 之后、`app/ui.js`/`app/play.js` 之前加载 `strengthen-screen.js`。
4. **测试**：`tools/test_m4_ui.py` 增加 `strengthen-screen.js` 加载顺序与组件/回退接线断言。

## 验证

```text
node tools/check.mjs --json              33/33 PASS（fast，含 m4-ui）
node tools/test_restoration_strengthen.mjs PASS（单次偶发 bezier 采样时序抖动，重跑通过）
node tools/e2e_meta.mjs                  PASS
node tools/e2e_award.mjs                 PASS（经验雨球/收集/升级两后端）
node tools/e2e_local.mjs / e2e_run.mjs / e2e_media.mjs PASS
node tools/test_fallback_mode.mjs        PASS
node tools/test_restoration_audio_triggers.mjs PASS
node tools/test_screen_adaptation.mjs    135/135 PASS
```

浏览器核对：强化页 4 行属性（`st-powerAtt` 等）渲染、float CSS 变量（`5.7px/2.8s` 等）正确；
单点/长按升级、重置提示、经验雨开始/收集/吸收层与飞行层均正常，无控制台错误。

## 后续

- Phase P3b：灵魂羁绊页组件化（Spine canvas 需要 ref/useEffect 桥接 `SpineView.mount/destroy`，
  礼物面板/拖拽/对话自动隐藏保留语法与事件）；
- Phase P4：游玩页（HUD/日志/选项/结算，SimpleBar 协同）。
