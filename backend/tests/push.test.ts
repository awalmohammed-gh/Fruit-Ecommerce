/**
 * Web push (controllers/pushController.ts, services/pushDelivery.ts): the addresses that turn it on and off for a
 * browser, who receives which notice, and what happens when a push service refuses. A stand-in push service records
 * what would be sent; nothing leaves the machine. Keys are generated for this run.
 */
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createECDH, randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { generateVAPIDKeys } from 'web-push';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import Category from '../models/Category.js';
import Order from '../models/Order.js';
import PushSubscription from '../models/PushSubscription.js';
import User from '../models/User.js';
import AdminSettings from '../models/AdminSettings.js';
import { createNotification, notifyVendor } from '../services/notifications.js';
import { transaction } from '../services/orders.js';
import { usePush } from '../services/pushConfig.js';
import { lockScreenSafe, payloadOf, pushIdle, usePushSender, type PushPayload } from '../services/pushDelivery.js';
import { browser } from './agent.js';
import { becomePartner, header } from './partners.js';

type Agent = ReturnType<typeof browser>;
const adminLogin = { email: 'owner@greenfarm.test', password: 'Static-admin-pass' };
const password = 'Test-password-123';
const keys = generateVAPIDKeys();
const push = { ...keys, subject: 'mailto:info@greenfarm.test' };
const CHROME_ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Mobile Safari/537.36';
let app: ReturnType<typeof createApp>;
let database: MongoMemoryReplSet;
let admin: Agent, ama: Agent, kofi: Agent;
let product: string, addressId: string, amaId: string;

// ---------- The stand-in push service ----------
interface Sent { endpoint: string; payload: PushPayload; options: { TTL?: number; urgency?: string; topic?: string } }
let sent: Sent[] = [];
/** Status codes the service answers for an endpoint, one per attempt; then it accepts. */
const refusals = new Map<string, number[]>();
const attempts: string[] = [];
usePushSender(async (subscription, payload, options) => {
  attempts.push(subscription.endpoint);
  const status = refusals.get(subscription.endpoint)?.shift();
  if (status) throw Object.assign(new Error('refused'), { statusCode: status });
  sent.push({ endpoint: subscription.endpoint, payload: JSON.parse(payload), options });
});

let next = 0;
/** A browser subscription as PushManager makes one: a Chrome endpoint and real-format keys. */
function subscription(host = 'fcm.googleapis.com') {
  const pair = createECDH('prime256v1'); pair.generateKeys();
  return { endpoint: `https://${host}/fcm/send/device-${next++}-${randomBytes(6).toString('hex')}`, keys: { p256dh: pair.getPublicKey().toString('base64url'), auth: randomBytes(16).toString('base64url') } };
}
const base = { customer: '/api/notifications/push', admin: '/api/admin/notifications/push', partner: '/api/delivery/notifications/push' };
const subscribe = (agent: Agent, device = subscription(), root = base.customer, extra: object = {}) =>
  agent.post(`${root}/subscribe`).set(header).set('User-Agent', CHROME_ANDROID).send({ subscription: device, ...extra });
/** Lets sessions end and background pushes finish. */
const settle = async () => { await new Promise((resolve) => setTimeout(resolve, 40)); await pushIdle(); };
const to = (device: { endpoint: string }) => sent.filter((item) => item.endpoint === device.endpoint);

before(async () => {
  app = createApp({ jwtSecret: randomBytes(48).toString('hex'), authLimit: 1000, secureCookies: false, sameSite: 'lax', admin: adminLogin, origins: ['https://shop.greenfarm.test'], push });
  [admin, ama, kofi] = [browser(app), browser(app), browser(app)];
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('greenfarm_push_test'));
  await PushSubscription.createIndexes();
  await Category.create({ name: 'Fruit', slug: 'fruit' });
  await admin.post('/api/auth/admin/login').set(header).send(adminLogin).expect(200);
  product = (await admin.post('/api/products').set(header).send({ description: 'Fresh', image: 'https://example.com/item.png', unit: '1kg',
    category: 'fruit', isOrganic: false, name: 'Mango', price: 20, stock: 5000 }).expect(201)).body.product._id;
  amaId = (await ama.post('/api/auth/register').set(header).send({ fullName: 'Ama Owusu', email: 'ama-push@example.com', phone: '0241234567', password }).expect(201)).body.user._id;
  await kofi.post('/api/auth/register').set(header).send({ fullName: 'Kofi Mensah', email: 'kofi-push@example.com', password }).expect(201);
  addressId = (await ama.post('/api/addresses').set(header).send({ label: 'Home', fullName: 'Ama Owusu', phone: '0241234567', addressLine1: '4 Oxford Street', city: 'Accra', region: 'Greater Accra' }).expect(201)).body.addresses[0]._id;
});
beforeEach(async () => { await settle(); sent = []; attempts.length = 0; refusals.clear(); await PushSubscription.deleteMany({}); });
after(async () => { usePushSender(null); usePush(null); await mongoose.disconnect(); await database?.stop(); });

