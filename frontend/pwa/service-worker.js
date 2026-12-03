/*
 * The storefront's service worker. `npm run build` turns this file into dist/sw.js (see vite.config.ts), filling in
 * RELEASE (changes with every build whose files changed), SHELL (what a fresh start needs) and ENTRY (the main script).
 *
 * What it does, and deliberately does not do:
 *   - Only GET requests to this site's own files are handled. Changes (POST, PUT, PATCH, DELETE) and other sites
 *     (product photos, maps) go to the network exactly as without a service worker.
 *   - Nothing under /api/ is ever touched or stored: sign-ins, accounts, carts, orders, notifications and admin data
 *     always come from the server, which checks the sign-in on every request.
 *   - Pages (navigations) always go to the network first. Only when the network fails is the app's own start page
 *     shown from storage (the same public file for everyone, no user data), or the offline page if that's missing.
 *   - Built scripts and styles (/assets/, content-hashed, never change) are kept and reused.
 *   - Public pictures in /content/ and /icons/ are shown from storage and refreshed in the background.
 */
const RELEASE = __RELEASE__;
const SHELL = __SHELL__;
const ENTRY = __ENTRY__;

const PREFIX = 'greenfarm-';
const SHELL_CACHE = `${PREFIX}shell-${RELEASE}`;
// Hashed files from every release share one cache, so a tab still running the previous release can open its pages.
const ASSET_CACHE = `${PREFIX}assets`;
const MEDIA_CACHE = `${PREFIX}media`;
const OWN_CACHES = [SHELL_CACHE, ASSET_CACHE, MEDIA_CACHE];
// Oldest entries go first once a cache holds more than this.
const LIMITS = { [ASSET_CACHE]: 160, [MEDIA_CACHE]: 60 };
const MEDIA_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const APP_PAGE = '/index.html';
const OFFLINE_PAGE = '/offline.html';
// Always live: never answered from storage, never stored.
const NETWORK_ONLY = ['/sw.js', '/manifest.webmanifest', '/sitemap.xml', '/robots.txt'];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const files = await Promise.all(SHELL.map(async (path) => {
      // Built files never change under the same name, so the copy the page just downloaded is reused instead of
      // downloading it twice; the pages are checked with the server.
      const response = await fetch(path, { cache: path.startsWith('/assets/') ? 'default' : 'no-cache', credentials: 'same-origin' });
      if (!storable(response)) throw new Error(`Could not prepare ${path}`);
      return [path, response];
    }));
    // The start page and its scripts must come from the same release, or the app could start offline with files that
    // don't belong together (a deployment finishing mid-install). If they don't match, this install is retried later.
    const page = files.find(([path]) => path === APP_PAGE);
    if (!page || !(await page[1].clone().text()).includes(ENTRY)) throw new Error('The start page belongs to another release');
    const cache = await caches.open(SHELL_CACHE);
    await Promise.all(files.map(([path, response]) => cache.put(path, response)));
  })());
  // No skipWaiting() here: a new release waits until the visitor presses Update now, or until every tab is closed.
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // Previous releases' start pages go; caches that aren't this app's are never touched.
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith(PREFIX) && !OWN_CACHES.includes(name)).map((name) => caches.delete(name)));
    // Lets the network request for a page start while the worker is starting up.
    if (self.registration.navigationPreload) await self.registration.navigationPreload.enable().catch(() => {});
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || request.headers.has('range')) return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || NETWORK_ONLY.includes(url.pathname)) return;

  if (request.mode === 'navigate') {
    event.respondWith(page(event));
  } else if (url.pathname.startsWith('/assets/')) {
    event.respondWith(cacheFirst(event, ASSET_CACHE, (response) => !isHtml(response)));
  } else if (SHELL.includes(url.pathname) && !url.search) {
    event.respondWith(cacheFirst(event, SHELL_CACHE, () => false));
  } else if (url.pathname.startsWith('/content/') || url.pathname.startsWith('/icons/')) {
    event.respondWith(staleWhileRevalidate(event, MEDIA_CACHE));
  }
  // Anything else: the browser's normal handling.
});

async function page(event) {
  try {
    const preloaded = await event.preloadResponse;
    if (preloaded) return preloaded;
    return await fetch(event.request);
  } catch (error) {
    // Offline (or the site can't be reached): the app starts from storage and shows its own offline state.
    const stored = (await match(APP_PAGE)) || (await match(OFFLINE_PAGE));
    if (stored) return stored;
    throw error;
  }
}

async function cacheFirst(event, cacheName, keep) {
  const stored = await match(event.request);
  if (stored) return stored;
  const response = await fetch(event.request);
  if (storable(response) && keep(response)) event.waitUntil(put(cacheName, event.request, response.clone()));
  return response;
}

async function staleWhileRevalidate(event, cacheName) {
  const stored = await match(event.request, cacheName);
  const fresh = fetch(event.request).then((response) => {
    if (storable(response) && isImage(response)) event.waitUntil(put(cacheName, event.request, response.clone()));
    return response;
  });
  if (stored && !expired(stored)) {
    event.waitUntil(fresh.catch(() => {}));
    return stored;
  }
  // Too old or not stored: wait for the network, but an old copy is still better than nothing offline.
  return fresh.catch((error) => { if (stored) return stored; throw error; });
}

// Only complete, public, same-site answers are ever kept.
function storable(response) {
  if (!response || response.status !== 200 || response.type !== 'basic' || response.redirected) return false;
  const control = (response.headers.get('cache-control') || '').toLowerCase();
  return !control.includes('no-store') && !control.includes('private') && response.headers.get('vary') !== '*';
}
// A missing script answered with the site's HTML page (a hosting fallback) must never be kept as that script.
const isHtml = (response) => (response.headers.get('content-type') || '').includes('text/html');
const isImage = (response) => (response.headers.get('content-type') || '').startsWith('image/');
function expired(response) {
  const date = Date.parse(response.headers.get('date') || '');
  return Number.isFinite(date) && Date.now() - date > MEDIA_MAX_AGE_MS;
}

async function match(request, cacheName) {
  try {
    return (await (cacheName ? caches.open(cacheName).then((cache) => cache.match(request)) : caches.match(request))) || null;
  } catch {
    return null; // Storage unavailable or damaged: use the network.
  }
}

async function put(cacheName, request, response) {
  try {
    const cache = await caches.open(cacheName);
    await cache.put(request, response);
    const limit = LIMITS[cacheName];
    if (!limit) return;
    const keys = await cache.keys();
    await Promise.all(keys.slice(0, Math.max(0, keys.length - limit)).map((key) => cache.delete(key)));
  } catch {
    // Storage full (or blocked): drop the pictures first; the app keeps working from the network.
    await caches.delete(MEDIA_CACHE).catch(() => {});
  }
}
