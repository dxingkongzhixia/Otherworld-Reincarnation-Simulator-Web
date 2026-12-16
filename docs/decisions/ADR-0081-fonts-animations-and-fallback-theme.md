# ADR-0081：原版字体、预置体动画（TalentShine / WorldCutTo）与完整程序化兜底主题

- 状态：已接受
- 日期：2026-12-16
- 关联：`tools/extract_font.py`、`tools/ui_textures.py`、`tools/ui_spec.py`、`web/style.css`、
  `web/resource-loader.js`、`web/app/play.js`、`web/app/meta-ui.js`、`tools/test_restoration_worldcut.mjs`、
  `tools/test_restoration_audio_triggers.mjs`、`tools/test_fallback_mode.mjs`、`tools/test_m4_ui.py`、
  `resource-manifest.json`、`docs/REVERSE.md §17`

## 1. 原版字体资产（pingfang_bold）

- 来源：`unpacked/assets/bin/Data/sharedassets0.assets.split*` 拼合后，UnityPy 读出 Font 对象
  path_id **137**：`m_Name = pingfang_bold`，`m_FontSize = 16`、`m_LineSpacing = 22.4`、
  `m_Ascent = 16.96`、`m_Descent = -5.44`，`m_FontNames = ['PingFang SC']`；`m_FontData` 为
  **10,923,212 字节**内嵌 sfnt（0x00010000）字体，SHA-256
  `96ec2276d8e77453e0e44f1e9633ee513396f2eeabb3d330f9e9306343b25fd9`。
- 新增 `tools/extract_font.py`：支持 `--data-dir`/`--out-dir`/`--sync-web`/`--check`，从 split
  文件物化后提取有 `m_FontData` 的 Font 到 `assets/fonts/<name>.ttf`，`--sync-web` 复制到
  `web/assets/fonts/`（两者都在 `.gitignore` 本地资源目录，不入库）。
- 字体文件上传到 relay `/web/assets/fonts/pingfang_bold.ttf`；`resource-manifest.json` 增加
  `web/assets/fonts/pingfang_bold.ttf`（`source=apk:fonts:pingfang_bold.ttf`，
  `apkSource=assets/fonts/pingfang_bold.ttf`；`restore_assets.py --from-apk` 会先运行
  `tools/extract_font.py` 生成该文件再复制）。
- 网页接入：
  - `web/style.css` 顶部声明 `@font-face { font-family: "Isekai PingFang"; src: url("assets/fonts/pingfang_bold.ttf") }`；
    仅在 `html.ui-art-ready` 时把 body/button/input/textarea/select 的字体切到 `"Isekai PingFang"`。
  - `web/resource-loader.js` 增加 `probeUiFont()`：21 张 UI 贴图探测全部通过后才调用
    `document.fonts.load('16px "Isekai PingFang"')`；字体也加载成功才加 `ui-art-ready`。
    这样程序化兜底模式不会额外请求字体，也不会误入原版字体主题。
  - 浏览器回归（`test_restoration_audio_triggers.mjs` 起始断言）：`ui-art-ready` 出现、
    `document.fonts.check('16px "Isekai PingFang"') === true`、body computed font-family 含该字体。

## 2. update_milestones 颜色 / 过渡对齐

反汇编 `SoulBondController.update_milestones`（0xA92C38）：

- `milestone_hearts[i].color`：达标（role.level >= threshold）→ `Color(1,1,1,1)`（白色，
  保持 `ProgressHeart` 原色）；未达标 → `Color(0.35, 0.35, 0.4, 0.8)`（常量 0x376ee0=0.35、
  0x3770a0=0.4、0x376f44=0.8）。
- `milestone_labels[i].color`：达标 → `Color(1, 0.84, 0.55, 1)`（0x377004=0.84、
  0x37711c=0.55，暖金）；未达标 → `Color(0.5, 0.5, 0.5, 1)`（灰）。
