const CACHE = 'daizuke-gym-v11';
const FILES = [
  './',
  './index.html',
  './manifest.webmanifest',
  './programme.json',
  './css/app.css',
  './js/app.js',
  './js/view.js',
  './js/rules.js',
  './js/dates.js',
  './js/util.js',
  './js/format.js',
  './js/csv.js',
  './js/backup.js',
  './js/db.js',
  './js/nutrition.js',
  './js/insights.js',
  './js/chart.js',
  './js/food-view.js',
  './js/food-controller.js',
  './js/barcode.js',
  './js/ingredients.js',
  './vendor/zxing-browser-0.1.5.min.js',
  './js/version.js',
  './js/sync.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith('daizuke-gym-') && key !== CACHE).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.host === 'script.google.com' || url.host.endsWith('.googleusercontent.com')) return;
  if (url.origin !== self.location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const fresh = await fetch(request);
      if (fresh && fresh.ok) {
        try { await cache.put(request, fresh.clone()); } catch { /* keep the network response */ }
      }
      return fresh;
    } catch {
      const cached = await cache.match(request) || await cache.match(url.pathname);
      if (cached) return cached;
      if (request.mode === 'navigate') {
        return (await cache.match('./index.html')) || (await cache.match('./'));
      }
      return new Response('', { status: 504 });
    }
  })());
});
