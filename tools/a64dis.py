# -*- coding: utf-8 -*-
"""按方法名反汇编 libil2cpp.so 里的函数（ARM64），并把 call 目标标注成方法名。

Il2CppDumper 的 script.json 给了每个方法的 Address（虚拟地址）与签名，
这里用 ELF 程序头把虚拟地址换成文件偏移，再用 capstone 反汇编，
遇到 BL 指令就把目标地址反查成方法名——即使没有 Ghidra 也能读懂控制流。

用法：
    python dis.py <libil2cpp.so> <script.json> <方法名片段> [指令数]
    python dis.py ... --list 关键词        # 只列匹配的方法
"""
import json
import bisect
import sys

from capstone import Cs, CS_ARCH_ARM64, CS_MODE_ARM
from elftools.elf.elffile import ELFFile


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


def main():
    so, script = sys.argv[1], sys.argv[2]
    kw = sys.argv[3]
    limit = int(sys.argv[4]) if len(sys.argv) > 4 and sys.argv[4].isdigit() else 400
    start_off = 0
    if len(sys.argv) > 5:
        start_off = int(sys.argv[5], 16)

    with open(so, 'rb') as fh:
        elf = ELFFile(fh)
        segs = build_va_map(elf)
        methods, _ = load_methods(script)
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
            return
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


if __name__ == '__main__':
    main()
