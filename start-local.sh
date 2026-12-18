#!/usr/bin/env sh
# One-click local launcher: system Python 3.8+ when available, otherwise the
# bundled Linux x64 runtime. Arguments are forwarded to tools/serve.py.
set -eu

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
cd "$ROOT"

if [ "${ISEKAI_FORCE_EMBEDDED_PYTHON:-0}" != "1" ]; then
  if command -v python3 >/dev/null 2>&1 && python3 -c 'import sys, sqlite3; raise SystemExit(0 if sys.version_info >= (3, 8) else 1)' >/dev/null 2>&1; then
    exec python3 "$ROOT/tools/serve.py" "$@"
  fi
  if command -v python >/dev/null 2>&1 && python -c 'import sys, sqlite3; raise SystemExit(0 if sys.version_info >= (3, 8) else 1)' >/dev/null 2>&1; then
    exec python "$ROOT/tools/serve.py" "$@"
  fi
fi

OS=$(uname -s 2>/dev/null || echo unknown)
if [ "$OS" = "Darwin" ]; then
  echo "macOS 请先安装 Python 3.8+（内置运行库仅支持 Windows/Linux x64）。" >&2
  exit 2
fi

PY=$("$ROOT/tools/embedded-python.sh" linux-x64)
exec "$PY" "$ROOT/tools/serve.py" "$@"
