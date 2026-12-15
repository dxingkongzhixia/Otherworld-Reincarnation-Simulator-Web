# 交接单（下一会话从这里开始）

> 这份文件是给**新会话**的，不依赖任何聊天记录。
> 新会话的第一句话可以直接说：**「读 `docs/HANDOVER.md`，接着往下做」**。
>
> 项目已经处于**可玩、可测、文档齐**的状态，下面是「现在在哪」和「接下来做什么」。

> **v2 主线说明（2026-12-14）：** 后续开发以 GitHub 仓库当前 `main` 为准；请优先阅读 `docs/HANDOVER-V2.md`。
> 本地完整 APK 研究目录只作为参考，不要从其中复制原始 APK、解包物、素材、存档或生成资源到公开主线。
>
> **2026-12-15 换会话补充：** 本地完整工程路径是 `D:\dshWork\isekai-rebirth-simulator-full-20261214`；
> GitHub `main = 99edfcc` 已合并到本地，本地另有未推送的存档导入/导出 + 冲突 UI（ADR-0066）改动。
> 详细未推送清单、验证结果和下一步见 `docs/HANDOVER-V2.md` 顶部「2026-12-15 换会话状态」。

---

## 0. 三十秒现状

```powershell
cd D:\dshWork\isekai-rebirth-simulator
start web\index.html          # 立刻能玩（file://，存档走 localStorage）
python tools\serve.py         # 或者这条（http://，存档走 SQLite，自动开浏览器）
```

**六套浏览器 E2E + 一套无头模拟，全绿**：
`simulate`（无头）/ `e2e` / `e2e_meta` / `e2e_gift` / `e2e_media` / `e2e_run` / `e2e_award`（后两套是第七、八轮加的）。
最后验证时间：2026-12-13。

**已经做完的不要重做**，下面这些花了很多时间，回头重做纯浪费：

1. **Spine 立绘的加载方式** —— 被 `file://` 逼出来的特殊写法，改回常规 URL 加载会挂。见 `AGENTS.md` 第 6 条。
2. **单货币模型** —— 灵元 ＝ 未使用经验，同一个字段。拆回两个值就是错的。见 `SAVE-FORMAT.md §3`。
3. **双存档后端** —— localStorage 和 SQLite 自动探测，两条路都必须能跑。
4. **「进行中的一世」是第二份独立存档** —— 元进度跨世累积，这一世随生随灭；
   `run_save` 表 / `localStorage['isekai.run.v1']`，别和 `player_state` 混。见 `SAVE-FORMAT.md §5`。
5. **天赋有两套表示** —— `session.talentIds` 是纯 id 集合（等价原版 `PlayerMod.talentId`，`can_use` 判它），
   `session.talents` 只是天赋表里真有记录的那些（显示用）。羁绊解锁的 89–93 只进前者。

---

## 1. 上手要读的四份

按顺序，读完就能干活：

| 顺序 | 文件 | 读它干嘛 |
|---|---|---|
| 1 | `AGENTS.md` | 项目规则 + **8 条禁令**，先看这个避免踩雷 |
| 2 | `docs/INDEX.md` | 文档导航 |
| 3 | `docs/ARCHITECTURE.md` | 网页版每个文件负责什么、加载顺序、想加东西改哪 |
| 4 | `docs/SAVE-FORMAT.md` | 存档格式（原版三文件 + SQLite 表结构 + `/api/run`） |

要改规则/公式时再查 `docs/REVERSE.md`（逐方法反汇编伪代码）。

---

## 2. 环境事实（别猜）

| 项 | 值 |
|---|---|
| Python | **3.8.6**，脚本都做了兼容（`functools.cache` polyfill）；Pillow 太旧，用 `vendor/pylibs` 的 10.4 |
| Node | v24 |
| Chrome | `C:\Program Files\Google\Chrome\Application\chrome.exe` |
| puppeteer-core | `D:\dshWork\_tmp\e2e\node_modules`（**不在项目内**，`_tmp` 清空了要重装，见 `TESTING.md §7`） |
| ffmpeg | **没有**。音频降采样是用 `wave`+`audioop` 自己写的 |
| 模拟器 | 雷电 14 `D:\leidian\LDPlayer14`，**当前未启动**（APK 已装过） |
| 项目体积 | 346 MB（`assets/audio` 30 MB + `web/assets/audio` 16 MB 是两份） |

---

## 3. 接下来做什么

按「性价比」排：

### ① 「经验雨」小游戏（✅ 第八轮完成）

原版在**灵魂强化页**有一阵「奖励球雨」：球从左右两侧飞出、按曲线落到两侧，点中就进灵元池。
网页版已接入 DOM/CSS 经验雨：一世结束把经验拆成 20–29 颗球，进入灵魂强化页后逐颗点击入账。

