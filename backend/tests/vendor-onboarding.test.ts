/**
 * The seller lifecycle through the actual API and a temporary MongoDB replica set: a business approved through the
 * seller onboarding redesign sells at once, a suspension protects publishing and checkout while existing orders stay
 * visible, and a business from an application made before the redesign is still reviewed on the Sellers page.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import Category from '../models/Category.js';
import Vendor from '../models/Vendor.js';
import VendorMembership from '../models/VendorMembership.js';
import { quoteCart, reserveStock } from '../services/orders.js';
import { browser } from './agent.js';
import { fakeCloudinary, fillApplication, sectionData } from './sellerApplicationKit.js';

const credentials = { email: 'platform@example.test', password: 'Admin-phase4-123' };
const app = createApp({ jwtSecret: randomBytes(48).toString('hex'), email: null, admin: credentials });
const headers = { 'X-GreenFarm-Request': 'true' };
const admin = browser(app);
const owner = browser(app);
const other = browser(app);
const visitor = browser(app);
const profileUpdate = { businessName: 'Coast Farm', description: 'Fresh produce from the coast', location: 'Cape Coast, Central', businessCategory: 'Fruit' };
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

test('an application made before the redesign is still reviewed on the Sellers page', async () => {
  const legacy = await Vendor.create({
    slug: 'old-farm', name: 'Old Farm', status: 'pending', selfService: true, profileCompletedAt: new Date(),
    ownerId: otherId, registrationEmail: 'other@example.test', location: 'Ho, Volta',
  });
  await VendorMembership.create({ vendorId: legacy._id, userId: otherId, role: 'owner', status: 'active' });
  // Its owner sees it read-only and can't start a second application.
  const status = (await other.get('/api/vendors/application').expect(200)).body;
  assert.equal(status.application, null);
  assert.equal(status.legacy.status, 'pending');
  assert.equal(status.canStart, false);
  await other.put('/api/vendors/application/sections/account').set(headers).send({ data: {} }).expect(409);
  const statusRoute = `/api/admin/vendors/${legacy._id}/status`;
  await admin.patch(statusRoute).set(headers).send({ status: 'rejected' }).expect(400);
  await admin.patch(statusRoute).set(headers).send({ status: 'rejected', reason: 'Please confirm your business phone' }).expect(200);
  // A turned-down owner may start a new application, filled in from the old one and keeping its shop address.
  const restarted = (await other.get('/api/vendors/application').expect(200)).body;
  assert.equal(restarted.canStart, true);
  const draft = (await other.put('/api/vendors/application/sections/account').set(headers).send({ data: { fullName: 'Other Account' } }).expect(200)).body.application;
  assert.equal(draft.business.name, 'Old Farm');
  assert.equal(draft.business.slugLocked, true);
  await admin.patch(statusRoute).set(headers).send({ status: 'approved' }).expect(409);
  await admin.patch(statusRoute).set(headers).send({ status: 'pending' }).expect(200);
  await admin.patch(statusRoute).set(headers).send({ status: 'approved' }).expect(200);
});

test('a business approved through the application sells at once', async (t) => {
  fakeCloudinary(t);
  await fillApplication(owner, sectionData('Coast Farm', 'coast-farm'));
  await owner.post('/api/vendors/application/submit').set(headers).expect(200);
  const { body } = await admin.get('/api/admin/seller-applications?status=pending').expect(200);
  const approved = (await admin.post(`/api/admin/seller-applications/${body.applications[0]._id}/approve`).set(headers).expect(200)).body;
  vendorId = String(approved.vendor._id);
  assert.equal(String((await Vendor.findById(vendorId).select('+ownerId').lean())?.ownerId), ownerId);
});

test('profile updates and suspension protect publishing and preserve existing orders', async () => {
  const vendor = await Vendor.findById(vendorId);
  assert.ok(vendor);
  const workspace = `/api/vendors/${vendor.slug}`;
  const statusRoute = `/api/admin/vendors/${vendorId}/status`;
  await other.get(`${workspace}/products`).expect(404);
  await owner.get(`${workspace}/products`).expect(200);
  // The guided application completes the public profile, so an approved seller is listed and can sell at once.
  const profile = (await visitor.get(`${workspace}/profile`).expect(200)).body.vendor;
  assert.equal(profile.location, 'Ho, Volta');
  assert.equal(profile.administration, undefined);
  await other.patch(`${workspace}/profile`).set(headers).send(profileUpdate).expect(404);
  await owner.patch(`${workspace}/profile`).set(headers).send(profileUpdate).expect(200);
  await visitor.get(`${workspace}/profile`).expect(200);

  const product = (await owner.post(`${workspace}/products`).set(headers).send(listing).expect(201)).body.product;
  await admin.patch(`/api/admin/vendors/${vendorId}/products/${product._id}/moderation`).set(headers)
    .send({ moderationStatus: 'approved', updatedAt: product.updatedAt }).expect(200);
  const seller = new mongoose.Types.ObjectId(vendorId);
  const lines = [{ productId: product._id as string, variantId: product._id as string, quantity: 1 }];
  assert.equal((await quoteCart(seller, lines)).problems.length, 0);
  const order = await Order.create({
    vendorId, user: otherId, customer: { name: 'Buyer', email: 'other@example.test' },
    items: [{ product: product._id, name: listing.name, image: listing.image, unit: 'kg', price: 20, quantity: 1 }],
    paymentMethod: 'cash', subtotal: 20, tax: 2, deliveryFee: 23, total: 45, deliveryOtp: '123456',
  });
  await admin.patch(statusRoute).set(headers).send({ status: 'suspended', reason: 'Reviewing business details', openOrders: 'keep' }).expect(200);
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
