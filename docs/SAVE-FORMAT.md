> **2026-12-18 最新口径（ADR-0109，取代下文的三模式描述）**：只保留两种模式——**本地一键启动**（`start-local.bat` / `start-local.sh` → 优先系统 Python，缺失时自动解压并调用 `vendor/python` 内置 Windows/Linux x64 运行库 → `tools/serve.py` → `LocalSqliteStore` 同源 RPC）与**服务器模式**（hosted `server/api_v1.py` + Caddy 根路径跳转 `?store=remote` → `RemoteSqliteStore` + 登录浮层；`deploy/run-hosted.sh` 无系统 Python 时同样使用内置 Linux 运行库）。`BrowserSqliteStore` / sql.js / IndexedDB `isekai-wasm-v5` / `FallbackStorePort` / `sqlite-core.js` / `schema-v6.js` / `?store=browser` 模式记忆均已删除；直接 `file://` 打开不再支持（立即显示 `#file-blocked` 静态指引，不加载 app/Store、不发请求；`?localBase=` 与 `?store=remote&remoteBase=` 仅内部测试钩子），旧浏览器存档直接放弃。本地断连显示 `#boot-error` 重试层，remote 未登录停在上层登录浮层且不写本地 guest 存档。Schema 仍为 v6（`db/schema-v6.sql`），v5 自动迁 v6（ADR-0108）。详见 `docs/decisions/ADR-0109-two-modes-and-embedded-python.md` 与 `vendor/python/README.md`。

> **2026-12-18 存储口径（ADR-0108 取代上一条的 v5 口径；优先于下文历史描述）**：v1 与 v4 仍全盘废弃；当前唯一 `db/schema-v6.sql`（`save_state.data_json` 存 `{profile, activeRun, awardRain, pluginState}`，`lives`/`life_events`/`save_revisions` 保留；新增 `event_votes`/`event_stats`）。v5 库首次打开自动迁到 v6（`profile.eventVotes` 搬入关系表），v4 及更早直接拒绝 `MIGRATION_REQUIRED`。`file://` 默认 `browser` → `BrowserSqliteStore`（IndexedDB 名沿用 `isekai-wasm-v5`）；`http(s)` → `LocalSqliteStore`（`serve.py` 同源 RPC，默认库 `saves/isekai-v5.db`，内部 schema 自动为 v6）；`?store=remote` → hosted API；`?store=v1` / `?store=v4` / `?dualwrite=1` 与旧存储均已移除。事件投票（ADR-0108）：`browser`/`local` 按 profile，hosted 按 IP 哈希每设备一票，`event_stats` 跨账号聚合；hosted 仅对 `--trusted-proxy` 读取 `X-Forwarded-For`。详见 `docs/decisions/ADR-0106-remove-v1-and-v5-document-state.md`、`ADR-0107-discard-v4-and-browser-mode.md`、`ADR-0108-event-votes-relational-and-ip-limit.md`。

# 存档格式与数据存储

> 这份文档回答两件事：
> 1. **原版 APK 怎么存盘**（反汇编 + dump.cs 实证，不是猜的）
> 2. **网页复刻版为什么用 SQLite、怎么用**，以及两边的字段怎么对应

---

## 当前 v6 存储口径（ADR-0108，优先于下文历史 SQLite 设计）

