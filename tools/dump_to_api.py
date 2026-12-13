# -*- coding: utf-8 -*-
"""把 Il2CppDumper 的 dump.cs 里游戏自己的类整理成 API 地图。

只输出 TypeDefIndex >= MIN_INDEX 的类（Assembly-CSharp 业务代码），
保留字段、方法与 RVA —— RVA 用于后续在 Ghidra / objdump 里定位函数体。

用法：
    python dump_to_api.py <dump.cs> <game-types.cs 起始标记> <out.md> [MIN_INDEX]
"""
import re
import sys

FIELD_RE = re.compile(r'^\s*(?:public|private|protected|internal)?\s*(?:static\s+)?(?:readonly\s+)?([A-Za-z_][\w<>,\[\]\?\. ]*?)\s+([A-Za-z_]\w*)\s*;')
METHOD_RE = re.compile(r'^\s*(?:public|private|protected|internal)?\s*(?:static\s+)?(?:virtual\s+)?(?:override\s+)?(?:sealed\s+)?([\w<>,\[\]\?\.]+(?:\s*<[^>]*>)?)\s+([A-Za-z_]\w*)\s*\(([^)]*)\)')
TYPE_RE = re.compile(r'^\s*(?:public|internal|private|protected)?\s*(?:sealed\s+)?(?:abstract\s+)?(?:class|struct|enum|interface)\s+([A-Za-z_][\w\.]*)')


def parse(path, min_index):
    out = []
    cur = None
    for line in open(path, encoding='utf-8'):
        m = re.search(r'// TypeDefIndex: (\d+)', line)
        if m and int(m.group(1)) >= min_index:
            t = TYPE_RE.match(line)
            if t:
                cur = {'name': t.group(1), 'index': int(m.group(1)), 'fields': [], 'methods': [], 'kind': line.split()[0]}
                out.append(cur)
                continue
        if cur is None:
            continue
        if line.strip().startswith('//') or not line.strip():
            continue
        fm = re.match(r'^\s*(?:public|private|protected|internal)\s+((?:static|readonly|\s)*)(.+?)\s+([A-Za-z_]\w*)\s*;\s*(?://.*)?$', line)
        if fm and '(' not in line:
            cur['fields'].append(line.strip().rstrip(';'))
            continue
        # 方法：带 RVA 或带括号
        mm = re.match(r'^\s*(?:public|private|protected|internal)?\s*(?:static\s+)?(?:virtual\s+)?(?:override\s+)?(?:sealed\s+)*([\w<>,\[\]\?\.]+)(?:\s*<[^>]*>)?\s+([A-Za-z_]\w*)\s*\(([^)]*)\)', line)
        if mm and '(' in line:
            rva = re.search(r'RVA: (\w+)', line)
            cur['methods'].append((line.strip(), rva.group(1) if rva else ''))
    return out


def main():
    dump = sys.argv[1]
    out_path = sys.argv[2]
    min_index = int(sys.argv[3]) if len(sys.argv) > 3 else 3694
    types = parse(dump, min_index)
    with open(out_path, 'w', encoding='utf-8') as fh:
        fh.write('# 业务类 API 地图（来自 dump.cs，无方法体）\n\n')
        fh.write('共 %d 个类型。RVA 用于在 native 层定位函数。\n\n' % len(types))
        for t in types:
            if t['kind'] in ('enum', 'interface') and not t['methods']:
                fh.write('## `%s` (TypeDefIndex %d, %s)\n\n' % (t['name'], t['index'], t['kind']))
                for f in t['fields'][:80]:
                    fh.write('- %s\n' % f)
                fh.write('\n')
                continue
            fh.write('## `%s` (TypeDefIndex %d)\n\n' % (t['name'], t['index']))
            if t['fields']:
                fh.write('**字段**\n\n')
                for f in t['fields']:
                    fh.write('- `%s`\n' % f)
                fh.write('\n')
            if t['methods']:
                fh.write('**方法**\n\n')
                for sig, rva in t['methods']:
                    sig = sig.replace('// RVA: ', 'RVA ').replace(' Offset:', ' Offset:')
                    fh.write('- `%s`\n' % sig)
                fh.write('\n')
    print('类型数: %d -> %s' % (len(types), out_path))


if __name__ == '__main__':
    main()
