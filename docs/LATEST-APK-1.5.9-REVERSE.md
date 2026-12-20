# 最新版 APK 逆向解析：官方异世界转生模拟器 1.5.9

> 日期：2026-12-19（Asia/Shanghai）
> 范围：只读获取、解包、IL2CPP 符号重建与关键方法反汇编；APK、dump 与数据文本只保存在工作区 `_staging`，**不进入网页仓库、不对外分发**。
> 关联：`docs/REVERSE.md §26`、`docs/decisions/ADR-0133-settlement-yuanling-reward.md`。

## 1. 样本身份与可信度

- 公开来源：七匣子页面 `https://www.7xz.com/games/38997.html` → 其下载 API 返回的官方版本镜像；下载时带普通浏览器 UA。
- 下载地址：`https://downw.dxbtg.com/youxi/ysjzsmnq.apk`（2026-12-19 获取）。
- 文件大小：**98,841,914 字节**。
- MD5：**`1bb2e28aa6e31525e05600b88bb86431`**，与七匣子/九游等页面所列 1.5.9 官方包 MD5 一致。
- SHA-256：**`ff00b8c498772a67f45f3dfc8488bfa17dce69e5439df8d829329770b617e0d4`**。
- AndroidManifest：`package=com.DefaultCompany.RebirthWorld`、`versionName=1.5.9`、`versionCode=69`、`minSdkVersion=21`、`targetSdkVersion=30`、`compileSdkVersion=30`。
- 包结构：1446 个条目；`classes.dex`、`classes2.dex`；native 仅 `arm64-v8a` / `armeabi-v7a`（各 6 个 so，包含 `libil2cpp.so`、`libunity.so`、Pangle/字节相关 so）。
- 说明：另有一个 57,381,118 字节的 `ysjzs_248081.apk` 是包名 `com.pujiadev.differentworldrehabilitation` 的另一个游戏，**不是本作**，已丢弃，不纳入分析。
- 持久分析件：`D:\dshWork\_staging\isekai-official-1.5.9-reverse\`（`apk\`、`unpacked\`、`reverse\`、`manifest.txt`、`dumper.log`）。

## 2. 工具链与重建结果

- 工具：`Il2CppDumper-net6-win-v6.7.46`（`D:\dshWork\_tmp\il2cpp-tools\dumper\Il2CppDumper.exe`）。
- 输入：`unpacked/lib/arm64-v8a/libil2cpp.so`（26,908,488 字节）+ `unpacked/assets/bin/Data/Managed/Metadata/global-metadata.dat`（4,843,248 字节）。
- 日志：Metadata Version 27 → 自动切换 Il2Cpp Version 27.1；`CodeRegistration=0x1857910`、`MetadataRegistration=0x1857f28`；有 `WARNING: find JNI_OnLoad` / “file may be protected” 提示，但 Dump/Struct/DummyDll 成功完成。末尾 ReadKey 异常只是重定向 stdin 无控制台所致。
- 产物（`_staging\...\reverse\`）：
  - `dump.cs` 10,065,768 字节（TypeDef/类字段/偏移/方法 VA 与签名）；
  - `script.json` 26,790,613 字节：**61,516 个 ScriptMethod、5,718 个 ScriptMetadata、13,199 个 ScriptMetadataMethod、9,325 个 ScriptString 地址**；
  - `il2cpp.h` 17,089,904 字节；`stringliteral.json` 842,540 字节；`DummyDll\`。
- 方法名/类名基本可读；反汇编用 Capstone ARM64 按精确方法范围读取 so（脚本是临时件，放在 `_tmp`，未入库）。本文引用的 VA 都是 AArch64 虚拟地址，偏移不同于旧 0.1.0 APK。
- `stringliteral.json` 的中文是 GBK 字节被按单字节映射的形态，`bytes(ord(c)).decode('gb18030')` 可还原（如「灵元：」「恭喜您获得灵元奖励：+」「播放激励广告」「观看广告」「重置次数：{0}/1」）。

## 3. 游戏侧类与数据模型

官方 1.5.9 的 MonoBehaviour/数据类集中出现在 dump 的 TypeDefIndex 5674 之后（前面是 UnityEngine/广告 SDK）。主要类：

| 0.1.0 APK | 1.5.9 APK | 作用 |
|---|---|---|
| `SoulStrengthenController` | `ExperienceUI` | 灵魂强化页：升级、加点、重置、经验雨/机缘、广告激励 |
| `PlayingController` | `PlayingUI` | 游玩页、事件推进、结局、存档片段、模态奖励 |
| `PlayerDataStore`（static） | `LocalDataMgr` + `GameMgr` | 本地文件读写改由 `LocalDataMgr.LoadPlayerData/SavePlayerData`，全局状态集中在 `GameMgr.Instance` |
| `PropertyController` / `TalentController` / `GiftCodeController` / `SoulBondController` | 同类名仍在（部分逻辑重排） | 属性、天赋、礼包码、灵魂羁绊 |
| 无 | `ModlUI`、`ADMgr`、`LoadingPageUI`、`OverGameSc`、`FriendsShipUIExcept` 等 | 通用奖励弹窗、广告中介、加载/远端配置、结算分享、羁绊界面 |

### 3.1 PlayerSaveData（类型索引 5726）

与 0.1.0 相同的偏移和字段：

| 偏移 | 字段 |
|---|---|
| 0x10..0x1C | powerAtt / wisdomAtt / physiqueAtt / familyAtt |
| 0x20 | level |
| 0x24 | unExperience（灵元＝未使用经验） |
| 0x28 | useProgressExp |
| 0x2C | attribute（可用属性点） |
| 0x30 | resetUnmber |
| 0x38 / 0x40 | unUsedTime / upDateTime |
| 0x48 / 0x4C | getTalentsCount / upDateTalentsCount |
| 0x50 / 0x54 / 0x58 | playEventNumber / localAwardNumber / awardFrequency |

1.5.9 的类里已经没有 0.1.0 的 `resetDate(0x60)`；日期相关保存在 `upDateTime` 等字段，`LocalDataMgr.DayForUpdata` 负责跨日。存档序列化仍为 JSON（字段布局可由 `PlayerSaveData` 与 `LocalDataMgr` 调用验证）。

### 3.2 世界与天赋文本资产

`unpacked/assets/HK/`（都是 UTF-8 BOM JSON）：

| 文件 | 大小 | 记录 | 说明 |
|---|---|---|---|
| `mofa_world.txt` | 3,937,501 B | 4,553 条事件 | 52 个字段/事件 |
| `xiuxian_world.txt` | 4,075,478 B | 4,362 条事件 | 52 个字段/事件；type=0/1/2 = 4149/211/2 |
| `mofa_talents.txt` | 4,118 B | 25 条天赋 | 字段含 id/name/content/weight/str/wit/mag/fam/phy/lick/agi/charm/hiddent |
| `xiuxian_talents.txt` | 11,844 B | 46 条天赋 | 另含 create_time/update_time |

世界 JSON 字段仍是早期 52 列（id、pid、years、branchyears、number、weight、conditions、effects、talent_id、jump、content、no/yes…），**没有**看到网页 clone 新增的 E2 通用 `effects/resourceGates` 字段；因此不能直接把网页的扩展世界包字段与本数据一一互换。另有 `assets/Xiuxian.dat`、`Magic.dat`、`TalenList.dat` 等 Unity 资源与 `AESEncrypt` 类；说明新版部分数据/资源由远端更新（HK 文本是从服务器下载后的本地缓存）。

## 4. 灵魂强化（ExperienceUI）精确行为

### 4.1 面板加载与升级

- `ExperienceUI.OnEnable`（**0x1280F88**）：注册 `EventSystems.Stimulate` 回调（重置/机缘广告），`LocalDataMgr.ReadOldSavedData` + `LoadPlayerData` → `playerSaveData_m(this+0x198)`；读 `level`（+0x20）后调 `Utility.GetAllExperience` 写入 `upgradeProgressExp(this+0x60)`。
- `Utility.GetAllExperience`（**0x124CCEC**）：`(5*L + 3)*L + 100`，与 0.1.0 `exp_for_level` 完全一致（float 路径计算后截断 int）。
- `ExperienceUI.UpgradeBtn`（**0x1282918**）：
  1. 若 `unExperience < 1` 返回；单点触发 `BodyBling/音效`，长按由 `UpgradeBtnLongTime`（**0x1281514**）累计 `btnTime` 超过 `btnInterval` 调同一 `UpgradeBtn`。
  2. `cost = floor(upgradeProgressExp / 100)`；`take = min(cost, unExperience)`；`unExperience -= take`；`useProgressExp(+0x28) += take`。
  3. 若 `useProgressExp >= cost`（严格是进度达到本级经验 `upgradeProgressExp` 后）调 `UpdateProgressExp(beyond)`。
  4. 随后 `ExperienceFly()`、`LocalDataMgr.SavePlayerData`。
- `ExperienceUI.UpdateProgressExp`（**0x1282D9C**）：`level(+0x20) += 1`、`attribute(+0x2C) += 1`；`upgradeProgressExp = GetAllExperience(new level)`；把 `beyondExp` 写到 `useProgressExp`。**一次调用只升一级**。
- `TextRender`/`SliderRender`：经验条 max=`upgradeProgressExp`、value=`useProgressExp`；文本显示等级、未使用经验、已分配点、四维、当前进度 n/本级需求、重置次数。
- 网页对应：`Meta.upgradeOnce` 的 `gain = levelExp>99 ? floor(levelExp/100) : 1`、进度累加/升级/加点完全同式；旧 while 在正常低余额下实际也是一次最多一级（ADR-0133 §26）。

### 4.2 结算灵元奖励弹窗（ModlUI）

`PlayingUI` 维护 `ModlUI` 实例（`PlayingUI+0x110`），在事件/结算流程中设置 `_titleValue(0x38)` 与 `_contentValue(0x40)` 后调 `ModlUI.OpenModal`（**0x12911C4**）：

- `_newValue(0x48)` 是奖励数值；`ModlUI.OnEnable`（**0x12908FC**）注册 Stimulate 回调。
- `LeftBtnListener`（**0x1291C6C**）：`Int32.Parse(_contentValue)` → `_newValue`；`GameMgr.playerSaveData(+0x38).unExperience(+0x24) += _newValue`；`LocalDataMgr.SavePlayerData`；播放数字滚动 `PlayingAni`；随后可能拉插屏广告（`GameMgr.ShowInterVideo`）。**单倍直接入账**。
- `RightBtnListener`（**0x12913BC**）：设 `GameMgr.AdType(+0x1E4)=10`，调 `ADMgr.showVideo`；`ADMgr.isOk(+0x18)` 为 true 时同样 `Int32.Parse(_contentValue)` → `_newValue`，加到 `GameMgr.playerSaveData.unExperience` 并保存；随后 `oneOrThree=true`、`isStimulate=true`。**右按钮需先看激励广告才入账**。
- `ModlUI.CllBlack`（**0x12918C0**）处理广告成功/失败回调与关闭，`PlayingAni`/`JumpNumber` 是奖励数字跳动动效。
- 结论：正式版结算/奖励确实以**显示数值一次性加到 `unExperience`**，不是直接发物品。官方 v1.0.0 公开截图为「获得灵元：86点 / 单倍领取 / 三倍领取」，与代码方向一致。代码未把奖励值写回 `isAward` 等独立字段，说明网页按同一 `unExperience` 池入账是正确的。

### 4.3 机缘气泡（ExperienceUI 内）

1.5.9 把 0.1.0 的调试经验雨扩展为线上「机缘」系统：

- 服务器配置：`LoadingPageUI.RedBagHttpPostData` 解析 `RedEnvelopeRainSaveData` 到 `GameMgr.awardData(+0x1A0)`：
  - `triggerNum(+0x10)`：触发所需累计 `playEventNumber` 阈值；
  - `wAwardPro(+0x14)`：白球基础系数；
  - `gAwardPro(+0x18)`：金球基础系数；
  - `frequency(+0x1C)`：当日/周期最多次数。
- `PlayingUI.RanderList`（**0x1296E50**）在游戏流程中判断：`GameMgr.awardSwitch(+0x198)!=0` 且 `playerSaveData.playEventNumber(+0x50) > awardData.triggerNum` 且 `awardFrequency(+0x58) < awardData.frequency` → `localAwardNumber(+0x54)=Random.Range(20,30)`、`playEventNumber=0`、置 `jiyuanTips(+0x1E0)=1`，引导去灵魂页领取。**广告/活动气泡由服务器开关和阈值决定**。
- `ExperienceUI.RefreshAward`（**0x1281B70**）：若 `awardSwitch` 为真且 `localAwardNumber>=1`，每帧减 `awardTime(+0x1C4)`；<=0 时 `Random.Range(1,4)` 重置计时并 `RangeAwardLOrR` 生成一颗新气泡。
- `RangeAwardLOrR`（**0x1283614**）：`Random.Range(0,2)` 左右；`Random.Range(0,100)` 与 `whichAwardNumber(+0x1C0)` 比较，决定金/白；随后选 `awardBtnObj[0/1]` 并 `FireAwardBtn`。
- `FireAwardBtn`（**0x12836F0**）计算 `base`：
  - 白球：`5*level + floor(wAwardPro * levelExp / 100)`（按 int/float 指令还原）；
  - 金球：`floor(levelExp * gAwardPro / (level + gAwardPro))`；
  - 然后在 `base ± floor(levelExp/100)` 做 `Random.Range` 抖动，存入显示对象的 `awardUpExp(+0x28)`；实际奖励 `awardExp(+0x2C)` 用于金球展示。
- 点击：
  - 白球：`<FireAwardBtn>b__0`（**0x1255D60**）直接 `BoomAward`、`InstantiItemEff`、`localAwardNumber--`、把 `awardUpExp` 入队、内存写标记并 `SavePlayerData`、销毁气泡。
  - 金球：点击先保存 `thisGoldExp=thisGoldExp` 与 `thisGold`，打开广告按钮 `AwardAdvObj`；`AwardAdvCallBack`（**0x12827F8**）在 `isOk && isType==2` 时进入 `<AwardAdvCallBack>b__74_0`（**0x12844A4**），`awardFrequency++`、`localAwardNumber--`、`BoomAward(thisGold,5,1)`、队列 `thisGoldExp`、保存并隐藏广告按钮。**金球不直接给，必须过广告回调**。
- `AwardUpExp` 的协程 `MoveNext`（**0x1255F78**）：先等 `WaitForSeconds(1.0)`；把 `awardExp` 分成 `onetime = awardExp / jump`、`lasttime = awardExp % jump`（`jump` 是 ExperienceUI 字段 0x218，运行期由文本/动画配置）；每段把 `onetime` 加到 `PlayerSaveData.unExperience(+0x24)` 并等待 0.1s 量级的节奏，最后补余数；不是直接加一次性全部。
- 数值/节奏是正式版 1.5.9 的真实逻辑；`wAwardPro/gAwardPro/frequency/triggerNum` 由服务器下发，具体值不在 APK 静态数据里，所以网页若要接「机缘」必须有明确的本地默认规则或另立配置，不能假装按官方线上数值。

### 4.4 广告与其他外部依赖

- `ADMgr`（TypeDefIndex 5675）封装 TopOn/AnyThink 类广告桥（`ATRewardedVideoAdClient` 等），`showVideo`、`onReward`、`onAdVideoClosedEvent` 回调驱动 `EventSystems.RewardVideoFunc`；`ModlUI` 设置 `AdType` 区分用途。
- 还有 `AESEncrypt`、`HttpRequest`、`LocalDataMgr` 本地/远端缓存、`GiftCodeUI` 等。1.5.9 的礼包码/排行榜/配置已明显联网化，0.1.0 的纯本地 `GiftCodeTable` 不再是唯一来源（网络接口未在本次全量逆向）。
- APK 权限声明包含网络、广告标识相关项；`native` 库包含 `libpangleflipped.so`、`libsgcore.so`、`libtobEmbedEncryptForM.so`。

## 5. 与当前网页 clone 的差异清单及优先级

| 模块 | 0.1.0（网页基线） | 1.5.9（本次逆向） | 网页状态 / 建议 |
|---|---|---|---|
| 升级经验公式 | `(5L+3)L+100`、消耗 `floor(exp/100)` | 相同；每次点击最多升 1 级 | ✅ 公式已对齐；可把 while 改成单次 if 并加回归，非必须 |
| 加点/洗点 | 加点 `attribute--, fourAtt++`；重置四维归零、点数回 `attribute` | 逻辑同；重置受广告/每日次数影响（有 `Stimulate` 回调） | ✅ 现有 localStorage/SQLite 路径可用；广告重置不实现 |
| 结算灵元 | 无（旧调试经验雨） | `ModlUI` 显示奖励值，单倍/广告后加到 `unExperience` | ✅ ADR-0133 已补核心结算；网页用每条经历 1 点，非官方精确闭式 |
| 机缘气泡 | 无正常入口，仅调试 `debug_trigger_rain` | 服务器配置 `awardData` + `localAwardNumber` 20–29/期 + 白/金球公式 + 广告金球 | ❌ 未接；需要另立无广告离线规则；不能直接照搬线上数值 |
| 广告三倍 | 无 | `ADMgr.showVideo` 成功后入账 | ❌ 网页无广告 SDK，暂不模拟 |
| 世界数据 | 已整理为 `content/` + 网页 overlay | APK 文本 4553/4362 条、52 列；新版新增修仙/魔法事件、主线更新 | 🟡 可在独立分支尝试导入，但需处理繁体文本编码/字段映射与网页既有内容包差异，不能直接覆盖 |
| 本地存档 | `PlayerSaveData` JSON 字段 0x10..0x58 | 同 0x10..0x58；`resetDate` 删除、日期由 `upDateTime/DayForUpdata` 管理 | 🟡 网页 profile 里 `giftDay`/resetDate 逻辑需按后续需求再核对 |
| 网络/广告 | 无 | HTTP 配置、激励广告、远端世界数据 | ❌ 网页有意保持无广告、可离线一键启动 |

## 6. 复现步骤（只读）

```powershell
# 1) APK 已保存在 _staging\isekai-official-1.5.9-reverse\apk\
Get-FileHash D:\dshWork\_staging\isekai-official-1.5.9-reverse\apk\isekai-official-1.5.9.apk -Algorithm MD5
# 2) 解包（已生成）
# 3) 重新 dump 到新目录（已有 reverse\ 可直接用）
Push-Location D:\dshWork\_staging\isekai-official-1.5.9-reverse\reverse
& D:\dshWork\_tmp\il2cpp-tools\dumper\Il2CppDumper.exe `
  ..\unpacked\lib\arm64-v8a\libil2cpp.so `
  ..\unpacked\assets\bin\Data\Managed\Metadata\global-metadata.dat `
  .
Pop-Location
```

