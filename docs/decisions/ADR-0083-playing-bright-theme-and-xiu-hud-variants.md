# ADR-0083：PlayingPage 原版明亮主题修正（同名 HUD 贴图变体 + 羊皮纸内容排版）

- 状态：已接受
- 日期：2026-12-16
- 关联：`tools/extract_ui_variants.py`、`tools/ui_textures.py`、`web/style.css`、`resource-manifest.json`、
  `docs/UI-SPEC.md`、`docs/OPEN-SOURCE-ASSETS.md`、`docs/RESTORATION-MATRIX.md`

## 问题

用户实测指出「主题还没有完全复刻」。对照原版实机截图与 `level0` 场景发现：

1. 我们把 `#screen-play` 的 `fantasy_bg` / `XiuxianBg`/`fantasy_content`/`xiuxian_content` 全部压了一层
   `rgba(8,6,22,.74)` 深色渐变，把原本明亮的天空/羊皮纸世界主题变成深紫黑卡片；
2. 行卡统一用深色卡盒 + 金色边框，而原版是羊皮纸上的浅色卡片（`boxbgnobtn`/`boxxiuxian`/`conmitbg`）；
3. 更关键的是 HUD 贴图：APK 里存在**同名不同尺寸的两套 Texture2D**：
   - `str/wit/mag/fam/magicpower/lick/agi/charm` 155×66 = 绿色飘带（FantasyWorld HUD）；
   - 同名另一套 150×58 = 蓝边米色底、棕色字（XiuxianPage HUD：力量/智慧/体质/家境/修为/运气/敏捷/魅力）；
   `unity_export.py` 按「同名保留像素最大」只导出了 155×66 绿色套，导致修仙 HUD 用错贴图；
4. 全局插件/静音按钮固定在右上角，480px 竖屏游玩页会盖住 HUD 第 4 列；
5. SimpleBar 注入后 `#log` 仍保留原生的 `overflow-y:auto`，Windows Chrome 出现粗原生滚动条。

## 反汇编 / 场景证据

- `PlayingPage/FantasyWorld`：Background `fantasy_bg`，Title `fantBg` + 8 个绿色 155×66 格
  （`str/wit/mag/fam/magicpower/lick/agi/charm`），Content `fantasy_content`，MsgRow `conmitbg`，
  Yes/No 按钮 `click_btn`，文本色 `(0.45,0.32,0.17,1)`（#73522B）。
- `PlayingPage/XiuxianPage`：Background `XiuxianBg`，Title `titlebg`（1080×403.5，top 8.25%）+
  `Cloud` `cloud`（1444.5×685.5，center 50%/20.2%），HUD 8 格 spriteId 指向 150×58 米色套
  （Texture2D path_id：str=55、wit=61、mag=9、fam=107、quality=23、lick=25、agi=104、charm=98），
  Content `xiuxian_content`，MsgRow `boxbgnobtn`，MsgChoice `boxxiuxian`，按钮 `xiuxian_button`，
  文本色 `(0.58,0.44,0.28,1)`（#947047）。
- 绿色套 Texture2D path_id：str=100、wit=62、mag=36、fam=41、magicpower=24、lick=19、agi=42、charm=132
  （155×66，全部大于米色套 150×58，故 `unity_export` 只保留了绿色套）。

## 决策 / 实现

1. 新增 `tools/extract_ui_variants.py`：物化 `sharedassets0.assets`，按上述 8 个 path_id 将米色套导出为
   `assets/textures/xiu_str/wit/mag/fam/quality/lick/agi/charm.png`，`--sync-web` 同步到 `web/assets`；
   `ui_textures.py` 新增 `xiu_hud` 组（8 张），映射总数 147 → **155**；8 张 PNG 上传 relay，
   `resource-manifest.json` 160 → **168**。
