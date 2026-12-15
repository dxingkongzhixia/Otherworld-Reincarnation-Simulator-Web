# ADR-0073：经验雨与灵魂强化 M3（spawn_award / debug_trigger_rain / 长按连发）

- 状态：已接受
- 日期：2026-12-15
- 关联：`web/core/meta/meta-core.js`、`web/app/meta-ui.js`、`web/index.html`、`web/style.css`、
  `tools/test_restoration_m3.mjs`、`tools/test_restoration_strengthen.mjs`、`tools/e2e_award.mjs`、
  `tools/check.mjs`、`tools/test_core_equivalence.mjs`、`docs/REVERSE.md §6.1.1 / §10`

## 反汇编证据（`libil2cpp.so` + `script.json`）

- `SoulStrengthenController.spawn_award`（`0xA973E8`）：
  - 球数来源：`debug_trigger_rain`（`0xA97BC8`）写 `localAwardNumber = Random.Range(20, 30)`；
  - `w25`（抖动半宽）= `max(floor(level_exp / 50), 1)`（`mul x10,x8,0x51EB851F` +
    `asr x10,x10,#0x24`）；**不是**早期文档的 `/100`；
  - 白球 = `round_half_even(level_exp * 117 / (level + 117))`（float32 顺序，`Math.Round` .5 取偶）；
  - 金球 = `floor((4 * level_exp * 0x51EB851F) / 2^36) + level * 5`
    （≈ `floor(8 * level_exp / 100) + level * 5`；早期文档的 `4/100` 少算一半）；
  - 抖动：`Random.Range(exp - w25, exp + w25)`（int 上界排他）再 `max(..., 1)`；
  - `which_award_number` 初始 1；`which > roll` 出金球并重置 1，否则 +1；
  - `refresh_award`（`0xA97180`）在 `spawn_award` 前写 `award_timer=Random.Range(1,4)`，
    间隔 1/2/3 秒；`OnEnable`（`0xA95D5C`）初始 `award_timer=3.0f`、`which=1`。
- `collect_award`（`0xA97980`）：`localAwardNumber` -1（若 >0）、入队、启动
  `award_exp_flow`、保存、销毁球、render。
- `award_exp_flow`（状态机 `0xA98808`）：wait 1.0s 后把队列总和分成
  `step = sum/5`、`rem = sum%5`，每 0.1s 加 `step`（共 5 次），第 6 次加 `rem`。
- `Update`（`0xA970B4`）+ `ButtonLongPress`（`0xA7E070`）：
  - `ButtonLongPress.holdTime` 默认 `0.6f`（`0x3f19999a`）；
  - 600ms 后 `press()` 置 `onPress=true`；每帧累计，达到 `0.04f`（`0x377068`）调用
    `upgrade_once()`；pointerup 取消、未达长按则触发一次 `onClick`。
- `upgrade_once`（`0xA972A4`）：`gain = floor(level_exp/100)`（shift 37），`level_exp<=99`
  时 `csinc` 取 1；`useProgressExp >= level_exp` 时循环升级并 `attribute++`。
- `reset_points`（`0xA97DBC`）：`resetUnmber<1` 走 `show_reset_tip`（`今日重置次数已用完`，
  1.5s 后恢复 `每天回复一点`）；否则四维回收到 `attribute`、`resetUnmber--`、写 `unUsedTime`。

## 决策

1. **替换经验雨生成模型**：`buildAwardRain` 不再把 `total` 分摊到球上，按原版
   `debug_trigger_rain` / `refresh_award` / `spawn_award` 生成 20–29 颗球：
   默认球数 `20 + Random.Range(0,10)`，每颗球记录 `delay`（1–3 秒）、`gold`、`side`、
   `value`；`awardRain.total` = 各球值之和。`beginAwardRain` 的第一个参数仅作旧调用兼容保留。
2. **新增 `Meta.debugTriggerRain(options)`**：对应原版 ContextMenu 调试入口，令 rain 立即
   active、timer=0、生成第一颗球（20–29 颗）。`startAwardRain` 同样立即生成第一颗。
3. **逐颗出现**：`Meta.tickAwardRain(dt)` 还原 `refresh_award` 的 1–3 秒计时器；
   `meta-ui.js` 在强化页以 100ms 间隔推进（`?fast=1` 时压缩 100 倍供浏览器测试）。
   恢复出的 v2 快照没有 `spawned/timer` 字段，因此读档时未收集球视为已生成，避免刷新后卡死。
4. **入账保持 v2 原子契约**：`collectAward` 仍立即把球值加到 `unExperience`（幂等），
   不复制原版 `award_exp_flow` 的 1s 等待 + 5 段分步写；UI 用 `+value` 浮字/动画表达吸收。
   这是与 v2 `SaveSnapshot` “逐球入账必须原子且幂等”的明确取舍。
5. **有意的缩小**：原版 `refresh_award` 只看 `localAwardNumber>=1`、没有已生成球数上限；
   网页模型预生成一轮 20–29 颗并全部释放后停止，以匹配 v2 经验雨快照与既有交接口径。
6. **灵魂强化 UI**：实现 ButtonLongPress 的 600ms 长按 + 40ms 连发（单点只 `upgrade_once`
   一次）；增加 `<progress id="st-progress-bar">` 对应 Slider；重置次数为 0 时显示
   `今日重置次数已用完` 1.5s 后恢复 `每天回复一点`；`upgradeOnce` 的 `level_exp<=99` 分支改为 1。
7. **测试**：新增 fast 步骤 `restoration-m3`（固定种子球值基线、20–29 颗、计时器、守恒/幂等、
   upgrade gain）与浏览器步骤 `restoration-strengthen`（单点/长按、松手停止、进度条、重置提示、
   逐颗出现）；`e2e_award` 改为断言“球值之和 = 总经验”并使用 `?fast=1` 压缩 1–3s 计时器。

## 证据

```text
node tools/test_restoration_m3.mjs           PASS
node tools/test_restoration_strengthen.mjs   PASS
node tools/check.mjs --json                  31 steps: 27 pass / 4 skip, ok=true（本工作区缺 source/*.apk）
node tools/e2e_award.mjs                     PASS
node tools/e2e_v4.mjs                        PASS
node tools/e2e_local.mjs                     PASS
```

## 并发/数据注意

- `test_core_equivalence.mjs` 的 meta digest 因经验雨状态（球值、随机顺序、spawned/delay）改变，
  新值为 `b2ff63d9dbbb…`。
- v4 `award_rains` / `award_balls` 表结构不变；`total_exp` 继续等于全部球值之和。
