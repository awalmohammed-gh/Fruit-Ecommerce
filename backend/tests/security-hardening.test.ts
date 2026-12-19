/**
 * Phase 17 (security and vendor data protection) checks against an isolated in-memory MongoDB replica set (never the
 * real database). Covers:
 * - logs: error messages are stripped of email addresses, connection-string credentials and tokens before logging;
 * - seller pictures: once the store's Cloudinary account is configured, a seller's listing photos, logo and cover
 *   must be uploaded to it (a picture on the seller's own server would see every shopper), HTTPS is always required,
 *   and a picture already saved on the record may stay;
 * - uploads: a form with extra text fields is refused before anything reaches Cloudinary;
 * - audit: platform operations outside the seller area (opening and deactivating a customer, GreenFarm's catalogue,
 *   categories, banners, delivery partner decisions, GreenFarm's own orders) are recorded with the operator who made
 *   them, and the audit log never shows a customer's name or email.
 */
import assert from 'node:assert/strict';
import { after, before, test, type TestContext } from 'node:test';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { openDatabase, prepareDatabase } from '../config/database.js';
import cloudinary from '../config/cloudinary.js';
import Category from '../models/Category.js';
import DeliveryPartner from '../models/DeliveryPartner.js';
import Order from '../models/Order.js';
import PlatformOperation from '../models/PlatformOperation.js';
import Product from '../models/Product.js';
import { inBackground } from '../services/background.js';
import { safeMessage } from '../services/securityLog.js';
import { browser } from './agent.js';
import { application } from './partners.js';
import * as fixture from './uploadFixtures.js';

const credentials = { email: 'platform@example.test', password: 'Security-admin-123' };
const app = createApp({ jwtSecret: randomBytes(48).toString('hex'), email: null, admin: credentials });
const header = { 'X-GreenFarm-Request': 'true' };
const admin = browser(app);
const seller = browser(app);
const shopper = browser(app);
const operatorAgent = browser(app);
let db: MongoMemoryReplSet | undefined;
let workspace = '';
let shopperId = '';
let vendorId = '';

const CLOUD = 'greenfarm-test-cloud';
// A picture uploaded for Ama Farm: in its own folder, named after the vendor ID.
const hosted = (name: string) => `https://res.cloudinary.com/${CLOUD}/image/upload/v1/greenfarm/vendors/${vendorId}/products/${name}.webp`;
const fields = { description: 'Fresh produce', price: 20, category: 'fruit', unit: 'kg', stock: 9 };
/** The store's Cloudinary account is configured, as it always is in production. */
const withCloudinary = (context: TestContext) => context.mock.method(cloudinary, 'config', () => ({ cloud_name: CLOUD }));

before(async () => {
  db = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await openDatabase(db.getUri('greenfarm_security_test'), undefined, { autoIndex: false });
  await prepareDatabase();
  await Category.create([{ name: 'Fruit', slug: 'fruit' }]);
  await admin.post('/api/auth/admin/login').set(header).send(credentials).expect(200);
  const sellerId = (await seller.post('/api/auth/register').set(header)
    .send({ fullName: 'Ama Seller', email: 'ama.seller@example.test', password: 'Vendor-user-123' }).expect(201)).body.user._id as string;
  shopperId = (await shopper.post('/api/auth/register').set(header)
    .send({ fullName: 'Kofi Shopper', email: 'kofi.shopper@example.test', password: 'Shopper-user-123' }).expect(201)).body.user._id as string;
  const vendor = (await admin.post('/api/admin/vendors').set(header).send({ name: 'Ama Farm', slug: 'ama-farm' }).expect(201)).body.vendor as { _id: string };
  vendorId = vendor._id;
  await admin.patch(`/api/admin/vendors/${vendor._id}/status`).set(header).send({ status: 'approved' }).expect(200);
  await admin.put(`/api/admin/vendors/${vendor._id}/members/${sellerId}`).set(header).send({ active: true }).expect(200);
  workspace = '/api/vendors/ama-farm';
});
after(async () => { await mongoose.disconnect(); await db?.stop(); });

