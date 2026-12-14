import { API_LIBS } from './paths.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = path.join(ROOT, '_tmp', 'api-v1');
const DB = path.join(TMP, 'api.db');
const PORT = 8896;
const BASE = `http://127.0.0.1:${PORT}`;
const DEPS = API_LIBS;

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function call(method, p, body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  const res = await fetch(BASE + p, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  let json = null;
  try { json = await res.json(); } catch (e) { /* ignore */ }
  return { status: res.status, json };
}

async function main() {
  fs.mkdirSync(TMP, { recursive: true });
  for (const suffix of ['', '-wal', '-shm']) {
    try { fs.unlinkSync(DB + suffix); } catch (e) { /* ignore */ }
  }
  const env = Object.assign({}, process.env);
  env.PYTHONPATH = DEPS + (env.PYTHONPATH ? ';' + env.PYTHONPATH : '');
  const child = spawn('python', [path.join(ROOT, 'server', 'api_v1.py'), '--db', DB, '--port', String(PORT), '--allow-origin', 'http://allowed.test'], {
    cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'],
  });
  const stderr = [];
  child.stderr.on('data', (d) => stderr.push(d.toString()));
  try {
    let ready = false;
    for (let i = 0; i < 80; i++) {
      try {
        const res = await fetch(BASE + '/health');
        if (res.ok) { ready = true; break; }
      } catch (e) { /* retry */ }
      await sleep(100);
    }
    assert.equal(ready, true, 'server did not start: ' + stderr.join(''));

    const corsAllowed = await fetch(BASE + '/health', { headers: { Origin: 'http://allowed.test' } });
    assert.equal(corsAllowed.headers.get('access-control-allow-origin'), 'http://allowed.test');
    const corsBlocked = await fetch(BASE + '/health', { headers: { Origin: 'http://blocked.test' } });
    assert.equal(corsBlocked.headers.get('access-control-allow-origin'), null);

    const suffix = Date.now();
    const displayName = 'tester-' + suffix;
    const password = 'correct horse battery staple';
    const guestId = 'guest-' + suffix;
    const bind = await call('POST', '/api/v1/auth/bind', {
      requestId: 'req-bind',
      clientVersion: '0.2.0',
      guestId,
      displayName,
      password,
      confirm: 'bind-and-upload',
      uploadLocalSave: false,
    });
    assert.equal(bind.status, 201, JSON.stringify(bind.json));
    assert.equal(bind.json.ok, true);
    const token = bind.json.data.session.accessToken;
    const refreshToken = bind.json.data.session.refreshToken;
    assert.ok(token && refreshToken);

    const session = await call('GET', '/api/v1/auth/session', undefined, token);
    assert.equal(session.status, 200);
    assert.equal(session.json.data.authenticated, true);
    assert.equal(session.json.data.account.displayName, displayName);

    let profileRes = await call('GET', '/api/v1/profile', undefined, token);
    assert.equal(profileRes.status, 200);
    assert.equal(profileRes.json.revision, 0);
    const profile = Object.assign({}, profileRes.json.data.profile, { unExperience: 100, level: 1 });

    const putProfile = await call('PUT', '/api/v1/profile', {
      requestId: 'req-profile',
      clientVersion: '0.2.0',
      expectedRevision: 0,
      profile,
      reason: 'test-profile',
    }, token);
    assert.equal(putProfile.status, 200, JSON.stringify(putProfile.json));
    assert.equal(putProfile.json.revision, 1);

    const putRun = await call('PUT', '/api/v1/run', {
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
    }, token);
    assert.equal(putRun.status, 200, JSON.stringify(putRun.json));
    assert.equal(putRun.json.revision, 2);

    const complete = await call('POST', '/api/v1/lives/complete', {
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
    }, token);
    assert.equal(complete.status, 200, JSON.stringify(complete.json));
    assert.equal(complete.json.revision, 3);
    const lifeId = complete.json.data.lifeId;

    const collect = await call('POST', '/api/v1/awards/collect', {
      requestId: 'req-award',
      clientVersion: '0.2.0',
      expectedRevision: 3,
      rainId: 'rain-1',
      ballId: 0,
    }, token);
    assert.equal(collect.status, 200, JSON.stringify(collect.json));
    assert.equal(collect.json.revision, 4);

    const redeem = await call('POST', '/api/v1/rewards/redeem', {
      requestId: 'req-reward',
      clientVersion: '0.2.0',
      expectedRevision: 4,
      code: 'test',
    }, token);
    assert.equal(redeem.status, 200, JSON.stringify(redeem.json));
    assert.equal(redeem.json.revision, 5);

    const lives = await call('GET', '/api/v1/lives', undefined, token);
    assert.equal(lives.status, 200);
    assert.equal(lives.json.data.lives.length, 1);
    const life = await call('GET', '/api/v1/lives/' + lifeId, undefined, token);
    assert.equal(life.status, 200);
    assert.equal(life.json.data.life.events.length, 2);

    const plugin = await call('PUT', '/api/v1/plugins/state/example.plugin', {
      requestId: 'req-plugin',
      clientVersion: '0.2.0',
      expectedRevision: 5,
      pluginId: 'example.plugin',
      version: 1,
      state: { theme: 'dark' },
    }, token);
    assert.equal(plugin.status, 200, JSON.stringify(plugin.json));
    assert.equal(plugin.json.revision, 6);
    const pluginGet = await call('GET', '/api/v1/plugins/state/example.plugin', undefined, token);
    assert.equal(pluginGet.status, 200);
    assert.equal(pluginGet.json.data.pluginState.state.theme, 'dark');

    const refreshed = await call('POST', '/api/v1/auth/refresh', {
      requestId: 'req-refresh', clientVersion: '0.2.0', refreshToken,
    });
    assert.equal(refreshed.status, 200);
    const token2 = refreshed.json.data.session.accessToken;
    assert.ok(token2);

    const login = await call('POST', '/api/v1/auth/login', {
      requestId: 'req-login', clientVersion: '0.2.0', login: displayName, password,
    });
    assert.equal(login.status, 200);
    assert.ok(login.json.data.session.accessToken);

    const wrong = await call('POST', '/api/v1/auth/login', {
      requestId: 'req-wrong', clientVersion: '0.2.0', login: displayName, password: 'not-the-password',
    });
    assert.equal(wrong.status, 401);
    assert.equal(wrong.json.error.code, 'AUTH_INVALID');

    const conflict = await call('PUT', '/api/v1/profile', {
      requestId: 'req-conflict', clientVersion: '0.2.0', expectedRevision: 0, profile,
    }, token2);
    assert.equal(conflict.status, 409);
    assert.equal(conflict.json.error.code, 'REVISION_CONFLICT');

    const unauth = await call('GET', '/api/v1/profile');
    assert.equal(unauth.status, 401);
    assert.equal(unauth.json.error.code, 'AUTH_REQUIRED');

    const logout = await call('POST', '/api/v1/auth/logout', { requestId: 'req-logout', clientVersion: '0.2.0' }, token2);
    assert.equal(logout.status, 200);
    const afterLogout = await call('GET', '/api/v1/auth/session', undefined, token2);
    assert.equal(afterLogout.status, 401);

    let limited = false;
    for (let i = 0; i < 25; i++) {
      const r = await call('POST', '/api/v1/auth/login', {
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
    for (const event of ['bind', 'login', 'refresh', 'logout', 'auth_failed', 'rate_limit']) {
      assert.ok(events.has(event), 'missing audit event: ' + event + ' in ' + JSON.stringify([...events]));
    }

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
