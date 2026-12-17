# ADR-0103：游玩页 AI 超分贴图、单层卷轴与行卡原版布局对齐

- 状态：已接受
- 日期：2026-12-17
- 关联：`web/style.css`、`web/assets/ai-hq/`、`resource-manifest.json`、`tools/restore_assets.py`、`tools/test_m4_ui.py`、`tools/test_restoration_play_ui.mjs`、`docs/OPEN-SOURCE-ASSETS.md`、`docs/HANDOVER.md`

## 背景

1. 游玩页原始 UI 贴图分辨率偏低（HUD `150×58`/`155×66`、卷轴 `640×932`、行卡 `512×77` 等），放大到桌面宽屏后模糊，与清晰字体不协调；用户允许对美术资源做 AI 清晰化。
2. 初版使用 `x4plus-anime` 超分 `xiuxian_content.png` 后，模型抹掉了原版宣纸暗纹与圆角过渡，桌面端出现“灰绿外框 + 浅色纸面框”的双重框观感；用户要求对照 APK 原版排查。
3. `PlayingController` 行卡在桌面端复用手机端固定 `48px` 年龄列 + `8px` 左内边距，年龄字压在行卡左框/角标上。

## 决策

### 1. 本地 AI 超分变体（不改原图）

- 使用本地 `Real-ESRGAN ncnn-Vulkan`（运行库/模型仅放临时目录，不进仓库）对游玩/结算 34 张贴图生成 4× 清晰版，存放于 ignored 的 `web/assets/ai-hq/`。
- 33 张使用 `realesrgan-x4plus-anime`（HUD、按钮、行卡、魔法卷轴、背景、结算）。
- `xiuxian_content` 对比 `x4plus-anime` / `realesr-animevideov3-x4` / `x4plus` 后，选用能保留宣纸暗纹与圆角的 `realesr-animevideov3-x4`。
- 为消除双层框，参考 `probe-2.png` 原版（灰绿外框 + 暗纹纸面 + 行卡金框），从超分卷轴裁出无水印无外框的暗纹纸面 `xiuxian_paper.webp`（约 484 KB），修仙日志容器改为单层 `2px` 灰绿细边 + 圆角；不再叠加整张 `xiuxian_content` 的灰绿外框+内嵌纸面框。
- 原始 `web/assets/*.png`、`assets/textures/`、`source/` 均未改动。

### 2. 双主题隔离与回退

- `web/style.css` 的 `M4.8` 规则均在 `html.ui-art-ready` 作用域内；背景采用双图层：`assets/ai-hq/...` 优先，原 manifest 贴图兜底。
- 日志滚轴缺 `xiuxian_paper.webp` 时回退 `xiuxian_content.png`；程序化兜底主题 `html:not(.ui-art-ready)` 完全不受影响。
- 未改任何 DOM id/class/data-*，未触碰 SimpleBar `.simplebar-content` / `#bd-stage` / `#bd-gifts` / `#award-stage` / `#st-fly-layer` 等非托管容器。

### 3. manifest 与 relay 顺序

- `tools/restore_assets.py` 的 `infer_source` 将 `web/assets/ai-hq/` 识别为 `generated:ai-hq-upscale`，不写 `apkSource`。
- 按约定**先**将 34 个 `ai-hq` 文件上传到 relay `/srv/sp/public/isekai/web/assets/ai-hq/`（逐文件 SHA-256 核对），**再**运行 `python tools/restore_assets.py --write-manifest` 重建清单（168 → 202）并上传 relay 根目录。
- `ai-hq` 是 relay-only 的可选增强：`--from-apk` 仍恢复原 168 文件，缺失 `ai-hq` 时 CSS 自动回退原图，不破坏离线可玩性。

### 4. 游玩日志滚动修复

- SimpleBar 把 `.simplebar-content-wrapper` 写成 inline `overflow:hidden`，导致滚轮/触摸无法上下滚动。
- 在 `html.ui-art-ready #screen-play #log .simplebar-content-wrapper` 显式恢复 `overflow-y: auto !important`、`overflow-x: hidden !important`、`touch-action: pan-y`、`overscroll-behavior-y: contain`；`tools/test_restoration_play_ui.mjs` 增加滚轮上下滚动断言。

### 5. 行卡内边距/年龄列对齐 APK 原版

- `level0` 场景 `PlayingPage/XiuxianPage/.../MsgRow` 原始 LayoutGroup 数据：`MsgRow` 宽 833；`HorizontalLayoutGroup` 左内边距 22、上 38、下 15、列间距 -22.5；`Title` 142.5（17.1%），`Content` 663；`Title` 高度随行拉伸且文本垂直居中。
- `docs/shots/probe-2.png`（1440 宽）实测：年龄起笔距行卡左框 2.9%、正文起笔 18.9%、正文右侧留白 3.7%，年龄位于行高垂直中部。
- `web/style.css` `M4.9`：行卡使用百分比内边距（修仙左 2.8% / 右 3.6%、年龄列 `minmax(17%, max-content)`；魔幻按自身原版数据左 1.8% / 年龄列 13.5%），年龄 `display:flex; align-items:center; text-align:left`；`max-content` 保证三位数年龄不挤压正文。

## 验证

- `node tools/check.mjs --json` → `ok=true`
- `node tools/test_screen_adaptation.mjs` → **137/137 PASS**
- `python tools/test_m4_ui.py` → PASS（新增 AI-HQ manifest 校验）
- `node tools/test_restoration_play_ui.mjs`、`test_fallback_mode.mjs`、`test_restoration_audio_triggers.mjs`、`test_restoration_intro_ui.mjs` → PASS
- `python tools/restore_assets.py --verify --json` → `ok=true`（202 文件）
- 外部 relay 恢复到临时目录 → 202/202 下载并 SHA-256 校验通过
- 桌面/手机实测：修仙行卡 `age 2.8% / body 18.7%`，年龄与正文无遮挡；`file://` 直接打开加载 WebP/PNG 资源正常

## 后果

- 干净 checkout 配置 relay 后可恢复全部 202 文件并获得清晰化游玩页；离线仅 APK 恢复时自动使用原版贴图。
- 后续新增 `ai-hq` 类 AI 派生资源必须同步 relay 后再更新清单，且不得把它们当 `apkSource` 资源。
