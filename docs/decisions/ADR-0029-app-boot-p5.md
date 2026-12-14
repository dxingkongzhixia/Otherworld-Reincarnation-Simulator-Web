# ADR-0029：P5 app boot 抽取

- 状态：已接受（P5 第四部分）
- 日期：2026-12-14
- 关联：`web/app/boot.js`、`web/app.js`、`tools/test_app_boot.mjs`、ADR-0028

## 决策

1. 把 `app.js` 的启动/存档探测逻辑抽到 `web/app/boot.js`：
   - `bootPersistence({store, meta})`
   - 返回 `backend / adopted / livesPlayed / run / loadRunSupported / detail`
2. `app.js` 的 `boot()` 只负责：调用 helper、设置 `runSave`、`paintResume`、页脚 badge、`window.__storageBackend`、`renderLifeHistory()`。
3. 保持行为不变：
   - `Store.init()` 失败仍退回 local；
   - 只有 sqlite 后端才 `Store.hydrate(Meta.data)`；
   - hydrate 成功才 `Meta.refreshDaily()` 并读取 `livesPlayed`；
   - `loadRun()` 失败仍视为没有进行中一世。
4. `web/index.html` 在 `app.js` 前加载 `app/boot.js`。
5. `checkpoint-coordinator.js` 仍未接入；当前 boot 仍使用 v1 `window.Store`。

## 证据

```text
node tools/test_app_boot.mjs
APP BOOT TEST PASS
```

覆盖 sqlite hydrate + run、local 不 hydrate、init 抛错退回 local、loadRun 抛错、无 store。

浏览器 E2E：

```text
e2e.mjs xiuxian   PASS
e2e_media.mjs     PASS
e2e_run.mjs       PASS
```

## 后果

- `app.js` 仍保留屏幕切换/渲染/事件绑定；启动持久化已变为纯可测 helper。
- 下一步 P5 剩余：把 checkpoint 调度、resume/finish UI 流程继续移出 `app.js`，再考虑切换到 Runtime/StorePort。
