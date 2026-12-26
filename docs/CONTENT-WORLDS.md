# 内容型新世界（World Pack / Overlay / 事件注册表）

> ADR-0111。当前公共引擎只支持**内容型新世界**：沿用八维属性、事件规则、天赋/羁绊/强化/经验雨与现有 UI 流程，通过内容和主题配置扩展。
> 需要新属性、新资源或新事件机制的世界属于后续「机制型」扩展，不在此流程内。

## 1. 数据流

```text
data/*.json（APK 原始事件/天赋，只读基线）
content/worlds/*.json（世界包 manifest；每个文件一个世界）
content/events/*.json（新增/修订事件 overlay，或新世界的原始事件数组）
content/talents/*.json（可选，新世界天赋列表）
        │  python tools/build_web_data.py data web/data
        ▼
web/data/magic.js / xiuxian.js / talents.js   （内置世界兼容产物，字节不变）
web/data/worlds.js                            （__WORLDS__ 注册表 + 新世界 payload）
        │
        ▼
web/core/content/registry.js → window.IsekaiContent
  → 世界选择卡片（有额外世界时自动切动态布局）
  → app.js WORLD_DATA（payload/标签）
  → play.js rootId / 随机世界 / WorldCut
  → ui.js / audio.js：BGM 与主题 CSS 变量
  → tools/simulate.mjs：自动模拟所有可玩世界
```

- 新增**内容型世界不需要改任何 JS/Python 引擎或页面代码**，也不需要改 `index.html`、`app.js`、`play.js`；只加内容文件并重新运行 `build_web_data.py`。
- 存档 v6 不需要迁移：`lives.world` / `activeRun.world` 本就是字符串；`store_server.py` / hosted API 接受符合世界 id 语法的任意世界（`^[a-z0-9][a-z0-9_-]{0,63}$`），不再写死 magic/xiuxian/city。
- 内置 `magic` / `xiuxian` / `city` 也已改写为 `content/worlds/*.json`，构建产物 `magic.js` / `xiuxian.js` / `talents.js` 与历史字节完全一致；`magic` / `xiuxian` 仍由 `index.html` 静态加载，`worlds.js` 只内嵌其余新世界的 payload。

## 2. 目录约定

```text
content/
  worlds/            # 只放世界包 manifest（*.json，每个文件一个世界）
    magic.json
    xiuxian.json
    city.json
  events/            # 事件 overlay / 新世界原始事件数组（不要放在 worlds/ 里）
  talents/           # 可选：新世界天赋（原始 TalentData 数组格式）
```

`content/events/*.json` 可以是：

1. **原始事件数组**（同 `data/*.json`，每条是 51 字段对象；新世界可直接用它作 `base`）；
2. **overlay 对象**：

```json
{
  "format": "isekai-events-overlay",
  "version": 1,
  "world": "newworld",
  "remove": ["9000004"],
  "add": [
    { "id": "9000001", "pid": "9000001", "content": "世界根事件", "weight": "100", "years": "0" },
    { "id": "9000002", "pid": "9000001", "content": "第一年事件", "weight": "100", "years": "1" }
  ],
  "patch": [
    { "id": "9000002", "set": { "content": "修订后的正文", "str": "2" } }
  ]
}
```

overlay 应用顺序：`remove`（必须存在于当前事件）→ `add`（id 必须不存在）→ `patch`（目标必须存在；`set` 不能改 `id`）。多个 overlay 按 `overlays` 数组顺序依次应用；`world` 若填写必须与所属世界一致。
- `add` 事件必须含 `id`、`pid`、非空 `content`；`id`/`pid` 为正整数 int32 字符串（新内容建议使用 `9,000,000+` 段，插件保留更高段），未知字段直接报错。
- 允许字段为引擎 `FIELDS` 字段 + `id` + 原始兼容字段（`picture/islike/isdislike/tag/create_time/update_time`，不进入紧凑表）+ E2 通用字段 `effects/resourceEffects/gates/resourceGates`（仅事件含这些字段时紧凑行追加 45..48 列，历史事件仍 45 列字节不变；key 必须已在世界包声明，详见 `docs/ENGINE-ATTRIBUTES.md`）。
- 构建会打印 lint 警告（不阻止构建）：`orphan_pid`、`bad_jump`、`bad_choice`、`empty_content`。内置修仙的 101 孤儿 pid / 2 断 jump / 4 断 choice 魔幻底本原有 10 条空正文，经清理补丁补写 3 条、停用 4 条后剩 7 条。

## 3. 世界包 manifest（`content/worlds/<id>.json`）

