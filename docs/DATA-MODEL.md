# 数据模型与内容统计

数据来源：`data\*.json`（由 `tools\extract_json.py` 从 Unity SerializedFile 中提取）。
字段名全部保留原始拼写（含原作者笔误，如 `hiddent`、`lick`）。

---

## 1. 事件表 `events_magic` / `events_xiuxian`

两张表的字段**完全一致**，各有 51 个字段：

| 字段 | 类型 | 含义 |
|---|---|---|
| `id` | string | 事件 ID（数字字符串） |
| `pid` | string | **父事件 ID**；`pid == id` 表示树根 |
| `content` | string | 事件正文（游戏里直接显示） |
| `number` | string | 同层序号 |
| `weight` | string | 随机权重（越大越容易抽到） |
| `type` | string | 事件类型：`0` 普通 / `1` 特殊 / `2` 极少 |
| `ismain` | string | `0` 支线 / `1` 主线 / `2` 特殊 |
| `tag` | string | 标签（多为作者备注，如「魔幻篇-前篇完结」「你被比蒙打败了」） |
| `author` | string | 作者昵称（UGC 数据） |
| `like` / `dislike` / `islike` / `isdislike` | string/null | 点赞/点踩数（社区数据，非运行时） |
| `picture` | string | 配图 ID，`0` = 无 |
| `years` | string | 跨年数（结算年龄推进） |
| `branchyears` | string | 分支年份 |
| `site` / `issite` | string | 地点 / 是否地点事件（`19`、`12`、`5`… 等枚举） |
| `deltalent` | string | 变化的天赋 ID，`0` = 无 |
| `talent_id` / `istalent_id` | string | 授予的天赋 |
| `jump` | string | 跳转到别的 `id` |
| `isprofession` / `profession` | string | 是否职业事件 / 职业 ID（`1,2,3,4…11`） |
| `yes` / `no` | string | 选项文本；有值表示该事件是**二选一分支** |
| `str` `wit` `mag` `fam` `phy` `lick` `agi` `charm` | string | 属性变化值 |
| `lessstr` … `lesscharm` | string | 属性**门槛**：低于该值才触发；`100000` = 无门槛 |
| `isstr` … `ischarm` | string/null | 门槛比较方式开关 |
| `create_time` / `update_time` | string | 创建/更新时间（UGC 时间戳） |

### 1.1 八维属性

| 字段 | 中文 | 出现位置 |
|---|---|---|
| `str` | 力量 | 属性条 / 门槛 / 天赋加成 |
| `wit` | 悟性（智力） | 同上 |
| `mag` | 魔法 | 同上 |
| `fam` | 家世 | 同上 |
| `phy` | 体质 | 同上 |
| `lick` | 幸运 | 同上（作者对 `luck` 的拼写） |
| `agi` | 敏捷 | 同上 |
| `charm` | 魅力 | 同上 |

### 1.2 事件树示例（`events_magic`）

根事件 `1000001`：

```json
{"id":"1000001","pid":"1000001","weight":"200","content":"你出生在一个魔法世界。",
 "lessstr":"100000","lesswit":"100000","lessmag":"100000","lessfam":"100000",
 "lessphy":"100000","lesslick":"100000","lessagi":"100000","lesscharm":"100000"}
```

它的子事件（`pid=1000001`）：

```json
{"id":"1000002","pid":"1000001","weight":"1",  "content":"你出生在王国首都旁的一个小镇子，镇子上有上百户人家。"}
{"id":"1000003","pid":"1000001","weight":"200","content":"你的家境极差，经常三天吃一顿饱饭。（体质-1）"}
{"id":"1000004","pid":"1000001","weight":"200","content":"你父亲在种地时挖到一块小型能量石，换了不少钱。（家境+1）"}
```

→ 运行时按 `pid` 挂成树，每次从同层里按 `weight` 抽一个，`content` 直接上屏，属性按字段增减。

