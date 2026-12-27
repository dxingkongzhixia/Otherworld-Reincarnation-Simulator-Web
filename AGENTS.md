# isekai-rebirth-simulator · 项目规则

> 本项目是「异世界转生模拟器」APK 的逆向工程 + 网页复刻。
> **任何新会话 / 接手的人，先读这份，再读 `docs/HANDOVER.md`（现状 + 下一步），最后按需查 `docs/INDEX.md`。**
> **Code facts:** `docs/knowledge/CODE-MAP.md` is generated from `web/index.html`, app module exports, and `tools/check.mjs`; the fast gate verifies it with `node tools/build_knowledge.mjs --check`. 工作区里该文件若显示为已修改，只是 CRLF/LF 或 stat 产物，不是内容改动，不随剧情提交。

> **2026-12-19 插件平台路线（ADR-0125：M0–M5 全部完成）**：旧插件平台（`web/plugins/*`、EventPack、v1 manifest、旧 `plugin_state`/源码库与旧测试）**已整体删除/退役**——全部放弃、不兼容、不迁移、不双轨。M0 契约/限制/错误码/退役清单/行为护栏；M1 `LocalCoreRuntime`/`StateView`、`play.js`/setup 接入与 SDK 同源内核 bundle（`web/extensions/sdk/`，改动固定四内核源文件后必须重跑 `node tools/build_sdk_kernel.mjs`）；M2 `zip.js`/`package-loader.js`/`library.js`（IndexedDB `isekai-plugin-library-v2`）/`directory.js`/`panel.js`，旧 `web/plugins/*` 与旧标签已删；M3 `protocol.js`/`world-runtime-host.js`/`launch-service.js`/SDK/standard+custom 舞台/pluginRun 续玩结算；M4 `declarative-world.schema.json`、无 JS ZIP 语义校验、`sdk.flow.createEventFlow()`/`defineDeclarativeWorld()` 与“潮汐港”；**M5 已完成** `slot-host.js` 与四个宿主锚点（`ui/*.html` 独立沙箱子部件、权限门、降级、心跳）、世界与槽位心跳/崩溃 `RUNTIME_CRASHED`、网络严格拒绝重定向、升级/回滚权限矩阵、终局 checkpoint 失败可重试、旧 EventPack 文档归档到 `docs/archive/`。**先读 `docs/PLUGIN-WORLDS.md`**（再读 `docs/decisions/ADR-0125-plugin-world-runtime-and-ui-extension.md`）。M0–M5 均已完成；后续不再沿用旧插件路线。

---

## 1. 这是什么

