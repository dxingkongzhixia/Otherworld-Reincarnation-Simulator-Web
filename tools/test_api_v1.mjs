import { API_LIBS } from './paths.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createCookieFetch } from './lib/fetch-cookie.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = path.join(ROOT, '_tmp', 'api-v1');
const DB = path.join(TMP, 'api.db');
const PORT = 8896;
const BASE = `http://127.0.0.1:${PORT}`;
const DEPS = API_LIBS;
// The server is started with an explicit origin allowlist, so this test also
// proves the ADR-0058 Origin gate follows the same list as CORS.
const ALLOWED = 'http://allowed.test';
const cookie = createCookieFetch({ origin: ALLOWED });
const bearerless = createCookieFetch({ origin: ALLOWED, storeCookies: false });
// Same session store, no Origin header, to exercise the Referer fallback.
const jarNoOrigin = createCookieFetch({ origin: false, jar: cookie.jar });

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function reqAt(fetcher, base, method, p, body, headers) {
  const send = fetcher;
  const init = { method, headers: Object.assign({ 'Content-Type': 'application/json' }, headers || {}) };
  if (body !== undefined) init.body = JSON.stringify(body);
  const res = await send(base + p, init);
  let json = null;
  try { json = await res.json(); } catch (e) { /* ignore */ }
  const setCookies = typeof res.headers.getSetCookie === 'function'
    ? res.headers.getSetCookie()
    : [res.headers.get('set-cookie')].filter(Boolean);
  return { status: res.status, json, headers: res.headers, setCookies };
}

async function req(fetcher, method, p, body, headers) {
  return reqAt(fetcher || cookie, BASE, method, p, body, headers);
}

function cookieFlags(lines) {
  return lines.map((line) => line.toLowerCase());
}

// --- ADR-0064 phases: persistence across restarts, cleanup, IP allowlist -----
const LOCK_PORT = 8895;
const LOCK_PEER_PORT = 8892;
const LOCK_DB = path.join(TMP, 'lock.db');
const ALLOWLIST_PORT = 8894;
const PASSWORD_PORT = 8891;

function pyEnv() {
  const env = Object.assign({}, process.env);
  env.PYTHONPATH = DEPS + (env.PYTHONPATH ? ';' + env.PYTHONPATH : '');
  return env;
}

