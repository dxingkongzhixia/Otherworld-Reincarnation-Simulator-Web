#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Generate method-level evidence from script.json + ELF program headers.

  python reverse-kit/commands/method-evidence.py --method pick_father_event --json

Records method name, virtual address, file offset, signature and a byte slice.
Optional --disassemble calls tools/a64dis.py when capstone/pyelftools exist.
"""
from __future__ import print_function

import argparse
import hashlib
import json
import secrets
import struct
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'reverse-kit'))
from lib.hashutil import sha256_file  # noqa: E402

SCRIPT = ROOT / 'reverse' / 'script.json'
SO = ROOT / 'unpacked' / 'lib' / 'arm64-v8a' / 'libil2cpp.so'
DIS = ROOT / 'tools' / 'a64dis.py'


def now():
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace('+00:00', 'Z')


def load_methods():
    data = json.loads(SCRIPT.read_text(encoding='utf-8'))
    methods = []
    for m in data.get('ScriptMethod', []):
        methods.append({
            'name': m.get('Name', ''),
            'address': int(m.get('Address', 0)),
            'signature': m.get('Signature', ''),
        })
    methods.sort(key=lambda m: m['address'])
    return methods


def load_pt_load():
    with open(str(SO), 'rb') as fh:
        ident = fh.read(16)
        if ident[:4] != b'\x7fELF':
            raise RuntimeError('not an ELF file: %s' % SO)
        is64 = ident[4] == 2
        if not is64:
            raise RuntimeError('only ELF64 is supported')
        fh.seek(0x20)
        e_phoff = struct.unpack('<Q', fh.read(8))[0]
        fh.seek(0x36)
        e_phentsize = struct.unpack('<H', fh.read(2))[0]
        e_phnum = struct.unpack('<H', fh.read(2))[0]
        segs = []
        for i in range(e_phnum):
            fh.seek(e_phoff + i * e_phentsize)
            ph = fh.read(e_phentsize)
            p_type = struct.unpack_from('<I', ph, 0)[0]
            p_offset = struct.unpack_from('<Q', ph, 8)[0]
            p_vaddr = struct.unpack_from('<Q', ph, 16)[0]
            p_filesz = struct.unpack_from('<Q', ph, 32)[0]
            if p_type == 1:
                segs.append((p_vaddr, p_vaddr + p_filesz, p_offset))
        return segs


def va_to_off(segs, va):
    for start, end, off in segs:
        if start <= va < end:
            return off + (va - start)
    return None


def read_bytes(off, count):
    with open(str(SO), 'rb') as fh:
        fh.seek(off)
        return fh.read(count)


def disassemble(method, limit):
    if not DIS.is_file():
        return {'ok': False, 'error': 'a64dis.py missing'}
    try:
        proc = subprocess.run(
            [sys.executable, str(DIS), str(SO), str(SCRIPT), method['name'], str(limit)],
            cwd=str(ROOT), capture_output=True, text=True, timeout=60,
        )
    except Exception as exc:
        return {'ok': False, 'error': str(exc)}
    return {'ok': proc.returncode == 0, 'returnCode': proc.returncode,
            'stdout': (proc.stdout or '')[:8000], 'stderr': (proc.stderr or '')[:4000]}


def main(argv=None):
    parser = argparse.ArgumentParser(description='method address/offset evidence')
    parser.add_argument('--method', required=True, help='name substring')
    parser.add_argument('--limit', type=int, default=5, help='max matching methods')
    parser.add_argument('--bytes', type=int, default=32, help='byte slice length')
    parser.add_argument('--disassemble', action='store_true')
    parser.add_argument('--report-dir', default=str(ROOT / '_tmp' / 'reverse-kit' / 'reports'))
    parser.add_argument('--json', action='store_true')
    args = parser.parse_args(argv)

    if not SCRIPT.is_file() or not SO.is_file():
        print(json.dumps({'ok': False, 'error': 'script.json or libil2cpp.so missing'}, ensure_ascii=False))
        return 2
    methods = load_methods()
    needle = args.method.lower()
    hits = [m for m in methods if needle in m['name'].lower()][:max(1, args.limit)]
    segs = load_pt_load()
    matches = []
    for m in hits:
        off = va_to_off(segs, m['address'])
        item = {
            'name': m['name'],
            'address': m['address'],
            'addressHex': '0x%x' % m['address'],
            'signature': m['signature'],
            'offset': off,
            'offsetHex': '0x%x' % off if off is not None else None,
        }
        if off is not None:
            raw = read_bytes(off, max(1, args.bytes))
            item['bytesHex'] = raw.hex()
            item['bytesLength'] = len(raw)
        if args.disassemble:
            item['disassembly'] = disassemble(m, 80)
        matches.append(item)

    ok = bool(matches) and all(m.get('offset') is not None for m in matches)
    evidence = {
        'claim': 'method address/offset evidence for %r' % args.method,
        'method': 'script.json ScriptMethod + ELF PT_LOAD mapping + byte slice',
        'files': ['reverse/script.json', 'unpacked/lib/arm64-v8a/libil2cpp.so'],
        'result': 'pass' if ok else 'unresolved',
        'query': args.method,
        'matches': matches,
        'scriptSha256': sha256_file(SCRIPT),
        'soSha256': sha256_file(SO),
    }
    run_id = 'method-' + datetime.now(timezone.utc).strftime('%Y%m%d-%H%M%S') + '-' + secrets.token_hex(3)
    report = {'format': 'isekai-reverse-kit-method-evidence', 'version': 1,
              'runId': run_id, 'at': now(), 'ok': ok, 'evidence': evidence}
    report_dir = Path(args.report_dir)
    report_dir.mkdir(parents=True, exist_ok=True)
    json_path = report_dir / (run_id + '.json')
    md_path = report_dir / (run_id + '.md')
    json_path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    lines = ['# method evidence: %s' % args.method, '', '| Method | VA | Offset | Bytes |', '|---|---|---|---|']
    for m in matches:
        lines.append('| `%s` | %s | %s | `%s` |' % (m['name'], m['addressHex'], m.get('offsetHex'), (m.get('bytesHex') or '')[:64]))
    if args.disassemble:
        for m in matches:
            dis = m.get('disassembly') or {}
            if dis.get('stdout'):
                lines += ['', '## %s' % m['name'], '', '```text', dis['stdout'][:4000], '```']
    md_path.write_text('\n'.join(lines) + '\n', encoding='utf-8')
    result = {'ok': ok, 'json': str(json_path), 'markdown': str(md_path), 'matches': len(matches),
              'disassembled': bool(args.disassemble)}
    print(json.dumps(result, ensure_ascii=False) if args.json else json.dumps(result, ensure_ascii=False, indent=2))
    return 0 if ok else 1


if __name__ == '__main__':
    sys.exit(main())
