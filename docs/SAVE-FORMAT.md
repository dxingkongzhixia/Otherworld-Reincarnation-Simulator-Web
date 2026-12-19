# 存档格式与数据存储（v6 · 两模式）

> 口径以 `AGENTS.md`、`ADR-0106`～`ADR-0109` 为准（2026-12-18）。
> 这份文档回答两件事：
> 1. **原版 APK 怎么存盘**（反汇编 + dump.cs 实证，不是猜的）
> 2. **网页复刻版现在怎么存**（v6 SQLite，local 一键启动 / hosted 服务器两模式）以及两边字段怎么对应

---

## 0. 当前存储口径速览

- 唯一 Schema：`db/schema-v6.sql`，`schema_version = 6`，快照 `formatVersion = 6`。
- 只有两种模式（`web/runtime/store-default.js`）：
  - **local（回环宿主默认）**：`start-local.bat` / `start-local.sh` → `tools/serve.py`（默认 `127.0.0.1:8787`）→ 同源 `POST /api/v1/store/rpc` → `tools/store_server.py` → `saves/isekai-v5.db`（文件名沿用，内部 schema 自动 v6；`--db` 可换）。经局域网 IP 访问本地启动器时显式加 `?store=local`。
  - **remote**：`?store=remote`，或非回环 http(s) 裸入口自动判定（ADR-0126）→ `RemoteSqliteStore` → `server/api_v1.py`（hosted SQLite v6）；其他显式 `?store=` 值回落 local。
- `save_state.data_json` 一份 JSON 存 `{profile, activeRun, awardRain, pluginState}`；`profile.eventVotes` 已废弃并迁出。
- 关系表：`lives` / `life_events` / `save_revisions` / `event_votes` / `event_stats`（hosted 另有 `accounts` 与 `auth_*` 认证表）。
- v5 库首次打开自动迁到 v6（把 `profile.eventVotes` 搬进 `event_votes` 并汇总 `event_stats`）；v4 及更早直接拒绝 `MIGRATION_REQUIRED`。
- 直接 `file://` 打开不再支持（只显示 `#file-blocked` 静态指引）；旧 v1 localStorage、v4/v5 IndexedDB、`BrowserSqliteStore`、`sql.js` 全部废弃，不读写/不迁移。
- 导出/导入：local 整库 v6 bundle（保留投票表）；hosted export 只含当前账号的存档与人生历史，不含全局投票/统计；备份/恢复与健康巡检默认期望 schema 6。

---

## 1. 原版一共三个存档文件

都在 `Application.persistentDataPath`，Android 上即：

```
/sdcard/Android/data/com.aogenai.isekaisim/files/
```

| 文件 | 写入者 | 格式 | 内容 |
|---|---|---|---|
| `PlayerData.dat` | `PlayerDataStore.save` | **JSON**（`JsonUtility.ToJson`） | 灵魂强化、属性点、灵元、每日重置 |
| `friendship_save.json` | `friendship_store.save` | JSON | 白洛竹 SR/SSR 的好感度、礼物次数 |
| `isekai_save.json` | `save_system.save` | JSON | 当前这一世的进度（事件 id、年龄、8 项属性） |

> ⚠ **`.dat` 后缀是骗人的**。`PlayerDataStore.load` 的实际调用是
> `File.ReadAllText(path)` → `UnityEngine.JsonUtility.FromJson<PlayerSaveData>(text)`。
> 它不是二进制、不是 `BinaryFormatter`、也不是 `PlayerPrefs`。
> （`dump.cs` 里确实有 `BinaryFormatter` 类型，但那是 Unity/BCL 自带的多余类型，与本游戏存档无关。）

---

## 2. `PlayerData.dat` → `PlayerSaveData`

`PlayerSaveData`（TypeDefIndex: 3704）共 17 个字段，**没有方法**（只有 `.ctor`）：

