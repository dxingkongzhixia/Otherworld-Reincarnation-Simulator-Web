#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Standalone regression test for tools/migrate_v3_v4.py (Python 3.8 compatible)."""
from __future__ import print_function

import hashlib
import json
import os
import shutil
import sqlite3
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TOOL = ROOT / 'tools' / 'migrate_v3_v4.py'
SCHEMA_V3 = ROOT / 'db' / 'schema.sql'
SCHEMA_V4 = ROOT / 'db' / 'schema-v4.sql'
TMP_ROOT = ROOT / '_tmp'

failures = []


def check(name, condition, detail=''):
    if condition:
        print('PASS %s' % name)
    else:
        print('FAIL %s %s' % (name, detail))
        failures.append(name)


def sha(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b''):
            h.update(chunk)
    return h.hexdigest()


def make_v3(path, bad_seq=False, edge=True):
    con = sqlite3.connect(str(path))
    with open(str(SCHEMA_V3), 'r', encoding='utf-8') as f:
        con.executescript(f.read())
    now = '2026-12-14T00:00:00Z'
    con.execute("INSERT INTO slots(id,name,created_at,updated_at) VALUES (1,'main',?,?)", (now, now))
    con.execute("INSERT INTO player_state(slot_id,level,un_experience,updated_at) VALUES (1,2,100,?)", (now,))
    con.execute("INSERT INTO bond_roles(slot_id,role_id,name,rank,level,exp,gift_max) VALUES (1,0,'白洛竹','SR',2,40,10)")
    con.execute("""INSERT INTO run_save(slot_id,version,world,root_id,seed,event_id,year,ended,str,wit,physique,fam,phy,lick,agi,charm,site,profession,talent_ids,consumed,events_played,history_json,updated_at)
      VALUES (1,1,'magic',1000001,42,1000042,5,0,9,4,9,2,3,1,2,3,0,0,'[89]','["1000001"]',12,'[]',?)""", (now,))
    con.execute("INSERT INTO lives(id,slot_id,world,seed,root_id,years,events_played,reason,exp_gain,attrs_json,talents_json,created_at) VALUES (1,1,'magic',1,1000001,20,2,'寿终',50,'{}','[]',?)", (now,))
    con.execute("INSERT INTO life_events(life_id,seq,year,event_id,content) VALUES (1,0,0,1000001,'开始')")
    con.execute("INSERT INTO life_events(life_id,seq,year,event_id,content) VALUES (1,1,1,1000002,'结束')")
    if edge:
        con.execute("INSERT INTO slots(id,name,created_at,updated_at) VALUES (2,'second slot',?,?)", (now, now))
        con.execute("INSERT INTO used_codes(slot_id,code,redeemed_at) VALUES (2,'test',?)", (now,))
        con.execute("""INSERT INTO run_save(slot_id,version,world,root_id,seed,event_id,year,ended,updated_at)
          VALUES (2,1,'',NULL,NULL,NULL,0,0,?)""", (now,))
        con.execute("INSERT INTO lives(id,slot_id,world,seed,root_id,years,events_played,reason,exp_gain,attrs_json,talents_json,created_at) VALUES (2,2,'xiuxian',2,2000001,30,1,'寿终',10,'{}','[]',?)", (now,))
        con.execute("INSERT INTO life_events(life_id,seq,year,event_id,content) VALUES (2,0,0,2000001,'开始')")
    if bad_seq:
        con.execute("UPDATE life_events SET seq=2 WHERE life_id=1 AND seq=1")
    con.commit()
    con.close()


def run_tool(args):
    proc = subprocess.run(
        [sys.executable, str(TOOL)] + args + ['--json'],
        cwd=str(ROOT), stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, timeout=60
    )
    try:
        report = json.loads(proc.stdout)
    except Exception:
        report = {'parseError': proc.stdout, 'stderr': proc.stderr}
    return proc.returncode, report


def db_scalar(path, sql):
    con = sqlite3.connect(str(path))
    try:
        row = con.execute(sql).fetchone()
        return row[0] if row else None
    finally:
        con.close()


