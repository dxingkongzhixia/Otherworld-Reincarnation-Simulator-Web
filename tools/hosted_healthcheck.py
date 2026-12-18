#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Health/readiness probe for the hosted API (used by deploy/isekai-health.timer).

Checks, in order:
  1. `GET <base>/health` -> HTTP 200, JSON `ok=true`, `backend=hosted-sqlite`,
     `schema=6`, and response time <= `--max-latency-ms`.
  2. `GET <base>/api/v1/auth/session` WITHOUT credentials -> HTTP 401 and
     `error.code == "AUTH_REQUIRED"`. This guards the credentialed surface:
     an anonymous caller must be rejected, not served a session.
     Disable with `--no-check-session` (e.g. behind an auth proxy).

Exit codes (stable; see deploy/README.md):
  0  healthy: every enabled check passed
  1  /health check failed (transport error, timeout, non-200, bad payload, slow)
  2  /api/v1/auth/session check failed (not the expected 401 AUTH_REQUIRED)
  3  usage / configuration error (bad flags or base URL)

`--json` prints a single-line JSON object with `ok`, `status`, `exitCode` and
one entry per check (`name`, `status`, `httpStatus`, `durationMs`, `problems`).
Only the standard library is used; no third-party dependency is required.
"""
from __future__ import print_function

import argparse
import json
import sys
import time
from datetime import datetime, timezone
from urllib import error as urlerror
from urllib import request as urlrequest
from urllib.parse import urlparse

EXIT_OK = 0
EXIT_HEALTH = 1
EXIT_SESSION = 2
EXIT_USAGE = 3

DEFAULT_BASE_URL = 'http://127.0.0.1:8896'
DEFAULT_TIMEOUT = 5.0
DEFAULT_MAX_LATENCY_MS = 2000
DEFAULT_BACKEND = 'hosted-sqlite'
DEFAULT_SCHEMA = '6'


class HealthParser(argparse.ArgumentParser):
    """ArgumentParser that exits with EXIT_USAGE (3) instead of argparse's 2."""

    def error(self, message):
        self.print_usage(sys.stderr)
        sys.stderr.write('%s: error: %s\n' % (self.prog, message))
        raise SystemExit(EXIT_USAGE)


def utc_now():
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace('+00:00', 'Z')


def normalize_base(value):
    parsed = urlparse(value)
    if parsed.scheme not in ('http', 'https') or not parsed.netloc:
        raise ValueError('base URL must look like http(s)://host[:port][/prefix]: %r' % (value,))
    if parsed.query or parsed.fragment:
        raise ValueError('base URL must not contain a query or fragment: %r' % (value,))
    return value.rstrip('/')


def make_opener():
    # Ignore HTTP(S)_PROXY for the probe: it targets the local API or the
    # deployment's own hostname and must not be routed through an outbound proxy.
    return urlrequest.build_opener(urlrequest.ProxyHandler({}))


def fetch(url, timeout, opener):
    started = time.time()
    status = None
    body = ''
    error = None
    try:
        with opener.open(url, timeout=timeout) as resp:
            status = resp.getcode()
            body = resp.read().decode('utf-8', 'replace')
    except urlerror.HTTPError as exc:
        status = exc.code
        try:
            body = exc.read().decode('utf-8', 'replace')
        except Exception:
            body = ''
    except Exception as exc:
        error = '%s: %s' % (type(exc).__name__, exc)
    duration_ms = int(round((time.time() - started) * 1000))
    return {'status': status, 'body': body, 'error': error, 'durationMs': duration_ms}


def parse_json(text):
    try:
        return json.loads(text)
    except Exception:
        return None


def check_health(base, timeout, max_latency_ms, expected_backend, expected_schema, opener):
    url = base + '/health'
    result = fetch(url, timeout, opener)
    problems = []
    payload = parse_json(result['body']) if result['body'] else None
    if result['error']:
        problems.append('transport: ' + result['error'])
    elif result['status'] != 200:
        problems.append('http status %r (expected 200)' % (result['status'],))
    elif not isinstance(payload, dict):
        problems.append('response body is not a JSON object')
    else:
        if payload.get('ok') is not True:
            problems.append('ok is not true')
        if payload.get('backend') != expected_backend:
            problems.append('backend %r != %r' % (payload.get('backend'), expected_backend))
        if str(payload.get('schema')) != str(expected_schema):
            problems.append('schema %r != %r' % (payload.get('schema'), expected_schema))
    if result['durationMs'] > max_latency_ms:
        problems.append('latency %dms > %dms' % (result['durationMs'], max_latency_ms))
    return {
        'name': 'health',
        'url': url,
        'status': 'pass' if not problems else 'fail',
        'httpStatus': result['status'],
        'durationMs': result['durationMs'],
        'maxLatencyMs': max_latency_ms,
        'backend': payload.get('backend') if isinstance(payload, dict) else None,
        'schema': str(payload.get('schema')) if isinstance(payload, dict) and payload.get('schema') is not None else None,
        'problems': problems,
    }


