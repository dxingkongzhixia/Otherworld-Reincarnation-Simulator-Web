# isekai-rebirth-simulator · 项目规则

> 本项目是「异世界转生模拟器」APK 的逆向工程 + 网页复刻。
> **任何新会话 / 接手的人，先读这份，再读 `docs/HANDOVER.md`（现状 + 下一步），最后按需查 `docs/INDEX.md`。**

---

## 1. 这是什么

- `source/` 里的 APK 是**原始输入，永不修改**
- 其余目录都是可重新生成的派生物，或用它做的复刻实现
- 网页版在 `web/`，**两种打开方式**（ADR-0057 / ADR-0061 起默认存储按协议区分）：
  - 双击 `web/index.html`（`file://`）→ **默认 v4**：sql.js + IndexedDB 主存储，无构建、无服务器、无网络依赖；首次打开自动导入 v1 localStorage 档案，经验雨也写入 v4。**ADR-0061（M6）起 v4 主路径不再把写入镜像回 localStorage**（旧 v1 副本只作迁移前回滚备份；v4 期间进度不会出现在 v1 里）
  - `python tools/serve.py`（`http://`）→ **页面默认 local v4**（同源 `POST /api/v1/store/rpc`，落 `saves/isekai-v4.db`，`--v4-db` 可换）；store 不可达时自动回退 v1 原生 SQLite（`saves/isekai.db`）。**`?store=v1`** 仍显式走 v1 原生 SQLite 并保留全部 `/api/*` v1 接口；不要把「http 默认 local」改回「一刀切 v4 IndexedDB」或删掉 v1 接口
  - 页面自动探测后端，页脚会显示当前用的是哪个；**两条路都必须能跑**，别只保一条
  - 显式入口：`?store=v1` 强制旧路径（且完全不下载 sql.js/WASM）、`?store=v4` 强制 v4、`?store=local` 用 local v4（`http(s)` 同源 RPC，`file://` 连 `tools/store_server.py`，也可 `?localBase=`）、`?store=remote` 用 `server/api_v1.py` 的云端库并显示登录/绑定浮层；主页 `启用 v4 存档 / 回到 v1 存档` 会把选择记进 `isekai.store.mode`，记忆优先于协议默认
  - `?store=remote` 的会话凭证（ADR-0058）是服务端下发的 `HttpOnly` cookie（`isekai_at` / `isekai_rt`），**页面读不到、任何地方都不存**：响应体不含 access/refresh token，`runtime-boot.js` 开机还会删掉历史遗留的 `localStorage['isekai.remote.session.v1']`。非敏感状态存 `isekai.remote.ui.v1`（`baseUrl` / `displayName` / `sessionId` / `expiresAt`），写入路径会显式 `delete` token 字段。**不要把 token 加回 localStorage**，也不要把 hosted 提升判定改回「先提升、open 失败再回退」——那会让每个从未登录的 profile 首屏白发一对 401 并写进用户控制台；现在是由 `ui.sessionId` 提示位闸住是否提升
  - hosted 会话有效时，主页必须看得见**常驻登出入口**（ADR-0059）：`#remote-account` 状态条（`云端 · 名字 · 退出云端`）由 `web/remote-auth.js` 点亮。别把它改回「只有登录浮层里能登出」——浮层一确认会话就 `hidden = true`，那等于登录后登不出去；也别把观察窗口改回 10 秒就 `clearInterval`，慢网络下会话最终 open 时状态条会永远点不亮。名字取不到也要显示控件，它的作用是「能登出」而不是好看
  - 模式判定只有一处实现：`web/runtime/store-default.js` 的 `window.IsekaiStoreMode.resolve()`，优先级为 `显式 ?store= > ?dualwrite=1 > 记忆 > 协议默认`；改默认值改这个文件，别在 `index.html` 或 `runtime-boot.js` 里各写一份

## 2. 目录职责

