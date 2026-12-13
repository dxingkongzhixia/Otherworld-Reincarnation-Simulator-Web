# -*- coding: utf-8 -*-
"""用 UnityPy 盘点 assets/bin/Data 下各序列化文件里的对象类型与数量。"""
import collections
import functools
import os as _os
import sys as _sys

# 项目内私有的新版 Pillow（系统自带 7.2 太旧，UnityPy 1.25 需要 PIL.Image.Transform）
_VENDOR = _os.path.join(_os.path.dirname(_os.path.dirname(_os.path.abspath(__file__))), 'vendor', 'pylibs')
if _os.path.isdir(_VENDOR) and _VENDOR not in _sys.path:
    _sys.path.insert(0, _VENDOR)
import os
import sys

# Python 3.8 没有 functools.cache（UnityPy 1.25 需要）
if not hasattr(functools, 'cache'):
    functools.cache = functools.lru_cache(maxsize=None)

import UnityPy


def main():
    data_dir = sys.argv[1]
    files = [f for f in os.listdir(data_dir) if os.path.isfile(os.path.join(data_dir, f))]
    files = [f for f in files if not f.endswith('.split')]
    total = collections.Counter()
    per_file = []
    for fn in sorted(files):
        p = os.path.join(data_dir, fn)
        if os.path.getsize(p) < 64:
            continue
        try:
            env = UnityPy.load(p)
        except Exception as exc:
            per_file.append((fn, {'__error__': str(exc)[:80]}))
            continue
        counts = collections.Counter()
        for obj in env.objects:
            counts[obj.type.name] += 1
            total[obj.type.name] += 1
        if counts:
            per_file.append((fn, dict(counts)))

    print('== 全局类型统计 ==')
    for k, v in total.most_common():
        print('  %-16s %d' % (k, v))
    print('\n== 含对象的文件 ==')
    for fn, counts in sorted(per_file, key=lambda x: -sum(x[1].values()))[:25]:
        head = ', '.join('%s=%d' % (k, v) for k, v in sorted(counts.items(), key=lambda x: -x[1])[:6])
        print('  %-34s %s' % (fn, head))


if __name__ == '__main__':
    main()



