-- 异世界转生模拟器 · 网页复刻版存档库
--
-- 设计目标：
--   1. 一表对应原版 PlayerSaveData 的一个字段组，字段名尽量保留原版语义（见 docs/SAVE-FORMAT.md）
--   2. 元进度（灵魂强化 / 灵魂羁绊 / 礼包码）按规范化拆表，方便直接查
--   3. 每一世单独一行（lives），可选记录逐条事件（life_events），用来复盘
--
-- 用法：tools/serve.py 启动时自动执行本文件（幂等，全部 IF NOT EXISTS）

PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

-- 记录 schema 版本，将来加字段时用它做迁移判断
CREATE TABLE IF NOT EXISTS schema_meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- 存档槽位。网页版默认只有一个 'main'；预留多槽位
CREATE TABLE IF NOT EXISTS slots (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT    NOT NULL UNIQUE,
  created_at TEXT    NOT NULL,
  updated_at TEXT    NOT NULL
);

-- 等价于原版 PlayerSaveData：灵魂强化 + 属性点 + 灵元
-- 字段与原版一一对应（名字改蛇形）：
--   level / unExperience / useProgressExp / attribute / resetUnmber
--   powerAtt / wisdomAtt / physiqueAtt / familyAtt        （四项基础属性）
--   giftTalents / giftsToday / giftDay                    （礼物与天赋相关）
--
-- ⚠ un_experience 同时是「灵元」：原版 buy-gift 与 soul-strengthen 共用一个字段，
--   证据见 docs/SAVE-FORMAT.md §3。所以这里**没有**单独的 currency 列。
CREATE TABLE IF NOT EXISTS player_state (
  slot_id         INTEGER PRIMARY KEY REFERENCES slots(id) ON DELETE CASCADE,
  level           INTEGER NOT NULL DEFAULT 0,
  un_experience   INTEGER NOT NULL DEFAULT 0,
  use_progress_exp INTEGER NOT NULL DEFAULT 0,
  attribute       INTEGER NOT NULL DEFAULT 0,
  reset_unmber    INTEGER NOT NULL DEFAULT 1,
  power_att       INTEGER NOT NULL DEFAULT 8,
  wisdom_att      INTEGER NOT NULL DEFAULT 0,
  physique_att    INTEGER NOT NULL DEFAULT 8,
  family_att      INTEGER NOT NULL DEFAULT 4,
  gift_talents    INTEGER NOT NULL DEFAULT 0,
  gifts_today     INTEGER NOT NULL DEFAULT 0,
  gift_day        TEXT    NOT NULL DEFAULT '',
  un_used_time    TEXT    NOT NULL DEFAULT '',
  event_votes_json TEXT   NOT NULL DEFAULT '{}',
  updated_at      TEXT    NOT NULL
);

-- 等价于原版 friendship_store 里的角色条目：0=白洛竹SR，1=白洛竹SSR
CREATE TABLE IF NOT EXISTS bond_roles (
  slot_id  INTEGER NOT NULL REFERENCES slots(id) ON DELETE CASCADE,
  role_id  INTEGER NOT NULL,
  name     TEXT    NOT NULL,
  rank     TEXT    NOT NULL,
  level    INTEGER NOT NULL DEFAULT 0,
  exp      INTEGER NOT NULL DEFAULT 0,
  gift_max INTEGER NOT NULL DEFAULT 10,
  gift_number INTEGER NOT NULL DEFAULT 5,
  PRIMARY KEY (slot_id, role_id)
);

-- 已使用的礼包码（原版是 usedCodes 数组）
CREATE TABLE IF NOT EXISTS used_codes (
  slot_id     INTEGER NOT NULL REFERENCES slots(id) ON DELETE CASCADE,
  code        TEXT    NOT NULL,
  redeemed_at TEXT    NOT NULL,
  PRIMARY KEY (slot_id, code)
);

