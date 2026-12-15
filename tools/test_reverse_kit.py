#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Regression tests for the reverse-kit reproducibility gate and wrapper commands.

The source-dependent part (APK info, pipeline preflight, two reproducible runs)
needs a local research checkout with `source/*.apk` plus `data/` and `assets/`;
it prints an explicit SKIP and exits 0 when `source/*.apk` is absent (the
open-source repository does not ship the APK).

The wrapper-command part (il2cpp-dump / disassemble / scan-strings / a64dis
plan) always runs, using fixtures under `_tmp/reverse-kit/wrapper-test` so the
default plan, missing-input, missing-tool and missing-dependency branches are
covered without source or third-party tools.
"""
from __future__ import print_function

import hashlib
import importlib.util
import io
import json
import shutil
import subprocess
import sys
from contextlib import redirect_stdout
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REPORTS = ROOT / '_tmp' / 'reverse-kit' / 'test-reports'
TMP = ROOT / '_tmp' / 'reverse-kit' / 'wrapper-test'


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


def load_module(name, path):
    spec = importlib.util.spec_from_file_location(name, str(path))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def check_help(script):
    code, _payload, stdout, stderr = run([script, '--help'])
    assert code == 0, (script, stdout, stderr)
    assert 'usage:' in stdout.lower(), (script, stdout)


def prepare_fixtures():
    if TMP.exists():
        shutil.rmtree(str(TMP))
    fixture = TMP / 'fixture'
    so = fixture / 'unpacked' / 'lib' / 'arm64-v8a' / 'libil2cpp.so'
    metadata = fixture / 'unpacked' / 'assets' / 'bin' / 'Data' / 'Managed' / 'Metadata' / 'global-metadata.dat'
    so.parent.mkdir(parents=True)
    metadata.parent.mkdir(parents=True)
    so.write_bytes(b'\x7fELF' + b'\x00' * 60)
    metadata.write_bytes(b'fixture-metadata')

    script = TMP / 'script.json'
    script.write_text(json.dumps({
        'ScriptMethod': [
            {'Name': 'fixture$$alpha', 'Address': 0x1000, 'Signature': 'void fixture$$alpha()'},
            {'Name': 'fixture$$beta', 'Address': 0x1040, 'Signature': 'void fixture$$beta()'},
        ]
    }), encoding='utf-8')

    fake = TMP / 'fake-dumper.py'
    fake.write_text(
        'import json, sys\n'
        'from pathlib import Path\n'
        'out = Path(sys.argv[3])\n'
        'out.mkdir(parents=True, exist_ok=True)\n'
        '(out / "dump.cs").write_text("// fake dump\\n", encoding="utf-8")\n'
        '(out / "script.json").write_text(json.dumps({"ScriptMethod": [{"Name": "fixture$$alpha", "Address": "0x1000", "Signature": "void fixture$$alpha()"}]}), encoding="utf-8")\n'
        '(out / "fake-argv.json").write_text(json.dumps(sys.argv[1:]), encoding="utf-8")\n',
        encoding='utf-8',
    )
    failing = TMP / 'failing-dumper.py'
    failing.write_text('import sys\nsys.exit(7)\n', encoding='utf-8')
    return {'so': so, 'metadata': metadata, 'script': script, 'fakeDumper': fake, 'failingDumper': failing}


def il2cpp_dump_tests(fx):
    script = 'reverse-kit/commands/il2cpp-dump.py'
    check_help(script)

    # Default plan in a checkout without unpacked inputs: blocked (exit 2), no crash.
    # Local research checkouts have real unpacked inputs; keep the missing-input
    # contract only when those defaults are actually absent.
    default_so = ROOT / 'unpacked' / 'lib' / 'arm64-v8a' / 'libil2cpp.so'
    default_metadata = ROOT / 'unpacked' / 'assets' / 'bin' / 'Data' / 'Managed' / 'Metadata' / 'global-metadata.dat'
    if not default_so.exists() and not default_metadata.exists():
        code, payload, stdout, stderr = run([script, '--json'])
        assert code == 2, (code, stdout, stderr)
        assert payload and payload['status'] == 'blocked', payload
        assert payload['ok'] is False
        assert 'unpacked/lib/arm64-v8a/libil2cpp.so' in payload['missingInputs']
        assert 'unpacked/assets/bin/Data/Managed/Metadata/global-metadata.dat' in payload['missingInputs']
        assert payload['dumper']['source'] == 'pipeline'
        assert payload['dumper']['ok'] is False

    # Fixture inputs + explicit dumper: plan is ready and runs nothing.
    out = TMP / 'il2cpp-out'
    reports = TMP / 'il2cpp-reports'
    base = [script, '--so', str(fx['so']), '--metadata', str(fx['metadata']),
            '--out', str(out), '--report-dir', str(reports), '--dumper', str(fx['fakeDumper']), '--json']
    code, payload, stdout, stderr = run(base)
    assert code == 0, (code, stdout, stderr)
    assert payload['status'] == 'ready', payload
    assert payload['ok'] is True
    assert payload['dumper']['ok'] is True
    assert payload['dumper']['source'] == 'cli'
    assert len(payload['dumper']['argv']) == 5  # python + fake script + so + metadata + out
    assert not (out / 'dump.cs').exists(), 'plan must not run the dumper'
    assert not reports.exists(), 'plan must not write reports'

    # Missing dumper: unresolved (exit 3), still no crash.
    code, payload, stdout, stderr = run([
        script, '--so', str(fx['so']), '--metadata', str(fx['metadata']),
        '--out', str(out), '--report-dir', str(reports),
        '--dumper', str(TMP / 'no-such-dumper.exe'), '--json',
    ])
    assert code == 3, (code, stdout, stderr)
    assert payload['status'] == 'unresolved', payload
    assert payload['ok'] is False
    assert payload['dumper']['ok'] is False

    # Execute with a fake dumper: outputs produced, inputs untouched, report written.
    so_hash, meta_hash = sha(fx['so']), sha(fx['metadata'])
    code, payload, stdout, stderr = run(base + ['--execute'])
    assert code == 0, (code, stdout, stderr)
    assert payload['ok'] is True and payload['status'] == 'done', payload
    assert payload['returnCode'] == 0
    assert (out / 'dump.cs').is_file() and (out / 'script.json').is_file()
    report_path = Path(payload['manifest'])
    assert report_path.is_file()
    report = json.loads(report_path.read_text(encoding='utf-8'))
    assert report['format'] == 'isekai-reverse-kit-il2cpp-dump'
    assert report['ok'] is True and report['status'] == 'done'
    assert report['runId'] == payload['runId']
    assert report['dumper'] == str(fx['fakeDumper'].resolve().relative_to(ROOT.resolve())).replace('\\', '/')
    assert all(ev['result'] in ('pass', 'unresolved') for ev in report['evidence'])
    has_source_apk = bool(list((ROOT / 'source').glob('*.apk')))
    if not has_source_apk:
        assert any(ev['result'] == 'unresolved' for ev in report['evidence']), 'no source APK -> source evidence unresolved'
        assert all(ev['result'] == 'pass' for ev in report['evidence'] if ev['claim'] != 'source APK unchanged')
    else:
        assert all(ev['result'] == 'pass' for ev in report['evidence'])
    fake_argv = json.loads((out / 'fake-argv.json').read_text(encoding='utf-8'))
    assert fake_argv[0] == str(fx['so'])
    assert fake_argv[1] == str(fx['metadata'])
    assert fake_argv[2] == str(out)
    assert sha(fx['so']) == so_hash and sha(fx['metadata']) == meta_hash

    # Failing dumper: exit 1, manifest ok=false, outputs absent.
    fail_out = TMP / 'il2cpp-fail-out'
    code, payload, stdout, stderr = run([
        script, '--so', str(fx['so']), '--metadata', str(fx['metadata']),
        '--out', str(fail_out), '--report-dir', str(reports),
        '--dumper', str(fx['failingDumper']), '--execute', '--json',
    ])
    assert code == 1, (code, stdout, stderr)
    assert payload['ok'] is False and payload['status'] == 'fail'
    assert payload['returnCode'] == 7
    assert not (fail_out / 'dump.cs').exists()
    fail_report = json.loads(Path(payload['manifest']).read_text(encoding='utf-8'))
    assert fail_report['ok'] is False

    # Execute with missing inputs: blocked, dumper is not run.
    blocked_out = TMP / 'il2cpp-blocked-out'
    code, payload, stdout, stderr = run([
        script, '--so', str(TMP / 'missing.so'), '--metadata', str(fx['metadata']),
        '--out', str(blocked_out), '--dumper', str(fx['fakeDumper']), '--execute', '--json',
    ])
    assert code == 2, (code, stdout, stderr)
    assert payload['status'] == 'blocked' and payload['action'] == 'blocked'
    assert not blocked_out.exists()

    # Unsafe output paths are usage errors (exit 4), never write into source/.
    code, payload, stdout, stderr = run(base[:1] + ['--out', 'source/il2cpp-out', '--json'])
    assert code == 4, (code, stdout, stderr)
    assert payload['status'] == 'usage' and 'source' in payload['error']
    assert not (ROOT / 'source').exists() or not (ROOT / 'source' / 'il2cpp-out').exists()
    code, payload, stdout, stderr = run([script, '--so', str(fx['so']), '--metadata', str(fx['metadata']),
                                         '--report-dir', 'reverse/reports', '--json'])
    assert code == 4, (code, stdout, stderr)
    assert payload['status'] == 'usage'


def disassemble_tests(fx):
    script = 'reverse-kit/commands/disassemble.py'
    a64dis = 'tools/a64dis.py'
    check_help(script)

    deps_ok = (importlib.util.find_spec('capstone') is not None
               and importlib.util.find_spec('elftools') is not None)
    expected_ready = 'ready' if deps_ok else 'unresolved'
    expected_ready_code = 0 if deps_ok else 3

    # Default plan in a checkout without IL2CPP artifacts: blocked (exit 2).
    default_so = ROOT / 'unpacked' / 'lib' / 'arm64-v8a' / 'libil2cpp.so'
    default_script = ROOT / 'reverse' / 'script.json'
    if not default_so.exists() and not default_script.exists():
        code, payload, stdout, stderr = run([script, '--json'])
        assert code == 2, (code, stdout, stderr)
        assert payload['status'] == 'blocked' and payload['ok'] is False, payload
        assert 'unpacked/lib/arm64-v8a/libil2cpp.so' in payload['missingInputs']
        assert 'reverse/script.json' in payload['missingInputs']
        assert payload['dependencies'] == [{'name': 'capstone', 'ok': deps_ok}, {'name': 'pyelftools', 'ok': deps_ok}]

    # Fixture inputs: plan state depends only on whether capstone/pyelftools exist.
    out_dir = TMP / 'disasm-out'
    reports = TMP / 'disasm-reports'
    base = [script, '--so', str(fx['so']), '--script', str(fx['script']),
            '--out-dir', str(out_dir), '--report-dir', str(reports), '--json']
    code, payload, stdout, stderr = run(base)
    assert code == expected_ready_code, (code, stdout, stderr)
    assert payload['status'] == expected_ready, payload
    assert payload['ok'] is (expected_ready == 'ready')
    assert payload['methodCount'] == 2
    if deps_ok:
        assert payload['missingDeps'] == []
    else:
        assert payload['missingDeps'] == ['capstone', 'pyelftools']
        assert payload['ok'] is False

    code, payload, stdout, stderr = run(base + ['--method', 'fixture$$alpha'])
    assert code == expected_ready_code, (code, stdout, stderr)
    assert payload['status'] == expected_ready, payload
    if deps_ok:
        assert payload['matches'] and payload['matches'][0]['name'] == 'fixture$$alpha'

    # Unknown method is unresolved (exit 3) with or without dependencies.
    code, payload, stdout, stderr = run(base + ['--method', 'definitely-no-such-method'])
    assert code == 3, (code, stdout, stderr)
    assert payload['status'] == 'unresolved', payload
    assert payload['matches'] == []
    assert any('no method matches' in issue for issue in payload['issues'])
    assert not out_dir.exists(), 'plan must not write disassembly output'

    # --execute requires --method (usage, exit 4).
    code, payload, stdout, stderr = run([script, '--execute', '--json'])
    assert code == 4, (code, stdout, stderr)
    assert payload['status'] == 'usage' and '--method' in payload['error']

    # --execute with an unmatched method never calls a64dis; unresolved, no output.
    code, payload, stdout, stderr = run(base + ['--method', 'definitely-no-such-method', '--execute'])
    assert code == 3, (code, stdout, stderr)
    assert payload['action'] == 'unresolved', payload
    assert not out_dir.exists()

    # Unsafe output dirs are rejected (exit 4).
    code, payload, stdout, stderr = run([script, '--so', str(fx['so']), '--script', str(fx['script']),
                                         '--out-dir', 'source/disasm', '--json'])
    assert code == 4, (code, stdout, stderr)
    assert payload['status'] == 'usage'
    code, payload, stdout, stderr = run([script, '--so', str(fx['so']), '--script', str(fx['script']),
                                         '--start-offset', 'not-hex', '--json'])
    assert code == 4, (code, stdout, stderr)
    assert payload['status'] == 'usage'

    # Missing dependencies are reported as unresolved, not as a traceback.
    # Patch the module's dependency probe so this branch is covered even when
    # capstone/pyelftools happen to be installed.
    module = load_module('rk_disassemble_test', ROOT / 'reverse-kit' / 'commands' / 'disassemble.py')
    original = module.missing_deps
    module.missing_deps = lambda: ['capstone', 'pyelftools']
    try:
        buf = io.StringIO()
        with redirect_stdout(buf):
            code = module.main(['--so', str(fx['so']), '--script', str(fx['script']), '--json'])
        assert code == 3, code
        payload = json.loads(buf.getvalue().strip())
        assert payload['status'] == 'unresolved', payload
        assert payload['missingDeps'] == ['capstone', 'pyelftools']
        assert payload['dependencies'] == [{'name': 'capstone', 'ok': False}, {'name': 'pyelftools', 'ok': False}]
        buf = io.StringIO()
        with redirect_stdout(buf):
            code = module.main(['--so', str(fx['so']), '--script', str(fx['script']),
                                '--method', 'fixture$$alpha', '--execute', '--json'])
        assert code == 3, code
        payload = json.loads(buf.getvalue().strip())
        assert payload['action'] == 'unresolved', payload
        assert payload['missingDeps'] == ['capstone', 'pyelftools']
    finally:
        module.missing_deps = original

    # tools/a64dis.py keeps its positional CLI but gains a safe --plan mode.
    check_help(a64dis)
    if not default_so.exists() and not default_script.exists():
        code, payload, stdout, stderr = run([a64dis, '--plan', '--json'])
        assert code == 2, (code, stdout, stderr)
        assert payload['status'] == 'blocked', payload
        assert 'unpacked/lib/arm64-v8a/libil2cpp.so' in payload['missingInputs']
        assert 'reverse/script.json' in payload['missingInputs']

    code, payload, stdout, stderr = run([a64dis, '--plan', '--json', '--so', str(fx['so']),
                                         '--script', str(fx['script']), '--method', 'fixture$$alpha'])
    assert code == expected_ready_code, (code, stdout, stderr)
    assert payload['status'] == expected_ready, payload
    assert payload['methodCount'] == 2
    if deps_ok:
        assert payload['matches'] and payload['matches'][0]['name'] == 'fixture$$alpha'

    code, payload, stdout, stderr = run([a64dis, '--plan', '--json', '--so', str(fx['so']),
                                         '--script', str(fx['script']), '--method', 'no-such-method'])
    assert code == 3, (code, stdout, stderr)
    assert payload['status'] == 'unresolved', payload

    # Dependency-missing branch of a64dis --plan (monkeypatched for determinism).
    a64 = load_module('rk_a64dis_test', ROOT / 'tools' / 'a64dis.py')
    original = a64.missing_deps
    a64.missing_deps = lambda: ['capstone', 'pyelftools']
    try:
        buf = io.StringIO()
        with redirect_stdout(buf):
            code = a64.main(['--plan', '--json', '--so', str(fx['so']), '--script', str(fx['script'])])
        assert code == 3, code
        payload = json.loads(buf.getvalue().strip())
        assert payload['status'] == 'unresolved', payload
        assert payload['missingDeps'] == ['capstone', 'pyelftools']
    finally:
        a64.missing_deps = original


def scan_strings_tests(fx):
    script = 'reverse-kit/commands/scan-strings.py'
    check_help(script)

    # Default plan: unpacked/ missing -> blocked (exit 2).
    if not (ROOT / 'unpacked').exists():
        code, payload, stdout, stderr = run([script, '--json'])
        assert code == 2, (code, stdout, stderr)
        assert payload['status'] == 'blocked', payload
        assert payload['missingInputs'] == ['unpacked']
        assert payload['input']['kind'] is None

    # Directory scan fixture: plan ready, execute writes text-by-file.txt + text-dump.txt.
    src_dir = TMP / 'text-src'
    src_dir.mkdir(parents=True)
    (src_dir / 'a.txt').write_text('HELLO-ISEKAI-WORLD\n这是一段用于字符串扫描测试的文本\n', encoding='utf-8')
    (src_dir / 'b.bin').write_bytes(b'\x00\x01ISEKAI-BINARY-TEXT\x00\x02')
    out_dir = TMP / 'strings-dir-out'
    reports = TMP / 'strings-reports'
    base = [script, '--input', str(src_dir), '--out', str(out_dir), '--report-dir', str(reports), '--json']
    code, payload, stdout, stderr = run(base)
    assert code == 0, (code, stdout, stderr)
    assert payload['status'] == 'ready' and payload['scanMode'] == 'text-scan', payload
    assert [o['path'].split('/')[-1] for o in payload['outputs']] == ['text-by-file.txt', 'text-dump.txt']
    assert not out_dir.exists(), 'plan must not write scan output'

    code, payload, stdout, stderr = run(base + ['--execute'])
    assert code == 0, (code, stdout, stderr)
    assert payload['ok'] is True and payload['status'] == 'done', payload
    assert payload['returnCode'] == 0
    dump = (out_dir / 'text-dump.txt').read_text(encoding='utf-8')
    assert 'HELLO-ISEKAI-WORLD' in dump, dump[:500]
    assert 'ISEKAI-BINARY-TEXT' in dump, dump[:500]
    by_file = (out_dir / 'text-by-file.txt').read_text(encoding='utf-8')
    assert 'a.txt' in by_file and 'b.bin' in by_file, by_file
    report = json.loads(Path(payload['manifest']).read_text(encoding='utf-8'))
    assert report['format'] == 'isekai-reverse-kit-scan-strings'
    assert report['ok'] is True and report['runId'] == payload['runId']
    assert all(ev['result'] == 'pass' for ev in report['evidence'])

    # Single-file scan fixture: plan + execute write strings.txt.
    binary = TMP / 'fixture-data.bin'
    binary.write_bytes(b'\x00ISEKAI-STRINGS-OK\x00more readable text here\x00')
    file_out = TMP / 'strings-file-out'
    file_base = [script, '--input', str(binary), '--out', str(file_out), '--report-dir', str(reports)]
    code, payload, stdout, stderr = run(file_base + ['--json'])
    assert code == 0, (code, stdout, stderr)
    assert payload['scanMode'] == 'binary-strings' and payload['status'] == 'ready', payload
    code, payload, stdout, stderr = run(file_base + ['--execute', '--json'])
    assert code == 0, (code, stdout, stderr)
    assert payload['ok'] is True and payload['status'] == 'done', payload
    strings_txt = (file_out / 'strings.txt').read_text(encoding='utf-8')
    assert 'ISEKAI-STRINGS-OK' in strings_txt and 'more readable text here' in strings_txt, strings_txt
    report = json.loads(Path(payload['manifest']).read_text(encoding='utf-8'))
    assert report['scanMode'] == 'binary-strings' and report['ok'] is True
    assert report['input']['sha256'] == sha(binary), 'file input hash must be recorded and unchanged'

    # Unsafe output paths are usage errors (exit 4).
    code, payload, stdout, stderr = run([script, '--input', str(src_dir), '--out', 'source/strings', '--json'])
    assert code == 4, (code, stdout, stderr)
    assert payload['status'] == 'usage'

    # Missing scan tool is unresolved (exit 3), patched for determinism.
    module = load_module('rk_scan_strings_test', ROOT / 'reverse-kit' / 'commands' / 'scan-strings.py')
    original = module.TOOL_TEXT
    module.TOOL_TEXT = ROOT / 'tools' / 'no-such-scan-tool.py'
    try:
        buf = io.StringIO()
        with redirect_stdout(buf):
            code = module.main(['--input', str(src_dir), '--out', str(TMP / 'never-written'), '--json'])
        assert code == 3, code
        payload = json.loads(buf.getvalue().strip())
        assert payload['status'] == 'unresolved', payload
        assert payload['tool']['exists'] is False
    finally:
        module.TOOL_TEXT = original


def pipeline_wiring_tests():
    pipeline_path = ROOT / 'reverse-kit' / 'pipelines' / 'apk-to-web.json'
    pipeline = json.loads(pipeline_path.read_text(encoding='utf-8'))
    stages = {stage['id']: stage for stage in pipeline.get('stages') or []}
    stage = stages['il2cpp-dump']
    assert stage['command'] == 'python reverse-kit/commands/il2cpp-dump.py --execute --json'
    assert 'Il2CppDumper' in stage.get('toolPath', ''), stage.get('toolPath')
    assert 'reverse-kit/commands/il2cpp-dump.py' in stage['inputs'], \
        'wrapper script must be an input so the executor hashes it'
    assert stage['outputs'] == ['reverse/dump.cs', 'reverse/script.json']
    # Query/evidence commands stay out of the generation pipeline, but are documented.
    assert 'disassemble' not in stages and 'scan-strings' not in stages
    non_stages = {item['id']: item for item in pipeline.get('nonStages') or []}
    assert set(non_stages) == {'disassemble', 'scan-strings'}, sorted(non_stages)
    for item in non_stages.values():
        assert item.get('command') and item.get('reason'), item


def wrapper_tests():
    fx = prepare_fixtures()
    pipeline_wiring_tests()
    il2cpp_dump_tests(fx)
    disassemble_tests(fx)
    scan_strings_tests(fx)
    print('REVERSE-KIT WRAPPER TESTS PASS')


def main():
    wrapper_tests()
    source_files = sorted((ROOT / 'source').glob('*.apk'))
    if not source_files:
        print('SKIP: source/*.apk not present; APK/IL2CPP reproduction gate needs a local research checkout')
        return
    source = source_files[0]
    save = ROOT / 'saves' / 'isekai.db'
    save_hash = sha(save) if save.is_file() else None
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
