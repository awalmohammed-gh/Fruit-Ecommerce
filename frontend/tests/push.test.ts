/**
 * Web push in the browser: which devices can receive it (src/pwa/pushSupport.ts), the key handling, the memory of which
 * accounts use it (src/pwa/pushMemory.ts), live screens checking at once when a push arrives (src/utils/liveChanges.ts),
 * and the service worker's push, click and renewal handlers (pwa/service-worker.js), run in a sandbox.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createECDH } from 'node:crypto';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { chooseKey, keyBytes, keyText, PushError, pushSupport, type PushEnvironment } from '../src/pwa/pushSupport.ts';
import { ChangeWatcher, type ChangeMarks, type WatchClock } from '../src/utils/liveChanges.ts';

const UA = {
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
  iphoneOld: 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.2 Mobile/15E148 Safari/604.1',
  ipadDesktopMode: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15',
  androidChrome: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Mobile Safari/537.36',
  windowsEdge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36 Edg/122.0.0.0',
};
const device = (values: Partial<PushEnvironment>): PushEnvironment => ({ userAgent: UA.androidChrome, maxTouchPoints: 5, installed: false, secure: true, production: true,
  serviceWorker: true, pushManager: true, notifications: true, ...values });

test('which devices can turn push on, and what the others are told', () => {
  assert.equal(pushSupport(device({})), 'supported', 'Android Chrome, in the browser');
  assert.equal(pushSupport(device({ userAgent: UA.windowsEdge, maxTouchPoints: 0 })), 'supported', 'Edge on Windows');
  assert.equal(pushSupport(device({ userAgent: UA.iphone, pushManager: false })), 'ios-home-screen', 'iPhone Safari: add to the Home Screen first');
  assert.equal(pushSupport(device({ userAgent: UA.ipadDesktopMode, pushManager: false })), 'ios-home-screen', 'an iPad that says it is a Mac');
  assert.equal(pushSupport(device({ userAgent: UA.iphone, installed: true })), 'supported', 'the Home Screen app on iOS 17');
  assert.equal(pushSupport(device({ userAgent: UA.iphoneOld, installed: true })), 'ios-update', 'iOS 16.2: too old even installed');
  assert.equal(pushSupport(device({ production: false })), 'not-live', 'the development preview has no service worker');
  assert.equal(pushSupport(device({ secure: false })), 'insecure');
  assert.equal(pushSupport(device({ pushManager: false })), 'unsupported');
  assert.equal(pushSupport(device({ notifications: false })), 'unsupported');
});

test("the public key in PushManager's form, and which key to use", () => {
  const pair = createECDH('prime256v1'); pair.generateKeys();
  const key = pair.getPublicKey().toString('base64url');
  const bytes = keyBytes(key);
  assert.equal(bytes.length, 65);
  assert.equal(bytes[0], 4);
  assert.deepEqual(Buffer.from(bytes), pair.getPublicKey());
  assert.equal(keyText(bytes.buffer), key, 'back to text, to compare with the key a subscription was made with');
  assert.equal(keyText(null), '');

  assert.equal(chooseKey(key, key), key, 'the built-in key matches the server');
  assert.equal(chooseKey(` ${key}\n`, key), key);
  assert.equal(chooseKey(undefined, key), key, "no built-in key: the server's");
  assert.equal(chooseKey(key, null), key);
  assert.throws(() => chooseKey(key, 'BOther'), (error: unknown) => error instanceof PushError && error.code === 'key-mismatch', 'different keys: every message would be refused');
  assert.throws(() => chooseKey('', null), (error: unknown) => error instanceof PushError && error.code === 'unavailable');
});

test('the memory of which accounts use push here: nothing private, and broken storage is harmless', async () => {
  const store = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); }, removeItem: (key: string) => { store.delete(key); },
  };
  const { pushMemory, pushRemembered, savePushMemory } = await import('../src/pwa/pushMemory.ts');
  assert.deepEqual(pushMemory(), { accounts: [], endpoint: '', checkedAt: 0 });
  savePushMemory({ accounts: ['customer', 'partner'], endpoint: 'https://fcm.googleapis.com/fcm/send/x', checkedAt: 5 });
  assert.equal(pushRemembered('partner'), true);
  assert.equal(pushRemembered('admin'), false);
  assert.deepEqual(Object.keys(JSON.parse(store.get('greenfarm-push')!)).sort(), ['accounts', 'checkedAt', 'endpoint'], 'only these');
  store.set('greenfarm-push', JSON.stringify({ accounts: ['customer', 'root', 7], endpoint: 3 }));
  assert.deepEqual(pushMemory(), { accounts: ['customer'], endpoint: '', checkedAt: 0 }, 'anything odd is ignored');
  store.set('greenfarm-push', '{not json');
  assert.equal(pushRemembered(), false);
  savePushMemory({ accounts: [], endpoint: '', checkedAt: 0 });
  assert.equal(store.has('greenfarm-push'), false, 'no account left: nothing kept');
  delete (globalThis as { localStorage?: unknown }).localStorage;
  assert.equal(pushRemembered(), false, 'storage blocked: treated as never turned on');
});

test('a push arriving while a live screen is open makes it check at once', async () => {
  let pushed: (() => void) | null = null;
  const clock: WatchClock = { now: () => 0, visible: () => true, every: () => () => undefined, onVisible: () => () => undefined,
    onPush: (run) => { pushed = run; return () => { pushed = null; }; } };
  let marks: ChangeMarks = { orders: '1' }, asked = 0, told = 0;
  const watcher = new ChangeWatcher(async () => { asked += 1; return marks; }, clock);
  const stop = watcher.subscribe('orders', () => { told += 1; });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(asked, 1);
  marks = { orders: '2' };
  pushed!();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual([asked, told], [2, 1], 'checked straight away, and the screen reloaded');
  stop();
  assert.equal(pushed, null, 'stops listening with the screen');
});

// ---------- The service worker ----------

const ORIGIN = 'https://greenfarm.test';
/** Objects made inside the sandbox have its own prototypes: compare their content. */
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));
function loadWorker(windows: { url: string; navigates?: boolean }[] = []) {
  const handlers = new Map<string, (event: unknown) => void>();
  const shown: { title: string; options: Record<string, unknown> }[] = [], posted: { url: string; message: unknown }[] = [], focused: string[] = [], opened: string[] = [], navigated: string[] = [], resubscribed: unknown[] = [];
  const clients = windows.map((window) => ({
    url: new URL(window.url, ORIGIN).href,
    postMessage: (message: unknown) => posted.push({ url: window.url, message }),
    focus: async () => { focused.push(window.url); },
    navigate: async (target: string) => { if (window.navigates === false) throw new Error('not controlled'); navigated.push(target); return {}; },
  }));
  const self = {
    location: new URL(`${ORIGIN}/sw.js`),
    registration: {
      navigationPreload: { enable: async () => {} },
      showNotification: async (title: string, options: Record<string, unknown>) => { shown.push({ title, options }); },
      pushManager: { subscribe: async (options: unknown) => { resubscribed.push(options); return {}; } },
    },
    clients: { claim: async () => {}, matchAll: async () => clients, openWindow: async (url: string) => { opened.push(url); } },
    skipWaiting: () => {},
    addEventListener: (type: string, handler: (event: unknown) => void) => handlers.set(type, handler),
  };
  const source = readFileSync(new URL('../pwa/service-worker.js', import.meta.url), 'utf8')
    .replace('__RELEASE__', '"r1"').replace('__SHELL__', '[]').replace('__ENTRY__', '"/assets/index.js"');
  vm.runInNewContext(source, { self, caches: {}, fetch: async () => new Response(''), URL, Request, Response, Headers, Date, Number, Promise, Error, String });
  const fire = async (type: string, event: Record<string, unknown>) => {
    const pending: Promise<unknown>[] = [];
    handlers.get(type)!({ ...event, waitUntil: (promise: Promise<unknown>) => pending.push(promise) });
    await Promise.all(pending);
  };
  const push = (data: unknown) => fire('push', { data: { json: () => (typeof data === 'string' ? JSON.parse(data) : data) } });
  const click = (link: unknown) => { const closed: boolean[] = []; return fire('notificationclick', { notification: { data: { link }, close: () => closed.push(true) } }).then(() => closed.length); };
  return { push, click, fire, shown, posted, focused, opened, navigated, resubscribed };
}

