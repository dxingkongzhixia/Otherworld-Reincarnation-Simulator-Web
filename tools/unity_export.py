# -*- coding: utf-8 -*-
"""从 Unity 序列化文件里批量导出资源，并生成清单。

同名资源会出现多次（不同分片/多个副本），这里**保留像素最大的那份**。

用法：
    python unity_export.py <data_dir> <out_dir> [名称正则] [类型]
类型：texture（默认）| sprite | audio | text | all
输出：
    <out_dir>/<name>.png|.wav|.txt
    <out_dir>/manifest.tsv   名称、类型、宽、高、字节、来源文件
"""
import functools
import json
import os
import re
import sys

# ---- 环境修补：Python 3.8 + 系统旧 Pillow ----
_VENDOR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'vendor', 'pylibs')
if os.path.isdir(_VENDOR) and _VENDOR not in sys.path:
    sys.path.insert(0, _VENDOR)
import functools as _ft
if not hasattr(_ft, 'cache'):
    _ft.cache = _ft.lru_cache(maxsize=None)

import UnityPy


def safe(name):
    return re.sub(r'[\\/:*?"<>|]', '_', name or 'unnamed')


TYPE_MAP = {'texture': ['Texture2D'], 'sprite': ['Sprite'], 'audio': ['AudioClip'],
            'text': ['TextAsset'], 'all': ['Texture2D', 'AudioClip', 'TextAsset']}


def main():
    data_dir, out_dir = sys.argv[1], sys.argv[2]
    pattern = re.compile(sys.argv[3]) if len(sys.argv) > 3 else re.compile('.')
    kind = sys.argv[4] if len(sys.argv) > 4 else 'texture'
    wanted = TYPE_MAP.get(kind, ['Texture2D'])
    os.makedirs(out_dir, exist_ok=True)

    # 收集候选：name -> (score, obj_reader, type, source_file)
    best = {}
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
            if t not in wanted:
                continue
            try:
                data = obj.read()
            except Exception:
                continue
            name = getattr(data, 'm_Name', '') or getattr(data, 'name', '') or ''
            if not name or not pattern.search(name):
                continue
            if t == 'Texture2D':
                score = (getattr(data, 'm_Width', 0) or 0) * (getattr(data, 'm_Height', 0) or 0)
                key = ('tex', name)
            elif t == 'AudioClip':
                score = getattr(data, 'm_Size', 0) or 0
                key = ('audio', name)
            else:
                score = 1
                key = (t, name)
            if key not in best or score > best[key][0]:
                best[key] = (score, data, t, fn)

    rows = []
    for (kind_key, name), (score, data, t, src) in sorted(best.items(), key=lambda kv: -kv[1][0]):
        stem = safe(name)
        try:
            if t == 'Texture2D':
                img = data.image
                if img is None:
                    continue
                path = os.path.join(out_dir, stem + '.png')
                img.save(path)
                rows.append([name, 'Texture2D', img.width, img.height, os.path.getsize(path), src])
            elif t == 'AudioClip':
                samples = getattr(data, 'samples', None) or {}
                if not samples:
                    rows.append([name, 'AudioClip', '', '', 0, src + ' (无可用采样)'])
                    continue
                for sname, sdata in samples.items():
                    stem_a = safe(sname)
                    if stem_a.lower().endswith('.wav'):
                        stem_a = stem_a[:-4]
                    path = os.path.join(out_dir, stem_a + '.wav')
                    with open(path, 'wb') as fh:
                        fh.write(sdata)
                    rows.append([name, 'AudioClip', '', '', os.path.getsize(path), src])
            else:
                text = getattr(data, 'm_Script', None) or getattr(data, 'script', None)
                if text is None:
                    continue
                path = os.path.join(out_dir, stem + '.txt')
                with open(path, 'w', encoding='utf-8') as fh:
                    fh.write(text if isinstance(text, str) else str(text))
                rows.append([name, t, '', '', os.path.getsize(path), src])
        except Exception as exc:
            rows.append([name, t, '', '', 0, 'ERROR ' + str(exc)[:60]])

    with open(os.path.join(out_dir, 'manifest.tsv'), 'w', encoding='utf-8') as fh:
        fh.write('name\ttype\twidth\theight\tbytes\tsource\n')
        for r in rows:
            fh.write('\t'.join(str(x) for x in r) + '\n')

    ok = [r for r in rows if r[4]]
    total = sum(r[4] for r in ok)
    print('导出 %d 个文件，共 %.1f MB，类型：%s' % (len(ok), total / 1048576, kind))
    for r in sorted(ok, key=lambda x: -x[4])[:15]:
        print('  %-34s %-10s %5sx%-5s %8.1f KB' % (r[0], r[1], r[2], r[3], r[4] / 1024))


if __name__ == '__main__':
    main()

