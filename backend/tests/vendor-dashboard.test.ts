/**
 * Phase 9 seller dashboard checks against an isolated in-memory MongoDB replica set (never the real database).
 * Covers the overview endpoint: totals that count only the signed-in member's own business, sections that
 * follow the member's permissions, no customer data in recent orders, and the usual denials (signed out,
 * another seller's slug, a forged vendor header, a suspended business).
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
import { browser } from './agent.js';

const credentials = { email: 'platform@example.test', password: 'Vendor-admin-123' };
const app = createApp({ jwtSecret: randomBytes(48).toString('hex'), email: null, admin: credentials });
const header = { 'X-GreenFarm-Request': 'true' };
const admin = browser(app);
const alice = browser(app);
const bob = browser(app);
const carol = browser(app);
const anonymous = browser(app);
let db: MongoMemoryReplSet | undefined;

before(async () => {
  db = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await openDatabase(db.getUri('greenfarm_dashboard_test'), undefined, { autoIndex: false });
  await prepareDatabase();
});
after(async () => { await mongoose.disconnect(); await db?.stop(); });

const fields = { description: 'Fresh produce', price: 20, category: 'fruit', unit: 'kg', image: 'https://example.com/fruit.webp' };

test('the seller overview counts only the member\'s own business and follows their permissions', async () => {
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
  // Alice manages farm-a with analytics; Carol may only work on farm-a's catalogue; Bob runs farm-b.
  await grant(vendorA._id, aliceId, { role: 'manager', permissions: ['catalog:read', 'catalog:write', 'orders:read', 'analytics:read', 'activity:read'] });
  await grant(vendorA._id, carolId, { role: 'catalog' });
  await grant(vendorB._id, bobId, {});

  const low = (await alice.post('/api/vendors/farm-a/products').set(header).send({ ...fields, name: 'Few mangoes', stock: 2 }).expect(201)).body.product;
  const plenty = (await alice.post('/api/vendors/farm-a/products').set(header).send({ ...fields, name: 'Many pears', stock: 40 }).expect(201)).body.product;
  const archived = (await alice.post('/api/vendors/farm-a/products').set(header).send({ ...fields, name: 'Old plums', stock: 0 }).expect(201)).body.product;
  const other = (await bob.post('/api/vendors/farm-b/products').set(header).send({ ...fields, name: 'Farm B kale', stock: 1 }).expect(201)).body.product;
  // A platform review approved one listing, and one listing was archived (the seller's "delete").
  await Product.updateOne({ _id: plenty._id }, { publicationStatus: 'published', moderationStatus: 'approved' });
  await Product.updateOne({ _id: archived._id }, { publicationStatus: 'archived' });

  const order = (vendorId: string, product: string, status: OrderStatus, subtotal: number, quantity = 1) => Order.create({
    user: aliceId, customer: { name: 'Ama Mensah', email: 'ama@example.test', phone: '0240000000' },
    paymentMethod: 'cash', subtotal, deliveryFee: 10, tax: 0, total: subtotal + 10, deliveryOtp: '123456', status, vendorId,
    items: [{ product, name: 'Produce', image: fields.image, unit: 'kg', price: subtotal / quantity, quantity }],
  });
  await order(vendorA._id, low._id, 'Order Placed', 20, 2);
  await order(vendorA._id, plenty._id, 'Delivered', 30);
  await order(vendorA._id, plenty._id, 'Cancelled', 50);
  await order(vendorB._id, other._id, 'Delivered', 999);

  const overview = (await alice.get('/api/vendors/farm-a/overview').expect(200)).body;
  assert.deepEqual(overview.products, { total: 2, active: 1, awaitingReview: 1, drafts: 1, lowStock: 1, outOfStock: 0, lowStockBelow: 10 });
  assert.deepEqual(overview.orders, { total: 3, open: 1, needsAction: 1, completed: 1, cancelled: 1 });
  // Delivered 30 + placed 20; the cancelled order and farm-b's order are not part of it.
  assert.deepEqual(overview.sales, { grossSales: 50 });
  assert.equal(overview.recentOrders.length, 3);
  for (const row of overview.recentOrders)
    assert.deepEqual(Object.keys(row).sort(), ['_id', 'createdAt', 'itemCount', 'number', 'status', 'subtotal']);
  assert.equal(overview.recentOrders.at(-1).itemCount, 2);
  assert.ok(overview.activity.length > 0);
  assert.ok(overview.activity.every((event: { productName?: string }) => event.productName !== 'Farm B kale'));
  assert.ok(overview.activity.some((event: { productName?: string }) => event.productName === 'Few mangoes'));

  // A catalogue-only member sees the listing figures and nothing about orders, money or the audit trail.
  const limited = (await carol.get('/api/vendors/farm-a/overview').expect(200)).body;
  assert.equal(limited.products.total, 2);
  assert.equal(limited.orders, null);
  assert.equal(limited.sales, null);
  assert.equal(limited.recentOrders, null);
  assert.equal(limited.activity, null);

  // Bob's own overview counts only farm-b.
  const farmB = (await bob.get('/api/vendors/farm-b/overview').expect(200)).body;
  assert.equal(farmB.products.total, 1);
  assert.equal(farmB.orders.total, 1);

  await anonymous.get('/api/vendors/farm-a/overview').expect(401);
  await bob.get('/api/vendors/farm-a/overview').expect(404);
  await alice.get('/api/vendors/farm-b/overview').set('X-Vendor-Id', vendorA._id).expect(404);
  await alice.get(`/api/vendors/farm-a/overview?vendorId=${vendorB._id}`).expect(200)
    .then(response => assert.equal(response.body.orders.total, 3));
  await admin.patch(`/api/admin/vendors/${vendorA._id}/status`).set(header).send({ status: 'suspended' }).expect(200);
  await alice.get('/api/vendors/farm-a/overview').expect(404);
});
