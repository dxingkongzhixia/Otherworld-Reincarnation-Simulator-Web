# vendor/python — 内置 Python 运行库（ADR-0109）

目标：玩家/部署主机**没有系统 Python 时也能直接运行本地一键启动或服务器模式**。
运行库以压缩包形式入库，首次启动时由脚本校验 SHA-256 并解压到运行目录（不提交解压结果）。

## 包含内容

| 平台 | 压缩包 | 大小 | Python | 预装 |
|---|---|---|---|---|
| Windows x64 | `windows-x64/python-runtime.zip` | 11,424,753 B | 3.12.10（官方 embeddable） | `sqlite3`、`argon2-cffi==25.1.0`、`argon2-cffi-bindings==26.2.0`、`cffi==2.1.1`、`pycparser==3.12` |
| Linux x64 | `linux-x64/python-runtime.tar.gz` | 30,518,415 B | 3.12.16（python-build-standalone `20261215` stripped） | `sqlite3`、`argon2-cffi==25.1.0`、`argon2-cffi-bindings==21.2.0`、`cffi==2.1.1`、`pycparser==3.12` |

精确版本、路径、SHA-256 与大小以 `runtime-manifest.json` 为准（启动脚本和 `tools/test_embedded_python.py` 都读取/核对它）。

### 来源与校验

- Windows 源包：`python-3.12.10-embed-amd64.zip`（python.org 官方，下载镜像 `mirrors.huaweicloud.com`）
  - 源 SHA-256：`4acbed6dd1c744b0376e3b1cf57ce906f9dc9e95e68824584c8099a63025a3c3`
  - 在官方 embeddable 基础上加入 `Lib/site-packages`（离线 wheel 解压内容），并把 `python312._pth` 改为
    `python312.zip` / `.` / `Lib\site-packages` / `import site`，以支持服务器依赖 `argon2-cffi`。
- Linux 源包：`cpython-3.12.16+20261215-x86_64-unknown-linux-gnu-install_only_stripped.tar.gz`
  - 源 SHA-256：`482ab7e324d42b0701f9ae88a8a86e9591b84a9a89d69e91d760796474609aad`
  - 重新打包为去掉顶层 `python/` 前缀、固定 mtime 的 tar.gz（保留 `bin/python3 -> python3.12` 等符号链接），
    并把 Linux manylinux wheel 解压进 `lib/python3.12/site-packages`。
- 预装包来自 PyPI 二进制 wheel；各包 LICENSE 保留在解压后 `site-packages/*.dist-info/` 内。
- Python 自身许可证见 `LICENSE-PYTHON.txt`（PSF License）。

> Windows 3.12.10 与 Linux 3.12.16 都是 3.12 补丁版本；项目脚本只要求 Python 3.8+ 标准库。

## 自动调用方式

1. `start-local.bat`（Windows）/ `start-local.sh`（Linux/macOS local）：
   - 先找系统 Python 3.8+（`python` / `py -3` 或 `python3` / `python`）；
   - 没有（或版本过低）则调用 `tools/embedded-python.ps1` / `tools/embedded-python.sh`，
     解压内置运行库并执行 `tools/serve.py`。
2. `deploy/run-hosted.sh`（systemd `isekai-api.service` 调用）：
   - 优先已有 `.venv/bin/python`（兼容旧部署）；
   - 否则调用 `tools/embedded-python.sh linux-x64`，用内置 Python 运行 `server/api_v1.py`。
3. 解压目录：
   - 本地默认：项目根 `.runtime/python/<platform>/`（`.gitignore` 已忽略 `/.runtime/`）；
   - 服务器 systemd：`ISEKAI_RUNTIME_ROOT=/var/lib/isekai/runtime`（`ReadWritePaths=/var/lib/isekai`），
     避免在只读的 `/opt/isekai` 下解压；
   - 通用覆盖：`ISEKAI_RUNTIME_ROOT`（PowerShell 脚本同时使用 `ISEKAI_RUNTIME_ROOT`）。
4. 解压前校验压缩包 SHA-256；解压后写入 `.runtime-id`（与 manifest `id` 一致），后续启动直接复用。
   如果压缩包/目标损坏，删除对应 `.runtime/python/<platform>` 目录后重试，或运行
   `python tools/test_embedded_python.py` 自检。

## 维护

- 升级运行库：替换两个压缩包 → 更新 `runtime-manifest.json`（`id`/`sha256`/`bytes`/`pythonVersion`）
  → 同步 `tools/embedded-python.ps1`（读 manifest，无需硬编码）与 `tools/embedded-python.sh` 中的
  `RUNTIME_ID` / `EXPECTED_SHA256` 常量 → 运行 `python tools/test_embedded_python.py`。
- CI fast gate 的 `embedded-python` 步骤会在 Ubuntu 上真实解压 Linux 包并 import `sqlite3`/`argon2`；
  `.github/workflows/ci.yml` 的 `embedded-python-windows` job（windows-latest）真实执行 Windows 包并验证
  `start-local.bat` 强制内置路径。`ISEKAI_FORCE_EMBEDDED_PYTHON=1` 可跳过系统/venv 强制走内置。
- 这些是运行时二进制，不属于游戏素材；`tools/repo_guard.py` 允许 `vendor/python/`。
