# -*- coding: utf-8 -*-
"""统计 event 表里各字段的取值格式，确认 yes/no/jump/years/profession 的编码规则。"""
import collections
import json
import os
import re
import sys

data = sys.argv[1]


def load(fn):
    with open(os.path.join(data, fn), encoding='utf-8') as fh:
        return json.load(fh)


for fn in ('fdd8e736__blob0__0.json', 'bbdf549f__blob0__0.json'):
    rows = load(fn)
    print('=' * 70)
    print(fn, len(rows))
    for field in ('yes', 'no', 'jump', 'branchyears', 'years', 'number', 'deltalent', 'talent_id',
                  'istalent_id', 'isprofession', 'profession', 'site', 'picture', 'type', 'ismain'):
        vals = [str(r.get(field, '')) for r in rows]
        nonempty = [v for v in vals if v and v not in ('0', 'None', 'null')]
        uniq = collections.Counter(nonempty)
        print('\n[%s] 非空 %d / 样例:' % (field, len(nonempty)))
        for v, c in uniq.most_common(6):
            print('   x%-4d %r' % (c, v[:90]))
    # yes/no 是否成对、格式是否有分隔符
    pairs = [(r.get('yes'), r.get('no')) for r in rows if r.get('yes') or r.get('no')]
    print('\n有分支的事件 %d，前 5 对:' % len(pairs))
    for y, n in pairs[:5]:
        print('   yes=%r  no=%r' % (y, n))
    # 属性变化字段的取值分布
    print('\n[属性增减取值]')
    for a in ('str', 'wit', 'mag', 'fam', 'phy', 'lick', 'agi', 'charm'):
        c = collections.Counter(str(r.get(a, '')) for r in rows)
        nz = {k: v for k, v in c.items() if k not in ('', '0', 'None')}
        top = sorted(nz.items(), key=lambda x: -x[1])[:5]
        print('  %-6s 非零 %-5d 常见: %s' % (a, sum(nz.values()), top))
