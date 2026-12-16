# ADR-0088：天赋选择页按钮统一风格与标题/按钮比例修正

- 状态：已接受
- 日期：2026-12-16
- 关联：`web/style.css`、`tools/test_screen_adaptation.mjs`、`docs/REVERSE.md`、`docs/TESTING.md`、
  `docs/RESTORATION-MATRIX.md`

## 问题（用户反馈）

1. 天赋选择页底部「返回」是网页自加的深色细边普通按钮，与其他三个原版紫金按钮风格不一致；
2. 文字与按钮变形：
   - 「刷新天赋（重抽）」按钮把 4 个「刷新天赋」书法图标缩到 14px 挤在左侧，又叠加「重抽」文字，
     出现文字/图标重叠错觉；
   - 底部四个按钮受不同 padding/min-width/flex 影响尺寸各不相同（306×42 / 244×42 / 248×52 / 246×34），
     背景 `Talent_btn.png`/`HaveAllTalent_is.png` 用 `100% 100%` 被拉成不同长宽比，文字与图形变形；
   - 顶部 `Talent_title.png` 原图 641×216（约 2.97:1），网页被固定成 460×104（约 4.4:1）再用 `contain`，
     实际只显示约 309×104，标题与说明文字被缩得很小、发虚。

## 原版场景证据（`docs/UI-SPEC.md` TalentPage）

- `Title`：900×324 `Talent_title`（含「天赋选择」+ 说明文字，等比放大显示）；
- `Reroll`：470×102 `Talent_btn` + 子节点 `Shua/Xin/Tian/Fu` 四个 43.5×43.5 书法字图标，
  中心偏移 -72/-31/+24/+72（水平居中排列成「刷新天赋」，没有额外 Text）；
- `HaveAllTalent`：470×102 `HaveAllTalent_is`（含「▶ 获取所有天赋」整图）；
- `Submit`：393×102 `isAttribute`；`Back`：左上 73.5×69 `ReturnUpBtn`（网页保留底部返回便利按钮）。

## 决策 / 实现

1. **顶部标题**：`html.ui-art-ready #screen-talents .title-bar` 改为
   `width: min(88vw, 520px); height: auto; aspect-ratio: 641 / 216; background-size: 100% 100%`，
   桌面用 `min(540px, 100%)`；说明文字跟随原图等比放大，不再被压成小条。
2. **底部按钮统一**：
   - 所有四个按钮（刷新天赋 / 获取所有天赋 / 确认选择 / 返回）统一使用 `Talent_btn.png` 背景、
     白字/白描边文字、`aspect-ratio: 330 / 68`（与源图 4.853:1 一致），不再单独设置互相冲突的
     min-width/min-height/padding；
   - 「返回」`#btn-talent-back` 改为同样的紫金 `Talent_btn` 风格（去掉 ghost 边框），与其它按钮同尺寸；
   - 「刷新天赋」`#btn-talent-reroll` 隐藏 DOM 文字（`font-size:0`），按原版比例居中铺 4 个图标：
     `background-size: 9.25% auto` ×4 + `background-position: 33.1% / 42.7% / 55.6% / 66.9% 50%`；
   - 「获取所有天赋」保留 `HaveAllTalent_is.png` 整图（隐藏 DOM 文字），等比显示不变形；
   - 桌面（≥760px）底栏 4 列等宽网格（1068px 内容下每钮 261×54，比例 4.83≈4.85）；
     手机底栏 2×2 网格（170×35，比例一致）；`确认选择` 禁用态保留灰化；
   - 桌面矮屏（`max-height: 820px`）压缩标题/卡片间距，1366×768 下 10 张卡 + 底栏一屏内。
3. **程序化兜底模式**：不受上述 art-ready 规则影响，仍显示文字按钮「重抽/全都要/确认选择/返回」。

## 验证

```text
node tools/test_screen_adaptation.mjs    129/129 PASS
node tools/test_fallback_mode.mjs        PASS
node tools/test_restoration_audio_triggers.mjs PASS
```

截图核对：桌面 1300×870 / 1366×768 与手机 390×844 天赋页——顶部标题等比放大文字清晰；
底部四按钮等宽等高紫金风格，「刷新天赋」四字图标居中，「返回」与其它按钮同风格、无变形。
