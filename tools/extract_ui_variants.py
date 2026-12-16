#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Extract duplicate-name Texture2D variants needed by the original UI.

`unity_export.py` keeps only the largest texture per name.  The APK has two
textures named `str` etc.:
  - 155x66 green ribbon set: 力量/智慧/体质/家境/等级/体力/敏捷/声望 (FantasyWorld HUD)
  - 150x58 blue-border cream set: 力量/智慧/体质/家境/修为/运气/敏捷/魅力
    (XiuxianPage HUD; golden/cream boxes in original screenshots)
The Xiuxian set is stored here as `xiu_*.png` from sharedassets0.assets texture path IDs.

用法：
    python tools/extract_ui_variants.py --sync-web
    python tools/extract_ui_variants.py --check
"""
from __future__ import print_function

import argparse
import functools
import hashlib
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

# Texture2D path_id in sharedassets0.assets -> output stem
VARIANTS = [
    ('xiu_str', 55),
    ('xiu_wit', 61),
    ('xiu_mag', 9),
    ('xiu_fam', 107),
    ('xiu_quality', 23),
    ('xiu_lick', 25),
    ('xiu_agi', 104),
    ('xiu_charm', 98),
]


def _patch_cache():
    if not hasattr(functools, 'cache'):
        functools.cache = functools.lru_cache(maxsize=None)


def _import_unitypy():
    _patch_cache()
    try:
        import UnityPy
    except Exception as exc:
        raise RuntimeError('UnityPy is required: %s' % exc)
    return UnityPy


def materialize(base_path, cache_dir):
    base = Path(base_path)
    if base.is_file():
        return base
    chunks = []
    idx = 0
    while True:
        part = Path(str(base) + '.split%d' % idx)
        if not part.is_file():
            break
        chunks.append(part)
        idx += 1
    if not chunks:
        return None
    cache_dir = Path(cache_dir)
    cache_dir.mkdir(parents=True, exist_ok=True)
    out = cache_dir / base.name
    with open(str(out), 'wb') as dst:
        for part in chunks:
            with open(str(part), 'rb') as src:
                shutil.copyfileobj(src, dst)
    return out


def extract(data_dir, cache_dir, out_dir, web_dir, sync_web, check_only):
    UnityPy = _import_unitypy()
    full = materialize(Path(data_dir) / 'sharedassets0.assets', cache_dir)
    if not full:
        print('ERROR: sharedassets0.assets(.split*) not found under %s' % data_dir, file=sys.stderr)
        return 2
    env = UnityPy.load(str(full))
    by_id = {obj.path_id: obj for obj in env.objects}
    out_dir = Path(out_dir)
    if not check_only:
        out_dir.mkdir(parents=True, exist_ok=True)
    ok = True
    for name, pid in VARIANTS:
        target = out_dir / (name + '.png')
        obj = by_id.get(pid)
        if obj is None:
            print('ERROR: Texture2D path_id %d missing for %s' % (pid, name), file=sys.stderr)
            ok = False
            continue
        img = obj.read().image
        tmp = out_dir / (name + '.tmp.png')
        if check_only:
            if not target.is_file():
                print('MISSING %s' % target)
                ok = False
                continue
            # compare dimensions/bytes by regenerating into memory file
            import io
            buf = io.BytesIO()
            img.save(buf, format='PNG')
            if hashlib.sha256(target.read_bytes()).hexdigest() != hashlib.sha256(buf.getvalue()).hexdigest():
                # PNG encoding can differ across Pillow versions; compare pixels via ImageChops if available
                try:
                    from PIL import Image, ImageChops
                    cur = Image.open(str(target)).convert('RGBA')
                    gen = img.convert('RGBA')
                    if cur.size != gen.size or ImageChops.difference(cur, gen).getbbox() is not None:
                        print('MISMATCH %s' % target)
                        ok = False
                        continue
                except Exception:
                    print('MISMATCH %s' % target)
                    ok = False
                    continue
            print('OK %s (%dx%d)' % (target, img.width, img.height))
            continue
        img.save(str(target))
        print('wrote %s %dx%d bytes=%d' % (target, img.width, img.height, target.stat().st_size))
        if sync_web:
            wdir = Path(web_dir)
            wdir.mkdir(parents=True, exist_ok=True)
            wt = wdir / (name + '.png')
            shutil.copyfile(str(target), str(wt))
            print('synced %s' % wt)
    if not check_only and sync_web and ok:
        pass
    return 0 if ok else 1


def main(argv=None):
    parser = argparse.ArgumentParser(description='Extract duplicate-name HUD textures (Xiuxian cream set).')
    parser.add_argument('--data-dir', default=str(ROOT / 'unpacked' / 'assets' / 'bin' / 'Data'))
    parser.add_argument('--cache-dir', default=str(ROOT / '_tmp' / 'reverse-kit' / 'variant-cache'))
    parser.add_argument('--out-dir', default=str(ROOT / 'assets' / 'textures'))
    parser.add_argument('--web-dir', default=str(ROOT / 'web' / 'assets'))
    parser.add_argument('--sync-web', action='store_true')
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args(argv)
    try:
        return extract(Path(args.data_dir), Path(args.cache_dir), Path(args.out_dir), Path(args.web_dir),
                       args.sync_web, args.check)
    except RuntimeError as exc:
        print('ERROR: %s' % exc, file=sys.stderr)
        return 2


if __name__ == '__main__':
    sys.exit(main())
