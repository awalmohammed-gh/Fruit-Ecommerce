/** Integrates GreenFarm admin alerts, persisted preferences and stock events against MongoDB. */
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import Notification from '../models/Notification.js';
import NotificationReceipt from '../models/NotificationReceipt.js';
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import RateLimit from '../models/RateLimit.js';
import { createNotification, notifyAdmin } from '../services/notifications.js';
import { cancelUnconfirmedOrders } from '../services/orders.js';
import { browser } from './agent.js';
import { application, becomePartner, header } from './partners.js';

// Settings → Notifications Settings and Preferences: the five management notices, their switches and the low-stock limit.
const adminLogin = { email: 'alerts@greenfarm.test', password: 'Admin-alerts-password' };
const app = createApp({ jwtSecret: randomBytes(48).toString('hex'), admin: adminLogin, authLimit: 1000, loginLockout: 3, accountLockout: 50, secureCookies: false, sameSite: 'lax' });
const admin = browser(app), shopper = browser(app), kwame = browser(app), esi = browser(app);
let database: MongoMemoryReplSet;
let addressId: string, kwameId: string, esiId: string;
const ALL_ON = { newOrders: true, lowStock: true, deliveryApplications: true, failedDeliveries: true, systemAlerts: true };

interface Notice { _id: string; type: string; title: string; message: string; link: string }
const notices = async () => (await admin.get('/api/admin/notifications').expect(200)).body.notifications as Notice[];
const ofType = async (type: string) => (await notices()).filter((notice) => notice.type === type);
const product = async (name: string, stock: number) => String((await Product.create({
  vendorId: GREENFARM_VENDOR_ID, // Exercises the existing GreenFarm stock-alert flow.
  name, description: `Fresh ${name}`, price: 10, originalPrice: 12, stock, image: 'https://example.com/item.png', category: 'fruit', unit: 'kg',
}))._id);
// Places an order and confirms it straight away, so the shopper never reaches the unconfirmed-order limit.
async function order(items: { productId: string; quantity: number }[], confirm = true) {
  const placed = (await shopper.post('/api/orders').set(header).send({ addressId, paymentMethod: 'cash', items }).expect(201)).body.order;
  if (confirm) await admin.patch(`/api/admin/orders/${placed._id}/status`).set(header).send({ status: 'Confirmed' }).expect(200);
  return placed._id as string;
}

before(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('greenfarm_admin_alerts_test'));
  await admin.post('/api/auth/admin/login').set(header).send(adminLogin).expect(200);
  await shopper.post('/api/auth/register').set(header).send({ fullName: 'Ama Shopper', email: 'ama-alerts@example.com', password: 'Customer-pass-123' }).expect(201);
  addressId = (await shopper.post('/api/addresses').set(header).send({ label: 'Home', fullName: 'Ama Shopper', phone: '0241234567', addressLine1: '12 Palm Street', city: 'Accra', region: 'Greater Accra' }).expect(201)).body.addresses[0]._id;
  kwameId = await becomePartner(admin, kwame, 'kwame-alerts@example.com', 'Kwame Rider');
  esiId = await becomePartner(admin, esi, 'esi-alerts@example.com', 'Esi Rider');
});
beforeEach(async () => { await Notification.deleteMany({}); await NotificationReceipt.deleteMany({}); });
after(async () => { await mongoose.disconnect(); await database?.stop(); });

test('notification switches and the low-stock limit default on, save independently and reject anything else', async () => {
  const defaults = (await admin.get('/api/admin/preferences').expect(200)).body.preferences;
  assert.equal(defaults.lowStockThreshold, 10);
  assert.deepEqual(defaults.notifications, ALL_ON);

  const muted = (await admin.patch('/api/admin/preferences').set(header).send({ notifications: { lowStock: false } }).expect(200)).body.preferences;
  assert.deepEqual(muted.notifications, { ...ALL_ON, lowStock: false });
  const limit = (await admin.patch('/api/admin/preferences').set(header).send({ lowStockThreshold: 15 }).expect(200)).body.preferences;
  assert.equal(limit.lowStockThreshold, 15);
  assert.equal(limit.notifications.lowStock, false, 'saving the limit leaves the switches alone');
  assert.equal(limit.appearance, defaults.appearance);

  for (const invalid of [
    { lowStockThreshold: 0 }, { lowStockThreshold: 1.5 }, { lowStockThreshold: 100001 }, { lowStockThreshold: '10' }, { lowStockThreshold: null },
    { notifications: [] }, { notifications: null }, { notifications: 'off' }, { notifications: { lowStock: 'no' } }, { notifications: { anything: true } },
  ]) await admin.patch('/api/admin/preferences').set(header).send(invalid).expect(400);
  await admin.patch('/api/admin/preferences').set(header).type('json').send('{"notifications":{"__proto__":{"lowStock":true}}}').expect(400);
  assert.deepEqual((await admin.get('/api/admin/preferences').expect(200)).body.preferences, limit, 'rejected requests change nothing');

  await admin.patch('/api/admin/preferences').set(header).send({ notifications: ALL_ON, lowStockThreshold: 10 }).expect(200);
});

