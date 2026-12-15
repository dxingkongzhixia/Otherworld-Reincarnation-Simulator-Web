# ADR-0074：羁绊对话 5 秒隐藏、礼物拖拽与 Spine 动画名（SoulBondController / GiftDragItem）

- 状态：已接受
- 日期：2026-12-15
- 关联：`web/app/meta-ui.js`、`web/spine.js`、`web/index.html`、`web/style.css`、
  `tools/test_restoration_bond_ui.mjs`、`tools/test_restoration_bond.mjs`、`tools/check.mjs`、
  `docs/REVERSE.md §11`

## 反汇编证据（`libil2cpp.so` + `script.json`）

- `SoulBondController.OnEnable`（`0xA8CA34`）：把 `talk_cycle`（0xF4）清 0，停止
  `talk_hide`（0xB0）协程，`talk_root`（0xA8）与 `gift_panel`（0xF8）都 `SetActive(false)`，
  再 `hide_menu_chrome`、`refresh`。
- `SoulBondController.refresh`（`0xA8F994`）：`talk_for(current_role, role.level, now, 0)`
  （`0xA901DC` 处 `w3 = wzr`）把 `talk_text` 预填成 `day_offset=0` 的文本，但不会显示
  `talk_root`；同时调用 `SoulBondSpine.show_role(current_role)`（`0xA8FB48`）。
- `SoulBondController.refresh_talk`（`0xA93A34`）：
  - `talk_for(role, level, DateTime.Now, talk_cycle)`，**先读取 `talk_cycle`**，
    `talk_text` 写回后再 `talk_cycle++`；
  - `talk_root.SetActive(true)` + `SetAsLastSibling`；
  - 停止旧 `talk_hide`，启动 `hide_talk(5.0f)`（`fmov s0,#5.0`）；
  - `AudioManager.click()`、`SoulBondSpine.play_talk()`、`set_status(空串)`。
- `SoulBondController.hide_talk`（`0xA93C50`）的迭代器 `MoveNext`（`0xA94910`）：
  `WaitForSecondsRealtime(seconds)` 后 `talk_root.SetActive(false)`、`talk_hide = null`。
- `SoulBondController.switch_role`（`0xA937CC`）：SSR 未解锁直接 `set_status` 返回；
  否则 `current_role = role`、`talk_cycle = 0`、停止 `talk_hide`、隐藏 `talk_root`、
  `heart_tip = -1`，再 `refresh`。
- `SoulBondController.add_gift_cell`（`0xA91EBC`）：每个礼物格同时挂 `Button.onClick`
  与 `GiftDragItem`（`AddComponent` 后写 `icon` 0x28、`on_drop` 0x20），两者最终都调用
  `send_gift`。`GiftDragItem` 字段：`on_drop`(0x20)、`icon`(0x28)、`ghost`(0x30)、
  `ghost_rect`(0x38)、`canvas`(0x40)。
- `GiftDragItem.OnEndDrag`（`0xA8412C`）：销毁 ghost 并把 `ghost` 置空；
  若 `PointerEventData.position.y > Screen.height * 0.35f` 才调用 `on_drop`。
  0.35f 位于 `0x376EE0`（`0x3EB33333`，小端 `33 33 B3 3E`）。
- `SoulBondController.send_gift`（`0xA93F04`）成功尾部：先 `play_gift`（`0xA94314`），
  若 `add_exp` 的返回值 ≥ 1 调 `AudioManager.level_up`（`0xA9431C..0xA94334`），
  再 `set_status`、`refresh`。
- `SoulBondSpine` 的动画名通过 metadata usage 槽和 `.rela.dyn` 的
  `R_AARCH64_RELATIVE` addend 解析：
  - `play_idle`（`0xA95514`）按 `current_role` 选 `animation_1`（SSR，槽 `0x15FC6A0` →
    `0x16595F0`）或 `animation_2`（SR，槽 `0x15FC6C0` → `0x16595F8`）；
  - `play_talk`（`0xA93CCC`）→ `animation_3`（槽 `0x15FC610` → `0x1659600`）；
  - `play_gift`（`0xA94394`）→ `animation_4`（槽 `0x15FC668` → `0x1659608`）；
  - `play_anim`（`0xA953EC`）只对 `animation_1` / `animation_2` 传 `loop=true`，
    实际调用 `Spine.AnimationState.SetAnimation(trackIndex=0, name, loop)`（`0x12715E8`），
    不追加待机动画。`animation_5` 没有被上述方法引用。

