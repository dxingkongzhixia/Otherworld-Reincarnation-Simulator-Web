# -*- coding: utf-8 -*-
"""从 Unity SerializedFile / TextAsset 中提取内嵌 JSON。

Unity 把 TextAsset 的文本原样写进序列化文件，因此 `[`...`]` 的合法 JSON 通常可以
直接用 raw_decode 抠出来。本脚本对每个文件扫描所有 `[` 起点，尝试解析，成功即落盘。

用法：
    python extract_json.py <unpacked_data_dir> <out_dir>
"""
import json
import os
import re
import sys

DECODER = json.JSONDecoder()
# TextAsset 名一般紧邻 JSON 之前，以可打印字符串形式出现
NAME_RE = re.compile(r'([A-Za-z][A-Za-z0-9_\-]{2,40})(?=[\x00-\x20\x16]*\[)')


def try_extract(text):
    """返回 (name, obj, raw_len) 列表。"""
    results = []
    seen = set()
    idx = text.find('[')
    while idx != -1:
        try:
            obj, end = DECODER.raw_decode(text, idx)
        except ValueError:
            idx = text.find('[', idx + 1)
            continue
        if isinstance(obj, (list, dict)) and obj:
            size = end - idx
            key = (idx, size)
            if key not in seen and size > 64:
                seen.add(key)
                head = text[max(0, idx - 80):idx]
                names = NAME_RE.findall(head)
                name = names[-1] if names else ''
                results.append((name, obj, size, idx))
        idx = text.find('[', end)
    return results


def main():
    src = sys.argv[1]
    out = sys.argv[2]
    os.makedirs(out, exist_ok=True)
    index = []
    for root, _dirs, files in os.walk(src):
        for name in files:
            p = os.path.join(root, name)
            try:
                size = os.path.getsize(p)
                if size < 1024 or size > 60 * 1024 * 1024:
                    continue
                with open(p, 'rb') as fh:
                    text = fh.read().decode('utf-8', 'ignore')
            except OSError:
                continue
            for i, (asset, obj, raw_len, offset) in enumerate(try_extract(text)):
                rel = os.path.relpath(p, src).replace('\\', '/')
                stem = os.path.splitext(rel.split('/')[-1])[0][:8]
                label = asset or ('blob%d' % i)
                out_name = '%s__%s__%d.json' % (stem, label, i)
                path = os.path.join(out, out_name)
                with open(path, 'w', encoding='utf-8') as fh:
                    json.dump(obj, fh, ensure_ascii=False, indent=1)
                index.append((rel, label, len(obj) if hasattr(obj, '__len__') else 0, raw_len, out_name))
    with open(os.path.join(out, '_index.tsv'), 'w', encoding='utf-8') as fh:
        fh.write('源文件\t资源名\t条目数\t原始字节\t输出\n')
        for row in sorted(index, key=lambda r: -r[3]):
            fh.write('%s\t%s\t%d\t%d\t%s\n' % row)
    print('提取到 %d 个 JSON 资源' % len(index))
    for rel, label, n, raw, _o in sorted(index, key=lambda r: -r[3])[:20]:
        print('  %-46s %-18s 条目=%-5d %8d B' % (rel, label, n, raw))


if __name__ == '__main__':
    main()
