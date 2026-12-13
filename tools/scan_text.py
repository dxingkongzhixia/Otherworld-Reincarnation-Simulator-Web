# -*- coding: utf-8 -*-
"""扫描 APK 解包目录里的可见文本。

用途：Unity IL2CPP 游戏的文案/配置常常以明文 UTF-8 存在 SerializedFile、.resource 或
global-metadata.dat 里。本脚本把连续的可读字符（含 CJK）抽出来，按来源统计，方便判断
游戏内容存放在哪个文件、是否可读。

用法：
    python scan_text.py <unpacked_dir> <out_dir> [--min-len 4] [--limit-per-file 400]
"""
import os
import re
import sys
import collections

CJK = r'\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff'
ASCII_OK = r'\u0020-\u007e'
# 允许中文、常见中英标点、数字、拉丁字母；其余（控制符/二进制）作为分隔
CHARS = CJK + ASCII_OK + r'\u3000-\u303f\uff00-\uffef\u2010-\u203f'
RUN = re.compile('[' + CHARS + ']{4,}')


def scan(path, min_len):
    with open(path, 'rb') as fh:
        data = fh.read()
    try:
        # 逐段解码：先用 latin-1 兜底，避免整体解码失败
        text = data.decode('utf-8', 'ignore')
    except Exception:
        return []
    out = []
    for m in RUN.finditer(text):
        s = m.group().strip()
        if len(s) < min_len:
            continue
        # 过滤掉几乎全是 ASCII 符号/乱码的行
        if sum(1 for ch in s if ch.isalpha() or '\u4e00' <= ch <= '\u9fff') < 2:
            continue
        out.append(s)
    return out


def main():
    unpacked = sys.argv[1]
    out_dir = sys.argv[2]
    min_len = 4
    limit = 400
    args = sys.argv[3:]
    for i, a in enumerate(args):
        if a == '--min-len':
            min_len = int(args[i + 1])
        if a == '--limit-per-file':
            limit = int(args[i + 1])

    os.makedirs(out_dir, exist_ok=True)
    report = []
    per_file = collections.OrderedDict()
    for root, _dirs, files in os.walk(unpacked):
        for name in files:
            p = os.path.join(root, name)
            rel = os.path.relpath(p, unpacked)
            try:
                if os.path.getsize(p) > 60 * 1024 * 1024:
                    continue
                hits = scan(p, min_len)
            except OSError:
                continue
            if hits:
                per_file[rel] = hits
                report.append((rel, len(hits)))

    report.sort(key=lambda x: -x[1])
    with open(os.path.join(out_dir, 'text-by-file.txt'), 'w', encoding='utf-8') as fh:
        fh.write('文件\t条数\n')
        for rel, n in report:
            fh.write('%s\t%d\n' % (rel, n))

    with open(os.path.join(out_dir, 'text-dump.txt'), 'w', encoding='utf-8') as fh:
        for rel, hits in per_file.items():
            fh.write('\n===== %s (%d) =====\n' % (rel, len(hits)))
            for s in hits[:limit]:
                fh.write(s + '\n')

    print('带文本的文件数: %d' % len(report))
    for rel, n in report[:20]:
        print('  %-60s %d' % (rel, n))


if __name__ == '__main__':
    main()
