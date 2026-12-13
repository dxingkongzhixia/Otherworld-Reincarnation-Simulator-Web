# -*- coding: utf-8 -*-
"""从二进制里抽取可读字符串（ASCII 与 UTF-8 中文分开）。

用法：
    python strings.py <file> <out.txt> [--min 5] [--utf8]
--utf8 时同时抽取中文串（global-metadata.dat / libil2cpp.so 常用）。
"""
import re
import sys

ASCII_RE = re.compile(rb'[\x20-\x7e]{%d,}' % 5)
# UTF-8 中文串：允许中日韩、常见标点、字母数字
CJK_RE = re.compile(
    rb'(?:[\xe2\x80-\xe3][\x80-\xbf]{2}|[\xef\xbc-\xef][\x80-\xbf]{2}|[\x20-\x7e]){%d,}' % 4
)


def main():
    path = sys.argv[1]
    out = sys.argv[2]
    minimum = 5
    want_utf8 = False
    args = sys.argv[3:]
    for i, a in enumerate(args):
        if a == '--min':
            minimum = int(args[i + 1])
        if a == '--utf8':
            want_utf8 = True

    data = open(path, 'rb').read()
    seen = set()
    lines = []
    for m in ASCII_RE.finditer(data):
        s = m.group().decode('ascii', 'ignore')
        if s not in seen:
            seen.add(s)
            lines.append(s)
    if want_utf8:
        for m in CJK_RE.finditer(data):
            try:
                s = m.group().decode('utf-8')
            except UnicodeDecodeError:
                continue
            if not any('\u4e00' <= c <= '\u9fff' for c in s):
                continue
            if s not in seen:
                seen.add(s)
                lines.append(s)
    with open(out, 'w', encoding='utf-8') as fh:
        fh.write('\n'.join(lines))
    print('%s: ASCII %d 行%s -> %s' % (path, len(lines), '（含 UTF-8）' if want_utf8 else '', out))


if __name__ == '__main__':
    main()
