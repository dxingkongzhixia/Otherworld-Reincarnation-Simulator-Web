# ADR-0072：游玩 UI 复原（行卡 / 作者面板 / 行内选项 / 死亡动画 / 结束页）

- 状态：已接受
- 日期：2026-12-15
- 关联：`web/app/play.js`、`web/index.html`、`web/style.css`、`web/core/engine/engine-core.js`、
  `web/fallback.js`、`tools/build_web_data.py`、`web/data/magic.js`、`web/data/xiuxian.js`、
  `tools/test_restoration_play_ui.mjs`、`tools/check.mjs`、`docs/REVERSE.md §9`、`docs/RESTORATION-MATRIX.md`

## 反汇编证据（`libil2cpp.so` + `script.json`）

- `PlayingController.append_current`（`0xA86608`）：在 `log_content` 下实例化 `row_template`；
  从 `event_record.content`（偏移 `0x40`）写正文；`has_choice`（`event_record.get_has_choice`，`0xA78A9C`）
  为真时调用 `bind_choice`（`0xA86EF4`）和 `pop_choice`（`0xA87334`）；随后
  调用 `add_author_toggle`（`0xA873A0`）、`scroll_to_bottom_soon`（`0xA87C7C`）、
  `trim_rows_soon`（`0xA87CD0`）。
- 行模板路径字面量（`reverse/stringliteral.json`）：`ContentText`、`Triangle`、`TriangleRow`、
  `ForAuthor`、`TitleBg`、`TitleBgNoLine`（`0x1654808` 等）。
- `add_author_toggle`（`0xA873A0`）：`record.author`（`0x48`）`Trim` 后非空时才创建可点击的作者开关；
  `create_author_panel`（`0xA88010`）拼出
  `作者：` + (`author` 或 `佚名`) + `    赞 ` + `like`（`0x50`）+ `    踩 ` + `dislike`（`0x58`）。
  对应字面量 `作者：` / `佚名` / `    赞 ` / `    踩 `（`0x165d7c0` / `0x165d7b8` / `0x1652568` / `0x1652570`）。
- `bind_choice`（`0xA86EF4`）用 `event_record.option_text`（`yes` 0x60 / `no` 0x68）填行内按钮；
  回调进入 `choose_in_row`（`0xA86C90`）：隐藏选项容器、把所选文本显示到行内、调用
  `game_session.choose`，然后设置 `next_advance_time = unscaledTime + 0.4f`
  （常量 `0x3770a0`）。
- `PlayingController.advance`（`0xA86A70`）：未绑定/无 session/已结束/当前有选项时直接返回；
  `unscaledTime < next_advance_time` 时也返回；成功后设置同样的 `+0.4f`，执行
  `game_session.proceed` → `append_if_new` → `finish_life` 或 `refresh_status`。
- `pop_choice`（`0xA88E54` 状态机）缩放/淡入时长 `0.15f`（`0x376e90`）；
  `settle_row`（`0xA8944C` 状态机）行稳定动画 `0.12f`（`0x376ef0`）。
- `trim_rows_soon`（`0xA87CD0`）：活动行数 `>= 0x28`（40）且
  `ScrollRect.verticalNormalizedPosition <= 0.1f`（`0x376f78`）时，从最旧的活动行开始
  停用/销毁最多 `0x14`（20）行（跳过 row/choice 模板），然后滚到底部。
- `finish_life`（`0xA86B54`）：`win = current.type == 2`；播放
  `DeathAnimator.play(age, win, show_end)`。`DeathAnimator.play`（`0xA7FAD4`）失败时
  age 文本为 `享年\n` + age + `岁`（字面量 `0x165d788` / `0x165d860`），胜利为空；
  时长表 `0x377510` 为 `[2.8f, 4.2f]`，胜利取 2.8s、失败取 4.2s；`skip_click`（`0xA80C2C`）可跳过。
- `show_end`（`0xA887EC`）：`AudioManager.back()`，`end_view.SetActive(true)` 并
  `SetAsLastSibling`。`rebirth`（`0xA8889C`）：`TalentSelection.begin()`、`PlayerMod.clear()`、
  清 session/database、`save_system.delete()`、隐藏 end_view、`GameFlow.SetState(2)`（回 Start）。
