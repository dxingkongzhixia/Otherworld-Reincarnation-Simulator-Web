# 测试与门禁（2026-12-18 口径）

> 当前架构：**local 一键启动 + remote 服务器两模式**、**v6 单一 Schema**（ADR-0108 / ADR-0109）。browser/IndexedDB、v1/v4 存档与旧测试（`test_browser_entry` / `e2e_browser` / `test_fallback_mode` / `e2e_v4` / `e2e_run` / `e2e_award` / `e2e_media` 等）已删除，不要按它们写新测试。
>
> 所有门禁入口是 `tools/check.mjs`；默认（fast）31 步，`--all` 54 步。
> 2026-12-18 本机实测：`node tools/check.mjs --json` **31/31 PASS**，`node tools/check.mjs --all --json` **54/54 PASS**（`ok=true`，约 2 分 20 秒，需要完整资源与下表的 `_tmp` 依赖）。

## 1. 运行方式

```powershell
node tools/check.mjs --json                 # fast gate（31 步）
node tools/check.mjs --all --json           # 全量门禁（54 步，含 Chrome 浏览器 / hosted API）
node tools/check.mjs --only <step-id>       # 只跑某一项（可重复 --only）
node tools/check.mjs --category browser     # 或 --contracts/--logic/--storage/--api/--plugins/--reverse/--browser/--ops
node tools/check.mjs --all --dry-run        # 只列出会跑的步骤
node tools/test_check.mjs                   # check.mjs 自身回归
```

- JSON 报告写到 stdout，同时落 `_tmp/check/<runId>/report.json`（已 gitignore）。
- 用 PowerShell `>` 重定向时注意 Windows PowerShell 5.1 默认写 UTF-16；推荐 `node tools/check.mjs --json > report.json` 后按 UTF-8 读，或直接看 `_tmp/check/` 下的 `report.json`。在本机用 `cmd /c "node tools\check.mjs --json > file.json"` 可得到 UTF-8。
- 单步脚本也可直接 `node tools\<test>.mjs` / `python tools\<test>.py` 运行。

### 1.1 依赖位置（不进仓库）

`tools/paths.mjs` 统一解析路径，可用环境变量覆盖：

| 变量 | 默认 | 用途 |
|---|---|---|
| `ISEKAI_DEPS_ROOT` | `<repo>/../_tmp`（CI 为 `<workspace>/_ci_deps`） | 依赖根 |
| `E2E_DEPS` | `%ISEKAI_DEPS_ROOT%/e2e` | `puppeteer-core` |
| `STORE_DEPS`（别名 `SQL_DEPS`） | `%ISEKAI_DEPS_ROOT%/sqlite-wasm-validation` | 只需 `fake-indexeddb@6`，供 `test_plugin_source.mjs` 使用（sql.js 已无消费者） |
| `CONTRACT_DEPS` | `%ISEKAI_DEPS_ROOT%/contract-check` | `ajv@8` + `ajv-formats@3` |
| `API_LIBS` | `%ISEKAI_DEPS_ROOT%/api-v1/pylibs` | `argon2-cffi`（hosted API 测试） |
| `CHROME_PATH` | 自动探测 `C:\Program Files\Google\Chrome\Application\chrome.exe` 等 | 浏览器测试 |

缺依赖时对应非 fast 步骤会被标记为 `skip`（不是 `fail`）；fast 步骤缺失依赖会直接失败。重装示例（PowerShell）：

```powershell
mkdir D:\dshWork\_tmp\e2e; cd D:\dshWork\_tmp\e2e
npm init -y; npm install puppeteer-core

mkdir D:\dshWork\_tmp\sqlite-wasm-validation; cd D:\dshWork\_tmp\sqlite-wasm-validation
npm init -y; npm install fake-indexeddb@6

mkdir D:\dshWork\_tmp\contract-check; cd D:\dshWork\_tmp\contract-check
npm init -y; npm install ajv@8.20.0 ajv-formats@3.0.1

python -m pip install --target D:\dshWork\_tmp\api-v1\pylibs -r server\requirements.txt
```

