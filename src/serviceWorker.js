/* Offline support. vite.config.ts (plugin 'offline') prepends VERSION and PRECACHE and writes this file to dist/sw.js.
   The page, its scripts and sounds, the rules data and the terrain are stored when the worker installs. The pictures of
   every unit and the music follow from the page (src/ui/offline.ts), in a cache that stays when a new version comes. */
/* global VERSION, PRECACHE */
const scope = new URL(self.registration.scope);
// /next/ is a different build served under this one's folder: leave it alone (it has its own worker, and caches with its own path in the name)
const NEXT = new URL('next/', scope).pathname;
const MINE = `game ${scope.pathname} `, CACHE = MINE + VERSION;
const PATIENCE = 3000; // ms for the page itself: a phone out of data answers late or never

self.addEventListener('install', (e) => {
  // a name without a fingerprint may lie stale in the browser's own cache: the network is asked for those
  const files = PRECACHE.map((f) => new Request(f, { cache: /^assets\/|\?v=/.test(f) ? 'default' : 'no-cache' }));
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(files)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      // the version before this one stays: a page may still be open on it. 'warband-…': what this worker stored before 28 Dec 2026
      .then((keys) => Promise.all([...keys.filter((k) => k.startsWith(MINE)).slice(0, -2), ...keys.filter((k) => k.startsWith('warband-'))].map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request, url = new URL(req.url), file = url.pathname.slice(scope.pathname.length);
  if (req.method !== 'GET' || url.origin !== scope.origin || url.pathname.startsWith(NEXT)) return;
  // the page stores these itself: its list, the music, and a picture asked for with its fingerprint
  if (file === 'offline.json' || file.startsWith('music/') || (file.startsWith('images/units/') && url.search)) return;

  // ignoreVary: the page asks for scripts with an Origin header, the stored copy was fetched without one
  const stored = (what, o) => caches.match(what, { ignoreVary: true, ...o });
  // The page itself: the newest from the network (not the browser's copy: its scripts may be gone from the site), the stored one when
  // there is no answer or the server is down
  if (req.mode === 'navigate') {
    const page = stored('./', { cacheName: CACHE }), late = new Promise((r) => { setTimeout(r, PATIENCE); });
    e.respondWith(Promise.race([fetch(req, { cache: 'no-cache' }).then((res) => (res.status < 500 ? res : page), () => page), late.then(() => page)]).then((res) => res || fetch(req)));
    return;
  }
  // everything else belongs to this version, or is a picture under its plain name
  e.respondWith(stored(req).then((hit) => hit || fetch(req)));
});
