# ADR-0109：削减为本地一键启动 + 服务器两种模式，并内置 Windows/Linux Python 运行库

- 状态：已接受
- 日期：2026-12-18
- 关联：`web/runtime/store-default.js`、`web/runtime/runtime-boot.js`、`web/runtime/runtime-context.js`、`web/remote-auth.js`、`web/app.js`、`web/app/boot.js`、`web/compat/store-compat.js`、`web/index.html`、`web/style.css`、`tools/serve.py`、`tools/lib/test-local-store.mjs`、`tools/embedded-python.ps1`、`tools/embedded-python.sh`、`start-local.bat`、`start-local.sh`、`deploy/run-hosted.sh`、`deploy/isekai-api.service`、`deploy/Caddyfile.example`、`vendor/python/*`、`tools/check.mjs`、`docs/HANDOVER.md`、`ADR-0105`、`ADR-0106`、`ADR-0107`、`ADR-0108`
- 后续修订（2026-12-19，ADR-0126）：模式仍只有 local/remote，但 hosted 不再必须带 `?store=remote`——非回环 http(s) 裸入口自动判 remote，回环宿主默认 local，显式 `?store=local` 可强制本地。

## 背景

1. 项目同时维护三种存储模式（`browser` 离线 IndexedDB / `local` 本地 RPC / `remote` 云端）、`FallbackStorePort` 静默回退、localStorage 模式记忆，以及一套只服务于 browser 模式的 sql.js WASM + JS 版 `sqlite-core`/`schema-v6.js`，复杂度和测试面都很大。
2. 用户希望只保留两种模式：**本地一键启动**与**服务器模式**。
3. 玩家/部署主机可能没有系统 Python；用户要求把 Python 内置进项目，没有系统 Python 时自动调用内置运行库。
4. 用户确认：Windows x64 + Linux x64；运行库以压缩包入库、首启解压；browser 模式旧 IndexedDB 存档直接放弃。

## 决策

### 1. 只保留两种模式

- **local（默认，本地一键启动）**：`start-local.bat` / `start-local.sh` 启动 `tools/serve.py`，页面由本地同源服务提供，`LocalSqliteStore` 访问 `/api/v1/store/rpc`，落 `saves/isekai-v5.db`（文件名沿用，schema v6）；`serve.py` 自动打开浏览器。
- **remote（服务器模式）**：hosted `server/api_v1.py` + Caddy；页面以 `?store=remote` 选择 `RemoteSqliteStore`，显示登录/绑定浮层；`deploy/Caddyfile.example` 把 `/` 重定向到 `/index.html?store=remote`。
- `web/runtime/store-default.js` 收敛为：`?store=remote` → `remote`，其余一律 `local`；不再读写 `isekai.store.mode`，不再有 `browser`/`local` 记忆。
- `?store=browser` / `?store=v1` / `?store=v4` / `?dualwrite=1` 等旧值一律回落 `local`；`?localBase=` 仅保留给测试/本地 store_server 夹具。
- 直接 `file://` 打开 `web/index.html` 不再是支持入口：本地 RPC 不可达时显示明确的 `#boot-error` 重试层（“请通过 start-local 启动”）。

### 2. 删除 browser 模式与 fallback

删除：

- `web/adapters/store/browser-sqlite-store.js`
- `web/adapters/store/sqlite-core.js`
- `web/adapters/store/schema-v6.js`
- `web/compat/fallback-store-port.js`
- `web/vendor/sql.js/`（`sql-wasm.js`、`sql-wasm-base64.js`、LICENSE）
- `tools/test_browser_entry.mjs`、`tools/e2e_browser.mjs`、`tools/test_fallback_mode.mjs`

`web/index.html` 不再加载 sql.js / schema / sqlite-core / browser-store / fallback 脚本；`FallbackStorePort` 已从 `rt` 引导链移除。`StoreCompat` 作为 `window.Store` 异步外观保留（串行队列/revision/hydrate/事件投票/导入导出）。`StoreCompatAdapter` 新增 `suspended` 选项：remote 模式没有会话提示时，阻止初始化期间的 `Meta.save()`、插件恢复等调用自动 `open()` 触发 401；登录/绑定成功后页面重载解除。

