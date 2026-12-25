import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { dismissedRecently, DISMISS_DAYS, manualInstallWay, offeredWay } from '../src/pwa/install.ts';
import { launchScreenDelay } from '../src/pwa/launchScreen.ts';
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
  windowsEdge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36 Edg/122.0.0.0',
  androidFirefox: 'Mozilla/5.0 (Android 14; Mobile; rv:123.0) Gecko/123.0 Firefox/123.0',
  androidSamsung: 'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/24.0 Chrome/117.0.0.0 Mobile Safari/537.36',
};

test('each platform gets its own way to install', () => {
  assert.equal(manualInstallWay(UA.iphone, 5), 'ios');
  assert.equal(manualInstallWay(UA.iphoneChrome, 5), 'ios');
  // iPadOS reports a Mac; the touch screen gives it away.
  assert.equal(manualInstallWay(UA.ipadDesktopMode, 5), 'ios');
  assert.equal(manualInstallWay(UA.macSafari17, 0), 'mac-safari');
  // Without the browser's prompt (not sent yet, or not at all), Android browsers and Chromium on a computer
  // install from their menu or address bar.
  for (const agent of [UA.androidChrome, UA.androidFirefox, UA.androidSamsung]) assert.equal(manualInstallWay(agent, 5), 'menu', agent);
  assert.equal(manualInstallWay(UA.macChrome, 0), 'menu');
  assert.equal(manualInstallWay(UA.windowsEdge, 0), 'menu');
  // Add to Dock arrived in Safari 17; older Safari and Firefox on a computer can't install sites at all.
  assert.equal(manualInstallWay(UA.macSafari16, 0), 'unsupported');
  assert.equal(manualInstallWay(UA.windowsFirefox, 0), 'unsupported');
});

test('only dependable ways are offered unprompted; the footer button explains the rest', () => {
  assert.deepEqual(['prompt', 'ios', 'mac-safari'].map((way) => offeredWay(way as 'prompt')), [true, true, true]);
  assert.deepEqual(['menu', 'unsupported', null].map((way) => offeredWay(way as 'menu')), [false, false, false]);
});

// ---------- Launch screen ----------

test('launch screen: stays only until its animation ends, never holds back a slow start, skipped when warm', () => {
  // The app was ready 300 ms after launch: the screen stays the rest of its 800 ms.
  assert.equal(launchScreenDelay({ elapsed: 300, warm: false, reducedMotion: false }), 500);
  // Loading took longer than the animation: it leaves straight away (no extra wait on top).
  assert.equal(launchScreenDelay({ elapsed: 2400, warm: false, reducedMotion: false }), 0);
  // A reload in the same visit, or reduced motion: no minimum time.
  assert.equal(launchScreenDelay({ elapsed: 100, warm: true, reducedMotion: false }), 0);
  assert.equal(launchScreenDelay({ elapsed: 100, warm: false, reducedMotion: true }), 0);
});