注意：dumper 在无控制台重定向下末尾会因 `Console.ReadKey` 抛异常并非 dump 失败；以 `dump.cs/script.json` 是否生成和大小为准。`bin\Data\Managed\SymbolMap-ARM64` 在官方 1.5.9 包中不存在，不要依赖符号表文件名。

## 7. 尚未闭合 / 后续可做

1. **精确结算奖励值来源**：`ModlUI._contentValue` 的数值由 `PlayingUI` 上游写入，具体是事件数乘系数、分段公式还是服务器/本地事件 JSON 字段，dump.cs 只能追到静态字段 `0x18` 的整数被 `ToString` 写入；需要带反编译器的控制流/数据流分析。网页当前 1:1 事件数是资料驱动的近似，不应标成逐字节还原。
2. **机缘气泡配置**：`RedEnvelopeRainSaveData` 由 `LoadingPageUI.RedBagHttpPostData` 从服务器响应解析，APK 内无默认数值；要离线复刻必须自定默认 `triggerNum/frequency/wAwardPro/gAwardPro` 并做 UI/广告替代方案。
3. **最新事件内容移植**：`assets/HK/*.txt` 可作正式版内容源，但需要与原 0.1.0 数据做 id/字段/文本差异对比；本次只统计结构，未改网页内容数据。
4. **网络功能**：礼包码、远端配置、广告桥、排行榜/登录等依赖运营服务器，未在本次逐接口逆向。

