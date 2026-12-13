# 测试

> 六套自动化测试 + 一套无头模拟。全部是「跑一遍看结果」，不需要人工点。

## 1. 引擎无头模拟（最快，先跑这个）

```powershell
node tools/simulate.mjs 60
```

不开浏览器，直接把 `engine.js` 加载进 Node，跑 `60 × 2` 世。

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

会**自己拉起 `tools/serve.py`（8791 端口）**，然后跑两种打开方式。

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
