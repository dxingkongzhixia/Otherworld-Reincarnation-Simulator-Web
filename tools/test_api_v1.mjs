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

async function req(fetcher, method, p, body, headers) {
  const send = fetcher || cookie;
  const init = { method, headers: Object.assign({ 'Content-Type': 'application/json' }, headers || {}) };
  if (body !== undefined) init.body = JSON.stringify(body);
  const res = await send(BASE + p, init);
  let json = null;
  try { json = await res.json(); } catch (e) { /* ignore */ }
  const setCookies = typeof res.headers.getSetCookie === 'function'
    ? res.headers.getSetCookie()
    : [res.headers.get('set-cookie')].filter(Boolean);
  return { status: res.status, json, headers: res.headers, setCookies };
}

function cookieFlags(lines) {
  return lines.map((line) => line.toLowerCase());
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

    // Refresh rides the path-scoped HttpOnly cookie, and rotates the CSRF token.
    const refreshed = await req(cookie, 'POST', '/api/v1/auth/refresh', {
      requestId: 'req-refresh', clientVersion: '0.2.0',
    });
    assert.equal(refreshed.status, 200, JSON.stringify(refreshed.json));
    assert.equal(refreshed.json.data.session.cookieAuth, true);
    assert.equal(JSON.stringify(refreshed.json).includes('"accessToken"'), false);
    const csrf2 = refreshed.json.data.session.csrfToken;
    assert.ok(csrf2 && csrf2 !== csrf, 'refresh must rotate the CSRF token');
    assert.equal(refreshed.setCookies.length, 2, 'refresh must re-issue both cookies');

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
