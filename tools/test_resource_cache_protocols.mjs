import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { CHROME, E2E_DEPS } from './paths.mjs';

const require = createRequire(path.join(E2E_DEPS, 'package.json'));
const puppeteer = require('puppeteer-core');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.dirname(HERE);
const CERT_DIR = path.join(PROJECT, '_tmp', 'resource-cache-cert');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.webp': 'image/webp', '.wav': 'audio/wav', '.txt': 'text/plain; charset=utf-8',
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function ensureCert() {
  fs.mkdirSync(CERT_DIR, { recursive: true });
  const key = path.join(CERT_DIR, 'key.pem');
  const cert = path.join(CERT_DIR, 'cert.pem');
  if (fs.existsSync(key) && fs.existsSync(cert)) return { key, cert };
  const py = `
from cryptography import x509
from cryptography.x509.oid import NameOID
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from datetime import datetime, timedelta, timezone
from pathlib import Path
import ipaddress
d = Path(r'${CERT_DIR.replace(/\\/g, '/')}')
try:
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
except TypeError:
    # Some cryptography builds still declare backend as a required argument.
    from cryptography.hazmat.backends import default_backend
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048, backend=default_backend())
name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, '127.0.0.1')])
builder = (x509.CertificateBuilder()
  .subject_name(name).issuer_name(name)
  .public_key(key.public_key())
  .serial_number(x509.random_serial_number())
  .not_valid_before(datetime.now(timezone.utc) - timedelta(days=1))
  .not_valid_after(datetime.now(timezone.utc) + timedelta(days=30))
  .add_extension(x509.SubjectAlternativeName([x509.IPAddress(ipaddress.ip_address('127.0.0.1'))]), critical=False))
try:
    cert = builder.sign(key, hashes.SHA256())
except TypeError:
    from cryptography.hazmat.backends import default_backend
    cert = builder.sign(key, hashes.SHA256(), backend=default_backend())
(d / 'key.pem').write_bytes(key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.TraditionalOpenSSL, serialization.NoEncryption()))
(d / 'cert.pem').write_bytes(cert.public_bytes(serialization.Encoding.PEM))
`;
  const proc = spawnSync('python', ['-c', py], { encoding: 'utf8' });
  assert.equal(proc.status, 0, proc.stderr);
  return { key, cert };
}

function startServer(tls) {
  let relayHits = 0;
  const handler = (req, res) => {
    const url = new URL(req.url, 'http://local');
    const pathname = decodeURIComponent(url.pathname);
    if (pathname === '/relay/assets/Game_logo.png') {
      relayHits++;
      const body = fs.readFileSync(path.join(PROJECT, 'web', 'assets', 'Game_logo.png'));
      res.writeHead(200, { 'Content-Type': 'image/png', 'Access-Control-Allow-Origin': '*', 'Content-Length': body.length });
      res.end(body);
      return;
    }
    if (pathname.startsWith('/web/assets/Game_logo.png')) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('missing');
      return;
    }
    if (pathname.startsWith('/web/')) {
      const rel = pathname.slice('/web/'.length) || 'index.html';
      const file = path.join(PROJECT, 'web', rel);
      if (!file.startsWith(path.join(PROJECT, 'web')) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
        res.writeHead(404); res.end('missing'); return;
      }
      const body = fs.readFileSync(file);
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Content-Length': body.length });
      res.end(body);
      return;
    }
    res.writeHead(404); res.end('missing');
  };
  return new Promise((resolve) => {
    let server;
    if (tls) {
      const { key, cert } = ensureCert();
      server = https.createServer({ key: fs.readFileSync(key), cert: fs.readFileSync(cert) }, handler);
    } else {
      server = http.createServer(handler);
    }
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      resolve({ server, port, hits: () => relayHits, reset: () => { relayHits = 0; } });
    });
  });
}

