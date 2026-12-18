# 原版 UI 规格提取（level0 → 网页 M4）

> 本文件由 `tools/ui_spec.py` 从 `tools/unity_scene.py` 的场景 JSON 自动生成，勿手改表格式内容。
> 生成命令：`python tools/ui_spec.py --scene-json _tmp/scene-full.json --out docs/UI-SPEC.md`

## 1. 参考分辨率与坐标换算

- CanvasScaler：**1080×1920**（来源：CanvasScaler），页面坐标原点 = 屏幕中心，x→右、y→上；
  CSS 换算：`left% = (x + W/2) / W`、`top% = (H/2 - y) / H`。
- 场景节点 355 个；下表 CSS 中心/尺寸按 1080×1920 参考分辨率换算，网页在 `#app` 竖屏容器内按相对比例实现。
- 坐标来自原版 `level0` 场景；网页保留相同对象语义（按钮/标题/卡片/图标），布局用响应式百分比 + 贴图背景近似。

## 2. 页面规格表

### 全局背景（UpdateBg）

`Canvas/BackGround`

| 对象 | CSS 中心 (left/top) | 尺寸 | 组件（Image.sprite / Text） | 状态 |
|---|---|---|---|---|
| `BackGround` | 50.00% / 50.00% | 1080×1920 | Image:UpdateBg |  |

### 加载页 LoadingPage

`Canvas/SafeArea/Pages/LoadingPage`

| 对象 | CSS 中心 (left/top) | 尺寸 | 组件（Image.sprite / Text） | 状态 |
|---|---|---|---|---|
| `LoadingPage` | 50.00% / 50.00% | 1080×1920 | LoadingPage | inactive |
| `LoadingBackground` | 50.00% / 50.00% | 1080×1920 | Image:UpdateBg | inactive |
| `LoadingLogo` | 49.26% / 25.42% | 700×800 | Image:Game_logo |  |
| `Loding` | 50.00% / 88.28% | 1080×150 | - | container |
| `└ Slider` | 50.00% / 88.28% | 935×44 | Slider |  |
| `└ └ Background` | 50.00% / 88.28% | 935×22 | Image:ProgressBarBg |  |
| `└ └ Fill Area` | 50.00% / 88.28% | 905×22 | - | container |
| `└ └ Handle Slide Area` | 50.00% / 88.28% | 915×44 | - | container |
| `LoadingStatus` | 50.00% / 82.59% | 944×133.4 | Text:"事件库更新中\n（请勿频繁更新，如有异常请退出后重新更新）" 42px rgba(1,1,1,1) |  |

### 健康游戏提示 AdvicePage

`Canvas/SafeArea/Pages/AdvicePage`

| 对象 | CSS 中心 (left/top) | 尺寸 | 组件（Image.sprite / Text） | 状态 |
|---|---|---|---|---|
| `AdvicePage` | 50.00% / 50.00% | 1080×1920 | AdvicePage | inactive |
| `AdviceImage` | 50.37% / 36.20% | 700×4000 | Image:健康游戏文案 |  |

### 主菜单 StartPage

`Canvas/SafeArea/Pages/StartPage`

| 对象 | CSS 中心 (left/top) | 尺寸 | 组件（Image.sprite / Text） | 状态 |
|---|---|---|---|---|
| `StartPage` | 50.00% / 50.00% | 1080×1920 | MenuController<br>WorldSelectController |  |
| `Title` | 50.00% / 21.45% | 1080×823.5 | Image:Game_logo |  |
| `Access` | 50.00% / 65.62% | 607.5×112.5 | Image:InterGame<br>Button<br>MenuActionButton |  |
| `SoulStrengthen` | 50.00% / 73.44% | 607.5×112.5 | Image:Experience<br>Button<br>MenuActionButton |  |
| `SoulBond` | 50.00% / 81.25% | 607.5×112.5 | Image:FriendShip<br>Button<br>MenuActionButton |  |
| `Gift` | 10.28% / 85.62% | 192×162 | Image:GiftBtn<br>Button<br>MenuActionButton |  |
| `AgeTips` | 5.49% / 94.77% | 88.5×111 | Image:12+<br>Button |  |
| `Sound` | 91.94% / 95.47% | 84×84 | Image:d3133177-6c40-4294-8b19-866f163cce4f<br>Button<br>MenuActionButton |  |
| `SoulStrengthenPage` | 50.00% / 50.00% | 1080×1920 | Image:- rgba(0,0,0,0)<br>SoulStrengthenController | inactive |
| `SoulBondPage` | 50.00% / 50.00% | 1080×1920 | Image:- rgba(0,0,0,0.75) | inactive |
| `GiftPage` | 50.00% / 50.00% | 1080×1920 | Image:- rgba(0,0,0,0)<br>GiftCodeController | inactive |
| `AgeTipsPanel` | 50.00% / 50.00% | 1080×1920 | Image:- rgba(0,0,0,0.75) | inactive |
| `Version` | 50.00% / 96.88% | 300×40 | Text:"v1.6.0" 24px rgba(1,1,1,0.75) |  |
| `logo2` | 50.00% / 47.40% | 800×443.3 | Image:Tip_1 |  |
| `WorldSelectPanel` | 50.00% / 50.00% | 1080×1920 | - | inactive |

### 世界选择 WorldSelectPanel

`Canvas/SafeArea/Pages/StartPage/WorldSelectPanel`

