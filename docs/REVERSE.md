# 程序逻辑还原（libil2cpp.so 反汇编）

> 工具链：Il2CppDumper → `script.json`（55832 个方法的地址与签名）→ `tools/a64dis.py`（capstone 反汇编 + call 目标标注）
> 未使用 Ghidra（GitHub 大文件下载被限速），但关键方法的控制流已完整读出，见下。
> 反汇编器：`python tools/a64dis.py <libil2cpp.so> reverse/script.json <方法名片段> [指令数] [起始偏移hex]`

---

## 1. 数据结构（字段偏移来自 dump.cs）

### event_record

| 偏移 | 字段 | 偏移 | 字段 |
|---|---|---|---|
| 0x10 | id | 0x78 | ismain |
| 0x18 | pid | 0x80 | type |
| 0x20 | years | 0x88 | site |
| 0x28 | branchyears | 0x90 | issite |
| 0x30 | number | 0x98 | profession |
| 0x38 | weight | 0xA0 | isprofession |
| 0x40 | content | 0xA8 | talent_id |
| 0x48 | author | 0xB0 | istalent_id |
| 0x50 | like | 0xB8 | deltalent |
| 0x58 | dislike | 0xC0… | str wit mag fam phy lick agi charm |
| 0x60/0x68 | yes / no | 0x100… | is*, less* |
| 0x70 | jump | | |

### game_state

`year@0x10, str@0x14, wit@0x18, physique@0x1C, fam@0x20, phy@0x24, lick@0x28, agi@0x2C, charm@0x30, site@0x34, profession@0x38, event_id@0x3C, ended@0x40`

> **关键发现：`physique` 与 `phy` 是两个字段。** 用事件文案「（体质+N）」与字段增减做交叉验证，命中 649 次：
> - 中文「修为」= 字段 **`phy`**
> - 中文「体质」= 字段 **`mag`**（历史命名残留，`mag` 并不是魔法）
> - 所以八维数组顺序是：力量 str、智慧 wit、体质 mag、家境 fam、修为 phy、运气 lick、敏捷 agi、魅力 charm

### game_session

`state@0x10, current@0x18, finished@0x20, finish_reason@0x28, last_delta_text@0x30, life_year@0x38, db@0x40, rng@0x48`

---

## 2. 已完全还原的方法

### 2.1 `game_state.can_use(record)` — 事件可用性判定

```
for i in 0..7:
    v = get_attr(i)
    if (v <  is_for(i))   return false     // isX 是下限
    if (v >= less_for(i)) return false     // lessX 是上限
if (parse_int(record.talent_id) >= 1 && !talents.Contains(that_id)) return false
if (parse_int(record.isprofession) >= 1 && profession != isprofession) return false
if (parse_int(record.site) >= 1 && site != site_field) return false
return true
```

- `less*` 的「无门槛」值是 **100000 起**（数据里出现 100000 / 100001 / 100002 / 250000）
- `talent_id` / `isprofession` / `site` 是**前置条件**，不是效果

### 2.2 `event_database.is_available(record)`

```
return !consumed.Contains(parse_int(record.id))
```

只是个「已消耗集合」查询。`consumed` 在 `apply_event` 里由 **`ismain == 1`** 的事件写入（见 2.5）。

### 2.3 `event_database.branch_year_ok(record, year, rng)`

```
s = (record.branchyears ?? "").Trim()
if (s.Length == 0) return false
parts = s.Split('-')
if (parts.Length < 2) return false
a = int.Parse(parts[0]); b = int.Parse(parts[1])
if (a > year) return false
if (b < year) return false
return rng.Next(0, 100) < parse_int(record.number)   // number 是百分比概率
```

### 2.4 `event_database.pick_father_event(year, state, rng)` — 每年事件抽取

```
candidates = []
total = 0
foreach rec in all:
    if (parse_int(rec.pid) != 0 && parse_int(rec.pid) != this.world_id) continue
    if (!is_available(rec)) continue
    if (parse_int(rec.years) != year && !branch_year_ok(rec, year, rng)) continue
    if (!state.can_use(rec)) continue
    w = parse_int(rec.weight)
    if (w < 1) continue
    candidates.Add(rec); total += w
return candidates.Count ? pick_weighted(candidates, total, rng) : null
```

→ **事件池 = `pid` 等于「人生根事件 id」的记录**；每年只抽 `years == 当前年龄` 的事件。

### 2.5 `game_session.apply_event(record, last_year)`

```
snapshot = snapshot_attrs()
current = record
state.year = life_year
apply_effects(record)          // 天赋增减 / 职业 / 地点
state.apply(record)            // 八维属性 += delta_for(i)
state.event_id = parse_int(record.id)
last_delta_text = describe_delta(record, snapshot)
if (parse_int(record.ismain) == 1) db.consume(record)     // 只出现一次
year_change(record, last_year)
state.ended = (parse_int(record.type) == 1 || == 2)
```

### 2.5b `game_session.apply_effects(record)`

```
// 1) istalent_id(0xB0) >= 1：获得天赋
if (!PlayerMod.talentId.Contains(id)) PlayerMod.talentId.Add(id)      // PlayerMod.talentId 是 static List<int>，偏移 0x30
// 2) deltalent(0xB8) >= 1：移除天赋
PlayerMod.talentId.Remove(id)
// 3) profession(0x98) >= 1 → state.profession = value
// 4) issite(0x90)  >= 1 → state.site = value
```

> 注意三个天赋字段语义不同：`talent_id`(0xA8) 是**前置要求**（见 `can_use`），
> `istalent_id`(0xB0) 才是**获得**，`deltalent`(0xB8) 是**移除**。
> 这个方法里**没有**给天赋加属性，天赋加成发生在选择天赋时（TalentSelection）。
> 天赋的「容器」是 `PlayerMod.talentId`（`static readonly List<int>`，`PlayerMod` = TypeDefIndex 3706，字段偏移 0x30），
> 一个**纯 id 列表**：事件要求的 `talent_id` 只要在这个列表里就算满足条件，
> 天赋表里有没有同名记录不影响判定。

### 2.6 `game_session.year_change(record, last_year)`

```
if (!record || !db.life_root) return
if (parse_int(record.pid) == db.world_id) {          // 属于当前人生
    if (record.branchyears.Trim().Length >= 1) year += 1
    else if (year == last_year) year = last_year + 1
    else year = year + last_year
} else {
    if (parse_int(record.years) < 0) year = year + last_year   // 只有负数年份才推进
}
```

→ 正常情况**每进入一条属于当前人生的事件年龄 +1**，与原版截图里 2岁/3岁/4岁 的连续推进一致。

### 2.7 `game_session.proceed()`

```
if (finished) return false
if (!current) return false
t = parse_int(current.type)
if (t == 1 || t == 2) { finished = true; reason = ""; return false }   // 一世结束
if (current.has_choice) return false                                   // 等玩家选
if (!IsNullOrWhiteSpace(current.jump))
    next = pick_jump_target(current, state, rng)      // jump 可以是逗号分隔的候选
else
    next = pick_father_event(life_year, state, rng)
if (!next) { finished = true; reason = ""; return false }
return enter(next, <last_year>)
```

### 2.8 `game_session.enter(record, last_year)`

```
apply_event(record, last_year)
for (guard = 1000; guard-- > 0; ) {
    if (parse_int(current.ismain) != 2) return true       // ismain==2 才自动连播
    next = jump ? pick_jump_target(...) : pick_father_event(life_year, ...)
    if (!next) { finished = true; return false }
    apply_event(next, ...)
}
```

→ **`ismain == 2` 是「自动连播」事件**，不需要玩家点击。

### 2.9 `game_session.start(db, seed)`

```
db = database
rng = new Random(seed == 0 ? Guid.NewGuid().GetHashCode() : seed)
state = new game_state
state 初始值从存档（PlayerSaveData：powerAtt/wisdomAtt/physiqueAtt/familyAtt）拷入
current = db.life_root
finished = false; reason = ""
if (life_root) apply_event(life_root, 0) else { finished = true; reason = "无人生根" }
return current != null
```

### 2.10 `event_database.find_life_root(root_id)`

```
if (root_id >= 1) life_root = get(root_id)          // 直接指定
if (!life_root) {
    counts[pid] += 1  for every record with years == 0
    选出 records 中 years==0 且 counts[id] 最大的一项（并列取 id 更小的）作为 life_root
}
world_id = parse_int(life_root.id)
max_year = max(parse_int(rec.years)) for rec where rec.pid == world_id
```

### 2.11 `event_database.pick_jump_target(source, state, rng)`

```
if (!source || IsNullOrWhiteSpace(source.jump)) return null
foreach part in source.jump.Split(','):
    id = parse_int(part); if (id < 1) continue
    rec = get(id);            if (!rec) continue
    if (!is_available(rec))              continue
    if (!state.can_use(rec))             continue
    w = parse_int(rec.weight); if (w < 1) continue
    list.Add(rec); total += w
return list.Count ? pick_weighted(list, total, rng) : null
```

→ `jump` 是逗号分隔的候选集，按**目标事件自己的 weight** 加权。

### 2.12 `game_session.describe_delta(record, before)` — 属性变化文案

```
parts = new List<string>()
for i in 0..7:
    d = state.get_attr(i) - before[i]
    if (d == 0) continue
    parts.Add(ATTR_NAMES[i] + (d > 0 ? "+" : "") + d.ToString())
return parts.Count ? 前缀 + String.Join(分隔符, parts) : ""
```

- `ATTR_NAMES`（`game_state` 静态数组，`ATTR_NAMES` 偏移 0x0）顺序就是八维：
  力量 / 智慧 / 体质 / 家境 / 修为 / 运气 / 敏捷 / 魅力
- 负数不加符号（`ToString()` 自带 `-`），正数补 `+`
- 结果写回 `game_session.last_delta_text`（0x30），由 `PlayingController.append_current` 显示
- ⚠ **两个字符串字面量（前缀、间隔符）没静态拿到**：它们是 IL2CPP 的 metadata usage 槽
  （`adrp x8,#0x15fb000; ldr x8,[x8,#0x6d0]` 再 `ldr` 一层），槽在 `.bss` 里、运行时才填；
  `reverse/stringliteral.json` 里的地址是另一张字面量指针表，对不上槽。
  网页版按游戏内既有字面量取了 `"属性 "` + `"属性 力量+3，魅力-1"` 的拼接（见 `engine.js` 的
  `DELTA_PREFIX` / `DELTA_SEP`）。要确认只能上模拟器抓一局带属性变化的事件。

### 2.13 中途存档：`save_system.save` / `game_session.restore`

**先说结论：原版从没写过 `isekai_save.json`。** `save_system.save`（VA `0xA7CBE8`）、
`exists`（`0xA7CBD4`）、`load`（`0xA7CD8C`）、`delete`（`0xA7CED8`）在整个 `.text` 里
**一条 `bl`/`b` 调用都没有**（扫全段机器码确认），`PlayingController.OnEnable` 只做背景切换 + `begin_life`，
没有「继续」分支。所以这套存档是作者写了但没接线的死代码。

`save_system.save(session)` 的字段搬运（照抄，用于网页版对表）：

```
save = new save_data()
save.version  = 1
save.event_id = state.event_id        // 0x3C
save.year     = state.year            // 0x10
save.ended    = state.ended           // 0x40
save[0x20..0x2F] = state[0x14..0x23]  // 力量 智慧 体质 家境
save[0x30..0x3F] = state[0x24..0x33]  // 修为 运气 敏捷 魅力
save[0x40..0x47] = state[0x34..0x3B]  // site, profession
File.WriteAllText(save_path, JsonUtility.ToJson(save, true))
```

`save_system.load()`：`File.Exists` → `JsonUtility.FromJson<save_data>` → `version == 1` 才返回，
否则返回 null。

`game_session.restore(db, save)`：

```
rng = new Random(new Guid().GetHashCode())     // 每次随机，不恢复原种子
state = new game_state
state.copy_from(save)                          // 上表逆向搬运 + ended
finished = false; finish_reason = ""
current = db.get(save.event_id)
if (current != null) { life_year = state.year + 1; state.ended = save.ended }
else { finished = true; reason = <错误串> }
return current != null
```

> 注意 `life_year = state.year + 1`：续玩后**下一条**事件按「存档年龄 + 1」推进。
> `consumed` 集合与 `PlayerMod.talentId` 都不在 `save_data` 里，原版即便接线也会丢这两样。

---

## 3. 由此修正的复刻规则

| 之前的猜测 | 实际规则 |
|---|---|
| 沿 `pid == 当前事件.id` 往下走树 | 从 `pid == 人生根id` 的**事件池**里按年份抽 |
| 属性门槛只看 `lessX` | `isX` 是下限、`lessX` 是上限，两者同时生效 |
| 死亡靠文案关键词 | `type ∈ {1,2}` 直接结束一世 |
| 事件一律需要点击 | `ismain == 2` 自动连播 |
| 寿命随机 | 没有固定寿命；抽不到事件（池耗尽 / 年份缺口）就结束 |
| 每步加年份 | 只有属于当前人生（`pid == world_id`）的事件才 +1 岁 |

---

## 4. 元进度系统（灵魂强化 / 灵魂羁绊）

### 5.1 灵魂强化

```
SoulStrengthenController.exp_for_level(level) = (5*level + 3) * level + 100
```

`upgrade_once()`：

```
if (data.unExperience < 1) return
level_exp = exp_for_level(data.level)
gain     = level_exp > 99 ? level_exp / 100 : 0      // 单次吸收量
take     = min(gain, data.unExperience)
data.unExperience    -= take
data.useProgressExp  += take
if (data.useProgressExp < level_exp) { save(); return }
do {
    data.useProgressExp -= level_exp
    data.level          += 1
    data.attribute      += 1
    level_exp = (5*data.level + 8) * (data.level + 1) + 100   // = exp_for_level(level)
} while (data.useProgressExp >= level_exp)
```

> 注意单次吸收量是 `level_exp / 100`（0 级时只有 1 点），原版配套的是**长按连发**按钮（`ButtonLongPress`）。

```
add_power/wisdom/physique/family:  if (attribute >= 1) { attribute -= 1; 对应属性 += 1 }
reset_points:                      if (resetUnmber > 0) {
                                       resetUnmber -= 1
                                       attribute += powerAtt + wisdomAtt + physiqueAtt + familyAtt
                                       四项清零
                                       unUsedTime = DateTime.Now.ToString()
                                   }
```

### 5.2 灵魂羁绊

```
level_cost(level, role_id):
    x = max(level, 0) + 1
    role_id == 0 (SR) : 13x³ + 9x² + 100
    否则 (SSR)        : 18x³ + 10x² + 800

need_next(role)      = level > 19 ? 0 : level_cost(level, role.id)
total_exp(role)      = role.exp + Σ level_cost(i, role.id) for i in 0..level-1 (i <= 18)
add_exp(role, n)     = 经验累加后循环扣减升级，返回升级数；level 上限 20
bond_tier(level)     = level > 19 ? 3 : level > 14 ? 2 : level > 4 ? 1 : 0
ssr_unlocked(data)   = role(0).level > 4          // SR 好感 5 级解锁 SSR
```

界面侧（`SoulBondController`）：SR/SSR 双页签、5 颗里程碑心、礼物面板（`friendship_gift.price` 用灵元购买）、每日礼物次数（`gift_number / gift_number_max`）、对话（`talk_for(role, level, now, day_offset)` 按天轮换）。

### 5.3 羁绊天赋 89–93（`friendship_store.apply_talents` / `add_talent`）

`PlayingController.begin_life`（VA `0xA85CFC`）在 `game_session.start` 之前有一句：

```
friendship_store.apply_talents(PlayerMod.talentId, friendship_store.load())
```

`apply_talents(List<int> talents, friendship_save data)`（VA `0xA79B94`，已完整读出）：

```
sr  = role(0, data); ssr = role(1, data)
if (sr != null) {
    if (sr.level  >= 5)  add_talent(talents, 89)     // 0x59
    if (sr.level  >= 15) add_talent(talents, 90)     // 0x5a
    if (sr.level  >= 20) add_talent(talents, 91)     // 0x5b
}
if (ssr != null) {
    if (ssr.level >= 5)  add_talent(talents, 92)     // 0x5c
    if (ssr.level >= 15) add_talent(talents, 93)     // 0x5d
}

add_talent(list, id):  if (!list.Contains(id)) list.Add(id)
```

要点：

- 五个 id **只进 `PlayerMod.talentId`**（纯 id 列表），不进天赋池、不给属性加成
- 它们的作用是 `can_use` 的前置条件：`assets/textassets/talents_*.txt` 里**根本没有 89–93 这几条记录**
- 数据侧验证：修仙世界（events_xiuxian）里有 20 条事件要求 `talent_id ∈ {89,90,91,92,93}`
  （89/90/91 各 9 条，92/93 各 1 条），魔幻世界没有
- 阈值是 5 / 15 / 20（SR）与 5 / 15（SSR），不是羁绊档位 `bond_tier` 的 4/14/19

---

## 5. 礼包码（GiftCodeController）

数据结构：

```
GiftCodeEntry { string code; int experience; int talents; }
GiftCodeTable  { GiftCodeEntry[] codes; }
```

- `load_codes()`：`Resources.Load<GiftCodeTable>(...)` 读表
- `find_code(input)`：遍历表，`entry.code.Trim().ToLower() == input`（**不区分大小写**）
- `is_used(used, code)`：`used.Split('|')` 后逐项比较，已用码以 `|` 分隔存在存档里
- 兑换成功：`unExperience += experience`，天赋 +talents，并把 code 追加进 used 串