| 偏移 | 字段 | 类型 | 含义 | 网页版对应 |
|---|---|---|---|---|
| 0x10 | `powerAtt` | int | 力量（灵魂强化加的那四点之一） | `powerAtt` |
| 0x14 | `wisdomAtt` | int | 智慧 | `wisdomAtt` |
| 0x18 | `physiqueAtt` | int | 体质 | `physiqueAtt` |
| 0x1C | `familyAtt` | int | 家境 | `familyAtt` |
| 0x20 | `level` | int | 灵魂等级 | `level` |
| **0x24** | **`unExperience`** | int | **灵元 ＝ 未使用经验（同一个池子）** | `unExperience` |
| 0x28 | `useProgressExp` | int | 本级已投入的经验 | `useProgressExp` |
| 0x2C | `attribute` | int | 可用属性点 | `attribute` |
| 0x30 | `resetUnmber` | int | 剩余重置次数（原文如此拼写） | `resetUnmber` |
| 0x38 | `unUsedTime` | string | 未使用时间（`reset_points` 时写 ISO UTC） | `unUsedTime` |
| 0x40 | `upDateTime` | string | 更新时间 | 不落库（已核对反汇编无读写点） |
| 0x48 | `getTalentsCount` | int | 已获得天赋数 | 不落库（已核对反汇编无读写点） |
| 0x4C | `upDateTalentsCount` | int | 已更新天赋数 | `giftTalents` |
| 0x50 | `playEventNumber` | int | 玩过的事件总数 | 不入 profile（库中可由 `life_events` 统计） |
| 0x54 | `localAwardNumber` | int | 本地奖励次数 | 未复刻（仅调试入口写入） |
| 0x58 | `awardFrequency` | int | 奖励频率 | 未复刻 |
| 0x60 | `resetDate` | string | 上次每日重置日期 | `giftDay`（本地时区 `YYYY-MM-DD`） |

### 2.1 新存档的默认值

`PlayerDataStore.load()` 在文件不存在时：`new PlayerSaveData()` → 全 0 → 然后**只把 `resetUnmber` 置 1**
（`str w8, [x19, #0x30]`，`w8 = 1`）→ 写 `resetDate` → `save()` → `migrate_legacy_rewards()`。

所以严格来说新档是「全 0 + resetUnmber=1」，**灵元也是 0**。网页版 `meta-core.js` 的 `blank()` 已按此对齐（四维全 0、`resetUnmber: 1`、`unExperience: 0`）。

> ⚠ 网页版早期把灵元默认写成 3000，那是**编的**（在 `PlayerDataStore.load` /
> `refresh_daily_reset` / `SoulBondController.OnEnable` 里都找不到 3000 这个常量）。
> 现在已改成 0：新档要靠玩、靠礼包码（`test` +100、`白洛竹一米五` +1000000）赚灵元，和原版一致。

### 2.2 `migrate_legacy_rewards`

只做一件事：把早期版本留在 `PlayerPrefs` 里的两个键搬进存档，然后 `DeleteKey` + `PlayerPrefs.Save()`。

- 读出的值 → `[save+0x24]`（`unExperience`）
- 读出的值 → `[save+0x4C]`（`upDateTalentsCount`）

这也侧面证明了 `0x24` 就是「玩家资产池」。

### 2.3 `refresh_daily_reset` 每天恢复 1 次重置

`PlayerDataStore.refresh_daily_reset` 在 `resetDate != today` 时：
把 `resetDate` 写成今天 → 比较 `[save+0x30]`（`resetUnmber`）与常量 2 → 写回 1 或 0 → `save()`。

`SoulStrengthenController.OnEnable` 每次进灵魂强化页都会调它。
网页版 `Meta.refreshDaily()` 按反汇编分支实现（ADR-0070）。

---

## 3. ⚠ 关键修正：灵元与未使用经验是同一个字段

这是复刻过程中被推翻的一个假设。早期网页版把它们当成 `currency` 和 `unExperience` 两个独立的值，**是错的**。

三条独立证据（都在 `libil2cpp.so` 里）：

