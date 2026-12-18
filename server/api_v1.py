#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
P6 hosted API v1 prototype (guest binding + profile/run/life/award/reward/plugin).

Single-instance SQLite, Argon2id, session cookies with CSRF (ADR-0058).
Rate-limit and login-lock state live in the same SQLite file (ADR-0064), so it
survives a restart and is shared by processes on that file - not across nodes.
Not a production deployment. This server does not touch the v1 game save or
tools/serve.py.

Usage:
  pip install -r server/requirements.txt
  python server/api_v1.py --db _tmp/api-v1/api.db --port 8896
  # public deployment: explicit origins, Secure cookies, TLS in front
  python server/api_v1.py --db /var/lib/isekai/hosted.db \
      --allow-origin https://game.example --cookie-secure on
  # optional TCP-peer allowlist (loopback is always allowed); auth/allowlist never
  # trust X-Forwarded-For (only --trusted-proxy may supply the event-vote IP), so
  # behind a reverse proxy allowlist the proxy address instead
  python server/api_v1.py --db /var/lib/isekai/hosted.db --bind 10.0.0.5 \
      --ip-allowlist 10.0.0.0/8 --allow-origin https://game.example
"""
from __future__ import print_function

import argparse
import hmac
import hashlib
import ipaddress
import json
import math
import os
import secrets
import socket
import sqlite3
import sys
import tempfile
import threading
import time
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

PROJECT_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PROJECT_ROOT / 'tools'))
from store_server import (  # noqa: E402
    Store, StoreError, q1, q, now, parse_json, text_of, to_int,
    SCHEMA_V6, SCHEMA_VERSION, table_columns as _store_table_columns,
    state_dumps, blank_state, merge_profile, migrate_v5_to_v6,
)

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
  csrf_token         TEXT,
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

-- ADR-0064: the rate limiter and the login-failure lock used to live in process
-- memory, so a restart wiped both. They are now rows in the same SQLite file as
-- the sessions, which makes them survive a restart and be shared by every
-- process that opens this database file. SQLite still allows only one writer
-- at a time, so this is shared state for one host / one database file, not a
-- distributed multi-node limiter.
CREATE TABLE IF NOT EXISTS auth_rate (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  bucket     TEXT NOT NULL,
  key        TEXT NOT NULL,
  expires_at REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_auth_rate_key ON auth_rate(bucket, key, expires_at);
CREATE INDEX IF NOT EXISTS idx_auth_rate_expires ON auth_rate(expires_at);
CREATE TABLE IF NOT EXISTS auth_login_fails (
  login_key    TEXT NOT NULL,
  ip_key       TEXT NOT NULL,
  fails        INTEGER NOT NULL,
  locked_until REAL NOT NULL DEFAULT 0,
  updated_at   REAL NOT NULL,
  PRIMARY KEY (login_key, ip_key)
);
CREATE INDEX IF NOT EXISTS idx_auth_login_fails_updated ON auth_login_fails(updated_at);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_refresh_expires ON auth_sessions(refresh_expires_at);
CREATE INDEX IF NOT EXISTS idx_request_replays_created ON request_replays(created_at);
CREATE INDEX IF NOT EXISTS idx_import_tokens_expires ON import_tokens(expires_at);
"""

PASSWORDER = None

# ADR-0064 retention / maintenance knobs. V2-API-SECURITY-PLUGIN 1.3 promises a
# 24-hour idempotency fingerprint, so a replay row is only dropped after that
# window; import tokens live for 10 minutes; a login-failure row is kept for a
# day after its lock expired (only then is the pacing memory forgotten).
REPLAY_TTL_SECONDS = 24 * 3600
IMPORT_TOKEN_TTL_MINUTES = 10
LOGIN_FAIL_RETENTION_SECONDS = 24 * 3600
DEFAULT_CLEANUP_INTERVAL = 60


def password_hasher():
    global PASSWORDER
    if PasswordHasher is None:
        raise StoreError('SERVER_UNAVAILABLE', 'argon2-cffi is required (pip install -r server/requirements.txt)', 503)
    if PASSWORDER is None:
        PASSWORDER = PasswordHasher(time_cost=3, memory_cost=65536, parallelism=1, hash_len=32, salt_len=16)
    return PASSWORDER


def iso_plus(**kwargs):
    return (datetime.now(timezone.utc) + timedelta(**kwargs)).replace(microsecond=0).isoformat().replace('+00:00', 'Z')


def iso_from_epoch(epoch):
    return datetime.fromtimestamp(float(epoch), timezone.utc).replace(microsecond=0).isoformat().replace('+00:00', 'Z')


def token_hash(token):
    return hashlib.sha256((token or '').encode('utf-8')).hexdigest()


def new_token(nbytes=32):
    return secrets.token_urlsafe(nbytes)


def new_id(prefix):
    return prefix + secrets.token_hex(8)


ACCESS_COOKIE = 'isekai_at'
REFRESH_COOKIE = 'isekai_rt'
ACCESS_PATH = '/api/v1'
REFRESH_PATH = '/api/v1/auth/refresh'
ACCESS_MAX_AGE = 15 * 60
REFRESH_MAX_AGE = 30 * 24 * 3600
SAMESITE_VALUES = {'none': 'None', 'lax': 'Lax', 'strict': 'Strict'}
LOOPBACK_NAMES = ('localhost', '127.0.0.1', '::1', '[::1]')


def parse_cookies(header):
    out = {}
    for chunk in (header or '').split(';'):
        if '=' not in chunk:
            continue
        name, _, value = chunk.strip().partition('=')
        if name:
            out[name] = value
    return out


def request_host(host_header):
    value = str(host_header or '').strip()
    if value.startswith('['):
        return value[1:value.find(']')] if ']' in value else value
    return value.split(':')[0].strip().lower()


def is_loopback(host):
    host = str(host or '').strip().lower()
    if host.startswith('[') and host.endswith(']'):
        host = host[1:-1]
    if host in LOOPBACK_NAMES:
        return True
    # Not a startswith('127.') shortcut: that would also bless names like
    # "127.example.com", which resolve anywhere the attacker points them.
    if not host.startswith('127.'):
        return False
    parts = host.split('.')
    return len(parts) == 4 and all(part.isdigit() and 0 <= int(part) <= 255 for part in parts)


# --- ADR-0064: optional TCP peer allowlist ---------------------------------
def normalize_ip(value):
    """Return an ipaddress object for a peer address, or None when unparseable.

    An IPv4-mapped IPv6 peer (`::ffff:10.1.2.3`, what a dual-stack listener sees
    for an IPv4 client) is mapped back to IPv4 so an IPv4 CIDR still matches it.
    """
    text = str(value or '').strip()
    if text.startswith('[') and ']' in text:
        text = text[1:text.find(']')]
    if '%' in text:
        text = text.split('%', 1)[0]
    try:
        addr = ipaddress.ip_address(text)
    except ValueError:
        return None
    if addr.version == 6 and addr.ipv4_mapped is not None:
        return addr.ipv4_mapped
    return addr


def vote_ip_key(client_ip):
    """Stable per-IP voter key for hosted event votes (raw IP is not stored)."""
    addr = normalize_ip(client_ip)
    canonical = str(addr) if addr is not None else str(client_ip or 'unknown')
    return 'ip:' + hashlib.sha256(('isekai-event-vote-v1:' + canonical).encode('utf-8')).hexdigest()


