# ADR-0130：静态应用脚本/样式带版本查询参数，避免浏览器 HTTP 缓存旧代码

- 状态：已接受
- 日期：2026-12-19
- 关联：`web/index.html`、`web/sw.js`、`web/resource-loader.js`

## 背景

属性页已改造成稀有度天赋卡后，线上真实浏览器里仍出现旧的 `.talent-chip` 文本摘要（伴随新 CSS 的两列布局）。服务端日志显示页面刷新只请求了 `index.html`（304）和 `style.css`（200），**没有请求 `app/ui/attrs-screen.js`**；该脚本被浏览器 HTTP 启发式缓存直接复用。

Service Worker（ADR-0129）只缓存 `/assets/**` 与 `/data/spine.js`，不缓存应用 JS/CSS，因此这不是 SW 命中，而是静态脚本没有内容指纹/版本 URL 的普通缓存问题。

## 决策

- `web/index.html` 中所有本地 JS/CSS 引用统一附加 `?v=20261219-7`（61 处，包含 vendor、core、app、`style.css`、`data/spine.js`）。
- 浏览器把带不同查询的 URL 视为新资源，`index.html` 更新后即可拿到新脚本与新样式，无需用户手动 `Ctrl+F5`。
- 修改 `web/*.js`、`web/style.css` 或其他被引用的本地 JS/CSS 后，必须同步 bump 这些 `?v=YYYYMMDD-N` 版本号；不要只替换文件却保留旧版本号，否则普通刷新可能继续执行旧脚本。
- SW 不接管应用 JS/CSS 的策略保持不变（只缓存游戏素材）；`?v=` 仅作用于 `index.html` 的静态资源引用，不影响 API、图片路径或 SW 的 `/assets/**` 匹配（`spine.js` 按 pathname 匹配）。

## 验证

- 本地 `test_resource_cache_protocols`、`test_local_entry`、`test_remote_entry` 在带 `?v=` 的入口下均通过。
- 云端正常刷新：`index.html?store=remote` 返回 200/新版本，随后请求 `app/ui/attrs-screen.js?v=20261219-7` 与 `style.css?v=20261219-7`，属性页显示稀有度天赋卡；`Border_1..4`/`Border_selsected` 随 `ui-art-ready` 门禁一起预检，进入属性页时不再等待卡片边框图片解码。
