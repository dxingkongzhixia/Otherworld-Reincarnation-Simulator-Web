# SQLite schema v4 设计

> 状态：设计完成，尚未实现。
>
> v4 是 v2 浏览器服务化的目标 schema。当前 v3 数据库和代码不在本轮修改范围内。

## 1. 设计目标

v4 必须同时支持：

- file:// 的 SQLite WASM + IndexedDB；
- 本地服务单用户 SQLite；
- 在线服务多用户 SQLite；
- 游客身份与绑定账号；
- 完整人生和逐条事件；
- 经验雨完整记录；
- 插件独立状态；
- revision 冲突检测；
- 存档审计和恢复；
- v3 数据迁移。

## 2. 设计原则

1. `profile_id` 是存档范围主键，不使用固定 `slot='main'`。
2. 本地 profile 可以没有 account；在线 profile 必须绑定 account。
3. 所有玩家数据通过 profile_id 隔离。
4. 关键写入使用事务和 revision。
5. JSON 只保存可变数组、历史 extras 和插件状态；可查询字段使用列。
6. 密码只存 `password_hash`，绝不存明文、Token 或 AI Key。
7. 服务端不直接挂载用户导入的数据库文件。

## 3. 表总览

```text
schema_meta
schema_migrations
accounts
profiles
profile_state
bond_roles
used_codes
active_runs
lives
life_events
award_rains
award_balls
plugin_state
save_revisions
```

## 4. schema_meta / schema_migrations

### schema_meta

```text
key TEXT PRIMARY KEY
value TEXT NOT NULL
```

至少包含：

```text
schema_version = '4'
store_kind = 'browser|local|hosted'
created_at
updated_at
```

### schema_migrations

```text
version INTEGER PRIMARY KEY
name TEXT NOT NULL
checksum TEXT NOT NULL
applied_at TEXT NOT NULL
```

每个 migration 只执行一次，并记录脚本 checksum。

## 5. accounts

在线身份表，本地数据库可以为空。

```text
id              TEXT PRIMARY KEY
 guest_id        TEXT NOT NULL UNIQUE
display_name    TEXT UNIQUE
password_hash   TEXT
status          TEXT NOT NULL DEFAULT 'active'
bound_at        TEXT
last_login_at   TEXT
created_at      TEXT NOT NULL
updated_at      TEXT NOT NULL
```

约束：

- 未绑定游客只存在本地 profile，不插入在线 accounts；
- 绑定后写入 account；
- `display_name` 全局唯一；
- 密码只存哈希；
- 登录 Token 不进入游戏数据库。

SQLite 使用部分唯一索引保证非空名字唯一：

```sql
CREATE UNIQUE INDEX ... ON accounts(display_name)
WHERE display_name IS NOT NULL;
```

## 6. profiles

本地和在线存档的统一根对象。

```text
id             TEXT PRIMARY KEY
account_id     TEXT REFERENCES accounts(id) ON DELETE SET NULL
guest_id       TEXT NOT NULL UNIQUE
kind           TEXT NOT NULL DEFAULT 'local-guest'
display_name   TEXT
revision       INTEGER NOT NULL DEFAULT 0
created_at     TEXT NOT NULL
updated_at     TEXT NOT NULL
```

`kind`：

```text
local-guest
remote-guest
bound-account
```

规则：

- 本地游客 `account_id IS NULL`；
- 在线绑定档案 `account_id IS NOT NULL`；
- 一个 account 默认只有一个主 profile；
- profile revision 是该档案所有关键写入的版本号。

## 7. profile_state

替代 v3 的 `player_state`，字段语义继续对应原版 PlayerSaveData。

