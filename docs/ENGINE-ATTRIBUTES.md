# 数据驱动属性 / 资源 / HUD（E2）

> ADR-0113。E2 让世界包声明自己的属性、资源、属性分配页与 HUD 布局；不声明时默认沿用原版八维属性、四维属性页与 8 格 HUD，行为/字节/digest 不变。
> E1 的机制钩子（`docs/ENGINE-MECHANICS.md`）可与 E2 组合使用；E3 机制脚本见 `docs/ENGINE-SCRIPTS.md`；第三方扩展见 `docs/PLUGIN-WORLDS.md`（旧 EventPack 已退役归档为 `docs/archive/PLUGIN-EVENTPACK.md`）。

## 1. 世界包字段

全部可选；只有写进世界包才会被构建器规范化并写入 payload / `__WORLDS__` 元数据（未声明时内置世界产物字节不变）。

```json
{
  "attributes": [
    { "key": "hp", "label": "生命", "initial": 20, "min": 0, "max": 99 },
    { "key": "mana", "label": "魔力", "initial": 5, "min": 0, "max": 20 },
    { "key": "str", "label": "武力", "initial": 0 }
  ],
  "resources": [
    { "key": "energy", "label": "能量", "initial": 3, "min": 0, "max": 10 }
  ],
  "property": {
    "points": 10,
    "attrs": [{ "attr": "str" }, { "attr": "mana" }]
  },
  "hud": { "attrs": ["str", "hp"], "resources": ["energy"] }
}
```

### `attributes`
- 省略/`null`：默认原版八维 `str/wit/mag/fam/phy/lick/agi/charm`（标签 力量/智慧/体质/家境/修为/运气/敏捷/魅力，`initial=0`，无上下限）。
- 声明时必须是非空数组；每项 `{key, label, initial?, min?, max?}`：
  - `key`：`^[a-z][a-z0-9_]{0,31}$`，唯一；不再要求必须是内核八维 key（`str` 等仍是合法 key）。
  - `label`：必填非空字符串（运行期手写 JS 定义可缺省回退旧标签或 key）。
  - `initial`：整数，默认 0；`min`/`max`：可选整数（`min <= max`）；初始值与每次变化后都会按上下限钳制。
  - 未知字段直接报错。

### `resources`
- 可选数组；每项 `{key, label, initial?, min?, max?}`，规则同 `attributes`；资源 key 不能与属性 key 重名。
- 初始值与变化后按 `min`/`max` 钳制。

### `property`（属性分配页）
- `points`：可选非负整数，默认 20。
- `attrs`：非空数组，每项 `{attr, metaKey?}`：
  - `attr` 必须是已声明属性 key；页面行标签取自该属性 `label`。
  - `metaKey` 可选，只能是 `powerAtt` / `wisdomAtt` / `physiqueAtt` / `familyAtt`（对应灵魂强化 `Meta.data` 中的四项）；省略时基础值按 0。
  - 分配槽位 key = `metaKey || attr`，同一世界不可重复。
- 省略时运行期默认：若声明了 `str/wit/mag/fam` 中的某些项，则按 `str→powerAtt`、`wit→wisdomAtt`、`mag→physiqueAtt`、`fam→familyAtt` 自动生成这些行；若一个都没有，则取前至多 4 个声明属性（槽位 key 即属性 key，`metaKey=null`）。原版世界因此仍得到四行 力量/智慧/体质/家境。
- 属性页显示值 = 属性 `initial` + `Meta.data[metaKey]`（若有）+ 本世分配点；进入人生时同样叠加进 `session.attrs[attr]`。随机分配对前 n-1 行依次 `Math.floor(Math.random()*remaining)`，剩余给最后一行（原版四行时与原算法逐次随机一致）。

### `hud`（HUD 布局）
- `{ "attrs": [...keys], "resources": [...keys] }`，两个字段都可省略；每项必须是已声明 key 的子集且不重复。
- 省略：先按声明顺序显示全部属性，再显示全部资源。`attrs: []` 可隐藏属性格，`resources: []` 可隐藏资源格。
- 原版世界默认 8 个 `.hud .cell.attr-<key>`；自定义属性/资源格带 `is-generic` 类（隐藏缺省图标），属性格类名 `cell attr-<key>`、资源格 `cell resource-<key>`。

## 2. 事件通用字段

内容事件的 JSON 可选字段（`EVENT_FIELDS` 已接受）：

