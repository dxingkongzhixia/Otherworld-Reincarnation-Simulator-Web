#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Reproduce generated web data in a temp directory and emit a run manifest.

This does not touch committed web/data/*.js. It runs the existing build scripts
against temp output directories, compares byte-for-byte with committed files,
and records input/output/source hashes for evidence.
"""
from __future__ import print_function

import json
import os
import platform
import secrets
import shutil
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'reverse-kit'))
from lib.hashutil import sha256_file, file_record, same_file  # noqa: E402


def now():
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace('+00:00', 'Z')


def run_step(name, argv, cwd):
    started = time.time()
    proc = subprocess.run(argv, cwd=str(cwd), capture_output=True, text=True)
    return {
        'name': name,
        'argv': argv,
        'returnCode': proc.returncode,
        'durationMs': int((time.time() - started) * 1000),
        'stdoutTail': (proc.stdout or '')[-4000:],
        'stderrTail': (proc.stderr or '')[-4000:],
    }


def main(argv=None):
    import argparse
    parser = argparse.ArgumentParser(description='reproduce generated web data')
    parser.add_argument('--report-dir', default=str(ROOT / '_tmp' / 'reverse-kit' / 'reports'))
    parser.add_argument('--json', action='store_true')
    args = parser.parse_args(argv)

    run_id = 'run-' + datetime.now(timezone.utc).strftime('%Y%m%d-%H%M%S') + '-' + secrets.token_hex(3)
    work = ROOT / '_tmp' / 'reverse-kit' / run_id
    if work.exists():
        shutil.rmtree(str(work))
    work.mkdir(parents=True)

    apks = sorted((ROOT / 'source').glob('*.apk'))
    if not apks:
        print('source APK not found', file=sys.stderr)
        return 2
    source = apks[0]
    source_before = file_record(source, ROOT)

    inputs = []
    for rel in [
        'data', 'assets/textassets', 'assets/textures',
        'tools/build_web_data.py', 'tools/build_web_meta.py', 'tools/build_web_spine.py',
        'web/data/magic.js', 'web/data/xiuxian.js', 'web/data/talents.js',
        'web/data/meta-data.js', 'web/data/spine.js', 'web/assets/spine/bailuozu.png',
    ]:
        p = ROOT / rel
        if p.is_dir():
            for child in sorted(p.rglob('*')):
                if child.is_file():
                    inputs.append(file_record(child, ROOT))
        elif p.is_file():
            inputs.append(file_record(p, ROOT))

    commands = []
    py = sys.executable
    temp_data = work / 'web-data'
    temp_meta = work / 'web-meta'
    temp_spine = work / 'web-spine'
    commands.append(run_step('build-web-data', [py, 'tools/build_web_data.py', 'data', str(temp_data)], ROOT))
    commands.append(run_step('build-web-meta', [py, 'tools/build_web_meta.py', 'assets/textassets', str(temp_meta)], ROOT))
    commands.append(run_step('build-web-spine', [
        py, 'tools/build_web_spine.py', 'assets/textassets', 'assets/textures', str(temp_spine),
    ], ROOT))

    pairs = [
        (temp_data / 'magic.js', 'web/data/magic.js'),
        (temp_data / 'xiuxian.js', 'web/data/xiuxian.js'),
        (temp_data / 'talents.js', 'web/data/talents.js'),
        (temp_meta / 'meta-data.js', 'web/data/meta-data.js'),
        (temp_spine / 'data' / 'spine.js', 'web/data/spine.js'),
        (temp_spine / 'assets' / 'spine' / 'bailuozu.png', 'web/assets/spine/bailuozu.png'),
    ]
    outputs = []
    evidence = []
    ok = all(cmd['returnCode'] == 0 for cmd in commands)
    for generated, committed in pairs:
        committed_path = ROOT / committed
        if not generated.is_file() or not committed_path.is_file():
            ok = False
            continue
        matches = same_file(generated, committed_path)
        if not matches:
            ok = False
        outputs.append({
            'path': str(generated.relative_to(ROOT)).replace('\\', '/'),
            'bytes': generated.stat().st_size,
            'sha256': sha256_file(generated),
            'committedPath': committed,
            'committedSha256': sha256_file(committed_path),
            'matches': matches,
        })
        evidence.append({
            'claim': 'generated output is byte-identical to committed file',
            'method': 'run build script into temp dir and compare SHA-256/bytes',
            'files': [str(generated.relative_to(ROOT)).replace('\\', '/'), committed],
            'result': 'pass' if matches else 'fail',
        })

    source_after = file_record(source, ROOT)
    if source_before != source_after:
        ok = False
        evidence.append({
            'claim': 'source APK is unchanged by reproduction',
            'method': 'sha256 before/after',
            'files': [source_before['path']],
            'result': 'fail',
        })
    else:
        evidence.append({
            'claim': 'source APK is unchanged by reproduction',
            'method': 'sha256 before/after',
            'files': [source_before['path']],
            'result': 'pass',
        })

    manifest = {
        'format': 'isekai-reverse-kit-manifest',
        'version': 1,
        'runId': run_id,
        'startedAt': now(),
        'finishedAt': now(),
        'ok': ok,
        'source': source_before,
        'toolVersions': {
            'python': platform.python_version(),
            'platform': platform.platform(),
        },
        'inputs': inputs,
        'outputs': outputs,
        'commands': commands,
        'evidence': evidence,
    }

    report_dir = Path(args.report_dir)
    report_dir.mkdir(parents=True, exist_ok=True)
    manifest_path = report_dir / (run_id + '.json')
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding='utf-8')

    result = {'ok': ok, 'manifest': str(manifest_path), 'runId': run_id,
              'outputs': [{'path': o['committedPath'], 'sha256': o['sha256'], 'matches': o['matches']} for o in outputs]}
    if args.json:
        print(json.dumps(result, ensure_ascii=False))
    else:
        print('reverse-kit reproduce: %s' % ('PASS' if ok else 'FAIL'))
        print('manifest: %s' % manifest_path)
    return 0 if ok else 1


if __name__ == '__main__':
    sys.exit(main())
