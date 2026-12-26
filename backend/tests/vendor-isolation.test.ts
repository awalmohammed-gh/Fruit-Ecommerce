/**
 * Checks vendor ownership at model and HTTP entry points against an isolated MongoDB replica set.
 * Two sellers, two member accounts and the platform admin exercise both allowed and denied paths.
 */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { openDatabase, prepareDatabase } from '../config/database.js';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import Category from '../models/Category.js';
import Vendor from '../models/Vendor.js';
import VendorMembership from '../models/VendorMembership.js';
import { restoreStock } from '../services/orders.js';
import type { PageMeta } from '../services/seo.js';
import { browser } from './agent.js';

const credentials = { email: 'platform@example.test', password: 'Vendor-admin-123' };
const app = createApp({ jwtSecret: randomBytes(48).toString('hex'), email: null, admin: credentials });
const header = { 'X-GreenFarm-Request': 'true' };
const admin = browser(app);
const alice = browser(app);
const bob = browser(app);
const anonymous = browser(app);
let db: MongoMemoryReplSet | undefined;

before(async () => {
  db = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  // The serverless connection deliberately defers other model indexes until after its first response.
  await openDatabase(db.getUri('greenfarm_vendor_test'), undefined, { autoIndex: false });
  assert.ok((await Vendor.listIndexes()).some(index => index.unique && index.key.slug === 1));
  assert.ok((await VendorMembership.listIndexes()).some(index => index.unique && index.key.vendorId === 1 && index.key.userId === 1));
  await prepareDatabase();
  // Seller listings must use an existing global category (Phase 10).
  await Category.create({ name: 'Fruit', slug: 'fruit' });
});
after(async () => { await mongoose.disconnect(); await db?.stop(); });