**码表本体就在 APK 里且是明文**（`assets/bin/Data/901097d0111b1ed459f2a9f1a109d6dc`，456 字节）：

```json
{"codes":[
  {"code":"白洛竹一米五","experience":1000000,"talents":0},
  {"code":"苦茶不加糖","experience":1000000,"talents":0},
  {"code":"test","experience":100,"talents":0}
]}
```

---

## 6. 仍未还原 / 已知偏差

已经补上的（第四轮，用 UnityPy 导出 TextAsset 后确认）：

- **礼物表**：`assets/textassets/bond_items.txt` —— 14 件礼物，列为
  `id,name,price,Monday..Sunday`，**每个星期给的经验不同**（如「胭脂」平日 1500、周三 1800）。
  网页版 `meta.js` 已直接读这份真实数据，`giftExp(gift, weekday)` 取对应列。
- **羁绊对话**：`assets/textassets/bond_talks.txt` —— 10 个等级 × 7 天，文本带 `<color=#FF0000>` 富文本标签，
  网页版 `Meta.talkFor(level, weekday)` 取用并剥离标签。
- **礼包码表**：`assets/textassets/gift_codes.txt`（与 `assets/bin/Data/901097d0…` 同一份），3 条。

第五轮补上的（音频 / 立绘 / 存档）：

- **音频**：8 段 AudioClip 已接入网页（BGM 三首 + 音效五类），见 `ASSETS.md §2`。
- **Spine 立绘**：`skeleton.txt` + `atlas.txt` + `bailuozu.png`（3.8.99，78 骨 / 5 段动画）
  已用 pixi-spine 跑起来，挂在灵魂羁绊页。原版对应字段是 `SoulBondController.spine`（类型 `SoulBondSpine`）。
- **存档格式**：`PlayerData.dat` **不是二进制**，是 `JsonUtility` 的 JSON；
  同目录还有 `friendship_save.json` 和 `isekai_save.json`。三个文件的字段与偏移全部拿到了，
  见 [SAVE-FORMAT.md](SAVE-FORMAT.md)。
- **⚠ 灵元 ＝ 未使用经验**：两者是同一个字段 `PlayerSaveData.unExperience`（偏移 0x24）。
  证据在 `send_gift` 与 `debug_add_currency` 的反汇编里。**这一条推翻了早期「双货币」的复刻实现。**
- **新存档默认值**：`PlayerDataStore.load` 在无存档时新建对象，只把 `resetUnmber` 置 1。

仍未还原：

- `describe_delta` 的**前缀 / 分隔符两个字符串字面量**（结构已还原，见 §2.12）
- 礼包码里的 `talents` 数值含义（现有三条均为 0，无法验证）
- `TalentData` 八维数值字段的消费：当前 `PropertyController.enter_life` / `TalentController.submit`
  调用链只注册已选天赋 id，未发现读取这些数值字段；网页端不再擅自把它们加到开局属性。
  真机仍可通过开局属性或事件门槛做最终交叉验证。
- 「经验雨」小游戏：早期只读到一半，见 §6.1；2026-12-15 ADR-0073 已补全，见 §10
- `TalentRepository.roll` 与 `TalentSelection` 的完整选天赋流程（网页版自己按 weight 抽 3 个）

第六轮补上的（天赋 89–93 / 属性变化文案 / 中途续玩）：

- **`friendship_store.apply_talents` 接线**：见 §5.3，网页版 `Meta.bondTalentIds()` + `Session.addTalentId`
- **`describe_delta`**：见 §2.12，网页版 `Session.describeDelta()`，日志里单独一行
- **`save_system` / `restore`**：见 §2.13，网页版接了 `run_save` 表 + localStorage，主菜单「继续上一世」
- **引擎修正**：`number`（branchyears 百分比）之前没进数据表，导致 `branch_year_ok` 恒为 false；
  `istalent_id` 之前用错 getter（`isTalentId` 不存在），事件发天赋从未生效。均已修，数据已重生成。

### 6.1 「经验雨」已读到的部分（下一轮的起点）

`SoulStrengthenController`（TypeDefIndex 3761）相关字段与常量：

| 项 | 值/偏移 |
|---|---|
| `EnableAwardRain` | 0x120（开关） |
| `WHITE_AWARD_PRO` / `GOLD_AWARD_PRO` | 117 / 4（const） |
| `REPEAT_INTERVAL` | 0.04（长按连发） |
| `data` | 0x128（PlayerSaveData） |
| `level_exp` | 0x130 |
| `award_timer` / `which_award_number` | 0x140 / 0x144 |
| `award_exp_queue` / `award_exp_flowing` | 0x150 / 0x158 |
| 粒子点位 | AwardStartLeft/Right 0xC8/0xD0，AwardEndLeft/Right 0xD8/0xE0，AwardCurve 0xE8 |

已确认的控制流：

```
refresh_award()：
  if (!EnableAwardRain || data == null || data.localAwardNumber(0x54) < 1) return
  if (AwardRoot/AwardWhite/AwardGold 任一为空) return
  award_timer -= Time.unscaledDeltaTime
  if (award_timer <= 0) spawn_award()

spawn_award()：
  side = Random.Range(0, 2)                 // 左/右起点
  roll = Random.Range(0, 100)
  if (which_award_number > roll) { which_award_number = 1; template = AwardGold }
  else                            { which_award_number += 1; template = AwardWhite }
  // 金色奖励的间隔因此是「随机 0–99 个白球一次」，不是固定 4%
  base  = <0x130 level_exp 派生，看着像 level_exp / 100>   ← 还没逐条对齐
  白球 exp = round(base * 117 / (level + 117))
  金球 exp = base + level * 5
  exp = Random.Range(exp - w25, exp + w25)（w25 = max(?,1)）
  Instantiate(template) → 从 AwardStart{Left|Right} 飞到 AwardEnd{Left|Right}（走 AwardCurve）
  数字文本写到子物体 → 点击回调 collect_award(clone, exp)
  award_timer = <间隔，未读到>        ← 还没读到

collect_award(clone, exp)：
  data.localAwardNumber -= 1        // 剩余球数，refresh_award 用它决定还生不生
  award_exp_queue.Enqueue(exp)
  if (!award_exp_flowing) StartCoroutine(award_exp_flow())   // 逐颗飞进灵元池并刷新界面
  PlayerDataStore.save(data); Destroy(clone); render()
```

还缺三件事就能复刻：① `award_timer` 的重置值（spawn 尾部）、② `base` 到底是不是 `level_exp/100`、
③ `localAwardNumber` 是谁在什么时候加上的（大概率是 `PlayerSaveData.awardFrequency` 0x58 相关）。

### 6.1.1 第八轮补全（经验雨剩余三项）

逐段反汇编 `refresh_award` / `spawn_award` / `collect_award` / `debug_trigger_rain` 后，三项悬案已落定：

1. **`award_timer` 重置值**：不在 `spawn_award` 尾部，而在 `refresh_award` 调 `spawn_award` 前：
   `Random.Range(1, 4)`（Unity 整数上界排他）转 float 后写入 0x140，因此间隔为 **1/2/3 秒**。
   `OnEnable` 初始写入 `3.0f`，`debug_trigger_rain` 则写 0 立即触发。
2. **球值公式（2026-12-15 ADR-0073 重新逐指令核对，修正本条的早期误读）**：
   `level_exp`（0x130）由 `exp_for_level(level)` 得出。
   - `w25`（抖动半宽）= `max(floor(level_exp / 50), 1)`：`mul x10, level_exp, 0x51EB851F` 后
     `asr x10, x10, #0x24`（0x24=36，0x51EB851F ≈ 2^37/100，故为 /50）。
   - **白球**：`round_half_even(level_exp * 117 / (level + 117))`（float32 的 fdiv/fsub/fmul 顺序，
     `Math.Round` 的 .5 取偶由 modf 实现；不是 `base * ...`）。
   - **金球**：`lsl w8,w8,#2`（4*level_exp）→ `smull` 乘 0x51EB851F → `lsr #0x20` 取高 32 位 →
     `asr #4`，即 `floor((4 * level_exp * 0x51EB851F) / 2^36) + level * 5`
     （≈ `floor(8 * level_exp / 100) + level * 5`；早期文档的 `/100` 少乘了 2）。
   - 抖动：`Random.Range(exp - w25, exp + w25)`（int 上界排他），结果再 `max(..., 1)`。
   - RNG 调用顺序：`refresh_award` 先 `award_timer=Random.Range(1,4)`，`spawn_award` 再
     `side=Random.Range(0,2)` → `roll=Random.Range(0,100)` → jitter。
   - `which_award_number` 初始 1；`which > roll` 时出金球并重置为 1，否则 +1。
3. **`localAwardNumber`（0x54）来源**：`debug_trigger_rain` 写入 `Random.Range(20, 30)`，即 20–29；
   `collect_award` 每收一颗减 1。对整段游戏代码扫描后，没有发现 `awardFrequency`（0x58）的读写或由事件数计算球数的调用点，
   所以正常值只能来自存档字段或外部初始化，不能据此推导。原版 `refresh_award` 只检查
   `localAwardNumber >= 1`，没有“已生成球数”上限；ADR-0073 的网页模型按 20–29 颗预生成一轮并逐颗释放，
   以保持 v2 `awardRain` 快照可持久化（有意缩小原版无限补球的行为）。

---

## 7. 2026-12-15 ???? M1 ?????????

???? M1 ?????????????????????????????????? `docs/decisions/ADR-0067-gameplay-restoration-m1.md`?
???? VA?`tools/a64dis.py` ? `unpacked/lib/arm64-v8a/libil2cpp.so` + `reverse/script.json` ????

### 7.1 ?????GameFlow?

`GameStates`?TypeDefIndex 3725????

```text
Advice=0, Loading=1, Start=2, Talent=3, Property=4, Playing=5
```

- `WorldSelectController.select(world)`?`0xA9C6D4`??? `WorldSelection.current_world`??
  `TalentSelection.begin()`????????`GameFlow.SetState(3)` ? **?????**?
- `TalentController.submit()`?`0xA9A47C`??`can_submit()` ???? `needs_roll`?`GameFlow.SetState(4)` ? **?????**?
- `PropertyController.enter_life()`?`0xA8BF00`??? `PlayerMod`??????`WorldCutTo.play(...)` ??
  `GameFlow.SetState(5)` ? **?????**?
- `PlayingController.rebirth()`?`0xA8889C`??`TalentSelection.begin()`??? `PlayerMod`/session/end_view?
  `save_system.delete()`?`GameFlow.SetState(2)` ? ?????Start??
- `PropertyController.back_to_talent()`?`0xA8C5E8`??`TalentSelection.clear_choice()`?
  `needs_roll=1`?`GameFlow.SetState(3)` ? ????????
- `TalentController.back_to_start()`?`0xA9A7A0`??`clear_choice()`?`needs_roll=1`?`GameFlow.SetState(2)` ? ?????
- `WorldSelectController.pick_random()`?`0xA9C7F4`??`Random.Range(0,2)` ???(0)/??(1)???????

????????? ? ?? ? ?? ? ????M1 ???????? ? ?? ? ?? ? ????

### 7.2 ????????TalentRepository / TalentSelection / TalentController?

- `TalentRepository.get_pool(world)`?`0xA7D248`?????????? JSON ?????
  **`hiddent == 1`** ????**?? `weight` ??**?`weight=0` ?????????????
- `TalentRepository.roll(count)`?`0xA7D08C`??
  - ??????? Fisher-Yates?
  - ?? i ? `pool.Count-1` ? 1?`j = Random.Range(0, i)`?Unity ???????`j ? [0, i-1]`???? i ? j?
  - ?? `GetRange(0, min(count, pool.Count))`?
- `TalentController.roll_talents()`?`0xA9976C`???? `shown`/`chosen`?`needs_roll`/`all_mode` ???
  ? `TalentRepository.roll(10)`?? 10 ????? `shown`???????
- `TalentSelection.begin()`?`0xA7D72C`???? `shown`/`chosen`?`needs_roll=1`?`all_mode=0`?
- `TalentSelection.clear_choice()`?`0xA7D800`????? `chosen`?`all_mode=0`??? `needs_roll`?
- `TalentController.can_submit()`?`0xA9A01C`??
  - `all_mode` ?? ? `chosen.Count > 0`?
  - ??? `shown.Count < 10` ? `true`????? 10 ??????????
  - ?? ? `chosen.Count == 3`?`MAX_CHOICE = 3`??
- `TalentController.toggle(view)`?`0xA9A584`??? `all_mode` ????? `chosen` ?? `all_mode=0`?
  ? `chosen.Contains(data)` ? Remove???? `chosen.Count <= 2` ? Add?
- `TalentController.select_all()`?`0xA9A10C`??? `shown` ????? `chosen`?`all_mode=1`?
  ?????**???? `submit()`**?????????????
- `TalentController.reroll()`?`0xA9A55C`???? `roll_talents()` + `update_status()`????/?????
- `TalentController.submit()`?`0xA9A47C`??`can_submit` ???? `needs_roll`??? Property?
  `TalentData` ?????????????? `apply_effects`/`enter_life` ?????????

### 7.3 ?????PropertyController?

- ???`START_POINT = 20`?`REPEAT_INTERVAL = 0.07f`?`ButtonLongPress.holdTime` ?????? `0.6f`?
- `OnEnable()`?`0xA8AFE0`??`PlayerDataStore.load()` ??? `powerAtt/wisdomAtt/physiqueAtt/familyAtt`
  ?? `base_power/base_wisdom/base_physique/base_family`?`add_* = 0`?`available = 20`?
- `render()`?`0xA8B024`??????? `base_* + add_*`?`AvailableText` ?? `available`?
  ?????? `TalentSelection.chosen` ? `get_display_name()` ???
- `change_power/wisdom/physique/family(delta)`?`0xA8BD2C..0xA8BE50`??
  - `delta >= 1`?? `available - 1 >= 0` ? `available--`??? `add_*++`?
  - `delta < 0`???? `add_* - 1 >= 0` ? `add_*--`?`available++`?
- `random_points()`?`0xA8BE58`??`available < 1` ???????
  `a = Random.Range(0, remaining)`?`remaining -= a`???????????? `add_family`?
  ???? `add_*` ???? `available=0`?
- ???`ButtonLongPress.OnPointerDown`?`0xA7E070`?`Invoke("press", holdTime)`?`press()`?`0xA7E190`?
  ? held/onPress=true ??? onLongPress?`OnPointerUp`?`0xA7E0C8`??? Invoke?? held ??? onClick?
  `PropertyController.Update()`?`0xA8B964`??? `held_action()`?`0xA8B9D4`?? PowerAdd/PowerMin/... ???
  ?`repeat_timer -= unscaledDeltaTime`?? 0 ???? 0.07 ? `run_action`?
- `enter_life()`?`0xA8BF00`??
  1. `PlayerMod.clear()`?`PlayerMod.world = WorldSelection.current_world`?
  2. `PlayerMod` ?? = `base_* + add_*`?`add` ??????????? 20 ?????????
  3. ?? `TalentSelection.chosen`???? `TalentData.id` ?? `PlayerMod.talentId`?
  4. ? `PlayerDataStore.load()`?`level = 1`?`useProgressExp = 0`?
     ? `unExperience <= 0` ?? `100`????
  5. `WorldCutTo.play(world, callback ? GameFlow.SetState(5))`?

> ??????`PlayerDataStore.load`?`0xA7C438`?????/????? `new PlayerSaveData()`?
> ?? `resetUnmber=1` ? `resetDate=today` ??????????? 0???????????
> ??? `8/0/8/4` ????????????????????M1 ??? 0?

### 7.4 ???????????PlayingController / PlayerDataStore / SoulStrengthen?

- `PlayingController.finish_life()`?`0xA86B54`??
  - `finishing` ??????
  - ?????? `type == 2` ?? `win`?`DeathAnimator.play(age, win, callback)` ????????
  - ? `DeathAnimator` ? `DeathAnimator.play(...)`????? `show_end()`?
  - **??????? `localAwardNumber`???????**?
- `PlayingController.show_end()`?`0xA887EC`??`AudioManager.back()`??? `end_view` ??????????????
- ????????? `0xA76000..0xA9E000`???? `PlayerSaveData` ??????
  - `0x54`?`localAwardNumber`??????`SoulStrengthenController.collect_award`?`0xA97980`?????? 1?
    `SoulStrengthenController.debug_trigger_rain`?`0xA97BC8`?? `Random.Range(20,30)`?0x14..0x1D?? 20?29 ???
  - ??????????? `localAwardNumber`/`awardFrequency`/`playEventNumber` ?????
  - ?????????**??/????**????????????????M1 ?? `play.js` ? `endLife` ??
    ?????? `max(10, floor(eventsPlayed*1.5))` ?????`Meta.awardLifeExp` ????????/?????
    `beginAwardRain` ?????/?????
- `PlayerDataStore.refresh_daily_reset()`?`0xA7C90C`??
  - ? `today != data.resetDate`?`resetDate=today`?`resetUnmber=1`????
  - ???`resetUnmber < 0` ? `0`?`resetUnmber >= 2` ? `1`??????0 ? 1??
  - `today()`?`0xA7C624`?? `DateTime.Now.ToString(<format literal>)`????????????
    ??????????????????/?????
