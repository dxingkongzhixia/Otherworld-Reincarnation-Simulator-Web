# ADR-0026：P5 Runtime / Checkpoint 接入原型

- 状态：已接受（P5 第一部分）
- 日期：2026-12-14
- 关联：`web/runtime/runtime-context.js`、`web/app/checkpoint-coordinator.js`、`tools/test_runtime.mjs`、ADR-0024、ADR-0025

## 决策

1. 新增 `RuntimeContext` 原型，负责 mode、StorePort、StoreCompat、identity、capabilities 和 boot/close；业务层不需要判断 file:///http。
2. 新增 `CheckpointCoordinator` 原型，负责 app 级 debounce、pagehide/visibilitychange flush；critical 操作先 flush，不与普通 checkpoint 合并。
3. 通过 `StoreCompat.installLegacy({replace:true})` 把真实 StorePort 接到现有 `window.Store`，用于验证 v1 `engine.js` / `meta.js` 不改代码也能运行。
4. `RuntimeContext.selectStore('standalone'|'local')` 只负责选择 Browser/Local 适配器；hosted 仍明确抛 `SCHEMA_UNSUPPORTED`。
5. 当前没有切换 `web/index.html` 加载顺序，也没有拆分 `engine.js` / `meta.js` / `app.js` 源文件；P5 只完成接入原型。

## 证据

`node tools/test_runtime.mjs`：PASS。

测试在同一个 VM 中加载：

- 真实 `web/data/magic.js`
- 真实 `web/engine.js` / `web/meta.js`
- BrowserSqliteStore（sql.js + fake IndexedDB）
- StoreCompat / RuntimeContext / CheckpointCoordinator

并验证：

- Runtime mode=standalone、saveFormatVersion=4、capabilities；
- `window.Store` 兼容外观替换；
- Meta.load + Store.hydrate；
- 真实 Session 开局、saveRun / loadRun；
- recordLife / lives；
- Coordinator 普通 checkpoint；
- Runtime close。

## 后果

- P5 的 Runtime 接入路径可用，但 `engine.js`/`meta.js` 仍是 v1 单文件；正式文件拆分、`index.html` 切换、E2E 覆盖尚未完成。
- `CheckpointCoordinator` 的 pagehide flush 仍是 best-effort；关键操作必须 `critical()` / `await flush()`。
- 下一步：P5 剩余部分（engine/meta/app 模块拆分）或先补浏览器 E2E，再决定是否切换入口。
