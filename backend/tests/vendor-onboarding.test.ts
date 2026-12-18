/** Runs the seller journey and failure cases through the actual API and a temporary MongoDB replica set. */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import Notification from '../models/Notification.js';
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import Category from '../models/Category.js';
import Vendor from '../models/Vendor.js';
import VendorActivity from '../models/VendorActivity.js';
import VendorMembership from '../models/VendorMembership.js';
import { quoteCart, reserveStock } from '../services/orders.js';
import { browser } from './agent.js';

const credentials = { email: 'platform@example.test', password: 'Admin-phase4-123' };
const app = createApp({ jwtSecret: randomBytes(48).toString('hex'), email: null, admin: credentials });
const headers = { 'X-GreenFarm-Request': 'true' };
const admin = browser(app);
const owner = browser(app);
const other = browser(app);
const visitor = browser(app);
// The guided Seller Center application (Phase B): business, Ghana location and the seller terms.
const application = {
  businessName: 'Coast Farm', slug: 'coast-farm', businessCategory: 'Produce', description: 'Fresh vegetables and fruit from the Central coast.',
  businessPhone: '+233 201234567', region: 'Central', city: 'Cape Coast', address: '12 Harbour Road', acceptTerms: true,
};
const profileUpdate = { businessName: 'Coast Farm', description: 'Fresh produce from the coast', location: 'Cape Coast, Central', businessCategory: 'Produce' };
const listing = { name: 'Avocados', description: 'Fresh fruit', price: 20, stock: 8, image: 'https://example.test/avocados.webp', category: 'fruit', unit: 'kg', publicationStatus: 'published' };
let db: MongoMemoryReplSet | undefined;
let ownerId: string;
let otherId: string;
let vendorId: string;

before(async () => {
  db = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(db.getUri('greenfarm_vendor_onboarding'));
  // Seller listings must use an existing global category (Phase 10).
  await Category.create({ name: 'Fruit', slug: 'fruit' });
  await admin.post('/api/auth/admin/login').set(headers).send(credentials).expect(200);
  async function register(agent: typeof owner, name: string) {
    const { body } = await agent.post('/api/auth/register').set(headers)
      .send({ fullName: `${name} Account`, email: `${name}@example.test`, password: 'Test-phase4-123' }).expect(201);
    return body.user._id as string;
  }
  ownerId = await register(owner, 'owner');
  otherId = await register(other, 'other');
});
after(async () => { await mongoose.disconnect(); await db?.stop(); });

test('vendor registration validates, deduplicates and commits the grant and private notice', async t => {
  await visitor.post('/api/vendors/apply').set(headers).send(application).expect(401);
  await owner.post('/api/vendors/apply').set(headers).send({ ...application, businessPhone: '123' }).expect(400);
  const rollback = t.mock.method(Notification, 'create', async () => { throw new Error('Test notice failure'); });
  try { await owner.post('/api/vendors/apply').set(headers).send(application).expect(500); }
  finally { rollback.mock.restore(); }
  assert.equal(await Vendor.exists({ slug: application.slug }), null);
  assert.equal(await VendorMembership.countDocuments({ userId: ownerId }), 0);
  assert.equal(await VendorActivity.countDocuments(), 0);

  const attempts = await Promise.all([
    owner.post('/api/vendors/apply').set(headers).send({ ...application, ownerId: otherId, status: 'approved', businessEmail: 'other@example.test' }),
    owner.post('/api/vendors/apply').set(headers).send({ ...application, slug: 'second-coast' }),
  ]);
  assert.deepEqual(attempts.map(response => response.status).sort(), [201, 409]);
  const appliedSlug: string = attempts.find(response => response.status === 201)!.body.vendor.slug;
  const record = await Vendor.findOne({ slug: appliedSlug }).select('+ownerId +registrationEmail');
  assert.ok(record);
  vendorId = String(record._id);
  assert.equal(String(record.ownerId), ownerId);
  assert.equal(record.registrationEmail, 'owner@example.test');
  assert.equal(record.status, 'pending');
  assert.equal(await VendorMembership.countDocuments({ userId: ownerId, vendorId, role: 'owner' }), 1);
  assert.equal(await Notification.countDocuments({ recipient: 'admin', type: 'vendor-application' }), 1);
  assert.equal(await VendorActivity.countDocuments({ vendorId, action: 'created' }), 1);
  await other.post('/api/vendors/apply').set(headers).send({ ...application, slug: appliedSlug.toUpperCase() }).expect(409);
  await other.get('/api/admin/vendors?status=pending').expect(401);
  const queue = await admin.get('/api/admin/vendors?status=pending').expect(200);
  assert.equal(queue.body.vendors[0]._id, vendorId);
  assert.equal(queue.body.vendors[0].administration, undefined);
});

