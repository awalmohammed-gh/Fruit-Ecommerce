/*
 * The storefront's service worker. `npm run build` turns this file into dist/sw.js (see vite.config.ts), filling in
 * RELEASE (changes with every build whose files changed), SHELL (what a fresh start needs) and ENTRY (the main script).
 *
 * What it does, and deliberately does not do:
 *   - Only GET requests are handled: to this site's own files, and to the catalogue's pictures on Cloudinary
 *     (products, banners, the store icon; all public). Changes (POST, PUT, PATCH, DELETE) and everything else on
 *     other sites (customers' own photos, maps) go to the network exactly as without a service worker.
 *   - Nothing under /api/ is ever touched or stored: sign-ins, accounts, carts, orders, notifications and admin data
 *     always come from the server, which checks the sign-in on every request.
 *   - Pages (navigations) always go to the network first. Only when the network fails is the app's own start page
 *     shown from storage (the same public file for everyone, no user data), or the offline page if that's missing.
 *   - Built scripts and styles (/assets/, content-hashed, never change) are kept and reused.
 *   - Public pictures in /content/ and /icons/ are shown from storage and refreshed in the background.
 *   - Catalogue pictures on Cloudinary have a new address whenever the picture changes, so a stored copy is used
 *     for up to IMAGE_MAX_AGE_MS, then downloaded again; at most IMAGE_LIMIT are kept, oldest out first.
 *     Prices, stock and everything else about a product come from /api/, so they are never stale.
 *   - Push notifications (at the end of this file): shows each message GreenFarm's server sends, tells open tabs so
 *     they refresh their bell and screens, and opens only pages on this site when one is clicked.
 */
const RELEASE = __RELEASE__;
const SHELL = __SHELL__;
const ENTRY = __ENTRY__;

const PREFIX = 'greenfarm-';
const SHELL_CACHE = `${PREFIX}shell-${RELEASE}`;
// Hashed files from every release share one cache, so a tab still running the previous release can open its pages.
const ASSET_CACHE = `${PREFIX}assets`;
const MEDIA_CACHE = `${PREFIX}media`;
const IMAGE_CACHE = `${PREFIX}images`;
const OWN_CACHES = [SHELL_CACHE, ASSET_CACHE, MEDIA_CACHE, IMAGE_CACHE];
// Oldest entries go first once a cache holds more than this.
const IMAGE_LIMIT = 150;
const LIMITS = { [ASSET_CACHE]: 160, [MEDIA_CACHE]: 60, [IMAGE_CACHE]: IMAGE_LIMIT };
const DAY_MS = 24 * 60 * 60 * 1000;
const MEDIA_MAX_AGE_MS = 7 * DAY_MS;
const IMAGE_MAX_AGE_MS = 30 * DAY_MS;
// When a copy was stored (another site's Date header can't be read).
const STORED_AT = 'x-greenfarm-stored-at';
const CLOUDINARY = 'https://res.cloudinary.com';
// /<cloud>/image/upload/<size and version>/greenfarm/<folder>/...: only the public catalogue folders. Customers'
// own pictures (greenfarm/avatars) and anything else never match, so they are never stored on the device.
const CATALOGUE_IMAGE = /^\/[^/]+\/image\/upload\/(?:[^/]+\/)*greenfarm\/(?:products|content|favicon)\/[^/]+$/;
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
  if (url.origin === CLOUDINARY && CATALOGUE_IMAGE.test(url.pathname) && !url.search) {
    event.respondWith(catalogueImage(event));
    return;
  }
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
  if (stored && !expired(stored, MEDIA_MAX_AGE_MS)) {
    event.waitUntil(fresh.catch(() => {}));
    return stored;
  }
  // Too old or not stored: wait for the network, but an old copy is still better than nothing offline.
  return fresh.catch((error) => { if (stored) return stored; throw error; });
}

async function catalogueImage(event) {
  const { request } = event;
  const stored = await match(request.url, IMAGE_CACHE);
  if (stored && !expired(stored, IMAGE_MAX_AGE_MS)) return stored;
  // A picture is normally fetched without CORS, and such an answer can't be checked or stored cheaply, so it is
  // asked for with CORS (Cloudinary allows it), keeping the browser's Accept header for its format choice.
  const accept = request.headers.get('accept');
  let response;
  try {
    response = await fetch(new Request(request.url, { mode: 'cors', credentials: 'omit', headers: accept ? { accept } : {} }));
  } catch {
    // Offline: an old copy is still better than a broken picture.
    if (stored) return stored;
    // Online but refused with CORS: the browser's normal request, not stored.
    return fetch(request);
  }
  if (storablePicture(response)) event.waitUntil(stamped(response.clone()).then((copy) => put(IMAGE_CACHE, request.url, copy)).catch(() => {}));
  return response;
}

