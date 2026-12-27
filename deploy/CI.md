# CI（`.github/workflows/ci.yml`）

> Workflow triggers and jobs are defined in `.github/workflows/ci.yml`; current gate inventory is generated in `docs/knowledge/CODE-MAP.md`.
> 默认 push/PR 跑 `fast-gate` + `embedded-python-windows`；`full-gate` 只在 `workflow_dispatch` 且 `inputs.full` 为真时运行。

## 1. 三个 job

### 1.1 `fast-gate`（ubuntu-latest，20 分钟超时）

- Node 24、Python 3.12。
- 步骤：
  1. `python3 tools/repo_guard.py`（资源边界守卫）
  2. 确认已提交的 `web/data/magic.js` 存在
  3. 安装依赖到 `$ISEKAI_DEPS_ROOT`：
     - `STORE_DEPS=$ISEKAI_DEPS_ROOT/sqlite-wasm-validation`: `fake-indexeddb@6` for the `plugin-package-library` fast test
     - `CONTRACT_DEPS=$ISEKAI_DEPS_ROOT/contract-check`：`ajv@8.20.0` + `ajv-formats@3.0.1`
   4. Run `node tools/check.mjs --json > check-summary.json`; current selected steps are listed in the generated code map（含通用世界辅助审查 fast 步骤 `world-audit-selftest`、`world-audit-xiuxian`，魔幻世界辅助审查 fast 步骤 `magic-audit`、`magic-audit-selftest` 与可选 Rust 模拟器差分测试 `magic-audit-sim-rs`；ubuntu runner 自带 cargo 时构建 `tools/audit-sim-rs/` 并运行，缺 cargo 时该步骤打印显式 `SKIP test_audit_sim_rs`）。
  5. 上传 artifact：`check-summary.json`、`_tmp/check/**`

### 1.2 `embedded-python-windows`（windows-latest，15 分钟超时）

- Python 3.12。
- `python tools/test_embedded_python.py`：校验 `vendor/python/runtime-manifest.json` 与两个运行库压缩包（SHA-256/内容），在 Windows 上真实解压内置运行库并 `import sqlite3`、`argon2`，验证 `start-local.bat` 强制内置路径。
- Linux 运行库包的真实解压/import 由 `fast-gate` 的 `embedded-python` 步骤（ubuntu）覆盖。

### 1.3 `full-gate`（仅手动 `workflow_dispatch` + `inputs.full=true`，ubuntu-latest，60 分钟超时）

- 环境：Node 24、Python 3.12、`CHROME_PATH=/usr/bin/google-chrome`、`ISEKAI_ASSET_RELAY=${{ secrets.ISEKAI_ASSET_RELAY }}`。
- 步骤：
  1. `repo_guard.py`
  2. 若配置了 `ISEKAI_ASSET_RELAY`：`python3 tools/restore_assets.py --auto --relay-base "$ISEKAI_ASSET_RELAY" --json`
  3. `python3 tools/restore_assets.py --verify`（强制完整资源）
  4. 安装依赖：`STORE_DEPS`（同上）、`CONTRACT_DEPS`（同上）、`E2E_DEPS=$ISEKAI_DEPS_ROOT/e2e` 的 `puppeteer-core`、`API_LIBS=$ISEKAI_DEPS_ROOT/api-v1/pylibs` 的 `pip install --target ... -r server/requirements.txt`（argon2-cffi）
  5. Run `node tools/check.mjs --all --json > check-summary.json`; current full selection is listed in the generated code map（另含 full-only 的 `magic-audit-full` = `node tools/audit_magic_world.mjs --full --json` 与 `world-audit-full` = `node tools/test_audit_world.mjs --full`）。
  6. 上传 `check-summary.json`、`_tmp/check/**`、`docs/shots/**`

## 2. 环境变量

`tools/paths.mjs` / `tools/check.mjs` 支持：

