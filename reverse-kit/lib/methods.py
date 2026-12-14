#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Method lookup + ELF64 VA→offset helpers for reverse-kit."""
from __future__ import print_function

import json
import struct
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / 'reverse' / 'script.json'
SO = ROOT / 'unpacked' / 'lib' / 'arm64-v8a' / 'libil2cpp.so'


def load_methods(script=None):
    path = Path(script) if script else SCRIPT
    data = json.loads(path.read_text(encoding='utf-8'))
    methods = []
    for m in data.get('ScriptMethod', []):
        methods.append({
            'name': m.get('Name', ''),
            'address': int(m.get('Address', 0)),
            'signature': m.get('Signature', ''),
        })
    methods.sort(key=lambda m: m['address'])
    return methods


def load_pt_load(so=None):
    path = Path(so) if so else SO
    with open(str(path), 'rb') as fh:
        ident = fh.read(16)
        if ident[:4] != b'\x7fELF':
            raise RuntimeError('not an ELF file: %s' % path)
        if ident[4] != 2:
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


def read_bytes(off, count, so=None):
    path = Path(so) if so else SO
    with open(str(path), 'rb') as fh:
        fh.seek(off)
        return fh.read(count)


def find(query, limit=1):
    needle = query.lower()
    return [m for m in load_methods() if needle in m['name'].lower()][:max(1, limit)]


def method_evidence(query, limit=1, byte_count=32, script=None, so=None):
    matches = []
    try:
        segs = load_pt_load(so)
    except Exception as exc:
        return {'query': query, 'found': False, 'result': 'unresolved', 'error': str(exc), 'matches': []}
    for m in find(query, limit):
        off = va_to_off(segs, m['address'])
        item = dict(m)
        item['addressHex'] = '0x%x' % m['address']
        item['offset'] = off
        item['offsetHex'] = '0x%x' % off if off is not None else None
        if off is not None:
            raw = read_bytes(off, byte_count, so)
            item['bytesHex'] = raw.hex()
            item['bytesLength'] = len(raw)
        matches.append(item)
    ok = bool(matches) and all(m.get('offset') is not None for m in matches)
    return {'query': query, 'found': bool(matches), 'result': 'pass' if ok else 'unresolved', 'matches': matches}
