#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Shared CLI helpers and exit codes for reverse-kit wrapper commands.

Wrapper commands (il2cpp-dump, disassemble, scan-strings) use one exit-code
vocabulary so callers and tests can tell "missing input" from "missing tool":

  0  plan reports done/ready, or execution succeeded
  1  execution or verification failed
  2  blocked: required source/input artifacts are missing
  3  unresolved: required external tool/dependency is missing
  4  usage / configuration error (bad arguments, unsafe output path)

When both "blocked" and "unresolved" apply, blocked wins (there is nothing to
process yet); the payload still lists missing tools/deps so both are visible.
"""
from __future__ import print_function

import argparse
import json
import secrets
import sys
from datetime import datetime, timezone
from pathlib import Path

EXIT_OK = 0
EXIT_FAIL = 1
EXIT_BLOCKED = 2
EXIT_UNRESOLVED = 3
EXIT_USAGE = 4

ALLOWED_OUTPUT_ROOTS = ['_tmp', 'unpacked', 'data', 'reverse', 'assets', 'docs', 'web']


class UsageError(Exception):
    """A configuration/usage problem detected before anything is written."""


class CommandParser(argparse.ArgumentParser):
    """ArgumentParser that exits with EXIT_USAGE (4), not argparse's default 2."""

    def error(self, message):
        self.print_usage(sys.stderr)
        sys.stderr.write('%s: error: %s\n' % (self.prog, message))
        raise SystemExit(EXIT_USAGE)


def utc_now():
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace('+00:00', 'Z')


def emit(payload, as_json=False):
    if as_json:
        print(json.dumps(payload, ensure_ascii=False))
    else:
        print(json.dumps(payload, ensure_ascii=False, indent=2))


def relpath(root, path):
    """Repository-relative POSIX path when possible, absolute otherwise."""
    p = Path(path)
    try:
        return str(p.resolve().relative_to(Path(root).resolve())).replace('\\', '/')
    except ValueError:
        return str(p)


def resolve_output(root, value, allowed_roots=None):
    """Resolve an output path inside the repo and one of the allowed roots.

    Refuses paths outside the repository and anything under source/.
    """
    root = Path(root).resolve()
    raw = Path(value)
    target = raw if raw.is_absolute() else (root / raw)
    target = target.resolve()
    try:
        rel = target.relative_to(root)
    except ValueError:
        raise UsageError('output must stay inside the repository: %s' % value)
    if not rel.parts:
        raise UsageError('output must not be the repository root: %s' % value)
    if rel.parts[0] == 'source':
        raise UsageError('refusing to write inside source/: %s' % value)
    if allowed_roots is not None and rel.parts[0] not in allowed_roots:
        raise UsageError('output must be under one of %s: %s' % (', '.join(allowed_roots), value))
    return target


def new_run_id(prefix):
    stamp = datetime.now(timezone.utc).strftime('%Y%m%d-%H%M%S')
    return prefix + '-' + stamp + '-' + secrets.token_hex(3)


def write_report(root, report_dir, prefix, report, run_id=None):
    """Write a pretty JSON report under report_dir; return (path, run_id).

    The run id is stamped into the payload as `runId` so the file matches the
    value returned to the caller. Pass `run_id` when an output file is named
    after the same id.
    """
    out_dir = Path(report_dir)
    if not out_dir.is_absolute():
        out_dir = Path(root) / out_dir
    out_dir.mkdir(parents=True, exist_ok=True)
    if run_id is None:
        run_id = new_run_id(prefix)
    payload = dict(report)
    payload['runId'] = run_id
    path = out_dir / (run_id + '.json')
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding='utf-8')
    return str(path), run_id
