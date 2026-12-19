# ADR-0133：补全正式版结算灵元回馈，让灵魂强化形成闭环

- 状态：已接受
- 日期：2026-12-19
- 关联：`web/core/meta/meta-core.js`、`web/app/play.js`、`web/app/ui/play-screen.js`、`web/index.html`、`web/style.css`、`tools/test_restoration_m3.mjs`、`tools/e2e_local.mjs`
- 相关：ADR-0067（移除一世结束自动经验雨）、ADR-0073/0076/0101（经验雨与强化动效）

## 背景

用户实机反馈：一局结束后没有灵元，灵魂强化停在「等级 1 / 未使用经验 68 / 本局进度 32/108 / 可用属性点 0」，右侧四项加号不可用。

重新核对提供的 APK（`versionName 0.1.0`）与网上资料后发现需要区分两件不同的事：

1. **0.1.0 APK 确实是早期构建**。重新反汇编并扫描所有 `PlayerDataStore.load/save` 调用点：`PlayingController.finish_life`（`0xA86B54`）只转 `DeathAnimator.play/show_end`，`show_end`（`0xA887EC`）只切 BGM 和显示结算页；正常事件流程没有写 `localAwardNumber`，只有调试入口 `debug_trigger_rain`（`0xA97BC8`）写 20–29。旧网页忠实复刻了这个「不自动发经验雨、expGain=0」的早期行为。
2. **正式版并不是这样**。官方商店描述明确写：「每一局游戏的结束，将会回馈给玩家对应的元灵点数，用来升级玩家的灵魂，灵魂每升一级，可获得一点可分配的属性点，玩家可将属性点永久分配给四项基本属性。」v1.0.0 的公开结算截图显示「获得灵元：86点 / 单倍领取 / 三倍领取」；2021–2022 玩家实测指出结算灵元与修为关系不大，关键是「过程中点击/经历事件的次数」（例如万兽林多刷 10 次，结算更多；挂逍遥坊重复事件每小时约 1–2W）。TapTap 1.3.4 后的「机缘」又增加了灵魂强化页的奖励气泡（最高约当前等级升 20 级所需灵元、每周次数有限），后期还有广告三倍/机缘广告；这些依赖后续版本的广告 SDK 和服务器 `awardData` 配置，不属于 0.1.0 APK。

为确认方向，另外拉了公开镜像的官方 `1.5.9` APK（57,381,118 字节的另一个包不是目标；目标是 `com.DefaultCompany.RebirthWorld`、versionName `1.5.9`、MD5 `1bb2e28aa6e31525e05600b88bb86431` 的 98,841,914 字节包，仅在 `_tmp` 分析、未入库）并用 Il2CppDumper 重建符号：

- `ModlUI.LeftBtnListener`（`0x1291C6C`）把弹窗显示数值 `_contentValue` 解析为 `_newValue`，读取 `GameMgr.playerSaveData.unExperience(+0x24)`，加上显示值后写回并 `LocalDataMgr.SavePlayerData`；`ModlUI.RightBtnListener`（`0x12913BC`）先播激励广告，成功后同样把奖励值加到 `unExperience` 并保存。这说明正式版的结算/奖励弹窗确实把灵元入账，而不是仅展示。
- `ExperienceUI.UpgradeBtn`（`0x1282918`）仍以 `Utility.GetAllExperience(level)`（`0x124CCEC`，即 `(5L+3)L+100`）为当前等级经验，单次吸收 `floor(levelExp/100)`（<100 时取 1）；进度达到本级需求后 `UpdateProgressExp`（`0x1282D9C`）升一级、`attribute(+0x2C)+1`，与网页现有强化公式一致。正式版是每次点击至多升一级（网页现有 while 在实际余额下等价，不改 digest）。
- `ExperienceUI.FireAwardBtn`（`0x12836F0`）的「机缘」白/金气泡值依赖 `GameMgr.awardData` 的 `triggerNum/frequency/wAwardPro/gAwardPro` 服务器配置，白球约 `5*level + floor(wAwardPro*levelExp/100)`、金球需要广告，按 1–4 秒间隔生成并由 `AwardUpExp` 入账；这层是后来版本新增，未纳入本次最小闭环。