## 8. 美术补充：从 `data.unity3d` 抽出 1.5.9 UI 贴图与场景

2026-12-20 为「灵魂强化 / 灵魂羁绊贴合 APK 美术」补充了美术侧取证，仍只保存在 `_staging`，不进入仓库：

- APK 的 `assets/bin/Data/data.unity3d` 是一个 UnityFS bundle，内含 `globalgamemanagers.assets`、`sharedassets1.assets`、`level0`、`level1` 与各 `.resS` 流；UI 贴图和图集不在 `assets/` 独立目录里。
- `Texture2D` 直接 `read()` 会因为生成 typetree 与 2020.3.22 模板不一致而报 `Expected to read 168 bytes, but only read 140 bytes`；按实际序列化布局解析 `m_Name/m_ForcedFallbackFormat/m_Width/m_Height/m_TextureFormat/m_PlatformBlob/m_StreamData` 后，可从 bundle 内 `.resS` 取图，共导出 **259 张 Texture2D** 到 `_staging/isekai-official-1.5.9-reverse/textures159/`。
- `sharedassets1.assets` 中有 **344 个 Sprite**；按 `m_RD.textureRect` 从对应图集裁切，导出到 `_staging/.../sprites159/`（含 `RoleContentBg`、`TalkBtn`、`GiftBtn`、`ProgressHeart`、`Level5/15/20` 等图集内小图）。
- `level1` 同时包含 `Experience`（灵魂强化）与 `FriendShip`（灵魂羁绊/角色选择）两棵 UI 树；Canvas 参考分辨率 **720×1280**。关键节点：
  - 强化：`Title/UpBg(TitleBgNoLine)`、`UnusedExperience`、`UsedAttribute/UsedAttBg`、`BodyAndAttribute` 下 `BodyIm/BodyUnder/Garde` 与 `PowerButton/WisdomButton/PhysiqueButton/FamilyButton`，底部 `ProgressBarAndText/ProgressBar(ProgressBarBg+ProgressBar)` 与 `UnderButton/UpgradeExpBtn(UndateExpUi_1)/ResetExperience(UndateExpUi_2)`。
  - 羁绊：`Title/UpBg`、`RoleIm/BaiLuoZhu`（SkeletonGraphic）与 `RoleShadow`、`RoleContent/BaiLuozhu_SR|SSR` 信息区、`LevelHeart/ProgressLevel1..3`（Level5/15/20 心形）、`UnderGround` 角色圆徽 `BaiLuozhu_SRGrode/BaiLuozhu_SSRGrode/LockRole`、`TalkBtn/GiftBtn`（图集裁切）。