async function runOrigin(browser, scheme) {
  const srv = await startServer(scheme === 'https');
  const base = scheme + '://127.0.0.1:' + srv.port;
  const version = scheme + '-' + Date.now();
  const page = await browser.newPage();
  await page.setViewport({ width: 480, height: 900, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const url = base + '/web/index.html?relayBase=' + encodeURIComponent(base + '/relay') + '&assetVersion=' + version;
  const waitLogo = async () => {
    await page.waitForFunction(() => {
      const img = document.querySelector('.loading-logo');
      return img && (img.naturalWidth > 0 || img.dataset.fallback === '1');
    }, { timeout: 20000 });
    return page.evaluate(() => {
      const img = document.querySelector('.loading-logo');
      return { source: img.dataset.resourceSource || null, width: img.naturalWidth, src: img.src };
    });
  };

  await page.goto(url, { waitUntil: 'load' });
  let state = await waitLogo();
  assert.equal(state.source, 'relay', scheme + ' first load should use relay: ' + JSON.stringify(state));
  assert.ok(state.width > 0);
  assert.ok(srv.hits() >= 1, scheme + ' relay should be requested');
  assert.equal(errors.length, 0, errors.join(' | '));

  srv.reset();
  await page.reload({ waitUntil: 'load' });
  state = await waitLogo();
  assert.equal(state.source, 'cache', scheme + ' reload should use IndexedDB cache: ' + JSON.stringify(state));
  assert.ok(state.width > 0);
  assert.equal(srv.hits(), 0, scheme + ' reload must not hit relay');
  assert.equal(errors.length, 0, errors.join(' | '));
  await page.close();
  await new Promise((r) => srv.server.close(r));
}

async function runPersistentAssetCacheCheck(browser) {
  const audioRe = /\.(?:wav|mp3|ogg|m4a|aac|flac)$/i;
  const hits = new Map();
  const server = http.createServer((req, res) => {
    const pathname = decodeURIComponent(new URL(req.url, 'http://local').pathname);
    if (!pathname.startsWith('/web/')) { res.writeHead(404); res.end('missing'); return; }
    const rel = pathname.slice('/web/'.length) || 'index.html';
    const file = path.join(PROJECT, 'web', rel);
    if (!file.startsWith(path.join(PROJECT, 'web')) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      res.writeHead(404); res.end('missing'); return;
    }
    const body = fs.readFileSync(file);
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Content-Length': body.length,
      'Cache-Control': 'no-store',
    });
    res.end(body);
    if (pathname.startsWith('/web/assets/') && !audioRe.test(pathname)) hits.set(pathname, (hits.get(pathname) || 0) + 1);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  const version = 'sw-' + Date.now();
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  try {
    await page.goto(base + '/web/index.html?fast=1&assetVersion=' + encodeURIComponent(version), {
      waitUntil: 'domcontentloaded', timeout: 60000,
    });
    await page.waitForFunction(() => !!(navigator.serviceWorker && navigator.serviceWorker.controller), { timeout: 30000 });
    await page.waitForFunction(async (v) => {
      const keys = await caches.keys();
      const key = keys.find((k) => k === 'isekai-assets-' + v);
      if (!key) return false;
      const names = (await (await caches.open(key)).keys()).map((r) => new URL(r.url).pathname);
      return names.includes('/web/assets/Game_logo.png') && names.includes('/web/assets/UpdateBg.png');
    }, { timeout: 30000 }, version);
    await sleep(2200);
    const firstLoad = [...hits.values()].reduce((n, v) => n + v, 0);
    assert.ok(firstLoad > 0, 'first load should request assets from origin');
    hits.clear();

    await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
    await sleep(800);
    const leaked = [...hits.entries()].filter(([, v]) => v > 0);
    assert.equal(leaked.length, 0, 'reload must be served from persistent asset cache; origin hits: ' + JSON.stringify(leaked.slice(0, 10)));
    assert.ok(await page.evaluate(() => !!(navigator.serviceWorker && navigator.serviceWorker.controller)), 'reload should stay controlled by SW');

    await page.setOfflineMode(true);
    const offline = await page.evaluate(async () => {
      const res = await fetch('assets/Game_logo.png');
      return { ok: res.ok, size: (await res.blob()).size };
    });
    assert.equal(offline.ok, true, 'cached asset must remain readable offline');
    assert.ok(offline.size > 0);
    await page.setOfflineMode(false);

    const cacheKeys = await page.evaluate(() => caches.keys());
    assert.ok(cacheKeys.includes('isekai-assets-' + version), 'cache should be versioned: ' + JSON.stringify(cacheKeys));
    assert.equal(errors.length, 0, errors.join(' | '));
  } finally {
    await page.close();
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    await Promise.race([
      new Promise((resolve) => server.close(resolve)),
      sleep(2000),
    ]);
  }
}

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--allow-file-access-from-files', '--no-sandbox', '--disable-gpu', '--ignore-certificate-errors'],
});
try {
  await runOrigin(browser, 'http');
  await runOrigin(browser, 'https');
  await runPersistentAssetCacheCheck(browser);
  console.log('RESOURCE CACHE PROTOCOLS TEST PASS');
} finally {
  await browser.close();
}
