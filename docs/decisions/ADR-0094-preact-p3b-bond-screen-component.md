# ADR-0094：Preact 升级 Phase P3b —— 灵魂羁绊页整屏组件化

- 状态：已接受（延续 ADR-0090～0093）
- 日期：2026-12-17
- 关联：`web/app/ui/bond-screen.js`、`web/app/meta-ui.js`、`web/index.html`、`tools/test_m4_ui.py`

## 实现

1. **新增 `web/app/ui/bond-screen.js`**
   - `BondScreen` 整屏渲染 `.stars`、标题、`.bond-tabs`（`#bd-tab-sr/#bd-tab-ssr`，含 `is-active`/
     `is-locked`/`aria-selected` 与 SSR 🔒 文案）、`.meta-panel` 内 `#bd-currency`、`#bd-stage`
     （`#bd-avatar`/`#bd-rank`/`#bd-anim`）、`#bd-name/#bd-level/#bd-tier/#bd-progress/#bd-ssr/#bd-talents`、
     `#bd-hearts`（3 个 `.bond-heart`：`is-on`/`is-tip-open`、`aria-pressed`、`data-level/index`）、
     `#bd-heart-tips`（`.bond-heart-tip.is-reached` + `hidden`）、`#bd-lock/#bd-bonus`、
     `#bd-talk`（`dangerouslySetInnerHTML` 渲染 `bondRichText` 的 `#...` 颜色 span，`hidden` 受控）、
     `#bd-talk-btn/#bd-gift-open/#bd-status/#btn-bd-back`、`#bd-gift-panel`（`hidden` 受控，
     `#bd-gift-backdrop/#bd-gift-title/#bd-gift-count/#bd-gift-close/#bd-gift-status/#bd-gifts`）。
   - **Spine canvas 桥接**：`#bd-stage` 仍作为 `SpineView.mount` 的容器；SpineView 命令式追加的
     `canvas.spine-canvas` 属于非托管子节点（Preact 更新保留）；`spineOn` 由 meta-ui 在 mount 成功后
     通过 `bondView.update({ spineOn: true })` 同步，组件渲染 `class="bond-stage spine-on"`，避免重渲染
     丢 class；`file://` 下仍由 SpineView 降级静态头像（spineOn 保持 false）。
   - **礼物网格**：`#bd-gifts` 保持空容器留给 meta-ui `renderGiftGrid` 命令式重建（礼物卡片内容/点击/
     拖拽委托与 `#bd-gifts .gift-card` 选择器不变）；Preact 更新保留未托管礼物卡子节点。
   - `createBondScreen(root, handlers, initialProps)` 返回 `{ update(props), unmount() }`，事件回调
     （onTab/onHeartTip/onTalk/onGiftOpen/onGiftClose/onGiftBackdrop/onBack/onAnim）创建时注入。
2. **`web/app/meta-ui.js` 接入**
   - 新增组件状态变量：`bondView/bondSpineOn/giftPanelOpen/bondStatusText/bondGiftStatusText/
     bondTalkHtml/bondTalkVisible`；
   - `applyBondHeartTip()` 组件模式只 `bondView.update({ heartTip })`；`setBondTalkText/showBondTalk/
     hideBondTalk` 更新对应状态并同步组件（无组件走原 DOM）；`setStatus/setGiftStatus` 同理；
   - `openGiftPanel/closeGiftPanel` 改用 `giftPanelOpen` 状态并同步组件 `giftPanelOpen`（仍保留
     `gift-panel-open` 类、滚动锁/恢复与 back 音效）；
   - `renderBond()` 组件模式计算全部展示数据、预填 day_offset=0 对话并 `bondView.update(...)`；
     若礼物面板开启则调用 `renderGiftGrid`；否则保留原手写 DOM 代码作为回退；
   - 抽出 `switchBondRole(rid)` 供组件页签回调与旧绑定共用；`mountBondView()` 在 `init()` 中
     `loadMeta()` 之后、`bind()` 之前挂载并 `renderBond()`；`bind()` 在组件存在时跳过页签/聊天/礼物/
     返回/换动作的静态按钮绑定，保留 `#bd-gifts` 指针委托与全局 Escape 关闭；
   - `mountBondSpine()` 成功后置 `bondSpineOn = true` 并同步组件。
3. **`web/index.html`** 在 `strengthen-screen.js` 后加载 `bond-screen.js`。
4. **测试**：`tools/test_m4_ui.py` 增加 `bond-screen.js` 加载顺序与组件/Spine 桥接/回退断言。

## 验证

```text
node tools/check.mjs --json                       33/33 PASS（fast，含 m4-ui）
node tools/test_restoration_bond_ui.mjs           PASS
node tools/test_restoration_audio_triggers.mjs    PASS
node tools/e2e_meta.mjs                           PASS
node tools/e2e_media.mjs                          PASS（http Spine ready + file:// 静态降级）
node tools/test_screen_adaptation.mjs             135/135 PASS（含羁绊两栏/画布超采样/动画恢复）
node tools/test_fallback_mode.mjs                 PASS
```

浏览器核对：羁绊页 2 个页签、3 个心形、9 行信息、对话文本/颜色 span 正确；点击心形 aria-pressed/提示显隐、
聊天显示/隐藏、SSR 未解锁提示、礼物面板打开 14 张礼物卡/关闭/滚动锁、Spine ready 后画布与 spine-on 在
后续 Preact 重渲染后仍保留，无控制台错误。

## 后续

- Phase P4：游玩页（HUD/日志行卡/选项/继续/结算）组件化，最后迁移（SimpleBar 协同）；
- AppShell 收敛主页/世界/弹窗。
