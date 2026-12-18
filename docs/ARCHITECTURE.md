> **2026-12-18 最新口径（ADR-0109，取代下文的三模式描述）**：只保留两种模式——**本地一键启动**（`start-local.bat` / `start-local.sh` → 优先系统 Python，缺失时自动解压并调用 `vendor/python` 内置 Windows/Linux x64 运行库 → `tools/serve.py` → `LocalSqliteStore` 同源 RPC）与**服务器模式**（hosted `server/api_v1.py` + Caddy 根路径跳转 `?store=remote` → `RemoteSqliteStore` + 登录浮层；`deploy/run-hosted.sh` 无系统 Python 时同样使用内置 Linux 运行库）。`BrowserSqliteStore` / sql.js / IndexedDB `isekai-wasm-v5` / `FallbackStorePort` / `sqlite-core.js` / `schema-v6.js` / `?store=browser` 模式记忆均已删除；直接 `file://` 打开不再支持（立即显示 `#file-blocked` 静态指引，不加载 app/Store、不发请求；`?localBase=` 与 `?store=remote&remoteBase=` 仅内部测试钩子），旧浏览器存档直接放弃。本地断连显示 `#boot-error` 重试层，remote 未登录停在上层登录浮层且不写本地 guest 存档。Schema 仍为 v6（`db/schema-v6.sql`），v5 自动迁 v6（ADR-0108）。详见 `docs/decisions/ADR-0109-two-modes-and-embedded-python.md` 与 `vendor/python/README.md`。

> **2026-12-18 存储口径（ADR-0108 取代上一条的 v5 口径；优先于下文历史描述）**：v1 与 v4 仍全盘废弃；当前唯一 `db/schema-v6.sql`（`save_state.data_json` 存 `{profile, activeRun, awardRain, pluginState}`，`lives`/`life_events`/`save_revisions` 保留；新增 `event_votes`/`event_stats`）。v5 库首次打开自动迁到 v6（`profile.eventVotes` 搬入关系表），v4 及更早直接拒绝 `MIGRATION_REQUIRED`。`file://` 默认 `browser` → `BrowserSqliteStore`（IndexedDB 名沿用 `isekai-wasm-v5`）；`http(s)` → `LocalSqliteStore`（`serve.py` 同源 RPC，默认库 `saves/isekai-v5.db`，内部 schema 自动为 v6）；`?store=remote` → hosted API；`?store=v1` / `?store=v4` / `?dualwrite=1` 与旧存储均已移除。事件投票（ADR-0108）：`browser`/`local` 按 profile，hosted 按 IP 哈希每设备一票，`event_stats` 跨账号聚合；hosted 仅对 `--trusted-proxy` 读取 `X-Forwarded-For`。详见 `docs/decisions/ADR-0106-remove-v1-and-v5-document-state.md`、`ADR-0107-discard-v4-and-browser-mode.md`、`ADR-0108-event-votes-relational-and-ip-limit.md`。

# 网页版架构

> 目标：**双击 `web/index.html` 就能玩**。因此没有构建、没有打包器、没有 npm 依赖，全部经典脚本。

## 当前 v6 存储与投票速览（ADR-0106 / 0107 / 0108）

