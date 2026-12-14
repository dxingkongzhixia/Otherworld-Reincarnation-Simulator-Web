# web/core

P5 拆分后的纯逻辑模块。入口由 `web/index.html` 加载：

```text
core/engine/engine-core.js → core/engine/engine-entry.js  (window.Isekai)
core/meta/meta-core.js     → core/meta/meta-entry.js      (window.Meta)
```

- `engine-core.js`：World / Session / 规则 / describeDelta / toSaveData / restore，不碰 DOM。
- `meta-core.js`：灵魂强化 / 羁绊 / 礼包码 / 经验雨；`save()` 仍走 `window.Store.push`。
- `*-entry.js`：只做全局名映射，保持 `window.Isekai` / `window.Meta` ABI。
- 旧 `web/engine.js` / `web/meta.js` 兼容副本已在 ADR-0062 删除：`web/` 与 `tools/` 不再引用它们；
  `tools/simulate.mjs` 直接加载 `core/engine/engine-core.js`（`window.IsekaiCore`），
  `tools/test_runtime.mjs` 加载 core + entry。

验证：

```powershell
node tools/simulate.mjs 60
node tools/test_core_equivalence.mjs
```

`test_core_equivalence.mjs` 不再做旧/新对比（旧副本已删），改为 core 行为基线自检：40 个 seed 的
engine 运行结果 + meta 操作序列的 SHA-256 摘要已冻结；任何玩法改动都会让摘要变化，确认是有意改动后
在同一次提交里更新摘要，并在 ADR 里写明。文件名保留，`tools/check.mjs` 的 `core-equivalence` 步骤不变。
