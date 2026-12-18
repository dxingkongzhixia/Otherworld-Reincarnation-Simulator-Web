#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Restore a hosted SQLite database from a verified backup.

Usage:
  # stop the API first
  python tools/restore_hosted.py --backup /var/backups/isekai/hosted-....db --db /var/lib/isekai/hosted.db --force

Verifies the optional .sha256 sidecar, integrity_check, foreign_key_check and
schema_version=5, then writes atomically and keeps a pre-restore safety copy.
"""
from __future__ import print_function

import argparse
import hashlib
import json
import os
import shutil
import sqlite3
import sys
from datetime import datetime, timezone
from pathlib import Path


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, 'rb') as fh:
        while True:
            chunk = fh.read(1024 * 1024)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest()


def check_db(path):
    con = sqlite3.connect('file:' + str(path) + '?mode=ro', uri=True)
    try:
        integrity = con.execute('PRAGMA integrity_check').fetchone()
        if not integrity or integrity[0] != 'ok':
            raise RuntimeError('integrity_check failed: %s' % (integrity,))
        fk = con.execute('PRAGMA foreign_key_check').fetchall()
        if fk:
            raise RuntimeError('foreign_key_check failed: %d rows' % len(fk))
        version = con.execute("SELECT value FROM schema_meta WHERE key='schema_version'").fetchone()
        if not version or str(version[0]) != '5':
            raise RuntimeError('schema_version is not 5: %s' % (version,))
    finally:
        con.close()


def verify_sidecar(backup):
    sidecar = Path(str(backup) + '.sha256')
    if not sidecar.is_file():
        return None
    expected = sidecar.read_text(encoding='utf-8').split()[0].strip().lower()
    actual = sha256_file(backup)
    if expected != actual:
        raise RuntimeError('sha256 mismatch: expected %s got %s' % (expected, actual))
    return actual


def main(argv=None):
    parser = argparse.ArgumentParser(description='hosted SQLite restore')
    parser.add_argument('--backup', required=True)
    parser.add_argument('--db', required=True)
    parser.add_argument('--force', action='store_true', help='required when the target exists')
    args = parser.parse_args(argv)

    backup = Path(args.backup)
    target = Path(args.db)
    if not backup.is_file():
        print(json.dumps({'ok': False, 'error': 'backup not found: %s' % backup}, ensure_ascii=False))
        return 2
    if target.exists() and not args.force:
        print(json.dumps({'ok': False, 'error': 'target exists; pass --force after stopping the API'}, ensure_ascii=False))
        return 3

    digest = verify_sidecar(backup)
    check_db(backup)

    target.parent.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime('%Y%m%d-%H%M%S')
    safety = None
    if target.exists():
        safety = Path(str(target) + '.pre-restore-' + stamp)
        shutil.copy2(str(target), str(safety))

    tmp = target.with_name(target.name + '.restore.tmp')
    shutil.copy2(str(backup), str(tmp))
    check_db(tmp)
    os.replace(str(tmp), str(target))

    for suffix in ('-wal', '-shm'):
        stale = Path(str(target) + suffix)
        try:
            stale.unlink()
        except OSError:
            pass

    print(json.dumps({
        'ok': True,
        'backup': str(backup),
        'target': str(target),
        'sha256': digest,
        'safetyCopy': str(safety) if safety else None,
    }, ensure_ascii=False))
    return 0


if __name__ == '__main__':
    sys.exit(main())