- 1.5.9 仍使用 Spine/SkeletonGraphic 作为主立绘，`bailuozu` / `bailuozhu_dian` 为图集贴图；本次没有移植新骨架与动画，继续使用网页已有的 0.1.0 `SpineView` 骨架，仅替换舞台背景、角色选择、信息卡、心形、聊天/送礼按钮与礼物图标。
- 网页侧把选用/裁出的 1.5.9 贴图放在本地 `web/assets/l159/`（不入库，不改旧 manifest 资源），实际接线与取舍见 `docs/decisions/ADR-0134-apk-1.5.9-strengthen-and-bond-art.md`。
## 9. 游玩事件卡：九宫格切片

`sharedassets1.assets` 同时持有事件卡 prefab 和 Sprite。对照 prefab 的 `Image.m_Sprite` 和 `Image.m_Type`，下列四个组件均为 `Sliced`（值 `1`）：

| 1.5.9 prefab | Sprite（path ID） | `Sprite.m_Border`（左、下、右、上，纹素） |
|---|---|---|
| `MsgClass_XiuXian` | `boxbgnobtn` (491) | 59.76、34.92、149.85、33.13 |
| `MsgClass_Btn_XiuXian` | `BoxXiuxian_0` (635) | 136、112、168、37 |
| `MsgClass` / `MsgClass_Btn` | `ConmitBg_0` (650) | 114、39、120、29 |

