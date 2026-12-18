> **2026-12-18 最新口径（ADR-0109，取代下文的三模式描述）**：只保留两种模式——**本地一键启动**（`start-local.bat` / `start-local.sh` → 优先系统 Python，缺失时自动解压并调用 `vendor/python` 内置 Windows/Linux x64 运行库 → `tools/serve.py` → `LocalSqliteStore` 同源 RPC）与**服务器模式**（hosted `server/api_v1.py` + Caddy 根路径跳转 `?store=remote` → `RemoteSqliteStore` + 登录浮层；`deploy/run-hosted.sh` 无系统 Python 时同样使用内置 Linux 运行库）。`BrowserSqliteStore` / sql.js / IndexedDB `isekai-wasm-v5` / `FallbackStorePort` / `sqlite-core.js` / `schema-v6.js` / `?store=browser` 模式记忆均已删除；直接 `file://` 打开不再支持（立即显示 `#file-blocked` 静态指引，不加载 app/Store、不发请求；`?localBase=` 与 `?store=remote&remoteBase=` 仅内部测试钩子），旧浏览器存档直接放弃。本地断连显示 `#boot-error` 重试层，remote 未登录停在上层登录浮层且不写本地 guest 存档。Schema 仍为 v6（`db/schema-v6.sql`），v5 自动迁 v6（ADR-0108）。详见 `docs/decisions/ADR-0109-two-modes-and-embedded-python.md` 与 `vendor/python/README.md`。

> **2026-12-18 存储口径（ADR-0108 取代上一条的 v5 口径；优先于下文历史描述）**：v1 与 v4 仍全盘废弃；当前唯一 `db/schema-v6.sql`（`save_state.data_json` 存 `{profile, activeRun, awardRain, pluginState}`，`lives`/`life_events`/`save_revisions` 保留；新增 `event_votes`/`event_stats`）。v5 库首次打开自动迁到 v6（`profile.eventVotes` 搬入关系表），v4 及更早直接拒绝 `MIGRATION_REQUIRED`。`file://` 默认 `browser` → `BrowserSqliteStore`（IndexedDB 名沿用 `isekai-wasm-v5`）；`http(s)` → `LocalSqliteStore`（`serve.py` 同源 RPC，默认库 `saves/isekai-v5.db`，内部 schema 自动为 v6）；`?store=remote` → hosted API；`?store=v1` / `?store=v4` / `?dualwrite=1` 与旧存储均已移除。事件投票（ADR-0108）：`browser`/`local` 按 profile，hosted 按 IP 哈希每设备一票，`event_stats` 跨账号聚合；hosted 仅对 `--trusted-proxy` 读取 `X-Forwarded-For`。全量门禁已加入 `tools/test_hosted_votes.mjs`（hosted 跨用户统计/每 IP 一票/XFF 信任边界）。详见 `docs/decisions/ADR-0106-remove-v1-and-v5-document-state.md`、`ADR-0107-discard-v4-and-browser-mode.md`、`ADR-0108-event-votes-relational-and-ip-limit.md`。

# 测试

> 六套浏览器/引擎自动化测试 + 一套无头模拟；另有 v2 契约门禁（见 §9）。全部是「跑一遍看结果」，不需要人工点。
>
> 当前口径（ADR-0061～0065）：`file://` 默认 v4、`http(s)` 默认 local v4（store 不可达回退 v1）、
> `?store=v1` 显式旧路；v4 主路径不再镜像 legacy；`web/app.js` 已拆分、checkpoint-coordinator 已接入、
> 旧 `web/engine.js`/`meta.js` 副本已删除；插件已由 `plugin-entry.js` 正式接入 `index.html`。
> 文中 §14–§28 中「原型/未接入/默认 v1/仍镜像」等表述是各阶段当时状态，以本节和 §33–§34 为准。

## 1. 引擎无头模拟（最快，先跑这个）

```powershell
node tools/simulate.mjs 60
```

不开浏览器，直接把 `web/core/engine/engine-core.js` 加载进 Node，跑 `60 × 2` 世。

**验证内容**：不崩溃、不死循环（guard 5000）、事件覆盖数、平均寿命、结束原因分布。

**正常输出**（参考值，随种子略有浮动）：

```
[magic]   平均事件≈84  平均寿命≈16  覆盖 190+/6188  异常=0
[xiuxian] 平均事件≈66  平均寿命≈48  覆盖 600+/4554  异常=0
结束原因: { '寿终': …, '事件池耗尽': … }
```

> 「魔幻寿命短」是数据本身决定的：`events_magic` 里只有 41 个根有按年份铺开的事件，
> 且年份只铺到 61；池子在某个年龄没有候选就结束一世。这不是 bug。

## 2. 主流程 E2E

```powershell
node tools/e2e.mjs xiuxian    # 也可以 magic
```

Chrome 真实点击：主菜单 → 世界 → 属性 → 天赋 → 反复「继续/选项」直到结算。

**断言**：能走到 `screen-death`、结算文本 >20 字、全程 0 个 JS 错误。
**截图**：`docs/shots/web/01-attrs.png` … `04-death.png`

## 3. 元进度 E2E

```powershell
node tools/e2e_meta.mjs
```

**断言**：
- 塞 50000 经验 → 连点吸收 600 次 → `level` 上升且 `attribute > 0`
- 加点 → 对应属性增加、可用点减少
- 重置 → 四项归零、点数返还、重置次数 -1
- 送礼 → 好感经验增加（中文输入用 `$eval` 设 value，`page.type` 发不了中文）
- **羁绊天赋阶梯**：SR 5/15/20 与 SSR 5/15 → `bondTalentIds()` 依次是 `[89]` / `[89,90]` / `[89,90,91]` / …＋`92` / …＋`93`，羁绊页「羁绊天赋」一行同步显示
- 0 个 JS 错误

**截图**：`05-strengthen-before.png` / `06-strengthen-after.png` / `07-bond.png`

## 4. 媒体与存档 E2E（音频 / Spine / SQLite）

```powershell
node tools/e2e_media.mjs
```

会**自己拉起 `tools/serve.py`（8791 端口，临时库 `_tmp\isekai_e2e_media.db`）**，然后跑两种打开方式。

**file:// 模式（双击打开这条底线）**

| 断言 | 说明 |
|---|---|
| 存档后端 = `local` | 没服务时必须静默降级 |
| 页面无 JS 报错 | |
| 首次点击后音频解锁 | `GameAudio.status.unlocked` |
| 进入魔幻世界切到对应 BGM | `status.current === "magic"` |
| **BGM 真的开始缓冲** | `status.bgmReady` 含 `magic`，即 `readyState > 0`，不只是标志位 |
| 静音开关生效并持久化 | localStorage 里也变了 |
| Spine 立绘就绪 | `SpineView.status === "ready"` |
| 立绘画布有尺寸、静态头像隐藏 | `.spine-on` 生效 |
| 读到 5 段动画 | `SpineView.animations.length` |

**http:// 模式（SQLite）**

| 断言 | 说明 |
|---|---|
| 存档后端 = `sqlite`，页脚显示 SQLite | 自动探测成功 |
| 礼包码 / 经验写进库 | 直接 `GET /api/save` 核对 |
| **刷新后从库里读回** | 先手动清 localStorage 再刷新，排除「读的是缓存」的假通过 |
| Spine 同样可用 | |
| 人生流水可写 / 可查 / 逐条事件按序 | 含 `life_events` 顺序校验 |

**截图**：`docs/shots/web/16-home-sqlite.png`（SQLite 首页）、`17-bond-fresh.png`（新档灵元 0）、`18-giftcode.png`（兑码）、`19-bond-spine.png`（Spine 立绘）、`20-strengthen-sqlite.png`、`21-home-file.png`（file:// 首页）

## 5. 礼包码 E2E

```powershell
node tools/e2e_gift.mjs
```

**断言**：`test` 兑换 +100 经验；重复兑换提示已使用；中文码 `白洛竹一米五` +1000000；无效码提示不存在。

## 6. 进行中的一世 E2E（羁绊天赋 / 属性变化文案 / 中途续玩）

```powershell
node tools/e2e_run.mjs
```

会**自己拉起 `tools/serve.py`（8793 端口，库在 `_tmp\isekai_e2e_run.db`）**。

**file:// 模式**

