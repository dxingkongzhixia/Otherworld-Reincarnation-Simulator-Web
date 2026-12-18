-- 异世界转生模拟器 · SQLite schema v6
--
-- 设计目标：
--   1. 所有落盘位置（本地 tools/serve.py → tools/store_server.py / hosted server/api_v1.py）共用这一份 Schema。
--   2. profile / activeRun / awardRain / pluginState 这四块整体读写的状态存进
--      save_state.data_json 一份 JSON 文档，不再按字段拆列。
--   3. 只追加查询的人生历史保留 lives / life_events 两张表。
--   4. profiles.revision + save_revisions 继续负责乐观锁与审计。
--   5. hosted 的 accounts / auth_* 表属于服务端认证域，不改变游戏数据结构。
--
-- v6 变更：新增 event_votes（每设备/档案对每个事件的一票）与 event_stats（跨用户聚合增量）；
--           v5 数据库首次打开时自动补齐两张表并把 profile.eventVotes 迁出；v4 及更早存档仍废弃。
-- 用法：本地通过 tools/store_server.py 的 ensure_database 初始化（serve.py 启动时调用），
--       hosted 在 server/api_v1.py 启动时执行（ADR-0109 后已无 JS 端 SQLite/sql.js 实现）。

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

-- 每个档案一份文档：{ profile, activeRun, awardRain, pluginState }
CREATE TABLE IF NOT EXISTS save_state (
  profile_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  data_json  TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL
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

-- v6: 事件投票（按 voter_key + 世界 + 事件唯一；hosted voter_key 为 IP 哈希，本地/浏览器为 profile key）
CREATE TABLE IF NOT EXISTS event_votes (
  voter_key  TEXT NOT NULL,
  world      TEXT NOT NULL,
  event_id   TEXT NOT NULL,
  value      INTEGER NOT NULL CHECK (value IN (-1, 1)),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (voter_key, world, event_id)
);

CREATE INDEX IF NOT EXISTS idx_event_votes_event
  ON event_votes(world, event_id, value);

-- v6: 事件聚合增量（页面显示 = 静态基数 + delta；不保存静态基数）
CREATE TABLE IF NOT EXISTS event_stats (
  world         TEXT NOT NULL,
  event_id      TEXT NOT NULL,
  like_delta    INTEGER NOT NULL DEFAULT 0,
  dislike_delta INTEGER NOT NULL DEFAULT 0,
  updated_at    TEXT NOT NULL,
  PRIMARY KEY (world, event_id)
);
