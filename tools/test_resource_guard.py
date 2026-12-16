#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Regression test for repo_guard.py and restore_assets.py."""
from __future__ import print_function

import hashlib
import http.server
import json
import os
import shutil
import socket
import subprocess
import sys
import threading
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TMP = ROOT / '_tmp' / 'resource-guard'


def sha(path):
    h = hashlib.sha256()
    with open(str(path), 'rb') as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b''):
            h.update(chunk)
    return h.hexdigest()


def run(args, cwd=ROOT):
    proc = subprocess.run([sys.executable] + args, cwd=str(cwd), capture_output=True, text=True)
    payload = None
    if proc.stdout.strip():
        try:
            payload = json.loads(proc.stdout.strip().splitlines()[-1])
        except Exception:
            payload = None
    return proc.returncode, payload, proc.stdout, proc.stderr


def free_port():
    sock = socket.socket()
    sock.bind(('127.0.0.1', 0))
    port = sock.getsockname()[1]
    sock.close()
    return port


def main():
    if TMP.exists():
        shutil.rmtree(str(TMP))
    TMP.mkdir(parents=True)

    allowed = TMP / 'allowed.txt'
    allowed.write_text('web/index.html\nweb/app.js\ntools/check.mjs\nreversekit/README.md\nweb/data/magic.js\ndata/event.json\n', encoding='utf-8')
    code, result, out, err = run(['tools/repo_guard.py', '--paths-file', str(allowed), '--json'])
    assert code == 0, (out, err)
    assert result['ok'] is True and not result['violations']

    forbidden = TMP / 'forbidden.txt'
    forbidden.write_text('web/index.html\nsource/game.apk\nunpacked/assets/bin/Data\nweb/data/spine.js\nweb/assets/audio/a.wav\ndocs/shots/a.png\n', encoding='utf-8')
    code, result, out, err = run(['tools/repo_guard.py', '--paths-file', str(forbidden), '--json'])
    assert code != 0, (out, err)
    assert result['ok'] is False
    assert set(result['violations']) == {
        'source/game.apk', 'unpacked/assets/bin/Data', 'web/data/spine.js',
        'web/assets/audio/a.wav', 'docs/shots/a.png',
    }

    code, result, out, err = run(['tools/restore_assets.py', '--verify', '--json'])
    if code == 0:
        assert result['ok'] is True
    else:
        # Open-source checkouts intentionally do not include web/assets/spine.
        assert result.get('mode') == 'verify' and result.get('missing')

    # Relay mirror restore into a temp root.
    relay_root = TMP / 'relay-root'
    relay_root.mkdir()
    source_file = relay_root / 'web' / 'assets' / 'demo.png'
    source_file.parent.mkdir(parents=True)
    source_file.write_bytes(b'isekai-demo')
    file_hash = sha(source_file)
    unicode_name = '健康游戏文案.png'
    unicode_file = relay_root / 'web' / 'assets' / unicode_name
    unicode_file.write_bytes(b'isekai-zh')
    unicode_hash = sha(unicode_file)
    manifest = {
        'format': 'isekai-resource-manifest',
        'version': 1,
        'files': [
            {'path': 'web/assets/demo.png', 'bytes': 11, 'sha256': file_hash, 'source': 'apk:textures:demo.png'},
            {'path': 'web/assets/' + unicode_name, 'bytes': 9, 'sha256': unicode_hash, 'source': 'apk:textures:' + unicode_name},
        ],
    }
    manifest_path = relay_root / 'manifest.json'
    manifest_path.write_text(json.dumps(manifest), encoding='utf-8')
    target_root = TMP / 'target-root'
    target_root.mkdir()
    target_manifest = target_root / 'manifest.json'
    target_manifest.write_text(json.dumps(manifest), encoding='utf-8')

    port = free_port()
    handler = lambda *a, **kw: http.server.SimpleHTTPRequestHandler(*a, directory=str(relay_root), **kw)
    server = http.server.ThreadingHTTPServer(('127.0.0.1', port), handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        code, result, out, err = run([
            'tools/restore_assets.py', '--root', str(target_root), '--manifest', str(target_manifest),
            '--relay-base', 'http://127.0.0.1:%d' % port, '--json',
        ])
        assert code == 0, (out, err)
        restored = target_root / 'web/assets/demo.png'
        assert restored.is_file() and restored.read_bytes() == b'isekai-demo'
        assert sha(restored) == file_hash
        restored_unicode = target_root / 'web/assets' / unicode_name
        assert restored_unicode.is_file() and restored_unicode.read_bytes() == b'isekai-zh'
        assert sha(restored_unicode) == unicode_hash

        auto_root = TMP / 'auto-root'
        auto_root.mkdir()
        auto_manifest = auto_root / 'manifest.json'
        auto_manifest.write_text(json.dumps(manifest), encoding='utf-8')
        code, result, out, err = run([
            'tools/restore_assets.py', '--root', str(auto_root), '--manifest', str(auto_manifest),
            '--auto', '--relay-base', 'http://127.0.0.1:%d' % port, '--json',
        ])
        assert code == 0, (out, err)
        assert result['mode'] == 'relay', result
        assert (auto_root / 'web/assets/demo.png').read_bytes() == b'isekai-demo'
        assert (auto_root / 'web/assets' / unicode_name).read_bytes() == b'isekai-zh'

        local_root = TMP / 'local-root'
        (local_root / 'web/assets').mkdir(parents=True)
        (local_root / 'web/assets/demo.png').write_bytes(b'isekai-demo')
        (local_root / 'web/assets' / unicode_name).write_bytes(b'isekai-zh')
        local_manifest = local_root / 'manifest.json'
        local_manifest.write_text(json.dumps(manifest), encoding='utf-8')
        code, result, out, err = run([
            'tools/restore_assets.py', '--root', str(local_root), '--manifest', str(local_manifest),
            '--auto', '--relay-base', 'http://127.0.0.1:1', '--json',
        ])
        assert code == 0, (out, err)
        assert result['mode'] == 'local', result
        assert (local_root / 'web/assets/demo.png').read_bytes() == b'isekai-demo'

        server_root = TMP / 'server-root'
        server_root.mkdir()
        server_manifest = server_root / 'manifest.json'
        server_manifest.write_text(json.dumps(manifest), encoding='utf-8')
        code, result, out, err = run([
            'tools/restore_assets.py', '--root', str(server_root), '--manifest', str(server_manifest),
            '--auto', '--server', '--relay-base', 'http://127.0.0.1:%d' % port, '--json',
        ])
        assert code == 0, (out, err)
        assert result['mode'] == 'fallback', result
        assert not (server_root / 'web/assets/demo.png').exists()

        dead_root = TMP / 'dead-root'
        dead_root.mkdir()
        dead_manifest = dead_root / 'manifest.json'
        dead_manifest.write_text(json.dumps(manifest), encoding='utf-8')
        code, result, out, err = run([
            'tools/restore_assets.py', '--root', str(dead_root), '--manifest', str(dead_manifest),
            '--auto', '--relay-base', 'http://127.0.0.1:1', '--json',
        ])
        assert code == 0, (out, err)
        assert result['mode'] == 'fallback', result
    finally:
        server.shutdown()

    # APK dry-run only when a source APK is present.
    apks = sorted((ROOT / 'source').glob('*.apk'))
    if apks:
        code, result, out, err = run(['tools/restore_assets.py', '--from-apk', '--dry-run', '--json'])
        assert code == 0, (out, err)
        assert result['ok'] is True and result['mode'] == 'apk'
        assert 'tools/extract_font.py' in out, 'APK dry-run must extract embedded Font assets'

    print('RESOURCE GUARD TEST PASS')


if __name__ == '__main__':
    main()
