#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Execute selected reverse-kit pipeline stages with evidence.

Default is a dry run. `--execute` is required to run commands. The executor:
  - never runs a stage whose inputs/tool are missing (unless --skip-blocked)
  - skips already-done stages unless --rerun-done
  - requires --allow-destructive for stages marked destructive
  - checks source APK and saves/isekai.db hashes before/after every stage
  - writes a manifest with commands, hashes, stdout/stderr and evidence
"""
from __future__ import print_function

import argparse
import glob
import hashlib
import json
import platform
import secrets
import shlex
import shutil
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'reverse-kit'))
from lib.hashutil import sha256_file, file_record  # noqa: E402

ALLOWED_OUTPUT_ROOTS = ['_tmp', 'unpacked', 'data', 'reverse', 'assets', 'docs', 'web']


def now():
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace('+00:00', 'Z')


def expand(pattern):
    return sorted(glob.glob(str(ROOT / pattern)))


def exists(pattern):
    return bool(expand(pattern))


def tree_records(patterns):
    records = []
    for pattern in patterns or []:
        for item in expand(pattern):
            p = Path(item)
            if p.is_file():
                records.append(file_record(p, ROOT))
            elif p.is_dir():
                for child in sorted(p.rglob('*')):
                    if child.is_file():
                        records.append(file_record(child, ROOT))
    return records


def tool_ok(stage):
    if stage.get('toolPath'):
        return (ROOT / stage['toolPath']).is_file()
    tool = stage.get('tool')
    return True if not tool else shutil.which(tool) is not None


def output_allowed(pattern):
    first = pattern.replace('\\', '/').split('/', 1)[0]
    return first in ALLOWED_OUTPUT_ROOTS


def command_argv(stage):
    argv = shlex.split(stage['command'], posix=False)
    if argv and argv[0].lower() in ('python', 'python3'):
        argv[0] = sys.executable
    if argv and stage.get('toolPath') and Path(argv[0]).name.lower() == Path(stage['toolPath']).name.lower():
        argv[0] = str(ROOT / stage['toolPath'])
    return argv


def status(stage):
    missing_inputs = [p for p in stage.get('inputs') or [] if not exists(p)]
    missing_outputs = [p for p in stage.get('outputs') or [] if not exists(p)]
    ok_tool = tool_ok(stage)
    if not missing_inputs and not missing_outputs:
        return 'done', missing_inputs, missing_outputs, ok_tool
    if not missing_inputs and ok_tool:
        return 'ready', missing_inputs, missing_outputs, ok_tool
    return 'blocked', missing_inputs, missing_outputs, ok_tool


def select_stages(stages, args):
    selected = stages
    if args.stage:
        wanted = set(args.stage)
        selected = [s for s in selected if s['id'] in wanted]
    if args.from_stage:
        ids = [s['id'] for s in stages]
        selected = [s for s in selected if ids.index(s['id']) >= ids.index(args.from_stage)]
    if args.to_stage:
        ids = [s['id'] for s in stages]
        selected = [s for s in selected if ids.index(s['id']) <= ids.index(args.to_stage)]
    return selected


def main(argv=None):
    parser = argparse.ArgumentParser(description='execute reverse-kit pipeline stages')
    parser.add_argument('--pipeline', default=str(ROOT / 'reverse-kit' / 'pipelines' / 'apk-to-web.json'))
    parser.add_argument('--execute', action='store_true')
    parser.add_argument('--stage', action='append', help='stage id (repeatable)')
    parser.add_argument('--from', dest='from_stage')
    parser.add_argument('--to', dest='to_stage')
    parser.add_argument('--rerun-done', action='store_true')
    parser.add_argument('--skip-blocked', action='store_true')
    parser.add_argument('--allow-destructive', action='store_true')
    parser.add_argument('--report-dir', default=str(ROOT / '_tmp' / 'reverse-kit' / 'reports'))
    parser.add_argument('--json', action='store_true')
    args = parser.parse_args(argv)

    pipeline = json.loads(Path(args.pipeline).read_text(encoding='utf-8'))
    stages = select_stages(pipeline.get('stages') or [], args)
    source_files = expand(pipeline.get('source', 'source/*.apk'))
    if not source_files:
        print(json.dumps({'ok': False, 'error': 'source APK not found'}, ensure_ascii=False))
        return 2
    source = Path(source_files[0])
    save = ROOT / 'saves' / 'isekai.db'
    source_hash = sha256_file(source)
    save_hash = sha256_file(save) if save.is_file() else None

    for stage in stages:
        for pattern in stage.get('outputs') or []:
            if not output_allowed(pattern):
                print(json.dumps({'ok': False, 'error': 'output outside allowed roots: %s' % pattern}, ensure_ascii=False))
                return 3

    run_id = 'pipeline-' + datetime.now(timezone.utc).strftime('%Y%m%d-%H%M%S') + '-' + secrets.token_hex(3)
    report = {
        'format': 'isekai-reverse-kit-pipeline-run',
        'version': 1,
        'runId': run_id,
        'startedAt': now(),
        'finishedAt': None,
        'execute': bool(args.execute),
        'source': file_record(source, ROOT),
        'toolVersions': {'python': platform.python_version(), 'platform': platform.platform()},
        'stages': [],
        'ok': False,
    }

    if not args.execute:
        for stage in stages:
            st, mi, mo, tool = status(stage)
            report['stages'].append({'id': stage['id'], 'status': st, 'missingInputs': mi, 'missingOutputs': mo, 'toolOk': tool})
        report['ok'] = True
        report['finishedAt'] = now()
        print(json.dumps({'ok': True, 'dryRun': True, 'stages': report['stages']}, ensure_ascii=False) if args.json
              else json.dumps({'ok': True, 'dryRun': True, 'stages': report['stages']}, ensure_ascii=False, indent=2))
        return 0

    ok = True
    for stage in stages:
        st, mi, mo, tool = status(stage)
        record = {'id': stage['id'], 'status': st, 'missingInputs': mi, 'missingOutputs': mo, 'toolOk': tool,
                  'command': stage.get('command'), 'evidence': []}
        if st == 'done' and not args.rerun_done:
            record['action'] = 'skipped-done'
            report['stages'].append(record)
            continue
        if st == 'blocked':
            record['action'] = 'blocked'
            report['stages'].append(record)
            if args.skip_blocked:
                continue
            ok = False
            break
        if stage.get('destructive') and not args.allow_destructive:
            record['action'] = 'refused-destructive'
            report['stages'].append(record)
            ok = False
            break

        argv_cmd = command_argv(stage)
        inputs_before = tree_records(stage.get('inputs'))
        started = time.time()
        proc = subprocess.run(argv_cmd, cwd=str(ROOT), capture_output=True, text=True)
        duration = int((time.time() - started) * 1000)
        inputs_after = tree_records(stage.get('inputs'))
        outputs_after = tree_records(stage.get('outputs'))
        source_after = sha256_file(source)
        save_after = sha256_file(save) if save.is_file() else None
        record.update({
            'action': 'executed',
            'argv': argv_cmd,
            'returnCode': proc.returncode,
            'durationMs': duration,
            'stdoutTail': (proc.stdout or '')[-4000:],
            'stderrTail': (proc.stderr or '')[-4000:],
            'inputsBefore': inputs_before,
            'inputsAfter': inputs_after,
            'outputsAfter': outputs_after,
        })
        record['evidence'].append({
            'claim': 'stage command exited successfully',
            'method': 'subprocess return code',
            'result': 'pass' if proc.returncode == 0 else 'fail',
        })
        if source_after != source_hash:
            record['evidence'].append({'claim': 'source APK unchanged', 'method': 'sha256', 'result': 'fail'})
            ok = False
        else:
            record['evidence'].append({'claim': 'source APK unchanged', 'method': 'sha256', 'result': 'pass'})
        if save_hash is not None and save_after != save_hash:
            record['evidence'].append({'claim': 'formal save unchanged', 'method': 'sha256', 'result': 'fail'})
            ok = False
        if inputs_before != inputs_after:
            record['evidence'].append({'claim': 'stage inputs unchanged', 'method': 'tree sha256', 'result': 'fail'})
            ok = False
        else:
            record['evidence'].append({'claim': 'stage inputs unchanged', 'method': 'tree sha256', 'result': 'pass'})
        report['stages'].append(record)
        if proc.returncode != 0:
            ok = False
            break

    report['ok'] = ok
    report['finishedAt'] = now()
    report_dir = Path(args.report_dir)
    report_dir.mkdir(parents=True, exist_ok=True)
    path = report_dir / (run_id + '.json')
    path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    result = {'ok': ok, 'manifest': str(path), 'runId': run_id,
              'stages': [{'id': s['id'], 'action': s.get('action'), 'status': s.get('status')} for s in report['stages']]}
    print(json.dumps(result, ensure_ascii=False) if args.json else json.dumps(result, ensure_ascii=False, indent=2))
    return 0 if ok else 1


if __name__ == '__main__':
    sys.exit(main())
