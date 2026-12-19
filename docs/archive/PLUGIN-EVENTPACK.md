# 【已归档·已退役】插件声明式事件包（EventPack · E4）

> **已废弃（ADR-0125，2026-12-19）**：旧插件平台（v1 manifest、EventPack、旧插件状态/源码存储、旧入口与旧测试）整体退役，**不做兼容、不迁移、不双轨**。实现、入口与测试均已移除；本文仅留作历史参考。现行平台见 [PLUGIN-WORLDS.md](../PLUGIN-WORLDS.md)，决策见 [ADR-0125](../decisions/ADR-0125-plugin-world-runtime-and-ui-extension.md)。

> ADR-0115（持久化/就绪门控见 ADR-0124）。E4 给不可信插件一个**受控、声明式**的事件注入通道：插件只能提交 JSON 事件包，由宿主严格校验后追加到已有世界；不能注入脚本/钩子，不能修改或删除基础事件，不能注册机制（机制脚本是 E3 的可信一方代码）。存档 v6 Schema 结构不变（事件包作为 `plugin_state` 的可选数据保存）。

## 1. 权限与协议

插件 manifest 需要声明新权限 `content:events`（`contracts/plugin-manifest.schema.json` 与 `PluginHost.PERMISSIONS` 已加入；权限确认框会显示权限说明与限制警告）：

```json
{
  "id": "example.eventpack",
  "permissions": ["content:events"]
}
```

插件在 sandbox iframe 中通过宿主能力调用：

```js
const api = window.isekaiPlugin;
const result = await api.request('eventpack.set', {
  format: 'isekai-eventpack', version: 1, world: 'magic',
  add: [{
    id: '900000001', pid: '1000001',
    content: '插件事件：来自沙箱的额外一年',
    weight: '100', years: '1', str: '1'
  }]
});
// -> { ok: true, pluginId, world, events: 1 }
await api.request('eventpack.clear', {});
```

- `eventpack.set`：注册/替换**该插件自己的**事件包（一个插件同一时间只有一个包；再次调用覆盖旧包）；需要 `content:events`。成功后宿主把规范化包写入该插件的 `plugin_state` 记录（`eventPack`）。
- `eventpack.clear`：清除该插件的事件包及其持久化副本；需要 `content:events`。
- 宿主 `PluginHost.stop()`（禁用/卸载/宿主停止）会自动清除该插件事件包；禁用/卸载/启用失败时管理器同时清除 `plugin_state` 中的持久化副本。刷新后 `PluginManager.restore()` 会先重新校验并注册 `plugin_state` 中已持久化的包，再启动插件 iframe / `autoResume`；插件代码仍可重新 `eventpack.set`（同内容覆盖或更新为新包）。`PluginEntry.packsReady` 在持久化包注册完成后 resolve，`play.js` 的选世界/续玩会等待它，避免玩家抢在插件代码前续玩而缺失插件事件。
- 调试/测试钩子：`window.PluginEventPack`、`window.PluginEntry.eventPacks`。

## 2. EventPack 格式（`isekai-eventpack` v1，add-only）

```json
{
  "format": "isekai-eventpack",
  "version": 1,
  "world": "magic",
  "add": [
    {
      "id": "900000001",
      "pid": "1000001",
      "content": "事件正文",
      "weight": "100",
      "years": "1",
      "str": "1",
      "effects": { "hp": 1 },
      "resourceEffects": { "energy": 1 },
      "gates": { "hp": { "min": 1, "max": 50 } },
      "resourceGates": { "energy": { "min": 0 } }
    }
  ]
}
```

约束（宿主校验，失败抛结构化错误）：
- 顶层只允许 `format`/`version`/`world`/`add`；**不支持** `patch`/`remove`（add-only，禁止改删基础事件），未知字段直接拒绝。
- `world` 必须是注册表中存在且有可玩事件 payload 的世界（id `^[a-z0-9][a-z0-9_-]{0,63}$`）。
- `add` 非空数组，最多 100 条事件；整个包 JSON ≤ 256 KiB。
- 每个事件必须是对象，字段白名单与引擎事件紧凑字段一致：`FIELDS` 45 列 + 原版兼容字段（`picture/islike/isdislike/tag/create_time/update_time`）+ `id` + E2 通用字段（`effects/resourceEffects/gates/resourceGates`）；未知字段拒绝。
- 必填 `id`/`pid`/`content`：
  - `id`：正整数 int32 字符串/数字，且必须在**插件保留段 `900000000..999999999`**；同一包内不可重复。
  - `pid`：正整数 int32；必须指向目标世界已有事件，或同一包 `add` 中另一条事件；不能 `id == pid`（禁止插件自造根事件，保持世界 roots/defaultRootId 不变）。
  - `content`：非空字符串，≤ 4000 字符。
