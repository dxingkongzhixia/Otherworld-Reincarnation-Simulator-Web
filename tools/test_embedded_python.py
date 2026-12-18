#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Verify the bundled Windows/Linux Python runtime archives and launchers.

Fast gate test: hashes match runtime-manifest.json, archives contain Python +
sqlite3 + argon2-cffi, the first-run launcher extraction works on the current
platform, and the extracted interpreter can import sqlite3/argon2.
"""
from __future__ import print_function

import hashlib
import json
import os
import shutil
import subprocess
import sys
import tarfile
import tempfile
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def sha256_file(path):
    h = hashlib.sha256()
    with open(str(path), 'rb') as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b''):
            h.update(chunk)
    return h.hexdigest()


def check(cond, label):
    if not cond:
        raise AssertionError(label)
    print('  OK   ' + label)


def main():
    manifest = json.loads((ROOT / 'vendor' / 'python' / 'runtime-manifest.json').read_text(encoding='utf-8'))
    check(manifest.get('format') == 'isekai-embedded-python', 'manifest format')
    runtimes = manifest.get('runtimes') or {}
    for platform in ('win-x64', 'linux-x64'):
        entry = runtimes.get(platform)
        check(bool(entry), platform + ' entry present')
        archive = ROOT / entry['archive']
        check(archive.is_file(), platform + ' archive exists')
        check(archive.stat().st_size == entry['bytes'], platform + ' archive size matches manifest')
        check(sha256_file(archive) == entry['sha256'], platform + ' archive sha256 matches manifest')
        check(entry['id'].startswith(platform + '-'), platform + ' runtime id prefix')
        print('PASS %s runtime %s (%d bytes)' % (platform, entry['pythonVersion'], entry['bytes']))

    # Windows archive contents
    win = runtimes['win-x64']
    with zipfile.ZipFile(str(ROOT / win['archive'])) as z:
        names = set(z.namelist())
        check('python.exe' in names, 'win archive has python.exe')
        check('_sqlite3.pyd' in names and 'sqlite3.dll' in names, 'win archive has sqlite3')
        check('Lib/site-packages/argon2/__init__.py' in names, 'win archive has argon2-cffi')
        check(any(n.startswith('Lib/site-packages/_cffi_backend') for n in names), 'win archive has cffi backend')
        pth = z.read('python312._pth').decode('utf-8')
        check('Lib\\site-packages' in pth and 'import site' in pth, 'win _pth includes bundled site-packages')
    print('PASS windows-x64 archive contents')

    # Linux archive contents
    linux = runtimes['linux-x64']
    with tarfile.open(str(ROOT / linux['archive']), 'r:gz') as t:
        members = t.getmembers()
        by_name = dict((m.name, m) for m in members)
        check('bin/python3.12' in by_name and by_name['bin/python3.12'].isfile(), 'linux archive has bin/python3.12')
        check('bin/python3' in by_name and by_name['bin/python3'].issym(), 'linux archive keeps bin/python3 symlink')
        check('lib/python3.12/sqlite3/__init__.py' in by_name, 'linux archive has sqlite3')
        check('lib/python3.12/site-packages/argon2/__init__.py' in by_name, 'linux archive has argon2-cffi')
        check(any(n.startswith('lib/python3.12/site-packages/_argon2_cffi_bindings/_ffi') and n.endswith('.so') for n in by_name),
              'linux archive has argon2 native binding')
        check(any(n.startswith('lib/python3.12/site-packages/_cffi_backend') and n.endswith('.so') for n in by_name),
              'linux archive has cffi backend')
    print('PASS linux-x64 archive contents')

    # Launcher scripts reference the manifest archive/id/hash.
    bat = (ROOT / 'start-local.bat').read_text(encoding='utf-8')
    sh_local = (ROOT / 'start-local.sh').read_text(encoding='utf-8')
    sh_hosted = (ROOT / 'deploy' / 'run-hosted.sh').read_text(encoding='utf-8')
    ps1 = (ROOT / 'tools' / 'embedded-python.ps1').read_text(encoding='utf-8')
    sh_emb = (ROOT / 'tools' / 'embedded-python.sh').read_text(encoding='utf-8')
    check('embedded-python.ps1' in bat and 'tools\\serve.py' in bat, 'start-local.bat prefers system Python then embedded runtime')
    check('sqlite3' in bat and 'ISEKAI_FORCE_EMBEDDED_PYTHON' in bat, 'start-local.bat probes sqlite3 + force hook')
    check('embedded-python.sh' in sh_local and 'tools/serve.py' in sh_local, 'start-local.sh prefers system Python then embedded runtime')
    check('sqlite3' in sh_local and 'Darwin' in sh_local, 'start-local.sh probes sqlite3 + gives macOS guidance')
    check('run-hosted.sh' in (ROOT / 'deploy' / 'isekai-api.service').read_text(encoding='utf-8'),
          'systemd unit uses deploy/run-hosted.sh')
    check('embedded-python.sh' in sh_hosted and 'server/api_v1.py' in sh_hosted, 'hosted launcher uses embedded runtime fallback')
    check(linux['id'] in sh_emb and linux['sha256'] in sh_emb, 'embedded-python.sh pins manifest id + sha256')
    check('ISEKAI_RUNTIME_ROOT' in sh_emb and 'ISEKAI_RUNTIME_ROOT' in ps1, 'embedded runtime scripts document ISEKAI_RUNTIME_ROOT fallback guidance')
    check('runtime-manifest.json' in ps1, 'embedded-python.ps1 reads runtime-manifest.json')
    workflow = (ROOT / '.github' / 'workflows' / 'ci.yml').read_text(encoding='utf-8')
    check('embedded-python-windows' in workflow and 'windows-latest' in workflow and 'test_embedded_python.py' in workflow,
          'CI includes a Windows job that actually runs the embedded runtime test')
    print('PASS launcher scripts')

    tmp_root = ROOT / '_tmp'
    tmp_root.mkdir(parents=True, exist_ok=True)
    tmp = Path(tempfile.mkdtemp(prefix='isekai-embedded-python-', dir=str(tmp_root)))
    try:
        if sys.platform == 'win32':
            env = dict(os.environ)
            env['ISEKAI_RUNTIME_ROOT'] = str(tmp)
            proc = subprocess.run(
                ['powershell', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File',
                 str(ROOT / 'tools' / 'embedded-python.ps1'), '-Platform', 'win-x64', '-PrintPath'],
                cwd=str(ROOT), env=env, capture_output=True, text=True, encoding='utf-8', errors='replace')
            check(proc.returncode == 0, 'embedded-python.ps1 exits 0: ' + (proc.stderr or '')[:300])
            py = proc.stdout.strip().splitlines()[-1].strip()
            check(os.path.isfile(py), 'embedded-python.ps1 printed existing python.exe: ' + py)
            marker = Path(py).parent / '.runtime-id'
            check(marker.is_file() and marker.read_text(encoding='utf-8').strip() == win['id'],
                  'win runtime marker matches manifest id')
            run = subprocess.run(
                [py, '-c', 'import sys, sqlite3, argon2, importlib.metadata as m; print(sys.version.split()[0], sqlite3.sqlite_version, m.version("argon2-cffi"))'],
                cwd=str(ROOT), capture_output=True, text=True, encoding='utf-8', errors='replace')
            check(run.returncode == 0 and run.stdout.strip().startswith('3.12.10 '),
                  'bundled win python imports sqlite3 + argon2: ' + run.stdout.strip() + ' ' + (run.stderr or '')[:200])
            # Second call must reuse the extracted runtime (same marker/path).
            proc2 = subprocess.run(
                ['powershell', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File',
                 str(ROOT / 'tools' / 'embedded-python.ps1'), '-Platform', 'win-x64', '-PrintPath'],
                cwd=str(ROOT), env=env, capture_output=True, text=True, encoding='utf-8', errors='replace')
            check(proc2.returncode == 0 and proc2.stdout.strip().splitlines()[-1].strip() == py,
                  'second embedded-python.ps1 call reuses extracted runtime')
            bat_env = dict(env)
            bat_env['ISEKAI_FORCE_EMBEDDED_PYTHON'] = '1'
            bat_run = subprocess.run(['cmd', '/c', str(ROOT / 'start-local.bat'), '--help'],
                                     cwd=str(ROOT), env=bat_env, capture_output=True)
            bat_out = (bat_run.stdout or b'') + (bat_run.stderr or b'')
            check(bat_run.returncode == 0 and b'usage: serve.py' in bat_out,
                  'start-local.bat forced embedded path reaches serve.py --help: ' + bat_out[-240:].decode('gbk', 'replace'))
            print('PASS windows-x64 embedded runtime extraction + imports')
        elif sys.platform.startswith('linux'):
            env = dict(os.environ)
            env['ISEKAI_RUNTIME_ROOT'] = str(tmp)
            proc = subprocess.run(['sh', str(ROOT / 'tools' / 'embedded-python.sh'), 'linux-x64'],
                                  cwd=str(ROOT), env=env, capture_output=True, text=True, encoding='utf-8', errors='replace')
            check(proc.returncode == 0, 'embedded-python.sh exits 0: ' + (proc.stderr or '')[:300])
            py = proc.stdout.strip().splitlines()[-1].strip()
            check(os.path.isfile(py) and os.access(py, os.X_OK), 'embedded-python.sh printed executable python3: ' + py)
            marker = Path(py).parent.parent / '.runtime-id'
            check(marker.is_file() and marker.read_text(encoding='utf-8').strip() == linux['id'],
                  'linux runtime marker matches manifest id')
            run = subprocess.run(
                [py, '-c', 'import sys, sqlite3, argon2, importlib.metadata as m; print(sys.version.split()[0], sqlite3.sqlite_version, m.version("argon2-cffi"))'],
                cwd=str(ROOT), env=env, capture_output=True, text=True, encoding='utf-8', errors='replace')
            check(run.returncode == 0 and run.stdout.strip().startswith('3.12.16 '),
                  'bundled linux python imports sqlite3 + argon2: ' + run.stdout.strip() + ' ' + (run.stderr or '')[:200])
            proc2 = subprocess.run(['sh', str(ROOT / 'tools' / 'embedded-python.sh'), 'linux-x64'],
                                   cwd=str(ROOT), env=env, capture_output=True, text=True, encoding='utf-8', errors='replace')
            check(proc2.returncode == 0 and proc2.stdout.strip().splitlines()[-1].strip() == py,
                  'second embedded-python.sh call reuses extracted runtime')
            print('PASS linux-x64 embedded runtime extraction + imports')
        else:
            print('SKIP current-platform extraction (not win32/linux): ' + sys.platform)
    finally:
        shutil.rmtree(str(tmp), ignore_errors=True)

    print('EMBEDDED PYTHON TEST PASS')


if __name__ == '__main__':
    main()
