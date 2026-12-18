# 事件设计器（Event Studio）

> ADR-0116。基于已有引擎/内容包的独立可视化事件编辑器：`web/designer.html`（经典脚本 + IIFE，无构建/无 ESM/无外部 CDN）。
> 本地一键启动：主界面「事件设计器」入口直接进入；服务器模式：需要管理员 Key（服务端 `/api/v1/admin/designer/verify` 校验）。
> 编辑对象是已加载世界的可读事件；保存采用**自动草稿（localStorage）+ 导入/导出 overlay JSON**，导出格式与 `build_web_data.py` 完全兼容。
> 2026-12-18 减负优化（ADR-0117）：事件按岁分组折叠（默认只展开一组、组内前 8 条可「显示更多」）；节点图局部邻域默认 8 个子节点；检查器字段折叠按需展开；`weight<1` 保留事件改为 info 提示不再刷屏；新增本地 AI 助手（AI 检索 / AI 添加接手，草稿确认后落库）。

## 1. 打开方式

### 本地一键启动（免 Key 直接进入）
```powershell
.\start-local.bat        # 或 ./start-local.sh
# 打开 http://127.0.0.1:8787/ 后点击主界面「事件设计器」
# 或直接打开 http://127.0.0.1:8787/designer.html?world=xiuxian
```
- 主界面（`index.html` / `app-shell.js` 的 HomeScreen）新增「事件设计器」入口链接到 `designer.html`。
- 只有 loopback（`localhost` / `127.0.0.1` / `::1`）且没有 `?store=remote` 时走本地直接进入。

### 服务器版本（需要管理员 Key）
- 仍访问同源静态页面 `/designer.html`（Caddy `root /opt/isekai/web` + `file_server`）；页面检测到非 loopback 主机或 `?store=remote` 时显示管理员 Key 门，不能直接编辑。
- Key 校验走同源 `POST /api/v1/admin/designer/verify`（`server/api_v1.py`）：
  - 服务端配置：`ISEKAI_DESIGNER_KEY` 环境变量（写入 `/etc/isekai/api.env`，`isekai-api.service` 通过 `EnvironmentFile` 加载）或 `--designer-key` 启动参数；未配置时返回 503 `SERVER_UNAVAILABLE`（不会接受任意 key）。
  - 请求体 `{"key":"..."}`，`Content-Type: application/json`；要求 Origin/Referer 在允许列表（`ORIGIN_DENIED`）；每 IP 每分钟 20 次限流（`RATE_LIMITED`）；使用常量时间比较。
  - 正确 → `200 {ok:true,data:{designer:true,ok:true}}`；错误/空 → `403 ADMIN_KEY_INVALID`；错误不泄露 key。
  - 页面把通过校验的 key 仅存 `sessionStorage`（当前标签页会话），点击右上角「锁定」或关闭标签清除；不使用 localStorage/存档持久化。
- 部署示例（`deploy/api.env.example` 已给注释模板）：
  ```env
  ISEKAI_ORIGIN=https://example.com
  ISEKAI_DESIGNER_KEY=<长随机串，例如 openssl rand -hex 24>
  ```
- 说明：设计器页面本身是静态文件且不含秘密；管理员 Key 门在 UI 层并由服务端接口校验；所有游戏世界数据本来就在静态 `web/data/` 中公开。若需要在反向代理层彻底隐藏静态文件，可另在 Caddy 前加访问控制（当前模板未改）。
- 测试钩子：`?store=remote` 或 `?hosted=1` 可强制在 loopback 上启用 Key 门（浏览器测试用）。

## 2. 界面与功能

