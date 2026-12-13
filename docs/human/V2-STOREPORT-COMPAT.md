# StorePort 兼容层设计

> 状态：设计完成，尚未实现。
>
> 目标：在渐进式拆分期间，让既有 `window.Store`、`window.Meta` 和 `app.js` 同步调用继续可用，同时把新 Runtime/Application Service 统一到异步 `StorePort`。

## 1. 分层

```text
Legacy window.Store (同步外观)
        │ 明确标记 deprecated
StoreCompatAdapter (异步队列 + 快照缓存)
        │
StorePort v2 (唯一新契约)
        ├─ BrowserSqliteStore
        ├─ LocalSqliteStore
        └─ RemoteSqliteStore
```

兼容层可以读取最近一次内存快照，但不能直接读取 localStorage 或执行 SQL。所有写入都排入串行队列，并在关键操作返回 Promise 后才认为成功。

## 2. 兼容映射

| 旧调用 | 兼容行为 | 新端点 |
|---|---|---|
| `Store.load()` | 返回缓存 snapshot；首次未 open 时返回 Promise-backed facade | `loadSnapshot()` |
| `Store.save(state)` | 将完整 state 转成 dirty sections，串行 checkpoint | `commitCheckpoint()` |
| `Store.saveRun(run)` | 只更新 activeRun，保留 profile | `commitCheckpoint({activeRun})` |
| `Store.clearRun()` | 幂等清除 active run | `clearRun()` |
| `Store.addLife(life)` | 转换 life/events 并原子结算 | `recordLife()` |
| `Store.listLives()` | 返回最近摘要；异步结果通过 callback/Promise 适配 | `listLives()` |
| `Store.pluginState` | 禁止直接对象写入，改走命名空间 API | `load/savePluginState()` |

旧 API 若依赖同步返回值，只能读取缓存；写入接口必须返回 thenable，并在控制台发出一次 deprecation warning。不得假装同步写入已经落盘。

## 3. 状态与并发

- `StoreCompatAdapter` 持有 `status: closed|opening|open|error`、`snapshot`、`pendingWrites`、`lastError`。
- 所有写入按调用顺序串行；后一个 checkpoint 可合并前一个尚未发送的普通 dirty 区段，但关键操作不得合并或丢弃。
- adapter 维护 `expectedRevision`；收到 `REVISION_CONFLICT` 时停止队列，通知 UI 选择 reload/overwrite/export。
- 旧 `load()` 不得在新写入完成前刷新缓存，避免 UI 看到回退状态。

## 4. 兼容边界

兼容层只负责字段/调用映射，不负责业务规则、schema migration、网络重试或冲突决策。`Meta`/engine 的领域对象必须通过序列化器转换为 `SaveSnapshot`；`currency`、密码、token 等不在映射表中。

生命周期顺序固定为：

```text
Runtime.open → StorePort.open → CompatAdapter.attach → application bootstrap
application shutdown → CompatAdapter.flush → StorePort.close
```

若旧代码在 bootstrap 前调用 `Store.load()`，adapter 暂存请求，open 完成后一次性满足；open 失败则所有 pending 请求以同一错误结束。

## 5. 分阶段移除计划

1. **桥接期**：新 StorePort 包装现有 `window.Store` 实现；只读路径先切换。
2. **双写期**：关键写入由 StorePort 为主，compat 仅观察并校验快照，不再独立写库。
3. **切换期**：app/meta 改为 await StorePort；compat 只保留旧插件/页面入口。
4. **删除期**：完成 deprecation telemetry 和 E2E 覆盖后删除同步写入代码。

每阶段都必须保持 file://、本地 SQLite 和现有 E2E；不得长期双写两套数据库，避免 revision 分叉。

## 6. 兼容测试向量

必须覆盖：旧 API 读空档案、写 profile、保存/恢复 active run、结算人生、重复 clearRun、并发 checkpoint 顺序、open 失败扇出、revision 冲突停队列、导入后旧读取路径看到新 snapshot。测试只使用临时数据库，不接触正式 `saves/`。