## 决策

1. **对话默认隐藏、按点击显示**：`#bd-talk` 初始带 `hidden`；进入羁绊页（`#btn-bond`）与
   切换角色时清 `talkCycle`、取消隐藏计时、隐藏 `talk_root`；`refresh` 只预填
   `day_offset=0` 的文本。点击「聊天」走 `refreshBondTalk()`：显示当前 `talk_cycle` 的文本，
   随后 `talk_cycle++`，5 秒后自动隐藏；再次点击重启 5 秒计时。`?fast=1` 仅把该 5 秒
   测试钩子缩到 100ms，默认仍为 5000ms。
2. **礼物拖拽**：实现 `GiftDragItem` 语义——拖动超过 6px 出现 ghost；释放点
   `clientY < innerHeight * (1 - 0.35)`（等价 Unity 的 `position.y > height * 0.35`）
   才调用 `send_gift`；下方释放不送礼。拖拽结束后补发的 click 会被委托层的捕获监听拦截，
   避免把一次拖拽算成两次送礼。普通 click 与拖拽 drop 共用 `giveGift()`。拖拽 drop 时
   显式播 `GameAudio.sfx('ui')`，因为原版 `send_gift` 不依赖 Button 的点击音。
   送礼成功且升级数 ≥1 时播 `GameAudio.sfx('upgrade')`（对应 `AudioManager.level_up`）。
3. **Spine 动画名对齐**：删除网页原先每 5.2 秒在 5 段动画间自动轮播的行为。待机按角色循环
   `animation_2`（SR） / `animation_1`（SSR）；聊天播一次 `animation_3`，送礼成功播一次
   `animation_4`。这些动画均为一次性播放，只有 `animation_1/2` 是循环；原版
   `play_anim` 不会在一次性动画后自动排队待机，网页按同语义实现。
4. **保留的非原版入口**：`#bd-anim`「换动作」按钮仍保留，用于手动浏览 5 段动画；
   它不属于原版 UI，后续 M4 处理皮肤/资源时再决定去留。
5. **本轮不做的部分**：`build_gift_panel`/`open_gift_panel`/`close_gift_panel` 的
   覆盖层礼物面板（当前仍为页面内联网格）、`gift_sprite` 对应的礼物图标（ghost 使用文字
   兜底）、`ProgressHeart`/`TalkBtn`/`GiftBtn` 贴图、对话面板动画与 5 秒隐藏时的过渡效果
   仍留待 M4。
   触摸端未做真机回归：拖拽使用 pointer events 实现，移动浏览器中原生页面滚动与卡片拖拽
   的手势竞争未单独处理；普通 click 送礼仍可用。后续若要求移动端拖拽体验，再单独处理
   `touch-action` / 长按启动等手势。

## 验证

```text
node tools/test_restoration_bond.mjs      PASS  # 静态接线 + 既有元进度回归
node tools/test_restoration_bond_ui.mjs   PASS  # 新浏览器步骤：隐藏/5s/角色重置/拖拽/点击
node tools/e2e_meta.mjs                   PASS
node tools/e2e_media.mjs                  PASS  # Spine 5 段动画、音频与双存储
node tools/check.mjs --json               31 steps: 27 pass / 4 skip, ok=true（本工作区缺 source/*.apk）
python tools/repo_guard.py                PASS
```

新增 `tools/test_restoration_bond_ui.mjs`（全量门禁 `check.mjs --all` 的
`restoration-bond-ui` 浏览器步骤，使用 `?store=v1&fast=1`）。它覆盖：进入页面 `talk_root`
隐藏且文本已预填、两次聊天点击分别用 `talk_cycle=0/1`、5 秒隐藏、切 SSR 后 `talk_cycle`
清 0、拖拽到上方区域恰好送一次、拖到下方不送、普通 click 仍送一次，以及页面无报错。

## 并发/数据注意

- 本轮未改存档字段、schema 或 `web/data/*.js`；`test_core_equivalence.mjs` 的 meta digest
  保持不变。
- `?fast=1` 是浏览器测试钩子，影响 `next_advance_time`、经验雨计时与羁绊对话隐藏；默认
  不带参数时保持 0.4s / 1–3s / 5s 原版节奏。
