# ADR-0032：Hosted 浏览器 E2E（RemoteSqliteStore）

- 状态：已接受（P7 验证）
- 日期：2026-12-14
- 关联：`tools/test_hosted_browser.mjs`、`web/adapters/store/remote-sqlite-store.js`、`server/api_v1.py`、ADR-0031

## 决策

1. 新增真实浏览器 hosted E2E：`file://` 页面加载 `RemoteSqliteStore`，通过 CORS 访问 `server/api_v1.py`。
2. 第一轮：游客 bind → 初始 snapshot → composite checkpoint（profile + activeRun + pluginState）→ reload。
3. 第二轮：用名字+密码 login → loadSnapshot 验证 revision 1 / level 3 / 灵元 77 / activeRun / plugin state → recordLife → award collect → lives/loadLife。
4. 不使用 `--allow-file-access-from-files`；不加载 v1 `index.html`，用独立 harness；正式存档不变。
5. P7 的 RemoteStore + hosted API 路径现在有真实浏览器证据。

## 证据

```text
node tools/test_hosted_browser.mjs
{
  "result": {
    "ok": true,
    "revision": 3,
    "level": 3,
    "unExperience": 85,
    "lives": 1,
    "lifeEvents": 2,
    "mode": "hosted",
    "backend": "remote-sqlite"
  },
  "errors": [],
  "fileProtocol": "file://",
  "allowFileAccessFlag": false
}
HOSTED BROWSER E2E PASS
```

## 后果

- RemoteStore 已可在真实浏览器中完成 bind/login/checkpoint/recordLife/award/lives。
- 仍未接入 v1 `index.html`；app UI / Runtime 入口切换未做。
- 仍缺 hosted export/import、Cookie/CSRF、限速/审计、多实例。
- 下一步可做按用户隔离 export/import，或 P8 插件沙箱，或 app UI 入口切换。