test('launch screen: hidden in browser tabs, painted before scripts, and cannot get stuck', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const style = /<style>([\s\S]*?)<\/style>/.exec(html)?.[1] ?? '';
  // Hidden unless running as the installed app.
  assert.match(style, /#launch-screen \{ display: none; \}/);
  assert.match(style, /@media \(display-mode: standalone\)/);
  // Shown by inline markup and styles (no script needed), before the app's own root.
  assert.ok(html.indexOf('id="launch-screen"') < html.indexOf('id="root"'));
  // A failsafe hides it after 3 seconds even if the app's script never runs, and reduced motion stops the animation.
  assert.match(style, /animation: launch-out \.3s ease 3s forwards/);
  assert.match(style, /prefers-reduced-motion: reduce/);
  // The logo is a background picture, so a hidden launch screen downloads nothing.
  assert.ok(!/<img[^>]*pwa-192/.test(html));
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
  assert.equal(bottomBarRoute('/delivery-partner/earnings'), true);
  assert.equal(bottomBarRoute('/seller/hill-farm/overview'), true, "and the seller's bar");
  assert.equal(bottomBarRoute('/seller'), false);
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

function loadWorker(network: (url: string, request: Request | FakeRequest | string) => Response | Promise<Response>, existingCaches: string[] = [], clock = { now: Date.now() }) {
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
    return network(key(request), request);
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
  const FakeDate = class extends Date { static now() { return clock.now; } };
  vm.runInNewContext(source, { self, caches, fetch, URL, Request, Response, Headers, Date: FakeDate, Number, Promise, Error, String });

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
  // Customers' own photos on Cloudinary are never stored on the device.
  assert.equal((await worker.request('https://res.cloudinary.com/demo/image/upload/w_96/v1/greenfarm/avatars/me.jpg')).handled, false);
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

// ---------- Catalogue pictures on Cloudinary ----------

const PICTURE = 'https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,c_limit,w_400/v17/greenfarm/products/milk.jpg';
/** Cloudinary's answer to a CORS request (the worker asks with CORS so the answer can be checked and stored). */
// Its real headers: 'private' (each browser may get its own format, so CDNs mustn't share it), immutable, 30 days.
function cloudinary(body: string, headers: Record<string, string> = {}) {
  const result = new Response(body, { status: 200, headers: { 'content-type': 'image/webp', 'cache-control': 'private, no-transform, immutable, max-age=2592000', vary: 'Accept,User-Agent,Save-Data', ...headers } });
  Object.defineProperty(result, 'type', { value: 'cors' });
  return result;
}
const DAY = 24 * 60 * 60 * 1000;

test('catalogue pictures: stored once, then shown from the device, also offline', async () => {
  let online = true;
  const modes: string[] = [];
  const worker = loadWorker((url, request) => {
    if (!url.startsWith('https://res.cloudinary.com/')) return site(url);
    modes.push(typeof request === 'string' ? 'string' : request.mode);
    if (!online) throw new TypeError('Failed to fetch');
    return cloudinary('milk v1');
  });
  await worker.lifecycle('install');
  const first = await worker.request(PICTURE, { mode: 'no-cors', headers: { accept: 'image/avif,image/webp,*/*' } });
  assert.ok(first.handled && first.ok);
  assert.equal(await first.value.text(), 'milk v1');
  assert.deepEqual(modes, ['cors'], 'asked for with CORS, so the answer can be checked');
  assert.deepEqual(worker.stored('greenfarm-images'), [PICTURE]);

  online = false;
  const offline = await worker.request(PICTURE, { mode: 'no-cors' });
  assert.ok(offline.handled && offline.ok);
  assert.equal(await offline.value.text(), 'milk v1');
  assert.equal(modes.length, 1, 'no download while the stored copy is fresh');
  // Pictures in the store's other public folders are kept too; resized copies with a query string are left alone.
  for (const folder of ['content', 'favicon']) assert.equal((await worker.request(PICTURE.replace('products', folder))).handled, true, folder);
  assert.equal((await worker.request(`${PICTURE}?_a=1`)).handled, false);
});

test('catalogue pictures: downloaded again after 30 days, but an old copy still shows offline', async () => {
  const clock = { now: Date.UTC(2026, 11, 1) };
  let version = 1;
  let online = true;
  const worker = loadWorker((url) => {
    if (!url.startsWith('https://res.cloudinary.com/')) return site(url);
    if (!online) throw new TypeError('Failed to fetch');
    return cloudinary(`milk v${version}`);
  }, [], clock);
  await worker.lifecycle('install');
  await worker.request(PICTURE);
  version = 2;
  clock.now += 29 * DAY;
  const fresh = await worker.request(PICTURE);
  assert.ok(fresh.handled && fresh.ok);
  assert.equal(await fresh.value.text(), 'milk v1');
  clock.now += 2 * DAY;
  online = false;
  const old = await worker.request(PICTURE);
  assert.ok(old.handled && old.ok);
  assert.equal(await old.value.text(), 'milk v1', 'offline, the expired copy beats a broken picture');
  online = true;
  const renewed = await worker.request(PICTURE);
  assert.ok(renewed.handled && renewed.ok);
  assert.equal(await renewed.value.text(), 'milk v2');
});

test('catalogue pictures: never stored when refused, no-store or not a picture; limited in number', async () => {
  const worker = loadWorker((url, request) => {
    if (!url.startsWith('https://res.cloudinary.com/')) return site(url);
    // No CORS for this one: the browser's own request still shows it, but nothing is stored.
    if (url.includes('no-cors') && typeof request !== 'string' && request.mode === 'cors') throw new TypeError('CORS refused');
    if (url.includes('no-cors')) return response('opaque', 'image/jpeg');
    if (url.includes('no-store')) return cloudinary('secret', { 'cache-control': 'no-store' });
    if (url.includes('html')) return cloudinary('<html>', { 'content-type': 'text/html' });
    return cloudinary('picture');
  });
  await worker.lifecycle('install');
  for (const name of ['no-cors', 'no-store', 'html']) {
    // Pictures on a page are requested without CORS.
    const result = await worker.request(PICTURE.replace('milk', name), { mode: 'no-cors' });
    assert.ok(result.handled && result.ok, name);
  }
  assert.deepEqual(worker.stored('greenfarm-images'), []);

  for (let index = 0; index < 160; index++) await worker.request(PICTURE.replace('milk', `photo-${index}`));
  assert.equal(worker.stored('greenfarm-images').length, 150);
  assert.ok(!worker.stored('greenfarm-images').includes(PICTURE.replace('milk', 'photo-0')), 'the oldest pictures go first');
});
