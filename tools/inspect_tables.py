# -*- coding: utf-8 -*-
"""快速探查提取出的 JSON 表结构。"""
import collections
import json
import os
import sys

data = sys.argv[1]
for fn in sorted(os.listdir(data)):
    if not fn.endswith('.json') or os.path.getsize(os.path.join(data, fn)) < 100000:
        continue
    p = os.path.join(data, fn)
    obj = json.load(open(p, encoding='utf-8'))
    if not isinstance(obj, list):
        continue
    print('==== %s  条目=%d' % (fn, len(obj)))
    keys = collections.Counter()
    for e in obj:
        if isinstance(e, dict):
            keys.update(e.keys())
    print('字段: ' + ', '.join('%s(%d)' % (k, v) for k, v in keys.most_common()))
    sample = next((e for e in obj if isinstance(e, dict) and e.get('content')), obj[0])
    trimmed = {k: sample.get(k) for k in list(sample)[:14]}
    print('样例: ' + json.dumps(trimmed, ensure_ascii=False)[:500])
    texts = [str(e.get('content', '')) for e in obj if isinstance(e, dict)]
    cn = [t for t in texts if any('\u4e00' <= c <= '\u9fff' for c in t)]
    print('有中文 content 的条目: %d / %d' % (len(cn), len(obj)))
    if cn:
        longest = max(cn, key=len)
        print('最长条目(%d字): %s' % (len(longest), longest[:200].replace('\n', ' ')))
    print()