| 对象 | CSS 中心 (left/top) | 尺寸 | 组件（Image.sprite / Text） | 状态 |
|---|---|---|---|---|
| `WorldSelectPanel` | 50.00% / 50.00% | 1080×1920 | - | inactive |
| `Dim` | 50.00% / 50.00% | 1080×1920 | Image:MohuBg |  |
| `Panel` | 50.00% / 50.00% | 873×1254 | Image:ChoseWorldBg |  |
| `└ Magic` | 68.19% / 40.16% | 330×387 | Image:choseWorld_Mohuan<br>Button |  |
| `└ Xiuxian` | 31.81% / 40.16% | 330×387 | Image:choseWorld_Xiuxian<br>Button |  |
| `└ Random` | 68.19% / 63.83% | 330×387 | Image:choseWorld_Random<br>Button |  |
| `└ City` | 31.53% / 63.72% | 324×382.5 | Image:PleaseWait_1<br>Button |  |
| `└ Back` | 15.60% / 20.73% | 73.5×69 | Image:ReturnUpBtn<br>Button |  |

### 灵魂强化 SoulStrengthenPage

`Canvas/SafeArea/Pages/StartPage/SoulStrengthenPage`

| 对象 | CSS 中心 (left/top) | 尺寸 | 组件（Image.sprite / Text） | 状态 |
|---|---|---|---|---|
| `SoulStrengthenPage` | 50.00% / 50.00% | 1080×1920 | Image:- rgba(0,0,0,0)<br>SoulStrengthenController | inactive |
| `Background` | 50.00% / 50.00% | 1080×1920 | Image:UpdateBg |  |
| `Title` | 50.00% / 8.44% | 1080×324 | - | container |
| `└ UpBg` | 50.00% / 8.44% | 1080×324 | Image:TitleBgNoLine |  |
| `└ ReturnUpBtn` | 7.57% / 13.36% | 73.5×69 | Image:ReturnUpBtn<br>Button |  |
| `└ UsedAttribute` | 50.00% / 19.60% | 1080×105 | - | container |
| `└ └ UsedAttBg` | 50.00% / 20.38% | 459×70.5 | Image:usedAttBg |  |
| `└ └ Text` | 50.00% / 20.38% | 301.5×75 | Text:"可用属性点：0" 42px rgba(0,0,0,1) |  |
| `└ UnusedExperience` | 50.00% / 13.36% | 1080×90 | Text:"灵元：0" 42px rgba(1,1,1,1) |  |
| `└ └ FlyStart` | 50.00% / 13.36% | 15×15 | - | container |
| `└ TitleUnderLine` | 50.00% / 16.88% | 823.5×24 | Image:UnderLine |  |
| `ProgressBarAndText` | 50.00% / 79.30% | 1080×255 | - | container |
| `└ ResetText` | 83.68% / 82.58% | 232.5×111 | - | container |
| `└ └ Text` | 83.68% / 84.02% | 232.5×55.5 | Text:"每天回复一点" 36px rgba(1,1,1,1) |  |
| `└ └ Image` | 83.68% / 81.13% | 232.5×55.5 | Image:ResetAttTxtBg |  |
| `└ ProgressBar` | 50.00% / 77.42% | 1000.5×33 | Image:ProgressBarBg<br>Slider |  |
| `└ └ ProgressIm` | 3.68% / 78.28% | 0×0 | Image:ProgressBar |  |
| `└ └ ShowText` | 50.00% / 77.42% | 1000.5×33 | Text:"0/100" 42px rgba(1,1,1,1) |  |
| `└ └ FlyEnd` | 50.00% / 77.42% | 15×15 | - | container |
| `BodyAndAttribute` | 50.00% / 45.31% | 1080×1050 | - | container |
| `└ BodyImAndAni` | 51.11% / 53.83% | 1056×723 | - | container |
| `└ └ InstantiateAni` | 51.11% / 53.83% | 1056×723 | - | container |
| `└ └ BodyIm` | 51.11% / 53.83% | 910.5×751.5 | Image:BodyIm |  |
| `└ └ Garde` | 51.11% / 53.83% | 259.5×264 | Image:Garde |  |
| `└ └ BodyUnder` | 51.11% / 68.83% | 861×337.5 | Image:BodyUnder |  |
| `└ └ AbsorbPoint` | 51.11% / 68.83% | 861×337.5 | - | container |
| `└ PowerButton` | 13.89% / 43.28% | 252×252 | Image:Power<br>Button |  |
| `└ └ Text` | 13.89% / 41.99% | 252×67.5 | Text:"0" 42px rgba(1,1,1,1) |  |
| `└ WisdomButton` | 32.64% / 28.44% | 252×252 | Image:Wisdom<br>Button |  |
| `└ └ Text` | 32.64% / 27.15% | 252×67.5 | Text:"0" 42px rgba(1,1,1,1) |  |
| `└ PhysiqueButton` | 67.36% / 30.00% | 252×252 | Image:Physique<br>Button |  |
| `└ └ Text` | 67.36% / 28.71% | 252×67.5 | Text:"0" 42px rgba(1,1,1,1) |  |
| `└ FamilyButton` | 86.11% / 44.84% | 252×252 | Image:Family<br>Button |  |
| `└ └ Text` | 86.11% / 43.55% | 252×67.5 | Text:"0" 42px rgba(1,1,1,1) |  |
| `UnderButton` | 50.00% / 91.41% | 1080×150 | - | container |
| `└ ResetExperience` | 73.61% / 91.41% | 469.5×147 | Image:UndateExpUi_2<br>Button |  |
| `└ UpgradeExpBtn` | 26.39% / 91.41% | 469.5×147 | Image:UndateExpUi_1<br>ButtonLongPress |  |
| `Award` | 50.00% / 50.00% | 1080×1920 | - | container |
| `└ StartPositionLift` | -40.97% / 53.91% | 15×15 | - | container |
| `└ StartPositionRight` | 142.36% / 53.91% | 15×15 | - | container |
| `└ EndPositionLift` | -27.08% / 71.88% | 15×15 | - | container |
| `└ EndPositionRight` | 127.08% / 71.88% | 15×15 | - | container |
| `└ CurvePosition` | 50.00% / 50.00% | 15×15 | - | container |
| `└ AwardWhite` | 50.00% / 50.00% | 252×252 | Image:- rgba(1,1,1,0)<br>Button<br>AwardExpBezierObj | inactive |
| `└ └ JiyuanTextIm` | 50.00% / 51.56% | 96×66 | Image:JiyuanTextW |  |
| `└ └ AwardImage` | 50.00% / 50.00% | 277.5×276 | Image:Waward<br>AwardPulse |  |
| `└ └ Text` | 50.00% / 49.22% | 200×60 | Text:"100" 36px rgba(0,0,0,1) |  |
| `└ AwardGold` | 50.00% / 50.00% | 252×252 | Image:- rgba(1,1,1,0)<br>Button<br>AwardExpBezierObj | inactive |
| `└ └ JiyuanTextIm` | 50.00% / 51.56% | 96×66 | Image:JiyuanTextG |  |
| `└ └ AwardImage` | 50.00% / 50.00% | 277.5×276 | Image:Gaward<br>AwardPulse |  |
| `└ └ Text` | 50.00% / 49.22% | 200×60 | Text:"100" 36px rgba(0,0,0,1) |  |
| `FlyCurve` | 50.00% / 50.00% | 15×15 | - | container |
| `FlyTemplate` | 50.00% / 50.00% | 150×150 | Image:exp_ball<br>ExperienceBezierObj<br>ExpBallTrail | inactive |