- `enter_life` ? `level=1/useProgressExp=0/unExperience<=0?100` ?? 7.3 ??? `Meta.onEnterLife()`?

### 7.5 ???????????? M2 ???

- `GiftCodeController.send()`?`0xA832D8`??`unExperience += max(entry.experience, 0)`?
  ? `entry.talents >= 1`??? `PlayerSaveData.upDateTalentsCount`?0x4C??**?? `giftTalents`**?
  ???? `PlayerPrefs` ????? JSON ??????????????`getTalentsCount`/`upDateTalentsCount`
  ?????????
- `SoulBondController.send_gift()`?`0xA93F04`???? `current_role`?SR/SSR ????
  `role.level >= 20` ???`role.gift_number <= 0` ???? `unExperience -= item.price`?
  `role.gift_number -= 1`???? `item.exp_today(DateTime.Now)`?????????
  `friendship_store.load()`?`0xA79218`??????? `gift_number_max <= 0` ? 10??
  `gift_number <= 0` ? 5????? 10????? 5??

---

## 8. 2026-12-15 玩法复原 M2（事件引擎逐字段核对）

本节记录对 `event_record` / `event_database` / `game_state` / `game_session` 的重新反汇编核对；
对应 `docs/decisions/ADR-0068-gameplay-restoration-m2.md`。地址均为 VA。

### 8.1 属性门槛与属性增减

- `event_record.is_for(index)`（`0xA78D50`）：`is<attr>` 为空/空白返回 **`int.MinValue`（-2147483648）**，
  否则 `parse_int`；`game_state.can_use` 判 `attr >= is_for`。
- `event_record.less_for(index)`（`0xA78E4C`）：`less<attr>` 为空/空白返回 **`int.MaxValue`（2147483647）**，
  否则 `parse_int`；`can_use` 判 `attr < less_for`。
  - 原始事件表里显式写着 `100000` / `100001` / `100002` / `250000` 等；`100000` 不是“无门槛”哨兵，
    修仙的 `is=100000, less=100001` 表示属性精确卡在 100000。网页旧实现把 `>=100000` 裁成 100000 是错的。
- `game_state.add_attr`（`0xA7C0EC`）：`attr = attr + delta`，**不钳制到 0**，属性可以为负；
  `game_state.copy_from`（`0xA7AD80`）同样直接拷贝，不钳制。M2 已修复网页 `addAttr` 与 `Session.restore`。

### 8.2 权重抽取与分支年份

- `event_database.pick_weighted`（`0xA7825C`）：
  - `total <= 0`：`rng.Next(0, candidates.Count)` 随机取一个候选；
  - 否则 `max = total > 0x7ffffffe ? int.MaxValue : total + 1`（`csinc`），
    `roll = rng.Next(0, max)`；遍历候选累加 `acc += weight`，`if (acc >= roll) return record`。
  - 注意随机上界是 `total+1` 且判断用 `>=`，保持该边界才能与原始网络/事件权重一致。
- `event_database.branch_year_ok`（`0xA78780`）：`branchyears.Trim()` 为空、按 `-` 分隔不足 2 段、
  两端 parse 失败、`a > year`、`b < year` 均 false；之后 `rng.Next(0, 100)`（整数 0..99）`< number`。
- `event_record.option_text`（`0xA78BC0`）：空/空白返回空串；Trim 后取最后一个 `-` 之前并再 Trim；
  没有 `-` 或位置 <=0 则返回 Trim 后原文。
- `event_record.option_id`（`0xA78C7C`）：空/空白返回 0；Trim 后取最后一个 `-` 之后的子串 parse_int；
  没有 `-` 返回 0（不会把整段纯数字当作 id）。
- `event_record.has_choice`（`0xA78A9C`）：`yes` 非空/非空白 或 `no` 非空/非空白。

### 8.3 jump / choice / proceed / enter

- `event_database.pick_jump_target`（`0xA77E54`）：`jump` 逗号分隔，逐项 parse_int；只接受
  `id>=1`、存在、`is_available`、`can_use`、**`weight>=1`** 的候选，按权重抽；没有候选返回 null。
  网页旧版把 weight=0 候选当兜底是错的。
- `event_database.choice_target`（`0xA77DDC`）：按 `yes/no` 的 option_id parse_int；`id<1` 或目标不存在返回 null；
  存在但 `is_available == false` 也返回 null（不检查 can_use）。
- `game_session.choose`（`0xA7ADB8`）：未 finished/current 非空/has_choice 才继续；
  目标有效时 `last_year = 目标.years`（**不是当前年**）并 `enter(target, last_year)`；
  目标无效/已消耗时调用 `make_error_event(source, option_id)`（`0xA7AE68`）并 `enter(error, 0)`：
  - 伪事件 `id = target.ToString()`、`pid = source.pid`、`years=""`、`type="0"`、
    `content = 前缀 + target + 后缀`（三个字面量未静态解析，网页用可读错误文案）；
  - 因此不会直接结束一世，而是显示一条错误事件后继续按当前年抽事件。
- `game_session.proceed`（`0xA7B128`）：
  - 当前事件 `type ∈ {1,2}` → finished、reason=寿终；
  - `has_choice` → false（等待 choose）；
  - `jump` 非空时先 `pick_jump_target`，成功则 `enter(next, next.years)`；
    **失败不结束**，回退到当年 `pick_father_event(current year)`，成功则 `enter(next, current year)`；
    池空才 finished（pool exhausted）。
- `game_session.enter`（`0xA7AFB8`）：循环上限 **1000**；`ismain != 2` 返回 true；
  `ismain == 2` 时若有 jump 先抽 jump（成功则 `last_year = next.years`），失败/无 jump 则回退到
  `pick_father_event(current year)`；池空才 finish。
- `event_database.pick_father_event`（`0xA7847C`）：遍历 `all`，跳过 `pid!=0 && pid!=db.world_id`、
  已消耗、年份不匹配且 branch 不成立、`!can_use`、`weight<1` 的事件，最后按权重抽。
- `event_database.find_life_root`（`0xA77774`）：`root_id>=1` 时直接 `get(root_id)`；
  否则统计 `years==0` 事件的 pid 次数，在 `pid==id && years==0` 的事件中选计数最大者，平局选较小 id。
- `game_session.start`（`0xA7A86C`）：seed==0 用 `Guid.NewGuid().GetHashCode()`，否则 `new System.Random(seed)`；
  从 `PlayerMod` 静态字段拷贝到 `game_state`；`apply_event(root, last_year=0)`（根事件 ismain=0）。
- `game_session.restore`（`0xA7ABB4`）：`copy_from(save)` 后 `current = db.get(save.event_id)`，
  `life_year = state.year + 1`，`ended = save.ended`；使用新的随机 Guid RNG；网页额外带 `seed/extras`
  以便真正续玩（既有偏差）。

### 8.4 其他已核对

- `event_record.get_is_one_shot`（`0xA78A30`）：`ismain == 1`；`get_is_hidden`（`0xA78AD8`）：
  `ismain == 2` 或正文满足隐藏规则。
- `friendship_store.ensure_role` 默认角色 8 字节常量 `(5, 10)`：`gift_number=5`、`gift_number_max=10`；
  `friendship_store.load` 对每个角色若 `gift_number_max<=0` 设 10、若 `gift_number<=0` 设 5（见 §7.5）。
- 礼包码 `GiftCodeController.send` 写 `upDateTalentsCount`（见 §7.5），网页当前仍以 v2 兼容字段 `giftTalents` 承载，
  待 M3 统一字段映射。

---

## 9. 2026-12-15 游玩 UI 反汇编（PlayingController / DeathAnimator，ADR-0072）

工具：`tools/a64dis.py` + `research/unpacked/lib/arm64-v8a/libil2cpp.so` + `reverse/script.json`；
对象路径/文案来自 `reverse/stringliteral.json`（地址为字面量 VA）。

### 9.1 PlayingController

- `PlayingController.append_current`（`0xA86608`）：
  - 以 `row_template` 在 `log_content` 下实例化行，`SetActive(true)`；
  - 行内正文 Text（路径字面量 `ContentText`，`0x1654808`）取 `event_record.content`（`0x40`）；
  - `has_choice`（`0xA78A9C`）为真时调用 `bind_choice`（`0xA86EF4`）并启动 `pop_choice` 协程
    （`0xA87334`），否则行内选项容器不显示；
  - 调用 `add_author_toggle`（`0xA873A0`）、`scroll_to_bottom_soon`（`0xA87C7C`）、
    `trim_rows_soon`（`0xA87CD0`）。
- `add_author_toggle`（`0xA873A0`）+ `create_author_panel`（`0xA88010`）：
  - `record.author`（`0x48`）`Trim` 后非空才会添加可点击组件；空作者时开关 Image 关闭；
  - 面板文本 = `作者：` + (`author` 为空时 `佚名`) + `    赞 ` + `like`（`0x50`）
    + `    踩 ` + `dislike`（`0x58`），字面量分别在 `0x165d7c0` / `0x165d7b8` /
    `0x1652568` / `0x1652570`；
  - 面板 `Text` 作为行的子物体，默认关闭，点击作者开关 `SetActive(!active)`。
  - 补充（2026-12-17 ADR-0104）：`add_author_toggle` 先在行下创建全宽 42 高的 `ForAuthor` 条带，再在其下创建 48×31.5 的三角 Image（`Triangle` 精灵）；仅当 `author.Trim()` 非空时启用该 Image 并给**三角 GameObject** 挂 `Button`（`targetGraphic=Image`、`transition=None`）及点击监听。点击时懒创建 `create_author_panel`，切换面板 `SetActive`，并把三角旋转 180°（`0x376eac = π`）。面板挂在行下、在三角条带之后，由行 `VerticalLayoutGroup` 排到内容/三角下方并撑高行卡；`Text` 字号 20、颜色 `(0.62,0.55,0.47,1)`、`MiddleLeft`、Wrap/Overflow、支持富文本，高度约 34。
- `bind_choice`（`0xA86EF4`）：读取 `event_record.option_text`（`yes` 0x60 / `no` 0x68）填两个
  按钮；按钮回调闭包 `<>c__DisplayClass39_0` 调 `choose_in_row`（`0xA86C90`）。
- `choose_in_row`（`0xA86C90`）：
  - 当前事件有选项且未结束时，取所选 `option_text`，隐藏行内选项对象，显示已选文本对象并写入；
  - `game_session.choose(yes)`；`next_advance_time = Time.unscaledTime + 0.4f`（常量 `0x3770a0`）；
  - `append_if_new`，若 `session.finished` 走 `finish_life`，否则 `refresh_status`。
- `PlayingController.advance`（`0xA86A70`）：
  - 未 bound / session 为空 / 已 finished / 当前 `has_choice` 均直接返回；
  - `unscaledTime < next_advance_time` 时返回；否则 `next_advance_time = now + 0.4f`；
  - `game_session.proceed` → `append_if_new` → `finish_life` 或 `refresh_status`。
- 协程时长：`pop_choice` 淡入/缩放 `0.15f`（`0x376e90`）；`settle_row`（`0xA8944C`）行稳定
  `0.12f`（`0x376ef0`）。
- 行裁剪 `trim_rows_soon`（`0xA87CD0`）：
  - `active_row_count`（`0xA88688`）统计 `log_content` 下非模板且 active 的行；
  - 数量 `>= 0x28`（40）且 `ScrollRect.verticalNormalizedPosition <= 0.1f`（`0x376f78`）时，
    从最旧行开始停用/销毁最多 `0x14`（20）行，然后 `scroll_to_bottom_soon`。
- 对象路径字面量：`ForAuthor`（`0x16552d0`）、`Triangle` / `TriangleRow`（`0x1658120` /
  `0x1658128`）、`TitleBg` / `TitleBgNoLine`（`0x1658068` / `0x1658070`）、
  `ContentText`、`MsgRow` / `MsgChoice`（`0x1654800` / `0x16547f8`）。

### 9.2 结束与 DeathAnimator

- `PlayingController.finish_life`（`0xA86B54`）：`finishing` 防重入；`win = current.type == 2`；
  存在 `DeathAnimator` 时调用 `DeathAnimator.play(age, win, show_end)`（`0xA7FAD4`），
  否则直接 `show_end`（`0xA887EC`）。
  `finish_life` 不写 `localAwardNumber`（与 M1 结论一致）。
- `DeathAnimator.play`（`0xA7FAD4`）：失败时年龄文本 = `享年\n` + age + `岁`
  （字面量 `0x165d788` / `0x165d860`），胜利时为空；失败/胜利图片分别为
  `Lose_death` / `Win_death`；play_flow 时长表 `0x377510` = `[2.8f, 4.2f]`（胜利取 2.8s、
  失败取 4.2s）；`skip_click`（`0xA80C2C`）置 `skipped` 跳过。
- `PlayingController.show_end`（`0xA887EC`）：`AudioManager.back()`，`end_view.SetActive(true)`，
  `end_view.transform.SetAsLastSibling()`。
- `PlayingController.rebirth`（`0xA8889C`）：`TalentSelection.begin()`、`PlayerMod.clear()`、
  清空 session/database/标记、`save_system.delete()`、隐藏 `end_view`、`GameFlow.SetState(2)`
  （回主菜单 Start）。
- `share_button` 在 `PlayingController.bind`（`0xA85488`）里绑定；`PlayingController` 方法表
  无独立分享方法，属于平台分享/外部打开，网页以 Web Share API / 剪贴板降级实现。

---

## 10. 2026-12-15 灵魂强化 / 经验雨 M3 反汇编（ADR-0073）

### 10.1 OnEnable / Update / ButtonLongPress

- `SoulStrengthenController.OnEnable`（`0xA95D5C`）：
  - `PlayerDataStore.load()` 后 `refresh_daily_reset`（`0xA7C90C`）；
  - `level_exp = (5*level + 3)*level + 100` 写 0x130；
  - `award_timer = 3.0f`、`which_award_number = 1`（`str x10, [this,#0x140]`，低 32 位 0x40400000，
    高 32 位 1）；
  - `AwardRoot.SetActive(EnableAwardRain)`，再 `fix_award_visuals` / `start_float` / `render`。
- `Update`（`0xA970B4`）：先 `refresh_award()`；若 `UpgradeButton` 非空且 `ButtonLongPress.onPress`
  （0x24）为真，则 `hold_timer += unscaledDeltaTime`，达到 `0.04f`（常量 `0x377068`）清零并调用
  `upgrade_once()`；否则 `hold_timer=0`（长按连发）。
- `ButtonLongPress`（`0xA7E070` 起）：
  - 构造默认 `holdTime=0.6f`（`0x3f19999a`）；
  - `OnPointerDown`：`held=false`、`onUp=false`，`Invoke("press", holdTime)`；
  - `press`（`0xA7E190`）：`held=true`、`onPress=true`，触发 `onLongPress`；
  - `OnPointerUp`：`CancelInvoke("press")`；若 `!held` 触发 `onClick`；`onPress=false`；
  - `OnPointerExit`：`CancelInvoke`，`onPress=false`。
- `upgrade_once`（`0xA972A4`）：
  - `unExperience < 1` 直接返回；
  - `UpgradeButton` 存在且 `onPress == 0`（单点）时先 `play_absorb()`（`0xA96AE0`）；
  - `gain` 使用 `asr x10,x10,#0x25`（37）= `floor(level_exp/100)`；`level_exp <= 99` 时
    `csinc` 取 **1**（不是 0）；`take = min(gain, unExperience)`；
  - `useProgressExp += take`；`while useProgressExp >= level_exp`: 扣本级、`level++`、
    `attribute++`，按新等级重算 `level_exp`；
  - 始终 `play_fly()`（`0xA96D60`），然后 save + render。
- `reset_points`（`0xA97DBC`）：`resetUnmber < 1` 时调用 `show_reset_tip`；否则
  `resetUnmber--`，四维相加并入 `attribute`，四维清零，`unUsedTime = DateTime.Now.ToString()`，
  save + render。`show_reset_tip`（`0xA97E90`）把 `ResetLabelText` 改为
  `今日重置次数已用完`（`0x165d798`），`WaitForSecondsRealtime(1.5f)` 后恢复
  `每天回复一点`（`0x165d908`）。
- `render`（`0xA9615C`）：ProgressBar.max = max(level_exp, 1)、value = useProgressExp；
  文字包含 `ProgressText = useProgressExp + " / " + level_exp`、等级、各维加成、未使用经验、
  可用属性点、重置次数。

### 10.2 经验雨（refresh_award / spawn_award / collect_award / award_exp_flow）

- `refresh_award`（`0xA97180`）：`EnableAwardRain == 0` / `data == null` /
  `data.localAwardNumber(0x54) < 1` / AwardRoot/AwardWhite/AwardGold 任一为空 → 返回；
  `award_timer -= unscaledDeltaTime`；`<= 0` 时先 `award_timer = Random.Range(1,4)`，
  再 `spawn_award()`。
- `spawn_award`（`0xA973E8`）：`side = Random.Range(0,2)`、`roll = Random.Range(0,100)`；
  `which_award_number > roll` → 重置 1 并用 AwardGold，否则 +1 用 AwardWhite；
  球值/抖动公式见 §6.1.1（ADR-0073 重新核对）；生成位置在 AwardStartLeft/Right，
  终点 AwardEndLeft/Right，AwardCurve；点击回调闭包
  `<>c__DisplayClass62_0.<spawn_award>b__0`（`0xA98134`）调用
  `collect_award(clone, exp)`。