反汇编已补全，详见 `docs/REVERSE.md §6.1.1`。
反汇编已确认：`award_timer` 在 `refresh_award` 中取 `Random.Range(1,4)` 秒，
`base=max(floor(level_exp/100),1)`，白/金球公式和 `localAwardNumber` 的 20–29 调试注入均已记录。
网页端新增 `tools/e2e_award.mjs`，断言「收集到的 exp 之和 === 灵元增量」及重复点击幂等。

### ② `describe_delta` 的两个字面量（小）

结构已完全还原并实现（`engine.js` 的 `describeDelta`），只有**前缀**和**分隔符**两个字符串拿不到
（IL2CPP 的 metadata usage 槽在 `.bss`、运行时才填，`stringliteral.json` 对不上）。

- 现在网页用 `属性 力量+3，魅力-1`（`DELTA_PREFIX` / `DELTA_SEP` 两个常量，改起来一行）
- 确认办法：模拟器里跑一条会改属性的事件，看日志行 —— **`adb input tap` 在这套 ARM 翻译层下会被丢弃**，
  只能手动点或真机

### ③ 抓一份真实存档做交叉验证（需要启动模拟器）

存档字段是从 `dump.cs` + 反汇编推出来的，**没有拿过真实存档文件**对照：

```powershell
adb shell "run-as com.aogenai.isekaisim cat files/PlayerData.dat"
```

能一次性确认 `SAVE-FORMAT.md §10` 里剩下的悬案（四项基础属性初值、`resetUnmber` 新档是不是 1、
`getTalentsCount` 与 `giftTalents` 的关系）。

> 顺便能验证：原版 `isekai_save.json` 是不是真的不存在（我们扫机器码得出「`save_system.save` 无调用者」，
> 文件层面没验证过）。

### ④ 天赋数值字段消费（✅ 当前二进制已核查）

`PropertyController.enter_life` 会把手动分配的基础属性写入 `PlayerMod`，随后只把
`TalentSelection.chosen` 中的天赋 id 加入 `PlayerMod.talentId`；当前 `TalentController.submit`
和整条开局调用链均未读取 `TalentData` 的八维数值字段。因此网页端已移除「选天赋直接加属性」的自定义增强。
数值字段是否在未覆盖的 UI/运行时路径消费，仍可用真机开局属性或事件门槛交叉验证。

### ⑤ 都市世界（**卡死，别碰**）

原版自己都写着「游玩页面待接入」，`world` 表里有数据但没接。网页版同样禁用。要做只能自己编，不算复刻。

### ⑥ 可选打磨

- `ismain == 2` 的自动连播事件：✅ 已补。`Session.enter` 为每条历史记录保留独立属性变化，
  `app.js` 按本次转场新增的 history 区间逐条渲染，因此自动链中的中间事件和 delta 都会出现在日志。
- 世界选择页/结算页历史 `lives`：✅ SQLite 主菜单已显示最近 10 世，file:// 无流水时隐藏。

---

## 4. 第七轮做了什么（2026-12-13）

> 这一轮把 `docs/REVERSE.md §6` 里三条「还没还原」变成了「已还原」，并修掉两个引擎暗坑。

### 4.1 引擎修正（有反汇编证据，影响所有玩法）

| 问题 | 原因 | 修法 |
|---|---|---|
| `branchyears` 的 `number%` 概率从不生效 | `build_web_data.py` 的 `FIELDS` 里没有 `number`，`F.number` 是 undefined → `branch_year_ok` 恒 false | `FIELDS` 末尾加 `number`，`engine.js` 的 `F` 加 `number: 41`，**重跑了数据生成** |
| 事件发的天赋从未生效 | `applyEvent` 里用了不存在的 `rec.isTalentId`（只有 `talentId` 是前置要求） | 加 `get isTalentId()`，天赋改成 `talentIds` 集合，`canUse`/`applyEvent` 都走它 |

→ `web/data/magic.js` / `xiuxian.js` / `talents.js` 已重新生成（生成物，别手改）。
效果：`simulate` 里修仙世界平均事件 66 → 73、覆盖事件 504 → 575（天赋与分支事件真的开始生效了）。

### 4.2 天赋 89–93 接入（`REVERSE.md §5.3`）

- `friendship_store.apply_talents` 完整读出：SR ≥5/15/20 → 89/90/91；SSR ≥5/15 → 92/93；
  `add_talent` = `Contains` 后再 `Add`
- **它们只是 id，天赋表里没有这几条记录**：数据侧验证修仙世界有 20 条事件要求这几个 id
  （89/90/91 各 9 条，92/93 各 1 条），魔幻世界没有
- 落点：`meta.js` 的 `bondTalents()` / `bondTalentIds()`，`app.js` 开局并入，羁绊页多一行「羁绊天赋」

### 4.3 属性变化文案（`REVERSE.md §2.12`）

`game_session.describe_delta` 逐句还原；`Session.describeDelta()` 实现，日志里单独一行 `.entry.delta`。
只剩前缀/分隔符两个字面量（见 §3 ②）。