def main():
    TMP_ROOT.mkdir(exist_ok=True)
    work = Path(tempfile.mkdtemp(prefix='migration-test-', dir=str(TMP_ROOT)))
    try:
        src = work / 'v3.db'
        make_v3(src)
        before = sha(src)
        pending = work / 'v4.pending.db'
        code, report = run_tool(['--db', str(src), '--out', str(pending)])
        check('dry-run exit 0', code == 0, str(report))
        check('dry-run ok', report.get('ok') is True, str(report))
        check('dry-run applyReady false for blocking warning', report.get('applyReady') is False, str(report))
        check('dry-run source unchanged', sha(src) == before)
        check('dry-run pending exists', pending.exists())
        check('dry-run schema_version 4', db_scalar(pending, "SELECT value FROM schema_meta WHERE key='schema_version'") == '4')
        check('dry-run profiles 2', db_scalar(pending, 'SELECT count(*) FROM profiles') == 2)
        check('dry-run profile_state 2', db_scalar(pending, 'SELECT count(*) FROM profile_state') == 2)
        check('dry-run active_runs 1', db_scalar(pending, 'SELECT count(*) FROM active_runs') == 1)
        check('dry-run life_events 3', db_scalar(pending, 'SELECT count(*) FROM life_events') == 3)
        check('dry-run guest_id', db_scalar(pending, "SELECT guest_id FROM profiles WHERE id='local:slot-2'") == 'local-guest:2')
        check('dry-run life_events profile_id', db_scalar(pending, "SELECT count(*) FROM life_events e JOIN lives l ON l.id=e.life_id WHERE e.profile_id != l.profile_id") == 0)
        check('dry-run integrity', db_scalar(pending, 'PRAGMA integrity_check') == 'ok')
        check('dry-run fk empty', db_scalar(pending, 'SELECT count(*) FROM pragma_foreign_key_check') == 0)

        # Good-only fixture should be apply-ready without opt-in.
        good = work / 'v3-good.db'
        make_v3(good, edge=False)
        good_before = sha(good)
        good_pending = work / 'good.pending.db'
        code, report = run_tool(['--db', str(good), '--out', str(good_pending)])
        check('good dry-run exit 0', code == 0, str(report))
        check('good dry-run applyReady', report.get('applyReady') is True, str(report))
        check('good dry-run source unchanged', sha(good) == good_before)

        # Apply without allowing the invalid active run must be refused.
        code, report = run_tool(['--db', str(src), '--out', str(pending), '--apply'])
        check('apply blocked exit 1', code == 1, str(report))
        check('apply blocked ok false', report.get('ok') is False, str(report))
        check('apply blocked code', any(e.get('code') == 'APPLY_BLOCKED' for e in report.get('errors', [])), str(report))
        check('apply blocked source unchanged', sha(src) == before)
        check('apply blocked pending removed', not pending.exists())

        # Apply with the explicit opt-in.
        code, report = run_tool(['--db', str(src), '--out', str(pending), '--apply', '--allow-skip-invalid-run'])
        check('apply exit 0', code == 0, str(report))
        check('apply applied', report.get('applied') is True, str(report))
        check('apply backup exists', Path(report.get('backup', '')).exists())
        check('applied schema_version 4', db_scalar(src, "SELECT value FROM schema_meta WHERE key='schema_version'") == '4')
        check('applied integrity', db_scalar(src, 'PRAGMA integrity_check') == 'ok')
        check('applied active_runs 1', db_scalar(src, 'SELECT count(*) FROM active_runs') == 1)

        # Idempotence: already v4 returns success without changes.
        applied_hash = sha(src)
        code, report = run_tool(['--db', str(src), '--out', str(work / 'again.pending.db')])
        check('already migrated exit 0', code == 0, str(report))
        check('already migrated flag', report.get('alreadyMigrated') is True, str(report))
        check('already migrated unchanged', sha(src) == applied_hash)

        # Validation failure: gap in life_events seq, pending deleted, source unchanged.
        bad = work / 'v3-badseq.db'
        make_v3(bad, bad_seq=True)
        bad_before = sha(bad)
        bad_pending = work / 'bad.pending.db'
        code, report = run_tool(['--db', str(bad), '--out', str(bad_pending)])
        check('badseq exit 1', code == 1, str(report))
        check('badseq EVENT_SEQ', any(e.get('code') == 'EVENT_SEQ' for e in report.get('errors', [])), str(report))
        check('badseq source unchanged', sha(bad) == bad_before)
        check('badseq pending removed', not bad_pending.exists())
    finally:
        shutil.rmtree(str(work), ignore_errors=True)

    if failures:
        print('\nMIGRATION TEST FAIL (%d)' % len(failures))
        return 1
    print('\nMIGRATION TEST PASS')
    return 0


if __name__ == '__main__':
    sys.exit(main())