- **Schema**：唯一 `db/schema-v6.sql`（生成 `web/adapters/store/schema-v6.js`）。`save_state.data_json` 存 `{profile, activeRun, awardRain, pluginState}`；`lives`/`life_events`/`save_revisions` 保留；新增 `event_votes`/`event_stats`。v5 库自动迁移到 v6（`profile.eventVotes` 搬进关系表）；v4 及更早拒绝 `MIGRATION_REQUIRED`。
- **适配器**：`BrowserSqliteStore`（sql.js + IndexedDB，库名沿用 `isekai-wasm-v5`）、`LocalSqliteStore`（`tools/store_server.py` / `serve.py` 的 `/api/v1/store/rpc`）、`RemoteSqliteStore`（hosted `server/api_v1.py`）。打开失败由 `FallbackStorePort` 回退 `BrowserSqliteStore`。
- **front-end facade**：`web/compat/store-compat.js` 安装 `window.Store`，除 checkpoint/life/plugin/import-export 外新增 `getEventStats(world, eventIds)` 与 `setEventVote(world, eventId, value)`；`web/app/event-votes.js`（`window.EventVotes`）负责批量读取、订阅、乐观更新、按 key 串行提交与失败回滚。
- **UI**：`web/app/ui/log-view.js` 的 `AuthorBar` 与 `web/app/play.js` 的无 Preact 回退都把赞/踩接到 `EventVotes`；事件静态 `author/like/dislike` 仍只读，显示 = 静态基数 + `event_stats` 增量。`Meta.data` 不再含 `eventVotes`。
- **hosted 投票**：`GET /api/v1/event-stats`、`PUT /api/v1/event-votes`；voter key 为 `ip:<sha256>` 每 IP 每事件一票，`event_stats` 跨账号聚合；`--trusted-proxy` 内的反代才可提供 `X-Forwarded-For`（仅投票，部署模板信任本机 Caddy 回环）。
- **旧文档说明**：下面第 1 节之后仍保留 v1/v4 时代的历史文件列表与加载顺序；`web/store.js`、`legacy-store-port.js`、`dual-write-store-port.js`、`store-mode.js` 等均已删除，以本速览和 `web/index.html` 实际脚本为准。

## 1. 文件与职责

```
web/
├─ index.html      所有界面（9 个 <section class="screen">）+ 脚本加载顺序
├─ style.css       全部样式（深色星空 + 金色描边，配色抄原版）
├─ core/
│  ├─ engine/      ★ 纯逻辑：engine-core.js（事件库 / 一世状态机），engine-entry.js 映射回 window.Isekai
│  └─ meta/        ★ 元进度：meta-core.js（强化 / 羁绊 / 礼包码），meta-entry.js 映射回 window.Meta
├─ store.js        旧存档后端（localStorage / serve.py v1 SQLite）：仅 ?store=v1 与 fallback 直接使用；
│                  v4/local/remote 主路径经适配器，StoreCompat 仍包着它做兼容/回退
├─ audio.js        BGM + 音效 + 静音开关
├─ spine.js        白洛竹 Spine 立绘（懒加载 pixi，WebGL）
├─ adapters/store/ BrowserSqliteStore / LocalSqliteStore / RemoteSqliteStore + sqlite-core / schema-v4
├─ app/
│  ├─ run-state.js  ★ 进行中一世：buildRun / restoreSession / lifeRecord
│  ├─ boot.js       ★ 启动/存档探测：bootPersistence
│  ├─ checkpoint-coordinator.js  ★ run checkpoint 唯一调度者（已接入，ADR-0062）
│  └─ ui.js / play.js / meta-ui.js  ★ 屏幕切换、游玩流程、元进度界面与事件绑定
├─ compat/
│  ├─ store-compat.js      StorePort → legacy window.Store facade
│  ├─ legacy-store-port.js  v1 window.Store → StorePort（桥接期）
│  └─ dual-write-store-port.js  双写/回退包装（v4 主入口 mirror:false；?dualwrite=1 观察时镜像）
├─ runtime/
│  ├─ runtime-context.js   RuntimeContext / selectStore
│  ├─ runtime-boot.js      创建 Runtime 并替换 window.Store
│  └─ store-default.js     存储模式唯一判定（ADR-0057/0061）
├─ app.js          装配入口（只创建 state/Coordinator/模块初始化与 boot）
├─ plugins/        plugin-source-store / plugin-host / plugin-manager / plugin-entry（正式入口，ADR-0063）
├─ ai/             ai-service.js（ADR-0060 预留客户端门面，index.html 不加载）
├─ remote-auth.js  ?store=remote 登录/绑定浮层与常驻登出状态条
├─ store-mode.js   「启用 v4 存档 / 回到 v1 存档」UI
├─ assets/         从 APK 导出的 PNG + 降采样后的 WAV + Spine 图集
├─ vendor/         pixi 7.4.2 + pixi-spine 4.0.6 + sql.js 1.13.0（均 MIT）
└─ data/
   ├─ magic.js      魔幻世界 6188 条事件（生成物）
   ├─ xiuxian.js    修仙世界 4554 条事件（生成物）
   ├─ talents.js    三套天赋表（生成物）
   ├─ meta-data.js  礼物 14 / 对话 10 / 兑换码 3（生成物）
   └─ spine.js      Spine 骨架 + 图集（生成物）
```

