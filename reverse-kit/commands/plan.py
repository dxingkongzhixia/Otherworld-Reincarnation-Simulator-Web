#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Evaluate the APK → web pipeline against the current workspace.

This is a preflight/plan command, not an executor. It reports which stages are
done, ready to run, or blocked by missing inputs/tools.
"""
from __future__ import print_function

import argparse
import glob
import hashlib
import json
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def sha256_file(path):
    h = hashlib.sha256()
    with open(str(path), 'rb') as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b''):
            h.update(chunk)
    return h.hexdigest()


def expand(pattern):
    return sorted(glob.glob(str(ROOT / pattern)))


def exists(pattern):
    return bool(expand(pattern))


def tool_ok(stage):
    if stage.get('toolPath'):
        return (ROOT / stage['toolPath']).is_file()
    tool = stage.get('tool')
    if not tool:
        return True
    return shutil.which(tool) is not None


def main(argv=None):
    parser = argparse.ArgumentParser(description='reverse-kit pipeline preflight')
    parser.add_argument('--pipeline', default=str(ROOT / 'reverse-kit' / 'pipelines' / 'apk-to-web.json'))
    parser.add_argument('--strict', action='store_true')
    parser.add_argument('--json', action='store_true')
    args = parser.parse_args(argv)

    pipeline = json.loads(Path(args.pipeline).read_text(encoding='utf-8'))
    source_files = expand(pipeline.get('source', 'source/*.apk'))
    source = None
    if source_files:
        p = Path(source_files[0])
        source = {'path': str(p.relative_to(ROOT)).replace('\\', '/'), 'bytes': p.stat().st_size, 'sha256': sha256_file(p)}

    stages = []
    for stage in pipeline.get('stages') or []:
        missing_inputs = [p for p in stage.get('inputs') or [] if not exists(p)]
        missing_outputs = [p for p in stage.get('outputs') or [] if not exists(p)]
        has_tool = tool_ok(stage)
        if not missing_inputs and not missing_outputs:
            status = 'done'
        elif not missing_inputs and has_tool:
            status = 'ready'
        else:
            status = 'blocked'
        stages.append({
            'id': stage['id'],
            'status': status,
            'command': stage.get('command'),
            'missingInputs': missing_inputs,
            'missingOutputs': missing_outputs,
            'toolOk': has_tool,
        })

    summary = {
        'done': len([s for s in stages if s['status'] == 'done']),
        'ready': len([s for s in stages if s['status'] == 'ready']),
        'blocked': len([s for s in stages if s['status'] == 'blocked']),
    }
    result = {'ok': source is not None, 'source': source, 'stages': stages, 'summary': summary}
    if args.json:
        print(json.dumps(result, ensure_ascii=False))
    else:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    if not source:
        return 2
    if args.strict and summary['blocked']:
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
