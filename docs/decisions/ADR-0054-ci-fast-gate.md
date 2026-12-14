# ADR-0054：GitHub Actions fast gate

- 状态：已接受（CI 第一阶段）
- 日期：2026-12-14
- 关联：`.github/workflows/ci.yml`、`tools/check.mjs`、`deploy/CI.md`、ADR-0053

## 决策

1. 新增 `.github/workflows/ci.yml`：
   - `ubuntu-latest`；
   - Node 24 / Python 3.12；
   - 安装 sql.js + fake-indexeddb 到 `_ci_deps/sqlite-wasm-validation`；
   - 运行 `node tools/check.mjs --json`；
   - 上传 `check-summary.json` 和 `_tmp/check/**`。
2. `check.mjs` 支持：
   - `ISEKAI_DEPS_ROOT`：依赖根目录；
   - `CHROME_PATH`：Chrome 路径；
   - `requiresSource`：没有 `source/*.apk` 时自动 skip reverse 步骤。
3. CI 只跑 fast gate：
   - 不启动浏览器；
   - 不依赖 hosted API；
   - 没有 `source/` 的 checkout 不会因 reverse 步骤失败。
4. 本地等价命令写入 `deploy/CI.md`。

## 证据

```text
node tools/test_check.mjs  PASS
node tools/check.mjs --json  PASS（20/20）
```

- dry-run 计划、browser 分类、`--only contracts` 均通过；
- 正式存档 hash 未变化。

## 限制

- GitHub Actions 尚未实际运行（本地无法验证云端 runner）。
- 浏览器 E2E / hosted API 仍只在本地 `--all` 跑。
- Chrome、puppeteer、api-v1 pylibs 路径尚未完全参数化。
- 未固定 Python 3.8 矩阵，CI 使用 3.12。
- 未做 PR 评论/失败摘要。
- 未上传浏览器截图或 full report。