- 唯一 Schema 是 `db/schema-v6.sql`；`schema_version = 6`，快照 `formatVersion = 6`。
- `save_state.data_json` 存 `{profile, activeRun, awardRain, pluginState}`；`profile.eventVotes` 已废弃并迁出，profile JSON 不再含投票。
- `lives` / `life_events` 存人生流水；`profiles.revision` + `save_revisions` 存乐观锁/审计。
- `event_votes(voter_key, world, event_id, value, updated_at)`：每 voter 每事件一行，`value ∈ {-1,1}`，取消即删行；`event_stats(world, event_id, like_delta, dislike_delta, updated_at)`：聚合增量。页面显示 = 静态 `like/dislike` + delta。
- voter_key：`browser`/`local` 为 `profile:<profileId>`；hosted 为 `ip:<sha256('isekai-event-vote-v1:' + 规范化IP)>`（不存原始 IP），同一 IP 每事件一票，跨账号共享。hosted 写入在同事务内更新 `event_votes` 与 `event_stats`；投票不 bump profile revision。
- v5 库首次打开自动迁移到 v6：把每个 profile 的 `eventVotes` 搬进 `event_votes` 并按当前库内所有 profile 汇总 `event_stats`，然后从 JSON 删除字段；v4 及更早拒绝 `MIGRATION_REQUIRED`。
- 导出/导入：browser/local 整库 bundle 保留投票表；hosted export 只含当前账号存档与人生历史，不含全局投票/统计，hosted import 也不覆盖它们。备份/恢复脚本与健康巡检默认期望 schema 6。
- 旧 `db/schema-v5.sql` 已移除；`tools/fixtures/schema-v5.sql` 仅用于迁移回归测试。下文 §2 之后关于 v3/v4 表名和旧字段映射的内容是历史记录，以本节为准。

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
| 0x40 | `upDateTime` | string | 更新时间 | 未复刻 |
| 0x48 | `getTalentsCount` | int | 已获得天赋数 | → `giftTalents` 的近似 |
| 0x4C | `upDateTalentsCount` | int | 已更新天赋数 | 未复刻 |
| 0x50 | `playEventNumber` | int | 玩过的事件总数 | 未复刻（SQLite 里可由 `life_events` 统计） |
| 0x54 | `localAwardNumber` | int | 本地奖励次数 | 未复刻 |
| 0x58 | `awardFrequency` | int | 奖励频率 | 未复刻 |
| 0x60 | `resetDate` | string | 上次每日重置日期 | → `giftDay` 的同类 |

### 2.1 新存档的默认值

`PlayerDataStore.load()` 在文件不存在时：`new PlayerSaveData()` → 全 0 → 然后**只把 `resetUnmber` 置 1**
（`str w8, [x19, #0x30]`，`w8 = 1`）→ 写 `resetDate` → `save()` → `migrate_legacy_rewards()`。

所以严格来说新档是「全 0 + resetUnmber=1」，**灵元也是 0**。

> ⚠ 网页版早期把灵元默认写成 3000，那是**编的**（在 `PlayerDataStore.load` /
> `refresh_daily_reset` / `SoulBondController.OnEnable` 里都找不到 3000 这个常量）。
> 现在已改成 0：新档要靠玩、靠礼包码（`test` +100、`白洛竹一米五` +1000000）赚灵元，和原版一致。

> 网页版 `blank()` 里四项基础属性取了 `8 / 0 / 8 / 4`，那是**原版属性分配界面首屏显示值**，
> 不是存档里的值（新档存的是 0）。这一处没有反汇编证据，属于按观测铺底，见 §10。

### 2.3 `refresh_daily_reset` 每天恢复 1 次重置

`PlayerDataStore.refresh_daily_reset` 在 `resetDate != today` 时：
把 `resetDate` 写成今天 → 比较 `[save+0x30]`（`resetUnmber`）与常量 2 → 写回 1 或 0 → `save()`。

`SoulStrengthenController.OnEnable` 每次进灵魂强化页都会调它。
网页版 `Meta.refreshDaily()` 按「每天至少保证 1 次」实现（分支条件未完全还原，见 §10）。

### 2.2 `migrate_legacy_rewards`

只做一件事：把早期版本留在 `PlayerPrefs` 里的两个键搬进存档，然后 `DeleteKey` + `PlayerPrefs.Save()`。

- 读出的值 → `[save+0x24]`（`unExperience`）
- 读出的值 → `[save+0x4C]`（`upDateTalentsCount`）

这也侧面证明了 `0x24` 就是「玩家资产池」。

---

## 3. ⚠ 关键修正：灵元与未使用经验是同一个字段

这是复刻过程中被推翻的一个假设。原网页版把它们当成 `currency` 和 `unExperience` 两个独立的值，**是错的**。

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