**证据 A — 买礼物扣的是 0x24**

`SoulBondController.send_gift`（VA `0xa93f04`）：

```
bl   PlayerDataStore$$load          ; x0 = save
ldr  w8, [x0, #0x24]                ; w8 = 灵元
ldr  w9, [x21, #0x20]               ; w9 = friendship_gift.price（gift 的 price 偏移 0x20）
cmp  w8, w9                         ; 够不够
...
sub  w8, w8, w9                     ; 灵元 -= 价格
str  w8, [x26, #0x24]               ; 原地写回
bl   friendship_store$$add_exp      ; 加好感
bl   PlayerDataStore$$save
```

**证据 B — 调试加灵元加的就是 0x24**

`SoulBondController.debug_add_currency`（菜单写着「测试/增加10000灵元」，VA `0xa90620`）：

```
bl   PlayerDataStore$$load
ldr  w8, [x0, #0x24]
mov  w9, #0x2710                    ; 10000
add  w8, w8, w9
str  w8, [x0, #0x24]
bl   PlayerDataStore$$save
```

**证据 C — 灵魂强化用的也是 0x24**

`SoulStrengthenController.upgrade_once` 的逻辑是
`take = min(exp_for_level(level)/100, unExperience)`，减的正是同一个字段。

### 结论

**灵元 ＝ 未使用经验 ＝ `PlayerSaveData.unExperience`**，一个池子，三个用途：

- 灵魂强化「吸收经验」时消耗
- 灵魂羁绊买礼物时消耗
- 礼包码兑换、每世结算往里加

网页版据此是单货币：`Meta.data` 里**没有** `currency`，`sendGift` 和 `upgradeOnce` 都动 `unExperience`，v6 数据库里也**没有** `currency` 列或字段。

---

## 4. `friendship_save.json` → `friendship_save`

```
friendship_save {                       // TypeDefIndex 3699，[Serializable]
  version : int                         // 0x10
  roles   : List<friendship_role>       // 0x18
}
friendship_role {                       // 3698
  id              : int    // 0x10  0=白洛竹SR  1=白洛竹SSR
  level           : int    // 0x14
  exp             : int    // 0x18
  gift_number     : int    // 0x1C  今天已送几个
  gift_number_max : int    // 0x20  今天能送几个
}
```

`friendship_store` 的常量（`TypeDefIndex 3701`）：

| 常量 | 值 | 用途 |
|---|---|---|
| `ROLE_SR` / `ROLE_SSR` | 0 / 1 | 角色 id |
| `MAX_LEVEL` | 20 | 好感上限 |
| `TALENT_SR_1..3` | 89 / 90 / 91 | SR 羁绊档位解锁的天赋 id |
| `TALENT_SSR_1..2` | 92 / 93 | SSR 档位天赋 id |

`friendship_gift`（3700）：`id / name / price / exp[7]`，
`exp_today(DateTime)` 按星期取 `exp[weekday_index(now)]`，
`bonus_today(DateTime)` 判断今天是不是加成日。

> 网页版已接入 89–93：`Meta.bondTalents()` / `Meta.bondTalentIds()` 按 SR 5/15/20 → 89/90/91、SSR 5/15 → 92/93 解锁并并入本局 `session.talentIds`（它们只存在于 `talentIds` 集合，没有天赋表记录）。

---

## 5. `isekai_save.json` → `save_data`（网页版「进行中的一世」）

```
save_data {              // 3707，[Serializable]
  version    : int   // 0x10   当前 SAVE_VERSION = 1
  event_id   : int   // 0x14   停在第几条事件
  year       : int   // 0x18
  ended      : bool  // 0x1C
  str        : int   // 0x20
  wit        : int   // 0x24
  physique   : int   // 0x28   ← 注意这里叫 physique，不是 mag
  fam        : int   // 0x2C
  phy        : int   // 0x30
  lick       : int   // 0x34
  agi        : int   // 0x38
  charm      : int   // 0x3C
  site       : int   // 0x40   地点
  profession : int   // 0x44   职业
}
```