test('new orders, low stock and sold-out products each notify once, when the line is crossed', async () => {
  const mango = await product('Alert mango', 12);
  await order([{ productId: mango, quantity: 1 }]);
  const placed = await ofType('new-order');
  assert.equal(placed.length, 1);
  assert.equal(placed[0]!.title, 'New customer order');
  assert.deepEqual(await ofType('low-stock'), [], '12 to 11 is still above the limit of 10');

  await order([{ productId: mango, quantity: 2 }]);
  const low = await ofType('low-stock');
  assert.equal(low.length, 1);
  assert.equal(low[0]!.title, 'Low stock');
  assert.equal(low[0]!.message, 'Alert mango is running low: 9 left.');
  assert.equal(low[0]!.link, '/admin/inventory/low-stock?q=Alert%20mango');

  await order([{ productId: mango, quantity: 1 }]);
  assert.equal((await ofType('low-stock')).length, 1, 'an order below the limit does not repeat the notice');

  await order([{ productId: mango, quantity: 8 }]);
  const out = (await ofType('low-stock'))[0]!;
  assert.equal(out.title, 'Out of stock');
  assert.equal(out.message, 'Alert mango has sold out.');
  assert.equal((await ofType('low-stock')).length, 2);
  assert.equal((await ofType('new-order')).length, 4);
});

test('the saved low-stock limit decides when the notice is sent', async () => {
  await admin.patch('/api/admin/preferences').set(header).send({ lowStockThreshold: 30 }).expect(200);
  const pear = await product('Alert pear', 31);
  await order([{ productId: pear, quantity: 1 }]);
  assert.deepEqual(await ofType('low-stock'), []);
  await order([{ productId: pear, quantity: 1 }]);
  assert.equal((await ofType('low-stock'))[0]!.message, 'Alert pear is running low: 29 left.');
  await admin.patch('/api/admin/preferences').set(header).send({ lowStockThreshold: 10 }).expect(200);
});

test('an order that fails leaves no low-stock or order notice behind', async () => {
  const lime = await product('Alert lime', 10), kiwi = await product('Alert kiwi', 1);
  await shopper.post('/api/orders').set(header).send({ addressId, paymentMethod: 'cash', items: [{ productId: lime, quantity: 1 }, { productId: kiwi, quantity: 2 }] }).expect(409);
  assert.equal(await Notification.countDocuments(), 0);
  assert.equal((await Product.findById(lime).lean())!.stock, 10);
});

test('declined and failed deliveries notify the admin as failed deliveries', async () => {
  const melon = await product('Alert melon', 50);
  const orderId = await order([{ productId: melon, quantity: 1 }]);
  const first = (await admin.patch(`/api/admin/orders/${orderId}/partner`).set(header).send({ partnerId: kwameId }).expect(200)).body.order.assignment;
  await kwame.post(`/api/delivery/deliveries/${first}/decline`).set(header).send({ reason: 'Too far today' }).expect(200);
  const declined = await ofType('delivery-failed');
  assert.equal(declined.length, 1);
  assert.equal(declined[0]!.title, 'Delivery declined');

  const second = (await admin.patch(`/api/admin/orders/${orderId}/partner`).set(header).send({ partnerId: esiId }).expect(200)).body.order.assignment;
  for (const status of ['Accepted', 'Picked Up']) await esi.patch(`/api/delivery/deliveries/${second}/status`).set(header).send({ status }).expect(200);
  await esi.post(`/api/delivery/deliveries/${second}/fail`).set(header).send({ reason: 'Customer unreachable' }).expect(200);
  const failed = await ofType('delivery-failed');
  assert.equal(failed.length, 2);
  assert.equal(failed[0]!.title, 'Delivery failed');
  assert.match(failed[0]!.link, /^\/admin\/orders\?q=/);
});