def parse_ip_allowlist(spec):
    """Parse `--ip-allowlist` into ip_network objects; '' means no allowlist."""
    networks = []
    for chunk in str(spec or '').split(','):
        entry = chunk.strip()
        if not entry:
            continue
        try:
            network = ipaddress.ip_network(entry, strict=False)
        except ValueError:
            raise ValueError('not an IP address or CIDR: %s' % entry)
        # `::ffff:10.0.0.0/104` is an IPv4 CIDR written in mapped form; fold it
        # back so it matches the normalised (IPv4) peer address.
        if network.version == 6 and network.prefixlen >= 96 and network.network_address.ipv4_mapped is not None:
            network = ipaddress.ip_network(
                '%s/%d' % (network.network_address.ipv4_mapped, network.prefixlen - 96), strict=False)
        networks.append(network)
    return networks


def ip_allowed(client_ip, networks):
    """True when the allowlist is empty, the peer is loopback, or a CIDR matches.

    Loopback is always allowed: it is the admin/health path and the reverse-proxy
    hop in every documented deployment. The peer address is the TCP peer only;
    X-Forwarded-For is never consulted here (ADR-0108's --trusted-proxy trust is
    scoped to the event-vote voter key and does not widen this allowlist).
    """
    if not networks:
        return True
    addr = normalize_ip(client_ip)
    if addr is None:
        return False
    if addr.is_loopback:
        return True
    for network in networks:
        if addr.version == network.version and addr in network:
            return True
    return False


def login_key_parts(key):
    """Normalise a (login, ip) lock key so the in-DB key is always two strings."""
    try:
        login, ip = key
    except (TypeError, ValueError):
        raise ValueError('login lock key must be a (login, ip) pair')
    return str(login or '').strip().lower(), '' if ip is None else str(ip)


def origin_host(origin):
    if not origin or origin == 'null' or origin.startswith('file:'):
        return None
    return (urlparse(str(origin)).hostname or '').lower() or None


def referer_origin(referer):
    parsed = urlparse(str(referer or ''))
    if not parsed.scheme or not parsed.netloc:
        return None
    return parsed.scheme + '://' + parsed.netloc


def cookie_string(name, value, max_age, path, http_only, secure, same_site):
    parts = ['%s=%s' % (name, value), 'Path=%s' % path, 'Max-Age=%d' % max_age]
    if secure:
        parts.append('Secure')
    parts.append('SameSite=%s' % same_site)
    if http_only:
        parts.append('HttpOnly')
    return '; '.join(parts)


def require_fields(body, fields):
    for key in fields:
        if key not in body or body[key] in (None, ''):
            raise StoreError('VALIDATION_FAILED', 'missing field: %s' % key, 400)


# ADR-0019 section 5 and V2-API-V1 section 9 require these to be rejected rather
# than ignored, so a client never believes a field it sent had an effect.
# refreshToken is deliberately absent: in bearer mode it is the documented body
# credential of /auth/refresh. Scanning is top-level only by design - a nested
# plugin state legitimately owns keys like "permissions" or "network", and the
# manifest layer validates those.
FORBIDDEN_FIELDS = ('userId', 'accountId', 'profileId', 'passwordHash', 'sessionToken',
                    'accessToken', 'serverInternalId', 'admin', 'permissions', 'network',
                    'ownerId', 'aiKey')