失败处理改为显式：

- local：`AppBoot.bootPersistence()` 返回 `ok:false + error`，`app.js` 显示 `#boot-error`（“无法连接本地存档服务” + 重试按钮），不落任何本地假存档。
- remote：没有 `sessionId` 提示时只设置 `__remoteAuthRequired` 并显示登录浮层，Store 保持 `closed`，不发起 401，不再有“先用本地”按钮；会话过期/被撤销时由 `target.open()` 或 `Store.init()` 的 `AUTH_REQUIRED/AUTH_EXPIRED/ORIGIN_DENIED` 拉起登录浮层。旧 `remote-auth.js` 的 “先用本地” 按钮（`#remote-local`）与 `fellBack` 分支已移除。

### 3. 内置 Python 运行库（Windows x64 + Linux x64）

目录 `vendor/python/`：

- `windows-x64/python-runtime.zip`（11.4 MB）：官方 Python 3.12.10 embeddable（含 sqlite3）+ 离线解压进 `Lib/site-packages` 的 `argon2-cffi 25.1.0` 依赖，`python312._pth` 加入 `Lib\site-packages` 与 `import site`。
- `linux-x64/python-runtime.tar.gz`（30.5 MB）：python-build-standalone `cpython-3.12.16+20261215-x86_64-unknown-linux-gnu-install_only_stripped` 重新打包（保留 `bin/python3 -> python3.12` 等符号链接）+ 离线解压进 `lib/python3.12/site-packages` 的 Linux manylinux `argon2-cffi` 依赖。
- `runtime-manifest.json`：版本号、源码 URL、源 SHA-256、成品 `id`/`sha256`/`bytes`/entry/预装包列表。
- `LICENSE-PYTHON.txt`、`README.md`。

启动脚本：

- `start-local.bat`（Windows）：检测系统 `python` 或 `py -3` 版本 ≥3.8 时直接用；否则通过 `powershell -ExecutionPolicy Bypass -File tools/embedded-python.ps1 -PrintPath` 获取/解压内置 `python.exe` 并运行 `tools/serve.py`。
- `start-local.sh`（Linux/macOS）：优先系统 `python3`/`python`（≥3.8），否则 `tools/embedded-python.sh linux-x64` 解压内置运行库后运行 `tools/serve.py`。
- `deploy/run-hosted.sh`：优先 `/opt/isekai/.venv/bin/python`（兼容旧部署），否则 `tools/embedded-python.sh linux-x64` 运行 `server/api_v1.py`，并设置 `PYTHONDONTWRITEBYTECODE=1`。
- `deploy/isekai-api.service`：`ExecStart=/bin/sh /opt/isekai/deploy/run-hosted.sh ...`，`Environment=ISEKAI_RUNTIME_ROOT=/var/lib/isekai/runtime`（解压到可写状态目录，不污染只读 `/opt/isekai`）。
- 解压逻辑：校验压缩包 SHA-256（Windows 在 ps1 中按 manifest；Linux 在 sh 中用 `sha256sum`）→ 解压到临时目录 → 写 `.runtime-id` → 原子替换目标；后续启动命中 marker 直接复用。默认解压根为项目 `.runtime/`（已加入 `.gitignore`），可用 `ISEKAI_RUNTIME_ROOT` 覆盖。

### 4. 测试与文档调整