- `share_button` 在 `PlayingController.bind`（`0xA85488`）中被绑定；`PlayingController` 方法表中
  没有独立 share 方法，属于平台分享/外部打开一类行为，网页用 Web Share API / 剪贴板做等价实现。

## 决策

1. **事件数据**：`tools/build_web_data.py` 的 `FIELDS` 末尾追加 `author`、`like`、`dislike`
   （下标 42/43/44），重新生成 `web/data/magic.js` / `xiuxian.js`（数据源为本地研究目录的原始 JSON；
   只提交文本事件数据，不复制任何素材）。`engine-core.js` 的 `Rec` 增加对应 getter；
   `fallback.js` 行长度同步到 45。`picture` / `tag` 与 `islike` / `isdislike`（原数据均为空）暂不纳入。
2. **行卡**：`play.js` 用 `appendEventRow` 生成 `.entry.event-row` 行卡，包含左侧年龄、
   正文 `.row-content`、嵌套的属性变化行 `.entry.delta`、作者开关/面板、行内选项槽、已选文本、
   底部三角指示 `.row-triangle`。保持 `#log .entry` / `.entry.delta` 选择器兼容旧回归测试。
3. **行内选项**：保留唯一的 `#choices` 容器，渲染当前事件时移入当前行 `.row-choice-slot`；
   选择后把所选文本写入 `.row-chosen`、隐藏按钮，再进入下一条；旧测试的
   `#choices button` 选择器继续成立。
4. **作者面板**：仅当 `author` 非空时显示“作者”开关，展开文本按原版拼接
   `作者：xxx    赞 n    踩 m`（空作者时用 `佚名`，但按原版开关行为不显示入口）。
5. **节奏/裁剪**：`next_advance_time` 使用 0.4s，保留“过快点击被忽略”的原版行为；
   浏览器回归测试用 `?fast=1` 跳过这 0.4s（仅测试钩子，业务默认不变）。
   行数达到 40 且日志接近底部时移除最旧最多 20 行。
6. **结算与死亡动画**：`endLife` 渲染 `screen-death`（`end_view` 的网页对应物），新增
   “分享这一世”按钮（Web Share → 剪贴板降级）；自然结束时在页面上叠加纯 CSS
   `#death-anim`（失败 4.2s / 胜利 2.8s，点击跳过），`giveup` 不播放动画。
   **有意偏差**：原版先播死亡动画再显示 end_view；网页先切到 `screen-death` 再在其上叠动画，
   以保留既有 `screen-death` 契约与 E2E 时序。原版 `Lose_death` / `Win_death` 等纹理未入开源仓库，
   当前用程序化 CSS 兜底，恢复素材后可替换为原图。
7. **重生**：`#btn-again` 对应 `PlayingController.rebirth`，清理 session/选择/死亡动画并回主菜单。

## 测试

- 新增 `tools/test_restoration_play_ui.mjs`（真实 Chrome，全量门禁 `check.mjs --all` 的
  `restoration-play-ui` 步骤）：构造带作者+选项的存档续玩，断言行卡/年龄/三角/行内选项/
  作者面板文本、选择后行内已选、type=1 结束事件的死亡动画、end_view 分享（剪贴板降级）与重生。
- 受 `?fast=1` 影响的旧浏览器测试：`e2e`、`e2e_v4`、`e2e_local`、`e2e_run`、
  `test_fallback_mode`。

## 证据

```text
node tools/test_restoration_play_ui.mjs  PASS
node tools/check.mjs --json              30 fast steps: 26 pass / 4 skip, ok=true（本工作区缺 source/*.apk）
node tools/e2e.mjs xiuxian               PASS
node tools/e2e_run.mjs                   PASS
node tools/e2e_v4.mjs                    PASS
node tools/e2e_local.mjs                 PASS
node tools/test_fallback_mode.mjs        PASS
```

## 后果

- 游玩页从纯文本日志变为可核对的行卡结构；作者/点赞/点踩字段重新可见；
  选项、三角、裁剪、继续点击节奏与死亡动画均按反汇编证据实现。
- 仍需 M4 处理原版 UI 纹理（`ContentText`、`TitleBgNoLine`、`sharelife`、`returnlife`、
  `Lose_death`、`Win_death` 等）与场景/prefab 精确坐标；`picture` / `tag` 字段仍待单独评估。
