# 引擎整改报告（2026-12-18）

> 范围：`web/core/engine/engine-core.js`、机制脚本加载/模拟器校验、运行态存档封装、事件列 schema 一致性门禁。
> 目标：在**不改变既有玩法行为**（`EXPECTED_ENGINE_DIGEST` 不变）的前提下，为持续扩展世界/机制/插件打好结构基础，并消除已定位的性能热点。
> 配套 ADR：`docs/decisions/ADR-0122-engine-extension-foundation.md`。

## 1. 体检结论

### 1.1 性能（CPU profile：`node --cpu-prof tools/simulate.mjs 600`）

`simulate` 600 局自身耗时最高的位置：

| 热点 | 占比 |
|---|---|
| `pickFatherEvent` | 32.4% |
| `proceed` | 14.3% |
| `baseCanUse` | 6.5% |
| `branchYearOk` 包装层 | 6.2% |
| `Rec.isForByKey` | 6.2% |
| `Rec.lessForByKey` | 6.2% |
| GC | 4.8% |
| `branchyears` getter | 2.9% |
| `canUse` 包装层 | 2.7% |
| `hookFn` | 2.4% |

纯 Node、每世界 1000 局基准：`magic` 约 **0.75 ms/局**，`xiuxian` 约 **5.4 ms/局**。修仙世界平均寿命 54 岁、事件库 4554 条，逐候选重复解析的代价被放大。

根因：

1. `Rec` 的 getter 在每次候选/每年重复执行 `String().trim()`、`parseInt`，`branchyears` 重复 `split('-')`；
2. 无机制钩子的默认世界（内置世界全部如此）仍为 `canUse` / `branchYearOk` 等构造参数数组和闭包、走 `runHook`；
3. `baseCanUse` / `baseApplyEvent` 对空 `gates` / `effects` 仍逐属性查门槛/效果；
4. `Rec` 直接暴露可变的 `.row`（`tools/test_restoration_m2.mjs` 在构造 World 后直接改 `row[F.jump]` / `row[F.number]`），阻碍安全的解析缓存。

### 1.2 架构（面向持续扩展世界/机制/插件）

引擎主体 `World / Rec / Session` + E1–E4 边界清晰，不需要重写或拆成多文件；但有四处结构债：

1. **事件列 schema 有 4 份拷贝**：`engine-core.js` 的 `F`、`tools/build_web_data.py` 的 `FIELDS/EXTRA_EVENT_FIELDS`、`web/plugins/event-pack.js` 的 `FIELDS/EXTRA_FIELDS`、`web/designer-core.js` 的 `FIELDS/EXTRA_FIELDS`；旧八维 key 也散落多处。目前没有自动化比对，加字段漏改一处会静默错位。
2. **运行态存档职责被切成两半**：`Session.toSaveData()/restore(save, extras)` 在引擎，`extras` 由 `web/app/run-state.js` 拼装；机制钩子没有正式的持久化状态槽位（只能塞进 attrs/resources，或自行约定对象而无法随 `activeRun` 恢复）。
3. **机制脚本校验重复**：`web/core/engine/mechanics-loader.js` 与 `tools/simulate.mjs` 各自实现白名单路径正则、版本校验、注册检查。
4. **行为回归覆盖偏窄**：`EXPECTED_ENGINE_DIGEST` 只覆盖 `magic` 40 个种子；分支年份最重、事件最多的 `xiuxian` 没有被固定摘要，结构改动时回归反馈不足。

## 2. 整改项

