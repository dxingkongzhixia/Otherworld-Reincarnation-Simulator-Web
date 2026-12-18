/**
 * ADR-0125 plugin v2 / extension contract constants and pure helpers.
 * Classic script + IIFE; no DOM, no storage, no network. Loaded in the host
 * (M2+) and reusable by Node contract tests through a vm context.
 */
(() => {
  const PERMISSIONS = Object.freeze([
    'read:session',
    'read:history',
    'write:ui',
    'storage',
    'network',
    'content:events',
    'content:worlds',
    'world:runtime',
    'ui:slots',
  ]);

  const MIME_BY_EXT = Object.freeze({
    '.json': 'application/json',
    '.js': 'text/javascript',
    '.html': 'text/html',
    '.css': 'text/css',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.mp3': 'audio/mpeg',
    '.ogg': 'audio/ogg',
    '.wav': 'audio/wav',
    '.webm': 'audio/webm',
  });

  const WORLD_ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
  const PLUGIN_WORLD_ID_RE = /^px-[0-9a-f]{8}-[a-z0-9][a-z0-9_-]{0,51}$/;
  const PACKAGE_PATH_RE = /^[A-Za-z0-9_](?:[A-Za-z0-9._-]|\/(?=[A-Za-z0-9_]))*$/;

  function isWorldId(value) {
    return typeof value === 'string' && WORLD_ID_RE.test(value);
  }

  function isPluginWorldId(value) {
    return typeof value === 'string' && PLUGIN_WORLD_ID_RE.test(value);
  }

  function isPackagePath(value) {
    return typeof value === 'string' && value.length > 0 && value.length <= 200 && PACKAGE_PATH_RE.test(value);
  }

  /** Deterministic canonical plugin world id from a precomputed hex prefix. */
  function canonicalWorldId(hash8, localId) {
    if (typeof hash8 !== 'string' || !/^[0-9a-f]{8}$/.test(hash8)) {
      throw new Error('hash8 must be 8 lowercase hex chars');
    }
    if (!isWorldId(localId)) throw new Error('invalid local world id: ' + String(localId));
    return ('px-' + hash8 + '-' + localId).slice(0, 64);
  }

  /** SHA-256(pluginId UTF-8) first 8 hex chars, then px-<hash8>-<localId> (max 64 chars). */
  async function pluginWorldId(pluginId, localId) {
    const subtle = (typeof crypto !== 'undefined' && crypto && crypto.subtle) ||
      (typeof globalThis !== 'undefined' && globalThis.crypto && globalThis.crypto.subtle);
    if (!subtle || typeof TextEncoder === 'undefined') throw new Error('WebCrypto SHA-256 is unavailable');
    const digest = await subtle.digest('SHA-256', new TextEncoder().encode(String(pluginId)));
    const hash8 = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 8);
    return canonicalWorldId(hash8, localId);
  }

  function mimeForPath(value) {
    const lower = String(value || '').toLowerCase();
    const dot = lower.lastIndexOf('.');
    return dot >= 0 ? MIME_BY_EXT[lower.slice(dot)] || null : null;
  }

  /** Compare two SemVer 2.0.0 strings; returns -1, 0 or 1. Build metadata is ignored. */
  function compareSemver(a, b) {
    const re = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;
    const ma = re.exec(String(a));
    const mb = re.exec(String(b));
    if (!ma || !mb) throw new Error('invalid semver: ' + (!ma ? a : b));
    for (let i = 1; i <= 3; i++) {
      const d = Number(ma[i]) - Number(mb[i]);
      if (d !== 0) return d < 0 ? -1 : 1;
    }
    const pa = ma[4] ? ma[4].split('.') : null;
    const pb = mb[4] ? mb[4].split('.') : null;
    if (!pa && !pb) return 0;
    if (!pa) return 1;
    if (!pb) return -1;
    const len = Math.max(pa.length, pb.length);
    for (let i = 0; i < len; i++) {
      if (pa[i] === undefined) return -1;
      if (pb[i] === undefined) return 1;
      const na = /^\d+$/.test(pa[i]);
      const nb = /^\d+$/.test(pb[i]);
      if (na && nb) {
        const d = Number(pa[i]) - Number(pb[i]);
        if (d !== 0) return d < 0 ? -1 : 1;
      } else if (na !== nb) {
        return na ? -1 : 1;
      } else if (pa[i] !== pb[i]) {
        return pa[i] < pb[i] ? -1 : 1;
      }
    }
    return 0;
  }

  const LIMITS = Object.freeze({
    package: Object.freeze({
      maxPackageBytes: 8388608,
      maxTotalBytes: 16777216,
      maxFileBytes: 4194304,
      maxFiles: 256,
      maxCompressionRatio: 100,
      maxPathLength: 200,
    }),
    manifest: Object.freeze({
      maxWorlds: 32,
      maxUiContributions: 32,
      maxNameLength: 128,
      maxDescriptionLength: 500,
      maxStorageQuotaBytes: 10485760,
      defaultStorageQuotaBytes: 1048576,
      maxNetworkDomains: 32,
    }),
    network: Object.freeze({
      requestBodyMaxBytes: 262144,
      responseMaxBytes: 1048576,
      timeoutMs: 10000,
    }),
  });

  const contract = {
    apiVersion: 2,
    manifestFormat: 'isekai-plugin',
    packageFormat: 'isekai-plugin-package',
    packageFormatVersion: 1,
    defaultSdkVersion: '2.0.0',
    permissions: PERMISSIONS,
    slots: Object.freeze(['home.panel', 'world.afterList', 'play.sidebar', 'death.afterSummary']),
    slotModes: Object.freeze(['inline', 'card', 'drawer']),
    flows: Object.freeze(['standard', 'custom']),
    uiModes: Object.freeze(['host', 'custom']),
    worldIdRe: WORLD_ID_RE,
    pluginWorldIdRe: PLUGIN_WORLD_ID_RE,
    packagePathRe: PACKAGE_PATH_RE,
    mimeByExt: MIME_BY_EXT,
    limits: LIMITS,
    isWorldId,
    isPluginWorldId,
    isPackagePath,
    canonicalWorldId,
    pluginWorldId,
    mimeForPath,
    compareSemver,
  };

  if (typeof window !== 'undefined') window.IsekaiExtensionContract = Object.freeze(contract);
  if (typeof globalThis !== 'undefined') globalThis.IsekaiExtensionContract = Object.freeze(contract);
})();
