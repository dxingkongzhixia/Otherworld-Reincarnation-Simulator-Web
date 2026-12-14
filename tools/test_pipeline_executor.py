#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Regression test for reverse-kit/commands/run-pipeline.py.

Uses a tiny fixture APK under `_tmp/` as the pipeline source, so it does not
need the real `source/*.apk` (which the open-source repository does not ship)
and runs in CI.
"""
from __future__ import print_function

import hashlib
import json
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TMP = ROOT / '_tmp' / 'reverse-kit' / 'executor-test'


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
    if TMP.exists():
        shutil.rmtree(str(TMP))
    TMP.mkdir(parents=True)
    stage = TMP / 'stage.py'
    stage.write_text(
        'import sys\nfrom pathlib import Path\nPath(sys.argv[1]).write_text("")\n',
        encoding='utf-8',
    )
    fail = TMP / 'fail.py'
    fail.write_text('import sys\nsys.exit(7)\n', encoding='utf-8')

    # The executor only needs *a* source APK; a tiny fixture keeps this test
    # runnable without the real (not redistributable) source/*.apk.
    source_dir = TMP / 'source'
    source_dir.mkdir(parents=True)
    fixture_apk = source_dir / 'fixture.apk'
    with zipfile.ZipFile(str(fixture_apk), 'w') as zf:
        zf.writestr('fixture.txt', 'fixture-apk\n')
    fixture_source = '_tmp/reverse-kit/executor-test/source/*.apk'

    pipeline = {
        'format': 'isekai-reverse-kit-pipeline',
        'version': 1,
        'source': fixture_source,
        'stages': [
            {
                'id': 'write-one',
                'command': 'python _tmp/reverse-kit/executor-test/stage.py _tmp/reverse-kit/executor-test/out1.txt',
                'tool': 'python',
                'inputs': ['_tmp/reverse-kit/executor-test/stage.py'],
                'outputs': ['_tmp/reverse-kit/executor-test/out1.txt'],
            },
            {
                'id': 'write-two',
                'command': 'python _tmp/reverse-kit/executor-test/stage.py _tmp/reverse-kit/executor-test/out2.txt',
                'tool': 'python',
                'inputs': ['_tmp/reverse-kit/executor-test/stage.py'],
                'outputs': ['_tmp/reverse-kit/executor-test/out2.txt'],
            },
        ],
    }
    pipeline_path = TMP / 'pipeline.json'
    pipeline_path.write_text(json.dumps(pipeline, ensure_ascii=False), encoding='utf-8')
    source = fixture_apk
    save = ROOT / 'saves' / 'isekai.db'
    source_hash = sha(source)
    save_hash = sha(save) if save.is_file() else None

    reports = TMP / 'reports'
    code, result, stdout, stderr = run([
        'reverse-kit/commands/run-pipeline.py', '--pipeline', str(pipeline_path),
        '--execute', '--report-dir', str(reports), '--json',
    ])
    assert code == 0, (stdout, stderr)
    assert result and result['ok'] is True
    actions = {s['id']: s['action'] for s in result['stages']}
    assert actions == {'write-one': 'executed', 'write-two': 'executed'}, actions
    assert (TMP / 'out1.txt').is_file() and (TMP / 'out2.txt').is_file()
    manifest = json.loads(Path(result['manifest']).read_text(encoding='utf-8'))
    assert manifest['ok'] is True
    assert all(ev['result'] == 'pass' for s in manifest['stages'] for ev in s['evidence'])

    # Second run skips already-done stages.
    code, result, stdout, stderr = run([
        'reverse-kit/commands/run-pipeline.py', '--pipeline', str(pipeline_path),
        '--execute', '--report-dir', str(reports), '--json',
    ])
    assert code == 0, (stdout, stderr)
    assert {s['action'] for s in result['stages']} == {'skipped-done'}

    # Destructive stage requires --allow-destructive.
    destructive = dict(pipeline)
    destructive['stages'] = [{
        'id': 'destructive',
        'command': 'python _tmp/reverse-kit/executor-test/stage.py _tmp/reverse-kit/executor-test/out3.txt',
        'tool': 'python',
        'destructive': True,
        'inputs': ['_tmp/reverse-kit/executor-test/stage.py'],
        'outputs': ['_tmp/reverse-kit/executor-test/out3.txt'],
    }]
    path2 = TMP / 'destructive.json'
    path2.write_text(json.dumps(destructive), encoding='utf-8')
    code, result, stdout, stderr = run([
        'reverse-kit/commands/run-pipeline.py', '--pipeline', str(path2), '--execute', '--json',
    ])
    assert code != 0, (stdout, stderr)
    assert result['stages'][0]['action'] == 'refused-destructive'
    assert not (TMP / 'out3.txt').exists()

    # A failing stage stops the pipeline and marks ok=false.
    failing = dict(pipeline)
    failing['stages'] = [{
        'id': 'fail',
        'command': 'python _tmp/reverse-kit/executor-test/fail.py',
        'tool': 'python',
        'inputs': ['_tmp/reverse-kit/executor-test/fail.py'],
        'outputs': ['_tmp/reverse-kit/executor-test/never.txt'],
    }]
    path3 = TMP / 'failing.json'
    path3.write_text(json.dumps(failing), encoding='utf-8')
    code, result, stdout, stderr = run([
        'reverse-kit/commands/run-pipeline.py', '--pipeline', str(path3), '--execute', '--json',
    ])
    assert code != 0, (stdout, stderr)
    assert result['stages'][0]['action'] == 'executed'
    manifest = json.loads(Path(result['manifest']).read_text(encoding='utf-8'))
    assert manifest['ok'] is False

    assert sha(source) == source_hash, 'source APK changed'
    if save_hash is not None:
        assert sha(save) == save_hash, 'formal save changed'
    print('PIPELINE EXECUTOR TEST PASS')


if __name__ == '__main__':
    main()