- `source/` 里的 APK 是**原始输入，永不修改**
- 其余目录都是可重新生成的派生物，或用它做的复刻实现
- 网页版在 `web/`，**v1 与 v4 存储均已正式废弃（ADR-0106 / ADR-0107），browser/file:// 模式也已删除（ADR-0109）**：旧 v1 localStorage（`isekai.meta.v1` / `isekai.run.v1`）、v3/v4 SQLite、旧 v4 IndexedDB（`isekai-wasm-v2`）、v4 导出包、浏览器 IndexedDB `isekai-wasm-v5` 全部不再读写/迁移；当前只有 **v6 单一 Schema**（`db/schema-v6.sql`），`save_state.data_json` 存 `{profile, activeRun, awardRain, pluginState}` 一份 JSON，`lives` / `life_events` 保留关系表，`event_votes` / `event_stats`（ADR-0108）存每设备/档案投票与跨用户聚合增量；v5 数据库首次打开自动迁移到 v6（把 `profile.eventVotes` 搬进关系表并补齐两表），v4 及更早仍拒绝：
  - **只保留两种模式（ADR-0109；默认判定修订见 ADR-0126）**：
    - **本地一键启动 (`local`)**：`start-local.bat`（Windows）/ `start-local.sh`（Linux/macOS）优先系统 Python（**版本 ≥3.8 且 `import sqlite3` 成功**），没有则自动解压并调用 `vendor/python` 内置运行库，启动 `tools/serve.py`（同源 `POST /api/v1/store/rpc`，默认只监听 `127.0.0.1:8787`，落 `saves/isekai-v5.db`——**文件名沿用 v5，内部 schema 自动为 v6**；`--db` 可换）并自动开浏览器。`serve.py` 只保留静态托管、`GET /api/health` 和该 RPC，v1 `/api/save|run|life|lives` 已删除；**端口被占用时必须明确报错并退出（退出码 1、提示用 `--port`），不得静默换端口**；批处理保持 ASCII 消息 + 错误时 `pause`；macOS 没有系统 Python 时 `start-local.sh` 明确提示安装 Python 3.8+（内置运行库只支持 Windows/Linux x64）。启动脚本保留 ASCII 文件名，不加中文名副本。`ISEKAI_FORCE_EMBEDDED_PYTHON=1` 可强制跳过系统/venv 走内置（测试用）。
    - **服务器模式 (`remote`)**：hosted `server/api_v1.py` + Caddy；页面用 `?store=remote`，或经非回环 http(s) 主机的裸入口自动判定 remote（ADR-0126），再选择 `RemoteSqliteStore` 并显示登录/绑定浮层；`?store=local` 可强制本地。`deploy/Caddyfile.example` 必须保留 `redir / /index.html?store=remote 302`（不引入运行时配置注入；裸 `/index.html` 在回环主机保持 local，在非回环主机由 resolver 自动 remote）。`deploy/run-hosted.sh` / `run-tool.sh` 优先 `.venv/bin/python`，否则用内置 Linux Python 运行库（不直接探测系统 Python，因为依赖 argon2-cffi）；systemd 三个 Python 单元用 `ISEKAI_RUNTIME_ROOT=/var/lib/isekai/runtime` 承载首启解压，`isekai-health.service` 允许写 `/var/lib/isekai` 仅用于此。`isekai-api.service` 必须通过 `deploy/run-hosted.sh`，`backup`/`health` 必须通过 `deploy/run-tool.sh`。
  - **不要重新引入 `BrowserSqliteStore` / `FallbackStorePort` / `sqlite-core.js` / `schema-v6.js` / `web/vendor/sql.js` / `?store=browser` 模式记忆**：local 或 remote 打开失败显示明确错误层/登录浮层，不静默回退；显式 `?store=v1` / `?store=v4` / `?store=browser` / 其他显式非法值均回落到 local（不带 `store` 参数时按 ADR-0126 判定主机）。
  - **`file://` 立即静态指引**：`web/index.html` `<head>` 内联脚本在 `file://`（且没有 `?localBase=` 或 `?store=remote&remoteBase=` 测试钩子）时设置 `__ISEKAI_FILE_BLOCKED__` + `html[data-file-blocked]`，只显示 `#file-blocked` 静态卡片；`runtime-boot.js`、`app.js`、`remote-auth.js`、`resource-loader.js`、`fallback.js` 检测标记后直接跳过，不得初始化 Store 或发起 RPC/资源探测。`?localBase=` 与 `?store=remote&remoteBase=` 是**仅测试钩子**（文档标注），hosted API 对 `file://`/回环来源的既有 CORS 兼容保留但不再是产品入口；不要因为清理 file:// 而把它们删掉。
  - **remote 未登录界面**：保持模态登录浮层 + `StoreCompatAdapter.suspended`（Store 保持 closed、不发 401、不写本地 guest 存档；登录/绑定后重载解除），不要在登录前冻结整个应用初始化；`#remote-local` 按钮与 `fellBack` 分支不得恢复。
  - **内置 Python 运行库（ADR-0109）**：`vendor/python/windows-x64/python-runtime.zip`（官方 embeddable **3.12.10** + argon2-cffi 离线包）与 `vendor/python/linux-x64/python-runtime.tar.gz`（python-build-standalone **3.12.16** + argon2-cffi 离线包），校验/版本见 `vendor/python/runtime-manifest.json`；支持矩阵仅 Windows x64 + Linux x64（macOS 系统 Python；arm64/musl 不内置），约 42 MB 压缩包入库，属 `repo_guard` 允许的运行时二进制例外，不加入 `resource-manifest.json` / relay。`tools/embedded-python.ps1` / `.sh` 首次按 manifest 校验 SHA-256 并解压到 `.runtime/python/<platform>` 或 `ISEKAI_RUNTIME_ROOT`；默认 `.runtime` 不可写时给出明确错误并提示设置 `ISEKAI_RUNTIME_ROOT` 到可写目录，**不自动回退用户缓存**；不要把 `.runtime/` 提交进仓库。升级运行库必须同步 manifest、`tools/embedded-python.sh` 的 `RUNTIME_ID`/`EXPECTED_SHA256`、测试，并跑 `python tools/test_embedded_python.py`；CI 的 `embedded-python-windows` job（windows-latest）与 Ubuntu fast-gate 分别真实执行 Windows / Linux 包。
  - 页面页脚会显示当前存储；模式判定仍只有一处实现：`web/runtime/store-default.js` 的 `window.IsekaiStoreMode.resolve()`，`?store=remote` 返回 `remote`，其他显式 `?store=` 值回 `local`；不带 `store` 参数时，回环 http(s)（`localhost` / `127.0.0.0/8` / `::1`）与非 http(s) 回 `local`，非回环 http(s) 自动回 `remote`（ADR-0126）；不读/不写 localStorage 模式记忆。
  - `?store=remote` 的会话凭证（ADR-0058）是服务端下发的 `HttpOnly` cookie（`isekai_at` / `isekai_rt`），**页面读不到、任何地方都不存**：响应体不含 access/refresh token，`runtime-boot.js` 开机还会删掉历史遗留的 `localStorage['isekai.remote.session.v1']`。非敏感状态存 `isekai.remote.ui.v1`（`baseUrl` / `displayName` / `sessionId` / `expiresAt`），写入路径会显式 `delete` token 字段。**不要把 token 加回 localStorage**，也不要把 hosted 提升判定改回「先提升、open 失败再回退」——那会让每个从未登录的 profile 首屏白发一对 401 并写进用户控制台；现在是由 `ui.sessionId` 提示位闸住是否提升
  - hosted 会话有效时，主页必须看得见**常驻登出入口**（ADR-0059）：`#remote-account` 状态条（`云端 · 名字 · 退出云端`）由 `web/remote-auth.js` 点亮。别把它改回「只有登录浮层里能登出」——浮层一确认会话就 `hidden = true`，那等于登录后登不出去；也别把观察窗口改回 10 秒就 `clearInterval`，慢网络下会话最终 open 时状态条会永远点不亮。名字取不到也要显示控件，它的作用是「能登出」而不是好看

## 2. 目录职责