### 灵魂羁绊 SoulBondPage（场景为占位，运行期动态构建）

`Canvas/SafeArea/Pages/StartPage/SoulBondPage`

| 对象 | CSS 中心 (left/top) | 尺寸 | 组件（Image.sprite / Text） | 状态 |
|---|---|---|---|---|
| `SoulBondPage` | 50.00% / 50.00% | 1080×1920 | Image:- rgba(0,0,0,0.75) | inactive |
| `Background` | 50.00% / 50.00% | 1080×1920 | Image:- rgba(0.04,0.05,0.08,1) |  |
| `Label` | 50.00% / 50.00% | 800×100 | Text:"灵魂羁绊\n功能待补" 42px rgba(1,1,1,1) |  |
| `Close` | 88.89% / 4.17% | 160×80 | Image:- rgba(0.2,0.2,0.2,0.95)<br>Button<br>ClosePanelButton |  |
| `└ Text` | 88.89% / 4.17% | 160×80 | Text:"关闭" 30px rgba(1,1,1,1) |  |

### 礼包码 GiftPage

`Canvas/SafeArea/Pages/StartPage/GiftPage`

| 对象 | CSS 中心 (left/top) | 尺寸 | 组件（Image.sprite / Text） | 状态 |
|---|---|---|---|---|
| `GiftPage` | 50.00% / 50.00% | 1080×1920 | Image:- rgba(0,0,0,0)<br>GiftCodeController | inactive |
| `Background` | 50.00% / 50.00% | 1080×1920 | Image:dcd1b1fe-25a7-4547-a5a9-dc16e27e40d1 |  |
| `GiftBg` | 50.00% / 50.00% | 967.5×634.5 | Image:ActivationBg |  |
| `└ TitleTips` | 50.00% / 41.41% | 540×90 | Text:"请输入您的礼包激活码：" 42px rgba(1,1,1,1) |  |
| `└ InputField` | 50.00% / 53.91% | 703.5×121.5 | Image:InputTextBg<br>InputField |  |
| `└ └ Text` | 50.00% / 53.91% | 655.5×121.5 | Text:"" 42px rgba(1,1,1,1) |  |
| `└ └ Placeholder` | 50.00% / 53.91% | 655.5×121.5 | Text:"请输入激活码" 42px rgba(1,1,1,0.5) |  |
| `└ YesBtn` | 50.00% / 64.30% | 450×115.5 | Image:GiftYesBtn<br>Button |  |
| `└ CloseBtn` | 87.85% / 37.38% | 60×60 | Image:XXX<br>Button<br>ClosePanelButton |  |
| `Tips` | 50.00% / 88.28% | 750×75 | Text:"提示信息" 42px rgba(1,1,1,1) |  |
| `EndPos` | 50.00% / 78.12% | 450×150 | - | container |
| `└ Text` | 50.00% / 78.12% | 450×150 | Text:"" 42px rgba(1,1,1,1) |  |

### 适龄提示 AgeTipsPanel

`Canvas/SafeArea/Pages/StartPage/AgeTipsPanel`

| 对象 | CSS 中心 (left/top) | 尺寸 | 组件（Image.sprite / Text） | 状态 |
|---|---|---|---|---|
| `AgeTipsPanel` | 50.00% / 50.00% | 1080×1920 | Image:- rgba(0,0,0,0.75) | inactive |
| `Label` | 50.00% / 50.00% | 800×100 | Text:"适龄提示\n功能待补" 42px rgba(1,1,1,1) |  |
| `Close` | 88.89% / 4.17% | 160×80 | Image:- rgba(0.2,0.2,0.2,0.95)<br>Button<br>ClosePanelButton |  |
| `└ Text` | 88.89% / 4.17% | 160×80 | Text:"关闭" 30px rgba(1,1,1,1) |  |

### 天赋选择 TalentPage

`Canvas/SafeArea/Pages/TalentPage`

