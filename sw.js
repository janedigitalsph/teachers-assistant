
const C = 'teacher-assistant-phase22';

const assets = [
  './index.html',
  './license-verifier.js',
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
  if (
    e.request.method !== 'GET' ||
    new URL(e.request.url).origin !== location.origin
  ) return;

  if (
    e.request.mode === 'navigate' ||
    e.request.url.endsWith('/license-verifier.js')
  ) {
    e.respondWith(
      fetch(e.request, { cache: 'no-cache' })
        .then(async response => {
          if (response.ok) {
            const cache = await caches.open(C);

            await cache.put(
              e.request.mode === 'navigate'
                ? './index.html'
                : './license-verifier.js',
              response.clone()
            );
          }

          return response;
        })
        .catch(() =>
          caches.open(C).then(c =>
            c.match(
              e.request.mode === 'navigate'
                ? './index.html'
                : './license-verifier.js'
            )
          )
        )
    );

    return;
  }

  e.respondWith(
    caches.open(C)
      .then(c => c.match(e.request))
      .then(r => r || fetch(e.request))
  );
});