| 目录 | 内容 | 能否重新生成 |
|---|---|---|
| `source/` | 原始 APK（33.97 MB） | ❌ 唯一不可再生的东西 |
| `unpacked/` | APK 解包结果 | ✅ 重新解压即可 |
| `reverse/` | Il2CppDumper 产物（dump.cs、script.json、DummyDll） | ✅ 重跑 dumper（见 docs/PIPELINE.md） |
| `data/` | 从 Unity SerializedFile 抠出来的原始 JSON（只读基线；修订走 content/ overlay） | ✅ `tools/extract_json.py` |
| `content/` | **内容型世界包/事件 overlay/天赋**（`content/worlds/*.json` 等，ADR-0111/0113；含可选 `mechanics/attributes/resources/property/hud` 声明；文字数据可提交） | 人工维护 |
| `assets/` | 从 Unity 导出的纹理 / 音频 / TextAsset | ✅ `tools/unity_export.py` |
| `db/` | `schema-v6.sql`（唯一 v6 Schema：`save_state.data_json` 文档 + `lives`/`life_events`/`save_revisions` + `event_votes`/`event_stats`；`tools/fixtures/schema-v5.sql` 仅作 v5→v6 迁移测试夹具）；Python Store 直接读取，已无 JS 内嵌 schema | 人工维护 |
| `saves/` | 运行期 SQLite 存档库（`isekai-v5.db` 文件名沿用，schema v6） | ✅ 删掉自动重建，**别提交、别备份** |
| `vendor/python/` | 内置 Windows/Linux x64 Python 运行库压缩包 + `runtime-manifest.json`（ADR-0109；约 42 MB，提交入库） | 人工维护；校验/版本以 manifest 为准 |
| `vendor/pylibs/` | 项目私有 Pillow 10.4（系统是 7.2，太旧） | ✅ pip 重装 |
| `web/` | **网页复刻版成品** | 人工维护 |
| `web/vendor/` | pixi 7.4.2 + pixi-spine 4.0.6 + Preact 10.29.8 / hooks（MIT）+ htm 3.1.1（Apache-2.0）；Preact/htm 为经典 UMD 脚本，无构建；sql.js 已随 browser 模式删除 | ✅ 从 `arknights-faction-battle` / npm 复制 |
| `tools/` | 全部脚本 | 人工维护 |
| `server/` | hosted API v1 原型（P6；不接正式存档） | 人工维护 |
| `deploy/` | Linux/Caddy/systemd 与备份恢复模板 | 人工维护 |
| `reverse-kit/` | 可复现生成链、manifest/evidence 门禁 | 人工维护 |
| `resource-manifest.json` | 运行时资源 path/hash 清单（不含素材字节） | 人工维护 |
| `docs/` | 文档 | 人工维护 |

## 3. 改动前必读

1. **不要动 `source/`**
2. **开源仓库不提交游戏资源**：`source/`、`unpacked/`、`reverse/`、`assets/`、`saves/`、`web/assets/`、`web/data/spine.js`、`docs/shots/` 都在 `.gitignore` 中；事件/天赋/礼物/对话文字（`data/`、`web/data/*.js`，spine 除外）允许提交。提交前跑 `python tools/repo_guard.py --staged`，资源用 `tools/restore_assets.py` 从 APK 或 relay 恢复，详见 `docs/OPEN-SOURCE-ASSETS.md`
3. **不要动 `web/data/*.js`**——它们由脚本生成，改脚本再重跑：
   - `web/data/magic.js` / `xiuxian.js` / `talents.js` / `worlds.js` ← `tools/build_web_data.py`（读 `content/worlds/*.json` + overlay）
   - `web/data/meta-data.js` ← `tools/build_web_meta.py`
   - `web/data/spine.js` ← `tools/build_web_spine.py`
