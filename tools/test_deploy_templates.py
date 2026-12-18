#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Static deploy-template checks + hosted_healthcheck dummy-server tests.

No Linux, Caddy, systemd, or external network is required: deploy templates are
checked as text/INI, and `tools/hosted_healthcheck.py` is exercised against an
in-process dummy HTTP server on 127.0.0.1. This is the locally verifiable part
of the P10 drill; the real Linux/Caddy/systemd drill still has to run on the
target host (see deploy/README.md §6 and ADR-0065).
"""
from __future__ import print_function

import configparser
import http.server
import json
import re
import socket
import subprocess
import sys
import threading
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEPLOY = ROOT / 'deploy'
HEALTHCHECK = 'tools/hosted_healthcheck.py'
HEALTH_OK = {'ok': True, 'backend': 'hosted-sqlite', 'schema': '6'}
SESSION_401 = {'ok': False, 'error': {'code': 'AUTH_REQUIRED'}}

WINDOWS_PATH_RE = re.compile(r'[A-Za-z]:\\')


def read_deploy(name):
    path = DEPLOY / name
    assert path.is_file(), 'missing deploy template: %s' % name
    return path.read_text(encoding='utf-8')


def parse_unit(name):
    parser = configparser.RawConfigParser(strict=False)
    parser.optionxform = str  # keep systemd key casing (OnCalendar, ExecStart, ...)
    parser.read_string(read_deploy(name))
    return parser


def assert_unit_safety(service, label):
    for key, value in (('NoNewPrivileges', 'true'), ('PrivateTmp', 'true'),
                       ('ProtectSystem', 'strict'), ('ProtectHome', 'true')):
        assert service.get(key) == value, '%s: %s should be %r' % (label, key, value)


def test_no_windows_paths_or_secrets():
    names = ['Caddyfile.example', 'api.env.example', 'alert.env.example',
             'isekai-api.service', 'isekai-backup.service', 'isekai-backup.timer',
             'isekai-health.service', 'isekai-health.timer', 'isekai-alert@.service',
             'alert-hook.sh']
    for name in names:
        text = read_deploy(name)
        assert not WINDOWS_PATH_RE.search(text), '%s contains a Windows path' % name
    env = read_deploy('api.env.example')
    origin_lines = [line.strip() for line in env.splitlines()
                    if line.strip().startswith('ISEKAI_ORIGIN=')]
    assert origin_lines == ['ISEKAI_ORIGIN=https://example.com'], origin_lines
    assert '*' not in origin_lines[0], 'api.env.example must not default to a wildcard origin'
    alert_env = read_deploy('alert.env.example')
    assert 'ISEKAI_ALERT_WEBHOOK' in alert_env
    assert 'http://' not in alert_env and 'https://' not in alert_env, \
        'alert.env.example must not ship a real webhook URL (use a placeholder/comment)'


def test_caddyfile():
    caddy = read_deploy('Caddyfile.example')
    # Security headers, including HSTS.
    assert 'Strict-Transport-Security "max-age=31536000; includeSubDomains"' in caddy
    assert 'X-Content-Type-Options "nosniff"' in caddy
    assert 'Referrer-Policy "no-referrer"' in caddy
    assert 'X-Frame-Options "SAMEORIGIN"' in caddy
    assert '-Server' in caddy
    # Static site + reverse proxy for exactly the API and health surfaces.
    assert 'root * /opt/isekai/web' in caddy
    assert 'file_server' in caddy
    assert 'encode zstd gzip' in caddy
    assert 'handle /api/*' in caddy
    assert 'handle /health' in caddy
    assert caddy.count('reverse_proxy 127.0.0.1:8896') == 2, 'expected /api/* and /health to both proxy to 8896'
    assert 'redir / /index.html?store=remote' in caddy, 'Caddy root must enter server mode'
    # Balanced blocks and no database/source path leaked into the web root config.
    assert caddy.count('{') == caddy.count('}'), 'unbalanced braces in Caddyfile'
    for banned in ('/var/lib/isekai', 'hosted.db', 'api.env', 'source/'):
        assert banned not in caddy, 'Caddyfile should not reference %s' % banned


def test_api_service():
    unit = parse_unit('isekai-api.service')
    assert set(['Unit', 'Service', 'Install']).issubset(unit.sections())
    meta = unit['Unit']
    svc = unit['Service']
    assert meta['Description'].startswith('isekai hosted API')
    assert 'network.target' in meta['After']
    assert 'network-online.target' in meta.get('Wants', '')
    assert meta.get('OnFailure') == 'isekai-alert@%n.service'
    assert svc['Type'] == 'simple'
    assert svc['User'] == 'isekai' and svc['Group'] == 'isekai'
    assert svc['WorkingDirectory'] == '/opt/isekai'
    assert svc['EnvironmentFile'] == '/etc/isekai/api.env'
    exec_start = svc['ExecStart']
    for token in ('/bin/sh /opt/isekai/deploy/run-hosted.sh',
                  '--db /var/lib/isekai/hosted.db', '--port 8896',
                  '--allow-origin ${ISEKAI_ORIGIN}', '--cookie-secure on',
                  '--trusted-proxy 127.0.0.1/32,::1/128'):
        assert token in exec_start, 'api ExecStart missing %r' % token
    assert 'ISEKAI_RUNTIME_ROOT=/var/lib/isekai/runtime' in svc.get('Environment', ''), \
        'api service must extract the bundled runtime under ReadWritePaths'
    assert svc['Restart'] == 'on-failure'
    assert int(svc['RestartSec']) >= 1
    assert_unit_safety(svc, 'isekai-api.service')
    assert svc['ReadWritePaths'] == '/var/lib/isekai'
    assert int(svc['LimitNOFILE']) >= 1024
    assert unit['Install']['WantedBy'] == 'multi-user.target'
    assert (ROOT / 'server' / 'api_v1.py').is_file()
    assert (ROOT / 'tools' / 'hosted_healthcheck.py').is_file()


def test_backup_units():
    unit = parse_unit('isekai-backup.service')
    assert unit['Unit'].get('OnFailure') == 'isekai-alert@%n.service'
    svc = unit['Service']
    assert svc['Type'] == 'oneshot'
    assert svc['User'] == 'isekai'
    exec_start = svc['ExecStart']
    for token in ('/bin/sh /opt/isekai/deploy/run-tool.sh tools/backup_hosted.py',
                  '--db /var/lib/isekai/hosted.db', '--out-dir /var/backups/isekai',
                  '--keep 14'):
        assert token in exec_start, 'backup ExecStart missing %r' % token
    assert svc.get('Environment') == 'ISEKAI_RUNTIME_ROOT=/var/lib/isekai/runtime'
    write_paths = svc['ReadWritePaths']
    assert '/var/lib/isekai' in write_paths and '/var/backups/isekai' in write_paths
    assert (ROOT / 'tools' / 'backup_hosted.py').is_file()

    timer = parse_unit('isekai-backup.timer')
    assert set(['Unit', 'Timer', 'Install']).issubset(timer.sections())
    t = timer['Timer']
    assert t['OnCalendar'] == '*-*-* 03:20:00'
    assert t['Persistent'] == 'true'
    assert 'RandomizedDelaySec' in t
    assert timer['Install']['WantedBy'] == 'timers.target'


def test_health_units():
    unit = parse_unit('isekai-health.service')
    assert set(['Unit', 'Service']).issubset(unit.sections())
    meta = unit['Unit']
    svc = unit['Service']
    assert meta.get('OnFailure') == 'isekai-alert@%n.service'
    assert 'network.target' in meta['After']
    assert svc['Type'] == 'oneshot'
    assert svc['User'] == 'isekai' and svc['Group'] == 'isekai'
    assert svc['WorkingDirectory'] == '/opt/isekai'
    exec_start = svc['ExecStart']
    for token in ('/bin/sh /opt/isekai/deploy/run-tool.sh tools/hosted_healthcheck.py',
                  '--base-url http://127.0.0.1:8896', '--timeout 5',
                  '--max-latency-ms 2000', '--check-session', '--json'):
        assert token in exec_start, 'health ExecStart missing %r' % token
    assert svc.get('Environment') == 'ISEKAI_RUNTIME_ROOT=/var/lib/isekai/runtime'
    assert_unit_safety(svc, 'isekai-health.service')
    assert svc.get('ReadWritePaths') == '/var/lib/isekai', 'health probe may only extract the runtime under /var/lib/isekai'
    assert (ROOT / 'tools' / 'hosted_healthcheck.py').is_file()

    timer = parse_unit('isekai-health.timer')
    assert set(['Unit', 'Timer', 'Install']).issubset(timer.sections())
    t = timer['Timer']
    assert t['Unit'] == 'isekai-health.service'
    assert t['Persistent'] == 'true'
    assert 'AccuracySec' in t and 'RandomizedDelaySec' in t
    match = re.match(r'^\*-\*-\* \*:(\d\d)/(\d+):00$', t['OnCalendar'])
    assert match, 'unexpected health OnCalendar: %r' % t['OnCalendar']
    assert match.group(1) == '00' and int(match.group(2)) == 5, \
        'health timer should run every 5 minutes, got %r' % t['OnCalendar']
    assert timer['Install']['WantedBy'] == 'timers.target'


def test_alert_units():
    unit = parse_unit('isekai-alert@.service')
    meta = unit['Unit']
    svc = unit['Service']
    assert '%i' in meta['Description']
    assert 'OnFailure' not in meta, 'alert template must not trigger itself'
    assert svc['Type'] == 'oneshot'
    assert svc['User'] == 'isekai' and svc['Group'] == 'isekai'
    assert svc['EnvironmentFile'] == '-/etc/isekai/alert.env'
    assert svc['ExecStart'] == '/bin/sh /opt/isekai/deploy/alert-hook.sh %i'
    assert_unit_safety(svc, 'isekai-alert@.service')
    assert (ROOT / 'deploy' / 'alert-hook.sh').is_file()

    hook = read_deploy('alert-hook.sh')
    assert hook.startswith('#!/bin/sh\n'), 'alert hook must be a POSIX sh script'
    assert 'set -u' in hook
    assert 'ISEKAI_ALERT_WEBHOOK' in hook
    assert 'curl' in hook and '-m 5' in hook, 'webhook POST needs a timeout'
    assert 'exit 0' in hook, 'alert hook must not fail (avoid alert recursion)'
    assert 'http://' not in hook and 'https://' not in hook, 'no hardcoded webhook URL in hook'
    assert 'unit=' in hook and 'isekai alert:' in hook


def test_readme():
    readme = read_deploy('README.md')
    for needle in ('hosted_healthcheck.py', 'isekai-health.service', 'isekai-health.timer',
                   'isekai-alert@.service', 'OnFailure', 'alert-hook.sh',
                   '演练 runbook', '备份 → 恢复 → 验证 → 告警', '告警演练',
                   '--max-latency-ms', '2000ms', '26 小时', 'auth_audit', 'WAL',
                   '退出码', '本地已验证与未在目标机执行'):
        assert needle in readme, 'deploy/README.md should mention %r' % needle


class DummyState(object):
    def __init__(self, health_status=200, health_payload=None, session_status=401,
                 session_payload=None, health_delay=0.0, session_delay=0.0):
        self.health = (health_status, health_payload if health_payload is not None else HEALTH_OK)
        self.session = (session_status, session_payload if session_payload is not None else SESSION_401)
        self.health_delay = health_delay
        self.session_delay = session_delay


def start_server(state):
    class Handler(http.server.BaseHTTPRequestHandler):
        protocol_version = 'HTTP/1.1'

        def do_GET(self):
            if self.path == '/health':
                status, payload = state.health
                delay = state.health_delay
            elif self.path == '/api/v1/auth/session':
                status, payload = state.session
                delay = state.session_delay
            else:
                status, payload, delay = 404, {'ok': False, 'error': {'code': 'NOT_FOUND'}}, 0.0
            if delay:
                time.sleep(delay)
            body = json.dumps(payload).encode('utf-8')
            self.send_response(status)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, fmt, *args):
            pass

    server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Handler)
    thread = threading.Thread(target=server.serve_forever, kwargs={'poll_interval': 0.05})
    thread.daemon = True
    thread.start()
    return server, thread


def stop_server(server, thread):
    server.shutdown()
    server.server_close()
    thread.join(timeout=3)


def run_health(extra):
    proc = subprocess.run([sys.executable, HEALTHCHECK] + extra,
                          cwd=str(ROOT), capture_output=True, text=True)
    payload = None
    lines = proc.stdout.strip().splitlines()
    if lines:
        try:
            payload = json.loads(lines[-1])
        except Exception:
            payload = None
    return proc.returncode, payload, proc.stdout, proc.stderr


def probe(state, extra=None):
    server, thread = start_server(state)
    try:
        base = 'http://127.0.0.1:%d' % server.server_address[1]
        return run_health(['--base-url', base, '--json'] + (extra or []))
    finally:
        stop_server(server, thread)


def test_healthcheck():
    # 1. Healthy path: /health 200 + payload, anonymous session 401 AUTH_REQUIRED.
    server, thread = start_server(DummyState())
    try:
        base = 'http://127.0.0.1:%d' % server.server_address[1]
        code, payload, stdout, stderr = run_health(['--base-url', base, '--json'])
        assert code == 0, (code, stdout, stderr)
        assert payload is not None, stdout
        assert payload['format'] == 'isekai-hosted-healthcheck'
        assert payload['ok'] is True and payload['status'] == 'pass' and payload['exitCode'] == 0
        assert [c['name'] for c in payload['checks']] == ['health', 'auth-session']
        health, session = payload['checks']
        assert health['status'] == 'pass' and health['httpStatus'] == 200
        assert health['backend'] == 'hosted-sqlite' and health['schema'] == '6'
        assert health['problems'] == [] and health['durationMs'] >= 0
        assert health['maxLatencyMs'] == 2000
        assert session['status'] == 'pass' and session['httpStatus'] == 401
        assert session['errorCode'] == 'AUTH_REQUIRED' and session['problems'] == []
        assert len(stdout.strip().splitlines()) == 1, '--json must be a single line'

        # Human-readable mode still exits 0.
        human_code, _human_payload, human_stdout, _ = run_health(['--base-url', base])
        assert human_code == 0 and 'PASS' in human_stdout, human_stdout
    finally:
        stop_server(server, thread)

    # 2. /health 500: exit 1; the session check still runs and passes.
    code, payload, stdout, stderr = probe(DummyState(health_status=500, health_payload={'ok': False}))
    assert code == 1, (code, stdout, stderr)
    assert payload['ok'] is False and payload['status'] == 'fail' and payload['exitCode'] == 1
    health, session = payload['checks']
    assert health['status'] == 'fail' and health['httpStatus'] == 500 and health['problems']
    assert session['status'] == 'pass', 'session check should still be reported'

    # 3. /health 200 but payload drift (ok/backend/schema): exit 1 with precise problems.
    code, payload, stdout, stderr = probe(DummyState(health_payload={
        'ok': False, 'backend': 'other-backend', 'schema': '3',
    }))
    assert code == 1, (code, stdout, stderr)
    problems = ' | '.join(payload['checks'][0]['problems'])
    assert 'ok is not true' in problems
    assert 'backend' in problems and 'schema' in problems
    assert payload['checks'][0]['httpStatus'] == 200

    # 4. Expected-value flags are honoured.
    healthy_server, thread = start_server(DummyState())
    try:
        base = 'http://127.0.0.1:%d' % healthy_server.server_address[1]
        code, payload, stdout, stderr = run_health(['--base-url', base, '--expected-schema', '5', '--json'])
        assert code == 1, (code, stdout, stderr)
        assert any('schema' in p for p in payload['checks'][0]['problems'])
    finally:
        stop_server(healthy_server, thread)

    # 5. Slow /health over --max-latency-ms: exit 1, latency problem reported.
    code, payload, stdout, stderr = probe(
        DummyState(health_delay=0.15), ['--max-latency-ms', '30', '--timeout', '3'])
    assert code == 1, (code, stdout, stderr)
    health = payload['checks'][0]
    assert health['httpStatus'] == 200 and health['status'] == 'fail'
    assert any('latency' in p for p in health['problems']), health['problems']

    # 6. Anonymous session returns 200: exit 2 (health itself passes).
    code, payload, stdout, stderr = probe(DummyState(
        session_status=200, session_payload={'ok': True, 'data': {'authenticated': True}}))
    assert code == 2, (code, stdout, stderr)
    assert payload['ok'] is False and payload['exitCode'] == 2
    assert payload['checks'][0]['status'] == 'pass'
    session = payload['checks'][1]
    assert session['status'] == 'fail' and session['httpStatus'] == 200
    assert any('expected 401' in p for p in session['problems']), session['problems']

    # 7. Wrong 401 error code is also a failure (exit 2).
    code, payload, stdout, stderr = probe(DummyState(
        session_status=401, session_payload={'ok': False, 'error': {'code': 'AUTH_INVALID'}}))
    assert code == 2, (code, stdout, stderr)
    session = payload['checks'][1]
    assert session['errorCode'] == 'AUTH_INVALID'
    assert any('AUTH_REQUIRED' in p for p in session['problems']), session['problems']

    # 8. --no-check-session skips the auth surface check and keeps health-only exit codes.
    code, payload, stdout, stderr = probe(
        DummyState(session_status=200, session_payload={'ok': True}), ['--no-check-session'])
    assert code == 0, (code, stdout, stderr)
    assert payload['ok'] is True
    assert [c['name'] for c in payload['checks']] == ['health']

    # 9. Connection failure: exit 1 with a transport problem, no traceback.
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.bind(('127.0.0.1', 0))
    closed_port = sock.getsockname()[1]
    sock.close()
    code, payload, stdout, stderr = run_health([
        '--base-url', 'http://127.0.0.1:%d' % closed_port, '--timeout', '0.5', '--json'])
    assert code == 1, (code, stdout, stderr)
    assert payload is not None and payload['ok'] is False and payload['exitCode'] == 1
    health = payload['checks'][0]
    assert health['status'] == 'fail' and health['httpStatus'] is None
    assert any(p.startswith('transport:') for p in health['problems']), health['problems']
    assert 'Traceback' not in stderr

    # 10. Usage/configuration errors: exit 3 (distinct from health=1 / session=2).
    for extra in (['--base-url', 'not-a-url', '--json'],
                  ['--base-url', 'http://127.0.0.1:8896', '--max-latency-ms', '0', '--json'],
                  ['--base-url', 'http://127.0.0.1:8896', '--timeout', '0', '--json'],
                  ['--bogus-flag']):
        code, payload, stdout, stderr = run_health(extra)
        assert code == 3, (extra, code, stdout, stderr)
        assert 'Traceback' not in stderr
        assert payload is None, 'usage errors should go to stderr, not JSON stdout'


def main():
    test_no_windows_paths_or_secrets()
    print('  OK   deploy templates: no Windows paths / wildcard origin / real webhook')
    test_caddyfile()
    print('  OK   Caddyfile: HSTS + security headers + /api/* and /health reverse proxy')
    test_api_service()
    print('  OK   isekai-api.service: hardening, Restart, OnFailure, --cookie-secure on')
    test_backup_units()
    print('  OK   isekai-backup.service/.timer: oneshot backup, OnFailure, daily timer')
    test_health_units()
    print('  OK   isekai-health.service/.timer: probe command, OnFailure, 5-minute timer')
    test_alert_units()
    print('  OK   isekai-alert@.service + alert-hook.sh: journald/webhook hook, no recursion')
    test_readme()
    print('  OK   deploy/README.md: drill runbook, exit codes, thresholds, metrics')
    test_healthcheck()
    print('  OK   hosted_healthcheck.py: dummy-server healthy/5xx/payload/slow/session/transport/usage')
    print('DEPLOY TEMPLATES TEST PASS')


if __name__ == '__main__':
    main()