## 决策

- **补全正式版核心回馈**：核心世界（非插件）一局结束，按本局经历的事件数回馈灵元：`Meta.lifeReward(eventsPlayed) = max(0, floor(eventsPlayed))`，**每条事件 1 点**。这是根据正式版说明、v1.0.0 截图与玩家复现总结出的可解释规则；因为 0.1.0 的二进制没有结算奖励函数、1.5.9 的奖励数值来源也未追到唯一闭式，所以明确标注为依据正式版表现做的补全，而不是声称逐字节还原的公式。
- **与结算原子提交**：`play.js` 在核心 `finish` 中把 `record.expGain = reward`，并把 `profile = {...Meta.data, unExperience: base + reward}` 放进同一次 `Store.recordLife`；只有 `recordLife` 成功后才更新内存 `Meta.data.unExperience`（优先取返回快照的 profile）。失败时余额不变、保留终局 run，重试用同一份确定性奖励从旧余额重算，不会重复发放。
- **结算页可见**：死亡页增加 `#death-reward`：保存中显示「本局灵元 +N（结算保存后入账）」，成功后改为「获得灵元 +N（已入账）」。插件世界仍不套核心奖励，`expGain` 保持 0，插件契约不变。
- **不改旧经验雨**：0.1.0 的调试经验雨机制仍保留，不会在一世结束时自动创建球雨，也不改变 `awardExpGain`/经验雨的既有逻辑。
- **未做（明确边界）**：正式版广告三倍/单倍选择、机缘气泡及服务器 `awardData` 配置、每周次数与广告 SDK 不在本次实现内；网页不模拟广告。若以后需要，可按 1.5.9 的公式另立 ADR 增加无广告的单机机缘规则。
- 修改了 `web/core/meta/meta-core.js`、`web/app/play.js`、`web/app/ui/play-screen.js`、`web/style.css`，ADR-0130 要求把 `web/index.html` 所有 61 处 `?v=` 从 `20261219-9` bump 到 `20261219-10`。

## 验证

- `node tools/test_restoration_m3.mjs`：新增 `lifeReward` 边界与结算闭环：1 级、68 灵元、32/108 进度收到 86 灵元后为 154，连按 76 次（每次 1 点）升到 2 级、剩余 78、经验进度清零、获得 1 属性点；`addPoint('powerAtt')` 成功，属性点归 0、力量 +1。
- `node tools/e2e_local.mjs xiuxian` → **PASS**：真实 Chrome + 本地 `serve.py`/SQLite 完整走一生。实测本局 85 次推进 + 39 次选择 = 124 条经历，死亡页显示「获得灵元 +124（已入账）」；`profile.unExperience` 从开局的 100 变为 224，`lives[0].expGain=124`、`eventsPlayed=124`、`activeRun=null`；随后真实调用 `Meta.upgradeOnce` 升到 2 级并分配力量点，flush 后 SQLite 中 level=2、powerAtt=1、余额与内存一致。
- `tools/e2e_meta.mjs` 等旧强化/经验雨测试需保持通过（见交接单全量结果）。

## 参考（网上资料）

- 4399 官方游戏简介 / 点点应用描述：每局结束回馈元灵点数，灵魂每升一级给 1 点可分配属性点（`https://a.4399.cn/game-id-217002.html`、`https://app.diandian.com/app/nzdu9u00zdj8rfv/ios`）。
- 官方 v1.0.0 结算界面截图转录：「获得灵元：86点 / 单倍领取 / 三倍领取 / 分享人生 / 重入轮回」（`https://m.okemu.com/newgame/852636.html`）；3DM 攻略亦转录「获得灵元：2150点 / 单倍领取 / 三倍领取」（`https://shouyou.3dmgame.com/gl/369691.html`）。
- 玩家实测：结算灵元与修为关系不大，关键在于过程中点击过多少次事件（九游问答 `https://www.9game.cn/wenda/1264374.html`、历趣 `https://www.liqucn.com/article/29447.shtml`）。
- TapTap「新版本机缘系统」：1.3.4 新增，死后打开灵魂等级等待气泡，点击领取，最高约当前等级升 20 级所需灵元（`https://www.taptap.cn/moment/254255595786342380`）。
