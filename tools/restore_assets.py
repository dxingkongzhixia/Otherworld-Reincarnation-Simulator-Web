#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Restore non-committed game resources from an APK build or a relay mirror.

Manifest is committed; resource bytes are not. Modes:
  python tools/restore_assets.py --verify
  python tools/restore_assets.py --from-apk
  python tools/restore_assets.py --relay-base https://relay.example/isekai
  python tools/restore_assets.py --write-manifest
"""
from __future__ import print_function

import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = ROOT / 'resource-manifest.json'


def now():
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace('+00:00', 'Z')


def sha256_file(path):
    h = hashlib.sha256()
    with open(str(path), 'rb') as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b''):
            h.update(chunk)
    return h.hexdigest()


def infer_source(rel):
    if rel.startswith('web/data/'):
        name = Path(rel).name
        if name in ('magic.js', 'xiuxian.js', 'talents.js'):
            return 'generated:build_web_data'
        if name == 'meta-data.js':
            return 'generated:build_web_meta'
        if name == 'spine.js':
            return 'generated:build_web_spine'
    if rel.startswith('web/assets/audio/'):
        return 'generated:build_web_audio'
    if rel.startswith('web/assets/spine/'):
        return 'generated:build_web_spine'
    if rel.startswith('web/assets/fonts/'):
        return 'apk:fonts:' + Path(rel).name
    if rel.startswith('web/assets/ai-hq/'):
        # Local AI-upscaled variants (relay-only; optional, CSS falls back to apk textures).
        return 'generated:ai-hq-upscale'
    if rel.startswith('web/assets/l159/'):
        # Exported separately from 1.5.9; the standard APK restore does not recreate this set.
        return 'apk:1.5.9:l159'
    if rel.startswith('web/assets/'):
        return 'apk:textures:' + Path(rel).name
    return 'generated:unknown'


def build_manifest(root):
    files = []
    for base in ('web/data', 'web/assets'):
        directory = root / base
        if not directory.is_dir():
            continue
        for path in sorted(directory.rglob('*')):
            if not path.is_file():
                continue
            rel = str(path.relative_to(root)).replace('\\', '/')
            if rel.startswith('web/data/') and rel not in ('web/data/spine.js', 'web/data/spine.json'):
                # Event/talent/meta text is player-provided and allowed in the repo.
                continue
            item = {
                'path': rel,
                'bytes': path.stat().st_size,
                'sha256': sha256_file(path),
                'source': infer_source(rel),
            }
            if item['source'].startswith('apk:textures:'):
                item['apkSource'] = 'assets/textures/' + Path(rel).name
            elif item['source'].startswith('apk:fonts:'):
                # extract_font.py 将 Font 内嵌数据写到 assets/fonts/<name>.ttf，再复制到 web/assets/fonts/。
                item['apkSource'] = 'assets/fonts/' + Path(rel).name
            files.append(item)
    return {
        'format': 'isekai-resource-manifest',
        'version': 1,
        'generatedAt': now(),
        'relay': {
            'baseUrl': '',
            'note': 'Set --relay-base to a mirror that serves the same relative paths with matching SHA-256.',
        },
        'files': files,
    }


def safe_target(root, rel):
    target = (root / rel).resolve()
    try:
        target.relative_to(root.resolve())
    except ValueError:
        raise RuntimeError('path escapes root: ' + rel)
    return target


def verify(root, manifest):
    missing = []
    mismatch = []
    for item in manifest.get('files') or []:
        target = safe_target(root, item['path'])
        if not target.is_file():
            missing.append(item['path'])
        elif item.get('sha256') and sha256_file(target) != item['sha256']:
            mismatch.append(item['path'])
    return {'ok': not missing and not mismatch, 'missing': missing, 'mismatch': mismatch}


def download(url, target):
    target.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix=target.name + '.', suffix='.tmp', dir=str(target.parent))
    os.close(fd)
    try:
        req = urllib.request.Request(url, headers={'User-Agent': 'isekai-restore/1'})
        with urllib.request.urlopen(req, timeout=60) as response, open(tmp, 'wb') as fh:
            shutil.copyfileobj(response, fh)
        return Path(tmp)
    except Exception:
        try: os.unlink(tmp)
        except OSError: pass
        raise


def relay_restore(root, manifest, base, force):
    results = []
    for item in manifest.get('files') or []:
        target = safe_target(root, item['path'])
        if target.is_file() and not force:
            if not item.get('sha256') or sha256_file(target) == item['sha256']:
                continue
            raise RuntimeError('hash mismatch (use --force): ' + item['path'])
        # Resource paths include UTF-8 names such as 健康游戏文案.png; URLLib needs a
        # percent-encoded path or it raises UnicodeEncodeError before the request.
        url = base.rstrip('/') + '/' + urllib.parse.quote(item['path'], safe='/')
        tmp = download(url, target)
        actual = sha256_file(tmp)
        if item.get('sha256') and actual != item['sha256']:
            os.unlink(str(tmp))
            raise RuntimeError('relay hash mismatch: %s expected %s got %s' % (item['path'], item['sha256'], actual))
        os.replace(str(tmp), str(target))
        results.append(item['path'])
    return {'ok': True, 'downloaded': results}


def run(cmd, root, dry_run=False):
    if dry_run:
        print('DRY-RUN: ' + ' '.join(cmd))
        return
    proc = subprocess.run(cmd, cwd=str(root))
    if proc.returncode != 0:
        raise RuntimeError('command failed: ' + ' '.join(cmd))


def apk_restore(root, manifest, apk, dry_run, skip_unpack):
    py = sys.executable
    data_dir = root / 'unpacked' / 'assets' / 'bin' / 'Data'
    if not skip_unpack and not data_dir.is_dir():
        run([py, 'reverse-kit/commands/unpack-apk.py', '--apk', str(apk), '--out', 'unpacked', '--force'], root, dry_run)
    commands = [
        [py, 'tools/extract_json.py', 'unpacked/assets/bin/Data', 'data'],
        [py, 'tools/unity_export.py', 'unpacked/assets/bin/Data', 'assets/textures', '.', 'texture'],
        [py, 'tools/unity_export.py', 'unpacked/assets/bin/Data', 'assets/audio', '.', 'audio'],
        [py, 'tools/unity_export.py', 'unpacked/assets/bin/Data', 'assets/textassets', '.', 'text'],
        [py, 'tools/extract_font.py', '--data-dir', 'unpacked/assets/bin/Data', '--cache-dir', '_tmp/reverse-kit/font-cache', '--out-dir', 'assets/fonts'],
        [py, 'tools/build_web_data.py', 'data', 'web/data'],
        [py, 'tools/build_web_meta.py', 'assets/textassets', 'web/data'],
        [py, 'tools/build_web_spine.py', 'assets/textassets', 'assets/textures', 'web'],
        [py, 'tools/build_web_audio.py', 'assets/audio', 'web/assets/audio'],
    ]
    for cmd in commands:
        run(cmd, root, dry_run)
    if not dry_run:
        for item in manifest.get('files') or []:
            if not item.get('apkSource'):
                continue
            src = root / item['apkSource']
            target = safe_target(root, item['path'])
            if not src.is_file():
                raise RuntimeError('missing APK resource: ' + item['apkSource'])
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(str(src), str(target))
    return {'ok': True, 'mode': 'apk', 'apk': str(apk)}


def auto_restore(root, manifest, relay_base, apk, server_mode):
    current = verify(root, manifest)
    if current['ok']:
        return {'ok': True, 'mode': 'local', 'missing': [], 'mismatch': []}

    if server_mode:
        return {
            'ok': True,
            'mode': 'fallback',
            'reason': 'server mode: same-origin assets missing; use procedural fallback',
            'missing': current['missing'],
            'mismatch': current['mismatch'],
        }

    reasons = []
    if relay_base:
        try:
            result = relay_restore(root, manifest, relay_base, False)
            current = verify(root, manifest)
            if current['ok']:
                return {'ok': True, 'mode': 'relay', 'downloaded': result.get('downloaded', [])}
            reasons.append('relay verify failed: missing=%s mismatch=%s' % (current['missing'], current['mismatch']))
        except Exception as exc:
            reasons.append('relay failed: ' + str(exc))

    if apk and Path(apk).is_file():
        try:
            apk_restore(root, manifest, Path(apk), False, False)
            current = verify(root, manifest)
            if current['ok']:
                return {'ok': True, 'mode': 'apk', 'apk': str(apk)}
            reasons.append('apk verify failed: missing=%s mismatch=%s' % (current['missing'], current['mismatch']))
        except Exception as exc:
            reasons.append('apk failed: ' + str(exc))
    else:
        reasons.append('apk not available')

    return {
        'ok': True,
        'mode': 'fallback',
        'reason': '; '.join(reasons),
        'missing': current['missing'],
        'mismatch': current['mismatch'],
    }


def main(argv=None):
    parser = argparse.ArgumentParser(description='restore non-committed game resources')
    parser.add_argument('--root', default=str(ROOT))
    parser.add_argument('--manifest', default=str(MANIFEST))
    parser.add_argument('--verify', action='store_true')
    parser.add_argument('--write-manifest', action='store_true')
    parser.add_argument('--auto', action='store_true', help='local -> relay -> APK -> fallback')
    parser.add_argument('--server', action='store_true', help='server mode: never use relay/APK, fall back if missing')
    parser.add_argument('--relay-base')
    parser.add_argument('--from-apk', action='store_true')
    parser.add_argument('--apk')
    parser.add_argument('--skip-unpack', action='store_true')
    parser.add_argument('--force', action='store_true')
    parser.add_argument('--dry-run', action='store_true')
    parser.add_argument('--json', action='store_true')
    args = parser.parse_args(argv)

    root = Path(args.root)
    manifest_path = Path(args.manifest)
    try:
        if args.write_manifest:
            data = build_manifest(root)
            manifest_path.parent.mkdir(parents=True, exist_ok=True)
            manifest_path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding='utf-8')
            result = {'ok': True, 'mode': 'write-manifest', 'manifest': str(manifest_path), 'files': len(data['files'])}
        else:
            manifest = json.loads(manifest_path.read_text(encoding='utf-8'))
            if args.auto:
                apk = Path(args.apk) if args.apk else None
                if not apk:
                    apks = sorted((root / 'source').glob('*.apk'))
                    apk = apks[0] if apks else None
                result = auto_restore(root, manifest, args.relay_base, apk, args.server)
            elif args.verify:
                result = verify(root, manifest)
                result['mode'] = 'verify'
            elif args.relay_base:
                result = relay_restore(root, manifest, args.relay_base, args.force)
                result['mode'] = 'relay'
            elif args.from_apk:
                apk = Path(args.apk) if args.apk else None
                if not apk:
                    apks = sorted((root / 'source').glob('*.apk'))
                    apk = apks[0] if apks else None
                if not apk or not apk.is_file():
                    raise RuntimeError('source APK not found; pass --apk')
                result = apk_restore(root, manifest, apk, args.dry_run, args.skip_unpack)
            else:
                raise RuntimeError('choose --verify, --write-manifest, --relay-base or --from-apk')
    except Exception as exc:
        result = {'ok': False, 'error': str(exc), 'mode': 'error'}
        print(json.dumps(result, ensure_ascii=False) if args.json else 'restore_assets: ERROR ' + str(exc))
        return 1

    if args.json:
        print(json.dumps(result, ensure_ascii=False))
    else:
        print('restore_assets: %s' % ('PASS' if result.get('ok') else 'FAIL'))
        if result.get('mode'):
            print('mode: ' + result['mode'])
        if result.get('reason'):
            print('reason: ' + result['reason'])
        if result.get('missing'):
            print('missing: ' + ', '.join(result['missing']))
        if result.get('mismatch'):
            print('mismatch: ' + ', '.join(result['mismatch']))
        if result.get('downloaded'):
            print('downloaded: %d files' % len(result['downloaded']))
    return 0 if result.get('ok') else 1


if __name__ == '__main__':
    sys.exit(main())
