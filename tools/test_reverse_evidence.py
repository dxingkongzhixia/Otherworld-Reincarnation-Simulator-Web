#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Regression test for reverse-kit/commands/evidence.py.

Needs a local research checkout (`source/*.apk` plus `reverse/dump.cs` and
`reverse/script.json`); prints an explicit SKIP and exits 0 otherwise.
"""
from __future__ import print_function

import hashlib
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REPORTS = ROOT / '_tmp' / 'reverse-kit' / 'test-evidence'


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
    reverse_missing = [p for p in ('reverse/dump.cs', 'reverse/script.json') if not (ROOT / p).is_file()]
    if not source_files or reverse_missing:
        print('SKIP: source/*.apk or reverse/ IL2CPP artifacts not present; '
              'evidence checks need a local research checkout')
        return
    source = source_files[0]
    save = ROOT / 'saves' / 'isekai.db'
    source_hash = sha(source)
    save_hash = sha(save) if save.is_file() else None

    code, report, stdout, stderr = run(['reverse-kit/commands/evidence.py', '--json', '--report-dir', str(REPORTS)])
    assert code == 0, (stdout, stderr)
    assert report and report['ok'] is True
    path = Path(report['json'])
    assert path.is_file()
    assert Path(report['markdown']).is_file()
    data = json.loads(path.read_text(encoding='utf-8'))
    assert data['format'] == 'isekai-reverse-kit-evidence'
    assert data['ok'] is True
    evidence = {e['claim']: e for e in data['evidence']}
    il2cpp = evidence['IL2CPP dump.cs and script.json are present']
    assert il2cpp['result'] == 'pass'
    assert il2cpp['scriptMethods'] >= 50000
    assert il2cpp['dumpLines'] >= 200000

    code, report, stdout, stderr = run([
        'reverse-kit/commands/evidence.py', '--grep', 'PlayerSaveData', '--json', '--report-dir', str(REPORTS),
    ])
    assert code == 0, (stdout, stderr)
    data = json.loads(Path(report['json']).read_text(encoding='utf-8'))
    ev = data['evidence'][0]
    assert ev['result'] == 'pass'
    assert ev['matches'], 'no grep matches'
    assert all(m['line'] > 0 and m['file'] for m in ev['matches'])

    assert sha(source) == source_hash
    if save_hash is not None:
        assert sha(save) == save_hash
    print('REVERSE EVIDENCE TEST PASS')


if __name__ == '__main__':
    main()
