# ADR-0078：启动流程 Advice→Loading→Start 与 AgeTipsPanel

- 状态：已接受
- 日期：2026-12-16
- 关联：`web/app/ui.js`、`web/app.js`、`web/index.html`、`web/style.css`、
  `tools/test_restoration_intro_ui.mjs`、`tools/check.mjs`、`docs/REVERSE.md §15`、`docs/UI-SPEC.md`

## 反汇编证据

- `enum GameStates`：`Advice=0`、`Loading=1`、`Start=2`、`Talent=3`、`Property=4`、`Playing=5`。
- `AdvicePage..ctor`（VA 0xA7DBA8）：`Duration = 3.0f`（`0x40400000`）；
  `AdvicePage.Start`（VA 0xA7DB14）启动 `Start` 协程；
  `AdvicePage.<Start>d__1.MoveNext`（VA 0xA7DBBC）：`WaitForSecondsRealtime(Duration)` →
  `GameFlow.SetState(1)`（Loading）。
- `LoadingPage..ctor`（VA 0xA842D4）：`Duration = 2.0f`（`0x40000000`）；
  `LoadingPage.<Start>d__4.MoveNext`（VA 0xA842E8）：
  1. 初始状态播放 SFX `LaadingAuido`（metadata 槽 0x15fbc48），`WaitForSecondsRealtime(0.4f)`
     （常量 VA 0x3770A0）；
  2. 循环按 `unscaledDeltaTime` 推进 `elapsed / Duration`，写入 Slider.value；
     `PercentText = Mathf.RoundToInt(progress*100) + "%"`（格式字面量槽 0x15fbc50 `%`）；
  3. 完成后 Slider.value=1、PercentText=`100%`（槽 0x15fbc58），
     `WaitForSecondsRealtime(0.3f)`（常量 VA 0x377128）；
  4. `GameFlow.SetState(2)`（Start）。
- `MenuAction`：`EnterGame=1, Strengthen=2, Friendship=3, Gift=4, Sound=5, AgeTips=6`；
  `MenuController.Run`（VA 0xA84B18）按 action-1 跳转，action 6 走 `toggle_panel(AgeTipsPanel)`；
  `MenuController.Awake` 设置 SoundIcon 为 `SoundOn/SoundOff`（`muted` 状态）。
- 场景 `StartPage/AgeTipsPanel`（level0）：全屏 `Image` 黑 75% 遮罩 + `Text("适龄提示\n功能待补", 42)` +
  `Close` 按钮（`ClosePanelButton`，160×80，右上角 (88.89%, 4.17%)）；`StartPage/AgeTips` 为 12+ 图标按钮。

## 决策

1. `web/app/ui.js` 增加原版启动流程：
   - `INTRO_TIMINGS = { adviceMs: 3000, loadingDelayMs: 400, loadingDurationMs: 2000, loadingEndMs: 300 }`；
   - 新增 `#screen-advice`、`#screen-loading` 两个 `.screen`（初始不再写死 `screen-home` 的 active，由 JS 选择首屏）；
   - `playIntro()`：Advice 3.0s → Loading（播放 `LaadingAuido` sfx，0.4s 后 rAF 推进 2.0s 进度并更新 `#loading-fill` /
     `#loading-progress[aria-valuenow]` / `#loading-percent`，100% 后等 0.3s）→ `show('home')`；
   - `bgmFor('advice'/'loading')` 返回空串，不启动主菜单 BGM；intro 期间 `#app.intro-mode` 隐藏静音按钮。
2. 自动化/调试兼容：
   - 默认真实浏览器（无 `?intro`）走原版启动流程；
   - `?intro=0` 显式跳过；`?intro=1` 强制走；`navigator.webdriver === true`（Puppeteer/headless）
     默认跳过，保持既有 e2e 快速直达主菜单；
   - 新增 `tools/test_restoration_intro_ui.mjs` 用 `?intro=1` 强制走全流程（约 5.7s）并检查时间窗、
     进度中间态、完成态、静音按钮隐藏/恢复；同时校验 `?intro=0` 与 webdriver 默认跳过。
3. AgeTipsPanel：
   - `#screen-home` 增加可点击 `#btn-age-tips`（12+ 贴图，位置 (5.49%,94.77%) 比例左侧底部）；
   - 增加 `#age-tips-panel`（黑 75% 遮罩、居中白字 `适龄提示\n功能待补`、右上 `关闭` 按钮；
     点击遮罩/关闭按钮/Escape 关闭；打开时播放 ui sfx，关闭播放 back sfx；
     屏幕切换（`show()`）自动关闭）；
   - 保留原版占位文案证据（场景即 `适龄提示\n功能待补`），不编造内容。
4. 贴图：`#screen-advice` 使用 `assets/健康游戏文案.png`（宽 72vw 竖长图可滚动）；
   `#screen-loading` 使用 `UpdateBg/Game_logo/ProgressBarBg/ProgressBar`；
   AgeTips 使用 `12+.png`；均可缺图降级（渐变/文字占位）。

## 验证

```text
node tools/test_restoration_intro_ui.mjs PASS（advice/loading/进度/完成/AgeTips 开关）
node tools/test_m4_ui.py PASS
node tools/check.mjs --json 33/33 PASS
node tools/e2e.mjs xiuxian / e2e_meta / e2e_gift / e2e_run / e2e_v4 / e2e_local / e2e_award PASS
test_fallback_mode / resource_chain / resource_cache_protocols PASS
```

## 后果 / 未完成

- 真实双击页面启动先播放原版 3.0s 健康提示与 2.7s 加载演出（总计约 5.7s）；可用 `?intro=0` 跳过；
- 公告/更新页未在 `level0` 中形成独立 `AdvicePage` 之外的内容，当前仅恢复场景已有 Advice；
- `AgeTipsPanel` 内容按原版场景占位（"功能待补"）保留；
- 原版跨页 crossfade 过渡曲线、字体资产和音频解锁策略仍按浏览器自动播放限制处理。