**加载顺序**（`index.html` 末尾，不可调换）：

```
data/magic.js → data/xiuxian.js → data/talents.js → data/meta-data.js → data/spine.js
→ resource-loader.js → fallback.js → core/engine/engine-core.js → core/engine/engine-entry.js
→ audio.js → store.js → runtime/store-default.js
→（按模式 document.write 加载 local/remote/browser 适配器与 sql.js）
→ spine.js → compat/store-compat.js → compat/legacy-store-port.js → compat/dual-write-store-port.js
→ runtime/runtime-context.js → runtime/runtime-boot.js
→ core/meta/meta-core.js → core/meta/meta-entry.js
→ app/run-state.js → app/boot.js → app/checkpoint-coordinator.js → app/ui.js → app/play.js → app/meta-ui.js
→ vendor/simplebar/simplebar.min.js → app/scrollbars.js → app.js → store-mode.js →（remote 时 remote-auth.js）
→ plugins/plugin-source-store.js → plugins/plugin-host.js → plugins/plugin-manager.js → plugins/plugin-entry.js
```

加载哪些适配器、谁是 primary，只由 `runtime/store-default.js` 的
`window.IsekaiStoreMode.resolve()` 决定（ADR-0057/0061），`index.html` 与 `runtime-boot.js`
共用同一个结果；优先级 `显式 ?store= > ?dualwrite=1 > 记忆 > 协议默认`。

- `file://` 默认即 v4：`store.js` 之后插入 sql.js / schema-v4 / sqlite-core / BrowserSqliteStore，
  `BrowserSqliteStore` 成为 primary，v1 profile/run 首次自动导入；ADR-0061 起不再把写入镜像回 legacy
  （`mirror:false`），legacy 只做迁移导入源与 fallback。
- `http(s)` 默认即 **local v4**：`LocalSqliteStore` 连 `serve.py` 同源 `POST /api/v1/store/rpc`
  （`--v4-db` 默认 `saves/isekai-v4.db`），不可达时回退 v1；`?store=v1` 仍强制 `store.js`
  原生 SQLite（`/api/*`）并完全不下载 sql.js/WASM。
- `?store=v1` 在任何协议下都强制旧路径，并且完全不下载 sql.js/WASM；
  `?store=v4` 在任何协议下强制 v4；`?dualwrite=1` 是「legacy 为 primary + v4 只观察」。
- `?store=local` 只额外插入 `local-sqlite-store.js`，`?store=remote` 插入
  `remote-sqlite-store.js` 和 `remote-auth.js`。
- `?store=remote` 的身份是服务端下发的 `HttpOnly` cookie，不是页面持有的 token（ADR-0058）：
  「有没有登录」只能问服务端，所以由非敏感提示位 `isekai.remote.ui.v1.sessionId` 决定是否把 hosted
  提为 primary——没提示位就完全不碰 API（干净首屏零请求），有提示位才探测、失败回退 legacy 并弹层。
  `window.__remoteStore` 始终存在（浮层要拿它登录/退出），但没提示位时不包 DualWrite。
  写请求由适配器自动带 `X-CSRF-Token`；服务端同时校验 Origin/Referer 与 `Content-Type`。
- 会话有效时主页显示常驻云端状态条 `#remote-account`（`云端 · 名字 · 退出云端`，ADR-0059）：
  登录浮层会在确认会话后隐藏自己，登出入口不能只长在浮层里。名字依次取 `__remoteStore.account` →
  `Store.getStatus().account` → `isekai.remote.ui.v1.displayName`，一个都没有时退回「已登录」，
  控件本身仍然可见——它存在的意义是「能登出」。

