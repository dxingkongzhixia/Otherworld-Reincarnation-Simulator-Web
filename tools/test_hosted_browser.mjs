import { CHROME, E2E_DEPS, API_LIBS } from './paths.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = path.join(ROOT, '_tmp', 'p7-hosted');
const DB = path.join(TMP, 'hosted.db');
const PORT = 8898;
const BASE = `http://127.0.0.1:${PORT}/api/v1`;
const DEPS = E2E_DEPS;
const PYLIBS = API_LIBS;
const req = createRequire(path.join(DEPS, 'package.json'));
const puppeteer = req('puppeteer-core');

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

function harnessHtml(remoteCode, baseUrl) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>P7 hosted browser</title></head>
<body><pre id="out">running</pre>
<script>${remoteCode}</script>
<script>
(() => {
  const API = ${JSON.stringify(baseUrl)};
  const run = new URLSearchParams(location.search).get('run') || 'default';
  const KEY = 'p7.hosted.' + run;
  const out = document.getElementById('out');
  function check(name, cond, detail) {
    if (!cond) throw new Error(name + ' failed: ' + JSON.stringify(detail));
  }
  (async () => {
    try {
      const phase = localStorage.getItem(KEY + '.phase');
      if (phase !== 'written') {
        const suffix = Date.now().toString(36);
        const displayName = 'browser-' + suffix;
        const password = 'correct horse battery staple';
        const guestId = 'guest-browser-' + suffix;
        const remote = RemoteSqliteStore.create({ baseUrl: API });
        await remote.bind({ guestId, displayName, password, confirm: 'bind-and-upload', uploadLocalSave: false });
        await remote.open();
        const snap = await remote.loadSnapshot();
        check('initial revision', snap.revision === 0, snap.revision);
        const profile = Object.assign({}, snap.profile, { unExperience: 77, level: 3 });
        await remote.commitCheckpoint({
          expectedRevision: 0,
          profile,
          activeRun: {
            world: 'magic', rootId: '1000001', seed: 42,
            save: { version: 1, eventId: '1000042', year: 5, ended: false, str: 9 },
            extras: { talentIds: [89], consumed: ['1000001'], eventsPlayed: 3, history: [] },
          },
          pluginState: { 'example.plugin': { version: 1, state: { theme: 'dark' } } },
          reason: 'browser-bind',
        });
        localStorage.setItem(KEY + '.cred', JSON.stringify({ displayName, password }));
        localStorage.setItem(KEY + '.phase', 'written');
        location.reload();
        return;
      }

      const cred = JSON.parse(localStorage.getItem(KEY + '.cred'));
      const remote = RemoteSqliteStore.create({ baseUrl: API });
      await remote.login({ login: cred.displayName, password: cred.password });
      await remote.open();
      let snap = await remote.loadSnapshot();
      check('persisted revision', snap.revision === 1, snap.revision);
      check('persisted profile', snap.profile.level === 3 && snap.profile.unExperience === 77, snap.profile);
      check('persisted run', snap.activeRun && snap.activeRun.world === 'magic', snap.activeRun);
      check('persisted plugin', snap.pluginState['example.plugin'].state.theme === 'dark', snap.pluginState);

      const life = {
        life: {
          world: 'magic', seed: 42, rootId: '1000001', years: 20, eventsPlayed: 2,
          reason: '寿终', expGain: 20, attrs: { str: 9 }, talents: ['测试'],
        },
        events: [
          { seq: 0, year: 0, eventId: '1000001', content: '开始', delta: '' },
          { seq: 1, year: 1, eventId: '1000002', content: '结束', delta: '属性 力量+1' },
        ],
        awardRain: {
          id: 'rain-browser-1', seed: 7, level: 2, totalExp: 20, collectedExp: 0, status: 'active',
          balls: [
            { id: 0, value: 8, kind: 'white', side: 'left', collectedAt: null },
            { id: 1, value: 12, kind: 'gold', side: 'right', collectedAt: null },
          ],
        },
      };
      const lifeResult = await remote.recordLife({
        expectedRevision: 1,
        profile: Object.assign({}, snap.profile),
        life: life.life,
        events: life.events,
        awardRain: life.awardRain,
        reason: 'browser-life',
      });
      check('life revision', lifeResult.revision === 2, lifeResult.revision);
      snap = await remote.loadSnapshot();
      check('run cleared', snap.activeRun === null, snap.activeRun);
      check('award rain', snap.awardRain && snap.awardRain.id === 'rain-browser-1', snap.awardRain);
      const collect = await remote.collectAwardBall({ expectedRevision: 2, rainId: 'rain-browser-1', ballId: 0 });
      check('collect revision', collect.revision === 3, collect.revision);
      check('collect exp', collect.unExperience === 85, collect.unExperience);
      const lives = await remote.listLives();
      check('lives', lives.length === 1, lives.length);
      const lifeDetail = await remote.loadLife(lifeResult.lifeId);
      check('life events', lifeDetail.events.length === 2, lifeDetail.events.length);
      const plugin = await remote.loadPluginState('example.plugin');
      check('plugin state', plugin.state.theme === 'dark', plugin);

      const result = {
        ok: true,
        revision: collect.revision,
        level: snap.profile.level,
        unExperience: collect.unExperience,
        lives: lives.length,
        lifeEvents: lifeDetail.events.length,
        mode: remote.getStatus().mode,
        backend: remote.getStatus().backend,
      };
      window.__RESULT__ = result;
      window.__DONE__ = true;
      localStorage.removeItem(KEY + '.phase');
      localStorage.removeItem(KEY + '.cred');
      out.textContent = JSON.stringify(result, null, 2);
    } catch (e) {
      window.__RESULT__ = { ok: false, error: e && e.message ? e.message : String(e) };
      window.__DONE__ = true;
      out.textContent = JSON.stringify(window.__RESULT__, null, 2);
    }
  })();
})();
</script></body></html>`;
}

async function main() {
  fs.mkdirSync(TMP, { recursive: true });
  for (const suffix of ['', '-wal', '-shm']) {
    try { fs.unlinkSync(DB + suffix); } catch (e) { /* ignore */ }
  }
  const env = Object.assign({}, process.env);
  env.PYTHONPATH = PYLIBS + (env.PYTHONPATH ? ';' + env.PYTHONPATH : '');
  const server = spawn('python', [path.join(ROOT, 'server', 'api_v1.py'), '--db', DB, '--port', String(PORT)], {
    cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'],
  });
  const stderr = [];
  server.stderr.on('data', (d) => stderr.push(d.toString()));
  let browser;
  try {
    let ready = false;
    for (let i = 0; i < 80; i++) {
      try {
        const res = await fetch(`http://127.0.0.1:${PORT}/health`);
        if (res.ok) { ready = true; break; }
      } catch (e) { /* retry */ }
      await sleep(100);
    }
    assert.equal(ready, true, 'server did not start: ' + stderr.join(''));

    const remoteCode = fs.readFileSync(path.join(ROOT, 'web', 'adapters', 'store', 'remote-sqlite-store.js'), 'utf8');
    const run = Date.now().toString(36);
    const harness = path.join(TMP, `harness-${run}.html`);
    fs.writeFileSync(harness, harnessHtml(remoteCode, BASE), 'utf8');

    browser = await puppeteer.launch({
      executablePath: CHROME,
      headless: 'new',
      args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'],
    });
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(pathToFileURL(harness).href, { waitUntil: 'load', timeout: 60000 });
    await page.waitForFunction('window.__DONE__ === true', { timeout: 90000 });
    const result = await page.evaluate(() => window.__RESULT__);
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(errors.length, 0, errors.join(' | '));
    console.log(JSON.stringify({ result, errors, fileProtocol: 'file://', allowFileAccessFlag: false }, null, 2));
    console.log('HOSTED BROWSER E2E PASS');
  } finally {
    if (browser) await browser.close();
    server.kill();
    await sleep(200);
  }
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
});