test('delivery applications have their own notice type', async () => {
  await request(app).post('/api/delivery/application').set(header).send(application('new-alert-applicant@example.com')).expect(201);
  const applications = await ofType('delivery-application');
  assert.equal(applications.length, 1);
  assert.equal(applications[0]!.title, 'Delivery partner application');
});

test('automatic cancellations are system alerts for the admin; the customer still hears about them', async () => {
  const plum = await product('Alert plum', 50);
  const orderId = await order([{ productId: plum, quantity: 1 }], false);
  await Notification.deleteMany({});
  await Order.collection.updateOne({ _id: new mongoose.Types.ObjectId(orderId) }, { $set: { createdAt: new Date(Date.now() - 25 * 3_600_000) } });
  assert.equal(await cancelUnconfirmedOrders(), 1);
  const alerts = await ofType('system-alert');
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0]!.title, 'Order cancelled automatically');
  assert.equal((await shopper.get('/api/notifications').expect(200)).body.notifications[0].title, 'Order cancelled');
});

test('switched-off notices are hidden from the bell and unread count, and come back when switched on', async () => {
  for (const alert of ['newOrders', 'lowStock', 'deliveryApplications', 'failedDeliveries', 'systemAlerts'] as const)
    await notifyAdmin(alert, { title: `Notice ${alert}`, message: 'Something happened' });
  await notifyAdmin('order', { title: 'Order delivered', message: 'Always shown' });
  await createNotification({ audience: 'all', title: 'Store update', message: 'Holiday hours', type: 'system' });
  assert.equal((await notices()).length, 7);
  const hidden = (await ofType('low-stock'))[0]!;

  await admin.patch('/api/admin/preferences').set(header).send({ notifications: { ...ALL_ON, newOrders: false, lowStock: false, deliveryApplications: false, failedDeliveries: false, systemAlerts: false } }).expect(200);
  assert.deepEqual((await notices()).map((notice) => notice.title).sort(), ['Order delivered', 'Store update']);
  assert.equal((await admin.get('/api/admin/notifications/unread-count').expect(200)).body.unreadCount, 2);
  await admin.patch(`/api/admin/notifications/${hidden._id}/read`).set(header).expect(404);
  assert.equal((await shopper.get('/api/notifications').expect(200)).body.notifications.length, 1, 'customers keep their own feed');

  await admin.patch('/api/admin/preferences').set(header).send({ notifications: { lowStock: true } }).expect(200);
  assert.equal((await ofType('low-stock')).length, 1);
  await admin.patch('/api/admin/preferences').set(header).send({ notifications: ALL_ON }).expect(200);
  assert.equal((await notices()).length, 7);
  assert.equal(await Notification.countDocuments(), 7, 'switching off never deletes anything');
});

test('a changed admin password is recorded as a system alert', async () => {
  const next = 'Changed-alerts-password';
  await admin.patch('/api/admin/account/password').set(header).send({ currentPassword: adminLogin.password, newPassword: next, confirmPassword: next }).expect(200);
  const alerts = await ofType('system-alert');
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0]!.title, 'Admin password changed');
  await admin.patch('/api/admin/account/password').set(header).send({ currentPassword: next, newPassword: adminLogin.password, confirmPassword: adminLogin.password }).expect(200);
});

test('locking the admin sign-in sends one alert; wrong guesses at other emails send none', async () => {
  const stranger = browser(app);
  for (let attempt = 0; attempt < 3; attempt++)
    await stranger.post('/api/auth/admin/login').set(header).send({ email: 'nobody@greenfarm.test', password: 'Wrong-password-1' }).expect(401);
  assert.deepEqual(await ofType('system-alert'), []);

  for (let attempt = 0; attempt < 3; attempt++)
    await stranger.post('/api/auth/admin/login').set(header).send({ email: adminLogin.email, password: 'Wrong-password-1' }).expect(401);
  await stranger.post('/api/auth/admin/login').set(header).send({ email: adminLogin.email, password: 'Wrong-password-1' }).expect(429);
  const alerts = await ofType('system-alert');
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0]!.title, 'Admin sign-in locked');
  assert.doesNotMatch(alerts[0]!.message, /127\.0\.0\.1|Wrong-password/, 'no address or password in the notice');
  await RateLimit.deleteMany({});
});
