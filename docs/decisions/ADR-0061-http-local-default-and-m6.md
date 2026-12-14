# ADR-0061：`http(s)` 默认切到 `local`，并停止 v4 主路径回写 legacy 镜像（M6）

- 状态：已接受（P5 正式默认切换第二步 + M6 收窄）
- 日期：2026-12-14
- 部分取代：ADR-0057 §3（`http(s)` 默认仍为 v1）与 ADR-0057 末尾「`?store=local` 未获默认地位」；ADR-0041 §2（local 写入镜像回 localStorage）；ADR-0039 §3（v4 写入镜像回 legacy）；ADR-0052 §7（回滚继续使用 localStorage 镜像）
- 关联：`web/runtime/store-default.js`、`web/runtime/runtime-boot.js`、`web/compat/dual-write-store-port.js`、`web/store-mode.js`、`tools/serve.py`、`tools/store_server.py`、`tools/test_store_default.mjs`、`tools/test_store_mode.mjs`、`tools/test_v4_entry.mjs`、`tools/test_local_entry.mjs`、`tools/e2e_local.mjs`、`tools/e2e_v4.mjs`、`tools/test_dual_write_entry.mjs`、`tools/test_dual_write_browser.mjs`、`tools/test_fallback_mode.mjs`、ADR-0038、ADR-0039、ADR-0041、ADR-0052、ADR-0057

## 背景

ADR-0057 把双击入口（`file://`）切到 v4，但刻意保留 `http(s)` 默认为 v1 原生 SQLite，理由是：v2 三种运行模式里 `local` 的目标存储是服务端落盘的 SQLite，而当时 `?store=local` 只是连 `tools/store_server.py` 的显式原型，`python tools/serve.py` 既不挂 v4 RPC、也不写 v4 库；若直接切换，http 页面会静默写进 IndexedDB 或直接失败。ADR-0057 把这一步列为独立决定，并注明 M6（删除旧写路径）也留到以后。

此后前置条件已具备：经验雨进 SaveSnapshot（ADR-0040）、`?store=local` / `?store=remote` 主入口与 fallback 已跑通（ADR-0041/0042）、Cookie/CSRF 与 hosted 加固完成（ADR-0058/0059）。本次做两件事：

1. 把 `?store=local` 提为 `http(s)` 默认，并让 `python tools/serve.py` 一条命令就能跑通它；
2. M6：v4 主路径（`?store=v4` / `local` / `remote` 与两个协议默认）不再把写入镜像回 legacy localStorage。

## 决策

### 1. 协议默认：`file://` → v4，`http(s)` → local

`web/runtime/store-default.js` 的 `defaultMode()` 改为：

```text
file://              → v4
http:// / https://   → local
```

优先级完全不改：`显式 ?store= > ?dualwrite=1 > 记忆 > 协议默认`。记忆仍只接受 `v1` / `v4`（`isekai.store.mode` 只由用户显式启用/回滚写入），其余值不构成记忆。因此：

- `?store=v1` 在任何协议下仍强制旧路径，且 `web/index.html` 不会加载 sql.js 或 local 适配器；
- `?store=v4` / `?store=local` / `?store=remote` 仍是显式覆盖，`?dualwrite=1` 仍是显式观察模式；
- 记忆 `v1` 的老用户打开 http 页面仍走 v1（记忆优先于默认）；记忆 `v4` 的老用户打开 http 页面仍走 v4（IndexedDB），而不是 local——这是「记忆优先」的既有语义，见 §取舍。

### 2. `http(s)` 默认 local 的开箱路径：`serve.py` 同源挂载 v4 RPC

`tools/serve.py` 新增：

