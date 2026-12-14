# CI

## 1. 当前工作流

`.github/workflows/ci.yml`：

- `ubuntu-latest`
- Node 24
- Python 3.12
- 安装 `sql.js@1.13.0` + `fake-indexeddb@6` 到：

```text
$ISEKAI_DEPS_ROOT/sqlite-wasm-validation
```

- 运行：

```bash
node tools/check.mjs --json
```

- 上传 artifact：

```text
check-summary.json
_tmp/check/**
```

## 2. 环境变量

`tools/paths.mjs` 统一解析所有测试路径；`tools/check.mjs` 支持：

```text
ISEKAI_DEPS_ROOT   依赖根目录，默认 <repo>/../_tmp
CHROME_PATH        Chrome 路径
E2E_DEPS           puppeteer-core 目录
STORE_DEPS         sql.js/fake-indexeddb 目录
API_LIBS           argon2-cffi 目录
```

CI 设置：

```text
ISEKAI_DEPS_ROOT=<workspace>/_ci_deps
STORE_DEPS=<workspace>/_ci_deps/sqlite-wasm-validation
CONTRACT_DEPS=<workspace>/_ci_deps/contract-check
E2E_DEPS=<workspace>/_ci_deps/e2e
API_LIBS=<workspace>/_ci_deps/api-v1/pylibs
CHROME_PATH=/usr/bin/google-chrome
```

CI 还会安装：

```text
ajv@8.20.0 + ajv-formats@3.0.1 -> contract-check
```

## 3. Full gate

`.github/workflows/ci.yml` 还有手动触发的 `full-gate`：

```text
workflow_dispatch -> full=true
```

它会：

- 安装 puppeteer-core、sql.js/fake-indexeddb、argon2-cffi；
- 跑 `node tools/check.mjs --all --json`；
- 上传 `check-summary.json`、`_tmp/check/**`、`docs/shots/**`。

`relay-check` 单独验证资源链：

```text
--auto：本地 -> relay -> APK -> fallback
```

GitHub runner 无法访问 relay 时会标记 warning 并走 fallback；
服务器版部署使用 `--auto --server`，只读同源资源，不请求 relay。

## 4. 为什么默认 CI 只跑 fast gate

浏览器 E2E 在 Linux runner 上仍可能受：

- Chrome 版本；
- headless 音频/字体；
- file:// 限制；
- 端口占用；
- Spine/Canvas 渲染差异；

影响。因此默认 push/PR 跑 fast gate，full gate 手动触发。

`tools/paths.mjs` 已把 Chrome、puppeteer、sql.js、argon2 路径参数化；
本地可用 `CHROME_PATH` 等环境变量覆盖。

## 5. 本地等价命令

```powershell
$env:ISEKAI_DEPS_ROOT = "D:\dshWork\_tmp"
$env:STORE_DEPS = "D:\dshWork\_tmp\sqlite-wasm-validation"
node tools\check.mjs --json
```

## 6. 后续

- 在真实 GitHub Actions 上跑一次 fast + full；
- 固定 Chrome/puppeteer 版本；
- 上传 E2E 截图和失败日志；
- 固定 Python 3.8 兼容矩阵；
- 将 check report 接入 PR 注释/失败摘要。
