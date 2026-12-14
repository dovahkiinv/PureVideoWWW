/*
 * PureVideo — service worker (offline + cache).
 *
 * Strategie:
 *  - nawigacje (HTML): network-first → cache powłoki → offline.html,
 *  - katalog (static-catalog.json): stale-while-revalidate (szybki start, świeży w tle),
 *  - odcinki/strumienie (streams/*.json): network-first → cache,
 *  - assety tej samej domeny (js/css/ikony): cache-first (URL-e mają ?v=<hash>),
 *  - plakaty (TMDB, wsrv.nl, DuckDuckGo): cache-first z limitem wielkości,
 *  - Firebase (identitytoolkit, firestore, securetoken): nigdy nie cache'ujemy.
 *
 * Wersja cache jest nadpisywana przy deployu przez tools/version-assets.mjs,
 * więc każda zmiana assetów unieważnia stare kopie.
 */

const VERSION = '0f214bae99';
const SHELL = ["./","./index.html","./offline.html","./manifest.webmanifest","./favicon.svg","./static-catalog.json","./icons/icon-32.png","./icons/icon-192.png","./icons/icon-512.png","./icons/icon-maskable-512.png","./icons/apple-touch-icon-180.png","./assets/index-YHhoYSUO.css?v=89f08db3ac","./assets/polyfills.js?v=bb3bd29af6","./pwa.js?v=4b8f77c1e2","./profiles.js?v=fadaf8dd0c","./sync.js?v=1a53af5840","./assets/index-uRAdpUCe.js?v=065493c435","./assets/legacy-app.js?v=9176a47b66","./assets/index-legacy.js?v=f047787c39"];

const SHELL_CACHE = 'pv-shell-' + VERSION;
const RUNTIME_CACHE = 'pv-runtime-' + VERSION;
const IMAGE_CACHE = 'pv-images-' + VERSION;
const OFFLINE_URL = './offline.html';

const MAX_IMAGES = 160;
const MAX_RUNTIME = 80;

const NETWORK_ONLY = [
  'identitytoolkit.googleapis.com',
  'securetoken.googleapis.com',
  'firestore.googleapis.com',
  'firebaseio.com',
  'google-analytics.com',
  'googletagmanager.com',
];

const IMAGE_HOSTS = [
  'image.tmdb.org',
  'wsrv.nl',
  'www.themoviedb.org',
  'external-content.duckduckgo.com',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    // Nie przerywamy instalacji, gdy pojedynczy plik jest chwilowo niedostępny.
    await Promise.allSettled(SHELL.map((url) => cache.add(new Request(url, { cache: 'reload' }))));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keep = new Set([SHELL_CACHE, RUNTIME_CACHE, IMAGE_CACHE]);
    const names = await caches.keys();
    await Promise.all(names.filter((name) => !keep.has(name)).map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'SKIP_WAITING') self.skipWaiting();
  if (data.type === 'CLEAR_CACHES') {
    event.waitUntil((async () => {
      const names = await caches.keys();
      await Promise.all(names.filter((n) => n.startsWith('pv-')).map((n) => caches.delete(n)));
    })());
  }
});

function isSameOrigin(url) {
  return url.origin === self.location.origin;
}

function trimCache(cacheName, maxEntries) {
  return (async () => {
    const cache = await caches.open(cacheName);
    const keys = await cache.keys();
    if (keys.length <= maxEntries) return;
    const excess = keys.length - maxEntries;
    for (let index = 0; index < excess; index += 1) {
      await cache.delete(keys[index]);
    }
  })();
}

async function cachePut(cacheName, request, response) {
  try {
    const cache = await caches.open(cacheName);
    await cache.put(request, response.clone());
  } catch {}
}

async function handleNavigation(request) {
  try {
    const response = await fetch(request);
    if (response && response.ok) await cachePut(SHELL_CACHE, './index.html', response);
    return response;
  } catch {
    const cache = await caches.open(SHELL_CACHE);
    const cached = (await cache.match(request)) ||
      (await cache.match('./index.html')) ||
      (await cache.match('./')) ||
      (await cache.match(OFFLINE_URL));
    return cached || new Response('Brak połączenia.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }
}

async function staleWhileRevalidate(request, cacheName, maxEntries) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  const network = fetch(request)
    .then((response) => {
      if (response && (response.ok || response.type === 'opaque')) {
        void cachePut(cacheName, request, response).then(() => trimCache(cacheName, maxEntries));
      }
      return response;
    })
    .catch(() => null);
  if (cached) {
    void network;
    return cached;
  }
  const fresh = await network;
  if (fresh) return fresh;
  throw new Error('offline');
}

async function cacheFirst(request, cacheName, maxEntries) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response && (response.ok || response.type === 'opaque')) {
    await cachePut(cacheName, request, response);
    void trimCache(cacheName, maxEntries);
  }
  return response;
}

async function networkFirst(request, cacheName, maxEntries) {
  const cache = await caches.open(cacheName);
  try {
    const response = await fetch(request);
    if (response && response.ok) {
      await cachePut(cacheName, request, response);
      void trimCache(cacheName, maxEntries);
    }
    return response;
  } catch {
    const cached = await cache.match(request);
    if (cached) return cached;
    throw new Error('offline');
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  if (NETWORK_ONLY.some((host) => url.hostname.endsWith(host))) return;

  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(request));
    return;
  }

  if (IMAGE_HOSTS.includes(url.hostname)) {
    event.respondWith(
      cacheFirst(request, IMAGE_CACHE, MAX_IMAGES).catch(() => new Response('', { status: 504 })),
    );
    return;
  }

  if (!isSameOrigin(url)) return;

  if (url.pathname.endsWith('/static-catalog.json')) {
    event.respondWith(
      staleWhileRevalidate(request, RUNTIME_CACHE, MAX_RUNTIME).catch(async () => {
        const cache = await caches.open(SHELL_CACHE);
        return (await cache.match(request)) || new Response('{}', { headers: { 'Content-Type': 'application/json' } });
      }),
    );
    return;
  }

  if (url.pathname.includes('/streams/')) {
    event.respondWith(networkFirst(request, RUNTIME_CACHE, MAX_RUNTIME).catch(
      () => new Response('{}', { headers: { 'Content-Type': 'application/json' } }),
    ));
    return;
  }

  event.respondWith(cacheFirst(request, SHELL_CACHE, 120).catch(() => fetch(request)));
});
