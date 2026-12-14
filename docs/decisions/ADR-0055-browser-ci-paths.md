# ADR-0055：浏览器依赖参数化与 full browser CI

- 状态：已接受（CI 第二阶段）
- 日期：2026-12-14
- 关联：`tools/paths.mjs`、`.github/workflows/ci.yml`、`deploy/CI.md`、ADR-0054

## 决策

1. 新增 `tools/paths.mjs`，统一解析：
   - `ROOT` / `WORKSPACE_TMP` / `TMP_ROOT`；
   - `E2E_DEPS`；
   - `SQL_DEPS` / `STORE_DEPS`；
   - `API_LIBS`；
   - `CHROME`（环境变量 + Windows/Linux 候选路径）。
2. 所有 E2E/测试脚本改为从 `paths.mjs` 取路径：
   - 不再硬编码 `D:/dshWork/_tmp/...`；
   - 临时数据库改用 `TMP_ROOT`；
   - puppeteer 用 `createRequire(path.join(E2E_DEPS,'package.json'))`；
   - API 测试用 `API_LIBS`；
   - sql.js/fake-indexeddb 用 `SQL_DEPS`。
3. `check.mjs` 增加 `E2E_DEPS`、`API_LIBS`、`STORE_DEPS` 环境变量支持。
4. GitHub Actions 增加手动 `full-gate`：
   - `workflow_dispatch` + `full=true`；
   - ubuntu-latest / Node 24 / Python 3.12；
   - 安装 puppeteer-core、sql.js/fake-indexeddb、argon2-cffi；
   - `CHROME_PATH=/usr/bin/google-chrome`；
   - 运行 `node tools/check.mjs --all --json`；
   - 上传 report 与 `docs/shots/**`。
5. 默认 push/PR 仍只跑 fast gate；full gate 手动触发，避免 Linux headless 音频/Canvas 差异阻塞日常提交。

## 证据

本地参数化后：

```text
node tools/check.mjs --json  fast=PASS, 20 steps, 0 bad
node tools/test_check.mjs    PASS
```

以下 E2E/测试全部通过：

```text
e2e / e2e_media / e2e_run / e2e_award
test_v4_entry / test_local_entry / test_remote_entry
test_store_mode / test_dual_write_entry
test_api_v1 / test_remote_store / test_hosted_browser / test_export_import
test_plugin_host / test_plugin_manager_ui
test_store_ports
```

## 限制

- GitHub Actions 云端尚未实际执行；Ubuntu headless 音频/Spine 可能仍需调整。
- full-gate 是手动触发，不是每个 PR 必跑。
- Chrome/puppeteer 版本未固定。
- 缺少 `source/` 时 reverse 步骤仍 skip。
- 未做失败截图自动分类、PR 注释。