写入者 `save_system.save(game_session)`，读 `save_system.load()`，还有 `exists()` / `delete()`。

**这是「中途保存」用的**，只存当前位置和属性，不存历史事件、不存事件池游标。

> ⚠ **原版从没写过这个文件。** 扫全段 `.text` 确认：`save_system.save` / `exists` / `load` / `delete`
> 一个调用点都没有，`PlayingController` 里也没有「继续游戏」分支。这套存档是作者写好但没接线的。
> 字段语义仍以反汇编为准（`save_system.save` 的逐字段搬运见 `REVERSE.md §2.13`）。

**网页版把它接上了**：每条事件后写一份「进行中的一世」，刷新/重开后主菜单出现
「继续上一世」，点进去用 `game_session.restore` 的语义回到当时那条事件。

- 存储位置：**v6 `save_state.data_json.activeRun`**（local 与 remote 相同；不再有 `run_save` 表或 `localStorage['isekai.run.v1']`）。
- 字段：原版 `save_data` 的 14 个字段 + 网页续玩额外上下文 `world / root_id / seed / talent_ids / consumed / events_played / history`（`restore` 会丢消耗集合与天赋 id，所以单独放 `extras`，不污染原版字段语义）。
- 落盘时机：`app/play.js` 的 `persistRun()` → `CheckpointCoordinator.markRun()`（run checkpoint 全后端 eager 0ms），`pagehide` / `visibilitychange` 兜底 flush；一世结束 `critical('end-life')` 先 flush 再 `clearRun` / `recordLife`。
- `restore` 的两个细节：`life_year = save.year + 1`（下一条事件按存档年龄 + 1 推进），`rng` 每次重新随机（`new Random(Guid.GetHashCode())`，原版不恢复种子）。

---

## 6. 网页版存储架构（现行）

### 6.1 为什么是「本地 Python 服务 / 服务器 + SQLite」

历史上前端试过 localStorage 与浏览器内 SQLite WASM + IndexedDB（`sql.js`），但已经按 ADR-0106/0107/0109 全部删除：

- 浏览器 IndexedDB / localStorage 无法可靠落真文件、无法跨设备，且维护两套 JS/Python SQLite 核心成本高；
- 现在 local 用项目自带 `tools/serve.py`（可配内置 Python 运行库，玩家无需预装环境）；remote 用 hosted API + SQLite；
- 直接 `file://` 只显示静态指引，不加载应用。

### 6.2 同步/异步的分界

- `Meta` 的业务逻辑是同步的；`Store` 通过 `StoreCompat` facade 暴露异步持久化。
- local 没有浏览器缓存账本：打开时从 `LocalSqliteStore` `loadSnapshot()` 读整份 v6 快照并 `hydrate` 到 `Meta.data` / `state.runSave` / `awardRain` / `pluginState`。
- 写入由 `app/checkpoint-coordinator.js` 统一调度：run checkpoint（`markRun`）在 local/remote 都 eager；普通 profile/plugin checkpoint 400ms debounce；`pagehide` / `visibilitychange` 兜底 flush；`critical` 用于一世结束顺序。
- `StoreCompat` 是 `window.Store` 唯一实现（`web/compat/store-compat.js`）；`Meta.save()` 等旧式调用仍可用，内部转成 v6 checkpoint。

---

## 7. v6 数据库结构（`db/schema-v6.sql`）

库文件：local 默认 `saves/isekai-v5.db`（文件名沿用，schema v6）；hosted 默认 `hosted.db`（`server/api_v1.py --db`）。WAL 模式，`foreign_keys=ON`，启动时幂等执行 schema。

