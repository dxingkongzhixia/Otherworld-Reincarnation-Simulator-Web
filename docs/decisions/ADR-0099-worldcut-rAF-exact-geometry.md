# ADR-0099：WorldCutTo 逐帧 rAF 精确复刻（1080×1920 Expand 坐标）

- 状态：已接受（收尾遗留项：WorldCutTo 逐像素坐标/曲线）
- 日期：2026-12-17
- 关联：`web/app/play.js`、`web/style.css`、`tools/test_restoration_worldcut.mjs`、`tools/test_m4_ui.py`

## 反汇编证据

- `WorldCutTo.play`（0xA8C258）：静态 `playing=true`；创建 Canvas `sortingOrder=500`，
  挂 `CanvasScaler`：`m_UiScaleMode = ScaleWithScreenSize`（1）、`referenceResolution = (1080, 1920)`
  （0x44870000 / 0x44f00000）、`m_ScreenMatchMode = Expand`（0x34 = 1），`GraphicRaycaster`；
  AddComponent 后立即 `build(world)`。
- `WorldCutTo.build`（0xA9AFE8）：
  - `add_stretch_image` 全屏黑色 Image，`CanvasGroup.blocksRaycasts=true`；
  - `world != 0`（修仙）：`xuixian1`/`xuixian2` 各生成 `add_image`，anchor/pivot=(0.5,0.5)，
    `sizeDelta = (5476.5, 1920)`（0x3770c0=5476.5、0x44f00000=1920），
    `anchoredPosition = (-1368, 0)` / `(1125, 0)`（0x376f98=1125）；
  - `world == 0`（魔幻）：`mofazhen` 生成 Disk，anchor/pivot=(0.5,0.5)，
    `sizeDelta = (1044, 1021.5)`（0x37704c=1044、0x377108=1021.5），`anchoredPosition = (0, 0)`；
  所有 Image 颜色为白色 (1,1,1,1)，`Image.type = Simple`（贴图拉伸到 sizeDelta）。
- `WorldCutTo.<run>d__9.MoveNext`（0xA9BB88）：
  - 状态 0：立即调用 callback（网页对应 `show('play')`），`WaitForSecondsRealtime(0.12f)`；
  - 状态 1/2：`elapsed += Time.unscaledDeltaTime`，total = 魔幻 1.0s（0x3f800000）/ 修仙 1.15s（0x377120）；
    `t = clamp01(elapsed/total)`，`smooth = 3t² - 2t³`：
    - 魔幻：`Disk.localRotation.z = -360° * smooth`（0xC3B40000 = -360，0x376f88 = Deg2Rad）；
    - 修仙：`Left.anchoredPosition.x = -1368 - 1938*smooth`（0x37710c），
      `Right.anchoredPosition.x = 1125 + 2187*smooth`（0x377090），y=0；
    - 每帧 `CanvasGroup.alpha = 1 - t`；结束后 `alpha=0`、`playing=false`、Destroy。

## 实现

- `play.js` 新增 `WORLD_CUT_GEOM` 常量并重写 `playWorldCutTo()` / `cancelWorldCutTo()`：
  - 以 `rAF` 驱动；`scale = min(innerWidth/1080, innerHeight/1920)`（CanvasScaler Expand），
    Disk/云层尺寸、anchoredPosition 按参考单位 × scale 换算；使用精确 `smoothstep` 与 `-360*smooth`
    旋转 / 左右位移公式，整层 `opacity = 1 - t`；hold 120ms 后加 `.wct-run` 并计时；结束移除并清理 rAF。
  - 再次进入时取消上一个 rAF/定时器；`?fast=1` 跳过过渡的测试钩子保留。
  - 原版 `blocksRaycasts=true` 仍按现有取舍保留 `pointer-events:none`（不阻塞自动化/快速点击），已在 ADR 记录。
- `style.css` 删除 `world-cut-fade` / `world-cut-disk-spin` / `world-cut-left-out` / `world-cut-right-out`
  CSS 动画，仅保留定位/锚点/贴图拉伸（`background-size:100% 100%`，对应 Image Simple）与兜底主题样式。
- `tools/test_restoration_worldcut.mjs` 改为验证 rAF 路径：无 CSS animation、hold 期 t=0、
  0.12s 后 `.wct-run`、`lastSmooth == 3t²-2t³`、`scale == min(w/1080,h/1920)`、
  Disk size/rotation、云层 size/左右 x 公式、整层 alpha=1-t、结束后移除。

## 验证

- `node tools/test_restoration_worldcut.mjs` PASS（magic / xiuxian / fast 三路径）。
- `python tools/test_m4_ui.py` PASS（接线检查更新为 rAF/几何常量）。
