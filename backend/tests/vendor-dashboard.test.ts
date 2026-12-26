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
import Category from '../models/Category.js';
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
  // Seller listings must use an existing global category (Phase 10).
  await Category.create({ name: 'Fruit', slug: 'fruit' });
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
  assert.deepEqual(overview.products, { total: 2, active: 1, awaitingReview: 0, drafts: 1, lowStock: 1, outOfStock: 0, lowStockBelow: 10 });
  assert.deepEqual(overview.orders, { total: 3, open: 1, needsAction: 1, preorders: 0, completed: 1, cancelled: 1 });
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
  await admin.patch(`/api/admin/vendors/${vendorA._id}/status`).set(header).send({ status: 'suspended', reason: 'Checking documents.', openOrders: 'keep' }).expect(200);
  await alice.get('/api/vendors/farm-a/overview').expect(404);
});

test('sellers filter listings by state and archive instead of deleting, only within their own business', async () => {
  const seller = browser(app);
  const rival = browser(app);
  const helper = browser(app);
  const register = async (agent: typeof seller, name: string) => (await agent.post('/api/auth/register').set(header)
    .send({ fullName: `${name} Seller`, email: `${name}@example.test`, password: 'Vendor-user-123' }).expect(201)).body.user._id as string;
  const [sellerId, rivalId, helperId] = [await register(seller, 'esi'), await register(rival, 'yaw'), await register(helper, 'abena')];
  const provision = async (slug: string) => {
    const vendor = (await admin.post('/api/admin/vendors').set(header).send({ name: slug, slug }).expect(201)).body.vendor;
    await admin.patch(`/api/admin/vendors/${vendor._id}/status`).set(header).send({ status: 'approved' }).expect(200);
    return vendor as { _id: string };
  };
  const shop = await provision('esi-greens');
  const other = await provision('yaw-greens');
  const grant = (vendorId: string, userId: string, body: object) =>
    admin.put(`/api/admin/vendors/${vendorId}/members/${userId}`).set(header).send({ active: true, ...body }).expect(200);
  await grant(shop._id, sellerId, {});
  await grant(other._id, rivalId, {});
  await grant(shop._id, helperId, { role: 'fulfilment' });

  const create = async (name: string, publicationStatus: string) => (await seller.post('/api/vendors/esi-greens/products').set(header)
    .send({ ...fields, name, stock: 5, publicationStatus }).expect(201)).body.product as { _id: string };
  const live = await create('Live yams', 'published');
  const draft = await create('Draft yams', 'draft');
  const review = await create('Review yams', 'published');
  const rivalItem = (await rival.post('/api/vendors/yaw-greens/products').set(header).send({ ...fields, name: 'Rival yams', stock: 5 }).expect(201)).body.product;
  await Product.updateOne({ _id: live._id }, { moderationStatus: 'approved' });

  const names = async (query = '') => ((await seller.get(`/api/vendors/esi-greens/products${query}`).expect(200)).body.products as { name: string }[])
    .map(product => product.name).sort();
  assert.deepEqual(await names(), ['Draft yams', 'Live yams', 'Review yams']);
  assert.deepEqual(await names('?listing=live'), ['Live yams']);
  assert.deepEqual(await names('?listing=draft'), ['Draft yams']);
  assert.deepEqual(await names('?listing=review'), ['Review yams']);
  await seller.get('/api/vendors/esi-greens/products?listing=everything').expect(400);
  // The platform catalogue route is unchanged by the seller-only filter.
  await admin.get('/api/products?listing=nonsense').expect(200);

  // Another seller's listing can't be archived, even by guessing its ID; a fulfilment member can't archive at all.
  await seller.delete(`/api/vendors/esi-greens/products/${rivalItem._id}`).set(header).expect(404);
  await rival.delete(`/api/vendors/esi-greens/products/${live._id}`).set(header).expect(404);
  await helper.delete(`/api/vendors/esi-greens/products/${live._id}`).set(header).expect(403);
  assert.equal((await Product.findById(rivalItem._id))!.publicationStatus, 'draft');

  const archived = (await seller.delete(`/api/vendors/esi-greens/products/${live._id}`).set(header).expect(200)).body.product;
  assert.equal(archived.publicationStatus, 'archived');
  assert.ok(await Product.exists({ _id: live._id }), 'archiving keeps the record for past orders');
  assert.deepEqual(await names(), ['Draft yams', 'Review yams']);
  assert.deepEqual(await names('?listing=archived'), ['Live yams']);
  assert.equal((await seller.get('/api/vendors/esi-greens/products/stats').expect(200)).body.stats.total, 2);
  await anonymous.get(`/api/products/${live._id}`).expect(404);
  const activity = (await seller.get('/api/vendors/esi-greens/activity').expect(200)).body.activity;
  assert.ok(activity.some((event: { action: string; targetProductId?: string }) => event.action === 'product-archived' && event.targetProductId === live._id));
  // Restoring is an edit back to draft.
  await seller.patch(`/api/vendors/esi-greens/products/${live._id}`).set(header).send({ publicationStatus: 'draft' }).expect(200);
  assert.deepEqual(await names('?listing=archived'), []);
  void draft; void review;

  // Uploads: signed in, a member with the right permission, and a real image file.
  await anonymous.post('/api/vendors/esi-greens/uploads/product-image').set(header).expect(401);
  await helper.post('/api/vendors/esi-greens/uploads/product-image').set(header).attach('image', Buffer.from('x'), 'a.png').expect(403);
  await helper.post('/api/vendors/esi-greens/uploads/profile-image').set(header).attach('image', Buffer.from('x'), 'a.png').expect(403);
  await rival.post('/api/vendors/esi-greens/uploads/product-image').set(header).attach('image', Buffer.from('x'), 'a.png').expect(404);
  const fake = await seller.post('/api/vendors/esi-greens/uploads/product-image').set(header)
    .attach('image', Buffer.from('not really a picture'), { filename: 'photo.png', contentType: 'image/png' }).expect(400);
  assert.match(fake.body.message, /couldn't verify this file's format/);
  await seller.post('/api/vendors/esi-greens/uploads/product-image').set(header).expect(400);
  // The cover image has its own route with a larger limit (8 MB, config/uploadPolicies.ts), under the same permission.
  await helper.post('/api/vendors/esi-greens/uploads/cover-image').set(header).attach('image', Buffer.from('x'), 'a.png').expect(403);
  const bigButAllowed = await seller.post('/api/vendors/esi-greens/uploads/cover-image').set(header)
    .attach('image', Buffer.alloc(6 * 1024 * 1024), { filename: 'cover.png', contentType: 'image/png' }).expect(400);
  assert.match(bigButAllowed.body.message, /couldn't verify this file's format/, 'over the logo limit is accepted for a cover, then checked as a picture');
  const tooBig = await seller.post('/api/vendors/esi-greens/uploads/cover-image').set(header)
    .attach('image', Buffer.alloc(8 * 1024 * 1024 + 1), { filename: 'cover.png', contentType: 'image/png' }).expect(413);
  assert.match(tooBig.body.message, /maximum allowed upload size/);
});

