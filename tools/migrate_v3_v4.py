#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
v3 -> v4 SQLite migration prototype.

Default mode is a dry run: build and validate a *pending* v4 database, never
touch the source. --apply creates a backup, then atomically replaces the source.

Usage:
  python tools/migrate_v3_v4.py --db _tmp/migration-v3-v4/isekai-v3.db
  python tools/migrate_v3_v4.py --db ... --out ... --json
  python tools/migrate_v3_v4.py --db ... --apply --allow-skip-invalid-run

Exit codes:
  0  dry-run validation passed, or apply succeeded
  1  validation failed / apply refused / apply verification failed
  2  argument or path error
  3  source schema unsupported or missing required table
  4  output conflict / IO error

Python 3.8 compatible; standard library only.
"""
from __future__ import print_function

import argparse
import hashlib
import json
import os
import re
import shutil
import sqlite3
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote

PROJECT_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_SCHEMA = PROJECT_ROOT / 'db' / 'schema-v4.sql'
ALLOWED_WORLDS = {'magic', 'xiuxian', 'city'}
PROFILE_ID_RE = re.compile(r'^[A-Za-z0-9._:-]+$')
GUEST_ID_RE = PROFILE_ID_RE
MAX_ID_LEN = 128


def utc_now():
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace('+00:00', 'Z')


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b''):
            h.update(chunk)
    return h.hexdigest()


def ro_connect(path):
    p = Path(path).resolve().as_posix()
    uri = 'file:' + quote(p, safe='/:') + '?mode=ro'
    con = sqlite3.connect(uri, uri=True)
    con.row_factory = sqlite3.Row
    return con


def rw_connect(path):
    con = sqlite3.connect(str(path))
    con.row_factory = sqlite3.Row
    con.execute('PRAGMA foreign_keys = ON')
    return con


def table_exists(con, name):
    row = con.execute(
        "SELECT 1 FROM sqlite_master WHERE type IN ('table','view') AND name = ?", (name,)
    ).fetchone()
    return row is not None


def table_columns(con, name):
    if not table_exists(con, name):
        return []
    return [r['name'] for r in con.execute('PRAGMA table_info(' + name + ')').fetchall()]


def require_columns(con, table, columns):
    have = set(table_columns(con, table))
    missing = [c for c in columns if c not in have]
    if missing:
        raise RuntimeError('%s missing columns: %s' % (table, ', '.join(missing)))


def row_get(row, key, default=None):
    try:
        value = row[key]
    except (IndexError, KeyError):
        return default
    return default if value is None else value


def json_text(value, default, warnings, label):
    if value is None or value == '':
        return default
    try:
        json.loads(value)
        return value
    except Exception:
        warnings.append({'code': 'INVALID_JSON', 'message': '%s is not valid JSON; using %s' % (label, default)})
        return default


def safe_profile_id(slot):
    name = str(row_get(slot, 'name', 'main'))
    candidate = 'local:' + name
    if len(candidate) <= MAX_ID_LEN and PROFILE_ID_RE.match(candidate):
        return candidate
    return 'local:slot-%s' % row_get(slot, 'id', 'main')


def safe_guest_id(slot):
    slot_id = row_get(slot, 'id', None)
    if slot_id is None:
        return 'local-guest:main'
    return 'local-guest:%s' % slot_id


def count_rows(con, table):
    if not table_exists(con, table):
        return 0
    return con.execute('SELECT count(*) FROM ' + table).fetchone()[0]


def sum_un_experience(con):
    if not table_exists(con, 'player_state'):
        return 0
    return con.execute('SELECT coalesce(sum(un_experience), 0) FROM player_state').fetchone()[0]


class AlreadyMigrated(Exception):
    pass


def build_pending(source, pending, schema_path, force, warnings):
    now = utc_now()
    schema_bytes = schema_path.read_bytes()
    checksum = hashlib.sha256(schema_bytes).hexdigest()
    source_hash = sha256_file(source)

    src = ro_connect(source)
    try:
        version_row = None
        if table_exists(src, 'schema_meta'):
            version_row = src.execute("SELECT value FROM schema_meta WHERE key = 'schema_version'").fetchone()
        source_version = version_row['value'] if version_row else None
        if source_version == '4':
            raise AlreadyMigrated()
        if source_version != '3':
            raise RuntimeError('unsupported source schema_version=%r (expected 3)' % source_version)

        if pending.exists():
            if not force:
                raise IOError('pending already exists: %s (use --force to replace)' % pending)
            pending.unlink()
        pending.parent.mkdir(parents=True, exist_ok=True)

        require_columns(src, 'slots', ['id', 'name', 'created_at', 'updated_at'])
        require_columns(src, 'player_state', [
            'slot_id', 'level', 'un_experience', 'use_progress_exp', 'attribute',
            'reset_unmber', 'power_att', 'wisdom_att', 'physique_att', 'family_att',
            'gift_talents', 'gifts_today', 'gift_day', 'updated_at',
        ])
        require_columns(src, 'lives', ['id', 'slot_id', 'world', 'seed', 'root_id', 'years',
                                       'events_played', 'reason', 'exp_gain', 'attrs_json',
                                       'talents_json', 'created_at'])
        require_columns(src, 'life_events', ['id', 'life_id', 'seq', 'year', 'event_id', 'content'])

        slots = src.execute('SELECT * FROM slots ORDER BY id').fetchall()
        if not slots:
            warnings.append({'code': 'NO_SLOTS', 'message': 'v3 has no slots; creating local:main'})
            slots = [{'id': None, 'name': 'main', 'created_at': now, 'updated_at': now}]

        dst = rw_connect(pending)
        try:
            dst.executescript(schema_bytes.decode('utf-8'))
            dst.execute('PRAGMA user_version = 4')

            slot_to_profile = {}
            for slot in slots:
                slot_id = row_get(slot, 'id', None)
                profile_id = safe_profile_id(slot)
                guest_id = safe_guest_id(slot)
                if len(profile_id) > MAX_ID_LEN or not PROFILE_ID_RE.match(profile_id):
                    raise RuntimeError('invalid profile_id: %s' % profile_id)
                if len(guest_id) > MAX_ID_LEN or not GUEST_ID_RE.match(guest_id):
                    raise RuntimeError('invalid guest_id: %s' % guest_id)
                slot_to_profile[slot_id] = profile_id

                dst.execute(
                    'INSERT INTO profiles(id, account_id, guest_id, kind, display_name, revision, created_at, updated_at) '
                    'VALUES (?, NULL, ?, ?, ?, 0, ?, ?)',
                    (
                        profile_id, guest_id, 'local-guest', str(row_get(slot, 'name', 'main')),
                        str(row_get(slot, 'created_at', now)), str(row_get(slot, 'updated_at', now)),
                    ),
                )

                state = None
                if table_exists(src, 'player_state') and slot_id is not None:
                    state = src.execute('SELECT * FROM player_state WHERE slot_id = ?', (slot_id,)).fetchone()
                if state is None:
                    warnings.append({
                        'code': 'MISSING_PLAYER_STATE',
                        'message': '%s has no player_state; using v1 defaults 8/0/8/4' % profile_id,
                    })
                    dst.execute(
                        'INSERT INTO profile_state(profile_id, level, un_experience, use_progress_exp, attribute, '
                        'reset_unmber, power_att, wisdom_att, physique_att, family_att, gift_talents, gifts_today, '
                        'gift_day, un_used_time, play_event_number, local_award_number, award_frequency, updated_at) '
                        'VALUES (?, 0, 0, 0, 0, 1, 8, 0, 8, 4, 0, 0, \'\', \'\', 0, 0, 0, ?)',
                        (profile_id, now),
                    )
                else:
                    dst.execute(
                        'INSERT INTO profile_state(profile_id, level, un_experience, use_progress_exp, attribute, '
                        'reset_unmber, power_att, wisdom_att, physique_att, family_att, gift_talents, gifts_today, '
                        'gift_day, un_used_time, play_event_number, local_award_number, award_frequency, updated_at) '
                        'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, ?)',
                        (
                            profile_id,
                            row_get(state, 'level', 0), row_get(state, 'un_experience', 0),
                            row_get(state, 'use_progress_exp', 0), row_get(state, 'attribute', 0),
                            row_get(state, 'reset_unmber', 1), row_get(state, 'power_att', 8),
                            row_get(state, 'wisdom_att', 0), row_get(state, 'physique_att', 8),
                            row_get(state, 'family_att', 4), row_get(state, 'gift_talents', 0),
                            row_get(state, 'gifts_today', 0), str(row_get(state, 'gift_day', '')),
                            str(row_get(state, 'un_used_time', '')),
                            str(row_get(state, 'updated_at', now)),
                        ),
                    )

                if table_exists(src, 'bond_roles') and slot_id is not None:
                    for role in src.execute('SELECT * FROM bond_roles WHERE slot_id = ? ORDER BY role_id', (slot_id,)).fetchall():
                        dst.execute(
                            'INSERT INTO bond_roles(profile_id, role_id, name, rank, level, exp, gift_max, gift_number) '
                            'VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
                            (
                                profile_id, row_get(role, 'role_id', 0), str(row_get(role, 'name', '')),
                                str(row_get(role, 'rank', '')), row_get(role, 'level', 0),
                                row_get(role, 'exp', 0), row_get(role, 'gift_max', 10),
                                row_get(role, 'gift_number', 5),
                            ),
                        )

                if table_exists(src, 'used_codes') and slot_id is not None:
                    for code in src.execute('SELECT * FROM used_codes WHERE slot_id = ? ORDER BY code', (slot_id,)).fetchall():
                        dst.execute(
                            'INSERT INTO used_codes(profile_id, code, redeemed_at) VALUES (?, ?, ?)',
                            (profile_id, str(row_get(code, 'code', '')), str(row_get(code, 'redeemed_at', now))),
                        )

                if table_exists(src, 'run_save') and slot_id is not None:
                    run = src.execute('SELECT * FROM run_save WHERE slot_id = ?', (slot_id,)).fetchone()
                    if run is not None:
                        world = str(row_get(run, 'world', ''))
                        if world not in ALLOWED_WORLDS:
                            warnings.append({
                                'code': 'INVALID_ACTIVE_RUN',
                                'blocking_for_apply': True,
                                'message': '%s run_save.world=%r is not magic/xiuxian/city; skipped' % (profile_id, world),
                            })
                        else:
                            dst.execute(
                                'INSERT INTO active_runs(profile_id, version, world, root_id, seed, event_id, year, ended, '
                                'str, wit, physique, fam, phy, lick, agi, charm, site, profession, '
                                'talent_ids_json, consumed_json, history_json, events_played, award_rain_id, updated_at) '
                                'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)',
                                (
                                    profile_id, row_get(run, 'version', 1), world,
                                    str(row_get(run, 'root_id', '')) if row_get(run, 'root_id', None) is not None else None,
                                    row_get(run, 'seed', None),
                                    str(row_get(run, 'event_id', '')) if row_get(run, 'event_id', None) is not None else None,
                                    row_get(run, 'year', 0), row_get(run, 'ended', 0),
                                    row_get(run, 'str', 0), row_get(run, 'wit', 0), row_get(run, 'physique', 0),
                                    row_get(run, 'fam', 0), row_get(run, 'phy', 0), row_get(run, 'lick', 0),
                                    row_get(run, 'agi', 0), row_get(run, 'charm', 0), row_get(run, 'site', 0),
                                    row_get(run, 'profession', 0),
                                    json_text(row_get(run, 'talent_ids', '[]'), '[]', warnings, profile_id + '.talent_ids'),
                                    json_text(row_get(run, 'consumed', '[]'), '[]', warnings, profile_id + '.consumed'),
                                    json_text(row_get(run, 'history_json', '[]'), '[]', warnings, profile_id + '.history_json'),
                                    row_get(run, 'events_played', 0), str(row_get(run, 'updated_at', now)),
                                ),
                            )

                if table_exists(src, 'lives') and slot_id is not None:
                    lives = src.execute('SELECT * FROM lives WHERE slot_id = ? ORDER BY id', (slot_id,)).fetchall()
                    for life in lives:
                        life_id = str(row_get(life, 'id', ''))
                        dst.execute(
                            'INSERT INTO lives(id, profile_id, world, seed, root_id, years, events_played, reason, '
                            'exp_gain, attrs_json, talents_json, award_rain_id, created_at) '
                            'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)',
                            (
                                life_id, profile_id, str(row_get(life, 'world', 'magic')),
                                row_get(life, 'seed', None),
                                str(row_get(life, 'root_id', '')) if row_get(life, 'root_id', None) is not None else None,
                                row_get(life, 'years', 0), row_get(life, 'events_played', 0),
                                str(row_get(life, 'reason', '')), row_get(life, 'exp_gain', 0),
                                json_text(row_get(life, 'attrs_json', '{}'), '{}', warnings, 'life %s attrs_json' % life_id),
                                json_text(row_get(life, 'talents_json', '[]'), '[]', warnings, 'life %s talents_json' % life_id),
                                str(row_get(life, 'created_at', now)),
                            ),
                        )
                        if table_exists(src, 'life_events'):
                            events = src.execute(
                                'SELECT * FROM life_events WHERE life_id = ? ORDER BY seq', (row_get(life, 'id', 0),)
                            ).fetchall()
                            for event in events:
                                dst.execute(
                                    'INSERT INTO life_events(profile_id, life_id, seq, year, event_id, content, delta) '
                                    'VALUES (?, ?, ?, ?, ?, ?, \'\')',
                                    (
                                        profile_id, life_id, row_get(event, 'seq', 0),
                                        row_get(event, 'year', None),
                                        str(row_get(event, 'event_id', '')) if row_get(event, 'event_id', None) is not None else None,
                                        str(row_get(event, 'content', '')),
                                    ),
                                )

                dst.execute(
                    'UPDATE profiles SET revision = 1, updated_at = ? WHERE id = ?',
                    (now, profile_id),
                )
                dst.execute(
                    'INSERT INTO save_revisions(profile_id, revision, reason, snapshot_hash, source, created_at) '
                    'VALUES (?, 1, ?, ?, ?, ?)',
                    (profile_id, 'migrate-v3-v4', source_hash, 'import', now),
                )

            dst.execute('INSERT OR REPLACE INTO schema_meta(key, value) VALUES (?, ?)', ('schema_version', '4'))
            dst.execute('INSERT OR REPLACE INTO schema_meta(key, value) VALUES (?, ?)', ('store_kind', 'local'))
            dst.execute('INSERT OR REPLACE INTO schema_meta(key, value) VALUES (?, ?)', ('created_at', now))
            dst.execute('INSERT OR REPLACE INTO schema_meta(key, value) VALUES (?, ?)', ('updated_at', now))
            dst.execute('INSERT OR REPLACE INTO schema_meta(key, value) VALUES (?, ?)', ('migrated_from_sha256', source_hash))
            dst.execute(
                'INSERT OR REPLACE INTO schema_migrations(version, name, checksum, applied_at) VALUES (4, ?, ?, ?)',
                ('v3-to-v4', checksum, now),
            )
            dst.commit()
        finally:
            dst.close()
    finally:
        src.close()

    return source_hash


def validate(source, pending, warnings):
    errors = []
    src = ro_connect(source)
    dst = ro_connect(pending)
    try:
        # Integrity and foreign keys on the pending database.
        integrity = dst.execute('PRAGMA integrity_check').fetchone()[0]
        if integrity != 'ok':
            errors.append({'code': 'INTEGRITY_CHECK', 'message': 'pending integrity_check=%s' % integrity})
        fk = dst.execute('PRAGMA foreign_key_check').fetchall()
        if fk:
            errors.append({'code': 'FOREIGN_KEY_CHECK', 'message': 'pending has %d FK violations' % len(fk)})

        version = dst.execute("SELECT value FROM schema_meta WHERE key = 'schema_version'").fetchone()
        if not version or version['value'] != '4':
            errors.append({'code': 'SCHEMA_VERSION', 'message': 'pending schema_version is not 4'})

        source_counts = {
            'slots': count_rows(src, 'slots'),
            'player_state': count_rows(src, 'player_state'),
            'bond_roles': count_rows(src, 'bond_roles'),
            'used_codes': count_rows(src, 'used_codes'),
            'run_save': count_rows(src, 'run_save'),
            'lives': count_rows(src, 'lives'),
            'life_events': count_rows(src, 'life_events'),
            'un_experience_sum': sum_un_experience(src),
        }
        pending_counts = {
            'profiles': count_rows(dst, 'profiles'),
            'profile_state': count_rows(dst, 'profile_state'),
            'bond_roles': count_rows(dst, 'bond_roles'),
            'used_codes': count_rows(dst, 'used_codes'),
            'active_runs': count_rows(dst, 'active_runs'),
            'lives': count_rows(dst, 'lives'),
            'life_events': count_rows(dst, 'life_events'),
            'award_rains': count_rows(dst, 'award_rains'),
            'award_balls': count_rows(dst, 'award_balls'),
            'plugin_state': count_rows(dst, 'plugin_state'),
            'un_experience_sum': dst.execute('SELECT coalesce(sum(un_experience), 0) FROM profile_state').fetchone()[0],
        }

        expected_profiles = max(source_counts['slots'], 1)
        checks = [
            ('profiles', pending_counts['profiles'], expected_profiles),
            ('profile_state', pending_counts['profile_state'], expected_profiles),
            ('bond_roles', pending_counts['bond_roles'], source_counts['bond_roles']),
            ('used_codes', pending_counts['used_codes'], source_counts['used_codes']),
            ('lives', pending_counts['lives'], source_counts['lives']),
            ('life_events', pending_counts['life_events'], source_counts['life_events']),
            ('un_experience_sum', pending_counts['un_experience_sum'], source_counts['un_experience_sum']),
        ]
        for name, actual, expected in checks:
            if actual != expected:
                errors.append({
                    'code': 'COUNT_MISMATCH',
                    'message': '%s: pending=%s expected=%s' % (name, actual, expected),
                })
        if pending_counts['active_runs'] > source_counts['run_save']:
            errors.append({'code': 'ACTIVE_RUN_COUNT', 'message': 'active_runs exceeds v3 run_save rows'})

        # IDs and relations.
        for row in dst.execute('SELECT id, guest_id FROM profiles ORDER BY id').fetchall():
            pid = row['id']
            gid = row['guest_id']
            if not pid or len(pid) > MAX_ID_LEN or not PROFILE_ID_RE.match(pid):
                errors.append({'code': 'PROFILE_ID', 'message': 'invalid profile id: %r' % pid})
            if not gid or len(gid) > MAX_ID_LEN or not GUEST_ID_RE.match(gid):
                errors.append({'code': 'GUEST_ID', 'message': 'invalid guest id: %r' % gid})
        duplicates = dst.execute(
            'SELECT guest_id, count(*) c FROM profiles GROUP BY guest_id HAVING c > 1'
        ).fetchall()
        if duplicates:
            errors.append({'code': 'GUEST_ID_DUPLICATE', 'message': 'duplicate guest_id values'})

        bad_events = dst.execute(
            'SELECT e.life_id, e.profile_id, l.profile_id AS life_profile '
            'FROM life_events e JOIN lives l ON l.id = e.life_id '
            'WHERE e.profile_id != l.profile_id LIMIT 10'
        ).fetchall()
        if bad_events:
            errors.append({'code': 'LIFE_EVENT_PROFILE', 'message': 'life_events.profile_id != lives.profile_id'})

        # seq must be unique and continuous 0..n-1 per life.
        for life in dst.execute('SELECT id FROM lives').fetchall():
            seqs = [r['seq'] for r in dst.execute(
                'SELECT seq FROM life_events WHERE life_id = ? ORDER BY seq', (life['id'],)
            ).fetchall()]
            if seqs and seqs != list(range(len(seqs))):
                errors.append({
                    'code': 'EVENT_SEQ',
                    'message': 'life %s seq is not continuous: %r' % (life['id'], seqs),
                })

        # old columns must not leak into v4
        if 'currency' in table_columns(dst, 'profile_state'):
            errors.append({'code': 'CURRENCY_COLUMN', 'message': 'profile_state must not contain currency'})
        if 'reset_date' in table_columns(dst, 'profile_state'):
            errors.append({'code': 'RESET_DATE_COLUMN', 'message': 'profile_state must not contain reset_date'})
        if 'profile_id' not in table_columns(dst, 'life_events'):
            errors.append({'code': 'LIFE_EVENT_PROFILE_COLUMN', 'message': 'life_events.profile_id missing'})

        return {
            'ok': not errors,
            'errors': errors,
            'source_counts': source_counts,
            'pending_counts': pending_counts,
        }
    finally:
        src.close()
        dst.close()


def apply_pending(source, pending, backup):
    source = Path(source)
    pending = Path(pending)
    backup = Path(backup)
    if backup.exists():
        backup = backup.with_name(backup.stem + '-%d' % int(time.time()) + backup.suffix)
    shutil.copy2(str(source), str(backup))
    os.replace(str(pending), str(source))
    # Verify the replaced database is openable and healthy.
    con = ro_connect(source)
    try:
        integrity = con.execute('PRAGMA integrity_check').fetchone()[0]
        version = con.execute("SELECT value FROM schema_meta WHERE key = 'schema_version'").fetchone()
        ok = integrity == 'ok' and version and version['value'] == '4'
    finally:
        con.close()
    if not ok:
        os.replace(str(backup), str(source))
        raise RuntimeError('post-apply verification failed; restored backup %s' % backup)
    return backup


def parse_args(argv):
    parser = argparse.ArgumentParser(description='v3 -> v4 SQLite migration prototype (dry-run by default)')
    parser.add_argument('--db', required=True, help='source v3 SQLite database')
    parser.add_argument('--out', default=None, help='pending v4 database path (default: <db>.v4.pending.db)')
    parser.add_argument('--schema', default=str(DEFAULT_SCHEMA), help='v4 schema DDL (default: db/schema-v4.sql)')
    parser.add_argument('--apply', action='store_true', help='backup and atomically replace --db with pending')
    parser.add_argument('--allow-skip-invalid-run', action='store_true',
                        help='allow apply when a v3 run_save has empty/unknown world and was skipped')
    parser.add_argument('--force', action='store_true', help='replace an existing pending database')
    parser.add_argument('--keep-pending', action='store_true', help='keep pending on validation failure')
    parser.add_argument('--json', action='store_true', help='print JSON only')
    return parser.parse_args(argv)


def main(argv=None):
    args = parse_args(argv or sys.argv[1:])
    source = Path(args.db)
    schema = Path(args.schema)
    pending = Path(args.out) if args.out else source.with_name(source.stem + '.v4.pending.db')
    warnings = []
    started = utc_now()
    report = {
        'ok': False,
        'dryRun': not args.apply,
        'source': str(source),
        'pending': str(pending),
        'schema': str(schema),
        'startedAt': started,
        'warnings': warnings,
        'errors': [],
    }

    if not source.exists():
        report['errors'].append({'code': 'SOURCE_MISSING', 'message': 'source database not found: %s' % source})
        return finish(report, args.json, 2)
    if not schema.exists():
        report['errors'].append({'code': 'SCHEMA_MISSING', 'message': 'schema file not found: %s' % schema})
        return finish(report, args.json, 2)

    try:
        source_hash = build_pending(source, pending, schema, args.force or args.apply, warnings)
        report['sourceSha256'] = source_hash
        report['pendingSha256'] = sha256_file(pending)
        validation = validate(source, pending, warnings)
        report.update(validation)
        report['warnings'] = warnings
        blocking = [w for w in warnings if w.get('blocking_for_apply')]
        report['applyReady'] = bool(validation['ok'] and (args.allow_skip_invalid_run or not blocking))
        if not validation['ok']:
            if not args.keep_pending:
                try:
                    pending.unlink()
                except OSError:
                    pass
            return finish(report, args.json, 1)
        if args.apply:
            if blocking and not args.allow_skip_invalid_run:
                report['ok'] = False
                report['errors'].append({
                    'code': 'APPLY_BLOCKED',
                    'message': 'invalid active run skipped; rerun with --allow-skip-invalid-run to apply',
                })
                if not args.keep_pending:
                    try:
                        pending.unlink()
                    except OSError:
                        pass
                return finish(report, args.json, 1)
            backup = source.with_name(source.name + '.v3-backup-' + started.replace(':', '-'))
            report['backup'] = str(apply_pending(source, pending, backup))
            report['applied'] = True
            report['sourceSha256After'] = sha256_file(source)
        report['ok'] = True
        report['finishedAt'] = utc_now()
        return finish(report, args.json, 0)
    except AlreadyMigrated:
        report['ok'] = True
        report['alreadyMigrated'] = True
        report['applyReady'] = True
        report['finishedAt'] = utc_now()
        return finish(report, args.json, 0)
    except RuntimeError as e:
        report['ok'] = False
        report['errors'].append({'code': 'MIGRATION_ERROR', 'message': str(e)})
        if not args.keep_pending:
            try:
                pending.unlink()
            except OSError:
                pass
        return finish(report, args.json, 3)
    except (IOError, OSError, sqlite3.Error) as e:
        report['ok'] = False
        report['errors'].append({'code': 'IO_ERROR', 'message': str(e)})
        return finish(report, args.json, 4)


def finish(report, as_json, code):
    report.setdefault('finishedAt', utc_now())
    if as_json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        print('v3 -> v4 migration: %s' % ('PASS' if report.get('ok') else 'FAIL'))
        print('  source: %s' % report.get('source'))
        print('  pending: %s' % report.get('pending'))
        if report.get('dryRun'):
            print('  mode: dry-run (source untouched)')
        if report.get('applied'):
            print('  applied: yes')
            print('  backup: %s' % report.get('backup'))
        if report.get('source_counts'):
            print('  source counts: %s' % json.dumps(report['source_counts'], ensure_ascii=False))
        if report.get('pending_counts'):
            print('  pending counts: %s' % json.dumps(report['pending_counts'], ensure_ascii=False))
        if report.get('applyReady') is not None:
            print('  apply-ready: %s' % report.get('applyReady'))
        for warning in report.get('warnings', []):
            print('  [WARN] %s: %s' % (warning.get('code'), warning.get('message')))
        for error in report.get('errors', []):
            print('  [FAIL] %s: %s' % (error.get('code'), error.get('message')))
    return code


if __name__ == '__main__':
    sys.exit(main())