test('approval, profile completion and suspension protect publishing and preserve existing orders', async () => {
  const vendor = await Vendor.findById(vendorId);
  assert.ok(vendor);
  const workspace = `/api/vendors/${vendor.slug}`;
  const statusRoute = `/api/admin/vendors/${vendorId}/status`;
  await owner.get(`${workspace}/products`).expect(404);
  await owner.post(`${workspace}/products`).set(headers).send(listing).expect(404);
  await admin.patch(statusRoute).set(headers).send({ status: 'rejected' }).expect(400);
  await admin.patch(statusRoute).set(headers).send({ status: 'rejected', reason: 'Please confirm your business phone' }).expect(200);
  const rejected = (await owner.get('/api/vendors/mine').expect(200)).body.vendors[0];
  assert.equal(rejected.status, 'rejected');
  assert.equal(rejected.reviewReason, 'Please confirm your business phone');
  await other.get(`${workspace}/history`).expect(404);
  await admin.patch(statusRoute).set(headers).send({ status: 'approved' }).expect(409);
  await admin.patch(statusRoute).set(headers).send({ status: 'pending' }).expect(200);
  await admin.patch(statusRoute).set(headers).send({ status: 'approved' }).expect(200);
  await owner.get(`${workspace}/products`).expect(200);
  // The guided application completes the public profile, so an approved seller is listed and can sell at once.
  const profile = (await visitor.get(`${workspace}/profile`).expect(200)).body.vendor;
  assert.equal(profile.location, 'Cape Coast, Central');
  assert.equal(profile.administration, undefined);
  await other.patch(`${workspace}/profile`).set(headers).send(profileUpdate).expect(404);
  await owner.patch(`${workspace}/profile`).set(headers).send(profileUpdate).expect(200);
  await visitor.get(`${workspace}/profile`).expect(200);

  const product = (await owner.post(`${workspace}/products`).set(headers).send(listing).expect(201)).body.product;
  await admin.patch(`/api/admin/vendors/${vendorId}/products/${product._id}/moderation`).set(headers)
    .send({ moderationStatus: 'approved', updatedAt: product.updatedAt }).expect(200);
  const seller = new mongoose.Types.ObjectId(vendorId);
  const lines = [{ productId: product._id as string, quantity: 1 }];
  assert.equal((await quoteCart(seller, lines)).problems.length, 0);
  const order = await Order.create({
    vendorId, user: otherId, customer: { name: 'Buyer', email: 'other@example.test' },
    items: [{ product: product._id, name: listing.name, image: listing.image, unit: 'kg', price: 20, quantity: 1 }],
    paymentMethod: 'cash', subtotal: 20, tax: 2, deliveryFee: 23, total: 45, deliveryOtp: '123456',
  });
  await admin.patch(statusRoute).set(headers).send({ status: 'suspended', reason: 'Reviewing business details' }).expect(200);
  await owner.patch(`${workspace}/products/${product._id}`).set(headers).send({ publicationStatus: 'published' }).expect(404);
  await visitor.get(`${workspace}/profile`).expect(404);
  assert.equal((await quoteCart(seller, lines)).problems.length, 1);
  await assert.rejects(mongoose.connection.transaction(session => reserveStock(seller, lines, session)), /no longer available/);
  assert.equal((await Product.findById(product._id))?.stock, 8);
  const orders = (await owner.get(`${workspace}/history`).expect(200)).body.orders;
  assert.equal(orders[0]._id, String(order._id));
  assert.equal(orders[0].status, 'Order Placed');
  assert.equal(orders[0].customer, undefined);
  assert.equal(orders[0].deliveryOtp, undefined);
  await other.get(`${workspace}/history`).expect(404);
  await admin.get(`/api/admin/orders/${order._id}`).expect(200);
  await admin.patch(statusRoute).set(headers).send({ status: 'approved' }).expect(200);
  assert.equal((await quoteCart(seller, lines)).problems.length, 0);
});
