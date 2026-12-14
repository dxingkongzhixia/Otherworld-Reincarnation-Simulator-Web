#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""APK inspection / safe unpack wrapper for reverse-kit.

  python reverse-kit/commands/unpack-apk.py --info --json
  python reverse-kit/commands/unpack-apk.py --out _tmp/reverse-kit/unpacked --force

Never writes into source/. Refuses non-empty output without --force.
"""
from __future__ import print_function

import argparse
import hashlib
import json
import shutil
import sys
import zipfile
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
REQUIRED = [
    'lib/arm64-v8a/libil2cpp.so',
    'assets/bin/Data/Managed/Metadata/global-metadata.dat',
    'assets/bin/Data',
]


def sha256_file(path):
    h = hashlib.sha256()
    with open(str(path), 'rb') as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b''):
            h.update(chunk)
    return h.hexdigest()


def find_apk():
    apks = sorted((ROOT / 'source').glob('*.apk'))
    return apks[0] if apks else None


def info(apk):
    with zipfile.ZipFile(str(apk)) as zf:
        names = zf.namelist()
        data = [n for n in names if n.startswith('assets/bin/Data/') and not n.endswith('/')]
        required = {name: any(n == name or n.startswith(name + '/') for n in names) for name in REQUIRED}
        total = sum(zf.getinfo(n).file_size for n in names)
    return {
        'ok': all(required.values()),
        'source': {
            'path': str(apk.relative_to(ROOT)).replace('\\', '/'),
            'sha256': sha256_file(apk),
            'bytes': apk.stat().st_size,
        },
        'entries': len(names),
        'uncompressedBytes': total,
        'dataFiles': len(data),
        'required': required,
        'at': datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace('+00:00', 'Z'),
    }


def unpack(apk, out, force):
    out = out.resolve()
    if str(out).startswith(str((ROOT / 'source').resolve())):
        raise RuntimeError('refusing to write inside source/')
    if out.exists() and any(out.iterdir()) and not force:
        raise RuntimeError('output directory is not empty; pass --force: %s' % out)
    if out.exists() and force:
        shutil.rmtree(str(out))
    out.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(str(apk)) as zf:
        zf.extractall(str(out))
        names = zf.namelist()
        required = {name: any(n == name or n.startswith(name + '/') for n in names) for name in REQUIRED}
        key_hashes = {}
        for name in REQUIRED:
            p = out / name
            if p.is_file():
                key_hashes[name] = {'bytes': p.stat().st_size, 'sha256': sha256_file(p)}
    manifest = {
        'format': 'isekai-reverse-kit-unpack',
        'version': 1,
        'source': {'path': str(apk.relative_to(ROOT)).replace('\\', '/'), 'sha256': sha256_file(apk), 'bytes': apk.stat().st_size},
        'out': str(out),
        'entries': len(names),
        'required': required,
        'keyFiles': key_hashes,
    }
    (out / 'unpack-manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding='utf-8')
    return manifest


def main(argv=None):
    parser = argparse.ArgumentParser(description='inspect or unpack the source APK')
    parser.add_argument('--apk')
    parser.add_argument('--info', action='store_true')
    parser.add_argument('--out')
    parser.add_argument('--force', action='store_true')
    parser.add_argument('--json', action='store_true')
    args = parser.parse_args(argv)

    apk = Path(args.apk) if args.apk else find_apk()
    if not apk or not apk.is_file():
        print(json.dumps({'ok': False, 'error': 'source APK not found'}, ensure_ascii=False))
        return 2
    try:
        if args.info or not args.out:
            result = info(apk)
        else:
            result = unpack(apk, Path(args.out), args.force)
        if args.json:
            print(json.dumps(result, ensure_ascii=False))
        else:
            print(json.dumps(result, ensure_ascii=False, indent=2))
        return 0 if result.get('ok', True) else 1
    except Exception as exc:
        print(json.dumps({'ok': False, 'error': str(exc)}, ensure_ascii=False))
        return 1


if __name__ == '__main__':
    sys.exit(main())