test('vendor membership scopes private resources and preserves the existing GreenFarm catalogue', async () => {
  await admin.post('/api/auth/admin/login').set(header).send(credentials).expect(200);
  const register = (agent: typeof alice, name: string) => agent.post('/api/auth/register').set(header)
    .send({ fullName: `${name} Seller`, email: `${name}@example.test`, password: 'Vendor-user-123' }).expect(201);
  const aliceId = (await register(alice, 'alice')).body.user._id;
  const bobId = (await register(bob, 'bob')).body.user._id;
  const provision = (slug: string) => admin.post('/api/admin/vendors').set(header).send({ name: slug, slug }).expect(201);
  const vendorA = (await provision('farm-a')).body.vendor;
  const vendorB = (await provision('farm-b')).body.vendor;
  const status = (vendorId: string, status: string) => admin.patch(`/api/admin/vendors/${vendorId}/status`).set(header).send({ status, ...(status === 'suspended' && { reason: 'Checking documents.', openOrders: 'keep' }) }).expect(200);
  const grant = (vendorId: string, userId: string, active: boolean) => admin.put(`/api/admin/vendors/${vendorId}/members/${userId}`)
    .set(header).send({ active }).expect(200);
  await grant(vendorA._id, aliceId, true);
  await grant(vendorB._id, bobId, true);
  await alice.get('/api/vendors/farm-a/products').expect(404);
  await status(vendorA._id, 'approved');
  await status(vendorB._id, 'approved');
  await anonymous.get('/api/vendors/farm-a/products').expect(401);
  await admin.get('/api/vendors/farm-a/products').expect(401);
  await alice.get('/api/vendors/farm-b/products').set('X-Vendor-Id', vendorA._id).expect(404);
  await alice.post('/api/admin/vendors').set(header).send({ name: 'Imposter', slug: 'imposter' }).expect(401);
  await admin.patch(`/api/admin/vendors/${GREENFARM_VENDOR_ID}/status`).set(header).send({ status: 'suspended' }).expect(404);

  const fields = { description: 'Fresh produce', price: 20, originalPrice: 25, category: 'fruit', unit: 'kg', stock: 8, image: 'https://example.com/fruit.webp' };
  await assert.rejects(Product.create({ ...fields, name: 'Missing owner' }), /vendorId.*required/);
  const itemA = (await alice.post('/api/vendors/farm-a/products').set(header)
    .send({ ...fields, name: 'Farm A produce', vendorId: vendorB._id }).expect(201)).body.product;
  const itemB = (await bob.post('/api/vendors/farm-b/products').set(header)
    .send({ ...fields, name: 'Farm B produce' }).expect(201)).body.product;
  assert.equal(itemA.vendorId, vendorA._id);
  await alice.get(`/api/vendors/farm-a/products/${itemB._id}`).expect(404);
  await alice.patch(`/api/vendors/farm-a/products/${itemB._id}`).set(header).send({ stock: 19 }).expect(404);
  await admin.patch(`/api/products/${itemB._id}`).set(header).send({ stock: 19 }).expect(404);
  const updated = await alice.patch(`/api/vendors/farm-a/products/${itemA._id}`).set(header)
    .send({ stock: 3, vendorId: vendorB._id }).expect(200);
  assert.equal(updated.body.product.vendorId, vendorA._id);
  assert.equal((await Product.findById(itemB._id))!.stock, 8);
  const list = await alice.get(`/api/vendors/farm-a/products?vendorId=${vendorB._id}`).expect(200);
  assert.deepEqual(list.body.products.map((product: { _id: string }) => product._id), [itemA._id]);
  const stats = await alice.get('/api/vendors/farm-a/products/stats').expect(200);
  assert.equal(stats.body.stats.stockUnits, 3);
  assert.equal(stats.headers['cache-control'], 'no-store');
  await alice.patch('/api/vendors/farm-a/settings').set(header).send({ lowStockThreshold: 2 }).expect(200);
  assert.equal((await alice.get('/api/vendors/farm-a/products/stats')).body.stats.lowStockBelow, 2);
  assert.equal((await bob.get('/api/vendors/farm-b/settings')).body.settings.lowStockThreshold, 10);
  const activity = (await alice.get('/api/vendors/farm-a/activity').expect(200)).body.activity;
  assert.ok(activity.some((entry: { action: string }) => entry.action === 'product-updated'));
  assert.ok(activity.every((entry: { targetProductId?: string }) => !entry.targetProductId || entry.targetProductId === itemA._id));

  const legacy = (await admin.post('/api/products').set(header).send({ ...fields, name: 'GreenFarm produce' }).expect(201)).body.product;
  assert.equal(legacy.vendorId, String(GREENFARM_VENDOR_ID));
  // Simulate a document persisted before the ownership field existed.
  await Product.collection.updateOne({ _id: new mongoose.Types.ObjectId(legacy._id) }, { $unset: { vendorId: '' } });
  assert.equal((await Vendor.findById(GREENFARM_VENDOR_ID))!.slug, 'greenfarm');
  assert.deepEqual((await anonymous.get('/api/products').expect(200)).body.products.map((p: { _id: string }) => p._id), [legacy._id]);
  await anonymous.get(`/api/products/${itemB._id}`).expect(404);
  await anonymous.get(`/api/products/${itemB._id}/reviews`).expect(404);
  await alice.post('/api/cart').set(header).send({ productId: itemB._id, quantity: 1 }).expect(404);
  const quote = (await anonymous.post('/api/orders/quote').set(header).send({ items: [{ productId: itemB._id, quantity: 1 }] }).expect(200)).body.quote;
  assert.deepEqual(quote.problems, [{ productId: itemB._id, variantId: itemB._id, reason: 'unavailable', available: 0 }]);
  const seo = await anonymous.get('/api/seo').query({ path: `/products/${itemB.slug}` }).expect(200);
  assert.equal(seo.body.status, 404);
  const description = (page: PageMeta) => page.tags.find(tag => tag.attributes.name === 'description')?.attributes.content ?? '';
  const catalogue = await anonymous.get('/api/seo').query({ path: '/products' }).expect(200);
  assert.match(description(catalogue.body), /Browse 1 groceries/);
  const deals = await anonymous.get('/api/seo').query({ path: '/deals' }).expect(200);
  assert.match(description(deals.body), /1 groceries on offer/);
  assert.ok(!(await anonymous.get('/sitemap.xml').expect(200)).text.includes(itemB.slug));

  const orderFields = {
    user: aliceId, customer: { name: 'Alice Seller', email: 'alice@example.test' },
    paymentMethod: 'cash', subtotal: 20, deliveryFee: 23, tax: 2, total: 45,
    deliveryOtp: '123456', status: 'Cancelled',
  } as const;
  const line = (product: string) => ({ product, name: 'Produce', image: fields.image, unit: 'kg', price: 20, quantity: 1 });
  await assert.rejects(Order.create({ ...orderFields, items: [line(itemA._id)] }), /vendorId.*required/);
  const orderA = await Order.create({ ...orderFields, vendorId: vendorA._id, items: [line(itemA._id)] });
  await Order.create({ ...orderFields, vendorId: vendorB._id, items: [line(itemB._id)] });
  const orders = (await alice.get('/api/vendors/farm-a/orders').expect(200)).body.orders;
  assert.deepEqual(orders.map((order: { _id: string }) => order._id), [String(orderA._id)]);
  assert.ok(orders.every((order: object) => !('customer' in order) && !('deliveryOtp' in order)));
  // Even a malformed historical order cannot restore stock into another vendor's catalogue.
  const malformed = await Order.create({ ...orderFields, vendorId: vendorA._id, items: [line(itemA._id), line(itemB._id)] });
  await mongoose.connection.transaction(session => restoreStock(malformed, session));
  assert.equal((await Product.findById(itemA._id))!.stock, 4);
  assert.equal((await Product.findById(itemB._id))!.stock, 8);

  await status(vendorA._id, 'suspended');
  await alice.get('/api/vendors/farm-a/orders').expect(404);
  await status(vendorA._id, 'approved');
  await grant(vendorA._id, aliceId, false);
  await alice.get('/api/vendors/farm-a/products').expect(404);
  await bob.get('/api/vendors/farm-b/products').expect(200);
});
