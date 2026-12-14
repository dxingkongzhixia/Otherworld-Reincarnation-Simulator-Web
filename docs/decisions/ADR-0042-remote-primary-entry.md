# ADR-0042：Hosted/Remote 主存储入口（?store=remote）

- 状态：已接受（P5 Remote primary 原型）
- 日期：2026-12-14
- 关联：`web/remote-auth.js`、`web/runtime/runtime-boot.js`、`web/index.html`、`web/adapters/store/remote-sqlite-store.js`、`tools/test_remote_entry.mjs`、ADR-0041

## 决策

1. 新增入口参数 `?store=remote`：
   - `RemoteSqliteStore` 作为 primary，连接 `server/api_v1.py`；
   - legacy `LegacyStorePort` 作为首次导入源和兼容镜像；
   - 默认 API 为 `http://127.0.0.1:8896/api/v1`，可用 `?remoteBase=...` 覆盖。
2. 无会话 token 时：
   - 不把 RemoteSqliteStore 设为主存储；
   - 页面先以 v1 localStorage 正常启动；
   - 显示 `remote-auth` 浮层，支持登录 / 绑定新账号 / 先用本地。
3. 登录或绑定成功后：
   - 把 `{baseUrl, accessToken, refreshToken, displayName}` 写入
     `localStorage['isekai.remote.session.v1']`；
   - `location.reload()`，下一次 runtime-boot 用 RemoteSqliteStore primary。
4. 首次 remote 打开时，`DualWriteStorePort(seedFrom:'secondary')` 把 v1
   profile + active run 导入云端；之后写入云端并镜像回 legacy。
5. token 无效或服务不可达：
   - `fallback` 切回 legacy，游戏仍可用；
   - auth 浮层重新显示，允许重新登录或继续本地模式。
6. 仅 `?store=remote` 加载 `remote-sqlite-store.js` 和 `remote-auth.js`；
   默认、`?store=v4`、`?store=local` 不加载。

## 证据

```text
node tools/test_remote_entry.mjs  REMOTE ENTRY TEST PASS
```

覆盖：

- 无 token 时显示 auth 浮层、后端仍是 local；
- UI 绑定新账号后 reload 并成功 Remote primary；
- v1 profile + active run 首次导入云端；
- profile 写入云端并刷新保持；
- 经验雨写入云端、刷新后 `Meta.adoptAwardRain` 恢复；
- 删除 token 后通过 login UI 重新登录，数据仍在；
- 页面无 JS 错误。

同时保持：

```text
hosted_browser / remote_store / api_v1 / export_import PASS
test_local_entry / e2e_local / test_v4_entry / e2e_v4 PASS
默认六套 E2E PASS
```

## 安全与限制

- token 存在 localStorage，仍是原型；正式版应改 HttpOnly Cookie + CSRF。
- Hosted API 当前 CORS 为 `*`，无 CSRF、限速、审计；不能直接公网暴露。
- 没有自动 refresh；token 过期后回退本地并提示重新登录。
- 没有账号切换/退出入口；只有登录、绑定、先用本地。
- 正式默认切换、Cookie/CSRF、限速、审计、多实例仍未做。
