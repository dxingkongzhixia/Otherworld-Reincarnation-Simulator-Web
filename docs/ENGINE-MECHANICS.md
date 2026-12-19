# 引擎机制接口（E1 · Mechanics）

> ADR-0112。E1 是**内核接口化**：把默认规则收口为不可替换的 `base` 机制，并提供经典脚本可调用的机制注册表 / 世界级钩子。
> 默认世界（`magic` / `xiuxian` / 内容型世界）不声明 `mechanics` 时仍走 `base`，行为与原实现逐字节等价（`EXPECTED_ENGINE_DIGEST` 不变）。
> E2 已支持自定义属性/资源/HUD（见 `docs/ENGINE-ATTRIBUTES.md`）；E3 机制脚本加载见 `docs/ENGINE-SCRIPTS.md`；第三方世界/界面走 `docs/PLUGIN-WORLDS.md` 的 v2 扩展平台。不可信插件仍不能注册机制；机制钩子需由经典脚本在构造 `World` 前注册；旧 EventPack 已退役归档。

## 1. 注册表 API（`window.IsekaiCore` / `window.Mechanics` 等价）

```js
const Isekai = window.Isekai; // index.html 的 engine-entry.js 映射，即 window.IsekaiCore
const unregister = Isekai.registerMechanics('my_world_rules', {
  version: 1,
  description: '示例机制',
  // attrs 可省略（默认八维）；E2 起可声明任意唯一属性 key（初始值/上下限/顺序/显示名），payload.attributes 优先
  attrs: Isekai.ATTRS.map((a) => ({ key: a.key, label: a.key === 'str' ? '武力' : a.label })),
  config: { bonus: 5 },  // 机制默认配置；世界包 mechanics.config 可覆盖
  hooks: {
    canUse(ctx, rec, base) {
      if (rec.content === '被封印') return false;
      return base();  // 返回 undefined 也会自动回落到 base()
    },
    applyEvent(ctx, rec, base) {
      const text = base(); // 需要原版默认效果时必须显式调用 base()
      if (rec.content === '奖励') {
        ctx.session.attrs.wit += ctx.config.bonus;
        return '额外获得智慧+' + ctx.config.bonus; // 返回字符串覆盖 lastDeltaText
      }
      return text;
    },
  },
});
```

| API | 说明 |
|---|---|
| `Isekai.Mechanics` | 冻结命名空间：`BASE_ID='base'`、`VERSION=1`、`HOOKS`、`register/get/list/unregister/resolve` |
| `Isekai.registerMechanics(id, def, {replace?})` | 注册并返回冻结定义；`id` 必须匹配 `^[a-z0-9][a-z0-9_-]{0,63}$`；重复注册需 `{replace:true}`；`base` 不可替换 |
| `Isekai.getMechanics(id)` | 取已注册定义或 `null`（`base` 始终存在） |
| `Isekai.listMechanics()` | 已注册机制数组（含 `base`） |
| `Isekai.unregisterMechanics(id)` | 删除自定义机制；删除 `base` 返回 `false` |
| `Isekai.resolveMechanicsSpec(spec)` | 解析世界 payload 的 `mechanics`：`undefined/''`→`base`、字符串→注册 id、`{id}`→注册 id、内联定义对象（含 `hooks`/`attrs`/`version`）→现场规范化（不进入全局注册表） |
| `Isekai.MECHANICS_HOOKS` | 允许的钩子名白名单 |

定义对象：`{ id, version?, description?, attrs?, config?, hooks? }`。
- `attrs` 省略时使用内置八维；提供时非空数组、key 唯一且匹配 `^[a-z][a-z0-9_]{0,31}$`（E2 起允许任意自定义 key；重复/非法 key/`min>max` 抛错）。每项 `{key,label?,initial?,min?,max?}`，顺序即 `snapshotAttrs()` / `describeDelta` 的顺序，`label` 用于变化文案。世界 payload 同时声明 `attributes` 时以 `payload.attributes` 为准（见 `docs/ENGINE-ATTRIBUTES.md`）。
- `hooks` 必须是对象；未知钩子名或非函数值直接抛错；定义的 `attrs`/`hooks`/`config` 均冻结。
- `config` 是机制默认配置；实际运行配置 = `mechanic.config` 浅合并世界 payload 的 `mechanics.config`（世界覆盖机制默认值）。

## 2. 世界 payload / 世界包声明

世界包 manifest（`content/worlds/<id>.json`）可选字段 `mechanics`：

```json
"mechanics": { "id": "my_world_rules", "config": { "bonus": 9 } }
```