| 目录 | 内容 | 能否重新生成 |
|---|---|---|
| `source/` | 原始 APK（33.97 MB） | ❌ 唯一不可再生的东西 |
| `unpacked/` | APK 解包结果 | ✅ 重新解压即可 |
| `reverse/` | Il2CppDumper 产物（dump.cs、script.json、DummyDll） | ✅ 重跑 dumper（见 docs/PIPELINE.md） |
| `data/` | 从 Unity SerializedFile 抠出来的原始 JSON | ✅ `tools/extract_json.py` |
| `assets/` | 从 Unity 导出的纹理 / 音频 / TextAsset | ✅ `tools/unity_export.py` |
| `db/` | `schema.sql`（v3 现状）+ `schema-v4.sql`（v2 目标） | 人工维护 |
| `saves/` | 运行期 SQLite 存档库（`isekai.db`） | ✅ 删掉自动重建，**别提交、别备份** |
| `vendor/pylibs/` | 项目私有 Pillow 10.4（系统是 7.2，太旧） | ✅ pip 重装 |
| `web/` | **网页复刻版成品** | 人工维护 |
| `web/vendor/` | pixi 7.4.2 + pixi-spine 4.0.6 + sql.js 1.13.0 + Preact 10.29.8 / hooks（MIT）+ htm 3.1.1（Apache-2.0）；Preact/htm 为经典 UMD 脚本，无构建 | ✅ 从 `arknights-faction-battle` / npm 复制 |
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
   - `web/data/magic.js` / `xiuxian.js` / `talents.js` ← `tools/build_web_data.py`
   - `web/data/meta-data.js` ← `tools/build_web_meta.py`
   - `web/data/spine.js` ← `tools/build_web_spine.py`
4. **网页版必须保持「双击可开」**：`file://` 下 ES module 会被 Chrome 拦，所以所有 `web/*.js` 都是**经典脚本 + IIFE**，别改成 `import`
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
   - 入口只加载 `web/core/engine/` + `web/core/meta/`（`web/engine.js` / `web/meta.js` 旧副本已删除，ADR-0062）；改玩法逻辑只改 core 两处，并更新 `test_core_equivalence.mjs` 的行为摘要
   - 应用入口 `web/app.js` 只做装配，屏幕/渲染/事件在 `web/app/{ui,play,meta-ui}.js`；run checkpoint 的唯一调度者是 `web/app/checkpoint-coordinator.js`（run 全后端 eager，profile/plugin 按后端 0/400ms debounce）
   - `window.Store` 现在是 **StoreCompat facade**，底层由 `compat/legacy-store-port.js` 包着 v1 `store.js`；改存储路径要同时看 `runtime-boot.js`、`legacy-store-port.js`、`dual-write-store-port.js` 和 `store.js`
   - ADR-0057 / ADR-0061 起：`file://` 默认 `BrowserSqliteStore`；`http(s)` 默认 `LocalSqliteStore`（`?store=local` 语义，同源 RPC；不加载 sql.js/WASM）；`?store=v1` 在任何协议下都强制旧路径且不下载 sql.js/WASM；`?dualwrite=1` 是「旧路径为主 + v4 只观察」（观察模式仍需镜像，所以 `DualWriteStorePort` 默认 `mirror:true`，v4/local/remote 主入口显式 `mirror:false`）
   - 插件正式入口是 `web/plugins/plugin-entry.js`（已加入 `web/index.html` 末尾脚本）：右上角插件面板，导入 manifest+js、权限确认、启用/禁用/卸载、刷新恢复；插件仍在 sandbox iframe + manifest 权限内运行，**不得**接触 `web/ai/`、宿主 Cookie/Token
   - hosted：限速与登录失败锁定已持久化到 SQLite（同主机同库共享，非多节点分布式；ADR-0064）；`/auth/refresh` 带 CSRF 才完整旋转，无 token 只换 access；可选 `--ip-allowlist` / `--bind`
   - 六套 v1 E2E 的导航 URL 已钉死 `?store=v1`：它们守的是 localStorage / serve.py 原生 SQLite 后端语义，不钉就会在默认变更后悄悄变成 v4 测试。新写浏览器测试时先确定你要测哪个默认值
