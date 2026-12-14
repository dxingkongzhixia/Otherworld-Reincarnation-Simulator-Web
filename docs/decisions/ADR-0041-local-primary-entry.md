# ADR-0041：LocalSqliteStore 主存储入口（?store=local）

- 状态：已接受（P5 Local primary 原型）
- 日期：2026-12-14
- 关联：`web/runtime/runtime-boot.js`、`web/adapters/store/local-sqlite-store.js`、`web/compat/store-compat.js`、`tools/test_local_entry.mjs`、`tools/e2e_local.mjs`、ADR-0039、ADR-0040

## 决策

1. 新增入口参数 `?store=local`：
   - `LocalSqliteStore` 作为 primary，连接 `tools/store_server.py` 的 v4 JSON-RPC；
   - legacy `LegacyStorePort` 作为兼容镜像和首次导入源；
   - 默认 RPC 为 `http://127.0.0.1:8794/api/v1/store/rpc`；
   - 可用 `?localBase=...` 覆盖，便于测试和自定义端口。
2. 首次打开时：
   - local 空档且 legacy 有数据 → 自动导入 profile + active run；
   - 之后 local 写入并镜像回 localStorage。
3. Local server 不可达时：
   - `DualWriteStorePort` 的 `fallback` 切到 legacy primary；
   - 页面继续以 v1 localStorage 工作，不因网络失败白屏；
   - `fellBack: true` 暴露状态。
4. 仅 `?store=local` 时加载 `local-sqlite-store.js`，默认路径和 `?store=v4` 不加载它。
5. `StoreCompat` 修复：任何 checkpoint 现在都先 `await ready()`，保证端口打开/首次导入完成后再写入。
   这修复了“Meta 在 boot 前保存时把空档写脏、导致 local 导入被跳过”的问题。
6. `tools/store_server.py` 的 `recordLife` 同时接受 `{life, events}` 和 StoreCompat 的 v1 扁平 payload。

## 证据

```text
node tools/test_local_entry.mjs  LOCAL ENTRY TEST PASS
node tools/e2e_local.mjs         LOCAL E2E PASS
```

`test_local_entry` 覆盖：

- v1 profile + active run 首次导入 local server；
- 不加载 sql.js；
- profile 写回 local server；
- 经验雨写入并刷新恢复；
- server 不可达时 fallback 到 v1，主页仍可用。

`e2e_local` 在真实 Chrome 里走完一生：

- 死亡后 activeRun 清空；
- lives / life_events 写入 local server；
- pending 经验雨写入；
- 无 JS 错误。

同时保持：

```text
e2e / e2e_meta / e2e_gift / e2e_media / e2e_run / e2e_award PASS
test_store_compat / test_store_ports                         PASS
test_v4_entry / test_dual_write*                             PASS
remote_store / api_v1 / hosted_browser / export_import       PASS
```

## 后果

- v2 现在有三种可用入口：

```text
?store=v4      BrowserSqliteStore primary（file://，IndexedDB）
?store=local   LocalSqliteStore primary（file:///http://，store_server.py）
默认            v1 localStorage / serve.py
```

- Local server 仍是开发/局域网原型，没有 TLS、认证和多用户隔离。
- `?store=local` 的 CORS 依赖 store_server 当前的 `Access-Control-Allow-Origin: *`。
- RemoteSqliteStore 还没有入口 UI；正式默认切换仍未做。
- 下一步：Hosted/Remote primary 入口，或正式默认切换与运维加固。