4. **网页版保持经典脚本 + IIFE（无构建、无 ESM）**：本地入口已从 `file://` 双击改为 `start-local` 一键启动（ADR-0109），但仍不使用打包器/ES module，直接由 `serve.py` / Caddy 静态托管；`web/*.js` 新增文件继续用经典脚本 + IIFE。`web/index.html` 中本地 JS/CSS 引用统一带 `?v=YYYYMMDD-N`（当前 `20261227-11`）；改动这些脚本/样式后必须同步 bump 全部 `?v=`，否则浏览器 HTTP 缓存可能继续执行旧代码（SW 不缓存应用 JS/CSS）
   - hosted 的写请求要过三道服务端闸：Origin/Referer 在允许集内（`ORIGIN_DENIED`）、凭证有效、
     且凭证是 cookie 时带匹配的 `X-CSRF-Token`（`CSRF_FAILED`）；`Content-Type` 必须是
     `application/json`（`CONTENT_TYPE_DENIED`，`/save/import/preview` 的存档二进制体除外）。
      `RemoteSqliteStore` 已自动带这些，新增请求别绕开它自己 `fetch`
    - 默认 `--allow-origin '*'` 下，`file://` / `null` 的 credentialed 回显**只在 `Host` 是回环地址时**成立
      （ADR-0059）；回环判定要求点分四段 IPv4 或 `localhost` / `::1`，别写回 `startswith('127.')`，
      那会让 `127.example.com` 变成「可信本机」。公网部署仍要显式白名单
    - 登录失败按 `(账号, IP)` 指数退避锁定（`--login-lock-threshold` 5 / `--login-lock-base` 30 /
      `--login-lock-max` 3600，ADR-0059）：锁检查必须在 Argon2 之前，锁定期内的响应必须与「密码错」同形
      （统一 `AUTH_INVALID`、不给 `retryAfter`），未知账号与停用账号同样计数。改成「只按 IP 计数」或
      「返回 locked 状态码」都会把账号枚举重新打开
   - 入口只加载 `web/core/engine/` + `web/core/meta/`（`web/engine.js` / `web/meta.js` 旧副本已删除，ADR-0062）；改玩法逻辑只改 core 两处，并更新 `test_core_equivalence.mjs` 的行为摘要；引擎机制接口（ADR-0112）见 `docs/ENGINE-MECHANICS.md`，默认 `base` 机制行为/digest 不得改变
   - 应用入口 `web/app.js` 只做装配，屏幕/渲染/事件在 `web/app/{ui,play,meta-ui}.js`；run checkpoint 的唯一调度者是 `web/app/checkpoint-coordinator.js`（run 全后端 eager，profile/plugin 按后端 0/400ms debounce）
   - `window.Store` 现在是 **StoreCompat facade**，底层只有两个 v6 `StorePort`：`LocalSqliteStore`（本地 `serve.py` 同源 RPC）与 `RemoteSqliteStore`（hosted API）；事件投票通过 `web/app/event-votes.js`（`window.EventVotes`）调用 `Store.getEventStats(world, ids)` / `Store.setEventVote(world, eventId, value)`；改存储路径要同时看 `web/runtime/runtime-boot.js`、`web/compat/store-compat.js`、`web/adapters/store/*`。`StoreCompatAdapter` 的 `suspended` 仅用于 remote 无会话提示时阻止初始化期间的 `Meta.save()`/插件恢复自动打开 store（避免 401 探测），登录后重载页面解除
   - **v1/v4/browser 存储文件/迁移已删除（ADR-0106 / ADR-0107 / ADR-0109）**：`web/store.js`、`web/store-mode.js`、`web/compat/legacy-store-port.js`、`web/compat/dual-write-store-port.js`、`web/compat/fallback-store-port.js`、`web/adapters/store/browser-sqlite-store.js`、`sqlite-core.js`、`schema-v6.js`、`web/vendor/sql.js/`、`db/schema.sql`、`db/schema-v4.sql`、`tools/migrate_v3_v4.py`、`tools/test_migrate_v4_v5.*`、`tools/test_browser_entry.mjs`、`tools/e2e_browser.mjs`、`tools/test_fallback_mode.mjs` 均已删除；v4 及更早库直接拒绝（`MIGRATION_REQUIRED`）；不要再把旧迁移/双写/浏览器离线逻辑加回来
   - 当前入口：本地一键启动固定 `local`（`LocalSqliteStore`，同源 RPC）；服务器模式（`?store=remote` 或非回环 http(s) 裸入口自动判定）用 `RemoteSqliteStore` + 登录浮层；local/remote 打开失败不回退，local 显示可重试 `#boot-error` 层，remote 未登录停在上层登录浮层（不写本地 guest 存档）
   - **v6 数据库（`db/schema-v6.sql`）**：`save_state.data_json` 存 `{profile, activeRun, awardRain, pluginState}` 一份 JSON，`lives` / `life_events` 保留关系表，`event_votes` / `event_stats` 存投票与聚合增量；hosted 额外维护 `AUTH_SCHEMA` 认证表，`server/api_v1.py` 与本地共用 schema-v6；备份/恢复脚本校验 `schema_version=6`；导入接受 v6 bundle 或 v5 bundle（自动迁到 v6），不支持 v4 及更早
   - **事件投票（ADR-0108）**：`profile.eventVotes` 已从 `Meta.data` / profile JSON 删除；本地/浏览器 `voter_key='profile:<profileId>'`，hosted 为 `ip:<sha256(规范化IP)>`，hosted `event_votes` 主键实现每设备（IP）每事件一票；`event_stats` 是全局聚合增量，展示=静态基数+delta。hosted 端 `--trusted-proxy` 内的反代才可提供 `X-Forwarded-For`（仅投票 voter key 使用，鉴权/限流/allowlist 仍看 TCP peer）；`deploy/isekai-api.service` 已带 `--trusted-proxy 127.0.0.1/32,::1/128` 配合 Caddy。投票不 bump profile revision；hosted export bundle 不含全局投票/统计
- 插件/扩展正式入口是 `web/extensions/panel.js`（脚本在 `index.html` 的 runtime-boot 之后、app.js 之前）：右上角「扩展」面板，导入 v2 ZIP、权限确认、启用/禁用/版本切换/卸载；库为独立 IndexedDB `isekai-plugin-library-v2`（`web/extensions/library.js`），目录为 `web/extensions/directory.js`。M3/M4 起已启用的 runtime 与 declarative 插件世界均可启动/续玩：`web/app/play.js` 经 `IsekaiWorldLaunchService` 按目录条目 kind/runtimeKind 构造运行时；declarative 无 JS 包由宿主校验 JSON 后交给 iframe 内 SDK 通用事件运行时，不加载作者脚本也不进入 `WORLD_DATA`。沙箱 iframe 只允许 `sandbox="allow-scripts"`（opaque origin），宿主从不 eval/import 插件代码；WRP 消息逐条过 `web/extensions/protocol.js`（source/nonce/channel/schema/字节上限/速率/超时/checkpoint 背压）；custom 舞台 `#screen-plugin-world` 的返回/放弃/通知/确认对话框由宿主渲染且永远在 iframe 之上；`run.checkpoint`/`run.finish` 只有宿主落盘成功才 ack，失败保留 run；插件只能拿到 manifest 声明且用户授权的宿主服务（storage/network/notify/read:session 摘要），**不得**接触 `web/ai/`、宿主 Cookie/Token/DOM/Store。**M5 起** `web/extensions/slot-host.js` 把 `ui/*.html` 作为独立 opaque-origin iframe 挂进 `home.panel`/`world.afterList`/`play.sidebar`/`death.afterSummary`，需要 `ui:slots` 授权，失败只降级该槽位；世界与槽位都有 2s×3 次心跳（`runtime.ping/pong`，缺失 → `RUNTIME_CRASHED`/重建入口，不删 run）；启用态切换版本不得绕过新增权限的重新授权，卸载导致自动降级到缺权限版本时自动禁用。
   - hosted：限速与登录失败锁定已持久化到 SQLite（同主机同库共享，非多节点分布式；ADR-0064）；`/auth/refresh` 带 CSRF 才完整旋转，无 token 只换 access；可选 `--ip-allowlist` / `--bind`
   - 浏览器测试统一用 `tools/lib/test-local-store.mjs` 启动临时 `store_server.py`，以 `file://` + `?localBase=...` 走真实 local 模式（或 `serve.py` HTTP）；不再使用 `?store=browser` / IndexedDB 测试夹具；新测试不要读取/写入 `isekai.meta.v1` / `isekai.run.v1` 作为存档，也不要依赖 `isekai-wasm-v2`
   - 内置 Python 运行库的版本/摘要只改 `vendor/python/runtime-manifest.json` 与对应压缩包，并同步 `tools/embedded-python.ps1`/`.sh` 中引用的 id/sha256；`python tools/test_embedded_python.py` 会在当前平台实际解压并 import sqlite3/argon2 验证
