# ADR-0129：Service Worker 持久缓存全部同源游戏素材

- 状态：已接受
- 日期：2026-12-19
- 关联：`web/sw.js`、`web/resource-loader.js`、`tools/test_resource_cache_protocols.mjs`、`docs/OPEN-SOURCE-ASSETS.md`、`docs/ARCHITECTURE.md`、`ADR-0128`

## 背景

ADR-0128 查明：旧的 IndexedDB `isekai-resource-cache` 只在本地路径失败、改从 relay/server 下载时写入，正常 local / hosted 同源资源走普通 HTTP 缓存，不是真正的浏览器持久化。用户要求把本地浏览器资源永久化做起来，让已加载的贴图/字体/素材在后续刷新、重开浏览器后无需重新下载，并能在断网时从浏览器缓存读取。

## 决策

### 1. 用 Service Worker + Cache Storage 接管同源素材

新增 `web/sw.js`，由 `resource-loader.js` 在 http(s) 页面注册：

- 注册地址：同目录 `sw.js?assetVersion=<IsekaiStoreMode 的 assetVersion>`，默认 `v1`；
- scope 为 `sw.js` 所在目录；只拦截同源、`GET`、无 `Range` 且不位于音频扩展名（`.wav/.mp3/.ogg/.m4a/.aac/.flac`）的请求；
- 匹配范围：`<scope>assets/**` 与 `<scope>data/spine.js`；HTML、应用 JS/CSS、`/api/*` 不接管，避免更新代码被旧缓存卡住；
- 策略：cache-first；未命中时 `fetch`，对 `200 basic` 响应克隆后写入 Cache Storage；
- 缓存名：`isekai-assets-<assetVersion>`；activate 时删除同前缀的旧缓存并 `clients.claim()`；install 时 `skipWaiting()`；
- 不缓存音频（HTMLAudio 的 Range/206 不宜用普通 Cache 存储），不改变现有 IndexedDB 兜底缓存与 relay/server 候选链。

### 2. 接入与首次访问补暖

- `resource-loader.js` 在 http/https 下注册 SW；注册就绪后调用 `navigator.storage.persist()`（浏览器不支持/拒绝时静默忽略，仅尽力请求持久存储）。
- 首次访问时部分图片可能早于 SW 接管加载完成，不会被 SW 自动缓存。此时在 `navigator.serviceWorker.ready` 后把 `performance.getEntriesByType('resource')` 中已加载的同源非音频素材（及 `data/spine.js`）重新 `fetch` 一遍（控制后执行，250ms 与 1800ms 各补一次），让这些资源也进入当前版本缓存。
- 此后正常请求的素材由 SW 按需写入；`preloadWorldArt()` 预热的游玩页贴图同样在 SW 控制后进入持久缓存，因此首次进入游玩后，二次刷新或重开浏览器无需再下这些大图。
- 缓存版本通过 `?assetVersion=`、`<meta name="isekai-asset-version">` 或 `window.__ISEKAI_ASSET_SOURCES__.version` 控制；改变版本会生成新 cache 并删除旧 cache。默认 `v1`，**素材内容发生变化时必须 bump 版本**，否则旧浏览器会继续读旧缓存。

### 3. 现状与边界

- 这是“已加载素材永久化”：按需缓存，不预下载未访问的世界/音频；首次完整访问后，常用 UI 与玩过的世界贴图会常驻 Cache Storage，并在离线时可直接读取。
- 不是完整 PWA 离线启动：HTML、应用 JS/CSS 与数据脚本不缓存；断网刷新页面仍需网络（或浏览器普通缓存）；音频仍需网络/HTTP 缓存。
- 仅 http(s) 有效（localhost/127.0.0.1 也是安全上下文）；`file://` 不支持 Service Worker，测试钩子不受影响。
- 浏览器清理站点数据（含“缓存的图片和文件”）、无痕模式关闭、存储配额清除或用户卸载 SW 会移除缓存；`navigator.storage.persist()` 只能降低被自动驱逐的概率，不能保证永不清理。
- Service Worker 注册/激活是异步的：首次访问在 SW 接管前已完成的请求靠补暖写入缓存；若用户在补暖完成前立即离开页面，极少数已加载素材可能要到下次访问才进入持久缓存。

## 验证

- 扩展 `tools/test_resource_cache_protocols.mjs`：新增 `runPersistentAssetCacheCheck`，在真实 Chrome + http 回环上验证：
  1. 首次加载后 `caches` 中存在 `isekai-assets-<version>` 且含 `Game_logo.png`/`UpdateBg.png`；
  2. reload 后所有非音频素材响应均 `fromServiceWorker()` 且 origin 资源计数为 0；
  3. 断网 `fetch('assets/Game_logo.png')` 仍返回有效 Blob；
  4. 版本化 cache 名存在。
- 线上真实 Chrome（hosted HTTPS）：首访 32 个缓存条目 → reload 71/71 个素材响应来自 SW → 进入修仙游玩后缓存 78 条（含 `XiuxianBg.png`、`ai-hq/xiu_str.png`、`ai-hq/xiuxian_paper.webp` 等）→ 断网读取 `Game_logo.png`、`ai-hq/xiu_str.png`、`XiuxianBg.png` 均成功。
- 保留并通过已有 `test_resource_cache_protocols` 的 http/https IndexedDB relay 回退缓存断言。

## 失效/回滚

- 回滚：移除 `resource-loader.js` 的 `initPersistentAssetCache` 调用并部署；需要立即清理旧浏览器缓存时，在页面注销 `navigator.serviceWorker.getRegistrations()` 并删除 `caches.keys()` 中的 `isekai-assets-*`。
- 素材更新：bump `assetVersion`（例如更新 `web/index.html` 的 `isekai-asset-version` meta 或部署 URL 参数）；不要删除 `sw.js` 后仍让旧 SW 长期服务。
