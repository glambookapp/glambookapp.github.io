// GlamBook offline support. Only this app's own files are cached; data requests always go to the network.
const CACHE = 'glambook-mxftv05z';
// Every app file is saved on install, so the app opens offline from the very first visit.
const CORE = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './apple-touch-icon.png', "./assets/index-BlNVmURj.css", "./assets/index-Co3_NCsc.js", "./assets/outfit-latin-400-normal-BGsTXAXT.woff2", "./assets/outfit-latin-400-normal-DMwTpYkH.woff", "./assets/outfit-latin-500-normal-ClnHRwRh.woff", "./assets/outfit-latin-500-normal-DKnIMDSk.woff2", "./assets/outfit-latin-600-normal-B7SfZ07L.woff2", "./assets/outfit-latin-600-normal-BEfTtDA7.woff", "./assets/outfit-latin-700-normal-Cu9v6i1X.woff2", "./assets/outfit-latin-700-normal-D4itBLBr.woff", "./assets/outfit-latin-ext-400-normal-5tcqmc2S.woff2", "./assets/outfit-latin-ext-400-normal-DHm7mdGe.woff", "./assets/outfit-latin-ext-500-normal-DrCvqoFD.woff", "./assets/outfit-latin-ext-500-normal-zeox_O30.woff2", "./assets/outfit-latin-ext-600-normal-B85nYjL1.woff2", "./assets/outfit-latin-ext-600-normal-CWJcPgd7.woff", "./assets/outfit-latin-ext-700-normal-CI4iH74K.woff2", "./assets/outfit-latin-ext-700-normal-fjS8-Gm7.woff"];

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
