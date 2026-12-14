/**
 * A minimal cookie jar in front of fetch, for Node-side hosted tests.
 *
 * undici fetch has no cookie store, so the ADR-0058 session flow (HttpOnly
 * cookie + CSRF) simply cannot be exercised in Node without one. This wrapper
 * keeps Set-Cookie values per host and path, replays them, and pins an Origin
 * header, because the server now requires an Origin on every cookie-backed
 * mutation and a real browser always sends one.
 *
 * Deliberately small: it emulates what the tests need to prove, not RFC 6265.
 */
const DEFAULT_USER_AGENT = 'isekai-test-cookie-jar';

function parseSetCookie(line) {
  const parts = String(line).split(';').map((part) => part.trim());
  const split = parts[0].indexOf('=');
  if (split < 0) return null;
  const entry = {
    name: parts[0].slice(0, split).trim(),
    value: parts[0].slice(split + 1).trim(),
    path: '/',
    secure: false,
    httpOnly: false,
    sameSite: null,
    delete: false,
  };
  for (const attr of parts.slice(1)) {
    const at = attr.indexOf('=');
    const key = (at < 0 ? attr : attr.slice(0, at)).trim().toLowerCase();
    const value = at < 0 ? '' : attr.slice(at + 1).trim();
    if (key === 'path' && value) entry.path = value;
    else if (key === 'max-age') entry.delete = Number(value) <= 0;
    else if (key === 'expires') entry.delete = !Number.isNaN(Date.parse(value)) && Date.parse(value) <= Date.now();
    else if (key === 'secure') entry.secure = true;
    else if (key === 'httponly') entry.httpOnly = true;
    else if (key === 'samesite') entry.sameSite = value;
  }
  return entry;
}

function pathMatches(requestPath, cookiePath) {
  const path = cookiePath || '/';
  if (path === '/') return true;
  if (requestPath === path) return true;
  return requestPath.startsWith(path.endsWith('/') ? path : path + '/');
}

/**
 * @param {object} options
 * @param {string} options.origin  Origin header to pin (defaults to the request
 *   origin). Pass false to send no Origin at all, which is how the server's
 *   Referer fallback gets exercised.
 * @param {boolean} options.storeCookies  true by default; false gives a jar that
 *   never keeps a Set-Cookie, which is how a bearer-only client is emulated.
 * @param {string} options.userAgent
  * @param {Map} options.jar  reuse another jar's store, so one session can be
  *   replayed with different Origin/Referer evidence.
 */
export function createCookieFetch(options) {
  const settings = options || {};
  const storeCookies = settings.storeCookies !== false;
  const pinOrigin = settings.origin === false ? null : (settings.origin || true);
  const jar = settings.jar || new Map();

  function hostKey(url) {
    const parsed = new URL(url);
    return parsed.host;
  }

  function remember(url, headers) {
    if (!storeCookies) return;
    const lines = typeof headers.getSetCookie === 'function'
      ? headers.getSetCookie()
      : [headers.get('set-cookie')].filter(Boolean);
    const key = hostKey(url);
    const held = jar.get(key) || [];
    for (const line of lines) {
      const entry = parseSetCookie(line);
      if (!entry) continue;
      const same = held.findIndex((item) => item.name === entry.name && item.path === entry.path);
      if (entry.delete || !entry.value) {
        if (same >= 0) held.splice(same, 1);
        continue;
      }
      if (same >= 0) held[same] = entry;
      else held.push(entry);
    }
    if (held.length) jar.set(key, held);
    else jar.delete(key);
  }

  function cookieHeader(url) {
    const parsed = new URL(url);
    const held = jar.get(parsed.host) || [];
    const usable = held.filter((entry) => pathMatches(parsed.pathname, entry.path));
    return usable.map((entry) => entry.name + '=' + entry.value).join('; ');
  }

  async function cookieFetch(input, init) {
    const url = typeof input === 'string' ? input : String(input.url || input);
    const request = new Request(url, init);
    const origin = settings.origin === undefined ? new URL(url).origin : (pinOrigin || null);
    if (origin && !request.headers.has('Origin')) request.headers.set('Origin', origin);
    if (settings.userAgent !== null && !request.headers.has('User-Agent')) {
      request.headers.set('User-Agent', settings.userAgent || DEFAULT_USER_AGENT);
    }
    const cookies = cookieHeader(url);
    if (cookies && !request.headers.has('Cookie')) request.headers.set('Cookie', cookies);
    const res = await fetch(request);
    remember(url, res.headers);
    return res;
  }

  cookieFetch.jar = jar;
  cookieFetch.cookieHeader = cookieHeader;
  cookieFetch.get = function get(url, name) {
    const parsed = new URL(url);
    const entry = (jar.get(parsed.host) || []).find((item) => item.name === name);
    return entry || null;
  };
  cookieFetch.clear = function clear() { jar.clear(); };
  return cookieFetch;
}