| 表 | 说明 |
|---|---|
| `schema_meta` | `key/value`：`schema_version='6'`、`store_kind` 等 |
| `schema_migrations` | 迁移记录（version/name/checksum/applied_at） |
| `accounts` | hosted 账号（id/guest_id/display_name/password_hash/status/...）；本地库也建表但不使用 |
| `profiles` | 档案身份（id/account_id/guest_id/kind/display_name/revision/时间戳） |
| `save_state` | `profile_id` PK、`data_json`（`{profile, activeRun, awardRain, pluginState}` 一份 JSON）、`updated_at` |
| `lives` | 每一世结局：id/profile_id/world/seed/root_id/years/events_played/reason/exp_gain/attrs_json/talents_json/award_rain_id/created_at |
| `life_events` | 逐条事件流水：id/profile_id/life_id/seq/year/event_id/content/delta，`UNIQUE(life_id, seq)` |
| `save_revisions` | revision 审计：profile_id/revision/reason/snapshot_hash/source/created_at，`UNIQUE(profile_id, revision)` |
| `event_votes` | `(voter_key, world, event_id)` PK、`value CHECK(-1,1)`、`updated_at`；取消即删行 |
| `event_stats` | `(world, event_id)` PK、`like_delta`、`dislike_delta`、`updated_at`（只存聚合增量） |

hosted 额外认证表（`server/api_v1.py` 的 `AUTH_SCHEMA`）：`auth_sessions`、`request_replays`、`import_tokens`、`auth_audit`、`auth_rate`、`auth_login_fails`。

### 7.1 `save_state.data_json` 字段

```jsonc
{
  "profile": {            // 对应 Meta.data（blank()），不含 eventVotes
    "level": 0, "unExperience": 0, "useProgressExp": 0, "attribute": 0, "resetUnmber": 1,
    "powerAtt": 0, "wisdomAtt": 0, "physiqueAtt": 0, "familyAtt": 0,
    "giftTalents": 0, "giftsToday": 0, "giftDay": "", "unUsedTime": "",
    "usedCodes": [],
    "roles": [
      { "id": 0, "name": "白洛竹", "rank": "SR", "level": 0, "exp": 0,
        "giftNumber": 5, "giftNumberMax": 10, "giftMax": 10 },
      { "id": 1, "name": "白洛竹", "rank": "SSR", "...": "同上" }
    ]
  },
  "activeRun": null,      // 或进行中一世 { ...save_data, extras:{...} }
  "awardRain": null,      // 经验雨待收集球状态
  "pluginState": {}       // 按 pluginId 隔离的插件启用/运行状态
}
```

- 加普通存档字段（上面四个块内）**只改** `web/core/meta/meta-core.js` 的 `blank()` / `normalize()` 与 UI（必要时同步 `tools/store_server.py` 的 `blank_profile` / `normalize_state` 兜底），不改 SQL 列、不 `ALTER TABLE`。
- 改 `lives` / `life_events` / `event_votes` / `event_stats` / 认证表等关系结构：改 `db/schema-v6.sql`，并同步 `tools/store_server.py`、`server/api_v1.py`、备份/恢复校验与迁移夹具（`tools/fixtures/schema-v5.sql` 仅作 v5→v6 迁移测试）。

### 7.2 原版字段与 v6 的对应

| 原版字段 | 偏移 | v6 位置（`profile` 内） | 说明 |
|---|---|---|---|
| `unExperience` | 0x24 | `unExperience` | 灵元＝未使用经验 |
| `useProgressExp` | 0x28 | `useProgressExp` | |
| `attribute` | 0x2C | `attribute` | |
| `resetUnmber` | 0x30 | `resetUnmber` | 新档 1；每日重置回到 1 |
| `powerAtt` / `wisdomAtt` / `physiqueAtt` / `familyAtt` | 0x10–0x1C | 同名字段 | 灵魂强化四点 |
| `level` | 0x20 | `level` | |
| `gift_number` | 0x1C | `roles[].giftNumber` | 每角色每日礼物已送数（默认 5/10 上限） |
| `gift_number_max` | 0x20 | `roles[].giftNumberMax`（兼容别名 `giftMax`） | |
| `resetDate` | 0x60 | `giftDay` | 本地时区 `YYYY-MM-DD` |
| `upDateTalentsCount` | 0x4C | `giftTalents` | 礼包码/天赋计数沿用 v2 命名 |
| `unUsedTime` | 0x38 | `unUsedTime` | `reset_points` 时写 ISO UTC |
| `upDateTime` / `getTalentsCount` | 0x40 / 0x48 | 不落库 | 已核对反汇编方法无读写点 |
| `player_state` / `profile_state` 等旧表 | — | 已废弃 | v1–v4 旧表/旧字段名不再存在 |