5. 所有 Python 脚本都做了 **Python 3.8 兼容**（`functools.cache` polyfill）和**私有 Pillow 注入**，新增脚本请照抄文件头的兼容块
6. **灵元 ＝ 未使用经验**，是同一个字段（原版 `PlayerSaveData.unExperience`，偏移 0x24）。
   `Meta.data` 里**没有 `currency`**，SQLite 里也**没有 `currency` 列**。别再把它拆成两个值，证据见 `docs/SAVE-FORMAT.md §3`
7. **Spine 的加载方式别改回 URL**：`file://` 测试钩子下 fetch 被拦，`web/spine.js` 是自己接管
   fetch 适配器 + 手工建 TextureAtlas + `<img>` 载贴图的，改成 `PIXI.Assets.load('xxx.json')` 会在 `file://`/测试夹具下挂
8. **加普通存档字段（profile/activeRun/awardRain/pluginState 内）只改核心逻辑**：`core/meta/meta-core.js` 的 `blank()` / `normalize()` 与对应 UI；v6 把它们整体存进 `save_state.data_json`，不需要改 SQLite 列、不需要 `ALTER TABLE`、不需要改 Python 字段映射或 `StoreCompat` 白名单。若改的是 `lives` / `life_events` / `event_votes` / `event_stats` / hosted 认证表等关系结构，则改 `db/schema-v6.sql`，并同步 `store_server.py`、`api_v1.py`、备份/恢复校验与迁移夹具（已无 JS `sqlite-core`/内嵌 schema）
9. **进行中的一世是 `save_state.data_json.activeRun`**（v6 `snapshot.activeRun`），不再是单独 `run_save` 表或 `isekai.run.v1`；整包运行态由 `core/engine/engine-core.js` 的 `Session.toRunState()`/`restoreRunState()` 负责（`app/run-state.js` 的 `buildRun/restoreSession` 只是委托，`lifeRecord` 仍在 app 侧）；`Session.mechanicsState` 必须可 JSON 序列化，非空时随 `activeRun.extras.mechanicsState` 持久化（空则省略，旧 run 无该字段兼容）。改它要同时看 `toSaveData()/restore()`/`app/play.js` 的 run checkpoint 与 `web/adapters/store/local-sqlite-store.js`
10. **内容型新世界（ADR-0111）**：新增内容世界只在 `content/worlds/` 加 manifest、在 `content/events/`（overlay/原始数组）与可选 `content/talents/` 加数据，然后运行 `python tools/build_web_data.py data web/data`；不要改 `web/data/worlds.js` 手写、不要改 `index.html`/`app.js`/`play.js` 硬编码世界列表，也不要在 `content/worlds/` 里混放 overlay。世界 id 仅小写字母/数字/`_`/`-`；`store_server.py`/hosted 已按同一语法校验。详见 `docs/CONTENT-WORLDS.md`；新世界制作规范、流程与测试清单见 `docs/NEW-WORLD-AUTHORING-GUIDE.md`。通用辅助审查用 `node tools/audit_world.mjs --world <id> --json`（任意 `content/worlds/<id>.json`；世界专属断言放 `tools/audit-profiles/<id>.mjs` 并自动发现，新世界复制 `tools/audit-profiles/_template.mjs`；无 profile 文件时回退通用默认 profile 并报 `PROFILE_GENERIC_FALLBACK`(P2)；命名策略场景在 profile `sim.scenarios` 声明，用 `--scenario <name>` 运行；魔幻专属检查只在 magic profile 生效）。
11. **引擎 E1 机制接口（ADR-0112）**：`engine-core.js` 的 `base` 机制不可替换，默认世界不声明 `mechanics` 时路径/`EXPECTED_ENGINE_DIGEST` 不得改变；新钩子只能经 `registerMechanics` / `World payload.mechanics` 挂载，世界包 `mechanics` 只允许 `{id, config?}` 或 id 字符串（钩子是 JS，构建不写钩子）。详见 `docs/ENGINE-MECHANICS.md`。
12. **引擎 E2 数据驱动属性/资源/HUD（ADR-0113）**：世界包可选 `attributes/resources/property/hud`，事件可选 `effects/resourceEffects/gates/resourceGates`（紧凑行 45..48 列仅在事件含扩展字段时追加，历史事件必须保持 45 列）；属性/资源 key 规则 `^[a-z][a-z0-9_]{0,31}$`、资源不能与属性重名；`payload.attributes` 优先于 `mechanics.attrs`。页面（play.js/attrs-screen/play-screen）不得再硬编码八维或四维属性，新增逻辑一律读 `world.attributes/resources/property/hud` 与 `session.attrDefs/resourceDefs`；无自定义字段的世界必须保持原版 DOM（四维行 key `powerAtt/wisdomAtt/physiqueAtt/familyAtt`、8 个 `cell attr-<key>`）与存档 14 字段不变。详见 `docs/ENGINE-ATTRIBUTES.md`。
13. **引擎 E3 机制脚本（ADR-0114）**：世界包 `mechanics.script` 只能是 `^mechanics/[a-z0-9][a-z0-9_-]{0,63}\.js$`（文件在 `web/mechanics/`），`minVersion` 正整数；加载器 `web/core/engine/mechanics-loader.js` 在 `new World` 前按白名单 `<script src>` 加载并校验注册 id/版本，`tools/simulate.mjs` 同步加载。机制脚本是可信一方代码（页面全局权限），不要把它接进插件 sandbox 通道，也不要在页面/工具里绕过白名单加载任意 URL/eval 内容 JSON。详见 `docs/ENGINE-SCRIPTS.md`。
14. **旧插件 E4 声明式 EventPack（ADR-0115，已被 ADR-0125 整体退役）**：旧 `web/plugins/*`、`eventpack.set/clear`、`packsReady`、`plugin_state` 插件记录、`isekai-plugin-sources` 源码库和旧测试均已删除/不再读写，不兼容、不迁移、不双轨；历史说明只留在 `docs/archive/PLUGIN-EVENTPACK.md`。`content:events` 仅保留权限枚举位，不授予任何旧通道。**新平台不得重新引入旧 EventPack、旧 manifest、旧插件存储或旧测试**；第三方世界/界面一律走 `web/extensions/` 的 v2 沙箱世界与 UI Slot。
15. **事件设计器（ADR-0116/0117）**：独立 `web/designer.html` + `designer-core.js`（纯逻辑，fast 可测）+ `designer.js` + `designer.css`；继续经典脚本 + IIFE、无构建/无 ESM/无外部 CDN。基线数据必须走 `IsekaiContent.rawPayload(worldId)`（不带插件注入）、不修改原始 payload；导出 overlay 必须是 `isekai-events-overlay` v1（新增事件 id 用内容保留段 9,000,000+），必须能被 `build_web_data.py` 接受。本地主界面 `#btn-designer` 免 Key 直达；服务器模式（非 loopback / `?store=remote` / `?hosted=1`）必须经 `POST /api/v1/admin/designer/verify` 校验管理员 Key（服务端 `ISEKAI_DESIGNER_KEY` / `--designer-key`，常量时间比较、未配置 503、错误 403、Origin 检查与限流），Key 只存 sessionStorage，不得写入 localStorage/存档/日志。减负/AI 约定（ADR-0117）：事件库必须按 `years` 分组折叠且默认只展开一个年龄组、组内默认 ≤8 条并可「显示更多」；检查器细节字段放折叠 `<details class="d-fold">` 按需展开；`weight<1` 归类为 `info` 不算问题/节点告警；AI 助手是 `designer-core.js` 纯本地解析（`parseAiSearch/aiSearchEvents/planAiEvent`），不联网、不直接写库，AI 添加必须先草稿预览再确认且进撤销历史，不得绕过 overlay/构建校验。详见 `docs/EVENT-DESIGNER.md`。
16. **引擎扩展基础（ADR-0122）**：事件紧凑行 schema 在 `engine-core.js` 的 `F`、`tools/build_web_data.py` 的 `FIELDS/EXTRA_EVENT_FIELDS`、`web/designer-core.js` 三处必须一致（旧八维 key 同理；旧 `web/plugins/event-pack.js` 已随 ADR-0125 M2 删除）；`tools/schema_consistency.mjs` 由 `test_core_equivalence.mjs` 调用自动比对，加列要同步三处并跑 `node tools/test_core_equivalence.mjs`。`Rec.row` 是构造后只读快照（解析字段构造时缓存），测试/插件需要不同数据必须重建 `World`，不要直接改 `row`。机制脚本在 `web/mechanics/` 白名单内由 `IsekaiMechanicsLoader` 加载，`tools/simulate.mjs` 复用同一 loader 的 `scriptForPayload/isValidScriptPath/verifyRegistered`，不要再复制校验逻辑。