- `collect_award`（`0xA97980`）：`data.localAwardNumber` 若 >0 则 -1；
  `award_exp_queue.Enqueue(exp)`；若 `!award_exp_flowing` 启动 `award_exp_flow()`；
  save、Destroy(clone)、render；最后用 `Debug.Log` 拼出 exp / 剩余数（字面量未解析）。
- `award_exp_flow`（状态机 `0xA98808`）：先 `WaitForSecondsRealtime(1.0f)`；
  然后一次性清空队列求和，`step = total/5`、`rem = total%5`；每 `0.1f`（`0x376f78`）
  把 `step` 加到 `unExperience` 并 render，共 5 次，第 6 次加 `rem` 后 save/render，
  `award_exp_flowing=false`。
- `debug_trigger_rain`（`0xA97BC8`）：`EnableAwardRain=true`、AwardRoot 显示、
  `data = PlayerDataStore.load()`、`localAwardNumber = Random.Range(20,30)`、save、
  `award_timer=0`、`which_award_number=1`（与原版 `ContextMenu("测试经验雨")` 一致）。
- 网页取舍（ADR-0073）：v2 追加 `awardRain` 快照，球按原版公式/数量/RNG 顺序预生成并在
  `awardRain.balls[].delay` 保存 1–3s 间隔；`Meta.collectAward` 仍立即把球值加到 `unExperience`
  以保证 v2 “逐球入账原子且幂等”，原版 `award_exp_flow` 的 1s 等待 + 5 段计数改为 UI 上的
  `+value` 浮字动效。

---

## 11. 2026-12-15 灵魂羁绊：对话隐藏 / 礼物拖拽 / Spine 动画（ADR-0074）

### 11.1 进入与切换角色

- `SoulBondController.OnEnable`（`0xA8CA34`）：
  - `talk_cycle`（0xF4）= 0；
  - 若 `talk_hide`（0xB0）存在则 `StopCoroutine`；
  - `talk_root`（0xA8）与 `gift_panel`（0xF8）都 `SetActive(false)`；
  - `hide_menu_chrome`（`0xA8F5F8`）后调用 `refresh`（`0xA8F994`）。
- `refresh`（`0xA8F994`）：
  - 记录 `DateTime.Now` 到 0x128；
  - 调 `SoulBondSpine.show_role(current_role)`（`0xA8FB48`）；
  - 调 `friendship_store.talk_for(current_role, role.level, now, 0)`：
    `0xA901DC` 处 `w3=wzr`，即 day_offset 固定 0，把结果写进 `talk_text`（0x88）。
    **显示与否由 `talk_root` 控制，refresh 不显示对话**。
- `switch_role`（`0xA937CC`）：
  - `role == 1 && !ssr_unlocked` 时只 `set_status(锁定文案)` 并返回；
  - 否则 `current_role = role`、`talk_cycle = 0`、`StopCoroutine(talk_hide)`、
    `talk_root.SetActive(false)`、`heart_tip = -1`、`set_status(空串)`、`refresh`。

### 11.2 refresh_talk / hide_talk

- `SoulBondController.refresh_talk`（`0xA93A34`）：
  1. `role = friendship_store.role(current_role)`；
  2. `text = talk_for(current_role, role.level, DateTime.Now, talk_cycle)`；
  3. 给 `talk_text` 赋值后 **才** `talk_cycle++`（0xF4：`add w8,#1`）；
  4. `talk_root.SetActive(true)` + `Transform.SetAsLastSibling()`；
  5. 若有旧 `talk_hide` 协程则 `StopCoroutine`；随后 `StartCoroutine(hide_talk(5.0f))`，
     把返回的 Coroutine 写回 `talk_hide`；
  6. `AudioManager.click()`、`SoulBondSpine.play_talk()`、`set_status(空串)`。
- `hide_talk`（`0xA93C50`）的迭代器 `MoveNext`（`0xA94910`）：
  `new WaitForSecondsRealtime(seconds)` 后若 `talk_root` 非空则 `SetActive(false)`，
  并把 `talk_hide` 清空。注意是 **realtime**，不受 `Time.timeScale` 影响。

### 11.3 GiftDragItem / add_gift_cell / send_gift

- `GiftDragItem` 实现 `IBeginDragHandler` / `IDragHandler` / `IEndDragHandler`，
  字段：`on_drop`(0x20)、`icon`(0x28)、`ghost`(0x30)、`ghost_rect`(0x38)、
  `canvas`(0x40)。
- `add_gift_cell`（`0xA91EBC`）：礼物格同时挂 `Button.onClick` 与 `GiftDragItem`；
  `GiftDragItem` 的 `icon` 取 `gift_sprite(item.id)`、`on_drop` 取一个调用
  `send_gift(item)` 的委托。因此点击与拖拽释放最终都进入 `send_gift`。
- `GiftDragItem.OnEndDrag`（`0xA8412C`）：
  - 销毁并清空 `ghost`；
  - `PointerEventData.position.y`（0x108）与 `Screen.height * 0.35f` 比较；
    仅当 `position.y > height * 0.35` 时才执行 `on_drop`。
  - 0.35f 常量位于 `0x376EE0`（`0x3EB33333`）。
  - Unity 的 pointer y 从屏幕底部向上，所以网页对应为
    `clientY < innerHeight * (1 - 0.35)`。
- `SoulBondController.send_gift`（`0xA93F04`）成功路径尾部（`0xA942DC` 之后）：
  - 调 `SoulBondSpine.play_gift()`；
  - 若 `add_exp` 的返回值 ≥1 调 `AudioManager.level_up()`；
  - `set_status(成功文案)`、`refresh()`。

### 11.4 SoulBondSpine 动画名

字符串字面量先通过 metadata usage 槽（`0x15FC...`）在 `.rela.dyn` 中的
`R_AARCH64_RELATIVE` addend 定位，再查 `stringliteral.json`：

| 方法 | 槽 | addend | 字面量 |
|---|---|---|---|
| `play_talk` (`0xA93CCC`) | `0x15FC610` | `0x1659600` | `animation_3` |
| `play_gift` (`0xA94394`) | `0x15FC668` | `0x1659608` | `animation_4` |
| `play_idle` (`0xA95514`) SSR 分支 | `0x15FC6A0` | `0x16595F0` | `animation_1` |
| `play_idle` (`0xA95514`) SR 分支 | `0x15FC6C0` | `0x16595F8` | `animation_2` |

- `play_idle` 按 `current_role == 1` 用 `csel` 在 `animation_1`/`animation_2` 间选择。
- `play_anim`（`0xA953EC`）先把传入名与 `animation_1`、`animation_2` 比较，只有这两者
  `loop=true`；最终调用 `Spine.AnimationState.SetAnimation(trackIndex=0, name, loop)`
  （`0x12715E8`），**不存在追加待机动画的 `AddAnimation` 调用**。
- 因此待机是循环动画，`play_talk`/`play_gift` 是一次性动画；网页原先每 5.2 秒轮播 5 段
  动画的行为在 ADR-0074 中删除并改为上述映射（保留一个非原版「换动作」按钮用于手动浏览）。

### 11.5 网页实现取舍

- `meta-ui.js`：`renderBondTalk` 只预填 `day_offset=0`；`refreshBondTalk` 实现
  “先取 `talk_cycle` 再自增”、显示、5s 计时器与 `SpineView.playTalk`；
  `#btn-bond` 与页签切换执行隐藏/清 cycle；`GiftDragItem` 等价逻辑通过 pointer
  events 实现（ghost、6px 启动阈值、0.35 视口底边比例 drop 区、拖拽后拦截补发 click）。
- `spine.js`：`playIdle(role)` / `playTalk(role)` / `playGift(role)` 分别映射到
  `animation_2`/`animation_1`、`animation_3`、`animation_4`；不再自动轮播，只有
  `animation_1`/`animation_2` loop。`#bd-anim` 仍可手动切换。
- 礼物面板已在 ADR-0075 补齐（见 §12）；仍未做：`gift_sprite` 图标（网页使用礼物名
  首字徽章，ghost 用文字）、`ProgressHeart`/`TalkBtn`/`GiftBtn` 贴图、对话面板的
  出现/隐藏动画。

---

## 12. 2026-12-15 羁绊礼物面板（`build_gift_panel` / `rebuild_gift_grid` / `open_gift_panel` / `close_gift_panel`）

### 12.1 面板结构与文案

- `SoulBondController.build_gift_panel`（`0xA91514`）：
  - 新建 `GameObject("GiftPanel")`（字面量槽 `0x15FC4F0`）并挂到 `page_root`（0x38）；
  - `RectTransform`：`anchorMin = anchorMax = pivot = (0.5, 0)`，`sizeDelta = (1080, 400)`，
    `anchoredPosition = (0, 220)`，即贴底面板而非全屏遮罩；
  - 标题文本名 `GiftTitle`（字面量槽 `0x15FC4D0`），值 `选择礼物拖到白洛竹身上`
    （字面量 `0x165D9E0`），字号 30；
  - 计数文本名 `GiftCount`（槽 `0x15FC4C8`），初始空串；
  - 关闭按钮名 `GiftClose`（槽 `0x15FC4C0`），文字 `×`（字面量 `0x165D3D0`），字号 40；
  - 子节点 `GiftGrid`（槽 `0x15FC4E0`），`sizeDelta = (1000, 270)`、
    `anchoredPosition = (0, -25)`；
  - 结尾 `GiftPanel.SetActive(false)`（`0xA91A80..8C`）。
- `build` 中两个图标按钮（`add_icon_button`）：
  - `GiftButton`（名称槽 `0x15FC1C0`、sprite `GiftBtn` 槽 `0x15FC198`，调用 `0xA8EF3C`）；
  - `TalkButton`（名称槽 `0x15FC2A0`、sprite `TalkBtn` 槽 `0x15FC2D8`，调用 `0xA8F06C`）。
  - `open_gift_panel` 没有别的调用入口，对应 `GiftButton` 的按钮回调。

### 12.2 7×2 礼物网格与格子内容

- `rebuild_gift_grid`（`0xA91D04`）：清空 `GiftGrid` 子节点，再 `friendship_store.load_gifts()`；
  用 `0x24924925` 倒数计算 `row = i / 7`、`col = i % 7`：
  - 格子位置 `x = col * 150 - 450`、`y = row * (-135) + 65`；
  - 每格 140×125，14 个礼物恰好 7 列 × 2 行。
- `add_gift_cell`（`0xA91EBC`）：
  - 同时挂 `Button`（`onClick → send_gift(item)`）和 `GiftDragItem`（`icon = gift_sprite(id)`、
    `on_drop = send_gift(item)`）；
  - 图标图片 `preserveAspect = true`；
  - `Name` 文本 = `item.name`（字号 16）；
  - `Price` 文本 = `灵元 ` + `item.price`（字号 14，字面量 `0x165D920`）；
  - `Exp` 文本 = `+` + `exp_today()` + bonus 时的 ` +20%`（字号 14，bonus 换色，
    字面量 `0x16525F8`）。

### 12.3 refresh / open / close

- `refresh`（`0xA8F994`）：
  - 若 `gift_count_text`（0x108）非空：写入 `礼物次数：` + `gift_number` + `/` +
    `gift_number_max`（字面量 `0x165D980`、`0x1653228`）；
  - 若 `gift_stock_text`（0x110）非空：写入 `礼物 ` + `gift_number`（字面量 `0x165D968`）；
    但 `build_gift_panel` 未创建该字段，当前构建的实际界面里它保持为空；
  - 末尾若 `gift_panel.activeSelf` 为真则调用 `rebuild_gift_grid`（`0xA9043C..4C`），
    即只有面板打开时刷新网格。
- `open_gift_panel`（`0xA93D3C`）：`AudioManager.click()` → `rebuild_gift_grid()` →
  `gift_panel.SetActive(true)` → `SetAsLastSibling()`；随后
  `transform.Find("Close")`（字面量槽 `0x15FC220`），找到则再 `SetAsLastSibling`。
  `Close` 根对象的用途/形态未单独确认，按关闭点击区或关闭按钮理解。
- `close_gift_panel`（`0xA93E68`）：`AudioManager.back()` →
  `gift_panel.SetActive(false)`。
- 网页对应取舍（ADR-0075）：`#bd-gift-panel` 贴底覆盖层，`max-height: 35vh` 保证其顶边
  不进入 `clientY < 65vh` 的 `GiftDragItem` drop 区；打开重建 7×2 网格并滚到角色处、
  锁定并恢复页面滚动；`×`/背景层/Escape 都走 `back`；`gift_sprite` 图标缺失，用礼物名
  首字圆形徽章占位；原版 `Name/Price/Exp` 三行保留。
- 顺带修复：`#bd-talk-btn` 与 `#btn-world-random` 的 `data-sfx="click"` 在
  `web/audio.js` 的 SFX 字表里没有键名，改为默认 `ui` 音效后才真正发声。

---

## 13. 2026-12-15 换会话前整理（未实现）：强化吸收/飞行入口与礼物图标映射

> 本节是**下一会话的执行入口**，本轮只整理文档，未改实现。
> 研究输入在 `D:\dshWork\isekai-rebirth-simulator`（只读参考）；主线 clone 没有
> `unpacked/`、`reverse/`、`source/`，命令要用下面的研究目录绝对路径。

### 13.1 灵魂强化吸收 / 飞行（M3 剩余）

`reverse/dump.cs` 的 `SoulStrengthenController`（TypeDefIndex 3761）相关字段：

| 字段 | 偏移 | 用途 |
|---|---|---|
| `AbsorbPoint` | 0xF0 | 吸收特效目标点 |
| `AbsorbTemplate` | 0xF8 | 吸收特效模板 |
| `FlyTemplate` | 0x100 | 飞行数字模板 |
| `FlyStart` | 0x108 | 飞行起点 |
| `FlyEnd` | 0x110 | 飞行终点 |
| `FlyCurve` | 0x118 | 飞行曲线 |
| `absorb_fx` | 0x148 | 当前吸收特效实例 |

方法入口（VA）：

| 方法 | VA | 备注 |
|---|---|---|
| `float_loop` | 0xA96928 | `start_float` 用的漂浮协程 |
| `float_step` | 0xA96A00 | 单步漂浮 |
| `play_absorb` | 0xA96AE0 | 本轮读到入口检查 |
| `absorb_anim` | 0xA96C50 | 吸收动画协程 |
| `piecewise` | 0xA96D00 | 分段曲线函数 |
| `play_fly` | 0xA96D60 | 本轮读到入口检查 |

本轮已读部分（capstone）：

- `play_absorb`：`0xA96AE0..0xA96B80`，先对 `[this+0xF0]`（`AbsorbPoint`）和
  `[this+0xF8]`（`AbsorbTemplate`）做 `UnityEngine.Object.op_Equality(x, null)`；
  两者任一为空直接返回。**下一段从 `0xA96B84` 开始**（`a64dis.py` 第 6 参数传 `a4`）。
- `play_fly`：`0xA96D60..0xA96E60`，先检查 `[this+0x100]`（`FlyTemplate`）、
  `[this+0x108]`（`FlyStart`）、`[this+0x110]`（`FlyEnd`），任一为空返回。
  **下一段从 `0xA96E64` 开始**（第 6 参数传 `104`）。入口段未看到对
  `FlyCurve`(0x118) 的检查，继续读时确认它的空值/可选语义。

工具限制与命令：`tools/a64dis.py` 在方法内第一个 `ret` 处停止，长方法要按 VA 差值
分段读；第 6 参数是**起始偏移（十六进制，加到方法 VA 上）**，不是目标 VA。继续读：

```powershell
cd D:\dshWork\isekai-rebirth-simulator-web
python tools\a64dis.py D:\dshWork\isekai-rebirth-simulator\unpacked\lib\arm64-v8a\libil2cpp.so D:\dshWork\isekai-rebirth-simulator\reverse\script.json play_absorb 300 a4
python tools\a64dis.py D:\dshWork\isekai-rebirth-simulator\unpacked\lib\arm64-v8a\libil2cpp.so D:\dshWork\isekai-rebirth-simulator\reverse\script.json play_fly 300 104
```

下一会话建议先补 `play_absorb` / `play_fly` 的完整控制流，再读
`absorb_anim` / `piecewise` / `float_step` / `float_loop`，然后：

- 在网页 `web/app/meta-ui.js` 补吸收特效与飞行数字/曲线（现有经验雨球和强化按钮的
  CSS/DOM 实现起点见同文件 `renderAwardRain`、`renderStrengthen`、
  `bindUpgradeLongPress`；样式在 `web/style.css` 的 `.award-*` / `.progress-bar` 附近）。
- 保留当前 `Meta.upgradeOnce` / `Meta.collectAward` 的逐球幂等与守恒语义；原版
  `award_exp_flow` 分步入账仍是已有的有意偏差（见 §10 与 ADR-0073）。
- 用现有 `test_restoration_m3.mjs`、`test_restoration_strengthen.mjs`、`e2e_award.mjs`
  加新断言；视觉参数优先按反汇编数值，不要只凭截图猜。

### 13.2 `gift_sprite` 的 14 个礼物图标（已确认）

`SoulBondController.gift_sprite`（VA `0xA927B4`）按 `id - 1` 做 14 路 `switch`，越界返回
`null`；跳转表地址 `0x377D2F`。各 case 载入 metadata usage 槽
`0x15FC548..0x15FC5B0` 中的字符串，再交给 `sprite(name)`。把槽地址在 `.rela.dyn` 的
`R_AARCH64_RELATIVE` addend 查到 `reverse/stringliteral.json` 后，得到：