def reject_forbidden(body):
    if not isinstance(body, dict):
        return
    hit = [key for key in FORBIDDEN_FIELDS if key in body]
    if hit:
        raise StoreError('VALIDATION_FAILED', 'client may not submit: ' + ', '.join(hit), 400)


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
    def __init__(self, db_path, allow_origins='*', cookie_secure='auto', cookie_samesite='auto',
                 login_lock_threshold=5, login_lock_base=30, login_lock_max=3600,
                 ip_allowlist='', cleanup_interval=DEFAULT_CLEANUP_INTERVAL, trusted_proxies='',
                 designer_key=''):
        self.db_path = str(db_path)
        self.codes = self.load_codes()
        # ADR-0116: server-mode event designer gate. Empty means disabled (503).
        raw_designer_key = designer_key if designer_key is not None else os.environ.get('ISEKAI_DESIGNER_KEY', '')
        self.designer_key = str(raw_designer_key or '').strip()
        self.allow_origins = [x.strip() for x in str(allow_origins or '*').split(',') if x.strip()]
        self.cookie_secure = str(cookie_secure or 'auto').strip().lower()
        if self.cookie_secure not in ('auto', 'on', 'off'):
            raise ValueError('--cookie-secure must be auto, on or off')
        self.cookie_samesite = str(cookie_samesite or 'auto').strip().lower()
        if self.cookie_samesite not in ('auto', 'none', 'lax', 'strict'):
            raise ValueError('--cookie-samesite must be auto, none, lax or strict')
        try:
            self.ip_allowlist = parse_ip_allowlist(ip_allowlist)
        except ValueError as error:
            raise ValueError('--ip-allowlist: %s' % error)
        try:
            self.trusted_proxies = parse_ip_allowlist(trusted_proxies)
        except ValueError as error:
            raise ValueError('--trusted-proxy: %s' % error)
        self.cleanup_interval = max(0, int(cleanup_interval))
        self._last_cleanup = 0.0
        self._cleanup_lock = threading.Lock()
        self.login_lock_threshold = max(1, int(login_lock_threshold))
        self.login_lock_base = max(0, int(login_lock_base))
        self.login_lock_max = max(0, int(login_lock_max))

    def verify_designer_key(self, body):
        """ADR-0116: constant-time admin key verification for /designer.html."""
        expected = self.designer_key or ''
        if not expected:
            raise StoreError('SERVER_UNAVAILABLE', 'designer admin key is not configured (set ISEKAI_DESIGNER_KEY or --designer-key)', 503)
        supplied = str((body or {}).get('key') or '')
        if not supplied or not hmac.compare_digest(supplied, expected):
            raise StoreError('ADMIN_KEY_INVALID', 'invalid admin key', 403)
        return {'designer': True, 'ok': True}

    def ip_allowed(self, client_ip):
        return ip_allowed(client_ip, self.ip_allowlist)

    def is_trusted_proxy(self, client_ip):
        addr = normalize_ip(client_ip)
        if addr is None:
            return False
        for network in self.trusted_proxies:
            if addr.version == network.version and addr in network:
                return True
        return False

    def vote_client_ip(self, peer_ip, forwarded_for):
        """Resolve the voter IP for hosted event votes.

        Only a TCP peer listed in --trusted-proxy may supply X-Forwarded-For.
        The header is walked right-to-left and trusted proxy hops are skipped, so
        a client-spoofed leftmost entry cannot claim another device's vote when
        the reverse proxy appends the real peer address. This trust is scoped to
        event votes only; auth, ip_allowlist and rate limits still use the TCP
        peer (ADR-0058/0064) unless separately changed.
        """
        peer = normalize_ip(peer_ip)
        fallback = str(peer) if peer is not None else str(peer_ip or 'unknown')
        if peer is None or not self.trusted_proxies or not self.is_trusted_proxy(peer_ip):
            return fallback
        hops = []
        for chunk in str(forwarded_for or '').split(','):
            addr = normalize_ip(chunk)
            if addr is not None:
                hops.append(addr)
        if not hops:
            return fallback
        for addr in reversed(hops):
            trusted = False
            for network in self.trusted_proxies:
                if addr.version == network.version and addr in network:
                    trusted = True
                    break
            if not trusted:
                return str(addr)
        return str(hops[0])

    def dev_origin(self, origin, host_header):
        # A "*" allowlist must never mint credentialed CORS for an arbitrary
        # site, or the session cookie becomes readable from any page. Under "*"
        # only origins that cannot reach a public deployment are echoed: loopback
        # pages, and the API's own host.
        if not origin or origin == 'null' or origin.startswith('file:'):
            # A double-clicked page has no host of its own, so it is only as local
            # as the address it reached us on. Tying it to a loopback Host means a
            # deployment that left --allow-origin at "*" but is actually named stops
            # honouring it, which closes "any HTML file the user opens locally can
            # ride the session cookie" while keeping the dev entry on 127.0.0.1.
            return is_loopback(request_host(host_header))
        host = origin_host(origin)
        if not host:
            return False
        return is_loopback(host) or host == request_host(host_header)

    def cors_origin(self, origin, host_header=None):
        if origin and origin in self.allow_origins:
            return origin
        if '*' in self.allow_origins and self.dev_origin(origin, host_header):
            return origin or '*'
        return None

    def origin_allowed(self, origin, referer, host_header):
        candidate = origin or referer_origin(referer)
        if not candidate:
            return False
        if candidate in self.allow_origins:
            return True
        return '*' in self.allow_origins and self.dev_origin(candidate, host_header)

    def cookie_policy(self, forwarded_proto, host_header):
        # Secure needs a trustworthy context. Behind a TLS proxy the page scheme
        # only survives in X-Forwarded-Proto; on this loopback-only prototype the
        # host name decides, which keeps the double-click entry working (Chrome
        # treats http://127.0.0.1 as trustworthy).
        proto = str(forwarded_proto or '').split(',')[0].strip().lower()
        trustworthy = proto == 'https' or is_loopback(request_host(host_header))
        secure = self.cookie_secure == 'on' or (self.cookie_secure == 'auto' and trustworthy)
        same_site = self.cookie_samesite
        if same_site == 'auto':
            same_site = 'none' if secure else 'lax'
        if same_site == 'none':
            secure = True
        return secure, SAMESITE_VALUES[same_site]

    def session_cookies(self, secrets, secure, same_site):
        cookies = [
            cookie_string(ACCESS_COOKIE, secrets['access'], ACCESS_MAX_AGE, ACCESS_PATH, True, secure, same_site),
        ]
        # ADR-0064: a CSRF-less bootstrap refresh only swaps the short-lived
        # access cookie; the refresh cookie must not be re-issued then, because
        # the long-lived credential is deliberately left untouched.
        if secrets.get('refresh'):
            cookies.append(
                cookie_string(REFRESH_COOKIE, secrets['refresh'], REFRESH_MAX_AGE, REFRESH_PATH, True, secure, same_site),
            )
        return cookies

    def clear_cookies(self, secure, same_site):
        return [
            cookie_string(ACCESS_COOKIE, '', 0, ACCESS_PATH, True, secure, same_site),
            cookie_string(REFRESH_COOKIE, '', 0, REFRESH_PATH, True, secure, same_site),
        ]

    def rate_allow(self, bucket, key, limit, window_seconds):
        """Sliding-window limiter persisted in SQLite (ADR-0064).

        One row per admitted hit, expiring `window_seconds` after it was written.
        `BEGIN IMMEDIATE` makes the count-then-insert atomic across threads and
        across processes sharing this database file (SQLite serialises writers).
        """
        ts = time.time()
        con = self.connect()
        try:
            con.execute('BEGIN IMMEDIATE')
            con.execute('DELETE FROM auth_rate WHERE expires_at <= ?', (ts,))
            count = q1(con, 'SELECT count(*) AS c FROM auth_rate WHERE bucket = ? AND key = ? AND expires_at > ?',
                       (bucket, key, ts))['c']
            if count >= limit:
                con.commit()
                return False
            con.execute('INSERT INTO auth_rate(bucket, key, expires_at) VALUES (?, ?, ?)',
                        (bucket, key, ts + window_seconds))
            con.commit()
            return True
        except Exception:
            try:
                con.rollback()
            except Exception:
                pass
            raise
        finally:
            con.close()

    def login_state(self, key):
        """(consecutive failures, locked_until epoch) for this (login, ip) pair."""
        login_key, ip_key = login_key_parts(key)
        con = self.connect()
        try:
            row = q1(con, 'SELECT fails, locked_until FROM auth_login_fails WHERE login_key = ? AND ip_key = ?',
                     (login_key, ip_key))
            return (row['fails'], row['locked_until']) if row else (0, 0)
        finally:
            con.close()

    def login_locked(self, key):
        """Seconds still locked for this (login, ip) pair; 0 when it is usable."""
        fails, locked_until = self.login_state(key)
        if not fails or not locked_until:
            return 0
        left = locked_until - time.time()
        if left <= 0:
            # The window expired. The stored failure count is deliberately not
            # reset here (and never to zero): an attacker who paces attempts to
            # exactly the lock length still re-locks on the next failure.
            return 0
        # Round up: a lock with 0.4s left is still a lock, and returning 0 there
        # would let a caller through for that fraction of a second.
        return int(math.ceil(left))

    def login_failed(self, key):
        login_key, ip_key = login_key_parts(key)
        ts = time.time()
        con = self.connect()
        try:
            con.execute('BEGIN IMMEDIATE')
            row = q1(con, 'SELECT fails, locked_until FROM auth_login_fails WHERE login_key = ? AND ip_key = ?',
                     (login_key, ip_key))
            fails = row['fails'] if row else 0
            if row and row['locked_until'] and row['locked_until'] <= ts:
                # Expired window: keep the accumulated memory (at least one), so
                # the next failure lands at or above the threshold again.
                fails = max(1, fails)
            fails += 1
            locked_until = 0.0
            if fails >= self.login_lock_threshold:
                window = self.login_lock_base * (2 ** min(fails - self.login_lock_threshold, 16))
                locked_until = ts + min(window, self.login_lock_max)
            con.execute(
                'INSERT OR REPLACE INTO auth_login_fails(login_key, ip_key, fails, locked_until, updated_at) '
                'VALUES (?, ?, ?, ?, ?)',
                (login_key, ip_key, fails, locked_until, ts),
            )
            con.commit()
            return fails, locked_until
        except Exception:
            try:
                con.rollback()
            except Exception:
                pass
            raise
        finally:
            con.close()

    def login_succeeded(self, key):
        login_key, ip_key = login_key_parts(key)
        con = self.connect()
        try:
            con.execute('DELETE FROM auth_login_fails WHERE login_key = ? AND ip_key = ?', (login_key, ip_key))
            con.commit()
        finally:
            con.close()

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

    def cleanup_expired(self, now_epoch=None):
        """Drop expired rows from the auth/session side tables (ADR-0064).

        Runs at startup (`init_db`) and opportunistically from writes through
        `maybe_cleanup`. Every read path also ignores expired rows on its own, so
        a late cleanup never extends a window: the replay fingerprint window is
        enforced by `replay_get` as well, and an expired import token is refused
        by `commit_import` whether or not its row was collected yet.

        `auth_sessions` rows are only removed once the long-lived refresh side is
        gone (or the session was revoked): an access cookie lapsing after 15
        minutes is the normal case that `/auth/refresh` exists for, so such a row
        has to survive cleanup.
        """
        ts = time.time() if now_epoch is None else float(now_epoch)
        current = iso_from_epoch(ts)
        replay_cutoff = iso_from_epoch(ts - REPLAY_TTL_SECONDS)
        login_cutoff = ts - LOGIN_FAIL_RETENTION_SECONDS
        con = self.connect()
        import_files = []
        try:
            con.execute('BEGIN IMMEDIATE')
            sessions = con.execute(
                'DELETE FROM auth_sessions WHERE revoked_at IS NOT NULL '
                'OR (refresh_expires_at IS NOT NULL AND refresh_expires_at <= ?) '
                'OR (refresh_expires_at IS NULL AND expires_at <= ?)',
                (current, current),
            ).rowcount
            replays = con.execute('DELETE FROM request_replays WHERE created_at <= ?', (replay_cutoff,)).rowcount
            import_files = [row['file_path'] for row in
                            con.execute('SELECT file_path FROM import_tokens WHERE expires_at <= ?', (current,)).fetchall()]
            tokens = con.execute('DELETE FROM import_tokens WHERE expires_at <= ?', (current,)).rowcount
            rates = con.execute('DELETE FROM auth_rate WHERE expires_at <= ?', (ts,)).rowcount
            fails = con.execute(
                'DELETE FROM auth_login_fails WHERE locked_until <= ? AND updated_at <= ?',
                (ts, login_cutoff),
            ).rowcount
            con.commit()
        except Exception:
            try:
                con.rollback()
            except Exception:
                pass
            raise
        finally:
            con.close()
        for path in import_files:
            try:
                os.unlink(path)
            except OSError:
                pass
        return {
            'sessions': sessions,
            'replays': replays,
            'importTokens': tokens,
            'importFiles': len(import_files),
            'rateRows': rates,
            'loginFails': fails,
        }

    def maybe_cleanup(self):
        """Run `cleanup_expired` at most once per `cleanup_interval` seconds.

        `cleanup_interval == 0` means "at every write opportunity" (used by the
        tests to prove the handler wiring); the default throttles it to once a
        minute so a busy server is not doing maintenance on every request.
        """
        ts = time.time()
        if ts - self._last_cleanup < self.cleanup_interval:
            return None
        with self._cleanup_lock:
            if ts - self._last_cleanup < self.cleanup_interval:
                return None
            self._last_cleanup = ts
        return self.cleanup_expired(ts)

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
            # WAL keeps readers from blocking on the new per-request auth writes
            # (rate hits, lock rows, cleanup); it is still a single-writer engine.
            con.execute('PRAGMA journal_mode = WAL')
            has_meta = q1(con, "SELECT 1 FROM sqlite_master WHERE type='table' AND name='schema_meta'")
            if not has_meta:
                con.executescript(SCHEMA_V6.read_text(encoding='utf-8'))
                ts = now()
                con.execute("INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('schema_version', ?)", (SCHEMA_VERSION,))
                con.execute("INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('store_kind', 'hosted')")
                con.execute("INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('created_at', ?)", (ts,))
                con.execute("INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('updated_at', ?)", (ts,))
                con.execute("INSERT OR REPLACE INTO schema_migrations(version, name, checksum, applied_at) VALUES (6, 'schema-v6', 'inline', ?)", (ts,))
            version = q1(con, "SELECT value FROM schema_meta WHERE key='schema_version'")
            if not version:
                raise StoreError('MIGRATION_REQUIRED', 'database has no schema_version', 409)
            if version['value'] == '5':
                migrate_v5_to_v6(con)
            elif version['value'] != SCHEMA_VERSION:
                raise StoreError('MIGRATION_REQUIRED', 'database is not v6 (v4 and older saves are discarded)', 409)
            con.executescript(AUTH_SCHEMA)
            # ADR-0058: a database written before the CSRF column existed must
            # not orphan the sessions already in it, so backfill one token each.
            if 'csrf_token' not in table_columns(con, 'auth_sessions'):
                con.execute('ALTER TABLE auth_sessions ADD COLUMN csrf_token TEXT')
            con.execute('UPDATE auth_sessions SET csrf_token = ? WHERE csrf_token IS NULL',
                        (new_token(24),))
            con.commit()
        finally:
            con.close()
        # ADR-0064: startup is the one moment every deployment is guaranteed to
        # pass through, so expired state is collected here as well.
        self.cleanup_expired()
        self._last_cleanup = time.time()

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

    def session(self, account_id, profile_id, bearer=False):
        sid = new_id('sid_')
        access = new_token(32)
        refresh = new_token(48)
        csrf = new_token(24)
        ts = now()
        con = self.connect()
        try:
            con.execute(
                'INSERT INTO auth_sessions(session_id, account_id, profile_id, access_hash, refresh_hash, csrf_token, created_at, last_seen_at, expires_at, refresh_expires_at) '
                'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
                (sid, account_id, profile_id, token_hash(access), token_hash(refresh), csrf, ts, ts,
                 iso_plus(minutes=15), iso_plus(days=30)),
            )
            con.commit()
        finally:
            con.close()
        # Cookie mode keeps both tokens out of the body: section 1.2 of
        # V2-API-SECURITY-PLUGIN forbids accessToken/refreshToken in responses.
        # Only a client that explicitly asks for a Bearer session sees them.
        # The CSRF token stays in the body, and unlike the two credentials it is
        # stored in the clear: the page is handed it either way, so a hash would
        # be replayed just as readily and buys nothing. It authorises nothing on
        # its own - it only proves the caller could read a response of this
        # session, which is exactly what a cross-site page cannot do.
        payload = {
            'sessionId': sid,
            'cookieAuth': not bearer,
            'csrfToken': csrf,
            'expiresAt': iso_plus(minutes=15),
            'refreshExpiresAt': iso_plus(days=30),
        }
        if bearer:
            payload['accessToken'] = access
            payload['refreshToken'] = refresh
        else:
            payload['_secrets'] = {'access': access, 'refresh': refresh}
        return payload

    def lookup(self, con, token):
        return q1(con,
            'SELECT s.*, a.display_name, a.guest_id, a.status FROM auth_sessions s '
            'JOIN accounts a ON a.id = s.account_id WHERE s.access_hash = ?', (token_hash(token),))

    def usable(self, row):
        return bool(row) and not row['revoked_at'] and row['status'] == 'active'

    def authenticate(self, headers):
        authorization = str(headers.get('Authorization') or '').strip()
        bearer = None
        if authorization:
            if not authorization.lower().startswith('bearer '):
                raise StoreError('AUTH_REQUIRED', 'Authorization must be a Bearer token', 401)
            bearer = authorization[7:].strip() or None
        cookie = parse_cookies(headers.get('Cookie')).get(ACCESS_COOKIE) or None
        if not bearer and not cookie:
            raise StoreError('AUTH_REQUIRED', 'session credential required', 401)
        con = self.connect()
        try:
            found = [(via, token, self.lookup(con, token))
                     for via, token in (('bearer', bearer), ('cookie', cookie)) if token]
            valid = [(via, row) for via, _, row in found if self.usable(row)]
            known = [via for via, _, row in found if row is not None]
            if len(set(str(row['session_id']) for _, row in valid)) > 1:
                # ADR-0019: one request may not carry two different identities.
                raise StoreError('AUTH_CONFLICT', 'Bearer token and session cookie name different sessions', 401)
            if len(found) > 1 and len(known) < len(found):
                # One credential resolves, the other names a session that never
                # existed. Silently answering as whichever one worked would let a
                # forged token ride somebody else's cookie, so fail closed. An
                # lapsed-but-known cookie alongside a live Bearer is the one
                # legitimate mismatch and stays allowed.
                raise StoreError('AUTH_CONFLICT', 'a presented credential names an unknown session', 401)
            if not valid:
                if known:
                    raise StoreError('AUTH_EXPIRED', 'session expired', 401)
                raise StoreError('AUTH_REQUIRED', 'session is invalid', 401)
            via, row = valid[0]
            if row['expires_at'] <= now():
                raise StoreError('AUTH_EXPIRED', 'session expired', 401)
            con.execute('UPDATE auth_sessions SET last_seen_at = ? WHERE session_id = ?', (now(), row['session_id']))
            con.commit()
            session = dict(row)
            session['authVia'] = via
            session['csrfToken'] = row['csrf_token']
            return session
        finally:
            con.close()

    def bind(self, body, audit=None):
        require_fields(body, ['requestId', 'clientVersion', 'guestId', 'displayName', 'password'])
        bearer = body.get('sessionMode') == 'bearer'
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
                'INSERT INTO save_state(profile_id, data_json, updated_at) VALUES (?, ?, ?)',
                (profile_id, state_dumps(blank_state()), ts),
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
        session = self.session(account_id, profile_id, bearer=bearer)
        self.audit('bind', audit, {'guestId': guest_id, 'displayName': display_name}, True, account_id, session['sessionId'])
        return {
            'account': {'displayName': display_name, 'guestId': guest_id, 'status': 'active'},
            'session': session,
            'import': {'accepted': accepted, 'revision': revision},
        }, account_id, profile_id

    def login(self, body, audit=None):
        require_fields(body, ['requestId', 'clientVersion', 'login', 'password'])
        login = str(body.get('login') or '')
        bearer = body.get('sessionMode') == 'bearer'
        # Keyed on (login, ip): the account alone lets one noisy client freeze a
        # popular name for everyone, the ip alone survives changing the name.
        key = (login.strip().lower(), (audit or {}).get('ip'))
        if self.login_locked(key):
            # Answered exactly like a bad password, and before any Argon2 work -
            # a visible or expensive lock is an account enumerator.
            self.audit('login_locked', audit, {'login': login}, False)
            raise StoreError('AUTH_INVALID', 'invalid credentials', 401)
        con = self.connect()
        try:
            account = q1(con, 'SELECT * FROM accounts WHERE display_name = ? OR guest_id = ?', (login, login))
            if not account or account['status'] != 'active':
                # Probing names counts too, or the lock is trivially avoided.
                self.login_failed(key)
                raise StoreError('AUTH_INVALID', 'invalid credentials', 401)
            try:
                password_hasher().verify(account['password_hash'], str(body.get('password') or ''))
            except VerifyMismatchError:
                self.login_failed(key)
                raise StoreError('AUTH_INVALID', 'invalid credentials', 401)
            except Exception:
                # A malformed hash is a server-side fault, not the caller's guess
                # rate; do not burn their account over it.
                raise StoreError('SERVER_UNAVAILABLE', 'password backend unavailable', 503)
            profile = q1(con, 'SELECT id, guest_id, display_name FROM profiles WHERE account_id = ? ORDER BY created_at LIMIT 1', (account['id'],))
            if not profile:
                raise StoreError('NOT_FOUND', 'profile not found', 404)
            con.execute('UPDATE accounts SET last_login_at = ? WHERE id = ?', (now(), account['id']))
            con.commit()
            self.login_succeeded(key)
            session = self.session(account['id'], profile['id'], bearer=bearer)
            self.audit('login', audit, {'login': login}, True, account['id'], session['sessionId'])
            return {
                'account': {'displayName': account['display_name'], 'guestId': account['guest_id'], 'status': account['status']},
                'session': session,
            }, account['id'], profile['id']
        finally:
            con.close()

    def refresh(self, body, audit=None, cookie_refresh=None, csrf_header=None):
        # The HttpOnly refresh cookie is the normal credential. A refreshToken
        # in the body only ever comes from a client that asked for a Bearer
        # session, and that client keeps managing it itself.
        require_fields(body, ['requestId', 'clientVersion'])
        bearer = bool(body.get('refreshToken'))
        token = body.get('refreshToken') or cookie_refresh
        if not token:
            raise StoreError('AUTH_REQUIRED', 'refresh credential required', 401)
        con = self.connect()
        try:
            row = q1(con, 'SELECT * FROM auth_sessions WHERE refresh_hash = ?', (token_hash(token),))
            if not row or row['revoked_at'] or row['refresh_expires_at'] <= now():
                raise StoreError('AUTH_EXPIRED', 'refresh token invalid', 401)
            header = str(csrf_header or '')
            if bearer:
                rotation = 'full'
            elif header:
                # ADR-0064: a cookie-mode refresh that presents the session's
                # CSRF token may rotate the long-lived credentials as well.
                # A token was offered but does not match, so refuse it rather
                # than silently downgrading to the access-only path.
                if not row['csrf_token'] or not hmac.compare_digest(header, row['csrf_token']):
                    self.audit('csrf_failed', audit, {'path': '/api/v1/auth/refresh',
                                                      'sessionId': row['session_id']}, False)
                    raise StoreError('CSRF_FAILED', 'X-CSRF-Token must match the session CSRF token', 403)
                rotation = 'full'
            else:
                # Bootstrap path: a reloaded page lost the in-memory CSRF token
                # but still holds the Path-scoped refresh cookie. Without a token
                # it only gets a fresh access cookie - the refresh hash, CSRF
                # token and refresh expiry stay put, so a caller that merely rode
                # the cookie (no CSRF) cannot rotate or extend the long-lived
                # credential. The response still carries the current CSRF token,
                # which only an allowed origin can read (CORS), so the page can
                # bootstrap its next mutation from it.
                rotation = 'access-only'
            access = new_token(32)
            if rotation == 'full':
                refresh = new_token(48)
                csrf = new_token(24)
                refresh_expires = iso_plus(days=30)
                con.execute(
                    'UPDATE auth_sessions SET access_hash = ?, refresh_hash = ?, csrf_token = ?, last_seen_at = ?, expires_at = ?, refresh_expires_at = ? WHERE session_id = ?',
                    (token_hash(access), token_hash(refresh), csrf, now(), iso_plus(minutes=15), refresh_expires, row['session_id']),
                )
            else:
                refresh = None
                csrf = row['csrf_token']
                refresh_expires = row['refresh_expires_at']
                con.execute(
                    'UPDATE auth_sessions SET access_hash = ?, last_seen_at = ?, expires_at = ? WHERE session_id = ?',
                    (token_hash(access), now(), iso_plus(minutes=15), row['session_id']),
                )
            con.commit()
            self.audit('refresh', audit, {'via': 'bearer' if bearer else 'cookie', 'rotation': rotation},
                       True, row['account_id'], row['session_id'])
            payload = {
                'sessionId': row['session_id'],
                'cookieAuth': not bearer,
                'csrfToken': csrf,
                'expiresAt': iso_plus(minutes=15),
                'refreshExpiresAt': refresh_expires,
            }
            if bearer:
                payload['accessToken'] = access
                payload['refreshToken'] = refresh
            else:
                secrets = {'access': access}
                if refresh:
                    secrets['refresh'] = refresh
                payload['_secrets'] = secrets
            return {'session': payload}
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
        # The 24-hour fingerprint window is enforced on read as well as on write,
        # so an expired row that cleanup has not reached yet cannot be replayed.
        cutoff = iso_from_epoch(time.time() - REPLAY_TTL_SECONDS)
        con = self.connect()
        try:
            row = q1(con, 'SELECT status, response_json FROM request_replays WHERE account_id = ? AND request_id = ? AND method = ? AND path = ? AND created_at > ?',
                     (account_id, request_id, method, path, cutoff))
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
                dst.executescript(SCHEMA_V6.read_text(encoding='utf-8'))
                ts = now()
                dst.execute("INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('schema_version', ?)", (SCHEMA_VERSION,))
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
                counts['save_state'] = copy_profile_rows(con, dst, 'save_state', session['profile_id'], dst_profile)
                for table in ['lives', 'life_events']:
                    counts[table] = copy_profile_rows(con, dst, table, session['profile_id'], dst_profile)
                state_row = q1(con, 'SELECT data_json FROM save_state WHERE profile_id = ?', (session['profile_id'],))
                state = parse_json(state_row['data_json'], {}) if state_row else {}
                rain = state.get('awardRain') if isinstance(state, dict) else None
                counts['award_balls'] = len(rain.get('balls') or []) if isinstance(rain, dict) else 0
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
                if version and version['value'] == '5':
                    migrate_v5_to_v6(con)
                    version = q1(con, "SELECT value FROM schema_meta WHERE key='schema_version'")
                if not version or version['value'] != SCHEMA_VERSION:
                    raise StoreError('VALIDATION_FAILED', 'import bundle is not schema v6', 400)
                profile = q1(con, 'SELECT * FROM profiles LIMIT 1')
                if not profile:
                    raise StoreError('VALIDATION_FAILED', 'import bundle has no profile', 400)
                if q1(con, "SELECT count(*) AS c FROM accounts WHERE password_hash IS NOT NULL")['c']:
                    raise StoreError('VALIDATION_FAILED', 'import bundle must not contain password hashes', 400)
                summary = {
                    'save_state': q1(con, 'SELECT count(*) AS c FROM save_state')['c'],
                    'lives': q1(con, 'SELECT count(*) AS c FROM lives')['c'],
                    'life_events': q1(con, 'SELECT count(*) AS c FROM life_events')['c'],
                }
                ball_count = 0
                for state_row in q(con, 'SELECT data_json FROM save_state'):
                    state = parse_json(state_row['data_json'], {})
                    rain = state.get('awardRain') if isinstance(state, dict) else None
                    if isinstance(rain, dict) and isinstance(rain.get('balls'), list):
                        ball_count += len(rain['balls'])
                summary['award_balls'] = ball_count
                source_revision = to_int(profile['revision'])
            finally:
                con.close()
            digest = hashlib.sha256(raw).hexdigest()
            token = new_token(32)
            current = now()
            con = self.connect()
            expired_files = []
            try:
                expired_files = [row['file_path'] for row in
                                 con.execute('SELECT file_path FROM import_tokens WHERE expires_at <= ?', (current,)).fetchall()]
                con.execute('DELETE FROM import_tokens WHERE expires_at <= ?', (current,))
                con.execute(
                    'INSERT INTO import_tokens(token, account_id, profile_id, file_path, file_hash, source_revision, created_at, expires_at) '
                    'VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
                    (token, session['account_id'], session['profile_id'], tmp.name, digest, source_revision,
                     current, iso_plus(minutes=IMPORT_TOKEN_TTL_MINUTES)),
                )
                con.commit()
            finally:
                con.close()
            for stale in expired_files:
                try:
                    os.unlink(stale)
                except OSError:
                    pass
            return {
                'importToken': token,
                'expiresAt': iso_plus(minutes=IMPORT_TOKEN_TTL_MINUTES),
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
                con.execute('DELETE FROM life_events WHERE profile_id = ?', (session['profile_id'],))
                con.execute('DELETE FROM lives WHERE profile_id = ?', (session['profile_id'],))
                con.execute('DELETE FROM save_state WHERE profile_id = ?', (session['profile_id'],))

                copy_profile_rows(src, con, 'save_state', src_pid, session['profile_id'])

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

                revision = store.bump(con, 'import')
                con.commit()
                con.execute('DELETE FROM import_tokens WHERE token = ?', (body['importToken'],))
                con.commit()
                snapshot = store.snapshot(con)
                imported = {
                    'save_state': q1(src, 'SELECT count(*) AS c FROM save_state')['c'],
                    'lives': q1(src, 'SELECT count(*) AS c FROM lives')['c'],
                    'life_events': q1(src, 'SELECT count(*) AS c FROM life_events')['c'],
                }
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
            state, _, _ = store.load_state(con)
            profile = state['profile']
            codes = profile.get('usedCodes') if isinstance(profile.get('usedCodes'), list) else []
            if hit['code'] in codes:
                raise StoreError('VALIDATION_FAILED', 'code already used', 409)
            codes.append(hit['code'])
            profile['usedCodes'] = codes
            profile['unExperience'] = to_int(profile.get('unExperience')) + to_int(hit.get('experience'))
            profile['giftTalents'] = to_int(profile.get('giftTalents')) + to_int(hit.get('talents'))
            store.save_state(con, state)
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

    def _cookie_policy(self):
        return self.api.cookie_policy(self.headers.get('X-Forwarded-Proto'), self.headers.get('Host'))

    def _take_cookies(self, data):
        # Pop the tokens that must never reach the response body and turn them
        # into Set-Cookie headers instead.
        session = (data or {}).get('session')
        if not isinstance(session, dict) or '_secrets' not in session:
            return None
        secrets = session.pop('_secrets')
        secure, same_site = self._cookie_policy()
        return self.api.session_cookies(secrets, secure, same_site)

    def _cors(self):
        origin = self.api.cors_origin(self.headers.get('Origin'), self.headers.get('Host'))
        if not origin:
            return
        self.send_header('Access-Control-Allow-Origin', origin)
        self.send_header('Vary', 'Origin')
        if origin != '*':
            self.send_header('Access-Control-Allow-Credentials', 'true')

    def _send(self, status, payload, cookies=None):
        body = json.dumps(payload, ensure_ascii=False).encode('utf-8')
        self.send_response(status)
        if status != 204:
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.send_header('Content-Length', str(len(body)))
        self._cors()
        self.send_header('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Request-Id, X-Client-Version, X-CSRF-Token')
        self.send_header('Access-Control-Allow-Methods', 'GET, PUT, POST, DELETE, OPTIONS')
        self.send_header('Access-Control-Max-Age', '600')
        for cookie in cookies or []:
            self.send_header('Set-Cookie', cookie)
        self.end_headers()
        # A 204 carries no body by definition; writing one is a protocol
        # violation that Chrome reports as a console error, and the browser E2E
        # tests assert a clean console.
        if status != 204:
            self.wfile.write(body)

    def _audit_meta(self):
        return {'ip': self.client_address[0], 'userAgent': self.headers.get('User-Agent')}

    def _vote_ip_key(self):
        ip = self.api.vote_client_ip(self.client_address[0], self.headers.get('X-Forwarded-For'))
        return vote_ip_key(ip)

    def _guard_ip(self):
        # ADR-0064: the optional allowlist is the outermost gate - no session
        # lookup, no rate bucket and no CSRF work happens for a peer that is not
        # on it. Loopback is always admitted (see ip_allowed).
        if self.api.ip_allowed(self.client_address[0]):
            return
        self.api.audit('ip_denied', self._audit_meta(), {'path': urlparse(self.path).path}, False)
        raise StoreError('IP_DENIED', 'client address is not allowed', 403)

    def _maintain(self):
        # Expired-row cleanup is best effort: maintenance must never turn a
        # normal request into a 500, and every read path already ignores expired
        # rows on its own. The next write opportunity retries.
        try:
            self.api.maybe_cleanup()
        except Exception:
            pass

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
        # A cross-site form post cannot set application/json, so this gate alone
        # removes the simplest class of CSRF attempts.
        content_type = (self.headers.get('Content-Type') or '').split(';')[0].strip().lower()
        if content_type != 'application/json':
            raise StoreError('CONTENT_TYPE_DENIED', 'mutations require application/json', 415)
        try:
            body = json.loads(self.rfile.read(length).decode('utf-8') or '{}')
        except Exception:
            raise StoreError('VALIDATION_FAILED', 'invalid JSON body', 400)
        reject_forbidden(body)
        return body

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
        self._cors()
        self.end_headers()
        self.wfile.write(data)

    def _session(self):
        return self.api.authenticate(self.headers)

    def _guard_origin(self, path):
        if self.api.origin_allowed(self.headers.get('Origin'), self.headers.get('Referer'), self.headers.get('Host')):
            return
        self.api.audit('origin_denied', self._audit_meta(), {'path': path, 'origin': self.headers.get('Origin')}, False)
        raise StoreError('ORIGIN_DENIED', 'origin is not allowed to mutate a session', 403)

    def _guard_csrf(self, session, path):
        # A Bearer credential cannot be forged cross-site, so CSRF only needs to
        # guard requests that rode the cookie. The token belongs to the session,
        # and rotates on every refresh.
        if session.get('authVia') != 'cookie':
            return
        header = str(self.headers.get('X-CSRF-Token') or '')
        expected = session.get('csrfToken') or ''
        # Constant-time: this is the one value an attacker is trying to guess.
        if not header or not expected or not hmac.compare_digest(header, expected):
            self.api.audit('csrf_failed', self._audit_meta(), {'path': path, 'sessionId': session.get('session_id')}, False)
            raise StoreError('CSRF_FAILED', 'X-CSRF-Token must match the session CSRF token', 403)

    def _session_mutation(self, path):
        self._guard_origin(path)
        session = self.api.authenticate(self.headers)
        self._guard_csrf(session, path)
        return session

    def _write_replay(self, session, method, path, body, fn, require_revision=True):
        request_id = body.get('requestId')
        if not request_id:
            raise StoreError('VALIDATION_FAILED', 'requestId is required', 400)
        if not body.get('clientVersion'):
            raise StoreError('VALIDATION_FAILED', 'clientVersion is required', 400)
        if require_revision and ('expectedRevision' not in body or body.get('expectedRevision') is None):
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
        try:
            self._guard_ip()
        except StoreError as e:
            self._send(e.status, self._error(e))
            return
        self._send(204, {'ok': True})

    def do_GET(self):
        path = urlparse(self.path).path
        try:
            self._guard_ip()
            if path == '/health':
                self._send(200, {'ok': True, 'backend': 'hosted-sqlite', 'schema': SCHEMA_VERSION})
                return
            session = self._session()
            store = self.api.store(session['profile_id'], session['guest_id'], session['display_name'], session['account_id'])
            if path == '/api/v1/event-stats':
                query = parse_qs(urlparse(self.path).query)
                world = (query.get('world') or [''])[0]
                raw_ids = (query.get('ids') or [''])[0]
                event_ids = [chunk.strip() for chunk in raw_ids.split(',') if chunk.strip()]
                if len(event_ids) > 200:
                    raise StoreError('VALIDATION_FAILED', 'too many event ids (max 200)', 400)
                stats = store.dispatch('getEventStats', {
                    'world': world, 'eventIds': event_ids, 'voterKey': self._vote_ip_key(),
                })
                self._send(200, self._envelope({'stats': stats}))
                return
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
                self._send(200, self._envelope({'authenticated': True, 'account': {'displayName': session['display_name'], 'guestId': session['guest_id']}, 'sessionId': session['session_id'], 'expiresAt': session['expires_at'], 'authVia': session['authVia'], 'csrfToken': session['csrfToken']}))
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
            self._guard_ip()
            if path.startswith('/api/v1/auth/'):
                self._rate_limit('auth', 20, 60)
            self._maintain()
            if path == '/api/v1/save/import/preview':
                session = self._session_mutation(path)
                data = self.api.preview_import(session, self._raw_body())
                self._send(200, self._envelope(data, None, None))
                return
            body = self._body()
            if path == '/api/v1/auth/bind':
                self._guard_origin(path)
                data, account_id, profile_id = self.api.bind(body, self._audit_meta())
                cookies = self._take_cookies(data)
                self._send(201, self._envelope(data, None, body.get('requestId')), cookies=cookies)
                return
            if path == '/api/v1/auth/login':
                self._guard_origin(path)
                data, account_id, profile_id = self.api.login(body, self._audit_meta())
                cookies = self._take_cookies(data)
                self._send(200, self._envelope(data, None, body.get('requestId')), cookies=cookies)
                return
            if path == '/api/v1/auth/refresh':
                # ADR-0064: the Origin gate still runs first, so a foreign page
                # cannot trigger a refresh at all. A cookie-mode refresh that
                # presents the session CSRF token rotates the long-lived
                # credentials; one that does not (a reloaded page that lost the
                # in-memory token) only swaps the access cookie. A wrong token is
                # a CSRF_FAILED, never a silent downgrade.
                self._guard_origin(path)
                data = self.api.refresh(body, self._audit_meta(),
                                        cookie_refresh=parse_cookies(self.headers.get('Cookie')).get(REFRESH_COOKIE),
                                        csrf_header=self.headers.get('X-CSRF-Token'))
                cookies = self._take_cookies(data)
                self._send(200, self._envelope(data, None, body.get('requestId')), cookies=cookies)
                return
            if path == '/api/v1/admin/designer/verify':
                self._rate_limit('designer_auth', 20, 60)
                self._guard_origin(path)
                data = self.api.verify_designer_key(body)
                self.api.audit('designer_verify', self._audit_meta(), {'ok': True}, True)
                self._send(200, self._envelope(data, None, body.get('requestId')))
                return
            session = self._session_mutation(path)
            store = self.api.store(session['profile_id'], session['guest_id'], session['display_name'], session['account_id'])
            if path == '/api/v1/save/import/commit':
                self._write_replay(session, 'POST', path, body, lambda: (
                    (lambda r: (r, r.get('revision')))(self.api.commit_import(session, body))
                ))
                return
            if path == '/api/v1/auth/logout':
                data = self.api.logout(session, self._audit_meta())
                secure, same_site = self._cookie_policy()
                self._send(200, self._envelope(data, None, body.get('requestId')),
                           cookies=self.api.clear_cookies(secure, same_site))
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
            self._guard_ip()
            self._rate_limit('write', 240, 60)
            self._maintain()
            body = self._body()
            session = self._session_mutation(path)
            store = self.api.store(session['profile_id'], session['guest_id'], session['display_name'], session['account_id'])
            if path == '/api/v1/event-votes':
                self._write_replay(session, 'PUT', path, body, lambda: (
                    store.dispatch('setEventVote', {
                        'world': body.get('world'),
                        'eventId': body.get('eventId'),
                        'value': body.get('value'),
                        'voterKey': self._vote_ip_key(),
                    }),
                    None,
                ), require_revision=False)
                return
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
            self._guard_ip()
            self._rate_limit('write', 240, 60)
            self._maintain()
            body = self._body()
            session = self._session_mutation(path)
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


class HostedHTTPServer(ThreadingHTTPServer):
    """ThreadingHTTPServer whose address family follows the --bind literal."""
    address_family = socket.AF_INET


class HostedHTTPServer6(HostedHTTPServer):
    address_family = socket.AF_INET6


def server_class_for(bind_host):
    return HostedHTTPServer6 if ':' in str(bind_host or '') else HostedHTTPServer


def main(argv=None):
    parser = argparse.ArgumentParser(description='P6 hosted API v1 prototype')
    parser.add_argument('--db', required=True)
    parser.add_argument('--port', type=int, default=8896)
    parser.add_argument('--bind', default='127.0.0.1',
                        help='address to listen on; loopback by default (IPv6 literal selects AF_INET6)')
    parser.add_argument('--allow-origin', default='*',
                        help='comma-separated allowed origins, or * for development')
    parser.add_argument('--cookie-secure', default='auto', choices=('auto', 'on', 'off'),
                        help='Secure flag on session cookies; auto follows https or loopback')
    parser.add_argument('--cookie-samesite', default='auto', choices=('auto', 'none', 'lax', 'strict'),
                        help='SameSite on session cookies; auto picks None whenever Secure is on')
    parser.add_argument('--login-lock-threshold', type=int, default=5,
                        help='consecutive failed logins per (login, ip) before the account locks')
    parser.add_argument('--login-lock-base', type=int, default=30,
                        help='first lock length in seconds; each further failure doubles it')
    parser.add_argument('--login-lock-max', type=int, default=3600,
                        help='ceiling for the exponential login backoff in seconds')
    parser.add_argument('--ip-allowlist', default='',
                        help='optional comma-separated IP/CIDR allowlist for TCP peers; '
                             'empty allows every address, loopback is always allowed')
    parser.add_argument('--cleanup-interval', type=int, default=DEFAULT_CLEANUP_INTERVAL,
                        help='seconds between opportunistic expired-row cleanups on writes; '
                             '0 cleans on every write')
    parser.add_argument('--trusted-proxy', default='',
                        help='comma-separated reverse-proxy IP/CIDR list allowed to supply '
                             'X-Forwarded-For for hosted event-vote per-device keys; '
                             'empty trusts the TCP peer address only')
    parser.add_argument('--designer-key', default=os.environ.get('ISEKAI_DESIGNER_KEY', ''),
                        help='admin key for the server-mode event designer (/designer.html); '
                             'defaults to env ISEKAI_DESIGNER_KEY; empty disables designer login')
    args = parser.parse_args(argv)
    try:
        api = Api(args.db, allow_origins=args.allow_origin,
                  cookie_secure=args.cookie_secure, cookie_samesite=args.cookie_samesite,
                  login_lock_threshold=args.login_lock_threshold,
                  login_lock_base=args.login_lock_base, login_lock_max=args.login_lock_max,
                  ip_allowlist=args.ip_allowlist, cleanup_interval=args.cleanup_interval,
                  trusted_proxies=args.trusted_proxy, designer_key=args.designer_key)
    except ValueError as error:
        parser.error(str(error))
    api.init_db()
    Handler.api = api
    try:
        server = server_class_for(args.bind)((args.bind, args.port), Handler)
    except OSError as error:
        parser.error('cannot listen on %s:%d: %s' % (args.bind, args.port, error))
    host_header = ('[%s]' % args.bind if ':' in args.bind else args.bind) + ':%d' % args.port
    secure, same_site = api.cookie_policy(None, host_header)
    display_host = args.bind
    if display_host in ('0.0.0.0', '::', ''):
        display_host = '127.0.0.1'
    elif ':' in display_host and not display_host.startswith('['):
        display_host = '[%s]' % display_host
    warnings = (['allow-origin is *; credentialed CORS stays limited to loopback origins and file:// only while reached on a loopback Host']
                if '*' in api.allow_origins else [])
    if not secure:
        warnings.append('session cookies are not Secure; serve the API over TLS or pass --cookie-secure on')
    if not is_loopback(args.bind):
        warnings.append('server is listening on a non-loopback address (%s); put TLS in front and keep --allow-origin explicit' % args.bind)
    if api.ip_allowlist:
        warnings.append('--ip-allowlist matches the TCP peer address only; X-Forwarded-For is not trusted '
                        'there (only --trusted-proxy supplies the event-vote IP), so allowlist a reverse proxy '
                        'address or enforce end-user IPs at the proxy/firewall')
    print(json.dumps({
        'ok': True,
        'url': 'http://%s:%d/api/v1' % (display_host, args.port),
        'bind': args.bind,
        'db': args.db,
        'allowOrigin': api.allow_origins,
        'ipAllowlist': [str(net) for net in api.ip_allowlist],
        'trustedProxies': [str(net) for net in api.trusted_proxies],
        'designerKeyConfigured': bool(api.designer_key),
        'cookies': {'secure': secure, 'sameSite': same_site},
        'loginLock': {'threshold': api.login_lock_threshold, 'baseSeconds': api.login_lock_base,
                      'maxSeconds': api.login_lock_max},
        'persistence': {'engine': 'sqlite', 'sharedState': ['auth_rate', 'auth_login_fails'],
                        'replayTtlSeconds': REPLAY_TTL_SECONDS,
                        'cleanupIntervalSeconds': api.cleanup_interval},
        'warnings': warnings,
    }))
    server.serve_forever()


if __name__ == '__main__':
    main()