- 命名约定：JS 用驼峰（`Meta.data`），v6 文档内部同样用驼峰（Python 只做整块 JSON 存取与 normalize）；不再有 `PLAYER_COLS` / `STATE_KEYS` / `db/schema.sql` 字段映射。
- `getTalentsCount` 与 `upDateTalentsCount` 的语义关系仍未动态确证（网页把 `giftTalents` 当作 `upDateTalentsCount` 使用，见 §10）。

---

## 8. 接口

### 8.1 本地服务 `tools/serve.py`（local 唯一入口）

| 方法 | 路径 | 作用 |
|---|---|---|
| GET | 任意静态文件 | 托管 `web/`（`/api/*` 之外） |
| GET | `/api/health` | `{ok, backend:'sqlite', store:'v6', db, schema:'6', revision}` |
| POST | `/api/v1/store/rpc` | 同源 v6 StorePort JSON-RPC：`{method, params}` → `{ok, revision, data}` 或 `{ok:false, error:{code,message,retryable,details}}`；不开放 CORS `*` |
| OPTIONS | `/api/v1/store/rpc` | 204（仅声明 POST/OPTIONS） |

- 旧的 v1 `/api/save|run|life|lives` **已删除**（现在对 `/api/*` 未匹配路径统一返回 404 JSON）。
- `serve.py` 默认 `--host 127.0.0.1 --port 8787 --db saves/isekai-v5.db`；端口被占用时输出明确错误并退出码 1（提示 `--port`，不自动换端口）；`--no-open` 不自动开浏览器。
- 独立测试夹具 `tools/store_server.py` 提供同协议 `Store/dispatch`（`tools/lib/test-local-store.mjs` 用它起临时端口 + `?localBase=`）。

本地 RPC `method`（对象 `params`，见 `tools/store_server.py` 的 `Store.dispatch`）：`status`、`snapshot`、`checkpoint`、`recordLife`、`collectAwardBall`、`clearRun`、`listLives`、`loadLife`、`loadPluginState`、`savePluginState`、`getEventStats`、`setEventVote`、`exportBundle`、`importBundle`、`capabilities`。`LocalSqliteStore` / `RemoteSqliteStore` 把它们包装成 StorePort 方法（`loadSnapshot` / `commitCheckpoint` / `recordLife` / `clearRun` / `listLives` / `loadLife` / `exportBundle` / `importBundle` / `getEventStats` / `setEventVote` 等），`StoreCompat` 再转成 `window.Store` 调用风格。

### 8.2 hosted API v1（`server/api_v1.py`）

见 `server/README.md` 的完整列表：认证 `auth/bind|login|refresh|logout|session`，数据 `profile` / `checkpoint` / `run` / `lives` / `awards/collect` / `rewards/redeem` / `save/export|import` / `plugins/state`，事件投票 `GET /api/v1/event-stats`、`PUT /api/v1/event-votes`。所有写请求走 `RemoteSqliteStore`（自动带 Cookie + CSRF + JSON Content-Type）；不要绕开它自己 `fetch`。

### 8.3 事件投票与统计（ADR-0108）