- 网页：`.bond-heart-tip` 默认 `#808080`，`.is-reached` 为 `#ffd68c`（对应上面两档 RGB）；
  爱心在 `html.ui-art-ready` 下未达标用 `opacity:.8; filter:grayscale(1) brightness(.42)` 近似
  原始暗蓝灰乘色，达标恢复原色；`.bond-heart` / `.bond-heart-tip` 加 0.2s 颜色/透明度/滤镜/
  缩放过渡，保留 `is-on` 的 `scale(1.12)` 交互缩放。原版是直接 `Graphic.color =` 写值，
  过渡曲线为网页增强；文案/显隐切换与 `toggle_heart_tip` 行为按 ADR-0079。

## 3. 预置体动画：TalentShine（0xA9A92C / 0xA9ADC8）

- 场景 `TalentItem/Border` 挂 `TalentShine`，序列化值 = ctor 默认：`duration=2.6`、
  `width=110`、`alpha=0.22`（`0x3e6147ae`）。
- `Start`：`offset = Random.value`；创建 32×32 Texture2D（WrapMode.Clamp、FilterMode.Bilinear），
  每行按 `alpha * clamp01(min(x,31-x)/15.5)` 生成水平三角 alpha 渐变（峰值 0.213 左右）；
  在 Border 下创建 RawImage 子物体 `SetAsFirstSibling`，anchor/pivot=0.5，sizeDelta=(110, 320)，
  Z 旋转 22°（0.383972 rad），贴图赋给 RawImage，raycast 关闭。
- `Update`：`t = frac(Time.unscaledTime / duration + offset)`；
  `anchoredPosition.x = width * (-0.7 + 1.4 * t)`（常量 0x377038=-0.7、0x376f8c=+0.7），
  即每 2.6s 从左 -0.7×卡宽扫到右 +0.7×卡宽，每卡随机相位。
- 网页：`renderTalents()` 为每张卡设置 `--shine-offset = Math.random()`；
  `#screen-talents .talent-card::after` 使用 `linear-gradient(90deg, transparent, rgba(255,255,255,.22), transparent)`
  三角 alpha，宽 12.222%（110/900）、aspect-ratio 110/320、rotate(22°)，`left` 从 -20% 到
  120%（中心从 -0.2W 到 1.2W）2.6s linear infinite，`animation-delay: calc(var(--shine-offset) * -2.6s)`；
  `prefers-reduced-motion` 下关闭。卡片 `overflow:hidden` 对应原版 `RectMask2D`。

## 4. 预置体动画：WorldCutTo（0xA8C258 / 0xA9AFE8 / 0xA9BB88）

- 调用：`PropertyController.enter_life`（0xA8BF00）在初始化 PlayerMod/PlayerDataStore 后调用
  `WorldCutTo.play(world, callback)`（0xA8C238）。
- `play`：若静态 `playing` 已为 true 只执行 callback；否则置 true，创建 DontDestroyOnLoad 的
  Canvas（sortingOrder=500，CanvasScaler 1080×1920，GraphicRaycaster）+ WorldCutTo 并 `build`。
- `build`：CanvasGroup blocksRaycasts=true；全屏黑色 Image；`world==0`（魔幻）加载
  `mofazhen` 创建 `Disk`；`world!=0`（修仙）加载 `xuixian1`/`xuixian2` 创建 `Left`/`Right` 云层。
- `run`：先执行 callback（即立刻进入 Playing），然后 hold `0.12s`；总时长 magic=1.0s、
  xiuxian=1.15s；`t = clamp01(elapsed/total)`，`smooth = 3t² - 2t³`：
  - 魔幻：Disk `localRotation.z = -360° * smooth`；
  - 修仙：Left `anchoredPosition.x = -1368 - 1938*smooth`，Right `x = 1125 + 2187*smooth`；
  - CanvasGroup alpha = `1 - t`（线性淡出）；完成后 alpha=0、置 playing=false、销毁对象。