- Chrome 默认 `C:\Program Files\Google\Chrome\Application\chrome.exe`（可用 `CHROME_PATH` 覆盖）。
- Python 脚本兼容 Python 3.8+；`vendor/pylibs` 是私有 Pillow 10.4（工具脚本自动注入）。
- 浏览器测试不再使用 browser 模式：统一经 `tools/lib/test-local-store.mjs` 起临时 `store_server.py`，页面用 `file://` + `?localBase=...` 测试钩子走真实 local 存储栈，或由测试直接起 `serve.py`（HTTP）。hosted 测试起 `server/api_v1.py` + `PYTHONPATH=API_LIBS`。

### 1.2 测试钩子（仅测试用，不是产品入口）

- `?localBase=http://127.0.0.1:<port>`：`file://` 或 HTTP 页面把 `LocalSqliteStore` 指向临时 `store_server.py`。
- `?store=remote&remoteBase=http://127.0.0.1:<port>/api/v1`：hosted 测试夹具（CORS 回环兼容保留）。
- `?intro=0` 跳过启动流程、`?intro=1` 强制启动流程、`webdriver` 默认跳过。
- `?fast=1` 跳过 0.4s 推进闸门、WorldCutTo、加速经验雨/对话隐藏等（不改变动画数值测试本身）。
- 真实产品入口：`start-local.bat`/`start-local.sh` → `http://127.0.0.1:8787/`（local）；`?store=remote`（remote）。直接 `file://` 无测试钩子时显示 `#file-blocked` 静态指引。

## 2. 步骤总表（`tools/check.mjs` STEPS）

### 2.1 fast gate（31 步）

