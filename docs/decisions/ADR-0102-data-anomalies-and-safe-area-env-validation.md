# ADR-0102：数据异常边界确认与 safe-area 真实 `env()` 管线验证

- 状态：已接受（收尾遗留项：数据异常、真机安全区前置验证）
- 日期：2026-12-17
- 关联：`tools/test_restoration_m2.mjs`、`tools/test_screen_adaptation.mjs`、`docs/REVERSE.md §25`

## 1. 数据异常（修仙 101 孤儿 pid / 魔幻 10 空正文 / 修仙 2 条 type=2）

### 反汇编证据

`event_database.load_from_text`（0xA77084）：

- `JsonUtility.FromJson` 后清空 `all`/`dict`/`consumed`；遍历事件数组，每条对 id 字段调用
  `event_record.parse_int`（0xA7809C）；`id >= 1` 即加入 `all` 与 `dict[id]`（重复 id 只计数跳过，不覆盖）；
  `id < 1` 直接跳过。
- **没有**按 `pid` 是否存在、`content` 是否为空或 `type` 值过滤；也没有为孤儿 pid 补父事件。
- 之后 `find_life_root(root_id)`、`pick_father_event` 等按 `pid == root id` 过滤，所以孤儿 pid 记录
  不会进入任何人生根的池（除非被 jump/选项按 id 直接指向）；空正文也只是普通事件（Playing 行卡显示空文本）；
  `type=2` 由 `PlayingController.finish_life` 判为胜利结局（`win = type == 2`）。

### 引擎/数据结论与测试

`tools/test_restoration_m2.mjs` 新增第 9 节（直接加载 `web/data/magic.js` / `xiuxian.js` 真实数据）固定：

- 魔幻 6188 事件 / 160 根；修仙 4554 事件 / 3 根，与数据一致；
- 修仙 101 条 `pid` 不在事件 id 集合中的记录保持原样载入、可按 id 取到、不属于任何根池；
- 魔幻 10 条空 content 记录保持原样；`1210210` 选项进入 `1210212`（content 为空）后状态/后续选项正常、
  不抛错；
- 修仙 `2500417` / `2500468` 两条 `type=2` 的 `isEnd=true`，`proceed()` 置 `finished=true`
  `reason='寿终'`；`play.js finishLife` 的 `win = type===2` 判定与之一致。

结论：数据生成器与引擎保持原版“不过滤、不修复”的行为；异常记录不会导致崩溃，且边界有回归测试保护。

## 2. safe-area：CDP 真实 `env(safe-area-inset-*)` 管线验证

此前 `tools/test_screen_adaptation.mjs` 通过 `document.documentElement.style.setProperty('--safe-top', ...)`
直接覆盖 CSS 变量，只验证了后续布局消费，没有验证 `env(safe-area-inset-*)` → CSS 变量这一层。
本次改为：

- 在 `openPage()` 创建 CDP session，调用 `Emulation.setSafeAreaInsetsOverride`
  （`{insets:{top,right,bottom,left}}`，Chrome 159 实测可用），由浏览器把覆盖值注入真实 `env()`；
- 断言 `getComputedStyle(document.documentElement).getPropertyValue('--safe-top')` 等等于覆盖值
  （竖屏刘海 393×852 → top 47 / bottom 34；横屏 844×390 → left/right 21），并保留原有布局/溢出断言；
- 屏幕适配测试从 135 项增至 **137/137 PASS**。

仍待真机项：真实 iOS Safari / Android Chrome 在地址栏伸缩、旋转、系统手势条显隐时的动态行为
无法在无头桌面 Chrome 中完全代表；但 CSS `viewport-fit=cover` + `100dvh` + `env()` 管线和 CDP 覆盖已验证，
真机只需做最终烟测（不再有已知代码缺口）。
