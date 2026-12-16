# ADR-0090：引入 Preact 10.29.8（轻量类 React）并采用渐进式迁移

- 状态：已接受（Phase P1 已由 ADR-0091 推进：补 htm 3.1.1 与 `web/app/ui/` 天赋整屏组件）
- 日期：2026-12-16
- 关联：`web/vendor/preact/`、`web/index.html`、`web/app/play.js`、`tools/test_m4_ui.py`、
  `web/vendor/NOTICE.txt`、`AGENTS.md`、`docs/OPEN-SOURCE-ASSETS.md`

## 背景 / 评估

用户建议考虑引入 **Preact 10.29**（轻量类 React 框架，约 3–4KB gzip）以改善当前大量手写 DOM 的可维护性
与状态一致性。评估结论：**可以引入，但不能全量重写，先 vendor + 单点试点**。

- **版本**：npm 上 10.29 线最新为 **10.29.8**（2026-08-01 发布；当前 latest 已是 11.3.0，按用户指定
  锁 10.29.8，不跨大版本）。
- **体积**：`preact.min.umd.js` 11,348 字节（去掉 sourceMappingURL），`hooks.umd.js` 3,763 字节，
  MIT；无依赖。
- **项目约束兼容性**：
  - 必须是经典脚本 IIFE、无构建、`file://` 双击可玩、无网络依赖 —— Preact 10 提供 **UMD 经典脚本**
    （全局 `preact` / `preactHooks`），可直接 `<script src="vendor/preact/...">` 引入，不需要 JSX/编译器；
    组件用 `h()` 或后续可选 `htm`（本轮不引入额外依赖）；
  - 不能破坏既有 DOM 契约与测试：大量 E2E 依赖 `#talent-list .talent-card`、`data-*`、Class 名、CSS 伪元素、
    SimpleBar、PIXI Spine canvas、插件沙箱等；全量替换会带来高风险与大量回归；
  - 现有模块 `web/app/play.js`（910 行）、`meta-ui.js`（824 行）以 `innerHTML`/`createElement` +
    直接 class 操作为主，无状态集中层；Preact 适合逐屏替换动态渲染部分，静态 DOM/CSS 不变。

## 决策 / 实现（Phase 0：vendor + 试点）

1. **Vendor**（`web/vendor/preact/`，MIT，随仓库分发）：
   - `preact.min.umd.js`（全局 `window.preact`：`h` / `render` / `Fragment` / `createContext` 等）；
   - `hooks.umd.js`（全局 `window.preactHooks`：`useState` / `useEffect` / `useRef` 等，为后续迁移备用）；
   - `LICENSE`；更新 `web/vendor/NOTICE.txt` 记录版本、来源与校验（npm tarball `preact-10.29.8.tgz`，
     sha1 `fc85b82dc2474e245b1430b51781d417361f5fc3`），并去掉 `sourceMappingURL` 注释避免缺 map 请求。
2. **加载顺序**（`web/index.html`）：在 `data/spine.js` 之后、`resource-loader.js` 与所有 `app/*.js`
   之前以普通 `<script>` 同步加载 `preact.min.umd.js` + `hooks.umd.js`；`file://` / `http://` 均可用，
   不发任何网络请求。
3. **试点组件**：`web/app/play.js` 的 `renderTalents()`（天赋选择 10 张卡片）改为 Preact VNode 渲染：
   - 保留完全相同的 DOM 契约：`.talent-card` / `.selected` / `data-talent-id` / `<b>` / `<p>` /
     `--shine-offset`（通过 `ref` 回调 `style.setProperty` 设置）；
   - 点击事件 `onClick: () => toggleTalent(t)`，状态更新后重新 `Preact.render`，由 Preact diff 复用节点；
   - 文本由 Preact 自动转义，不再手写 `innerHTML`；
   - 保留 `window.preact` 缺失时的手写 DOM 回退分支，兼容 VM/精简加载环境；不改变任何 CSS/测试选择器。
4. **验证锚点**（`tools/test_m4_ui.py`）：校验 vendor 文件存在且为经典 UMD（`self.preact` / `preactHooks`、
   体积 < 20KB）、`NOTICE.txt` 版本号、`index.html` 中 Preact 先于 `app/play.js` 加载、
   `renderTalents` 使用 `Preact.render` 且保留手写 DOM 回退。

## 后续迁移路线（不在本轮实施）

- Phase 1：`renderProperty` 属性分配行 / 天赋已选预览（纯列表，无第三方 DOM 挂载）；
- Phase 2：`meta-ui.js` 的羁绊礼物网格、心形里程碑、强化属性列表（节点稳定、可保留 `id`/class）；
- Phase 3：`play.js` 日志行卡 / 选项（需与 SimpleBar 滚动与行内事件委托协同，最后迁移）；
- 约束：每步必须保持现有 DOM 选择器与 `data-sfx` 音效协议不变，旧 E2E 全绿；不引入 JSX 构建链，
  组件统一 `h()`（或经评估后再 vendor `htm`）；不把 Preact 用于 PIXI/SimpleBar 直接托管的节点。

## 验证

```text
python tools/test_m4_ui.py                PASS（含 Preact vendor/接线断言）
node tools/e2e_local.mjs                  PASS
node tools/test_restoration_worldcut.mjs  PASS
node tools/test_screen_adaptation.mjs     135/135 PASS
浏览器核对：window.preact / preactHooks 就绪；10 张天赋卡由 Preact 渲染且 --shine-offset、点击选中、
已选计数正常；无控制台错误。
```

## 风险 / 备注

- 不引入 `preact/compat`（体积更大，且本项目无 React 生态依赖）；
- vendor 文件随仓库提交（MIT，允许随项目分发），与 `source/`、`assets/` 等版权资源不同；
- 若未来升级 Preact 需保持 10.x UMD 或补构建链（届时另立 ADR）。