| id | 命令 | 覆盖内容 |
|---|---|---|
| `contracts` | `node tools/contract-check.mjs --all` | JSON Schema 契约：发现、语法、meta、`$ref`、valid/invalid 样例、业务规则（敏感字段/AI 不进存档等） |
| `simulate` | `node tools/simulate.mjs 60` | 无头模拟 60×2 世：不崩溃、不死循环、事件覆盖、寿命分布、异常=0 |
| `core-equivalence` | `node tools/test_core_equivalence.mjs` | `engine-core` / `meta-core` 行为摘要自检（固定 digest；有意改核心行为需更新摘要并写 ADR） |
| `app-boot` | `node tools/test_app_boot.mjs` | `AppBoot.bootPersistence` 启动/存档探测、失败返回 `ok:false + error` |
| `app-flow` | `node tools/test_app_flow.mjs` | `run-state` 序列化/恢复/人生流水、run checkpoint/清 run 顺序 |
| `restoration-m1` | `node tools/test_restoration_m1.mjs` | 天赋 10 抽/重抽/3 选、属性 20 点、`enter_life` 重置等 M1 规则 |
| `restoration-m2` | `node tools/test_restoration_m2.mjs` | 事件引擎门槛/权重/jump/choice/分支/真实数据异常边界 |
| `restoration-bond` | `node tools/test_restoration_bond.mjs` | 羁绊升级/礼物/每日重置/礼包码/随机世界/心形里程碑 |
| `restoration-m3` | `node tools/test_restoration_m3.mjs` | 经验雨球数/球值/计时/原子入账、强化升级曲线、吸收/飞行数值 |
| `m4-ui` | `python tools/test_m4_ui.py` | `docs/UI-SPEC.md` 与映射一致、157 张贴图/字体/204 条 manifest、Preact/htm vendor 与组件接线、WorldCutTo/Outline/audio 静态断言 |
| `save-transfer` | `node tools/test_save_transfer.mjs` | 存档包导出/导入参数、16 MiB 上限、preview |
| `store-default` | `node tools/test_store_default.mjs` | 模式解析只剩 `local`（默认）/`remote`（`?store=remote`），旧值回落 local |
| `store-compat` | `node tools/test_store_compat.mjs` | `StoreCompat` facade：队列/合并写/冲突/事件投票参数转换/导入导出/插件状态/失败重试 |
| `store-runtime` | `node tools/test_runtime.mjs` | Runtime + Coordinator + 临时 `store_server.py`：run eager、profile/plugin 400ms debounce、pagehide/visibilitychange、`critical` endLife |
| `store-ports` | `node tools/test_store_ports.mjs` | `LocalSqliteStore`（临时 `store_server.py`）+ v6 事件投票 CRUD/幂等/取消、导出导入、v5→v6 迁移 |
| `embedded-python` | `python tools/test_embedded_python.py` | 内置 Windows/Linux 运行库 manifest 校验、压缩包完整性/内容、启动脚本/CI 接线；当前平台真实解压并 import `sqlite3`/`argon2`（Windows 还验证 `start-local.bat` 强制内置路径） |
| `plugin-manifest` | `node tools/test_plugin_manifest.mjs` | 插件 manifest 字段/权限/网络域名校验 |
| `plugin-manager` | `node tools/test_plugin_manager.mjs` | 插件安装/启用/禁用/卸载/restore/autoResume/文件错误 |
| `plugin-source` | `node tools/test_plugin_source.mjs` | 插件源码 IndexedDB 存储（`fake-indexeddb`） |
| `ai-policy` | `python tools/test_ai_policy.py` | AI 边界纯逻辑：origin 规则、能力描述、请求拒绝矩阵、凭证擦除、配额/replay、出站计划 |
| `ai-service` | `node tools/test_ai_service.mjs` | `web/ai/ai-service.js` 客户端门面（假 fetch） |
| `reverse-kit` | `python tools/test_reverse_kit.py` | reverse-kit 生成链复现门禁/wrapper（需 `source/*.apk`，本机有源） |
| `reverse-evidence` | `python tools/test_reverse_evidence.py` | reverse-kit evidence 报告 |
| `claims` | `python tools/test_claims.py` | claim registry 校验 |
| `method-evidence` | `python tools/test_method_evidence.py` | 方法 VA/offset evidence |
| `reverse-m3-tools` | `python tools/test_rev_m3_tools.py` | M3 反汇编取证工具（il2cpp_slots/unity_scene/rev_m3_evidence）回归 |
| `pipeline-executor` | `python tools/test_pipeline_executor.py` | reverse-kit stage executor（fixture APK，不依赖真实源） |
| `backup-restore` | `python tools/test_backup_restore.py` | hosted SQLite 备份/恢复脚本 + schema 6 校验 |
| `resource-guard` | `python tools/test_resource_guard.py` | `repo_guard.py` 资源边界、`restore_assets.py` relay/APK dry-run、非 ASCII 路径回归 |
| `deploy-templates` | `python tools/test_deploy_templates.py` | Caddy/systemd/run-hosted/run-tool/告警模板静态检查 + `hosted_healthcheck.py` 单测 |
| `hosted-policy` | `python tools/test_hosted_policy.py` | hosted 安全决策纯逻辑：Origin 回显/回环、cookie 推导、登录退避锁定、限速、清理、字段拒绝、v5→v6 迁移逻辑（不需 argon2/浏览器） |

### 2.2 非 fast 步骤（`--all` 追加 23 步）

