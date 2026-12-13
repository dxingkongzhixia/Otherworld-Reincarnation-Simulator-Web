# -*- coding: utf-8 -*-
"""列出 Unity 资源名（纹理/Sprite/音频/TextAsset），用于判断哪些值得导出。"""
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

if not hasattr(functools, 'cache'):
    functools.cache = functools.lru_cache(maxsize=None)

import UnityPy


def main():
    data_dir = sys.argv[1]
    want = {'Texture2D', 'Sprite', 'AudioClip', 'TextAsset', 'MonoBehaviour', 'Font', 'Material'}
    names = collections.defaultdict(list)
    for fn in sorted(os.listdir(data_dir)):
        p = os.path.join(data_dir, fn)
        if not os.path.isfile(p) or fn.endswith('.split') or os.path.getsize(p) < 64:
            continue
        try:
            env = UnityPy.load(p)
        except Exception:
            continue
        for obj in env.objects:
            t = obj.type.name
            if t not in want:
                continue
            try:
                d = obj.read()
                name = getattr(d, 'm_Name', '') or getattr(d, 'name', '') or ''
            except Exception:
                name = ''
            names[t].append(name)
    for t in ('Texture2D', 'Sprite', 'AudioClip', 'TextAsset', 'Font', 'MonoBehaviour'):
        lst = names.get(t, [])
        uniq = sorted(set(n for n in lst if n))
        print('== %s: %d 个（去重 %d）==' % (t, len(lst), len(uniq)))
        for n in uniq[:40]:
            print('   ', n)
        if len(uniq) > 40:
            print('    ... 还有 %d 个' % (len(uniq) - 40))
        print()


if __name__ == '__main__':
    main()