test('the worker shows each push as one notification and tells open tabs', async () => {
  const worker = loadWorker([{ url: '/my-orders' }, { url: '/products' }]);
  await worker.push({ id: 'n1', title: 'Rider assigned', body: 'Kofi will deliver your order #9F2A.', link: '/my-orders/abc', type: 'order' });
  assert.equal(worker.shown.length, 1);
  assert.equal(worker.shown[0]!.title, 'Rider assigned');
  assert.deepEqual([worker.shown[0]!.options.body, worker.shown[0]!.options.tag, worker.shown[0]!.options.icon], ['Kofi will deliver your order #9F2A.', 'n1', '/icons/pwa-192.png']);
  assert.deepEqual(plain(worker.shown[0]!.options.data), { link: '/my-orders/abc' });
  assert.equal(worker.posted.length, 2, 'both open tabs are told');
  assert.deepEqual(plain(worker.posted[0]!.message), { type: 'GREENFARM_PUSH', notice: { id: 'n1', type: 'order' } }, 'only the ID and type: no message text');

  for (const [link, expected] of [['//evil.example/x', '/'], ['https://evil.example/', '/'], ['javascript:alert(1)', '/'], ['/admin\\x', '/'], [42, '/'], ['/seller/farm/orders?x=1', '/seller/farm/orders?x=1']] as const) {
    await worker.push({ title: 'x', body: 'y', link });
    assert.deepEqual(plain(worker.shown.at(-1)!.options.data), { link: expected }, String(link));
  }
  await worker.fire('push', { data: { json: () => { throw new Error('not JSON'); } } });
  assert.equal(worker.shown.at(-1)!.title, 'GreenFarm', 'an unreadable message still shows a plain notification (browsers require one)');
  await worker.push({ title: 'T'.repeat(500), body: 'B'.repeat(500) });
  assert.deepEqual([worker.shown.at(-1)!.title.length, String(worker.shown.at(-1)!.options.body).length], [80, 200], 'cut to size');
});

