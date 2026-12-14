# ADR-0062：应用层收尾 —— app.js 拆分、CheckpointCoordinator 接线、删除旧 engine/meta 兼容副本

- 状态：已接受（P5 收尾）
- 日期：2026-12-14
- 关联：`web/app.js`、`web/app/{ui,play,meta-ui,checkpoint-coordinator}.js`、`web/index.html`、`web/core/{engine,meta}/`、`tools/{simulate,test_core_equivalence,test_runtime,e2e_run}.mjs`、ADR-0026、ADR-0027、ADR-0028、ADR-0029、ADR-0037、ADR-0057

## 背景

P5 前四部分完成后遗留三件事：

1. `web/app.js` 仍是一个 616 行的单文件，屏幕切换、渲染、事件绑定、run 续玩、boot 收尾全在一起；
2. `web/app/checkpoint-coordinator.js` 是原型：`web/index.html` 不加载它，`app.js` 也不创建它；
3. `web/engine.js` / `web/meta.js` 兼容副本仍在，与 `web/core/` 的实现重复（ADR-0027 遗留）。

**先纠正一个任务描述里的假设**：拆分前的 `app.js` 里并没有 debounce / pagehide / visibilitychange 逻辑。运行中一世的落盘路径是
`persistRun() → Store.saveRun() → StoreCompat 微任务合并 → StoreCompatAdapter._commit → LegacyStorePort → v1 store.js`
（`store.js` 同步写 localStorage，SQLite 推送自带 400ms 防抖）。所以“把 Coordinator 接入入口”不是替换一段已有代码，而是把它变成 run checkpoint 的**唯一调度者**，同时把生命周期 flush 与 critical 顺序收进来。

## 决策

### 1. `app.js` 拆成装配入口 + 三个 UI 模块

全部保持经典脚本 + IIFE（`file://` 双击可开，不用 `import`）；`app.js` 只保留共享 `state`、世界数据表、Coordinator 创建、模块装配、`window.__isekai` 测试钩子与 `boot()` 收尾。

| 文件 | 行数 | 职责 |
|---|---|---|
| `web/app.js` | 125（原 616） | 装配入口：state、WORLD_DATA/TALENTS、Coordinator、模块初始化顺序、`__isekai`、`boot()` |
| `web/app/ui.js` | 98 | DOM 工具（`$` / `escapeHtml`）、`show()` 屏幕切换、BGM/音频解锁、`#btn-enter` 与 `[data-back]` 导航 |
| `web/app/play.js` | 380 | 世界选择 → 属性分配 → 天赋 → 游玩 → 结算；`persistRun` / `resumeRun` / `paintResume` / `endLife` |
| `web/app/meta-ui.js` | 227 | 灵魂强化 / 灵魂羁绊 / 礼包码 / 经验雨 / 人生流水 / 羁绊 Spine 立绘 |
| `web/app/checkpoint-coordinator.js` | 194（原 108） | run checkpoint 唯一调度者：后端感知 debounce、pagehide/visibilitychange flush、critical 顺序 |
| `web/app/run-state.js`、`web/app/boot.js` | 62 / 49 | 未改（ADR-0028 / ADR-0029） |

- 共享状态集中在 `app.js` 的 `state`（`world/worldKey/rootId/session/pendingTalents/points/baseline/runSave`），通过工厂参数注入，不把 UI 私有变量挂到 `window`；`ui.js` 只读 `state.worldKey` 决定 BGM。
- 初始化顺序保持原语义：`play.init()`（世界卡片、按钮绑定）→ `metaUi.init()`（`Meta.load()` + `refreshDaily()` + 绑定）→ `ui.init()`（`initAudio()` + 导航）→ `ui.show('home')` → 挂 `__isekai` → `boot()`。`Meta.load()` 仍在 `initAudio` 前、`show('home')` 仍在最后。
- 渲染 DOM、文案、事件处理逐段照搬；未改玩法语义。只删掉了 `app.js` 里一个从未被引用的 `BASE_ATTRS` 常量。
- `web/index.html` 在 `app/boot.js` 与 `app.js` 之间增加 4 个 `script`：`checkpoint-coordinator.js`、`ui.js`、`play.js`、`meta-ui.js`。**插件脚本区域未动**（留给 Lead / task-3）；`store-mode.js`、`remote-auth.js`、`?store=` 相关脚本位置不变。
- `window.__isekai` 的 getter / 方法签名、`#btn-resume` 文案、日志/结算 DOM、`data-sfx` 设置全部保持。

