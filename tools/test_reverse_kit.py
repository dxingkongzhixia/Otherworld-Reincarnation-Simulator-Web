#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Regression test for the reverse-kit reproducibility gate."""
from __future__ import print_function

import hashlib
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REPORTS = ROOT / '_tmp' / 'reverse-kit' / 'test-reports'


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
    save = ROOT / 'saves' / 'isekai.db'
    save_hash = sha(save) if save.is_file() else None
    source = sorted((ROOT / 'source').glob('*.apk'))[0]
    source_hash = sha(source)

    runs = []
    for _ in range(2):
        code, report, stdout, stderr = run([
            'reverse-kit/commands/reproduce.py', '--json', '--report-dir', str(REPORTS),
        ])
        assert code == 0, (stdout, stderr)
        assert report and report['ok'] is True
        assert all(item['matches'] for item in report['outputs'])
        manifest = Path(report['manifest'])
        assert manifest.is_file()
        verify_code, verify, vout, verr = run([
            'reverse-kit/commands/verify-manifest.py', str(manifest), '--json',
        ])
        assert verify_code == 0, (vout, verr)
        assert verify and verify['ok'] is True
        data = json.loads(manifest.read_text(encoding='utf-8'))
        assert data['format'] == 'isekai-reverse-kit-manifest'
        assert data['ok'] is True
        assert data['source']['sha256'] == source_hash
        runs.append(data)

    first = {o['committedPath']: o['sha256'] for o in runs[0]['outputs']}
    second = {o['committedPath']: o['sha256'] for o in runs[1]['outputs']}
    assert first == second, (first, second)
    assert first, 'no outputs recorded'
    assert sha(source) == source_hash, 'source APK changed'
    if save_hash is not None:
        assert sha(save) == save_hash, 'formal save changed'

    code, info, stdout, stderr = run(['reverse-kit/commands/unpack-apk.py', '--info', '--json'])
    assert code == 0, (stdout, stderr)
    assert info and info['ok'] is True
    assert all(info['required'].values()), info['required']
    assert info['source']['sha256'] == source_hash
    assert info['dataFiles'] > 100

    code, plan, stdout, stderr = run(['reverse-kit/commands/plan.py', '--json'])
    assert code == 0, (stdout, stderr)
    assert plan and plan['ok'] is True
    assert plan['source']['sha256'] == source_hash
    assert len(plan['stages']) >= 10
    assert plan['summary']['done'] >= 10, plan['summary']
    assert any(s['id'] == 'il2cpp-dump' for s in plan['stages'])
    code, dry, stdout, stderr = run(['reverse-kit/commands/run-pipeline.py', '--json'])
    assert code == 0, (stdout, stderr)
    assert dry and dry['dryRun'] is True
    assert len(dry['stages']) == len(plan['stages'])
    assert sha(source) == source_hash, 'source APK changed after preflight'
    if save_hash is not None:
        assert sha(save) == save_hash, 'formal save changed after preflight'
    print('REVERSE-KIT TEST PASS')


if __name__ == '__main__':
    main()