// Cloudinary marks its pictures 'private' because each browser may get its own format (WebP, AVIF): CDNs mustn't
// share them, but this device's own storage may keep them. The folder check (CATALOGUE_IMAGE) is what guarantees
// they are public catalogue pictures; 'no-store' is still respected.
function storablePicture(response) {
  if (!response || response.status !== 200 || response.type !== 'cors' || response.redirected || !isImage(response)) return false;
  return !(response.headers.get('cache-control') || '').toLowerCase().includes('no-store');
}

async function stamped(response) {
  const headers = new Headers(response.headers);
  headers.set(STORED_AT, String(Date.now()));
  // Stored under its address alone: this device always asks for the same format.
  headers.delete('vary');
  return new Response(await response.blob(), { status: response.status, statusText: response.statusText, headers });
}

// Only complete, public answers from this site are ever kept.
function storable(response) {
  if (!response || response.status !== 200 || response.type !== 'basic' || response.redirected) return false;
  const control = (response.headers.get('cache-control') || '').toLowerCase();
  return !control.includes('no-store') && !control.includes('private') && response.headers.get('vary') !== '*';
}
// A missing script answered with the site's HTML page (a hosting fallback) must never be kept as that script.
const isHtml = (response) => (response.headers.get('content-type') || '').includes('text/html');
const isImage = (response) => (response.headers.get('content-type') || '').startsWith('image/');
function expired(response, maxAge) {
  const date = Number(response.headers.get(STORED_AT)) || Date.parse(response.headers.get('date') || '');
  return Number.isFinite(date) && Date.now() - date > maxAge;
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
    await Promise.all([MEDIA_CACHE, IMAGE_CACHE].map((name) => caches.delete(name).catch(() => {})));
  }
}

// ---------- Push notifications ----------
// A message from GreenFarm's server (backend services/pushDelivery.ts) has the shape { id, title, body, link, type }.
// Every push shows a notification (browsers require it). Open GreenFarm tabs are told as well, so their bell, badges
// and live screens check the server at once instead of at their next check. Nothing is stored and /api/ is not touched.
const NOTICE_ICON = '/icons/pwa-192.png';

/** Only a page on this site; anything else (another site, a script address) opens the home page. */
function safePage(link) {
  if (typeof link !== 'string' || !/^\/(?!\/)/.test(link) || /[\\\s]/.test(link)) return '/';
  try {
    const url = new URL(link, self.location.origin);
    return url.origin === self.location.origin ? url.pathname + url.search + url.hash : '/';
  } catch {
    return '/';
  }
}

/** The message, cut to size; a message that can't be read still shows a plain GreenFarm notification. */
function readPush(event) {
  let data = {};
  try { data = (event.data && event.data.json()) || {}; } catch { data = {}; }
  const text = (value, max) => (typeof value === 'string' ? value.slice(0, max) : '');
  return { id: text(data.id, 40), title: text(data.title, 80) || 'GreenFarm', body: text(data.body, 200), type: text(data.type, 40), link: safePage(data.link) };
}

self.addEventListener('push', (event) => {
  const notice = readPush(event);
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) client.postMessage({ type: 'GREENFARM_PUSH', notice: { id: notice.id, type: notice.type } });
    await self.registration.showNotification(notice.title, {
      body: notice.body, icon: NOTICE_ICON, badge: NOTICE_ICON, lang: 'en',
      // One notification per notice: the same notice twice replaces itself instead of stacking.
      ...(notice.id && { tag: notice.id }),
      data: { link: notice.link },
    });
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const page = safePage(event.notification.data && event.notification.data.link);
  const target = new URL(page, self.location.origin).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const same = windows.find((client) => client.url === target);
    if (same) { await same.focus(); return; }
    const open = windows.find((client) => new URL(client.url).origin === self.location.origin);
    if (open) {
      await open.focus().catch(() => {});
      // The page itself checks the sign-in, as when the address is typed.
      try { if (await open.navigate(target)) return; } catch { /* not controlled by this worker: ask the page */ }
      open.postMessage({ type: 'GREENFARM_OPEN', link: page });
      return;
    }
    await self.clients.openWindow(target);
  })());
});

// The browser renewed or dropped the subscription: subscribe again with the same key when it can. The app sends the
// new address to GreenFarm the next time it opens (src/pwa/push.ts resyncPush).
self.addEventListener('pushsubscriptionchange', (event) => {
  const old = event.oldSubscription;
  const key = old && old.options && old.options.applicationServerKey;
  if (!key) return;
  event.waitUntil(self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }).catch(() => {}));
});