### 4.4 中途续玩（`REVERSE.md §2.13`、`SAVE-FORMAT.md §5`）

**重要发现：原版 `save_system.save` 全库没有调用者**，`PlayingController.OnEnable` 也没有「继续」分支 ——
`isekai_save.json` 从来没被写过，是作者写了没接线的死代码。网页版按 `game_session.restore` 的语义接上：

- 每条事件后落一份（`extras` 额外带 world/seed/消耗集合/天赋 id/日志——原版 `restore` 会丢这些）
- 主菜单出现「继续上一世」（`#btn-resume`），点进去回到原事件、原属性、原消耗集合
- 一世结束/主动重开 → 存档作废

### 4.5 测试与文档

- 新增 `tools/e2e_run.mjs`（39 条断言，file:// + SQLite 两种后端，自带 `serve.py:8793`、库在 `_tmp`）
- `tools/e2e_meta.mjs` 加了羁绊天赋阶梯断言
- 更新了 `REVERSE.md`（§2.5b / §2.12 / §2.13 / §5.3 / §6 / §6.1）、`SAVE-FORMAT.md`（§5/§7/§8/§9/§10）、
  `ARCHITECTURE.md`、`TESTING.md`、`AGENTS.md`

---

## 5. 最近踩过的坑（省点时间）

| 现象 | 原因 |
|---|---|
| `pixi.Assets.load('x.json')` 报 `Failed to fetch` | `file://` 下 fetch 被 CORS 拦。**别再改回 URL 加载** |
| Spine 报 `Animation not found: 0` | spine 3.8 的 `skeletonData.animations` 是**数组**，要用 `a.name` |
| 页面 `file://` 下白屏 | 用了 `type="module"` 或没包 IIFE |
| 存档写不进库 | 没跑 `serve.py`，或页面是 `file://` 打开的（看页脚） |
| `no such column: currency` | 旧 v1 库。删掉 `saves\isekai.db` 重建（v2 已取消该列） |
| PowerShell 里 `'Class$$method'` 匹配不到 | **一定要加引号**，`$$` 会被当成 PowerShell 自动变量 |
| 反汇编里字符串常量解析不出来 | metadata usage 槽在 `.bss`，运行时才填；`stringliteral.json` 的地址是**另一张**字面量表，对不上。别在这上面耗超过 20 分钟 |
| 扫调用点只扫 `bl` 会漏 | `b`（尾调用）也要扫；`tools/a64dis.py` 只按方法反汇编，交叉引用得自己扫机器码 |
| `spawn_award` 这类大函数一次反汇编截断 | `a64dis.py` 第 6 个参数是**起始偏移**（十六进制，会加到 VA 上），分段读 |
| e2e 断言「玩 6 步必出现属性变化」会随机挂 | 事件路径取决于种子；要断言就**循环推进直到出现**，别写死步数 |

---

## 6. 改之前先看这几条

1. **加元进度字段要改四处**：`meta.js` 的 `blank()`、`store.js` 的 `STATE_KEYS`、
   `serve.py` 的 `PLAYER_COLS`/`DEFAULTS`、`db/schema.sql`（并升 `schema_version`）
2. **加「进行中的一世」字段要改四处**：`engine.js` 的 `toSaveData`/`restore`、`store.js` 的
   `loadRun`/`saveRun`、`serve.py` 的 `read_run`/`write_run`、`db/schema.sql` 的 `run_save`
3. **`web/data/*.js` 全是生成物**，改脚本重跑，别手改
4. **`source/` 里的 APK 永不修改**
5. 素材版权归原作者（aogenai），**本地研究用，不外发、不提交仓库**
6. `schema_version` 现在是 **3**（v3 只是新增 `run_save` 表，`CREATE TABLE IF NOT EXISTS` 幂等，旧库不用迁移）

---

## 7. 为什么上一轮慢，下一轮怎么快

上一轮 60% 的时间花在「探路」而不是「写码」上：

- Spine 那套加载链路是**读 pixi-spine 压缩源码 + 浏览器里反复试**试出来的（试了 5 种策略）
- 存档格式纠正靠**逐条反汇编 + 交叉验证三个方法**才对上
- 音频降采样是因为发现没有 ffmpeg，临时用标准库造了个替代方案

第七轮的经验：**先扫调用点再读函数**最快。`apply_talents` 本来没人知道在哪调用，
扫一遍 `bl` 就落到 `PlayingController.begin_life`，顺带发现 `PlayerMod.talentId` 是天赋的真容器、
`save_system.save` 一个调用点都没有 —— 三个结论一次拿到。
扫机器码的小脚本思路见 `REVERSE.md §2.13` 的结论（脚本本身是临时件，要的话十几行重写一个）。

这些结论现在都写进文档了，**下一轮直接引用，不要重新推导**。
如果新任务又要探路，建议先估一下「这个不确定性值不值得花时间」，超过 20 分钟没有进展就先记录并换路。