| 断言 | 说明 |
|---|---|
| 羁绊天赋阶梯 | 0 级无、SR 5 → `[89]`、15 → `[89,90]`、20 → `[89,90,91]`、SSR 5 → +`92`、SSR 15 → +`93` |
| 修仙事件认这几个 id | 找一条 `talent_id=89/90` 的事件，补足其余门槛后 `can_use` 由 false 变 true |
| `describe_delta` | `属性 力量+3，魅力-2`；无变化返回空串 |
| 开局带上羁绊天赋 | `session.talentIds` 含 89–93 |
| 日志出现属性变化行 | `#log .entry.delta`，文字与 `session.lastDeltaText` 一致 |
| 每条事件都落存档 | `localStorage['isekai.run.v1']` 的 `save.eventId` 与当前事件一致 |
| 刷新后可续玩 | 主菜单出现「继续上一世」→ 点进去回到同一条事件、同属性、同天赋 id，日志也画回来 |
| 续玩后能继续推进 | `eventsPlayed` 增长 |
| 结束一世存档作废 | 本地 key 被删、按钮隐藏 |

## 7. 经验雨 E2E（逐球收集 / 守恒 / 幂等）

```powershell
node tools/e2e_award.mjs
```

测试会在 file:// 与 SQLite 两种后端各生成固定 1234 经验、逐颗点击所有奖励球，
然后断言：收集球面板显示的经验之和等于 `unExperience` 增量；全部球收完后状态结束；
重复收集同一球不会再次入账；SQLite 通过 `GET /api/save` 复核账本已同步；全程无 JS 错误。
测试只断言账本守恒，不把随机球型、轨迹或原版尚未确认的结算总量写死。

**http:// 模式**

| 断言 | 说明 |
|---|---|
| `run_save` 里有这一世 | `GET /api/run` 的 `save.eventId` 与页面一致 |
| 原版 14 字段齐全 | `version/eventId/year/ended/八维/site/profession` |
| 带世界与种子 | `world='magic'`、`seed` 是数字 |
| **清掉 localStorage 后仍能续玩** | 证明读的是库，不是缓存幻觉 |
| 一世结束后 `run_save` 被清 | `GET /api/run` 返回 null |

## 7.0 游玩 UI 复原专项（ADR-0072）

```powershell
node tools/test_restoration_play_ui.mjs
```

真实 Chrome、`file://` + `?store=v1&fast=1`：先用一个带作者+选项的修仙事件构造
`localStorage['isekai.run.v1']` 并续玩，断言行卡（年龄/正文/三角/作者开关/行内 `#choices`）、
作者面板文本 `作者：xxx    赞 n    踩 m`、选择后行内显示所选文本；再用 type=1 结束事件断言
`screen-death` + `#death-anim`（败 4.2s，可点击跳过）、分享按钮（Web Share 不可用时复制到剪贴板）与
重生回主菜单。该步骤已登记为 `tools/check.mjs --all` 的 `restoration-play-ui` 浏览器步骤
（不在 fast gate 内）。

`?fast=1` 是浏览器测试钩子：跳过 `PlayingController.advance` 的 0.4s `next_advance_time`
闸门；默认（不带参数）保留原版节奏。`e2e` / `e2e_v4` / `e2e_local` / `e2e_run` /
`test_fallback_mode` 已带该参数。

> 2026-12-15 小修（两处既有测试问题，与 ADR-0076 功能无关，基线可复现）：
> 1. `test_restoration_play_ui.mjs` 的 `seedRun()` 在写 `localStorage['isekai.run.v1']`
>    之前先 `await window.__isekai.flushCheckpoint()`。此前在选完选项后立刻 seed 并 reload 时，
>    pagehide 的 checkpoint flush 会把刚写入的 seed run 覆盖回旧 run，导致
>    `restoration-play-ui` 在 full gate 偶发失败。
> 2. `test_restoration_bond.mjs` 的 `mondayExp` 改用固定时钟的星期
>    （`new Date(FIXED_NOW).getDay()`），不再用宿主真实日期 `new Date().getDay()`；
>    vm 内 `sendGift` 用的是固定时钟，两者在周三（bonus 日）会不一致，旧测试逢周三必红。

## 7.0.1 经验雨 / 灵魂强化 M3（ADR-0073）

```powershell
node tools/test_restoration_m3.mjs          # fast gate：球值基线 / 20–29 颗 / 计时器 / 守恒 / gain
node tools/test_restoration_strengthen.mjs  # 浏览器：单点、长按 600ms+40ms、进度条、重置提示、逐颗出现
node tools/e2e_award.mjs                    # 真实 Chrome 逐球收集（已改为校验球值总和并带 ?fast=1）
```

`test_restoration_m3.mjs` 固定在 level 0/5、seed 42、count 10 的球值/随机顺序基线；
`test_restoration_strengthen.mjs` 已登记为 `check.mjs --all` 的 `restoration-strengthen`；
`restoration-m3` 为 fast gate 步骤（ADR-0076 起 fast gate 32 步，新增 `reverse-m3-tools`）。
`?fast=1` 同时把经验雨 1–3 秒的 `spawn_award` 计时器压缩 100 倍（仅测试）。

## 7.0.2 羁绊对话隐藏 / 礼物拖拽（ADR-0074）

```powershell
node tools/test_restoration_bond.mjs      # fast gate：既有元进度/规则 + ADR-0074 静态接线
node tools/test_restoration_bond_ui.mjs   # 浏览器：进入隐藏、5s、切角色清 cycle、拖拽/点击送礼
```

`test_restoration_bond_ui.mjs` 用真实 Chrome、`file://` + `?store=v1&fast=1`：先断言进入羁绊页
时 `#bd-talk` 隐藏且 `refresh` 已预填文本；点击聊天两次分别使用 `talk_cycle=0/1`，等
`hide_talk` 的测试窗口后再次隐藏；切到 SSR 后 `talk_root` 隐藏、`talk_cycle` 清零；礼物卡片
拖到屏幕上方 65%（原版 `position.y > Screen.height * 0.35`）才恰好送一次，拖到下方不送，
普通 click 仍送一次。该步骤已登记为 `check.mjs --all` 的 `restoration-bond-ui`（不在 fast gate 内）。
`?fast=1` 还会把原版 `hide_talk(5.0f)` 的隐藏计时压缩到 100ms；默认仍为 5000ms。

## 7.0.3 羁绊礼物面板覆盖层（ADR-0075）

`tools/test_restoration_bond_ui.mjs` 在 ADR-0074 的断言上追加：

- 进入羁绊页时 `#bd-gift-panel` 隐藏、`#bd-gifts` 为空，但 `#bd-gift-count` 已是
  `礼物次数：5/10`；`#bd-gift-title` 是原版文案 `选择礼物拖到白洛竹身上`；
- 点 `#bd-gift-open`（GiftButton 的网页文本入口）后面板显示，网格重建 14 个礼物格，
  7 列，面板顶边不高于 `65%` drop 线，`html`/`body` 滚动锁开启；
- 拖拽成功/普通点击后面板内计数从 `礼物次数：5/10 → 4/10 → 3/10`，主状态和面板状态
  都更新；`×`、点击背景层、Escape 都能关闭并释放滚动锁；打开/关闭会暂存并恢复页面
  滚动位置；
- 静态 `test_restoration_bond.mjs` 同时断言面板默认 `hidden`、提示文案、`×` 关闭按钮和
  `openGiftPanel`/`closeGiftPanel`/`renderGiftGrid` 接线；
- `tools/e2e_meta.mjs` 改为先点 `#bd-gift-open` 再选礼物，返回前先点 `#bd-gift-close`；
  SSR 页签送礼在 evaluate 内重新打开面板。

## 7.0.4 灵魂强化 M3 吸收 / 飞行 / 浮动 / 经验雨球（ADR-0076）

```powershell
node tools/test_restoration_m3.mjs            # fast gate：FX 常量/公式 + 既有球值/守恒
node tools/test_restoration_strengthen.mjs    # 浏览器：float / absorb / fly / 雨球飞行与落点
node tools/e2e_award.mjs                      # 真实 Chrome：两后端雨球曲线 + 升级吸收/飞行
node tools/e2e_meta.mjs                       # 回归：属性按钮浮动不影响点击命中
```

`web/app/strengthen-fx.js` 是 classic script + IIFE（先于 `app/meta-ui.js` 加载）；
纯数学（`piecewise` / `bezier2` / `bezierPoint` / `absorbFrame` / `randomCurve` /
`flyControl` / `awardControl` / `awardPulse` / `floatPhase` / `floatOffset` /
`awardFlightPath`）在 Node vm 里直接校验，DOM 编排（`playAbsorb` / `playFly` /
`startAwardFlight` / `reset` / `debugState`）只在浏览器运行。反汇编数值与取舍见
`docs/REVERSE.md §14`、`ADR-0076`。

- `test_restoration_m3.mjs`（fast gate `restoration-m3`；步骤数见 §34）：
  absorb 三通道 5 个时刻的 scale/alpha、`piecewise` 边界与 clamp、二次贝塞尔、
  `random_curve` 先 x 后 y、AwardPulse 4 个相位（1.04/1.08/1.04/1.00/1.04）、
  float ping-pong（周期 2×duration）、1..29 颗雨球落点/控制点范围。
