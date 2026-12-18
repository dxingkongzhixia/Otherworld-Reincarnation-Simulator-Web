#!/usr/bin/env sh
# Hosted API launcher used by deploy/isekai-api.service.
# Prefers an existing virtualenv (backwards compatible); otherwise uses the
# bundled Linux x64 Python runtime (argon2-cffi preinstalled), so a host with no
# system Python can still run server mode.
set -eu

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
export PYTHONDONTWRITEBYTECODE=1

if [ "${ISEKAI_FORCE_EMBEDDED_PYTHON:-0}" != "1" ] && [ -x "$ROOT/.venv/bin/python" ]; then
  exec "$ROOT/.venv/bin/python" "$ROOT/server/api_v1.py" "$@"
fi

PY=$("$ROOT/tools/embedded-python.sh" linux-x64)
exec "$PY" "$ROOT/server/api_v1.py" "$@"
