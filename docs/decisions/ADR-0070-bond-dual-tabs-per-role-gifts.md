# ADR-0070：羁绊双角色 / 每角色礼物次数 / 每日重置 / 随机世界对齐

- 状态：已接受
- 日期：2026-12-15
- 关联：`web/core/meta/meta-core.js`、`web/app/meta-ui.js`、`web/app/play.js`、`web/index.html`、`web/style.css`、
  `db/schema.sql`、`db/schema-v4.sql`、`web/adapters/store/`、`tools/serve.py`、`tools/store_server.py`、`server/api_v1.py`

## 反汇编证据

- `friendship_store.ensure_role`（VA 0xA79534）：新角色写入 8 字节常量 `(gift_number=5, gift_number_max=10)`。
- `friendship_store.load`（VA 0xA79218）：version<=1 迁移时 `gift_number_max<=0 -> 10`、`gift_number<=0 -> 5`；
  `friendship_save` 没有日期字段，**原版礼物次数不按天重置**（只有 `debug_add_gift` 每次 +5、上限 `gift_number_max`）。
- `SoulBondController.send_gift`（VA 0xA93F04）：按 `current_role` 取角色；先判 `unExperience(0x24) >= price`，
  再判 `role.level >= 20`（满级）、`role.gift_number <= 0`（次数不足）；扣灵元、`gift_number -= 1`、
  `exp_today(DateTime.Now)` 加好感；SSR 需 `ssr_unlocked`（SR 好感 5 级）。
- `friendship_gift.exp_today`（VA 0xA78FF0）：按 `weekday_index=(DayOfWeek+6)%7` 取 7 天经验。
- `friendship_gift.bonus_today`（VA 0xA790AC）：`exp` 数组存在某天 `< exp_today` 时为 true，即今日经验高于全周最小值；
  `SoulBondController.bonus_text`（VA 0xA93544）：`今日+20%：` + 加成礼物名 Join。
- `friendship_store.talk_stage`（VA 0xA7A624）：0-4→0、5-9→1、10-14→2、15-19→3、>=20→4；
  `talk_for`（VA 0xA7A214）：阶段 + 角色偏移选行（SR id 1..5，SSR id 6..10），
  星期列为 `(weekday_index + day_offset) mod 7`，返回带 `<color=#RRGGBB>` 的原文。
- `SoulBondController.switch_role`（VA 0xA937CC）：SSR 未解锁时拒绝切换并 `set_status`；
  `refresh`：`current_role==1 && !ssr_unlocked` 强制回 SR；`update_milestones` / `update_heart_bar` 使用 5/15/20 里程碑。
- `PlayerDataStore.refresh_daily_reset`（VA 0xA7C90C）：`resetDate != today` 时写回本地日期并 `resetUnmber=1`、保存；
  同一天 `resetUnmber<0 -> 0`、`>=2 -> 1`。
- `GiftCodeController.send`（VA 0xA832D8）：`unExperience += max(experience,0)`；
  `max(talents,0) >= 1` 时加到 `upDateTalentsCount`（0x4C）；成功后 `close_after_delay`。
- `WorldSelectController.pick_random`（VA 0xA9C7F4）：`Random.Range(0,2)` → 魔幻 / 修仙。

## 决策

1. 角色数据增加每角色 `giftNumber` / `giftNumberMax`（默认 5 / 10），`giftMax` 保留为 `giftNumberMax` 的 v2 兼容别名；
   SQLite v3/v4 `bond_roles` 新增列 `gift_number INTEGER NOT NULL DEFAULT 5`，旧库在
   `tools/serve.py` / `tools/store_server.py` / `server/api_v1.py` / `BrowserSqliteStore` 启动时自动 `ALTER TABLE` 补齐。
2. `sendGift(giftId, roleId)` 按角色扣次数；不再使用全局 `giftsToday`（保留字段仅作旧档兼容）。
3. `refreshDaily()` 按原版 `refresh_daily_reset` 精确分支实现，日期用本地时区 `YYYY-MM-DD`；
   `giftDay` 继续作为 `resetDate` 的唯一存储列（v4 文档既有映射）。
4. `talkFor(roleId, level, weekday, dayOffset)` 改为原版签名；返回富文本原文，由 `meta-ui.js` 转成彩色 `span`。
5. 羁绊页新增 SR/SSR 双页签、SSR 锁定提示、剩余礼物数、`bonus_text`、5/15/20 心形里程碑、聊天按钮按 `talk_cycle` 轮换。
6. 世界选择页新增「随机世界」按钮，点击走 `pickRandomWorld()`（`Math.random() < 0.5` → 魔幻/修仙）。
7. 礼包码 `talents` 继续写到既有 `giftTalents` 字段，明确它的语义就是原版 `upDateTalentsCount`；
   `unUsedTime` / `upDateTime` 与完整 `getTalentsCount` 消费路径仍待后续 schema 扩展。

## 后果

- 默认 `file://` v4（IndexedDB）与 v1 localStorage 都会持久化每角色剩余礼物次数；旧库自动补列，不丢档。
- `test_core_equivalence.mjs` 的 meta digest 因玩法按证据修正而更新为
  `799ab78c94507fe323b094c6c6da86774bb5b95c5b25a7de7a4a6ea46b502afa`。
- 新增 `tools/test_restoration_bond.mjs`（fast gate 第 30 步）；`e2e_meta.mjs` 覆盖 SSR 锁定/解锁与 SSR 独立送礼次数。
- 仍未完成：礼物拖拽面板/心形原版贴图、`unUsedTime`/`upDateTime` 落库、`getTalentsCount` 与 `upDateTalentsCount` 的消费路径、
  游玩页作者面板/结束页/死亡动画。
