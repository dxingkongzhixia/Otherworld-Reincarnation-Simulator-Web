# -*- coding: utf-8 -*-
"""用事件文案里的「（某属性+n）」与同条记录里的增减字段做交叉验证，反推属性名映射。"""
import collections
import json
import os
import re
import sys

data = sys.argv[1]
ATTRS = ('str', 'wit', 'mag', 'fam', 'phy', 'lick', 'agi', 'charm')
PAT = re.compile(r'[（(]([^（()）]{1,6}?)\s*([+\-])\s*(\d+)[)）]')

rows = []
for fn in ('fdd8e736__blob0__0.json', 'bbdf549f__blob0__0.json'):
    with open(os.path.join(data, fn), encoding='utf-8') as fh:
        rows.extend(json.load(fh))

pairs = collections.Counter()
for r in rows:
    content = str(r.get('content', ''))
    m = PAT.search(content)
    if not m:
        continue
    label = m.group(1).strip()
    sign = 1 if m.group(2) == '+' else -1
    value = int(m.group(3)) * sign
    nonzero = {a: int(r.get(a) or 0) for a in ATTRS if (r.get(a) or '0') not in ('', '0')}
    for a, v in nonzero.items():
        pairs[(label, a, v == value)] += 1

print('文案标签 -> 实际字段（命中次数，True=数值也一致）')
by_label = collections.defaultdict(list)
for (label, attr, same), c in pairs.items():
    by_label[label].append((c, attr, same))
for label, lst in sorted(by_label.items(), key=lambda x: -sum(v[0] for v in x[1])):
    lst.sort(key=lambda x: (-x[2], -x[0]))
    best = lst[0]
    print('  %-6s -> %-6s  命中 %-4d  (次优: %s)' % (label, best[1], best[0],
          ', '.join('%s:%d%s' % (a, c, '' if s else '?') for c, a, s in lst[1:4])))