| 礼物 id | 礼物名（`bond_items.txt`） | 贴图名 |
|---|---|---|
| 1 | 胭脂 | `YanZhi` |
| 2 | 玉壶 | `YuHu` |
| 3 | 天池雨露 | `TianChiYuLu` |
| 4 | 助灵丹 | `ZhuLingDan` |
| 5 | 修仙异闻录 | `XiuXianYiWenLu` |
| 6 | 固元丹 | `GuYuanDan` |
| 7 | 益气草 | `YiQiCao` |
| 8 | 聚灵散 | `JuLingSan` |
| 9 | 鹅梨帐中香 | `item_9` |
| 10 | 比武函 | `BiWuHan` |
| 11 | 芃羽花 | `item_11` |
| 12 | 神兽元丹 | `item_12` |
| 13 | 星茸花瓣 | `item_13` |
| 14 | 捆仙绳 | `item_14` |

这些贴图目前只在研究参考目录 `assets/textures/` 中；主线 `web/assets/` 顶层仍是 15 张
旧图，没有上述文件。**不要把研究目录资源自动复制进主线**：主线没有 `source/*.apk`，
先按 `docs/OPEN-SOURCE-ASSETS.md` 的 relay/APK 路径恢复并更新
`resource-manifest.json`；在贴图缺失时保留当前“礼物名首字圆形徽章”兜底，不能让
`gift_sprite` 映射成为新的启动依赖。相关 UI 原版贴图（`TalkBtn.png`、`GiftBtn.png`、
`ProgressHeart.png`、`Level5/15/20.png`、`LockRole.png`、`GivrGiftTips.png`、`absorb.png`、
`exp_ball.png`）同样只在研究参考目录中，接入前先确认资源策略与 SVG/兜底行为。

---

## 14. 2026-12-15 灵魂强化 M3：吸收 / 飞行 / 浮动 / 经验雨球（ADR-0076）

> 本节是 §13.1 的续作与收尾：`play_absorb` / `absorb_anim` / `piecewise` / `play_fly` /
> `start_float` / `float_loop` / `float_step` 已全部读完，并顺带把经验雨球链路上的
> `AwardExpBezierObj` / `AwardPulse` 与 `ExpBallTrail` 一并还原。
> 输入仍是只读研究目录 `D:\\dshWork\\isekai-rebirth-simulator`：
> `unpacked\\lib\\arm64-v8a\\libil2cpp.so`、`reverse\\script.json`、`reverse\\dump.cs`、
> `reverse\\stringliteral.json`、`reverse\\game-types.cs`、`unpacked\\assets\\bin\\Data\\level0`。
> 工具：`tools/a64dis.py` + `pyelftools`；`.rela.dyn` 的 `R_AARCH64_RELATIVE` addend 用于把
> metadata usage 槽解析成 `ScriptMetadata`/`ScriptMetadataMethod`/`stringliteral.json`；
> 场景用 UnityPy 读 `level0`（`globalgamemanagers.assets`/`sharedassets0.assets` 由研究目录的
> `.split*` 分片在 `_tmp` 重新拼接；不复制素材）。
> 结论、VA、常量与取舍在本节；**原始反汇编/场景锚点的审计附录归档在
> `docs/reverse-evidence/m3-strengthen/`**（`raw.md` + `summary.json`，约 112 KB），可用
> `tools/rev_m3_evidence.py` 从研究目录一键重建（见 §14.9）。`source/`、`unpacked/`、
> `reverse/`、`assets/` 等原始逆向产物仍不入库；场景/常量读取工具在 `tools/il2cpp_slots.py`
> 与 `tools/unity_scene.py`。

### 14.1 `play_absorb`（0xA96AE0）与 `absorb_anim`（MoveNext 0xA9815C）

- `play_absorb`：`AbsorbPoint`(0xF0) 或 `AbsorbTemplate`(0xF8) 为空直接返回；若
  `absorb_fx`(0x148) 非空先 `Destroy`；`Instantiate<GameObject>(AbsorbTemplate, AbsorbPoint, false)`
  —— **父节点是 `AbsorbPoint`，不是 controller**；写回 `absorb_fx`，`SetActive(true)`，
  `StartCoroutine(absorb_anim(absorb_fx))`。不设置 localPosition/localScale。
- 触发条件（`upgrade_once` 0xA97310..0xA97328）：`data.unExperience >= 1` 且
  (`UpgradeButton == null` **或** `UpgradeButton.onPress == 0`)。即**单点才播吸收**；
  长按连发时 `onPress=true` 不再播。**修正 §10.1 的表述**：原先漏写了 `UpgradeButton == null`
  分支与「单点才播」的语义。
- `OnDisable`（0xA96690）：save 后若 `absorb_fx != null` 则 `Destroy` 并置空 0x148。
  `OnDestroy` 只移除 7 个 UnityEvent 监听，不碰吸收/浮动。
- `absorb_anim`：
  - `channels = new Transform[3]`，用 `fx.transform.Find("1")` / `Find("2")` / `Find("3")`
    取**直接子节点**（不是 `GetComponentsInChildren`）；每帧再 `GetComponent<Image>()`。
    没有 CanvasGroup。
  - `elapsed += Time.unscaledDeltaTime`；`t = clamp01(elapsed * 0.25)`；**总时长 4.0s**
    （`fmov s0,#4.0` @0xA9847C）。`t<0.5` 与 `t>=0.5` 两段。
  - 每通道：`localScale = Vector3.one * piecewise(t, scale0[i], scale1[i], scale2[i])`；
    `alpha = piecewise(t, alpha0[i], 1, 0)`，只改 `Image.color.a`（RGB 保持）。
  - 常量（`<PrivateImplementationDetails>` FieldRVA 数据在 `global-metadata.dat` 的
    metadata offset；`E871={5,15,20}` 用于交叉验证偏移约定）：

    | idx | 子节点 | scale0（t=0） | scale1（t=.5） | scale2（t=1） | alpha0 | 场景 anchoredPos |
    |---|---|---|---|---|---|---|
    | 0 | `"1"` | 8.830709 | 1.192919 | 0.163382 | 0（0x3e40c0c1=48/255 仅 idx1） | (16.5, 0) |
    | 1 | `"2"` | 3.719849 | 0.466651 | 0.314725 | 0.18823530（48/255） | (13.5, 0) |
    | 2 | `"3"` | 0.966570 | 0.314725 | 0.107903 | 0.05098039（13/255） | (15, 49.5) |

    时间线：t=0 → 8.83/3.72/0.967；t=.25 → 5.01/2.09/0.641；t=.5 → 1.19/0.467/0.315；
    t=.75 → 0.678/0.420/0.211；t=1 → 0.163/0.373/0.108；alpha 各通道为
    `alpha0 → (1+alpha0)/2 → 1 → 0.5 → 0`。
  - 结束：下一帧 `elapsed >= 4.0` 时若 `absorb_fx == fx` 则置空并 `Destroy(fx)`，
    协程返回 false。最后渲染帧为 t=1（alpha=0）。
- `piecewise`（0xA96D00..0xA96D5C，24 条指令）：
  `t<0.5 ? a+(b-a)*clamp01(2t) : b+(c-b)*clamp01(2t-1)`，即断点 (0,a)(0.5,b)(1,c)
  的分段线性；NaN 走 else。**没有任何 BL/B 调用点**——公式被内联进 `absorb_anim` 的
  scale/alpha 计算（0xA984C4..0xA98634 / 0xA986B8..0xA986E0）。

### 14.2 `play_fly`（0xA96D60）、`ExperienceBezierObj`、`ExpBallTrail`

- `play_fly` 入口：`FlyTemplate`(0x100)、`FlyStart`(0x108)、`FlyEnd`(0x110) 任一
  `Object.op_Equality(x,null)` 即静默返回。
  `start/end = this.transform.InverseTransformPoint(FlyStart/FlyEnd.position)`；
  `FlyCurve`(0x118) 用 `op_Inequality` 判断，**可选**：存在取它的局部点，否则取
  `S + 0.5*(E-S)` 逐轴中点。控制器挂在 `SoulStrengthenPage`（go=67）上，所以克隆体父节点就是
  页面根。
- `Instantiate(FlyTemplate, this.transform, false)`；`GetComponent<RectTransform>()` 后
  `localPosition = start`、`localScale = Vector3.one`；`GetComponent<ExperienceBezierObj>()`
  写 `starPos=start@0x20`、`curvPos@0x2C`、`enPos=end@0x38`、`time=1.0f@0x44`；
  `SetActive(true)`；`Destroy(clone, 1.2f)`（`0x376F90 = 0x3F99999A`）。**没有**文字、
  颜色、旋转、缩放/淡出赋值。
- 场景确认：`FlyTemplate`（go=225，inactive）就是 `Image(exp_ball, 150×150, 白)` +
  `ExpBallTrail` + `ExperienceBezierObj`，**没有子节点/没有 Text**；因此
  `fix_award_visuals` 里的 `FlyTemplate.transform.Find("Text")` 在本构建是 no-op。
  **「飞行数字」实为经验球图标 + 3 层拖尾**。
- `ExperienceBezierObj.Start`（0xA82278）：`curvePos = random_curve(curvPos)`；
  `random_curve`（0xA8229C）：
  `x = center.x + Random.Range(-0.75*Screen.width, +0.75*Screen.width)`、
  `y = center.y + Random.Range(0, +0.25*Screen.height)`、`z = center.z`（先 x 后 y）。
  `Update`（0xA82324）：`startTime += Time.unscaledDeltaTime`；`t=clamp01(startTime/time)`；
  `localPosition = bezier(starPos, curvePos, enPos, t)`；
  `t>=1` → `gameObject.SetActive(false)`（0xA823CC..F4）；1.2s 时 Destroy。
  `bezier`（0xA823FC）：`a*(1-t)^2 + b*2t(1-t) + c*t^2`。
- `ExpBallTrail`（Start 0xA819A4 / LateUpdate 0xA81ED8 / OnDestroy 0xA82090）：
  - 在**克隆体的兄弟节点**（`SetParent(this.transform.parent,false)`）新建 `Trail1/2/3`，
    各带 `Image(exp_ball)`；`sizeDelta = 90/72/54`（球 150）；
  - 颜色 = `lerp(start_color, end_color, (i+1)/3)`，再把 alpha 覆盖为 `0.55 - 0.16*i`；
    `start_color=(0.839,0.498,0.976,1)`（0x377C90）、`end_color=(0.098,0.184,0.592,1)`
    （0x3779F0）。最终：`Trail1(0.592,0.393,0.848,0.55)`、`Trail2(0.345,0.289,0.720,0.39)`、
    `Trail3(0.098,0.184,0.592,0.23)`；`raycastTarget=false`；
  - `LateUpdate`：`history.Insert(0, pos)`，上限 25；`Trail i` 贴在
    `history[min(count-1, 2+5i)]`（即 2/7/12 帧前的位置）；
  - 球在 t>=1 被 `SetActive(false)` 后 `ExpBallTrail` 随之停更 → 拖尾**冻结在最后位置**，
    直到 1.2s 克隆体被 Destroy 时 `OnDestroy` 清掉 3 个拖尾。
- 触发：`upgrade_once` 在 `unExperience >= 1` 门槛之后**每次**都调 `play_fly`
  （`0xA973B8`）；长按 `Update` 每 0.04s 调一次 `upgrade_once` → 约 25 颗/秒，
  每颗存活 1.2s，同时存在约 25–30 颗 + 3 层拖尾（原版即如此）。

### 14.3 `start_float`（0xA95F50）/ `float_loop`（0xA98A48）/ `float_step`（0xA98B70）

- `start_float` 只由 `OnEnable`（0xA95E2C）调用：对四个非空属性按钮的 transform 各起一个
  `float_loop(target, end, duration)`：

  | 按钮（字段） | end（localPosition） | 单程 duration | 静止位（BodyAndAttribute 内） | 上浮量 |
  |---|---|---|---|---|
  | `PowerButton` 0x70 | (-390, 210, 0) | 1.4s | (-390, 165, 0) | +45 |
  | `WisdomButton` 0x78 | (-187.5, 510, 0) | 1.6s | (-187.5, 450, 0) | +60 |
  | `PhysiqueButton` 0x80 | (187.5, 450, 0) | 1.2s | (187.5, 420, 0) | +30 |
  | `FamilyButton` 0x88 | (390, 180, 0) | 1.3s | (390, 135, 0) | +45 |

- `float_loop`：state 0 记录 `start = target.localPosition`，之后无限 ping-pong：
  `float_step(start→end, duration)` / `float_step(end→start, duration)`。
  `float_step`：`elapsed` 用 `unscaledDeltaTime`，`pos = from + (to-from)*clamp01(elapsed/duration)`，
  到点 snap 到 `to` 返回；**无缓动**。
- 只影响四个属性按钮；不碰经验雨/飞行。`OnDisable` 没有 `StopCoroutine`，原版关闭页面时
  按钮可能停在中间位置，下次 OnEnable 重新记 start（可能向上漂移）——网页用 CSS 动画
  每次渲染从静止位重播，规避该漂移。

### 14.4 经验雨球：`AwardExpBezierObj`（0xA7DD64）、`AwardPulse`（0xA7DF98）

- `spawn_award`（0xA973E8）：
  - `side = Random.Range(0,2)`；`roll = Random.Range(0,100)`；`which_award_number > roll`
    → 重置 1 + `AwardGold`，否则 +1 + `AwardWhite`；任一 Start/End/Curve 为空直接返回；
  - `Instantiate(template, AwardRoot.transform, false)`；克隆体 `localPosition = 起点
    RectTransform.localPosition`、`localScale = one`；子节点 `Text` 写入 `exp.ToString()`；
    `Button.onClick` 加闭包 `collect_award(clone, exp)`；
  - `GetComponent<AwardExpBezierObj>()`：`starPos=起点.localPosition`、
    `curvPos=AwardCurve.localPosition`、`enPos=终点.localPosition`、`time=1.0f`；
    `SetActive(true)`。
- `AwardExpBezierObj.Start`：`curvePos = random_curve(curvPos)`，其中
  `x ∈ center ± 0.75*Screen.width`、`y ∈ [center, center + 0.125*Screen.height]`。
  `Update`：`t=clamp01(elapsed/time)`，`localPosition = bezier(starPos, curvePos, enPos, t)`；
  `t>=1` → `Destroy(gameObject)`（**不是** SetActive）。
  `collect_award` 的 `Debug.Log` 字面量（槽 `0x15fc7b8`/`0x15fc7b0`）为
  `SOUL_AWARD_COLLECT exp=` + 球值 + `left=` + `localAwardNumber`。
- `AwardPulse`：`Awake` 记录 `base_scale = localScale`；
  `scale = base_scale * (1 + scale_amount * (0.5*sin(2π*time/duration) + 0.5))`；
  场景序列化 `scale_amount=0.08`、`duration=0.7`。即周期 0.7s、在 1.00–1.08 间脉动
  （t=0 → 1.04，T/4 → 1.08，T/2 → 1.04，3T/4 → 1.00）。
- `fix_award_visuals`（0xA95E58）：隐藏 `FlyTemplate` 的 `Text`（本场景为 null → no-op），
  再对 `AwardWhite`/`AwardGold` 调 `fix_award_label`。
- `fix_award_label`（0xA96744）：`Find("Text")` → `SetAsLastSibling`；`Text.fontSize=42`、
  `color=(0,0,0,1)`；`RectTransform.sizeDelta=(180,60)`、`anchoredPosition=(0,15)`。
  场景默认字号 36、200×60；运行时改成 42 / 180×60。

### 14.5 强化页场景取证（`level0`，1080×1920 参考分辨率）

- `CanvasScaler`：`ScaleWithScreenSize`、reference (1080,1920)、match 0.5。页面坐标原点为屏幕中心，
  x∈[-540,540]、y∈[-960,960]（y 向上）；CSS 换算 `left%=(x+540)/1080`、`top%=(960-y)/1920`。
- 关键锚点（页内坐标 → CSS 位置）：

  | 名 | 对象 | 页内 | CSS |
  |---|---|---|---|
  | FlyStart | `UnusedExperience/FlyStart` | (0, 703.5) | (50%, 13.36%) |
  | FlyEnd | `ProgressBar/FlyEnd` | (0, -526.5) | (50%, 77.42%) |
  | FlyCurve | 页面根 | (0, 0) | (50%, 50%) |
  | AbsorbPoint | `BodyImAndAni/AbsorbPoint` | (12, -361.5) | 861×337.5 |
  | AwardCurve | `Award/CurvePosition` | (0, 0) | (50%, 50%) |
  | AwardStartLeft/Right | `StartPositionLift/Right` | (-982.5,-75)/(997.5,-75) | 屏外左右 |
  | AwardEndLeft/Right | `EndPositionLift/Right` | (-832.5,-420)/(832.5,-420) | 屏外左下/右下 |
  | FlyTemplate | 页面根 | (0,0) 150×150 | inactive |
  | UpgradeExpBtn | `UnderButton/UpgradeExpBtn` | (-255,-795) 469.5×147 | 图文 `UndateExpUi_1` |
  | ResetExperience | `UnderButton/ResetExperience` | (255,-795) 469.5×147 | 图文 `UndateExpUi_2` |