- `test_restoration_strengthen.mjs`（full gate `restoration-strengthen`）：
  四属性 `.attr-plus` 的 `st-attr-float` 动画（2.8/3.2/2.4/2.6s、幅度 5.7/7.6/3.8/5.7px）；
  单点 → `#st-absorb` 3 通道与 `absorbFrame` 对齐、1 颗 orb + 3 拖尾、起点=「灵元」行/
  终点=进度条、orb 在贝塞尔上（≤10px）、1.2s 后 fly 移除、4.0s 后吸收移除；
  长按 800ms → 无 `#st-absorb`、≥1 orb、`trails == orbs*3`；经验雨球 `_fxFlight` 参数、
  起点在舞台外/落点在舞台内、`award-pulse 0.7s`、`done` 后落点误差 ≤2px。
  absorb 4.0s 与 fly 1.2s 用真实时间（`?fast=1` 只压缩 spawn_award 1–3s 计时与
  hide_talk，不压缩这两个动效），所以该测试约多等 4–5s。
- `e2e_award.mjs`：local/sqlite 每个后端 16 项。新增：雨球 `AwardExpBezierObj` 参数与
  贝塞尔位置（≤12px）、飞行中位移、`AwardPulse`、升级后 `play_absorb` 3 通道、
  `play_fly` orb+3 拖尾、起点/终点、贝塞尔位置、1.2s 销毁、4.0s 吸收消失。
- `e2e_meta.mjs` 回归：`#st-attrs button[data-f]` 点击命中仍正常（浮动只动
  `pointer-events:none` 的 `.attr-plus` 字形）。
- `?fast=1` 不改变 absorb/fly/award 动画时长；`?store=v1` 固定旧后端。

## 7.0.5 反汇编取证工具（ADR-0076）

```powershell
python tools\il2cpp_slots.py --research D:\dshWork\isekai-rebirth-simulator --slot 0x15fc7f0
python tools\unity_scene.py --research D:\dshWork\isekai-rebirth-simulator --root SoulStrengthenPage
python tools\rev_m3_evidence.py --research D:\dshWork\isekai-rebirth-simulator
python tools\test_rev_m3_tools.py --inputs D:\dshWork\isekai-rebirth-simulator
```

- `il2cpp_slots.py`：`.rela.dyn` addend → `ScriptMetadata` / `ScriptMetadataMethod` /
  `stringliteral`；`Field$<PrivateImplementationDetails>` 用 `reverse/game-types.cs`（缺则
  `reverse/dump.cs`）的 `/*Metadata offset*/` 读 `global-metadata.dat` 并解码 float32/int32。
  测试断言 9 个槽位 + absorb `scale0/1/2` 三个 FieldRVA 数组。
- `unity_scene.py`：UnityPy 读 `level0`（`.split*` 在 `_tmp/reverse-kit/scene-cache/` 拼接）；
  输出 CanvasScaler 参考分辨率（本作 1080×1920）、页面坐标/CSS%、Image/Text/自定义脚本。
  测试断言 FlyStart/FlyEnd/FlyCurve/AbsorbPoint 坐标、`FlyTemplate`（`exp_ball` +
  `ExpBallTrail` + `ExperienceBezierObj`，无 Text）、Absorb 三通道 `absorb` alpha 0、
  强化页文案、`AwardExpBezierObj`/`AwardPulse`/`Waward`/`Gaward` 模板。
- `rev_m3_evidence.py`：一键重放 18 槽位 + 3 FieldRVA 数组 + 21 段 `a64dis` 原始反汇编 +
  场景锚点 + 输入 sha256；审计附录归档在 `docs/reverse-evidence/m3-strengthen/raw.md`
  （111,905 bytes）与 `summary.json`，可用 `--out-dir docs/reverse-evidence/m3-strengthen`
  重建；默认输出 `_tmp/reverse-kit/m3-evidence/`。`source/`/`unpacked/`/`reverse/` 等原始逆向
  产物仍不入库；结论在 `REVERSE.md §14`。
- `test_rev_m3_tools.py`：`check.mjs` 的 `reverse-m3-tools` 步骤（fast/reverse，`requiresSource`；
  主线无 `source/*.apk` 时 skip；研究目录用 `--inputs` 或 `ISEKAI_REVERSE_INPUTS` 实跑）。
  缺 `pyelftools`/`capstone`/`UnityPy` 时打印 SKIP 并退出 0。
- 本轮本工作区实测（研究目录）：`PASS il2cpp_slots` / `PASS unity_scene` /
  `PASS rev_m3_evidence`（21 段、111,729 bytes、3 数组、23 锚点）/ `REV M3 TOOLS TEST PASS`。

## 7. 依赖

- `puppeteer-core` 在 `D:\dshWork\_tmp\e2e\node_modules`（不在项目内）
- Chrome 路径在脚本里硬编码为 `C:\Program Files\Google\Chrome\Application\chrome.exe`

`_tmp` 被清空后：

```powershell
mkdir D:\dshWork\_tmp\e2e; cd D:\dshWork\_tmp\e2e
npm init -y; npm install puppeteer-core
```

## 8. 手工验证过的东西（没写进自动测试）

| 项 | 怎么验的 |
|---|---|
| 原版 APK 能跑 | 雷电模拟器 14（Android 14 + ARM 翻译层）安装并启动，截图在 `docs/shots/01-launch.png` |
| 原版界面结构 | 主界面三按钮、属性分配、修仙事件流与分支选项，逐屏截图 |
| 礼包码表真实存在 | `assets/bin/Data/901097d0…` 是 456 字节明文 JSON |
| 灵元＝未使用经验 | `send_gift` / `debug_add_currency` 都读写 `PlayerSaveData+0x24`，见 `SAVE-FORMAT.md §3` |
| 存档是 JSON 不是二进制 | `PlayerDataStore.load` 走 `JsonUtility.FromJson`，见 `SAVE-FORMAT.md §1` |
| 原版有 Spine 立绘 | `SoulBondController` 里有 `SoulBondSpine spine` 字段，网页版已用 pixi-spine 还原 |

> 注意：`adb input tap` 的触摸事件在这套 ARM 翻译环境下**会被丢弃**（键盘事件正常），
> 所以原版自动化点击不可靠，当时是靠多次尝试推进的。以后要做原版行为对照，用宿主侧真实鼠标或真机。

## 9. v2 契约门禁（P0-1）

```powershell
node tools/contract-check.mjs --all
```

检查 `contracts/*.schema.json`、跨文件 `$ref`、`contracts/examples/*.json`、敏感字段、插件权限和静态业务规则。不启动浏览器、不连接网络、不写数据库。

依赖不在项目内，放在 `D:\dshWork\_tmp\contract-check`：

```powershell
mkdir D:\dshWork\_tmp\contract-check
cd D:\dshWork\_tmp\contract-check
npm init -y
npm install ajv@8.20.0 ajv-formats@3.0.1
```

可用环境变量 `CONTRACT_DEPS` 指向其他依赖目录。`--json` 输出机器可读报告；`--strict` 把 warning 视为失败。报告同时写入 `D:\dshWork\_tmp\contract-check\reports\`。

退出码：`0` 通过、`1` 契约失败、`2` 参数错误、`3` 依赖/环境错误、`4` `contracts/` 缺失。

## 10. SQLite WASM + IndexedDB 验证（P0-2）

```powershell
cd D:\dshWork\_tmp\sqlite-wasm-validation
node run-validation.mjs
```

用真实 `file://` 页面验证 W1–W8；不使用 `--allow-file-access-from-files`。结果写入 `_tmp\sqlite-wasm-validation\reports\report.json` 和 `report.md`，并生成 `w8.sqlite` 供 Python 原生 SQLite 交叉检查。详见 `_tmp/sqlite-wasm-validation/README.md`。

## 11. v3 → v4 迁移测试（P0-3）

```powershell
python tools\test_migrate_v3_v4.py
```

独立回归测试：dry-run 不修改源库、pending 校验、apply 备份/原子替换、非法 active run 阻断、seq 断裂失败、已迁移幂等。测试使用临时目录，不接触正式 `saves/isekai.db`。

## 12. StorePort 兼容层测试（P0-4）

```powershell
node tools\test_store_compat.mjs
```

覆盖：open/load/hydrate、普通 checkpoint 合并、recordLife 顺序、重复 clearRun、revision 冲突停队列、open 失败、plugin/award critical 顺序、可重试错误保留 dirty、installLegacy 形状、close flush。兼容层当前未被 `web/index.html` 加载。

## 13. StorePort 适配器测试（P4）

```powershell
node tools\test_store_ports.mjs
```

