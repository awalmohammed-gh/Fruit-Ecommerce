import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { dismissedRecently, DISMISS_DAYS, manualInstallWay } from '../src/pwa/install.ts';
import { bottomBarRoute, quietRoute } from '../src/pwa/routes.ts';

// ---------- Install offer ----------

const UA = {
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
  iphoneChrome: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/122.0.6261.89 Mobile/15E148 Safari/604.1',
  ipadDesktopMode: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15',
  macSafari17: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15',
  macSafari16: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Safari/605.1.15',
  macChrome: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
  androidChrome: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Mobile Safari/537.36',
  windowsFirefox: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:123.0) Gecko/20100101 Firefox/123.0',
};

test('each platform gets its own way to install', () => {
  assert.equal(manualInstallWay(UA.iphone, 5), 'ios');
  assert.equal(manualInstallWay(UA.iphoneChrome, 5), 'ios');
  // iPadOS reports a Mac; the touch screen gives it away.
  assert.equal(manualInstallWay(UA.ipadDesktopMode, 5), 'ios');
  assert.equal(manualInstallWay(UA.macSafari17, 0), 'mac-safari');
  // Add to Dock arrived in Safari 17; older Safari and other Mac browsers get no manual instructions.
  assert.equal(manualInstallWay(UA.macSafari16, 0), null);
  assert.equal(manualInstallWay(UA.macChrome, 0), null);
  // Chrome on Android offers its own prompt (beforeinstallprompt), so there are no manual steps to show.
  assert.equal(manualInstallWay(UA.androidChrome, 5), null);
  assert.equal(manualInstallWay(UA.windowsFirefox, 0), null);
});

test('"Not now" keeps the install offer away for a while, then it may return', () => {
  const now = Date.UTC(2026, 11, 3);
  const day = 24 * 60 * 60 * 1000;
  assert.equal(dismissedRecently(null, now), false);
  assert.equal(dismissedRecently('not a date', now), false);
  assert.equal(dismissedRecently(String(now - day), now), true);
  assert.equal(dismissedRecently(String(now - (DISMISS_DAYS - 1) * day), now), true);
  assert.equal(dismissedRecently(String(now - (DISMISS_DAYS + 1) * day), now), false);
});

test('install and update notices never interrupt paying, signing in or filling in forms', () => {
  for (const page of ['/checkout', '/checkout/', '/login', '/forgot-password', '/reset-password', '/account', '/my-address',
    '/admin/products/new', '/admin/products/abc123/edit', '/admin/settings', '/delivery-partner/login', '/delivery-partner/apply', '/delivery-partner/deliveries/abc123']) {
    assert.equal(quietRoute(page), true, page);
  }
  for (const page of ['/', '/products', '/products/cheese-200g', '/cart', '/my-orders', '/my-orders/abc', '/admin/login', '/admin/dashboard', '/admin/orders', '/delivery-partner/dashboard']) {
    assert.equal(quietRoute(page), false, page);
  }
  // Notices sit above the driver workspace tabs fixed to the bottom of small screens.
  assert.equal(bottomBarRoute('/products/cheese-200g'), false);
  assert.equal(bottomBarRoute('/delivery-partner/deliveries'), true);
  assert.equal(bottomBarRoute('/delivery-partner/dashboard'), true);
  assert.equal(bottomBarRoute('/products'), false);
  assert.equal(bottomBarRoute('/delivery-partner/login'), false);
});

// ---------- The service worker (pwa/service-worker.js, run as the browser would, with a fake network and storage) ----------

const ORIGIN = 'https://shop.test';
const ENTRY = '/assets/index-abc.js';
const SHELL = ['/index.html', '/offline.html', '/favicon.png', ENTRY, '/assets/index-abc.css'];

type Handler = (event: unknown) => void;
interface FakeRequest { url: string; method: string; mode: string; headers: Headers }

function response(body: string, type: string, headers: Record<string, string> = {}, status = 200) {
  const result = new Response(body, { status, headers: { 'content-type': type, ...headers } });
  // Same-site answers are "basic" in a browser.
  Object.defineProperty(result, 'type', { value: 'basic' });
  return result;
}

