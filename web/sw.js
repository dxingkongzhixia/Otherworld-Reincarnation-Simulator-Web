/*
 * Persistent browser cache for game assets (images, fonts, atlas/json/webp;
 * audio range requests are deliberately left to the browser/network).
 *
 * Scope: the directory of this worker. Only GET same-origin /assets/* and
 * /data/spine.js are handled; HTML/app JS/CSS keep normal network behaviour.
 * Cache name is versioned by the ?assetVersion= query passed by
 * resource-loader.js; activating a new version deletes older isekai-assets-*
 * caches. Registration and warm-up live in resource-loader.js.
 */
'use strict';

const VERSION = new URL(self.location.href).searchParams.get('assetVersion') || 'v1';
const CACHE_PREFIX = 'isekai-assets-';
const CACHE_NAME = CACHE_PREFIX + VERSION;
const ASSET_BASE = new URL('assets/', self.registration.scope).href;
const SPINE_PATH = new URL('data/spine.js', self.registration.scope).pathname;
const AUDIO_PATH = /\.(?:wav|mp3|ogg|m4a|aac|flac)$/i;

function eligible(url, request) {
  if (request.method !== 'GET') return false;
  if (url.origin !== self.location.origin) return false;
  if (request.headers.has('range')) return false;
  if (AUDIO_PATH.test(url.pathname)) return false;
  return url.href.startsWith(ASSET_BASE) || url.pathname === SPINE_PATH;
}

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
      .map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (!eligible(url, request)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request);
    if (cached) return cached;
    try {
      const response = await fetch(request);
      if (response && response.status === 200 && response.type === 'basic') {
        try { await cache.put(request, response.clone()); } catch (e) { /* storage quota */ }
      }
      return response;
    } catch (e) {
      return Response.error();
    }
  })());
});
