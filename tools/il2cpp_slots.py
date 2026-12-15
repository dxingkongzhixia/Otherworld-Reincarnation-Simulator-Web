#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""解析 libil2cpp.so 里的 metadata usage 槽（ADR-0076 起的取证辅助工具）。

a64dis.py 把 `adrp/ldr` 指向的槽位原样打印成 `#0x15fc7f0` 之类；本工具负责把
这些槽位翻译成人能读懂的东西：

  槽位地址 --(.rela.dyn R_AARCH64_RELATIVE addend)--> 元数据/字符串地址
     - ScriptMetadata        → 类型/字段（如 UnityEngine.Vector3_TypeInfo）
     - ScriptMetadataMethod  → 泛型方法实例（如 GetComponent<RectTransform>）
     - stringliteral.json    → 字符串字面量（如 "1"、"TianChiYuLu"）
     - Field$<PrivateImplementationDetails>.<SHA256>
           → 通过 reverse/game-types.cs 的 `/*Metadata offset 0x...*/` 注释定位
             global-metadata.dat 里的 FieldRVA 初始化字节，再按 float32/int32 解码
             （absorb_anim 的 scale0/1/2 三个数组就是这样解出来的）。

输入的 `unpacked/`、`reverse/` 是 .gitignore 里的逆向产物，不随仓库分发；
研究参考目录可以用 `--research D:\\dshWork\\isekai-rebirth-simulator` 直接指过去。

用法：
    python tools/il2cpp_slots.py --research <研究目录> --slot 0x15fb950 --slot 0x15fc7f0
    python tools/il2cpp_slots.py --research <研究目录> --slot 0x15fc7f0 --json
    python tools/il2cpp_slots.py --research <研究目录> --field E68BC1B9... --json