- 模板：`AbsorbTemplate`（inactive，子 `"1"/"2"/"3"` 各为 Image `absorb`、alpha 0）；
  `FlyTemplate`（inactive，Image `exp_ball` + ExpBallTrail + ExperienceBezierObj）；
  `AwardWhite`/`AwardGold`（inactive，根 252×252，`AwardExpBezierObj` + `Button` + 透明 Image；
  子 `JiyuanTextIm`(`JiyuanTextW/G`)、`AwardImage`(`AwardPulse`+`Waward/Gaward`，277.5×276)、
  `Text` 默认 `"100"`）。
- 文案（Text，font `pingfang_bold`）：`灵元：0`(42 白)、`可用属性点：0`(42 黑)、
  `每天回复一点`(36)、`重置次数：1/1`(36)、`0/100`(42)、各属性 `0`(42)、Award 数值运行时写入(42 黑)。
- 贴图（强化页引用）：`UpdateBg`、`TitleBgNoLine`、`ReturnUpBtn`、`usedAttBg`、`UnderLine`、
  `ResetAttTxtBg`、`ProgressBarBg`、`ProgressBar`、`BodyIm`、`Garde`、`BodyUnder`、`Power`、
  `Wisdom`、`Physique`、`Family`、`UndateExpUi_1/2`、`absorb`、`exp_ball`、`JiyuanTextW/G`、
  `Waward`、`Gaward`。主线 `web/assets/` 只有 15 张旧图，**上述强化页贴图全都不在主线**；
  relay 也只镜像 `resource-manifest.json` 的 27 个文件（retrieve: 新增贴图 404）。

### 14.6 网页实现与取舍（ADR-0076）

- 新模块 `web/app/strengthen-fx.js`：反汇编数值常量 + 纯函数（`piecewise`/`bezier2`/
  `bezierPoint`/`absorbFrame`/`randomCurve`/`flyControl`/`awardControl`/`awardPulse`/
  `floatPhase`/`awardFlightPath`）+ DOM 编排（`playAbsorb`/`playFly`/`startAwardFlight`/
  `reset`/`debugState`）。`meta-ui.js` 只负责触发与 DOM 差量更新。
- 贴图策略：`absorb.png`（850×850 纯白径向光芒，alpha≤92）、`exp_ball.png`（120×120
  紫白星芒球）、`Waward/Gaward`（185×184 黑白/金环球）等均只在研究目录；按
  `docs/OPEN-SOURCE-ASSETS.md` **不自动复制**，全部用 CSS 渐变/圆锥光线/径向光晕兜底；
  `gift_sprite` 14 个图标同理保持首字徽章兜底。
- 吸收：`#st-absorb` 绝对定位在属性区中心，宽 = 屏宽 80%（861/1080）、高按 861:337.5，
  3 个 `.st-absorb-ray`；按 `absorbFrame(i, elapsed)` 用 rAF 写 `translate(dx,dy) scale(s)`
  与 `opacity`（通道偏移 16.5/13.5/15,49.5 按 861×337.5 缩放）；4.0s 后移除。
  单点触发；长按不触发；离开强化页/重新进入时 `reset()`（对应 OnDisable 销毁 absorb_fx）。
- 飞行：`#st-fly-layer` 内 `.st-fly-orb`（56px 紫色星芒球）+ 3 个 `.st-fly-trail`；
  start =「灵元」行中心、end = 进度条中心、curve 基准 = 页面中心；控制点随机
  `x=center±0.75W`、`y=center-0.25H..center`（Screen→页面尺寸；原版 Screen 像素与 canvas
  单位混用不做逐像素复刻，比例与方向按反汇编）；1.0s 时球 `visibility:hidden`，拖尾冻结在
  `t-lag` 位置，1.2s 全部移除；拖尾 lag 2/7/12 帧、尺寸 90/72/54（按 56/150 缩放）、颜色/alpha
  用 §14.2 表。长按每 0.04s 一颗（实测 800ms 长按约 5 颗 + 15 拖尾）。
- 浮动：`start_float` 映射为四属性 `＋` 字形的 CSS 线性 ping-pong（周期 2×duration =
  2.8/3.2/2.4/2.6s）；原版 252px 图标按钮的 45/60/30/45px 幅度按 32/252 缩到
  5.7/7.6/3.8/5.7px 并只动字形（按钮本体不动，保证点击命中）；每次 `renderStrengthen`
  重建即从静止位重播（规避原版关闭页面时协程残留导致的漂移）。
- 经验雨球：外层 `button.award-drop` 由 rAF 沿二次贝塞尔逐帧 `transform`；内层
  `.award-orb` 用 CSS `award-pulse` 复现 0.08/0.7s（1.04→1.08→1.04→1.00→1.04）。
  - 原版起点/终点在 1080×1920 页面屏外（左右 ±0.9W，y≈54%/72%），且 t>=1 直接 Destroy；
    网页舞台只有 190px 高且采用「预生成 N 颗、全部收集」模型（ADR-0073），因此起点放在
    舞台外（左 -0.15W / 右 1.15W，y=0.16H）、落点铺在舞台内（10 列 × 3 行网格 + 确定性
    抖动，36px 球），控制点仍按 ±0.75W / 0.125H 随机；**到 1.0s 后停在落点保持可点**
    （有意偏差：原版会销毁，网页要保证全收集可完成）。
  - `renderAwardRain` 改为按 `ballId` 的 keyed diff：保留已存在球（避免原先每 100ms 整块
    重建把 CSS 动画/飞行重置）、只增删变化项；收集后 `collected` 类 + 立即重绘移除。
  - `#btn-strengthen` 改为先 `show('strengthen')` 再 `renderStrengthen()`，否则
    `getBoundingClientRect()` 为 0，舞台尺寸会落到 320px 兜底（修复过）。
- 礼物图标：§13.2 的 14 个 `gift_sprite` 映射已确认，但贴图只存在于研究参考目录，
  主线 relay 只提供 27 个既有文件；按规则不自动复制，保持首字圆形徽章兜底。资源恢复若
  后续要做，需要先由维护者更新 relay/manifest，再跑 `restore_assets.py --from-apk --apk <研究目录APK>`
  （会重跑生成链并重建 `web/data/*.js`，需单独评估）或上传新贴图；在 relay 未更新前
  往 `resource-manifest.json` 加条目会让 `--verify`/full-gate 失败。

### 14.7 测试与命令（ADR-0076）

```powershell
node tools/test_restoration_m3.mjs            # fast：FX 纯函数/常量/absorb 时间线/贝塞尔/曲线/脉动/浮动/雨球路径
node tools/test_restoration_strengthen.mjs    # 浏览器：float / absorb 逐帧 / fly 贝塞尔+拖尾+销毁 / 长按无吸收 / 雨球落点
node tools/e2e_award.mjs                      # 真实 Chrome：两后端雨球贝塞尔+脉动+位移+守恒 + 升级吸收/飞行
node tools/e2e_meta.mjs                       # 回归：强化加点/重置（属性按钮浮动不得影响点击命中）
```

- `test_restoration_m3.mjs`：校验 §14.1/14.2/14.4 的常量与公式（absorb 5 个时刻 × 3 通道、
  piecewise 边界、贝塞尔、AwardPulse 4 个相位、float ping-pong、雨球 1..29 落点/控制点范围）。
- `test_restoration_strengthen.mjs`：单点 → `#st-absorb` 3 通道与 `absorbFrame` 对齐、
  1 颗 orb + 3 拖尾、起点/终点/控制点范围、orb 在贝塞尔上（误差 ≤10px）、1.2s 移除、
  4.0s 吸收移除；长按 800ms → 无 `#st-absorb`、≥1 orb、拖尾=3×orb；雨球 `_fxFlight` 参数、
  起点在舞台外、落点在舞台内、AwardPulse `award-pulse 0.7s`、落点误差 ≤2px。
- `e2e_award.mjs`：每个后端（local + sqlite）16 项，含雨球路径/脉动/位移、守恒、升级后
  absorb 3 通道、fly orb+3 拖尾、起点=灵元行/终点=进度条、贝塞尔位置、1.2s 销毁、4.0s 吸收消失。
- `e2e_meta.mjs` 回归通过：属性按钮命中不受浮动影响。

### 14.8 仍未闭合 / 保留偏差

- 吸收三通道 scale0/1/2 为什么是 8.83/3.72/0.97 这类非整数绝对倍数（把 861×337.5 放大到
  约 7600×2980，即全屏白闪再收缩）——数值确定，设计意图只能推断。
- `random_curve` 把设备像素 `Screen.width/height` 直接加到 canvas 单位 local 坐标上
  （单位混用）；网页按页面尺寸比例取 ±0.75W / 0.25H / 0.125H，未复刻设备像素差异。
- `SafeArea` 在运行时是否缩小 pageH 未验证；`piecewise` 是否存在未内联的原始调用者未找到。
- 原版经验雨球 t>=1 会 Destroy、未点到的球消失且 `localAwardNumber` 不递减（会继续刷球）；
  网页保留「全收集」模型（落点可点、不消失），这是 ADR-0073 起既有的有意偏差。
- 原版贴图（gift 图标、absorb、exp_ball、Waward/Gaward、ProgressHeart、TalkBtn 等）仍缺；
  程序化兜底只覆盖时序/布局/颜色，不追求像素级还原。
- 原版「飞行」确认是 icon + 拖尾，不是文字数字；§13.1 中「飞行数字」的假设已修正。

### 14.9 证据留存与复现工具

本轮的反汇编结论在 §14.1–14.8；原始指令/常量/场景锚点归档在
`docs/reverse-evidence/m3-strengthen/`（`raw.md` 111,905 bytes + `summary.json`，见该目录
`README.md`）。`source/`、`unpacked/`、`reverse/`、`assets/` 等原始逆向产物仍不入库
（.gitignore）；归档的是本次分析实际读到的证据摘录，不是可运行的 APK/二进制。为此把本轮在
`_tmp` 里写的一次性脚本整理成了三个可复用工具（`docs/PIPELINE.md §4.5`）：

| 工具 | 作用 | 关键输出 |
|---|---|---|
| `tools/il2cpp_slots.py` | `.rela.dyn` → `ScriptMetadata`/`ScriptMetadataMethod`/`stringliteral`；`Field$<PrivateImplementationDetails>` 通过 `reverse/game-types.cs` 或 `dump.cs` 的 `/*Metadata offset*/` 读 `global-metadata.dat` 的 FieldRVA 字节并按 float32/int32 解码 | 槽 → 方法/类型/字符串；`scale0/1/2` = `[8.8307095,3.7198489,0.9665705]` 等 |
| `tools/unity_scene.py` | UnityPy 读 `level0`（`.split*` 在 `_tmp/reverse-kit/scene-cache/` 拼接）；MonoScript→脚本名、RectTransform→页面坐标/CSS%、Image→sprite/color、Text→文案/字号/颜色 | `SoulStrengthenPage` 23 个关键锚点、模板组成、文案、贴图 |
| `tools/rev_m3_evidence.py` | 一键重放：18 个槽位 + 3 个 FieldRVA 数组 + 21 段 `a64dis` 原始反汇编 + 场景锚点；输出输入文件 sha256 | 归档副本 `docs/reverse-evidence/m3-strengthen/{raw.md,summary.json}`（约 112 KB）；默认输出 `_tmp/reverse-kit/m3-evidence/` |

研究目录调用方式（主线没有 `source/`/`unpacked/`/`reverse/` 时）：

```powershell
python tools\il2cpp_slots.py --research D:\dshWork\isekai-rebirth-simulator --slot 0x15fc7f0
python tools\unity_scene.py --research D:\dshWork\isekai-rebirth-simulator --root SoulStrengthenPage
python tools\rev_m3_evidence.py --research D:\dshWork\isekai-rebirth-simulator
# 重建仓库归档副本：
python tools\rev_m3_evidence.py --research D:\dshWork\isekai-rebirth-simulator --out-dir docs\reverse-evidence\m3-strengthen
```

回归：`tools/test_rev_m3_tools.py`（`check.mjs` 的 `reverse-m3-tools` 步骤，`requiresSource`；
缺输入/缺 `pyelftools`/`capstone`/`UnityPy` 时显式 SKIP 退出 0）。本工作区用
`--inputs D:\dshWork\isekai-rebirth-simulator` 实跑：`il2cpp_slots` 9 槽 + 3 数组、
`unity_scene` 1080×1920/锚点/模板/文案、`rev_m3_evidence` 21 段/111 KB 全 PASS。

证据生成器读取的 `a64dis` 分段（VA 区间与 `limit`/`offset` 在 `tools/rev_m3_evidence.py` 的
`DISASM_SEGMENTS`）：`piecewise`；`play_absorb` entry/tail；`absorb_anim.MoveNext`；
`play_fly` part1/part2/error；`ExperienceBezierObj` + Update tail；`ExpBallTrail`；
`start_float`；`float_loop`/`float_step` MoveNext；`AwardExpBezierObj` + Update tail；
`AwardPulse` Awake/Update；`fix_award_visuals`/`fix_award_label`；`upgrade_once`；`OnEnable`。
`game-types.cs` 可用 `dump.cs` 代替（两者都含 `/*Metadata offset 0x...*/`；后者 8.5 MB，略慢）。

---

## 15. 2026-12-16 启动流程与适龄提示（ADR-0078）

- `GameStates`（TypeDefIndex 3725）：Advice=0、Loading=1、Start=2、Talent=3、Property=4、Playing=5。
- `AdvicePage`（TypeDefIndex 3716）：
  - `.ctor`（VA 0xA7DBA8）：`Duration = 3.0f`（0x40400000）。
  - `Start`（VA 0xA7DB14）→ `<Start>d__1.MoveNext`（VA 0xA7DBBC）：`WaitForSecondsRealtime(Duration)` →
    `GameFlow.SetState(1)`（Loading）。
- `LoadingPage`（TypeDefIndex 3734）：
  - `.ctor`（VA 0xA842D4）：`Progress/StatusText/PercentText/Duration`，`Duration = 2.0f`（0x40000000）。
  - `Start`（VA 0xA84240）→ `<Start>d__4.MoveNext`（VA 0xA842E8）：
    1. 状态 0：`AudioManager.play_sfx("LaadingAuido")`（槽 0x15fbc48），
       `WaitForSecondsRealtime(0.4f)`（常量 VA 0x3770A0）；
    2. 状态 1/2 循环：`elapsed += Time.unscaledDeltaTime`，`Progress.value = clamp01(elapsed/Duration)`，
       `PercentText.text = Mathf.RoundToInt(clamp01(elapsed/Duration)*100) + "%"`（槽 0x15fbc50 `%`）；
    3. 完成分支：`Progress.value = 1`、`PercentText.text = "100%"`（槽 0x15fbc58），
       `WaitForSecondsRealtime(0.3f)`（常量 VA 0x377128）；
    4. 状态 3：`GameFlow.SetState(2)`（Start）。
- `MenuAction`（TypeDefIndex 3735，反汇编 0xA84B18 的 6 路 switch）：
  EnterGame=1、Strengthen=2、Friendship=3、Gift=4、Sound=5、AgeTips=6；
  AgeTips 调用 `toggle_panel(MenuController.AgeTipsPanel)`（字段 0x38）。
- `MenuController.Awake`（VA 0xA84CC4）：读取 `AudioManager.muted`，把 `SoundIcon.sprite` 设为 `SoundOn`（muted=0）
  或 `SoundOff`；`toggle_sound`（VA 0xA85120）取反后重设 sprite；`apply_friendship_lock`（VA 0xA84DB4）固定隐藏
  `FriendshipPanel`（字段 0x28）但 Friendship 仍由菜单按钮打开（`friendship_locked=True` 仅隐藏独立 Panel）。
- 场景 `StartPage/AgeTipsPanel`：全屏黑 75% Image + `Text("适龄提示\n功能待补",42)` + 右上 Close 按钮（160×80）；
  `StartPage/AgeTips` 是 12+ 图标按钮；`AdvicePage/AdviceImage` 为 `健康游戏文案` 竖图；
  `LoadingPage` 含 `UpdateBg/Game_logo/ProgressBarBg/ProgressBar` Slider 与状态文案。
- 实现：`web/app/ui.js` 的 `INTRO_TIMINGS/playIntro/shouldPlayIntro`、`#screen-advice/#screen-loading`、
  `#age-tips-panel`；测试 `tools/test_restoration_intro_ui.mjs`（ADR-0078）。

---

## 16. 2026-12-16 音频触发点与 picture/tag 审计（ADR-0079）

### 16.1 AudioManager 与调用点

`AudioManager`（TypeDefIndex 3694）字段：`Instance`、`bgm_source`/`sfx_source`（0x20/0x28）、
`current_bgm`（0x30）、`muted`（0x38）。`bootstrap`（0xA76504）→ `ensure`（0xA76508）创建
`DontDestroyOnLoad` 对象并挂 `AudioManager`，`Awake` 添加两个 `AudioSource`（循环 BGM + SFX）。
`Start`（0xA7692C）→ `play_menu`。

`play_sfx`（0xA76C58）从 `Resources.Load<AudioClip>("Audio/SFX/" + clip_name)`（前缀槽 0x15fb388）
加载并播放；`play_bgm`（0xA76978）从 `Resources.Load<AudioClip>(clip_name)` 加载，同名且正在播放时直接返回。
映射：