test('clicking a notification opens the page in GreenFarm: an open tab first, never another site', async () => {
  const already = loadWorker([{ url: '/products' }, { url: '/my-orders/abc' }]);
  assert.equal(await already.click('/my-orders/abc'), 1, 'the notification closes');
  assert.deepEqual([already.focused, already.navigated, already.opened], [['/my-orders/abc'], [], []], 'the tab already on that page is brought forward');

  const other = loadWorker([{ url: '/products' }]);
  await other.click('/delivery-partner/deliveries/7');
  assert.deepEqual([other.focused, other.navigated], [['/products'], [`${ORIGIN}/delivery-partner/deliveries/7`]], 'another GreenFarm tab goes there (the page checks the sign-in)');

  const uncontrolled = loadWorker([{ url: '/products', navigates: false }]);
  await uncontrolled.click('/my-orders');
  assert.deepEqual(plain(uncontrolled.posted.at(-1)!.message), { type: 'GREENFARM_OPEN', link: '/my-orders' }, 'a tab the worker cannot steer is asked to go');

  const none = loadWorker();
  await none.click('https://evil.example/phish');
  assert.deepEqual(none.opened, [`${ORIGIN}/`], 'another site never opens: the home page does');
  await none.click('/my-orders/abc');
  assert.deepEqual(none.opened.at(-1), `${ORIGIN}/my-orders/abc`);
});

test('a subscription the browser renews is renewed with the same key', async () => {
  const worker = loadWorker();
  const key = new Uint8Array([4, 1, 2]).buffer;
  await worker.fire('pushsubscriptionchange', { oldSubscription: { options: { applicationServerKey: key } } });
  const [again] = worker.resubscribed as { userVisibleOnly: boolean; applicationServerKey: ArrayBuffer }[];
  assert.equal(worker.resubscribed.length, 1);
  assert.equal(again!.userVisibleOnly, true);
  assert.equal(again!.applicationServerKey, key, 'the same key');
  await worker.fire('pushsubscriptionchange', { oldSubscription: null });
  assert.equal(worker.resubscribed.length, 1, 'no old key: the app re-subscribes when it next opens');
});
