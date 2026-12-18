# ADR-0122：引擎扩展基础（解析缓存 / schema 一致性 / 运行态收口）

- 日期：2026-12-18
- 状态：已接受
- 相关：`docs/ENGINE-REMEDIATION-2026-12-18.md`、ADR-0112、ADR-0113、ADR-0114、ADR-0115、ADR-0098

## 背景

项目后续要持续扩展内容型世界、机制（E1–E3）与插件（E4）。体检发现：

1. `pickFatherEvent` 逐候选重复做 `String().trim()` / `parseInt` / `branchyears.split('-')`，无机制钩子的默认世界也走 `runHook` 的数组/闭包路径，空 `gates` / `effects` 仍逐属性查询；
2. 紧凑事件列顺序在 `engine-core.js`、`tools/build_web_data.py`、`web/plugins/event-pack.js`、`web/designer-core.js` 各有一份，旧八维 key 也散落多处，没有自动比对；
3. `Session.toSaveData()/restore(save, extras)` 与 `web/app/run-state.js` 各自拼装运行态 `extras`，机制没有正式的持久化状态槽；
4. `web/core/engine/mechanics-loader.js` 与 `tools/simulate.mjs` 重复实现机制脚本白名单/版本校验；
5. 行为摘要只覆盖 `magic`，分支年份最重的 `xiuxian` 没有固定摘要。

## 决定

1. **Rec 构造期解析视图**：`Rec` 在构造时一次性解析不可变字段（标量字段、`_isForArr/_lessForArr/_deltaArr`、`_branchRange`、`_jumpIds`、空 gates/effects 标记），getter 读缓存；`Rec.row` 视为只读快照，构造后修改需重建 `World`。过渡型请求 `mechanicsState` 不存在，不改变默认行为。
2. **钩子 fast path**：`Session` 缓存 `_hooks`；`canUse` / `branchYearOk` / `isEnd` / `describeDelta` / `applyEvent` / `yearChange` / `notifyHook` 在未注册对应钩子时直接走 `base*`，不构造参数数组/闭包；空 gates/effects 跳过对应循环；`pickFatherEvent` 直接查 `consumed` 并在无钩子时内联分支/门槛 fast path；`pickJumpTarget` 使用预解析字符串 `_jumpIds` 并内联 canUse fast path；`proceed` 直接读缓存字段；`World.poolOf` 缓存每根池数组（均保持 RNG 顺序与钩子调用顺序）。
3. **schema 一致性门禁**：新增 `tools/schema_consistency.mjs`，比对 engine `F`、build `FIELDS/EXTRA_EVENT_FIELDS`、event-pack/designer 拷贝及旧属性 key（含 `play.js`）；由 `tools/test_core_equivalence.mjs` 调用，**不新增门禁步数**。
4. **运行态收口**：`Session.toRunState(worldKey, rootId)` / `restoreRunState(run)` 成为 `activeRun` 整包约定（保持旧 JSON 结构与默认世界输出不变）；`AppRunState.buildRun/restoreSession` 改为委托。新增 `Session.mechanicsState`（必须可 JSON 序列化），非空时写入 `activeRun.extras.mechanicsState`，`start()` 重置、`restore()` 恢复/旧 run 回落 `{}`；`contracts/save-snapshot.schema.json` 允许可选 `extras.mechanicsState`。
5. **机制脚本校验复用**：`mechanics-loader.js` 导出 `verifyRegistered`；`tools/simulate.mjs` 加载同一 loader 并复用 `scriptForPayload/isValidScriptPath/verifyRegistered`，删除重复正则/版本校验。
6. **回归摘要扩展**：`test_core_equivalence.mjs` 保留 `EXPECTED_ENGINE_DIGEST` / `EXPECTED_META_DIGEST`，新增 `EXPECTED_XIUXIAN_DIGEST = 036b51e2…`（40 seeds xiuxian）。

## 后果

- 默认世界/既有机制玩法行为不变：`EXPECTED_ENGINE_DIGEST`、`EXPECTED_META_DIGEST`、`EXPECTED_XIUXIAN_DIGEST` 均固定通过；headless 1000 局 `magic` 约 6.2×、`xiuxian` 约 11× 加速。
- 事件 schema 改动仍需同步四处（以及 `play.js` 旧 HUD key），但 `core-equivalence` 会立即拦截不一致；`Rec.row` 构造后修改不再生效，测试/插件必须重建 `World`。
- 机制作者可把私有状态放 `ctx.session.mechanicsState`，随 `activeRun` 存入 v6 `save_state`；不改变 schema v6/SQL 与线上协议。
- 新增 `.gitattributes` 固定 `web/data/*.js` 为 LF，避免 Windows `core.autocrlf=true` 检出把生成文件改成 CRLF 导致 `content-world` 字节比对失败（生成文件内容不变）。
- 明确不做：拆分 `engine-core.js`、多机制叠加、钩子契约改造、按年份索引 `pickFatherEvent`（RNG 顺序风险）。