- 同源 `POST /api/v1/store/rpc`，直接复用 `tools/store_server.py` 的 `Store` 与 `dispatch`（不再是两份逻辑）；路径常量 `STORE_RPC_PATH` 在 `store_server.py` 定义，`serve.py` 引用它；
- 新参数 `--v4-db`，默认 `saves/isekai-v4.db`；`--db` 仍是原 v1/v3 库（`saves/isekai.db`）。两者必须是不同文件（相同路径时启动即报错），两套 schema 不混写；
- v4 `Store` 惰性初始化：只有第一次 RPC 才建库，`?store=v1` / 旧客户端 / 只做静态托管时不会凭空多出一个 v4 库文件；`--v4-db` 可指到 `_tmp` 或别的盘；
- v4 RPC **只同源、不发 CORS `*`**（与 `store_server.py` 的独立 dev 服务不同）：同源页面不需要预检，也不给任意网页留下驱动本机 v4 库的入口。`file://` 页面想用 local，仍走 `store_server.py`（8794，`*`）或显式 `?localBase=`。

`web/runtime/runtime-boot.js` 的 RPC 默认规则：

```text
?localBase=  → 原样使用（最高优先）
http(s)      → location.origin + '/api/v1/store/rpc'（serve.py 同源挂载）
file://      → 不传 baseUrl，沿用 LocalSqliteStore 自带默认 127.0.0.1:8794（store_server.py，ADR-0041）
```

`LocalSqliteStore` 本体（`web/adapters/store/local-sqlite-store.js`）不在本次写范围，保持原默认
`http://127.0.0.1:8794/api/v1/store/rpc` 不变；http 的同源选择集中在 `runtime-boot.js` 一处。

于是本地启动方式只有一条：

```powershell
python tools/serve.py
# 打开 http://127.0.0.1:8787/ → 默认 local（v4 RPC 同源）→ saves/isekai-v4.db
# 打开 http://127.0.0.1:8787/?store=v1 → v1 原生 SQLite → saves/isekai.db（行为不变）
```

首次以 default local 打开时，若 v4 库是空的，会通过 legacy 端口把 `--db` 里已有的 v3 存档（含 profile / roles / usedCodes / activeRun；`/api/run` 缺失时退回 localStorage 的 run）一次性导入 v4；v3 库本身**不被改写**，仍可供 `?store=v1` 继续使用，也天然充当迁移前的备份。

### 3. fallback：local 不可达 / v4 打不开都回退 v1，不白屏

- `local` 主库 `open()` 失败（serve.py 没起、RPC 404/501、被别的静态服务器托管、显式 `?localBase=` 指到不可达地址）→ `DualWriteStorePort` 的 `fallback` 切到 legacy：http 上 `serve.py` 在就落回 v1 的 `/api/*` SQLite，不在就落回 localStorage；页面停在主页，`fellBack:true`。
- `?store=v4` / `file://` 默认的 `BrowserSqliteStore` 本次也补上 `fallback: legacy`：此前 `open()` 失败只会让 `StoreCompat` 进入 error 状态、页面留在失效的端口上；现在 IndexedDB 不可用（`NOT_OPEN`）等失败会切回 legacy localStorage，`store-mode.js` 既有的 `fellBack` 分支把 `isekai.store.mode` 记为 `v1` 并显示失败报告/提示，下次裸开不再反复重试 v4。
- `remote` 的 `fallback` 不变。

### 4. M6：v4 主路径停止回写 legacy localStorage

`DualWriteStorePort` 增加 `mirror` 选项（默认 `true`，见下）：

- **v4 主路径（`?store=v4` / `?store=local` / `?store=remote`、`file://` 默认、`http(s)` 默认）一律传 `mirror:false` + `seedFrom:'secondary'`**：
  - 首次 `open()`：primary 打开 → secondary（legacy）打开 → 仅在 primary 为空且 legacy 非空时 `commitCheckpoint(reason:'bootstrap-import')` 一次性导入 → **`_detachSecondary()`**：关闭并置空 `secondary`，`secondaryReady:false`。
  - 之后 `commitCheckpoint` / `recordLife` / `collectAwardBall` / `clearRun` / `savePluginState` 只写 primary；`_mirror` / `_compare` 在 `mirror:false` 或 secondary 已断开时直接 no-op。`getStatus()` 暴露 `mirror`。
  - 因此 profile / activeRun / 经验雨 / 人生流水 / 插件状态都不再回写 `isekai.meta.v1` / `isekai.run.v1`。
