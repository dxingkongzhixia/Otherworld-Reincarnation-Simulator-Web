# ADR-0105：事件点赞/点踩持久化与小三角桌面尺寸

- 状态：存储/计数口径已被 ADR-0108 取代（`profile.eventVotes` 迁出到 `event_votes`/`event_stats`；三角尺寸与作者面板 UI 部分仍有效）
- 日期：2026-12-17
- 关联：`web/core/meta/meta-core.js`、`web/app/play.js`、`web/app/ui/log-view.js`、`web/style.css`、`web/store.js`、`web/adapters/store/*`、`tools/serve.py`、`tools/store_server.py`、`server/api_v1.py`、`db/schema*.sql`、`web/compat/*`、`docs/HANDOVER.md`

## 背景

1. 行底作者三角在桌面端仍偏大（上版 30×19），用户反馈需要缩小。
2. 作者、点赞数、点踩数应绑定事件；原版事件文本数据中的 `author`/`like`/`dislike` 是静态基数，需要新增网页端的点赞/点踩交互并持久化到当前档案。
3. 项目同时有 v1（localStorage / `serve.py` SQLite）、v4 Browser/Local/Remote StorePort 和 hosted API，必须避免另起孤立缓存导致不同模式不同步或导入导出丢失。

## 存储方案（采用）

### 1. 数据模型：每档案事件投票映射

在 `Meta.data` 增加：

```json
"eventVotes": { "xiuxian:2000001": 1, "magic:12345": -1 }
```

- key：`<worldKey>:<eventId>`，世界与事件共同定位，避免两世界同 id 冲突。
- value：`1`=赞，`-1`=踩，没有记录即未投票（取消时删除 key，不保留 0）。
- 事件静态 `like` / `dislike` 基数保持只读、不改写共享事件数据；展示值为  
  `like = baseLike + (vote==1 ? 1 : 0)`，`dislike = baseDislike + (vote==-1 ? 1 : 0)`。
- 点赞/点踩切换：再点同向取消；赞↔踩互斥并同时调整两个显示值。
- `Meta` 新增：`eventVoteKey` / `getEventVote` / `toggleEventVote` / `eventVoteCounts`；`normalize()` 清洗只保留 ±1。

### 2. 落库：复用 profile_state 的 JSON 列

- v1 `db/schema.sql` 的 `player_state`、v4 `db/schema-v4.sql` 的 `profile_state` 各新增：
  `event_votes_json TEXT NOT NULL DEFAULT '{}'`。
- 既有数据库通过各入口的 `ALTER TABLE ... ADD COLUMN` 幂等补列（与 `un_used_time` 同一先例，不改 `schema_version=4`）：
  `tools/serve.py`、`tools/store_server.py`、`server/api_v1.py`、`web/adapters/store/browser-sqlite-store.js`。
- 映射链路全部补齐：
  - `web/store.js`：`STATE_KEYS` + `toPayload` + `hydrate`（`/api/save` 玩家字段 `eventVotes`）。
  - `web/adapters/store/sqlite-core.js`：`profileObject` / `applyProfile` 读写 `event_votes_json`。
  - `tools/store_server.py` / `tools/serve.py`：snapshot/apply_profile、read_save/write_save 做 JSON 编解码。
  - `web/compat/legacy-store-port.js`、`store-compat.js`、`dual-write-store-port.js`：profile 字段透传、hydrate 深拷贝、空快照判断。
  - `web/adapters/store/schema-v4.js` 由 `db/schema-v4.sql` 重新生成。
- 备份导出/导入与 hosted export/import 原本按整张 `profile_state` 复制，所以自动带上 `event_votes_json`；清理/迁移同样兼容。
- localStorage 独立模式直接随 `isekai.meta.v1` 存 `eventVotes`；v4 Browser/Local/Remote 与 v1 SQLite 都经既有 StorePort 检查点落库，无新表、无跨用户共享计数写入竞争。

## UI 变更

1. **三角缩小**：桌面视觉从 30×19 缩小到 22×14（`border-left/right: clamp(8px, 1vw, 11px)`、`border-top: clamp(11px, 1.3vw, 14px)`）；手机仍为 16×11；透明按钮命中区保持 44×34。
2. **点赞/点踩交互**：作者面板文本改为 `作者：xxx    赞 [n]    踩 [m]`，其中赞/踩是 `.event-vote` 按钮（`data-vote=like|dislike`、`aria-pressed`、`.is-active`）；点击 `stopPropagation` 不会推进事件；Preact `AuthorBar` 与无 Preact `appendEventRow` 同步实现；面板默认收起，点三角展开。
3. **事件绑定**：`makeLogRow` 传入 `worldKey`、`eventId`、`authorName`、`baseLike`、`baseDislike`；每行仅读写自己的 `world:event` 投票；不同世界同 id 互不影响。

## 验证

- `node tools/test_core_equivalence.mjs`：新增点赞/切换/跨世界隔离/取消断言；`EXPECTED_META_DIGEST` 更新为 `ef2fbafac1c54d14def1aa65920090dd57340e1cdbd7787848780d43411cf43b`。
- `node tools/test_restoration_play_ui.mjs`：新增赞 +1 → 切踩 → 取消、`aria-pressed`、`localStorage.eventVotes` 持久化断言；PASS。
- 手工浏览器验证：v1 SQLite 刷新后保持；`?store=local` 与 `?store=v4` 刷新后保持；桌面三角实测 22×14、手机 16×11。
- `node tools/check.mjs --json`、`test_store_ports.mjs`、`test_store_compat.mjs`、`test_runtime.mjs`、`test_local_entry.mjs`、`test_migrate_v3_v4.py`、`test_screen_adaptation.mjs`、`test_fallback_mode.mjs` 等全部通过。

## 后果

- 当前档案的点赞/点踩随 v1/v4/local/remote/localStorage 与存档导出导入一致迁移；换设备登录 hosted / 导入导出可保留自己的投票。
- 计数是“原版基数 + 当前档案投票”的本地复刻语义，不是跨用户实时聚合；若未来需要全服实时计数，应另行设计服务端 `event_stats` 表与 API，不能直接改写静态 `web/data/*.js`。
- 新增列默认 `{}` 对旧档案零迁移成本；无资源/manifest 变化，relay 无需更新。