-- 每一世的结局。world = magic / xiuxian / city
CREATE TABLE IF NOT EXISTS lives (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  slot_id       INTEGER NOT NULL REFERENCES slots(id) ON DELETE CASCADE,
  world         TEXT    NOT NULL,
  seed          INTEGER,
  root_id       INTEGER,
  years         INTEGER NOT NULL DEFAULT 0,
  events_played INTEGER NOT NULL DEFAULT 0,
  reason        TEXT    NOT NULL DEFAULT '',
  exp_gain      INTEGER NOT NULL DEFAULT 0,
  attrs_json    TEXT    NOT NULL DEFAULT '{}',
  talents_json  TEXT    NOT NULL DEFAULT '[]',
  created_at    TEXT    NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_lives_slot_created ON lives(slot_id, created_at DESC);

-- 逐条事件流水（可选写入）。用来查「这一世是怎么死的」
CREATE TABLE IF NOT EXISTS life_events (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  life_id  INTEGER NOT NULL REFERENCES lives(id) ON DELETE CASCADE,
  seq      INTEGER NOT NULL,
  year     INTEGER,
  event_id INTEGER,
  content  TEXT    NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_life_events_life ON life_events(life_id, seq);

-- 进行中的一世：原版 isekai_save.json（save_data，TypeDefIndex 3707）的字段，
-- 外加网页续玩需要的上下文（世界 / 种子 / 消耗集合 / 天赋 id / 日志）。
-- 注意原版 save_system.save 其实没有任何调用者，这个文件在原版里从没被写过；
-- 字段语义仍严格照抄（见 docs/SAVE-FORMAT.md §5）。
CREATE TABLE IF NOT EXISTS run_save (
  slot_id       INTEGER PRIMARY KEY REFERENCES slots(id) ON DELETE CASCADE,
  version       INTEGER NOT NULL DEFAULT 1,
  world         TEXT    NOT NULL DEFAULT '',
  root_id       INTEGER,
  seed          INTEGER,
  event_id      INTEGER,
  year          INTEGER NOT NULL DEFAULT 0,
  ended         INTEGER NOT NULL DEFAULT 0,
  str           INTEGER NOT NULL DEFAULT 0,
  wit           INTEGER NOT NULL DEFAULT 0,
  physique      INTEGER NOT NULL DEFAULT 0,
  fam           INTEGER NOT NULL DEFAULT 0,
  phy           INTEGER NOT NULL DEFAULT 0,
  lick          INTEGER NOT NULL DEFAULT 0,
  agi           INTEGER NOT NULL DEFAULT 0,
  charm         INTEGER NOT NULL DEFAULT 0,
  site          INTEGER NOT NULL DEFAULT 0,
  profession    INTEGER NOT NULL DEFAULT 0,
  talent_ids    TEXT    NOT NULL DEFAULT '[]',
  consumed      TEXT    NOT NULL DEFAULT '[]',
  events_played INTEGER NOT NULL DEFAULT 0,
  history_json  TEXT    NOT NULL DEFAULT '[]',
  updated_at    TEXT    NOT NULL
);

-- 便捷视图：当前存档一眼看完
CREATE VIEW IF NOT EXISTS v_save_summary AS
SELECT s.name                                        AS slot,
       p.level                                       AS soul_level,
       p.un_experience                               AS unused_exp,
       p.use_progress_exp                            AS level_progress,
       p.attribute                                   AS free_points,
       p.power_att || '/' || p.wisdom_att || '/' ||
       p.physique_att || '/' || p.family_att         AS base_attrs,
       p.un_experience                               AS spirit_currency,
       r.level                                       AS bond_level,
       r.exp                                         AS bond_exp,
       (SELECT COUNT(*) FROM used_codes c WHERE c.slot_id = s.id) AS codes_used,
       (SELECT COUNT(*) FROM lives l WHERE l.slot_id = s.id)      AS lives_played,
       s.updated_at                                  AS updated_at
FROM slots s
LEFT JOIN player_state p ON p.slot_id = s.id
LEFT JOIN bond_roles   r ON r.slot_id = s.id AND r.role_id = 0;

-- v3：新增 run_save（进行中的一世）。改结构时加列用 ALTER TABLE，改语义升版本号。
INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('schema_version', '3');