// Ama may have at most 3 unconfirmed orders (the order rules); earlier ones are cleared, they aren't what's tested.
const place = async () => { await Order.deleteMany({ status: 'Order Placed' }); return placeOne(); };
const placeOne = async () => (await ama.post('/api/orders').set(header).send({ addressId, paymentMethod: 'cash', items: [{ productId: product, quantity: 1 }] }).expect((response) => assert.equal(response.status, 201, JSON.stringify(response.body)))).body.order;

// ---------- Turning it on and off ----------

test('signed-out browsers can do nothing; with push off, the bell still works and subscribing says so', async () => {
  for (const root of Object.values(base)) {
    await browser(app).post(`${root}/status`).set(header).send({}).expect(401);
    await browser(app).post(`${root}/subscribe`).set(header).send({ subscription: subscription() }).expect(401);
  }
  usePush(null);
  try {
    const status = (await ama.post(`${base.customer}/status`).set(header).send({}).expect(200)).body;
    assert.deepEqual([status.available, status.publicKey, status.subscribed], [false, null, false]);
    await subscribe(ama).expect(503);
    await ama.get('/api/notifications').expect(200);
  } finally { usePush(push); }
});

test('a browser subscribes once per account: validated, labelled, never returned', async () => {
  const phone = subscription();
  for (const [bad, why] of [
    [{ ...phone, endpoint: phone.endpoint.replace('https:', 'http:') }, 'not HTTPS'],
    [{ ...phone, endpoint: 'https://attacker.example/fcm/send/x' }, 'not a push service: the server would call any site'],
    [{ ...phone, endpoint: 'https://fcm.googleapis.com:8443/fcm/send/x' }, 'another port'],
    [{ ...phone, endpoint: 'https://user:pw@fcm.googleapis.com/fcm/send/x' }, 'credentials in the address'],
    [{ ...phone, keys: { ...phone.keys, p256dh: randomBytes(65).toString('base64url') } }, 'not an EC point'],
    [{ ...phone, keys: { ...phone.keys, auth: randomBytes(8).toString('base64url') } }, 'auth too short'],
    [{ endpoint: phone.endpoint }, 'no keys'],
  ] as const) await subscribe(ama, bad as typeof phone).expect(400).then((response) => assert.ok(response.body.message, why));

  const created = (await subscribe(ama, phone).expect(201)).body;
  assert.equal(created.device, 'Chrome on Android');
  assert.equal(JSON.stringify(created).includes(phone.keys.auth), false, 'keys are never sent back');
  await subscribe(ama, phone).expect(200);
  assert.equal(await PushSubscription.countDocuments({ endpoint: phone.endpoint }), 1, 'the same browser twice is one record');
  const status = (await ama.post(`${base.customer}/status`).set(header).send({ endpoint: phone.endpoint }).expect(200)).body;
  assert.equal(status.subscribed, true);
  assert.equal(status.publicKey, keys.publicKey, 'the public key, for the browser');
  assert.equal(JSON.stringify(status).includes(keys.privateKey), false, 'never the private key');
  assert.deepEqual(status.categories.map((choice: { key: string }) => choice.key), ['orders', 'account', 'news', 'promotions', 'followed-stores', 'seller-orders', 'seller-stock', 'seller-listings', 'seller-money', 'seller-promotions']);
  assert.equal(status.categories.find((choice: { key: string }) => choice.key === 'promotions').on, false, 'offers are off until the device says yes');
  assert.equal((await ama.post(`${base.customer}/status`).set(header).send({ endpoint: subscription().endpoint }).expect(200)).body.subscribed, false);

  // Each device separately; at most ten kept, newest first.
  const laptop = subscription('wns2-par02p.notify.windows.com');
  await subscribe(ama, laptop).expect(201);
  assert.equal(await PushSubscription.countDocuments({ accountId: amaId }), 2);
  for (let index = 0; index < 10; index += 1) await subscribe(ama).expect(201);
  assert.equal(await PushSubscription.countDocuments({ accountId: amaId }), 10);
  assert.equal(await PushSubscription.countDocuments({ endpoint: phone.endpoint }), 0, 'the oldest went');
});

