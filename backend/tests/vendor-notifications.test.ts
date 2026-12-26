/**
 * Phase 9 seller notification checks against an isolated in-memory MongoDB replica set (never the real database).
 * Covers: listing review decisions, new and cancelled orders and low stock reach the right business's team; each notice
 * reaches only members whose permissions include it; another business, a customer's own bell and a seller's own order
 * changes never get a seller notice; read state is per person; a suspended business can still read its notices; and
 * the model refuses a seller notice without a business, or a business on any other notice.
 */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { openDatabase, prepareDatabase } from '../config/database.js';
import Order, { type OrderStatus } from '../models/Order.js';
import Product from '../models/Product.js';
import Category from '../models/Category.js';
import Notification from '../models/Notification.js';
import { notifyOrder } from '../services/notifications.js';
import { reserveStock } from '../services/orders.js';
import { browser } from './agent.js';

const credentials = { email: 'platform@example.test', password: 'Vendor-admin-123' };
const app = createApp({ jwtSecret: randomBytes(48).toString('hex'), email: null, admin: credentials });
const header = { 'X-GreenFarm-Request': 'true' };
const admin = browser(app);
const alice = browser(app);
const bob = browser(app);
const carol = browser(app);
let db: MongoMemoryReplSet | undefined;

before(async () => {
  db = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await openDatabase(db.getUri('greenfarm_seller_notifications_test'), undefined, { autoIndex: false });
  await prepareDatabase();
  // Seller listings must use an existing global category (Phase 10).
  await Category.create({ name: 'Fruit', slug: 'fruit' });
});
after(async () => { await mongoose.disconnect(); await db?.stop(); });

const fields = { description: 'Fresh produce', price: 20, category: 'fruit', unit: 'kg', image: 'https://example.com/fruit.webp' };
type Notice = { _id: string; title: string; message: string; type: string; link: string; isRead: boolean };
const titles = (notices: Notice[]) => notices.map(notice => notice.title);

