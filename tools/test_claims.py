#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Regression test for reverse-kit/commands/claims.py.

Needs a local research checkout (`source/*.apk`, `reverse/script.json`,
`unpacked/lib/arm64-v8a/libil2cpp.so`); prints an explicit SKIP and exits 0
otherwise.
"""
from __future__ import print_function

import hashlib
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REPORTS = ROOT / '_tmp' / 'reverse-kit' / 'test-claims'


def sha(path):
    h = hashlib.sha256()
    with open(str(path), 'rb') as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b''):
            h.update(chunk)
    return h.hexdigest()


def run(args):
    proc = subprocess.run([sys.executable] + args, cwd=str(ROOT), capture_output=True, text=True)
    payload = None
    if proc.stdout.strip():
        try:
            payload = json.loads(proc.stdout.strip().splitlines()[-1])
        except Exception:
            payload = None
    return proc.returncode, payload, proc.stdout, proc.stderr


def main():
    source_files = sorted((ROOT / 'source').glob('*.apk'))
    reverse_missing = [p for p in ('reverse/script.json', 'unpacked/lib/arm64-v8a/libil2cpp.so')
                       if not (ROOT / p).is_file()]
    if not source_files or reverse_missing:
        print('SKIP: source/*.apk, reverse/script.json or unpacked/lib/arm64-v8a/libil2cpp.so not present; '
              'claim checks need a local research checkout')
        return
    source = source_files[0]
    save = ROOT / 'saves' / 'isekai.db'
    source_hash = sha(source)
    save_hash = sha(save) if save.is_file() else None

    code, result, stdout, stderr = run(['reverse-kit/commands/claims.py', '--json', '--report-dir', str(REPORTS)])
    assert code == 0, (stdout, stderr)
    assert result and result['ok'] is True
    summary = result['summary']
    assert summary['pass'] >= 8, summary
    assert summary['hypothesis'] >= 1, summary
    assert summary['unresolved'] == 0, summary
    report = json.loads(Path(result['json']).read_text(encoding='utf-8'))
    assert report['format'] == 'isekai-reverse-kit-claims-report'
    by_id = {c['id']: c for c in report['claims']}
    assert by_id['save-unexperience-alias']['result'] == 'pass'
    assert by_id['save-unexperience-alias']['matches']
    assert by_id['save-unexperience-alias']['method']['result'] == 'pass'
    assert by_id['save-unexperience-alias']['method']['matches'][0]['offset'] is not None
    assert by_id['active-run-separate']['method']['result'] == 'pass'
    assert by_id['save-system-load']['result'] == 'pass'
    assert by_id['save-system-load']['method']['matches'][0]['name'].find('save_system') >= 0
    assert by_id['event-life-root']['method']['result'] == 'pass'
    assert by_id['delta-literal-unresolved']['result'] == 'hypothesis'
    assert by_id['contract-gate-present']['result'] == 'pass'

    assert sha(source) == source_hash
    if save_hash is not None:
        assert sha(save) == save_hash
    print('REVERSE CLAIMS TEST PASS')


if __name__ == '__main__':
    main()
