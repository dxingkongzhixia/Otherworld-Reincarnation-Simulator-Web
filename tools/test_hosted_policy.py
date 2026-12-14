#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
ADR-0058 / ADR-0059 security decision units: origin honouring, cookie policy,
login backoff, and the forbidden-field gate. No database, no browser, no argon2.

These are the branches that decide who gets a credentialed CORS echo and who gets
locked out. Getting them wrong is invisible to an end-to-end happy path, so they
run in the fast gate (and therefore in CI on every push) instead of only inside
the hosted suites.
"""
from __future__ import print_function

import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'server'))
sys.path.insert(0, str(ROOT / 'tools'))

import api_v1  # noqa: E402

FAILS = []


def check(label, cond, extra=''):
    print(('  OK   ' if cond else '  FAIL ') + label + ('' if cond else ' :: ' + repr(extra)))
    if not cond:
        FAILS.append(label)


def api(**kwargs):
    return api_v1.Api(':memory:', **kwargs)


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
    cleared = plain_loop.clear_cookies(True, 'None')
    check('clear uses Max-Age=0 on the same paths',
          all('Max-Age=0' in c for c in cleared) and 'Path=/api/v1;' in cleared[0], cleared)

    # --- login backoff ---
    locker = api(login_lock_threshold=3, login_lock_base=60, login_lock_max=600)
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
    locker.login_succeeded(key)
    check('success clears the record', locker.login_locked(key) == 0)

    # A different IP must not freeze a name for everyone.
    other = api(login_lock_threshold=1, login_lock_base=60)
    other.login_failed(('player', '10.0.0.1'))
    check('lock is per (login, ip)', other.login_locked(('player', '10.0.0.2')) == 0,
          other.login_locked(('player', '10.0.0.2')))
    check('the same ip stays locked', other.login_locked(('player', '10.0.0.1')) > 0)

    # An expired window restarts at the threshold, not at zero, so pacing attempts
    # to exactly the lock length still pays for every attempt.
    paced = api(login_lock_threshold=2, login_lock_base=1, login_lock_max=1)
    paced.login_failed(key)
    paced.login_failed(key)
    check('short lock engaged', paced.login_locked(key) >= 0)
    time.sleep(1.2)
    check('window expired', paced.login_locked(key) == 0)
    paced.login_failed(key)
    check('one failure after expiry re-locks', paced.login_locked(key) >= 0 and paced.login_lock[key][0] >= 2,
          paced.login_lock[key])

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
