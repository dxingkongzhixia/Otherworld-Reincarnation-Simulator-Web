# ADR-0116：事件设计器（Event Studio）与服务器管理员 Key 门

- 状态：已接受（本地改动）
- 日期：2026-12-18
- 关联：`web/designer.html`、`web/designer.css`、`web/designer.js`、`web/designer-core.js`、`web/index.html`、`web/app/ui/app-shell.js`、`web/style.css`、`server/api_v1.py`、`deploy/api.env.example`、`tools/test_designer_core.mjs`、`tools/test_event_designer_browser.mjs`、`tools/test_hosted_policy.py`、`tools/check.mjs`、`docs/EVENT-DESIGNER.md`

## 背景与调研

用户要求基于已有引擎制作事件设计器：可视化、易编辑、界面美观，先调研类似项目。调研参考：Dialogue Forge（节点画布/检查器/自动布局/实时校验/搜索/撤销重做/导入导出/内置预览/草稿）、Visual Event Editor（图内搜索/自动布局/试玩/小地图）、Yarn Spinner Editor（图视图联动/节点预览/错误检查/真实运行时预览）、Twine/Ink/Arcweave 与 React Flow/Drawflow 的通用节点编辑交互。

用户确认方向：
1. 独立 `/designer.html`；本地一键启动主界面加入口直接进入；服务器版本需要管理员 Key 进入；
2. MVP 采用自动草稿 + 导入/导出 overlay JSON；
3. 内置修仙/魔幻用局部邻域 + 搜索跳转；
4. 沿用游戏深紫/暗金主题。

## 决策

### 1. 独立页面与模块划分

- `web/designer.html` + `designer.css` + `designer.js` + `designer-core.js`，经典脚本 + IIFE，无构建/无 ESM/无外部运行期依赖；加载既有 `data/magic.js`/`xiuxian.js`/`talents.js`/`worlds.js`、`registry.js`、`engine-core.js`/`engine-entry.js`。
- `designer-core.js` 无 DOM 纯逻辑：紧凑行↔可读事件、规范化、overlay diff（`add/patch/remove`）与应用（含世界校验/错误）、choice 解析、`nextEventId`（保留段 9,000,000+）、lint、autoLayout、preview payload（45/49 列）、overlaySummary。
- `designer.js` 负责三栏界面（左事件库/中国节点图/右属性-检查-导出）、画布平移/缩放/拖拽/自动布局/小地图/适应、检查器表单、实时校验、撤销重做（单事件命令栈+同字段 1.4s 合并）、草稿自动保存（localStorage）、导入导出、真实引擎试玩、管理员 Key 门；暴露只读/驱动调试钩子 `window.__isekaiDesigner`。
- 基线 payload 使用 `IsekaiContent.rawPayload(worldId)`（不含插件注入），不修改原始 payload。

### 2. 可视化与易编辑

- 节点卡片显示 id/年龄/权重/徽标/正文摘要/属性变化/Yes/No/Jump 标签；边区分父子/Yes/No/Jump 并带标签与箭头；问题节点带红/黄边与徽标。
- 世界事件 >350 时默认局部邻域（聚焦 + 父 + 子前 28 + 出边目标 + 入边引用前 16），其余靠列表/搜索跳转；≤350 显示全部。位置自动布局并支持拖拽保存。
- 检查器读取当前世界属性/资源声明：八维写旧字段 `str..charm/is*/less*`，E2 自定义属性/资源写 `effects/gates/resourceEffects/resourceGates`；选项用文本+目标 id 拼 `文本-目标id`；高级字段折叠。
- 实时校验对齐 `build_web_data.py` lint 并补充设计器规则。
- 试玩直接 `new Isekai.World(payload)` + `new Isekai.Session(...)`，从 defaultRootId/首个根逐步推进并可切换选项/重开。
- 导出 overlay 与基线 diff 生成标准 `isekai-events-overlay` v1；导入支持 overlay/事件数组；草稿保存 `{overlay, positions, selectedId, focusId, filter}`，刷新恢复。

### 3. 入口与服务器管理员 Key

- 本地一键启动：`web/index.html` 与 `app-shell.js` HomeScreen 的 `.home-tools` 新增 `#btn-designer` 链接到 `designer.html`（本地 loopback 直接进入，免 Key）。
- 服务器模式：`designer.js` 在非 loopback 主机、`?store=remote` 或 `?hosted=1` 时显示管理员 Key 门，只有通过 `POST /api/v1/admin/designer/verify` 才初始化设计器；Key 仅存当前标签 `sessionStorage`，支持右上角「锁定」清除并重载。
- `server/api_v1.py`：`Api(designer_key=...)`（默认读取 `ISEKAI_DESIGNER_KEY` 或 `--designer-key`）；`verify_designer_key` 常量时间比较；未配置返回 503 `SERVER_UNAVAILABLE`，错误/空返回 403 `ADMIN_KEY_INVALID`，成功返回 `{designer:true,ok:true}`；路由在 `do_POST` 中位于 session 认证前，执行 `_rate_limit('designer_auth',20,60)`、`_guard_origin(path)`、审计记录 `designer_verify`；启动输出只打印 `designerKeyConfigured` 布尔值，不泄露 key。
- `deploy/api.env.example` 增加 `ISEKAI_DESIGNER_KEY` 注释模板（systemd 通过 `EnvironmentFile` 加载）。
- 诚实边界：设计器静态页本身不含秘密，且世界数据本就在公开静态 `web/data/`；Key 门保护 UI 编辑入口并由服务端接口校验；若要阻止未授权获取静态页，可在反代层另加访问控制。

### 4. 门禁

- 新增 fast `event-designer`（`tools/test_designer_core.mjs`）与 full browser `event-designer-browser`（`tools/test_event_designer_browser.mjs`：含真实 build_web_data overlay round-trip、草稿刷新恢复、Key 门与主界面入口）。
- `tools/test_hosted_policy.py` 新增管理员 Key 单元测试 + 真实 loopback HTTP 路由测试（成功/403/外源 Origin 拒绝）。
- 门禁规模：fast 37 步 / full 63 步；既有引擎 digest/世界产物不变。

## 后果

- 世界事件可用可视化方式编辑并产出可直接构建的 overlay；大世界可用的局部图+搜索，小世界可全图管理。
- 本地免 Key 直接进入；服务器版本由服务端校验管理员 Key。仍无直接写回 `content/`/一键构建/多选分组时间线等高级功能，留待后续。
