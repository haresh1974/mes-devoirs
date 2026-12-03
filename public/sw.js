/* Keeps the app opening when the connection is poor. Pages and scripts always try the network first. */
const CACHE = 'fwh-v1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())
));
self.addEventListener('fetch', (e) => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/') || r.headers.has('range') || r.destination === 'audio' || r.destination === 'video') return;
  e.respondWith(fetch(r).then((res) => {
    if (res.ok && res.status === 200) { const c = res.clone(); caches.open(CACHE).then((ch) => ch.put(r, c)); }
    return res;
  }).catch(() => caches.match(r).then((hit) => hit || (r.mode === 'navigate' ? caches.match(u.pathname.indexOf('/teacher-app') === 0 ? '/teacher-app' : u.pathname.indexOf('/student-app') === 0 ? '/student-app' : '/') : Response.error()))));
});
