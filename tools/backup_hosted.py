#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Create a consistent online backup of the hosted SQLite database.

Usage:
  python tools/backup_hosted.py --db /var/lib/isekai/hosted.db --out-dir /var/backups/isekai

Uses the SQLite backup API instead of copying a live -wal/-shm pair, then runs
integrity_check / foreign_key_check and writes a SHA-256 sidecar.
"""
from __future__ import print_function

import argparse
import hashlib
import json
import os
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


def utc_stamp():
    return datetime.now(timezone.utc).strftime('%Y%m%d-%H%M%S')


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
        if not version or str(version[0]) != '6':
            raise RuntimeError('schema_version is not 6: %s' % (version,))
    finally:
        con.close()


def rotate(out_dir, prefix, keep):
    backups = sorted(out_dir.glob('%s-*.db' % prefix))
    removed = []
    for old in backups[:-keep] if keep > 0 else []:
        sidecar = Path(str(old) + '.sha256')
        try:
            old.unlink()
            removed.append(old.name)
        except OSError:
            pass
        try:
            sidecar.unlink()
        except OSError:
            pass
    return removed


def main(argv=None):
    parser = argparse.ArgumentParser(description='hosted SQLite online backup')
    parser.add_argument('--db', required=True)
    parser.add_argument('--out-dir', required=True)
    parser.add_argument('--keep', type=int, default=7, help='number of backups to keep per prefix')
    parser.add_argument('--prefix', default='hosted')
    args = parser.parse_args(argv)

    db = Path(args.db)
    out_dir = Path(args.out_dir)
    if not db.is_file():
        print(json.dumps({'ok': False, 'error': 'database not found: %s' % db}, ensure_ascii=False))
        return 2
    out_dir.mkdir(parents=True, exist_ok=True)

    name = '%s-%s.db' % (args.prefix, utc_stamp())
    final = out_dir / name
    tmp = out_dir / (name + '.tmp')
    if tmp.exists():
        tmp.unlink()

    src = sqlite3.connect('file:' + str(db) + '?mode=ro', uri=True)
    dst = sqlite3.connect(str(tmp))
    try:
        src.backup(dst)
        dst.commit()
    finally:
        dst.close()
        src.close()

    check_db(tmp)
    os.replace(str(tmp), str(final))
    digest = sha256_file(final)
    sidecar = Path(str(final) + '.sha256')
    sidecar.write_text('%s  %s\n' % (digest, final.name), encoding='utf-8')
    removed = rotate(out_dir, args.prefix, args.keep)

    print(json.dumps({
        'ok': True,
        'source': str(db),
        'backup': str(final),
        'sha256': digest,
        'bytes': final.stat().st_size,
        'removed': removed,
    }, ensure_ascii=False))
    return 0


if __name__ == '__main__':
    sys.exit(main())
