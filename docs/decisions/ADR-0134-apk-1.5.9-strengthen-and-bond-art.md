# ADR-0134：按 1.5.9 对接灵魂强化 / 灵魂羁绊美术

- 状态：已接受
- 日期：2026-12-20
- 关联：`web/app/ui/strengthen-screen.js`、`web/app/ui/bond-screen.js`、`web/index.html`、`web/style.css`、`docs/LATEST-APK-1.5.9-REVERSE.md`
- 相关：ADR-0073/0076/0093/0094（强化与羁绊的旧版行为/组件/美术）、ADR-0133（1.5.9 核心机制对接）

## 背景

用户反馈灵魂强化、灵魂羁绊当前页面「设计太丑」，要求按 1.5.9 报告重新对接，美术贴合 1.5.9。报告已确认 1.5.9 的经验公式、升级加点、结算 `unExperience` 入账与网页一致；美术仍主要使用 0.1.0 贴图，且页面是通用深色卡片 + 文字按钮，与 1.5.9 的紫金星盘/角色场景差距明显。

1.5.9 的 UI 贴图并不在 `unpacked/assets` 的独立文件里，而在 `assets/bin/Data/data.unity3d` 的 `data.unity3d` bundle 中；`Texture2D` 的生成 typetree 比 2020.3.22 模板多出尾部字段，直接 `read()` 会报 `Expected to read 168 bytes, but only read 140 bytes`。本次按实际字节布局解析 `m_Name/Width/Height/Format/StreamData`，从 bundle 内 `.resS` 流取图，成功导出 259 张 Texture2D，并按 Sprite 的 `m_RD.textureRect` 从图集裁出 344 个 Sprite；`level1` 场景中同时存在 `Experience` 与 `FriendShip` 两棵页面树，可直接读取 RectTransform/Image/Text 位置。产物只保存在 `_staging/isekai-official-1.5.9-reverse/textures159`、`sprites159` 与 `_tmp/159-scene`，不入库。

## 决策

### 1. 灵魂强化页：按 ExperienceUI 重排

- 顶部使用 1.5.9 `JiyuanTips.png` 标题图、`ReturnUpBtn.png` 返回图标、`UnderLine.png` 分隔线；灵元与可用属性点用 `usedAttBg.png` 紫色胶囊，保留 `#st-unexp/#st-points/#st-level/#st-progress/#st-reset` 全部 id。
- 中央星盘使用 `BodyIm.png` 打坐人形 + `Garde.png` 等级圆徽 + `Power/Wisdom/Physique/Family.png` 四个 185×182 原版圆徽：智慧/体质在上、力量/家境在下、等级徽在下方中央；四个圆徽仍由 `#st-attrs .attr-row` 承载，`button[data-f]` 与 `.attr-plus`（600ms/40ms 长按、浮动）不变。
- 进度条改 `ProgressBarBg.png` / `ProgressBar.png`，保留原生 `<progress id="st-progress-bar">`，因此 `value/max` 契约、经验球飞行终点与 e2e 断言不变。重置提示仍为 `#st-reset-tip`。
- 底部升级/重置按钮使用 1.5.9 `UndateExpUi_1.png` 与 `UndateExpUi_3.png`（无广告版，避免使用带广告播放角标的 `_2` 误导）；文字只读屏/无 Preact 回退保留。
- 机缘/经验雨仍只作网页自己的调试/旧版机制：`#award-panel` 保持隐藏、ID 和 `award-stage` 逐球动画/飞行逻辑不变，只在外观上做成覆盖层。

### 2. 灵魂羁绊页：按 FriendShip 场景重排