网页版据此改成了单货币：`Meta.data` 里**没有** `currency`，
`sendGift` 和 `upgradeOnce` 都动 `unExperience`，SQLite 里也**没有** `currency` 列。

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

> 网页版的天赋解锁只做了 `ssrUnlocked()`（SR 等级 > 4），
> 89–93 这五个天赋 id 还没接到天赋池里，见 `REVERSE.md §6`。

---

## 5. `isekai_save.json` → `save_data`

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
  agi       : int   // 0x38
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

**网页版把它接上了**（第七轮）：每条事件后写一份「进行中的一世」，刷新/重开浏览器后主菜单出现
「继续上一世」，点进去用 `game_session.restore` 的语义回到当时那条事件。

落盘位置有两种，和元进度一样自动探测：

| 后端 | 位置 |
|---|---|
| `file://`（双击打开） | `localStorage['isekai.run.v1']` |
| `http://`（`serve.py`） | SQLite 表 `run_save`（每槽一行） |

存的字段 = **原版 `save_data` 的 14 个字段**（`version/event_id/year/ended/八维/site/profession`）
+ **网页续玩额外要的上下文** `world / root_id / seed / talent_ids / consumed / events_played / history`。
后一组原版没有（`restore` 之后消耗集合和天赋 id 都会丢，续玩会把出过的事件再出一遍），
所以明确分开存在 `extras` 里，不污染原版字段语义。

`restore` 的两个细节：`life_year = save.year + 1`（下一条事件按存档年龄 + 1 推进），
`rng` 每次重新随机（`new Random(Guid.GetHashCode())`，原版不恢复种子）。

---

## 6. 网页版为什么用 SQLite，以及浏览器里为什么只能这样

### 6.1 浏览器拿不到真 SQLite

| 方案 | file:// 双击打开 | 能写回磁盘 | 结论 |
|---|---|---|---|
| sql.js / wa-sqlite（WASM） | ❌ 不能 fetch `.wasm` | ❌ 只能进 localStorage/IndexedDB | 不可行 |
| SQLite WASM + OPFS | ❌ 需要 COOP/COEP 头，file:// 没有 | ✅（但要服务器） | 需要先有服务器 |
| localStorage | ✅ | ✅（浏览器替你落盘） | 兜底方案 |
| **本地进程 + HTTP** | 需要跑 `serve.py` | ✅ 真文件 | **采用** |

所以设计成**双后端**：

- **双击 `web/index.html`（`file://`）** → localStorage，零依赖，功能齐全
- **跑 `python tools/serve.py`（`http://`）** → 自动探测到服务，切 SQLite

切换是自动的，代码里只有 `Store.init()` 一处判断，业务逻辑感觉不到差别。

### 6.2 同步/异步的分界

`Meta` 的所有业务逻辑都是**同步**的（历史原因，也更好写）。做法是：

1. 启动时 `Meta.load()` 先读 localStorage —— 保证 `Meta.data` 永不为空
2. `Store.init()` 探测后端，若是 SQLite 就 `GET /api/save` 拿快照
3. `Store.hydrate(Meta.data)` 用库里的值覆盖内存
4. 之后每次 `Meta.save()` → `Store.push()`：localStorage 立刻写，SQLite **防抖 400ms** 异步推

也就是说：**localStorage 是缓存，SQLite 是账本。**

---

## 7. SQLite 表结构

`db/schema.sql`，库文件默认 `saves/isekai.db`（WAL 模式）。启动时幂等执行。

```
slots ──1:1── player_state
  │           （原版 PlayerSaveData）
  ├──1:1── run_save        （原版 isekai_save.json；进行中的一世）
  ├──1:N── bond_roles        （原版 friendship_role × 2）
  ├──1:N── used_codes        （原版 usedCodes 数组）
  └──1:N── lives ──1:N── life_events
              （原版没有；网页版新增，用来复盘每一世）
```

