#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Run or plan the external Il2CppDumper step (pipeline stage `il2cpp-dump`).

  python reverse-kit/commands/il2cpp-dump.py --json            # plan only (default)
  python reverse-kit/commands/il2cpp-dump.py --execute --json  # run the dumper

The default mode only inspects inputs, outputs and the dumper tool; it never
runs Il2CppDumper and never writes into source/. `--execute` runs the tool as
`<dumper> <libil2cpp.so> <global-metadata.dat> <out-dir>` and writes a JSON
report under `_tmp/reverse-kit/reports/`.

Dumper discovery: `--dumper <path>` first, otherwise the `toolPath` declared by
the `il2cpp-dump` stage in `pipelines/apk-to-web.json` (that file is the single
source of truth for the external tool location). A `--dumper` ending in `.py`
is run with the current Python interpreter, which keeps local adapters and
tests cross-platform; real runs use the Il2CppDumper executable.

Exit codes: 0 plan done/ready or execution succeeded, 1 execution failed,
2 blocked (source inputs missing), 3 unresolved (Il2CppDumper missing),
4 usage/configuration error. See `lib/cliutil.py`.
"""
from __future__ import print_function

import json
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'reverse-kit'))
from lib.cliutil import (  # noqa: E402
    ALLOWED_OUTPUT_ROOTS, EXIT_BLOCKED, EXIT_FAIL, EXIT_OK, EXIT_UNRESOLVED, EXIT_USAGE,
    CommandParser, UsageError, emit, relpath, resolve_output, utc_now, write_report,
)
from lib.hashutil import sha256_file  # noqa: E402

PIPELINE = ROOT / 'reverse-kit' / 'pipelines' / 'apk-to-web.json'
STAGE_ID = 'il2cpp-dump'
DEFAULT_SO = 'unpacked/lib/arm64-v8a/libil2cpp.so'
DEFAULT_METADATA = 'unpacked/assets/bin/Data/Managed/Metadata/global-metadata.dat'
DEFAULT_OUT = 'reverse'
DEFAULT_REPORT_DIR = '_tmp/reverse-kit/reports'


def stage_spec():
    try:
        data = json.loads(PIPELINE.read_text(encoding='utf-8'))
    except Exception:
        return {}
    for stage in data.get('stages') or []:
        if stage.get('id') == STAGE_ID:
            return stage
    return {}


def resolve_path(value):
    p = Path(value)
    return p if p.is_absolute() else (ROOT / p)


def describe(path):
    p = Path(path)
    if p.is_file():
        return {
            'path': relpath(ROOT, p),
            'exists': True,
            'bytes': p.stat().st_size,
            'sha256': sha256_file(p),
        }
    return {'path': relpath(ROOT, p), 'exists': False}


def dumper_argv(dumper):
    if not dumper:
        return None
    if dumper.suffix.lower() == '.py':
        return [sys.executable, str(dumper)]
    return [str(dumper)]


def source_record():
    apks = sorted((ROOT / 'source').glob('*.apk'))
    if not apks:
        return None
    return describe(apks[0])


def build_plan(args):
    """Resolve paths and evaluate the stage without writing anything."""
    stage = stage_spec()
    so = resolve_path(args.so) if args.so else (ROOT / DEFAULT_SO)
    metadata = resolve_path(args.metadata) if args.metadata else (ROOT / DEFAULT_METADATA)
    out_dir = resolve_output(ROOT, args.out or DEFAULT_OUT, ALLOWED_OUTPUT_ROOTS)
    report_dir = resolve_output(ROOT, args.report_dir or DEFAULT_REPORT_DIR, ['_tmp'])

    if args.dumper:
        dumper = resolve_path(args.dumper)
        dumper_source = 'cli'
    else:
        tool_path = stage.get('toolPath')
        dumper = (ROOT / tool_path) if tool_path else None
        dumper_source = 'pipeline' if tool_path else 'none'
    dumper_ok = bool(dumper) and dumper.is_file()

    inputs = [so, metadata]
    missing_inputs = [relpath(ROOT, p) for p in inputs if not p.is_file()]
    outputs = [out_dir / 'dump.cs', out_dir / 'script.json']
    missing_outputs = [relpath(ROOT, p) for p in outputs if not p.is_file()]

    if args.execute:
        # Execute needs inputs and the tool even when old outputs are still around.
        if missing_inputs:
            status = 'blocked'
        elif not dumper_ok:
            status = 'unresolved'
        elif not missing_outputs:
            status = 'done'
        else:
            status = 'ready'
    else:
        # Plan mirrors plan.py precedence: existing outputs mean done.
        if missing_inputs:
            status = 'blocked'
        elif not missing_outputs:
            status = 'done'
        elif not dumper_ok:
            status = 'unresolved'
        else:
            status = 'ready'

    return {
        'format': 'isekai-reverse-kit-il2cpp-dump',
        'version': 1,
        'command': 'il2cpp-dump',
        'mode': 'execute' if args.execute else 'plan',
        'stage': STAGE_ID,
        'status': status,
        'ok': status in ('ready', 'done') if not args.execute else False,
        'at': utc_now(),
        'so': describe(so),
        'metadata': describe(metadata),
        'inputs': [describe(p) for p in inputs],
        'missingInputs': missing_inputs,
        'outputs': [describe(p) for p in outputs],
        'missingOutputs': missing_outputs,
        'dumper': {
            'source': dumper_source,
            'path': relpath(ROOT, dumper) if dumper else None,
            'ok': dumper_ok,
            'argv': (dumper_argv(dumper) + [str(so), str(metadata), str(out_dir)]) if dumper_ok else None,
        },
        'out': relpath(ROOT, out_dir),
        'reportDir': relpath(ROOT, report_dir),
    }


def execute(args, plan):
    """Run the dumper, verify outputs and write a report."""
    so = resolve_path(args.so) if args.so else (ROOT / DEFAULT_SO)
    metadata = resolve_path(args.metadata) if args.metadata else (ROOT / DEFAULT_METADATA)
    out_dir = resolve_output(ROOT, args.out or DEFAULT_OUT, ALLOWED_OUTPUT_ROOTS)
    report_dir = resolve_output(ROOT, args.report_dir or DEFAULT_REPORT_DIR, ['_tmp'])
    dumper = resolve_path(args.dumper) if args.dumper else None
    if not dumper:
        tool_path = stage_spec().get('toolPath')
        dumper = (ROOT / tool_path) if tool_path else None

    source_before = source_record()
    inputs_before = [describe(p) for p in (so, metadata)]
    out_dir.mkdir(parents=True, exist_ok=True)
    argv = (dumper_argv(dumper) or []) + [str(so), str(metadata), str(out_dir)]
    started_at = utc_now()
    started = time.time()
    proc = None
    error = None
    try:
        proc = subprocess.run(
            argv, cwd=str(ROOT), capture_output=True, text=True,
            timeout=max(1, args.timeout),
        )
    except subprocess.TimeoutExpired:
        error = 'dumper timed out after %ss' % args.timeout
    except Exception as exc:
        error = '%s: %s' % (type(exc).__name__, exc)
    duration_ms = int((time.time() - started) * 1000)
    finished_at = utc_now()

    source_after = source_record()
    inputs_after = [describe(p) for p in (so, metadata)]
    outputs = [describe(out_dir / 'dump.cs'), describe(out_dir / 'script.json')]
    outputs_present = all(item['exists'] for item in outputs)
    return_code = proc.returncode if proc is not None else None
    command_ok = error is None and return_code == 0
    inputs_unchanged = inputs_before == inputs_after
    source_unchanged = source_before == source_after

    evidence = [
        {
            'claim': 'il2cpp-dump command exited 0',
            'method': 'subprocess return code',
            'result': 'pass' if command_ok else 'fail',
            'notes': error or '',
        },
        {
            'claim': 'dump.cs and script.json were produced',
            'method': 'file existence + sha256',
            'files': [relpath(ROOT, out_dir / 'dump.cs'), relpath(ROOT, out_dir / 'script.json')],
            'result': 'pass' if outputs_present else 'fail',
        },
        {
            'claim': 'dump inputs unchanged',
            'method': 'sha256 before/after',
            'files': [relpath(ROOT, so), relpath(ROOT, metadata)],
            'result': 'pass' if inputs_unchanged else 'fail',
        },
    ]
    if source_before is None:
        evidence.append({
            'claim': 'source APK unchanged',
            'method': 'sha256 before/after',
            'files': [],
            'result': 'unresolved',
            'notes': 'no source/*.apk in this checkout; unpacked inputs were checked instead',
        })
    else:
        evidence.append({
            'claim': 'source APK unchanged',
            'method': 'sha256 before/after',
            'files': [source_before['path']],
            'result': 'pass' if source_unchanged else 'fail',
        })

    ok = command_ok and outputs_present and inputs_unchanged and source_unchanged
    status = 'done' if ok else 'fail'
    if error is None and return_code != 0:
        error = 'dumper exited with code %s' % return_code
    if error is None and not outputs_present:
        error = 'dumper exited 0 but did not produce dump.cs and script.json'
    if error is None and not inputs_unchanged:
        error = 'dumper modified its inputs'
    if error is None and not source_unchanged:
        error = 'dumper modified source/'

    report = {
        'format': 'isekai-reverse-kit-il2cpp-dump',
        'version': 1,
        'command': 'il2cpp-dump',
        'mode': 'execute',
        'stage': STAGE_ID,
        'status': status,
        'ok': ok,
        'error': error,
        'startedAt': started_at,
        'finishedAt': finished_at,
        'dumper': relpath(ROOT, dumper) if dumper else None,
        'argv': argv,
        'returnCode': return_code,
        'durationMs': duration_ms,
        'out': relpath(ROOT, out_dir),
        'inputs': inputs_after,
        'outputs': outputs,
        'source': source_after,
        'stdoutTail': (proc.stdout or '')[-4000:] if proc is not None else '',
        'stderrTail': (proc.stderr or '')[-4000:] if proc is not None else '',
        'evidence': evidence,
    }
    report_path, run_id = write_report(ROOT, report_dir, 'il2cpp-dump', report)
    result = {
        'ok': ok,
        'status': status,
        'error': error,
        'mode': 'execute',
        'manifest': report_path,
        'runId': run_id,
        'out': relpath(ROOT, out_dir),
        'argv': argv,
        'returnCode': return_code,
        'durationMs': duration_ms,
        'outputs': outputs,
        'evidence': evidence,
    }
    emit(result, args.json)
    return EXIT_OK if ok else EXIT_FAIL


def main(argv=None):
    parser = CommandParser(
        description='plan or run the external Il2CppDumper step (pipeline stage il2cpp-dump)',
        epilog='exit codes: 0 ok/ready, 1 execution failed, 2 blocked (inputs missing), '
               '3 unresolved (Il2CppDumper missing), 4 usage error',
    )
    parser.add_argument('--execute', action='store_true', help='run the dumper (default is plan only)')
    parser.add_argument('--dumper', help='Il2CppDumper executable (or .py adapter); default: pipeline toolPath')
    parser.add_argument('--so', help='override path to libil2cpp.so')
    parser.add_argument('--metadata', help='override path to global-metadata.dat')
    parser.add_argument('--out', help='output directory (default: reverse)')
    parser.add_argument('--report-dir', help='report directory under _tmp (default: _tmp/reverse-kit/reports)')
    parser.add_argument('--timeout', type=int, default=300, help='dumper timeout in seconds (default: 300)')
    parser.add_argument('--json', action='store_true')
    args = parser.parse_args(argv)

    try:
        plan = build_plan(args)
    except UsageError as exc:
        emit({'ok': False, 'status': 'usage', 'error': str(exc)}, args.json)
        return EXIT_USAGE

    if args.timeout < 1:
        emit({'ok': False, 'status': 'usage', 'error': '--timeout must be >= 1'}, args.json)
        return EXIT_USAGE

    if not args.execute:
        plan['ok'] = plan['status'] in ('ready', 'done')
        emit(plan, args.json)
        if plan['status'] == 'blocked':
            return EXIT_BLOCKED
        if plan['status'] == 'unresolved':
            return EXIT_UNRESOLVED
        return EXIT_OK

    if plan['status'] == 'blocked':
        plan['ok'] = False
        plan['action'] = 'blocked'
        emit(plan, args.json)
        return EXIT_BLOCKED
    if plan['status'] == 'unresolved':
        plan['ok'] = False
        plan['action'] = 'unresolved'
        emit(plan, args.json)
        return EXIT_UNRESOLVED
    return execute(args, plan)


if __name__ == '__main__':
    sys.exit(main())
