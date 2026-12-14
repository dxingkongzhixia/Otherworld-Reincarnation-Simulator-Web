#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Generate evidence for reverse-kit claims.

Default mode records repository/APK/IL2CPP artifacts. `--grep` additionally
searches reverse artifacts and records file + line + hash evidence.
"""
from __future__ import print_function

import argparse
import hashlib
import json
import secrets
import sys
import zipfile
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'reverse-kit'))
from lib.hashutil import sha256_file  # noqa: E402

SEARCH_FILES = [
    'reverse/dump.cs',
    'reverse/script.json',
    'docs/API-MAP.md',
    'docs/SAVE-FORMAT.md',
    'docs/REVERSE.md',
]


def now():
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace('+00:00', 'Z')


def file_ev(claim, path, method, result='pass', notes=''):
    p = ROOT / path
    if not p.is_file():
        return {'claim': claim, 'method': method, 'files': [path], 'result': 'fail', 'notes': 'missing'}
    return {
        'claim': claim,
        'method': method,
        'files': [path],
        'result': result,
        'notes': notes,
        'sha256': sha256_file(p),
        'bytes': p.stat().st_size,
    }


def script_methods(path):
    try:
        data = json.loads(path.read_text(encoding='utf-8'))
    except Exception:
        return None
    if isinstance(data, list):
        return len(data)
    if isinstance(data, dict):
        for key in ('methods', 'ScriptMethod', 'scriptMethods'):
            value = data.get(key)
            if isinstance(value, list):
                return len(value)
        return len(data)
    return None


def default_evidence():
    evidence = []
    apks = sorted((ROOT / 'source').glob('*.apk'))
    if apks:
        apk = apks[0]
        with zipfile.ZipFile(str(apk)) as zf:
            names = zf.namelist()
            required = {
                'lib/arm64-v8a/libil2cpp.so': any(n == 'lib/arm64-v8a/libil2cpp.so' for n in names),
                'assets/bin/Data/Managed/Metadata/global-metadata.dat': any(
                    n == 'assets/bin/Data/Managed/Metadata/global-metadata.dat' for n in names),
                'assets/bin/Data': any(n.startswith('assets/bin/Data/') for n in names),
            }
            data_files = len([n for n in names if n.startswith('assets/bin/Data/') and not n.endswith('/')])
        evidence.append({
            'claim': 'source APK hash and required entries',
            'method': 'zipfile namelist + sha256',
            'files': [str(apk.relative_to(ROOT)).replace('\\', '/')],
            'result': 'pass' if all(required.values()) else 'fail',
            'sha256': sha256_file(apk),
            'bytes': apk.stat().st_size,
            'entries': len(names),
            'dataFiles': data_files,
            'required': required,
        })
    else:
        evidence.append({'claim': 'source APK exists', 'method': 'glob source/*.apk', 'files': [], 'result': 'fail'})

    dump = ROOT / 'reverse' / 'dump.cs'
    script = ROOT / 'reverse' / 'script.json'
    if dump.is_file() and script.is_file():
        methods = script_methods(script)
        evidence.append({
            'claim': 'IL2CPP dump.cs and script.json are present',
            'method': 'line count + method count + sha256',
            'files': ['reverse/dump.cs', 'reverse/script.json'],
            'result': 'pass' if methods and methods > 0 else 'fail',
            'dumpLines': len(dump.read_text(encoding='utf-8', errors='replace').splitlines()),
            'scriptMethods': methods,
            'dumpSha256': sha256_file(dump),
            'scriptSha256': sha256_file(script),
        })
    else:
        evidence.append({
            'claim': 'IL2CPP dump.cs and script.json are present',
            'method': 'file existence',
            'files': ['reverse/dump.cs', 'reverse/script.json'],
            'result': 'fail',
        })

    for path in ('docs/API-MAP.md', 'web/data/magic.js', 'web/data/xiuxian.js'):
        evidence.append(file_ev('artifact present: ' + path, path, 'sha256 + bytes'))

    evidence.append(file_ev(
        'contract gate is present',
        'tools/contract-check.mjs',
        'sha256 + bytes',
    ))
    return evidence


def grep_evidence(patterns):
    evidence = []
    for pattern in patterns:
        needle = pattern.lower()
        matches = []
        for rel in SEARCH_FILES:
            p = ROOT / rel
            if not p.is_file():
                continue
            text = p.read_text(encoding='utf-8', errors='replace')
            for lineno, line in enumerate(text.splitlines(), 1):
                if needle in line.lower():
                    matches.append({'file': rel, 'line': lineno, 'text': line.strip()[:500]})
                    if len(matches) >= 20:
                        break
            if len(matches) >= 20:
                break
        evidence.append({
            'claim': 'grep matches for %r' % pattern,
            'method': 'case-insensitive line scan over reverse/API/save docs',
            'files': sorted(set(m['file'] for m in matches)),
            'result': 'pass' if matches else 'unresolved',
            'query': pattern,
            'matches': matches,
        })
    return evidence


def markdown(report):
    lines = ['# reverse-kit evidence', '', 'Run: `%s`' % report['runId'], '', '| Result | Claim | Method |', '|---|---|---|']
    for ev in report['evidence']:
        lines.append('| %s | %s | %s |' % (ev['result'], ev['claim'].replace('|', '\\|'), ev['method'].replace('|', '\\|')))
    for ev in report['evidence']:
        if ev.get('matches'):
            lines += ['', '## %s' % ev['claim'], '']
            for m in ev['matches']:
                lines.append('- `%s:%d` — `%s`' % (m['file'], m['line'], m['text'].replace('`', '\\`')))
    return '\n'.join(lines) + '\n'


def main(argv=None):
    parser = argparse.ArgumentParser(description='generate reverse-kit evidence')
    parser.add_argument('--grep', action='append', default=[], help='search term (repeatable)')
    parser.add_argument('--report-dir', default=str(ROOT / '_tmp' / 'reverse-kit' / 'reports'))
    parser.add_argument('--json', action='store_true')
    args = parser.parse_args(argv)

    run_id = 'evidence-' + datetime.now(timezone.utc).strftime('%Y%m%d-%H%M%S') + '-' + secrets.token_hex(3)
    evidence = []
    if not args.grep:
        evidence.extend(default_evidence())
    else:
        evidence.extend(grep_evidence(args.grep))
    ok = all(ev['result'] in ('pass', 'unresolved') for ev in evidence) and any(ev['result'] == 'pass' for ev in evidence)
    report = {
        'format': 'isekai-reverse-kit-evidence',
        'version': 1,
        'runId': run_id,
        'at': now(),
        'ok': ok,
        'evidence': evidence,
    }
    report_dir = Path(args.report_dir)
    report_dir.mkdir(parents=True, exist_ok=True)
    json_path = report_dir / (run_id + '.json')
    md_path = report_dir / (run_id + '.md')
    json_path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    md_path.write_text(markdown(report), encoding='utf-8')
    result = {'ok': ok, 'json': str(json_path), 'markdown': str(md_path), 'evidence': len(evidence)}
    if args.json:
        print(json.dumps(result, ensure_ascii=False))
    else:
        print('reverse-kit evidence: %s' % ('PASS' if ok else 'FAIL'))
        print('json: %s' % json_path)
        print('markdown: %s' % md_path)
    return 0 if ok else 1


if __name__ == '__main__':
    sys.exit(main())