无论走哪个模式，`store.js` 都仍在底层；`runtime-boot.js` 把它包成 LegacyStorePort（再按需包一层 DualWriteStorePort），并通过 StoreCompat 替换 `window.Store`。因此页面里的 `window.Store` 永远是 StoreCompat facade，不是原始 v1 Store。

数据文件挂到 `window.__WORLD_MAGIC__` / `__WORLD_XIUXIAN__` / `__TALENTS__` /
`__META_DATA__` / `__SPINE__`；`engine-entry.js` 挂 `window.Isekai`；`meta-entry.js` 挂 `window.Meta`；
`audio.js` 挂 `window.GameAudio`；`store.js` 挂 `window.Store`；`spine.js` 挂 `window.SpineView`。

> `meta-core.js` 必须排在 `store.js` 之后（`Meta.save()` 走 `Store.push()`），
> `data/spine.js` 必须排在 `spine.js` 之前。
> 旧 `web/engine.js` / `web/meta.js` 副本已删除（ADR-0062）；模拟与测试都直接用 core。

## 2. 为什么是 IIFE + 全局变量

`file://` 下 Chrome 禁止 `<script type="module">`（跨域限制），所以：

- 每个文件都包在 `(() => { ... })();` 里，避免顶层 `const` 冲突
- 通过 `window.Xxx` 暴露接口
- **不要改成 `import/export`**，否则双击就打不开了

## 3. 数据格式（core/engine/engine-core.js 的 `F` 常量）

事件被压成定长数组以省体积，下标见 `core/engine/engine-core.js` 的 `F` 对象：

```js
const F = { pid: 0, content: 1, weight: 2, years: 3, jump: 4, yes: 5, no: 6, type: 7, ismain: 8,
            site: 9, issite: 10, isprofession: 11, profession: 12, talent_id: 13, istalent_id: 14,
            deltalent: 15, branchyears: 16, str: 17, ..., lesscharm: 32, isstr: 33, ..., ischarm: 40 };
```

改字段顺序 = **同时改 `tools/build_web_data.py` 的 `FIELDS`**，否则数据全错。

## 4. 引擎（core/engine/engine-core.js）

```
World      事件库：id → Rec，pid → 池；roots = pid==id 的事件
Rec        单条事件的只读包装（weight/years/jump/hasChoice/isEnd…）
Session    一世：attrs、year、talents、consumed、current、history
```

`Session` 的关键方法（全部对应反汇编里同名方法，见 REVERSE.md）：

| 方法 | 对应原版 |
|---|---|
| `canUse(rec)` | `game_state.can_use` |
| `branchYearOk(rec, year)` | `event_database.branch_year_ok` |
| `pickFatherEvent(year)` | `event_database.pick_father_event` |
| `pickJumpTarget(src)` | `event_database.pick_jump_target` |
| `applyEvent(rec)` | `game_state.apply` + `game_session.apply_effects` |
| `yearChange(rec, lastYear)` | `game_session.year_change` |
| `enter(rec, lastYear)` | `game_session.enter`（`ismain==2` 自动连播） |
| `start(rootId)` | `game_session.start` + `find_life_root` |
| `choose(yes)` | `game_session.choose` |
| `proceed()` | `game_session.proceed` |
| `snapshotAttrs()` / `describeDelta(before)` | `game_session.snapshot_attrs` / `describe_delta`（属性变化文案） |
| `hasTalent(id)` / `addTalentId(id)` / `removeTalentId(id)` | `PlayerMod.talentId` 的增删查（事件发天赋、羁绊天赋都走这里） |
| `toSaveData()` / `restore(save, extras)` | `save_system.save` / `game_session.restore`（中途续玩） |

> 天赋有**两套**表示：`session.talentIds` 是 `Set<int>`（等价 `PlayerMod.talentId`，纯 id，`can_use` 判它）；
> `session.talents` 是天赋表里真有记录的那些（用于显示名字/加成）。
> 羁绊解锁的 89–93 只进前者 —— 天赋表里没有这几条。

**只读约定**：引擎不写 localStorage、不碰 DOM，方便 `tools/simulate.mjs` 直接批量跑。

## 5. 元进度（core/meta/meta-core.js）