test('logged error messages lose email addresses, credentials and tokens', async (context) => {
  const message = safeMessage(new Error('The mail server refused the recipient: 550 <ama.owusu@example.com> mongodb+srv://app:Pa55word@cluster0.example.net '
    + 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJlLXNpZ25hdHVyZQ reset ' + 'k'.repeat(40)));
  assert.doesNotMatch(message, /ama\.owusu|Pa55word|eyJhbGci|k{32}/);
  assert.match(message, /\[email\]/);
  assert.match(message, /mongodb\+srv:\/\/\[credentials\]@cluster0/);
  assert.ok(message.length <= 200);

  // Background tasks (order and seller emails) log through it.
  const logged: string[] = [];
  context.mock.method(console, 'error', (...parts: unknown[]) => { logged.push(parts.join(' ')); });
  await inBackground('Order email (Confirmed)', async () => { throw new Error('550 5.1.1 <esi@example.org>: Recipient address rejected'); });
  assert.equal(logged.length, 1);
  assert.match(logged[0]!, /^Order email \(Confirmed\) failed:/);
  assert.doesNotMatch(logged[0]!, /esi@example\.org/);
});

test("seller pictures must be uploaded to the store, so a seller's server never sees who views a listing", async (context) => {
  // Without Cloudinary (local development) nothing can be uploaded, so HTTPS addresses still work; HTTP never does.
  await seller.post(`${workspace}/products`).set(header).send({ ...fields, name: 'Plain', image: 'http://example.com/a.webp' }).expect(400);
  const legacy = (await seller.post(`${workspace}/products`).set(header)
    .send({ ...fields, name: 'Linked mangoes', image: 'https://example.com/mango.webp', gallery: ['https://example.com/mango-2.webp'] }).expect(201)).body.product as { _id: string };

  withCloudinary(context);
  // Another website: refused for the main photo and for extra photos, with a message saying to upload it.
  const linked = await seller.post(`${workspace}/products`).set(header).send({ ...fields, name: 'Tracked', image: 'https://tracker.example/pixel.webp' }).expect(400);
  assert.match(linked.body.message, /uploaded here/);
  await seller.post(`${workspace}/products`).set(header)
    .send({ ...fields, name: 'Tracked gallery', image: hosted('ok'), gallery: ['https://tracker.example/pixel.webp'] }).expect(400);
  // Another Cloudinary account is someone else's server too.
  await seller.post(`${workspace}/products`).set(header)
    .send({ ...fields, name: 'Other cloud', image: 'https://res.cloudinary.com/someone-else/image/upload/a.webp' }).expect(400);
  // A picture uploaded to the store is accepted.
  await seller.post(`${workspace}/products`).set(header).send({ ...fields, name: 'Uploaded', image: hosted('uploaded') }).expect(201);

  // An older listing that links elsewhere keeps its photos when only its price changes, but can't take a new link.
  await seller.patch(`${workspace}/products/${legacy._id}`).set(header)
    .send({ price: 25, image: 'https://example.com/mango.webp', gallery: ['https://example.com/mango-2.webp'] }).expect(200);
  await seller.patch(`${workspace}/products/${legacy._id}`).set(header).send({ image: 'https://tracker.example/new.webp' }).expect(400);
  await seller.patch(`${workspace}/products/${legacy._id}`).set(header).send({ image: hosted('replacement') }).expect(200);
  assert.equal((await Product.findById(legacy._id).lean())!.image, hosted('replacement'));

  // The business logo and cover follow the same rule.
  const profile = { businessName: 'Ama Farm', description: 'Fresh fruit from Ama', location: 'Accra', businessCategory: 'Groceries' };
  await seller.patch(`${workspace}/profile`).set(header).send({ ...profile, logo: 'https://tracker.example/logo.png' }).expect(400);
  await seller.patch(`${workspace}/profile`).set(header).send({ ...profile, coverImage: 'https://tracker.example/cover.png' }).expect(400);
  await seller.patch(`${workspace}/profile`).set(header).send({ ...profile, logo: hosted('logo'), coverImage: hosted('cover') }).expect(200);
  // Saving again with the same pictures is fine.
  await seller.patch(`${workspace}/profile`).set(header).send({ ...profile, logo: hosted('logo'), coverImage: hosted('cover') }).expect(200);
});

test('an upload form with extra text fields is refused before anything is uploaded', async (context) => {
  withCloudinary(context);
  const upload = context.mock.method(cloudinary.uploader, 'upload_stream', ((_options: unknown, done: (error: unknown, result: unknown) => void) =>
    ({ end: () => done(undefined, { secure_url: hosted('uploaded-photo') }) })) as never);
  const { png } = fixture;
  let request = seller.post(`${workspace}/uploads/product-image`).set(header);
  for (let index = 0; index < 8; index++) request = request.field(`padding${index}`, 'x');
  await request.attach('image', png, { filename: 'a.png', contentType: 'image/png' }).expect(400);
  // A field longer than 1 KB is refused too.
  await seller.post(`${workspace}/uploads/product-image`).set(header).field('note', 'x'.repeat(2048))
    .attach('image', png, { filename: 'a.png', contentType: 'image/png' }).expect(400);
  assert.equal(upload.mock.callCount(), 0);
  // The same photo on its own goes through.
  const accepted = await seller.post(`${workspace}/uploads/product-image`).set(header).attach('image', png, { filename: 'a.png', contentType: 'image/png' }).expect(201);
  assert.equal(accepted.body.url, hosted('uploaded-photo'));
  assert.equal(upload.mock.callCount(), 1);
});

test('platform operations outside the seller area are recorded with the operator who made them', async () => {
  // A delegated operator with customer, catalogue, content, delivery and audit permissions.
  const email = 'operator@example.test';
  const temporaryPassword = 'Temporary-operator-123';
  await admin.post('/api/admin/administrators').set(header).send({ fullName: 'Operator', email, temporaryPassword,
    permissions: ['customers:write', 'catalog:write', 'categories:manage', 'marketplace:manage', 'delivery:write', 'orders:read', 'activity:read'] }).expect(201);
  await operatorAgent.post('/api/auth/admin/login').set(header).send({ email, password: temporaryPassword }).expect(200);
  const chosen = 'Chosen-operator-password-123';
  await operatorAgent.patch('/api/admin/account/password').set(header).send({ currentPassword: temporaryPassword, newPassword: chosen, confirmPassword: chosen }).expect(200);

  // Customers: opening the record and deactivating the account.
  await operatorAgent.get(`/api/admin/customers/${shopperId}`).expect(200);
  await operatorAgent.patch(`/api/admin/customers/${shopperId}/status`).set(header).send({ isActive: false }).expect(200);
  // Sending the same status again changes nothing and records nothing.
  await operatorAgent.patch(`/api/admin/customers/${shopperId}/status`).set(header).send({ isActive: false }).expect(200);
  await operatorAgent.patch(`/api/admin/customers/${shopperId}/status`).set(header).send({ isActive: true }).expect(200);

  // GreenFarm's own catalogue and the categories.
  const product = (await operatorAgent.post('/api/products').set(header).send({ ...fields, name: 'GreenFarm Pawpaw', image: 'https://example.com/p.webp' }).expect(201)).body.product as { _id: string };
  await operatorAgent.patch(`/api/products/${product._id}`).set(header).send({ price: 22 }).expect(200);
  await operatorAgent.delete(`/api/products/${product._id}`).set(header).expect(200);
  const category = (await operatorAgent.post('/api/categories').set(header).send({ name: 'Herbs' }).expect(201)).body.category as { _id: string };
  await operatorAgent.patch(`/api/categories/${category._id}`).set(header).send({ isActive: false }).expect(200);
  await operatorAgent.delete(`/api/categories/${category._id}`).set(header).expect(200);

  // A delivery partner's application: the decision names the operator, not the super admin.
  const partner = (await browser(app).post('/api/delivery/application').set(header).send(application('yaw.rider@example.test')).expect(201)).body.application as { _id: string };
  await operatorAgent.patch(`/api/admin/delivery/applications/${partner._id}/status`).set(header).send({ status: 'Approved' }).expect(200);
  await operatorAgent.post(`/api/admin/delivery/applications/${partner._id}/activation-code`).set(header).expect(200);
  const reviewed = (await DeliveryPartner.findById(partner._id).lean())!;
  assert.equal(reviewed.approvedBy, email);
  assert.ok(reviewed.statusHistory.slice(1).every((entry) => entry.by === email));

  // GreenFarm's own order: opening it is recorded (an independent seller's goes to that seller's activity log).
  const { insertedId: orderId } = await Order.collection.insertOne({
    user: new mongoose.Types.ObjectId(shopperId), number: 'GF1001', status: 'Order Placed', total: 10, subtotal: 10, deliveryFee: 0, tax: 0,
    items: [], statusHistory: [], cancelReason: '', isPaid: false, createdAt: new Date(), updatedAt: new Date(),
  });
  await operatorAgent.get(`/api/admin/orders/${orderId}`).expect(200);

  const operations = await PlatformOperation.find().sort({ _id: 1 }).lean();
  assert.deepEqual(operations.map((operation) => operation.action), [
    'customer-viewed', 'customer-status-changed', 'customer-status-changed',
    'catalogue-product-created', 'catalogue-product-updated', 'catalogue-product-deleted',
    'category-created', 'category-updated', 'category-deleted',
    'partner-application-reviewed', 'partner-activation-code-issued', 'order-inspected',
  ]);
  assert.ok(operations.every((operation) => operation.actorEmail === email));
  assert.deepEqual(operations.filter((operation) => operation.action === 'customer-status-changed').map((operation) => operation.status), ['inactive', 'active']);
  assert.equal(operations.find((operation) => operation.action === 'catalogue-product-deleted')!.subject!.label, 'GreenFarm Pawpaw');
  // A customer is recorded by account ID only.
  assert.deepEqual(operations.filter((operation) => operation.subject!.kind === 'customer').map((operation) => operation.subject!.label), ['', '', '']);

  // The audit log shows them under "operations", joined to the order, and never names the customer.
  const { entries } = (await operatorAgent.get('/api/admin/audit-log').query({ kind: 'operations' }).expect(200)).body as
    { entries: { action: string; kind: string; actor: string; order?: { number: string }; subject?: { kind: string; label: string } }[] };
  assert.equal(entries.length, operations.length);
  assert.ok(entries.every((entry) => entry.kind === 'operations' && entry.actor === email));
  assert.equal(entries.find((entry) => entry.action === 'order-inspected')!.order!.number, 'GF1001');
  const text = JSON.stringify(entries);
  assert.doesNotMatch(text, /Kofi|kofi\.shopper@example\.test/);
  // And they are part of "all".
  const all = (await operatorAgent.get('/api/admin/audit-log').expect(200)).body.entries as { kind: string }[];
  assert.ok(all.some((entry) => entry.kind === 'operations'));
});

test('banners and storefront content changes are recorded', async () => {
  const banner = { name: 'Dairy week', placement: 'home-top', title: 'Dairy week', description: 'Save on milk',
    image: 'https://res.cloudinary.com/demo/image/upload/milk.png', buttonText: 'Shop dairy', buttonLink: '/products?category=dairy-eggs', active: true };
  const created = (await admin.post('/api/admin/banners').set(header).send(banner).expect(201)).body.banner as { _id: string };
  await admin.patch(`/api/admin/banners/${created._id}/status`).set(header).send({ active: false }).expect(200);
  await admin.delete(`/api/admin/banners/${created._id}`).set(header).expect(200);
  const recorded = await PlatformOperation.find({ 'subject.kind': 'banner' }).sort({ _id: 1 }).lean();
  assert.deepEqual(recorded.map((operation) => [operation.action, operation.status ?? null]),
    [['banner-created', 'shown'], ['banner-status-changed', 'hidden'], ['banner-deleted', null]]);
  assert.ok(recorded.every((operation) => operation.actorEmail === credentials.email && operation.actorId === 'admin'));
});