| 表 | 对应原版 | 说明 |
|---|---|---|
| `schema_meta` | — | `schema_version`，当前 **2** |
| `slots` | — | 存档槽，默认一个 `main`，预留多槽 |
| `player_state` | `PlayerSaveData` | 12 个业务字段（见 §2，去掉了未复刻的网络/时间类） |
| `run_save` | `save_data` | 进行中的一世：原版 14 字段 + 续玩上下文（`talent_ids` / `consumed` / `history_json`） |
| `bond_roles` | `friendship_role` | 每槽 2 行（SR / SSR） |
| `used_codes` | `usedCodes` | 主键 `(slot_id, code)`，只增不删，保留首次兑换时间 |
| `lives` | — | 每一世的结局：世界、种子、年龄、事件数、属性快照、天赋 |
| `life_events` | — | 逐条事件流水，`ORDER BY seq` |
| `v_save_summary` | — | 视观：一行看完当前存档 |

查看当前状态：

```powershell
python -c "import sqlite3;c=sqlite3.connect(r'saves/isekai.db');[print(r) for r in c.execute('select * from v_save_summary')]"
```

### 7.1 字段映射（三处一致）

| 原版字段 | 偏移 | `Meta.data` | SQL 列 |
|---|---|---|---|
| `unExperience` | 0x24 | `unExperience` | `un_experience` |
| `useProgressExp` | 0x28 | `useProgressExp` | `use_progress_exp` |
| `attribute` | 0x2C | `attribute` | `attribute` |
| `resetUnmber` | 0x30 | `resetUnmber` | `reset_unmber` |
| `powerAtt` | 0x10 | `powerAtt` | `power_att` |
| `wisdomAtt` | 0x14 | `wisdomAtt` | `wisdom_att` |
| `physiqueAtt` | 0x18 | `physiqueAtt` | `physique_att` |
| `familyAtt` | 0x1C | `familyAtt` | `family_att` |
| `level` | 0x20 | `level` | `level` |
| `gift_number` | 0x1C | `roles[].giftNumber` | `bond_roles.gift_number`（v3/v4，默认 5） |
| `gift_number_max` | 0x20 | `roles[].giftNumberMax`（兼容别名 `giftMax`） | `bond_roles.gift_max` |
| `resetDate` | 0x60 | `giftDay` | `profile_state.gift_day`（本地时区 `YYYY-MM-DD`） |
| `upDateTalentsCount` | 0x4C | `giftTalents` | `profile_state.gift_talents` |
| `unUsedTime` | 0x38 | `unUsedTime`（`reset_points` 时写 ISO UTC，等价记录原版 `DateTime.Now.ToString()`） | `profile_state.un_used_time`（v3 `player_state.un_used_time`） |
| `upDateTime` | 0x40 | 不落库（已核对的反汇编方法无读写点） | 不落库 |
| `getTalentsCount` | 0x48 | 不落库（已核对的反汇编方法无读写点） | 不落库 |

> 旧字段 `giftsToday` / `profile_state.gifts_today` 仍保留在 schema 中做旧档兼容，新逻辑不再读写它。
> `roles[].giftNumber` / `giftNumberMax` 在 v2/v3/v4 老库启动时由 `ALTER TABLE bond_roles ADD COLUMN gift_number INTEGER NOT NULL DEFAULT 5` 自动补齐（`serve.py` / `store_server.py` / `api_v1.py` / `BrowserSqliteStore`）。

命名约定：JS 驼峰 / SQL 蛇形 / 两边靠 `tools/serve.py` 里的 `PLAYER_COLS` 和
`web/store.js` 里的 `STATE_KEYS` 映射。**加字段必须同时改这两处 + `db/schema.sql`。**

---

## 8. HTTP 接口

只有 `tools/serve.py` 提供，全部 JSON，都是同源。

