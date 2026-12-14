#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Plan or run AArch64 disassembly through `tools/a64dis.py`.

  python reverse-kit/commands/disassemble.py --json
  python reverse-kit/commands/disassemble.py --method pick_father_event --json
  python reverse-kit/commands/disassemble.py --method pick_father_event --execute --json

The default is a plan: inputs (`unpacked/.../libil2cpp.so` +
`reverse/script.json`), optional dependencies (`capstone` / `pyelftools`) and
the method match are checked; nothing is disassembled. `--execute` (requires
`--method`) calls `tools/a64dis.py` and writes the captured disassembly plus a
JSON report under `_tmp/reverse-kit/`.

Dependencies are optional: when capstone or pyelftools is missing the command
reports `status=unresolved` and exits 3 instead of crashing. Missing inputs are
`blocked` (exit 2); usage errors exit 4; a failed disassembly run exits 1.
See `lib/cliutil.py` for the shared exit-code vocabulary.
"""
from __future__ import print_function

import importlib.util
import json
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'reverse-kit'))
from lib.cliutil import (  # noqa: E402
    ALLOWED_OUTPUT_ROOTS, EXIT_BLOCKED, EXIT_FAIL, EXIT_OK, EXIT_UNRESOLVED, EXIT_USAGE,
    CommandParser, UsageError, emit, new_run_id, relpath, resolve_output, utc_now, write_report,
)
from lib.hashutil import sha256_file  # noqa: E402

TOOL = ROOT / 'tools' / 'a64dis.py'
DEFAULT_SO = 'unpacked/lib/arm64-v8a/libil2cpp.so'
DEFAULT_SCRIPT = 'reverse/script.json'
DEFAULT_OUT_DIR = '_tmp/reverse-kit/disasm'
DEFAULT_REPORT_DIR = '_tmp/reverse-kit/reports'

# (display name, import module name) - kept in sync with tools/a64dis.py
DEPENDENCIES = [('capstone', 'capstone'), ('pyelftools', 'elftools')]


def missing_deps():
    missing = []
    for name, module in DEPENDENCIES:
        try:
            spec = importlib.util.find_spec(module)
        except Exception:
            spec = None
        if spec is None:
            missing.append(name)
    return missing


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


def source_record():
    apks = sorted((ROOT / 'source').glob('*.apk'))
    if not apks:
        return None
    return describe(apks[0])


def method_matches(script, needle):
    """Preview method hits from script.json without importing capstone."""
    try:
        data = json.loads(Path(script).read_text(encoding='utf-8'))
    except Exception as exc:
        return {'methodCount': None, 'matches': None, 'error': '%s: %s' % (type(exc).__name__, exc)}
    methods = data.get('ScriptMethod') or []
    if not needle:
        return {'methodCount': len(methods), 'matches': None, 'error': None}
    lowered = needle.lower()
    hits = []
    for m in methods:
        name = str(m.get('Name', ''))
        if lowered in name.lower():
            address = m.get('Address')
            try:
                address_int = int(address)
                address_hex = '0x%x' % address_int
            except Exception:
                address_int = None
                address_hex = None
            hits.append({
                'name': name,
                'address': address_int,
                'addressHex': address_hex,
                'signature': str(m.get('Signature', ''))[:160],
            })
    return {'methodCount': len(methods), 'matches': hits[:20], 'matchCount': len(hits), 'error': None}


def build_plan(args):
    so = resolve_path(args.so) if args.so else (ROOT / DEFAULT_SO)
    script = resolve_path(args.script) if args.script else (ROOT / DEFAULT_SCRIPT)
    out_dir = resolve_output(ROOT, args.out_dir or DEFAULT_OUT_DIR, ALLOWED_OUTPUT_ROOTS)
    report_dir = resolve_output(ROOT, args.report_dir or DEFAULT_REPORT_DIR, ['_tmp'])
    missing_inputs = [relpath(ROOT, p) for p in (so, script) if not p.is_file()]
    missing = missing_deps()
    preview = method_matches(script, args.method) if script.is_file() else {
        'methodCount': None, 'matches': None, 'error': None,
    }
    tool = describe(TOOL)

    if missing_inputs:
        status = 'blocked'
    elif not tool['exists']:
        status = 'unresolved'
    elif missing:
        status = 'unresolved'
    elif preview.get('error'):
        status = 'unresolved'
    elif args.method and preview.get('matchCount') == 0:
        status = 'unresolved'
    else:
        status = 'ready'

    issues = []
    if missing_inputs:
        issues.append('missing inputs: ' + ', '.join(missing_inputs))
    if not tool['exists']:
        issues.append('tools/a64dis.py missing')
    if missing:
        issues.append('missing dependencies: ' + ', '.join(missing))
    if preview.get('error'):
        issues.append('script.json unreadable: ' + preview['error'])
    if args.method and preview.get('matchCount') == 0:
        issues.append('no method matches %r in script.json' % args.method)

    return {
        'format': 'isekai-reverse-kit-disassemble',
        'version': 1,
        'command': 'disassemble',
        'mode': 'execute' if args.execute else 'plan',
        'status': status,
        'ok': status == 'ready' if not args.execute else False,
        'at': utc_now(),
        'so': describe(so),
        'script': describe(script),
        'inputs': [describe(so), describe(script)],
        'missingInputs': missing_inputs,
        'tool': tool,
        'dependencies': [{'name': name, 'ok': name not in missing} for name, _module in DEPENDENCIES],
        'missingDeps': missing,
        'method': args.method,
        'limit': args.limit,
        'startOffset': args.start_offset,
        'methodCount': preview.get('methodCount'),
        'matches': preview.get('matches'),
        'issues': issues,
        'outDir': relpath(ROOT, out_dir),
        'reportDir': relpath(ROOT, report_dir),
    }


def execute(args, plan):
    so = resolve_path(args.so) if args.so else (ROOT / DEFAULT_SO)
    script = resolve_path(args.script) if args.script else (ROOT / DEFAULT_SCRIPT)
    out_dir = resolve_output(ROOT, args.out_dir or DEFAULT_OUT_DIR, ALLOWED_OUTPUT_ROOTS)
    report_dir = resolve_output(ROOT, args.report_dir or DEFAULT_REPORT_DIR, ['_tmp'])

    source_before = source_record()
    inputs_before = [describe(p) for p in (so, script)]
    argv = [sys.executable, str(TOOL), str(so), str(script), args.method, str(args.limit)]
    if args.start_offset:
        argv.append(args.start_offset)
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
        error = 'a64dis timed out after %ss' % args.timeout
    except Exception as exc:
        error = '%s: %s' % (type(exc).__name__, exc)
    duration_ms = int((time.time() - started) * 1000)
    finished_at = utc_now()

    source_after = source_record()
    inputs_after = [describe(p) for p in (so, script)]
    outputs = []
    disassembly_file = None
    run_id = new_run_id('disassemble')
    text = proc.stdout if proc is not None else ''
    if proc is not None:
        out_dir.mkdir(parents=True, exist_ok=True)
        target = out_dir / (run_id + '.txt')
        target.write_text(text or '', encoding='utf-8')
        disassembly_file = describe(target)
        outputs.append(disassembly_file)
    outputs_present = disassembly_file is not None and disassembly_file['exists'] and disassembly_file['bytes'] > 0
    return_code = proc.returncode if proc is not None else None
    command_ok = error is None and return_code == 0
    inputs_unchanged = inputs_before == inputs_after
    source_unchanged = source_before == source_after

    evidence = [
        {
            'claim': 'a64dis command exited 0',
            'method': 'subprocess return code',
            'result': 'pass' if command_ok else 'fail',
            'notes': error or '',
        },
        {
            'claim': 'disassembly output is non-empty',
            'method': 'captured stdout written to file + size',
            'files': [disassembly_file['path']] if disassembly_file else [],
            'result': 'pass' if outputs_present else 'fail',
        },
        {
            'claim': 'disassembly inputs unchanged',
            'method': 'sha256 before/after',
            'files': [relpath(ROOT, so), relpath(ROOT, script)],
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
        error = 'a64dis exited with code %s' % return_code
    if error is None and not outputs_present:
        error = 'a64dis produced no disassembly output'
    if error is None and not inputs_unchanged:
        error = 'a64dis modified its inputs'
    if error is None and not source_unchanged:
        error = 'a64dis modified source/'

    report = {
        'format': 'isekai-reverse-kit-disassemble',
        'version': 1,
        'command': 'disassemble',
        'mode': 'execute',
        'status': status,
        'ok': ok,
        'error': error,
        'startedAt': started_at,
        'finishedAt': finished_at,
        'method': args.method,
        'matches': plan.get('matches'),
        'argv': argv,
        'returnCode': return_code,
        'durationMs': duration_ms,
        'disassemblyFile': disassembly_file,
        'outputs': outputs,
        'inputs': inputs_after,
        'source': source_after,
        'stdoutChars': len(text or ''),
        'stderrTail': (proc.stderr or '')[-4000:] if proc is not None else '',
        'evidence': evidence,
    }
    report_path, run_id = write_report(ROOT, report_dir, 'disassemble', report, run_id=run_id)
    result = {
        'ok': ok,
        'status': status,
        'error': error,
        'mode': 'execute',
        'manifest': report_path,
        'runId': run_id,
        'method': args.method,
        'matches': plan.get('matches'),
        'disassemblyFile': disassembly_file,
        'argv': argv,
        'returnCode': return_code,
        'durationMs': duration_ms,
        'evidence': evidence,
    }
    emit(result, args.json)
    return EXIT_OK if ok else EXIT_FAIL


def main(argv=None):
    parser = CommandParser(
        description='plan or run AArch64 disassembly through tools/a64dis.py',
        epilog='exit codes: 0 ok/ready, 1 execution failed, 2 blocked (inputs missing), '
               '3 unresolved (capstone/pyelftools or method missing), 4 usage error',
    )
    parser.add_argument('--execute', action='store_true', help='run tools/a64dis.py (default is plan only)')
    parser.add_argument('--method', help='method name substring (required with --execute)')
    parser.add_argument('--limit', type=int, default=400, help='max instructions per method (default: 400)')
    parser.add_argument('--start-offset', dest='start_offset', help='optional hex offset added to the method VA')
    parser.add_argument('--so', help='override path to libil2cpp.so')
    parser.add_argument('--script', help='override path to script.json')
    parser.add_argument('--out-dir', help='disassembly output directory (default: _tmp/reverse-kit/disasm)')
    parser.add_argument('--report-dir', help='report directory under _tmp (default: _tmp/reverse-kit/reports)')
    parser.add_argument('--timeout', type=int, default=120, help='a64dis timeout in seconds (default: 120)')
    parser.add_argument('--json', action='store_true')
    args = parser.parse_args(argv)

    if args.execute and not args.method:
        emit({'ok': False, 'status': 'usage', 'error': '--execute requires --method'}, args.json)
        return EXIT_USAGE
    if args.limit < 1:
        emit({'ok': False, 'status': 'usage', 'error': '--limit must be >= 1'}, args.json)
        return EXIT_USAGE
    if args.timeout < 1:
        emit({'ok': False, 'status': 'usage', 'error': '--timeout must be >= 1'}, args.json)
        return EXIT_USAGE
    if args.start_offset:
        try:
            int(args.start_offset, 16)
        except ValueError:
            emit({'ok': False, 'status': 'usage', 'error': '--start-offset must be hex (e.g. A0)'}, args.json)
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