2. `web/style.css` 末尾新增 PlayingPage 原版明亮主题层（仅 `html.ui-art-ready`）：
   - `#screen-play` 直接铺满 `XiuxianBg`/`fantasy_bg`/`city_bg`，移除深色遮罩；`::before` 顶部
     `titlebg`/`fantBg` 条带（高 21%）；修仙 `::after` 放置 135% 宽 `cloud`（top 0.4%）；
   - HUD 4 列网格：修仙用 `xiu_*` 150/58 比例，魔幻用绿色 155/66；隐藏原 DOM 标签文字（`font-size:0`），
     数字用绝对定位放在贴图右侧（修仙棕色、魔幻白色带阴影）；隐藏旧 `::before` 小图标；
   - 隐藏网页额外 `.age-line`（原版无此行；行卡已有「N岁：」）；
   - `.log` 使用 `xiuxian_content`/`fantasy_content` 原图 100% 100% 铺满（宽 88%、高 `100vh-300px`），
     不再叠深色；隐藏 SimpleBar 后的原生滚动条，仅保留细棕色自定义滚动条；
   - 行卡：修仙 `boxbgnobtn`（含选项行用 `boxxiuxian`）、魔幻 `conmitbg`；无边框/深色底；行文字色按场景
     #947047 / #73522B；作者按钮改为羊皮纸上的小号下划线文字；delta 绿色、三角棕色；
   - 选项按钮：魔幻 `click_btn`、修仙 `xiuxian_button`；底部「继续」用 `click_btn`；
   - 原版 APK 游玩页没有「重开」按钮（提前 `finish('主动重开')` 是网页附加调试/便利入口），
     在 `html.ui-art-ready` 下隐藏 `#btn-giveup`，`继续` 居中显示；`e2e_run.mjs` 对重开场景改用
     `document.querySelector('#btn-giveup').click()` 调试调用，保证旧回归继续通过；
   - 游玩页激活时把全局 `#btn-mute`/`#isekai-toggle` 移到底部（`body:has(#screen-play.active)`），
     不再遮挡 HUD 第 4 列，插件面板同步改到底部弹出。
3. `test_m4_ui.py` 更新为 155 映射/168 manifest，增加 8 个 `xiu_*` 引用、`extract_ui_variants.py` 检查；
   `docs/UI-SPEC.md` 重新生成（动态 155 张分组贴图）。
4. 程序化兜底主题不变（仅 `html:not(.ui-art-ready)` 生效），继续通过 `test_fallback_mode`。

## 验证

```text
python tools/extract_ui_variants.py --check          PASS（8 张 150×58 逐像素一致）
python tools/test_m4_ui.py                           PASS（155 映射 / 168 manifest）
python tools/test_resource_guard.py                  PASS
python tools/restore_assets.py --verify --json       ok=true
node tools/test_restoration_play_ui.mjs              PASS
node tools/test_restoration_worldcut.mjs             PASS
node tools/test_restoration_audio_triggers.mjs       PASS
node tools/test_fallback_mode.mjs                    PASS
node tools/check.mjs --json                          33/33 PASS
```

浏览器截图核对：修仙 480×900 与原版 `docs/shots/x1.png` 的明亮蓝白云层背景、蓝边米色 HUD、羊皮纸卷轴、
棕色文字/选项按钮一致；魔幻为蓝天草地背景 + 绿色飘带 HUD + `conmitbg` 黄纸行卡。

## 剩余

- 原版游玩页无网页「继续」底栏（点击任意推进）；为兼容既有自动化与无鼠标场景保留一个居中的
  `click_btn`；「重开」在原版主题模式下已隐藏，兜底主题仍保留以方便无资源调试；
- 原版 HUD 数字为独立 Text 锚点，网页按贴图右侧百分比定位近似；
- 其他页面（主菜单/世界/属性/天赋/强化/羁绊/礼包）继续沿用原版深色星海/羊皮纸素材；若还有逐屏差异按同法继续对照修正。
