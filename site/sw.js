/* OLYMPUS service worker — makes the walk mode installable and playable offline.
 * tools/make_sw.mjs fills in VERSION (a hash of every precached file) and PRECACHE at build time,
 * so any change to the site produces a new worker and a fresh cache. */
const VERSION = '__VERSION__';
const PRECACHE = __PRECACHE__;
const CORE = `olympus-core-${VERSION}`;
const RUNTIME = 'olympus-runtime';

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CORE);
    // bypass the HTTP cache so the new version never stores stale bytes
    await cache.addAll(PRECACHE.map((u) => new Request(u, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('olympus-core-') && k !== CORE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('message', (e) => {
  if (e.data === 'version') e.source?.postMessage({ type: 'version', version: VERSION, files: PRECACHE.length });
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // films are large and streamed with Range requests: leave them to the network
  if (req.headers.has('range') || url.pathname.endsWith('.mp4')) return;

  e.respondWith((async () => {
    const core = await caches.open(CORE);
    const nav = req.mode === 'navigate';
    // precached: cache first (?q=high etc. still hit the cached page)
    const hit = await core.match(req, { ignoreSearch: nav });
    if (hit) return hit;
    // everything else (stills, ...): network first, remembered for offline use
    const rt = await caches.open(RUNTIME);
    try {
      const res = await fetch(req);
      if (res.ok && res.type === 'basic') rt.put(req, res.clone());
      return res;
    } catch (err) {
      const old = await rt.match(req, { ignoreSearch: nav });
      if (old) return old;
      if (nav) {
        const fallback = await core.match(new URL('walk/', self.registration.scope).href);
        if (fallback) return fallback;
      }
      throw err;
    }
  })());
});
