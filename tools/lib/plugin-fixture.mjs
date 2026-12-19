/** Shared fixture helpers for M2 package/library tests (not loaded by the app). */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

export function basePluginManifest(overrides = {}) {
  const m = {
    format: 'isekai-plugin',
    apiVersion: 2,
    id: 'author.example',
    name: '示例扩展',
    description: 'ADR-0125 M2 浏览器测试扩展包',
    version: '1.0.0',
    permissions: ['content:worlds', 'world:runtime', 'storage', 'ui:slots'],
    storage: { quotaBytes: 4096 },
    worlds: [
      { id: 'alpha', name: '阿尔法', description: '自绘世界', icon: 'assets/alpha.png', runtime: 'runtime/alpha.js', flow: 'custom', uiMode: 'custom' },
      { id: 'beta', name: '贝塔', runtime: 'runtime/beta.js', flow: 'standard', uiMode: 'host' },
    ],
    ui: [{ id: 'bar', slot: 'play.sidebar', entry: 'ui/bar.html', mode: 'card', title: '侧栏' }],
  };
  return Object.assign(m, overrides);
}

export function makeZipFromFiles(files) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const entry of files) {
    const name = Buffer.from(entry.path, 'utf8');
    const data = Buffer.isBuffer(entry.data) ? entry.data : (entry.data instanceof Uint8Array ? Buffer.from(entry.data.buffer, entry.data.byteOffset, entry.data.byteLength) : Buffer.from(String(entry.data), 'utf8'));
    const comp = zlib.deflateRawSync(data);
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comp.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    localParts.push(local, name, comp);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(comp.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, name);
    offset += local.length + name.length + comp.length;
  }
  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, centralBuf, eocd]);
}

export function makePluginZip(manifest, extraFiles = []) {
  const files = [
    { path: 'manifest.json', data: JSON.stringify(manifest) },
    { path: 'runtime/alpha.js', data: '/* alpha runtime */\n' },
    { path: 'runtime/beta.js', data: '/* beta runtime */\n' },
    { path: 'assets/alpha.png', data: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]) },
    { path: 'ui/bar.html', data: '<!doctype html><p>slot</p>\n' },
  ].concat(extraFiles);
  return makeZipFromFiles(files);
}

/** Zip a real example directory (manifest.json + runtime/*.js, POSIX paths). */
export function makePluginZipFromDir(dir, transform) {
  const files = [];
  const walk = (rel) => {
    const abs = path.join(dir, rel);
    for (const name of fs.readdirSync(abs).sort()) {
      const childRel = rel ? rel + '/' + name : name;
      const st = fs.statSync(path.join(dir, childRel));
      if (st.isDirectory()) walk(childRel);
      else files.push({ path: childRel, data: fs.readFileSync(path.join(dir, childRel)) });
    }
  };
  walk('');
  const manifestEntry = files.find((f) => f.path === 'manifest.json');
  if (!manifestEntry) throw new Error('example directory has no manifest.json: ' + dir);
  if (typeof transform === 'function') transform(JSON.parse(manifestEntry.data.toString('utf8')), files);
  return makeZipFromFiles(files);
}
