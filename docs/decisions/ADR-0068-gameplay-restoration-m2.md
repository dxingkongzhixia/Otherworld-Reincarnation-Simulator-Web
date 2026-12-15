# ADR-0068：玩法复原 M2（事件引擎逐字段对齐）

- 状态：已接受
- 日期：2026-12-15
- 关联：`web/core/engine/engine-core.js`、`tools/test_restoration_m2.mjs`、`docs/REVERSE.md §8`、`docs/RESTORATION-MATRIX.md`、ADR-0067

## 决策

按 `event_record` / `event_database` / `game_state` / `game_session` 反汇编修正事件引擎：

1. **门槛默认值与高门槛**：
   - `is<attr>` 缺失/空白按 `int.MinValue`，`less<attr>` 缺失/空白按 `int.MaxValue`；
   - 不再把 `>=100000` 的 `less` 一律裁成 100000（显式 `100000/100001/250000` 都是真实门槛）。
2. **属性不钳零**：`game_state.add_attr` / `copy_from` 直接加减/拷贝；`Session.addAttr`、`Session.restore` 同步去掉 `Math.max(0, ...)`。
3. **权重抽取边界**：`pick_weighted` 使用 `max = total > 0x7ffffffe ? int.MaxValue : total + 1`，
   `roll = rng.Next(0, max)`，累加 `acc >= roll` 返回；`total<=0` 时随机取候选；`branch_year_ok` 用整数 `[0,99]` 与 `number` 比较。
4. **jump 选择**：`pick_jump_target` 只保留 `weight>=1` 且有效/未消耗/可用候选，无候选返回 null；不再拿 weight=0 兜底。
5. **choice 行为**：
   - 选项文本/id 先 Trim，`option_id` 只认最后一个 `-` 后的子串，无 `-` 返回 0；
   - 目标必须存在且 `is_available`；成功时 `enter(target, target.years)`；
   - 目标无效/已消耗时进入 `make_error_event` 伪事件（`type=0`、`years=""`、`last_year=0`），不再直接结束一世。
6. **jump 失败回退**：`proceed` 与 `enter` 的 auto 链在 jump 无目标时回退到当年 `pick_father_event`，
   只有事件池为空才结束；循环上限固定 1000。
7. **续玩恢复**：`game_state.copy_from` 不钳制属性，允许负数属性随存档恢复。

## 证据

```text
node tools/test_restoration_m2.mjs   PASS
node tools/test_restoration_m1.mjs   PASS
node tools/test_core_equivalence.mjs PASS（engine digest 更新为 35372b9b…）
node tools/check.mjs --json          29/29 PASS（本地含源码；clean CI 为 25 pass / 4 skip）
node tools/e2e.mjs xiuxian           PASS
node tools/e2e_run.mjs               PASS（含负数属性续玩）
node tools/e2e_v4.mjs / e2e_local.mjs PASS
```

## 后果

- 事件门槛（尤其修仙 100000/100001/250000 档）不再被误判；
- 失败 jump/choice 行为与原版一致，属性可负、存档可恢复负数；
- 随机数仍是 `mulberry32`（原版 `System.Random`，seed==0 走 Guid hash），是否需要触发序列级复刻留待后续；
- 下一阶段继续 M2：SSR 羁绊双页签/每角色礼物次数/富文本对话、礼包码 `upDateTalentsCount` 映射、
  每日重置字段、游玩 UI（作者/结束页/分享/死亡动画）与界面规格提取。
