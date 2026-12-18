/**
 * ADR-0108: hosted event votes are aggregated across users and limited to one
 * vote per device (voter IP). X-Forwarded-For is honoured only from the
 * configured trusted proxy; behind Caddy that proxy is loopback.
 */
import { API_LIBS } from './paths.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createCookieFetch } from './lib/fetch-cookie.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = path.join(ROOT, '_tmp', 'hosted-votes');
const DB = path.join(TMP, 'votes.db');
const PORT = 8893;
const ORIGIN = 'http://allowed.test';
const BASE = `http://127.0.0.1:${PORT}`;
const DEPS = API_LIBS;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let requestSeq = 0;

function nextRequestId(prefix) {
  requestSeq += 1;
  return `req-${prefix}-${Date.now().toString(36)}-${requestSeq}`;
}

async function reqAt(fetcher, method, p, body, headers) {
  const init = { method, headers: Object.assign({ 'Content-Type': 'application/json' }, headers || {}) };
  if (body !== undefined) init.body = JSON.stringify(body);
  const res = await fetcher(BASE + p, init);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (e) { /* binary or empty */ }
  return { status: res.status, json, text, headers: res.headers };
}

function pyEnv() {
  const env = Object.assign({}, process.env);
  env.PYTHONPATH = DEPS + (env.PYTHONPATH ? ';' + env.PYTHONPATH : '');
  return env;
}

function pyQuery(code, dbPath) {
  const proc = spawnSync('python', ['-X', 'utf8', '-c', code, dbPath], {
    cwd: ROOT, env: pyEnv(), encoding: 'utf8',
  });
  assert.equal(proc.status, 0, proc.stderr || proc.stdout);
  return JSON.parse(proc.stdout.trim());
}

function makeClient() {
  const jar = createCookieFetch({ origin: ORIGIN });
  return { jar, csrf: null, displayName: null };
}

async function bindClient(client, label, xff) {
  const suffix = Date.now() + '-' + Math.random().toString(36).slice(2, 8);
  const displayName = `${label}-${suffix}`;
  const password = 'correct horse battery staple';
  const res = await reqAt(client.jar, 'POST', '/api/v1/auth/bind', {
    requestId: nextRequestId('bind'),
    clientVersion: '0.2.0',
    guestId: `guest-${label}-${suffix}`,
    displayName,
    password,
    confirm: 'bind-and-upload',
    uploadLocalSave: false,
  }, { 'X-Forwarded-For': xff });
  assert.equal(res.status, 201, JSON.stringify(res.json));
  client.csrf = res.json.data.session.csrfToken;
  client.displayName = displayName;
  assert.ok(client.csrf, 'bind must hand back a CSRF token');
}

async function getStats(client, world, ids, xff) {
  const query = `?world=${encodeURIComponent(world)}&ids=${encodeURIComponent(ids.join(','))}`;
  const res = await reqAt(client.jar, 'GET', '/api/v1/event-stats' + query, undefined, { 'X-Forwarded-For': xff });
  return res;
}

async function vote(client, world, eventId, value, xff, requestId) {
  return reqAt(client.jar, 'PUT', '/api/v1/event-votes', {
    requestId: requestId || nextRequestId('vote'),
    clientVersion: '0.2.0',
    world,
    eventId,
    value,
  }, { 'X-CSRF-Token': client.csrf, 'X-Forwarded-For': xff });
}

function pickStat(stats, id) {
  const s = stats[id];
  return [Number(s.likeDelta), Number(s.dislikeDelta), Number(s.myVote)];
}