0.1.0 `level0` 的修仙和魔幻 `MsgRow` / `MsgChoice` 也是 `Sliced`，对应尺寸和切片一致。都市的两个模板共用 `c_box`（左 243、下 31、右 234、上 22），1.5.9 的 `C_Box_0` 保留同一组边距。0.1.0 修仙卷轴外底 `xiuxian_content` 是 `Simple`（值 `0`），Sprite 无切片；不要把事件卡的规则套到卷轴上。

网页使用现有原版 PNG 与 `border-image`；切片按纹素取整，边角尺寸随视口统一缩放，事件正文、分支和作者区域仍由 DOM 布局。已选的修仙分支保留分支专用外框。这里从 APK 确认的是资源选择与切片方式，网页不直接使用 Unity 的画布像素作为 CSS 像素。

后续逐页还原以 1.5.9 为基准：先核对 prefab、Sprite、布局和可见状态，再核对事件数据及触发条件。已有页面的证据登记在 `RESTORATION-MATRIX.md`；只在 0.1.0 样本中看见的行为单独注明。优先走完整转生流程（主页 → 选世界 → 天赋 → 属性 → 游玩 → 结算），随后核对强化、羁绊和礼包。

## 10. 局内界面：预制体、交互与版本差异

1.5.9 的三套局内页是 `sharedassets1.assets` 中动态加载的预制体，不能用 `level1` 的菜单 Canvas 推断。以下尺寸为 Unity 参考画布单位：

