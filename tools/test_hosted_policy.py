#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
ADR-0058 / ADR-0059 / ADR-0064 security decision units: origin honouring, cookie
policy, login backoff, IP allowlist, persisted rate/lock state, expired-row
cleanup, and the forbidden-field gate.

No browser and no argon2. The origin/cookie/allowlist checks need no database at
all; the lock, rate-limit and cleanup checks use a throwaway SQLite file under
the system temp directory (created and removed by this script), because ADR-0064
moved that state out of process memory and into the hosted database. The whole
file stays in the fast gate (and therefore in CI on every push).
"""
from __future__ import print_function

import atexit
import json
import os
import shutil
import sqlite3
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'server'))
sys.path.insert(0, str(ROOT / 'tools'))

import api_v1  # noqa: E402

FAILS = []
TMP_DIR = tempfile.mkdtemp(prefix='isekai-hosted-policy-')
atexit.register(shutil.rmtree, TMP_DIR, True)


def check(label, cond, extra=''):
    print(('  OK   ' if cond else '  FAIL ') + label + ('' if cond else ' :: ' + repr(extra)))
    if not cond:
        FAILS.append(label)


def api(**kwargs):
    """An Api that never touches a database: for the pure decision functions."""
    return api_v1.Api(':memory:', **kwargs)


def fresh_db(name, **kwargs):
    """A throwaway v4 auth database with the ADR-0064 tables, ready for queries."""
    path = os.path.join(TMP_DIR, name)
    for suffix in ('', '-wal', '-shm'):
        try:
            os.unlink(path + suffix)
        except OSError:
            pass
    instance = api_v1.Api(path, **kwargs)
    instance.init_db()
    return instance, path


def iso_at(epoch):
    return api_v1.iso_from_epoch(epoch)


def main():
    wildcard = api()
    named = api(allow_origins='https://game.example')

    # --- file:// is only as local as the address it reached us on ---
    check('file:// honoured on loopback Host', wildcard.dev_origin('file://', '127.0.0.1:8896') is True)
    check('file:// honoured on localhost Host', wildcard.dev_origin('file://', 'localhost:8896') is True)
    check('file:// refused on a named Host', wildcard.dev_origin('file://', 'api.example.com') is False)
    check('file:// refused on a LAN Host', wildcard.dev_origin('file://', '192.168.1.5:8896') is False)
    check('null origin follows the same rule', wildcard.dev_origin('null', 'api.example.com') is False)
    check('empty origin is not echoed by name', wildcard.cors_origin('', 'api.example.com') is None)
    check('ipv6 loopback Host counts', wildcard.dev_origin('file://', '[::1]:8896') is True)

    # --- credentialed CORS never gets a wildcard ---
    check('wildcard echoes file:// on loopback', wildcard.cors_origin('file://', '127.0.0.1:8896') == 'file://')
    check('wildcard echoes loopback page origin', wildcard.cors_origin('http://127.0.0.1:5173', 'api.example.com') == 'http://127.0.0.1:5173')
    check('wildcard does not echo arbitrary site', wildcard.cors_origin('https://evil.test', 'api.example.com') is None)
    check('wildcard does not echo the API host as an origin', wildcard.cors_origin('http://elsewhere.test', '127.0.0.1:8896') is None)
    check('allowlist echoes exactly', named.cors_origin('https://game.example', 'api.example.com') == 'https://game.example')
    check('allowlist rejects the rest', named.cors_origin('https://evil.test', 'api.example.com') is None)
    check('allowlist rejects file:// too', named.cors_origin('file://', '127.0.0.1:8896') is None)
    check('API host echoes itself without configuration',
          wildcard.cors_origin('http://api.example.com', 'api.example.com:8896') == 'http://api.example.com')
    check('a lookalike loopback name is not loopback', wildcard.dev_origin('http://127.example.com', 'api.example.com') is False)
    check('a lookalike numeric suffix is not loopback', api_v1.is_loopback('127.0.0.1.evil.com') is False)

    # --- the Origin gate for mutations, including the Referer fallback ---
    check('mutation from allowlisted origin', named.origin_allowed('https://game.example', None, 'api.example.com') is True)
    check('mutation with only a good Referer', named.origin_allowed(None, 'https://game.example/play', 'api.example.com') is True)
    check('mutation with a bad Referer', named.origin_allowed(None, 'https://evil.test/x', 'api.example.com') is False)
    check('mutation with neither', named.origin_allowed(None, None, 'api.example.com') is False)
    check('mutation from file:// off-loopback denied', wildcard.origin_allowed('file://', None, 'api.example.com') is False)
    check('garbage origin does not crash', wildcard.origin_allowed('not a url', None, '127.0.0.1:8896') is False)

    # --- ADR-0108: event-vote client IP only trusts XFF from configured proxies ---
    direct_votes = api()
    proxy_votes = api(trusted_proxies='127.0.0.1/32,::1/128')
    check('without trusted proxies XFF is ignored for votes',
          direct_votes.vote_client_ip('127.0.0.1', '203.0.113.9') == '127.0.0.1',
          direct_votes.vote_client_ip('127.0.0.1', '203.0.113.9'))
    check('a trusted loopback proxy may supply the voter IP',
          proxy_votes.vote_client_ip('127.0.0.1', '203.0.113.9') == '203.0.113.9',
          proxy_votes.vote_client_ip('127.0.0.1', '203.0.113.9'))
    check('a non-trusted peer cannot spoof XFF for votes',
          proxy_votes.vote_client_ip('198.51.100.7', '203.0.113.9') == '198.51.100.7',
          proxy_votes.vote_client_ip('198.51.100.7', '203.0.113.9'))
    check('XFF chain is walked right-to-left so a spoofed left entry is ignored',
          proxy_votes.vote_client_ip('127.0.0.1', '198.51.100.99, 203.0.113.10') == '203.0.113.10',
          proxy_votes.vote_client_ip('127.0.0.1', '198.51.100.99, 203.0.113.10'))
    check('IPv4-mapped peer and XFF entries normalise to IPv4',
          proxy_votes.vote_client_ip('::ffff:127.0.0.1', '::ffff:203.0.113.11') == '203.0.113.11',
          proxy_votes.vote_client_ip('::ffff:127.0.0.1', '::ffff:203.0.113.11'))
    check('malformed XFF falls back to the trusted peer address',
          proxy_votes.vote_client_ip('127.0.0.1', 'not-an-ip') == '127.0.0.1',
          proxy_votes.vote_client_ip('127.0.0.1', 'not-an-ip'))
    vote_key_a = api_v1.vote_ip_key('203.0.113.9')
    vote_key_b = api_v1.vote_ip_key('203.0.113.10')
    check('vote key is a stable non-raw-IP digest',
          vote_key_a.startswith('ip:') and vote_key_a != vote_key_b and '203.0.113.9' not in vote_key_a,
          vote_key_a)
    check('vote key normalises IPv4-mapped addresses',
          api_v1.vote_ip_key('::ffff:203.0.113.9') == vote_key_a)
    try:
        api(trusted_proxies='not-a-cidr')
        check('Api construction rejects a malformed trusted-proxy list', False, 'no error')
    except ValueError as error:
        check('Api construction rejects a malformed trusted-proxy list', '--trusted-proxy' in str(error), str(error))

    # --- cookie flags ---
    plain_loop = api()
    check('loopback http is treated as trustworthy', plain_loop.cookie_policy(None, '127.0.0.1:8896') == (True, 'None'))
    check('forwarded https is trustworthy', plain_loop.cookie_policy('https', 'api.example.com') == (True, 'None'))
    check('forwarded list takes the first hop', plain_loop.cookie_policy('https, http', 'api.example.com') == (True, 'None'))
    check('plain named http stays insecure Lax', plain_loop.cookie_policy(None, 'api.example.com') == (False, 'Lax'))
    check('secure=on forces Secure', api(cookie_secure='on').cookie_policy(None, 'api.example.com')[0] is True)
    check('secure=off downgrades to Lax', api(cookie_secure='off').cookie_policy('https', 'api.example.com') == (False, 'Lax'))
    check('explicit samesite wins', api(cookie_samesite='strict').cookie_policy('https', 'api.example.com') == (True, 'Strict'))
    check('lax keeps Secure when trustworthy', api(cookie_samesite='lax').cookie_policy('https', 'api.example.com') == (True, 'Lax'))

    # --- cookie strings carry every attribute a browser needs ---
    cookies = plain_loop.session_cookies({'access': 'AAA', 'refresh': 'BBB'}, True, 'None')
    check('two cookies', len(cookies) == 2, cookies)
    check('access cookie path scoped', 'Path=/api/v1;' in cookies[0] and 'HttpOnly' in cookies[0], cookies[0])
    check('refresh cookie path narrower', 'Path=/api/v1/auth/refresh;' in cookies[1], cookies[1])
    check('both Secure and SameSite=None', all('Secure' in c and 'SameSite=None' in c for c in cookies), cookies)
    access_only = plain_loop.session_cookies({'access': 'AAA'}, True, 'None')
    check('access-only refresh reissues only the access cookie',
          len(access_only) == 1 and access_only[0].startswith('isekai_at=') and 'isekai_rt=' not in access_only[0],
          access_only)
    cleared = plain_loop.clear_cookies(True, 'None')
    check('clear uses Max-Age=0 on the same paths',
          all('Max-Age=0' in c for c in cleared) and 'Path=/api/v1;' in cleared[0], cleared)

    # --- ADR-0064: optional IP allowlist (loopback always admitted) ---
    allow_nets = api_v1.parse_ip_allowlist(' 10.0.0.0/8, 192.168.1.10 , 2001:db8::/32 ')
    check('allowlist parses CIDRs, single hosts and IPv6',
          [str(n) for n in allow_nets] == ['10.0.0.0/8', '192.168.1.10/32', '2001:db8::/32'], allow_nets)
    check('empty allowlist admits everything', api_v1.ip_allowed('203.0.113.9', []) is True)
    check('loopback v4 always admitted', api_v1.ip_allowed('127.0.0.1', allow_nets) is True)
    check('loopback v6 always admitted', api_v1.ip_allowed('::1', allow_nets) is True)
    check('mapped loopback is still loopback', api_v1.ip_allowed('::ffff:127.0.0.1', allow_nets) is True)
    check('allowlisted v4 network matches', api_v1.ip_allowed('10.1.2.3', allow_nets) is True)
    check('allowlisted single host matches', api_v1.ip_allowed('192.168.1.10', allow_nets) is True)
    check('single host does not widen to its neighbours', api_v1.ip_allowed('192.168.1.11', allow_nets) is False)
    check('allowlisted v6 network matches', api_v1.ip_allowed('2001:db8::5', allow_nets) is True)
    check('outside address refused', api_v1.ip_allowed('203.0.113.9', allow_nets) is False)
    check('mapped v4 address matches an IPv4 CIDR', api_v1.ip_allowed('::ffff:10.1.2.3', allow_nets) is True)
    check('garbage peer is refused when an allowlist is set', api_v1.ip_allowed('not-an-ip', allow_nets) is False)
    v6_only = api_v1.parse_ip_allowlist('2001:db8::/32')
    check('IPv4 peer is not matched by an IPv6 CIDR', api_v1.ip_allowed('10.0.0.1', v6_only) is False)
    mapped_nets = api_v1.parse_ip_allowlist('::ffff:10.0.0.0/104')
    check('mapped-form IPv4 CIDR folds back to IPv4',
          [str(n) for n in mapped_nets] == ['10.0.0.0/8'], mapped_nets)
    check('mapped-form IPv4 CIDR matches a normal IPv4 peer',
          api_v1.ip_allowed('10.5.6.7', mapped_nets) is True)
    check('Api defaults to no allowlist', api().ip_allowed('203.0.113.9') is True)
    restricted = api(ip_allowlist='10.0.0.0/8')
    check('Api allowlist admits a matching peer', restricted.ip_allowed('10.9.8.7') is True)
    check('Api allowlist refuses an outside peer', restricted.ip_allowed('203.0.113.9') is False)
    check('Api allowlist still admits loopback', restricted.ip_allowed('127.0.0.1') is True)
    for bad_spec in ('10.0.0.0/33', 'not-an-ip', '300.0.0.1', '10.0.0.0/abc'):
        try:
            api_v1.parse_ip_allowlist(bad_spec)
            check('rejects malformed allowlist entry ' + bad_spec, False, 'accepted')
        except ValueError as error:
            check('rejects malformed allowlist entry ' + bad_spec, bad_spec in str(error), str(error))
    try:
        api(ip_allowlist='not-an-ip')
        check('Api construction rejects a malformed allowlist', False, 'accepted')
    except ValueError as error:
        check('Api construction rejects a malformed allowlist', 'ip-allowlist' in str(error), str(error))

    # The handler's outermost gate: a peer outside the allowlist is refused with
    # IP_DENIED before routing, an allowlisted peer and loopback fall through, and
    # the refusal is audited. A bare Handler instance is enough to exercise it.
    gate, gate_db = fresh_db('ip-gate.db', ip_allowlist='10.0.0.0/8')
    handler = api_v1.Handler.__new__(api_v1.Handler)
    handler.api = gate
    handler.path = '/api/v1/profile'
    handler.headers = {}
    handler.client_address = ('203.0.113.9', 50000)
    try:
        handler._guard_ip()
        check('handler refuses a peer outside the allowlist', False, 'allowed')
    except api_v1.StoreError as error:
        check('handler refuses a peer outside the allowlist',
              error.code == 'IP_DENIED' and error.status == 403, (error.code, error.status))
    handler.client_address = ('10.1.2.3', 50000)
    try:
        handler._guard_ip()
        check('handler admits an allowlisted peer', True)
    except api_v1.StoreError as error:
        check('handler admits an allowlisted peer', False, error.code)
    handler.client_address = ('127.0.0.1', 50000)
    try:
        handler._guard_ip()
        check('handler admits loopback even with an allowlist', True)
    except api_v1.StoreError as error:
        check('handler admits loopback even with an allowlist', False, error.code)
    con = sqlite3.connect(gate_db)
    try:
        audited = [row[0] for row in con.execute("SELECT event FROM auth_audit WHERE event = 'ip_denied'")]
    finally:
        con.close()
    check('an IP refusal is audited once', len(audited) == 1, audited)

    # --- login backoff (ADR-0059) persisted in SQLite (ADR-0064) ---
    locker, locker_db = fresh_db('lock.db', login_lock_threshold=3, login_lock_base=60, login_lock_max=600)
    key = ('player', '127.0.0.1')
    check('clean account is usable', locker.login_locked(key) == 0)
    locker.login_failed(key)
    locker.login_failed(key)
    check('under threshold is usable', locker.login_locked(key) == 0)
    fails, until = locker.login_failed(key)
    check('threshold locks', fails == 3 and until > time.time(), (fails, until))
    check('lock is reported in seconds', 0 < locker.login_locked(key) <= 60, locker.login_locked(key))
    locker.login_failed(key)
    check('backoff doubles', locker.login_locked(key) > 60, locker.login_locked(key))
    for _ in range(12):
        locker.login_failed(key)
    check('backoff is capped', locker.login_locked(key) <= 600, locker.login_locked(key))
    # A brand-new Api over the same database file is what a restart looks like:
    # the lock is a row now, so it must still hold and carry the same count.
    restarted = api_v1.Api(locker_db, login_lock_threshold=3, login_lock_base=60, login_lock_max=600)
    restarted.init_db()
    check('lock survives a restart (new Api, same DB)', restarted.login_locked(key) > 0, restarted.login_locked(key))
    check('failure count survives a restart', restarted.login_state(key)[0] >= 3, restarted.login_state(key))
    restarted.login_succeeded(key)
    check('success clears the record for every instance',
          locker.login_locked(key) == 0 and restarted.login_locked(key) == 0,
          (locker.login_locked(key), restarted.login_locked(key)))

    # A different IP must not freeze a name for everyone.
    other, _ = fresh_db('lock-other.db', login_lock_threshold=1, login_lock_base=60)
    other.login_failed(('player', '10.0.0.1'))
    check('lock is per (login, ip)', other.login_locked(('player', '10.0.0.2')) == 0,
          other.login_locked(('player', '10.0.0.2')))
    check('the same ip stays locked', other.login_locked(('player', '10.0.0.1')) > 0)

    # An expired window restarts at the threshold, not at zero, so pacing attempts
    # to exactly the lock length still pays for every attempt.
    paced, _ = fresh_db('lock-paced.db', login_lock_threshold=2, login_lock_base=1, login_lock_max=1)
    check('clean paced account usable', paced.login_locked(key) == 0)
    paced.login_failed(key)
    paced.login_failed(key)
    check('short lock engaged', paced.login_locked(key) > 0, paced.login_locked(key))
    time.sleep(1.2)
    check('window expired', paced.login_locked(key) == 0, paced.login_locked(key))
    paced.login_failed(key)
    check('one failure after expiry re-locks', paced.login_locked(key) > 0 and paced.login_state(key)[0] >= 2,
          paced.login_state(key))

    # --- ADR-0064: rate buckets live in SQLite too ---
    rate_a, rate_db = fresh_db('rate.db')
    check('first hit allowed', rate_a.rate_allow('auth', '10.0.0.1', 2, 60) is True)
    check('second hit allowed', rate_a.rate_allow('auth', '10.0.0.1', 2, 60) is True)
    check('third hit refused', rate_a.rate_allow('auth', '10.0.0.1', 2, 60) is False)
    rate_b = api_v1.Api(rate_db)
    check('a second Api instance shares the bucket', rate_b.rate_allow('auth', '10.0.0.1', 2, 60) is False)
    check('another key keeps its own budget', rate_b.rate_allow('auth', '10.0.0.2', 2, 60) is True)
    rate_c = api_v1.Api(rate_db)
    rate_c.init_db()
    check('a restarted Api still sees the bucket', rate_c.rate_allow('auth', '10.0.0.1', 2, 60) is False)
    short, _ = fresh_db('rate-short.db')
    check('short window admits the first hit', short.rate_allow('write', '10.0.0.9', 1, 0.3) is True)
    check('short window refuses the second hit', short.rate_allow('write', '10.0.0.9', 1, 0.3) is False)
    time.sleep(0.4)
    check('window expiry admits again', short.rate_allow('write', '10.0.0.9', 1, 0.3) is True)

    # --- ADR-0064: expired-row cleanup keeps the idempotency/refresh windows ---
    cleaner, cleaner_db = fresh_db('cleanup.db')
    now_ts = time.time()
    old = iso_at(now_ts - 2 * 86400)
    future = iso_at(now_ts + 3600)
    stray = os.path.join(TMP_DIR, 'expired-bundle.sqlite')
    live = os.path.join(TMP_DIR, 'live-bundle.sqlite')
    for path in (stray, live):
        with open(path, 'w') as handle:
            handle.write('placeholder')
    con = sqlite3.connect(cleaner_db)
    try:
        con.execute("INSERT INTO accounts(id, guest_id, display_name, password_hash, status, created_at, updated_at) "
                    "VALUES ('acct_clean', 'guest-clean', 'cleaner', 'x', 'active', ?, ?)", (old, old))
        con.execute("INSERT INTO profiles(id, account_id, guest_id, kind, display_name, revision, created_at, updated_at) "
                    "VALUES ('prof_clean', 'acct_clean', 'guest-clean', 'bound-account', 'cleaner', 0, ?, ?)", (old, old))

        def session(sid, refresh_expires, expires, revoked=None):
            con.execute(
                'INSERT INTO auth_sessions(session_id, account_id, profile_id, access_hash, refresh_hash, csrf_token, '
                'created_at, last_seen_at, expires_at, refresh_expires_at, revoked_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
                (sid, 'acct_clean', 'prof_clean', 'ah_' + sid, 'rh_' + sid, 'csrf_' + sid,
                 old, old, expires, refresh_expires, revoked))

        session('sid_expired', old, old)
        session('sid_revoked', future, future, old)
        session('sid_lapsed', future, old)      # access lapsed, refresh alive: /auth/refresh needs it
        session('sid_live', future, future)
        for rid, created in (('stale-replay', iso_at(now_ts - 25 * 3600)),
                             ('fresh-23h', iso_at(now_ts - 23 * 3600)),
                             ('fresh-now', iso_at(now_ts))):
            con.execute('INSERT INTO request_replays(account_id, request_id, method, path, status, response_json, created_at) '
                        'VALUES (?,?,?,?,?,?,?)',
                        ('acct_clean', rid, 'PUT', '/api/v1/profile', 200, '{}', created))
        for token, path, expires in (
                ('tok_expired', stray, old),
                ('tok_expired_missing', os.path.join(TMP_DIR, 'already-gone.sqlite'), old),
                ('tok_live', live, future)):
            con.execute('INSERT INTO import_tokens(token, account_id, profile_id, file_path, file_hash, '
                        'source_revision, created_at, expires_at) VALUES (?,?,?,?,?,?,?,?)',
                        (token, 'acct_clean', 'prof_clean', path, 'h_' + token, 0, old, expires))
        con.execute("INSERT INTO auth_rate(bucket, key, expires_at) VALUES ('auth', '198.51.100.7', ?)", (now_ts - 30,))
        con.execute("INSERT INTO auth_rate(bucket, key, expires_at) VALUES ('auth', '198.51.100.8', ?)", (now_ts + 300,))
        con.execute("INSERT INTO auth_login_fails(login_key, ip_key, fails, locked_until, updated_at) "
                    "VALUES ('old-caller', '1.2.3.4', 5, ?, ?)", (now_ts - 120, now_ts - 2 * 86400))
        con.execute("INSERT INTO auth_login_fails(login_key, ip_key, fails, locked_until, updated_at) "
                    "VALUES ('recent-caller', '1.2.3.4', 5, ?, ?)", (now_ts - 120, now_ts))
        con.execute("INSERT INTO auth_login_fails(login_key, ip_key, fails, locked_until, updated_at) "
                    "VALUES ('active-caller', '1.2.3.4', 5, ?, ?)", (now_ts + 600, now_ts - 2 * 86400))
        con.commit()
    finally:
        con.close()

    # The replay window is enforced on read too, so an expired row that cleanup
    # has not reached yet cannot be replayed and a fresh one still is.
    check('an expired replay is ignored before cleanup',
          cleaner.replay_get('acct_clean', 'stale-replay', 'PUT', '/api/v1/profile') is None)
    check('a fresh replay is still replayed',
          cleaner.replay_get('acct_clean', 'fresh-now', 'PUT', '/api/v1/profile') == (200, {}),
          cleaner.replay_get('acct_clean', 'fresh-now', 'PUT', '/api/v1/profile'))

    report = cleaner.cleanup_expired(now_ts)
    check('cleanup reports sessions/revoked rows', report['sessions'] == 2, report)
    check('cleanup reports the stale replay', report['replays'] == 1, report)
    check('cleanup reports expired import tokens and collected file paths',
          report['importTokens'] == 2 and report['importFiles'] == 2, report)
    check('cleanup reports the expired rate row', report['rateRows'] == 1, report)
    check('cleanup reports only the long-expired lock row', report['loginFails'] == 1, report)

    con = sqlite3.connect(cleaner_db)
    try:
        sessions = sorted(row[0] for row in con.execute('SELECT session_id FROM auth_sessions'))
        replays = sorted(row[0] for row in con.execute('SELECT request_id FROM request_replays'))
        tokens = [row[0] for row in con.execute('SELECT token FROM import_tokens')]
        rates = [row[0] for row in con.execute('SELECT key FROM auth_rate')]
        fails = sorted(row[0] for row in con.execute('SELECT login_key FROM auth_login_fails'))
    finally:
        con.close()
    check('expired/revoked sessions removed, lapsed-access and live sessions kept',
          sessions == ['sid_lapsed', 'sid_live'], sessions)
    check('replays inside the 24h window kept, older one removed',
          replays == ['fresh-23h', 'fresh-now'], replays)
    check('expired import tokens removed, live token kept', tokens == ['tok_live'], tokens)
    check('expired rate row removed, live one kept', rates == ['198.51.100.8'], rates)
    check('long-expired lock row removed, recent-expiry memory and active lock kept',
          fails == ['active-caller', 'recent-caller'], fails)
    check('expired import token file deleted', os.path.exists(stray) is False)
    check('live import token file kept', os.path.exists(live) is True)

    # Startup cleanup: init_db on an existing database collects expired rows
    # before the process serves anything.
    starter, starter_db = fresh_db('startup.db')
    con = sqlite3.connect(starter_db)
    try:
        con.execute('INSERT INTO request_replays(account_id, request_id, method, path, status, response_json, created_at) '
                    "VALUES ('acct', 'old-replay', 'PUT', '/api/v1/profile', 200, '{}', ?)", (old,))
        con.execute('INSERT INTO request_replays(account_id, request_id, method, path, status, response_json, created_at) '
                    "VALUES ('acct', 'live-replay', 'PUT', '/api/v1/profile', 200, '{}', ?)", (iso_at(now_ts),))
        con.commit()
    finally:
        con.close()
    restarted_cleaner = api_v1.Api(starter_db)
    restarted_cleaner.init_db()
    con = sqlite3.connect(starter_db)
    try:
        remaining = [row[0] for row in con.execute('SELECT request_id FROM request_replays')]
    finally:
        con.close()
    check('startup cleanup deletes the expired replay row', remaining == ['live-replay'], remaining)
    check('startup cleanup keeps the live replay row',
          restarted_cleaner.replay_get('acct', 'live-replay', 'PUT', '/api/v1/profile') == (200, {}))

    # The throttled opportunity path used by the handlers: default interval does
    # nothing within the interval, interval 0 cleans on the next call.
    throttled, throttled_db = fresh_db('throttle.db', cleanup_interval=60)
    con = sqlite3.connect(throttled_db)
    try:
        con.execute('INSERT INTO request_replays(account_id, request_id, method, path, status, response_json, created_at) '
                    "VALUES ('acct', 'throttled-old', 'PUT', '/api/v1/profile', 200, '{}', ?)", (old,))
        con.commit()
    finally:
        con.close()
    check('throttled maybe_cleanup does nothing within the interval', throttled.maybe_cleanup() is None)
    con = sqlite3.connect(throttled_db)
    try:
        still = con.execute("SELECT count(*) FROM request_replays WHERE request_id = 'throttled-old'").fetchone()[0]
    finally:
        con.close()
    check('throttled cleanup left the row for later', still == 1, still)
    unthrottled, unthrottled_db = fresh_db('unthrottled.db', cleanup_interval=0)
    con = sqlite3.connect(unthrottled_db)
    try:
        con.execute('INSERT INTO request_replays(account_id, request_id, method, path, status, response_json, created_at) '
                    "VALUES ('acct', 'eager-old', 'PUT', '/api/v1/profile', 200, '{}', ?)", (old,))
        con.commit()
    finally:
        con.close()
    eager = unthrottled.maybe_cleanup()
    check('cleanup_interval 0 cleans on the next opportunity', eager and eager['replays'] == 1, eager)
    con = sqlite3.connect(unthrottled_db)
    try:
        gone = con.execute("SELECT count(*) FROM request_replays WHERE request_id = 'eager-old'").fetchone()[0]
    finally:
        con.close()
    check('eager cleanup actually removed the row', gone == 0, gone)

    # --- forbidden fields ---
    for field in ('userId', 'accountId', 'profileId', 'passwordHash', 'sessionToken',
                  'accessToken', 'serverInternalId', 'admin', 'permissions', 'network',
                  'ownerId', 'aiKey'):
        try:
            api_v1.reject_forbidden({field: 'x'})
            check('rejects ' + field, False, 'accepted')
        except api_v1.StoreError as e:
            check('rejects ' + field, e.code == 'VALIDATION_FAILED' and field in e.message, (e.code, e.message))
    try:
        api_v1.reject_forbidden({'refreshToken': 'x'})
        check('refreshToken stays submittable', True)
    except api_v1.StoreError as e:
        check('refreshToken stays submittable', False, e.code)
    try:
        api_v1.reject_forbidden({'state': {'permissions': ['storage'], 'network': {'domains': []}}})
        check('nested plugin vocabulary untouched', True)
    except api_v1.StoreError as e:
        check('nested plugin vocabulary untouched', False, e.code)
    try:
        api_v1.reject_forbidden({'profile': {'level': 3}, 'reason': 'checkpoint'})
        check('ordinary body accepted', True)
    except api_v1.StoreError as e:
        check('ordinary body accepted', False, e.code)
    api_v1.reject_forbidden(None)
    api_v1.reject_forbidden([])
    check('non-dict bodies are inert', True)

    # --- ADR-0108: v5 -> v6 migration reads legacy votes before stripping them ---
    migrate_db = os.path.join(TMP_DIR, 'migrate-v5-v6.db')
    mcon = sqlite3.connect(migrate_db)
    try:
        mcon.executescript((ROOT / 'tools' / 'fixtures' / 'schema-v5.sql').read_text(encoding='utf-8'))
        mcon.execute("INSERT INTO schema_meta(key, value) VALUES ('schema_version', '5')")
        mcon.execute("INSERT INTO schema_meta(key, value) VALUES ('store_kind', 'hosted')")
        ts = '2026-01-01T00:00:00Z'
        for pid in ('profile_m1', 'profile_m2'):
            mcon.execute(
                'INSERT INTO profiles(id, account_id, guest_id, kind, display_name, revision, created_at, updated_at) '
                'VALUES (?, NULL, ?, ?, NULL, 2, ?, ?)',
                (pid, 'guest_' + pid, 'local-guest', ts, ts))
        state1 = {'profile': {'level': 3, 'eventVotes': {'xiuxian:2000001': 1, 'magic:1000002': -1, 'badworld:9': 1, 'xiuxian:': 1}}, 'activeRun': None, 'awardRain': None, 'pluginState': {}}
        state2 = {'profile': {'level': 1, 'eventVotes': {'xiuxian:2000001': 1, 'xiuxian:2000002': -1}}, 'activeRun': None, 'awardRain': None, 'pluginState': {}}
        mcon.execute('INSERT INTO save_state(profile_id, data_json, updated_at) VALUES (?, ?, ?)', ('profile_m1', json.dumps(state1), ts))
        mcon.execute('INSERT INTO save_state(profile_id, data_json, updated_at) VALUES (?, ?, ?)', ('profile_m2', json.dumps(state2), ts))
        mcon.commit()
    finally:
        mcon.close()
    migrated = api_v1.Api(migrate_db)
    migrated.init_db()
    api_v1.Api(migrate_db).init_db()  # second open must be a no-op (no double counting)
    mcon = sqlite3.connect(migrate_db)
    try:
        version = mcon.execute("SELECT value FROM schema_meta WHERE key='schema_version'").fetchone()[0]
        votes = mcon.execute('SELECT voter_key, world, event_id, value FROM event_votes ORDER BY world, event_id, voter_key').fetchall()
        stats = mcon.execute('SELECT world, event_id, like_delta, dislike_delta FROM event_stats ORDER BY world, event_id').fetchall()
        profiles_json = [json.loads(row[0]) for row in mcon.execute('SELECT data_json FROM save_state ORDER BY profile_id')]
    finally:
        mcon.close()
    check('v5 db migrates to schema 6', version == '6', version)
    check('legacy profile votes move into event_votes',
          votes == [('profile:profile_m1', 'magic', '1000002', -1),
                    ('profile:profile_m1', 'xiuxian', '2000001', 1),
                    ('profile:profile_m2', 'xiuxian', '2000001', 1),
                    ('profile:profile_m2', 'xiuxian', '2000002', -1)], votes)
    check('legacy votes aggregate across profiles',
          stats == [('magic', '1000002', 0, 1), ('xiuxian', '2000001', 2, 0), ('xiuxian', '2000002', 0, 1)], stats)
    check('migration strips eventVotes from profile JSON',
          all('eventVotes' not in p['profile'] and p['profile'].get('level') in (1, 3) for p in profiles_json),
          profiles_json)

    # --- ADR-0116: server-mode event designer admin key ---
    designer_api = api(designer_key='secret-key')
    check('designer key verifies', designer_api.verify_designer_key({'key': 'secret-key'}).get('designer') is True)
    for label, body, code, status in [
        ('wrong designer key rejected', {'key': 'wrong'}, 'ADMIN_KEY_INVALID', 403),
        ('empty designer key rejected', {'key': ''}, 'ADMIN_KEY_INVALID', 403),
    ]:
        try:
            designer_api.verify_designer_key(body)
            check(label, False, 'no error')
        except api_v1.StoreError as exc:
            check(label, exc.code == code and exc.status == status, (exc.code, exc.status))
    try:
        api(designer_key='').verify_designer_key({'key': 'anything'})
        check('unconfigured designer key returns 503', False, 'no error')
    except api_v1.StoreError as exc:
        check('unconfigured designer key returns 503', exc.code == 'SERVER_UNAVAILABLE' and exc.status == 503, (exc.code, exc.status))
    old_env = os.environ.get('ISEKAI_DESIGNER_KEY')
    try:
        os.environ['ISEKAI_DESIGNER_KEY'] = 'env-secret'
        check('designer key falls back to ISEKAI_DESIGNER_KEY', api(designer_key=None).verify_designer_key({'key': 'env-secret'}).get('designer') is True)
    finally:
        if old_env is None:
            os.environ.pop('ISEKAI_DESIGNER_KEY', None)
        else:
            os.environ['ISEKAI_DESIGNER_KEY'] = old_env
    # handler route wiring: real loopback HTTP POST -> origin guard + JSON + status codes
    import threading
    from http.server import ThreadingHTTPServer
    from urllib.request import Request, urlopen
    from urllib.error import HTTPError
    route_api, route_db = fresh_db('designer-route.db', allow_origins='*', designer_key='secret-key')
    class RouteHandler(api_v1.Handler):
        api = route_api
    route_server = ThreadingHTTPServer(('127.0.0.1', 0), RouteHandler)
    route_thread = threading.Thread(target=route_server.serve_forever, kwargs={'poll_interval': 0.02})
    route_thread.daemon = True
    route_thread.start()
    try:
        origin = 'http://127.0.0.1:%d' % route_server.server_address[1]
        endpoint = origin + '/api/v1/admin/designer/verify'
        def post(body, hdr_origin=origin):
            data = json.dumps(body).encode('utf-8')
            req = Request(endpoint, data=data, method='POST', headers={
                'Content-Type': 'application/json; charset=utf-8', 'Origin': hdr_origin,
            })
            try:
                with urlopen(req, timeout=5) as resp:
                    return resp.status, json.loads(resp.read().decode('utf-8'))
            except HTTPError as exc:
                return exc.code, json.loads(exc.read().decode('utf-8'))
        st, payload = post({'key': 'secret-key'})
        check('designer verify route success', st == 200 and payload.get('ok') is True and payload.get('data', {}).get('designer') is True, (st, payload))
        st, payload = post({'key': 'nope'})
        check('designer verify route wrong key 403', st == 403 and payload.get('error', {}).get('code') == 'ADMIN_KEY_INVALID', (st, payload))
        st, payload = post({'key': 'secret-key'}, hdr_origin='https://evil.example')
        check('designer verify route denies foreign origin', st == 403 and payload.get('error', {}).get('code') == 'ORIGIN_DENIED', (st, payload))
    finally:
        route_server.shutdown()
        route_server.server_close()

    # --- helpers ---
    check('request_host strips port', api_v1.request_host('127.0.0.1:8896') == '127.0.0.1')
    check('request_host handles ipv6', api_v1.request_host('[::1]:8896') == '::1')
    check('is_loopback covers 127/8', api_v1.is_loopback('127.5.5.5') is True)
    check('is_loopback rejects lookalikes', api_v1.is_loopback('127.example.com') is False)
    check('referer_origin reduces to origin', api_v1.referer_origin('https://game.example/a?b=1') == 'https://game.example')
    check('referer_origin rejects junk', api_v1.referer_origin('garbage') is None)
    check('cookie parser keeps both', api_v1.parse_cookies('a=1; isekai_at=xyz; Path') == {'a': '1', 'isekai_at': 'xyz'})

    print('\nHOSTED POLICY TEST PASS' if not FAILS else '\nHOSTED POLICY TEST FAILED: %s' % FAILS)
    return 1 if FAILS else 0


if __name__ == '__main__':
    sys.exit(main())
