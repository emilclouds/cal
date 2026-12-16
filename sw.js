// מאפשר התקנה ופתיחה מהירה. רשת קודם, ואם היא איטית פותחים מהמטמון ומעדכנים ברקע. בקשות לשרתים (POST ל-script.google.com) לא עוברות כאן.
const V = 'home-v3', SLOW = 2500;
let slowTill = 0;        // אחרי בקשה איטית אחת, שאר הקבצים של אותה פתיחה לא מחכים שוב
const SHELL = ['./', 'index.html', 'tabs.js', 'tabs.css', 'manifest.webmanifest', 'icon-192.png',
  ...['zimun', 'tasks'].flatMap(d => ['index.html', 'app.js', 'style.css'].map(f => d + '/' + f))];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'no-cache' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== V).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== self.location.origin) return;
  const net = fetch(r, { cache: 'no-cache' }).then(async s => { if (s.ok) { const c = s.clone(); await (await caches.open(V)).put(r, c); } return s; });
  e.waitUntil(net.catch(() => { /* אין רשת */ }));
  // ברשת איטית רק התאמה מדויקת, כולל מספר הגרסה, כדי לא לערבב קבצים מגרסאות שונות
  const slow = new Promise(y => setTimeout(y, Date.now() < slowTill ? 0 : SLOW)).then(() => caches.match(r)).then(c => c || net);
  const t = setTimeout(() => { slowTill = Date.now() + 10000; }, SLOW - 50); net.then(() => clearTimeout(t), () => clearTimeout(t));
  e.respondWith(Promise.race([net, slow]).catch(async () => (await caches.match(r)) || (await caches.match(r, { ignoreSearch: true })) || Response.error()));
});