| 对象 | CSS 中心 (left/top) | 尺寸 | 组件（Image.sprite / Text） | 状态 |
|---|---|---|---|---|
| `TalentPage` | 50.00% / 50.00% | 1080×1920 | TalentController | inactive |
| `Background` | 50.00% / 50.00% | 1080×1920 | Image:UpdateBg |  |
| `Title` | 50.00% / 10.16% | 900×324 | Image:Talent_title |  |
| `Back` | 7.41% / 6.25% | 73.5×69 | Image:ReturnUpBtn<br>Button |  |
| `ListArea` | 50.00% / 50.78% | 960×1170 | Image:- rgba(1,1,1,0)<br>RectMask2D<br>ScrollRect |  |
| `└ Content` | 50.00% / 20.83% | 960×20 | VerticalLayoutGroup<br>ContentSizeFitter |  |
| `└ └ TalentItem` | 5.56% / 21.35% | 0×120 | LayoutElement<br>Image:- rgba(1,1,1,0)<br>Button | inactive |
| `Reroll` | 73.28% / 88.71% | 470×102 | Image:Talent_btn<br>Button |  |
| `└ Shua` | 66.61% / 88.71% | 43.5×43.5 | Image:Shua |  |
| `└ Xin` | 70.41% / 88.71% | 43.5×43.5 | Image:Xin |  |
| `└ Tian` | 75.50% / 88.71% | 43.5×43.5 | Image:Tian |  |
| `└ Fu` | 79.94% / 88.71% | 43.5×43.5 | Image:Fu |  |
| `Submit` | 49.81% / 95.26% | 393×102 | Image:isAttribute<br>Button |  |
| `HaveAllTalent` | 28.23% / 88.71% | 470×102 | Image:HaveAllTalent_is |  |

### 属性分配 PropertyPage

`Canvas/SafeArea/Pages/PropertyPage`

| 对象 | CSS 中心 (left/top) | 尺寸 | 组件（Image.sprite / Text） | 状态 |
|---|---|---|---|---|
| `PropertyPage` | 50.00% / 50.00% | 1080×1920 | PropertyController |  |
| `Background` | 50.00% / 50.00% | 1080×1920 | Image:UpdateBg |  |
| `Title` | 50.00% / 7.81% | 1080×300 | - | container |
| `└ TitleIm` | 50.00% / 7.81% | 639×181.5 | Image:Attribute_title |  |
| `└ Back` | 8.40% / 7.81% | 73.5×69 | Image:ReturnUpBtn<br>Button |  |
| `Attribute` | 50.00% / 39.45% | 1080×915 | - | container |
| `└ AttributeBg` | 50.00% / 39.45% | 811.5×900 | Image:AttributeBg |  |
| `└ └ CanAttribute` | 50.00% / 20.70% | 811.5×180 | - | container |
| `└ └ └ Im_lift` | 34.93% / 20.90% | 360×120 | - | container |
| `└ └ └ Im_right` | 68.26% / 20.90% | 360×120 | - | container |
| `└ └ Attribute` | 50.00% / 44.14% | 811.5×720 | - | container |
| `└ └ └ Icon_power` | 50.00% / 31.80% | 720×120 | - | container |
| `└ └ └ Icon_wit` | 50.00% / 40.16% | 720×120 | - | container |
| `└ └ └ Icon_magic` | 50.00% / 48.52% | 720×120 | - | container |
| `└ └ └ Icon_fam` | 50.00% / 56.88% | 720×120 | - | container |
| `Mask` | 50.00% / 76.22% | 1080×396.84 | - | container |
| `└ TalentList` | 50.00% / 76.22% | 1080×396.84 | Image:- rgba(1,1,1,0)<br>ScrollRect |  |
| `└ └ Viewport` | 50.00% / 76.22% | 1080×396.84 | RectMask2D |  |
| `└ └ └ Content` | 50.00% / 65.89% | 1080×0 | VerticalLayoutGroup<br>ContentSizeFitter |  |
| `IntoLife` | 50.00% / 93.28% | 1080×258 | - | container |
| `└ IntoLifeBtn` | 50.00% / 92.93% | 646.5×121.5 | Image:IntoLife<br>Button |  |
| `PropertyLayout3` | 50.00% / 50.00% | 1080×1920 | - | container |

### 游玩 PlayingPage（世界根 + 内容容器）

`Canvas/SafeArea/Pages/PlayingPage`

| 对象 | CSS 中心 (left/top) | 尺寸 | 组件（Image.sprite / Text） | 状态 |
|---|---|---|---|---|
| `PlayingPage` | 50.00% / 50.00% | 1080×1920 | PlayingController | inactive |
| `FantasyWorld` | 50.00% / 50.00% | 1080×1920 | Button |  |
| `└ Background` | 50.00% / 50.00% | 1080×1920 | Image:fantasy_bg |  |
| `└ Title` | 50.00% / 10.00% | 1080×384 | Image:fantBg<br>GridLayoutGroup |  |
| `└ Content` | 50.00% / 60.16% | 1080×1530 | - | container |
| `XiuxianPage` | 50.00% / 50.00% | 1080×1920 | Button | inactive |
| `└ Background` | 50.00% / 50.00% | 1080×1920 | Image:XiuxianBg |  |
| `└ Cloud` | 50.00% / 20.20% | 1444.5×685.5 | Image:cloud |  |
| `└ Title` | 50.00% / 10.51% | 1080×403.5 | Image:titlebg<br>GridLayoutGroup |  |
| `└ Content` | 50.00% / 59.38% | 1080×1560 | - | container |
| `CityPage` | 50.00% / 50.00% | 1080×1920 | Button | inactive |
| `└ Background` | 50.00% / 50.00% | 1080×1920 | Image:city_bg |  |
| `└ Title` | 50.00% / 8.59% | 1080×330 | GridLayoutGroup |  |
| `└ Content` | 50.00% / 58.59% | 1080×1590 | - | container |
| `└ TitleBg` | 50.00% / 9.06% | 1080×348 | Image:titlebg |  |
| `PlayingWorldsLayout4` | 50.00% / 50.00% | 1080×1920 | - | container |

### 游玩模板（MsgRow / MsgChoice / EndView）

`PlayingPage` 下三个世界页共用以下模板；网页实现为 `#log .event-row`、`.choices.in-row`、`#screen-death`。