```text
profile_id          TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE
level               INTEGER NOT NULL DEFAULT 0
un_experience       INTEGER NOT NULL DEFAULT 0
use_progress_exp    INTEGER NOT NULL DEFAULT 0
attribute           INTEGER NOT NULL DEFAULT 0
reset_unmber        INTEGER NOT NULL DEFAULT 1
power_att           INTEGER NOT NULL DEFAULT 0
wisdom_att          INTEGER NOT NULL DEFAULT 0
physique_att        INTEGER NOT NULL DEFAULT 0
family_att          INTEGER NOT NULL DEFAULT 0
gift_talents        INTEGER NOT NULL DEFAULT 0
gifts_today         INTEGER NOT NULL DEFAULT 0
gift_day            TEXT NOT NULL DEFAULT ''
play_event_number   INTEGER NOT NULL DEFAULT 0
local_award_number INTEGER NOT NULL DEFAULT 0
award_frequency    INTEGER NOT NULL DEFAULT 0
reset_date          TEXT NOT NULL DEFAULT ''
updated_at          TEXT NOT NULL
```

注意：

- 没有 `currency` 字段；
- `un_experience` 仍然是灵元/未使用经验同一池；
- 原版字符串字段 `unUsedTime`、`upDateTime` 如无业务用途暂存到迁移 extras，不伪造新语义；
- 基础属性默认值必须由应用初始化策略决定，不在 schema 中伪造原版观测值。

## 8. bond_roles / used_codes

### bond_roles

```text
profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE
role_id    INTEGER NOT NULL
name       TEXT NOT NULL
rank       TEXT NOT NULL
level      INTEGER NOT NULL DEFAULT 0
exp        INTEGER NOT NULL DEFAULT 0
gift_max   INTEGER NOT NULL DEFAULT 10
PRIMARY KEY(profile_id, role_id)
```

### used_codes

```text
profile_id  TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE
code        TEXT NOT NULL
redeemed_at TEXT NOT NULL
PRIMARY KEY(profile_id, code)
```

礼包码的全局库存/兑换规则由服务器业务层管理，玩家已使用关系保存在此表。

## 9. active_runs

替代 v3 的 `run_save`，仍保留原版 save_data 字段语义，并把网页续玩上下文拆到 JSON。

```text
profile_id    TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE
version       INTEGER NOT NULL DEFAULT 1
world         TEXT NOT NULL
root_id       TEXT
seed          INTEGER
event_id      TEXT
year          INTEGER NOT NULL DEFAULT 0
ended         INTEGER NOT NULL DEFAULT 0
str           INTEGER NOT NULL DEFAULT 0
wit           INTEGER NOT NULL DEFAULT 0
physique      INTEGER NOT NULL DEFAULT 0
fam           INTEGER NOT NULL DEFAULT 0
phy           INTEGER NOT NULL DEFAULT 0
lick          INTEGER NOT NULL DEFAULT 0
agi           INTEGER NOT NULL DEFAULT 0
charm         INTEGER NOT NULL DEFAULT 0
site          INTEGER NOT NULL DEFAULT 0
profession    INTEGER NOT NULL DEFAULT 0
talent_ids_json TEXT NOT NULL DEFAULT '[]'
consumed_json   TEXT NOT NULL DEFAULT '[]'
history_json    TEXT NOT NULL DEFAULT '[]'
events_played  INTEGER NOT NULL DEFAULT 0
award_rain_id  TEXT
updated_at     TEXT NOT NULL
```

一个 profile 最多一份 active run。

## 10. lives / life_events

### lives

完整人生摘要：

```text
id             TEXT PRIMARY KEY
profile_id     TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE
world          TEXT NOT NULL
seed           INTEGER
root_id        TEXT
years          INTEGER NOT NULL DEFAULT 0
events_played  INTEGER NOT NULL DEFAULT 0
reason         TEXT NOT NULL DEFAULT ''
exp_gain       INTEGER NOT NULL DEFAULT 0
attrs_json     TEXT NOT NULL DEFAULT '{}'
talents_json   TEXT NOT NULL DEFAULT '[]'
award_rain_id  TEXT
created_at     TEXT NOT NULL
```

索引：

```text
(profile_id, created_at DESC)
```

### life_events

```text
id        INTEGER PRIMARY KEY AUTOINCREMENT
life_id   TEXT NOT NULL REFERENCES lives(id) ON DELETE CASCADE
seq       INTEGER NOT NULL
year      INTEGER
event_id  TEXT
content   TEXT NOT NULL
delta     TEXT NOT NULL DEFAULT ''
UNIQUE(life_id, seq)
```

