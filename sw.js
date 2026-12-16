// מאפשר התקנה ופתיחה מהירה. רשת קודם, מטמון כגיבוי. בקשות לשרתים (POST ל-script.google.com) לא עוברות כאן.
const V = 'home-v2';
const SHELL = ['./', 'index.html', 'tabs.js', 'tabs.css', 'manifest.webmanifest', 'icon-192.png',
  ...['zimun', 'tasks'].flatMap(d => ['index.html', 'app.js', 'style.css'].map(f => d + '/' + f))];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== V).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== self.location.origin) return;
  e.respondWith(fetch(r, { cache: 'no-cache' }).then(s => { if (s.ok) { const c = s.clone(); caches.open(V).then(x => x.put(r, c)); } return s; }).catch(() => caches.match(r, { ignoreSearch: true })));
});
