#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Regression test for tools/backup_hosted.py and tools/restore_hosted.py."""
from __future__ import print_function

import hashlib
import json
import os
import shutil
import sqlite3
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TMP = ROOT / '_tmp' / 'backup-test'


def sha(path):
    h = hashlib.sha256()
    with open(str(path), 'rb') as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b''):
            h.update(chunk)
    return h.hexdigest()


def make_db(path):
    con = sqlite3.connect(str(path))
    try:
        con.executescript((ROOT / 'db' / 'schema-v6.sql').read_text(encoding='utf-8'))
        con.execute("INSERT INTO schema_meta(key, value) VALUES ('schema_version', '6')")
        con.execute("INSERT INTO schema_meta(key, value) VALUES ('store_kind', 'hosted')")
        con.execute(
            'INSERT INTO profiles(id, guest_id, kind, display_name, revision, created_at, updated_at) '
            "VALUES ('profile_test', 'guest_test', 'bound-account', 'tester', 1, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')"
        )
        import json
        state = {
            'profile': {
                'level': 3, 'unExperience': 123, 'resetUnmber': 1,
                'powerAtt': 8, 'wisdomAtt': 0, 'physiqueAtt': 8, 'familyAtt': 4,
                'usedCodes': ['SEED'],
            },
            'activeRun': None, 'awardRain': None, 'pluginState': {},
        }
        con.execute(
            'INSERT INTO save_state(profile_id, data_json, updated_at) VALUES (?, ?, ?)',
            ('profile_test', json.dumps(state, separators=(',', ':')), '2026-01-01T00:00:00Z'),
        )
        con.commit()
    finally:
        con.close()


def run(args):
    proc = subprocess.run([sys.executable] + args, cwd=str(ROOT), capture_output=True, text=True)
    payload = None
    if proc.stdout.strip():
        try:
            payload = json.loads(proc.stdout.strip().splitlines()[-1])
        except Exception:
            payload = None
    return proc.returncode, payload, proc.stdout, proc.stderr


def main():
    if TMP.exists():
        shutil.rmtree(str(TMP))
    TMP.mkdir(parents=True)
    db = TMP / 'hosted.db'
    out = TMP / 'backups'
    make_db(db)
    source_hash = sha(db)

    code, report, stdout, stderr = run([
        'tools/backup_hosted.py', '--db', str(db), '--out-dir', str(out), '--keep', '2',
    ])
    assert code == 0, (stdout, stderr)
    assert report and report['ok'] is True
    backup = Path(report['backup'])
    assert backup.is_file()
    assert Path(str(backup) + '.sha256').is_file()
    assert report['sha256'] == sha(backup)
    assert sha(db) == source_hash, 'backup must not modify the source database'

    con = sqlite3.connect(str(db))
    con.execute("UPDATE save_state SET data_json = '{}' WHERE profile_id = 'profile_test'")
    con.commit()
    con.close()

    code, report, stdout, stderr = run([
        'tools/restore_hosted.py', '--backup', str(backup), '--db', str(db), '--force',
    ])
    assert code == 0, (stdout, stderr)
    assert report and report['ok'] is True
    safety = report.get('safetyCopy')
    assert safety and Path(safety).is_file()

    con = sqlite3.connect(str(db))
    data = json.loads(con.execute("SELECT data_json FROM save_state WHERE profile_id = 'profile_test'").fetchone()[0])
    level = data['profile']['level']
    exp = data['profile']['unExperience']
    codes = data['profile']['usedCodes']
    integrity = con.execute('PRAGMA integrity_check').fetchone()[0]
    con.close()
    assert (level, exp) == (3, 123), (level, exp)
    assert codes == ['SEED'], codes
    assert integrity == 'ok'

    # Existing target without --force must be refused and left untouched.
    before = sha(db)
    code, report, stdout, stderr = run([
        'tools/restore_hosted.py', '--backup', str(backup), '--db', str(db),
    ])
    assert code == 3, (code, stdout, stderr)
    assert sha(db) == before

    # Tampered backup with the original sidecar must be rejected.
    tampered = TMP / 'tampered.db'
    shutil.copy2(str(backup), str(tampered))
    shutil.copy2(str(backup) + '.sha256', str(tampered) + '.sha256')
    con = sqlite3.connect(str(tampered))
    con.execute("UPDATE save_state SET data_json = '{}' WHERE profile_id = 'profile_test'")
    con.commit()
    con.close()
    code, report, stdout, stderr = run([
        'tools/restore_hosted.py', '--backup', str(tampered), '--db', str(TMP / 'must-not-exist.db'),
    ])
    assert code != 0, (code, stdout, stderr)
    assert not (TMP / 'must-not-exist.db').exists()

    print('BACKUP RESTORE TEST PASS')


if __name__ == '__main__':
    main()
