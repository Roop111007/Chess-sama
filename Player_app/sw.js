// Chess-sama service worker.
// - App shell + engine files: network-first, cached copy used when offline.
// - Puzzle batches are stored in IndexedDB and are not cached here.
// - Anything under /api/ is never touched.
const CACHE = 'chess-sama-player-v24';

const FILES = [
  './',
  './index.html',
  './player.html',
  './puzzles-pack.js',
  './chess-modes.js',
  './drag-drop.js',
  './manifest.webmanifest',
  './icons/chess-sama-icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './Data/catalog.json',
  './stockfish/stockfish-19-lite-single.js',
  './stockfish/stockfish-19-lite-single.wasm'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => Promise.allSettled(FILES.map(f => cache.add(f))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.includes('/api/')) return;
  if (/\/Data\/puzzles-batch-\d+\.json$/.test(url.pathname)) return;
  if (request.headers.has('range')) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const response = await fetch(request, { cache: 'no-cache' });
      if (response && response.status === 200) cache.put(request, response.clone()).catch(() => {});
      return response;
    } catch (error) {
      const cached = await cache.match(request, { ignoreSearch: true });
      if (cached) return cached;
      return new Response('File could not be loaded. Check your internet connection and file path.', {
        status: 503,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' }
      });
    }
  })());
});
