# ADR-0108：事件投票独立关系表 + hosted 跨用户统计（每设备/IP 一票）

- 状态：已接受（取代 ADR-0105 的“profile.eventVotes 本地个人投票”存储与计数口径）；其中 `browser` 模式/IndexedDB 与 `sqlite-core.js` 迁移实现已由 ADR-0109 删除，Schema v6 与投票语义继续有效
- 日期：2026-12-18
- 关联：`db/schema-v6.sql`、`web/adapters/store/schema-v6.js`、`web/adapters/store/sqlite-core.js`、`web/adapters/store/*-sqlite-store.js`、`web/app/event-votes.js`、`web/app/ui/log-view.js`、`web/app/play.js`、`web/compat/store-compat.js`、`web/compat/fallback-store-port.js`、`web/core/meta/meta-core.js`、`tools/store_server.py`、`server/api_v1.py`、`tools/serve.py`、`tools/backup_hosted.py`、`tools/restore_hosted.py`、`tools/hosted_healthcheck.py`、`deploy/isekai-api.service`、`docs/HANDOVER.md`

## 背景

ADR-0105 把点赞/点踩映射 `profile.eventVotes` 塞进 `save_state.data_json.profile`，页面数字是“静态基数 + 当前档案自己的一票”。这适合离线个人记录，但有两个问题：

1. 服务器版本需要**跨用户统计**：所有玩家应当看到同一份聚合计数，而不是各看各的“基数 + 我的一票”。
2. 服务器版本需要**每设备限一票**（用户建议按 IP 判断），同一设备的重复点击不能叠加；同时个人投票又不应再让 profile JSON 变臃肿或与 profile revision/checkpoint 产生耦合。

## 决策

### 1. Schema v6：两张关系表

在 `save_state.data_json` 文档模型不变的前提下，新增：

```sql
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

CREATE TABLE IF NOT EXISTS event_stats (
  world         TEXT NOT NULL,
  event_id      TEXT NOT NULL,
  like_delta    INTEGER NOT NULL DEFAULT 0,
  dislike_delta INTEGER NOT NULL DEFAULT 0,
  updated_at    TEXT NOT NULL,
  PRIMARY KEY (world, event_id)
);
```

- `event_votes`：一个 voter 对一个事件至多一行；`value=1` 赞、`-1` 踩；取消即删除行（无行=未投）。
- `event_stats`：只存**增量**，不复制/改写共享事件数据（`web/data/*.js` 的 `like`/`dislike`/`author` 仍只读）。
  页面显示：`like = 静态 like + like_delta`，`dislike = 静态 dislike + dislike_delta`。
- voter_key：
  - `browser`（file://）与 `local`：`profile:<profileId>`，本地 SQLite 内按档案聚合/限一票；
  - `?store=remote`（hosted）：`ip:<sha256('isekai-event-vote-v1:' + 规范化IP)>`，原始 IP 不入库；
    同一 IP 后的所有账号共享一票，不同 IP 各一票（即“每设备”按 IP 近似）。
- 全部写入与聚合增量在同一个 SQLite 事务中完成；投票不 bump `profiles.revision`，也不触发 profile checkpoint。

### 2. 同事务计数规则

`applyEventVote(con, voterKey, world, eventId, value)`：

```
old = event_votes[voterKey, world, eventId] 或 0
next = 请求值（1 / -1 / 0）
like_delta    += (next == 1)  - (old == 1)
dislike_delta += (next == -1) - (old == -1)
next == 0 -> DELETE event_votes 行
next != 0 -> INSERT ... ON CONFLICT(voter_key, world, event_id) DO UPDATE
UPSERT event_stats(world, event_id, like_delta, dislike_delta)
```

- 同向重复投票幂等（`old == next` 不产生增量变化）；
- 赞↔踩切换同时移动两个增量；取消回到未投状态；
- 主键保证单 voter 单事件唯一，hosted 层无需额外锁即可限一票（SQLite 单写者 + `BEGIN IMMEDIATE`）。

### 3. StorePort / facade / API

- 三个 StorePort 适配器实现**对象入参**：
  - `getEventStats({ world, eventIds }) -> { [eventId]: { world, eventId, likeDelta, dislikeDelta, myVote } }`
  - `setEventVote({ world, eventId, value }) -> { ok, world, eventId, value, myVote, likeDelta, dislikeDelta }`
  - `world` 仅允许 `magic|xiuxian|city`；`value` 仅 `1|-1|0`；批量 ids 去重、上限 500；
  - `BrowserSqliteStore` 直接调 `sqlite-core` 并写回 IndexedDB；`LocalSqliteStore` 走 `/api/v1/store/rpc` 的 `getEventStats` / `setEventVote`；`RemoteSqliteStore` 走 hosted HTTP。
