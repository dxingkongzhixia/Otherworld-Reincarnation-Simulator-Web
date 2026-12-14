# web/app

P5 应用流程拆分原型。当前 `web/index.html` **只加载 `run-state.js`**；`checkpoint-coordinator.js` 仍是未接入的原型。

| 文件 | 状态 | 作用 |
|---|---|---|
| `run-state.js` | 已接入 | 纯函数：buildRun / restoreSession / lifeRecord |
| `boot.js` | 已接入 | 启动/存档探测：bootPersistence |
| `checkpoint-coordinator.js` | 未接入 | app 级 debounce、pagehide flush、critical |

`web/app.js` 仍保留屏幕切换、渲染和事件绑定；本次只把 run 序列化/恢复/人生流水抽成可测模块。

测试：

```powershell
node tools\test_app_flow.mjs
```

覆盖 buildRun 的 extras/80 条历史、restoreSession 的属性/天赋/消耗集合/历史、lifeRecord 的 events `id` + `eventId` 兼容字段。浏览器 E2E 仍覆盖真实入口。
