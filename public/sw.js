const CACHE = 'krikbuzz-shell-v2';
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const response = await fetch('/precache-manifest.json', { cache: 'no-store' });
      if (!response.ok) throw Error('Offline manifest unavailable');
      const { assets } = await response.json();
      const cache = await caches.open(CACHE);
      await cache.addAll(assets);
      await self.skipWaiting();
    })(),
  );
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith('krikbuzz-shell-') && key !== CACHE)
          .map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (
    event.request.method !== 'GET' ||
    url.origin !== location.origin ||
    url.pathname.startsWith('/api/') ||
    url.pathname === '/ws'
  )
    return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      try {
        const response = await fetch(event.request);
        if (response.ok) await cache.put(event.request, response.clone());
        if (response.ok || event.request.mode !== 'navigate') return response;
        return (await cache.match('/')) || response;
      } catch {
        return (
          (await cache.match(event.request)) ||
          (event.request.mode === 'navigate' ? await cache.match('/') : null) ||
          Response.error()
        );
      }
    })(),
  );
});