| 世界 | 根 GameObject path ID | 顶栏尺寸 | 属性格 / 间距 | EndView path ID |
|---|---:|---|---|---:|
| 修仙 `XiuxianPage` | 920 | 720×269 | 146×58 / 14×12 | 959 |
| 魔幻 `FantasyWorld` | 818 | 720×256 | 150×60 / 12.5×12 | 757 |
| 都市 `CityPage` | 770 | 720×220 | 157×64 / 2×16 | 850 |

- 三套 `Title` 都是八个属性格，`GridLayoutGroup` 固定两行；每格包含 `Num` 与初始隐藏的 `Bubble`。没有独立年龄栏，也没有卡片底部的属性变化条。修仙 `Bubble` 引用 `lizi3`（Sprite 534）。
- 修仙 `ScrollView`（968）两侧各留 46，宽 628，以 `xiuxian_content`（520）作底；内层 `Viewport`（936）再各留 33，宽 562，带 Mask。事件列表间距为 15。普通卡（946）与分支卡（842）都用左侧年龄和右侧正文，正文宽 442、字号 24、色值约 `#937047`。分支按钮 198×63；另有初始隐藏的 `Clicked_Text`（841，字号 22）。
- 两种修仙卡共用 `dropdown`（Sprite 424，32×21），作者区初始隐藏；赞/踩各有普通态与选中态贴图（571/414、596/575）。修仙 `EndView` 整体初始隐藏；其内部返回按钮 291×80，分享按钮也初始隐藏。仅靠序列化初始状态不能定出分享按钮的显示时机。
- `Clcik_bg`（678）位于底部，默认隐藏，文本为“点击屏幕开始转生”。`libil2cpp.so` 的 `PlayingUI.OnPointerClick`（RVA `0x129C93C`）检查 `_isTouch` 和 `_CdFlag` 后调用 `GetData`，并清除计时标志；`OnPointCdTime`（`0x12994F0`）比较 `0.5f`。0.1.0 样本里记录的 `0.4s` 属于早期 `PlayingController`，不能当作 1.5.9 的点击间隔。

网页据此恢复三世界的两行属性栏、局内点按推进和 500ms 防连点；属性变化提示回到属性格，修仙卷轴和事件卡恢复原贴图层次。网页保留明确的“继续”按钮供键盘操作，桌面卷轴做可读性适配；气泡时长、作者控件贴图以及结束页的具体出场顺序仍需逐帧与 1.5.9 对照。
