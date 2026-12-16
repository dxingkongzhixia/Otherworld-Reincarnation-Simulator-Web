# ADR-0079：原版音频触发点对齐与 picture/tag 数据审计

- 状态：已接受
- 日期：2026-12-16
- 关联：`web/app/ui.js`、`web/app/meta-ui.js`、`web/app/play.js`、`web/index.html`、
  `tools/test_restoration_audio_triggers.mjs`、`tools/e2e_media.mjs`、`tools/check.mjs`、
  `docs/REVERSE.md §16`、`docs/RESTORATION-MATRIX.md`

## 音频触发点证据（BL 直连扫描 + 反汇编）

对 `libil2cpp.so` 所有可执行段扫描 `BL/B` 目标，`AudioManager` 的调用者只有：

- `AudioManager.play_menu`（0xA76930）→ `play_bgm("MianAuido")`（槽 0x15fb348）
- `AudioManager.play_world`（0xA76B30）：`world == 0` → `"MofaAudio"`（槽 0x15fb378），
  否则 → `"XiuXianAudio"`（槽 0x15fb370）
- `AudioManager.click`（0xA76D98）→ `play_sfx("MianBtnAudio")`（槽 0x15fb398）
- `AudioManager.back`（0xA76DE0）→ `play_sfx("BackOrTanle")`（槽 0x15fb3A0）
- `AudioManager.level_up`（0xA76E28）→ `play_sfx("UpAudio")`（槽 0x15fb3A8）
- `AudioManager.property_up`（0xA76E70）→ `play_sfx("UpProperty")`（槽 0x15fb3B0），**无调用者**
- `AudioManager.stop_bgm`（0xA76BA0），**无调用者**

实际业务调用点：

| 方法 | VA | 触发行为 |
|---|---|---|
| `GameFlow.apply_state` | 0xA824EC | `State == 5 (Playing)` 调 `play_world`（0xA82554），其余状态调 `play_menu`（0xA82560） |
| `PlayingController.OnEnable` | 0xA852DC | 启用游玩页时再调 `play_world`（0xA8545C） |
| `LoadingPage.<Start>d__4.MoveNext` | 0xA842E8 | 开头 `play_sfx("LaadingAuido")`（0xA843A4，槽 0x15fbc48） |
| `MenuController.Run` | 0xA84B18 | 入口无条件 `click`（0xA84B74）；覆盖 6 个 MenuAction（EnterGame/Strengthen/Friendship/Gift/Sound/AgeTips） |
| `PlayingController.show_end` | 0xA887EC | 显示 EndView 前 `back`（0xA88828） |
| `SoulBondController.close_page` | 0xA91AA4 | `back`（0xA91ABC） |
| `SoulBondController.switch_role` | 0xA937CC | SSR 未解锁且 role==1 时直接返回；否则 `click`（0xA9384C） |
| `SoulBondController.refresh_talk` | 0xA93A34 | `click`（0xA93BE4） |
| `SoulBondController.open_gift_panel` | 0xA93D3C | `click`（0xA93DB4） |
| `SoulBondController.close_gift_panel` | 0xA93E68 | `back`（0xA93EAC） |
| `SoulBondController.send_gift` | 0xA93F04 | `gift != null` 后、校验前先 `click`（0xA93FE8）；成功后 `add_exp` 返回值 >= 1 调 `level_up`（0xA94334） |
| `SoulBondController.toggle_heart_tip` | 0xA943E4 | `click`（0xA94428） |

## 决策

1. **不再给所有按钮默认播放 ui 音效**：`ui.js` 的全局 click 监听只播放显式
   `data-sfx`；`data-sfx` 缺失或 `none` 静音（`unlockAudio` 仍对任意按钮触发解锁）。
2. **主菜单 6 个入口**（`#btn-enter`、`#btn-strengthen`、`#btn-bond`、`#btn-giftcode`、
   `#btn-mute`、`#btn-age-tips`）加 `data-sfx="ui"`，对应 `MenuController.Run` 先 click 再执行动作
   （静音按钮因此先 click 再 toggle，静音状态下 `GameAudio.sfx` 自动跳过）。
3. **BGM 状态映射对齐 `GameFlow.apply_state`**：`bgmFor()` 仅对 `play`/`death` 返回世界 BGM，
   其余（`advice`/`loading`/`home`/`world`/`talents`/`attrs`/`strengthen`/`bond`/`giftcode`）都播主菜单 BGM。
   死亡页仍在 `Playing` 状态内，世界 BGM 继续。