```json
{
  "format": "isekai-world-pack",
  "version": 1,
  "id": "newworld",
  "name": "新世界",
  "order": 40,
  "playable": true,
  "randomSelectable": true,
  "defaultRootId": "9000001",
  "events": {
    "base": [],
    "overlays": ["content/events/newworld.events.json"]
  },
  "talents": "content/talents/newworld.json",
  "cardClass": "",
  "cardAria": "进入新世界",
  "cardDescription": "新世界 · 内容包",
  "cardArt": "",
  "audio": { "bgmKey": "home" },
  "theme": { "worldCut": "none" }
}
```

| 字段 | 必填 | 说明 |
|---|---|---|
| `format` / `version` | ✅ | 固定 `isekai-world-pack` / `1` |
| `id` | ✅ | 小写字母/数字/`_`/`-`，最长 64；作为存档 `world`、注册表 key、CSS `data-world` |
| `name` | ✅ | 显示名（世界卡片、人生流水、注册表 label） |
| `order` | | 世界选择/注册表排序（内置：修仙 10、魔幻 20、都市 30；新世界建议 ≥100） |
| `playable` | | 默认 `true`；`false` 为占位（如都市） |
| `randomSelectable` | | 默认同 `playable`；是否进入「随机世界」候选 |
| `defaultRootId` | 可玩时 ✅ | 新开局 `Session.start(rootId)` 的根事件 id，必须是 `pid==id` 的根 |
| `events` | 可玩时 ✅ | `{ "base": 路径或路径数组, "overlays": 路径数组 }`；路径相对项目根或 manifest 所在目录 |
| `talents` | | TalentData 数组 JSON 路径（或 `{items:[...]}`）；缺省为空池 |
| `cardClass` | | 复用内置卡面样式：`w-xiuxian` / `w-magic` / `w-city` / `w-random`；新世界留空走通用卡片 |
| `cardArt` | | 通用卡片背景图路径（可选；素材需遵守资源边界） |
| `cardAria` | | 世界卡片 aria-label；缺省为 `name` |
| `cardDescription` | | 卡片小字；缺省为 `<事件数> 条事件` |
| `audio.bgmKey` | | 复用已注册 BGM key（`home`/`magic`/`xiuxian`） |
| `audio.bgm` | | 新 BGM 文件名（`web/assets/audio/` 下，需按 manifest/relay 资源链恢复）；缺省播放 `home` |
| `theme.worldCut` | | 进入世界过渡：`magic` 复用法阵 / `xiuxian` 复用云层 / `none`（新世界默认 `none`，不播过渡） |
| `theme.playBg` / `titleBg` / `logBg` | | 可选，覆盖通用游玩页背景/标题/卷轴（资源名如 `fantasy_bg` 或 `assets/xxx.png`）；缺省 `fantasy_bg` / `fantBg` / `fantasy_content`，HUD 缺省使用魔幻通用图标 |
| `mechanics` | | 可选（ADR-0112 E1 / ADR-0114 E3）：`"<id>"` 或 `{"id":"<id>","config":{...},"script":"mechanics/<name>.js","minVersion":1}`；`script` 只允许 `mechanics/<name>.js`（文件在 `web/mechanics/`），由 `IsekaiMechanicsLoader` 在选择世界/续玩/模拟前加载并校验注册 id 与 `minVersion`；未声明脚本的机制需由既有一方脚本注册；未声明 `mechanics` 走 `base` 原版规则。详见 `docs/ENGINE-MECHANICS.md`、`docs/ENGINE-SCRIPTS.md` |
| `attributes` / `resources` | | 可选（ADR-0113 E2）：自定义属性/资源定义数组（`key/label/initial/min/max`）；省略仍为默认八维/无资源；构建校验并透传到 payload/注册表。详见 `docs/ENGINE-ATTRIBUTES.md` |
| `property` | | 可选（E2）：属性分配页 `{points, attrs:[{attr, metaKey?}]}`；省略时按已声明的旧四维或前至多 4 个属性推导 |
| `hud` | | 可选（E2）：HUD 布局 `{attrs:[keys], resources:[keys]}`；省略时按声明顺序显示全部属性后全部资源 |

路径解析顺序：绝对路径禁止 → 项目根相对路径 → manifest 所在目录相对路径 → `build_web_data.py` 第一个参数（`data`）目录相对路径。因此 `base` 可以直接写 `data/fdd8...json`，也可以把新事件文件放 `content/events/` 并用相对 manifest 的 `../events/xxx.json`。

## 4. 新增世界步骤