function loadWorker(network: (url: string) => Response | Promise<Response>, existingCaches: string[] = []) {
  const stores = new Map<string, Map<string, Response>>(existingCaches.map((name) => [name, new Map()]));
  const key = (request: string | FakeRequest) => new URL(typeof request === 'string' ? request : request.url, ORIGIN).href;
  const open = async (name: string) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const store = stores.get(name)!;
    return {
      match: async (request: string | FakeRequest) => store.get(key(request))?.clone(),
      put: async (request: string | FakeRequest, value: Response) => { store.set(key(request), value); },
      keys: async () => [...store.keys()],
      delete: async (request: string) => store.delete(key(request)),
    };
  };
  const caches = {
    open,
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
    match: async (request: string | FakeRequest) => {
      for (const store of stores.values()) { const hit = store.get(key(request)); if (hit) return hit.clone(); }
      return undefined;
    },
  };
  const requested: string[] = [];
  const fetch = async (request: string | FakeRequest) => {
    requested.push(key(request));
    return network(key(request));
  };
  const handlers = new Map<string, Handler>();
  const self = {
    location: new URL(`${ORIGIN}/sw.js`),
    registration: { navigationPreload: { enable: async () => {} } },
    clients: { claim: async () => {} },
    skipWaiting: () => {},
    addEventListener: (type: string, handler: Handler) => handlers.set(type, handler),
  };
  const source = readFileSync(new URL('../pwa/service-worker.js', import.meta.url), 'utf8')
    .replace('__RELEASE__', JSON.stringify('r2')).replace('__SHELL__', JSON.stringify(SHELL)).replace('__ENTRY__', JSON.stringify(ENTRY));
  vm.runInNewContext(source, { self, caches, fetch, URL, Response, Headers, Date, Number, Promise, Error });

  async function lifecycle(type: 'install' | 'activate') {
    const pending: Promise<unknown>[] = [];
    handlers.get(type)!({ waitUntil: (promise: Promise<unknown>) => pending.push(promise) });
    await Promise.all(pending);
  }
  /** Sends a request through the worker. `handled: false` means it went to the browser untouched. */
  async function request(path: string, { method = 'GET', mode = 'cors', headers = {} as Record<string, string> } = {}) {
    let answer: Promise<Response> | undefined;
    const pending: Promise<unknown>[] = [];
    handlers.get('fetch')!({
      request: { url: new URL(path, ORIGIN).href, method, mode, headers: new Headers(headers) },
      preloadResponse: Promise.resolve(undefined),
      respondWith: (promise: Promise<Response>) => { answer = promise; },
      waitUntil: (promise: Promise<unknown>) => pending.push(promise),
    });
    if (!answer) return { handled: false as const };
    const result = await answer.then((value) => ({ ok: true as const, value }), (error: unknown) => ({ ok: false as const, error }));
    await Promise.all(pending);
    return { handled: true as const, ...result };
  }
  const stored = (name: string) => [...(stores.get(name)?.keys() ?? [])].map((url) => url.replace(ORIGIN, ''));
  return { lifecycle, request, stored, stores, requested };
}

const site = (url: string) => {
  const path = new URL(url).pathname;
  if (path === '/index.html') return response(`<script type="module" src="${ENTRY}"></script>`, 'text/html');
  if (path === '/offline.html') return response('offline', 'text/html');
  if (path.endsWith('.js')) return response('code', 'text/javascript');
  if (path.endsWith('.css')) return response('style', 'text/css');
  if (path.endsWith('.png')) return response('png', 'image/png');
  return response('page', 'text/html');
};

test('service worker: the app start is stored at install, and only from one matching release', async () => {
  const worker = loadWorker(site);
  await worker.lifecycle('install');
  assert.deepEqual(worker.stored('greenfarm-shell-r2').sort(), [...SHELL].sort());

  // The start page from another release (deployment mid-install): nothing is stored, the install is retried later.
  const mismatched = loadWorker((url) => (url.endsWith('/index.html') ? response('<script src="/assets/index-NEW.js"></script>', 'text/html') : site(url)));
  await assert.rejects(mismatched.lifecycle('install'));
  assert.deepEqual(mismatched.stored('greenfarm-shell-r2'), []);
});

test('service worker: API calls, changes, other sites and live files never go through storage', async () => {
  const worker = loadWorker(site);
  await worker.lifecycle('install');
  for (const path of ['/api/auth/me', '/api/orders', '/api/admin/orders', '/api/cart', '/api/notifications', '/api/auth/login', '/api/health',
    '/manifest.webmanifest', '/sw.js', '/sitemap.xml', '/robots.txt']) {
    assert.equal((await worker.request(path)).handled, false, path);
  }
  // Navigating straight to an API address isn't answered from storage either.
  assert.equal((await worker.request('/api/auth/me', { mode: 'navigate' })).handled, false);
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    assert.equal((await worker.request('/api/orders', { method })).handled, false, method);
    assert.equal((await worker.request(ENTRY, { method })).handled, false, `${method} on a file`);
  }
  assert.equal((await worker.request('https://res.cloudinary.com/demo/image/upload/milk.jpg')).handled, false);
  assert.equal((await worker.request('https://tile.openstreetmap.org/1/1/1.png')).handled, false);
  assert.equal((await worker.request('/content/hero.mp4', { headers: { range: 'bytes=0-' } })).handled, false);
  // Nothing under /api/ was stored anywhere.
  for (const store of worker.stores.values()) assert.ok([...store.keys()].every((url) => !url.includes('/api/')));
});

