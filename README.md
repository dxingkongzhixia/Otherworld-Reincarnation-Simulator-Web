# 异世界转生模拟器 · APK 逆向 + 网页复刻

对 `source/异世界转生模拟器.apk`（33.97 MB）的完整逆向工程，以及在 `web/` 下复刻的可玩网页版。

> **开源仓库资源边界**：APK、解包产物、原始素材、`web/assets`、Spine 运行资源、存档和截图不提交；事件/天赋/礼物等文字数据可以直接提交。  
> 缺少图片/音频时页面会自动进入程序化“简易模式”，不会白屏。详见 [docs/OPEN-SOURCE-ASSETS.md](docs/OPEN-SOURCE-ASSETS.md)。

**本地开始玩（一键启动）**：Windows 双击 `start-local.bat`，Linux/macOS 运行 `./start-local.sh`。启动器优先使用系统 Python 3.8+；系统没有 Python 时会自动解压并调用内置的 Windows/Linux x64 Python 运行库（`vendor/python/`，含 sqlite3 与 argon2-cffi），然后启动 `tools/serve.py` 并打开浏览器。直接双击 `web/index.html`（`file://`）不再支持：页面会立即显示静态指引（不加载应用、不发起请求），旧浏览器 IndexedDB 存档按 ADR-0109 不再读取。本地默认端口 `127.0.0.1:8787`，被占用时会明确报错并提示用 `--port` 改端口；系统 Python 需为 3.8+ 且带 sqlite3，macOS 没有系统 Python 时会提示先安装（内置运行库只覆盖 Windows/Linux x64）。

**开源仓库 clone 后**：事件文字可直接提交；如果 `web/assets` 或 `web/data/spine.js` 缺失，页面会进入程序化“简易模式”（占位图、静音、简易事件），不会白屏。恢复完整资源：

```powershell
# 方式 A：从你的中转服务恢复
$env:ISEKAI_ASSET_RELAY = "https://你的中转服务/isekai"
python tools/restore_assets.py --auto --relay-base $env:ISEKAI_ASSET_RELAY

# 方式 B：本地有 APK，从 APK 重建
python tools/restore_assets.py --from-apk

# 校验资源（然后再运行 start-local.bat / start-local.sh）
python tools/restore_assets.py --verify
```

详细边界见 [docs/OPEN-SOURCE-ASSETS.md](docs/OPEN-SOURCE-ASSETS.md)。

**存储模式（ADR-0109，仅两种）**：
- **本地一键启动（local）**：`start-local.bat` / `start-local.sh` → `tools/serve.py`，自动打开浏览器；同源 `POST /api/v1/store/rpc`，落 `saves/isekai-v5.db`（文件名沿用，schema 自动为 v6；`--db` 可换），后端不可达时显示明确的重试错误层，不回退浏览器离线库。
- **服务器模式（remote）**：`python server/api_v1.py` + Caddy（部署模板见 `deploy/`）；访问页面使用 `?store=remote`（Caddy 会把 `/` 重定向到 `/index.html?store=remote`），在页面里登录或绑定账号；会话凭证是服务端下发的 `HttpOnly` cookie，页面读不到 token，登录后主页有常驻的「云端 · 退出云端」状态条。部署/局域网使用时请加 `--allow-origin http://你的页面源`，默认 `*` 只用于本地测试（`file://` 的回显仅在 `Host` 为回环地址时成立）。
- **内置 Python**：`vendor/python/` 内置 Windows x64（Python 3.12.10 embeddable）与 Linux x64（python-build-standalone 3.12.16）运行库压缩包及 `argon2-cffi`，首启校验 SHA-256 后解压到 `.runtime/`（systemd 用 `/var/lib/isekai/runtime`）；详见 `vendor/python/README.md`。服务器启动器 `deploy/run-hosted.sh` 优先 `.venv`，否则自动使用内置 Linux 运行库。
- `?store=local` 等同本地默认；`?store=browser` / `?store=v1` / `?store=v4` / `?dualwrite=1` 均回落 local；直接 `file://` 打开不再支持，旧浏览器 IndexedDB 存档不再读取。
- 当前唯一 Schema 是 **v6**（`db/schema-v6.sql`）：`save_state.data_json` 存 `{profile, activeRun, awardRain, pluginState}`，`lives`/`life_events` 保留关系表，`event_votes`/`event_stats` 存事件投票与跨用户聚合增量。v1/v4 存储与 browser 模式已废弃（ADR-0106 / ADR-0107 / ADR-0109），v5 库首次打开自动迁移到 v6，v4 及更早直接拒绝。
- 事件点赞/点踩：本地模式按当前档案保存在本地 SQLite；服务器模式跨用户聚合、按客户端 IP 哈希每设备每事件一票（`deploy/isekai-api.service` 配 `--trusted-proxy 127.0.0.1/32,::1/128` 以信任本机 Caddy 的 `X-Forwarded-For`），页面显示 = 事件静态基数 + 聚合增量。

