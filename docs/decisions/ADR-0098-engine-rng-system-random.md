# ADR-0098：引擎 RNG 对齐 Unity Mono `System.Random(seed)`

- 状态：已接受（收尾遗留项：`mulberry32` vs Unity `System.Random`）
- 日期：2026-12-17
- 关联：`web/core/engine/engine-core.js`、`tools/test_restoration_m2.mjs`、`tools/test_core_equivalence.mjs`

## 反汇编证据

`game_session.start`（0xA7A86C）：`seed == 0` 用 `Guid.NewGuid().GetHashCode()`，否则
`new System.Random(seed)`，事件抽取/分支年/权重/跳转均用该实例。Unity 的 Mono BCL 在
`libil2cpp.so` 中的实现：

- `System.Random..ctor(int)` 0x11D23E8：分配 `int[56]` 的 `SeedArray`，`MSEED = 161803398`、
  `MBIG = 0x7FFFFFFF`；`Seed == int.MinValue` 时 `subtraction = 0x7FFFFFFF`，否则 `Math.Abs(seed)`；
  `mj = MSEED - subtraction`；按 Knuth 减法生成器做两轮初始化（第二轮做 32 位有符号回绕后
  负值 `+ MBIG`），最后对象 0x10/0x14 存 `inext = 0`、`inextp = 21`。
- `System.Random.InternalSample` 0x11D25C8：`++inext/++inextp` 到 56 归 1；`ret = SeedArray[inext] - SeedArray[inextp]`；
  `ret == MBIG` 时 `--ret`，`ret < 0` 时 `+= MBIG`；写回 `SeedArray[inext]`。
- `System.Random.Sample` / `Next(int maxValue)` 0x11D2678 / 0x11D27E0：`Sample() = InternalSample() * (1.0/MBIG)`，
  `Next(0, max) = (int)(Sample() * max)`（`int.MinValue` 分支使用 `GetSampleForLargeRange`，引擎范围均 ≤ int.MaxValue）。

## 实现

- `engine-core.js` 新增并导出 `systemRandom(seed)`（返回 `(0,1)` 的 `Sample()`，以及 `| 0` 32 位回绕模拟）
  与 `generateSeed()`（对应 `seed == 0` 时 Guid 哈希的任意非零 int32）。
- `Session` 构造与 `restore` 改用 `systemRandom(this.seed)`；`this.seed` 统一为有符号 int32
  （保留原始 `run_save.seed` 数值，续玩时同一 seed 可继续同一序列）。`mulberry32` 仍保留导出以兼容旧调用/测试。
- 事件序列/固定种子行为改变：`tools/test_core_equivalence.mjs` 更新 `EXPECTED_ENGINE_DIGEST` 为
  `61a4dd4cd39bad93f83c1b728c7770d3216fa6fba159d66305b44c9f1aa8588f`（meta digest 不变）。

## 验证

- `tools/test_restoration_m2.mjs` 新增对照参考值（.NET Framework 4.x csc 实测、同 Mono BCL 算法）：
  - `seed=42`：`Next()` 前 4 项 `1434747710, 302596119, 269548474, 1122627734`；`Next(0,100)` 前 8 项 `66,14,12,52,16,26,72,51`
  - `seed=1` / `-1`：`534011718, 237820880, 1002897798, 1657007234`（`Math.Abs`）
  - `seed=0`：`1559595546, 1755192844, 1649316166, 1198642031`
  - `seed=int.MinValue`：`1559595546, 1755192844, 1649316172, 1198642031, 442452829`（32 位回绕特判）
  - 同种子 Session 可复现、`restore({seed})` 后序列一致。
- `node tools/test_restoration_m2.mjs`、`node tools/test_core_equivalence.mjs`、`node tools/e2e_run.mjs`、`node tools/e2e_local.mjs` PASS。