- 所有浏览器 UI 测试不再使用 `?store=browser` 无服务器夹具；新增 `tools/lib/test-local-store.mjs` 启动临时 `store_server.py`，页面以 `file://` + `?localBase=...` 走真实 `LocalSqliteStore`（`e2e`、`e2e_meta`、`e2e_gift`、restoration UI、screen-adaptation、plugin-entry 已迁移）。
- `test_store_ports.mjs` 只保留 `LocalSqliteStore`（含事件投票/导出导入）；`test_runtime.mjs` 改为针对临时 `store_server.py` 的 `LocalSqliteStore`；`test_store_default.mjs` 锁定只有 `local/remote`；`test_app_boot.mjs` 锁定失败返回 `ok:false + error`。
- `test_local_entry.mjs` 用“断连 → 显示 `#boot-error` + 重试按钮”的断言替换旧的 fallback 断言；`test_remote_entry.mjs` 断言未登录/已登出时仍停在 `RemoteSqliteStore` + closed + 登录浮层、无 `#remote-local`、无 browser store。
- `tools/check.mjs` 移除 `browser-entry`、`e2e-browser`、`fallback-mode` 步骤，新增 fast 步骤 `embedded-python`（`tools/test_embedded_python.py`）：校验两个压缩包哈希/内容、启动脚本同步，并在当前平台真实解压 + import `sqlite3/argon2`（CI fast gate 在 Linux 运行时会验证 Linux 包，Windows 本地验证 Windows 包）。
- `reverse-kit/claims/core.json` 的 `record-life-atomic` 证据文件从已删除的 `sqlite-core.js` 改为 `tools/store_server.py`。
- 文档（AGENTS/HANDOVER/README/架构/存档/测试/部署）改为两模式 + 内置运行库口径，新建本 ADR。

## 讨论定稿细节（2026-12-18 复核）

1. **服务器入口**：保留 `?store=remote` + `deploy/Caddyfile.example` 的 `redir / /index.html?store=remote 302`，不引入 `runtime-config.js` 之类部署期配置注入；文档注明直接访问 `/index.html` 需带参数（或走 `/`）。
2. **file:// 立即静态指引**：`web/index.html` `<head>` 内联脚本在 `file://`（且没有测试钩子 `?localBase=` / `?store=remote&remoteBase=`）时设置 `__ISEKAI_FILE_BLOCKED__` 与 `html[data-file-blocked]`，只显示 `#file-blocked` 静态卡片（Windows 用 `start-local.bat`、Linux/macOS 用 `start-local.sh`、服务器用 `?store=remote`）；`runtime-boot.js`、`app.js`、`remote-auth.js`、`plugin-entry.js`、`resource-loader.js`、`fallback.js` 检测标记后直接跳过，不初始化 Store、不发起 RPC/资源探测请求。`?localBase=` 与 `?store=remote&remoteBase=` 是仅测试钩子，仍可在 `file://` 下加载。
3. **本地启动器**：保留 ASCII 文件名 `start-local.bat` / `start-local.sh`；默认 `127.0.0.1:8787`；`tools/serve.py` 遇到端口占用时捕获 `OSError`，输出明确中文提示并返回退出码 1（可传 `--port` 改端口，不自动换端口）；系统 Python 探测条件增加 `import sqlite3`（`python` / `py -3` / `python3` 均检查版本 ≥3.8 且 sqlite3 可导入）；`start-local.sh` 在 macOS 无系统 Python 时明确提示“请安装 Python 3.8+（内置运行库仅支持 Windows/Linux x64）”，不再抛 Linux 运行库原始错误。批处理消息保持 ASCII（避免中文 Windows cmd 编码问题），启动错误时保留 `pause`。
4. **本地数据库文件名**：继续使用 `saves/isekai-v5.db`（`serve.py --db` 可改，默认文件名历史沿用，内部 schema 自动迁为 v6）；不做新文件名迁移分支。文档反复标注“文件名 v5 / schema v6”。
5. **内置运行库解压目录**：本地默认项目 `.runtime/python/<platform>`；不可写时 `embedded-python.ps1` / `.sh` 给出明确错误并提示设置 `ISEKAI_RUNTIME_ROOT` 到可写目录（不自动回退用户缓存）；服务器 systemd 固定 `ISEKAI_RUNTIME_ROOT=/var/lib/isekai/runtime`。解压前校验 SHA-256，写 `.runtime-id`，二次启动复用。
6. **Python 优先级**：本地保持“系统 Python（≥3.8 且 sqlite3）优先，否则内置”；服务器 `deploy/run-hosted.sh` / `run-tool.sh` 保持“`.venv/bin/python` 优先，否则内置 Linux 运行库（不直接探测系统 Python，因为需要 argon2-cffi）”。`ISEKAI_FORCE_EMBEDDED_PYTHON=1` 可强制跳过系统/venv 走内置（测试用）。
7. **平台/版本**：接受 Windows x64 Python 3.12.10（官方 embeddable）与 Linux x64 Python 3.12.16（python-build-standalone）的补丁版本差；支持矩阵仅 Windows x64 + Linux x64；macOS 依赖系统 Python ≥3.8（无内置），arm64/musl/Alpine 不内置。压缩包共约 42 MB 入 Git，`.runtime/` 不入库。
8. **CI Windows 验证**：`.github/workflows/ci.yml` 新增 `embedded-python-windows` job（windows-latest + setup-python 3.12），执行 `python tools/test_embedded_python.py`，真实解压 Windows 压缩包、运行内置 `python.exe` 导入 sqlite3/argon2，并验证 `start-local.bat` 强制内置路径；Ubuntu fast-gate 继续验证 Linux 压缩包与 `embedded-python.sh`。
9. **Remote 未登录界面**：保持模态登录浮层 + `StoreCompatAdapter.suspended`（不发 401、不写本地 guest 存档，登录/绑定后重载解除）；不在登录前冻结整个应用初始化，登录浮层背后的插件“本次不持久化”提示用户不可见且登录重载后恢复。
10. **测试钩子与 CORS**：`file://` + `?localBase=`（临时 `store_server.py`）与 `file://` + `?store=remote&remoteBase=`（hosted CORS 回环测试）保留为内部测试钩子；hosted API 对 `file://`/回环来源的既有 CORS 兼容保留，文档标注不是产品入口。
11. **文档调整范围**：权威文档（AGENTS/README/HANDOVER/ARCHITECTURE/SAVE-FORMAT/TESTING/PROJECT-OVERVIEW/HANDOVER-V2/deploy/server/web READMEs/vendor README）按两模式 + 内置运行库 + 本定稿全面对齐；`docs/human/*` 与旧 ADR/HANDOVER 历史段落不重写正文，只在顶部加“历史文档/已被 ADR-0109 取代”提示；AGENTS 规则按本 ADR 的建议整套写入。
12. **测试同步**：`test_local_entry.mjs` 增加 `file://` 静态指引断言（无 Store、无 app hook、无网络请求），本地 RPC 失败错误层改在 HTTP 页面（`localBase` 指向不可达端口）验证；`tools/test_embedded_python.py` 在 Windows 额外验证 `start-local.bat` 强制内置路径；CI 增加 Windows job。

