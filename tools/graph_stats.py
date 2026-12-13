# -*- coding: utf-8 -*-
"""分析事件表的图结构：pid 子节点数、jump 去向、深度、years 语义。"""
import collections
import json
import os
import sys

data = sys.argv[1]


def load(fn):
    with open(os.path.join(data, fn), encoding='utf-8') as fh:
        return json.load(fh)


for fn in ('fdd8e736__blob0__0.json', 'bbdf549f__blob0__0.json'):
    rows = load(fn)
    by_id = {str(r['id']): r for r in rows}
    kids = collections.defaultdict(list)
    for r in rows:
        kids[str(r['pid'])].append(r)
    print('=' * 72)
    print(fn, len(rows), '事件,', len(kids), '个不同 pid')
    child_counts = [len(v) for k, v in kids.items()]
    print('子节点数分布: 1=%d 2-5=%d 6-20=%d 21-100=%d >100=%d 最大=%d' % (
        sum(1 for c in child_counts if c == 1),
        sum(1 for c in child_counts if 2 <= c <= 5),
        sum(1 for c in child_counts if 6 <= c <= 20),
        sum(1 for c in child_counts if 21 <= c <= 100),
        sum(1 for c in child_counts if c > 100),
        max(child_counts)))

    roots = [r for r in rows if str(r['pid']) == str(r['id'])]
    print('根事件 %d 个' % len(roots))
    # 逐根统计子树规模
    sizes = []
    for root in roots[:200]:
        seen, stack, n = set(), [str(root['id'])], 0
        while stack:
            cur = stack.pop()
            if cur in seen:
                continue
            seen.add(cur)
            n += 1
            if len(seen) > 20000:
                break
            stack.extend(str(k['id']) for k in kids.get(cur, []))
        sizes.append(n)
    if sizes:
        print('每个根的子树规模: 平均 %.1f 中位 %d 最大 %d' % (
            sum(sizes) / len(sizes), sorted(sizes)[len(sizes) // 2], max(sizes)))

    jumps = [r for r in rows if str(r.get('jump') or '').strip() not in ('', '0')]
    missing = [r for r in jumps if str(r['jump']).strip() not in by_id]
    print('带 jump: %d，其中目标不存在: %d' % (len(jumps), len(missing)))
    selfi = [r for r in rows if str(r['pid']) == str(r['id'])]
    leaves = [r for r in rows if str(r['id']) not in kids]
    print('叶子事件: %d (%.0f%%)' % (len(leaves), 100 * len(leaves) / len(rows)))

    years = [r for r in rows if str(r.get('years') or '') not in ('', '0')]
    print('带 years: %d, 取值分布: %s' % (len(years), collections.Counter(str(r['years']) for r in years).most_common(8)))
    # 根事件的 years
    print('根事件里带 years 的: %d, 示例 years=%s' % (
        sum(1 for r in roots if str(r.get('years') or '0') != '0'),
        [r.get('years') for r in roots[:5]]))
    # 看一个根的前两层
    root = roots[0]
    print('\n样例根 %s years=%r content=%r' % (root['id'], root.get('years'), str(root.get('content'))[:40]))
    for c in kids.get(str(root['id']), [])[:6]:
        print('  ├ %s w=%s years=%s jump=%r content=%r' % (
            c['id'], c.get('weight'), c.get('years'), c.get('jump'), str(c.get('content'))[:36]))
        for gc in kids.get(str(c['id']), [])[:3]:
            print('  │  └ %s w=%s content=%r' % (gc['id'], gc.get('weight'), str(gc.get('content'))[:34]))