test('seller notices reach only the right business and the members allowed to see them', async () => {
  await admin.post('/api/auth/admin/login').set(header).send(credentials).expect(200);
  const register = async (agent: typeof alice, name: string) => (await agent.post('/api/auth/register').set(header)
    .send({ fullName: `${name} Seller`, email: `${name}@example.test`, password: 'Vendor-user-123' }).expect(201)).body.user._id as string;
  const [aliceId, bobId, carolId] = [await register(alice, 'alice'), await register(bob, 'bob'), await register(carol, 'carol')];
  const provision = async (slug: string) => {
    const vendor = (await admin.post('/api/admin/vendors').set(header).send({ name: slug, slug }).expect(201)).body.vendor;
    await admin.patch(`/api/admin/vendors/${vendor._id}/status`).set(header).send({ status: 'approved' }).expect(200);
    return vendor as { _id: string };
  };
  const vendorA = await provision('farm-a');
  const vendorB = await provision('farm-b');
  const grant = (vendorId: string, userId: string, body: object) =>
    admin.put(`/api/admin/vendors/${vendorId}/members/${userId}`).set(header).send({ active: true, ...body }).expect(200);
  // Alice runs farm-a's orders and catalogue; Carol works only on its catalogue; Bob runs farm-b.
  await grant(vendorA._id, aliceId, { role: 'manager', permissions: ['catalog:read', 'catalog:write', 'orders:read', 'orders:write'] });
  await grant(vendorA._id, carolId, { role: 'catalog' });
  await grant(vendorB._id, bobId, {});

  // Listing review: GreenFarm approves farm-a's published listing and rejects farm-b's.
  const pears = (await alice.post('/api/vendors/farm-a/products').set(header).send({ ...fields, name: 'Pears', stock: 12, publicationStatus: 'published' }).expect(201)).body.product;
  const kale = (await bob.post('/api/vendors/farm-b/products').set(header).send({ ...fields, name: 'Kale', stock: 5, publicationStatus: 'published' }).expect(201)).body.product;
  const review = async (vendorId: string, product: { _id: string }, moderationStatus: string, reason?: string) => {
    const { updatedAt } = (await Product.findById(product._id).select('updatedAt').lean())!;
    await admin.patch(`/api/admin/vendors/${vendorId}/products/${product._id}/moderation`).set(header)
      .send({ moderationStatus, reason, updatedAt: updatedAt!.toISOString() }).expect(200);
  };
  await review(vendorA._id, pears, 'approved');
  await review(vendorB._id, kale, 'rejected', 'The photo shows a different product.');

  // Orders: notifyOrder is what every order path calls (checkout, cancellations, deliveries).
  const order = (vendorId: string, product: string, status: OrderStatus) => Order.create({
    user: aliceId, customer: { name: 'Ama Mensah', email: 'ama@example.test', phone: '0240000000' },
    paymentMethod: 'cash', subtotal: 40, deliveryFee: 10, tax: 0, total: 50, deliveryOtp: '123456', status, vendorId,
    items: [{ product, name: 'Pears', image: fields.image, unit: 'kg', price: 20, quantity: 2 }],
  });
  const placed = await order(vendorA._id, pears._id, 'Order Placed');
  await mongoose.connection.transaction(session => notifyOrder(placed, 'Order Placed', session, true));
  // A GreenFarm-store order never notifies a seller team.
  const greenfarm = await order('000000000000000000000001', pears._id, 'Order Placed');
  await mongoose.connection.transaction(session => notifyOrder(greenfarm, 'Order Placed', session, true));

  // Stock: an order takes Pears from 12 to 9, below farm-a's level of 10.
  await mongoose.connection.transaction(session => reserveStock(new mongoose.Types.ObjectId(vendorA._id), [{ productId: pears._id, variantId: pears._id, quantity: 3 }], session));
  // A second order that stays above zero doesn't repeat the notice.
  await mongoose.connection.transaction(session => reserveStock(new mongoose.Types.ObjectId(vendorA._id), [{ productId: pears._id, variantId: pears._id, quantity: 1 }], session));

  const feed = async (agent: typeof alice, slug = 'farm-a') => (await agent.get(`/api/vendors/${slug}/notifications`).expect(200)).body as
    { notifications: Notice[]; unreadCount: number; nextBefore: number | null };
  const aliceFeed = await feed(alice);
  assert.deepEqual(titles(aliceFeed.notifications), ['Low stock', 'New order', 'Listing approved']);
  assert.equal(aliceFeed.unreadCount, 3);
  assert.equal(aliceFeed.nextBefore, null);
  const [lowStock, newOrder, approved] = aliceFeed.notifications;
  assert.equal(lowStock!.message, 'Pears is running low: 9 left.');
  assert.equal(lowStock!.link, `/seller/farm-a/products/${pears._id}`);
  assert.equal(newOrder!.link, `/seller/farm-a/orders/${placed._id}`);
  assert.equal(approved!.message, 'Pears is now live in the store.');
  // No customer details in an order notice.
  assert.doesNotMatch(JSON.stringify(aliceFeed), /Ama|Mensah|0240000000|ama@example/);

  // Carol (catalogue only) sees the listing and stock notices but not the order.
  assert.deepEqual(titles((await feed(carol)).notifications), ['Low stock', 'Listing approved']);
  // Bob sees only farm-b's notice, and can't open farm-a's feed.
  assert.deepEqual(titles((await feed(bob, 'farm-b')).notifications), ['Listing not approved']);
  await bob.get('/api/vendors/farm-a/notifications').expect(404);
  await browser(app).get('/api/vendors/farm-a/notifications').expect(401);

  // A customer's own bell never shows seller notices, even for a seller who is also the order's customer.
  const customerFeed = (await alice.get('/api/notifications').expect(200)).body.notifications as Notice[];
  assert.ok(customerFeed.length > 0);
  assert.ok(customerFeed.every(notice => !notice.type.startsWith('vendor-')));

  // Read state is per person: Alice reading the stock notice doesn't mark it read for Carol.
  assert.equal((await alice.patch(`/api/vendors/farm-a/notifications/${lowStock!._id}/read`).set(header).expect(200)).body.unreadCount, 2);
  assert.equal((await carol.get('/api/vendors/farm-a/notifications/unread-count').expect(200)).body.unreadCount, 2);
  // Carol can't mark the order notice (no orders:read), and Bob can't reach farm-a's notices through his own business.
  await carol.patch(`/api/vendors/farm-a/notifications/${newOrder!._id}/read`).set(header).expect(404);
  await bob.patch(`/api/vendors/farm-b/notifications/${lowStock!._id}/read`).set(header).expect(404);
  await alice.patch('/api/vendors/farm-a/notifications/not-an-id/read').set(header).expect(400);
  await alice.get('/api/vendors/farm-a/notifications?before=abc').expect(400);
  assert.equal((await carol.patch('/api/vendors/farm-a/notifications/read-all').set(header).expect(200)).body.unreadCount, 0);
  assert.equal((await feed(alice)).unreadCount, 2);

  // The seller's own change tells the customer, not the seller's team; a customer's cancellation tells the team.
  await alice.patch(`/api/vendors/farm-a/orders/${placed._id}/status`).set(header).send({ status: 'Cancelled' }).expect(200);
  assert.equal(titles((await feed(alice)).notifications).includes('Order cancelled'), false);
  const another = await order(vendorA._id, pears._id, 'Order Placed');
  await Order.updateOne({ _id: another._id }, { status: 'Cancelled' });
  await mongoose.connection.transaction(session => notifyOrder(another, 'Cancelled', session, true));
  assert.equal((await feed(alice)).notifications[0]!.title, 'Order cancelled');

  // A suspended business can still read its notices.
  await admin.patch(`/api/admin/vendors/${vendorA._id}/status`).set(header).send({ status: 'suspended', reason: 'Checking documents.', openOrders: 'keep' }).expect(200);
  assert.equal((await feed(alice)).notifications.length, 4);

  // The model keeps seller notices and other audiences apart.
  await assert.rejects(Notification.create({ audience: 'vendor', title: 'x', message: 'y', sequence: 99_001 }));
  await assert.rejects(Notification.create({ audience: 'all', vendorId: vendorA._id, title: 'x', message: 'y', sequence: 99_002 }));
  await assert.rejects(Notification.create({ audience: 'vendor', vendorId: vendorA._id, recipient: aliceId, recipientAccount: 'customer', title: 'x', message: 'y', sequence: 99_003 }));
});