5. 所有 Python 脚本都做了 **Python 3.8 兼容**（`functools.cache` polyfill）和**私有 Pillow 注入**，新增脚本请照抄文件头的兼容块
6. **灵元 ＝ 未使用经验**，是同一个字段（原版 `PlayerSaveData.unExperience`，偏移 0x24）。
   `Meta.data` 里**没有 `currency`**，SQLite 里也**没有 `currency` 列**。别再把它拆成两个值，证据见 `docs/SAVE-FORMAT.md §3`
7. **Spine 的加载方式别改回 URL**：`file://` 下 fetch 被拦，`web/spine.js` 是自己接管
   fetch 适配器 + 手工建 TextureAtlas + `<img>` 载贴图的，改成 `PIXI.Assets.load('xxx.json')` 会在双击场景下挂
8. **加存档字段要改四处**：`core/meta/meta-core.js` 的 `blank()`、`store.js` 的 `STATE_KEYS`、
   `serve.py` 的 `PLAYER_COLS`/`DEFAULTS`、`db/schema.sql`（并升 `schema_version`）
9. **进行中的一世是另一份存档**（`run_save` 表 / `localStorage['isekai.run.v1']`），
   改它要同时动 `core/engine/engine-core.js` 的 `toSaveData`/`restore`、`store.js` 的 `loadRun`/`saveRun`、
   `serve.py` 的 `read_run`/`write_run`、`db/schema.sql` 的 `run_save`

## 4. 跑测试

```powershell
cd D:\dshWork\isekai-rebirth-simulator
node tools/simulate.mjs 60      # 引擎无头模拟（不需要浏览器）
node tools/e2e.mjs xiuxian      # 主流程（Chrome 真实点击）
node tools/e2e_meta.mjs         # 灵魂强化 + 灵魂羁绊
node tools/e2e_gift.mjs         # 礼包码
node tools/e2e_media.mjs        # 音频 + Spine + SQLite（临时库，自己拉起 serve.py）
node tools/e2e_run.mjs          # 继续上一世 + 羁绊天赋 + 属性变化文案（自己拉起 serve.py）
node tools/e2e_award.mjs       # 经验雨逐球收集 + 灵元增量守恒（自己拉起 serve.py）
node tools/contract-check.mjs --all   # v2 契约门禁（依赖在 _tmp/contract-check）
python tools/test_migrate_v3_v4.py     # v3 → v4 迁移回归（不碰正式存档）
node tools/test_store_compat.mjs       # StorePort 兼容层（已接入入口）
node tools/test_store_ports.mjs        # Browser/Local StorePort 适配器
node tools/test_runtime.mjs            # Runtime/Coordinator（已接入入口）
node tools/test_dual_write.mjs         # 双写观察：内存 + coercion
node tools/test_dual_write_browser.mjs # 双写观察：Legacy → BrowserSqlite
node tools/test_dual_write_entry.mjs   # 双写观察 ?dualwrite=1 + ?store=v1 与默认 v4 入口断言
node tools/test_store_default.mjs      # 存储默认值解析器（无需浏览器，fast gate）
node tools/test_v4_entry.mjs           # v4 主存储：v1 导入 + 刷新
node tools/e2e_v4.mjs                  # v4 主存储：真实 Chrome 走完一生
node tools/test_local_entry.mjs        # local store server：导入/写入/fallback
node tools/e2e_local.mjs               # local store server：真实 Chrome 走完一生
node tools/test_remote_entry.mjs       # remote hosted：登录/绑定/导入/写入
python tools/test_hosted_policy.py     # hosted 策略纯逻辑单测：Origin 回显、cookie 推导、登录锁定、字段拒绝（fast gate）
python tools/test_ai_policy.py         # AI 边界纯逻辑单测：凭证/拒绝矩阵/配额/replay/plan（fast gate，ADR-0060）
node tools/test_ai_service.mjs         # web/ai/ai-service.js 客户端门面测试（假 fetch，fast gate）
node tools/test_store_mode.mjs         # file:// 默认 v4：自动导入/备份/报告/回滚/记忆优先级
python tools/test_backup_restore.py    # hosted SQLite 备份/恢复
python tools/test_resource_guard.py    # 开源资源守卫/relay/APK dry-run
node tools/test_resource_chain.mjs     # 浏览器 local→relay→server→placeholder
node tools/test_resource_cache_protocols.mjs # http/https 缓存持久化
python tools/test_reverse_kit.py       # reverse-kit 生成数据复现门禁
python tools/test_pipeline_executor.py # reverse-kit stage executor
python tools/test_reverse_evidence.py  # reverse-kit evidence
python tools/test_claims.py           # reverse-kit claim registry
python tools/test_method_evidence.py  # reverse-kit method VA/offset
node tools/test_check.mjs           # 总门禁自测
node tools/check.mjs                # 默认 fast 总门禁
node tools/check.mjs --all          # 全量门禁（含浏览器/hosted）
node tools/test_core_equivalence.mjs   # 旧/新 engine+meta 等价性
node tools/test_app_flow.mjs           # run 序列化/恢复/人生流水
node tools/test_app_boot.mjs           # 启动/存档探测
node tools/test_save_transfer.mjs      # SQLite 存档导入/导出参数
node tools/test_api_v1.mjs             # hosted API v1（游客绑定）
node tools/test_remote_store.mjs       # RemoteSqliteStore + hosted API
node tools/test_hosted_browser.mjs     # 真实浏览器 + hosted API E2E
node tools/test_export_import.mjs      # hosted 按用户 export/import
node tools/test_plugin_manifest.mjs    # 插件 manifest 校验
node tools/test_plugin_host.mjs        # 插件 sandbox/postMessage
node tools/test_plugin_manager.mjs     # 插件安装/启用/状态
node tools/test_plugin_manager_ui.mjs  # 插件管理 UI
node tools/test_plugin_source.mjs      # 独立插件 source 存储
node tools/test_plugin_entry.mjs       # 插件正式入口（真实 index.html，浏览器）
python tools/test_deploy_templates.py  # 部署模板静态检查 + 健康巡检单测（fast gate）
```

