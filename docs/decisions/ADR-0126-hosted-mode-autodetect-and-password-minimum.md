# ADR-0126：非回环入口自动判定 hosted 模式，密码最短 6 位

- 状态：已接受
- 日期：2026-12-19
- 关联：`web/runtime/store-default.js`、`tools/test_store_default.mjs`、`server/api_v1.py`、`web/remote-auth.js`、`web/index.html`、`web/app/ui/app-shell.js`、`docs/human/V2-API-SECURITY-PLUGIN.md`

## 背景

1. 线上 hosted 部署按旧模板只把 `/` 重定向到 `/index.html?store=remote`。直接打开 `/index.html`（书签、手输地址、刷新后的地址）时没有 `store` 参数，`IsekaiStoreMode.resolve()` 会按 local 启动；页面随后请求 `/api/v1/store/rpc`，被反代到 hosted API 并以 `CSRF_FAILED` 拒绝，用户看到“无法连接本地存档服务”。
2. 该错误不能只靠某一台服务器的 nginx 补丁解决：任何按仓库模板部署、却直接打开裸 `/index.html` 的部署都会遇到。需要让模式判定本身在 hosted 入口给出正确默认值，同时不改变本地一键启动的体验。
3. 临时测试需要把 hosted 密码最短长度从 12 位降至 6 位；前后端与文档必须一致。

## 决策

### 1. 模式判定改为“显式参数优先，其次按入口主机”

`web/runtime/store-default.js` 的 `IsekaiStoreMode.resolve()` 保持同步、无网络探测、无持久化模式记忆：

- 显式 `?store=remote` → `remote`；
- 其他显式 `?store=` 值（`local`、`browser`、`v1`、`v4`、`dualwrite`、未知值、空值）→ `local`，保持旧值的回落行为，并允许在局域网/IP 场景用 `?store=local` 强制本地启动器；
- 不带 `store` 参数：
  - 非 http(s)（含 `file://`）→ `local`；
  - http(s) 且主机名为回环地址（`localhost`、`*.localhost`、`127.0.0.0/8`、`::1`）→ `local`；
  - 其他 http(s) 主机 → `remote`。

因此：`start-local` 的 `http://127.0.0.1:8787/` 仍是 local；hosted 的 `/`、`/index.html`、`/index.html?store=remote` 都进入 remote，无需依赖服务器把每一个入口都 302 到带参数的地址。部署模板里的 `/` 重定向继续保留作为显式入口；它不是唯一保险。

代价：若故意通过局域网 IP 或非回环主机名访问本地 `serve.py`，需要显式加 `?store=local`；纯回环的默认本地启动不变。这是可接受的，因为非回环入口在概念上就是“别人/另一台机器在访问”，不能默认它拥有本机 SQLite 的写权限。

### 2. hosted 密码最短 6 位

- 前端 `remote-auth.js`、静态版与 Preact 版的输入占位文案：至少 6 位；
- 后端 `POST /api/v1/auth/bind`：`len(password) < 6` 返回 `400 VALIDATION_FAILED`；
- `tools/test_api_v1.mjs` 增加密码长度阶段：5 位被拒绝，6 位可绑定；
- API 合同文档同步为“至少 6 个 Unicode 字符”。

## 影响与验证

- `tools/test_store_default.mjs` 覆盖回环/非回环 http(s)、IPv4/IPv6、显式 `?store=remote`/`?store=local`、旧值回落，以及 `defaultMode()`。
- `tools/test_remote_entry.mjs`、浏览器实测与 `node tools/check.mjs --json` 需保持通过。
- 临时部署的 nginx 只保留 `/` → `?store=remote` 的入口重定向；已移除裸 `/index.html` 的服务器端 302，真实 Chrome 直接打开裸 `/index.html` 可自动进入 remote 并显示登录浮层、完成绑定与退出。
