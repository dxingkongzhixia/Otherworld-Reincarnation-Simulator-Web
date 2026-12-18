#!/usr/bin/env sh
# Run a project Python tool with the same interpreter preference as the API:
# existing .venv first (backwards compatible), otherwise the bundled runtime.
set -eu

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
export PYTHONDONTWRITEBYTECODE=1

if [ "$#" -lt 1 ]; then
  echo "usage: run-tool.sh <repo-relative-tool.py> [args...]" >&2
  exit 2
fi
TOOL="$1"
shift

if [ "${ISEKAI_FORCE_EMBEDDED_PYTHON:-0}" != "1" ] && [ -x "$ROOT/.venv/bin/python" ]; then
  exec "$ROOT/.venv/bin/python" "$ROOT/$TOOL" "$@"
fi

PY=$("$ROOT/tools/embedded-python.sh" linux-x64)
exec "$PY" "$ROOT/$TOOL" "$@"
