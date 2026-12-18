# ADR-0111：内容型新世界 —— World Pack、Overlay 构建与数据驱动世界注册表

- 状态：已接受（本地改动）
- 日期：2026-12-18
- 关联：`content/worlds/*.json`、`tools/build_web_data.py`、`web/core/content/registry.js`、`web/data/worlds.js`、`web/app.js`、`web/app/play.js`、`web/app/ui.js`、`web/app/ui/app-shell.js`、`web/audio.js`、`web/index.html`、`web/style.css`、`tools/store_server.py`、`tools/simulate.mjs`、`tools/test_content_world.py`、`tools/test_content_world_browser.mjs`、`tools/check.mjs`、`ADR-0108`、`ADR-0110`

## 背景

用户希望后续能方便地加新世界、新事件并统合工具链；评估后决定**先实现内容型新世界**（共享八维属性、事件规则、元进度和 UI 流程，仅内容/主题不同），机制型新世界以后再由引擎显式升级支持。

当时硬编码点：

- `tools/build_web_data.py` 的 `WORLDS` 固定 magic/xiuxian/city 与输出全局名；
- `web/index.html` 只加载 `data/magic.js`、`data/xiuxian.js`、`data/talents.js`；
- `web/app.js` 的 `WORLD_DATA` 固定 magic/xiuxian；
- `web/app/play.js` 的 `rootIdForWorld` 写死 1000001/2000001，随机世界只在 magic/xiuxian 中选，WorldCut 按 magic/xiuxian 二选一；
- `web/app/ui.js` 的 BGM 直接把 `state.worldKey` 当 BGM key；
- `web/app/ui/app-shell.js` 的 WorldScreen 固定四张卡；
- `web/style.css` 的游玩页/HUD 仅对 magic/xiuxian/city 提供主题；
- `tools/store_server.py` 的 `ALLOWED_WORLDS` / `VOTE_WORLDS` 写死 `{magic, xiuxian, city}`，导致新世界 `activeRun` 写入 400。

## 决策

### 1. World Pack 与 Overlay

- 新增可提交内容目录 `content/worlds/`（每个 `*.json` 一个世界包）、`content/events/`（overlay/新世界事件）、`content/talents/`（可选）。
- 内置三世界也迁移为 `content/worlds/{magic,xiuxian,city}.json`；`magic` / `xiuxian` 事件基线仍指向只读 `data/<blob>.json`。
- Overlay 格式 `isekai-events-overlay` v1，支持 `remove` → `add` → `patch`，字段校验（正整数 int32 id/pid、必填 content、未知字段拒绝、重复/缺失目标报错）；构建打印孤儿/断链/空正文等 lint 警告但不阻止（APK 原始数据本身含已知异常）。
- `build_web_data.py` 输出：
  - 兼容产物 `web/data/{magic,xiuxian}.js|json`、`talents.js|json` 与历史字节完全一致（无 overlay 时）；
  - `web/data/worlds.js`：`window.__WORLDS__` 注册表；`magic`/`xiuxian` 仍由 index 静态加载，**其余新世界 payload 内嵌在 worlds.js**，无需修改 index.html；
  - 新世界天赋并入 `talents.js`（`window.__TALENTS__`）。
- 建议新内容使用保留 ID 段 `9,000,000+`（int32 安全上限 2,147,483,647）；当前魔幻最大 1,805,165、修仙最大 2,977,012。

### 2. 运行期注册表

- 新增 `web/core/content/registry.js` → `window.IsekaiContent`：
  - `list/get/has/payload/payloadMap/playableList/randomCandidates/defaultRootId/label/bgmKey/registerAudio/worldCut/worldTheme/randomDescription/isBuiltinLayout`；
  - `window.__WORLDS__` 缺失时回退内置三世界描述（供 fallback 模式/单元夹具使用）。
- `app.js`：`WORLD_DATA` 改为 `IsekaiContent.payloadMap()`，启动时 `registerAudio()`。
- `play.js`：`rootIdForWorld` 优先 `defaultRootId`，`pickRandomWorld` 从 `randomCandidates()` 选，`selectWorld` 支持 registry payload，`playWorldCutTo` 按 `theme.worldCut`（`magic`/`xiuxian`/`none`）。
- `ui.js`：`bgmFor` 通过 registry `bgmKey`（`audio.bgmKey`/`audio.bgm`/回落 `home`）；`show()` 把 `theme.playBg/titleBg/logBg` 写为 `#app` 的 CSS 变量。
- `audio.js`：新增 `registerBgm(key, file)` 支持内容包自定义 BGM（`assets/audio/` 下文件）。
- `app-shell.js` WorldScreen：内置三世界保持原版 2×2 静态结构；存在额外世界时改用 `world-panel--dynamic` / `world-list--dynamic` 两列网格渲染注册表世界 + 动态随机卡。
- `style.css`：新增动态世界列表样式（通用卡片 `.world-card--generic` 渐变 + 可选 `cardArt`，兜底模式显示名称首字徽章）；为新世界增加通用游玩页主题回退（`fantasy_bg`/`fantBg`/`fantasy_content` + 通用 HUD 图标，`theme.*` 可覆盖）。

### 3. 存储与模拟器

- `store_server.py`（hosted `api_v1.py` 复用）用 `WORLD_ID_RE = ^[a-z0-9][a-z0-9_-]{0,63}$` 校验 `activeRun.world`、投票世界、`lives.world`；v5→v6 旧 `eventVotes` 迁移仍只导入历史三世界；无 Schema 变更。
- `tools/simulate.mjs` 改为加载 `magic/xiuxian/talents + worlds.js + registry + engine`，自动模拟所有 `playable && payload` 世界（magic、xiuxian 保持输出顺序）。

### 4. 门禁

- `tools/test_content_world.py`（fast step `content-world`）：内置包重建字节一致（含 `worlds.js`）、overlay add/patch/remove、新世界元数据/默认根/天赋、错误矩阵。
- `tools/test_content_world_browser.mjs`（full browser step `content-world-browser`）：合成 `demo` 世界，验证动态世界卡、进入新世界、天赋→属性→游玩、通用主题回退、无 JS/控制台错误。
- `fast 32 / full 55` 步。

## 后果

- 新增内容型世界只需新增 `content/worlds/<id>.json` + 事件/天赋文件并跑 `build_web_data.py`，零 JS/Python 引擎/页面改动；无需改 `index.html`。
- 现有 magic/xiuxian 行为与 `EXPECTED_ENGINE_DIGEST` 不变；`store-ports` 测试更新为拒绝非法世界 id（如 `'invalid world!'`）并接受 content world id（`demo_world`）。
- 新世界默认使用通用主题回退与 `home` BGM（或复用已有 BGM key）；要原版级专属皮肤/自定义素材仍需按资源链补齐并写 CSS；机制型新世界（新属性/机制/脚本）不在本 ADR 范围。
- 插件事件注入仍未实现，后续可复用同一 overlay/事件 Schema 与 ID 保留段。