#### `FantasyWorld/Content/ScrollView`

| 对象 | CSS 中心 (left/top) | 尺寸 | 组件 | 状态 |
|---|---|---|---|---|
| `ScrollView` | 50.00% / 58.98% | 972×1425 | Image:fantasy_content<br>ScrollRect |  |
| `· Viewport` | 49.07% / 58.98% | 857×1275 | RectMask2D |  |
| `· · Content` | 49.07% / 58.98% | 857×1275 | VerticalLayoutGroup<br>ContentSizeFitter |  |
| `· · · MsgRow` | 49.07% / 25.78% | 857×0 | Image:conmitbg<br>VerticalLayoutGroup | inactive |
| `· · · · Text` | 49.07% / 25.78% | 857×0 | HorizontalLayoutGroup |  |
| `· · · MsgChoice` | 49.07% / 25.78% | 857×0 | Image:conmitbg<br>VerticalLayoutGroup | inactive |
| `· · · · Text` | 49.07% / 25.78% | 857×0 | HorizontalLayoutGroup |  |
| `· · · · Ctrl` | 49.07% / 25.78% | 857×0 | HorizontalLayoutGroup |  |
| `· · · · Clicked_Text` | 49.07% / 25.78% | 857×0 | HorizontalLayoutGroup | inactive |

#### `FantasyWorld/Content/ScrollView/Viewport/Content/MsgRow`

| 对象 | CSS 中心 (left/top) | 尺寸 | 组件 | 状态 |
|---|---|---|---|---|
| `· · Title` | 49.07% / 25.78% | 142.5×0 | Text:"" 36px rgba(0.45,0.32,0.17,1) |  |
| `· · Content` | 49.07% / 25.78% | 682.5×0 | Text:"" 36px rgba(0.45,0.32,0.17,1)<br>ContentSizeFitter |  |

#### `FantasyWorld/Content/ScrollView/Viewport/Content/MsgChoice`

| 对象 | CSS 中心 (left/top) | 尺寸 | 组件 | 状态 |
|---|---|---|---|---|
| `· · Title` | 49.07% / 25.78% | 142.5×0 | Text:"" 36px rgba(0.45,0.32,0.17,1) |  |
| `· · Content` | 49.07% / 25.78% | 682.5×0 | Text:"" 36px rgba(0.45,0.32,0.17,1)<br>ContentSizeFitter |  |
| `· · Yes_Btn` | 49.07% / 25.78% | 304.5×102 | Image:click_btn<br>Button |  |
| `· · · Text` | 49.07% / 25.78% | 304.5×102 | Text:"" 42px rgba(1,1,1,1)<br>Outline |  |
| `· · No_Btn` | 49.07% / 25.78% | 304.5×102 | Image:click_btn<br>Button |  |
| `· · · Text` | 49.07% / 25.78% | 304.5×102 | Text:"" 42px rgba(1,1,1,1)<br>Outline |  |
| `· · Text` | 49.07% / 25.78% | 691.5×45 | Text:"" 33px rgba(0.45,0.32,0.17,1)<br>ContentSizeFitter |  |

#### `FantasyWorld/Content/EndView`

| 对象 | CSS 中心 (left/top) | 尺寸 | 组件 | 状态 |
|---|---|---|---|---|
| `EndView` | 50.00% / 94.14% | 1080×225 | HorizontalLayoutGroup | inactive |
| `· Btn_1` | 0.00% / 88.28% | 402×127.5 | Image:end_btn<br>Button |  |
| `· · Text` | 0.00% / 88.28% | 402×127.5 | Text:"分享人生" 48px rgba(1,1,1,1)<br>Outline |  |
| `· Btn_2` | 0.00% / 88.28% | 402×127.5 | Image:end_btn<br>Button |  |
| `· · Text` | 0.00% / 88.28% | 402×127.5 | Text:"重入轮回" 48px rgba(1,1,1,1)<br>Outline |  |

## 3. 非空文案清单