1. 在 `content/events/` 写世界事件（原始数组或 overlay），至少包含根事件（`pid == id`，`years=0`）和若干 `pid == rootId` 的年份池事件；可放分支（`yes`/`no` 文本末尾 `-目标id`）、`jump`（逗号分隔目标 id）、结局（`type=1/2`）。
2. 可选：在 `content/talents/` 写天赋数组（字段同 `talents.js` 源：`id/name/content/weight/hiddent/str...`）。
3. 在 `content/worlds/` 新建 `<id>.json` manifest（字段见上）。
4. 重新生成数据：
   ```powershell
   python tools/build_web_data.py data web/data
   ```
5. 校验：
   ```powershell
   node tools/check.mjs --json                 # fast（含 content-world）
   node tools/simulate.mjs 20                  # 自动模拟所有可玩世界
   node tools/test_content_world_browser.mjs   # 合成内容世界浏览器 E2E
   ```
6. 刷新页面：世界选择页自动出现新卡片（有额外世界时切为动态网格布局，内置 2×2 原版布局仅在只有三内置世界时使用）；选择新世界 → 天赋（如无天赋则直接可提交）→ 属性 → 游玩；存档/人生流水/AI 投票/WorldCut/BGM 自动适配。

## 5. 运行期约定

- 世界选择：
  - 只有 `xiuxian` / `magic` / `city` 三内置世界时保持原版 2×2 定位布局与贴图（不改现有测试/截图）。
  - 存在任何额外世界时使用 `.world-panel--dynamic` + `.world-list--dynamic` 两列网格；内置世界复用原版 `choseWorld_*` 卡图，新世界用 `.world-card--generic` + `cardArt`（可选）或程序化渐变卡；`随机世界` 按可随机候选动态生成描述。
- 游玩/主题：`#app[data-world="<id>"]` 设置；新世界在 `html.ui-art-ready` 下走通用主题回退（`fantasy_bg`/`fantBg`/`fantasy_content` + 通用 HUD 图标，可用 `theme.*` 覆盖）；`html:not(.ui-art-ready)` 兜底模式沿用原有 CSS。
- BGM：`IsekaiContent.bgmKey(id)`；`audio.bgmKey` 优先，`audio.bgm` 通过 `GameAudio.registerBgm(id, file)` 注册，否则回落 `home`。
- 存储：`store_server.py` 对 `activeRun.world`、投票世界、`lives.world` 使用世界 id 正则校验（不再写死三个世界）；hosted API 复用同一 Store 实现；无 Schema 变更。
- 测试：
  - `tools/test_content_world.py`（fast）：内置世界包可复现生成、与 committed 产物字节一致、overlay add/patch/remove、天赋、元数据默认值、错误校验（重复 id/未知字段/缺失目标/world 不匹配/非法 id）。
  - `tools/test_content_world_browser.mjs`（full browser）：合成 `demo` 世界包 + overlay，浏览器中验证动态世界列表、选择新世界、天赋→属性→游玩→推进事件、通用主题回退，全程无 JS/控制台错误。
- 资源：`content/` 与 `web/data/worlds.js` 是文字数据可提交；新世界贴图/音频仍按 `docs/OPEN-SOURCE-ASSETS.md` 走 manifest + relay/APK，不直接入库。
- 机制接口（E1，ADR-0112）：世界包可选 `mechanics` 引用 + 经典脚本 `Isekai.registerMechanics` 钩子层已就绪（见 `docs/ENGINE-MECHANICS.md`）。
- 机制脚本加载（E3，ADR-0114）：世界包 `mechanics.script` + `minVersion`，文件放在 `web/mechanics/<name>.js`，加载器在 `new World` 前按白名单加载并校验；`tools/simulate.mjs` 同步加载（见 `docs/ENGINE-SCRIPTS.md`）。
- 数据驱动属性/资源/HUD（E2，ADR-0113）：世界包可选 `attributes/resources/property/hud` + 事件通用 `effects/resourceEffects/gates/resourceGates`，属性页与 HUD 自动按声明渲染（见 `docs/ENGINE-ATTRIBUTES.md`）。
- 引擎与插件扩展：E3 机制脚本加载与权限边界见 `docs/ENGINE-SCRIPTS.md`（ADR-0114）；第三方玩法/界面走 `docs/PLUGIN-WORLDS.md` 的 v2 沙箱世界与 UI Slot（旧 EventPack 已随 ADR-0125 退役，历史见 `docs/archive/PLUGIN-EVENTPACK.md`）；世界专属原版级皮肤仍属后续。
