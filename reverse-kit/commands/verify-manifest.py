#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Verify a reverse-kit manifest against the current workspace."""
from __future__ import print_function

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'reverse-kit'))
from lib.hashutil import sha256_file  # noqa: E402


def main(argv=None):
    parser = argparse.ArgumentParser(description='verify reverse-kit manifest')
    parser.add_argument('manifest')
    parser.add_argument('--json', action='store_true')
    args = parser.parse_args(argv)

    path = Path(args.manifest)
    manifest = json.loads(path.read_text(encoding='utf-8'))
    problems = []

    source = manifest.get('source') or {}
    source_path = ROOT / source.get('path', '')
    if not source_path.is_file():
        problems.append('source missing: %s' % source_path)
    elif sha256_file(source_path) != source.get('sha256'):
        problems.append('source hash mismatch: %s' % source_path)

    for item in manifest.get('inputs') or []:
        p = ROOT / item['path']
        if not p.is_file():
            problems.append('input missing: %s' % item['path'])
        elif sha256_file(p) != item.get('sha256'):
            problems.append('input hash mismatch: %s' % item['path'])

    for item in manifest.get('outputs') or []:
        p = ROOT / item['committedPath']
        if not p.is_file():
            problems.append('committed output missing: %s' % item['committedPath'])
        elif sha256_file(p) != item.get('committedSha256'):
            problems.append('committed output hash mismatch: %s' % item['committedPath'])
        if not item.get('matches'):
            problems.append('generated output did not match: %s' % item.get('committedPath'))

    if not manifest.get('ok'):
        problems.append('manifest ok=false')
    for ev in manifest.get('evidence') or []:
        if ev.get('result') != 'pass':
            problems.append('evidence failed: %s' % ev.get('claim'))

    result = {'ok': not problems, 'manifest': str(path), 'problems': problems}
    if args.json:
        print(json.dumps(result, ensure_ascii=False))
    else:
        print('reverse-kit verify: %s' % ('PASS' if not problems else 'FAIL'))
        for problem in problems:
            print('- ' + problem)
    return 0 if not problems else 1


if __name__ == '__main__':
    sys.exit(main())