| 方法 | VA | 资源（metadata 槽） |
|---|---|---|
| `play_menu` | 0xA76930 | `MianAuido`（0x15fb348） |
| `play_world(world)` | 0xA76B30 | `world==0` → `MofaAudio`（0x15fb378）；否则 `XiuXianAudio`（0x15fb370） |
| `click` | 0xA76D98 | `MianBtnAudio`（0x15fb398） |
| `back` | 0xA76DE0 | `BackOrTanle`（0x15fb3A0） |
| `level_up` | 0xA76E28 | `UpAudio`（0x15fb3A8） |
| `property_up` | 0xA76E70 | `UpProperty`（0x15fb3B0，**无调用者**） |
| `stop_bgm` | 0xA76BA0 | **无调用者** |

对可执行段全部 `BL/B` 目标扫描，`AudioManager` 方法仅以下调用者（其余无显式调用）：

| 调用者 | 调用点 VA | 行为 |
|---|---|---|
| `GameFlow.apply_state` 0xA824EC | 0xA82554 / 0xA82560 | `State == 5 (Playing)` → `play_world(world)`；其余状态 → `play_menu` |
| `PlayingController.OnEnable` 0xA852DC | 0xA8545C | 启用游玩页时 `play_world` |
| `LoadingPage.<Start>d__4.MoveNext` 0xA842E8 | 0xA843A4 | 开头 `play_sfx("LaadingAuido")`（0x15fbc48） |
| `MenuController.Run` 0xA84B18 | 0xA84B74 | 入口无条件 `click`，再按 action=1..6 分发（含 Sound / AgeTips） |
| `PlayingController.show_end` 0xA887EC | 0xA88828 | 显示 EndView 前 `back` |
| `SoulBondController.close_page` 0xA91AA4 | 0xA91ABC | `back` |
| `SoulBondController.switch_role` 0xA937CC | 0xA9384C | role==1 且未解锁 SSR 时提前返回；否则 `click` |
| `SoulBondController.refresh_talk` 0xA93A34 | 0xA93BE4 | `click` |
| `SoulBondController.open_gift_panel` 0xA93D3C | 0xA93DB4 | `click` |
| `SoulBondController.close_gift_panel` 0xA93E68 | 0xA93EAC | `back` |
| `SoulBondController.send_gift` 0xA93F04 | 0xA93FE8 / 0xA94334 | `gift != null` 后先 `click`（校验前）；成功后 `add_exp` 返回值 >= 1 时 `level_up` |
| `SoulBondController.toggle_heart_tip` 0xA943E4 | 0xA94428 | `click` |

- `LoadingPage` SFX 名来自槽 0x15fbc48 `LaadingAuido`；进度条 `%` / `100%` 字面量见 §15。
- 网页实现：`ui.js` 只播放显式 `data-sfx`；主菜单 6 入口 `data-sfx="ui"`；`bgmFor` 仅
  `play`/`death` 返回世界 BGM，其余（含 advice/loading/talents/attrs/strengthen/bond/giftcode）返回 `home`；
  羁绊页按上表在 `switch_role`/`refresh_talk`/`openGiftPanel`/`giveGift` 调 `ui`，
  `close_page`/`closeGiftPanel` 调 `back`，升级调 `upgrade`（`UpAudio.wav`）；
  `finishLife` 在 `show('death')` 前调 `back`；加载页保留 `loading`。
- 心形里程碑（`toggle_heart_tip` 0xA943E4）：`heart_tip` 字段 0xF0；点击先 `click`，在前一次 index 与 `-1`
  间切换并只显示对应 `milestone_labels[i]`（0xE0 数组 `SetActive(i == heart_tip)`）。
  `update_milestones` 0xA92C38 的阈值数组来自 FieldRVA 槽 0x15fc5B8 `[5,15,20]`；标签文案：
  SR `Lv.5 修为+3` / `Lv.15 修为+5` / `Lv.20 修为+8`（槽 0x15fc5c0/5e0/5d8），
  SSR `Lv.5 羁绊天赋` / `Lv.15 羁绊天赋` / `Lv.20 羁绊满`（槽 0x15fc5d0/5c8）。
  `switch_role` 0xA938A8 把 `heart_tip` 置 `-1` 并隐藏全部标签。网页实现为按钮 `.bond-heart` +
  标签 `.bond-heart-tip`，切页签重置。
- 原版无调用点的按钮（世界选择/返回、属性加减/随机、天赋选择/重抽/提交/返回、强化升级/重置/返回、
  礼包码兑换/返回、ClosePanelButton 等）网页不再播放默认 ui/back/attr/upgrade。
- 测试：`tools/test_restoration_audio_triggers.mjs`（全量门禁 `restoration-audio-triggers`）；
  `e2e_media.mjs` 改为验证天赋/属性阶段 `home`、进入游玩才切 `magic`。

### 16.2 picture / tag 数据审计

- 原始事件表 52 字段，其中 `picture`、`tag`、`islike`、`isdislike`、`create_time`、`update_time`
  在运行时 `event_record`（TypeDefIndex 3696，字段 0x10..0x178，共 46 个）中**不存在**；
  `PlayingController` 也没有配图或标签字段/方法。JSON 反序列化时这些字段被丢弃。
- 数据分布：魔幻 6188 条（`picture != 0` 0 条；`tag` 非空 76 条且全部 `type=1` 死亡事件）；
  修仙 4554 条（`picture == 1` 2 条：`2851000`、`2500400`；`tag` 非空 221 条：`type=1` 219、
  `type=2` 2、`type=0` 1）；`islike`/`isdislike` 全空。
- 结论：`picture`/`tag` 不在原版运行时/UI 消费，生成器继续不输出；无需新增配图 UI。
- 心形提示 UI 已补齐；剩余为 `update_milestones` 的缩放/颜色过渡逐帧复刻与否。

---

## 17. 2026-12-16 字体、TalentShine、WorldCutTo 与 update_milestones（ADR-0081）

### 17.1 原版字体 pingfang_bold

- `sharedassets0.assets`（split 拼合）中 Font path_id 137：`m_Name=pingfang_bold`、
  `m_FontSize=16`、`m_LineSpacing=22.4`、`m_Ascent=16.96`、`m_Descent=-5.44`、
  `m_FontNames=['PingFang SC']`；`m_FontData` 为 10,923,212 字节内嵌 sfnt（0x00010000），
  SHA-256 `96ec2276d8e77453e0e44f1e9633ee513396f2eeabb3d330f9e9306343b25fd9`。
- 另有两个空字形 Font：`number(Fant)`、`number(XiuXian)`（`m_FontData=[]`）。
- `tools/extract_font.py`：物化 `sharedassets0.assets.split*` → UnityPy 读取 Font → 写
  `assets/fonts/pingfang_bold.ttf` + `--sync-web` 到 `web/assets/fonts/`；字体进入 relay 与
  `resource-manifest.json`（`source=apk:fonts:pingfang_bold.ttf`、`apkSource=assets/fonts/pingfang_bold.ttf`；
  `restore_assets.py --from-apk` 先调用 `extract_font.py` 生成该文件再复制）。
- 网页：`@font-face` `Isekai PingFang` + `html.ui-art-ready` 应用；`resource-loader.js`
  在 21 张贴图探测全通过后 `document.fonts.load('16px "Isekai PingFang"')`，成功才加 `ui-art-ready`。

### 17.2 `update_milestones`（0xA92C38）

- 阈值数组 FieldRVA 槽 0x15fc5b8 = `[5, 15, 20]`。
- `milestone_hearts[i].color`（Image）：达标 `Color(1,1,1,1)`；未达标
  `Color(0.35, 0.35, 0.4, 0.8)`（常量 0x376ee0=0.35、0x3770a0=0.4、0x376f44=0.8）。
- `milestone_labels[i].color`（Text）：达标 `Color(1, 0.84, 0.55, 1)`（0x377004=0.84、
  0x37711c=0.55）；未达标 `Color(0.5, 0.5, 0.5, 1)`。
- 标签文案（`Lv.` 槽 0x15fc448 + 阈值 + 后缀）：
  SR：` 修为+3`(0x15fc5c0) / ` 修为+5`(0x15fc5e0) / ` 修为+8`(0x15fc5d8)；
  SSR：` 羁绊天赋`(0x15fc5d0，i=0/1) / ` 羁绊满`(0x15fc5c8，i=2)。
- 网页：`.bond-heart-tip` 未达 `#808080`、`.is-reached` `#ffd68c`；心形未达 `opacity:.8 +
  grayscale(1) brightness(.42)` 近似原色乘色，达标恢复；过渡 0.2s（网页增强，原版直接写色）。

### 17.3 `TalentShine`（0xA9A92C / 0xA9ADC8）

- 场景 `TalentItem/Border` 序列化值 = ctor 默认：`duration=2.6`、`width=110`、`alpha=0.22`
  （`0x3e6147ae`）。`offset = Random.value`。
- `Start`：32×32 Texture2D（Clamp/Bilinear），每行 alpha =
  `alpha * clamp01(min(x,31-x)/15.5)`（水平三角渐变）；创建 RawImage 子物体
  `SetAsFirstSibling`，anchor/pivot=0.5，sizeDelta=(110,320)，Z 旋转 22°（0.383972 rad，常量
  0x377104），赋纹理并关闭 raycast。
- `Update`：`t = frac(unscaledTime/duration + offset)`；
  `anchoredPosition.x = width * (-0.7 + 1.4*t)`（0x377038=-0.7、0x376f8c=+0.7），每 2.6s 从左
  -0.7×卡宽扫到右 +0.7×卡宽。
- 网页：`renderTalents` 设置 `--shine-offset=Math.random()`；CSS `#screen-talents .talent-card::after`
  110/900 宽、110/320 比例、22° 旋转、alpha 0.22 三角渐变、`left:-20%→120%` 2.6s linear infinite，
  `animation-delay: calc(var(--shine-offset) * -2.6s)`；`overflow:hidden` 对应原版 RectMask2D。

### 17.4 `WorldCutTo`（0xA8C258 / 0xA9AFE8 / 0xA9BB88）

- 调用：`PropertyController.enter_life` 0xA8BF00 内 0xA8C238 `WorldCutTo.play(world, callback)`。
- `play`：静态 `playing` 为 true 时仅调用 callback；否则置 true，创建 DontDestroyOnLoad Canvas
  （sortingOrder=500、CanvasScaler 1080×1920、GraphicRaycaster）+ WorldCutTo 并 build。
- `build`：CanvasGroup blocksRaycasts=true；全屏黑色 Image；world==0（魔幻）加载 `mofazhen`
  生成 `Disk`；否则加载 `xuixian1`/`xuixian2` 生成 `Left`/`Right` 云层。
- `run`：先调用 callback（立即切 Playing），hold `0.12s`（0x376ef0=0.12）；总时长 magic=1.0s /
  xiuxian=1.15s（0x377120=1.15）；`t=clamp01(elapsed/total)`，`smooth = 3t² - 2t³`：
  - 魔幻：`Disk.localRotation.z = -360° * smooth`（-360 常量 0xC3B40000）；
  - 修仙：`Left.anchoredPosition.x = -1368 - 1938*smooth`（-1368=0xC4AB0000、-1938=0x37710c）；
    `Right.x = 1125 + 2187*smooth`（1125=0x376f98、2187=0x377090）；
  - `CanvasGroup.alpha = 1 - t`；完成后 playing=false、销毁。
- 网页：`play.js playWorldCutTo()` 在 `show('play')` 后插入 `#world-cut-to`，hold 120ms 后
  `.wct-run`；magic Disk 旋转 -360°（`cubic-bezier(.33,0,.67,1)` 近似 smoothstep），xiuxian
  左右云层外移；整体 linear 淡出；hold+total+80ms 移除；`pointer-events:none`（不阻塞交互，原版
  blocksRaycasts=true）；`?fast=1` 跳过。三张 PNG 加入 `ui_textures` `worldcut` 组，映射总数 147，
  manifest 160 文件。

- `PlayingPage` 明亮主题按 `level0` 场景与 `docs/shots/x1.png` 修正（ADR-0083）：
  - Fantasy：`fantasy_bg`/`fantBg`/`fantasy_content`/`conmitbg`/`click_btn`，HUD 用 155×66 绿色飘带套；
  - Xiuxian：`XiuxianBg`/`titlebg`/`cloud`/`xiuxian_content`/`boxbgnobtn`/`boxxiuxian`/`xiuxian_button`，
    HUD 用同名重复的 150×58 米色蓝边套（`tools/extract_ui_variants.py` 按 Texture2D path_id
    55/61/9/107/23/25/104/98 提取为 `xiu_str/wit/mag/fam/quality/lick/agi/charm.png`）；
  - 行文本色：Fantasy `(0.45,0.32,0.17)` #73522B，Xiuxian `(0.58,0.44,0.28)` #947047；
  - 去掉 CSS 深色遮罩；隐藏 `.age-line` 与 SimpleBar 原生滚动条；游玩页插件/静音移到底部避免遮挡 HUD。

## 18. 2026-12-16 验证与测试

- `tools/test_restoration_worldcut.mjs`（全量门禁 `restoration-worldcut`）：验证 magic/xiuxian 过渡层
  DOM、class、总时长变量、Disk/云层动画名、hold 后 `wct-run`、结束后移除、callback 即时切 screen-play、
  `?fast=1` 跳过。
- `tools/test_restoration_audio_triggers.mjs` 增字体加载断言（`ui-art-ready` + `document.fonts.check`）。
- `tools/test_fallback_mode.mjs` 增加兜底主题断言；`tools/test_m4_ui.py` 校验 147 映射/160 manifest/
  字体 CSS/WorldCutTo 接线。

## 19. ????? SafeArea?ADR-0084?

- `level0` ???`CanvasScaler` ????? **1080?1920**?9:16?????? `1080?1920`?
  `Canvas/SafeArea` ? `SafeArea` ???????????
- `SafeArea.Update`?RVA `0xA8C894`???? `bl -> UnityEngine.Screen$$get_safeArea`??
  `LastSafeArea`?`[x19, #0x20]` ? Rect??????????? `Rect` ????/???
  ?? Android ???/??/??????????
- ?????`web/style.css` M6 ???
  - `viewport-fit=cover` + `theme-color`?`web/index.html`??
  - `--safe-top/right/bottom/left: env(safe-area-inset-*, 0px)`?
  - `--stage-h: 100vh`?`@supports (height: 100dvh)` ? `100dvh`?
    `--stage-w: min(100vw, calc(var(--stage-h) * 9 / 16), 600px)`?`--stage-left: calc((100vw - var(--stage-w)) / 2)`?
  - ????? 9:16 ?? + ?????1366?768?432 ??1920?1080?600 ???
  - ????????????`.screen` ?????? HUD??/?/???`.log`/`.play-footer`
    ??????? `--safe-left/right` ????????????????/????/?????????
  - ???? `#btn-mute`/`#isekai-plugin-toggle`/`#isekai-plugin-panel` ????? + ??????
  - ?????????`max-height: 1200px / 920px / 680px`?logo `max-height: clamp(...)`?????
    `clamp(42px, 6vh, 48px)` ???????????
  - ????? `html.ui-art-ready #screen-play { min-height: var(--stage-h) }`?`.log` ??
    `calc(var(--stage-h) - 300px - var(--safe-top) - var(--safe-bottom))`????? `max-height` ?? `--stage-h`?
- `tools/test_screen_adaptation.mjs`????? `screen-adaptation`??1366?768 / 1920?1080 / 390?844 /
  393?852?safe top 47 bottom 34?/ 844?390?safe left/right 21?? 62 ????

## 20. 2026-12-16 ?????????????? Spine ??/????ADR-0085?

- ???????`web/style.css` `@media (min-width:760px) and (min-height:540px)`??`--stage-w:100vw`?
  `--stage-left:0px`?????????? `padding: calc(max(32px,(100vw - 1120px)/2) + safe)` ???? 1120px?
  - ?? `.home-layout > .home-hero + .home-side`??? `display:contents`??????
  - ?? `.world-list` ?? grid??? `.talent-list` ?? grid??? `.attr-list` ?? grid?
    ?? `#screen-strengthen` ?? grid????/???? `#st-attrs`???? HUD ???? 8 ???1040px??
    ?? 880px ????? `.meta-panel` ?? grid?? `.bond-stage` ? 9 ? 340?520px????????
  - ??????/??????????intro-mode ????????
- ???????????? `#btn-age-tips`/`#age-tips-panel` ? `bindAgeTips`/`closeAgeTips`?
  `test_restoration_intro_ui.mjs`?`test_restoration_audio_triggers.mjs` ???????
- ?????`web/spine.js`??
  - ????? `min(3, max(2, dpr*1.25))`??? DPR=1 ? 2? ?????`BaseTexture.scaleMode=LINEAR` +
    `mipmap=ON`??? `.bond-stage` ? `clamp(280px, 36vh, 340px)`?
  - `spine.state.addListener({ complete })`?`animation_3/4/5` ?????????? `boundRole` ???
    `animation_2`?SR?/`animation_1`?SSR????`#bd-anim` ?????????????????
    ??? `play_anim` ? `AddAnimation`???????????????????????????????
  - `location.protocol === 'file:'` ????? `status='failed'` ???????Chrome ? file:// ???
    WebGL `texImage2D` ???????`SecurityError: image element contains cross-origin data`??
    ??? status ?? ready ???????????????http(s) ??? Spine?
- `tools/test_screen_adaptation.mjs` ?????? HTTP ???? 114 ?????????/??/??/
  ??/8 ? HUD/???????/?? ?2? ???/??+?? 5.33s ?????+?????????/???/???

## 21. 2026-12-16 ????? WorldSelectPanel ???????ADR-0086?

