# web/core

P5 拆分后的纯逻辑模块。入口由 `web/index.html` 加载：

```text
core/engine/engine-core.js → core/engine/engine-entry.js  (window.Isekai)
core/meta/meta-core.js     → core/meta/meta-entry.js      (window.Meta)
```

- `engine-core.js`：World / Session / 规则 / describeDelta / toSaveData / restore，不碰 DOM。
- `meta-core.js`：灵魂强化 / 羁绊 / 礼包码 / 经验雨；`save()` 仍走 `window.Store.push`。
- `*-entry.js`：只做全局名映射，保持 `window.Isekai` / `window.Meta` ABI。
- 旧 `web/engine.js` / `web/meta.js` 是兼容副本，`simulate.mjs` 和旧脚本仍可用；改玩法逻辑时必须同步，直到删除旧副本。

验证：

```powershell
node tools/test_core_equivalence.mjs
```

该测试用 40 个 seed 对比旧/新 engine 的事件历史、属性、天赋、save_data；并对比 meta 的升级/加点/重置/羁绊/礼包码/经验雨/送礼。