- **`?dualwrite=1` 保持 observation 方向**：`primary=LegacyStorePort`、`secondary=BrowserSqliteStore`、`mirror` 默认 `true`，仍做 seed + 逐次镜像 + 快照 diff 观察（ADR-0038）。
- `seedFrom` 语义被收窄为「一次性的导入方向」：`secondary` 不再意味着持续双写；持续双写只由 `mirror:true` 表示。
- **为什么不是把镜像代码整段删掉**：`?dualwrite=1` 观察模式仍需要镜像；而 fast gate 的 `tools/test_dual_write.mjs` 不在本次写范围、且直接断言默认 `{primary, secondary}` 会镜像写入。因此保留默认 `mirror:true`，由所有主入口显式 `mirror:false` 关闭；M6 的「停止长期双写」由主入口契约与测试锁住，而不是靠删 API。取舍记入「未做」。

### 5. 「回到 v1 存档」语义改变（M6 的直接后果）

旧语义：v4 写入会镜像回 localStorage，所以 `回到 v1 存档` 看到的是最新进度（经验雨除外）。
新语义：legacy localStorage 在迁移时冻结，`回到 v1 存档` 回到的是**迁移前的 v1 快照**（若迁移时 v1 为空则是空档）；v4 期间的所有新进度只在 v4 里。

- v4 数据**不删除**；回滚后点「启用 v4 存档」会跳过导入（v4 非空）并继续用已有 v4 数据；v1 预览里的「当前 v1 存档」只是冻结副本。
- 文案更新（`web/store-mode.js`）：回滚 confirm、迁移预览 note、迁移报告 note 都明确「v4 存档会保留，但 v4 期间的新进度不会再写回 v1；回到 v1 看到的是迁移前的旧存档（或空档）」。
- 备份/一次性报告机制不变：`file://` 自动导入仍在脚本头部同步抓 `isekai.store.backup.v1`，写 `isekai.store.autoimport.v1` 与 `isekai.store.migration.report.v1`。既然不再有回写覆盖，备份捕获不再有竞态，但保留原实现避免回归。
- `http(s)` 默认 local 没有「回到 v1」按钮（`store-mode.js` 对 local/remote 仍隐藏该控件）；回旧路请显式 `?store=v1`。首次 local 导入不写迁移报告/备份到 localStorage——`--db` 的 v3 库本身就是未改动的备份。

## 取舍

1. **回滚不再包含 v4 期间进度**：这是 M6 的核心代价，换来的是单一写入真相、不再长期双写两套存储。想保旧进度可在 v4 里保持不动（v4 数据保留），或继续使用 v4；需要导出/迁移仍走后端能力或 SQLite 文件，不在本次 UI 范围。
2. **`mirror` 默认仍为 true**：为了 `?dualwrite=1` 与不在写范围的 `test_dual_write.mjs`；主路径全部显式 `false`。若后续要彻底删除镜像路径，需同时更新该测试并决定 `?dualwrite=1` 的去留。
3. **记忆 `v4` 在 http 上仍走 IndexedDB**：记忆优先于协议默认是 ADR-0057 的既有规则；本次不改。此类用户不会自动落到 local，需要清 `isekai.store.mode` 或显式 `?store=local`。
4. **http 上 legacy 源可能来自「v3 库 + localStorage 兜底」**：`LegacyStorePort` 的 `_profile()` 先看 `legacy.snapshot`（http 上由 `/api/save` 填），activeRun 先看 `/api/run`、失败才退 localStorage。与 `?store=v1` 的实际读写语义一致，不新增第二种来源。
5. **serve.py 的 v4 RPC 同源且无 CORS**：这是有意的安全边界；`file://` 场景继续用 `store_server.py` 的 `*`（ADR-0041 已声明是单机原型、无认证）。两者共用同一 `Store/dispatch`，不产生行为分叉。
6. **`--v4-db` 默认在 `saves/`**：与 `saves/isekai.db` 并列、同在 `.gitignore`；正式存档目录仍只有运行期库，没有新增受控文件。