| 页面 | 对象路径 | 文案 | 字号 | 颜色 rgba |
|---|---|---|---|---|
| LoadingPage | `LoadingPage/LoadingStatus` | 事件库更新中<br>（请勿频繁更新，如有异常请退出后重新更新） | 42 | 1,1,1,1 |
| StartPage | `StartPage/SoulStrengthenPage/Title/UsedAttribute/Text` | 可用属性点：0 | 42 | 0,0,0,1 |
| StartPage | `StartPage/SoulStrengthenPage/Title/UnusedExperience` | 灵元：0 | 42 | 1,1,1,1 |
| StartPage | `StartPage/SoulStrengthenPage/ProgressBarAndText/ResetText/Text` | 每天回复一点 | 36 | 1,1,1,1 |
| StartPage | `StartPage/SoulStrengthenPage/ProgressBarAndText/ResetText/Image/Text` | 重置次数：1/1 | 36 | 1,1,1,1 |
| StartPage | `StartPage/SoulStrengthenPage/ProgressBarAndText/ProgressBar/ShowText` | 0/100 | 42 | 1,1,1,1 |
| StartPage | `StartPage/SoulStrengthenPage/BodyAndAttribute/BodyImAndAni/Garde/Text` | 0 | 42 | 0,0,0,1 |
| StartPage | `StartPage/SoulStrengthenPage/BodyAndAttribute/PowerButton/Text` | 0 | 42 | 1,1,1,1 |
| StartPage | `StartPage/SoulStrengthenPage/BodyAndAttribute/WisdomButton/Text` | 0 | 42 | 1,1,1,1 |
| StartPage | `StartPage/SoulStrengthenPage/BodyAndAttribute/PhysiqueButton/Text` | 0 | 42 | 1,1,1,1 |
| StartPage | `StartPage/SoulStrengthenPage/BodyAndAttribute/FamilyButton/Text` | 0 | 42 | 1,1,1,1 |
| StartPage | `StartPage/SoulStrengthenPage/Award/AwardWhite/Text` | 100 | 36 | 0,0,0,1 |
| StartPage | `StartPage/SoulStrengthenPage/Award/AwardGold/Text` | 100 | 36 | 0,0,0,1 |
| StartPage | `StartPage/SoulBondPage/Label` | 灵魂羁绊<br>功能待补 | 42 | 1,1,1,1 |
| StartPage | `StartPage/SoulBondPage/Close/Text` | 关闭 | 30 | 1,1,1,1 |
| StartPage | `StartPage/GiftPage/GiftBg/TitleTips` | 请输入您的礼包激活码： | 42 | 1,1,1,1 |
| StartPage | `StartPage/GiftPage/GiftBg/InputField/Placeholder` | 请输入激活码 | 42 | 1,1,1,0.5 |
| StartPage | `StartPage/GiftPage/Tips` | 提示信息 | 42 | 1,1,1,1 |
| StartPage | `StartPage/AgeTipsPanel/Label` | 适龄提示<br>功能待补 | 42 | 1,1,1,1 |
| StartPage | `StartPage/AgeTipsPanel/Close/Text` | 关闭 | 30 | 1,1,1,1 |
| StartPage | `StartPage/Version` | v1.6.0 | 24 | 1,1,1,0.75 |
| PropertyPage | `PropertyPage/Attribute/AttributeBg/CanAttribute/Im_lift/CanAttT` | 可用属性：20 | 44 | 1,1,1,1 |
| PropertyPage | `PropertyPage/Attribute/AttributeBg/Attribute/Icon_power/Im_right/NumBg/Num_Text/Text` | 0 | 48 | 1,1,1,1 |
| PropertyPage | `PropertyPage/Attribute/AttributeBg/Attribute/Icon_wit/Im_right/NumBg/Num_Text/Text` | 0 | 48 | 1,1,1,1 |
| PropertyPage | `PropertyPage/Attribute/AttributeBg/Attribute/Icon_magic/Im_right/NumBg/Num_Text/Text` | 0 | 48 | 1,1,1,1 |
| PropertyPage | `PropertyPage/Attribute/AttributeBg/Attribute/Icon_fam/Im_right/NumBg/Num_Text/Text` | 0 | 48 | 1,1,1,1 |
| PlayingPage | `PlayingPage/FantasyWorld/Title/str/Num` | 0 | 0 | 1,1,1,1 |
| PlayingPage | `PlayingPage/FantasyWorld/Title/wit/Num` | 0 | 0 | 1,1,1,1 |
| PlayingPage | `PlayingPage/FantasyWorld/Title/mag/Num` | 0 | 0 | 1,1,1,1 |
| PlayingPage | `PlayingPage/FantasyWorld/Title/fam/Num` | 0 | 0 | 1,1,1,1 |
| PlayingPage | `PlayingPage/FantasyWorld/Title/phy/Num` | 0 | 0 | 1,1,1,1 |
| PlayingPage | `PlayingPage/FantasyWorld/Title/lick/Num` | 0 | 0 | 1,1,1,1 |
| PlayingPage | `PlayingPage/FantasyWorld/Title/agi/Num` | 0 | 0 | 1,1,1,1 |
| PlayingPage | `PlayingPage/FantasyWorld/Title/charm/Num` | 0 | 0 | 1,1,1,1 |
| PlayingPage | `PlayingPage/FantasyWorld/Content/EndView/Btn_1/Text` | 分享人生 | 48 | 1,1,1,1 |
| PlayingPage | `PlayingPage/FantasyWorld/Content/EndView/Btn_2/Text` | 重入轮回 | 48 | 1,1,1,1 |
| PlayingPage | `PlayingPage/XiuxianPage/Title/str/Num` | 0 | 0 | 1,1,1,1 |
| PlayingPage | `PlayingPage/XiuxianPage/Title/wit/Num` | 0 | 0 | 1,1,1,1 |
| PlayingPage | `PlayingPage/XiuxianPage/Title/mag/Num` | 0 | 0 | 0.71,0.45,0.42,1 |
| PlayingPage | `PlayingPage/XiuxianPage/Title/fam/Num` | 0 | 0 | 0.71,0.45,0.42,1 |
| PlayingPage | `PlayingPage/XiuxianPage/Title/phy/Num` | 0 | 0 | 0.71,0.45,0.42,1 |
| PlayingPage | `PlayingPage/XiuxianPage/Title/lick/Num` | 0 | 0 | 0.71,0.45,0.42,1 |
| PlayingPage | `PlayingPage/XiuxianPage/Title/agi/Num` | 0 | 0 | 0.71,0.45,0.42,1 |
| PlayingPage | `PlayingPage/XiuxianPage/Title/charm/Num` | 0 | 0 | 0.71,0.45,0.42,1 |
| PlayingPage | `PlayingPage/CityPage/Title/str/Num` | 0 | 36 | 1,1,1,1 |
| PlayingPage | `PlayingPage/CityPage/Title/wit/Num` | 0 | 36 | 1,1,1,1 |
| PlayingPage | `PlayingPage/CityPage/Title/mag/Num` | 0 | 36 | 1,1,1,1 |
| PlayingPage | `PlayingPage/CityPage/Title/fam/Num` | 0 | 36 | 1,1,1,1 |
| PlayingPage | `PlayingPage/CityPage/Title/phy/Num` | 0 | 36 | 1,1,1,1 |
| PlayingPage | `PlayingPage/CityPage/Title/lick/Num` | 0 | 36 | 1,1,1,1 |
| PlayingPage | `PlayingPage/CityPage/Title/agi/Num` | 0 | 36 | 1,1,1,1 |
| PlayingPage | `PlayingPage/CityPage/Title/charm/Num` | 0 | 36 | 1,1,1,1 |