退出码：0 成功；2 缺输入；3 缺依赖（pyelftools）；4 用法错误。
"""
from __future__ import print_function

import argparse
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
EXIT_OK = 0
EXIT_FAIL = 1
EXIT_BLOCKED = 2
EXIT_UNRESOLVED = 3
EXIT_USAGE = 4

DEFAULT_RESEARCH = None


def _research_paths(research):
    base = Path(research) if research else ROOT
    # Il2CppDumper 的 dump.cs 与部分环境另存的 game-types.cs 都带
    # `/*Metadata offset 0x...*/` 注释；优先 game-types.cs（小），否则退回 dump.cs。
    fields_doc = base / 'reverse' / 'game-types.cs'
    if not fields_doc.is_file() and (base / 'reverse' / 'dump.cs').is_file():
        fields_doc = base / 'reverse' / 'dump.cs'
    return {
        'so': base / 'unpacked' / 'lib' / 'arm64-v8a' / 'libil2cpp.so',
        'script': base / 'reverse' / 'script.json',
        'stringliteral': base / 'reverse' / 'stringliteral.json',
        'metadata': base / 'unpacked' / 'assets' / 'bin' / 'Data' / 'Managed' / 'Metadata' / 'global-metadata.dat',
        'fields_doc': fields_doc,
    }


def parse_args(argv):
    parser = argparse.ArgumentParser(
        prog='il2cpp_slots.py',
        description='Resolve IL2CPP metadata usage slots (and FieldRVA initializer arrays).',
        epilog='exit codes: 0 ok, 2 blocked (missing inputs), 3 unresolved (missing deps), 4 usage',
    )
    parser.add_argument('--research', help='research reference root (contains unpacked/ and reverse/); '
                                          'default: this repo')
    parser.add_argument('--so', help='libil2cpp.so (default: <research>/unpacked/.../libil2cpp.so)')
    parser.add_argument('--script', help='script.json (default: <research>/reverse/script.json)')
    parser.add_argument('--stringliteral', help='stringliteral.json (default: <research>/reverse/stringliteral.json)')
    parser.add_argument('--metadata', help='global-metadata.dat (FieldRVA reader)')
    parser.add_argument('--fields-doc', dest='fields_doc',
                        help='game-types.cs with "/*Metadata offset 0x...*/" comments '
                             '(default: <research>/reverse/game-types.cs)')
    parser.add_argument('--slot', action='append', default=[],
                        help='metadata usage slot address, hex (0x15fc7f0) or decimal; repeatable')
    parser.add_argument('--field', action='append', default=[],
                        help='<PrivateImplementationDetails> field hash (or unique prefix); repeatable')
    parser.add_argument('--no-fields-doc', action='store_true',
                        help='do not read reverse/game-types.cs (slots still resolve metadata names)')
    parser.add_argument('--json', action='store_true', help='JSON output')
    return parser.parse_args(argv)


def _int(value, name):
    try:
        return int(str(value), 0)
    except (TypeError, ValueError):
        raise SystemExit('%s: not an integer: %r' % (name, value))


def _sha256(path):
    import hashlib
    h = hashlib.sha256()
    with open(str(path), 'rb') as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


def load_json(path):
    with open(str(path), encoding='utf-8') as fh:
        return json.load(fh)


def load_elf_relocations(so):
    """Return (relocs, va_to_off). relocs: offset -> [addend, ...]."""
    try:
        from elftools.elf.elffile import ELFFile
    except Exception as exc:
        raise RuntimeError('pyelftools is required: %s' % exc)
    relocs = {}
    segs = []
    with open(str(so), 'rb') as fh:
        elf = ELFFile(fh)
        for sec in elf.iter_sections():
            if sec.name in ('.rela.dyn', '.rela.plt'):
                for rel in sec.iter_relocations():
                    relocs.setdefault(int(rel['r_offset']), []).append(int(rel['r_addend']))
        for seg in elf.iter_segments():
            if seg['p_type'] == 'PT_LOAD':
                segs.append((int(seg['p_vaddr']), int(seg['p_vaddr'] + seg['p_filesz']), int(seg['p_offset'])))

    def va_to_off(va):
        for start, end, off in segs:
            if start <= va < end:
                return off + (va - start)
        return None

    return relocs, va_to_off


def load_metadata_tables(script_path):
    data = load_json(script_path)
    meta = {}
    for item in data.get('ScriptMetadata', []):
        try:
            meta[int(item['Address'])] = {'name': item.get('Name', ''), 'signature': item.get('Signature')}
        except (KeyError, TypeError, ValueError):
            pass
    metam = {}
    for item in data.get('ScriptMetadataMethod', []):
        try:
            metam[int(item['Address'])] = {'name': item.get('Name', ''), 'signature': item.get('Signature')}
        except (KeyError, TypeError, ValueError):
            pass
    return meta, metam


def load_strings(string_path):
    if not string_path or not Path(str(string_path)).is_file():
        return {}
    out = {}
    for item in load_json(string_path):
        try:
            out[int(str(item['address']), 16)] = item.get('value')
        except (KeyError, TypeError, ValueError):
            pass
    return out


_FIELDS_RE = re.compile(
    r'__StaticArrayInitTypeSize=(\d+)\s+([0-9A-Fa-f]{64})\s*/\*Metadata offset (0x[0-9A-Fa-f]+)\*/')


def load_field_offsets(fields_doc):
    """Parse `__StaticArrayInitTypeSize=N <HASH> /*Metadata offset 0x...*/` lines."""
    out = {}
    if not fields_doc or not Path(str(fields_doc)).is_file():
        return out
    text = Path(str(fields_doc)).read_text(encoding='utf-8', errors='replace')
    for match in _FIELDS_RE.finditer(text):
        out[match.group(2).upper()] = {
            'size': int(match.group(1)),
            'offset': int(match.group(3), 16),
            'hash': match.group(2).upper(),
        }
    return out


def load_metadata_bytes(metadata_path):
    if not metadata_path or not Path(str(metadata_path)).is_file():
        return None
    return Path(str(metadata_path)).read_bytes()


def decode_initializer(raw, size):
    if raw is None or size <= 0 or len(raw) < size:
        return None
    buf = raw[:size]
    floats = []
    ints = []
    for i in range(0, size - (size % 4), 4):
        import struct
        floats.append(round(struct.unpack('<f', buf[i:i + 4])[0], 7))
        ints.append(struct.unpack('<i', buf[i:i + 4])[0])
    return {'bytes': buf.hex(), 'size': size, 'floats': floats, 'int32': ints}


def resolve_fields(field_queries, field_offsets, metadata_bytes):
    out = []
    hashes = list(field_offsets.keys())
    for query in field_queries:
        q = str(query).strip().upper()
        matches = [h for h in hashes if h == q] or [h for h in hashes if h.startswith(q)]
        if not matches:
            out.append({'query': query, 'status': 'unresolved',
                        'error': 'field hash not found in game-types.cs (need --fields-doc with Metadata offset)'})
            continue
        for h in matches:
            info = field_offsets[h]
            raw = None
            if metadata_bytes is not None:
                off = info['offset']
                raw = metadata_bytes[off:off + info['size']]
            init = decode_initializer(raw, info['size']) if raw is not None else None
            out.append({'query': query, 'status': 'ok' if init else 'unresolved',
                        'hash': h, 'size': info['size'], 'metadataOffset': hex(info['offset']),
                        'initializer': init,
                        'error': None if init else 'global-metadata.dat missing/short or --metadata not given'})
    return out


def resolve_slots(slot_values, relocs, meta, metam, strings, field_offsets, metadata_bytes):
    out = []
    for raw_value in slot_values:
        slot = _int(raw_value, '--slot')
        addends = relocs.get(slot, [])
        entry = {'slot': hex(slot), 'slotInt': slot, 'addends': [], 'status': 'ok'}
        if not addends:
            entry['status'] = 'no-relocation'
            out.append(entry)
            continue
        for addend in addends:
            item = {'addend': hex(addend)}
            hit = False
            if addend in meta:
                m = meta[addend]
                name = m.get('name', '')
                kind = 'metadata'
                if name.startswith('Method$'):
                    kind = 'method'
                elif name.startswith('Field$'):
                    kind = 'field'
                elif name.endswith('_TypeInfo'):
                    kind = 'type'
                item.update({'kind': kind, 'name': name, 'signature': m.get('signature')})
                hit = True
                if kind == 'field' and '<PrivateImplementationDetails>.' in name:
                    digest = name.rsplit('.', 1)[-1].upper()
                    info = field_offsets.get(digest)
                    if info:
                        raw = None
                        if metadata_bytes is not None:
                            raw = metadata_bytes[info['offset']:info['offset'] + info['size']]
                        init = decode_initializer(raw, info['size'])
                        item['initializer'] = init
                        item['metadataOffset'] = hex(info['offset'])
                        item['size'] = info['size']
                        if init is None:
                            item['initializerError'] = 'global-metadata.dat missing/short'
            if addend in metam:
                m = metam[addend]
                item.update({'kind': 'method', 'name': m.get('name', ''), 'signature': m.get('signature')})
                hit = True
            if addend in strings:
                item.update({'kind': 'string', 'value': strings[addend]})
                hit = True
            if not hit:
                item['kind'] = 'unknown'
            entry['addends'].append(item)
        out.append(entry)
    return out


def build_parser_payload(args):
    paths = _research_paths(args.research)
    overrides = {
        'so': args.so, 'script': args.script, 'stringliteral': args.stringliteral,
        'metadata': args.metadata, 'fields_doc': args.fields_doc,
    }
    for key, value in overrides.items():
        if value:
            paths[key] = Path(value)
    if args.no_fields_doc:
        paths['fields_doc'] = None
    return paths


def main(argv=None):
    args = parse_args(argv if argv is not None else sys.argv[1:])
    if not args.slot and not args.field:
        print('nothing to resolve: pass --slot 0x... and/or --field <hash>', file=sys.stderr)
        return EXIT_USAGE
    paths = build_parser_payload(args)
    missing = [k for k in ('so', 'script') if not paths[k].is_file()]
    if missing:
        payload = {'ok': False, 'status': 'blocked', 'missingInputs': [str(paths[k]) for k in missing],
                   'hint': 'pass --research <dir with unpacked/ and reverse/> or explicit --so/--script'}
        print(json.dumps(payload, ensure_ascii=False, indent=2))
        return EXIT_BLOCKED
    try:
        relocs, _ = load_elf_relocations(paths['so'])
    except RuntimeError as exc:
        print(json.dumps({'ok': False, 'status': 'unresolved', 'error': str(exc)}, ensure_ascii=False))
        return EXIT_UNRESOLVED
    meta, metam = load_metadata_tables(paths['script'])
    strings = load_strings(paths['stringliteral'])
    field_offsets = load_field_offsets(paths['fields_doc'])
    metadata_bytes = load_metadata_bytes(paths['metadata'])

    slots = resolve_slots(args.slot, relocs, meta, metam, strings, field_offsets, metadata_bytes)
    fields = resolve_fields(args.field, field_offsets, metadata_bytes)
    payload = {
        'format': 'isekai-il2cpp-slots',
        'version': 1,
        'ok': True,
        'inputs': {
            'so': str(paths['so']),
            'soSha256': _sha256(paths['so']),
            'script': str(paths['script']),
            'scriptSha256': _sha256(paths['script']),
            'stringliteral': str(paths['stringliteral']) if Path(str(paths['stringliteral'])).is_file() else None,
            'metadata': str(paths['metadata']) if Path(str(paths['metadata'])).is_file() else None,
            'fieldsDoc': str(paths['fields_doc']) if paths['fields_doc'] and Path(str(paths['fields_doc'])).is_file() else None,
        },
        'slots': slots,
        'fields': fields,
    }
    if args.json:
        print(json.dumps(payload, ensure_ascii=False))
    else:
        print('inputs: so=%s script=%s' % (paths['so'], paths['script']))
        for entry in slots:
            print('slot %s [%s]' % (entry['slot'], entry['status']))
            for item in entry['addends']:
                line = '  +0x%x %-9s %s' % (int(item['addend'], 16), item.get('kind'), item.get('name') or item.get('value') or '?')
                print(line)
                if item.get('initializer'):
                    init = item['initializer']
                    print('      initializer: floats=%s int32=%s' % (init['floats'], init['int32']))
        for item in fields:
            print('field %s [%s]' % (item['query'], item['status']))
            if item.get('initializer'):
                init = item['initializer']
                print('  hash=%s size=%s metadataOffset=%s' % (item['hash'], item['size'], item['metadataOffset']))
                print('  floats=%s int32=%s bytes=%s' % (init['floats'], init['int32'], init['bytes']))
            else:
                print('  %s' % item.get('error'))
    return EXIT_OK


if __name__ == '__main__':
    sys.exit(main())