## 测试改动与验证

更新/新增的断言：

- `test_store_default.mjs`：协议默认改为 `file://`→v4、`http(s)`→local；记忆优先级、显式 `?store=`、`?dualwrite=1`、localStorage 抛异常、`?store=bogus` 回退默认全部按新表锁住；额外锁住记忆只认 `v1`/`v4`。
- `test_store_mode.mjs`：新增 M6 断言——v4 默认 `mirror:false`、secondary 断开；导入后写 v4 level 6 / `usedCodes`，legacy localStorage 仍是迁移前的 level 4；回滚后 v1 页面 hydrate 到 level 4（而不是 6）；回滚 confirm / 预览 note / 报告 note 含新语义；`?store=v4` 回到已有 v4（level 6）且不重导入、不改写 legacy。
- `test_v4_entry.mjs` / `e2e_v4.mjs`：`?store=v4` 导入一次、`mirror:false`、secondary 断开；v4 期间 v1 localStorage 不增长；走完一世后 legacy `isekai.meta.v1`/`isekai.run.v1` 仍为空。
- `test_local_entry.mjs`：Part A（显式 `?store=local&localBase=store_server.py`）补 M6 冻结断言；新增 Part B（`serve.py` 同源）：bare `http://127.0.0.1:PORT/` → mode local、同源 RPC、无 sql.js、v3 库导入 v4（level/usedCodes/activeRun）、v4 写入只进 v4（v3 `/api/save` 不变、localStorage 不增长）、重载不重导入；http 上 RPC 不可达 fallback 到 v1 SQLite；同源 `?store=v1` 不加载 local 适配器/dualwrite 且仍读到 v3 数据。
- `e2e_local.mjs`：改为 bare `http://127.0.0.1:PORT/` 走完一生；断言 live 进 v4 库、v3 库与 localStorage 都没有被默认 local 写入。
- `test_dual_write_entry.mjs`：`?dualwrite=1` 仍 `mirror:true` + secondary 就绪；裸 v4 默认 `mirror:false` + secondary 断开。
- `test_dual_write_browser.mjs`：新增 `mirror:false` 的 import-only 用例：导入一次后写 v4，legacy 数据不动、secondary 已丢弃。
- `test_fallback_mode.mjs`：新增「IndexedDB 不可用」用例：裸 `file://` 默认 v4 打不开 → fallback legacy、记住 `v1`、下次裸开直接 v1 且不加载 sql.js/不建 dualwrite 端口；回退后仍能进世界。
- 浏览器测试导航 URL 口径不变：六套 v1 E2E 仍钉 `?store=v1`，`e2e_v4` 仍显式 `?store=v4`；`e2e_local` 改为验证协议默认（不再带 `?store=local`）。

本机验证（Python 3.8.6 / Node v24.19.0 / 本机 Chrome；依赖在仓库外 `_tmp`）：