- 顶部使用 1.5.9 `FriendsShipGold.png` 标题、`ReturnUpBtn.png` 返回、`UnderLine.png`；角色切换从文字条改成角色圆徽 `BaiLuozhu_SRGrode.png` / `BaiLuozhu_SSRGrode.png`，SSR 未解锁时显示 `LockRole.png` 灰头像；仍用 `#bd-tab-sr/#bd-tab-ssr` 和 `.bond-tab`，文本留在无障碍标签/title/回退中。
- 左侧立绘舞台使用 1.5.9 `RoleShadow.png`，不再强行铺旧 `RoleContentBg` 大背景；Spine 仍走原 `#bd-stage` 与 `SpineView`（0.1.0 的骨架/待机/聊天/送礼动画没有替换，以免破坏动画与适配断言）。静态兜底改为 1.5.9 的 `BaiLuozhu_SRP.png`。
- 右侧信息卡改用 1.5.9 紫金玻璃面板 + `RoleContentBg.png` 渐变层；角色名用 `BaiName.png`，心形里程碑改成 1.5.9 `Level5/15/20.png`（达到后 5/20 换金色发光版本 `Level5Gold/Level20Gold.png`，15 用光晕近似），原有点击/`aria-pressed`/等级阈值 `[5,15,20]` 不变。
- 聊天/送礼按钮改用 `TalkBtn.png` / `GiftSendBtn.png`；14 个礼物图标换为 1.5.9 裁出的图标（`item_9..14` 按新名称「鹅梨帐中香/比武函/芃羽花/灵兽元丹/星茸花瓣/捆仙绳」对应）。底部 7×2 礼物弹层布局、拖拽阈值、关闭/滚动锁、`#bd-gifts .gift-card` 契约不变。

### 3. 机制与范围边界

- 按 1.5.9 报告核对后，**不改** `Meta.upgradeOnce`、`Meta.addPoint`、`Meta.resetPoints`、`Meta.sendGift` 与核心经验公式；`while` 在实际余额下与 1.5.9 的「每次最多升一级」等价，保持 dig​est 不变。
- 不新增广告三倍、广告重置、机缘服务器参数；这些仍只在 ADR-0133 的差异清单中记录。强化页使用 `UndateExpUi_3`（无广告角标）而不是 `_2`。
- **资源仍不入库**：本 ADR 只提交 HTML/JS/CSS/文档/版本号；1.5.9 新贴图放在本地 `web/assets/l159/`（独立命名空间），不改写 `resource-manifest.json` 已登记的 0.1.0 资源文件（旧文件已恢复为 manifest 摘要，`restore_assets.py --verify` 通过）。部署时必须把 `web/assets/l159/` 一并复制到静态根，否则线上/干净 clone 虽能打开页面，但新的图片按钮、徽章和心形会缺图；先同步 `l159` 素材再刷新，不能依赖旧 manifest 的 0.1.0 图替代。

## 验证

- `node tools/test_restoration_strengthen.mjs` → PASS（长按、经验雨、飞行/吸收、重置提示）
- `node tools/test_restoration_bond_ui.mjs` → PASS（聊天/切换/礼物拖拽/面板 65% 线）
- `node tools/e2e_meta.mjs` → PASS
- `node tools/test_restoration_m3.mjs` → PASS
- `node tools/test_restoration_audio_triggers.mjs` → PASS
- `python tools/test_m4_ui.py` → PASS
- `node tools/test_screen_adaptation.mjs` → **202/202 PASS**（桌面一屏、移动立绘高度、安全区）
- 截图人工核对：桌面 1440×900 强化/羁绊、手机 390×844 强化/羁绊、以及礼物弹层。

## 已知限制

- 1.5.9 的 `bailuozu` / `bailuozhu_dian` 新 Spine 图集与骨架没有移植；当前仍使用原 0.1.0 骨架/动画。立绘舞台背景与角色选择、信息卡、礼物图标已换 1.5.9。
- 新素材未上传 relay，资源恢复链仍只认识旧 manifest；仓库 clone/CI 缺 `web/assets/l159/` 时不能完整显示本次美术，线上部署同样需要额外同步素材。后续若要进 CI/relay，须先把 `web/assets/l159/` 上传并按 ADR-0080 的约定重建 manifest。
- 旧 `ui_textures.py` 的 157 张映射保持原样未扩展；本次新增文件以 `docs/LATEST-APK-1.5.9-REVERSE.md §8` 的说明和本地 `web/assets/l159/` 为准。