| 方法 | 路径 | 作用 |
|---|---|---|
| GET | `/api/health` | 探测：`{ok, backend:'sqlite', db, schema}` |
| GET | `/api/save` | 读整份存档 `{save: {player, roles, usedCodes, livesPlayed, updatedAt}}` |
| PUT | `/api/save` | 整份覆盖写（单事务） |
| DELETE | `/api/save` | 删槽位及级联数据 |
| GET | `/api/lives` | 最近 30 世的结局 |
| GET | `/api/life?life_id=N` | 某一世的逐条事件 |
| POST | `/api/life` | 记一世（`world/seed/rootId/years/eventsPlayed/reason/expGain/attrs/talents/events[]`） |
| GET | `/api/run` | 进行中的一世 `{run: {world, rootId, seed, save{14 字段}, extras{...}}}`，没有则 `run: null` |
| PUT | `/api/run` | 覆盖写进行中的一世（每条事件后前端防抖 400ms 推一次） |
| DELETE | `/api/run` | 清掉进行中的一世（一世结束时前端调用） |
| POST | `/api/v1/store/rpc` | v4 local StorePort JSON-RPC（ADR-0061；`http(s)` 页面默认用它，落 `--v4-db`，默认 `saves/isekai-v4.db`） |

所有读接口支持 `?slot=名字`，默认 `main`。写接口也可以把 `slot` 放进 body。

写操作全部在一个 SQLite 事务里完成，写一半断电不会留下半套数据。

`tools/serve.py` 自 ADR-0061 起同源挂载 `/api/v1/store/rpc`：复用 `tools/store_server.py` 的 `Store/dispatch`，
惰性建 v4 库（只跑 `?store=v1` 不产生 v4 文件），`--db` 与 `--v4-db` 指向同一路径时启动即报错；该 RPC 不开放 CORS `*`。
`file://` 页面要显式 local 时仍连独立的 `tools/store_server.py`（默认 `http://127.0.0.1:8794/api/v1/store/rpc`）。

---

## 9. 迁移与兼容

- `schema_meta.schema_version` 当前 **3**（v1 里有 `currency` 列，v2 删掉了；v3 加了 `run_save`）。
  改结构时：加列用 `ALTER TABLE ... ADD COLUMN`，改语义就升版本号并在 `init_db` 后补迁移。
- v3 只新增了 `run_save` 表（`CREATE TABLE IF NOT EXISTS`，旧库自动补上，不用迁移）。
- **旧 `saves/isekai.db` 不能直接接着用**，因为 v1 的 `currency` 列在 v2 里没了。
  真遇到了就删掉重建（目前都是测试数据，家里没有真实存档）。
- localStorage 里的 `isekai.meta.v1` 若带 `currency` 字段，会被 `Object.assign(blank(), parsed)`
  原样带进来但没人读，不影响；想干净就清一次 `localStorage`。

---

## 10. ??????M1 ????

| ? | ?? | ???? |
|---|---|---|
| ~~????????~~ | ? ????M1??`PlayerDataStore.load` ???? `resetUnmber=1`?`resetDate=today`???????? 0???? `8/0/8/4` ??? 0?? `REVERSE.md ?7.3` | ? |
| ~~`resetUnmber` ?? = 1~~ | ? ????M1??`PlayerDataStore.load` ? 1?`refresh_daily_reset`?????? 1??? `<0?0`?`>=2?1` | ? |
| `getTalentsCount` ? `upDateTalentsCount` ??? | ??? `GiftCodeController.send` ? `talents` ?? `upDateTalentsCount`?0x4C???? `giftTalents`?`getTalentsCount` ????????`giftTalents` ?? v2 schema ???? | ??? `getTalentsCount/upDateTalentsCount` ?????? M2 ???? |
| ~~?? 89?93 ?????~~ | ? ????`apply_talents` ?? 5/15/20?SR?? 5/15?SSR??? `REVERSE.md ?5.3` | ? |
| ~~?????`isekai_save.json`?~~ | ? ????????????????????? `restore` ???? | ? ?5 |
| `describe_delta` ??? / ??? | ????????????????????????? ??+3???-1?? | ??????????????????? |
| ~~????????~~ | ? ????M1??`PlayingController.finish_life/show_end` ?????`localAwardNumber` ?? `debug_trigger_rain` ? 20?29?`collect_award` ??????????????????? | ? |
| `refresh_daily_reset` ?????/?? | `today()` ? `DateTime.Now.ToString(<???>)`????????????M1 ??????????? | ??? `PlayerData.json` ? `resetDate`/`giftDay` ?? |