### 2. CheckpointCoordinator 真正接入，并按数据完整性区分 run 与普通 checkpoint

- `app.js` 用 `Store.adapter` 创建唯一 Coordinator，并 `bindPageLifecycle(window)`；没有 `Store.adapter` 或未加载 Coordinator 的宿主退回旧的 `Store.saveRun`。
- `persistRun()` 改为 `checkpoint.markRun(runSave, 'app-run')`（仍先 `AppRunState.buildRun`）。
- `endLife()` 把“清 run + 记人生流水”放进 `checkpoint.critical('end-life', finish)`：先 `adapter.flush()` + `coordinator.flush()`，再 `clearRun()`、`recordLife()`；`resumeRun()` 恢复失败同样用 `critical('resume-failed', () => Store.clearRun())`。
- debounce 策略（`debounceFor(backend)`，`window.CheckpointCoordinator.debounceFor` 可测）：
  - `markProfile` / `markPlugin`（普通 checkpoint）：v1 legacy（`local`/`sqlite`）0ms——`store.js` 已同步写 localStorage 并自带 400ms SQLite 防抖；v4/local/remote（`browser-sqlite`/`local-sqlite`/`remote-sqlite`）400ms；后端未打开前 0ms。
  - `markRun`（当前这一世）：**所有后端 0ms（eager）**。显式 `options.debounceMs` 同时覆盖两个窗口，`options.runDebounceMs` 只覆盖 run 窗口（测试用）。

#### 为什么 run 不套 400ms：实测证据

在真实 Chrome（headless，`file://…/index.html?store=v4`，独立 browser context、干净 profile）里跑了对照实验；`commitCheckpoint` 实测一次约 **2–4ms**。

| 场景 | run checkpoint 策略 | 结果 |
|---|---|---|
| 事件后 0ms / 80ms 刷新（E1/E2） | eager | 刷新后 `activeRun` 是最新事件，续玩回到刷新前事件 —— PASS |
| 事件后同一 tick `location.reload()`（R1）/ click 后立即 `page.reload()`（R2） | eager | 已推进到第 3 条事件，`activeRun.eventsPlayed=3`，续玩显示「第 3 条事件」—— PASS |
| 事件后 80ms 刷新（B） | eager | 续玩回到刷新前事件（D1/eager 对照）—— PASS |
| 事件后 80ms / 150ms / 300ms 刷新（D1、S1–S3） | 400ms debounce | 刷新后 `activeRun` 只剩**上一条事件**，续玩回退 —— FAIL |
| 手动 `dispatchEvent(pagehide)` 后等 300ms 再刷新（S4） | 400ms debounce | 能落盘 —— handler 正常 |
| `visibilitychange → hidden` 且页面保持存活（C，临时把 run 窗口调成 400ms 以制造 pending） | 400ms debounce | pending run 已落 v4 —— PASS |

结论：v4 的 `commitCheckpoint` 含 SQLite 事务 + IndexedDB 写入，是异步的；`pagehide`/`visibilitychange` 里的 async flush 链路来不及在 unload 前完成 IndexedDB 写入。400ms 的 run 窗口会把“事件后 400ms 内刷新/关页”变成回退到上一条事件，而旧代码本就是每个事件提交一次、没有这个窗口。**数据完整性优先于批处理**：run checkpoint 保持 eager；pagehide/visibilitychange 仍保留，作为“timer 还没触发就卸载/切后台”的同 tick 兜底；普通 profile/plugin checkpoint 的后端感知 400ms 机制保留给未来走 Coordinator 的普通写入。

> 当前 app 的 profile 写入仍走 `Meta.save() → Store.push → StoreCompat` 微任务提交，未经过 Coordinator；所以目前 app 实际使用 Coordinator 的是 run mark、生命周期兜底与 critical 顺序。这一点在“遗留”里列明。

### 3. 删除旧 `web/engine.js` / `web/meta.js` 兼容副本

