#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Evaluate the reverse-kit claim registry.

Each claim is checked against expected files and optional grep queries. Claims
with policy=hypothesis stay hypothesis; missing evidence becomes unresolved.
"""
from __future__ import print_function

import argparse
import json
import secrets
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'reverse-kit'))
from lib.methods import method_evidence  # noqa: E402


def now():
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace('+00:00', 'Z')


def search(patterns, files):
    matches = []
    for pattern in patterns or []:
        needle = pattern.lower()
        for rel in files or []:
            p = ROOT / rel
            if not p.is_file():
                continue
            text = p.read_text(encoding='utf-8', errors='replace')
            for lineno, line in enumerate(text.splitlines(), 1):
                if needle in line.lower():
                    matches.append({'query': pattern, 'file': rel, 'line': lineno, 'text': line.strip()[:500]})
                    if len(matches) >= 50:
                        break
            if len(matches) >= 50:
                break
    return matches


def evaluate(claim):
    expected = claim.get('expectedFiles') or []
    missing = [p for p in expected if not (ROOT / p).is_file()]
    files = claim.get('searchFiles') or expected
    matches = search(claim.get('queries') or [], files)
    method = None
    if claim.get('method'):
        method = method_evidence(claim['method'], limit=1, byte_count=32)
    policy = claim.get('resultPolicy') or 'pass'
    if missing:
        result = 'unresolved'
    elif claim.get('method') and claim.get('methodRequired', True) and (not method or method.get('result') != 'pass'):
        result = 'unresolved'
    elif policy == 'file':
        result = 'pass'
    elif policy == 'hypothesis':
        result = 'hypothesis'
    elif policy == 'unresolved':
        result = 'unresolved'
    else:
        result = 'pass' if matches else 'unresolved'
    return {
        'id': claim['id'],
        'statement': claim['statement'],
        'result': result,
        'policy': policy,
        'expectedFiles': expected,
        'missingFiles': missing,
        'queries': claim.get('queries') or [],
        'matches': matches,
        'method': method,
        'notes': claim.get('notes', ''),
    }


def markdown(report):
    lines = ['# reverse-kit claim registry', '', 'Run: `%s`' % report['runId'], '',
             '| Result | Claim | Method | Statement |', '|---|---|---|---|']
    for c in report['claims']:
        method = c.get('method') and c['method'].get('matches')
        method_text = ''
        if method:
            m = method[0]
            method_text = '%s @ %s' % (m['name'], m.get('offsetHex'))
        lines.append('| %s | `%s` | %s | %s |' % (
            c['result'], c['id'], method_text.replace('|', '\\|'), c['statement'].replace('|', '\\|')))
    for c in report['claims']:
        if c['matches'] or c.get('method'):
            lines += ['', '## %s' % c['id'], '', c['statement'], '']
            for m in c['matches'][:10]:
                lines.append('- `%s:%d` (%s) — `%s`' % (m['file'], m['line'], m['query'], m['text'].replace('`', '\\`')))
            method = c.get('method')
            if method and method.get('matches'):
                mm = method['matches'][0]
                lines.append('- method `%s` VA `%s` offset `%s`' % (mm['name'], mm['addressHex'], mm.get('offsetHex')))
    return '\n'.join(lines) + '\n'


def main(argv=None):
    parser = argparse.ArgumentParser(description='evaluate reverse-kit claim registry')
    parser.add_argument('--registry', default=str(ROOT / 'reverse-kit' / 'claims' / 'core.json'))
    parser.add_argument('--report-dir', default=str(ROOT / '_tmp' / 'reverse-kit' / 'reports'))
    parser.add_argument('--json', action='store_true')
    args = parser.parse_args(argv)

    registry = json.loads(Path(args.registry).read_text(encoding='utf-8'))
    run_id = 'claims-' + datetime.now(timezone.utc).strftime('%Y%m%d-%H%M%S') + '-' + secrets.token_hex(3)
    claims = [evaluate(c) for c in registry.get('claims') or []]
    summary = {
        'pass': len([c for c in claims if c['result'] == 'pass']),
        'hypothesis': len([c for c in claims if c['result'] == 'hypothesis']),
        'unresolved': len([c for c in claims if c['result'] == 'unresolved']),
        'fail': 0,
    }
    report = {
        'format': 'isekai-reverse-kit-claims-report',
        'version': 1,
        'runId': run_id,
        'at': now(),
        'ok': bool(claims) and summary['unresolved'] == 0 and summary['pass'] > 0,
        'summary': summary,
        'claims': claims,
    }
    report_dir = Path(args.report_dir)
    report_dir.mkdir(parents=True, exist_ok=True)
    json_path = report_dir / (run_id + '.json')
    md_path = report_dir / (run_id + '.md')
    json_path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    md_path.write_text(markdown(report), encoding='utf-8')
    result = {'ok': report['ok'], 'json': str(json_path), 'markdown': str(md_path), 'summary': summary}
    if args.json:
        print(json.dumps(result, ensure_ascii=False))
    else:
        print('reverse-kit claims: %s' % ('PASS' if report['ok'] else 'FAIL'))
        print(json.dumps(summary, ensure_ascii=False))
        print('json: %s' % json_path)
    return 0 if report['ok'] else 1


if __name__ == '__main__':
    sys.exit(main())
