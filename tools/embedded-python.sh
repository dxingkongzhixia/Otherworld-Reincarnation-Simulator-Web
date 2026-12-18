#!/usr/bin/env sh
# Resolve (and extract on first use) the bundled Linux x64 Python runtime.
# Prints only the absolute python3 path on stdout so callers can capture it.
set -eu

PLATFORM="${1:-linux-x64}"
ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)

if [ "$PLATFORM" != "linux-x64" ]; then
  echo "embedded-python.sh: unsupported platform: $PLATFORM" >&2
  exit 2
fi
OS=$(uname -s 2>/dev/null || echo unknown)
ARCH=$(uname -m 2>/dev/null || echo unknown)
if [ "$OS" != "Linux" ] || [ "$ARCH" != "x86_64" ]; then
  echo "embedded-python.sh: bundled linux-x64 runtime cannot run on $OS/$ARCH" >&2
  exit 2
fi

RUNTIME_ROOT="${ISEKAI_RUNTIME_ROOT:-$ROOT/.runtime}"
TARGET="$RUNTIME_ROOT/python/$PLATFORM"
PY="$TARGET/bin/python3"
MARKER="$TARGET/.runtime-id"
ARCHIVE="$ROOT/vendor/python/linux-x64/python-runtime.tar.gz"
RUNTIME_ID="linux-x64-3.12.16-argon2-25.1.0"
EXPECTED_SHA256="da50767ecbc75661036636ec75ad9b1da011f8392dc8c28cf40ebdaf8b8b88d8"

if [ ! -x "$PY" ] || [ ! -f "$MARKER" ] || [ "$(cat "$MARKER" 2>/dev/null || true)" != "$RUNTIME_ID" ]; then
  if [ ! -f "$ARCHIVE" ]; then
    echo "embedded-python.sh: runtime archive missing: $ARCHIVE" >&2
    exit 1
  fi
  if command -v sha256sum >/dev/null 2>&1; then
    ACTUAL=$(sha256sum "$ARCHIVE" | awk '{print $1}')
    if [ "$ACTUAL" != "$EXPECTED_SHA256" ]; then
      echo "embedded-python.sh: checksum mismatch: $ACTUAL" >&2
      exit 1
    fi
  fi
  STAGING="$TARGET.tmp.$$"
  if ! mkdir -p "$RUNTIME_ROOT/python" 2>/dev/null || ! mkdir -p "$STAGING" 2>/dev/null; then
    echo "embedded-python.sh: runtime directory is not writable: $RUNTIME_ROOT" >&2
    echo "embedded-python.sh: move the project to a writable location or set ISEKAI_RUNTIME_ROOT to a writable directory and retry." >&2
    exit 1
  fi
  if ! tar -xzf "$ARCHIVE" -C "$STAGING"; then
    rm -rf "$STAGING"
    echo "embedded-python.sh: extraction failed for $ARCHIVE" >&2
    exit 1
  fi
  printf '%s\n' "$RUNTIME_ID" > "$STAGING/.runtime-id"
  if ! rm -rf "$TARGET" 2>/dev/null || ! mv "$STAGING" "$TARGET" 2>/dev/null; then
    rm -rf "$STAGING"
    echo "embedded-python.sh: cannot install runtime into $TARGET; set ISEKAI_RUNTIME_ROOT to a writable directory" >&2
    exit 1
  fi
fi

printf '%s\n' "$PY"
