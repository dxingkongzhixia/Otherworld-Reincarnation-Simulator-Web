#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Extract embedded Font assets (pingfang_bold) from Unity serialized assets.

研究目录的 `sharedassets0.assets.split0..N` 拼起来后，Font 对象的 `m_FontData`
就是内嵌 TTF/OTF 字节（本作 `pingfang_bold`，约 10.9 MB，Family `PingFang SC`）。
输出到 `assets/fonts/<name>.ttf`（本地研究产物，不入库）；`--sync-web` 同时复制到
`web/assets/fonts/`（同样被 .gitignore 排除，由 relay/manifest 恢复）。

用法：
    python tools/extract_font.py
    python tools/extract_font.py --data-dir unpacked/assets/bin/Data --sync-web
    python tools/extract_font.py --check
"""
from __future__ import print_function

import argparse
import functools
import hashlib
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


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
    """If <base> is split into <base>.splitN chunks, concatenate them in order."""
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


def font_extension(data):
    if data[:4] == b'OTTO':
        return '.otf'
    if data[:4] == b'ttcf':
        return '.ttc'
    return '.ttf'


def extract(data_dir, cache_dir, out_dir, sync_web, check_only):
    data_dir = Path(data_dir)
    out_dir = Path(out_dir)
    UnityPy = _import_unitypy()
    full = materialize(data_dir / 'sharedassets0.assets', cache_dir)
    if not full:
        print('ERROR: sharedassets0.assets(.split*) not found under %s' % data_dir, file=sys.stderr)
        return 2
    env = UnityPy.load(str(full))
    found = []
    for obj in env.objects:
        try:
            if obj.type.name != 'Font':
                continue
            font = obj.read()
            name = str(getattr(font, 'm_Name', '') or '')
            raw = font.m_FontData
            if not name or not raw:
                continue
            data = bytes(raw) if not isinstance(raw, (bytes, bytearray)) else bytes(raw)
            ext = font_extension(data)
        except Exception:
            continue
        found.append((name, data, ext))
    if not found:
        print('ERROR: no embedded Font assets with m_FontData', file=sys.stderr)
        return 3
    if check_only:
        ok = True
        for name, data, ext in found:
            target = out_dir / (name + ext)
            if not target.is_file() or target.read_bytes() != data:
                print('MISSING/MISMATCH %s' % target)
                ok = False
            else:
                print('OK %s (%d bytes)' % (target, len(data)))
        return 0 if ok else 1
    out_dir.mkdir(parents=True, exist_ok=True)
    for name, data, ext in found:
        target = out_dir / (name + ext)
        target.write_bytes(data)
        print('wrote %s bytes=%d sha256=%s' % (
            target, len(data), hashlib.sha256(data).hexdigest()))
        if sync_web:
            web_dir = ROOT / 'web' / 'assets' / 'fonts'
            web_dir.mkdir(parents=True, exist_ok=True)
            web_target = web_dir / (name + ext)
            shutil.copyfile(str(target), str(web_target))
            print('synced %s (%d bytes)' % (web_target, web_target.stat().st_size))
    return 0


def main(argv=None):
    parser = argparse.ArgumentParser(description='Extract embedded Unity Font assets (pingfang_bold).')
    parser.add_argument('--data-dir', default=str(ROOT / 'unpacked' / 'assets' / 'bin' / 'Data'))
    parser.add_argument('--cache-dir', default=str(ROOT / '_tmp' / 'reverse-kit' / 'font-cache'))
    parser.add_argument('--out-dir', default=str(ROOT / 'assets' / 'fonts'))
    parser.add_argument('--sync-web', action='store_true', help='also copy to web/assets/fonts')
    parser.add_argument('--check', action='store_true', help='verify assets/fonts matches embedded bytes')
    args = parser.parse_args(argv)
    try:
        return extract(Path(args.data_dir), Path(args.cache_dir), Path(args.out_dir), args.sync_web, args.check)
    except RuntimeError as exc:
        print('ERROR: %s' % exc, file=sys.stderr)
        return 2


if __name__ == '__main__':
    sys.exit(main())