## 4. 场景贴图清单（Image.sprite）

共 105 个唯一贴图；原版文件位于 `assets/textures/<name>.png`（本地研究资源，不入库）。

| 贴图 | 尺寸 | 引用页面 |
|---|---|---|
| `12+` | 59×74 | StartPage |
| `ActivationBg` | 645×423 | StartPage |
| `Att_fam` | 104×68 | PropertyPage |
| `Att_magic` | 104×68 | PropertyPage |
| `Att_power` | 104×68 | PropertyPage |
| `Att_wit` | 104×68 | PropertyPage |
| `AttributeBg` | 541×608 | PropertyPage |
| `Attribute_title` | 426×121 | PropertyPage |
| `BodyIm` | 607×497 | StartPage |
| `BodyUnder` | 574×225 | StartPage |
| `Border_1` | 641×64 | TalentPage |
| `Border_3` | 641×64 | PropertyPage |
| `ChoseWorldBg` | 582×836 | StartPage |
| `Experience` | 405×75 | StartPage |
| `Family` | 185×183 | StartPage |
| `FriendShip` | 405×75 | StartPage |
| `Fu` | 29×29 | TalentPage |
| `Game_logo` | 720×549 | LoadingPage、StartPage |
| `Garde` | 173×176 | StartPage |
| `Gaward` | 185×184 | StartPage |
| `GiftBtn` | 128×128 | StartPage |
| `GiftYesBtn` | 300×77 | StartPage |
| `HaveAllTalent_is` | 330×68 | TalentPage |
| `InputTextBg` | 469×81 | StartPage |
| `InterGame` | 405×75 | StartPage |
| `IntoLife` | 431×81 | PropertyPage |
| `JiyuanTextG` | 63×42 | StartPage |
| `JiyuanTextW` | 64×44 | StartPage |
| `MohuBg` | 720×1280 | StartPage |
| `Physique` | 185×182 | StartPage |
| `PleaseWait_1` | 216×255 | StartPage |
| `Power` | 185×182 | StartPage |
| `ProgressBar` | 667×22 | LoadingPage、StartPage |
| `ProgressBarBg` | 673×28 | LoadingPage、StartPage |
| `RandomAttributeBtn` | 167×58 | PropertyPage |
| `ResetAttTxtBg` | 155×37 | StartPage |
| `ReturnUpBtn` | 49×46 | PropertyPage、StartPage、TalentPage |
| `Shua` | 28×29 | TalentPage |
| `Talent_btn` | 330×68 | TalentPage |
| `Talent_title` | 641×216 | TalentPage |
| `Tian` | 29×28 | TalentPage |
| `Tip_1` | 545×302 | StartPage |
| `TitleBgNoLine` | 720×152 | StartPage |
| `UndateExpUi_1` | 313×98 | StartPage |
| `UndateExpUi_2` | 313×98 | StartPage |
| `UnderLine` | 549×16 | StartPage |
| `UpdateBg` | 576×1024 | LoadingPage、PropertyPage、StartPage、TalentPage、全局背景 |
| `Waward` | 185×184 | StartPage |
| `Wisdom` | 185×182 | StartPage |
| `XXX` | 25×25 | StartPage |
| `Xin` | 29×29 | TalentPage |
| `XiuxianBg` | 576×1024 | PlayingPage |
| `absorb` | 850×850 | StartPage |
| `agi` | 155×66 | PlayingPage |
| `agim` | 157×64 | PlayingPage |
| `boxbgnobtn` | 512×77 | PlayingPage |
| `boxxiuxian` | 574×170 | PlayingPage |
| `btn_add_gold` | 40×40 | PropertyPage |
| `btn_min_gold` | 40×40 | PropertyPage |
| `c_box` | 601×161 | PlayingPage |
| `chare` | 157×64 | PlayingPage |
| `charm` | 155×66 | PlayingPage |
| `choseWorld_Mohuan` | 177×208 | StartPage |
| `choseWorld_Random` | 177×208 | StartPage |
| `choseWorld_Xiuxian` | 178×208 | StartPage |
| `city_bg` | 576×1024 | PlayingPage |
| `city_box` | 640×932 | PlayingPage |
| `city_button` | 195×62 | PlayingPage |
| `click_btn` | 203×68 | PlayingPage |
| `cloud` | 512×243 | PlayingPage |
| `conmitbg` | 595×148 | PlayingPage |
| `d3133177-6c40-4294-8b19-866f163cce4f` | 56×56 | StartPage |
| `dcd1b1fe-25a7-4547-a5a9-dc16e27e40d1` | 720×1280 | StartPage |
| `end_btn` | 268×85 | PlayingPage |
| `exp_ball` | 120×120 | StartPage |
| `fam` | 155×66 | PlayingPage |
| `fami` | 157×64 | PlayingPage |
| `fantBg` | 720×256 | PlayingPage |
| `fantasy_bg` | 576×1024 | PlayingPage |
| `fantasy_content` | 663×813 | PlayingPage |
| `icon_fam` | 68×67 | PropertyPage |
| `icon_phy` | 65×64 | PropertyPage |
| `icon_wit` | 70×73 | PropertyPage |
| `iocn_str` | 62×70 | PropertyPage |
| `isAttribute` | 262×68 | TalentPage |
| `lick` | 155×66 | PlayingPage |
| `lizi1` | 222×141 | PlayingPage |
| `lizi3` | 222×141 | PlayingPage |
| `lizi4` | 222×141 | PlayingPage |
| `luck` | 157×64 | PlayingPage |
| `mag` | 155×66 | PlayingPage |
| `magicpower` | 155×66 | PlayingPage |
| `noleizhi` | 157×64 | PlayingPage |
| `phyi` | 157×64 | PlayingPage |
| `quality` | 150×58 | PlayingPage |
| `returnlife` | 291×80 | PlayingPage |
| `sharelife` | 291×80 | PlayingPage |
| `str` | 155×66 | PlayingPage |
| `stre` | 157×64 | PlayingPage |
| `titlebg` | 720×269 | PlayingPage |
| `usedAttBg` | 306×47 | StartPage |
| `wit` | 155×66 | PlayingPage |
| `xiuxian_button` | 198×63 | PlayingPage |
| `xiuxian_content` | 640×932 | PlayingPage |
| `健康游戏文案` | 430×270 | AdvicePage |

