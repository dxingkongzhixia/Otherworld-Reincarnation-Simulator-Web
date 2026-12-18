# ADR-0110：天赋选择页按 APK `TalentPage` 还原（稀有度单行卡 + 原版按钮布局）

- 状态：已接受（本地改动，待推送）
- 日期：2026-12-18
- 关联：`web/app/ui/talent-screen.js`、`web/app/play.js`、`web/index.html`、`web/style.css`、`tools/ui_textures.py`、`tools/ui_spec.py`、`tools/test_m4_ui.py`、`tools/test_screen_adaptation.mjs`、`resource-manifest.json`、`docs/UI-SPEC.md`、`docs/HANDOVER-ART.md`、`ADR-0077`、`ADR-0088`、`ADR-0103`

## 背景

用户提供 APK 内天赋选择页截图：顶部 `Talent_title` 整图（标题+说明），下方 10 张**单行**卡片 `名称(描述)`，卡框颜色随稀有度变化（银蓝菱形 / 青绿星 / 紫格菱形 / 橙红皇冠），选中/特殊态为黑金框+白字；底部左「获取所有天赋」、右「刷新天赋」、下方居中「分配属性」。

当时网页版（ADR-0088 之后）是：桌面/手机两行式大卡（全部 `ContentTalent.png` 紫色底）、底部 4 个统一 `Talent_btn` 等宽按钮（刷新/全要/确认/返回）、额外状态行；`Border_2.png` / `Border_4.png` 虽然早已从 APK 导出到 `assets/textures/`，但未进入 `ui_textures` 映射、`web/assets/` 与 manifest。

## 反汇编 / 场景证据（v0.1.0 APK）

- `TalentData.get_rarity`（`0xA7D05C`）：`max(0, min(3, weight))`（负值走 0 分支）。
- `TalentData.get_display_name`（`0xA7CFD0`）：`String.Concat(name, "(", content, ")")`。
- `TalentController.refresh_views`（`0xA9A22C`）：
  - 选中 → `SelectedBorder`；否则 `Borders[clamp(rarity, 0, Borders.Length-1)]`；
  - 文字颜色：选中或 rarity > 1 → RGB 全 1（白），否则全 0（黑），alpha=1。
- `TalentController.render_list`（`0xA998A4`）：`label.text = get_display_name()`，`alignment = MiddleCenter`，`resizeTextForBestFit = true`，`resizeTextMinSize = 18`。
- `level0` 场景（`docs/UI-SPEC.md` / `_tmp/scene-full.json`）：`TalentItem` 高 120、`Border` 高 100；`Title` 900×324（`Talent_title`）、`Back` 左上 `ReturnUpBtn`、`Reroll` 470×102（`Talent_btn` + `Shua/Xin/Tian/Fu`）、`HaveAllTalent` 470×102（`HaveAllTalent_is`）、`Submit` 393×102（`isAttribute`，禁用 `SubmitDisabledSprite` 对应 `unAttribute`）。
- `TalentController` 序列化字段：`Borders = [Border_1, Border_2, Border_3, Border_4]`（Sprite path_id 253/140/255/160），`SelectedBorder = Border_selsected`（223）。

### 截图里无法从本 APK 还原的部分

截图中的「锁定卡（左侧白发立绘 + 右侧挂锁）」「刷新天赋(剩余 N 次)」在 `source/异世界转生模拟器.apk`（versionName 0.1.0）中不存在：

- `sharedassets0` 共 128 Texture2D / 125 Sprite，天赋相关只有 `Border_1..4`、`Border_selsected`、`ContentTalent`、`Talent_title`、`Talent_btn`、`HaveAllTalent_is`、`Shua/Xin/Tian/Fu`，没有挂锁图标或带立绘的锁定卡贴图；
- 场景中 `TalentItem` 只有 `Border`（Image）与 `Name`（Text），`TalentItemView` 只有 `data/border/label` 三个字段；
- `global-metadata.dat` 中没有「锁定」字符串；`Reroll` 无次数文本/计数逻辑。

因此本 ADR 只还原 v0.1.0 已有的整页主体；锁定卡与剩余次数需截图对应版本（更新版 APK）后再提取/反汇编。

## 决策

1. **单行稀有度卡**：`play.js` 计算 `rarity = clamp(weight, 0, 3)` 并传给组件；`talent-screen.js` 与无 Preact 回退都输出
   `class="talent-card rarity-{r}[ selected][ is-long]"`、`data-talent-id`、`data-rarity`、`aria-label="name(content)"`；
   卡内 `name` + `content`，ART 模式用 CSS `::before/::after` 补括号、单行 `nowrap`；超过 24 字符加 `is-long` 降一档字号避免溢出。
2. **边框与字色**：ART 模式 `rarity-0..3` → `Border_1.png..Border_4.png`，`selected` → `Border_selsected.png`；
   未选中 rarity 0/1 黑字、2/3 白字，选中一律白字；hover 只做亮度变化（不再用 `Border_3` 当 hover）。
3. **布局**：ART 模式手机单列（沿用原版单列顺序），桌面保留项目桌面适配的两列网格（`470×47` 单行卡，5 行一屏内）；标题保持 `Talent_title` 641:216；隐藏网页额外状态行（保留节点与 `aria-live` 供读屏）。
4. **按钮**：`HaveAllTalent_is.png`（左，470×102 比例）、`Talent_btn.png`+`Shua/Xin/Tian/Fu`（右，同比例）、`isAttribute.png`/禁用 `unAttribute.png`（居中下一行，262:68 比例）；`#btn-talent-back` 移到屏幕左上角改用 `ReturnUpBtn.png`（无 Preact/非 ART 回退仍显示文字按钮）。
5. **资源**：`Border_2.png` / `Border_4.png` 加入 `tools/ui_textures.py` 的 `talents` 组（唯一映射 155 → 157），同步本地 `web/assets/` 并运行 `restore_assets.py --write-manifest`，`resource-manifest.json` 202 → 204（仅新增两条，既有 hash 未变）；`docs/UI-SPEC.md` 的 M4 映射同步重生成。
6. **测试**：`test_screen_adaptation.mjs` 的天赋断言更新为新布局并新增稀有度/黑白字色/背景/按钮/返回/选中态断言（137 → 146 项）；`test_m4_ui.py` 映射计数 155 → 157，引用贴图清单改为 `Border_1..4`、`Border_selsected`、`isAttribute`、`unAttribute`、`ReturnUpBtn`、`Shua/Xin/Tian/Fu`（不再要求 `ContentTalent` 被 CSS 引用）。

## 后果

- 手机端天赋页与用户提供的 APK 截图主体一致（除锁定卡/剩余次数）；桌面端保持单行稀有度样式 + 两列自适应；无 `ui-art-ready` 的兜底模式保持原两行卡片与文字按钮不变。
- **relay 待办**：relay 当前已镜像 202 个资源；新增的 `Border_2.png` / `Border_4.png` 在 manifest 中但尚未上传 relay（本机无 SSH 凭据）。本地 `restore_assets.py --verify` 与 `--from-apk` 均可恢复 204 文件；干净 clone 走 relay 恢复后会缺这两张，需要维护者补传后再跑云端 full-gate。
- 既有 DOM 契约保持：`.talent-card` / `.selected` / `data-talent-id` / `--shine-offset` / 全部按钮 id 不变；无 Preact 回退同步更新。
