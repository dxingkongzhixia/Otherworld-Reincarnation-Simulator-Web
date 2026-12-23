# web/app

P5 应用层模块。`web/app.js` 现在只是装配入口；屏幕切换、渲染、事件绑定都在这里。

| 文件 | 状态 | 作用 |
|---|---|---|
| `run-state.js` | 已接入 | 纯函数：buildRun / restoreSession / lifeRecord |
| `boot.js` | 已接入 | 启动/存档探测：bootPersistence |
| `checkpoint-coordinator.js` | 已接入 | app 级 run checkpoint 调度：后端感知 debounce、pagehide/visibilitychange flush、critical |
| `ui.js` | 已接入 | 屏幕切换 `show`、BGM/音频解锁、DOM 工具、主菜单导航 |
| `play.js` | connected | Runtime/flow coordination, resume, plugin lifecycle, terminal persistence, reward and retry order |
| `plugin-play.js` | connected | Sandbox checkpoint/result persistence and WRP callback adapter (`window.PluginPlay`) |
| `play-setup.js` | connected | World roots and selection routing, talent/property setup transitions, WorldCutTo animation lifecycle (`window.PlaySetup`) |
| `play-log.js` | connected | Event rows, inline choices, author votes, scrolling and trimming (`window.AppPlayLog`) |
| `play-death.js` | connected | Death summary, reward/share status and death animation (`window.AppPlayDeath`) |
| `meta-ui.js` | 已接入 | 灵魂强化 / 灵魂羁绊 / 礼包码 / 经验雨 / 人生流水 / Spine 立绘 |
| `event-votes.js` | 已接入 | 事件赞/踩服务（`window.EventVotes`）：批量拉 stats、乐观更新、按 key 串行提交、失败回滚 |
| `strengthen-fx.js` | 已接入 | 强化页吸收/飞行/浮动/经验雨球动画（`window.StrengthenFx`） |
| `scrollbars.js` | 已接入 | SimpleBar 封装（`window.AppScrollbars`）：`#log` 与迁移/导入/冲突预览 |
| `save-transfer.js` | 已接入 | SQLite 存档包导出 / preview / 导入 UI |
| `store-conflict.js` | 已接入 | revision 冲突提示、重新载入、下载本地快照 |
| `ui/*.js` | 已接入 | Preact 组件：`html.js` / `talent-screen.js` / `attrs-screen.js` / `strengthen-screen.js` / `bond-screen.js` / `play-screen.js` / `log-view.js` / `app-shell.js`（无 Preact 时保留手写 DOM 回退） |

装载顺序（`web/index.html`）：`event-votes.js → run-state.js → boot.js → checkpoint-coordinator.js → ui/html.js → talent/attrs/strengthen/bond/play-screen/log-view/app-shell → play-log.js → plugin-play.js → play-setup.js → play-death.js → play.js → strengthen-fx.js → meta-ui.js → simplebar → scrollbars.js → app.js → save-transfer.js → store-conflict.js → remote-auth.js`；
全部是经典脚本 IIFE（不用 `import`；无构建）。`app.js` 创建共享 state 与 Coordinator（基于 `Store.adapter`），
先调用 `IsekaiUI.mountAppShell()` 首次渲染静态壳，把 `ui/play/meta-ui` 装配起来，然后按原顺序初始化：`play.init() → metaUi.init()（Meta.load + refreshDaily + 绑定）→ ui.init()（initAudio + 导航）→ ui.show('home') → window.__isekai → boot()`。入口为 local 一键启动（`serve.py`）或 `?store=remote`；直接 `file://` 只显示静态指引。

## 模块边界

- `app.js`：只做装配、持有共享 state、`window.__isekai` 测试钩子、`boot()` 收尾（badge / `__storageBackend` / `renderLifeHistory`）。
- `ui.js`：不碰业务状态，只读 `state.worldKey` 决定 BGM；持有音频与导航绑定。
- `play.js`: owns runtime/flow coordination and settlement persistence. `play-log.js`, `plugin-play.js`, `play-setup.js`, and `play-death.js` own log, plugin adaptation, setup, and death presentation. Serialization uses `AppRunState`; checkpoint scheduling uses Coordinator.
- `meta-ui.js`：只碰 Meta / 奖励球 / 人生流水；不改 run 状态。

## run checkpoint

`persistRun()` 调 `CheckpointCoordinator.markRun(run, 'app-run')`；Coordinator 是唯一调度者：

- run checkpoint（`markRun`）在所有后端都 **eager（0ms）**：当前这一世必须扛得住立刻刷新/关页。实测 v6 一次
  `commitCheckpoint` 约 2–4ms；若设 400ms，事件后 400ms 内刷新会回退到上一条事件（见 ADR-0062 的 D1/S1–S3 实测）。
- 普通 profile/plugin checkpoint（`markProfile`/`markPlugin`）按后端防抖：v6 仅两种模式
  `local-sqlite` / `remote-sqlite` 统一 400ms；后端未打开前按 0ms（eager）。
- `pagehide` / `visibilitychange → hidden` 作为同一 tick 的兜底 flush（timer 还没触发的那份）。
- `endLife()` 用 `critical('end-life', …)`：先 flush 未落盘的 run，再 `clearRun` + `recordLife`，避免定时器在清掉后
  回写已完成的一世；续玩恢复失败同样先 flush 再 `clearRun`。
- 没有 Coordinator（不加载该脚本的宿主）时退回旧的 `Store.saveRun` 路径。

## 测试

```powershell
node tools\test_app_flow.mjs
node tools\test_app_boot.mjs
node tools\test_runtime.mjs
node tools\test_save_transfer.mjs
```

`test_runtime.mjs` 额外锁住：run checkpoint 在临时 LocalSqliteStore 下 60ms 内落盘（eager）、
普通 checkpoint 的 `debounceFor` 策略（local/remote 400ms / 未打开 0ms）、pagehide 与
visibilitychange→hidden 的 flush、`critical` 先 flush 再 clearRun 且定时器不会回写。
`test_save_transfer.mjs` 锁住存档包导出 / preview / 导入参数和 16 MiB 上限；`test_local_entry.mjs` 覆盖刷新续玩、v6 持久化与断连错误层；
浏览器侧由 `e2e_local.mjs`、`test_restoration_play_ui.mjs`、`test_remote_entry.mjs` 覆盖 local/remote 游玩/续玩/结束流程（ADR-0109 起无 browser 模式）。
