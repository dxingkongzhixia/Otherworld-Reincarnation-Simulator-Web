# ADR-0037：P5 入口桥接（Runtime + LegacyStorePort）

- 状态：已接受（P5 入口桥接阶段）
- 日期：2026-12-14
- 关联：`web/compat/legacy-store-port.js`、`web/runtime/runtime-boot.js`、`web/index.html`、ADR-0029、ADR-0031

## 决策

1. 新增 `LegacyStorePort`：把现有 v1 `window.Store` 包装成 StorePort；底层仍是 localStorage / `tools/serve.py`。
2. 新增 `runtime-boot.js`：在 `app.js` 之前创建 RuntimeContext，`installLegacy({replace:true})`，把 `window.Store` 换成 StoreCompat facade。
3. `index.html` 加载顺序改为：
   `store.js → store-compat.js → legacy-store-port.js → runtime-context.js → runtime-boot.js → ... → app.js`。
4. LegacyStorePort 映射：snapshot/profile、commitCheckpoint、recordLife、clearRun、listLives、loadRun；award ball/export/import/plugin state 明确 unsupported。
5. 这是桥接期，不是最终 v2 存储；下一步再把 LegacyStorePort 换成 BrowserSqliteStore / LocalSqliteStore，进入双写观察期。

## 证据

切换后全部浏览器 E2E 通过：

```text
e2e.mjs xiuxian     PASS
e2e_meta.mjs        PASS
e2e_gift.mjs        PASS
e2e_media.mjs       PASS
e2e_run.mjs         PASS
e2e_award.mjs       PASS
```

同时：

```text
test_store_compat.mjs   PASS
test_runtime.mjs        PASS
```

## 后果

- `window.Store` 现在是 StoreCompat facade，但实际存储仍是 v1；这是有意的桥接态。
- `LegacyStorePort` 的 snapshot profile 从 legacy snapshot / `Meta.data` 构造；`usedCodes`/`roles` 已修正为根字段。
- 仍需完成：双写观察、切换 Browser/Local StorePort、app UI/checkpoint 拆分、award/plugin state 真正持久化。
- 正式 `saves/isekai.db` 未被修改。