- `BrowserSqliteStore`：sql.js + 内嵌 WASM + fake IndexedDB，验证 profile/activeRun/checkpoint、recordLife、award collect、close/open 持久化；
- `LocalSqliteStore`：启动 `tools/store_server.py`，验证同一组 StorePort 向量、lives、plugin state、export。

测试依赖在 `D:\dshWork\_tmp\sqlite-wasm-validation`（`sql.js`、`fake-indexeddb`）。可用 `STORE_DEPS` 覆盖依赖目录。当前两个适配器都未被 `web/index.html` 加载。

真实 `file://` 验证：`_tmp/storeport-p4/run-browser.mjs`（写入后刷新，确认 IndexedDB 恢复；不使用 `--allow-file-access-from-files`）。

## 14. Runtime / Checkpoint 接入测试（P5，已接入）

```powershell
node tools\test_runtime.mjs
```

在同一个 VM 中加载真实 `data/magic.js`、`core/engine/engine-core.js`、`core/meta/meta-core.js`、BrowserSqliteStore、StoreCompat、RuntimeContext、CheckpointCoordinator，验证 boot、`window.Store` 兼容替换、Meta.hydrate、Session 开局、saveRun/loadRun、recordLife/lives 和 coordinator checkpoint（run eager、profile/plugin 按后端 0/400ms debounce、pagehide/visibilitychange、critical 先 flush 再 clearRun）。入口桥接与双写观察见 §25/§26。

## 15. Core 行为自检与入口（P5 第二部分）

```powershell
node tools\test_core_equivalence.mjs
```

旧 `web/engine.js` / `web/meta.js` 副本已删除（ADR-0062）；测试改为对
`web/core/engine/engine-core.js` / `web/core/meta/meta-core.js` 的固定时钟 + SHA-256 行为摘要自检：

- engine：40 个 seed 的事件历史、属性、天赋、save_data 完全一致；
- meta：升级/加点/重置/羁绊/礼包码/经验雨/送礼结果完全一致。

`web/index.html` 只加载 core + entry，并断言旧副本不存在。浏览器 E2E 继续覆盖入口：`e2e`、`e2e_meta`、`e2e_gift`、`e2e_media`、`e2e_run`、`e2e_award`。有意改玩法需同步更新摘要并写 ADR。

## 16. App run-state 测试（P5 应用流程）

```powershell
node tools\test_app_flow.mjs
```

验证 `web/app/run-state.js`：

- `buildRun` 的 world/rootId/seed/save/extras 与 80 条历史截断；
- `restoreSession` 恢复属性、年份、天赋 id、消耗集合、历史；
- `lifeRecord` 的灵元增益、事件 `id` + `eventId` 兼容字段、delta。

`web/app.js` 已只做装配（125 行）；屏幕/渲染/事件在 `web/app/{ui,play,meta-ui}.js`；`checkpoint-coordinator.js` 已接入入口（ADR-0062）。

## 17. App boot 测试（P5 启动流程）

```powershell
node tools\test_app_boot.mjs
```

覆盖 `web/app/boot.js`：

- sqlite 后端 hydrate + livesPlayed + loadRun；
- local 后端不 hydrate；
- `Store.init()` 失败退回 local；
- `loadRun()` 抛错视为无进行中一世；
- 无 store。

浏览器 E2E `e2e` / `e2e_media` / `e2e_run` 继续覆盖真实启动路径。

## 17.1 App 存档导入/导出与冲突 UI

```powershell
node tools\test_save_transfer.mjs
```

覆盖 `web/app/save-transfer.js`：

- 只对 non-legacy StorePort 启用 bundle；
- 导出字节、文件名、时间戳；
- 远程 preview 的 `importToken`/summary、本地 preview 的通用结果；
- 16 MiB 大小限制和空文件校验；
- 导入时把 `expectedRevision` 传给 StorePort；
- `StoreConflict` 与存档面板由 `test_v4_entry.mjs` 覆盖真实浏览器入口。

## 18. Hosted API v1 测试（P6 原型）

```powershell
node tools\test_api_v1.mjs
```

测试会自行启动 `server/api_v1.py`（临时库 `_tmp\api-v1\api.db`），覆盖：

- 游客 bind / login / refresh / logout / session；
- Argon2id 密码（数据库只存 `$argon2id$...`）；
- 会话凭证走 HttpOnly cookie：响应体不含 accessToken/refreshToken，两个 cookie 的
  `HttpOnly` / `Secure` / `SameSite=None` / Path 分工（`/api/v1` 与 `/api/v1/auth/refresh`）都断言；
- cookie 认证的写请求必须带 `X-CSRF-Token`：缺失、错误、refresh 轮换后复用旧值一律 403 `CSRF_FAILED`；
- Origin 闸：外站 Origin 403 `ORIGIN_DENIED`；无 Origin 时 Referer 可代行；两者皆无也拒；
- 表单式 `Content-Type` 415 `CONTENT_TYPE_DENIED`；
- `sessionMode: 'bearer'` 才回 token 且不种 cookie；假 Bearer 骑真 cookie、或两个已知会话并存
  → 401 `AUTH_CONFLICT`；
- 未认证 401、错误密码 401；
- 登录失败锁定：本测试以 `--login-lock-threshold 3 --login-lock-base 30` 启动，
  连续错密码到阈值后**用正确密码也返回 401 `AUTH_INVALID`**，审计里多一条 `login_locked`；
  完整退避曲线与分键规则在 §30 的纯逻辑单测里；
- profile / run / lives.complete / award / reward / plugin state；
- `expectedRevision` 冲突 409；
- 写接口 requestId 重放。

依赖 `argon2-cffi`；测试使用 `D:\dshWork\_tmp\api-v1\pylibs`，生产按 `server/requirements.txt` 安装。
Node 的 fetch 没有 cookie store，cookie 流程靠 `tools/lib/fetch-cookie.mjs`（按 host + Path 保存、
支持 `Max-Age=0` 删除、可关闭 Origin、可共享 jar）。当前未实现分布式限速与多实例。

## 19. RemoteSqliteStore（P6/P7 客户端）

```powershell
node tools\test_remote_store.mjs
```

启动 `server/api_v1.py`，用 `RemoteSqliteStore` 验证：

- 游客 bind → session → open；
- composite checkpoint（profile + activeRun + pluginState）单请求；
- recordLife + life_events、award collect、lives、plugin state；
- revision conflict；
- 第二实例 login/refresh/logout；
- 未认证访问；
- hosted export/import 当前明确抛 `SCHEMA_UNSUPPORTED`。

`?store=remote` 时 `index.html` 会加载 `remote-sqlite-store.js` 与 `remote-auth.js`，`RuntimeContext.selectStore('hosted')` 也支持选择它。

## 20. Hosted 浏览器 E2E（P7）

```powershell
node tools\test_hosted_browser.mjs
```

启动临时 `server/api_v1.py`，在真实 `file://` 页面加载 RemoteSqliteStore：

- 游客 bind → composite checkpoint → reload；
- login → hosted snapshot 恢复；
- recordLife → award collect → lives/loadLife；
- 不使用 `--allow-file-access-from-files`，无页面 JS 错误。

依赖 Puppeteer（`_tmp\e2e`）和 `argon2-cffi`（`_tmp\api-v1\pylibs`）。该 E2E 用 `file://` 临时页面直接加载 RemoteSqliteStore；真实入口的 `?store=remote` 流程见 `test_remote_entry.mjs`。

## 21. Hosted 导出/导入（P7）

```powershell
node tools\test_export_import.mjs
```

启动临时 `server/api_v1.py`，用 RemoteSqliteStore 验证：

- `GET /save/export` 只导出当前 profile 的 v4 数据；
- 导出 bytes 不含 `$argon2` 密码哈希或 accessToken；
- `POST /save/import/preview` 返回 importToken、sourceRevision、counts；
- `POST /save/import/commit` 按 expectedRevision 事务替换；
- 另一个账号导入同一 bundle 时映射到自己的 profile，互不影响。

ADR-0058 起，这里每个账号都用**独立的 cookie jar**（`loadRemote()` 每次建一份）：共用一份 jar 的话，
第二个账号的 bind 会静默顶掉第一个账号的会话，「互不影响」就成了假断言。测试同时比较两个 jar 的
`Cookie` 头，确认它们确实不是同一个会话。

导入会重映射 lives/award rain 的 ID，避免跨用户主键冲突。

## 22. 插件 manifest / 沙箱宿主（P8）

```powershell
node tools\test_plugin_manifest.mjs
node tools\test_plugin_host.mjs
```

- `test_plugin_manifest`：合法 manifest、未知字段、entry 穿越、network/storage 双向依赖、HTTPS 精确 origin、GET/POST、quota、未知权限。
- `test_plugin_host`：真实 `file://` + Puppeteer，验证 nonce 握手、runtime/session/history、storage、quota、未知方法、ui.notify、网络白名单和拒绝。

