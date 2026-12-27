/* Offline support. vite.config.ts (plugin 'offline') prepends VERSION and PRECACHE and writes this file to dist/sw.js.
   The app page, its scripts, the rules data and the terrain are stored when the worker installs, so the game opens and
   plays with no network after one visit; unit photos are stored as they are seen. */
/* global VERSION, PRECACHE */
const CACHE = 'warband-' + VERSION;
const scope = new URL(self.registration.scope);
// /next/ is a different build served under this one's folder: leave it alone (it has its own worker)
const NEXT = new URL('next/', scope).pathname;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('warband-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== scope.origin || url.pathname.startsWith(NEXT)) return;
  if (req.headers.has('range')) return; // music is streamed piece by piece: straight from the network

  // The page itself: the newest from the network, the stored one when offline
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).catch(() => caches.match('./', { ignoreSearch: true, ignoreVary: true })));
    return;
  }

  // Hashed scripts and versioned data never change under one name: stored copy first
  const fixed = url.pathname.includes('/assets/') || url.searchParams.has('v');
  e.respondWith(caches.open(CACHE).then(async (c) => {
    const hit = await c.match(req, { ignoreVary: true }); // the page asks for scripts with an Origin header; the stored copy was fetched without one
    if (hit && fixed) return hit;
    const fresh = fetch(req).then((res) => {
      if (res.ok) c.put(req, res.clone());
      return res;
    });
    if (!hit) return fresh;
    e.waitUntil(fresh.catch(() => {})); // other files (photos, the image list): refresh in the background
    return hit;
  }));
});
