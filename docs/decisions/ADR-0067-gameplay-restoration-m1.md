# ADR-0067：玩法复原 M1（开局流程、属性分配、天赋选择、结算与经验雨来源）

- 状态：已接受
- 日期：2026-12-15
- 关联：`web/core/engine/engine-core.js`、`web/core/meta/meta-core.js`、`web/app/play.js`、`web/index.html`、`web/style.css`、`tools/simulate.mjs`、`tools/test_restoration_m1.mjs`、`docs/REVERSE.md §7`、`docs/SAVE-FORMAT.md §10`

## 决策

按 `libil2cpp.so` 反汇编（详见 `REVERSE.md §7`）修正 M1 P0 玩法口径：

1. **流程顺序恢复为原版 GameFlow**：
   `世界选择 → 天赋选择（Talent, state 3）→ 属性分配（Property, state 4）→ 游玩（Playing, state 5）`。
   属性页返回会清空已选天赋并置 `needs_roll=1` 重新抽取；天赋页返回主菜单。
2. **属性分配**：
   - 四维基础值取存档 `powerAtt/wisdomAtt/physiqueAtt/familyAtt`（新档为 0）；
   - 每世属性页有 `START_POINT = 20` 点临时分配，显示 `base + add`；
   - 支持四项 +/−、长按（先等 `0.6s`，之后每 `0.07s` 连发一次）、
     `Random.Range(0, remaining)` 三次后余数给家境；
   - `enter_life` 把 `base + add` 写入本世初始四维，并只登记已选天赋 id。
3. **天赋抽取/选择**：
   - `TalentRepository.roll(10)` 只过滤 `hiddent == 1`，不按 weight 过滤；
   - Fisher-Yates：`i = n-1..1`，`j = Random.Range(0, i)`（`[0, i-1]`），取前 `min(10, n)` 个；
   - 正常最多选 3 个；`全都要` = 把 10 个全部加入 chosen + `all_mode=1` 并立即提交；
   - 重抽无消耗；`can_submit` 按反汇编规则（all_mode: chosen>0；shown<10: true；否则 chosen==3）。
4. **新档与换世初始化**：
   - 新档四维基础值全 0，只设 `resetUnmber=1`；旧网页的 `8/0/8/4` 不是原版新档值；
   - `Meta.onEnterLife()`：`level=1`、`useProgressExp=0`、`unExperience<=0` 时补 `100` 并保存。
5. **一世结算与经验雨**：
   - `PlayingController.finish_life/show_end` 不发经验；正常流程没有写 `localAwardNumber` 的调用点；
   - `localAwardNumber` 只由 `SoulStrengthenController.debug_trigger_rain` 写 20–29，再由 `collect_award` 递减；
   - 因此 `play.js` 的 `endLife` **不再自动**按 `max(10, eventsPlayed*1.5)` 发经验雨，人生流水 `expGain=0`；
   - `beginAwardRain` / 经验雨面板继续保留给显式调试与 v2 存档契约测试。
6. **工具口径统一**：`tools/simulate.mjs` 不再把 `TalentData` 八维字段加到开局属性，只登记天赋 id。

## 证据

```text
node tools/test_restoration_m1.mjs   PASS
node tools/check.mjs --json          28/28 PASS（本地含源码；clean CI 为 24 pass / 4 skip）
node tools/e2e.mjs xiuxian           PASS（新流程 世界→天赋→属性→游玩，20 点校验）
node tools/e2e_run.mjs               PASS
node tools/e2e_v4.mjs                PASS
node tools/e2e_local.mjs             PASS
node tools/test_fallback_mode.mjs    PASS
node tools/test_dual_write_entry.mjs PASS
node tools/test_plugin_entry.mjs     PASS
node tools/e2e_meta.mjs / e2e_gift.mjs / e2e_award.mjs PASS
```

## 后果

- 网页开局行为与原版顺序一致；属性分配真正可利用 20 点；
- 不再在死亡时凭空给经验雨；经验雨成为显式调试/兼容能力，后续 M3 再按原版 `debug_trigger_rain` 逻辑精修；
- 仍待 M2/M3：`refresh_daily_reset` 日期格式/时区、`upDateTalentsCount` 与 `giftTalents` 映射、
  SSR 羁绊角色、每角色礼物次数、原版 UI/动画与资源接入。
