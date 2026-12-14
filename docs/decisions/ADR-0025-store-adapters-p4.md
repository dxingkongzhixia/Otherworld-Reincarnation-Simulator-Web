# ADR-0025：BrowserSqliteStore / LocalSqliteStore P4 原型

- 状态：已接受（P4 原型验证结论）
- 日期：2026-12-14
- 关联：`web/adapters/store/`、`tools/store_server.py`、`tools/test_store_ports.mjs`、ADR-0022、ADR-0024

## 决策

1. 提取 `web/adapters/store/sqlite-core.js` 作为共享 SQL 逻辑，BrowserSqliteStore 直接使用；LocalSqliteStore 通过 Python 服务端实现同一套 StorePort 语义。
2. `BrowserSqliteStore` 使用 sql.js + 内嵌 WASM + IndexedDB；不依赖 `file://` 下的相对 `.wasm` fetch；使用 pending-key 两阶段持久化，启动时校验并提升 pending。
3. `LocalSqliteStore` 通过 `tools/store_server.py` 的 `/api/v1/store/rpc` 访问原生 SQLite v4；这是 P4 原型服务，不替换 v1 `tools/serve.py`。
4. StorePort 向量覆盖：profile checkpoint、active run、recordLife + life_events、award rain collect/idempotence、listLives/loadLife、plugin state、export、BrowserSqliteStore close/open 持久化。
5. 两个适配器都未被 `web/index.html` 加载；当前不改变 v1 游戏行为。
6. 正式接入前仍需 P5：app/engine/meta/store 模块迁移、Runtime 集成、E2E 覆盖和正式存档迁移确认。

## 证据

`node tools/test_store_ports.mjs`：

```text
PASS BrowserSqliteStore (sql.js + fake IndexedDB)
PASS LocalSqliteStore (tools/store_server.py)
STORE PORT TEST PASS
```

BrowserSqliteStore 验证了：

- sql.js + schema v4 + profile 初始化；
- profile/activeRun/pluginState checkpoint；
- recordLife + 2 条 life_events；
- awardRain 写入与逐球收集幂等；
- close 后重新 open，revision 3、灵元 108、collectedExp 8 从 IndexedDB 恢复；
- exportBundle 产出可读 SQLite bytes；
- 真实 `file://` 页面（`_tmp/storeport-p4/run-browser.mjs`）写入后刷新，revision 1 / level 5 / 灵元 77 从 IndexedDB 恢复，未使用 `--allow-file-access-from-files`。

LocalSqliteStore 验证了：

- `tools/store_server.py` 启动和 status；
- v4 schema 建库；
- profile/activeRun/pluginState checkpoint；
- recordLife + award collect；
- listLives/plugin state/export。

## 后果

- P4 原型可运行，但 `BrowserSqliteStore` 目前每次写操作都 export + IndexedDB 写入，尚未做 checkpoint 防抖；P5 接入时需要协调 debounce 与关键写入。
- `tools/store_server.py` 是本地单用户原型，没有认证、限速、revision 多用户语义；不能直接当 hosted API。
- `LocalSqliteStore` 使用 base64 传输 export/import，不是最终二进制协议。
- 正式 `saves/isekai.db` 未迁移；游戏入口未切换。