## 4. 跑测试

```powershell
cd D:\dshWork\isekai-rebirth-simulator-web
node tools/check.mjs --json     # fast 总门禁（选中 47 步：42 pass / 5 skip）
node tools/check.mjs --all --json  # 全量门禁（选中 74 步：69 pass / 5 skip，含浏览器/hosted、magic-audit-full 与 world-audit-full）
node tools/simulate.mjs 60      # 引擎无头模拟（不需要浏览器）
node tools/audit_world.mjs --world magic --json   # 通用内容世界辅助审查 v4（schema isekai-world-audit-report；magic profile 由 tools/audit-profiles/magic.mjs 自动发现；--full 核对静态 87 + 实测 429 项 POWER 声明并登记底本遗留白名单，含无分隔符括号/重复标点基线与底本正权重不可达事件）
node tools/audit_world.mjs --world xiuxian --json # 通用审查跑修仙世界（fast gate 步骤 world-audit-xiuxian；不套用魔幻专属规则）
node tools/audit_world.mjs --world city --json    # 非可玩世界输出 WORLD_NO_EVENTS(P2) 并退出 0
node tools/audit_world.mjs --world magic --scenario contract200 --json  # 命名策略场景（通用含 natural/noschool；魔幻另含 contract200/firestone-found/firestone-absorb；默认仍是 natural；POWER 的 target1-500 是仅用于声明核对的 claim-only 场景，不暴露为 --scenario）
node tools/test_audit_world.mjs                   # 通用审查自测（magic/xiuxian/city + 命名场景 + profile 模板/自动发现/无 profile 回退 + 临时 demo 世界 E2/E3/重建漂移；fast gate 步骤 world-audit-selftest；--full 为 full gate 步骤 world-audit-full）
node tools/audit_magic_world.mjs  # 魔幻世界辅助审查 v3 兼容包装（fast gate 步骤 magic-audit，fast 模式 60 种子；仅 P0 阻断，--strict 阻断 P1；JSON 顶层/options 契约不变）
node tools/audit_magic_world.mjs --full --json  # 重型魔幻审查（1000 自然 + 500 无主修种子 + POWER 实测声明核对；full gate 步骤 magic-audit-full）
node tools/test_audit_magic_world.mjs  # 魔幻世界辅助审查工具自测（schema/退出码/夹具反例；fast gate 步骤 magic-audit-selftest）
node tools/test_audit_sim_rs.mjs  # 可选 Rust 高吞吐模拟器差分测试（tools/audit-sim-rs/，纯 std；--world magic|xiuxian 等基础机制世界 + --profile magic|xiuxian|generic + --scenario 命名场景；构建+cargo test+与 Node 引擎/通用审查 v4 逐种子对拍（含 overlayAdds 计数/minroll extras）；fast gate 步骤 magic-audit-sim-rs；缺 cargo 显式 SKIP，有 cargo 时失败即失败；引擎语义/统一口径变更须同步 Node+Rust+fixtures，用 --update-fixtures 重新生成夹具）
cd tools\audit-sim-rs; cargo test --release  # Rust 单测 + fixtures/<world>/*.json 离线校验（测试/质检工具链，非逆向工具；详见 tools/audit-sim-rs/README.md）
node tools/e2e.mjs xiuxian      # 主流程（Chrome 真实点击）
node tools/e2e_meta.mjs         # 灵魂强化 + 灵魂羁绊
node tools/e2e_gift.mjs         # 礼包码
node tools/contract-check.mjs --all   # v2 契约门禁（依赖在 _tmp/contract-check）
node tools/test_store_compat.mjs       # StorePort 兼容层（已接入入口）
node tools/test_store_ports.mjs        # Local StorePort 适配器（临时 store_server）
node tools/test_runtime.mjs            # Runtime/Coordinator（已接入入口）
node tools/test_store_default.mjs      # 存储默认值解析器（无需浏览器，fast gate）
python tools/test_embedded_python.py   # 内置 Windows/Linux Python 运行库校验 + 当前平台解压/import（fast gate）
node tools/test_local_entry.mjs        # local 一键入口：persist/刷新 + 断连错误层（无 fallback）
node tools/e2e_local.mjs               # local store server：真实 Chrome 走完一生
node tools/test_remote_entry.mjs       # remote hosted：登录/绑定/导入/写入
python tools/test_hosted_policy.py     # hosted 策略纯逻辑单测：Origin 回显、cookie 推导、登录锁定、字段拒绝（fast gate）
python tools/test_ai_policy.py         # AI 边界纯逻辑单测：凭证/拒绝矩阵/配额/replay/plan（fast gate，ADR-0060）
node tools/test_ai_service.mjs         # web/ai/ai-service.js 客户端门面测试（假 fetch，fast gate）
python tools/test_backup_restore.py    # hosted SQLite 备份/恢复
python tools/test_resource_guard.py    # 开源资源守卫/relay/APK dry-run
node tools/test_resource_chain.mjs     # 浏览器 local→relay→server→placeholder
node tools/test_resource_cache_protocols.mjs # http/https 缓存持久化
python tools/test_reverse_kit.py       # reverse-kit 生成数据复现门禁
python tools/test_pipeline_executor.py # reverse-kit stage executor
python tools/test_reverse_evidence.py  # reverse-kit evidence
python tools/test_claims.py           # reverse-kit claim registry
python tools/test_method_evidence.py  # reverse-kit method VA/offset
node tools/test_check.mjs           # 总门禁自测（source/ 缺失时跳过 APK 哈希断言并验证反向步骤显式 skip）
node tools/check.mjs                # 默认 fast 总门禁
node tools/check.mjs --all          # 全量门禁（含浏览器/hosted）
node tools/test_core_equivalence.mjs   # engine+meta 行为摘要
node tools/test_engine_mechanics.mjs    # 引擎 E1 Mechanics 注册表与钩子
node tools/test_engine_attributes.mjs   # 引擎 E2 属性/资源/HUD/事件通用字段
node tools/test_mechanics_script.mjs      # 引擎 E3 机制脚本加载/白名单/版本校验
node tools/test_extension_contracts.mjs   # ADR-0125 M0：v2 manifest/package/world-entry/WRP/StateView/plugin-run 契约正反例与常量一致性
node tools/test_m0_baseline.mjs           # ADR-0125 M0：核心事件流 digest、旧核心 run 恢复、标准 UI DOM/文案护栏
node tools/test_local_core_runtime.mjs    # ADR-0125 M1：LocalCoreRuntime 与 Session 逐步一致性/恢复/错误/schema
node tools/test_sdk_kernel.mjs            # ADR-0125 M1：SDK 同源内核 bundle 未过期 + 隔离 VM 实跑（改内核固定四文件后先跑 node tools/build_sdk_kernel.mjs）
node tools/test_plugin_package_library.mjs  # ADR-0125 M2：ZIP/包/manifest + PluginLibrary/scope/权限/storage/版本 + WorldDirectory（fast）
node tools/test_extensions_browser.mjs      # ADR-0125 M2 浏览器 E2E：面板导入/权限确认/世界卡/刷新持久化/坏包/禁用卸载/续玩提示（full）
node tools/test_plugin_world_runtime.mjs    # ADR-0125 M3：WRP/SandboxWorldRuntime/SDK alpha VM 环回、示例与权限门（fast）
node tools/test_plugin_world_browser.mjs    # ADR-0125 M3：examples 插件世界启动/游玩/刷新续玩/结算/禁用卸载重装 Chrome E2E（full）
node tools/test_declarative_world.mjs       # ADR-0125 M4：声明式 ZIP/世界语义/SDK event flow/checkpoint restore（fast）
node tools/test_declarative_world_browser.mjs # ADR-0125 M4：无 JS示例包真实 Chrome安装启用、标准 setup/play/resume/life record（full）
node tools/test_slot_host.mjs               # ADR-0125 M5：UI slots/心跳崩溃/网络重定向拒绝/升级回滚权限矩阵（fast）
node tools/test_plugin_world_browser.mjs     # 另含 M5：home.panel 槽位真实显示、opaque-origin 隔离、宿主面板遮挡与撤销 ui:slots（full）
node tools/test_designer_core.mjs         # 事件设计器核心（overlay/lint/布局/预览）
node tools/test_app_flow.mjs           # run 序列化/恢复/人生流水
node tools/test_app_boot.mjs           # 启动/存档探测
node tools/test_save_transfer.mjs      # SQLite 存档导入/导出参数
node tools/test_api_v1.mjs             # hosted API v1（游客绑定）
node tools/test_remote_store.mjs       # RemoteSqliteStore + hosted API
node tools/test_hosted_browser.mjs     # 真实浏览器 + hosted API E2E
node tools/test_export_import.mjs      # hosted 按用户 export/import
node tools/test_hosted_votes.mjs       # hosted 跨用户投票统计 + 每 IP 一票 + XFF 信任边界
python tools/test_deploy_templates.py  # 部署模板静态检查 + 健康巡检单测（fast gate）
```