| id | 命令 | 覆盖内容 |
|---|---|---|
| `api-v1` | `node tools/test_api_v1.mjs` | hosted API v1：绑定/登录/refresh/logout/session、profile/run/life/award/reward/plugin、revision 冲突、CSRF/Origin/限流/锁定/清理/IP 白名单 |
| `remote-store` | `node tools/test_remote_store.mjs` | `RemoteSqliteStore` 适配器对接真实 hosted API |
| `export-import` | `node tools/test_export_import.mjs` | hosted 按用户 export/import（preview + commit token + revision） |
| `hosted-votes` | `node tools/test_hosted_votes.mjs` | hosted 跨账号投票聚合、每 IP 一票、X-Forwarded-For 信任边界、导出隔离、DB 无原始 IP |
| `e2e` | `node tools/e2e.mjs xiuxian` | 真实 Chrome 走完一局：主菜单→世界→天赋→属性→游玩→结算，无 JS 错误 |
| `screen-adaptation` | `node tools/test_screen_adaptation.mjs` | 屏幕适配 146 项断言：桌面 1366×768/1024×768/1920×1080、手机 390×844、异型屏 393×852（CDP 安全区 47/34）、横屏 844×390；多栏布局/世界面板/天赋页稀有度卡与按钮布局/Spine 超采样/安全区 env 管线 |
| `restoration-play-ui` | `node tools/test_restoration_play_ui.mjs` | 游玩行卡/作者开关/行内选项/三角/DeadAnimator/结算分享/重生 |
| `restoration-intro-ui` | `node tools/test_restoration_intro_ui.mjs` | 启动流程 Advice 3s → Loading 0.4+2.0+0.3s → Start；12+ 入口/弹层已移除 |
| `restoration-audio-triggers` | `node tools/test_restoration_audio_triggers.mjs` | 音频触发点对齐、心形里程碑提示、BGM 时机、静音/回退 |
| `restoration-worldcut` | `node tools/test_restoration_worldcut.mjs` | WorldCutTo rAF 几何（磁盘/云层/alpha） |
| `restoration-strengthen` | `node tools/test_restoration_strengthen.mjs` | 强化页长按/经验雨/吸收/飞行/浮动动效 |
| `restoration-bond-ui` | `node tools/test_restoration_bond_ui.mjs` | 羁绊页对话自动隐藏/拖拽/礼物面板/Spine 动画/心形按钮 |
| `e2e-meta` | `node tools/e2e_meta.mjs` | 真实 Chrome：灵魂强化（升级/加点/重置）+ 羁绊（送礼/页签/羁绊天赋阶梯） |
| `e2e-gift` | `node tools/e2e_gift.mjs` | 礼包码兑换/重复/无效 |
| `e2e-local` | `node tools/e2e_local.mjs` | `serve.py` 启动的 HTTP 页面无参数走完一生（local 同源 v6 RPC 持久化） |
| `resource-chain` | `node tools/test_resource_chain.mjs` | 浏览器资源链：local → relay → server → placeholder |
| `resource-cache-protocols` | `node tools/test_resource_cache_protocols.mjs` | http/https 资源缓存持久化协议 |
| `local-entry` | `node tools/test_local_entry.mjs` | `file://` 静态指引（不加载 app/Store、不发请求）；local 持久化/刷新；不可达 RPC 的 `#boot-error`；`serve.py` 端口占用报错/默认端口 |
| `remote-entry` | `node tools/test_remote_entry.mjs` | `?store=remote` 未登录停在 remote closed + 登录浮层（零 401、无「先用本地」）；登录/绑定/导入/写入/刷新持久化 |
| `hosted-browser` | `node tools/test_hosted_browser.mjs` | 真实 Chrome + hosted API Cookie 会话（HttpOnly 恢复会话、CSRF、冲突、Cookie 属性） |
| `plugin-host` | `node tools/test_plugin_host.mjs` | 插件沙箱/nonce/postMessage/capability/网络拒绝/配额 |
| `plugin-manager-ui` | `node tools/test_plugin_manager_ui.mjs` | 插件管理器卡片 UI（安装/启用/禁用/卸载/持久化） |
| `plugin-entry` | `node tools/test_plugin_entry.mjs` | 插件正式入口：harness（临时 `store_server.py` + `?localBase=`）与真实 `web/index.html` 副本；含旧参数 `?store=v1` 回落 local |

## 3. 按领域速查

