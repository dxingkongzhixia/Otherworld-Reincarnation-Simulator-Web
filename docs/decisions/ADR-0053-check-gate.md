# ADR-0053：统一 check.mjs 总门禁

- 状态：已接受（测试与 CI 门禁）
- 日期：2026-12-14
- 关联：`tools/check.mjs`、`tools/test_check.mjs`、ADR-0011、ADR-0047

## 决策

1. 新增 `tools/check.mjs`，按成本顺序编排现有测试：
   - contract / logic / storage / plugin / reverse / ops；
   - api / browser 只在 `--all` 或显式分类时运行。
2. 默认 `fast`：21 个步骤，不启动浏览器、不依赖 hosted API。
3. 命令行：
   - `--all`：包含浏览器 E2E 与 hosted API；
   - `--dry-run`：只输出计划，不执行；
   - `--json`：stdout 只输出最终 JSON，进度写 stderr/普通输出；
   - `--only <id>`：运行指定步骤；
   - `--contracts|--logic|--storage|--api|--plugins|--reverse|--browser|--ops`：按分类；
   - `--fail-fast`：首个失败停止；
   - `--strict`：依赖缺失导致的 skip 视为失败。
4. 每步记录：
   - id / category / command；
   - status（pass/fail/skip/planned）；
   - exitCode / durationMs；
   - stdout/stderr tail。
5. 总报告：
   - `_tmp/check/<run-id>/report.json`；
   - 记录 source APK 与 `saves/isekai.db` 前后 SHA-256；
   - hash 变化会导致总门禁失败。
6. 依赖路径使用工作区 `_tmp`（`D:\dshWork\_tmp`），不是项目内 `_tmp`：
   - puppeteer-core；
   - sql.js/fake-indexeddb；
   - api-v1 pylibs；
   - Chrome。
   缺失时标记 skip + warning，默认不阻断；`--strict` 可阻断。

## 证据

```text
node tools/test_check.mjs  PASS
node tools/check.mjs --json  fast=PASS, 21 steps, 0 non-pass
```

`test_check` 覆盖：

- dry-run 计划；
- browser 分类只包含 browser 步骤；
- `--only contracts` 实际执行并通过；
- source APK 与正式存档 hash 不变。

## 限制

- 步骤串行执行，未并行化，`--all` 时间较长；
- 未接入 GitHub Actions/GitLab CI；
- 没有重试/隔离 profile 的进一步优化；
- 依赖缺失默认 skip，需要 `--strict` 才能强制失败；
- 报告只写本地 `_tmp`，未上传 artifact。