- `event_votes` 每 voter 每事件一行，`value ∈ {-1, 1}`，取消即删；`event_stats` 存 `like_delta`/`dislike_delta`，页面显示 = 事件静态 `like/dislike` 基数 + delta。
- `voter_key`：local 为 `profile:<profileId>`（本地库 `local:main`）；hosted 为 `ip:<sha256('isekai-event-vote-v1:' + 规范化IP)>`（不存原始 IP），同一 IP 每事件一票、跨账号共享。
- hosted `--trusted-proxy IP/CIDR[,...]`：仅当 TCP 对端命中列表时才解析 `X-Forwarded-For`（从右向左跳过受信代理）用于投票 voter IP；鉴权/限流/allowlist 仍只看 TCP 对端。部署模板信任本机 Caddy `127.0.0.1/32,::1/128`。
- 投票不 bump `profiles.revision`；hosted export 不含全局投票/统计，import 也不覆盖。

---

## 9. 迁移与兼容

- `schema_meta.schema_version` 当前 **6**。v5 库首次打开自动迁移：补齐 `event_votes` / `event_stats`，把每个 profile 的 `eventVotes` 搬进 `event_votes` 并按库内所有 profile 汇总 `event_stats`，然后从 profile JSON 删除 `eventVotes`。
- v4 及更早数据库直接拒绝：`MIGRATION_REQUIRED`（需重建库）；v3/v4 旧迁移脚本与 v1 localStorage / v4 IndexedDB 迁移已删除。
- 浏览器旧 IndexedDB `isekai-wasm-v5` / `isekai-wasm-v2` 按用户决定直接放弃，不读取/不迁移。
- v5 DDL 只保留在 `tools/fixtures/schema-v5.sql` 供迁移测试；`db/schema-v5.sql` / `db/schema-v4.sql` / `db/schema.sql` 已移除。
- 改结构时：加列用 `ALTER TABLE ... ADD COLUMN`；语义变更升 `schema_version` 并同步 `tools/store_server.py`、`server/api_v1.py`、`tools/backup_hosted.py` / `restore_hosted.py` / `hosted_healthcheck.py` 与 `contracts/` 样例。

---

## 10. 待确认 / 已知边界（M1 后持续更新）

| 问题 | 当前结论 | 状态 |
|---|---|---|
| 新档四维初值 | `PlayerDataStore.load` 全 0 + `resetUnmber=1` + `resetDate=today`；网页 `blank()` 已改为四维 0（`REVERSE.md §7.3`） | ✅ 已确认 |
| `resetUnmber` 新档 = 1 | 已确认；`refresh_daily_reset` 日期变化时 `<0?0`、`>=2?1` 回写 1 | ✅ 已确认 |
| `getTalentsCount` 与 `upDateTalentsCount` 关系 | 网页 `giftTalents` 对应 `upDateTalentsCount`（0x4C），`getTalentsCount`（0x48）经扫描无读写点、不落库 | ❓ 可选：真机存档交叉验证 |
| 天赋 89–93 | `apply_talents` 阈值 SR 5/15/20、SSR 5/15 已接（`REVERSE.md §5.3`） | ✅ 已确认 |
| 原版中途保存 `isekai_save.json` | 全库无调用者；网页按 `restore` 语义接出续玩（见 §5） | ✅ 已确认 |
| `describe_delta` 前缀/分隔符 | 结构已还原，两个字面量拿不到；网页暂用 `属性 力量+3，魅力-1` | ❓ 需真机/模拟器确认 |
| 经验来源 | M1 已确认 `finish_life` 不发经验、`localAwardNumber` 只有调试入口写；`debug_trigger_rain` 生成 20–29 颗、`collect_award` 入账 | ✅ 已确认 |
| `refresh_daily_reset` 细节/时区 | 网页已按本地时区实现；`PlayerData.json` 的 `resetDate`/`giftDay` 实机格式可与真机存档对照 | ❓ 可选 |
| `TalentData` 八维数值字段 | 当前 native 开局调用链未消费，网页按 id 处理 | ❓ 可选动态验证 |
| 都市世界 | 原版自身「游玩页面待接入」，网页同样禁用 | 已知 |
