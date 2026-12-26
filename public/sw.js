// The build replaces __BUILD__ with a hash of every precached file, so each release gets its
// own cache and the browser notices the update.
const CACHE = 'krikbuzz-shell-__BUILD__';

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const response = await fetch('/precache-manifest.json', { cache: 'no-store' });
      if (!response.ok) throw Error('Offline manifest unavailable');
      const { assets } = await response.json();
      const cache = await caches.open(CACHE);
      await cache.addAll(assets.map((url) => new Request(url, { cache: 'reload' })));
      // First install takes over at once. Updates wait until the page asks (see message).
      if (!self.registration.active) await self.skipWaiting();
    })(),
  );
});
self.addEventListener('message', (event) => {
  if (event.data === 'activate-update') self.skipWaiting();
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

// Only the static shell is ever cached. API responses, authenticated or not, never are.
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (
    request.method !== 'GET' ||
    url.origin !== location.origin ||
    url.pathname.startsWith('/api/') ||
    url.pathname === '/ws'
  )
    return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      if (request.mode === 'navigate') {
        try {
          const response = await fetch(request, { signal: AbortSignal.timeout(4000) });
          if (response.ok) return response;
        } catch {}
        return (await cache.match('/')) || Response.error();
      }
      const cached = await cache.match(request, { ignoreSearch: false });
      if (cached) return cached;
      try {
        return await fetch(request);
      } catch {
        return Response.error();
      }
    })(),
  );
});

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data?.json() || {};
  } catch {}
  event.waitUntil(
    self.registration.showNotification(data.title || 'Wicket!', {
      body: data.body || 'Open the match centre for the latest score.',
      tag: data.tag || 'wicket', // The same wicket can only ever occupy one notification.
      icon: '/icons/icon-192.png',
      badge: '/icons/badge-96.png',
      data: { url: data.url || '/' },
    }),
  );
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || '/', location.origin);
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const open = windows.find((client) => new URL(client.url).origin === location.origin);
      if (!open) return self.clients.openWindow(target.href);
      open.postMessage({ type: 'open', hash: target.hash });
      return open.focus();
    })(),
  );
});
