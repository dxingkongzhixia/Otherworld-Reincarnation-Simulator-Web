# ADR-0091：Preact 升级 Phase P1 —— htm 模板与天赋选择页整屏组件化

- 状态：已接受（延续 ADR-0090 的渐进式迁移）
- 日期：2026-12-16
- 关联：`web/vendor/htm/`、`web/app/ui/html.js`、`web/app/ui/talent-screen.js`、`web/app/play.js`、
  `web/index.html`、`tools/test_m4_ui.py`、`web/vendor/NOTICE.txt`

## 背景

ADR-0090 只完成了 vendor Preact 与卡片渲染单点试点；用户确认「开始升级」后，按推荐方案进入 Phase P1：
补齐无构建的类 JSX 模板（`htm`），建立 `web/app/ui/` 组件层，并把天赋选择页整体交给 Preact 组件渲染。
运行时继续满足：`file://` 双击可玩、无构建、无网络依赖、经典脚本 IIFE、既有 DOM 契约与 E2E 全部保持。

## 实现

1. **新增 vendor：htm 3.1.1（Apache-2.0）**
   - `web/vendor/htm/htm.umd.js`（1,364 字节，全局 `window.htm`，`htm.bind(h)` 生成模板函数）；
   - `web/vendor/htm/LICENSE`（Apache-2.0 全文）；更新 `web/vendor/NOTICE.txt`；
   - 去除 `sourceMappingURL` 注释，避免 http 下缺 map 请求；`index.html` 在 Preact 之后、app 模块之前加载。
2. **UI 基础层 `web/app/ui/html.js`**
   - 暴露 `window.IsekaiUI = { Preact, hooks, h, html, render, HAS_PREACT }`；
   - `html = htm.bind(h)`；`render(vnode, container)` 封装 `Preact.render`；
   - Preact/htm 缺失时 `IsekaiUI.HAS_PREACT=false`，各屏走原生回退。
3. **天赋页组件 `web/app/ui/talent-screen.js`**
   - `TalentCard`：保留 `.talent-card` / `.selected` / `data-talent-id` / `<b>` / `<p>`；
     `--shine-offset` 通过 `ref` 回调 `style.setProperty` 写入（TalentShine 扫光不变）；
   - `TalentScreen`：整屏渲染 `.stars`、标题 `h2.title-bar`、`#talent-status`、`#talent-list`、
     底部四个按钮 `#btn-talent-reroll / #btn-talent-all / #btn-talent-submit / #btn-talent-back`，
     按钮文字与 `aria-label`、`disabled` 状态与原静态 DOM 完全一致；
   - `createTalentScreen(root, handlers)`：挂载组件并返回 `{ update(props), unmount() }`；
     事件回调（onToggle/onReroll/onAll/onSubmit/onBack）创建时注入，`update` 仅更新
     `shownTalents/chosenIds/statusText/canSubmit/offsets`；文本由 Preact 自动转义。
4. **`web/app/play.js` 接入**
   - 保留 TalentController 业务逻辑（roll/toggle/allMode/submit/back、状态校验）不动；
   - `renderTalents()` 在 `talentView` 存在时计算 `statusText/canSubmit/offsets` 后调用 `talentView.update(...)`；
   - `init()` 中优先 `TalentScreenFactory($('#screen-talents'), {...})`，否则走原静态按钮绑定 +
     手写 DOM 回退（VM/裁剪环境/无 Preact 时行为不变）；
   - 删除 play.js 的临时 Preact 试点分支，组件代码集中到 `web/app/ui/`。
5. **测试**：`tools/test_m4_ui.py` 校验 Preact/hook UMD、htm UMD 与 Apache-2.0 LICENSE/NOTICE、
   `index.html` 加载顺序（Preact → htm → `app/ui/talent-screen.js` → `app/play.js`）、
   `TalentScreen` 使用 `Preact.render` / `htm.bind(h)`、`play.js` 保留手写 DOM 回退。

## 验证

```text
node tools/check.mjs --json              33/33 PASS（fast，含更新后的 m4-ui）
node tools/e2e_local.mjs                 PASS
node tools/e2e_run.mjs                   PASS
node tools/e2e_media.mjs                 PASS
node tools/test_fallback_mode.mjs        PASS
node tools/test_restoration_audio_triggers.mjs PASS
node tools/test_restoration_worldcut.mjs PASS
node tools/test_plugin_entry.mjs         PASS
node tools/test_screen_adaptation.mjs    135/135 PASS
```

浏览器核对：`window.preact` / `window.preactHooks` / `window.htm` / `IsekaiUI.HAS_PREACT=true`；
进入天赋页渲染 10 张卡（`--shine-offset`、文本正确），点击选中/已选计数/按钮 disabled、重抽清空已选、
3 选后提交进入属性页、属性页返回天赋保留 10 张卡、天赋页返回主页均正常，无控制台错误。

## 后续

- Phase P2：属性分配页组件化（`AttrsScreen`，四维加减/长按/随机分配/已选天赋预览）；
- 继续遵守 ADR-0090 迁移边界：PIXI/SimpleBar 直接托管节点保持桥接；每步旧 E2E + `screen-adaptation` 全绿。
