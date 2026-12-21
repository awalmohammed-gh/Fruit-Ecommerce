/**
 * Live changes (services/liveChanges.ts) against an isolated in-memory MongoDB replica set, never the real database.
 * Covers: signed-out requests are refused; the admin's orders mark moves when a customer checks out, when staff change
 * an order and when many orders are updated at once, and stays put when pages are only viewed; the answer holds times
 * only, no order data; each duty gets the mark only when it works from orders (orders, delivery, finance; the Super
 * Admin always; nobody before changing the temporary password); a seller's mark moves only for their own business's
 * orders, a catalogue-only member gets none, and another business, a forged vendor header and a suspended business are
 * refused; and the check is answered from the index alone, without reading any order.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import Order, { type OrderStatus } from '../models/Order.js';
import Category from '../models/Category.js';
import { browser } from './agent.js';
import { header } from './partners.js';

type Agent = ReturnType<typeof browser>;
interface Marks { orders?: string }
const adminLogin = { email: 'owner@greenfarm.test', password: 'Static-admin-pass' };
const password = 'Test-password-123';
let app: ReturnType<typeof createApp>;
let database: MongoMemoryReplSet;
let admin: Agent, ama: Agent;
let product: string, addressId: string;

before(async () => {
  app = createApp({ jwtSecret: randomBytes(48).toString('hex'), authLimit: 1000, secureCookies: false, sameSite: 'lax', admin: adminLogin, origins: ['https://shop.greenfarm.test'] });
  [admin, ama] = [browser(app), browser(app)];
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('greenfarm_live_changes_test'));
  await Order.createIndexes();
  await Category.create({ name: 'Fruit', slug: 'fruit' });
  await admin.post('/api/auth/admin/login').set(header).send(adminLogin).expect(200);
  product = (await admin.post('/api/products').set(header).send({ description: 'Fresh', image: 'https://example.com/item.png', unit: '1kg',
    category: 'fruit', isOrganic: false, name: 'Mango', price: 20, stock: 5000 }).expect(201)).body.product._id;
  await ama.post('/api/auth/register').set(header).send({ fullName: 'Ama Owusu', email: 'ama-live@example.com', phone: '0241234567', password }).expect(201);
  addressId = (await ama.post('/api/addresses').set(header).send({ label: 'Home', fullName: 'Ama Owusu', phone: '0241234567', addressLine1: '4 Oxford Street', city: 'Accra', region: 'Greater Accra' }).expect(201)).body.addresses[0]._id;
});
after(async () => { await mongoose.disconnect(); await database?.stop(); });

const marks = async (agent: Agent, path = '/api/admin/overview/changes'): Promise<Marks> => {
  const response = await agent.get(path).expect(200);
  assert.equal(response.headers['cache-control'], 'private, no-store');
  return response.body.changes;
};
const place = async () => (await ama.post('/api/orders').set(header).send({ addressId, paymentMethod: 'cash', items: [{ productId: product, quantity: 1 }] }).expect(201)).body.order;
// Changes made in the same millisecond share a time; wait a little so each step is told apart.
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

test('signed-out requests are refused', async () => {
  await browser(app).get('/api/admin/overview/changes').expect(401);
  await browser(app).get('/api/vendors/anything/changes').expect(401);
});

test("the admin's orders mark moves when orders change, and stays put when they are only viewed", async () => {
  const empty = await marks(admin);
  assert.deepEqual(Object.keys(empty), ['orders'], 'times only: one mark per area, nothing else');
  assert.match(empty.orders!, /^\d+$/);

  const order = await place();
  await tick();
  const placed = await marks(admin);
  assert.notEqual(placed.orders, empty.orders, 'a customer checking out moves it');
  assert.equal(JSON.stringify(placed).includes(order.number), false, 'no order data');

  // Viewing the orders, the order, the dashboard and the marks themselves changes nothing.
  await admin.get('/api/admin/orders').expect(200);
  await admin.get(`/api/admin/orders/${order._id}`).expect(200);
  await admin.get('/api/admin/overview').expect(200);
  await admin.get('/api/admin/overview/attention?status=pending&limit=6').expect(200);
  await ama.get(`/api/orders/${order._id}`).expect(200);
  assert.deepEqual(await marks(admin), placed);

  await tick();
  await admin.patch(`/api/admin/orders/${order._id}/status`).set(header).send({ status: 'Confirmed' }).expect(200);
  const confirmed = await marks(admin);
  assert.notEqual(confirmed.orders, placed.orders, 'staff changing an order moves it');

  // A refused change (moving backwards) saves nothing, so nothing moves.
  await admin.patch(`/api/admin/orders/${order._id}/status`).set(header).send({ status: 'Order Placed' }).expect(409);
  assert.deepEqual(await marks(admin), confirmed);

  // Several orders updated at once (as hand-ins and payouts do) move it too.
  await tick();
  await Order.updateMany({ _id: order._id }, { $set: { 'customer.phone': '0240000001' } });
  assert.notEqual((await marks(admin)).orders, confirmed.orders);
  await Order.deleteMany({});
});

test('each duty gets the orders mark only when it works from orders', async () => {
  const { STAFF_JOBS } = await import(new URL('../../frontend/src/pages/admin/lib/staffJobs.ts', import.meta.url).href) as { STAFF_JOBS: { key: string; permissions: string[] }[] };
  const sees: Record<string, boolean> = { orders: true, delivery: true, finance: true, vendors: false, products: false, customers: false, marketing: false, reports: false };
  for (const { key, permissions } of STAFF_JOBS) {
    const agent = browser(app), email = `${key}-live@greenfarm.test`, temporaryPassword = 'Temporary-pass-123', own = 'Permanent-pass-456';
    await admin.post('/api/admin/administrators').set(header).send({ fullName: key, email, temporaryPassword, permissions }).expect(201);
    await agent.post('/api/auth/admin/login').set(header).send({ email, password: temporaryPassword }).expect(200);
    assert.deepEqual(await marks(agent), {}, `${key} before changing the password works in no duty`);
    await agent.patch('/api/admin/account/password').set(header).send({ currentPassword: temporaryPassword, newPassword: own, confirmPassword: own }).expect(200);
    assert.equal('orders' in await marks(agent), sees[key], key);
  }
  assert.ok((await marks(admin)).orders, 'the Super Admin always');
});

test("a seller's mark moves only for their own business's orders", async () => {
  const register = async (agent: Agent, name: string) => (await agent.post('/api/auth/register').set(header)
    .send({ fullName: `${name} Seller`, email: `${name}-live@example.test`, password: 'Vendor-user-123' }).expect(201)).body.user._id as string;
  const [alice, bob, carol] = [browser(app), browser(app), browser(app)];
  const [aliceId, bobId, carolId] = [await register(alice, 'alice'), await register(bob, 'bob'), await register(carol, 'carol')];
  const provision = async (slug: string) => {
    const vendor = (await admin.post('/api/admin/vendors').set(header).send({ name: slug, slug }).expect(201)).body.vendor;
    await admin.patch(`/api/admin/vendors/${vendor._id}/status`).set(header).send({ status: 'approved' }).expect(200);
    return vendor as { _id: string };
  };
  const [farmA, farmB] = [await provision('farm-live-a'), await provision('farm-live-b')];
  const grant = (vendorId: string, userId: string, body: object) => admin.put(`/api/admin/vendors/${vendorId}/members/${userId}`).set(header).send({ active: true, ...body }).expect(200);
  await grant(farmA._id, aliceId, { role: 'manager', permissions: ['catalog:read', 'catalog:write', 'orders:read', 'orders:write'] });
  await grant(farmA._id, carolId, { role: 'catalog' });
  await grant(farmB._id, bobId, {});
  const fields = { description: 'Fresh produce', price: 20, category: 'fruit', unit: 'kg', image: 'https://example.com/fruit.webp' };
  const listing = (await alice.post('/api/vendors/farm-live-a/products').set(header).send({ ...fields, name: 'Few mangoes', stock: 50 }).expect(201)).body.product;
  const order = (vendorId: string, status: OrderStatus) => Order.create({
    user: aliceId, customer: { name: 'Kwame Mensah', email: 'kwame@example.test', phone: '0240000000' }, paymentMethod: 'cash', subtotal: 20, deliveryFee: 10,
    tax: 0, total: 30, deliveryOtp: '123456', status, vendorId, items: [{ product: listing._id, name: 'Produce', image: fields.image, unit: 'kg', price: 20, quantity: 1 }],
  });
  const seller = (agent: Agent, slug: string) => marks(agent, `/api/vendors/${slug}/changes`);

  assert.deepEqual(await seller(alice, 'farm-live-a'), { orders: '0' }, 'no orders yet');
  const first = await order(farmA._id, 'Order Placed');
  await tick();
  const a1 = await seller(alice, 'farm-live-a'), b1 = await seller(bob, 'farm-live-b');
  assert.notEqual(a1.orders, '0', "an order for Farm A moves Farm A's mark");
  assert.equal(b1.orders, '0', "but not Farm B's");

  await order(farmB._id, 'Order Placed');
  await tick();
  assert.deepEqual(await seller(alice, 'farm-live-a'), a1, "Farm B's order doesn't move Farm A's mark");
  const b2 = await seller(bob, 'farm-live-b');
  assert.notEqual(b2.orders, '0');

  const confirm = await alice.patch(`/api/vendors/farm-live-a/orders/${first._id}/status`).set(header).send({ status: 'Confirmed' });
  assert.equal(confirm.status, 200, JSON.stringify(confirm.body));
  await tick();
  assert.notEqual((await seller(alice, 'farm-live-a')).orders, a1.orders, 'the seller confirming moves their own mark');
  assert.deepEqual(await seller(bob, 'farm-live-b'), b2);

  // A catalogue-only member gets no orders mark.
  assert.deepEqual(await seller(carol, 'farm-live-a'), {});
  // Another business's address, a forged vendor ID, and a suspended business are refused.
  await bob.get('/api/vendors/farm-live-a/changes').expect(404);
  await alice.get('/api/vendors/farm-live-b/changes').set('X-Vendor-Id', farmA._id).expect(404);
  await admin.patch(`/api/admin/vendors/${farmB._id}/status`).set(header).send({ status: 'suspended', reason: 'Checking the business documents.' }).expect(200);
  await bob.get('/api/vendors/farm-live-b/changes').expect(404);
});

test('the check is answered from the index alone, however many orders there are', async () => {
  const vendorId = new mongoose.Types.ObjectId();
  const now = Date.now();
  await Order.collection.insertMany(Array.from({ length: 400 }, (_, index) => ({
    user: new mongoose.Types.ObjectId(), customer: { name: 'Bulk', email: 'bulk@example.test', phone: '' }, items: [], paymentMethod: 'cash',
    subtotal: 1, deliveryFee: 0, tax: 0, total: 1, status: 'Delivered', vendorId: index % 2 ? vendorId : new mongoose.Types.ObjectId(),
    createdAt: new Date(now - index * 1000), updatedAt: new Date(now - index * 1000),
  })));
  for (const where of [{}, { vendorId }]) {
    const plan = await Order.find(where, { updatedAt: 1, _id: 0 }).sort({ updatedAt: -1 }).limit(1).explain('executionStats') as unknown as
      { executionStats: { totalDocsExamined: number; totalKeysExamined: number } };
    assert.equal(plan.executionStats.totalDocsExamined, 0, `no order is read for ${JSON.stringify(where)}`);
    assert.ok(plan.executionStats.totalKeysExamined <= 2, `about one index entry is read for ${JSON.stringify(where)}`);
  }
  assert.equal((await marks(admin)).orders, String(now));
  await Order.deleteMany({});
});
