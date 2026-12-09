// GlamBook offline support. Only this app's own files are cached; data requests always go to the network.
const CACHE = 'glambook-mxfw1tax';
// Every app file is saved on install, so the app opens offline from the very first visit.
const CORE = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './apple-touch-icon.png', "./assets/index-B2F4wcVa.css", "./assets/index-C5j-fp-i.js", "./assets/poppins-devanagari-400-normal-CJDn6rn8.woff2", "./assets/poppins-devanagari-400-normal-CqVvlrh5.woff", "./assets/poppins-devanagari-500-normal-BIdkeU1p.woff2", "./assets/poppins-devanagari-500-normal-DMPDjHtT.woff", "./assets/poppins-devanagari-600-normal-ClASKHrr.woff", "./assets/poppins-devanagari-600-normal-STEjXBNN.woff2", "./assets/poppins-devanagari-700-normal-O-jipLrW.woff2", "./assets/poppins-devanagari-700-normal-fHs-vx92.woff", "./assets/poppins-latin-400-normal-BOb3E3N0.woff", "./assets/poppins-latin-400-normal-cpxAROuN.woff2", "./assets/poppins-latin-500-normal-C8OXljZJ.woff2", "./assets/poppins-latin-500-normal-DGXqpDMm.woff", "./assets/poppins-latin-600-normal-BJdTmd5m.woff", "./assets/poppins-latin-600-normal-zEkxB9Mr.woff2", "./assets/poppins-latin-700-normal-BVuQR_eA.woff", "./assets/poppins-latin-700-normal-Qrb0O0WB.woff2", "./assets/poppins-latin-ext-400-normal-DaBSavcJ.woff", "./assets/poppins-latin-ext-400-normal-by3JarPu.woff2", "./assets/poppins-latin-ext-500-normal-CK-6C4Hw.woff2", "./assets/poppins-latin-ext-500-normal-CgAe2rWW.woff", "./assets/poppins-latin-ext-600-normal-CAhIAdZj.woff2", "./assets/poppins-latin-ext-600-normal-Df5ffKXP.woff", "./assets/poppins-latin-ext-700-normal-DctTR6Tg.woff", "./assets/poppins-latin-ext-700-normal-cby-RkWa.woff2"];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('glambook-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // Supabase and others: never cached
  if (url.pathname.endsWith('/config.json')) return; // always read fresh
  if (req.mode === 'navigate') {
    // Newest app when online, saved copy when offline.
    e.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put('./index.html', copy));
          return res;
        })
        .catch(() => caches.match('./index.html').then((r) => r || caches.match('./'))),
    );
    return;
  }
  // App files have unique names per version, so the saved copy is always correct.
  e.respondWith(
    caches.match(req).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        }),
    ),
  );
});
