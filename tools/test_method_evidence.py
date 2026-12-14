#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Regression test for reverse-kit/commands/method-evidence.py.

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
REPORTS = ROOT / '_tmp' / 'reverse-kit' / 'test-method'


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
              'method evidence checks need a local research checkout')
        return
    source = source_files[0]
    save = ROOT / 'saves' / 'isekai.db'
    source_hash = sha(source)
    save_hash = sha(save) if save.is_file() else None

    code, report, stdout, stderr = run([
        'reverse-kit/commands/method-evidence.py', '--method', 'pick_father_event', '--json',
        '--report-dir', str(REPORTS),
    ])
    assert code == 0, (stdout, stderr)
    assert report and report['ok'] is True
    data = json.loads(Path(report['json']).read_text(encoding='utf-8'))
    ev = data['evidence']
    assert ev['result'] == 'pass'
    assert ev['matches'], 'no method matches'
    m = ev['matches'][0]
    assert m['address'] > 0
    assert m['offset'] is not None and m['offset'] >= 0
    assert m['bytesLength'] >= 16
    assert len(m['bytesHex']) == m['bytesLength'] * 2
    assert Path(report['markdown']).is_file()

    code, report, stdout, stderr = run([
        'reverse-kit/commands/method-evidence.py', '--method', 'definitely-no-such-method-xyz', '--json',
        '--report-dir', str(REPORTS),
    ])
    assert code != 0, (stdout, stderr)
    data = json.loads(Path(report['json']).read_text(encoding='utf-8'))
    assert data['ok'] is False
    assert data['evidence']['result'] == 'unresolved'

    assert sha(source) == source_hash
    if save_hash is not None:
        assert sha(save) == save_hash
    print('METHOD EVIDENCE TEST PASS')


if __name__ == '__main__':
    main()