- 其余标量字段允许 string/number（数字需有限，字符串长度 ≤ 4000）；`effects`/`resourceEffects` 为 `key -> int32`，`gates`/`resourceGates` 为 `key -> {min?, max?}`（至少一个、min ≤ max）；属性 key 必须已在该世界声明：优先取 `payload.attributes`（E2）；省略时取该世界 `payload.mechanics` 解析出的 `mechanics.attrs`（E1/E3）。经 `PluginHost` 调用 `eventpack.set` 时，宿主会先让 `IsekaiMechanicsLoader.ensureForPayload` 加载该世界的机制脚本，再做校验；脚本未加载/加载失败或两者都没有时回落原版八维。无资源字段时 `resource*` 不能引用 key。
- 冲突：`id` 不能与基础世界事件或**其他启用插件**的 `id` 相同（`EVENTPACK_CONFLICT`）；同一插件覆盖自己的旧包不算冲突。校验失败不会修改当前生效包。
- 错误码：`PERMISSION_DENIED`、`EVENTPACK_INVALID`（`details.errors` 给出 `{path,message}` 列表）、`EVENTPACK_CONFLICT`（`details.errors` 带 `conflict:true`）、`EVENTPACK_WORLD_NOT_FOUND`、`EVENTPACK_UNAVAILABLE`。

## 3. 运行期合并与生命周期

- `web/plugins/event-pack.js` → `window.PluginEventPack`：`validateShape`、`validateForWorld`、`setPluginPack`、`clearPluginPack`、`getPluginPack`、`listPluginPacks`、`injectPayload`。
- `web/core/content/registry.js` 新增 `rawPayload(id)`（原始数据脚本对象）与 `payload(id)`（若存在启用插件包则返回合并后的浅拷贝，否则返回原对象）。`injectPayload` 把插件事件按构建器同一紧凑行规则（45 列；含 E2 字段时追加 45..48 列）写入 `events` 拷贝；基础 payload 对象不被修改；无生效插件包时返回原对象，历史行为/对象身份不变。
- 插件事件在**下一次选择世界或续玩构建 `World` 时**合并（`IsekaiContent.payload(id)` → `WORLD_DATA[id].payload()`）；已在进行中的一世保持当前 `World` 不变，重开/重选/刷新后生效。`tools/simulate.mjs` 不加载插件（仅本地/宿主运行期生效）。
- 禁用/卸载插件或宿主停止会清除其事件包，新构建的 `World` 不再含插件事件。
- 存档兼容：v6 Schema 结构不变，事件包保存在 `save_state.data_json.pluginState` 的 `isekai.plugin-manager` 记录内（仅 `enabled:true` 的插件保存，随存档导出/导入/备份）；插件事件 id 在历史/consumed 中以普通事件 id 记录。若某存档当前事件来自已被禁用/卸载的插件事件，恢复时 `World` 找不到该事件，`resumeRun` 走既有失败路径清理 run 并提示（不静默伪造/不破坏基础事件）。若存档停在基础事件上，禁用插件后仍可正常续玩。
- 权限边界：插件事件包是纯 JSON 数据，无函数/脚本/表达式；插件仍不能访问 `IsekaiCore`、`registerMechanics`、DOM/存档/Cookie；E3 机制脚本仍是 `web/mechanics/` 下可信一方代码，与插件通道隔离。

## 4. 测试

- `tools/test_plugin_eventpack.mjs`（fast gate step `plugin-eventpack`）：EventPack 结构/ID 段/内容/长度/金额上限矩阵、pid 引用（基础/同包/缺失/禁止根）、E2 key 校验（含 E1/E3 `mechanics.attrs` 与 Host 延迟加载机制）、冲突/同插件覆盖、registry `rawPayload` vs `payload` 合并、引擎 `World`/`Rec` 正确解析插件事件（含 49 列扩展）、`PluginHost` 权限拒绝/`eventpack.set|clear`/`stop()` 清理与未知方法拒绝、`plugin_state` 持久化恢复与 `packsReady`。
- `tools/test_plugin_eventpack_browser.mjs`（full browser step `plugin-eventpack-browser`）：真实 `index.html` + `PluginEntry` + sandbox iframe 插件：确认框显示权限说明、`eventpack.set` 生效、合并 payload 含 900000001 且 raw 不变、无权限插件得到 `PERMISSION_DENIED`、真实开始魔幻世界后 `session.world` 含插件事件、刷新后仅等 `packsReady`（插件代码延迟 1.2s）即确认持久化包已注入、autoResume 后仍正常、禁用后从新 payload 与持久化状态移除、全程无页面/控制台错误。
- 门禁规模：fast 36 步 / full 61 步（新增 1 fast + 1 full browser 步骤）。