test("nobody can change or remove another account's device; a new person on a browser takes it over with fresh choices", async () => {
  const phone = subscription();
  await subscribe(ama, phone).expect(201);
  await ama.patch(`${base.customer}/preferences`).set(header).send({ endpoint: phone.endpoint, choices: { orders: false, promotions: true } }).expect(200);
  await kofi.patch(`${base.customer}/preferences`).set(header).send({ endpoint: phone.endpoint, choices: { orders: true } }).expect(404);
  await kofi.post(`${base.customer}/unsubscribe`).set(header).send({ endpoint: phone.endpoint }).expect(200);
  await kofi.post(`${base.customer}/test`).set(header).send({ endpoint: phone.endpoint }).expect(404);
  const kept = await PushSubscription.findOne({ endpoint: phone.endpoint }).lean();
  assert.deepEqual([kept?.accountId, kept?.off, kept?.promotions], [amaId, ['orders'], true], "Ama's device and choices are untouched");
  assert.equal((await kofi.post(`${base.customer}/status`).set(header).send({ endpoint: phone.endpoint }).expect(200)).body.subscribed, false, "and Kofi can't see it");

  await subscribe(kofi, phone).expect(200);
  const taken = await PushSubscription.findOne({ endpoint: phone.endpoint }).lean();
  assert.notEqual(taken?.accountId, amaId, 'Kofi signed in on that browser and turned notifications on: it is his now');
  assert.deepEqual([taken?.off, taken?.promotions], [[], false], "with his own fresh choices, not Ama's");
  await place();
  await settle();
  assert.equal(to(phone).length, 0, "Ama's order notices no longer reach that browser");

  // One browser, several kinds of account: a rider account there is separate from the customer one.
  const rider = browser(app);
  await becomePartner(admin, rider, 'kwame-push@example.com', 'Kwame Rider');
  await subscribe(rider, phone, base.partner).expect(201);
  assert.equal(await PushSubscription.countDocuments({ endpoint: phone.endpoint }), 2);
  await ama.patch(`${base.customer}/preferences`).set(header).send({ endpoint: phone.endpoint, choices: { nonsense: true } }).expect(404);
  await kofi.patch(`${base.customer}/preferences`).set(header).send({ endpoint: phone.endpoint, choices: { nonsense: true } }).expect(400);
  await kofi.patch(`${base.customer}/preferences`).set(header).send({ endpoint: phone.endpoint, choices: { deliveries: false } }).expect(400);
  await Order.deleteMany({});
});

// ---------- Who gets what ----------

test("a customer's order notices reach each of their devices once saved, short and safe", async () => {
  const [phone, laptop] = [subscription(), subscription('updates.push.services.mozilla.com')];
  await subscribe(ama, phone).expect(201);
  await subscribe(ama, laptop).expect(201);
  const order = await place();
  await settle();
  for (const device of [phone, laptop]) {
    const [message, ...more] = to(device);
    assert.equal(more.length, 0, 'one message per device');
    assert.deepEqual([message?.payload.title, message?.payload.type, message?.payload.link], ['Order received', 'order', `/my-orders/${order._id}`]);
    assert.ok(message!.payload.body.includes(String(order.number)));
    assert.equal(message!.options.urgency, 'normal');
  }
  assert.equal((await ama.get('/api/notifications').expect(200)).body.notifications.filter((notice: { link: string }) => notice.link === `/my-orders/${order._id}`).length, 1,
    'one notice in the bell, however many devices');

  // The customer's own bell switch for order updates stops the push too.
  await User.updateOne({ _id: amaId }, { $set: { 'preferences.notifications.order': false } });
  sent = [];
  await place();
  await settle();
  assert.equal(sent.length, 0);
  await User.updateOne({ _id: amaId }, { $set: { 'preferences.notifications.order': true } });

  // So does turning the category off on one device: the other still gets it.
  await ama.patch(`${base.customer}/preferences`).set(header).send({ endpoint: phone.endpoint, choices: { orders: false } }).expect(200);
  await place();
  await settle();
  assert.deepEqual([to(phone).length, to(laptop).length], [0, 1]);

  // Removed: nothing more.
  await ama.post(`${base.customer}/unsubscribe`).set(header).send({ endpoint: laptop.endpoint }).expect(200);
  sent = [];
  await place();
  await settle();
  assert.equal(sent.length, 0);
  await Order.deleteMany({});
});