- `FallbackStorePort` 原样转发对象入参。
- `StoreCompat` 的 `window.Store` facade 暴露位置参数给前端：
  - `Store.getEventStats(world, eventIds)` → 调 port `{ world, eventIds }`
  - `Store.setEventVote(world, eventId, value)` → 调 port `{ world, eventId, value }`
  - `adapter.getEventStats / setEventVote` 会先 `await ready()`；缺失方法抛 `SCHEMA_UNSUPPORTED`。
- Hosted HTTP 接口（`server/api_v1.py`，需登录会话）：
  - `GET /api/v1/event-stats?world=xiuxian&ids=2000001,2000002`：ids 上限 200，返回 `data.stats`（含全局 delta 与当前 voter 的 `myVote`）；
  - `PUT /api/v1/event-votes`：`{ requestId, clientVersion, world, eventId, value }`；过 cookie/CSRF/Origin/Content-Type 与写限流，`_write_replay` 幂等缓存（不要求 `expectedRevision`）。
- 前端 `web/app/event-votes.js`（`window.EventVotes`，经典脚本 + IIFE）：
  - 按 `"<world>:<eventId>"` 缓存 stats、订阅更新，`ensure()` 把同一 microtask 内新可见行合并成一次批量读取；
  - `toggle()` 先乐观更新，再按 key **串行**发送写请求，只应用最新序号响应，失败回滚；`AuthorBar`（Preact）与无 Preact 回退 `makeLogRow` 都只通过它读写。
  - `Meta.data.eventVotes` 与 `Meta.toggleEventVote/getEventVote/eventVoteCounts` 已删除；`normalize()` 对残留字段直接 `delete`。

### 4. Hosted 每设备（IP）解析与可信反代

部署拓扑是公网 → Caddy（:443）→ `127.0.0.1:8896` API。若只看 TCP peer，所有用户都会是 `127.0.0.1`，跨用户统计和每设备一票都会退化成“全服共用一票”。因此：

- 新增 `--trusted-proxy <IP/CIDR,...>`。`vote_client_ip(peer_ip, forwarded_for)`：
  - TCP peer 不在列表（或列表为空）→ 直接用 TCP peer IP；
  - 在列表内 → 解析 `X-Forwarded-For`，**从右向左**跳过同样命中受信列表的跳，取第一个非受信 IP；全受信则取最左；均非法则回退 peer。
  - 这样 Caddy 默认覆盖/追加真实客户端地址时，客户端伪造的最左项不会变成新的“设备”。
- 该信任**仅限事件投票 voter key**；`--ip-allowlist`、登录锁定、限流、审计继续只看 TCP peer，不改变 ADR-0058/0064 的边界（文档中“XFF 不受信”的说明在这些路径仍成立）。
- `deploy/isekai-api.service` 的 `ExecStart` 增加 `--trusted-proxy 127.0.0.1/32,::1/128`，与模板 Caddy 的本机回环反代匹配。换反代拓扑/上游地址时必须同步修改，否则投票会落成代理 IP。
- 不存原始 IP；`event_votes.voter_key` 是带固定域分隔前缀的 SHA-256 十六进制。

### 5. v5 → v6 迁移

- `sqlite-core.js` 的 `migrateV5`、`store_server.py` 的 `migrate_v5_to_v6`、`api_v1.py` 启动/导入预览共用同一语义：
  - 建 `event_votes` / `event_stats`；
  - 逐 profile 读取**原始 JSON**里的 `profile.eventVotes`（Python 端必须在 `normalize_state` 清字段之前读，否则会丢投票）；
  - 写 `event_votes(profile:<pid>, world, event_id, value)` 并汇总 `event_stats`；非法 key/世界/值/过长 eventId 跳过；
  - 从 JSON 删除 `eventVotes`，`schema_version='6'`，记录 `schema_migrations(6, 'v5-to-v6-event-votes')`。
- `BrowserSqliteStore.open()` 检测到 v5 后迁移并立即 `_persist()` 写回 IndexedDB（库名仍 `isekai-wasm-v5`）；local/hosted 在 `ensure_database` / `init_db` 启动时迁移。v4 及更早仍抛 `MIGRATION_REQUIRED`。
- 注意：hosted 的旧 v5 投票原本按 profile 记录，迁移时转为 `profile:<pid>` 行并计入 delta，同时成为匿名历史票；迁移后新投票按 `ip:` 键计，旧票不会绑定到 IP。这是保留旧计数与不丢历史数据的折中。

