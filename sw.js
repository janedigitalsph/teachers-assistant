
const C = 'teacher-assistant-phase23';

const assets = [
  './index.html',
  './license-verifier.js?v=20270101-1',
  './cloud-sync.js',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png'
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(C)
      .then(c => c.addAll(assets))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys
          .filter(k =>
            k.startsWith('teacher-assistant-') &&
            k !== C
          )
          .map(k => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);

  if (
    e.request.method !== 'GET' ||
    url.origin !== self.location.origin
  ) return;

  if (
    e.request.mode === 'navigate' ||
    url.pathname.endsWith('/license-verifier.js') ||
    url.pathname.endsWith('/cloud-sync.js')
  ) {
    e.respondWith(
      fetch(e.request, { cache: 'no-cache' })
        .then(async response => {
          if (response.ok) {
            const cache = await caches.open(C);

            await cache.put(
              e.request.mode === 'navigate'
                ? './index.html'
                : e.request,
              response.clone()
            );
          }

          return response;
        })
        .catch(async () => {
          const cache = await caches.open(C);

          const cached = await cache.match(
            e.request.mode === 'navigate'
              ? './index.html'
              : e.request
          );

          return cached || Response.error();
        })
    );

    return;
  }

  e.respondWith(
    caches.open(C)
      .then(c => c.match(e.request))
      .then(r => r || fetch(e.request))
  );
});