## 这个项目做到了什么

| 层 | 状态 |
|---|---|
| APK 解包 / 清单 / 数据提取 | ✅ |
| IL2CPP 反汇编（无需 Ghidra） | ✅ 55832 个方法的地址表 |
| 玩法规则还原 | ✅ 全部来自机器码，见 [docs/REVERSE.md](docs/REVERSE.md) |
| 网页版主线（转生） | ✅ 双世界、事件树、分支、结算 |
| 网页版元进度（强化 / 羁绊 / 礼包） | ✅ 公式与数据均来自 APK |
| 羁绊天赋 89–93 | ✅ `apply_talents` 阈值已还原：SR 5/15/20、SSR 5/15 |
| 属性变化文案 | ✅ `describe_delta` 结构还原（前缀/分隔符两个字面量待确认） |
| 中途续玩 | ✅ 「继续上一世」；原版这套存档其实**从没被写过**，网页版按 `restore` 语义接上 |
| 美术 | ✅ 218 张纹理已导出；15 张已接入界面 |
| 音频 | ✅ 8 段已导出并接入：3 首 BGM + 5 类音效 + 静音开关 |
| Spine 立绘 | ✅ 3.8.99 骨架（78 骨 / 5 段动画）用 pixi-spine 跑起来 |
| 架构 | ✅ v6 两模式：本地一键启动（serve.py + 内置 Python）与服务器模式（hosted API + Cookie/CSRF/登录锁定）、事件投票跨用户统计、插件正式入口、reverse-kit/运维模板（详见 `docs/HANDOVER.md`） |
| 存档 | ✅ SQLite v6（local/hosted）；browser/IndexedDB、v1 localStorage 与 v4 存档已废弃，v5 自动迁移到 v6 |
| 插件 | ✅ 页面右上角插件面板：导入 manifest+js、权限确认、启用/禁用/卸载、刷新恢复 |
| 真实浏览器 E2E | ✅ 六套，全绿 |

## 目录

```
isekai-rebirth-simulator\
├─ source\       原始 APK（唯一不可再生）
├─ unpacked\     解包结果
├─ reverse\      Il2CppDumper 产物（dump.cs / script.json / DummyDll）
├─ data\         从 Unity 抠出的原始 JSON
├─ assets\       导出的纹理 / 音频 / TextAsset
├─ vendor\       项目私有 Pillow 10.4
├─ db\           SQLite 建表脚本（schema-v6.sql，当前唯一 Schema）
├─ saves\        运行期存档库（isekai.db，可删）
├─ tools\        全部脚本
├─ web\          ★ 网页复刻版（含 vendor\ 里的 pixi 运行时）
└─ docs\         文档系统
```

## 文档怎么读

**先看 [docs/INDEX.md](docs/INDEX.md)**，按目的分流：