`e2e*.mjs` / 浏览器测试依赖 `puppeteer-core`，它装在 **`D:\dshWork\_tmp\e2e`**（不在项目内）。
如果 `_tmp` 被清空，按 `docs/TESTING.md §1.1` 重装全部测试依赖（puppeteer-core、fake-indexeddb、ajv、argon2-cffi）：

```powershell
mkdir D:\dshWork\_tmp\e2e; cd D:\dshWork\_tmp\e2e
npm init -y; npm install puppeteer-core
```

## 5. 已知偏差（别当成 bug）

| 项 | 现状 |
|---|---|
| 存档载体 | 原版三个文件（`PlayerData.dat`/`friendship_save.json`/`isekai_save.json`，都是 JSON）；网页版只有两种模式：本地 `LocalSqliteStore`（`serve.py` 同源 RPC，SQLite 文件）与服务器 `RemoteSqliteStore`（hosted SQLite）；`save_state.data_json` + 关系型 `lives`/`life_events`/`event_votes`/`event_stats`；browser/IndexedDB、v1 localStorage 与 v4 已废弃 |
| 经验/灵元来源 | 提供的 0.1.0 APK：`finish_life`/`show_end` 不直接发经验雨，`localAwardNumber` 只有调试入口写（`debug_trigger_rain` 20–29 颗）；正式版 1.0+ 每局结算回馈灵元，1.5.9 还有广告三倍与机缘气泡（ADR-0133 §26）。网页版核心世界按 `Meta.lifeReward(eventsPlayed)=eventsPlayed` 随 `recordLife` 入账 `unExperience`，并把同一数值写入 `life.expGain`，死亡页显示；经验雨仍不自动创建，逐球收集/调试能力保留（ADR-0071/0073/0101）。插件世界不套用核心奖励（`expGain=0`）。 |
| 天赋数值字段 | 原版 `TalentData` 虽有八维字段，但当前 native 开局调用链只注册天赋 id，未发现消费；网页端现按 id 处理，不再直接加属性 |
| 天赋 89–93 | ✅ 已接：`apply_talents` 阈值 5/15/20（SR）与 5/15（SSR），开局并进本局天赋 id 列表 |
| 属性变化文案 | 结构与反汇编一致（`属性 力量+3，魅力-1`），前缀/分隔符两个字面量未静态解析 |
| 中途续玩 | ✅ 已做；注意原版 `save_system.save` **从没被调用过**，网页版是按 `restore` 语义接的 |
| 都市世界 | 原版自身「游玩页面待接入」，网页版同样禁用 |

完整清单见 `docs/REVERSE.md §6`。

## 6. 版权

素材版权归原作者（aogenai）。本目录仅本地研究用途，**不对外分发、不提交任何仓库**。
