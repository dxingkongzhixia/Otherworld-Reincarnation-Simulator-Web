# ADR-0051：claim registry 接入 method evidence

- 状态：已接受（P9 第七阶段）
- 日期：2026-12-14
- 关联：`reverse-kit/claims/core.json`、`reverse-kit/commands/claims.py`、`reverse-kit/lib/methods.py`、`tools/test_claims.py`、ADR-0050

## 决策

1. claim schema 增加可选字段：
   - `method`：方法名子串；
   - `methodRequired`：方法/offset 必须找到，否则 claim = unresolved。
2. 新增 `reverse-kit/lib/methods.py`：
   - script.json 方法加载；
   - ELF64 PT_LOAD 解析；
   - VA → offset；
   - 读取代码字节切片。
3. `claims.py` 对带 `method` 的 claim 自动生成 method evidence：
   - name / VA / offset / signature / bytesHex；
   - 在 JSON 和 Markdown 报告中展示；
   - method/offset 缺失时 claim 变为 `unresolved`。
4. 首批带 method 的 claim：
   - `save-unexperience-alias` → `PlayerSaveData$$.ctor`
   - `active-run-separate` → `game_session$$proceed`
   - `save-system-load` → `save_system$$load`
   - `event-life-root` → `event_database$$get_life_root`
5. claim registry 从 8 条扩展到 10 条。

## 证据

```text
python reverse-kit/commands/claims.py --json
  pass 9 / hypothesis 1 / unresolved 0 / fail 0

python tools/test_claims.py  PASS
```

测试验证：

- `save-unexperience-alias` 的 method evidence offset 非空；
- `active-run-separate` method pass；
- `save-system-load` 方法名包含 `save_system`；
- `event-life-root` method pass；
- `delta-literal-unresolved` 仍是 hypothesis。

## 限制

- 方法存在和 offset 有效不等于语义正确；仍需人工阅读反汇编。
- 当前环境没有 capstone/pyelftools，claims 不附带指令窗口。
- 尚未把 claim registry 接入 CI 总门禁。
- 部分实现层 claim（recordLife/plugin/Bearer）没有原版方法，仍使用文件/文本证据。

## 下一步

- 安装 capstone/pyelftools，给 method claim 增加 instruction window；
- 将 claim registry 接入 `tools/check.mjs` 或统一门禁；
- 或转向 Cookie/CSRF、P11 AI。