插件已由 `web/plugins/plugin-entry.js` 正式接入 `index.html` 末尾（ADR-0063），右上角面板支持导入、权限确认、启用/禁用/卸载与刷新恢复；`tools/test_plugin_entry.mjs` 覆盖真实入口（`PLUGIN_ENTRY_REQUIRE_INDEX=1` 严格模式）。

## 23. 插件管理器 / 安装 UI（P8）

```powershell
node tools\test_plugin_manager.mjs
node tools\test_plugin_manager_ui.mjs
```

- `test_plugin_manager`：安装校验、确认回调、启用/禁用/卸载、`isekai.plugin-manager` plugin_state 保存/恢复。
- `test_plugin_manager_ui`：真实 `file://` + Puppeteer，点击启用/禁用/卸载，检查状态文案和 host start/stop。

管理器当前未加载进 `index.html`；插件源码已改为独立 `PluginSourceStore`（IndexedDB），plugin_state 只保存 manifest/enabled。真实入口接入仍未做。

## 24. 插件 source 存储 / 文件导入（P8）

```powershell
node tools\test_plugin_source.mjs
```

- `PluginSourceStore`：IndexedDB `isekai-plugin-sources`，按 pluginId 保存 manifest + code；
- `PluginManager` 接入 sourceStore 后，`plugin_state` 只保存 manifest/enabled，不保存 code；
- `installFromFiles([manifest.json, plugin.js])` 读取文件并调用安装流程；
- UI 提供 manifest/code 文件选择和“导入插件”按钮；
- 删除插件时同时删除 source。

测试覆盖 source put/get/list/delete/clear、文件导入、manager state 不含 code、restore 从 source 恢复 code。

## 25. Runtime 入口桥接（P5）

`web/index.html` 现在加载：

```text
store.js → compat/store-compat.js → compat/legacy-store-port.js
→ runtime/runtime-context.js → runtime/runtime-boot.js → core/meta → app.js
```

`window.Store` 是 StoreCompat facade，`LegacyStorePort` 底层仍调用 v1 `store.js`。因此：

- file:// 仍是 localStorage；
- http:// 仍是 `tools/serve.py` v3；
- 所有六套浏览器 E2E 保持通过；
- 这不是最终 v2 存储，下一步是双写观察和 Browser/Local StorePort 切换。

回归：

```text
e2e / e2e_meta / e2e_gift / e2e_media / e2e_run / e2e_award  PASS
node tools/test_store_compat.mjs  PASS
node tools/test_runtime.mjs       PASS
```

## 26. 双写观察期（P5）

`?dualwrite=1` 时入口额外加载 sql.js / schema / BrowserSqliteStore，并创建
`DualWriteStorePort(primary=LegacyStorePort, secondary=BrowserSqliteStore)`。
ADR-0057 起 `file://` 无参数即 v4，所以「legacy 为 primary、不加载 sql.js」这条现在只有
`?store=v1` 能满足（ADR-0061 起 http 默认是 local v4，不再默认 legacy）；`test_dual_write_entry.mjs` 已拆成
`?store=v1` 零下载 + 无参数即 v4 两段断言。

```powershell
node tools\test_dual_write.mjs          # 内存双写 + coercion
node tools\test_dual_write_browser.mjs  # LegacyStorePort → BrowserSqliteStore
node tools\test_dual_write_entry.mjs    # 真实 Chrome ?dualwrite=1 + 默认入口
```

观察规则：

- 读写权威仍是 primary；
- secondary 为空时用 primary seed；
- 每次 checkpoint/life/clear/plugin 写入后比较快照；
- `valueDiffs` 是真实差异，`coercion: true` 是 number ↔ TEXT 等类型差异；
- secondary 失败只记录，不阻断 primary。

已发现：v1 `rootId` / `save.eventId` 为 number，v4 schema 为 TEXT。正式切换前需统一类型或迁移归一化。

## 27. v4 主存储入口（?store=v4）

`?store=v4` 时 `BrowserSqliteStore` 成为 primary（ADR-0061 起主入口 `mirror:false`，不再写 legacy 镜像）：

- 首次打开自动导入 localStorage 的 profile + active run；
- 不再把写入镜像回 legacy；回滚到 v1 只看到迁移前冻结副本/空档，v4 数据保留；
- `Store.backend === 'sqlite'`；
- ADR-0057 起 `file://` 默认就是这条路径，无参数打开等价于 `?store=v4`；
  旧的 v1 语义改由 `?store=v1` 守住（六套 v1 E2E 已显式钉住该参数）。

```powershell
node tools\test_v4_entry.mjs   # 预置 v1 档案 → v4 导入/写入/刷新
node tools\e2e_v4.mjs          # 真实 Chrome ?store=v4 走完一生
```

`test_v4_entry` 覆盖导入、不镜像（`mirror:false`，legacy 不随 v4 写入变化）、v4 写入、刷新不重复导入、Meta hydrate、经验雨写入与刷新恢复。
`e2e_v4` 覆盖死亡后 activeRun 清空、lives/life_events 进 v4、pending 经验雨写入、无 JS 错误。

`sqlite-core.recordLife` 同时接受 StorePort 的 `{life, events}` 和 StoreCompat 的 v1 扁平形状；`test_store_ports` 已加扁平断言。

经验雨持久化：

- `Meta.save()` 携带 `awardRain`；
- `StoreCompat` 把 profile + awardRain 合并成一个 checkpoint；
- Browser/Local/Hosted checkpoint 都接受 `awardRain`；
- 启动时 `Meta.adoptAwardRain` 恢复 active/collected/balls；
- v4 默认路径持久化经验雨；`?store=v1` 旧路径仍不持久化经验雨。

## 28. Local 主存储入口（?store=local）

`?store=local` 使用 `tools/store_server.py` 的 v4 JSON-RPC 作为 primary：

```text
?store=local
?store=local&localBase=http://127.0.0.1:8896/api/v1/store/rpc
```

- 首次打开从 v1 localStorage 导入 profile + active run；
- profile / activeRun / lives / awardRain 都写 local v4；
- server 不可达时 fallback 到 v1；
- 仅该模式加载 `local-sqlite-store.js`。

```powershell
node tools\test_local_entry.mjs  # 导入 / 写入 / 经验雨 / fallback
node tools\e2e_local.mjs         # 真实 Chrome 走完一生
```

依赖临时库：`_tmp/local-entry/local.db` 与 `_tmp/local-entry/e2e.db`，测试自行清理。

顺带覆盖：`StoreCompat` checkpoint 先 `await ready()`；`store_server.recordLife` 接受 v1 扁平 payload。

## 29. Hosted/Remote 主存储入口（?store=remote）

```text
?store=remote
?store=remote&remoteBase=http://127.0.0.1:8899/api/v1
```

- remote 入口乐观启动（登录前 `window.__remoteStore` 已存在），`/auth/session` 探测到
  `AUTH_REQUIRED` / `AUTH_EXPIRED` / `ORIGIN_DENIED` 时才置 `__remoteAuthRequired` 并弹登录层；
- 绑定或登录成功后**不在任何地方存 token**，靠 HttpOnly cookie 跨 reload 保持登录；
- 首次 remote 打开从 v1 导入 profile + active run；
- profile / activeRun / lives / awardRain 写 Hosted API；
- 会话失效或网络失败自动回退 v1，浮层重新出现；退出走 `window.__remoteStore.logout()`；
- 会话有效时主页的常驻状态条 `#remote-account` 必须可见并显示绑定名，点它的「退出云端」完成登出
  （ADR-0059）。登出之后的那次启动必须是：`__remoteAuthRequired === true`、`__dualWrite` 未创建、
  `isekai.remote.ui.v1.sessionId === null`、状态条重新隐藏，且**该次启动 401 增量为 0**；
- 首屏凭证请求计数是钉死的：干净 profile 首次打开 `boot401=0`、登录后刷新 `reload401=0`、
  「有残留提示位 + cookie 已失效」才是 `dead401=2`。

安全断言（本 ADR 的目的，必须留在测试里）：登录后运行期
`localStorage['isekai.remote.session.v1'] === null`、`document.cookie` 不含 `isekai_at`，
而 `page.cookies()` 里服务端种下的那个 cookie 是 `httpOnly && secure && sameSite === 'None'`。

```powershell
node tools\test_remote_entry.mjs
```

`test_remote_entry` 覆盖 auth 浮层、绑定、登录、首次导入、profile 写入、经验雨、刷新恢复、无 JS 错误。需要 `_tmp/api-v1/pylibs` 的 argon2-cffi，测试自行启动 `server/api_v1.py` 与临时库。