### 4.1 动态贴图（代码/面板使用，不在 level0 Image 静态引用里）

- 羁绊：`TalkBtn`、`GiftBtn`、`ProgressHeart`、`LockRole`、`Level5`、`Level15`、`Level20`、`GivrGiftTips`、`BaiName`、`FriendsShipGold`、`FriendsShipGoldText`、`ProgressLineBg_Hor`、`ProgressLine_Hor`、`ProgressPoint_Hor`、`RoleContentBg`
- 礼包图标（`SoulBondController.gift_sprite`，VA 0xA927B4）：

| id | 礼物 | 贴图 | 尺寸 |
|---|---|---|---|
| 1 | 胭脂 | `YanZhi` | 64×64 |
| 2 | 玉壶 | `YuHu` | 64×64 |
| 3 | 天池雨露 | `TianChiYuLu` | 64×64 |
| 4 | 助灵丹 | `ZhuLingDan` | 64×64 |
| 5 | 修仙异闻录 | `XiuXianYiWenLu` | 64×64 |
| 6 | 固元丹 | `GuYuanDan` | 64×64 |
| 7 | 益气草 | `YiQiCao` | 64×64 |
| 8 | 聚灵散 | `JuLingSan` | 64×64 |
| 9 | 鹅梨帐中香 | `item_9` | 64×64 |
| 10 | 比武函 | `BiWuHan` | 64×128 |
| 11 | 芃羽花 | `item_11` | 64×64 |
| 12 | 神兽元丹 | `item_12` | 64×64 |
| 13 | 星茸花瓣 | `item_13` | 64×64 |
| 14 | 捆仙绳 | `item_14` | 128×64 |

## 5. M4 网页实现映射

| 屏幕 | 选择器 | 原版贴图接入方式 |
|---|---|---|
| 主菜单 | `#screen-home` | UpdateBg 背景 + Game_logo/InterGame/Experience/FriendShip/GiftBtn 菜单贴图 + 12+ 角标 + Sound 图标 |
| 世界选择 | `#screen-world` | ChoseWorldBg 面板 + choseWorld_Mohuan/Xiuxian/Random + PleaseWait_1(都市) + ReturnUpBtn |
| 属性分配 | `#screen-attrs` | UpdateBg + Attribute_title/ReturnUpBtn/AttributeBg/RandomAttributeBtn + Att_*/icon_* 行图标 + isAttribute/unAttribute 加减按钮 + IntoLife |
| 天赋选择 | `#screen-talents` | UpdateBg + Talent_title/ReturnUpBtn + Border_1..4 按 weight 稀有度单行卡 / Border_selsected 选中 + Talent_btn/HaveAllTalent_is/isAttribute/unAttribute 按钮 + 重抽四字图标（Shua/Xin/Tian/Fu） |
| 游玩 | `#screen-play` | fantasy_bg/XiuxianBg/city_bg 世界背景 + 属性 HUD 图标(str/wit/mag/fam/magicpower/lick/agi/charm) + fantasy_content/xiuxian_content/city_box 日志底图 + conmitbg 行卡 + click_btn 选项 + end_btn/sharelife/returnlife 结束按钮 |
| 死亡/结算 | `#screen-death + #death-anim` | Lose_death/Win_death/Stele 覆盖层 + sharelife/returnlife/end_btn 按钮贴图 |
| 灵魂强化 | `#screen-strengthen` | UpdateBg + TitleBgNoLine/ReturnUpBtn + usedAttBg/UnderLine + ProgressBarBg/ProgressBar + BodyIm/Garde/BodyUnder + Power/Wisdom/Physique/Family + UndateExpUi_1/2 + absorb/exp_ball/JiyuanTextW/G/Waward/Gaward |
| 灵魂羁绊 | `#screen-bond` | UpdateBg + TalkBtn/GiftBtn + ProgressHeart 心形 + LockRole/Level5/15/20 + GivrGiftTips + BaiName/FriendsShipGold/FriendsShipGoldText + ProgressLine*/ProgressPoint_Hor + 14 个 gift_sprite 图标（缺图回退首字徽章） |
| 礼包码 | `#screen-giftcode` | dcd1b1fe… 背景 + ActivationBg 卡片 + InputTextBg 输入框 + GiftYesBtn/XXX 按钮 + WarningSign/Tip_1 提示 |
| 加载/健康提示/适龄 | `#screen-advice / #screen-loading / #age-tips-panel` | 原版启动流程 Advice 3.0s → Loading 0.4s+2.0s+0.3s（LaadingAuido）→ Start；12+ 打开 AgeTipsPanel（适龄提示/功能待补占位）；UpdateBg/Game_logo/ProgressBarBg/ProgressBar/健康游戏文案/12+ |

贴图同步：`python tools/ui_textures.py --sync` 会把 157 张分组贴图从 `assets/textures/` 复制到本地 `web/assets/`；
`python tools/ui_textures.py --check` 校验。CSS 全部带渐变/原有 SVG 兜底，缺图时不影响可玩性；
`resource-manifest.json` 与 relay 已同步（含字体/音频/Spine/全部贴图），可由 `tools/restore_assets.py` 恢复。