| 编号 | 级别 | 问题 | 整改措施 | 验收 |
|---|---|---|---|---|
| R1 | P0 | 逐候选重复解析 / 无钩子也走钩子层 / 空 map 也查门槛 | `Rec` 构造时预解析不可变字段（`_isForArr/_lessForArr/_deltaArr`、`_branchRange`、`_jumpIds`、标量字段）；`Session` 缓存 `_hooks`，无钩子直接走 `base*`；空 gates/effects 跳过；`pickFatherEvent` 直接查 `consumed` | `test_core_equivalence` digest 不变；simulate 600 局耗时下降；核心机制/属性测试 PASS |
| R2 | P0 | 事件列 schema / 旧属性 key 多处拷贝 | 新增 `tools/schema_consistency.mjs`（由 `test_core_equivalence.mjs` 调用，不增加门禁步数），从四处源码提取并逐项比对 `F`/`FIELDS`/extras/legacy keys | 故意改错任一处能被 `core-equivalence` 报错 |
| R3 | P0 | `Rec.row` 被构造后修改，解析视图与原始数据边界不清 | R1 的缓存建立在构造后只读前提上；把 `test_restoration_m2.mjs` 的两处构造后改行改为构造新 payload/新 `Rec`；文档注明 `row` 只读、修改需重建 World | 调整后 `restoration-m2` PASS |
| R4 | P1 | 运行态由引擎和 app 两边拼装、机制无持久化状态槽 | 引擎新增 `Session.toRunState(worldKey, rootId)` / `restoreRunState(run)`，`AppRunState.buildRun/restoreSession` 改为委托；`Session.mechanicsState` 可选对象随 `extras.mechanicsState` 持久化（为空时省略，旧存档与旧 run JSON 不变）；同步 `contracts/save-snapshot.schema.json`、文档和测试 | `test_app_flow`、`test_engine_mechanics`、contract-check 全 PASS；默认世界 `activeRun` JSON 结构不变 |
| R5 | P1 | 浏览器加载器与模拟器各写一份机制脚本校验 | `mechanics-loader.js` 导出 `verifyRegistered`；`tools/simulate.mjs` 复用 `IsekaiMechanicsLoader.scriptForPayload/isValidScriptPath/verifyRegistered`，删除重复的正则与版本校验实现 | `test_mechanics_script.mjs`、`simulate.mjs`、`test_content_world_browser` 相关逻辑一致 |
| R6 | P1 | 行为回归只固定 magic | `test_core_equivalence.mjs` 增加 `xiuxian` 40 种子行为摘要并固定 `EXPECTED_XIUXIAN_DIGEST`（原 `EXPECTED_ENGINE_DIGEST`/`EXPECTED_META_DIGEST` 保持不变） | 改动前后 xiuxian 摘要一致，纳入 `core-equivalence` |

## 3. 明确不做（P2，记录备查）

- 不拆分 `engine-core.js` 为多个 IIFE 文件：当前无构建/无 ESM，拆分只会增加全局加载顺序耦合。
- 不改钩子契约（替换型钩子显式调用 `base()`）与单机制模型；E4 仍只允许声明式事件包。
- 不给 `pickFatherEvent` 按年份建索引：分支事件按顺序消耗 RNG，索引化必须严格保持 RNG 调用序列，收益/风险不划算。
- 不引入多机制叠加/机制组合框架；等真实内容需求出现再做。

## 4. 验证与结果

全部 R1–R6 已按报告实施，未改变默认世界/机制语义：

- **R1 性能（纯 Node，每世界 1000 局）**：

  | 世界 | 整改前 | 整改后 | 约合 |
  |---|---|---|---|
  | `magic` | 0.75 ms/局 | **0.12 ms/局** | 6.2× |
  | `xiuxian` | 5.4 ms/局 | **0.49 ms/局** | 11× |

  第二轮（P1 微优化）：`pickFatherEvent` 在无钩子时的分支/门槛内联 fast path；`pickJumpTarget` 使用预解析字符串 key 并内联 canUse fast path；`proceed` 直接读缓存字段；`World.poolOf` 缓存每个根的池数组。以上均不改 RNG/钩子语义。

- **R2/R6 行为与结构门禁**：`node tools/test_core_equivalence.mjs` PASS
  - schema 一致性：45 列 + 4 扩展列、8 个旧属性 key 在 engine/build/event-pack/designer/play 五处一致
  - `EXPECTED_ENGINE_DIGEST = 61a4dd4c…` 不变（40 seeds magic）
  - 新增 `EXPECTED_XIUXIAN_DIGEST = 036b51e2…`（40 seeds xiuxian，4554 事件/3 根）固定并通过
  - `EXPECTED_META_DIGEST = b2ff63d9…` 不变
- **R3/R4**：`test_restoration_m2.mjs`（不再构造后改 `row`）、`test_engine_mechanics.mjs`（`mechanicsState` 恢复/重置）、`test_app_flow.mjs`（run envelope + `mechanicsState` round-trip、旧 run 清空陈旧状态）均 PASS；`contract-check.mjs --all` PASS。
- **R5**：`simulate.mjs 60` 通过，`test_mechanics_script.mjs` PASS，模拟器已复用 `IsekaiMechanicsLoader` 的白名单/版本校验。
- 浏览器回归：`e2e_local.mjs` PASS。`test_restoration_play_ui.mjs`（选项居中几何断言）与 `test_plugin_eventpack_browser.mjs`（资源 404 控制台断言）在本机本 clone 上**整改前后均失败**，与本次引擎改动无关。
- **行尾 / fast gate**：新增 `.gitattributes` 固定 `web/data/*.js` 为 LF（即使 Windows 保留 `core.autocrlf=true`），重新 checkout 四个生成文件后 `python tools/test_content_world.py` PASS。本机 `node tools/check.mjs --json`：**ok=true，32 pass，5 skip**（skip 为缺少 `source/*.apk` 的 reverse 步骤；本机 clone 缺 `source/`）。既有浏览器失败同前：本机 `web/assets` 仅 15/204 个清单文件（缺 177 个），属素材缺失环境问题，非本次引入。