```text
node tools/test_store_default.mjs      STORE DEFAULT TEST PASS
node tools/test_store_mode.mjs         STORE MODE TEST PASS
node tools/test_v4_entry.mjs           V4 ENTRY TEST PASS
node tools/test_local_entry.mjs        LOCAL ENTRY TEST PASS + HTTP DEFAULT LOCAL TEST PASS
node tools/e2e_local.mjs               LOCAL E2E PASS（bare http 默认 local 走完一生，lives=1）
node tools/e2e_v4.mjs                  V4 E2E PASS（?store=v4 走完一生，lives=1，legacy localStorage 仍空）
node tools/test_dual_write_entry.mjs   DUAL WRITE ENTRY PASS + V1 PINNED ENTRY PASS + DEFAULT ENTRY V4 PASS
node tools/test_dual_write_browser.mjs DUAL WRITE BROWSER TEST PASS
node tools/test_dual_write.mjs         DUAL WRITE TEST PASS
node tools/test_fallback_mode.mjs      FALLBACK MODE TEST PASS
node tools/test_resource_chain.mjs     RESOURCE CHAIN TEST PASS
node tools/test_resource_cache_protocols.mjs  RESOURCE CACHE PROTOCOLS TEST PASS（自建静态服务器无 RPC → http 默认 local 自动 fallback）
node tools/test_remote_entry.mjs       REMOTE ENTRY TEST PASS（remote 主路径亦为 import-only）
node tools/test_api_v1.mjs / test_remote_store.mjs / test_export_import.mjs / test_hosted_browser.mjs  PASS
六套 v1 E2E：e2e(xiuxian) / e2e_meta / e2e_gift / e2e_media / e2e_run / e2e_award  PASS
node tools/check.mjs --json            ok=true（fast gate：20 pass、5 个 reverse-* 因无 source APK skip）
```

另手工验证：`python tools/serve.py --port 8905 --db _tmp/.../v3.db --v4-db _tmp/.../v4.db`
启动后，未发 RPC 时 v4 库文件不存在；一次 `status` RPC 后创建并返回 `backend=local-sqlite`；
`--db` 与 `--v4-db` 指向同一文件时启动即报错退出。

## 未做 / 遗留

- **没有彻底删除镜像写代码**：`DualWriteStorePort` 仍保留 `mirror` 能力（默认 true，只给 `?dualwrite=1` 与 `test_dual_write.mjs`）；彻底删除需同步改该测试并决定观察模式去留。`web/store.js` 这条 legacy 写路径仍完整保留（`?store=v1` 与 fallback 需要）。
- **`?store=v1` 在 http 上仍写 localStorage**（`store.js` 的 `push`/`saveRun` 行为），这是 v1 既有契约，未改；它不影响 v4 主路径。
- **local 模式没有一键回滚/切换 UI**：`store-mode.js` 对 local 仍隐藏按钮；`?store=v1` 是显式回旧路入口，暂无「回到 v1 存档」按钮，也没有 local↔v4 的切换引导。
- **没有把 v3 库离线迁移到 v4**：http 默认 local 的首次导入仍走浏览器侧 legacy 端口（与 `?store=local` 相同）；`tools/migrate_v3_v4.py` 未接入 `serve.py`。
- **`remote` 默认晋升未做**；hosted 仍显式 `?store=remote`。
- **中心文档需 Lead 统一更新**（不在本 ADR 写范围内）：`README.md`（「http 默认仍是 v1」「写入仍镜像回 localStorage」「`?store=local` 用 store_server」等段落）、`AGENTS.md` §1/§3、`docs/HANDOVER-V2.md`（§0、§8、第 660-691 行、末尾下一步）、`docs/human/V2-FINAL-DESIGN-STATUS.md`、`docs/human/V2-STOREPORT-COMPAT.md`、`docs/TESTING.md`、`docs/SAVE-FORMAT.md §8`（serve.py 新增 `/api/v1/store/rpc` 与 `--v4-db`）；`web/index.html` 第 205-210 行注释仍写「served page keeps v1 until ?store=local is promoted」（行为已随 `resolve()` 改变，仅注释过时）；`web/adapters/store/README.md` 的默认 RPC 说明只对 `file://` 仍然成立。
- **失败回退的记忆副作用**：v4 打不开时 `store-mode.js` 会把 `isekai.store.mode` 记为 `v1`（既有 ADR-0052 §8 行为）；若只是瞬时失败，用户需再点「启用 v4 存档」才回 v4。local 失败不写记忆，下次刷新仍会尝试 local。
