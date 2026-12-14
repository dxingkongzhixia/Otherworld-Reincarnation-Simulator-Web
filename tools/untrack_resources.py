#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Remove tracked game resources from the git index without deleting local files.

Dry run by default. After applying, run tools/repo_guard.py and commit the
.gitignore/manifest/guard changes. Use tools/restore_assets.py to rebuild the
working tree from APK or relay.

  python tools/untrack_resources.py --dry-run
  python tools/untrack_resources.py --apply
"""
from __future__ import print_function

import argparse
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PATHS = ['source', 'unpacked', 'reverse', 'assets', 'saves', '_tmp', 'web/assets', 'docs/shots', 'web/data/spine.js']


def git(args, check=True):
    proc = subprocess.run(['git'] + args, cwd=str(ROOT), capture_output=True, text=True)
    if check and proc.returncode != 0:
        raise RuntimeError(proc.stderr.strip() or 'git failed: ' + ' '.join(args))
    return proc


def main(argv=None):
    parser = argparse.ArgumentParser(description='untrack non-compliant game resources')
    parser.add_argument('--apply', action='store_true')
    parser.add_argument('--json', action='store_true')
    args = parser.parse_args(argv)

    try:
        git(['rev-parse', '--is-inside-work-tree'])
    except Exception as exc:
        result = {'ok': False, 'error': str(exc)}
        print(json.dumps(result, ensure_ascii=False) if args.json else 'untrack: ERROR ' + str(exc))
        return 2

    commands = [['rm', '-r', '--cached', '--ignore-unmatch'] + PATHS]
    if not args.apply:
        result = {'ok': True, 'dryRun': True, 'commands': ['git ' + ' '.join(c) for c in commands]}
    else:
        for cmd in commands:
            git(cmd)
        result = {'ok': True, 'dryRun': False, 'removed': PATHS, 'localFiles': 'untouched'}
    print(json.dumps(result, ensure_ascii=False) if args.json else json.dumps(result, ensure_ascii=False, indent=2))
    return 0


if __name__ == '__main__':
    sys.exit(main())