def check_session(base, timeout, opener):
    url = base + '/api/v1/auth/session'
    result = fetch(url, timeout, opener)
    problems = []
    payload = parse_json(result['body']) if result['body'] else None
    code = None
    if isinstance(payload, dict) and isinstance(payload.get('error'), dict):
        code = payload['error'].get('code')
    if result['error']:
        problems.append('transport: ' + result['error'])
    elif result['status'] != 401:
        problems.append('http status %r (expected 401 for an anonymous caller)' % (result['status'],))
    elif code != 'AUTH_REQUIRED':
        problems.append('error.code %r (expected AUTH_REQUIRED)' % (code,))
    return {
        'name': 'auth-session',
        'url': url,
        'status': 'pass' if not problems else 'fail',
        'httpStatus': result['status'],
        'durationMs': result['durationMs'],
        'errorCode': code,
        'problems': problems,
    }


def main(argv=None):
    parser = HealthParser(
        description='probe the hosted API /health and unauthenticated /api/v1/auth/session',
        epilog='exit codes: 0 healthy, 1 /health failed, 2 auth-session check failed, '
               '3 usage/configuration error',
    )
    parser.add_argument('--base-url', default=DEFAULT_BASE_URL,
                        help='API base URL (default: %s)' % DEFAULT_BASE_URL)
    parser.add_argument('--timeout', type=float, default=DEFAULT_TIMEOUT,
                        help='per-request timeout in seconds (default: %s)' % DEFAULT_TIMEOUT)
    parser.add_argument('--max-latency-ms', type=int, default=DEFAULT_MAX_LATENCY_MS,
                        help='/health latency alert threshold in ms (default: %s)' % DEFAULT_MAX_LATENCY_MS)
    parser.add_argument('--expected-backend', default=DEFAULT_BACKEND)
    parser.add_argument('--expected-schema', default=DEFAULT_SCHEMA)
    parser.add_argument('--check-session', dest='check_session', action='store_true', default=True,
                        help='check that anonymous /api/v1/auth/session returns 401 (default: on)')
    parser.add_argument('--no-check-session', dest='check_session', action='store_false',
                        help='skip the auth-session check')
    parser.add_argument('--json', action='store_true', help='single-line JSON on stdout')
    args = parser.parse_args(argv)

    if args.timeout <= 0:
        parser.error('--timeout must be > 0')
    if args.max_latency_ms <= 0:
        parser.error('--max-latency-ms must be > 0')
    try:
        base = normalize_base(args.base_url)
    except ValueError as exc:
        parser.error(str(exc))

    opener = make_opener()
    checks = [check_health(base, args.timeout, args.max_latency_ms,
                           args.expected_backend, args.expected_schema, opener)]
    if args.check_session:
        checks.append(check_session(base, args.timeout, opener))

    health_ok = checks[0]['status'] == 'pass'
    session_ok = True if not args.check_session else checks[1]['status'] == 'pass'
    if health_ok and session_ok:
        exit_code = EXIT_OK
        overall = 'pass'
    elif not health_ok:
        exit_code = EXIT_HEALTH
        overall = 'fail'
    else:
        exit_code = EXIT_SESSION
        overall = 'fail'

    payload = {
        'format': 'isekai-hosted-healthcheck',
        'version': 1,
        'at': utc_now(),
        'baseUrl': base,
        'ok': exit_code == EXIT_OK,
        'status': overall,
        'exitCode': exit_code,
        'checks': checks,
    }
    if args.json:
        print(json.dumps(payload, ensure_ascii=False))
    else:
        print('hosted healthcheck: %s (exit %d)' % ('PASS' if exit_code == EXIT_OK else 'FAIL', exit_code))
        for check in checks:
            print('  %-6s %-12s http=%s %dms' % (
                check['status'].upper(), check['name'], check.get('httpStatus'), check.get('durationMs', 0)))
            for problem in check.get('problems') or []:
                print('         - ' + problem)
    return exit_code


if __name__ == '__main__':
    sys.exit(main())