### 1.3 规模统计

| 表 | 根事件 | 条目 | 有中文正文 | 分支事件(`yes`/`no`) | 带 `jump` | 作者数 | 最长正文 |
|---|---|---|---|---|---|---|---|
| `events_magic` | 160 | 6188 | 5936 | 636 | 3533 | 36 | 281 字 |
| `events_xiuxian` | 3 | 4554 | 4543 | 803 | 1208 | 105 | 246 字 |
| **合计** | 163 | **10742** | 10479 | 1439 | 4741 | — | — |

- `events_magic` 的作者高度集中：`ydd` 604 条、`红` 212 条、`葛大锤` 177 条，另有 4479 条无署名；
- `events_xiuxian` 的作者更分散：`不加糖` 472、`银蛋蛋` 471、`相见非欢` 366、`须尽欢` 354；
- 修仙表有 1684 条带 `years`（按年推进），魔幻表只有 139 条 —— 两张表**设计取向不同**：魔幻偏「单点人生片段」，修仙偏「长线境界推进（练气→筑基→结丹→渡劫）」。
- 魔幻表门槛分布里有一批 `less*=250000` 共 258 条，说明存在**后期高属性内容**；修仙表则大量使用 `100001/100002`（属性刚好超过 10 万档），是**境界卡点**的写法。

---

## 2. 天赋表

字段：`id`、`name`、`content`、`hiddent`、`weight`、`str`、`wit`、`mag`、`fam`、`phy`、`lick`、`agi`、`charm`、`create_time`、`update_time`。

| 表 | 条目 | 说明 |
|---|---|---|
| `talents_city` | 13 | 都市（`4c4f1b62…`）；内容偏科幻：生命之谜 / 人造太阳 / 弱·智 / 寰宇 / 民间工匠 / 和平使者 |
| `talents_mohuan` | 25 | 魔幻（`64ac595f…`）：小说家 / 翻译家 / 骑猪勇士 / 不加糖 / 海鲜过敏 / 魔力亲和 |
| `talents_xiuxian` | 49 | 修仙（`862f8ca4…`）：地主家的傻儿子 / 无限手套 / 缘起缘落 / BUG体质 / 阴阳熔融丹 / 催更者 |

`weight=0` 的天赋（如「海鲜过敏」）表示**只能由事件授予、不在开局随机池里**；`weight>0` 才参与初始 roll。

天赋文案里能看到大量**玩家投稿感**的内容（「天天在群里催作者更新上线」「咖啡一定不能加糖」），与事件表里的 `author` 字段一致，说明这套数据来自**社区 UGC 平台导出**。

---

## 3. 其他已确认的数据结构

| 名称 | 位置 | 说明 |
|---|---|---|
| `event_database` / `event_table` / `event_record` | global-metadata | 事件表的运行时容器 |
| `player_data` | global-metadata | 玩家存档（属性、天赋、年份、羁绊） |
| `talent_data` / `talent_selection` | global-metadata | 天赋池与开局三选一 |
| `friendship_data` | global-metadata | 角色好感度/羁绊 |
| `world_selection` | global-metadata | 世界选择 |
| `PlayerData.dat` | global-metadata | 存档文件名 |
| Spine JSON | `9a7da89b…` / `f8cd5ca3…` | 2 套骨骼：`bone`/`attachment`/`angle`/`curve`/`c2`/`c3`/`time` |
| FSB5 | `.resource` | FMOD 音频（BGM / 音效） |

---

## 4. 未确认项

- `type` / `ismain` / `site` 的完整枚举语义（目前只从取值分布与文案推断）；
- `isstr`/`iswit`… 这些 `is*` 开关的确切比较方向；
- 属性上限、死亡判定公式、转生继承规则 —— 都在 `libil2cpp.so` 里，需要反编译后才能确认；
- 都市世界的玩法（元数据只有天赋表 + 「游玩页面待接入」文案）。
