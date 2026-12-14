# ADR-0048：reverse-kit evidence 生成

- 状态：已接受（P9 第四阶段）
- 日期：2026-12-14
- 关联：`reverse-kit/commands/evidence.py`、`tools/test_reverse_evidence.py`、`reverse-kit/schemas/evidence.schema.json`、ADR-0047

## 决策

1. 新增 `evidence.py` 两种模式：
   - 默认：生成仓库/APK/IL2CPP 基础证据；
   - `--grep <term>`：在 `reverse/dump.cs`、`script.json`、`API-MAP.md`、
     `SAVE-FORMAT.md`、`REVERSE.md` 中做大小写不敏感行扫描。
2. 基础证据包括：
   - source APK SHA-256、大小、zip entries、Data 文件数、必需条目；
   - `reverse/dump.cs` 行数、`script.json` 方法数、两者 SHA-256；
   - `docs/API-MAP.md`、`web/data/magic.js`、`web/data/xiuxian.js`；
   - `tools/contract-check.mjs`。
3. grep 证据记录：
   - query；
   - 每个匹配的 `file / line / text`（最多 20 条）；
   - 没有匹配时结果为 `unresolved`，不伪装成事实。
4. 输出：
   - `_tmp/reverse-kit/reports/evidence-<run>.json`
   - 同名 `.md` 摘要（结果表 + 匹配行）。
5. `tools/test_reverse_evidence.py` 验证基础证据、IL2CPP 方法数/行数、
   grep 匹配和 source/save hash 不变。

## 证据

```text
python reverse-kit/commands/evidence.py --json
  ok true, 6 evidence

IL2CPP:
  dumpLines 246173
  scriptMethods 55832

python reverse-kit/commands/evidence.py --grep PlayerSaveData --grep unExperience --json
  PlayerSaveData 20 matches
  unExperience   15 matches

python tools/test_reverse_evidence.py  PASS
```

## 限制

- 仍是“按查询取证”，不是每个文档结论都自动绑定 evidence。
- grep 是词法匹配，不能证明语义；结论仍可能是 `hypothesis`。
- 偏移/方法地址级 evidence 需要后续接 `script.json` 和 `a64dis.py`。
- 不替代人工审阅。

## 下一步

- 建立 claim registry（JSON/Markdown）：每条结论 → 查询、期望文件、允许的 result；
- 将 claim registry 接入 evidence 报告；
- 对关键游戏规则生成 `method + offset + disassembly` evidence。
