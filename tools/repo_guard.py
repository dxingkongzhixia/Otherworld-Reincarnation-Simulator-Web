#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Fail closed when non-compliant game resources are tracked by git.

Allowed in the open-source repo: code, schemas, docs, deploy, tests, MIT vendor.
Forbidden: APK, unpacked/reverse artifacts, raw data/assets, generated web data,
generated web art/audio, saves, screenshots, local _tmp.

Usage:
  python tools/repo_guard.py                 # tracked files (CI)
  python tools/repo_guard.py --staged        # pre-commit staged files
  python tools/repo_guard.py --paths-file x  # test hook, no git needed
  python tools/repo_guard.py --json
"""
from __future__ import print_function

import argparse
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

FORBIDDEN_PREFIXES = [
    'source/',
    'unpacked/',
    'reverse/',
    'assets/',
    'saves/',
    '_tmp/',
    'web/assets/',
    'docs/shots/',
]

FORBIDDEN_EXACT = {'web/data/spine.js', 'web/data/spine.json'}

GITIGNORE_REQUIRED = [
    '/source/',
    '/unpacked/',
    '/reverse/',
    '/assets/',
    '/saves/',
    '/_tmp/',
    '/web/assets/',
    '/web/data/spine.js',
    '/docs/shots/',
]

FIX = [
    'git rm -r --cached --ignore-unmatch source unpacked reverse assets saves _tmp web/assets docs/shots web/data/spine.js',
    'git add .gitignore tools/repo_guard.py tools/restore_assets.py resource-manifest.json',
]


def norm(path):
    return str(path).replace('\\', '/').lstrip('./')


def is_forbidden(path):
    p = norm(path)
    if p in FORBIDDEN_EXACT:
        return True
    return any(p == prefix[:-1] or p.startswith(prefix) for prefix in FORBIDDEN_PREFIXES)


def check_paths(paths):
    violations = sorted({norm(p) for p in paths if is_forbidden(p)})
    return violations


def read_paths_file(path):
    out = []
    for line in Path(path).read_text(encoding='utf-8').splitlines():
        line = line.strip()
        if line and not line.startswith('#'):
            out.append(line)
    return out


def git_paths(staged=False):
    args = ['git']
    if staged:
        args += ['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z']
    else:
        args += ['ls-files', '-z']
    proc = subprocess.run(args, cwd=str(ROOT), capture_output=True, text=True)
    if proc.returncode != 0:
        raise RuntimeError(proc.stderr.strip() or 'git command failed')
    return [p for p in proc.stdout.split('\x00') if p]


def gitignore_problems():
    path = ROOT / '.gitignore'
    if not path.is_file():
        return ['missing .gitignore']
    lines = {line.strip() for line in path.read_text(encoding='utf-8').splitlines()}
    return ['missing .gitignore entry: ' + entry for entry in GITIGNORE_REQUIRED if entry not in lines]


def main(argv=None):
    parser = argparse.ArgumentParser(description='guard the open-source repo against game resources')
    parser.add_argument('--staged', action='store_true', help='check staged additions instead of all tracked files')
    parser.add_argument('--paths-file', help='check a newline-separated path list instead of git')
    parser.add_argument('--json', action='store_true')
    args = parser.parse_args(argv)

    try:
        if args.paths_file:
            paths = read_paths_file(args.paths_file)
            source = 'paths-file'
        else:
            paths = git_paths(args.staged)
            source = 'git-staged' if args.staged else 'git-tracked'
    except Exception as exc:
        result = {'ok': False, 'error': str(exc), 'source': 'git'}
        print(json.dumps(result, ensure_ascii=False) if args.json else 'repo guard: ERROR ' + str(exc))
        return 2

    violations = check_paths(paths)
    ignore_problems = gitignore_problems()
    ok = not violations and not ignore_problems
    result = {
        'ok': ok,
        'source': source,
        'checked': len(paths),
        'violations': violations,
        'gitignore': ignore_problems,
        'fix': [] if ok else FIX,
    }
    if args.json:
        print(json.dumps(result, ensure_ascii=False))
    else:
        print('repo guard: %s (%s, %d files)' % ('PASS' if ok else 'FAIL', source, len(paths)))
        for item in violations:
            print('  forbidden tracked path: ' + item)
        for item in ignore_problems:
            print('  ' + item)
        if not ok:
            print('  fix:')
            for cmd in FIX:
                print('    ' + cmd)
    return 0 if ok else 1


if __name__ == '__main__':
    sys.exit(main())
