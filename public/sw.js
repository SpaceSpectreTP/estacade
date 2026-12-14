// Estacade Offline Service Worker (v2)
// Build plugin injects the exact hashed JS/CSS/font assets + cache version at build time.
// Never caches cross-origin live APIs (SHOM REFMAR 54, Open-Meteo AROME).

const CACHE_NAME = '__ESTACADE_CACHE_VERSION__';
const CRITICAL_ASSETS = /* __ESTACADE_PRECACHE_LIST__ */ [];
const OPTIONAL_ASSETS = ['./manifest.webmanifest', './icon.svg', './icon-192.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then(async (cache) => {
        const critical = CRITICAL_ASSETS.length > 0 ? CRITICAL_ASSETS : ['./', './index.html'];
        await cache.addAll(critical);
        // Optional assets are cached best-effort so a missing icon never aborts SW install
        await Promise.allSettled(OPTIONAL_ASSETS.map((url) => cache.add(url)));
      })
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          // Only prune Estacade caches so other apps on a shared GitHub Pages origin stay untouched
          keys
            .filter((k) => k.startsWith('estacade-') && k !== CACHE_NAME)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Never intercept cross-origin live telemetry (SHOM, Open-Meteo)
  if (url.origin !== self.location.origin) {
    return;
  }

  // Navigation requests: stale-while-revalidate so weak pier 4G never hangs on a blank screen
  if (req.mode === 'navigate') {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = (await cache.match('./index.html')) || (await cache.match('./'));
        const networkPromise = fetch(req)
          .then((res) => {
            if (res.ok && res.type === 'basic') {
              cache.put('./index.html', res.clone()).catch(() => {});
            }
            return res;
          })
          .catch(() => null);

        if (cached) {
          event.waitUntil(networkPromise);
          return cached;
        }
        const net = await networkPromise;
        return net || new Response('Hors ligne', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
      }),
    );
    return;
  }

  // Static same-origin assets (hashed JS/CSS/fonts/icons): cache-first with background refresh
  event.respondWith(
    caches.match(req).then(async (cached) => {
      if (cached) return cached;
      try {
        const res = await fetch(req);
        if (res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
        }
        return res;
      } catch {
        return new Response('', { status: 504 });
      }
    }),
  );
});
