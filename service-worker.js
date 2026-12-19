/* Henrique Finanças PWA — network-first: a versão nova entra ao
   reabrir/recarregar, sem excluir nada. Cache só como apoio. */
const CACHE_NAME = 'henrique-financas-pwa-v12';
const APP_FILES = ['./', './index.html', './auth.js', './banner.jpg',
  './manifest.webmanifest', './assets/fonts.css', './assets/app.css',
  './assets/phosphor.css', './icons/icon-192.png', './icons/icon-512.png',
  './icons/icon-maskable-512.png'];
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME)
    .then((cache) => cache.addAll(APP_FILES))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME)
      .map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // Supabase/câmbio: rede
  if (url.pathname.endsWith('version.json') || url.pathname.endsWith('.apk')) return;
  event.respondWith(
    fetch(request).then((response) => {
      if (response && response.ok) {
        const copy = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
      }
      return response;
    }).catch(() => caches.match(request, { ignoreSearch: true })
      .then((cached) => cached || caches.match('./index.html')))
  );
});