## 30. Hosted API 安全加固

```powershell
node tools\test_api_v1.mjs       # CORS 白名单 + cookie/CSRF 矩阵 + 限速 + 审计
node tools\test_remote_store.mjs # 掉 access cookie 后自动 refresh 并重试 + onSession
```

- `--allow-origin`：逗号分隔白名单；默认 `*` 仅限本地开发，且 `*` 下只对 `file://` / loopback /
  API 自身 host 回显精确 Origin + `Access-Control-Allow-Credentials`，不给任意站点带凭证；
- `--cookie-secure` / `--cookie-samesite`：auto 按 `X-Forwarded-Proto` 与 Host 是否 loopback 推导，
  启动 JSON 输出解析后的策略与 `warnings`；
- auth 限速 20 次/分/IP，写入限速 240 次/分/IP；
- `auth_audit` 记录 bind/login/refresh/logout/auth_failed/rate_limit，加固后新增
  `csrf_failed` / `origin_denied`；测试另外断言 `detail_json` 里不含 cookie 或 CSRF 值；
- RemoteSqliteStore 遇到 AUTH_REQUIRED/AUTH_EXPIRED 自动 refresh 并重试一次；测试通过
  「只从 jar 里删掉 `isekai_at`、保留 `isekai_rt`」来模拟 15 分钟到期，而不是篡改一个本不该存在的
  token 字段；
- runtime-boot 的 `onSession` 只写非敏感会话元数据到 `isekai.remote.ui.v1`，
  并在开机时删除历史遗留的 `isekai.remote.session.v1`。

未做：分布式限速、TLS/反向代理（由部署层负责，见 `deploy/README.md`）。
HttpOnly Cookie + CSRF 已由 ADR-0058 完成；登录失败锁定与 `file://` 回显收紧已由 ADR-0059 完成（下一小节）。

### 30.1 纯逻辑策略单测（fast gate，无需浏览器 / argon2 / 网络）

```powershell
python tools\test_hosted_policy.py
```

`server/api_v1.py` 的判定函数拆出来单测（用一次性临时 SQLite 文件建 `Api(...)`，不碰正式库；
只调 `allowed_origin` / `dev_origin` / `cookie_policy` / `login_locked` / `rate_allow` / `cleanup_expired` /
`_guard_ip` / `reject_forbidden`），已注册为
`tools/check.mjs` 的 fast 步骤 `hosted-policy`，因此每次 push 的 CI fast gate 都会跑：

- `file://` / `null` Origin 只在 `Host` 为回环时回显，命名主机与 LAN 主机拒绝；显式白名单里写
  `file://` 也不生效；Referer 回退、两者皆无时拒绝；
- 带凭证的响应**永不**回显 `*`；
- 回环判定拒绝 `127.example.com`、`127.0.0.1.evil.com` 这类形似地址（旧实现的
  `startswith('127.')` 会放行）；
- `Secure` / `SameSite` 在 auto/on/off × loopback/https/公网 下的组合，以及 `Set-Cookie` 的属性、
  两个 Path 的分工、`Max-Age=0` 的登出清除；
- 登录退避：阈值、翻倍、上限、成功清除、按 `(账号, IP)` 分键、窗口过期后仍回到阈值而非归零；
- 12 个禁用顶层字段逐个拒绝、`auth/login` 的 `refreshToken` 例外、嵌套插件 state 不受影响。
- ADR-0064：锁定/限速跨 `Api` 实例与「重启」共享（SQLite 持久化）、窗口过期重放、`cleanup_expired`
  删除/保留矩阵、`replay_get` 过期过滤、`maybe_cleanup` 节流、自举 refresh 只发 access cookie、
  `login_locked` 向上取整、IP 白名单（回环始终放行）与 `Handler._guard_ip` 拒绝/审计。

### 30.2 AI Provider 边界单测（P11 第一部分，fast gate）

```powershell
python tools\test_ai_policy.py
node tools\test_ai_service.mjs
```

`server/ai_service.py` 与 `web/ai/ai-service.js` 的纯逻辑测试（不联网、不接路由、不需要数据库/浏览器/argon2），
已注册为 `tools/check.mjs` fast 步骤 `ai-policy` / `ai-service`，因此每次 push 的 CI fast gate 都会跑。覆盖：

- 契约枚举与模块常量逐项对齐（task/styleTag/kind/world/finish/限额/错误码都在 `store-error` 枚举里）；
- provider origin 规则（裸 HTTPS、允许端口、拒 userinfo/path/IP/loopback）、坏配置降级为 disabled + 告警；
- capability 一致性（id 唯一、`defaultProviderId` 指向 enabled、tasks 子集、defaultModel 在 models 里、开关与 provider 一致性）；
- 请求拒绝矩阵：凭据字段（含 snake_case）、身份/存档/revision/systemPrompt/messages 字段、task 枚举、越界文本、
  控制字符、var/options 非法值、task 未在能力面声明、能力面关闭（`AI_DISABLED`）；
- 未知/禁用/不支持该 task 或 style 的 provider 统一 `AI_PROVIDER_DENIED`（不给枚举信号）；
- 凭证边界：capability/响应/错误/启动报告都不含 key；provider 异常回显 key 会被包装时擦除；
  `plan_request` 是唯一合法带 key 的对象，`public_plan` 把所有 header 值替换为 `***`；
- 配额（分钟/日、按账号隔离、形状错误不计数）与 replay（同 requestId 不二次调用适配器、不二次计费）；
- 响应构建（条数/长度截断 + `truncated`/`finishReason`、空/非文本/带凭据形状拒绝、usage 取整且不为负）；
- 客户端门面：capability 才开面、拒绝密钥/存档字段且不触 fetch、cookie + `X-CSRF-Token` 传输、错误包络与超时。

契约侧由 `node tools/contract-check.mjs --all` 的 `schema-meta` / `business` 阶段守（AI 契约不得声明凭据字段；
存档契约不得出现 AI 词名字段或 AI section）。

## 31. 运维模板与备份恢复（P10）

```powershell
python tools\test_backup_restore.py
```

覆盖：

- online backup + `.sha256` + integrity/foreign_key/schema 校验；
- restore + `pre-restore` 安全副本；
- 目标存在但未传 `--force` 时拒绝；
- sidecar 校验失败（篡改备份）时拒绝；
- 恢复后 profile/used_codes 一致。

模板与手册见 `deploy/README.md`；备份/恢复命令：

```powershell
python tools\backup_hosted.py --db _tmp/hosted.db --out-dir _tmp/backups --keep 7
python tools\restore_hosted.py --backup _tmp/backups/hosted-....db --db _tmp/hosted.db --force
```

真实 Linux/Caddy/systemd 演练仍需在目标机执行；单实例 SQLite 不支持多 API 写入者。

新增（ADR-0065）：

```powershell
python tools\test_deploy_templates.py
python tools\hosted_healthcheck.py --base-url http://127.0.0.1:8896 --json
```

- 部署模板静态检查：Caddyfile 的 HSTS/安全头/`/api/*` 与 `/health` 反代、api/backup/health/alert 单元的
  安全项、`Restart`、`OnFailure`、`ExecStart` 引用的仓库文件存在、timer 周期、README 的 runbook/阈值/指标；
- `hosted_healthcheck.py` 的 dummy server 分支：healthy / 5xx / 坏 payload / 慢响应 / session 401 / 传输失败 / 用法错误
  （退出码 0/1/2/3，`--json` 单行）。

## 32. reverse-kit 复现门禁（P9）

```powershell
python reverse-kit\commands\reproduce.py
python reverse-kit\commands\verify-manifest.py _tmp\reverse-kit\reports\run-....json
python tools\test_reverse_kit.py
```

覆盖：

- 在 `_tmp/reverse-kit/<run-id>/` 重跑 `build_web_data/meta/spine`；
- 与已提交 `web/data/*.js`、`web/assets/spine/bailuozu.png` 逐字节比较；
- manifest 记录 source/input/output hash、命令、Python/平台版本、evidence；
- 连续两次复现输出 hash 稳定；
- source APK 与正式存档 hash 不变。

范围：网页生成数据复现，加上 ADR-0065 迁入的包装命令 `il2cpp-dump.py` / `disassemble.py` / `scan-strings.py`
（默认 plan，缺输入 blocked(2)、缺工具/依赖 unresolved(3)，`--execute` 才运行，拒绝写 `source/` 与仓库外）。
`test_reverse_kit.py` 在无 APK 时仍跑包装命令 fixture 测试并打印 SKIP 退出 0；`test_pipeline_executor.py`
改用 `_tmp` zip fixture（不再需要真实 source）；evidence/claims/method 缺 source 时打印 SKIP 退出 0。

APK 流水线预检：

