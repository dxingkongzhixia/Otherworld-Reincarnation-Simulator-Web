#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Plan or run the text/string scan wrappers (tools/scan_text.py, tools/strings.py).

  python reverse-kit/commands/scan-strings.py --json
  python reverse-kit/commands/scan-strings.py --execute --json
  python reverse-kit/commands/scan-strings.py --input unpacked/assets/bin/Data/Managed/Metadata/global-metadata.dat --execute --json

Default input is `unpacked/`; a directory goes through `tools/scan_text.py`
(`text-by-file.txt` + `text-dump.txt`), a single file goes through
`tools/strings.py` (`strings.txt`, with `--utf8` unless `--ascii-only`).
Outputs default to `_tmp/reverse-kit/strings/` and never go into `source/`.
Both tools are read-only; the wrapper records before/after input stats.

Exit codes: 0 plan ready/done or scan succeeded, 1 execution failed,
2 blocked (input missing), 3 unresolved (scan tool missing), 4 usage error.
"""
from __future__ import print_function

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

TOOL_TEXT = ROOT / 'tools' / 'scan_text.py'
TOOL_BINARY = ROOT / 'tools' / 'strings.py'
DEFAULT_INPUT = 'unpacked'
DEFAULT_OUT = '_tmp/reverse-kit/strings'
DEFAULT_REPORT_DIR = '_tmp/reverse-kit/reports'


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


def input_info(path):
    p = Path(path)
    if p.is_dir():
        count = 0
        total = 0
        for child in p.rglob('*'):
            if child.is_file():
                count += 1
                try:
                    total += child.stat().st_size
                except OSError:
                    pass
        return {
            'path': relpath(ROOT, p),
            'exists': True,
            'kind': 'dir',
            'files': count,
            'bytes': total,
        }
    if p.is_file():
        item = describe(p)
        item['kind'] = 'file'
        return item
    return {'path': relpath(ROOT, p), 'exists': False, 'kind': None}


def dir_stat(path):
    p = Path(path)
    count = 0
    total = 0
    for child in p.rglob('*'):
        if child.is_file():
            count += 1
            try:
                total += child.stat().st_size
            except OSError:
                pass
    return {'files': count, 'bytes': total}


def build_plan(args):
    inp = resolve_path(args.input or DEFAULT_INPUT)
    out_dir = resolve_output(ROOT, args.out or DEFAULT_OUT, ALLOWED_OUTPUT_ROOTS)
    report_dir = resolve_output(ROOT, args.report_dir or DEFAULT_REPORT_DIR, ['_tmp'])
    info = input_info(inp)
    missing_inputs = [] if info['exists'] else [relpath(ROOT, inp)]

    if info['kind'] == 'dir':
        scan_mode = 'text-scan'
        tool = TOOL_TEXT
        outputs = [out_dir / 'text-by-file.txt', out_dir / 'text-dump.txt']
    elif info['kind'] == 'file':
        scan_mode = 'binary-strings'
        tool = TOOL_BINARY
        outputs = [out_dir / 'strings.txt']
    else:
        scan_mode = 'unknown'
        tool = None
        outputs = []
    tool_record = describe(tool) if tool is not None else None
    missing_outputs = [relpath(ROOT, p) for p in outputs if not p.is_file()]

    if missing_inputs:
        status = 'blocked'
    elif tool_record is None or not tool_record['exists']:
        status = 'unresolved'
    elif not args.execute and outputs and not missing_outputs:
        status = 'done'
    else:
        status = 'ready'

    return {
        'format': 'isekai-reverse-kit-scan-strings',
        'version': 1,
        'command': 'scan-strings',
        'mode': 'execute' if args.execute else 'plan',
        'scanMode': scan_mode,
        'status': status,
        'ok': status in ('ready', 'done') if not args.execute else False,
        'at': utc_now(),
        'input': info,
        'inputs': [info],
        'missingInputs': missing_inputs,
        'tool': tool_record,
        'outputs': [describe(p) for p in outputs],
        'missingOutputs': missing_outputs,
        'out': relpath(ROOT, out_dir),
        'reportDir': relpath(ROOT, report_dir),
        'minLength': args.min_length,
        'limitPerFile': args.limit_per_file,
        'asciiOnly': bool(args.ascii_only),
    }


def execute(args, plan):
    inp = resolve_path(args.input or DEFAULT_INPUT)
    out_dir = resolve_output(ROOT, args.out or DEFAULT_OUT, ALLOWED_OUTPUT_ROOTS)
    report_dir = resolve_output(ROOT, args.report_dir or DEFAULT_REPORT_DIR, ['_tmp'])
    kind = plan['input']['kind']
    if kind == 'dir':
        scan_mode = 'text-scan'
        tool = TOOL_TEXT
        outputs = [out_dir / 'text-by-file.txt', out_dir / 'text-dump.txt']
        argv = [sys.executable, str(TOOL_TEXT), str(inp), str(out_dir)]
        if args.min_length is not None:
            argv += ['--min-len', str(args.min_length)]
        if args.limit_per_file is not None:
            argv += ['--limit-per-file', str(args.limit_per_file)]
    else:
        scan_mode = 'binary-strings'
        tool = TOOL_BINARY
        outputs = [out_dir / 'strings.txt']
        argv = [sys.executable, str(TOOL_BINARY), str(inp), str(out_dir / 'strings.txt')]
        if args.min_length is not None:
            argv += ['--min', str(args.min_length)]
        if not args.ascii_only:
            argv += ['--utf8']

    if kind == 'dir':
        input_before = dir_stat(inp)
    else:
        input_before = describe(inp)
    out_dir.mkdir(parents=True, exist_ok=True)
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
        error = 'scan timed out after %ss' % args.timeout
    except Exception as exc:
        error = '%s: %s' % (type(exc).__name__, exc)
    duration_ms = int((time.time() - started) * 1000)
    finished_at = utc_now()

    if kind == 'dir':
        input_after = dir_stat(inp)
    else:
        input_after = describe(inp)
    output_records = [describe(p) for p in outputs]
    outputs_present = all(item['exists'] for item in output_records)
    return_code = proc.returncode if proc is not None else None
    command_ok = error is None and return_code == 0
    input_unchanged = input_before == input_after

    evidence = [
        {
            'claim': 'scan command exited 0',
            'method': 'subprocess return code',
            'result': 'pass' if command_ok else 'fail',
            'notes': error or '',
        },
        {
            'claim': 'scan output files were produced',
            'method': 'file existence + sha256',
            'files': [item['path'] for item in output_records],
            'result': 'pass' if outputs_present else 'fail',
        },
        {
            'claim': 'scan input was not modified',
            'method': 'sha256 before/after' if kind == 'file' else 'file count + total bytes before/after',
            'files': [relpath(ROOT, inp)],
            'result': 'pass' if input_unchanged else 'fail',
        },
    ]

    ok = command_ok and outputs_present and input_unchanged
    status = 'done' if ok else 'fail'
    if error is None and return_code != 0:
        error = 'scan exited with code %s' % return_code
    if error is None and not outputs_present:
        error = 'scan exited 0 but did not produce its output files'
    if error is None and not input_unchanged:
        error = 'scan modified its input'

    report = {
        'format': 'isekai-reverse-kit-scan-strings',
        'version': 1,
        'command': 'scan-strings',
        'mode': 'execute',
        'scanMode': scan_mode,
        'status': status,
        'ok': ok,
        'error': error,
        'startedAt': started_at,
        'finishedAt': finished_at,
        'argv': argv,
        'returnCode': return_code,
        'durationMs': duration_ms,
        'input': input_after,
        'outputs': output_records,
        'stdoutTail': (proc.stdout or '')[-4000:] if proc is not None else '',
        'stderrTail': (proc.stderr or '')[-4000:] if proc is not None else '',
        'evidence': evidence,
    }
    report_path, run_id = write_report(ROOT, report_dir, 'scan-strings', report)
    result = {
        'ok': ok,
        'status': status,
        'error': error,
        'mode': 'execute',
        'scanMode': scan_mode,
        'manifest': report_path,
        'runId': run_id,
        'argv': argv,
        'returnCode': return_code,
        'durationMs': duration_ms,
        'outputs': output_records,
        'evidence': evidence,
    }
    emit(result, args.json)
    return EXIT_OK if ok else EXIT_FAIL


def main(argv=None):
    parser = CommandParser(
        description='plan or run the read-only text/string scan wrappers',
        epilog='exit codes: 0 ok/ready/done, 1 execution failed, 2 blocked (input missing), '
               '3 unresolved (scan tool missing), 4 usage error',
    )
    parser.add_argument('--execute', action='store_true', help='run the scan (default is plan only)')
    parser.add_argument('--input', help='directory or file to scan (default: unpacked)')
    parser.add_argument('--out', help='output directory (default: _tmp/reverse-kit/strings)')
    parser.add_argument('--report-dir', help='report directory under _tmp (default: _tmp/reverse-kit/reports)')
    parser.add_argument('--min-length', dest='min_length', type=int, help='minimum string length passed to the scan tool')
    parser.add_argument('--limit-per-file', dest='limit_per_file', type=int, help='text-scan only: max lines per file')
    parser.add_argument('--ascii-only', dest='ascii_only', action='store_true', help='binary-strings only: skip UTF-8/CJK strings')
    parser.add_argument('--timeout', type=int, default=300, help='scan timeout in seconds (default: 300)')
    parser.add_argument('--json', action='store_true')
    args = parser.parse_args(argv)

    for flag, value, minimum in (('--min-length', args.min_length, 1), ('--limit-per-file', args.limit_per_file, 1),
                                 ('--timeout', args.timeout, 1)):
        if value is not None and value < minimum:
            emit({'ok': False, 'status': 'usage', 'error': '%s must be >= %d' % (flag, minimum)}, args.json)
            return EXIT_USAGE

    try:
        plan = build_plan(args)
    except UsageError as exc:
        emit({'ok': False, 'status': 'usage', 'error': str(exc)}, args.json)
        return EXIT_USAGE

    if not args.execute:
        emit(plan, args.json)
        if plan['status'] == 'blocked':
            return EXIT_BLOCKED
        if plan['status'] == 'unresolved':
            return EXIT_UNRESOLVED
        return EXIT_OK

    if plan['status'] == 'blocked':
        plan['action'] = 'blocked'
        emit(plan, args.json)
        return EXIT_BLOCKED
    if plan['status'] == 'unresolved':
        plan['action'] = 'unresolved'
        emit(plan, args.json)
        return EXIT_UNRESOLVED
    return execute(args, plan)


if __name__ == '__main__':
    sys.exit(main())