- `tools/simulate.mjs`：改加载 `core/engine/engine-core.js`，取 `window.IsekaiCore`；输出与基线一致（magic 平均事件 88.5、平均寿命 16.1；xiuxian 72.5 / 48.5）。
- `tools/test_runtime.mjs`：改加载 `core/engine/engine-core.js` + `engine-entry.js`、`core/meta/meta-core.js` + `meta-entry.js`（与 `index.html` 同一条 core → entry 映射），并补 `compat/legacy-store-port.js` 供新用例使用。
- `tools/test_core_equivalence.mjs`：旧/新对比已无对象，改为 **core 行为基线自检**：
  - 40 个 seed 的 engine 运行（固定选择模式）→ 结构断言（finished / history 长度 = eventsPlayed / save_data 14 字段 / eventId 仍为 number / 魔法事件池 6188 根 160）+ SHA-256 摘要；
  - meta 操作序列（`upgradeOnce` ×300、`addPoint`、`resetPoints`、羁绊天赋 89、礼包码 `test` 一次成功一次拒绝、经验雨开雨/收球、送礼/未知礼物、`refreshDaily`、`talkFor`）→ 结构断言 + SHA-256 摘要；用固定时钟 `2026-12-14T04:00:00Z` 与真实 `web/data/meta-data.js`，消除日期/星期漂移；
  - 断言旧副本不存在、`index.html` 加载 core 且不再加载 `engine.js`/`meta.js`；
  - 冻结摘要：engine `3aeef0bb84f8d9de26df8033c2fa925ae1d80dd278924d85d5d2d25e0ee23a2a`，meta `103a4927120285793c228144579b43ca2c308da5b41ca20afeabcdaef1f37b60`。**有意改玩法时**需在同一次提交里更新摘要并写进 ADR。文件名保留，`tools/check.mjs` 的 `core-equivalence` 步骤不变。
- 更新 `web/core/engine/engine-core.js`、`web/core/meta/meta-core.js` 的过时头部注释（只改注释，不改逻辑；Lead 批准该两文件进入本任务范围）；更新 `web/core/README.md`、`web/app/README.md`。
- `git grep` 确认 `web/` 与 `tools/` 无旧副本引用后删除两文件（`web/engine.js` 489 行、`web/meta.js` 427 行）。

## 测试与证据

### Node（无需浏览器）

```text
node tools/simulate.mjs 60                OK（输出与改动前一致）
node tools/test_core_equivalence.mjs      PASS engine-core self-check (40 seeds) + PASS meta-core self-check
                                          CORE SELF-CHECK PASS
node tools/test_app_boot.mjs              APP BOOT TEST PASS
node tools/test_app_flow.mjs              APP FLOW TEST PASS
node tools/test_runtime.mjs               PASS CheckpointCoordinator eager run + profile debounce (v1 0 / v4 400ms)
                                          + pagehide/visibilitychange + endLife order
                                          PASS RuntimeContext + CheckpointCoordinator + v1 engine/meta/Store bridge
node tools/check.mjs --json               ok=true（fast gate 25 步：20 pass、5 skip；skip 均为缺 source/*.apk 的 reverse-* 步骤）
```

`test_runtime.mjs` 新增并锁住：

- `debounceFor`：`local`/`sqlite`→0，`browser-sqlite`/`local-sqlite`/`remote-sqlite`→400，未知→0；
- run **eager**：真实 `StoreCompat + LegacyStorePort`（v1）与真实 `BrowserSqliteStore`（v4）下，`markRun` 不显式 flush、50ms 内即落盘；`runWindow()` 默认 0；`debounceWindow()` 为 0/400；显式 `runDebounceMs`/`debounceMs` 可制造 pending；
- `pagehide` 与 `visibilitychange → hidden` 对 pending mark 的 flush（显式 400ms 窗口），`visible` 不 flush；
- `critical` 顺序：`markRun`（30ms pending）+ `critical('end-life', clearRun)` 后等 70ms 仍 `loadRun() === null`、`snapshot.activeRun === null`——若先 clear 后 flush（或定时器回写）会失败。

### 浏览器 E2E（`D:\dshWork\_tmp\e2e` 的 puppeteer-core + 本机 Chrome；v1 URL 仍钉 `?store=v1`）

