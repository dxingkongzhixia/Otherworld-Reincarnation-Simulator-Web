# ADR-0031：RemoteSqliteStore 与 hosted API 客户端

- 状态：已接受（P6/P7 客户端原型）
- 日期：2026-12-14
- 关联：`web/adapters/store/remote-sqlite-store.js`、`server/api_v1.py`、`tools/test_remote_store.mjs`、ADR-0030

## 决策

1. 新增 `RemoteSqliteStore`，实现 StorePort 对 hosted API v1 的客户端映射：
   - `bind/login/refresh/logout/open`
   - `loadSnapshot/commitCheckpoint/recordLife/collectAwardBall/clearRun`
   - `listLives/loadLife/loadPluginState/savePluginState`
2. API 增加 composite `PUT /api/v1/checkpoint`，在单个 SQLite 事务里提交 profile + activeRun + pluginState，避免客户端多请求造成半成功。
3. Remote 客户端只在内存持有 access/refresh token；不写 localStorage；Bearer-only。
4. `RuntimeContext.selectStore('hosted')` 已能选择 `RemoteSqliteStore`，但入口未切换。
5. hosted export/import 明确抛 `SCHEMA_UNSUPPORTED`，避免客户端误以为已经支持整库导入导出。

## 证据

```text
node tools/test_remote_store.mjs   REMOTE STORE TEST PASS
```

覆盖 bind/open、composite checkpoint、recordLife、award collect、lives、plugin、revision conflict、login/refresh/logout、未认证。

同时 `node tools/test_api_v1.mjs` 通过，确认 composite 端点不破坏原有 API v1 测试。

## 后果

- Remote StorePort 可用于 hosted E2E 和后续前端 Runtime 接入。
- 仍未实现 Cookie/CSRF、export/import、限速/审计、多实例、hosted 浏览器 E2E。
- 入口仍是 v1 `store.js`；Remote 客户端未加载进 `index.html`。
