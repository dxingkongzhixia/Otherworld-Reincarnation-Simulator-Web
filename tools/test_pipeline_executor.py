#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Regression test for reverse-kit/commands/run-pipeline.py."""
from __future__ import print_function

import hashlib
import json
import shutil
import subprocess
import sys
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

    pipeline = {
        'format': 'isekai-reverse-kit-pipeline',
        'version': 1,
        'source': 'source/*.apk',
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
    source = sorted((ROOT / 'source').glob('*.apk'))[0]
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