```powershell
python reverse-kit\commands\unpack-apk.py --info --json
python reverse-kit\commands\plan.py --json
```

- `unpack-apk.py --info` 只读 APK，输出 SHA-256、entries、Data 文件数和必需条目；
- `unpack-apk.py --out` 安全解包到临时目录，拒绝写 `source/`；
- `plan.py` 检查 10 个阶段的输入/输出/工具，标记 done/ready/blocked，不执行重命令；
- `tools/test_reverse_kit.py` 已覆盖 APK info 与 pipeline 预检。

Stage executor：

```powershell
python reverse-kit\commands\run-pipeline.py --json                 # dry-run
python reverse-kit\commands\run-pipeline.py --execute --json       # 执行 ready 阶段
python tools\test_pipeline_executor.py
```

- 默认 dry-run；已 done 阶段默认跳过；
- `--stage/--from/--to` 选择；`--rerun-done` 重跑；
- destructive 阶段需要 `--allow-destructive`；
- outputs 只允许 `_tmp/unpacked/data/reverse/assets/docs/web`；
- 每阶段校验 source/save hash 并记录 evidence；
- 失败立即停止。

Evidence：

```powershell
python reverse-kit\commands\evidence.py --json
python reverse-kit\commands\evidence.py --grep PlayerSaveData --json
python tools\test_reverse_evidence.py
```

- 默认记录 APK/IL2CPP/API/生成物/contract gate；
- `--grep` 在 reverse/API/save 文档中做行扫描；
- 输出 JSON + Markdown 到 `_tmp/reverse-kit/reports/`；
- 无匹配标记 `unresolved`，不写成已证实结论。

Claim registry：

```powershell
python reverse-kit\commands\claims.py --json
python tools\test_claims.py
```

`claims/core.json` 绑定 statement / queries / expectedFiles / resultPolicy，
带 `method` 的 claim 还会解析 script.json + ELF offset + 代码字节。
当前 10 条：pass 9 / hypothesis 1 / unresolved 0。缺文件或方法时一律 unresolved。

Method evidence：

```powershell
python reverse-kit\commands\method-evidence.py --method pick_father_event --json
python tools\test_method_evidence.py
```

- `script.json` 查方法 → VA / signature；
- ELF64 PT_LOAD → 文件 offset；
- 读取代码字节切片；
- `--disassemble` 可选，capstone/pyelftools 缺失时 unresolved。

## 33. 默认 v1/v4 切换与回滚

```powershell
node tools\test_store_mode.mjs
```

主页按钮：

- 默认：`启用 v4 存档`；
- 确认前显示迁移预览：等级 / 灵元 / 礼包码 / 羁绊 / 进行中的一世 / 经验雨；
- 预览阶段可下载 `isekai-v1-backup-*.json`，确认时同时写 `isekai.store.backup.v1`；
- 确认后：`isekai.store.mode=v4`，首次导入 profile/run，之后无参数打开也走 v4；
- 迁移完成显示 v4 revision / 导入结果 / 人生流水 / 经验雨报告，并可下载报告；
- 报告同时写 `isekai.store.migration.report.v1`；
- `回到 v1 存档`：写 `isekai.store.mode=v1`，继续使用 localStorage 镜像；
- v4 打开失败自动回退 v1，并显示失败报告。

测试覆盖迁移预览、完成报告、无参数默认 v4、回滚（ADR-0061 起回滚只看到迁移前冻结副本，不再有 v4 期间的
localStorage 镜像）、`http(s)` 默认 local（`test_local_entry.mjs` 含 `serve.py` 同源 RPC 段，`e2e_local.mjs`
用 bare http 默认走完一生）、local 不可达回退 v1、`?store=v1` 仍不加载 sql.js/WASM。

## 33.1 应用拆分与插件正式入口（ADR-0062 / ADR-0063）

```powershell
node tools\test_runtime.mjs          # Coordinator：run eager、profile/plugin 0/400ms、critical 先 flush
node tools\test_core_equivalence.mjs # core 行为摘要自检（旧 engine/meta 副本已删除）
node tools\test_plugin_entry.mjs     # 插件正式入口（harness + 真实 index.html）
```

- `test_runtime.mjs` 锁 run checkpoint 在 v1/v4 均 50ms 内落盘、profile debounce 0/400、pagehide、
  `visibilitychange→hidden`、critical（endLife）先 flush 再 clearRun/recordLife 且定时器不回写；
- `test_core_equivalence.mjs` 固定时钟 + SHA-256 行为摘要，是玩法行为的冻结锁；有意改玩法需同步摘要并写 ADR；
- `test_plugin_entry.mjs` 验证面板自动挂载、坏 manifest/坏 JSON/拒绝确认不落盘、安装→启用→禁用→卸载、
  刷新自动恢复、`?store=v1` 下持久化提示；`PLUGIN_ENTRY_REQUIRE_INDEX=1` 会要求真实 `index.html` 含四个插件脚本。

## 34. 统一 check.mjs 总门禁

```powershell
node tools\check.mjs                 # 默认 fast（30 步：26 pass / 4 skip，skip 全是缺 APK 的 reverse）
node tools\check.mjs --all           # 含浏览器 E2E 与 hosted API
node tools\check.mjs --dry-run --json
node tools\check.mjs --only contracts --json
node tools\check.mjs --browser
node tools\test_check.mjs            # 总门禁自测
```

- 分类：contract / logic / storage / api / plugin / ai / reverse / ops / browser；
- 报告：`_tmp/check/<run-id>/report.json`；
- 每步记录 status / exitCode / duration / stdout/stderr tail；
- 运行前后校验 source APK 与正式存档 hash；
- 依赖缺失默认 skip，`--strict` 视为失败；
- `--fail-fast` 首个失败停止。

