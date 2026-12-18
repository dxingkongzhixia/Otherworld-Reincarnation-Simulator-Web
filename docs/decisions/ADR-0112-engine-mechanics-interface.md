# ADR-0112：引擎 E1 内核接口化 —— Mechanics 注册表、属性定义与钩子层

- 状态：已接受（本地改动）
- 日期：2026-12-18
- 关联：`web/core/engine/engine-core.js`、`tools/build_web_data.py`、`tools/test_engine_mechanics.mjs`、`tools/test_content_world.py`、`tools/check.mjs`、`docs/ENGINE-MECHANICS.md`、`docs/CONTENT-WORLDS.md`、`ADR-0111`

## 背景

用户决定在内容型新世界（ADR-0111）之后**先搞引擎**，并选择 **E1 内核接口化**（沿用之前评估方案：E1 内核接口化 → E2 数据驱动属性/资源 → E3 机制注册/机制型世界）。E1 目标：保留现有默认规则作为 Legacy/base 行为，把属性定义、条件判定、事件效果、结局/年份推进与生命周期抽成可注册接口，使后续机制型世界与插件有稳定挂载点，同时保持现有 `magic` / `xiuxian` 玩法与 `EXPECTED_ENGINE_DIGEST` 完全不变。

原引擎的封闭点：
- `Session.canUse` / `branchYearOk` / `applyEvent` / `yearChange` / `describeDelta` 及 `proceed` 的 `rec.isEnd` 都是写死逻辑；
- `Rec.delta(i)/isFor(i)/lessFor(i)` 与 Session 的属性循环按全局 `ATTR_KEYS` 下标绑定，无法按世界定义属性顺序/显示名；
- `World` 没有机制声明，也没有机制注册表或生命周期钩子。

## 决策

### 1. `base` 机制与注册表

- `web/core/engine/engine-core.js` 新增（经典脚本 + IIFE，全局 `window.IsekaiCore`）：
  - `BASE_MECHANICS_ID = 'base'`、`MECHANICS_VERSION = 1`、`MECHANICS_HOOKS` 白名单；
  - `Mechanics` 冻结命名空间与 `registerMechanics(id, def, {replace?})` / `getMechanics` / `listMechanics` / `unregisterMechanics` / `resolveMechanicsSpec`；
  - `base` 机制启动时内置且不可替换/注销，`hooks` 为空、`attrs` 为内置八维；
  - 机制 id 规则 `^[a-z0-9][a-z0-9_-]{0,63}$`（与内容世界 id 规则一致）；重复注册需 `{replace:true}`；未知钩子名、非函数钩子、非法 `attrs` 抛明确错误。
- 机制定义 `{ id, version?, description?, attrs?, config?, hooks? }` 规范化并冻结。
  - `attrs` 省略 = 内置八维；E1 要求恰好覆盖 8 个内核 key（允许重排与改 `label`，未知 key 明确提示 custom attrs 属于 E2）。
  - `config` 为默认配置，实际配置 = 机制默认 + 世界 `mechanics.config` 浅合并。

### 2. 世界声明与构建透传

- 世界 payload 新增可选 `mechanics`：缺省 = `base`；字符串 = 注册机制 id；`{id, config?}` = 注册机制 + 世界配置；内联定义对象（含 `hooks`/`attrs`/`version`）现场规范化但不进全局注册表。
- `World` 构造时解析 `payload.mechanics`（未知机制/非法定义立即抛错），暴露 `world.mechanics` / `world.mechanicsConfig`；`Session` 继承并暴露 `mechanics` / `mechanicsConfig` / `attrDefs` / `attrKeys`。
- `tools/build_web_data.py` 世界包新增可选 `mechanics` 字段：仅接受 id 字符串或 `{id, config?}`（未知字段/非法 id/非对象 config 报错），透传到 payload（`<id>.json`/`<id>.js`/`worlds.js` 内嵌 payload）与 `__WORLDS__` 注册表元数据。未声明该字段的内置世界输出字节不变。

### 3. 钩子层

- 取值/判定型：`canUse(ctx,rec,base)`、`branchYearOk(ctx,rec,year,base)`、`describeDelta(ctx,before,base)`、`isEnd(ctx,rec,base)`；返回非 null 值覆盖，返回 `undefined/null` 自动回落 `base()`；`base()` 记忆化，调用过不重复执行；`branchYearOk` 覆盖时不消耗默认分支 RNG。
- 替换型：`applyEvent(ctx,rec,base)`（调用 `base()` 才执行默认属性/天赋/职业/消耗效果，返回字符串覆盖 `lastDeltaText`）、`yearChange(ctx,rec,lastYear,base)`（调用 `base()` 才执行默认年份推进）。
- 通知型：`onStart`、`onEnter`、`onChoose`、`onFinish`、`onRestore`，只观察不改变主流程。
- `ctx = { session, world, mechanics, config }`，`this` 为机制定义。
- Session 内部拆分 `baseCanUse` / `baseBranchYearOk` / `baseApplyEvent` / `baseYearChange` / `baseDescribeDelta` / `baseIsEnd`；无钩子时直接走对应 base 路径。属性循环改为按 `attrDefs` key 遍历；`Rec` 新增 `deltaByKey` / `isForByKey` / `lessForByKey`，保留原下标方法 `delta(i)` / `isFor(i)` / `lessFor(i)` 兼容。

### 4. 不变式与门禁

- 未声明 `mechanics` 的世界：钩子为空，`canUse`/`branchYearOk`/`applyEvent`/`yearChange`/`describeDelta`/`isEnd` 与 E1 前等价；`test_core_equivalence.mjs` 的 `EXPECTED_ENGINE_DIGEST` **未修改**（`61a4dd4c…`）；`magic.js` / `xiuxian.js` / `talents.js` 仍字节一致。
- 新增 fast 步骤 `engine-mechanics`（`tools/test_engine_mechanics.mjs`）：注册表校验、`base` 不可替换、钩子行为（含 base 委托/覆盖）、属性重排与改名、内联机制、配置合并、生命周期、restore、未知机制报错。
- `tools/test_content_world.py` 增加世界包 `mechanics` 校验与 payload/registry 透传断言。
- 门禁规模：fast 33 步 / full 57 步。

## 后果

- 后续机制型世界可在经典脚本中 `registerMechanics` 并在世界包声明 `mechanics`，无需修改 `engine-core.js` 主流程即可改条件、年份分支、事件效果、属性文案、结局判定与生命周期观察。
- E1 不包含：自定义属性 key/新资源/存档扩展/属性页/HUD 数据驱动（E2）；机制脚本/插件的加载与沙箱权限边界（E3/E4）；当前声明了 `mechanics` 的世界需要自行保证对应机制在其 `World` 构造前注册（否则显式报错，不静默降级）。
- 机制型世界在 E1 之后还需 E2/E3 才能完整接入 UI/存档与插件分发；现有内容型世界流程不受影响。
