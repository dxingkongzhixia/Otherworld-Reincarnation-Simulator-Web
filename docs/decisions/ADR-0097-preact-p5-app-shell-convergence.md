# ADR-0097：Preact 升级 Phase P5 —— AppShell 静态壳与弹窗收敛

- 状态：已接受（关闭 ADR-0090 规划的渐进式 Preact 迁移路线）
- 日期：2026-12-17
- 关联：`web/app/ui/app-shell.js`、`web/app.js`、`web/index.html`、`tools/test_m4_ui.py`

## 实现

1. **新增 `web/app/ui/app-shell.js`**
   - 组件：
     - `HomeScreen`：`.stars` + `.home-layout > .home-hero + .home-side`（logo/副标题/剧情面板/主菜单/
       继续上一世/版本/存档状态/`home-tools`/过往人生），保持 `#btn-enter/#btn-strengthen/#btn-bond/
       #btn-giftcode/#btn-resume/#storage-badge/#btn-save-transfer/#btn-store-mode/#remote-account/
       #life-history`、`data-sfx`、`aria-label` 等全部契约；
     - `WorldScreen`：`.stars` + `.world-panel > .world-back[data-back="home"] + .world-list`（4 张世界卡，
       保留 `#btn-world-random`、`data-world`、city disabled）；
     - `AdviceScreen` / `LoadingScreen`：健康游戏忠告图片、加载 logo/状态/进度条/百分比壳（`#advice-art/
       #loading-status/#loading-progress/#loading-fill/#loading-percent`）；
     - `StoreMigrateModal` / `SaveTransferModal` / `StoreConflictModal` / `RemoteAuthModal`：四个外部脚本
       驱动弹窗的 `.store-modal-card` / `.remote-auth-card` 内部结构（保留全部 id、`data-scrollbar-enhance`、
       hidden 初始态与表单字段）。
   - `mountAppShell()`：用 `Preact.render` 分别渲染到已有 `#store-migrate/#save-transfer/#store-conflict/
     #remote-auth/#screen-advice/#screen-loading/#screen-home/#screen-world` 根节点（只替换内部子节点，
     保留 section/root 的 id/class 供 `show()`、外部模块与 CSS 使用）。
2. **`web/app.js` 启动顺序**
   - 在 `play.init()` / `metaUi.init()` / `ui.init()` 之前调用
     `window.IsekaiUI.mountAppShell()`；确保后续各模块绑定（`#btn-enter`、`.world-card`、
     `#btn-strengthen/#btn-bond/#btn-giftcode`、`#btn-resume`、`#btn-save-transfer`、`#btn-store-mode`、
     `remote-account` 等）与外部脚本（`save-transfer.js`、`store-mode.js`、`store-conflict.js`、
     `remote-auth.js`）加载时都能查到节点。
   - `SimpleBar` 的 `initAll` 在 DOMContentLoaded 执行（晚于 AppShell 挂载），仍可挂到弹窗预览 `pre`
     与游玩页 `#log`。
3. **兼容策略**
   - AppShell 只做首次声明式渲染，不在外部模块修改 DOM 后重新渲染壳组件（resume 文案、storage 状态、
     云端账号条、流水列表、弹窗文本、按钮 hidden/text、loading 进度、模态 hidden/类等仍由原模块直接操作），
     避免覆盖外部状态；
   - 无 Preact/htm 时 `mountAppShell` 为 null，`index.html` 原静态标记与旧逻辑完全回退；
   - `file://` 资源缺失时 `fallback.js`/`resource-loader.js` 在 DOMContentLoaded 扫描新挂载的
     `.logo-img`/`.advice-art`/`.loading-logo`，仍会正确应用 data-URI/兜底模式。
4. **加载顺序与测试**
   - `web/index.html` 在 `log-view.js` 后加载 `app-shell.js`；`tools/test_m4_ui.py` 增加 AppShell 组件覆盖
     与 `mountAppShell()` 早于 `play.init()` 的断言。

## 验证

```text
node tools/check.mjs --json                       33/33 PASS（fast，含 m4-ui）
node tools/test_fallback_mode.mjs                 PASS（无资源兜底 + logo data-URI fallback）
node tools/test_restoration_intro_ui.mjs          PASS（Advice/Loading 组件节点 + 进度/静音）
node tools/test_store_mode.mjs                    PASS（迁移/报告/回滚弹窗组件）
node tools/test_plugin_entry.mjs                  PASS
node tools/test_screen_adaptation.mjs             135/135 PASS
node tools/e2e.mjs / e2e_local.mjs / e2e_run.mjs  PASS
node tools/e2e_media.mjs / e2e_meta.mjs           PASS
node tools/test_restoration_play_ui.mjs           PASS
node tools/test_restoration_audio_triggers.mjs    PASS
node tools/test_restoration_worldcut.mjs          PASS
```

浏览器核对：主页两栏/id 全部存在（resume 仍按存档 hidden/内容、storage badge 由启动探测填充）、进入世界
选择 4 张卡与返回正常、进入天赋/属性/游玩/强化/羁绊流程正常；四个弹窗内部结构与 SimpleBar 预览正常，
无控制台错误。
