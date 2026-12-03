/* Mizania app shell worker. Business/API responses and mutations are never cached or replayed. */
const CACHE_PREFIX = 'mizania-shell-';
const LEGACY_CACHE_PREFIXES = ['genuine-shell-'];
const CACHE_NAME = `${CACHE_PREFIX}v6`;
// Keep the fallback as a self-contained static document. The Next.js /offline
// page depends on hashed CSS and image assets that may not be cached yet.
const OFFLINE_URL = '/offline.html';
const PRECACHE_URLS = [
  OFFLINE_URL,
  '/manifest.webmanifest',
  '/MIZANIA_BRAND_PACKAGE/logos/png/mizania-app-icon-192x192.png',
  '/MIZANIA_BRAND_PACKAGE/pwa/mizania-maskable-192x192.png',
  '/MIZANIA_BRAND_PACKAGE/pwa/mizania-maskable-512x512.png',
  '/MIZANIA_BRAND_PACKAGE/pwa/apple-touch-icon-180x180.png',
];

self.addEventListener('install', (event) => {
  // addAll is all-or-nothing; on failure also drop the new (empty) cache so a broken
  // release leaves no partial cache behind and the current worker keeps serving.
  event.waitUntil(caches.open(CACHE_NAME)
    .then((cache) => cache.addAll(PRECACHE_URLS))
    .catch(async (error) => {
      await caches.delete(CACHE_NAME);
      throw error;
    }));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names
      .filter((name) => (name.startsWith(CACHE_PREFIX) || LEGACY_CACHE_PREFIXES.some((prefix) => name.startsWith(prefix))) && name !== CACHE_NAME)
      .map((name) => caches.delete(name)));
    if (self.registration.navigationPreload) {
      await self.registration.navigationPreload.enable();
    }
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'ACTIVATE_UPDATE') void self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // Never cache API, auth, or tenant-scoped page responses. The app uses bearer tokens.
  if (url.pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        return await (event.preloadResponse || fetch(request));
      } catch {
        return (await caches.match(OFFLINE_URL)) || new Response('You are offline. Reconnect and try again.', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        });
      }
    })());
    return;
  }

  // Auth pages can use the generic offline navigation fallback, but are never cached.
  if (url.pathname.startsWith('/login') || url.pathname.startsWith('/register') || url.pathname.startsWith('/reset-password') || url.pathname.startsWith('/forgot-password')) return;

  // Cache only same-origin immutable Next build assets and the explicit public PWA assets.
  const isNextAsset = url.pathname.startsWith('/_next/static/');
  const isPwaAsset = url.pathname.startsWith('/MIZANIA_BRAND_PACKAGE/') || url.pathname === '/manifest.webmanifest';
  if (!isNextAsset && !isPwaAsset) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    if (isNextAsset) {
      // Development chunk URLs are stable across edits. Fetch the latest app code
      // first so an installed PWA cannot keep serving an obsolete interactive flow.
      try {
        const response = await fetch(new Request(request, { cache: 'no-cache' }));
        if (response.ok && response.type === 'basic') await cache.put(request, response.clone());
        return response;
      } catch {
        return (await cache.match(request)) || new Response('This resource is not available offline.', { status: 503 });
      }
    }

    const cached = await cache.match(request);
    if (cached) return cached;
    try {
      const response = await fetch(request);
      if (response.ok && response.type === 'basic') await cache.put(request, response.clone());
      return response;
    } catch {
      return new Response('This resource is not available offline.', { status: 503 });
    }
  })());
});