也允许写字符串 `"mechanics": "my_world_rules"`（使用机制默认配置）。对象形式还可带 `script`（仅 `mechanics/<name>.js`，文件位于 `web/mechanics/`）与 `minVersion`（默认 1）；`build_web_data.py` 会校验并原样写入世界 payload（`<id>.json`/`<id>.js`/`worlds.js` 内嵌 payload）与注册表 `__WORLDS__` 元数据，由 `IsekaiMechanicsLoader` 在构造 `World` 前加载并校验注册 id/版本（见 `docs/ENGINE-SCRIPTS.md`）。未声明 `mechanics` 的世界输出与历史字节一致。JSON 世界包不能携带 `hooks`（只接受 `id`/`config`/`script`/`minVersion`，未知字段报错）——钩子是 JS，必须由脚本注册（未加载脚本且 id 未注册时 `new Isekai.World(payload)` 抛 `unknown mechanics: ...`）。

`World` 构造后暴露 `world.mechanics`（冻结定义）与 `world.mechanicsConfig`（合并后配置）；`Session` 暴露 `session.mechanics`、`session.mechanicsConfig`、`session.attrDefs`、`session.attrKeys`。钩子里的 `ctx = { session, world, mechanics, config }`，`this` 为机制定义对象。

## 3. 钩子契约

| 钩子 | 签名 | 语义 |
|---|---|---|
| `canUse` | `(ctx, rec, base) => boolean \| undefined` | 判定型：返回布尔值覆盖；返回 `undefined/null` 用 `base()`（记忆化，调用过不会重复执行默认判定） |
| `branchYearOk` | `(ctx, rec, year, base) => boolean \| undefined` | 同上；不调用 `base()` 且返回布尔值时不消耗默认分支 RNG |
| `describeDelta` | `(ctx, before, base) => string \| undefined` | 同上；返回字符串覆盖属性变化文案 |
| `isEnd` | `(ctx, rec, base) => boolean \| undefined` | 结局判定（`proceed` 中替代 `rec.isEnd`）；`type=1/2` 的默认判定仍可通过 `base()` 得到 |
| `applyEvent` | `(ctx, rec, base) => string \| undefined` | 接管默认 `applyEvent`：**必须调用 `base()` 才执行默认属性/天赋/职业/消耗效果**；返回字符串覆盖 `lastDeltaText` |
| `yearChange` | `(ctx, rec, lastYear, base) => void` | 接管默认 `yearChange`：**调用 `base()` 才执行默认年龄推进**；返回值忽略 |
| `onStart` | `(ctx, root) => void` | `start(rootId)` 选定根并重置状态后、进入根事件前；返回值忽略 |
| `onEnter` | `(ctx, rec) => void` | `enter()` 中每条事件应用并推进年份后；返回值忽略 |
| `onChoose` | `(ctx, yes, current) => void` | `choose(yes)` 校验通过后、解析目标前；返回值忽略 |
| `onFinish` | `(ctx, reason) => void` | `finish(reason)` 设置 `finished/reason` 后；返回值忽略 |
| `onRestore` | `(ctx, save, extras) => void` | `restore(save, extras)` 成功后；返回值忽略 |

注意：
- 判定/取值型钩子（`canUse` / `branchYearOk` / `describeDelta` / `isEnd`）返回 `undefined/null` 时自动回落到 `base()`；`base()` 结果记忆化。
- `applyEvent` / `yearChange` 是**替换型**钩子：注册了就必须在自己的逻辑里显式调用 `base()` 才保留默认行为。
- 生命周期通知型钩子只观察，不能改变主流程；抛出的异常会直接向调用方传播。
- 机制只覆盖其声明的钩子；未声明的钩子按 `base` 原逻辑执行。

## 4. 兼容与测试

- 无 `mechanics` 的世界：`new World(payload).mechanics.id === 'base'`，`base.hooks` 为空，所有路径与 E1 前相同；`tools/test_core_equivalence.mjs` 的 40 个种子 `EXPECTED_ENGINE_DIGEST` 未变化。
- `tools/test_engine_mechanics.mjs`（fast gate step `engine-mechanics`）覆盖注册校验、`base` 不可替换、各钩子语义（含 `base()` 委托/覆盖）、属性重排/改名、内联机制、世界配置合并、`onRestore`、未知机制报错。
- `tools/test_content_world.py` 覆盖世界包 `mechanics` 字段校验及 payload/registry 透传，并继续验证内置三世界重建字节一致。
- 后续路线：E2 数据驱动自定义属性/资源/HUD 已完成（`docs/ENGINE-ATTRIBUTES.md`，ADR-0113）；E3 机制脚本加载与版本/权限边界已完成（`docs/ENGINE-SCRIPTS.md`，ADR-0114）；旧 E4 EventPack 已由 ADR-0125 退役，由现行 [PLUGIN-WORLDS.md](PLUGIN-WORLDS.md) 的 v2 沙箱世界与 UI Slot 取代。
