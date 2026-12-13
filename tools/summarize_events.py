# -*- coding: utf-8 -*-
"""统计事件表与附属数据表的结构，输出可直接贴进分析文档的摘要。"""
import collections
import json
import os
import sys

data = sys.argv[1]


def load(fn):
    with open(os.path.join(data, fn), encoding='utf-8') as fh:
        return json.load(fh)


def field_counts(rows, fields):
    out = {}
    for f in fields:
        c = collections.Counter(str(r.get(f, '')) for r in rows if isinstance(r, dict))
        out[f] = c
    return out


for fn in ('fdd8e736__blob0__0.json', 'bbdf549f__blob0__0.json'):
    rows = load(fn)
    print('==== %s  %d 条' % (fn, len(rows)))
    ids = [r['id'] for r in rows]
    pids = collections.Counter(r.get('pid', '') for r in rows)
    roots = [r for r in rows if r.get('pid', '') == r.get('id') or not r.get('pid')]
    print('根事件(pid==id 或空): %d' % len(roots))
    print('唯一 author: %d' % len({r.get('author', '') for r in rows}))
    print('top 作者:', collections.Counter(r.get('author', '') for r in rows).most_common(8))
    print('type 分布:', collections.Counter(r.get('type') for r in rows).most_common(8))
    print('tag 分布(前10):', [(k, v) for k, v in collections.Counter(r.get('tag') for r in rows).most_common(10) if k])
    print('ismain:', collections.Counter(r.get('ismain') for r in rows).most_common(5))
    print('issite:', collections.Counter(r.get('issite') for r in rows).most_common(5))
    print('isprofession:', collections.Counter(r.get('isprofession') for r in rows).most_common(5))
    print('deltalent:', collections.Counter(r.get('deltalent') for r in rows).most_common(5))
    print('有 yes/no 分支的:', sum(1 for r in rows if r.get('yes') or r.get('no')))
    print('有 jump 的:', sum(1 for r in rows if r.get('jump')))
    print('有 years/weight 数值的:', sum(1 for r in rows if r.get('years') not in ('', '0', None)))
    # 属性门槛
    for f in ('lessstr', 'lesswit', 'lessmag', 'lessfam', 'lessphy', 'lesslick', 'lessagi', 'lesscharm'):
        c = collections.Counter(r.get(f) for r in rows)
        print('  %-9s 非默认值: %d  样例: %s' % (f, sum(v for k, v in c.items() if k not in ('100000', '', None)), c.most_common(3)))
    print()

print('==== 其余能识别的表 ====')
for fn in sorted(os.listdir(data)):
    if not fn.endswith('.json') or fn.startswith('_'):
        continue
    p = os.path.join(data, fn)
    if os.path.getsize(p) < 500:
        continue
    if fn in ('fdd8e736__blob0__0.json', 'bbdf549f__blob0__0.json'):
        continue
    try:
        obj = load(fn)
    except Exception as exc:
        print('%s 解析失败 %s' % (fn, exc))
        continue
    n = len(obj) if hasattr(obj, '__len__') else 1
    keys = ''
    if isinstance(obj, list) and obj and isinstance(obj[0], dict):
        keys = ','.join(list(obj[0])[:10])
    print('%-46s %-6d %s' % (fn, n, keys))