```js
Meta.load()/save()             localStorage['isekai.meta.v1']
Meta.upgradeOnce()             exp_for_level 曲线，返回升级数
Meta.addPoint(field)           加点
Meta.resetPoints()             重置并返还
Meta.sendGift(giftId)          扣灵元、限次数、加好感
Meta.redeemCode(text)          礼包码（不区分大小写、一次性）
Meta.awardLifeExp(n)           一世结束发经验（原版是经验雨小游戏）
Meta.beginAwardRain(total)     把结算经验拆成 20–29 颗待收集奖励球
Meta.collectAward(id)           单颗入账并保存；重复点击幂等
Meta.bondTalents()             羁绊天赋 89–93 的解锁状态（档位 + 等级门槛）
Meta.bondTalentIds()           本局开局应带上的羁绊天赋 id（app.js 塞进 Session）
```

数据结构见 `core/meta/meta-core.js` 的 `blank()`：`level / unExperience / useProgressExp / attribute / resetUnmber /
powerAtt / wisdomAtt / physiqueAtt / familyAtt / giftTalents / giftsToday / giftDay / usedCodes / roles[]`。

> ⚠ **没有 `currency`**：灵元和「未使用经验」在原版是同一个字段 `PlayerSaveData.unExperience`，
> 送礼与升级抢一个池子。证据与来龙去脉见 [SAVE-FORMAT.md §3](SAVE-FORMAT.md#3-关键修正灵元与未使用经验是同一个字段)。

## 6. 界面流程（app.js）

```
home ──enter──> world ──选择──> attrs ──确认──> talents ──选一个──> play ──结束──> death
  ├──resume─────> play（有进行中的一世时，主菜单多出「继续上一世」）
  ├──strengthen──> 强化（经验雨 / 升级 / 加点，返回 home）
  ├──bond────────> 羁绊（返回 home）
  └──giftcode────> 礼包（返回 home）
```

- 屏幕切换：`show('id')` 给对应 `<section>` 加 `.active`（`app/ui.js`）
- 开局属性来自 `Meta.data` 的四项（`saveBaseAttrs()`），对应原版从 `PlayerSaveData` 拷入
- 开局天赋 = 选中的那个 + `Meta.bondTalentIds()`（羁绊天赋 89–93）
- 每次进入新事件都会 `renderHud()` + 追加新增 history；`ismain==2` 自动链的中间事件和各自 delta 也会显示
- 每条事件后 `persistRun()` 落一份「进行中的一世」（经 Coordinator，run 全后端 eager）；主菜单的 `#btn-resume` 由 `paintResume()` 控制显隐
- SQLite 启动后主菜单通过 `Store.lives()` 显示最近 10 条历史人生；file:// 后端没有流水时隐藏

## 7. 想加东西时

| 想加 | 改哪 |
|---|---|
| 新世界 | `tools/build_web_data.py` 的 `WORLDS` + `index.html` 的世界卡片 + `app.js` 的 `WORLD_DATA` 与 `bgmFor()` |
| 新界面 | `index.html` 加 `<section id="screen-xxx">`，`web/app/{ui,play,meta-ui}.js` 里加 `show('xxx')` 与渲染函数（`app.js` 只做装配） |
| 新养成系统 | `core/meta/meta-core.js` 加字段 + 方法，`index.html` 加界面；**同时**改 `blank()` 默认值、`store.js` 的 `STATE_KEYS`、`serve.py` 的 `PLAYER_COLS`/`DEFAULTS`、`db/schema.sql` |
| 新音效 | 丢进 `web/assets/audio/`，在 `audio.js` 的 `SFX` 表加一行，按钮上写 `data-sfx="键名"` |
| 换美术 | 覆盖 `web/assets/*.png`，文件名与 CSS 里引用一致即可 |
| 换 Spine 模型 | 替换 `assets/textassets/skeleton.txt` + `atlas.txt` + 贴图，重跑 `tools/build_web_spine.py`；`web/spine.js` 里只有 `SKELETON_URL` 这个常量带模型名 |

## 8. 存档后端（store.js）

```
Store.init()        file:// → 'local'；http:// 且 /api/health 应答 → 'sqlite'
Store.hydrate(d)    用库里那份覆盖内存（启动时调一次）
Store.push(d)       localStorage 立刻写 + SQLite 防抖 400ms 异步推
Store.recordLife(r) 一世结束记流水（只有 SQLite 后端有效）
Store.loadRun()     读进行中的一世（SQLite 的 run_save 或 localStorage['isekai.run.v1']）
Store.saveRun(run)  每条事件后落一次（local 立刻写，SQLite 防抖 400ms）
Store.clearRun()    一世结束/主动重开时删掉
```

进行中的一世（原版 `isekai_save.json`）与元进度是**两份独立的存档**：
前者随一世生灭，后者跨世累积。字段对照见 [SAVE-FORMAT.md §5](SAVE-FORMAT.md#5-isekai_savejson--save_data)。

`Meta` 的业务逻辑全部同步，只在启动时 hydrate 一次、每次 `save()` 后异步 push 一次，
所以业务代码完全感觉不到后端差异。**localStorage 是缓存，SQLite 是账本。**

启动时序（`app.js` 末尾的 `boot()`）：

```
Meta.load()          ← 先读 localStorage，保证 Meta.data 永不为空
Meta.refreshDaily()
initAudio()
boot(): Store.init() → [sqlite] hydrate → 刷新页脚提示
```

表结构与接口协议见 [SAVE-FORMAT.md](SAVE-FORMAT.md)。

## 9. 音频（audio.js）

- `SFX.bgm(key)`：`home` / `magic` / `xiuxian` 三首，同名不重启；`show()` 里按当前屏幕和世界自动切
- `SFX.sfx(key)`：`ui` / `back` / `upgrade` / `attr` / `loading` 五类
- 全局事件委托：任何 `<button>` 默认播 `ui`，写了 `data-sfx` 就播对应的（`data-sfx="none"` 可静音单个）
- 自动播放限制：不主动 play，先记 `wanted`，第一次 `pointerdown`/`keydown` 才 `unlock()` 补播
- `SFX.toggle()` 静音，偏好存 `localStorage['isekai.audio.v1']`
- BGM 的 `<audio preload="none">`，30 MB 音频不会一进页面就全下

## 10. Spine 立绘（spine.js）

懒加载（第一次进羁绊页才拉 pixi，约 800 KB）。运行时**不发任何网络请求**：

| 资源 | 怎么拿到 |
|---|---|
| 骨架 JSON | 已在 `data/spine.js` 里；挂一个 `PIXI.settings.ADAPTER.fetch` 伪装成 Response |
| 图集文本 | 手工 `new PIXI.spine.TextureAtlas(text, (page, cb) => cb(baseTexture))` |
| 图集贴图 | `<img>` 标签加载（`file://` 只拦 fetch/XHR，不拦 img） |

失败静默降级：`SpineView.status` 变 `'failed'`，`.spine-on` 不加，静态头像继续显示。
`SpineView.next()` 换下一段动画（羁绊页左下角「换动作」）。

> 这个绕法是被 `file://` 逼出来的，不是设计偏好。若以后改成分发形态（本地服务器/桌面壳），
> 可以退回 `PIXI.Assets.load('assets/spine/bailuozhu.json')` 一行搞定——那两份标准文件
> `build_web_spine.py` 也一并生成了。

## 9. ???????SimpleBar?

???????? `#log` ?? `web/vendor/simplebar/` ? MIT SimpleBar 6.3.3 ??????

- `web/app/scrollbars.js` ? DOM ?????? `[data-scrollbar-enhance]`???????
  `AppScrollbars.append/clear/setText/scrollToBottom` ?? SimpleBar ? content wrapper??????
  `#log.innerHTML` ???? `textContent`???? SimpleBar ? wrapper?????????????
- ??????????????? `#log`??????? / ???? / ???????????
  `#store-migrate-body` / `#save-transfer-body` / `#store-conflict-body`?
- SimpleBar ??/?????????? `overflow-y:auto`????????????????
- `file://` ?????? vendor ??????????
