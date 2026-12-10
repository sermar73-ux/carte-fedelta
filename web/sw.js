// Funziona anche senza rete (alla cassa il segnale è spesso debole):
// prima la copia salvata, poi si aggiorna in sottofondo per la volta dopo.
const CACHE = 'carte-v10';
const FILE = ['./', 'index.html', 'app.css', 'app.js', 'catene.js', 'android.js', 'lib/JsBarcode.all.min.js', 'lib/zxing.min.js',
  'manifest.webmanifest', 'icone/icona-192.png', 'icone/icona-512.png', 'icone/apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(async c => {
    const salvata = await c.match(req, { ignoreSearch: true });
    const rete = fetch(req).then(r => { if (r.ok) c.put(req, r.clone()); return r; });
    if (salvata) { e.waitUntil(rete.catch(() => {})); return salvata; }
    return rete.catch(() => c.match('./'));
  }));
});
