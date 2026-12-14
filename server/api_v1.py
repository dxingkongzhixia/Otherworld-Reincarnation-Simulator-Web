#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
P6 hosted API v1 prototype (guest binding + profile/run/life/award/reward/plugin).

Single-instance SQLite, Bearer tokens, Argon2id. Not a production deployment.
This server does not touch the v1 game save or tools/serve.py.

Usage:
  pip install -r server/requirements.txt
  python server/api_v1.py --db _tmp/api-v1/api.db --port 8896
"""
from __future__ import print_function

import argparse
import hashlib
import json
import os
import secrets
import sqlite3
import sys
import tempfile
import threading
import time
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

PROJECT_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PROJECT_ROOT / 'tools'))
from store_server import Store, StoreError, q1, q, now, parse_json, text_of, to_int  # noqa: E402

try:
    from argon2 import PasswordHasher
    from argon2.exceptions import VerifyMismatchError
except ImportError:  # pragma: no cover - environment guard
    PasswordHasher = None
    VerifyMismatchError = Exception

AUTH_SCHEMA = """
CREATE TABLE IF NOT EXISTS auth_sessions (
  session_id         TEXT PRIMARY KEY,
  account_id         TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  profile_id         TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  access_hash        TEXT NOT NULL UNIQUE,
  refresh_hash       TEXT UNIQUE,
  created_at         TEXT NOT NULL,
  last_seen_at       TEXT NOT NULL,
  expires_at         TEXT NOT NULL,
  refresh_expires_at TEXT,
  revoked_at         TEXT
);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_account ON auth_sessions(account_id);
CREATE TABLE IF NOT EXISTS request_replays (
  account_id    TEXT NOT NULL,
  request_id    TEXT NOT NULL,
  method        TEXT NOT NULL,
  path          TEXT NOT NULL,
  status        INTEGER NOT NULL,
  response_json TEXT NOT NULL,
  created_at    TEXT NOT NULL,
  PRIMARY KEY (account_id, request_id, method, path)
);
CREATE TABLE IF NOT EXISTS import_tokens (
  token           TEXT PRIMARY KEY,
  account_id      TEXT NOT NULL,
  profile_id      TEXT NOT NULL,
  file_path       TEXT NOT NULL,
  file_hash       TEXT NOT NULL,
  source_revision INTEGER NOT NULL,
  created_at      TEXT NOT NULL,
  expires_at      TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS auth_audit (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  at          TEXT NOT NULL,
  event       TEXT NOT NULL,
  ok          INTEGER NOT NULL,
  account_id  TEXT,
  session_id  TEXT,
  ip          TEXT,
  user_agent  TEXT,
  detail_json TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS idx_auth_audit_at ON auth_audit(at DESC);
"""

PASSWORDER = None


def password_hasher():
    global PASSWORDER
    if PasswordHasher is None:
        raise StoreError('SERVER_UNAVAILABLE', 'argon2-cffi is required (pip install -r server/requirements.txt)', 503)
    if PASSWORDER is None:
        PASSWORDER = PasswordHasher(time_cost=3, memory_cost=65536, parallelism=1, hash_len=32, salt_len=16)
    return PASSWORDER


def iso_plus(**kwargs):
    return (datetime.now(timezone.utc) + timedelta(**kwargs)).replace(microsecond=0).isoformat().replace('+00:00', 'Z')


def token_hash(token):
    return hashlib.sha256((token or '').encode('utf-8')).hexdigest()


def new_token(nbytes=32):
    return secrets.token_urlsafe(nbytes)


def new_id(prefix):
    return prefix + secrets.token_hex(8)


def require_fields(body, fields):
    for key in fields:
        if key not in body or body[key] in (None, ''):
            raise StoreError('VALIDATION_FAILED', 'missing field: %s' % key, 400)


def table_columns(con, table):
    return [r[1] for r in con.execute('PRAGMA table_info(' + table + ')').fetchall()]


def copy_profile_rows(src, dst, table, src_profile, dst_profile):
    cols = table_columns(src, table)
    rows = src.execute('SELECT * FROM ' + table + ' WHERE profile_id = ?', (src_profile,)).fetchall()
    placeholders = ','.join(['?'] * len(cols))
    sql = 'INSERT INTO ' + table + '(' + ','.join(cols) + ') VALUES (' + placeholders + ')'
    for row in rows:
        values = [dst_profile if c == 'profile_id' else row[c] for c in cols]
        dst.execute(sql, values)
    return len(rows)


class Api(object):
    def __init__(self, db_path, allow_origins='*'):
        self.db_path = str(db_path)
        self.codes = self.load_codes()
        self.allow_origins = [x.strip() for x in str(allow_origins or '*').split(',') if x.strip()]
        self.rate = {}
        self.rate_lock = threading.Lock()

    def cors_origin(self, origin):
        if '*' in self.allow_origins:
            return '*'
        if origin and origin in self.allow_origins:
            return origin
        return None

    def rate_allow(self, bucket, key, limit, window_seconds):
        ts = time.time()
        with self.rate_lock:
            bucket_key = (bucket, key)
            items = [t for t in self.rate.get(bucket_key, []) if ts - t < window_seconds]
            if len(items) >= limit:
                self.rate[bucket_key] = items
                return False
            items.append(ts)
            self.rate[bucket_key] = items
            return True

    def audit(self, event, audit=None, detail=None, ok=True, account_id=None, session_id=None):
        audit = audit or {}
        con = self.connect()
        try:
            con.execute(
                'INSERT INTO auth_audit(at, event, ok, account_id, session_id, ip, user_agent, detail_json) '
                'VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
                (now(), event, 1 if ok else 0, account_id, session_id,
                 audit.get('ip'), audit.get('userAgent'),
                 json.dumps(detail or {}, ensure_ascii=False, sort_keys=True)),
            )
            con.commit()
        except Exception:
            try:
                con.rollback()
            except Exception:
                pass
        finally:
            con.close()

    def connect(self):
        con = sqlite3.connect(self.db_path)
        con.row_factory = sqlite3.Row
        con.execute('PRAGMA foreign_keys = ON')
        con.execute('PRAGMA busy_timeout = 5000')
        return con

    def init_db(self):
        path = Path(self.db_path)
        path.parent.mkdir(parents=True, exist_ok=True)
        con = self.connect()
        try:
            has_meta = q1(con, "SELECT 1 FROM sqlite_master WHERE type='table' AND name='schema_meta'")
            if not has_meta:
                schema = (PROJECT_ROOT / 'db' / 'schema-v4.sql').read_text(encoding='utf-8')
                con.executescript(schema)
                con.execute("INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('schema_version', '4')")
                con.execute("INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('store_kind', 'hosted')")
                con.execute("INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('created_at', ?)", (now(),))
                con.execute("INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('updated_at', ?)", (now(),))
            version = q1(con, "SELECT value FROM schema_meta WHERE key='schema_version'")
            if not version or version['value'] != '4':
                raise StoreError('MIGRATION_REQUIRED', 'database is not v4', 409)
            con.executescript(AUTH_SCHEMA)
            con.commit()
        finally:
            con.close()

    def load_codes(self):
        path = PROJECT_ROOT / 'assets' / 'textassets' / 'gift_codes.txt'
        try:
            data = json.loads(path.read_text(encoding='utf-8'))
            return data.get('codes') or []
        except Exception:
            return [{'code': 'test', 'experience': 100, 'talents': 0}]

    def store(self, profile_id, guest_id, display_name, account_id):
        return Store(
            self.db_path,
            profile_id=profile_id,
            guest_id=guest_id,
            display_name=display_name,
            account_id=account_id,
            kind='bound-account',
            store_kind='hosted',
            backend='hosted-sqlite',
            source='hosted',
        )

    def session(self, account_id, profile_id):
        sid = new_id('sid_')
        access = new_token(32)
        refresh = new_token(48)
        ts = now()
        con = self.connect()
        try:
            con.execute(
                'INSERT INTO auth_sessions(session_id, account_id, profile_id, access_hash, refresh_hash, created_at, last_seen_at, expires_at, refresh_expires_at) '
                'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
                (sid, account_id, profile_id, token_hash(access), token_hash(refresh), ts, ts,
                 iso_plus(minutes=15), iso_plus(days=30)),
            )
            con.commit()
        finally:
            con.close()
        return {
            'sessionId': sid,
            'accessToken': access,
            'refreshToken': refresh,
            'expiresAt': iso_plus(minutes=15),
            'refreshExpiresAt': iso_plus(days=30),
        }

    def authenticate(self, authorization):
        if not authorization or not authorization.startswith('Bearer '):
            raise StoreError('AUTH_REQUIRED', 'Bearer token required', 401)
        token = authorization[7:].strip()
        if not token:
            raise StoreError('AUTH_REQUIRED', 'Bearer token required', 401)
        con = self.connect()
        try:
            row = q1(con,
                'SELECT s.*, a.display_name, a.guest_id, a.status FROM auth_sessions s '
                'JOIN accounts a ON a.id = s.account_id WHERE s.access_hash = ?', (token_hash(token),))
            if not row or row['revoked_at'] or row['status'] != 'active':
                raise StoreError('AUTH_REQUIRED', 'session is invalid', 401)
            if row['expires_at'] <= now():
                raise StoreError('AUTH_EXPIRED', 'session expired', 401)
            con.execute('UPDATE auth_sessions SET last_seen_at = ? WHERE session_id = ?', (now(), row['session_id']))
            con.commit()
            return row
        finally:
            con.close()

    def bind(self, body, audit=None):
        require_fields(body, ['requestId', 'clientVersion', 'guestId', 'displayName', 'password'])
        if body.get('confirm') != 'bind-and-upload':
            raise StoreError('VALIDATION_FAILED', 'confirm must be bind-and-upload', 400)
        password = str(body.get('password') or '')
        if len(password) < 12:
            raise StoreError('VALIDATION_FAILED', 'password must be at least 12 characters', 400)
        guest_id = str(body.get('guestId') or '')
        display_name = str(body.get('displayName') or '').strip()
        if not guest_id or not display_name or len(display_name) > 32:
            raise StoreError('VALIDATION_FAILED', 'invalid guestId/displayName', 400)
        hasher = password_hasher()
        con = self.connect()
        try:
            if q1(con, 'SELECT 1 FROM accounts WHERE guest_id = ?', (guest_id,)):
                raise StoreError('GUEST_ALREADY_BOUND', 'guest already bound', 409)
            if q1(con, 'SELECT 1 FROM accounts WHERE display_name = ?', (display_name,)):
                raise StoreError('VALIDATION_FAILED', 'display name already used', 409)
            account_id = new_id('acct_')
            profile_id = new_id('profile_')
            ts = now()
            con.execute(
                'INSERT INTO accounts(id, guest_id, display_name, password_hash, status, bound_at, created_at, updated_at) '
                'VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
                (account_id, guest_id, display_name, hasher.hash(password), 'active', ts, ts, ts),
            )
            con.execute(
                'INSERT INTO profiles(id, account_id, guest_id, kind, display_name, revision, created_at, updated_at) '
                'VALUES (?, ?, ?, ?, ?, 0, ?, ?)',
                (profile_id, account_id, guest_id, 'bound-account', display_name, ts, ts),
            )
            con.execute(
                'INSERT INTO profile_state(profile_id, level, un_experience, use_progress_exp, attribute, reset_unmber, '
                'power_att, wisdom_att, physique_att, family_att, gift_talents, gifts_today, gift_day, '
                'play_event_number, local_award_number, award_frequency, updated_at) '
                "VALUES (?, 0, 0, 0, 0, 1, 8, 0, 8, 4, 0, 0, '', 0, 0, 0, ?)",
                (profile_id, ts),
            )
            con.commit()
        finally:
            con.close()

        accepted = False
        revision = 0
        if body.get('uploadLocalSave') and isinstance(body.get('snapshot'), dict):
            store = self.store(profile_id, guest_id, display_name, account_id)
            snap = body['snapshot']
            if snap.get('profile'):
                result = store.dispatch('checkpoint', {
                    'expectedRevision': 0,
                    'profile': snap['profile'],
                    'activeRun': snap.get('activeRun'),
                    'pluginState': snap.get('pluginState'),
                    'reason': 'bind-import',
                })
                accepted = True
                revision = result.get('revision', 0)
        session = self.session(account_id, profile_id)
        self.audit('bind', audit, {'guestId': guest_id, 'displayName': display_name}, True, account_id, session['sessionId'])
        return {
            'account': {'displayName': display_name, 'guestId': guest_id, 'status': 'active'},
            'session': session,
            'import': {'accepted': accepted, 'revision': revision},
        }, account_id, profile_id

    def login(self, body, audit=None):
        require_fields(body, ['requestId', 'clientVersion', 'login', 'password'])
        login = str(body.get('login') or '')
        con = self.connect()
        try:
            account = q1(con, 'SELECT * FROM accounts WHERE display_name = ? OR guest_id = ?', (login, login))
            if not account or account['status'] != 'active':
                raise StoreError('AUTH_INVALID', 'invalid credentials', 401)
            try:
                password_hasher().verify(account['password_hash'], str(body.get('password') or ''))
            except VerifyMismatchError:
                raise StoreError('AUTH_INVALID', 'invalid credentials', 401)
            profile = q1(con, 'SELECT id, guest_id, display_name FROM profiles WHERE account_id = ? ORDER BY created_at LIMIT 1', (account['id'],))
            if not profile:
                raise StoreError('NOT_FOUND', 'profile not found', 404)
            con.execute('UPDATE accounts SET last_login_at = ? WHERE id = ?', (now(), account['id']))
            con.commit()
            session = self.session(account['id'], profile['id'])
            self.audit('login', audit, {'login': login}, True, account['id'], session['sessionId'])
            return {
                'account': {'displayName': account['display_name'], 'guestId': account['guest_id'], 'status': account['status']},
                'session': session,
            }, account['id'], profile['id']
        finally:
            con.close()

    def refresh(self, body, audit=None):
        require_fields(body, ['requestId', 'clientVersion', 'refreshToken'])
        con = self.connect()
        try:
            row = q1(con, 'SELECT * FROM auth_sessions WHERE refresh_hash = ?', (token_hash(body['refreshToken']),))
            if not row or row['revoked_at'] or row['refresh_expires_at'] <= now():
                raise StoreError('AUTH_EXPIRED', 'refresh token invalid', 401)
            access = new_token(32)
            refresh = new_token(48)
            con.execute(
                'UPDATE auth_sessions SET access_hash = ?, refresh_hash = ?, last_seen_at = ?, expires_at = ?, refresh_expires_at = ? WHERE session_id = ?',
                (token_hash(access), token_hash(refresh), now(), iso_plus(minutes=15), iso_plus(days=30), row['session_id']),
            )
            con.commit()
            self.audit('refresh', audit, {}, True, row['account_id'], row['session_id'])
            return {'session': {'sessionId': row['session_id'], 'accessToken': access, 'refreshToken': refresh,
                                'expiresAt': iso_plus(minutes=15), 'refreshExpiresAt': iso_plus(days=30)}}
        finally:
            con.close()

    def logout(self, session_row, audit=None):
        con = self.connect()
        try:
            con.execute('UPDATE auth_sessions SET revoked_at = ? WHERE session_id = ?', (now(), session_row['session_id']))
            con.commit()
        finally:
            con.close()
        self.audit('logout', audit, {}, True, session_row['account_id'], session_row['session_id'])
        return {'revoked': True}

    def replay_get(self, account_id, request_id, method, path):
        con = self.connect()
        try:
            row = q1(con, 'SELECT status, response_json FROM request_replays WHERE account_id = ? AND request_id = ? AND method = ? AND path = ?',
                     (account_id, request_id, method, path))
            if not row:
                return None
            return row['status'], json.loads(row['response_json'])
        finally:
            con.close()

    def replay_put(self, account_id, request_id, method, path, status, payload):
        con = self.connect()
        try:
            con.execute(
                'INSERT OR REPLACE INTO request_replays(account_id, request_id, method, path, status, response_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
                (account_id, request_id, method, path, status, json.dumps(payload, ensure_ascii=False), now()),
            )
            con.commit()
        finally:
            con.close()

    def export_bundle(self, session):
        con = self.connect()
        tmp = tempfile.NamedTemporaryFile(delete=False, suffix='.sqlite', dir=str(Path(self.db_path).resolve().parent))
        tmp.close()
        try:
            profile = q1(con, 'SELECT * FROM profiles WHERE id = ?', (session['profile_id'],))
            if not profile:
                raise StoreError('NOT_FOUND', 'profile not found', 404)
            dst = sqlite3.connect(tmp.name)
            try:
                dst.executescript((PROJECT_ROOT / 'db' / 'schema-v4.sql').read_text(encoding='utf-8'))
                ts = now()
                dst.execute("INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('schema_version', '4')")
                dst.execute("INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('store_kind', 'local')")
                dst.execute("INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('created_at', ?)", (ts,))
                dst.execute("INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('updated_at', ?)", (ts,))
                dst_profile = 'exported-profile'
                dst.execute(
                    'INSERT INTO profiles(id, account_id, guest_id, kind, display_name, revision, created_at, updated_at) '
                    'VALUES (?, NULL, ?, ?, NULL, ?, ?, ?)',
                    (dst_profile, 'exported-guest', profile['kind'], to_int(profile['revision']), ts, ts),
                )
                counts = {}
                for table in ['profile_state', 'bond_roles', 'used_codes', 'active_runs', 'lives', 'life_events',
                              'award_rains', 'plugin_state']:
                    counts[table] = copy_profile_rows(con, dst, table, session['profile_id'], dst_profile)
                rain_ids = [r['id'] for r in con.execute('SELECT id FROM award_rains WHERE profile_id = ?', (session['profile_id'],))]
                cols = table_columns(con, 'award_balls')
                placeholders = ','.join(['?'] * len(cols))
                ball_count = 0
                for rid in rain_ids:
                    for row in con.execute('SELECT * FROM award_balls WHERE rain_id = ?', (rid,)).fetchall():
                        dst.execute('INSERT INTO award_balls(' + ','.join(cols) + ') VALUES (' + placeholders + ')',
                                    [row[c] for c in cols])
                        ball_count += 1
                counts['award_balls'] = ball_count
                dst.commit()
            finally:
                dst.close()
            with open(tmp.name, 'rb') as f:
                data = f.read()
            return data, counts, to_int(profile['revision'])
        finally:
            con.close()
            try:
                os.unlink(tmp.name)
            except OSError:
                pass

    def preview_import(self, session, raw):
        if not raw or len(raw) > 16 * 1024 * 1024:
            raise StoreError('VALIDATION_FAILED', 'import bundle size must be 1..16 MiB', 400)
        tmp = tempfile.NamedTemporaryFile(delete=False, suffix='.sqlite', dir=str(Path(self.db_path).resolve().parent))
        tmp.close()
        try:
            with open(tmp.name, 'wb') as f:
                f.write(raw)
            con = sqlite3.connect(tmp.name)
            con.row_factory = sqlite3.Row
            try:
                integrity = con.execute('PRAGMA integrity_check').fetchone()[0]
                if integrity != 'ok':
                    raise StoreError('CORRUPT_DATABASE', 'import integrity_check failed', 400)
                version = q1(con, "SELECT value FROM schema_meta WHERE key='schema_version'")
                if not version or version['value'] != '4':
                    raise StoreError('VALIDATION_FAILED', 'import bundle is not schema v4', 400)
                profile = q1(con, 'SELECT * FROM profiles LIMIT 1')
                if not profile:
                    raise StoreError('VALIDATION_FAILED', 'import bundle has no profile', 400)
                if q1(con, "SELECT count(*) AS c FROM accounts WHERE password_hash IS NOT NULL")['c']:
                    raise StoreError('VALIDATION_FAILED', 'import bundle must not contain password hashes', 400)
                summary = {}
                for table in ['profile_state', 'bond_roles', 'used_codes', 'active_runs', 'lives', 'life_events',
                              'award_rains', 'award_balls', 'plugin_state']:
                    summary[table] = q1(con, 'SELECT count(*) AS c FROM ' + table)['c']
                source_revision = to_int(profile['revision'])
            finally:
                con.close()
            digest = hashlib.sha256(raw).hexdigest()
            token = new_token(32)
            con = self.connect()
            try:
                con.execute('DELETE FROM import_tokens WHERE expires_at <= ?', (now(),))
                con.execute(
                    'INSERT INTO import_tokens(token, account_id, profile_id, file_path, file_hash, source_revision, created_at, expires_at) '
                    'VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
                    (token, session['account_id'], session['profile_id'], tmp.name, digest, source_revision, now(), iso_plus(minutes=10)),
                )
                con.commit()
            finally:
                con.close()
            return {
                'importToken': token,
                'expiresAt': iso_plus(minutes=10),
                'sourceRevision': source_revision,
                'summary': summary,
                'warnings': [],
            }
        except Exception:
            try:
                os.unlink(tmp.name)
            except OSError:
                pass
            raise

    def commit_import(self, session, body):
        require_fields(body, ['requestId', 'clientVersion', 'expectedRevision', 'importToken'])
        if body.get('confirm') != 'replace':
            raise StoreError('VALIDATION_FAILED', 'confirm must be replace', 400)
        con = self.connect()
        try:
            token = q1(con, 'SELECT * FROM import_tokens WHERE token = ?', (body['importToken'],))
            if not token or token['expires_at'] <= now() or token['account_id'] != session['account_id'] or token['profile_id'] != session['profile_id']:
                raise StoreError('VALIDATION_FAILED', 'import token is invalid or expired', 400)
            store = self.store(session['profile_id'], session['guest_id'], session['display_name'], session['account_id'])
            store.check_revision(con, body.get('expectedRevision'))
            src = sqlite3.connect(token['file_path'])
            src.row_factory = sqlite3.Row
            try:
                src_profile = q1(src, 'SELECT * FROM profiles LIMIT 1')
                if not src_profile:
                    raise StoreError('VALIDATION_FAILED', 'import bundle has no profile', 400)
                src_pid = src_profile['id']
                con.execute('BEGIN IMMEDIATE')
                con.execute('DELETE FROM award_balls WHERE rain_id IN (SELECT id FROM award_rains WHERE profile_id = ?)', (session['profile_id'],))
                con.execute('DELETE FROM award_rains WHERE profile_id = ?', (session['profile_id'],))
                con.execute('DELETE FROM life_events WHERE profile_id = ?', (session['profile_id'],))
                con.execute('DELETE FROM lives WHERE profile_id = ?', (session['profile_id'],))
                con.execute('DELETE FROM active_runs WHERE profile_id = ?', (session['profile_id'],))
                con.execute('DELETE FROM bond_roles WHERE profile_id = ?', (session['profile_id'],))
                con.execute('DELETE FROM used_codes WHERE profile_id = ?', (session['profile_id'],))
                con.execute('DELETE FROM plugin_state WHERE profile_id = ?', (session['profile_id'],))
                con.execute('DELETE FROM profile_state WHERE profile_id = ?', (session['profile_id'],))

                copy_profile_rows(src, con, 'profile_state', src_pid, session['profile_id'])
                copy_profile_rows(src, con, 'bond_roles', src_pid, session['profile_id'])
                copy_profile_rows(src, con, 'used_codes', src_pid, session['profile_id'])
                copy_profile_rows(src, con, 'plugin_state', src_pid, session['profile_id'])

                prefix = body['importToken'][:8]
                life_rows = src.execute('SELECT * FROM lives WHERE profile_id = ?', (src_pid,)).fetchall()
                life_map = {}
                live_cols = table_columns(con, 'lives')
                for i, row in enumerate(life_rows):
                    new_id = 'import_%s_life_%d' % (prefix, i)
                    life_map[row['id']] = new_id
                    values = []
                    for c in live_cols:
                        if c == 'id':
                            values.append(new_id)
                        elif c == 'profile_id':
                            values.append(session['profile_id'])
                        elif c == 'award_rain_id':
                            values.append(None)
                        else:
                            values.append(row[c])
                    con.execute('INSERT INTO lives(' + ','.join(live_cols) + ') VALUES (' + ','.join(['?'] * len(live_cols)) + ')', values)

                event_cols = [c for c in table_columns(con, 'life_events') if c != 'id']
                for row in src.execute('SELECT * FROM life_events WHERE profile_id = ?', (src_pid,)).fetchall():
                    values = []
                    for c in event_cols:
                        if c == 'profile_id':
                            values.append(session['profile_id'])
                        elif c == 'life_id':
                            values.append(life_map.get(row[c], row[c]))
                        else:
                            values.append(row[c])
                    con.execute('INSERT INTO life_events(' + ','.join(event_cols) + ') VALUES (' + ','.join(['?'] * len(event_cols)) + ')', values)

                rain_rows = src.execute('SELECT * FROM award_rains WHERE profile_id = ?', (src_pid,)).fetchall()
                rain_map = {}
                rain_cols = table_columns(con, 'award_rains')
                for i, row in enumerate(rain_rows):
                    new_id = 'import_%s_rain_%d' % (prefix, i)
                    rain_map[row['id']] = new_id
                    values = []
                    for c in rain_cols:
                        if c == 'id':
                            values.append(new_id)
                        elif c == 'profile_id':
                            values.append(session['profile_id'])
                        elif c == 'life_id':
                            values.append(life_map.get(row[c], row[c]) if row[c] else None)
                        else:
                            values.append(row[c])
                    con.execute('INSERT INTO award_rains(' + ','.join(rain_cols) + ') VALUES (' + ','.join(['?'] * len(rain_cols)) + ')', values)

                for src_life in life_rows:
                    new_life = life_map[src_life['id']]
                    new_rain = rain_map.get(src_life['award_rain_id']) if src_life['award_rain_id'] else None
                    if new_rain:
                        con.execute('UPDATE lives SET award_rain_id = ? WHERE id = ?', (new_rain, new_life))

                ball_cols = table_columns(con, 'award_balls')
                for rid in rain_map:
                    for row in src.execute('SELECT * FROM award_balls WHERE rain_id = ?', (rid,)).fetchall():
                        values = []
                        for c in ball_cols:
                            values.append(rain_map[rid] if c == 'rain_id' else row[c])
                        con.execute('INSERT INTO award_balls(' + ','.join(ball_cols) + ') VALUES (' + ','.join(['?'] * len(ball_cols)) + ')', values)

                active_cols = table_columns(con, 'active_runs')
                for row in src.execute('SELECT * FROM active_runs WHERE profile_id = ?', (src_pid,)).fetchall():
                    values = []
                    for c in active_cols:
                        if c == 'profile_id':
                            values.append(session['profile_id'])
                        elif c == 'award_rain_id':
                            values.append(rain_map.get(row[c]) if row[c] else None)
                        else:
                            values.append(row[c])
                    con.execute('INSERT INTO active_runs(' + ','.join(active_cols) + ') VALUES (' + ','.join(['?'] * len(active_cols)) + ')', values)

                revision = store.bump(con, 'import')
                con.commit()
                con.execute('DELETE FROM import_tokens WHERE token = ?', (body['importToken'],))
                con.commit()
                snapshot = store.snapshot(con)
                imported = {t: q1(src, 'SELECT count(*) AS c FROM ' + t)['c'] for t in
                            ['profile_state', 'bond_roles', 'used_codes', 'active_runs', 'lives', 'life_events', 'award_rains', 'award_balls', 'plugin_state']}
                return {'revision': revision, 'snapshot': snapshot, 'imported': imported}
            except Exception:
                con.rollback()
                raise
            finally:
                src.close()
                try:
                    os.unlink(token['file_path'])
                except OSError:
                    pass
        finally:
            con.close()

    def redeem(self, profile_id, guest_id, display_name, account_id, body):
        require_fields(body, ['requestId', 'clientVersion', 'expectedRevision', 'code'])
        code_text = str(body.get('code') or '').strip().lower()
        hit = None
        for code in self.codes:
            if str(code.get('code', '')).strip().lower() == code_text:
                hit = code
                break
        if not hit:
            raise StoreError('VALIDATION_FAILED', 'code not found', 404)
        store = self.store(profile_id, guest_id, display_name, account_id)
        con = store.connect()
        try:
            store.check_revision(con, body.get('expectedRevision'))
            used = q1(con, 'SELECT 1 FROM used_codes WHERE profile_id = ? AND code = ?', (profile_id, hit['code']))
            if used:
                raise StoreError('VALIDATION_FAILED', 'code already used', 409)
            con.execute('INSERT INTO used_codes(profile_id, code, redeemed_at) VALUES (?, ?, ?)', (profile_id, hit['code'], now()))
            con.execute('UPDATE profile_state SET un_experience = un_experience + ?, gift_talents = gift_talents + ?, updated_at = ? WHERE profile_id = ?',
                        (to_int(hit.get('experience')), to_int(hit.get('talents')), now(), profile_id))
            revision = store.bump(con, 'reward-redeem')
            con.commit()
            return {'revision': revision, 'code': hit['code'], 'experience': to_int(hit.get('experience')), 'talents': to_int(hit.get('talents')), 'snapshot': store.snapshot(con)}
        except Exception:
            con.rollback()
            raise
        finally:
            con.close()


class Handler(BaseHTTPRequestHandler):
    api = None

    def _send(self, status, payload):
        body = json.dumps(payload, ensure_ascii=False).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        origin = self.api.cors_origin(self.headers.get('Origin'))
        if origin:
            self.send_header('Access-Control-Allow-Origin', origin)
            self.send_header('Vary', 'Origin')
        self.send_header('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Request-Id, X-Client-Version')
        self.send_header('Access-Control-Allow-Methods', 'GET, PUT, POST, DELETE, OPTIONS')
        self.end_headers()
        self.wfile.write(body)

    def _audit_meta(self):
        return {'ip': self.client_address[0], 'userAgent': self.headers.get('User-Agent')}

    def _rate_limit(self, bucket, limit, window_seconds=60):
        if not self.api.rate_allow(bucket, self.client_address[0], limit, window_seconds):
            self.api.audit('rate_limit', self._audit_meta(), {'bucket': bucket, 'path': urlparse(self.path).path}, False)
            raise StoreError('RATE_LIMITED', 'too many requests', 429)

    def _envelope(self, data=None, revision=None, request_id=None):
        payload = {'ok': True, 'requestId': request_id, 'meta': {'serverTime': now()}}
        if revision is not None:
            payload['revision'] = revision
        if data is not None:
            payload['data'] = data
        return payload

    def _error(self, error, request_id=None):
        return {'ok': False, 'requestId': request_id, 'meta': {'serverTime': now()},
                'error': {'code': error.code, 'message': error.message,
                          'retryable': error.code in ('RATE_LIMITED', 'NETWORK_ERROR', 'SERVER_UNAVAILABLE'),
                          'details': error.details}}

    def _body(self):
        length = int(self.headers.get('Content-Length') or 0)
        if not length:
            return {}
        try:
            return json.loads(self.rfile.read(length).decode('utf-8') or '{}')
        except Exception:
            raise StoreError('VALIDATION_FAILED', 'invalid JSON body', 400)

    def _raw_body(self):
        length = int(self.headers.get('Content-Length') or 0)
        if not length:
            raise StoreError('VALIDATION_FAILED', 'empty body', 400)
        if length > 16 * 1024 * 1024:
            raise StoreError('VALIDATION_FAILED', 'body too large', 413)
        return self.rfile.read(length)

    def _send_bytes(self, status, data, headers):
        self.send_response(status)
        self.send_header('Content-Type', headers.get('Content-Type', 'application/octet-stream'))
        self.send_header('Content-Length', str(len(data)))
        for key, value in headers.items():
            if key.lower() not in ('content-type', 'content-length'):
                self.send_header(key, value)
        origin = self.api.cors_origin(self.headers.get('Origin'))
        if origin:
            self.send_header('Access-Control-Allow-Origin', origin)
            self.send_header('Vary', 'Origin')
        self.end_headers()
        self.wfile.write(data)

    def _session(self):
        return self.api.authenticate(self.headers.get('Authorization'))

    def _write_replay(self, session, method, path, body, fn):
        request_id = body.get('requestId')
        if not request_id:
            raise StoreError('VALIDATION_FAILED', 'requestId is required', 400)
        if not body.get('clientVersion'):
            raise StoreError('VALIDATION_FAILED', 'clientVersion is required', 400)
        if 'expectedRevision' not in body or body.get('expectedRevision') is None:
            raise StoreError('VALIDATION_FAILED', 'expectedRevision is required', 400)
        cached = self.api.replay_get(session['account_id'], request_id, method, path)
        if cached:
            self._send(cached[0], cached[1])
            return
        data, revision = fn()
        payload = self._envelope(data, revision, request_id)
        self.api.replay_put(session['account_id'], request_id, method, path, 200, payload)
        self._send(200, payload)

    def do_OPTIONS(self):
        self._send(200, {'ok': True})

    def do_GET(self):
        path = urlparse(self.path).path
        try:
            if path == '/health':
                self._send(200, {'ok': True, 'backend': 'hosted-sqlite', 'schema': '4'})
                return
            session = self._session()
            store = self.api.store(session['profile_id'], session['guest_id'], session['display_name'], session['account_id'])
            if path == '/api/v1/save/export':
                raw, counts, revision = self.api.export_bundle(session)
                self._send_bytes(200, raw, {
                    'Content-Type': 'application/vnd.isekai.save+sqlite',
                    'Content-Disposition': 'attachment; filename="isekai-save.sqlite"',
                    'X-Save-Revision': str(revision),
                    'X-Save-Counts': json.dumps(counts, separators=(',', ':')),
                })
                return
            if path == '/api/v1/auth/session':
                self._send(200, self._envelope({'authenticated': True, 'account': {'displayName': session['display_name'], 'guestId': session['guest_id']}, 'sessionId': session['session_id'], 'expiresAt': session['expires_at']}))
                return
            if path == '/api/v1/profile':
                snap = store.dispatch('snapshot', {})
                self._send(200, self._envelope({'profile': snap['profile'], 'activeRun': snap['activeRun'], 'awardRain': snap['awardRain'], 'pluginState': snap['pluginState']}, snap['revision']))
                return
            if path == '/api/v1/run':
                snap = store.dispatch('snapshot', {})
                self._send(200, self._envelope({'activeRun': snap['activeRun']}, snap['revision']))
                return
            if path == '/api/v1/lives':
                lives = store.dispatch('listLives', {'limit': 30})
                self._send(200, self._envelope({'lives': lives}))
                return
            if path.startswith('/api/v1/lives/'):
                life_id = path.split('/')[-1]
                life = store.dispatch('loadLife', {'lifeId': life_id})
                self._send(200, self._envelope({'life': life}))
                return
            if path.startswith('/api/v1/plugins/state/'):
                plugin_id = path.split('/')[-1]
                state = store.dispatch('loadPluginState', {'pluginId': plugin_id})
                self._send(200, self._envelope({'pluginState': state}))
                return
            raise StoreError('NOT_FOUND', 'unknown path', 404)
        except StoreError as e:
            self._send(e.status, self._error(e))
        except Exception as e:
            self._send(500, self._error(StoreError('SERVER_UNAVAILABLE', str(e), 500)))

    def do_POST(self):
        path = urlparse(self.path).path
        try:
            if path.startswith('/api/v1/auth/'):
                self._rate_limit('auth', 20, 60)
            if path == '/api/v1/save/import/preview':
                session = self._session()
                data = self.api.preview_import(session, self._raw_body())
                self._send(200, self._envelope(data, None, None))
                return
            body = self._body()
            if path == '/api/v1/auth/bind':
                data, account_id, profile_id = self.api.bind(body, self._audit_meta())
                self._send(201, self._envelope(data, None, body.get('requestId')))
                return
            if path == '/api/v1/auth/login':
                data, account_id, profile_id = self.api.login(body, self._audit_meta())
                self._send(200, self._envelope(data, None, body.get('requestId')))
                return
            if path == '/api/v1/auth/refresh':
                data = self.api.refresh(body, self._audit_meta())
                self._send(200, self._envelope(data, None, body.get('requestId')))
                return
            session = self._session()
            store = self.api.store(session['profile_id'], session['guest_id'], session['display_name'], session['account_id'])
            if path == '/api/v1/save/import/commit':
                self._write_replay(session, 'POST', path, body, lambda: (
                    (lambda r: (r, r.get('revision')))(self.api.commit_import(session, body))
                ))
                return
            if path == '/api/v1/auth/logout':
                data = self.api.logout(session, self._audit_meta())
                self._send(200, self._envelope(data, None, body.get('requestId')))
                return
            if path == '/api/v1/lives/complete':
                self._write_replay(session, 'POST', path, body, lambda: (
                    store.dispatch('recordLife', body),
                    store.dispatch('snapshot', {})['revision'],
                ))
                return
            if path == '/api/v1/awards/collect':
                self._write_replay(session, 'POST', path, body, lambda: (
                    store.dispatch('collectAwardBall', body),
                    store.dispatch('snapshot', {})['revision'],
                ))
                return
            if path == '/api/v1/rewards/redeem':
                self._write_replay(session, 'POST', path, body, lambda: (
                    self.api.redeem(session['profile_id'], session['guest_id'], session['display_name'], session['account_id'], body),
                    store.dispatch('snapshot', {})['revision'],
                ))
                return
            raise StoreError('NOT_FOUND', 'unknown path', 404)
        except StoreError as e:
            if path.startswith('/api/v1/auth/') and e.code != 'RATE_LIMITED':
                self.api.audit('auth_failed', self._audit_meta(), {'path': path, 'code': e.code}, False)
            self._send(e.status, self._error(e, None))
        except Exception as e:
            self._send(500, self._error(StoreError('SERVER_UNAVAILABLE', str(e), 500)))

    def do_PUT(self):
        path = urlparse(self.path).path
        try:
            self._rate_limit('write', 240, 60)
            body = self._body()
            session = self._session()
            store = self.api.store(session['profile_id'], session['guest_id'], session['display_name'], session['account_id'])
            if path == '/api/v1/checkpoint':
                params = {
                    'expectedRevision': body.get('expectedRevision'),
                    'profile': body.get('profile'),
                    'awardRain': body.get('awardRain'),
                    'pluginState': body.get('pluginState'),
                    'reason': body.get('reason') or 'checkpoint',
                }
                if 'activeRun' in body:
                    params['activeRun'] = body.get('activeRun')
                self._write_replay(session, 'PUT', path, body, lambda: (
                    store.dispatch('checkpoint', params),
                    store.dispatch('snapshot', {})['revision'],
                ))
                return
            if path == '/api/v1/profile':
                if not isinstance(body.get('profile'), dict):
                    raise StoreError('VALIDATION_FAILED', 'profile is required', 400)
                self._write_replay(session, 'PUT', path, body, lambda: (store.dispatch('checkpoint', {'expectedRevision': body.get('expectedRevision'), 'profile': body.get('profile'), 'reason': body.get('reason') or 'profile'}), store.dispatch('snapshot', {})['revision']))
                return
            if path == '/api/v1/run':
                if 'activeRun' not in body:
                    raise StoreError('VALIDATION_FAILED', 'activeRun is required', 400)
                self._write_replay(session, 'PUT', path, body, lambda: (store.dispatch('checkpoint', {'expectedRevision': body.get('expectedRevision'), 'activeRun': body.get('activeRun'), 'reason': body.get('reason') or 'run'}), store.dispatch('snapshot', {})['revision']))
                return
            if path.startswith('/api/v1/plugins/state/'):
                plugin_id = path.split('/')[-1]
                if body.get('pluginId') and body['pluginId'] != plugin_id:
                    raise StoreError('VALIDATION_FAILED', 'pluginId mismatch', 400)
                plugin_state = {'version': to_int(body.get('version'), 1), 'state': body.get('state') or {}}
                self._write_replay(session, 'PUT', path, body, lambda: (store.dispatch('savePluginState', {'pluginId': plugin_id, 'state': plugin_state, 'expectedRevision': body.get('expectedRevision')}), store.dispatch('snapshot', {})['revision']))
                return
            raise StoreError('NOT_FOUND', 'unknown path', 404)
        except StoreError as e:
            self._send(e.status, self._error(e))
        except Exception as e:
            self._send(500, self._error(StoreError('SERVER_UNAVAILABLE', str(e), 500)))

    def do_DELETE(self):
        path = urlparse(self.path).path
        try:
            self._rate_limit('write', 240, 60)
            body = self._body()
            session = self._session()
            store = self.api.store(session['profile_id'], session['guest_id'], session['display_name'], session['account_id'])
            if path == '/api/v1/run':
                self._write_replay(session, 'DELETE', path, body, lambda: (store.dispatch('clearRun', {'expectedRevision': body.get('expectedRevision'), 'reason': body.get('reason') or 'clear-run'}), store.dispatch('snapshot', {})['revision']))
                return
            raise StoreError('NOT_FOUND', 'unknown path', 404)
        except StoreError as e:
            self._send(e.status, self._error(e))
        except Exception as e:
            self._send(500, self._error(StoreError('SERVER_UNAVAILABLE', str(e), 500)))

    def log_message(self, fmt, *args):
        pass


def main(argv=None):
    parser = argparse.ArgumentParser(description='P6 hosted API v1 prototype')
    parser.add_argument('--db', required=True)
    parser.add_argument('--port', type=int, default=8896)
    parser.add_argument('--allow-origin', default='*',
                        help='comma-separated allowed origins, or * for development')
    args = parser.parse_args(argv)
    api = Api(args.db, allow_origins=args.allow_origin)
    api.init_db()
    Handler.api = api
    server = ThreadingHTTPServer(('127.0.0.1', args.port), Handler)
    print(json.dumps({'ok': True, 'url': 'http://127.0.0.1:%d/api/v1' % args.port, 'db': args.db}))
    server.serve_forever()


if __name__ == '__main__':
    main()
