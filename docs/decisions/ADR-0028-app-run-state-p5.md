# ADR-0028：P5 app run-state 抽取

- 状态：已接受（P5 第三部分）
- 日期：2026-12-14
- 关联：`web/app/run-state.js`、`web/app.js`、`tools/test_app_flow.mjs`、ADR-0027

## 决策

1. 把 `app.js` 中纯 run 序列化/恢复/人生流水逻辑抽到 `web/app/run-state.js`：
   - `buildRun(session, worldKey, rootId)`
   - `restoreSession(session, run)`
   - `lifeRecord(session, worldKey, rootId, expGain)`
2. `app.js` 的 `persistRun` / `resumeRun` / `endLife` 改调这三个函数；屏幕切换、渲染、事件绑定仍留在 `app.js`。
3. `lifeRecord.events` 同时输出 `id` 和 `eventId`：v1 `serve.py` 读 `id`，v2 StorePort 读 `eventId`，两边兼容。
4. `checkpoint-coordinator.js` 仍不接入入口；当前 `index.html` 只新增 `app/run-state.js`。
5. 保持 `window.Isekai` / `window.Meta` / `window.Store` 和现有 E2E 不变。

## 证据

```text
node tools/test_app_flow.mjs
APP FLOW TEST PASS
```

切换后浏览器 E2E：

```text
e2e.mjs xiuxian     PASS
e2e_meta.mjs        PASS
e2e_gift.mjs        PASS
e2e_media.mjs       PASS
e2e_run.mjs         PASS
e2e_award.mjs       PASS
```

## 后果

- `app.js` 仍包含 UI/启动/屏幕控制；完整 app 服务拆分尚未完成。
- `run-state.js` 是纯函数，可被后续 Application Service / Runtime 复用。
- `checkpoint-coordinator.js` 仍未接线；P5 剩余工作是把 `boot`、checkpoint、resume 流程继续移出 `app.js`。
