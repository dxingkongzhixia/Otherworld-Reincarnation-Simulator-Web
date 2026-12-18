/**
 * Shared test helper: start a throwaway local store_server.py on an ephemeral
 * port so browser UI tests can exercise the real LocalSqliteStore mode without
 * the removed offline browser/IndexedDB mode.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const port = srv.address().port;
      srv.close(() => resolve(port));
    });
  });
}

export async function startLocalStore(options = {}) {
  const port = options.port || await freePort();
  const tag = options.name || 'ui-test';
  const dir = path.join(ROOT, '_tmp', 'ui-local', `${tag}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`);
  fs.mkdirSync(dir, { recursive: true });
  const dbPath = path.join(dir, 'local.db');
  const baseUrl = `http://127.0.0.1:${port}/api/v1/store/rpc`;
  const child = spawn('python', [path.join(ROOT, 'tools', 'store_server.py'), '--db', dbPath, '--port', String(port)], {
    cwd: ROOT, stdio: 'ignore',
  });
  child.unref();
  const logs = [];
  let ready = false;
  for (let i = 0; i < 80; i++) {
    try {
      const res = await fetch(baseUrl, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ method: 'status', params: {} }),
      });
      if (res.ok) { ready = true; break; }
    } catch (e) { /* retry */ }
    await new Promise((r) => setTimeout(r, 75));
  }
  if (!ready) {
    try { child.kill(); } catch (e) { /* ignore */ }
    throw new Error('local store server did not start: ' + logs.join(''));
  }
  const stop = () => { try { child.kill(); } catch (e) { /* ignore */ } };
  process.on('exit', stop);
  return {
    port,
    baseUrl,
    dbPath,
    dir,
    logs,
    query(extra = '') {
      return `localBase=${encodeURIComponent(baseUrl)}${extra ? '&' + extra : ''}`;
    },
    withQuery(url, extra = '') {
      return url + (url.includes('?') ? '&' : '?') + this.query(extra);
    },
    stop,
  };
}