```text
node tools/e2e.mjs xiuxian     E2E PASS（111 条事件走完一生，JS 错误：无）
node tools/e2e_meta.mjs        META E2E PASS
node tools/e2e_gift.mjs        GIFT E2E PASS
node tools/e2e_media.mjs       MEDIA+STORE E2E PASS
node tools/e2e_award.mjs       AWARD E2E PASS
node tools/e2e_run.mjs         RUN E2E PASS（file+http；含新增 4 条断言）
node tools/e2e_v4.mjs          V4 E2E PASS（events=58 choices=12 lives=1）
```

`e2e_run.mjs` **只追加、不改现有断言**：在 file:// 段末尾加“同一 tick `window.__isekai.persistRun()` + 点重开 → 600ms 后 `isekai.run.v1 === null`、`runSave === null`、按钮隐藏、进入结算屏”。负向对照：把 `play.js` 的 `endLife` 临时改成不走 `critical`，该断言失败并打印回写出来的 run（`RUN E2E FAIL (1 项)`）；恢复后 PASS。用例里先置 `session.__awarded = true` 跳过经验雨入账，因为 `Meta.awardLifeExp → Meta.save → Store.push` 会先占住 StoreCompat 队列，让 `clearRun` 的 flush 等待排空，反而把 0ms 定时器排到 clear 之前、掩盖顺序问题。

真实浏览器补充验证（临时脚本在 `D:\dshWork\_tmp\app-check`，不入库）：

```text
A. v1 file:// 同一 tick persistRun + 重开：localStorage/runSave/按钮/结算屏全部正确
B. v4 file:// eager run 下 80ms 内刷新：续玩回到刷新前事件，v4 activeRun 存在
C. v4 file:// 强制 pending（临时把 run 窗口设 400ms）后 visibilitychange→hidden：pending run 落 v4
R. v4 file:// 同一 tick location.reload()：推进到的事件已落 v4，续玩到第 3 条事件
APP CHECK PASS
```

## 后果

- `web/app.js` 616 → 125 行；UI 逻辑落到 `ui.js` / `play.js` / `meta-ui.js`；后续接插件（task-3）或改 UI 不必再碰入口文件。`window.__isekai`、`window.Meta`、`window.Store`、`window.Isekai` 等 ABI 不变。
- run checkpoint 在所有后端 eager：刷新/关页/切后台的续玩行为与拆分前一致（实测证据见上）；pagehide/visibilitychange 仍作为同 tick 竞态兜底。
- 普通 profile/plugin checkpoint 的 400ms 后端感知窗口已实现并被单测锁住，但当前 app 的 profile 写入尚未经过 Coordinator（`Meta.save` 仍走 `Store.push`）；如果以后把 profile 迁移到 `markProfile`，v4/local/remote 会自动获得 400ms 合并，v1 仍 0ms。
- 若未来有人把 run checkpoint 改成防抖，必须同时提供同步恢复槽（localStorage 之类）或接受刷新回退；`pagehide` 的 async flush 不能保证 IndexedDB 写入在 unload 前完成（本 ADR 实测）。
- `test_core_equivalence.mjs` 的摘要是有意的“行为冻结”：正常重构不应改它；改玩法要同步更新摘要并说明。
- 未做/留给他处：
  - `web/runtime/README.md` 里 `engine.js` / `meta.js` 旧引用不在本任务写入范围，已由 storage/Lead 同步为 `web/core/...`（本任务未改该文件）；`git grep -n -E "engine\.js|meta\.js" -- web tools` 只剩本 ADR 相关的说明性注释与“旧副本必须不存在”的断言；
  - `web/plugins/plugin-entry.js` 的 script 标签由 Lead 统一加入 `index.html`（本 ADR 只动 app 模块标签，插件区域未碰）；
  - task-1（storage）正在并行改 `web/runtime/`、`web/compat/`、`tools/serve.py` 等；本 ADR 的测试结果基于当时工作树，`e2e_v4.mjs` / M6 相关结论以 ADR-0061 为准；
  - `tools/check.mjs` 未改（Lead 统一整合）；`test_core_equivalence` 步骤名仍叫 `core-equivalence`。