test('a notice whose change is rolled back is never pushed', async () => {
  const phone = subscription();
  await subscribe(ama, phone).expect(201);
  await assert.rejects(transaction(async (session) => {
    await createNotification({ audience: 'individual', recipient: amaId, recipientAccount: 'customer', type: 'order', title: 'Never saved', message: 'Rolled back' }, session);
    throw new Error('the order failed');
  }), /the order failed/);
  await createNotification({ audience: 'individual', recipient: amaId, recipientAccount: 'customer', type: 'account', title: 'Saved on its own', message: 'No session' });
  await settle();
  assert.deepEqual(to(phone).map((item) => item.payload.title), ['Saved on its own']);
});

test("seller notices reach the business's members who hold the permission, and no other business", async () => {
  const [owner, packer, cataloguer, outsider] = [browser(app), browser(app), browser(app), browser(app)];
  const ids: string[] = [];
  for (const [agent, name] of [[owner, 'owner'], [packer, 'packer'], [cataloguer, 'cataloguer'], [outsider, 'outsider']] as const)
    ids.push((await agent.post('/api/auth/register').set(header).send({ fullName: `Seller ${name}`, email: `${name}-push@example.test`, password }).expect(201)).body.user._id);
  const provision = async (slug: string) => {
    const vendor = (await admin.post('/api/admin/vendors').set(header).send({ name: slug, slug }).expect(201)).body.vendor;
    await admin.patch(`/api/admin/vendors/${vendor._id}/status`).set(header).send({ status: 'approved' }).expect(200);
    return vendor;
  };
  const [farm, other] = [await provision('push-farm'), await provision('push-other')];
  await admin.put(`/api/admin/vendors/${farm._id}/members/${ids[0]}`).set(header).send({ active: true, role: 'manager' }).expect(200);
  await admin.put(`/api/admin/vendors/${farm._id}/members/${ids[1]}`).set(header).send({ active: true, role: 'fulfilment' }).expect(200);
  await admin.put(`/api/admin/vendors/${farm._id}/members/${ids[2]}`).set(header).send({ active: true, role: 'catalog' }).expect(200);
  await admin.put(`/api/admin/vendors/${other._id}/members/${ids[3]}`).set(header).send({ active: true, role: 'manager' }).expect(200);
  const devices = [subscription(), subscription(), subscription(), subscription()];
  for (const [index, agent] of [owner, packer, cataloguer, outsider].entries()) await subscribe(agent, devices[index]).expect(201);

  await transaction((session) => notifyVendor(new mongoose.Types.ObjectId(farm._id), { title: 'New order', message: 'Order #1234: 2 items to confirm and pack.', type: 'vendor-order', permission: 'orders:read', page: 'orders' }, session));
  await settle();
  assert.deepEqual(devices.map((device) => to(device).length), [1, 1, 0, 0], 'manager and packer (orders:read); not the catalogue member, not another business');
  assert.equal(to(devices[0]!)[0]!.payload.link, '/seller/push-farm/orders');
  assert.equal(to(devices[0]!)[0]!.options.urgency, 'high');

  // A member who turned seller stock off on this device doesn't get stock notices; the bell still has them.
  await owner.patch(`${base.customer}/preferences`).set(header).send({ endpoint: devices[0]!.endpoint, choices: { 'seller-stock': false } }).expect((response) => assert.equal(response.status, 200, JSON.stringify(response.body)));
  sent = [];
  await transaction((session) => notifyVendor(new mongoose.Types.ObjectId(farm._id), { title: 'Low stock', message: 'Mango is running low: 3 left.', type: 'vendor-stock', permission: 'catalog:read' }, session));
  await settle();
  assert.deepEqual(devices.map((device) => to(device).length), [0, 0, 1, 0]);
});

