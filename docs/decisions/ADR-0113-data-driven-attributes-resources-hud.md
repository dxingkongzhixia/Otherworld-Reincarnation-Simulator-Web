# ADR-0113：引擎 E2 数据驱动属性 / 资源 / HUD

- 状态：已接受（本地改动）
- 日期：2026-12-18
- 关联：`web/core/engine/engine-core.js`、`tools/build_web_data.py`、`web/app/play.js`、`web/app/run-state.js`、`web/app/ui/attrs-screen.js`、`web/app/ui/play-screen.js`、`web/style.css`、`tools/test_engine_attributes.mjs`、`tools/test_engine_mechanics.mjs`、`tools/test_content_world.py`、`tools/test_content_world_browser.mjs`、`tools/check.mjs`、`docs/ENGINE-ATTRIBUTES.md`、`docs/ENGINE-MECHANICS.md`、`ADR-0112`

## 背景

E1（ADR-0112）完成机制注册表与钩子层，但属性仍固定为八维：事件行 45 列固定字段、`Session.attrs` 固定 key、属性分配页硬编码四维（`powerAtt/... → str/wit/mag/fam`）、HUD 固定 `ATTRS`、存档仅原版 14 字段、`build_web_data.py` 只认识原版事件字段且天赋只保留八维字段。按评估路线进入 E2：World Pack 声明 `attributes`、`resources`、`hud`（及属性分配页 `property`），引擎、天赋、属性页与 HUD 按声明读取，八维作为默认配置。

## 决策

### 1. 世界包 schema（可选，向后兼容）

- `attributes`：非空数组 `{key,label,initial?,min?,max?}`；key 规则 `^[a-z][a-z0-9_]{0,31}$`、唯一；可任意自定义（不再限于八维）；`initial` 默认 0；`min`/`max` 可选整数（`min<=max`，变化后钳制）。省略时默认八维。
- `resources`：数组，同字段规则；资源 key 不得与属性 key 重名；`Session.resources` 初始化与钳制。
- `property`：`{points?, attrs:[{attr, metaKey?}]}`；`metaKey` 仅允许 `powerAtt/wisdomAtt/physiqueAtt/familyAtt`；槽位 key = `metaKey || attr`；省略时按已声明的旧四维自动映射（`str→powerAtt` 等），全自定义时取前至多 4 个声明属性。
- `hud`：`{attrs?:[keys], resources?:[keys]}` 子集/重排；省略为全部属性后全部资源。
- 构建器（`tools/build_web_data.py`）严格校验（未知字段、重复 key、非法 key、缺失 label、`min>max`、hud/property 未声明引用、资源与属性重名等），规范化后仅当世界包声明时写入 payload 与 `__WORLDS__` 元数据；内置世界输出字节不变。

### 2. 事件通用字段与紧凑行扩展

- 事件 JSON 新增可选 `effects`（属性 delta 映射）、`resourceEffects`（资源 delta 映射）、`gates`（属性 `{min,max}` 门槛：min 含边界、max 排他）、`resourceGates`（资源门槛）。
- 内置八维 key 的旧字段（`str` 等 / `isX` / `lessX`）继续生效，并与通用字段叠加（delta 相加、门槛同时满足）；自定义 key 只走通用字段。
- 紧凑行：历史事件仍 45 列；仅当事件含任一扩展字段时在末尾追加 4 列（45..48），保持 `magic.js`/`xiuxian.js`/`talents.js` 字节不变。`Rec` 解析并暴露映射与查询方法；`makeErrorEvent` 仍 45 列。
- 构建器校验结构（包括原始数组来源的事件）与最终事件表的引用 key 必须已声明；overlay/patch 后统一校验。
- 天赋加载器对声明了自定义属性的世界保留同名天赋数值字段（原版八维字段不变；仍按原版行为不直接加属性）。

### 3. 引擎 / 存档

- `World` 解析并暴露 `attributes/attrKeys/resources/resourceKeys/property/hud`；属性来源 `payload.attributes` 优先于 `mechanics.attrs`（E1 机制 `attrs` 在 E2 放开为任意唯一 key 定义，默认仍八维）。
- `Session` 按 `initial` 初始化 `attrs` 与 `resources`（钳制）；`baseCanUse` 增加通用属性门槛与资源门槛；`baseApplyEvent` 应用通用 effects、资源 effects 与钳制，保留旧字段叠加；变化文案追加 `资源 ...` 段（无资源变化时与原版完全一致）；新增 `addAttrByKey/addResourceByKey/getResource/snapshotResources`。
- 存档：`toSaveData()` 保留原版 14 字段；仅含自定义属性 key 的世界追加 `attrs`，仅有资源的世界追加 `resources`；历史世界输出/`EXPECTED_ENGINE_DIGEST` 不变。`restore()` 优先读扩展字段并兼容无扩展的旧存档（自定义属性/资源回退 `initial`，旧八维仍读原版字段）。`run-state` 透传不变，`lifeRecord` 仅在世界有资源时附加 `resources`。

### 4. 页面

- `web/app/play.js`：属性页行、基础值、随机分配与 `enterLifeFromProperty` 全部按 `world.property.slots` 与属性 `initial` 计算（原版四行时随机分配随机次数与结果顺序保持一致）；HUD 按 `world.hud` + `session.attrDefs/resourceDefs` 生成属性格与资源格，旧世界仍是 8 个 `cell attr-<key>`。
- `web/app/ui/attrs-screen.js` / `play-screen.js`：接受通用槽位与资源格；`is-generic` 类隐藏不存在的缺省图标；`style.css` 增加 `.is-generic` 规则。
- 死亡摘要使用 `session.attrDefs`（并在有资源时追加资源）；旧世界文案完全一致。

### 5. 门禁

- 新增 fast 步骤 `engine-attributes`（`tools/test_engine_attributes.mjs`）：默认值、自定义属性/资源/上下限、通用 effects/gates、旧字段叠加、变化文案、扩展存档保存/恢复/旧存档回退、默认属性页、机制 attrs 与 payload 优先级、机制钩子访问资源、非法 schema 报错。
- `test_engine_mechanics.mjs` 更新：E2 允许 `mechanics.attrs` 使用自定义 key，改为校验非法 key/重复/`min>max` 等。
- `test_content_world.py` 增加 E2 透传、扩展列位置、天赋自定义字段、非法世界包/事件矩阵；`test_content_world_browser.mjs` 合成世界升级为自定义属性/资源/属性页/HUD 并断言 UI 与结算值。
- 门禁规模：fast 34 步 / full 58 步；`EXPECTED_ENGINE_DIGEST` 未修改。

## 后果

- 新世界可不写一行引擎/页面 JS，通过世界包声明自定义属性、资源、属性分配页与 HUD，并在事件中用通用 `effects/gates/resourceEffects/resourceGates` 读写。
- 原版八维、四维属性页、8 格 HUD、存档 14 字段、内建世界输出与核心行为摘要保持不变。
- 属性/资源的图标、音效、专属皮肤仍需素材资源链；资源目前是整数计数与上下限，不含复合机制/脚本（E3 钩子可用 `addAttrByKey/addResourceByKey` 扩展）；机制脚本/插件加载（E3/E4）与 EventPack 注入仍待后续。