- **玩法规则**：`simulate`、`core-equivalence`、`restoration-m1/m2/bond/m3`、`gen` 后的真实数据回归。
- **存储/存档**：`store-default`、`store-compat`、`store-runtime`、`store-ports`、`save-transfer`、`app-boot`、`app-flow`。
- **本地入口/运维**：`embedded-python`、`local-entry`、`e2e-local`、`backup-restore`、`deploy-templates`、`resource-guard`。
- **Hosted/安全/投票**：`hosted-policy`、`api-v1`、`remote-store`、`export-import`、`hosted-votes`、`remote-entry`、`hosted-browser`。
- **插件**：`plugin-manifest`、`plugin-manager`、`plugin-source`、`plugin-host`、`plugin-manager-ui`、`plugin-entry`。
- **前端/UI/美术/适配**：`m4-ui`、`screen-adaptation`、`e2e`、`restoration-play-ui/intro-ui/audio-triggers/worldcut/strengthen/bond-ui`、`e2e-meta`、`e2e-gift`、`resource-chain`、`resource-cache-protocols`。
- **AI 预留**：`ai-policy`、`ai-service`（不接路由、不联网）。
- **逆向工具链**：`reverse-kit`、`reverse-evidence`、`claims`、`method-evidence`、`reverse-m3-tools`、`pipeline-executor`。

## 4. 核心摘要（改动核心逻辑时必须知道）

`tools/test_core_equivalence.mjs` 锁定两个行为摘要：

- `EXPECTED_ENGINE_DIGEST = 61a4dd4cd39bad93f83c1b728c7770d3216fa6fba159d66305b44c9f1aa8588f`（ADR-0098 起 RNG 为 Unity Mono `System.Random(seed)` 等价实现）
- `EXPECTED_META_DIGEST = b2ff63d9dbbb2a7623f055dda1082184189074ba8ad74e9150d72cb149beb170`

有意改变引擎/元进度行为时同步更新摘要并在 `docs/decisions/` 写 ADR；先确认不是回归。

## 5. 近期关键回归（ADR-0104～0109）

- `m4-ui`：作者开关改为行底三角（ADR-0104）；事件赞/踩走 `AuthorBar` → `EventVotes` → `Store.getEventStats/setEventVote`（ADR-0105/0108）。
- `store-default` / `store-compat` / `store-ports` / `store-runtime`：v1/v4/browser 删除后的两模式、v6 文档模型、v5→v6 迁移、投票关系表、导出导入。
- `embedded-python` / `deploy-templates` / `local-entry` / `e2e-local`：内置 Python 运行库、启动脚本、端口占用退出、`file://` 静态指引、`#boot-error`。
- `remote-entry` / `hosted-votes` / `hosted-browser` / `api-v1`：未登录 `suspended` + 登录浮层、hosted 投票 IP 限制与 XFF 信任边界、Cookie/CSRF。

## 6. CI（`.github/workflows/ci.yml`）

- `fast-gate`（ubuntu-latest，Node 24 + Python 3.12）：`repo_guard` → 确认文字数据 → 安装依赖 → `node tools/check.mjs --json` → 上传报告。
- `embedded-python-windows`（windows-latest）：真实解压 Windows 运行库并 import `sqlite3`/`argon2`，验证 `start-local.bat` 强制内置路径。
- `full-gate`（仅 `workflow_dispatch` + `inputs.full=true`，ubuntu-latest + Chrome）：恢复资源（relay secret）→ `--verify` → 安装依赖 → `node tools/check.mjs --all --json` → 上传报告/截图。

`deploy/CI.md` 记录工作流细节与本地等价命令。

## 7. 常见问题

| 现象 | 处理 |
|---|---|
| 浏览器测试 skip | 缺 `puppeteer-core`（`_tmp/e2e`）或 Chrome；按 §1.1 安装/设置 `CHROME_PATH` |
| hosted 测试失败/跳过 | 缺 `API_LIBS` 的 `argon2-cffi`；`python -m pip install --target <API_LIBS> -r server/requirements.txt` |
| `contracts` 缺 ajv | 安装到 `_tmp/contract-check` 或设置 `CONTRACT_DEPS` |
| `plugin-source` 失败 | 缺 `fake-indexeddb`；装到 `_tmp/sqlite-wasm-validation`（`STORE_DEPS`） |
| 端口被占用 | 测试脚本会自选端口；固定端口冲突时按端口找 PID 结束（不要全局杀 node/python） |
| PowerShell 报告乱码 | 用 `cmd /c` 重定向或直接读取 `_tmp/check/<runId>/report.json` |
