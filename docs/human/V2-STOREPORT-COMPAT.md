# StorePort 兼容层设计

> **历史文档提示（ADR-0109）**：本文记录的是当时的多模式/浏览器离线设计（browser/IndexedDB、v1/v4 或三模式等），相关内容已被 ADR-0106 / ADR-0107 / ADR-0108 / ADR-0109 取代。当前只保留本地一键启动（`start-local.bat/.sh` → `serve.py`，无系统 Python 时自动使用内置 Windows/Linux x64 运行库）与服务器模式（`?store=remote` + hosted API）；当前口径以 `docs/HANDOVER.md` 顶部与 `docs/decisions/ADR-0109-two-modes-and-embedded-python.md` 为准。

> 状态：设计完成，P0-4 兼容层已实现；当前完成**双写观察期**、**`?store=v4` / `?store=local` / `?store=remote` 主存储原型**（Runtime + LegacyStorePort + StoreCompat 已接入入口，Browser/Local/Remote StorePort 可 opt-in 成为 primary）。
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

经验雨的逐球入账由领域层触发 `collectAwardBall`，兼容层不得把多颗球合并成一个普通 checkpoint，也不得在失败时静默丢弃已收集状态。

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

必须覆盖：旧 API 读空档案、写 profile、保存/恢复 active run、结算人生、重复 clearRun、并发 checkpoint 顺序、open 失败扇出、revision 冲突停队列、导入后旧读取路径看到新 snapshot、经验雨逐球入账幂等。测试只使用临时数据库，不接触正式 `saves/`。

## 7. P0-4 原型结果（2026-12-14）

实现：

- `web/compat/store-compat.js`：`window.StoreCompat.create()` + `installLegacy()`，经典脚本、已接入 `index.html` 的桥接期。
- `tools/test_store_compat.mjs`：10 项 PASS。

已覆盖：

- open/load/hydrate；
- 普通 save/saveRun 合并为一个 checkpoint；
- recordLife 先 flush profile 再 critical recordLife；
- 重复 clearRun；
- REVISION_CONFLICT 停队列并可 reset；
- open 失败向 load 传播；
- plugin state / award collection critical 顺序；
- 可重试错误保留 dirty；
- installLegacy 的 v1 Store 形状；
- close flush。

未做：Cookie/CSRF/refresh、正式默认切换、删除旧写路径。默认行为仍是 v1，双写与 v4/local/remote primary 都需显式参数。

> 更新：P5 入口桥接、双写观察、v4/local/remote 主存储原型已完成——`index.html` 加载 `store-compat.js`、`legacy-store-port.js`、`dual-write-store-port.js`、`runtime-boot.js`；`?dualwrite=1` 观察 BrowserSqliteStore，`?store=v4` 用 BrowserSqliteStore，`?store=local` 用 LocalSqliteStore，`?store=remote` 用 RemoteSqliteStore 并显示登录/绑定浮层（server/token 不可用时回退 v1）。~~默认路径仍是 v1 `store.js`。~~ → ADR-0057 把 `file://` 默认切到 v4；ADR-0061 把 `http(s)` 默认切到 local v4（`serve.py` 同源 RPC、`store_server.py` 仅 `file://`/显式 local），并做 M6 收窄：v4/local/remote 主入口 `mirror:false`，一次性导入后断开 legacy 镜像（`?dualwrite=1` 观察模式仍镜像，`DualWriteStorePort` 默认 `mirror:true`）。剩下的：~~Cookie/CSRF 安全加固~~（已由 ADR-0058/0064 完成）、`remote` 默认晋升、彻底删镜像代码与观察模式去留、`?store=v1` 仍保留（显式旧路）。