test('service worker: built files are kept, but never an HTML page or a no-store answer in their place', async () => {
  const worker = loadWorker((url) => {
    if (url.endsWith('/assets/missing.js')) return response('<!doctype html>', 'text/html');
    if (url.endsWith('/assets/private.js')) return response('code', 'text/javascript', { 'cache-control': 'no-store' });
    if (url.endsWith('/assets/broken.js')) return response('error', 'text/plain', {}, 500);
    return site(url);
  });
  await worker.lifecycle('install');

  const first = await worker.request('/assets/Page-123.js');
  assert.ok(first.handled && first.ok);
  assert.deepEqual(worker.stored('greenfarm-assets'), ['/assets/Page-123.js']);
  const before = worker.requested.length;
  await worker.request('/assets/Page-123.js');
  assert.equal(worker.requested.length, before, 'the second load comes from storage');

  for (const path of ['/assets/missing.js', '/assets/private.js', '/assets/broken.js']) await worker.request(path);
  assert.deepEqual(worker.stored('greenfarm-assets'), ['/assets/Page-123.js']);
});

test('service worker: pages come from the network; offline, the stored start page opens instead', async () => {
  let online = true;
  const worker = loadWorker((url) => {
    if (!online) throw new TypeError('Failed to fetch');
    return url.endsWith('/my-orders') ? response('<p>fresh page</p>', 'text/html', { 'cache-control': 'no-cache' }) : site(url);
  });
  await worker.lifecycle('install');
  const page = await worker.request('/my-orders', { mode: 'navigate' });
  assert.ok(page.handled && page.ok);
  assert.equal(await page.value.text(), '<p>fresh page</p>');
  // Pages fetched from the network are never stored (they may differ per visitor).
  assert.ok(Array.from(worker.stores.values()).every((store) => !Array.from(store.keys()).some((url) => url.endsWith('/my-orders'))));

  online = false;
  const offline = await worker.request('/my-orders', { mode: 'navigate' });
  assert.ok(offline.handled && offline.ok);
  assert.match(await offline.value.text(), /index-abc\.js/);

  // Without a stored start page, the offline page is shown; without either, the browser's own error.
  worker.stores.get('greenfarm-shell-r2')!.delete(`${ORIGIN}/index.html`);
  const fallback = await worker.request('/products', { mode: 'navigate' });
  assert.ok(fallback.handled && fallback.ok);
  assert.equal(await fallback.value.text(), 'offline');
  worker.stores.clear();
  const nothing = await worker.request('/products', { mode: 'navigate' });
  assert.ok(nothing.handled && !nothing.ok);
});

test('service worker: a new release removes old start pages and never touches other caches', async () => {
  const worker = loadWorker(site, ['greenfarm-shell-r1', 'greenfarm-assets', 'greenfarm-media', 'greenfarm-old-format', 'another-app']);
  await worker.lifecycle('install');
  await worker.lifecycle('activate');
  assert.deepEqual([...worker.stores.keys()].sort(), ['another-app', 'greenfarm-assets', 'greenfarm-media', 'greenfarm-shell-r2']);
});

test('service worker: public pictures are reused, refreshed in the background and limited in number', async () => {
  let version = 1;
  const worker = loadWorker((url) => (url.includes('/content/') ? response(`picture ${version}`, 'image/jpeg') : site(url)));
  await worker.lifecycle('install');
  await worker.request('/content/hero.jpg');
  version = 2;
  const reused = await worker.request('/content/hero.jpg');
  assert.ok(reused.handled && reused.ok);
  assert.equal(await reused.value.text(), 'picture 1', 'the stored copy shows straight away');
  const refreshed = await worker.request('/content/hero.jpg');
  assert.ok(refreshed.handled && refreshed.ok);
  assert.equal(await refreshed.value.text(), 'picture 2', 'and was refreshed in the background');

  for (let index = 0; index < 70; index++) await worker.request(`/content/photo-${index}.jpg`);
  assert.equal(worker.stored('greenfarm-media').length, 60);
  assert.ok(!worker.stored('greenfarm-media').includes('/content/hero.jpg'), 'the oldest pictures go first');
});
