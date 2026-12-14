# ADR-0049：reverse-kit claim registry

- 状态：已接受（P9 第五阶段）
- 日期：2026-12-14
- 关联：`reverse-kit/claims/core.json`、`reverse-kit/commands/claims.py`、`reverse-kit/schemas/claim.schema.json`、`tools/test_claims.py`、ADR-0048

## 决策

1. 新增 claim registry `reverse-kit/claims/core.json`，每条 claim 包含：
   - `id` / `statement`；
   - `queries`；
   - `expectedFiles` / `searchFiles`；
   - `resultPolicy`：`pass | file | hypothesis | unresolved`；
   - `notes`。
2. 新增 `claims.py`：
   - 校验 expectedFiles 是否存在；
   - 对 searchFiles 做大小写不敏感行扫描；
   - 按 resultPolicy 输出 `pass / hypothesis / unresolved`；
   - 缺失文件一律 `unresolved`，不伪造成 pass。
3. 输出 JSON + Markdown 到 `_tmp/reverse-kit/reports/claims-<run>.json/.md`。
4. 首批 8 条 claim：
   - 灵元 = unExperience；
   - activeRun 独立；
   - recordLife 事务；
   - 插件 sandbox；
   - hosted Bearer；
   - script.json 方法地址；
   - contract gate；
   - 属性变化文案字面量未解析（hypothesis）。
5. `tools/test_claims.py` 校验 summary、关键 claim、匹配行和 source/save hash。

## 证据

```text
python reverse-kit/commands/claims.py --json
  ok true
  pass 7 / hypothesis 1 / unresolved 0 / fail 0

python tools/test_claims.py  PASS
```

## 限制

- claim registry 只证明“存在相关文件/文本”，不等于完整语义证明。
- grep 是词法匹配；结论仍需要人工审阅和反汇编证据。
- 目前没有方法地址/偏移级 claim。
- `hypothesis` 不能自动升级为 pass，必须人工更新 registry。

## 下一步

- 为关键游戏规则增加 `method + address + disassembly` claim；
- 将 claim registry 接入 CI 报告；
- 或转向 Cookie/CSRF、P11 AI。