默认 fast 当前 33 步（2026-12-17 实测 33/33 PASS；含 `m4-ui` + `restoration-m3` + `reverse-m3-tools` 等；
`--all` 63 步；开源 checkout 缺 `source/*.apk` 时 5 个 reverse 步骤 skip）。`reverse-m3-tools` 需要 `pyelftools`/`capstone`/`UnityPy` 与
`unpacked/`+`reverse/`（含 `game-types.cs` 或 `dump.cs` 的 `/*Metadata offset*/`）。
`m4-ui`（`tools/test_m4_ui.py`）校验 `docs/UI-SPEC.md`、`tools/ui_textures.py` 155 个贴图映射/14 个礼物图标、
Preact 10.29.8/hooks 与 htm 3.1.1 vendor（MIT / Apache-2.0 LICENSE+NOTICE）、`index.html` 加载顺序与
`app/ui/html.js` / `app/ui/talent-screen.js` 组件接线（ADR-0090/0091，`play.js` 保留原生回退）、
155 贴图全部列入 `resource-manifest.json`（168 文件，含原版字体 `pingfang_bold.ttf` 与 xiuhud 重复变体，ADR-0080/0081/0083）、
网页关键贴图引用、字体 CSS/WorldCutTo rAF 几何/xiu_hud 接线与 `html.ui-art-ready` 兜底闸门；
ADR-0098～0102 起追加 RNG `systemRandom`、award_exp_flow 接线、uGUI Text Outline 四向 text-shadow 与
`update_milestones` 无 transition 静态断言（ADR-0098/0100/0101）；
本地有 `_tmp/scene-full.json`/`assets/textures` 时追加场景生成文档一致性、105 个 scene sprite 全覆盖与本地 `web/assets` 同步校验（干净 checkout 自动跳过）。
`tools/test_restoration_m2.mjs` §8 对照 C# 参考序列固定 Mono `System.Random(seed)`（含 int32 回绕/MinValue），
§9 直接加载真实 `magic.js`/`xiuxian.js` 回归 101 孤儿 pid / 10 空正文 / 2 条 type=2；
`tools/test_restoration_m3.mjs` §4 验证 `award_exp_flow` 的 1.0s wait + 5 段 step + rem + save 与跨轮不丢经验。
原版启动流程由全量门禁 `restoration-intro-ui`（`tools/test_restoration_intro_ui.mjs`）覆盖：
`?intro=1` 强制走 Advice 3.0s → Loading 0.4s+2.0s+0.3s → Start，校验进度中间态/100%/静音按钮隐藏恢复；
`?intro=0` 与 `navigator.webdriver` 默认跳过；适龄提示（12+ 按钮/弹层）已按用户要求移除（ADR-0085），
测试改为断言 `#btn-age-tips` / `#age-tips-panel` 不存在；`?intro=1` 单次约 6s。
原版音频触发点由全量门禁 `restoration-audio-triggers`（`tools/test_restoration_audio_triggers.mjs`）覆盖：
页面内 spy `GameAudio.sfx/bgm`，验证主菜单 6 入口 click、羁绊页合法页签/聊天/开礼物面板/`send_gift`
（含失败先 click）/关面板/返回 back、强化/礼包码/世界/属性/天赋无默认音效；BGM 仅进入游玩（Playing=5）
切世界，天赋/属性保持 `home`；心形里程碑 SR/SSR 三档文案、点击 toggle 显示/隐藏与切页签重置；
原版字体 `Isekai PingFang` 加载成功（`ui-art-ready` + `document.fonts.check` + computed font-family）；
源码锚点检查 Loading `LaadingAuido`、`show_end` back、羁绊升级 `UpAudio`。
`tools/e2e_media.mjs` 同步按此 BGM 时机验证（`home` → 进入游玩 `magic` 并缓冲）。
`restoration-worldcut`（`tools/test_restoration_worldcut.mjs`，全量门禁）覆盖 WorldCutTo（ADR-0099 rAF 逐帧）：
魔幻 hold 0.12s + 1.0s Disk 旋转 -360°*smooth/淡出，修仙 1.15s 左右云层 x=-1368-1938*smooth /
1125+2187*smooth，CanvasScaler Expand scale=min(w/1080,h/1920)，尺寸/位移/alpha 与 smoothstep 公式逐项校验，
无 CSS keyframes，回调立即切 `screen-play`，`?fast=1` 跳过过渡层，过渡层 hold+total 后移除。
`PlayingPage` 明亮主题（ADR-0083）：`tools/extract_ui_variants.py` 提取 8 张 150×58 修仙 HUD 米色变体
（`xiu_*`），`m4-ui` 校验映射/manifest/CSS；`test_restoration_play_ui` 验证行卡/作者/选项/三角未回归；
`tools/extract_ui_variants.py --check` 逐像素校验 8 张变体。
`screen-adaptation`（`tools/test_screen_adaptation.mjs`，全量门禁，ADR-0084/0085）自起临时静态 HTTP 服务
（避免 `file://` 下 WebGL 本地纹理限制导致 Spine 降级）覆盖三档屏幕适配：
桌面 1366×768 / 1024×768 / 1920×1080（`#app` 铺满视口、主页左右两栏、世界选择为原版 ChoseWorldBg 居中面板 +
MohuBg 模糊背景 + 2×2 四张原版卡片且无旧暗色遮罩/角标、天赋/属性两列网格、
≥1040px 宽时游玩 HUD 单行 8 列 + 880px 居中卷轴、羁绊左立绘右信息两栏且一屏内、立绘画布 ≥2× 超采样、
待机动画持续播放、聊天动画 5.33s 后恢复待机不冻结、换动作后继续播放）、
手机 390×844（竖屏单列铺满、主页一屏内、羁绊立绘 2× 超采样且区域加高）、
异型屏 393×852（安全区 top 47 / bottom 34：主页/游玩内容与底部按钮避开刘海和手势条）、
844×390 左右安全区 21/21（9:16 居中舞台 + 卷轴按非对称安全区收窄）；并断言适龄提示入口已移除、
原版主题下重开按钮隐藏、无 JS 报错；共 137 项断言（ADR-0086 世界选择原版美术、ADR-0087 桌面存档工具对齐、ADR-0088 天赋页标题等比与底部四按钮同风格等宽等高、ADR-0089 桌面主菜单飘带齐平与礼包图标完整显示；ADR-0102 起安全区改用 CDP `Emulation.setSafeAreaInsetsOverride` 注入并断言真实 `env(safe-area-inset-*)` computed 值，新增 2 项环境管线断言）。
`restoration-bond`（`tools/test_restoration_bond.mjs`）覆盖：每角色默认礼物次数 5/10、SSR 锁定/解锁与独立次数、满级/次数/灵元校验、
`bonus_today/bonus_text`、`talk_stage/talk_for`、`refresh_daily_reset` 分支、礼包码 `max` 与 `upDateTalentsCount`、随机世界/双页签静态接线。
ADR-0074 另加 `restoration-bond-ui`（`tools/test_restoration_bond_ui.mjs`，全量门禁）：talk_root 隐藏/5s 自动隐藏、
`talk_cycle` 顺序、切角色重置、GiftDragItem 拖拽 0.35 屏高阈值与普通 click 送礼；
ADR-0075 起还覆盖礼物面板默认隐藏/打开重建 7×2 网格、原版提示/次数、滚动锁与恢复、
`×`/背景层/Escape 关闭。

## 35. CI fast gate

`.github/workflows/ci.yml`：

- ubuntu-latest、Node 24、Python 3.12；
- 安装 sql.js/fake-indexeddb 到 `_ci_deps/sqlite-wasm-validation`；
- 运行 `node tools/check.mjs --json`；
- 上传 `check-summary.json` 和 `_tmp/check/**`。

`check.mjs` 支持：

```text
ISEKAI_DEPS_ROOT
CHROME_PATH
requiresSource
```

没有 `source/*.apk` 时 reverse 步骤自动 skip，fast gate 仍可运行。
详见 `deploy/CI.md`。

### 浏览器依赖参数化

```text
tools/paths.mjs
```

统一导出：

```text
ROOT / WORKSPACE_TMP / TMP_ROOT
E2E_DEPS
STORE_DEPS
API_LIBS
CHROME
```

所有 E2E/测试脚本不再硬编码 `D:/dshWork/_tmp/...` 或 Chrome 路径。
临时数据库使用 `TMP_ROOT`。

### Full gate

手动触发：

```text
workflow_dispatch -> full=true
```

安装 puppeteer-core、sql.js/fake-indexeddb、argon2-cffi，运行：

```bash
node tools/check.mjs --all --json
```

上传 `check-summary.json`、`_tmp/check/**`、`docs/shots/**`。

## 36. 开源资源合规守卫

```powershell
python tools\test_resource_guard.py
python tools\repo_guard.py            # git repo 内检查 tracked
python tools\repo_guard.py --staged   # pre-commit
python tools\restore_assets.py --verify
```

禁止 tracked：

```text
source/ unpacked/ reverse/ assets/ saves/ _tmp/
web/data/spine.js web/assets/ docs/shots/
```

允许提交：`data/`、`web/data/magic.js` / `xiuxian.js` / `talents.js` / `meta-data.js`
等事件/文字数据。

恢复：

```powershell
python tools\restore_assets.py --auto --relay-base $env:ISEKAI_ASSET_RELAY
python tools\restore_assets.py --auto --server
python tools\restore_assets.py --from-apk
python tools\restore_assets.py --write-manifest
node tools\test_fallback_mode.mjs
```

`--auto` 顺序：本地资源 → relay → APK → 程序化 fallback。
`--server` 只检查同源资源，缺失时直接 fallback，不请求 relay。
`resource-manifest.json` 当前 **168 个文件**（`spine.js` + 155 贴图 + 1 字体 `pingfang_bold.ttf` + 8 音频 + 3 Spine），
relay（`https://relay.strongholdprotocolcsym.top:51695`）已镜像全部文件；`test_resource_guard.py`
同时覆盖 relay 下载 SHA 校验与非 ASCII 文件名（`健康游戏文案.png`）URL 编码回归；
APK 路径 dry-run 断言命令链包含 `tools/extract_font.py`，字体条目 `apkSource` 指向
`assets/fonts/pingfang_bold.ttf`（ADR-0082，长期 relay + APK 离线解析双通道）。

CSS/图片/音频/Spine 缺失时 `web/fallback.js` 会进入程序化简易模式：
占位图、静音、静态头像；文字数据也缺失时生成 8 条极简事件并允许走完一世。
`test_fallback_mode` 会拦截 `web/data`/`web/assets` 请求验证这一点，并断言兜底主题：
`html.ui-art-ready === false`、主页 CSS 标题/进入转生按钮伪元素文案/可见尺寸、`web/assets` 不触发字体加载。

浏览器资源链：

```powershell
node tools\test_resource_chain.mjs
node tools\test_resource_cache_protocols.mjs
```

验证：

- `local → relay → server → placeholder`；
- relay 可用不请求 server；
- relay 失败回退 server；
- 两者都失败使用占位图；
- **http 与 https 页面均能持久化缓存，刷新后不再请求 relay**。

CI 需要 secret `ISEKAI_ASSET_RELAY` 才能跑完整浏览器门禁；
fast gate 只要求文字数据存在。

### 加载链

```text
本地/离线：local -> relay -> APK -> procedural fallback
服务器版：same-origin -> procedural fallback（不请求 relay）
```

`--auto` 在两处都失败时返回 `mode=fallback`，退出码 0；
需要强制完整资源时再跑 `--verify`。

```powershell
cd D:\dshWork\_tmp\sqlite-wasm-validation
npm install sql.js@1.13.0 fake-indexeddb@6
```
