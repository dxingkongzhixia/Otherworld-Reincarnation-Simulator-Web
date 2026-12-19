# ADR-0128：游玩页贴图按世界预热；本地浏览器资源缓存现状

- 状态：已接受
- 日期：2026-12-19
- 关联：`web/resource-loader.js`、`web/app/play.js`、`web/style.css`、`tools/e2e.mjs`、`tools/test_resource_cache_protocols.mjs`、`docs/OPEN-SOURCE-ASSETS.md`

## 背景

实测进入修仙世界游玩后，HUD 飘带、`XiuxianBg/titlebg/cloud`、卷轴纸面等贴图会短暂缺失（只剩纯色/文字），随后才出现。服务器上这些文件均返回 200，不是部署缺失。

原因：`ui-art-ready` 只探测公共 UI 贴图与字体，游玩页的 CSS 背景图（ai-hq 高清层 + 原图回退层）直到 `#screen-play` 显示后才开始下载；首次进入时，尤其 ai-hq 版有 1–3 MB 级图片，下载完成前画面就会呈现“半成品”。

## 决策

1. `web/resource-loader.js` 新增 `IsekaiResources.preloadWorldArt(worldKey)`：
   - `xiuxian` / `magic` 各维护一份游玩页贴图清单，包含 `assets/ai-hq/*` 与 `assets/*` 双层（与 `style.css` 的 `background-image` 保持一致）；
   - 用 `new Image()` 提前加载并按世界缓存 Promise，同一世界只预热一次；任一图片失败只会让 Promise 解析为 `false`（不抛错、不阻塞页面，非美术模式仍由 CSS 兜底）。
2. `web/app/play.js`：
   - 选中世界（`selectWorldNow`）与恢复核心世界（`resumeRunNow`）后立即启动预热；
   - 真正切换到 `#screen-play` 前 `await waitForWorldArt(worldKey)`，最多等待 8 秒，保证首次进入时贴图已从缓存就绪；
   - 插件世界没有这套贴图清单，预热立即返回，不改变插件流程。
3. 色彩/布局/字号/DOM 均不改；天赋选择页与属性页的样式规则分离（见 ADR-0127）。

## 本地浏览器资源永久化：当前实现范围

- **已实现（仅 fallback 下载）**：`web/resource-loader.js` 使用 IndexedDB：`isekai-resource-cache` / store `assets`，key 为 `assetVersion:path`，value 为 Blob。当本地相对路径加载失败、改从 relay/server 下载成功时写入；再次打开页面时优先 `cacheGet` 使用 Blob URL。`IsekaiResources.cache.clear()` 可清空。`tools/test_resource_cache_protocols.mjs` 已在 http 与 https 下验证“首次 relay、二次 reload 走 cache 且 relay 不再请求”，本次复测通过。
- **后续补齐（ADR-0129，2026-12-19）**：正常同源加载的 `/assets/*` 与 `/data/spine.js` 现由 `web/sw.js`（Service Worker）做 Cache Storage 持久缓存；上述 IndexedDB 兜底缓存保留不变。HTML、应用 JS/CSS 与音频 Range 不进入该持久缓存。
- 要实现“全部游戏素材永久化”时需明确容量上限、版本淘汰、首次访问写入策略；ADR-0129 采用逐次按需缓存 + `assetVersion` 失效，不预下载全部 43 MB 音频/未访问素材。

## 验证

- `tools/e2e.mjs` 在属性页等待 `preloadWorldArt(world)` 成功；
- `tools/test_resource_cache_protocols.mjs` 通过；
- 线上真实 Chrome：进入修仙游玩后首次截图（1.4–1.7s 的 WorldCut 过渡后）背景、8 格 HUD 飘带、宣纸/竹影卷轴与按钮贴图均已加载，无坏请求；`ui-art-ready` 正常存在；原有 `resource-cache` 协议测试不受影响。