`delta` 保存属性变化文案，方便复盘，不重新依赖当前文案常量。

## 11. award_rains / award_balls

经验雨完整数据独立于人生摘要。

### award_rains

```text
id             TEXT PRIMARY KEY
profile_id     TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE
life_id        TEXT REFERENCES lives(id) ON DELETE SET NULL
seed           INTEGER
level          INTEGER NOT NULL DEFAULT 0
total_exp      INTEGER NOT NULL DEFAULT 0
collected_exp  INTEGER NOT NULL DEFAULT 0
status         TEXT NOT NULL DEFAULT 'pending'
created_at     TEXT NOT NULL
completed_at   TEXT
```

`status`：

```text
pending
active
completed
cancelled
```

### award_balls

```text
rain_id       TEXT NOT NULL REFERENCES award_rains(id) ON DELETE CASCADE
ball_id       INTEGER NOT NULL
value         INTEGER NOT NULL
kind          TEXT NOT NULL DEFAULT 'white'
side          TEXT NOT NULL DEFAULT 'left'
collected_at  TEXT
PRIMARY KEY(rain_id, ball_id)
```

经验入账必须在同一事务中完成：

```text
标记 ball collected
增加 profile_state.un_experience
增加 award_rains.collected_exp
递增 profile revision
```

重复收集同一 ball 必须被主键和状态检查拒绝。

## 12. plugin_state

```text
profile_id  TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE
plugin_id   TEXT NOT NULL
version     INTEGER NOT NULL DEFAULT 1
state_json  TEXT NOT NULL DEFAULT '{}'
updated_at  TEXT NOT NULL
PRIMARY KEY(profile_id, plugin_id)
```

插件不能创建任意主表。第一版所有插件数据进入此表，并受 quota 限制。

## 13. save_revisions

用于冲突诊断和恢复。

```text
id             INTEGER PRIMARY KEY AUTOINCREMENT
profile_id     TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE
revision       INTEGER NOT NULL
reason         TEXT NOT NULL
snapshot_hash  TEXT NOT NULL
source         TEXT NOT NULL
created_at     TEXT NOT NULL
UNIQUE(profile_id, revision)
```

`source`：

```text
standalone
local
hosted
import
plugin
```

默认保留最近 30～100 个 revision，具体由部署配置决定。

## 14. 一世结算事务

`recordLife` 必须执行：

```text
BEGIN IMMEDIATE

检查 profiles.revision = expectedRevision
插入 lives
批量插入 life_events
更新 profile_state
删除 active_runs
如果有经验雨：写入 award_rains / award_balls
更新 profiles.revision
写入 save_revisions

COMMIT
```

任一步失败都必须回滚。

## 15. v3 → v4 迁移

迁移映射：

```text
slots        → profiles
player_state → profile_state
bond_roles   → bond_roles.profile_id
used_codes   → used_codes.profile_id
run_save     → active_runs
lives        → lives.profile_id
life_events  → life_events（增加 delta 默认空串）
```

迁移步骤：

1. 创建 v4 新表；
2. 为每个 v3 slot 生成 `local:<slot.name>` profile_id；
3. 复制 player_state、bond_roles、used_codes；
4. 复制 run_save 为 active_runs；
5. 给 lives 和 life_events 补 profile_id；
6. 保留旧表只读备份；
7. 校验行数和关键金额；
8. 写入 schema_migrations；
9. 将 schema_version 设置为 4。

迁移校验至少包括：

```text
un_experience 总和
roles 数量
used_codes 数量
active_run 数量
lives 数量
life_events 数量
```

## 16. 暂不放进 v4 的内容

- AI 对话记录；
- 插件源码；
- 登录 session token；
- 密码明文或 AI Key；
- 排行榜聚合表；
- 多实例分布式锁；
- PostgreSQL 特有字段。

这些内容以后通过独立服务或迁移增加，不污染核心游戏存档。