test('riders: only the rider a delivery is with now; the one it was taken from is told once and then nothing', async () => {
  const [yaw, efua] = [browser(app), browser(app)];
  const yawId = await becomePartner(admin, yaw, 'yaw-push@example.com', 'Yaw Rider');
  const efuaId = await becomePartner(admin, efua, 'efua-push@example.com', 'Efua Rider');
  const [yawPhone, efuaPhone] = [subscription(), subscription()];
  await subscribe(yaw, yawPhone, base.partner).expect(201);
  await subscribe(efua, efuaPhone, base.partner).expect(201);
  const order = await place();
  await admin.patch(`/api/admin/orders/${order._id}/status`).set(header).send({ status: 'Confirmed' }).expect(200);
  await admin.patch(`/api/admin/orders/${order._id}/partner`).set(header).send({ partnerId: yawId }).expect(200);
  await settle();
  assert.deepEqual(to(yawPhone).map((item) => item.payload.title), ['Delivery assigned']);
  assert.deepEqual([to(yawPhone)[0]!.options.urgency, to(yawPhone)[0]!.options.TTL], ['high', 4 * 3600], 'a delivery offer is urgent and stale after hours');
  assert.match(to(yawPhone)[0]!.payload.link, /^\/delivery-partner\/deliveries\//);

  sent = [];
  await admin.patch(`/api/admin/orders/${order._id}/partner`).set(header).send({ partnerId: efuaId, notes: 'Closer' }).expect(200);
  await settle();
  assert.deepEqual(to(efuaPhone).map((item) => item.payload.title), ['Delivery assigned']);
  assert.deepEqual(to(yawPhone).map((item) => item.payload.title), ['Delivery reassigned']);

  sent = [];
  await admin.patch(`/api/admin/orders/${order._id}/status`).set(header).send({ status: 'Cancelled', reason: 'Customer asked' }).expect((response) => assert.ok(response.status < 300, JSON.stringify(response.body)));
  await settle();
  assert.deepEqual(to(efuaPhone).map((item) => item.payload.title), ['Delivery cancelled'], 'the current rider');
  assert.equal(to(yawPhone).length, 0, 'never the previous one');
  await Order.deleteMany({});
});

test("the super admin's devices get admin notices, following the admin's own alert switches", async () => {
  const laptop = subscription('wns2-par02p.notify.windows.com');
  await subscribe(admin, laptop, base.admin).expect(201);
  const status = (await admin.post(`${base.admin}/status`).set(header).send({ endpoint: laptop.endpoint }).expect(200)).body;
  assert.ok(status.categories.some((choice: { key: string }) => choice.key === 'applications'));
  await becomePartner(admin, browser(app), 'kojo-push@example.com', 'Kojo Rider');
  await place();
  await settle();
  const titles = to(laptop).map((item) => item.payload.type);
  assert.ok(titles.includes('delivery-application'), `a rider application: ${titles}`);
  assert.ok(titles.includes('new-order'), 'a new order');

  await AdminSettings.updateMany({ managed: { $exists: false } }, { $set: { 'preferences.notifications.newOrders': false } });
  sent = [];
  await place();
  await settle();
  assert.equal(to(laptop).filter((item) => item.payload.type === 'new-order').length, 0, 'new orders switched off in the admin preferences');
  await AdminSettings.updateMany({ managed: { $exists: false } }, { $unset: { 'preferences.notifications.newOrders': '' } });
  await Order.deleteMany({});
});

test('broadcasts: offers only to devices that said yes; announcements to customer devices', async () => {
  const [yes, no] = [subscription(), subscription()];
  await subscribe(ama, yes, base.customer, { choices: { promotions: true } }).expect(201);
  await subscribe(kofi, no).expect(201);
  const rider = browser(app);
  await becomePartner(admin, rider, 'esi-push@example.com', 'Esi Rider');
  const riderPhone = subscription();
  await subscribe(rider, riderPhone, base.partner).expect(201);
  await admin.post('/api/admin/notifications/broadcast').set(header).send({ audience: 'customers', type: 'promotion', title: 'Mango week', message: 'Mangoes are 10% off.', link: '/products' }).expect(201);
  await settle();
  assert.deepEqual([to(yes).length, to(no).length, to(riderPhone).length], [1, 0, 0]);
  sent = [];
  await admin.post('/api/admin/notifications/broadcast').set(header).send({ audience: 'customers', type: 'system', title: 'Closed on Sunday', message: 'No deliveries on Sunday.', link: '' }).expect(201);
  await settle();
  assert.deepEqual([to(yes).length, to(no).length, to(riderPhone).length], [1, 1, 0], 'customers, not riders');
});

// ---------- When the push service refuses ----------

test('a device the push service reports gone is removed alone; a busy service is tried once more; repeated failures are recorded', async () => {
  const [gone, busy, broken, fine] = [subscription(), subscription(), subscription(), subscription()];
  for (const device of [gone, busy, broken, fine]) await subscribe(ama, device).expect(201);
  refusals.set(gone.endpoint, [410]);
  refusals.set(busy.endpoint, [503]);
  refusals.set(broken.endpoint, [500, 500]);
  await place();
  await settle();
  assert.equal(await PushSubscription.countDocuments({ endpoint: gone.endpoint }), 0, 'gone: deleted');
  assert.equal(to(busy).length, 1, 'busy once: delivered on the second try');
  assert.equal(attempts.filter((endpoint) => endpoint === busy.endpoint).length, 2);
  assert.equal(to(broken).length, 0);
  const record = await PushSubscription.findOne({ endpoint: broken.endpoint }).lean();
  assert.deepEqual([record?.failures, !!record?.lastFailureAt], [1, true], 'kept, with the failure recorded');
  assert.equal(to(fine).length, 1, "one device's trouble never stops the others");
  assert.ok((await PushSubscription.findOne({ endpoint: fine.endpoint }).lean())?.lastSuccessAt);
  assert.equal(await PushSubscription.countDocuments({ accountId: amaId }), 3);

  // The order itself was never affected.
  assert.equal(await Order.countDocuments({}), 1);
  await Order.deleteMany({});
});

test('the test button sends to this device only, and says when the subscription has expired', async () => {
  const [phone, laptop] = [subscription(), subscription()];
  await subscribe(ama, phone).expect(201);
  await subscribe(ama, laptop).expect(201);
  assert.match((await ama.post(`${base.customer}/test`).set(header).send({ endpoint: phone.endpoint }).expect(200)).body.message, /sent/);
  assert.deepEqual([to(phone).length, to(laptop).length], [1, 0]);
  refusals.set(laptop.endpoint, [404]);
  await ama.post(`${base.customer}/test`).set(header).send({ endpoint: laptop.endpoint }).expect(410);
  assert.equal(await PushSubscription.countDocuments({ endpoint: laptop.endpoint }), 0);
});

test('what reaches a lock screen: no payment references, phone numbers, codes, amounts or outside links', () => {
  assert.equal(lockScreenSafe('A mobile money payment (Paystack reference T123456) arrived for order #9F2A.'), 'A mobile money payment arrived for order #9F2A.');
  assert.equal(lockScreenSafe('Kwame (0241234567) will collect it. Check the pickup code before handing it over.'), 'Kwame (…) will collect it. Check the pickup code before handing it over.');
  assert.equal(lockScreenSafe('Your code: 482913 expires soon'), 'Your expires soon');
  const notice = { _id: new mongoose.Types.ObjectId(), title: 'Cash recorded', message: 'GreenFarm recorded GH₵120.00 from you (reference HX-99).', link: '//evil.example/x' };
  const payment = payloadOf({ ...notice, type: 'payment' });
  assert.equal(payment.body, 'A payment update is waiting for you in GreenFarm.', 'payments: a general line');
  assert.equal(payment.link, '/', 'only pages on this site');
  assert.equal(payloadOf({ ...notice, type: 'vendor-money', link: '/seller/x/earnings' }).body, 'A payout update is waiting for you in GreenFarm.');
  const long = payloadOf({ ...notice, type: 'order', message: 'x'.repeat(500), link: '/my-orders/1' });
  assert.ok(long.body.length <= 160 && long.link === '/my-orders/1');
  assert.deepEqual(Object.keys(long).sort(), ['body', 'id', 'link', 'title', 'type'], 'nothing else is sent');
});