test('sellers see their own orders by stage and order details with only the customer\'s first name and area', async () => {
  const seller = browser(app);
  const rival = browser(app);
  const register = async (agent: typeof seller, name: string) => (await agent.post('/api/auth/register').set(header)
    .send({ fullName: `${name} Seller`, email: `${name}@example.test`, password: 'Vendor-user-123' }).expect(201)).body.user._id as string;
  const [sellerId, rivalId] = [await register(seller, 'akos'), await register(rival, 'kwame')];
  const provision = async (slug: string) => {
    const vendor = (await admin.post('/api/admin/vendors').set(header).send({ name: slug, slug }).expect(201)).body.vendor;
    await admin.patch(`/api/admin/vendors/${vendor._id}/status`).set(header).send({ status: 'approved' }).expect(200);
    return vendor as { _id: string };
  };
  const shop = await provision('akos-market');
  const other = await provision('kwame-market');
  await admin.put(`/api/admin/vendors/${shop._id}/members/${sellerId}`).set(header)
    .send({ active: true, role: 'manager', permissions: ['catalog:read', 'catalog:write', 'orders:read', 'orders:write'] }).expect(200);
  await admin.put(`/api/admin/vendors/${other._id}/members/${rivalId}`).set(header).send({ active: true }).expect(200);
  const item = (await seller.post('/api/vendors/akos-market/products').set(header).send({ ...fields, name: 'Plantain', stock: 50 }).expect(201)).body.product;

  const place = (vendorId: string, status: OrderStatus) => Order.create({
    user: sellerId, vendorId, status, paymentMethod: 'cash', subtotal: 40, deliveryFee: 10, tax: 0, total: 50, deliveryOtp: '654321',
    customer: { name: 'Adjoa Serwaa Boateng', email: 'adjoa@example.test', phone: '0201234567' },
    shippingAddress: { fullName: 'Adjoa Serwaa Boateng', phone: '0201234567', addressLine1: '12 Palm Street', city: 'Kumasi', region: 'Ashanti', digitalAddress: 'AK-123-4567' },
    deliveryInstructions: 'Call me at the gate', statusHistory: [{ status, note: 'Staff note with private details' }],
    items: [{ product: item._id, name: 'Plantain', image: fields.image, unit: 'kg', price: 20, quantity: 2 }],
  });
  const placed = await place(shop._id, 'Order Placed');
  await place(shop._id, 'Delivered');
  await place(shop._id, 'Cancelled');
  const rivalOrder = await place(other._id, 'Order Placed');

  const stage = async (name: string) => (await seller.get(`/api/vendors/akos-market/history?stage=${name}`).expect(200)).body.orders.map((order: { status: string }) => order.status);
  assert.deepEqual(await stage('needs-action'), ['Order Placed']);
  assert.deepEqual(await stage('completed'), ['Delivered']);
  assert.deepEqual(await stage('cancelled'), ['Cancelled']);
  assert.equal((await stage('all')).length, 3);
  await seller.get('/api/vendors/akos-market/history?stage=lost').expect(400);

  const detail = (await seller.get(`/api/vendors/akos-market/history/${placed._id}`).expect(200)).body.order;
  assert.deepEqual(detail.customer, { firstName: 'Adjoa' });
  assert.equal(detail.deliveryArea, 'Kumasi, Ashanti');
  assert.equal(detail.canUpdate, true);
  assert.deepEqual(Object.keys(detail.timeline[0]).sort(), ['at', 'status']);
  // Nothing that identifies or locates the customer, and no delivery code, rider or staff notes.
  const text = JSON.stringify(detail);
  for (const secret of ['Serwaa', 'Boateng', 'adjoa@', '0201234567', 'Palm Street', 'AK-123', 'Call me', '654321', 'Staff note'])
    assert.ok(!text.includes(secret), `order detail must not include ${secret}`);

  // Another business's order is invisible, whoever asks and however the ID is supplied.
  await seller.get(`/api/vendors/akos-market/history/${rivalOrder._id}`).expect(404);
  await rival.get(`/api/vendors/akos-market/history/${placed._id}`).expect(404);
  await seller.get('/api/vendors/akos-market/history/not-an-id').expect(400);
  await seller.patch(`/api/vendors/akos-market/orders/${rivalOrder._id}/status`).set(header).send({ status: 'Confirmed' }).expect(404);
  // A suspended business can still read its own order details.
  await admin.patch(`/api/admin/vendors/${shop._id}/status`).set(header).send({ status: 'suspended', reason: 'Checking documents.', openOrders: 'keep' }).expect(200);
  await seller.get(`/api/vendors/akos-market/history/${placed._id}`).expect(200);
});