| 变量 | 默认（本地） | CI | 说明 |
|---|---|---|---|
| `ISEKAI_DEPS_ROOT` | `<repo>/../_tmp` | `<workspace>/_ci_deps` | 依赖根目录（`check.mjs` 也把报告写在自己的 `_tmp/check`） |
| `STORE_DEPS` (`SQL_DEPS` alias) | `%ISEKAI_DEPS_ROOT%/sqlite-wasm-validation` | `$ISEKAI_DEPS_ROOT/sqlite-wasm-validation` | `fake-indexeddb` for `plugin-package-library` |
| `CONTRACT_DEPS` | `%ISEKAI_DEPS_ROOT%/contract-check` | `$ISEKAI_DEPS_ROOT/contract-check` | `ajv`/`ajv-formats` |
| `E2E_DEPS` | `%ISEKAI_DEPS_ROOT%/e2e` | `$ISEKAI_DEPS_ROOT/e2e` | `puppeteer-core` |
| `API_LIBS` | `%ISEKAI_DEPS_ROOT%/api-v1/pylibs` | `$ISEKAI_DEPS_ROOT/api-v1/pylibs` | `argon2-cffi` |
| `CHROME_PATH` | 自动探测常见 Chrome 路径 | `/usr/bin/google-chrome` | 浏览器测试 |
| `ISEKAI_ASSET_RELAY` | 未设置 | secret | `full-gate` 恢复资源用 |

## 3. Why CI runs fast by default

- fast gate 覆盖契约、玩法核心、存储、插件、AI 边界、反向工具链、运行库、部署模板，约 30–60 秒，适合每次 push/PR。
- 浏览器 E2E 与 hosted API 测试依赖 Chrome、资源恢复（relay secret）、puppeteer、argon2-cffi，耗时长且受 runner 环境影响，因此放在手动 `full-gate`。
- `full-gate` 在普通 push 上显示 skipped 是设计如此，不是失败。
- Read each run's JSON report for actual results; historical totals are not the current inventory.

## 4. Equivalent local commands

```powershell
# 与本机默认目录一致（D:\dshWork\_tmp）：通常无需设置环境变量
$env:ISEKAI_DEPS_ROOT = "D:\dshWork\_tmp"
$env:STORE_DEPS = "D:\dshWork\_tmp\sqlite-wasm-validation"
$env:E2E_DEPS = "D:\dshWork\_tmp\e2e"
$env:API_LIBS = "D:\dshWork\_tmp\api-v1\pylibs"
$env:CONTRACT_DEPS = "D:\dshWork\_tmp\contract-check"

node tools/check.mjs --json
node tools/check.mjs --all --json
node tools/audit_world.mjs --world magic --json   # 通用辅助审查 v4（fast gate 步骤 world-audit-selftest / world-audit-xiuxian 的同一实现）
node tools/audit_world.mjs --world xiuxian --json
node tools/audit_world.mjs --world magic --scenario contract200 --json   # 命名策略场景（另见 firestone-found / firestone-absorb）
node tools/audit_magic_world.mjs --full --json   # 重型魔幻审查（全量门禁步骤 magic-audit-full 的本地等价命令）
node tools/test_audit_sim_rs.mjs                 # 可选 Rust 模拟器差分测试（fast gate 步骤 magic-audit-sim-rs；magic+xiuxian+命名场景+--profile generic；缺 cargo 显式 SKIP）
node tools/test_check.mjs                        # 总门禁自测（source/ 缺失时跳过 APK 哈希断言并验证反向步骤显式 skip）
cd tools\audit-sim-rs && cargo test --release && cd ..\..   # Rust 单测 + 夹具离线校验（需要 cargo；Windows 缺 MSVC SDK 时见 docs/TESTING.md §7）
python tools/test_embedded_python.py
python tools/repo_guard.py
```

## 5. Possible follow-ups

- 固定 Chrome / puppeteer 版本；上传 E2E 失败截图与日志更细粒度；
- 将 check report 接入 PR 注释/失败摘要；
- Remove the unused `sql.js` package from CI dependency installation; current test sources import only `fake-indexeddb` from `STORE_DEPS`.