- `level0` ?? `Canvas/SafeArea/Pages/StartPage/WorldSelectPanel`?1080?1920??
  - `Dim` ?? `MohuBg`?720?1280?????????
  - `Panel` ?? 873?1254?`ChoseWorldBg`?582?836?????? ?153 + ?? + ???????????????
  - 2?2 ?????????????? DOM ????
    - `Xiuxian` ?? left75/top244.5 330?387 `choseWorld_Xiuxian`?178?208?????????
    - `Magic` ?? right-75/top244.5 330?387 `choseWorld_Mohuan`?177?208?????????
    - `City` ?? left75/top699.09 324?382.5 `PleaseWait_1`?216?255???????????
    - `Random` ?? right-75/top699.09 330?387 `choseWorld_Random`?177?208???????????
  - `Back` ?? centre(65,-65) 73.5?69 `ReturnUpBtn`?49?46??
- `WorldSelectController`?pick_magic?select(0)?pick_xiuxian?select(1)?pick_city?select(2)?
  pick_random?Random.Range(0,2)?show/hide ???????
- ???`web/index.html` `.world-panel > .world-back + .world-list`?`web/style.css` art-ready ?????
  - ??? Panel 873?1254 ?????????? 8.59%/19.50%??? 53.61%/19.50%???
    8.59%/55.75%?37.11% ????? 53.61%/55.75%?? 37.81%?aspect-ratio 177/208?
    background-size 100% 100% ??????? `id="btn-world-random"`?
  - ??? `min(92vw, calc((var(--stage-h) - 24px - ???) * 582 / 836), 520px)`?????? 195px ??
    ?? 177px???? 136px ??????`#screen-world` ?? MohuBg ?? cover?
  - ??? `.world-card::before` ?????`.world-card::after` ???boxbgnobtn ???
    `#btn-world-random::after`??????? `.world-card-label`??????????????
    `.w-random::before`????`.world-panel::before` ???`.world-back::before`?????
- `tools/test_screen_adaptation.mjs` ??????? 4 ?? 2?2 ??/???? 836:582/????????
  `::before`/MohuBg ??/??????? 123 ????

## 22. 2026-12-16 ?????????????ADR-0087?

- M7 ??? `.home-side`?flex column??`.home-tools { order: -1; width: 100%; margin: 0 0 14px; gap: 10px; }`
  ?????? / ??????? v4 ?????? `.menu` ???????? `.store-mode-btn`
  `flex: 1 1 0; min-height: 38px; text-align: center` ????????????????????
  `.remote-account` ??????????`display: contents`????
- `tools/test_screen_adaptation.mjs` ?????????????????/??????? 126 ????

## 23. 2026-12-16 ???????????????ADR-0088?

- `TalentPage`?1080?1920??????`Title` 900?324 `Talent_title`?641?216???????????
  `Reroll` 470?102 `Talent_btn` + `Shua/Xin/Tian/Fu` ?? 43.5?43.5 ??????? -72/-31/+24/+72?
  ??????????`HaveAllTalent` 470?102 `HaveAllTalent_is`?????? ?????????
  `Submit` 393?102 `isAttribute`?`Back` ?? 73.5?69 `ReturnUpBtn`???????????????
- ?? `web/style.css`?
  - `html.ui-art-ready #screen-talents .title-bar`?`width:min(88vw,520px); aspect-ratio:641/216;
    height:auto; background-size:100% 100%`??? `min(540px,100%)`??
  - ?? `html.ui-art-ready #screen-talents .play-footer`??? 2 ?????? 4 ??????
    ????? `aspect-ratio:330/68` + `Talent_btn.png` 100% 100% ?????????
    `#btn-talent-reroll` ?????`Shua/Xin/Tian/Fu` ? 9.25% ??33.1/42.7/55.6/66.9% ?????
    `#btn-talent-all` ?? `HaveAllTalent_is.png` ????? DOM ????
  - ???? `@media (min-width:760px) and (min-height:540px) and (max-height:820px)` ????/?????
- `tools/test_screen_adaptation.mjs` ??????????????/??????? 129 ????

## 24. 2026-12-16 ??????????????????ADR-0089?

- ?? StartPage ?????`IntoLife.png` 431?81?5.32:1??`InterGame/Experience/FriendShip.png`
  405?75?5.4:1??`GiftBtn.png` 128?128 ?????? + ??????????
- ???M7 ?????
  - `#screen-home .menu .img-btn { width:100%; height:auto; aspect-ratio:405/75; background-size:100% 100% }`
    ?`.img-enter` ? 431/81???????????????? `.home-tools`?`.resume` ???????
  - `#screen-home .menu .img-gift { width:clamp(64px,9vh,80px); aspect-ratio:1; margin-top:0;
    background-size:100% 100% }`?????????????????????
  - ??/?????? `.img-gift` ? `background-size:contain; background-position:left center;
    margin-top:0`?????????? 74px ???????????? border-box ??????
- `tools/test_screen_adaptation.mjs` ??????? 1:1 ???????? 135 ????


## 25. 2026-12-17 剩余项收尾：RNG / WorldCutTo / Outline / award_exp_flow / 数据异常 / safe-area（ADR-0098～0102）

### 25.1 引擎 RNG = Unity Mono `System.Random(seed)`（ADR-0098）

- `game_session.start`（0xA7A86C）：`seed == 0` 用 `Guid.NewGuid().GetHashCode()`，否则 `new System.Random(seed)`。
- `System.Random..ctor(int)` 0x11D23E8：`int[56] SeedArray`，`MSEED=161803398`、`MBIG=0x7FFFFFFF`；
  `Seed == int.MinValue` 特判 `subtraction = 0x7FFFFFFF`，否则 `Math.Abs(seed)`；`mj = MSEED - subtraction`；
  两轮 Knuth 初始化（第二轮做 32 位有符号回绕后 `<0 += MBIG`）；对象 0x10/0x14 存 `inext=0/inextp=21`。
- `InternalSample` 0x11D25C8：`++inext/++inextp` 到 56 归 1；`ret = SeedArray[inext] - SeedArray[inextp]`
  （32 位回绕）；`ret == MBIG → ret--`；`ret < 0 → ret += MBIG`；写回 `SeedArray[inext]`。
- `Sample`/`Next(max)` 0x11D2678/0x11D27E0：`InternalSample * (1.0/MBIG)`，`(int)(Sample()*max)`。
- 网页 `engine-core.js` 导出 `systemRandom` 并以 `this.seed = signed int32` 初始化 Session；C# 对照向量：
  seed 42 `Next()` 前 4 项 `1434747710, 302596119, 269548474, 1122627734`；seed 0 `1559595546, 1755192844,
  1649316166, 1198642031`；seed int.MinValue 第 3 项 `1649316172`（回绕特判）；`Next(0,100)` seed 42
  `66,14,12,52,16,26,72,51`。`EXPECTED_ENGINE_DIGEST = 61a4dd4c…`。

### 25.2 WorldCutTo 逐帧 rAF 精确实现（ADR-0099）

- `WorldCutTo.play` 0xA8C258：Canvas `sortingOrder=500`；CanvasScaler `m_UiScaleMode=1`（ScaleWithScreenSize）、
  `referenceResolution=(1080,1920)`、`m_ScreenMatchMode=1`（Expand），即 `scale=min(vw/1080, vh/1920)`。
- `build` 0xA9AFE8：`mofazhen` → Disk，anchor/pivot 0.5，sizeDelta `(1044, 1021.5)`
  （0x37704c/0x377108），anchoredPosition `(0,0)`；`xuixian1/2` → Left/Right，sizeDelta `(5476.5, 1920)`
  （0x3770c0/0x44f00000），anchoredPosition `(-1368,0)` / `(1125,0)`（0x376f98）；Image 白色 Simple 拉伸。
- `run MoveNext` 0xA9BB88：状态 0 立即 callback + `WaitForSecondsRealtime(0.12f)`；total 魔幻 1.0s / 修仙 1.15s；
  `t=clamp01(elapsed/total)`、`smooth=3t²-2t³`；魔幻 `localRotation.z=-360°*smooth`
  （0xC3B40000/-360、0x376f88=Deg2Rad）；修仙 `Left.x=-1368-1938*smooth`（0x37710c）、
  `Right.x=1125+2187*smooth`（0x377090）；每帧 `CanvasGroup.alpha=1-t`；结束 alpha=0/Destroy。
- 网页 `play.js` 重写 `playWorldCutTo/cancelWorldCutTo` 用 rAF 写入 inline transform/width/height/opacity；
  `style.css` 删除 `world-cut-fade`/`world-cut-disk-spin`/`world-cut-left-out`/`world-cut-right-out`。
  `?fast=1` 跳过；`pointer-events:none` 保留（原版 blocksRaycasts=true 的已知网页取舍）。

### 25.3 `update_milestones` 无逐帧补间 + 场景 Text Outline（ADR-0100）

- 重新反汇编 `SoulBondController.update_milestones` 0xA92C38：只有 Graphic.color 直接 setter（心形/标签）
  与 label.text 赋值，无协程/Update/曲线；原版就是立即写色。网页删除 `.bond-heart` 颜色/透明度/滤镜过渡
  与 `.bond-heart-tip` 颜色过渡。
- level0 场景 7 个 `Outline` MonoBehavior 原始字段（offset 32 起 Color 4f、offset 48 起 Vector2 distance、
  offset 56 useGraphicAlpha）：
  - PropertyPage/CanAttT：color `(0,0,0,0.9)` dist `(2.5,-2.5)` fontSize 44；
  - Fantasy MsgChoice Yes/No：color `(0.251,0.243,0.243,1)` dist `(1.545,-1.65)` fontSize 42；
  - Xiuxian MsgChoice Yes/No：color `(0.545,0.443,0.31,1)` dist `(3,3)` fontSize 39；
  - Fantasy EndView Btn_1/Btn_2：color `(0,0,0,0.8)` dist `(2,-2)` fontSize 48。
- 网页按字号换算四向 `text-shadow`：属性可用点 `.057em rgba(0,0,0,.9)`；行内选项魔幻
  `.037em/.039em rgba(64,62,62,1)`、修仙 `.077em rgba(139,113,79,1)` 且文字 `#fff`；兜底结算按钮
  `.042em rgba(0,0,0,.8)`（美术模式文字烘焙在 sharelife/returnlife 图中）。

### 25.4 `award_exp_flow` 分步入账（ADR-0101）

- `collect_award` 0xA97980：`localAwardNumber--`（若 >0）→ `award_exp_queue.Enqueue(exp)` →
  若 `!award_exp_flowing` 启动 `award_exp_flow` → `PlayerDataStore.save` → Destroy → render；
  **不直接加 unExperience**。
- `award_exp_flow` MoveNext 0xA98808：状态 0 `flowing=true` + wait 1.0s；状态 1 清空队列求和
  `step=total/5`、`rem=total%5`，立即 `+=step`+render+wait 0.1s；状态 2 每 0.1s 再加 step（共 5 次），
  计数到 5 后第 6 次 `+=rem` + save + render + `flowing=false`。
- 网页 `meta-core.js` 新增 `awardFlow/enqueueAwardFlow/tickAwardFlow/awardFlowState`；`meta-ui.js`
  100ms 计时器（`?fast=1` 压缩 100×）；credit 期间新入队自动下一轮（防卡队列安全增强）；运行时队列不落盘。
  `test_restoration_m3` 增加 1.0s 等待/5 段/rem/跨轮测试；`e2e_award` 等 flow 完成后校验账本。

### 25.5 数据异常与 safe-area 真实 `env()` 管线（ADR-0102）

- `event_database.load_from_text` 0xA77084：逐条 `parse_int(id)`，`id>=1` 即加入 all/dict，
  **不过滤** pid 是否存在于事件 id、content 是否为空、type 值；`id<1` 跳过，重复 id 仅计数。
  真实数据：修仙 101 条孤儿 pid（不属于任何根池、可按 id 取到）、魔幻 10 条空 content、
  修仙 `2500417/2500468` 两条 type=2（`proceed()` → `finished=true, reason='寿终'`；UI `finishLife` win=type===2）。
  `tools/test_restoration_m2.mjs` §9 直接加载 `web/data/{magic,xiuxian}.js` 回归。
- `tools/test_screen_adaptation.mjs` 用 CDP `Emulation.setSafeAreaInsetsOverride` 注入 safe-area
  （393×852 top47/bottom34、844×390 left/right21），断言 `--safe-top` 等 computed 值来自真实
  `env(safe-area-inset-*)`，测试 **137/137 PASS**。真实 iOS/Android 系统 UI 显隐仍待真机烟测。

---

## 26. 2026-12-19 正式版 1.5.9 对照：结算灵元、灵魂强化与机缘（ADR-0133）

> 起因：实机发现一局结束无灵元、灵魂强化停在 68 灵元 / 32/108。提供的 0.1.0 APK
> 是早期构建，不能单独解释正式版；另在公开镜像取官方 1.5.9
> （`com.DefaultCompany.RebirthWorld`，versionName 1.5.9，MD5 `1bb2e28aa6e31525e05600b88bb86431`，
> 98,841,914 字节）做只读对照。该 APK、dump 与临时脚本只在 `_tmp`，不入库。

### 26.1 0.1.0（提供的 APK）

- `PlayingController.finish_life`（`0xA86B54`）只防重入、取当前事件 type 后尾调
  `DeathAnimator.play` 或 `show_end`；`show_end`（`0xA887EC`）只 `AudioManager.back` +
  显示 end_view + SetAsLastSibling。不写 `PlayerSaveData`。
- 全代码扫描 `PlayerDataStore.load/save`（`0xA7C438/0xA7C6A0`）的 BL/B 调用点共 26 处：
  PlayingController 不在其中。`localAwardNumber(+0x54)` 唯一写入是调试
  `SoulStrengthenController.debug_trigger_rain`（`0xA97BC8`，20–29 颗）。
- 结论：0.1.0 正常流程确实没有结算灵元和自动经验雨。

### 26.2 正式版 1.5.9（符号重建后）

- **结算奖励弹窗** `ModlUI`：`LeftBtnListener`（`0x1291C6C`）解析显示值 `_contentValue(0x40)`
  到 `_newValue(0x48)`，读取 `GameMgr.playerSaveData.unExperience(+0x24)`，加奖励写回并
  `LocalDataMgr.SavePlayerData`（`0x12B8114`）；`RightBtnListener`（`0x12913BC`）先播激励广告，
  成功后同样把奖励值加到 `unExperience` 并保存。奖励弹窗由 `PlayingUI` 在游戏流程中打开。
- **强化** `ExperienceUI.UpgradeBtn`（`0x1282918`）：`upgradeProgressExp(this+0x60)` 在
  `OnEnable` 用 `Utility.GetAllExperience(level)`（`0x124CCEC`）算出；由指令序列可还原
  `GetAllExperience = (5L+3)L+100`。点击消耗 `floor(levelExp/100)`（`<100` 取 1），吸收到
  `useProgressExp`；够本级后 `UpdateProgressExp`（`0x1282D9C`）只升 1 级、`attribute+1`、
  重算下一级经验，写回余数并保存。每次点击最多 1 级（旧网页 while 在正常余额下等价）。
- **机缘气泡** `ExperienceUI`：`RefreshAward`（`0x1281B70`）读 `localAwardNumber`，按 1–4 秒
  间隔生成；`FireAwardBtn`（`0x12836F0`）在 `PlayingUI.RanderList` 满足
  `playEventNumber > awardData.triggerNum && awardFrequency < awardData.frequency` 时重置计数、
  `localAwardNumber=Random.Range(20,30)`、设置 `jiyuanTips`。气泡基础值：白球约
  `5*level + floor(wAwardPro*levelExp/100)`，金球约 `levelExp*gAwardPro/(level+gAwardPro)`，
  再在 `base ± floor(levelExp/100)` 随机；金球点击先弹广告（`AwardAdvCallBack` 才入账）。
  参数来自服务器下发的 `RedEnvelopeRainSaveData{triggerNum(+0x10),wAwardPro(+0x14),
  gAwardPro(+0x18),frequency(+0x1C)}`（`LoadingPageUI.RedBagHttpPostData` 解析）；
  `AwardUpExp` 把奖励分段加到 `PlayerSaveData.unExperience(+0x24)`。
- 网上资料印证：官方游戏简介称每局结束回馈元灵点数、每级给 1 点永久属性点；v1.0.0 结算截图
  「获得灵元：86点 / 单倍领取 / 三倍领取」；2021–2022 玩家实测结算数随「过程中点击/经历事件
  次数」增长；TapTap 1.3.4 起有「机缘」气泡（约每周 14 次、最高约当前等级升 20 级所需灵元）。

### 26.3 网页落点

- `Meta.lifeReward(eventsPlayed)`：核心世界每条经历事件回馈 1 点灵元（依据正式版说明、截图
  86 条=86 点与玩家实测的补全规则，不是 0.1.0 二进制直接公式）。
- `play.js` 在核心 `recordLife` 时把 `expGain=reward` 与 `profile.unExperience=base+reward`
  同次提交；成功后更新内存、失败不扣也不重复发；插件世界 `expGain=0`。
- 死亡页 `#death-reward`：保存中显示待入账，成功后显示「获得灵元 +N（已入账）」。
- 未接：广告单倍/三倍（无广告 SDK）、机缘气泡与服务器 `awardData` 配置（后续可选，无广告单机
  规则需另立 ADR）。经验雨旧逻辑与 `awardRain` 契约不变。