- 网页：`play.js` 新增 `playWorldCutTo(worldKey)`（`PropertyController.enter_life` 对应位置调用）：
  - 先 `show('play')`（等价 callback 立即切页），再插入 `#world-cut-to` 全屏黑底过渡层；
  - `hold 120ms` 后加 `.wct-run`，`--wct-total` 为 1000ms/1150ms；
  - 魔幻 `.wct-disk` 用 `mofazhen.png` 旋转 -360°，`cubic-bezier(.33,0,.67,1)` 近似 smoothstep；
    修仙 `.wct-left/.wct-right` 用 `xuixian1/2.png` 向两侧滑出（+10vw→-96vw / -10vw→+96vw）；
  - 过渡层整体 `world-cut-fade` linear 淡出；hold+total+80ms 后移除；
  - 偏离：原版过渡期间 `blocksRaycasts=true`，网页用 `pointer-events:none`（不阻塞自动化与快速点击），
    `?fast=1` 测试钩子跳过过渡层。
- 贴图：`tools/ui_textures.py` 新增 `worldcut` 组（`mofazhen`、`xuixian1`、`xuixian2`），映射总数
  **147**；三张 PNG 已同步本地 `web/assets/`、上传 relay，并重建 `resource-manifest.json`
  （**160 文件** = spine.js×1 + PNG×147 + audio×8 + spine×3 + font×1）。

## 5. 完整程序化兜底视觉主题

- 全部规则以 `html:not(.ui-art-ready)` 前缀隔离，纯 CSS 渐变/伪元素/字形，不新增图片/字体依赖。
- 修复此前兜底模式的主要问题：
  - 主页 `.logo-img` 占位图替换为 CSS 标题「异世界转生模拟器」+ 渐变字幕；
  - 4 个空图标按钮 `.img-btn` 用 `::before { content: attr(aria-label) }` 恢复「进入转生 / 灵魂强化 /
    灵魂羁绊 / 礼包兑换」文字与完整金色描边按钮样式；
  - AgeTips 12+ 按钮、健康游戏忠告/加载页标题改为 CSS 文本（不显示破图占位）；fallback 下 12+ 上移避开底部提示条。
- 逐屏美化：
  - 世界选择：三张卡片渐变+圆形字徽「魔 / 仙 / 都」+ 金色描边；
  - 天赋：渐变卡、选中金色高亮+对勾徽章、TalentShine 扫光仍在兜底模式生效；
  - 属性/强化：属性面板、行卡、圆形加减按钮、进度条/经验雨面板；
  - 游玩：HUD 格、日志卡片、选项按钮；
  - 羁绊：双页签、CSS「白」字立绘剪影、爱心/礼物面板/礼物图标兜底；
  - 礼包、结算、底部简易模式提示条统一样式。
- `tools/test_fallback_mode.mjs` 增加断言：`ui-art-ready === false`、主页 CSS 标题/进入转生标签、
  按钮可见尺寸（≥200×46），并继续走完简易模式一生（无 JS 错误）。

## 6. 验证

```text
python tools/extract_font.py --check
python tools/test_m4_ui.py                         PASS（147 贴图映射 + manifest 160 含字体）
python tools/test_resource_guard.py                PASS（Unicode relay 路径）
node tools/test_restoration_audio_triggers.mjs     PASS（字体加载 + 心形提示 + 音频触发）
node tools/test_restoration_worldcut.mjs           PASS（magic/xiuxian/fast 三路径）
node tools/test_restoration_bond_ui.mjs            PASS
node tools/test_restoration_play_ui.mjs            PASS
node tools/e2e_media.mjs / e2e_meta.mjs / e2e_local.mjs PASS
node tools/test_fallback_mode.mjs                  PASS
node tools/check.mjs --json                        33/33 PASS（fast）
```

## 7. 遗留

- `update_milestones` 的数值变化未做逐帧补间（原版直接写 Color，网页用 0.2s CSS transition）；
- `WorldCutTo` 的云层/Disk 位置与原版 UI 坐标做了视口/vw 适配，未逐像素复刻；
- `prefers-reduced-motion` 下关闭扫光/过渡层；剩余字体样式（描边/阴影）仍由 CSS 承担。