async function main() {
  fs.mkdirSync(TMP, { recursive: true });
  for (const suffix of ['', '-wal', '-shm']) {
    try { fs.unlinkSync(DB + suffix); } catch (e) { /* ignore */ }
  }
  const child = spawn('python', [
    path.join(ROOT, 'server', 'api_v1.py'),
    '--db', DB,
    '--port', String(PORT),
    '--allow-origin', ORIGIN,
    '--trusted-proxy', '127.0.0.1/32,::1/128',
    '--cleanup-interval', '0',
  ], { cwd: ROOT, env: pyEnv(), stdio: ['ignore', 'pipe', 'pipe'] });
  const logs = [];
  child.stdout.on('data', (d) => logs.push(d.toString()));
  child.stderr.on('data', (d) => logs.push(d.toString()));
  try {
    let ready = false;
    for (let i = 0; i < 80; i++) {
      try {
        const res = await fetch(`${BASE}/health`);
        if (res.ok) {
          const health = await res.json();
          assert.equal(health.schema, '6', 'hosted health must report schema 6');
          ready = true;
          break;
        }
      } catch (e) { /* retry */ }
      await sleep(100);
    }
    assert.equal(ready, true, 'hosted server did not start: ' + logs.join(''));

    const anon = createCookieFetch({ origin: ORIGIN, storeCookies: false });
    const anonStats = await reqAt(anon, 'GET', '/api/v1/event-stats?world=xiuxian&ids=2000001', undefined, {
      'X-Forwarded-For': '203.0.113.10',
    });
    assert.equal(anonStats.status, 401, 'event stats require a session');
    assert.equal(anonStats.json.error.code, 'AUTH_REQUIRED');

    const IP1 = '203.0.113.10';
    const IP2 = '203.0.113.11';
    const IP3 = '203.0.113.12';
    const IP4 = '203.0.113.13';
    const EVENT = '2000001';
    const WORLD = 'xiuxian';
    const a = makeClient();
    const b = makeClient();
    await bindClient(a, 'vote-a', IP1);
    await bindClient(b, 'vote-b', IP1);

    // 1. Account A on device IP1 likes -> aggregate like delta = 1.
    let res = await getStats(a, WORLD, [EVENT], IP1);
    assert.equal(res.status, 200, JSON.stringify(res.json));
    assert.deepEqual(pickStat(res.json.data.stats, EVENT), [0, 0, 0]);
    res = await vote(a, WORLD, EVENT, 1, IP1);
    assert.equal(res.status, 200, JSON.stringify(res.json));
    assert.deepEqual([res.json.data.likeDelta, res.json.data.dislikeDelta, res.json.data.myVote], [1, 0, 1]);
    res = await vote(a, WORLD, EVENT, 1, IP1);
    assert.deepEqual([res.json.data.likeDelta, res.json.data.dislikeDelta], [1, 0], 'repeat vote on same device is idempotent');
    res = await getStats(a, WORLD, [EVENT], IP1);
    assert.deepEqual(pickStat(res.json.data.stats, EVENT), [1, 0, 1]);

    // 2. Account B on the SAME IP shares that device's single vote and sees the aggregate.
    res = await getStats(b, WORLD, [EVENT], IP1);
    assert.deepEqual(pickStat(res.json.data.stats, EVENT), [1, 0, 1], 'a second account on the same IP sees the same device vote');
    res = await vote(b, WORLD, EVENT, 1, IP1);
    assert.deepEqual([res.json.data.likeDelta, res.json.data.dislikeDelta], [1, 0], 'a second account on the same IP cannot add another like');
    res = await vote(b, WORLD, EVENT, -1, IP1);
    assert.deepEqual([res.json.data.likeDelta, res.json.data.dislikeDelta, res.json.data.myVote], [0, 1, -1], 'same IP switches the shared device vote');
    res = await getStats(a, WORLD, [EVENT], IP1);
    assert.deepEqual(pickStat(res.json.data.stats, EVENT), [0, 1, -1]);

    // 3. Device IP2 has no vote yet; liking adds an independent vote (aggregate dislike stays 1).
    res = await getStats(a, WORLD, [EVENT], IP2);
    assert.deepEqual(pickStat(res.json.data.stats, EVENT), [0, 1, 0], 'another IP sees aggregate but has its own empty vote');
    res = await vote(a, WORLD, EVENT, 1, IP2);
    assert.deepEqual([res.json.data.likeDelta, res.json.data.dislikeDelta, res.json.data.myVote], [1, 1, 1]);

    // 4. Two more devices vote: IP3 dislikes, IP4 likes -> cross-user aggregate [2, 2].
    res = await vote(b, WORLD, EVENT, -1, IP3);
    assert.deepEqual([res.json.data.likeDelta, res.json.data.dislikeDelta], [1, 2]);
    res = await vote(a, WORLD, EVENT, 1, IP4);
    assert.deepEqual([res.json.data.likeDelta, res.json.data.dislikeDelta], [2, 2]);

    // 5. Cancel IP4; then cancel IP2 while presenting a spoofed leftmost XFF hop:
    // only the rightmost non-proxy hop (IP2) is trusted.
    res = await vote(a, WORLD, EVENT, 0, IP4);
    assert.deepEqual([res.json.data.likeDelta, res.json.data.dislikeDelta, res.json.data.myVote], [1, 2, 0]);
    res = await getStats(a, WORLD, [EVENT], `${IP2}, 198.51.100.99`);
    assert.deepEqual(pickStat(res.json.data.stats, EVENT), [1, 2, 0], 'rightmost XFF hop wins, not the left entry');
    res = await getStats(a, WORLD, [EVENT], `198.51.100.99, ${IP2}`);
    assert.deepEqual(pickStat(res.json.data.stats, EVENT), [1, 2, 1], 'spoofed leftmost XFF does not create a separate device');
    res = await vote(a, WORLD, EVENT, 0, `198.51.100.99, ${IP2}`);
    assert.deepEqual([res.json.data.likeDelta, res.json.data.dislikeDelta, res.json.data.myVote], [0, 2, 0]);

    // 6. Validation errors.
    res = await getStats(a, 'bad world!', [EVENT], IP1);
    assert.equal(res.status, 400);
    assert.equal(res.json.error.code, 'VALIDATION_FAILED');
    // ADR-0111: well-formed content-world ids are accepted on hosted too
    res = await getStats(a, 'demo_world', [EVENT], IP1);
    assert.equal(res.status, 200);
    assert.deepEqual(pickStat(res.json.data.stats, EVENT), [0, 0, 0]);
    const manyIds = Array.from({ length: 201 }, (_, i) => String(3000000 + i));
    res = await getStats(a, WORLD, manyIds, IP1);
    assert.equal(res.status, 400, 'more than 200 ids is rejected');
    res = await vote(a, WORLD, EVENT, 2, IP1);
    assert.equal(res.status, 400);
    assert.equal(res.json.error.code, 'VALIDATION_FAILED');

    // 7. Final aggregate across visible/fresh sessions is identical for both accounts/devices.
    res = await getStats(a, WORLD, [EVENT, '2999999'], IP1);
    assert.deepEqual(pickStat(res.json.data.stats, EVENT), [0, 2, -1]);
    assert.deepEqual(pickStat(res.json.data.stats, '2999999'), [0, 0, 0]);
    res = await getStats(b, WORLD, [EVENT], IP2);
    assert.deepEqual(pickStat(res.json.data.stats, EVENT), [0, 2, 0]);

    // 8. Export bundle copies only the account save; global vote tables stay out of it.
    const exported = await fetchExport(a, IP1);
    assert.equal(exported.status, 200, 'hosted export should succeed');
    const exportPath = path.join(TMP, 'a-export.sqlite');
    fs.writeFileSync(exportPath, Buffer.from(await exported.arrayBuffer()));
    const exportedInfo = pyQuery(
      "import json,sqlite3,sys; c=sqlite3.connect(sys.argv[1]); " +
      "print(json.dumps({'version': c.execute(\"SELECT value FROM schema_meta WHERE key='schema_version'\").fetchone()[0], " +
      "'votes': c.execute('SELECT count(*) FROM event_votes').fetchone()[0], " +
      "'stats': c.execute('SELECT count(*) FROM event_stats').fetchone()[0], " +
      "'saves': c.execute('SELECT count(*) FROM save_state').fetchone()[0]}))",
      exportPath
    );
    assert.deepEqual(exportedInfo, { version: '6', votes: 0, stats: 0, saves: 1 },
      'hosted export must not carry global votes/stats');

    // 8b. DB-level invariants: raw IPs are hashed, only two device rows remain.
    const dbInfo = pyQuery(
      "import json,sqlite3,sys; c=sqlite3.connect(sys.argv[1]); " +
      "rows=c.execute('SELECT voter_key, world, event_id, value FROM event_votes ORDER BY voter_key').fetchall(); " +
      "stats=c.execute('SELECT world, event_id, like_delta, dislike_delta FROM event_stats').fetchall(); " +
      "print(json.dumps({'version': c.execute(\"SELECT value FROM schema_meta WHERE key='schema_version'\").fetchone()[0], " +
      "'rows': rows, 'stats': stats}))",
      DB
    );
    assert.equal(dbInfo.version, '6');
    assert.equal(dbInfo.rows.length, 2, JSON.stringify(dbInfo.rows));
    assert.ok(dbInfo.rows.every((row) => String(row[0]).startsWith('ip:') && String(row[0]).length > 20), JSON.stringify(dbInfo.rows));
    assert.ok(dbInfo.rows.every((row) => !String(row[0]).includes('203.0.113')), 'raw IP must not be stored');
    assert.ok(dbInfo.rows.every((row) => Number(row[3]) === -1), JSON.stringify(dbInfo.rows));
    assert.deepEqual(dbInfo.stats, [[WORLD, EVENT, 0, 2]], JSON.stringify(dbInfo.stats));

    console.log('HOSTED EVENT VOTES TEST PASS');
  } finally {
    child.kill();
    await sleep(250);
  }
}

// Binary export needs the raw bytes plus cookies from the same jar.
async function fetchExport(client, xff) {
  const init = { method: 'GET', headers: { Origin: ORIGIN, 'X-Forwarded-For': xff } };
  return client.jar(`${BASE}/api/v1/save/export`, init);
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
});