## 后果

- **收益**：前端不再加载约 930 KB sql.js 脚本/WASM，不再维护浏览器 SQLite 二进制、IndexedDB 持久化/迁移、JS/Python 双份存储核心和 fallback 分叉；模式判定/UI/测试夹具显著简化，本地与服务器失败语义清晰。
- **代价**：本地入口必须有可执行启动脚本（Windows `.bat` / Linux `.sh`）；仓库新增约 42 MB 的 Python 运行库压缩包（压缩包入库，不提交解压目录）；首次启动需要解压（Windows PowerShell / Linux tar）和校验，耗时约数秒。
- **平台边界**：只内置 Windows x64 与 Linux x64；macOS 上 `start-local.sh` 仍可用系统 Python（≥3.8），没有内置 macOS 运行库；Linux 运行库要求 x86_64 + 常见 glibc（python-build-standalone）；未覆盖 arm64 / musl（Alpine）。
- **旧存档**：浏览器 IndexedDB `isekai-wasm-v5` 存档按用户决定不再读取/迁移；本地 `saves/isekai-v5.db` 与 hosted `hosted.db` 的 v5 数据仍自动迁到 v6（ADR-0108 不变）。
- **服务器运维**：新部署无需先创建 venv/pip（argon2 已在运行库内）；仍保留 `.venv` 优先以兼容已有安装。若修改反代拓扑，仍需同步 `--trusted-proxy`（ADR-0108）。
- 无游戏资源/manifest/relay 变更。