### 6. 版本、导出/导入、备份

- `schema_version` / `SAVE_FORMAT_VERSION` / `RuntimeContext.saveFormatVersion` / `formatVersion` 全部升到 **6**；`contracts/save-snapshot.schema.json` 与样例同步 `const 6`。
- `db/schema-v5.sql` 与 `web/adapters/store/schema-v5.js` 删除；`tools/fixtures/schema-v5.sql` 仅作迁移测试夹具。
- local/browser 的整库导出/导入包含 `event_votes`/`event_stats`（本机统计随库走）；local `importBundle` 与 hosted 预览导入接受 v5 bundle 并先迁到 v6。
- hosted `export_bundle` 仍只复制当前 profile 的 `save_state` / `lives` / `life_events`，**不带** `event_votes` / `event_stats`（全局统计不随个人存档导出/覆盖）；hosted `commit_import` 只替换当前 profile 存档与人生历史，不触碰投票表。
- `backup_hosted.py` / `restore_hosted.py` 校验 `schema_version=6`；`hosted_healthcheck.py` 默认 `--expected-schema 6`。

## 验证

- `node tools/check.mjs --json`：fast gate 30/30。
- `node tools/test_store_ports.mjs`：Browser/Local 投票 CRUD、幂等、同向重复、切换、取消、跨世界/事件隔离、参数校验、投票不进 profile、revision 不变、导出导入保留、v5→v6 迁移（含 malformed key 跳过、其他 voter 只看聚合不看个人票）。
- `node tools/test_store_compat.mjs`：facade 位置参数到对象入参转换、缺失方法报 `SCHEMA_UNSUPPORTED`。
- `python tools/test_hosted_policy.py`：`vote_client_ip` 直连/受信代理/非受信 peer/右侧链/伪造左项/IPv4-mapped/非法头回退、`vote_ip_key` 稳定性与不含原始 IP、非法 `--trusted-proxy` 拒绝。
- `node tools/test_hosted_votes.mjs`（新增全量门禁 `hosted-votes`）：不同账号同 IP 共享一票、不同 IP 独立计票、聚合计数对多账号一致、取消/切换、幂等、XFF 右侧解析、上限/世界/值校验、未登录 401、DB 仅存哈希且无原始 IP、hosted 导出不含全局投票表。
- `node tools/test_remote_store.mjs`：RemoteSqliteStore 投票读/写/切换/取消且不改 revision。
- 浏览器：`test_browser_entry.mjs`（投票跨刷新持久化、profile 无 `eventVotes`）、`test_restoration_play_ui.mjs`（真实点击赞/踩/取消与 `aria-pressed`/计数/落库）、`test_local_entry.mjs`、`e2e_local.mjs`、`e2e_browser.mjs`、`test_remote_entry.mjs`、`test_hosted_browser.mjs` 均 PASS。
- `node tools/test_api_v1.mjs`、`test_export_import.mjs`、`python tools/test_backup_restore.py`、`test_deploy_templates.py` 均 PASS。
- `test_core_equivalence.mjs`：`EXPECTED_META_DIGEST` 因移除 `profile.eventVotes` 更新为 `b2ff63d9dbbb2a7623f055dda1082184189074ba8ad74e9150d72cb149beb170`。

## 后果与边界

- **优点**：跨用户统计成为权威 SQLite 聚合，profile JSON 不再因投票膨胀，投票与存档 revision 解耦；本地/hosted 语义统一且计数事务一致。
- **每设备 = 每 IP，不是严格设备指纹**：同一 NAT/校园网/公司网出口的多个玩家共享一票；动态 IP/换网络可再投；清 cookie 无效但换 IP 有效。它是轻量社交信号，不做严格防刷。
- **反代配置敏感**：hosted 生产必须保留 `--trusted-proxy` 与真实客户端 IP 传递；若反代链路未配置，投票会全部落成代理 IP，所有用户共享一票。
- **hosted 导出不含投票**：换账号导入不会带走个人投票/全局统计；如需“携带我的投票”，后续应单独以设备/账号维度导出并解决 IP 变更与重复计数，而不是把全局 `event_stats` 塞进个人 bundle。
- **无新资源/manifest/relay 变更**；仅代码、Schema、部署模板、契约、测试与文档更新。
