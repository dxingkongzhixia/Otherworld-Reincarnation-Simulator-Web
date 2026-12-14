#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""按方法名反汇编 libil2cpp.so 里的函数（ARM64），并把 call 目标标注成方法名。

Il2CppDumper 的 script.json 给了每个方法的 Address（虚拟地址）与签名，
这里用 ELF 程序头把虚拟地址换成文件偏移，再用 capstone 反汇编，
遇到 BL 指令就把目标地址反查成方法名——即使没有 Ghidra 也能读懂控制流。

用法：
    python tools/a64dis.py <libil2cpp.so> <script.json> <方法名片段> [指令数] [起始偏移hex]
    python tools/a64dis.py --plan [--so <so>] [--script <script.json>] [--method <片段>] [--json]

`--plan` 只检查输入、依赖（capstone / pyelftools）与方法匹配，不读 ELF、不反汇编，
供 reverse-kit/commands/disassemble.py 做预检。依赖缺失时退出码 3（unresolved），
输入缺失退出码 2（blocked），用法错误退出码 4；旧的位置参数用法保持不变。
"""
from __future__ import print_function

import argparse
import bisect
import importlib.util
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_SO = ROOT / 'unpacked' / 'lib' / 'arm64-v8a' / 'libil2cpp.so'
DEFAULT_SCRIPT = ROOT / 'reverse' / 'script.json'

EXIT_OK = 0
EXIT_FAIL = 1
EXIT_BLOCKED = 2
EXIT_UNRESOLVED = 3
EXIT_USAGE = 4

# (display name, import module name)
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


def display_path(path):
    p = Path(path)
    try:
        return str(p.resolve().relative_to(ROOT.resolve())).replace('\\', '/')
    except ValueError:
        return str(p)


def load_methods(script_path):
    with open(script_path, encoding='utf-8') as fh:
        data = json.load(fh)
    methods = []
    for m in data.get('ScriptMethod', []):
        methods.append((int(m['Address']), m.get('Name', ''), m.get('Signature', '')))
    methods.sort()
    return methods, data


def build_va_map(elf):
    segs = []
    for seg in elf.iter_segments():
        if seg['p_type'] == 'PT_LOAD':
            segs.append((seg['p_vaddr'], seg['p_vaddr'] + seg['p_filesz'], seg['p_offset']))
    segs.sort()
    return segs


def va_to_off(segs, va):
    for start, end, off in segs:
        if start <= va < end:
            return off + (va - start)
    return None


def load_deps():
    """Import optional disassembly dependencies only when actually disassembling."""
    from capstone import Cs, CS_ARCH_ARM64, CS_MODE_ARM
    from elftools.elf.elffile import ELFFile
    return Cs, CS_ARCH_ARM64, CS_MODE_ARM, ELFFile


def plan_report(so, script, method=None):
    so = Path(so)
    script = Path(script)
    missing_inputs = []
    if not so.is_file():
        missing_inputs.append(display_path(so))
    if not script.is_file():
        missing_inputs.append(display_path(script))
    missing = missing_deps()
    method_count = None
    matches = None
    script_error = None
    if script.is_file():
        try:
            methods, _ = load_methods(str(script))
            method_count = len(methods)
            if method:
                needle = method.lower()
                hits = [m for m in methods if needle in m[1].lower()]
                matches = [{'name': n, 'address': '0x%x' % a, 'signature': s[:160]} for a, n, s in hits[:20]]
        except Exception as exc:
            script_error = '%s: %s' % (type(exc).__name__, exc)
    if missing_inputs:
        status = 'blocked'
    elif missing:
        status = 'unresolved'
    elif script_error:
        status = 'unresolved'
    elif method and matches is not None and not matches:
        status = 'unresolved'
    else:
        status = 'ready'
    return {
        'format': 'isekai-a64dis-plan',
        'version': 1,
        'command': 'a64dis',
        'mode': 'plan',
        'status': status,
        'ok': status == 'ready',
        'at': None,
        'so': {'path': display_path(so), 'exists': so.is_file()},
        'script': {'path': display_path(script), 'exists': script.is_file()},
        'missingInputs': missing_inputs,
        'dependencies': [{'name': name, 'ok': name not in missing} for name, _module in DEPENDENCIES],
        'missingDeps': missing,
        'method': method,
        'methodCount': method_count,
        'matches': matches,
        'scriptError': script_error,
    }


def plan_main(argv):
    parser = argparse.ArgumentParser(
        prog='a64dis.py',
        description='plan (or disassemble) AArch64 methods from libil2cpp.so + script.json',
        epilog='exit codes: 0 ready, 2 blocked (inputs missing), 3 unresolved (capstone/pyelftools missing), 4 usage error',
    )
    parser.add_argument('--plan', '--check', dest='plan', action='store_true', help='only inspect inputs/deps, do not disassemble')
    parser.add_argument('--so', default=str(DEFAULT_SO))
    parser.add_argument('--script', default=str(DEFAULT_SCRIPT))
    parser.add_argument('--method', help='method name substring to preview')
    parser.add_argument('--json', action='store_true')
    args = parser.parse_args(argv)

    report = plan_report(resolve_path(args.so), resolve_path(args.script), args.method)
    report['at'] = datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace('+00:00', 'Z')
    text = json.dumps(report, ensure_ascii=False) if args.json else json.dumps(report, ensure_ascii=False, indent=2)
    print(text)
    if report['status'] == 'blocked':
        return EXIT_BLOCKED
    if report['status'] == 'unresolved':
        return EXIT_UNRESOLVED
    return EXIT_OK


def disassemble_main(argv):
    args = list(argv)
    if len(args) < 3:
        print('usage: python tools/a64dis.py <libil2cpp.so> <script.json> <方法名片段> [指令数] [起始偏移hex]',
              file=sys.stderr)
        return EXIT_USAGE
    so, script, kw = args[0], args[1], args[2]
    limit = int(args[3]) if len(args) > 3 and args[3].isdigit() else 400
    start_off = 0
    if len(args) > 4:
        start_off = int(args[4], 16)

    so_path = Path(so)
    script_path = Path(script)
    missing_inputs = [str(p) for p in (so_path, script_path) if not p.is_file()]
    if missing_inputs:
        print(json.dumps({'ok': False, 'status': 'blocked', 'missingInputs': missing_inputs,
                          'error': 'libil2cpp.so or script.json missing'}, ensure_ascii=False))
        return EXIT_BLOCKED
    missing = missing_deps()
    if missing:
        print(json.dumps({'ok': False, 'status': 'unresolved', 'missingDeps': missing,
                          'error': 'capstone/pyelftools missing; install them to disassemble'},
                         ensure_ascii=False))
        return EXIT_UNRESOLVED
    try:
        Cs, CS_ARCH_ARM64, CS_MODE_ARM, ELFFile = load_deps()
    except Exception as exc:
        print(json.dumps({'ok': False, 'status': 'unresolved',
                          'error': 'disassembly dependencies failed to import: %s' % exc}, ensure_ascii=False))
        return EXIT_UNRESOLVED

    try:
        with open(str(so_path), 'rb') as fh:
            elf = ELFFile(fh)
            segs = build_va_map(elf)
            methods, _ = load_methods(str(script_path))
            addrs = [m[0] for m in methods]
            by_addr = {a: (n, s) for a, n, s in methods}

            def name_at(addr):
                i = bisect.bisect_right(addrs, addr) - 1
                if i >= 0 and addr - addrs[i] < 0x400:
                    return by_addr[addrs[i]][0]
                return None

            hits = [m for m in methods if kw.lower() in m[1].lower()]
            if not hits:
                print('没有匹配的方法')
                return EXIT_OK
            for va, name, sig in hits[:20]:
                if va is not None:
                    va = va + start_off
                off = va_to_off(segs, va)
                print('=' * 100)
                print('%s\n  VA=0x%x  offset=0x%x\n  %s' % (name, va, off or 0, sig[:160]))
                if off is None:
                    print('  (地址不在 PT_LOAD 内)')
                    continue
                fh.seek(off)
                code = fh.read(4096)
                md = Cs(CS_ARCH_ARM64, CS_MODE_ARM)
                n = 0
                for ins in md.disasm(code, va):
                    line = '  %08x  %-8s %s' % (ins.address, ins.mnemonic, ins.op_str)
                    if ins.mnemonic in ('bl', 'b') and ins.op_str.startswith('#'):
                        try:
                            tgt = int(ins.op_str[1:], 16)
                            nm = name_at(tgt)
                            if nm:
                                line += '        ; -> ' + nm
                        except ValueError:
                            pass
                    print(line)
                    n += 1
                    if ins.mnemonic == 'ret' or n >= limit:
                        break
                if n == 0:
                    print('  (反汇编失败)')
    except Exception as exc:
        print(json.dumps({'ok': False, 'status': 'fail', 'error': '%s: %s' % (type(exc).__name__, exc)},
                         ensure_ascii=False))
        return EXIT_FAIL
    return EXIT_OK


def main(argv=None):
    argv = list(sys.argv[1:] if argv is None else argv)
    if any(a in ('--plan', '--check') for a in argv) or not argv or argv[0] in ('-h', '--help'):
        return plan_main(argv)
    return disassemble_main(argv)


if __name__ == '__main__':
    sys.exit(main())