| 字段 | 结构 | 说明 |
|---|---|---|
| `effects` | `{ "<attrKey>": int }` | 属性增减；内核八维 key 同时仍读取原版 `str` 等字段，两种效果相加 |
| `resourceEffects` | `{ "<resourceKey>": int }` | 资源增减 |
| `gates` | `{ "<attrKey>": { "min"?: int, "max"?: int } }` | 属性门槛：`min` 含边界（`attr >= min`）、`max` 排他（`attr < max`），与原版 `isX`/`lessX` 一致；内核八维的旧门槛与通用门槛同时生效 |
| `resourceGates` | `{ "<resourceKey>": { "min"?: int, "max"?: int } }` | 资源门槛，语义同上 |

- 值必须是整数（或可解析整数），`gates` 对象只允许 `min`/`max` 且至少一个；`min > max` 报错。
- 构建器校验结构，并在应用完所有 overlay/patch 后校验引用 key 必须已在世界包中声明（省略 `attributes` 时合法属性 key 为原版八维）。原始数组来源的事件也会做扩展字段结构与引用校验。
- 紧凑行格式：历史事件仍是 45 列（字节完全不变）；含任一扩展字段的事件在末尾追加 4 列（45=`effects`、46=`resourceEffects`、47=`gates`、48=`resourceGates`，JSON 对象字符串），引擎 `Rec` 解析后暴露 `effects`/`resourceEffects`/`gates`/`resourceGates` 与 `attrEffectFor`/`resourceEffectFor`/`attrGateMin|Max` 等方法。
- 属性变化文案：属性部分仍是 `属性 力量+2` 形式；有资源变化时追加 `资源 能量+2`，两者用 `，` 连接（如 `属性 生命+5，魔力-1，资源 能量+2`）；无资源变化时与原版完全一致。
- 天赋数据：`load_talents_for_pack` 对声明了自定义属性的世界保留同名天赋数值字段（默认 0）；原版八维字段输出不变，且仍按原版行为只按 id 使用、不直接加属性。

## 3. 引擎 / 存档 / 页面

- `World` 暴露 `attributes`（规范化定义）、`attrKeys`、`resources`、`resourceKeys`、`property`（`{points, slots}`）、`hud`（`{attrs, resources}`）。属性来源优先级：`payload.attributes` > `mechanics.attrs`（默认八维）；资源来自 `payload.resources`。
- `Session` 暴露 `attrDefs`/`attrKeys`/`resourceDefs`/`resourceKeys`，初始化 `attrs` 与 `resources`（按 `initial` 并钳制）；`addAttrByKey` / `addResourceByKey` / `getResource` 为机制钩子提供按 key 操作。
- 存档：`toSaveData()` 在原版 14 字段基础上，只有含自定义属性 key 的世界才追加 `attrs`（全部属性），含资源的世界才追加 `resources`；`restore()` 兼容有/无扩展字段的旧存档（缺失自定义属性回退 `initial`，缺失资源回退 `initial`，旧八维继续从原版字段读取）。`buildRun`/`resumeRun` 自动透传；`lifeRecord` 仅在世界有资源时附加 `resources`。
- 页面：`web/app/play.js` 不再硬编码 `PROPERTY_ATTRS`/`ATTRS` 读取属性页与 HUD，改为读取 `world.property.slots` / `world.hud` 与 `session.attrDefs` / `session.resourceDefs`；`web/app/ui/attrs-screen.js` 与 `play-screen.js` 接受通用槽位/资源格（`is-generic` 隐藏缺省图标）。原版世界的行 key（`powerAtt/wisdomAtt/physiqueAtt/familyAtt`）、8 个 HUD 格与文案保持不变。

## 4. 测试

- `tools/test_engine_attributes.mjs`（fast gate step `engine-attributes`）：默认八维/四维页/空资源、自定义属性/资源初始化与上下限、通用 effects/gates 与资源门槛、旧字段叠加、属性/资源变化文案、扩展存档保存/恢复与旧存档回退、属性页默认推导、机制 attrs 回退与 payload 优先、机制钩子访问自定义属性/资源、非法 schema 报错。
- `tools/test_content_world.py`：世界包 `attributes/resources/property/hud` 透传、事件扩展列位置（45 列 vs 49 列）、自定义天赋字段保留、非法 E2 世界包/事件矩阵。
- `tools/test_content_world_browser.mjs`：合成 `demo` 世界带自定义属性/资源/属性页/HUD，真实浏览器验证属性页 2 行（武力/魔力，初始值/加点）、HUD 布局（3 格）、事件 effects/gates 结算、存档扩展字段与继续推进。
- 全量门禁：fast 34 步 / full 58 步（E2 未新增浏览器步骤，浏览器断言并入既有 `content-world-browser`）。