| 目的 | 文档 |
|---|---|
| 看项目全貌 / 功能清单与评价 | [PROJECT-OVERVIEW.md](docs/PROJECT-OVERVIEW.md) |
| 改网页版 | [ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| 重跑逆向 | [PIPELINE.md](docs/PIPELINE.md) |
| 查游戏规则出处 | [REVERSE.md](docs/REVERSE.md) |
| 搞懂存档格式 / 接 SQLite | [SAVE-FORMAT.md](docs/SAVE-FORMAT.md) |
| 找素材 | [ASSETS.md](docs/ASSETS.md) |
| 跑测试 | [TESTING.md](docs/TESTING.md) |
| 接手规则 | [AGENTS.md](AGENTS.md) |

## 快速命令

```powershell
node tools/simulate.mjs 60      # 引擎无头模拟
node tools/e2e.mjs xiuxian      # 主流程 E2E
node tools/e2e_meta.mjs         # 灵魂强化 / 羁绊
node tools/e2e_gift.mjs         # 礼包码
node tools/contract-check.mjs --all  # v2 契约门禁（依赖在 _tmp/contract-check）
node tools/test_store_compat.mjs    # StorePort 兼容层（已接入入口）
node tools/test_store_ports.mjs     # Local StorePort ?????? store_server?+ ??/????
node tools/test_runtime.mjs         # Runtime/Coordinator（已接入入口）
python tools/test_embedded_python.py # ?? Windows/Linux Python ????? + ??????/import
node tools/test_local_entry.mjs     # local ????????/?? + ?????
node tools/e2e_local.mjs            # local store server??? Chrome ????
node tools/test_remote_entry.mjs    # remote hosted???/??/??/??????????? browser guest?
node tools/test_hosted_votes.mjs    # hosted 跨用户投票统计 + 每 IP 一票
python tools/test_backup_restore.py  # hosted SQLite 备份/恢复（schema v6）
python tools/test_resource_guard.py  # 开源资源守卫/relay/APK dry-run
node tools/test_resource_chain.mjs   # 浏览器 local→relay→server→placeholder
node tools/test_resource_cache_protocols.mjs # http/https 缓存持久化
python tools/test_reverse_kit.py     # reverse-kit 生成数据复现门禁
python tools/test_pipeline_executor.py # reverse-kit stage executor
python tools/test_reverse_evidence.py  # reverse-kit evidence
python tools/test_claims.py           # reverse-kit claim registry
python tools/test_method_evidence.py  # reverse-kit method VA/offset
node tools/test_check.mjs           # 总门禁自测
node tools/check.mjs                # 默认 fast 总门禁
node tools/check.mjs --all          # 全量门禁（含浏览器/hosted）
node tools/test_core_equivalence.mjs # engine+meta 冻结基线/digest
node tools/test_app_flow.mjs        # run 序列化/恢复/人生流水
node tools/test_app_boot.mjs        # 启动/存档探测
node tools/test_api_v1.mjs          # hosted API v1（游客绑定）
node tools/test_remote_store.mjs    # RemoteSqliteStore + hosted API
node tools/test_hosted_browser.mjs  # 真实浏览器 + hosted API E2E
node tools/test_export_import.mjs   # hosted 按用户 export/import
python tools/test_hosted_policy.py  # hosted 策略纯逻辑单测（fast gate）
node tools/test_plugin_manifest.mjs # 插件 manifest 校验
node tools/test_plugin_host.mjs     # 插件 sandbox/postMessage
node tools/test_plugin_manager.mjs  # 插件安装/启用/状态
node tools/test_plugin_manager_ui.mjs # 插件管理 UI
node tools/test_plugin_source.mjs   # 独立插件 source 存储
node tools/test_plugin_entry.mjs    # 插件正式入口（真实 index.html）
python tools/test_ai_policy.py      # AI 边界纯逻辑单测（fast gate）
node tools/test_ai_service.mjs      # AI 客户端门面（fast gate）
python tools/test_deploy_templates.py # 部署模板静态检查 + 健康巡检单测
```

## 本地服务

```powershell
python tools/serve.py                 # http://127.0.0.1:8787
python tools/serve.py --port 9000 --no-open --db saves/test.db
```

接口：`/api/health`（schema/backend 状态）与同源 v6 StorePort RPC
`POST /api/v1/store/rpc`（默认库 `saves/isekai-v5.db`，`--db` 可换）；旧 v1 `/api/save|run|life|lives` 已删除。
详见 [docs/SAVE-FORMAT.md](docs/SAVE-FORMAT.md) 与 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。

## 玩法规则速查（全部反汇编所得）

- 事件池 = `pid` 等于「人生根 id」的记录；每年只抽 `years == 当前年龄` 的
- `branchyears="a-b"` 用区间 + `number%` 概率兜底
- 属性门槛：`isX` 是下限（`>=`）、`lessX` 是上限（`<`）
- `type ∈ {1,2}` 结束一世；`ismain == 2` 自动连播；`ismain == 1` 只出现一次
- `talent_id` 前置要求 / `istalent_id` 获得 / `deltalent` 移除
- 天赋 89–93 由羁绊等级解锁（SR 5/15/20、SSR 5/15），只进 id 列表，天赋表里没有这几条
- `exp_for_level(L) = 5L² + 3L + 100`
- 羁绊升级：SR `13x³+9x²+100`、SSR `18x³+10x²+800`（`x = level+1`）
- 属性变化文案：`属性 力量+3，魅力-2`（`game_session.describe_delta`）

## 已知未做

- **「经验雨」小游戏**：已完成反汇编与网页复刻，详见 [docs/REVERSE.md §6.1.1](docs/REVERSE.md)
- `describe_delta` 的前缀 / 分隔符两个字面量
- `TalentData` 八维数值字段：当前 native 开局调用链没有读取证据，网页按天赋 id 处理；仍可用真机动态验证
- 都市世界：原版自身「游玩页面待接入」

完整清单见 [docs/REVERSE.md §6](docs/REVERSE.md)。

## 版权

素材版权归原作者。本仓库仅本地研究，不对外分发。
