/**
 * Live changes (services/liveChanges.ts) against an isolated in-memory MongoDB replica set, never the real database.
 * Covers: signed-out requests are refused; the admin's orders mark moves when a customer checks out, when staff change
 * an order and when many orders are updated at once, and stays put when pages are only viewed; the answer holds times
 * only, no order data; each duty gets the orders mark only when it works from orders (orders, delivery, finance) and the
 * products mark only with the products duty (the Super Admin both; nobody before changing the temporary password); a
 * seller's marks move only for their own business, a catalogue-only member gets only products and an orders-only member
 * only orders; listing edits, stock, prices and moderation decisions move the products mark of the right people only;
 * another business, a forged vendor header and a suspended business are refused; deliveries move the delivery duty's
 * mark and the riders concerned, never another rider's; submitted seller applications and business decisions move the
 * vendors duty's mark while drafts don't; a member's business mark follows approvals, suspensions and role changes of
 * their own business only, whatever its status; and every check is answered from the index alone, without reading any
 * order, listing, delivery, rider, application or business.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import Order, { type OrderStatus } from '../models/Order.js';
import Product from '../models/Product.js';
import Category from '../models/Category.js';
import DeliveryAssignment from '../models/DeliveryAssignment.js';
import DeliveryPartner from '../models/DeliveryPartner.js';
import SellerApplication from '../models/SellerApplication.js';
import Vendor from '../models/Vendor.js';
import { browser } from './agent.js';
import { becomePartner, header } from './partners.js';

type Agent = ReturnType<typeof browser>;
interface Marks { orders?: string; products?: string; deliveries?: string; sellers?: string; business?: string }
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
  await Product.createIndexes();
  await Promise.all([DeliveryAssignment.createIndexes(), DeliveryPartner.createIndexes(), SellerApplication.createIndexes(), Vendor.createIndexes()]);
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
  assert.deepEqual(Object.keys(empty).sort(), ['deliveries', 'orders', 'products', 'sellers'], 'times only: one mark per area, nothing else');
  assert.match(empty.orders!, /^\d+$/);
  assert.match(empty.products!, /^\d+$/);

  const order = await place();
  await tick();
  const placed = await marks(admin);
  assert.notEqual(placed.orders, empty.orders, 'a customer checking out moves it');
  assert.notEqual(placed.products, empty.products, 'and the products mark, since it lowers the stock');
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
  assert.equal(confirmed.products, placed.products, 'but not the products mark: no listing changed');

  // A refused change (moving backwards) saves nothing, so nothing moves.
  await admin.patch(`/api/admin/orders/${order._id}/status`).set(header).send({ status: 'Order Placed' }).expect(409);
  assert.deepEqual(await marks(admin), confirmed);

  // Several orders updated at once (as hand-ins and payouts do) move it too.
  await tick();
  await Order.updateMany({ _id: order._id }, { $set: { 'customer.phone': '0240000001' } });
  assert.notEqual((await marks(admin)).orders, confirmed.orders);
  await Order.deleteMany({});
});

test('each duty gets only the marks of its own work', async () => {
  const { STAFF_JOBS } = await import(new URL('../../frontend/src/pages/admin/lib/staffJobs.ts', import.meta.url).href) as { STAFF_JOBS: { key: string; permissions: string[] }[] };
  const sees: Record<string, boolean> = { orders: true, delivery: true, finance: true, vendors: false, products: false, customers: false, marketing: false, reports: false };
  const seesProducts: Record<string, boolean> = { products: true };
  const seesDeliveries: Record<string, boolean> = { delivery: true };
  const seesSellers: Record<string, boolean> = { vendors: true };
  for (const { key, permissions } of STAFF_JOBS) {
    const agent = browser(app), email = `${key}-live@greenfarm.test`, temporaryPassword = 'Temporary-pass-123', own = 'Permanent-pass-456';
    await admin.post('/api/admin/administrators').set(header).send({ fullName: key, email, temporaryPassword, permissions }).expect(201);
    await agent.post('/api/auth/admin/login').set(header).send({ email, password: temporaryPassword }).expect(200);
    assert.deepEqual(await marks(agent), {}, `${key} before changing the password works in no duty`);
    await agent.patch('/api/admin/account/password').set(header).send({ currentPassword: temporaryPassword, newPassword: own, confirmPassword: own }).expect(200);
    const answer = await marks(agent);
    assert.equal('orders' in answer, sees[key], `${key}: orders`);
    assert.equal('products' in answer, seesProducts[key] ?? false, `${key}: products`);
    assert.equal('deliveries' in answer, seesDeliveries[key] ?? false, `${key}: deliveries`);
    assert.equal('sellers' in answer, seesSellers[key] ?? false, `${key}: sellers`);
    assert.equal('business' in answer, false, `${key}: never a seller's business mark`);
  }
  const owner = await marks(admin);
  assert.ok(owner.orders && owner.products && owner.deliveries && owner.sellers, 'the Super Admin always, all of them');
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

  assert.equal((await seller(alice, 'farm-live-a')).orders, '0', 'no orders yet');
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

  // A catalogue-only member gets the products mark only.
  assert.deepEqual(Object.keys(await seller(carol, 'farm-live-a')), ['products']);
  // Another business's address, a forged vendor ID, and a suspended business are refused.
  await bob.get('/api/vendors/farm-live-a/changes').expect(404);
  await alice.get('/api/vendors/farm-live-b/changes').set('X-Vendor-Id', farmA._id).expect(404);
  await admin.patch(`/api/admin/vendors/${farmB._id}/status`).set(header).send({ status: 'suspended', reason: 'Checking the business documents.', openOrders: 'keep' }).expect(200);
  await bob.get('/api/vendors/farm-live-b/changes').expect(404);
});

test("listing edits, stock, prices and moderation move the products mark of the right people only", async () => {
  const register = async (agent: Agent, name: string) => (await agent.post('/api/auth/register').set(header)
    .send({ fullName: `${name} Seller`, email: `${name}-products@example.test`, password: 'Vendor-user-123' }).expect(201)).body.user._id as string;
  const [esi, kojo, dan] = [browser(app), browser(app), browser(app)];
  const [esiId, kojoId, danId] = [await register(esi, 'esi'), await register(kojo, 'kojo'), await register(dan, 'dan')];
  const provision = async (slug: string) => {
    const vendor = (await admin.post('/api/admin/vendors').set(header).send({ name: slug, slug }).expect(201)).body.vendor;
    await admin.patch(`/api/admin/vendors/${vendor._id}/status`).set(header).send({ status: 'approved' }).expect(200);
    return vendor as { _id: string };
  };
  const [farmC, farmD] = [await provision('farm-live-c'), await provision('farm-live-d')];
  const grant = (vendorId: string, userId: string, body: object) => admin.put(`/api/admin/vendors/${vendorId}/members/${userId}`).set(header).send({ active: true, ...body }).expect(200);
  await grant(farmC._id, esiId, { role: 'manager', permissions: ['catalog:read', 'catalog:write', 'orders:read', 'orders:write'] });
  await grant(farmC._id, danId, { role: 'fulfilment', permissions: ['orders:read', 'orders:write'] });
  await grant(farmD._id, kojoId, { role: 'manager', permissions: ['catalog:read', 'catalog:write', 'orders:read', 'orders:write'] });
  const fields = { description: 'Fresh produce', price: 20, category: 'fruit', unit: 'kg', image: 'https://example.com/fruit.webp' };
  const seller = (agent: Agent, slug: string) => marks(agent, `/api/vendors/${slug}/changes`);

  const c0 = await seller(esi, 'farm-live-c'), d0 = await seller(kojo, 'farm-live-d');
  assert.equal(c0.products, '0', 'no listings yet');
  assert.deepEqual(Object.keys(await seller(dan, 'farm-live-c')), ['orders'], 'an orders-only member gets no products mark');

  const pears = (await esi.post('/api/vendors/farm-live-c/products').set(header).send({ ...fields, name: 'Pears', stock: 10, publicationStatus: 'published' }).expect(201)).body.product;
  await tick();
  const c1 = await seller(esi, 'farm-live-c');
  assert.notEqual(c1.products, '0', 'a new listing moves the business\'s mark');
  assert.deepEqual(await seller(kojo, 'farm-live-d'), d0, 'but not another business\'s');
  const a1 = await marks(admin);

  // Viewing listings, stock and the review queue changes nothing.
  await esi.get('/api/vendors/farm-live-c/products').expect(200);
  await esi.get(`/api/vendors/farm-live-c/products/${pears._id}`).expect(200);
  await admin.get('/api/admin/marketplace/products').expect(200);
  await admin.get('/api/products/manage').expect((response) => assert.ok(response.status < 500));
  assert.deepEqual(await seller(esi, 'farm-live-c'), c1);
  assert.deepEqual(await marks(admin), a1);

  // The seller changes the price: their mark and the admin's move; the other business's doesn't.
  await tick();
  await esi.patch(`/api/vendors/farm-live-c/products/${pears._id}`).set(header).send({ price: 25 }).expect(200);
  const c2 = await seller(esi, 'farm-live-c'), a2 = await marks(admin);
  assert.notEqual(c2.products, c1.products, 'a price change moves the seller\'s mark');
  assert.notEqual(a2.products, a1.products, 'and the admin\'s');
  assert.equal(a2.orders, a1.orders, 'but not the orders mark');
  assert.deepEqual(await seller(kojo, 'farm-live-d'), d0);

  // GreenFarm reviews the listing: the seller sees it move.
  await tick();
  const detail = (await admin.get(`/api/admin/marketplace/products/${pears._id}`).expect(200)).body;
  await admin.patch(`/api/admin/vendors/${farmC._id}/products/${pears._id}/moderation`).set(header).send({ updatedAt: detail.product.updatedAt, moderationStatus: 'approved' }).expect(200);
  const c3 = await seller(esi, 'farm-live-c');
  assert.notEqual(c3.products, c2.products, 'a moderation decision moves the seller\'s mark');

  // GreenFarm's own stock changes move the admin's mark, never a seller's.
  await tick();
  const ownListing = await Product.findOne({ name: 'Mango' }).lean();
  await admin.patch(`/api/products/${ownListing!._id}`).set(header).send({ stock: 4000 }).expect(200);
  assert.notEqual((await marks(admin)).products, a2.products, 'GreenFarm\'s own stock moves the admin\'s mark');
  assert.deepEqual(await seller(esi, 'farm-live-c'), c3);
  assert.deepEqual(await seller(kojo, 'farm-live-d'), d0);
});

test("deliveries move the delivery duty's mark and the riders concerned, never another rider's", async () => {
  const [yaw, efua] = [browser(app), browser(app)];
  const yawId = await becomePartner(admin, yaw, 'yaw-live@example.com', 'Yaw Rider');
  const efuaId = await becomePartner(admin, efua, 'efua-live@example.com', 'Efua Rider');
  const rider = (agent: Agent) => marks(agent, '/api/delivery/changes');
  assert.deepEqual(await rider(yaw), { deliveries: '0' }, 'a rider gets their own deliveries mark only');
  await browser(app).get('/api/delivery/changes').expect(401);

  const order = await place();
  await admin.patch(`/api/admin/orders/${order._id}/status`).set(header).send({ status: 'Confirmed' }).expect(200);
  await tick();
  const a0 = await marks(admin);
  const { assignment } = (await admin.patch(`/api/admin/orders/${order._id}/partner`).set(header).send({ partnerId: yawId }).expect(200)).body.order;
  await tick();
  const a1 = await marks(admin), y1 = await rider(yaw), e1 = await rider(efua);
  assert.notEqual(a1.deliveries, a0.deliveries, 'giving a delivery moves the delivery duty\'s mark');
  assert.notEqual(y1.deliveries, '0', 'and the rider\'s');
  assert.equal(e1.deliveries, '0', 'but not another rider\'s');

  // Looking at it changes nothing.
  await yaw.get(`/api/delivery/deliveries/${assignment}`).expect(200);
  await yaw.get('/api/delivery/deliveries').expect(200);
  await admin.get('/api/admin/delivery/assignments').expect((response) => assert.ok(response.status < 500));
  assert.deepEqual(await rider(yaw), y1);
  assert.equal((await marks(admin)).deliveries, a1.deliveries);

  // Given to Efua instead: both riders' marks move (Yaw's delivery is taken back).
  await tick();
  const moved = (await admin.patch(`/api/admin/orders/${order._id}/partner`).set(header).send({ partnerId: efuaId, notes: 'Closer' }).expect(200)).body.order.assignment;
  await tick();
  const y2 = await rider(yaw), e2 = await rider(efua);
  assert.notEqual(y2.deliveries, y1.deliveries, 'the rider it was taken from');
  assert.notEqual(e2.deliveries, '0', 'the rider it was given to');

  // Efua accepts: her mark and the delivery duty's move, Yaw's doesn't.
  await tick();
  const a2 = await marks(admin);
  await efua.patch(`/api/delivery/deliveries/${moved}/status`).set(header).send({ status: 'Accepted' }).expect(200);
  await tick();
  assert.notEqual((await rider(efua)).deliveries, e2.deliveries);
  assert.notEqual((await marks(admin)).deliveries, a2.deliveries);
  assert.deepEqual(await rider(yaw), y2);

  // A rider applying moves the delivery duty's mark (the Applications page).
  await tick();
  const a3 = await marks(admin);
  await becomePartner(admin, browser(app), 'kofi-live@example.com', 'Kofi Rider');
  assert.notEqual((await marks(admin)).deliveries, a3.deliveries);
  await Order.deleteMany({});
  await DeliveryAssignment.deleteMany({});
});

test("seller applications and business decisions move the vendors duty's mark; drafts don't", async () => {
  const s0 = (await marks(admin)).sellers;
  await SellerApplication.create({ userId: new mongoose.Types.ObjectId(), status: 'draft', business: { name: 'Still typing' } });
  const draft = await SellerApplication.findOne({ status: 'draft' });
  await tick();
  draft!.set('business.name', 'Still typing more');
  await draft!.save();
  assert.equal((await marks(admin)).sellers, s0, 'an applicant filling in a draft reloads nobody');
  await tick();
  await SellerApplication.create({ userId: new mongoose.Types.ObjectId(), status: 'pending', reference: 'GFS-2026-LIVE01', submittedAt: new Date(), business: { name: 'Kofi Farms' } });
  const s1 = (await marks(admin)).sellers;
  assert.notEqual(s1, s0, 'a submitted application moves it');
  await tick();
  const vendor = (await admin.post('/api/admin/vendors').set(header).send({ name: 'farm-live-s', slug: 'farm-live-s' }).expect(201)).body.vendor;
  await admin.patch(`/api/admin/vendors/${vendor._id}/status`).set(header).send({ status: 'approved' }).expect(200);
  assert.notEqual((await marks(admin)).sellers, s1, 'approving a business moves it');
  await SellerApplication.deleteMany({});
});

test("a member's business mark follows their own business's decisions, whatever its status", async () => {
  const register = async (agent: Agent, name: string) => (await agent.post('/api/auth/register').set(header)
    .send({ fullName: `${name} Seller`, email: `${name}-business@example.test`, password: 'Vendor-user-123' }).expect(201)).body.user._id as string;
  const [abena, kwesi] = [browser(app), browser(app)];
  const [abenaId, kwesiId] = [await register(abena, 'abena'), await register(kwesi, 'kwesi')];
  const mine = (agent: Agent) => marks(agent, '/api/vendors/mine/changes');
  await browser(app).get('/api/vendors/mine/changes').expect(401);
  assert.deepEqual(await mine(abena), { business: '0' }, 'no business yet');

  const provision = async (slug: string) => (await admin.post('/api/admin/vendors').set(header).send({ name: slug, slug }).expect(201)).body.vendor as { _id: string };
  const [farmE, farmF] = [await provision('farm-live-e'), await provision('farm-live-f')];
  await admin.put(`/api/admin/vendors/${farmE._id}/members/${abenaId}`).set(header).send({ active: true }).expect(200);
  await admin.put(`/api/admin/vendors/${farmF._id}/members/${kwesiId}`).set(header).send({ active: true }).expect(200);
  await tick();
  const b0 = await mine(abena), k0 = await mine(kwesi);
  assert.notEqual(b0.business, '0', 'being added to a business moves it');

  // Approved: Abena's mark moves, Kwesi's doesn't.
  await admin.patch(`/api/admin/vendors/${farmE._id}/status`).set(header).send({ status: 'approved' }).expect(200);
  await tick();
  const b1 = await mine(abena);
  assert.notEqual(b1.business, b0.business, 'approval reaches the member');
  assert.deepEqual(await mine(kwesi), k0, 'never another business\'s decisions');
  // Suspended: still answered (the workspace's own address is refused while suspended), and it moves.
  await tick();
  await admin.patch(`/api/admin/vendors/${farmE._id}/status`).set(header).send({ status: 'suspended', reason: 'Checking the business documents.', openOrders: 'keep' }).expect(200);
  await abena.get('/api/vendors/farm-live-e/changes').expect(404);
  const b2 = await mine(abena);
  assert.notEqual(b2.business, b1.business, 'a suspension reaches the member, even though their workspace is closed');
  // A change of role moves it too.
  await tick();
  await admin.put(`/api/admin/vendors/${farmE._id}/members/${abenaId}`).set(header).send({ active: true, role: 'catalog' }).expect(200);
  assert.notEqual((await mine(abena)).business, b2.business, 'a change of role reaches the member');
  assert.deepEqual(await mine(kwesi), k0);
});

test('every check is answered from an index alone, however many records there are', async () => {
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
  await Product.collection.insertMany(Array.from({ length: 400 }, (_, index) => ({
    name: `Bulk ${index}`, description: 'Bulk', image: 'https://example.com/bulk.webp', unit: 'kg', price: 1, stock: 1, category: 'fruit',
    vendorId: index % 2 ? vendorId : new mongoose.Types.ObjectId(), createdAt: new Date(now - index * 1000), updatedAt: new Date(now + 60_000 - index * 1000),
  })));
  // GreenFarm's own listings include ones without an owner (from before sellers): checking that one has no owner reads it.
  for (const [where, read] of [[{}, 0], [{ vendorId }, 0], [{ vendorId: { $in: [vendorId, null] } }, 2]] as const) {
    const plan = await Product.find(where, { updatedAt: 1, _id: 0 }).sort({ updatedAt: -1 }).limit(1).explain('executionStats') as unknown as
      { executionStats: { totalDocsExamined: number; totalKeysExamined: number } };
    assert.ok(plan.executionStats.totalDocsExamined <= read, `at most ${read} listings are read for ${JSON.stringify(where)}`);
    assert.ok(plan.executionStats.totalKeysExamined <= 3, `about one index entry is read for ${JSON.stringify(where)}`);
  }
  assert.equal((await marks(admin)).products, String(now + 60_000));

  // Deliveries, riders, applications and businesses: each read from its index alone.
  const rider = new mongoose.Types.ObjectId();
  await DeliveryAssignment.collection.insertMany(Array.from({ length: 300 }, (_, index) => ({ order: new mongoose.Types.ObjectId(), deliveryPartner: index % 2 ? rider : new mongoose.Types.ObjectId(),
    status: 'Delivered', active: false, updatedAt: new Date(now - index * 1000), createdAt: new Date(now - index * 1000) })));
  const checks: [string, () => Promise<unknown>][] = [
    ['all deliveries', () => DeliveryAssignment.find({}, { updatedAt: 1, _id: 0 }).sort({ updatedAt: -1 }).limit(1).explain('executionStats')],
    ["one rider's deliveries", () => DeliveryAssignment.find({ deliveryPartner: rider }, { updatedAt: 1, _id: 0 }).sort({ updatedAt: -1 }).limit(1).explain('executionStats')],
    ['riders', () => DeliveryPartner.find({}, { updatedAt: 1, _id: 0 }).sort({ updatedAt: -1 }).limit(1).explain('executionStats')],
    ['businesses', () => Vendor.find({}, { updatedAt: 1, _id: 0 }).sort({ updatedAt: -1 }).limit(1).explain('executionStats')],
    ['submitted applications', () => SellerApplication.find({ status: { $in: ['pending', 'under_review', 'approved', 'rejected'] } }, { updatedAt: 1, _id: 0 }).sort({ updatedAt: -1 }).limit(1).explain('executionStats')],
  ];
  for (const [name, explain] of checks) {
    const plan = await explain() as { executionStats: { totalDocsExamined: number; totalKeysExamined: number } };
    assert.equal(plan.executionStats.totalDocsExamined, 0, `no record is read for ${name}`);
    assert.ok(plan.executionStats.totalKeysExamined <= 6, `a few index entries are read for ${name}: ${plan.executionStats.totalKeysExamined}`);
  }
});