### 布局
- **视图缩放（ADR-0119）**：画布平移在外层 `#d-world-view` 用整数像素 `left/top`，缩放放在内层 `#d-world-layer` 的 CSS `zoom`，浏览器按目标比例重新栅格化文字/SVG，拖动或放大缩小后不会像 `transform:scale` 那样发糊；不支持的旧浏览器自动回退 `transform:scale`。
- **顶栏**：世界选择、全局搜索（`Ctrl+F`）、撤销/重做（`Ctrl+Z` / `Ctrl+Y` / `Ctrl+Shift+Z`）、自动布局、适应窗口、**✦ AI**（`Ctrl+K`）、试玩、返回游戏、锁定（服务器模式）。
- **左侧事件库**：紧凑统计条（事件/根/结局/问题）、筛选标签（全部/根/结局/选项/跳转/有问题）、**按归属年龄/支线剧情分组折叠**（ADR-0120：`years>0` 用自身年份；默认主根 0 岁；`years=0` 的 jump/选项支线继承父/来源年龄；非默认根的独立剧情树与断链支线归入「支线剧情」组，排最后；原版修仙 0 岁从 2870 条纠正为 1 条）；默认仅展开选中事件所在组，组内 8 条窗口并居中选中事件，底部「显示更多」每次 +12；搜索/筛选跨组时自动展开匹配所在组。
- **中间节点图**：
  - 节点卡片：事件 id、年龄/权重、根/结局/自动/错误/警告徽标、正文摘要 2 行、Yes/No/Jump/属性变化标签；
  - 连线：父子浅紫、Yes 蓝、No 红、Jump 紫色虚线，带选项文案标签与箭头；
  - 交互：拖拽节点保存位置、拖拽空白平移、滚轮/按钮缩放、双击节点聚焦邻域、自动布局、适应窗口、小地图（右下角）；
  - 大世界（>350 条，如修仙 4554 / 魔幻 6188）节点图只显示**聚焦事件的局部邻域**：父事件、同组兄弟（默认最多 6 条；原版断链父缺失时并取同组开头 2 条）、子事件前 6 个、跳转/选项目标、指向当前或兄弟的入边引用最多 4 个；画布图例显示「局部 · #id · 父事件缺失 · 同组 6/67 · 另有 N 条」与「显示更多 (+4)」逐步展开。局部图自动布局 `maxDepth=2`（最多 3 列，每列 5 行）保持紧凑；`fitView` 缩放范围 88%–100%（放不下时不缩小到看不清，保持聚焦节点居中，可平移/缩放）。
- **右侧标签页**：
  - **属性（渐进披露）**：始终显示正文、年龄/权重与类型摘要；「选项与分支」「属性效果与门槛」「基础与高级字段」三个折叠区默认收起，summary 显示摘要（如 `Yes 戴上→9000002`、`生命+3 · 能量+2`），需要时点击展开；顶部有「展开全部/收起全部」；内部字段含 content/pid/author/weight/years/branchyears/number/type/ismain、Yes/No 选项、jump、八维 `str..charm/is*/less*`、E2 `effects/gates/resourceEffects/resourceGates`、talent/profession/site 等；操作有新增子事件/复制/删除/父事件/✦ AI 添加。
  - **检查**：实时 lint 列表（仅错误/警告参与计数与筛选；`weight<1` 归为 info 停用/保留提示；**原版基线异常**（修仙 101 孤儿 pid/2 断 jump/4 断 choice、魔幻 10 空正文等，按 `eventId|code|message` 与加载时基线比对）统一降级为 info 并加「原版数据：」前缀，初始问题徽标为 0，原版提示总数在检查页折叠说明中展示；只有新引入的问题才计入错误/警告）；点击事件 id 定位；规则对齐 `build_web_data.py` 并补充设计器提示（非法 id/pid、孤儿 pid、空正文、years/branchyears 格式、jump/choice 断链、E2 未声明 key、非整数 effects/gates、gate min>max、无根事件、defaultRootId 无效等）。
  - **导出**：新增/修改/删除数量摘要、overlay JSON 预览、下载 `<world>.overlay.json`、复制 JSON、导入 JSON（overlay 或事件数组）、重置为世界基线；说明如何放入 `content/events/` 并与世界包 `events.overlays` 配合构建。
- **底部状态栏**：当前世界/事件数/选中/错误警告数、草稿自动保存状态、缩放比例、操作提示。
- **试玩预览**：点击「试玩」用当前编辑中的事件构造紧凑 payload，调用真实引擎 `Isekai.World` + `Isekai.Session` 从 defaultRootId/首个根开始逐事件试玩，显示正文、属性变化、属性/资源 HUD、选项/继续/重开，支持真实分支切换与结局显示。
- **✦ AI 助手（本地语义解析，无外部模型依赖）**：
  - **AI 检索**：自然语言描述（如 `2岁 家境+2 的事件`、`作者 ydd 有选项的结局`、`正文包含父亲的事件`、`有问题的事件`、`id 1000001`），解析年龄/作者/id/权重/属性与资源效果/门槛/标志/关键词，展示「理解为：…」与可点击结果列表；点击结果定位事件并自动展开对应年龄组。
  - **AI 添加接手**：以当前选中事件为父事件，输入如 `在 #1000001 下新增 2岁事件，正文：你捡到一枚戒指，生命+3，能量+2，选项：戴上-9000002 / 丢掉-9000003`；解析父事件/年龄/权重/type/ismain/选项/jump/属性与资源效果与门槛/正文，先显示草稿预览与警告，点击「确认添加到事件库」才写入（进撤销历史、自动选中并切到该年龄组）；支持「创建根事件」「新增 N 岁胜利结局」等说法。