async function spawnApi(db, port, extraArgs) {
  const child = spawn('python', [
    path.join(ROOT, 'server', 'api_v1.py'), '--db', db, '--port', String(port),
    '--allow-origin', ALLOWED,
  ].concat(extraArgs || []), { cwd: ROOT, env: pyEnv(), stdio: ['ignore', 'pipe', 'pipe'] });
  const stderr = [];
  child.stderr.on('data', (d) => stderr.push(d.toString()));
  let ready = false;
  for (let i = 0; i < 80; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/health`);
      if (res.ok) { ready = true; break; }
    } catch (e) { /* retry */ }
    await sleep(100);
  }
  assert.equal(ready, true, 'server did not start: ' + stderr.join(''));
  return { child, stderr };
}

async function lockAndCleanupPhase() {
  for (const suffix of ['', '-wal', '-shm']) {
    try { fs.unlinkSync(LOCK_DB + suffix); } catch (e) { /* ignore */ }
  }
  const base = `http://127.0.0.1:${LOCK_PORT}`;
  const lockArgs = ['--login-lock-threshold', '1', '--login-lock-base', '30',
    '--login-lock-max', '60', '--cleanup-interval', '0'];
  const jar = createCookieFetch({ origin: ALLOWED });
  const anon = createCookieFetch({ origin: ALLOWED, storeCookies: false });
  const suffix = Date.now();
  const displayName = 'lock-' + suffix;
  const password = 'correct horse battery staple';
  let server = await spawnApi(LOCK_DB, LOCK_PORT, lockArgs);
  let peer = null;
  try {
    const bind = await reqAt(jar, base, 'POST', '/api/v1/auth/bind', {
      requestId: 'req-lock-bind', clientVersion: '0.2.0',
      guestId: 'guest-lock-' + suffix, displayName, password,
      confirm: 'bind-and-upload', uploadLocalSave: false,
    });
    assert.equal(bind.status, 201, JSON.stringify(bind.json));
    const csrf = bind.json.data.session.csrfToken;
    const sessionId = bind.json.data.session.sessionId;
    const wrong = await reqAt(anon, base, 'POST', '/api/v1/auth/login', {
      requestId: 'req-lock-wrong', clientVersion: '0.2.0', login: displayName, password: 'not-the-password',
    });
    assert.equal(wrong.status, 401, JSON.stringify(wrong.json));
    assert.equal(wrong.json.error.code, 'AUTH_INVALID');
    const lockedNow = await reqAt(anon, base, 'POST', '/api/v1/auth/login', {
      requestId: 'req-lock-correct', clientVersion: '0.2.0', login: displayName, password,
    });
    assert.equal(lockedNow.status, 401,
      '--login-lock-threshold 1 must lock after one failure: ' + JSON.stringify(lockedNow.json));
    assert.equal(lockedNow.json.error.code, 'AUTH_INVALID');

    // A second live process over the same database file shares the state even
    // though it has never seen a failure for this (login, ip): cross-process, not
    // just cross-request.
    const peerBase = `http://127.0.0.1:${LOCK_PEER_PORT}`;
    peer = await spawnApi(LOCK_DB, LOCK_PEER_PORT, lockArgs);
    const lockedOnPeer = await reqAt(anon, peerBase, 'POST', '/api/v1/auth/login', {
      requestId: 'req-lock-peer', clientVersion: '0.2.0', login: displayName, password,
    });
    assert.equal(lockedOnPeer.status, 401,
      'a second live process must share the login lock: ' + JSON.stringify(lockedOnPeer.json));
    assert.equal(lockedOnPeer.json.error.code, 'AUTH_INVALID');

    // Restart the first process over the same database file. The failure row is in
    // auth_login_fails, so the correct password must still be refused afterwards.
    server.child.kill();
    await sleep(300);
    server = await spawnApi(LOCK_DB, LOCK_PORT, lockArgs);
    const lockedAfterRestart = await reqAt(anon, base, 'POST', '/api/v1/auth/login', {
      requestId: 'req-lock-after-restart', clientVersion: '0.2.0', login: displayName, password,
    });
    assert.equal(lockedAfterRestart.status, 401,
      'a restart must not clear the login lock: ' + JSON.stringify(lockedAfterRestart.json));
    assert.equal(lockedAfterRestart.json.error.code, 'AUTH_INVALID');

    // Fill the shared auth bucket until it trips, alternating between the two live
    // processes (locked logins answer before Argon2, so this is cheap). The bucket
    // is in auth_rate, so whichever process answers must refuse once it is full.
    let limitedOn = null;
    for (let i = 0; i < 40 && !limitedOn; i++) {
      for (const [label, target] of [['restarted', base], ['peer', peerBase]]) {
        const r = await reqAt(anon, target, 'POST', '/api/v1/auth/login', {
          requestId: 'req-ratelock-' + label + '-' + i, clientVersion: '0.2.0', login: displayName, password,
        });
        if (r.status === 429) {
          assert.equal(r.json.error.code, 'RATE_LIMITED');
          assert.equal(r.json.error.retryable, true);
          limitedOn = label;
          break;
        }
        assert.equal(r.status, 401, 'a rate probe should be a locked login: ' + JSON.stringify(r.json));
        assert.equal(r.json.error.code, 'AUTH_INVALID');
      }
    }
    assert.ok(limitedOn, 'auth rate limit did not trip');
    // The other live process sees the same full bucket.
    const otherBase = limitedOn === 'peer' ? base : peerBase;
    const limitedOther = await reqAt(anon, otherBase, 'POST', '/api/v1/auth/login', {
      requestId: 'req-ratelock-other', clientVersion: '0.2.0', login: displayName, password,
    });
    assert.equal(limitedOther.status, 429,
      'the auth bucket must be shared by live processes: ' + JSON.stringify(limitedOther.json));
    assert.equal(limitedOther.json.error.code, 'RATE_LIMITED');
    // Kill both and restart over the same file: the bucket rows survive, so the
    // first request after the restart is still 429 RATE_LIMITED.
    peer.child.kill();
    peer = null;
    server.child.kill();
    await sleep(300);
    server = await spawnApi(LOCK_DB, LOCK_PORT, lockArgs);
    const limitedAfterRestart = await reqAt(anon, base, 'POST', '/api/v1/auth/login', {
      requestId: 'req-rate-after-restart', clientVersion: '0.2.0', login: displayName, password,
    });
    assert.equal(limitedAfterRestart.status, 429,
      'the rate bucket must survive a restart: ' + JSON.stringify(limitedAfterRestart.json));
    assert.equal(limitedAfterRestart.json.error.code, 'RATE_LIMITED');

    // Cleanup: this server runs with --cleanup-interval 0, so the next write runs
    // the expired-row sweep. Seed expired and still-valid rows straight into
    // SQLite (including two import-token files), then perform one real write.
    const liveFile = path.join(TMP, 'cleanup-live.sqlite');
    const deadFile = path.join(TMP, 'cleanup-expired.sqlite');
    fs.writeFileSync(liveFile, 'live import bundle placeholder');
    fs.writeFileSync(deadFile, 'expired import bundle placeholder');
    const seedScript = [
      'import sqlite3, sys, time, json',
      'from datetime import datetime, timezone',
      'db, dead, live = sys.argv[1], sys.argv[2], sys.argv[3]',
      'now_iso = datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")',
      'old = "2020-01-01T00:00:00Z"',
      'future = "2999-01-01T00:00:00Z"',
      'ts = time.time()',
      'con = sqlite3.connect(db)',
      'acct = con.execute("SELECT id FROM accounts LIMIT 1").fetchone()[0]',
      'prof = con.execute("SELECT id FROM profiles LIMIT 1").fetchone()[0]',
      'def session(sid, refresh_expires, expires, revoked=None):',
      '    con.execute("INSERT OR REPLACE INTO auth_sessions(session_id, account_id, profile_id, access_hash, refresh_hash, csrf_token, created_at, last_seen_at, expires_at, refresh_expires_at, revoked_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)", (sid, acct, prof, "ah_" + sid, "rh_" + sid, "csrf_" + sid, old, old, expires, refresh_expires, revoked))',
      'session("sid_expired", old, old)',
      'session("sid_revoked", future, future, old)',
      'session("sid_lapsed", future, old)',
      'con.execute("INSERT OR REPLACE INTO request_replays(account_id, request_id, method, path, status, response_json, created_at) VALUES (?,?,?,?,?,?,?)", (acct, "stale-replay", "PUT", "/api/v1/profile", 200, "{}", old))',
      'con.execute("INSERT OR REPLACE INTO request_replays(account_id, request_id, method, path, status, response_json, created_at) VALUES (?,?,?,?,?,?,?)", (acct, "fresh-replay", "PUT", "/api/v1/profile", 200, "{}", now_iso))',
      'con.execute("INSERT OR REPLACE INTO import_tokens(token, account_id, profile_id, file_path, file_hash, source_revision, created_at, expires_at) VALUES (?,?,?,?,?,?,?,?)", ("tok_expired", acct, prof, dead, "h1", 0, old, old))',
      'con.execute("INSERT OR REPLACE INTO import_tokens(token, account_id, profile_id, file_path, file_hash, source_revision, created_at, expires_at) VALUES (?,?,?,?,?,?,?,?)", ("tok_live", acct, prof, live, "h2", 0, old, future))',
      'con.execute("INSERT INTO auth_rate(bucket, key, expires_at) VALUES (?,?,?)", ("auth", "198.51.100.7", ts - 30.0))',
      'con.execute("INSERT INTO auth_rate(bucket, key, expires_at) VALUES (?,?,?)", ("auth", "198.51.100.8", ts + 300.0))',
      'con.execute("INSERT OR REPLACE INTO auth_login_fails(login_key, ip_key, fails, locked_until, updated_at) VALUES (?,?,?,?,?)", ("old-caller", "1.2.3.4", 5, ts - 120.0, ts - 2 * 86400.0))',
      'con.execute("INSERT OR REPLACE INTO auth_login_fails(login_key, ip_key, fails, locked_until, updated_at) VALUES (?,?,?,?,?)", ("recent-caller", "1.2.3.4", 5, ts - 120.0, ts))',
      'con.execute("INSERT OR REPLACE INTO auth_login_fails(login_key, ip_key, fails, locked_until, updated_at) VALUES (?,?,?,?,?)", ("active-caller", "1.2.3.4", 5, ts + 600.0, ts - 2 * 86400.0))',
      'con.commit()',
      'con.close()',
    ].join('\n');
    const seeded = spawnSync('python', ['-c', seedScript, LOCK_DB, deadFile, liveFile], { encoding: 'utf8', env: pyEnv() });
    assert.equal(seeded.status, 0, seeded.stderr);

    const snapRes = await reqAt(jar, base, 'GET', '/api/v1/profile');
    assert.equal(snapRes.status, 200, JSON.stringify(snapRes.json));
    const profile = Object.assign({}, snapRes.json.data.profile, { unExperience: 5, level: 1 });
    const put = await reqAt(jar, base, 'PUT', '/api/v1/profile', {
      requestId: 'req-cleanup', clientVersion: '0.2.0', expectedRevision: 0, profile, reason: 'cleanup-probe',
    }, { 'X-CSRF-Token': csrf });
    assert.equal(put.status, 200, JSON.stringify(put.json));
    assert.equal(put.json.revision, 1);

    const inspectScript = [
      'import sqlite3, sys, json, os',
      'con = sqlite3.connect(sys.argv[1])',
      'out = {}',
      'out["sessions"] = [r[0] for r in con.execute("SELECT session_id FROM auth_sessions ORDER BY session_id")]',
      'out["replays"] = [r[0] for r in con.execute("SELECT request_id FROM request_replays ORDER BY request_id")]',
      'out["tokens"] = [r[0] for r in con.execute("SELECT token FROM import_tokens ORDER BY token")]',
      'out["rates"] = [r[0] for r in con.execute("SELECT key FROM auth_rate WHERE bucket = \'auth\' ORDER BY key")]',
      'out["fails"] = [r[0] for r in con.execute("SELECT login_key FROM auth_login_fails ORDER BY login_key")]',
      'out["deadFile"] = os.path.exists(sys.argv[2])',
      'out["liveFile"] = os.path.exists(sys.argv[3])',
      'print(json.dumps(out))',
    ].join('\n');
    const inspected = spawnSync('python', ['-c', inspectScript, LOCK_DB, deadFile, liveFile], { encoding: 'utf8', env: pyEnv() });
    assert.equal(inspected.status, 0, inspected.stderr);
    const state = JSON.parse(inspected.stdout);
    assert.ok(state.sessions.includes(sessionId), 'the live session must survive cleanup: ' + JSON.stringify(state.sessions));
    assert.ok(state.sessions.includes('sid_lapsed'),
      'a session whose access lapsed but whose refresh is alive must survive cleanup');
    assert.equal(state.sessions.includes('sid_expired'), false, 'a session whose refresh expired must be cleaned');
    assert.equal(state.sessions.includes('sid_revoked'), false, 'a revoked session must be cleaned');
    assert.ok(state.replays.includes('req-cleanup'), 'the valid replay row must be retained');
    assert.ok(state.replays.includes('fresh-replay'), 'a replay inside the 24h window must be retained');
    assert.equal(state.replays.includes('stale-replay'), false, 'a replay older than the 24h window must be cleaned');
    assert.deepEqual(state.tokens, ['tok_live'], 'expired import tokens must be cleaned and live ones kept');
    assert.ok(state.rates.includes('198.51.100.8'), 'an unexpired rate row must be kept');
    assert.equal(state.rates.includes('198.51.100.7'), false, 'an expired rate row must be cleaned');
    assert.equal(state.fails.includes('old-caller'), false, 'a long-expired lock row must be cleaned');
    assert.ok(state.fails.includes('recent-caller'), 'a recently expired lock row keeps its pacing memory');
    assert.ok(state.fails.includes('active-caller'), 'an active lock must be kept');
    assert.ok(state.fails.includes(displayName.toLowerCase()), 'the locked account row must be kept');
    assert.equal(state.deadFile, false, 'the expired import token file must be removed');
    assert.equal(state.liveFile, true, 'the live import token file must be kept');
  } finally {
    if (peer) peer.child.kill();
    server.child.kill();
    await sleep(200);
  }
}

async function allowlistCliPhase() {
  const db = path.join(TMP, 'ip-allow.db');
  for (const suffix of ['', '-wal', '-shm']) {
    try { fs.unlinkSync(db + suffix); } catch (e) { /* ignore */ }
  }
  // Loopback is always admitted, so a health probe still answers even when the
  // configured CIDRs do not contain 127.0.0.1.
  const server = await spawnApi(db, ALLOWLIST_PORT, ['--ip-allowlist', '10.0.0.0/8,2001:db8::/32']);
  try {
    const health = await fetch(`http://127.0.0.1:${ALLOWLIST_PORT}/health`);
    assert.equal(health.status, 200);
    assert.equal((await health.json()).ok, true);
  } finally {
    server.child.kill();
    await sleep(200);
  }
  // A malformed allowlist must fail startup loudly rather than silently opening
  // or silently closing the gate.
  const bad = spawnSync('python', [
    path.join(ROOT, 'server', 'api_v1.py'), '--db', path.join(TMP, 'ip-bad.db'), '--port', '8893',
    '--ip-allowlist', 'not-a-cidr',
  ], { encoding: 'utf8', env: pyEnv() });
  assert.notEqual(bad.status, 0, 'a malformed --ip-allowlist must fail startup');
  assert.match(bad.stderr + bad.stdout, /ip-allowlist/);
}

async function passwordLengthPhase() {
  const db = path.join(TMP, 'password-length.db');
  for (const suffix of ['', '-wal', '-shm']) {
    try { fs.unlinkSync(db + suffix); } catch (e) { /* ignore */ }
  }
  const base = `http://127.0.0.1:${PASSWORD_PORT}`;
  const server = await spawnApi(db, PASSWORD_PORT, []);
  const client = createCookieFetch({ origin: ALLOWED });
  const suffix = Date.now();
  try {
    const short = await reqAt(client, base, 'POST', '/api/v1/auth/bind', {
      requestId: 'req-password-short',
      clientVersion: '0.2.0',
      guestId: 'guest-pw5-' + suffix,
      displayName: 'pw5-' + suffix,
      password: '12345',
      confirm: 'bind-and-upload',
      uploadLocalSave: false,
    });
    assert.equal(short.status, 400, JSON.stringify(short.json));
    assert.equal(short.json.error.code, 'VALIDATION_FAILED');

    const minimal = await reqAt(client, base, 'POST', '/api/v1/auth/bind', {
      requestId: 'req-password-minimal',
      clientVersion: '0.2.0',
      guestId: 'guest-pw6-' + suffix,
      displayName: 'pw6-' + suffix,
      password: '123456',
      confirm: 'bind-and-upload',
      uploadLocalSave: false,
    });
    assert.equal(minimal.status, 201, JSON.stringify(minimal.json));
    assert.equal(minimal.json.ok, true);
  } finally {
    server.child.kill();
    await sleep(200);
  }
}

async function main() {
  fs.mkdirSync(TMP, { recursive: true });
  for (const suffix of ['', '-wal', '-shm']) {
    try { fs.unlinkSync(DB + suffix); } catch (e) { /* ignore */ }
  }
  const env = Object.assign({}, process.env);
  env.PYTHONPATH = DEPS + (env.PYTHONPATH ? ';' + env.PYTHONPATH : '');
  // A short lock window keeps the ADR-0059 backoff assertions affordable here; it
  // must still exceed the Argon2 time of the failures that set it, or the lock
  // expires before the assertion runs (production defaults 5 / 30s / doubling are
  // unit-tested in tools/test_hosted_policy.py).
  const child = spawn('python', [
    path.join(ROOT, 'server', 'api_v1.py'), '--db', DB, '--port', String(PORT),
    '--allow-origin', ALLOWED, '--login-lock-threshold', '3', '--login-lock-base', '30',
  ], {
    cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'],
  });
  const stderr = [];
  child.stderr.on('data', (d) => stderr.push(d.toString()));
  try {
    let ready = false;
    let startup = '';
    for (let i = 0; i < 80; i++) {
      try {
        const res = await fetch(BASE + '/health');
        if (res.ok) { ready = true; break; }
      } catch (e) { /* retry */ }
      await sleep(100);
    }
    assert.equal(ready, true, 'server did not start: ' + stderr.join(''));

    const corsAllowed = await fetch(BASE + '/health', { headers: { Origin: ALLOWED } });
    assert.equal(corsAllowed.headers.get('access-control-allow-origin'), ALLOWED);
    assert.equal(corsAllowed.headers.get('access-control-allow-credentials'), 'true');
    const corsBlocked = await fetch(BASE + '/health', { headers: { Origin: 'http://blocked.test' } });
    assert.equal(corsBlocked.headers.get('access-control-allow-origin'), null);
    const preflight = await fetch(BASE + '/api/v1/checkpoint', { method: 'OPTIONS', headers: { Origin: ALLOWED } });
    assert.match(preflight.headers.get('access-control-allow-headers'), /X-CSRF-Token/);

    const suffix = Date.now();
    const displayName = 'tester-' + suffix;
    const password = 'correct horse battery staple';
    const bind = await req(null, 'POST', '/api/v1/auth/bind', {
      requestId: 'req-bind',
      clientVersion: '0.2.0',
      guestId: 'guest-' + suffix,
      displayName,
      password,
      confirm: 'bind-and-upload',
      uploadLocalSave: false,
    });
    assert.equal(bind.status, 201, JSON.stringify(bind.json));
    assert.equal(bind.json.ok, true);

    // ADR-0058: the session credential is an HttpOnly cookie, never a body value.
    const dumped = JSON.stringify(bind.json);
    assert.equal(dumped.includes('"accessToken"'), false, 'accessToken leaked into the bind body');
    assert.equal(dumped.includes('"refreshToken"'), false, 'refreshToken leaked into the bind body');
    assert.equal(bind.json.data.session.cookieAuth, true);
    const csrf = bind.json.data.session.csrfToken;
    assert.ok(csrf, 'bind must hand back the session CSRF token');
    assert.equal(bind.setCookies.length, 2, JSON.stringify(bind.setCookies));
    const flags = cookieFlags(bind.setCookies);
    assert.ok(flags.every((line) => line.includes('httponly')), JSON.stringify(flags));
    assert.ok(flags.every((line) => line.includes('secure') && line.includes('samesite=none')), JSON.stringify(flags));
    assert.ok(flags.some((line) => line.startsWith('isekai_at=') && line.includes('path=/api/v1;')), JSON.stringify(flags));
    assert.ok(flags.some((line) => line.startsWith('isekai_rt=') && line.includes('path=/api/v1/auth/refresh;')), JSON.stringify(flags));
    assert.ok(cookie.get(BASE + '/api/v1/profile', 'isekai_at'), 'access cookie must be held for /api/v1');

    const session = await req(null, 'GET', '/api/v1/auth/session');
    assert.equal(session.status, 200);
    assert.equal(session.json.data.authenticated, true);
    assert.equal(session.json.data.authVia, 'cookie');
    assert.equal(session.json.data.account.displayName, displayName);
    assert.equal(session.json.data.csrfToken, csrf, 'session must report the CSRF token the page holds');

    // The mutation gates, in the order a hostile page would try them.
    const noCsrf = await req(null, 'PUT', '/api/v1/profile', {
      requestId: 'req-no-csrf', clientVersion: '0.2.0', expectedRevision: 0, profile: { level: 1 },
    });
    assert.equal(noCsrf.status, 403, JSON.stringify(noCsrf.json));
    assert.equal(noCsrf.json.error.code, 'CSRF_FAILED');

    const badCsrf = await req(null, 'PUT', '/api/v1/profile', {
      requestId: 'req-bad-csrf', clientVersion: '0.2.0', expectedRevision: 0, profile: { level: 1 },
    }, { 'X-CSRF-Token': 'not-the-session-token' });
    assert.equal(badCsrf.status, 403);
    assert.equal(badCsrf.json.error.code, 'CSRF_FAILED');

    const badOrigin = await req(cookie, 'PUT', '/api/v1/profile', {
      requestId: 'req-bad-origin', clientVersion: '0.2.0', expectedRevision: 0, profile: { level: 1 },
    }, { 'X-CSRF-Token': csrf, Origin: 'http://evil.test' });
    assert.equal(badOrigin.status, 403, JSON.stringify(badOrigin.json));
    assert.equal(badOrigin.json.error.code, 'ORIGIN_DENIED');

    const formPost = await req(cookie, 'PUT', '/api/v1/profile', {
      requestId: 'req-form', clientVersion: '0.2.0', expectedRevision: 0, profile: { level: 1 },
    }, { 'X-CSRF-Token': csrf, 'Content-Type': 'application/x-www-form-urlencoded' });
    assert.equal(formPost.status, 415, JSON.stringify(formPost.json));
    assert.equal(formPost.json.error.code, 'CONTENT_TYPE_DENIED');

    const profileRes = await req(null, 'GET', '/api/v1/profile');
    assert.equal(profileRes.status, 200);
    assert.equal(profileRes.json.revision, 0);
    const profile = Object.assign({}, profileRes.json.data.profile, { unExperience: 100, level: 1 });

    const putProfile = await req(cookie, 'PUT', '/api/v1/profile', {
      requestId: 'req-profile',
      clientVersion: '0.2.0',
      expectedRevision: 0,
      profile,
      reason: 'test-profile',
    }, { 'X-CSRF-Token': csrf });
    assert.equal(putProfile.status, 200, JSON.stringify(putProfile.json));
    assert.equal(putProfile.json.revision, 1);

    const putRun = await req(cookie, 'PUT', '/api/v1/run', {
      requestId: 'req-run',
      clientVersion: '0.2.0',
      expectedRevision: 1,
      activeRun: {
        world: 'magic',
        rootId: '1000001',
        seed: 42,
        save: { version: 1, eventId: '1000042', year: 5, ended: false, str: 9 },
        extras: { talentIds: [89], consumed: ['1000001'], eventsPlayed: 3, history: [] },
      },
      reason: 'test-run',
    }, { 'X-CSRF-Token': csrf });
    assert.equal(putRun.status, 200, JSON.stringify(putRun.json));
    assert.equal(putRun.json.revision, 2);

    const complete = await req(cookie, 'POST', '/api/v1/lives/complete', {
      requestId: 'req-life',
      clientVersion: '0.2.0',
      expectedRevision: 2,
      profile: Object.assign({}, profile),
      life: {
        world: 'magic', seed: 42, rootId: '1000001', years: 20, eventsPlayed: 2,
        reason: '寿终', expGain: 20, attrs: { str: 9 }, talents: ['测试'],
      },
      events: [
        { seq: 0, year: 0, eventId: '1000001', content: '开始', delta: '' },
        { seq: 1, year: 1, eventId: '1000002', content: '结束', delta: '属性 力量+1' },
      ],
      awardRain: {
        id: 'rain-1', seed: 7, level: 2, totalExp: 20, collectedExp: 0, status: 'active',
        balls: [
          { id: 0, value: 8, kind: 'white', side: 'left', collectedAt: null },
          { id: 1, value: 12, kind: 'gold', side: 'right', collectedAt: null },
        ],
      },
    }, { 'X-CSRF-Token': csrf });
    assert.equal(complete.status, 200, JSON.stringify(complete.json));
    assert.equal(complete.json.revision, 3);
    const lifeId = complete.json.data.lifeId;

    const collect = await req(cookie, 'POST', '/api/v1/awards/collect', {
      requestId: 'req-award',
      clientVersion: '0.2.0',
      expectedRevision: 3,
      rainId: 'rain-1',
      ballId: 0,
    }, { 'X-CSRF-Token': csrf });
    assert.equal(collect.status, 200, JSON.stringify(collect.json));
    assert.equal(collect.json.revision, 4);

    const redeem = await req(cookie, 'POST', '/api/v1/rewards/redeem', {
      requestId: 'req-reward',
      clientVersion: '0.2.0',
      expectedRevision: 4,
      code: 'test',
    }, { 'X-CSRF-Token': csrf });
    assert.equal(redeem.status, 200, JSON.stringify(redeem.json));
    assert.equal(redeem.json.revision, 5);

    const lives = await req(null, 'GET', '/api/v1/lives');
    assert.equal(lives.status, 200);
    assert.equal(lives.json.data.lives.length, 1);
    const life = await req(null, 'GET', '/api/v1/lives/' + lifeId);
    assert.equal(life.status, 200);
    assert.equal(life.json.data.life.events.length, 2);

    const plugin = await req(cookie, 'PUT', '/api/v1/plugins/state/example.plugin', {
      requestId: 'req-plugin',
      clientVersion: '0.2.0',
      expectedRevision: 5,
      pluginId: 'example.plugin',
      version: 1,
      state: { theme: 'dark' },
    }, { 'X-CSRF-Token': csrf });
    assert.equal(plugin.status, 200, JSON.stringify(plugin.json));
    assert.equal(plugin.json.revision, 6);
    const pluginGet = await req(null, 'GET', '/api/v1/plugins/state/example.plugin');
    assert.equal(pluginGet.status, 200);
    assert.equal(pluginGet.json.data.pluginState.state.theme, 'dark');

    // ADR-0019 section 5: identity fields are rejected, not silently ignored.
    const submittedIdentity = await req(cookie, 'PUT', '/api/v1/profile', {
      requestId: 'req-identity', clientVersion: '0.2.0', expectedRevision: 6, profile,
      accountId: 'acct_someone_else',
    }, { 'X-CSRF-Token': csrf });
    assert.equal(submittedIdentity.status, 400, JSON.stringify(submittedIdentity.json));
    assert.equal(submittedIdentity.json.error.code, 'VALIDATION_FAILED');
    assert.match(submittedIdentity.json.error.message, /may not submit/);

    // The gate must not eat the plugin vocabulary: permissions/network are
    // legitimate keys inside a manifest-shaped state, so only top level is scanned.
    const nestedVocab = await req(cookie, 'PUT', '/api/v1/plugins/state/example.plugin', {
      requestId: 'req-nested',
      clientVersion: '0.2.0',
      expectedRevision: 6,
      pluginId: 'example.plugin',
      version: 1,
      state: { permissions: ['storage'], network: { domains: [] } },
    }, { 'X-CSRF-Token': csrf });
    assert.equal(nestedVocab.status, 200, JSON.stringify(nestedVocab.json));
    assert.equal(nestedVocab.json.revision, 7);
    const nestedRead = await req(null, 'GET', '/api/v1/plugins/state/example.plugin');
    assert.deepEqual(nestedRead.json.data.pluginState.state.permissions, ['storage']);

    // Refresh rides the path-scoped HttpOnly cookie. Presenting the session's CSRF
    // token rotates the long-lived credentials too: refresh hash, CSRF token and
    // refresh expiry all move and both cookies are re-issued.
    const refreshed = await req(cookie, 'POST', '/api/v1/auth/refresh', {
      requestId: 'req-refresh', clientVersion: '0.2.0',
    }, { 'X-CSRF-Token': csrf });
    assert.equal(refreshed.status, 200, JSON.stringify(refreshed.json));
    assert.equal(refreshed.json.data.session.cookieAuth, true);
    assert.equal(JSON.stringify(refreshed.json).includes('"accessToken"'), false);
    const csrf2 = refreshed.json.data.session.csrfToken;
    assert.ok(csrf2 && csrf2 !== csrf, 'refresh must rotate the CSRF token');
    assert.equal(refreshed.setCookies.length, 2, 'a CSRF-bearing refresh must re-issue both cookies');

    // ADR-0064: a reloaded page has lost the in-memory CSRF token but still holds
    // the Path-scoped refresh cookie. A CSRF-less refresh is the bootstrap path:
    // it may only swap the short-lived access cookie; refresh hash, CSRF token and
    // refresh expiry stay put, so a caller that merely rode the cookie cannot
    // rotate or extend the long-lived credential. It still returns the current
    // CSRF token in the body, which only an allowed origin can read.
    const beforeBootstrap = {
      access: cookie.get(BASE + '/api/v1/profile', 'isekai_at').value,
      refresh: cookie.get(BASE + '/api/v1/auth/refresh', 'isekai_rt').value,
      refreshExpiresAt: refreshed.json.data.session.refreshExpiresAt,
    };
    const bootstrapRefresh = await req(cookie, 'POST', '/api/v1/auth/refresh', {
      requestId: 'req-refresh-bootstrap', clientVersion: '0.2.0',
    });
    assert.equal(bootstrapRefresh.status, 200, JSON.stringify(bootstrapRefresh.json));
    assert.equal(bootstrapRefresh.json.data.session.csrfToken, csrf2, 'a CSRF-less refresh must not rotate the CSRF token');
    assert.equal(bootstrapRefresh.json.data.session.cookieAuth, true);
    assert.equal(bootstrapRefresh.json.data.session.sessionId, refreshed.json.data.session.sessionId);
    assert.equal(bootstrapRefresh.json.data.session.refreshExpiresAt, beforeBootstrap.refreshExpiresAt,
      'a CSRF-less refresh must not extend the refresh expiry');
    assert.equal(JSON.stringify(bootstrapRefresh.json).includes('"accessToken"'), false);
    assert.equal(bootstrapRefresh.setCookies.length, 1,
      'a CSRF-less refresh must re-issue only the access cookie: ' + JSON.stringify(bootstrapRefresh.setCookies));
    assert.ok(bootstrapRefresh.setCookies[0].toLowerCase().startsWith('isekai_at='),
      JSON.stringify(bootstrapRefresh.setCookies));
    assert.equal(cookie.get(BASE + '/api/v1/auth/refresh', 'isekai_rt').value, beforeBootstrap.refresh,
      'the refresh cookie must not change without CSRF');
    assert.notEqual(cookie.get(BASE + '/api/v1/profile', 'isekai_at').value, beforeBootstrap.access,
      'the access cookie must still rotate');
    const bootstrappedSession = await req(null, 'GET', '/api/v1/auth/session');
    assert.equal(bootstrappedSession.status, 200);
    assert.equal(bootstrappedSession.json.data.csrfToken, csrf2,
      'the bootstrap response and /auth/session must agree on the CSRF token');

    // A token that is offered but wrong is a CSRF failure, never a silent downgrade
    // to the access-only path, and it must not rotate anything.
    const wrongRefreshCsrf = await req(cookie, 'POST', '/api/v1/auth/refresh', {
      requestId: 'req-refresh-bad-csrf', clientVersion: '0.2.0',
    }, { 'X-CSRF-Token': 'not-the-session-token' });
    assert.equal(wrongRefreshCsrf.status, 403, JSON.stringify(wrongRefreshCsrf.json));
    assert.equal(wrongRefreshCsrf.json.error.code, 'CSRF_FAILED');
    assert.equal(wrongRefreshCsrf.setCookies.length, 0, 'a refused refresh must not set cookies');
    assert.equal(cookie.get(BASE + '/api/v1/auth/refresh', 'isekai_rt').value, beforeBootstrap.refresh,
      'a refused refresh must not rotate the refresh cookie');

    // A foreign site cannot refresh at all: the Origin gate runs before the
    // refresh credential is even looked at, so cross-site JS can neither rotate
    // the session nor read the CSRF token out of the response.
    const evilRefresh = await req(cookie, 'POST', '/api/v1/auth/refresh', {
      requestId: 'req-refresh-evil', clientVersion: '0.2.0',
    }, { Origin: 'http://evil.test', 'X-CSRF-Token': csrf2 });
    assert.equal(evilRefresh.status, 403, JSON.stringify(evilRefresh.json));
    assert.equal(evilRefresh.json.error.code, 'ORIGIN_DENIED');
    assert.equal(evilRefresh.setCookies.length, 0, 'a denied refresh must not set cookies');
    assert.equal(cookie.get(BASE + '/api/v1/auth/refresh', 'isekai_rt').value, beforeBootstrap.refresh,
      'an origin-denied refresh must not rotate the refresh cookie');
    assert.equal((await req(null, 'GET', '/api/v1/auth/session')).status, 200,
      'the session must still be usable after the refused refresh attempts');

    const staleCsrf = await req(cookie, 'PUT', '/api/v1/profile', {
      requestId: 'req-stale-csrf', clientVersion: '0.2.0', expectedRevision: 6, profile,
    }, { 'X-CSRF-Token': csrf });
    assert.equal(staleCsrf.status, 403);
    assert.equal(staleCsrf.json.error.code, 'CSRF_FAILED', 'the rotated token must stop working');

    // Referer stands in when Origin is absent, which is what some browsers do
    // for same-origin navigation-initiated posts.
    const viaReferer = await req(jarNoOrigin, 'PUT', '/api/v1/profile', {
      requestId: 'req-referer', clientVersion: '0.2.0', expectedRevision: 7,
      profile: Object.assign({}, profile, { level: 2 }),
    }, { 'X-CSRF-Token': csrf2, Referer: ALLOWED + '/play' });
    assert.equal(viaReferer.status, 200, JSON.stringify(viaReferer.json));
    assert.equal(viaReferer.json.revision, 8);

    const noProof = await req(jarNoOrigin, 'PUT', '/api/v1/profile', {
      requestId: 'req-no-proof', clientVersion: '0.2.0', expectedRevision: 8, profile,
    }, { 'X-CSRF-Token': csrf2 });
    assert.equal(noProof.status, 403, JSON.stringify(noProof.json));
    assert.equal(noProof.json.error.code, 'ORIGIN_DENIED', 'neither Origin nor Referer means no browser proven it');

    // One request may never speak for two identities.
    const bearerBind = await req(bearerless, 'POST', '/api/v1/auth/bind', {
      requestId: 'req-bearer',
      clientVersion: '0.2.0',
      guestId: 'guest-bearer-' + suffix,
      displayName: 'bearer-' + suffix,
      password,
      confirm: 'bind-and-upload',
      uploadLocalSave: false,
      sessionMode: 'bearer',
    });
    assert.equal(bearerBind.status, 201, JSON.stringify(bearerBind.json));
    const bearerToken = bearerBind.json.data.session.accessToken;
    assert.ok(bearerToken, 'an explicit bearer session still gets its token');
    assert.equal(bearerBind.setCookies.length, 0, 'a bearer session must not plant cookies');
    assert.equal(bearerBind.json.data.session.cookieAuth, false);

    const bearerOnly = await req(bearerless, 'GET', '/api/v1/profile', undefined, { Authorization: 'Bearer ' + bearerToken });
    assert.equal(bearerOnly.status, 200, JSON.stringify(bearerOnly.json));

    const riding = await req(cookie, 'GET', '/api/v1/profile', undefined, { Authorization: 'Bearer ' + bearerToken });
    assert.equal(riding.status, 401, JSON.stringify(riding.json));
    assert.equal(riding.json.error.code, 'AUTH_CONFLICT', 'a second identity may not ride the victim cookie');

    const forgedAlone = await req(bearerless, 'GET', '/api/v1/profile', undefined, { Authorization: 'Bearer never-issued' });
    assert.equal(forgedAlone.status, 401);
    assert.equal(forgedAlone.json.error.code, 'AUTH_REQUIRED');

    // Bearer mode keeps its own rules: the body refreshToken is the credential, so
    // no CSRF header is involved (ADR-0058's exception) and the response carries
    // the new pair instead of Set-Cookie.
    const bearerRefresh = await req(bearerless, 'POST', '/api/v1/auth/refresh', {
      requestId: 'req-bearer-refresh', clientVersion: '0.2.0',
      refreshToken: bearerBind.json.data.session.refreshToken,
    });
    assert.equal(bearerRefresh.status, 200, JSON.stringify(bearerRefresh.json));
    assert.equal(bearerRefresh.setCookies.length, 0, 'a bearer refresh must not plant cookies');
    assert.equal(bearerRefresh.json.data.session.cookieAuth, false);
    assert.ok(bearerRefresh.json.data.session.accessToken && bearerRefresh.json.data.session.refreshToken,
      'a bearer refresh must return a fresh token pair');

    const conflict = await req(cookie, 'PUT', '/api/v1/profile', {
      requestId: 'req-conflict', clientVersion: '0.2.0', expectedRevision: 0, profile,
    }, { 'X-CSRF-Token': csrf2 });
    assert.equal(conflict.status, 409);
    assert.equal(conflict.json.error.code, 'REVISION_CONFLICT');

    const unauth = await req(createCookieFetch({ origin: ALLOWED, storeCookies: false }), 'GET', '/api/v1/profile');
    assert.equal(unauth.status, 401);
    assert.equal(unauth.json.error.code, 'AUTH_REQUIRED');

    const logout = await req(cookie, 'POST', '/api/v1/auth/logout', { requestId: 'req-logout', clientVersion: '0.2.0' }, { 'X-CSRF-Token': csrf2 });
    assert.equal(logout.status, 200);
    assert.ok(logout.setCookies.every((line) => /max-age=0/i.test(line)), JSON.stringify(logout.setCookies));
    const afterLogout = await req(null, 'GET', '/api/v1/auth/session');
    assert.equal(afterLogout.status, 401);

    const login = await req(cookie, 'POST', '/api/v1/auth/login', {
      requestId: 'req-login', clientVersion: '0.2.0', login: displayName, password,
    });
    assert.equal(login.status, 200, JSON.stringify(login.json));
    assert.equal(JSON.stringify(login.json).includes('"accessToken"'), false);
    const reopened = await req(cookie, 'GET', '/api/v1/profile');
    assert.equal(reopened.status, 200);
    assert.equal(reopened.json.data.profile.level, 2, 'the session must come back through the cookie alone');

    const wrong = await req(bearerless, 'POST', '/api/v1/auth/login', {
      requestId: 'req-wrong', clientVersion: '0.2.0', login: displayName, password: 'not-the-password',
    });
    assert.equal(wrong.status, 401);
    assert.equal(wrong.json.error.code, 'AUTH_INVALID');

    // ADR-0059: repeated failures against (login, ip) lock the account. The answer
    // must be indistinguishable from a bad password, both in the code and in the
    // timing shape (it is raised before any Argon2 work), or the lock becomes an
    // account enumerator.
    for (let i = 0; i < 2; i++) {
      const again = await req(bearerless, 'POST', '/api/v1/auth/login', {
        requestId: 'req-wrong-' + i, clientVersion: '0.2.0', login: displayName, password: 'not-the-password',
      });
      assert.equal(again.status, 401);
      assert.equal(again.json.error.code, 'AUTH_INVALID');
    }
    const locked = await req(bearerless, 'POST', '/api/v1/auth/login', {
      requestId: 'req-locked', clientVersion: '0.2.0', login: displayName, password,
    });
    assert.equal(locked.status, 401, 'a locked account must not accept the correct password');
    assert.equal(locked.json.error.code, 'AUTH_INVALID', 'the lock must not be distinguishable');
    assert.equal('retryAfter' in locked.json.error, false, 'a locked response must not expose retryAfter');
    assert.equal(locked.json.error.retryable, false);
    assert.deepEqual(Object.keys(locked.json.error).sort(), Object.keys(wrong.json.error).sort(),
      'a locked attempt and a wrong password must have the same error shape');

    // Asking twice must not change the answer: a lock that revealed itself through
    // a different code, or through the Argon2 work the correct password would
    // trigger, is an account enumerator. Expiry itself is unit-tested in
    // tools/test_hosted_policy.py rather than waited out here.
    for (const attempt of ['req-locked-again', 'req-locked-third']) {
      const holding = await req(bearerless, 'POST', '/api/v1/auth/login', {
        requestId: attempt, clientVersion: '0.2.0', login: displayName, password,
      });
      assert.equal(holding.status, 401, attempt + ': a 30s lock must still be holding');
      assert.equal(holding.json.error.code, 'AUTH_INVALID');
    }

    let limited = false;
    for (let i = 0; i < 25; i++) {
      const r = await req(bearerless, 'POST', '/api/v1/auth/login', {
        requestId: 'req-rate-' + i, clientVersion: '0.2.0', login: 'nobody-' + suffix, password: 'bad',
      });
      if (r.status === 429) limited = true;
    }
    assert.equal(limited, true, 'rate limit did not trigger');

    const auditScript = [
      'import sqlite3, json, sys',
      'con = sqlite3.connect(sys.argv[1])',
      'rows = con.execute("SELECT event, ok, COUNT(*) FROM auth_audit GROUP BY event, ok").fetchall()',
      'print(json.dumps(rows))',
    ].join('\n');
    const audit = spawnSync('python', ['-c', auditScript, DB], { encoding: 'utf8' });
    assert.equal(audit.status, 0, audit.stderr);
    const events = new Set(JSON.parse(audit.stdout).map((r) => r[0]));
    for (const event of ['bind', 'login', 'refresh', 'logout', 'auth_failed', 'rate_limit', 'csrf_failed', 'origin_denied', 'login_locked']) {
      assert.ok(events.has(event), 'missing audit event: ' + event + ' in ' + JSON.stringify([...events]));
    }
    // A rejected request must never become a way to read a secret back.
    const secrets = spawnSync('python', ['-c', [
      'import sqlite3, sys',
      'con = sqlite3.connect(sys.argv[1])',
      'rows = con.execute("SELECT detail_json FROM auth_audit").fetchall()',
      'blob = " ".join(r[0] for r in rows)',
      'print("leak" if ("isekai_at" in blob or "csrf=" in blob.lower()) else "clean")',
    ].join('\n'), DB], { encoding: 'utf8' });
    assert.match(secrets.stdout, /clean/, 'audit rows must not carry cookie or CSRF values');

    // ADR-0064: persistence across process restarts, expired-row cleanup, and the
    // optional IP allowlist CLI. Separate databases/ports so they cannot disturb
    // the rate budget of the flow above.
    await lockAndCleanupPhase();
    await allowlistCliPhase();
    await passwordLengthPhase();

    console.log('API V1 TEST PASS');
  } finally {
    child.kill();
    await sleep(200);
  }
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
});