`e2e*.mjs` 依赖 `puppeteer-core`，它装在 **`D:\dshWork\_tmp\e2e`**（不在项目内）。
如果 `_tmp` 被清空，重装：

```powershell
mkdir D:\dshWork\_tmp\e2e; cd D:\dshWork\_tmp\e2e
npm init -y; npm install puppeteer-core
```

## 5. 已知偏差（别当成 bug）

| 项 | 现状 |
|---|---|
| 存档载体 | 原版三个文件（`PlayerData.dat`/`friendship_save.json`/`isekai_save.json`，都是 JSON）；网页版 localStorage 或 SQLite，字段语义一致 |
| 经验来源 | 网页版每世按事件数发经验；原版是「经验雨」小游戏点球收集 |
| 天赋数值字段 | 原版 `TalentData` 虽有八维字段，但当前 native 开局调用链只注册天赋 id，未发现消费；网页端现按 id 处理，不再直接加属性 |
| 天赋 89–93 | ✅ 已接：`apply_talents` 阈值 5/15/20（SR）与 5/15（SSR），开局并进本局天赋 id 列表 |
| 属性变化文案 | 结构与反汇编一致（`属性 力量+3，魅力-1`），前缀/分隔符两个字面量未静态解析 |
| 中途续玩 | ✅ 已做；注意原版 `save_system.save` **从没被调用过**，网页版是按 `restore` 语义接的 |
| 都市世界 | 原版自身「游玩页面待接入」，网页版同样禁用 |

完整清单见 `docs/REVERSE.md §6`。

## 6. 版权

素材版权归原作者（aogenai）。本目录仅本地研究用途，**不对外分发、不提交任何仓库**。
