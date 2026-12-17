# ADR-0101：`award_exp_flow` 分步入账（1.0s 等待 + 5 段 step + rem）

- 状态：已接受（收尾遗留项：`award_exp_flow` 分步入账；修订 ADR-0073 第 4 条原子入账取舍）
- 日期：2026-12-17
- 关联：`web/core/meta/meta-core.js`、`web/app/meta-ui.js`、`tools/test_restoration_m3.mjs`、
  `tools/test_core_equivalence.mjs`、`tools/e2e_award.mjs`

## 反汇编证据（重新核对）

- `SoulStrengthenController.collect_award`（0xA97980）：
  1. `localAwardNumber > 0` 则 -1；
  2. `award_exp_queue.Enqueue(exp)`；
  3. 若 `flag award_exp_flowing == false` → `StartCoroutine(award_exp_flow())`（协程同步执行到第一个 yield，立即置 flowing=true）；
  4. `PlayerDataStore.save()`；Destroy(clone)；`render()`。**不直接修改 `unExperience`**。
- `award_exp_flow` 状态机 MoveNext（0xA98808）：
  - 状态 0：`award_exp_flowing = true`；`WaitForSecondsRealtime(1.0f)`；
  - 状态 1：循环 `Dequeue` 清空队列求和 `total`；`step = total / 5`（int 除法，`0x66666667` 魔数右移 33）、
    `rem = total % 5`；计数器 `[0x30]=0`；立即执行一次「`unExperience += step` + render」，
    然后 `WaitForSecondsRealtime(0.1f)`（0x376f78）；
  - 状态 2：`counter = old + 1`；`counter < 5` → 再 `+= step` + render + wait 0.1s；
    `counter >= 5` → `unExperience += rem` + `save()` + `render()` + `award_exp_flowing=false`，协程结束。
  - 因此时间线为：t=0 collect；t=1.0s 第 1 段；t=1.1/1.2/1.3/1.4s 第 2–5 段；t=1.5s 第 6 次加 rem 并保存。

## 实现

- `web/core/meta/meta-core.js`：
  - 新增运行时字段 `Meta.awardFlow = { flowing, stage:'idle'|'wait'|'credit', queue, wait, step, rem, count }`
    （`load()` 重置；与原版一致不落盘）；
  - `collectAward(id)`：标记球 collected、`rain.collected += value`、`enqueueAwardFlow(value)`（首次入队启动 1.0s wait）、
    更新 rain 状态并 `save()`（此时 `unExperience` 尚未增加，保存的是已收集状态）；
  - `tickAwardFlow(dt)`：按上述状态机推进（支持任意 dt 跨阶段）；`awardFlowState()` 暴露状态供 UI/测试查询；
  - 第 6 次入账 `rem` 后 `save()`；若 credit 期间又有球入队，网页会自动启动下一轮 wait 1.0s，
    避免原版「credit 期间点击且之后无点击」时经验永久滞留在队列（安全性增强，已在此记录）。
- `web/app/meta-ui.js`：
  - 新增 `awardFlowTimer`（100ms 间隔，`?fast=1` 仅测试压缩 100 倍），调用 `Meta.tickAwardFlow`，
    有变化时刷新 `renderAwardRain()` + `renderStrengthen()`（灵元/进度 UI 随分段更新）；
  - `renderStrengthen()` 末尾 `syncAwardFlowTick()`，在 flow 进行中自动启动/结束后停止计时器。
- 数据/接口影响：`Meta.awardRainState()` 结构不变；v4/v2 的服务端 `collectAwardBall` RPC 保持原有原子语义；
  页面路径在 flow 结束时才把完整 `unExperience` 推送到 Store（`Store.push` debounce 后落盘）。
  运行时队列与原版一样不持久化：在 1.5s 流程中途关闭页面，已收集球保留、未入账部分按原版语义丢失。
- ADR-0073 第 4 条“collectAward 立即入账原子”由本 ADR 取代；逐球幂等与全收集守恒仍保留
  （`collectAward` 对已收集球返回 `{ok:false,value:0}`）。

## 验证

- `tools/test_restoration_m3.mjs` 更新/新增：collect 后 `unExperience` 仍为 0；wait 1.0s 前不变；
  t=1.0s 第 1 段，随后每 0.1s 一段（共 5 段 step），第 6 次加 rem 后 `unExperience == total` 且 flowing=false；
  重复收集幂等；两球跨 credit 入队时自动开始下一轮不丢经验。
- `tools/test_core_equivalence.mjs`：`exerciseMeta` 在 collect 后调用 `Meta.tickAwardFlow(2)` 推进完成；
  `EXPECTED_META_DIGEST` 保持 `b2ff63d9dbbb2a7623f055dda1082184189074ba8ad74e9150d72cb149beb170`（终态一致）。
- `tools/e2e_award.mjs`：收集完全部球后等待 `Meta.awardFlowState().flowing === false`，再断言
  localStorage / SQLite 账本经验等于球值之和；`?fast=1` 下计时器压缩、测试约数百毫秒完成。
- 浏览器核验：强化页点击经验球后 `#st-unexp` 在 ~1.0s 后开始分段增长，1.5s 后达到总和并落盘。