4. **羁绊页音效按原版控制器路径**：
   - 合法页签切换、聊天、打开礼物面板、`send_gift`（含失败路径与拖拽释放）、心形提示保留 `click`；
   - `close_page`（返回按钮 `data-sfx="back"`）、`close_gift_panel`（关闭按钮/遮罩/Escape）播放 `back`；
   - `send_gift` 升级（`r.ok && r.ups >= 1`）播放 `level_up`（`upgrade` 键 → `UpAudio.wav`）。
5. **无调用者的路径恢复静音**：世界选择/返回、属性加减与随机、天赋选卡/重抽/提交/返回、
   强化升级/重置/返回、礼包码兑换/返回、AgeTips 关闭、所有 ClosePanelButton 均不播放音效；
   移除 `data-sfx="attr"`、`#btn-upgrade` 的 `upgrade`、`#btn-st-back`/`#btn-gift-back` 的 `back`。
6. **加载/死亡**：保留 `LoadingPage` 直接 `SFX.sfx('loading')`（`LaadingAuido.wav`）；
   `PlayingController.show_end` 对应在 `show('death')` 前播放一次 `back`。
7. **`e2e_media.mjs` 更新**：原来断言选世界后即切世界 BGM，与反汇编不符；改为选世界→天赋→属性
   保持 `home`，进入游玩（Playing=5）后才切 `magic` 并检查缓冲。
8. **心形里程碑提示（`toggle_heart_tip` 0xA943E4 + `update_milestones` 0xA92C38）**：
   - 心形改为可点击 `<button class="bond-heart">`，点击先 `click` 音效，再在选中 index 与 `-1` 间切换；
     仅显示对应 `#bd-heart-tips .bond-heart-tip`，同步 `aria-pressed`/`is-tip-open`。
   - 阈值来自 FieldRVA 槽 0x15fc5b8 `[5,15,20]`；标签文案按 `update_milestones`：
     SR `Lv.5 修为+3` / `Lv.15 修为+5` / `Lv.20 修为+8`；
     SSR `Lv.5 羁绊天赋` / `Lv.15 羁绊天赋` / `Lv.20 羁绊满`。
   - `switch_role`（0xA938A8）在合法切换时把 `heart_tip` 置 `-1` 并隐藏全部标签；网页切页签同样重置。

## picture / tag 数据审计

- 原始事件 JSON 每条 52 字段，含 `picture`、`tag`、`islike`、`isdislike`、`create_time`、`update_time`。
- 运行时 `event_record`（TypeDefIndex 3696，dump.cs 0x10..0x178）只有 46 个字段，**没有**
  `picture`/`tag`/`islike`/`isdislike` 字段，也没有对应属性或读取方法；`PlayingController` 也没有配图/标签字段。
- 数据分布（本地 `data/` 原始表）：
  - 魔幻 6188 条：`picture != 0` 0 条；`tag` 非空 76 条，全部 `type=1`（76 条死亡事件）。
  - 修仙 4554 条：`picture == 1` 2 条（`2851000`、`2500400`，均 `type=0`）；`tag` 非空 221 条
    （`type=1` 219、`type=2` 2、`type=0` 1）。
  - `islike`/`isdislike` 两世界均为全空。
- 结论：`picture`/`tag` 是作者/导入侧的冗余元数据，原版运行时丢弃且无消费 UI；网页生成器
  `build_web_data.py` 继续不输出它们。作者/赞/踩已按 ADR-0072 输出。无需补配图 UI。

## 测试

- 新增 `tools/test_restoration_audio_triggers.mjs`，登记全量门禁 `restoration-audio-triggers`：
  - 页面内 spy `GameAudio.sfx/bgm`，断言主菜单/AgeTips/强化/羁绊/礼包码/世界/天赋/属性的
    触发集合与 BGM 切换（含无音效路径、锁定 SSR 页签、`send_gift` 失败也先 click）；
  - 心形里程碑：SR/SSR 三档文案、点击 toggle 显示/隐藏、`aria-pressed`、切角色重置 heart_tip；
  - 源码锚点检查 `LoadingPage` loading 音效、`show_end` back、羁绊升级 level_up。
- 更新 `tools/e2e_media.mjs` 验证原版 BGM 切换时机。
- 回归：`node tools/check.mjs --json`、`node tools/e2e_media.mjs`、
  `node tools/test_restoration_audio_triggers.mjs`、`test_restoration_intro_ui.mjs`、
  `test_restoration_bond_ui.mjs`、`test_m4_ui.py` 均通过。

## 遗留

- `toggle_heart_tip` 心形提示 UI 已补齐（见决策 8）；`update_milestones` 的文字缩放/颜色过渡未逐帧复刻，
  静态 `is-on`/`is-tip-open` 状态已覆盖。
- `property_up`/`stop_bgm` 在 APK 中无调用者，保留映射与音频文件但不主动播放。