### 设计器与引擎/构建链
- 读取世界列表来自 `window.IsekaiContent.list/get`，基线数据来自 `IsekaiContent.rawPayload(worldId)`（不注入插件事件包），紧凑行通过 `window.IsekaiCore.F` 转成可读事件；不修改原始 payload。
- 导出 overlay 由 `DesignerCore.buildOverlay` 与基线 diff 生成：新增事件按 `9,000,000+` 保留段分配 id、`add` 仅输出非默认字段并含 E2 扩展字段；已有事件只 `patch` 变更字段；删除进入 `remove`。格式即 `isekai-events-overlay` v1（`remove → add → patch`）。
- 导出文件可直接用于 `content/events/` 并在 `content/worlds/<id>.json` 的 `events.overlays` 中引用，运行：
  ```powershell
  python tools/build_web_data.py data web/data
  ```
- 自动草稿：localStorage key `isekai.designer.draft.<worldId>` 保存 `{format:'isekai-designer-draft', version:1, world, overlay, positions, selectedId, focusId, filter, updatedAt}`；刷新自动恢复并应用 overlay 到基线；重置为世界基线会清除该 key。
- 预览使用真实引擎：`DesignerCore.buildPreviewPayload` 将当前事件转为紧凑行（45 列；含 E2 字段时追加 45..48 列），`new Isekai.World(payload)` + `new Isekai.Session(...)`。
- 键盘：`Ctrl+Z` 撤销、`Ctrl+Y` / `Ctrl+Shift+Z` 重做、`Ctrl+F` 聚焦搜索、`Ctrl+S` 下载 overlay（浏览器默认保存行为被阻止）；`Esc` 关闭试玩。

## 3. 数据与代码结构

| 文件 | 职责 |
|---|---|
| `web/designer-core.js` | 纯逻辑（无 DOM）：`rowToEvent / canonicalEvent / eventToRow / cleanEventForExport / buildOverlay / applyOverlay / parseChoice / formatChoice / jumpTargets / nextEventId / eventLabel / attrKeysOf / resourceDefsOf / lintEvents / autoLayout / buildPreviewPayload / overlaySummary` |
| `web/designer.js` | UI 状态与渲染、画布交互、检查器、校验/导出/导入、草稿、试玩、管理员 Key 门、测试钩子 `window.__isekaiDesigner` |
| `web/designer.css` | 低饱和墨紫夜色 + 柔和暖金主题（ADR-0118）、15px 基础字号、三栏布局、节点/边/面板/弹窗/响应式 |
| `web/designer.html` | 静态壳 + 加载数据脚本/引擎/核心/界面脚本 |
| `server/api_v1.py` | `POST /api/v1/admin/designer/verify`、`--designer-key` / `ISEKAI_DESIGNER_KEY`、常量时间校验、限流/Origin 守卫/审计 |
| `web/index.html`、`web/app/ui/app-shell.js`、`web/style.css` | 本地/主界面「事件设计器」入口链接与样式 |
| `deploy/api.env.example` | `ISEKAI_DESIGNER_KEY` 注释模板 |

## 4. 测试与门禁

- `tools/test_designer_core.mjs`（fast step `event-designer`）：紧凑行↔可读事件、overlay diff/apply/错误矩阵、choice/jump、nextEventId、lint 全规则、autoLayout、preview payload + 真实引擎 `World/Rec/Session` 验证。
- `tools/test_event_designer_browser.mjs`（full browser step `event-designer-browser`）：合成小世界 demo，真实浏览器验证初始节点图/统计/主题、内容/选项/属性/资源编辑、新增事件、实时错误与修复、搜索/筛选、撤销重做、拖拽/缩放/自动布局/小地图、真实引擎试玩分支、草稿刷新恢复、overlay 导出并被 `build_web_data.py` round-trip 接受、服务器模式 `?store=remote` 管理员 Key 门（错误 403 提示 / 正确解锁 sessionStorage / 锁定按钮）、主界面入口链接。
- `tools/test_hosted_policy.py`（既有 fast step `hosted-policy`）：新增管理员 Key 校验、未配置 503、`ISEKAI_DESIGNER_KEY` 环境变量回落、真实 loopback HTTP `POST /api/v1/admin/designer/verify` 正确/错误/外源 Origin 拒绝测试。
- 门禁规模：fast 37 步 / full 63 步。

## 5. 当前范围 / 后续

- 已支持：可视化节点图、局部邻域/搜索跳转、检查器、E2 属性/资源编辑、实时校验、撤销重做、自动布局/拖拽/缩放/小地图、引擎试玩、草稿自动保存、overlay 导入/导出、服务器管理员 Key 门、本地主界面入口。
- 未包含（后续可选）：多选/复制粘贴子图/节点分组注释/时间线视图、新建世界/世界包向导、直接写回 `content/events/` 或一键构建、多语言。