test('seller analytics cover a chosen period of the business\'s own orders, and owners see who is on their team', async () => {
  const owner = browser(app);
  const staff = browser(app);
  const rival = browser(app);
  const register = async (agent: typeof owner, name: string) => (await agent.post('/api/auth/register').set(header)
    .send({ fullName: `${name} Person`, email: `${name}@example.test`, password: 'Vendor-user-123' }).expect(201)).body.user._id as string;
  const [ownerId, staffId, rivalId] = [await register(owner, 'efo'), await register(staff, 'dela'), await register(rival, 'senam')];
  const provision = async (slug: string) => {
    const vendor = (await admin.post('/api/admin/vendors').set(header).send({ name: slug, slug, ownerId: slug === 'efo-farm' ? ownerId : rivalId }).expect(201)).body.vendor;
    await admin.patch(`/api/admin/vendors/${vendor._id}/status`).set(header).send({ status: 'approved' }).expect(200);
    return vendor as { _id: string };
  };
  const farm = await provision('efo-farm');
  const other = await provision('senam-farm');
  await admin.put(`/api/admin/vendors/${farm._id}/members/${staffId}`).set(header).send({ active: true, role: 'catalog' }).expect(200);

  const item = (await owner.post('/api/vendors/efo-farm/products').set(header).send({ ...fields, name: 'Cassava', stock: 90 }).expect(201)).body.product;
  const order = (vendorId: string, status: OrderStatus, subtotal: number, daysAgo: number) => Order.create({
    user: ownerId, vendorId, status, paymentMethod: 'cash', subtotal, deliveryFee: 5, tax: 0, total: subtotal + 5, deliveryOtp: '111111',
    customer: { name: 'Buyer', email: 'buyer@example.test' }, createdAt: new Date(Date.now() - daysAgo * 86_400_000),
    items: [{ product: item._id, name: 'Cassava', image: fields.image, unit: 'kg', price: subtotal / 2, quantity: 2 }],
  });
  await order(farm._id, 'Delivered', 30, 0);
  await order(farm._id, 'Order Placed', 10, 2);
  await order(farm._id, 'Cancelled', 50, 1);
  await order(farm._id, 'Delivered', 70, 20);
  await order(other._id, 'Delivered', 999, 0);

  const week = (await owner.get('/api/vendors/efo-farm/analytics?days=7').expect(200)).body;
  assert.deepEqual(week.period, { days: 7, orders: 2, cancelled: 1, grossSales: 40, averageOrder: 20 });
  assert.equal(week.daily.length, 7);
  assert.equal(week.daily.reduce((sum: number, day: { sales: number }) => sum + day.sales, 0), 40);
  assert.equal(week.daily.at(-1).sales, 30);
  assert.deepEqual(week.topProducts, [{ productId: item._id, name: 'Cassava', quantity: 4, sales: 40 }]);
  assert.equal((await owner.get('/api/vendors/efo-farm/analytics?days=30').expect(200)).body.period.grossSales, 110);
  await owner.get('/api/vendors/efo-farm/analytics?days=365').expect(400);
  await staff.get('/api/vendors/efo-farm/analytics').expect(403);

  const team = (await owner.get('/api/vendors/efo-farm/members').expect(200)).body.members;
  assert.deepEqual(team.map((member: { email: string }) => member.email).sort(), ['dela@example.test', 'efo@example.test']);
  assert.ok(team.every((member: { name: string }) => member.name.endsWith('Person')));
  await staff.get('/api/vendors/efo-farm/members').expect(403);
  await rival.get('/api/vendors/efo-farm/members').expect(404);
});
