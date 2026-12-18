-- 异世界转生模拟器 · v2 SQLite schema v4
--
-- 设计来源：docs/human/V2-SCHEMA-V4.md
-- 用法：v3 → v4 迁移工具先在 pending 库执行本文件，再复制数据并校验；
--       正式应用不得直接对旧库执行半套 DDL。
--
-- 注意：
--   1. 没有 currency 字段；灵元 = un_experience。
--   2. life_events 通过 profile_id 直接按档案隔离。
--   3. resetDate 在 v1/v3 中已映射为 gift_day，v4 不保留重复 reset_date。
--   4. session / request replay 表在 server-only auth 库，不在本文件。

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS schema_meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS schema_migrations (
  version    INTEGER PRIMARY KEY,
  name       TEXT NOT NULL,
  checksum   TEXT NOT NULL,
  applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS accounts (
  id            TEXT PRIMARY KEY,
  guest_id      TEXT NOT NULL UNIQUE,
  display_name  TEXT UNIQUE,
  password_hash TEXT,
  status        TEXT NOT NULL DEFAULT 'active',
  bound_at      TEXT,
  last_login_at TEXT,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_accounts_display_name
  ON accounts(display_name) WHERE display_name IS NOT NULL;

CREATE TABLE IF NOT EXISTS profiles (
  id           TEXT PRIMARY KEY,
  account_id   TEXT REFERENCES accounts(id) ON DELETE SET NULL,
  guest_id     TEXT NOT NULL UNIQUE,
  kind         TEXT NOT NULL DEFAULT 'local-guest',
  display_name TEXT,
  revision     INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS profile_state (
  profile_id        TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  level             INTEGER NOT NULL DEFAULT 0,
  un_experience     INTEGER NOT NULL DEFAULT 0,
  use_progress_exp  INTEGER NOT NULL DEFAULT 0,
  attribute         INTEGER NOT NULL DEFAULT 0,
  reset_unmber      INTEGER NOT NULL DEFAULT 1,
  power_att         INTEGER NOT NULL DEFAULT 0,
  wisdom_att        INTEGER NOT NULL DEFAULT 0,
  physique_att      INTEGER NOT NULL DEFAULT 0,
  family_att        INTEGER NOT NULL DEFAULT 0,
  gift_talents      INTEGER NOT NULL DEFAULT 0,
  gifts_today       INTEGER NOT NULL DEFAULT 0,
  gift_day          TEXT NOT NULL DEFAULT '',
  un_used_time      TEXT NOT NULL DEFAULT '',
  event_votes_json  TEXT NOT NULL DEFAULT '{}',
  play_event_number INTEGER NOT NULL DEFAULT 0,
  local_award_number INTEGER NOT NULL DEFAULT 0,
  award_frequency   INTEGER NOT NULL DEFAULT 0,
  updated_at        TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS bond_roles (
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  role_id    INTEGER NOT NULL,
  name       TEXT NOT NULL,
  rank       TEXT NOT NULL,
  level      INTEGER NOT NULL DEFAULT 0,
  exp        INTEGER NOT NULL DEFAULT 0,
  gift_max   INTEGER NOT NULL DEFAULT 10,
  gift_number INTEGER NOT NULL DEFAULT 5,
  PRIMARY KEY (profile_id, role_id)
);

CREATE TABLE IF NOT EXISTS used_codes (
  profile_id  TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  code        TEXT NOT NULL,
  redeemed_at TEXT NOT NULL,
  PRIMARY KEY (profile_id, code)
);

CREATE TABLE IF NOT EXISTS active_runs (
  profile_id    TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  version       INTEGER NOT NULL DEFAULT 1,
  world         TEXT NOT NULL,
  root_id       TEXT,
  seed          INTEGER,
  event_id      TEXT,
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
  talent_ids_json TEXT NOT NULL DEFAULT '[]',
  consumed_json   TEXT NOT NULL DEFAULT '[]',
  history_json    TEXT NOT NULL DEFAULT '[]',
  events_played   INTEGER NOT NULL DEFAULT 0,
  award_rain_id   TEXT,
  updated_at      TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS lives (
  id            TEXT PRIMARY KEY,
  profile_id    TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  world         TEXT NOT NULL,
  seed          INTEGER,
  root_id       TEXT,
  years         INTEGER NOT NULL DEFAULT 0,
  events_played INTEGER NOT NULL DEFAULT 0,
  reason        TEXT NOT NULL DEFAULT '',
  exp_gain      INTEGER NOT NULL DEFAULT 0,
  attrs_json    TEXT NOT NULL DEFAULT '{}',
  talents_json  TEXT NOT NULL DEFAULT '[]',
  award_rain_id TEXT,
  created_at    TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_lives_profile_created
  ON lives(profile_id, created_at DESC);

CREATE TABLE IF NOT EXISTS life_events (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  life_id    TEXT NOT NULL REFERENCES lives(id) ON DELETE CASCADE,
  seq        INTEGER NOT NULL,
  year       INTEGER,
  event_id   TEXT,
  content    TEXT NOT NULL,
  delta      TEXT NOT NULL DEFAULT '',
  UNIQUE(life_id, seq)
);

CREATE INDEX IF NOT EXISTS idx_life_events_profile_life
  ON life_events(profile_id, life_id, seq);

CREATE TABLE IF NOT EXISTS award_rains (
  id            TEXT PRIMARY KEY,
  profile_id    TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  life_id       TEXT REFERENCES lives(id) ON DELETE SET NULL,
  seed          INTEGER,
  level         INTEGER NOT NULL DEFAULT 0,
  total_exp     INTEGER NOT NULL DEFAULT 0,
  collected_exp INTEGER NOT NULL DEFAULT 0,
  status        TEXT NOT NULL DEFAULT 'pending',
  created_at    TEXT NOT NULL,
  completed_at  TEXT
);

CREATE TABLE IF NOT EXISTS award_balls (
  rain_id      TEXT NOT NULL REFERENCES award_rains(id) ON DELETE CASCADE,
  ball_id      INTEGER NOT NULL,
  value        INTEGER NOT NULL,
  kind         TEXT NOT NULL DEFAULT 'white',
  side         TEXT NOT NULL DEFAULT 'left',
  collected_at TEXT,
  PRIMARY KEY (rain_id, ball_id)
);

CREATE TABLE IF NOT EXISTS plugin_state (
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  plugin_id  TEXT NOT NULL,
  version    INTEGER NOT NULL DEFAULT 1,
  state_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL,
  PRIMARY KEY (profile_id, plugin_id)
);

CREATE TABLE IF NOT EXISTS save_revisions (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id    TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  revision      INTEGER NOT NULL,
  reason        TEXT NOT NULL,
  snapshot_hash TEXT NOT NULL,
  source        TEXT NOT NULL,
  created_at    TEXT NOT NULL,
  UNIQUE (profile_id, revision)
);
