/**
 * Sidebar badges (services/navBadges.ts) against an isolated in-memory MongoDB replica set, never the real database.
 * Covers: each admin duty gets only its own counts (the Super Admin all of them), counts that rise and fall with the real
 * actions (confirming and assigning an order, a rider accepting, reassignment, reviewing an application, checking a
 * mobile money payment), opening a page changing nothing, a seller's counts covering only their own business and their
 * permissions, a rider's covering only their own deliveries, and each badge matching what the page it links to lists.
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
import SellerApplication from '../models/SellerApplication.js';
import RiderShortage from '../models/RiderShortage.js';
import { browser } from './agent.js';
import { becomePartner, header } from './partners.js';

type Agent = ReturnType<typeof browser>;
const adminLogin = { email: 'owner@greenfarm.test', password: 'Static-admin-pass' };
const password = 'Test-password-123';
let app: ReturnType<typeof createApp>;
let database: MongoMemoryReplSet;
let admin: Agent, ama: Agent, yaw: Agent, efua: Agent;
let product: string, addressId: string, yawId: string, efuaId: string;

before(async () => {
  app = createApp({ jwtSecret: randomBytes(48).toString('hex'), authLimit: 1000, secureCookies: false, sameSite: 'lax', admin: adminLogin, origins: ['https://shop.greenfarm.test'] });
  [admin, ama, yaw, efua] = [browser(app), browser(app), browser(app), browser(app)];
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('greenfarm_nav_badges_test'));
  await Category.create({ name: 'Fruit', slug: 'fruit' });
  await admin.post('/api/auth/admin/login').set(header).send(adminLogin).expect(200);
  product = (await admin.post('/api/products').set(header).send({ description: 'Fresh', image: 'https://example.com/item.png', unit: '1kg',
    category: 'fruit', isOrganic: false, name: 'Mango', price: 20, stock: 500 }).expect(201)).body.product._id;
  await ama.post('/api/auth/register').set(header).send({ fullName: 'Ama Owusu', email: 'ama@example.com', phone: '0241234567', password }).expect(201);
  addressId = (await ama.post('/api/addresses').set(header).send({ label: 'Home', fullName: 'Ama Owusu', phone: '0241234567', addressLine1: '4 Oxford Street', city: 'Accra', region: 'Greater Accra' }).expect(201)).body.addresses[0]._id;
  yawId = await becomePartner(admin, yaw, 'yaw@example.com', 'Yaw Rider');
  efuaId = await becomePartner(admin, efua, 'efua@example.com', 'Efua Rider');
});
after(async () => { await mongoose.disconnect(); await database?.stop(); });

const adminBadges = async (agent: Agent = admin) => (await agent.get('/api/admin/overview/badges').expect(200)).body.badges;
const riderBadges = async (agent: Agent) => (await agent.get('/api/delivery/badges').expect(200)).body.badges;
/** A GreenFarm order placed by Ama (the Orders duty confirms GreenFarm's own orders). */
const place = async () => (await ama.post('/api/orders').set(header).send({ addressId, paymentMethod: 'cash', items: [{ productId: product, quantity: 1 }] }).expect(201)).body.order;

test('each duty sees only its own counts, and the Super Admin sees them all', async () => {
  const { STAFF_JOBS } = await import(new URL('../../frontend/src/pages/admin/lib/staffJobs.ts', import.meta.url).href) as { STAFF_JOBS: { key: string; permissions: string[] }[] };
  const expected: Record<string, string[]> = {
    vendors: ['vendorApplications'], delivery: ['needsRider'], orders: ['ordersToConfirm'], finance: ['riderPayments', 'brandPayments', 'withdrawals', 'approvals'],
    products: [], customers: [], marketing: ['brandAdverts'], reports: [],
  };
  for (const { key, permissions } of STAFF_JOBS) {
    const agent = browser(app), email = `${key}@greenfarm.test`, temporaryPassword = 'Temporary-pass-123', own = 'Permanent-pass-456';
    await admin.post('/api/admin/administrators').set(header).send({ fullName: key, email, temporaryPassword, permissions }).expect(201);
    await agent.post('/api/auth/admin/login').set(header).send({ email, password: temporaryPassword }).expect(200);
    // Before choosing their own password a new administrator works in no duty yet, so no counts at all.
    assert.deepEqual(await adminBadges(agent), {}, `${key} before changing the password`);
    await agent.patch('/api/admin/account/password').set(header).send({ currentPassword: temporaryPassword, newPassword: own, confirmPassword: own }).expect(200);
    assert.deepEqual(Object.keys(await adminBadges(agent)), expected[key], key);
  }
  assert.deepEqual(Object.keys(await adminBadges()).sort(), ['approvals', 'brandAdverts', 'brandPayments', 'needsRider', 'ordersToConfirm', 'riderPayments', 'vendorApplications', 'withdrawals']);
  // Counts only: no names, references or amounts of money.
  assert.equal(JSON.stringify(await adminBadges()).match(/[a-z]+@|GH|₵|\.\d/), null);
  await browser(app).get('/api/admin/overview/badges').expect(401);
});

test('order, rider and mobile money counts follow the real records, and reading them changes nothing', async () => {
  const start = await adminBadges();
  assert.deepEqual(start, { vendorApplications: { waiting: 0, inReview: 0 }, needsRider: 0, ordersToConfirm: 0, riderPayments: { toCheck: 0, problems: 0, missing: 0 }, brandPayments: 0, withdrawals: 0, approvals: { payouts: 0, refunds: 0 }, brandAdverts: { enquiries: 0, toApprove: 0 } });

  const order = await place();
  assert.equal((await adminBadges()).ordersToConfirm, 1, 'a new GreenFarm order waits to be confirmed');
  await admin.patch(`/api/admin/orders/${order._id}/status`).set(header).send({ status: 'Confirmed' }).expect(200);
  let badges = await adminBadges();
  assert.equal(badges.ordersToConfirm, 1, 'confirmed: still to pack');
  assert.equal(badges.needsRider, 1, 'confirmed and nobody carries it');
  // Opening the pages the badges lead to doesn't clear anything.
  await admin.get('/api/admin/orders?stage=pending').expect(200);
  await admin.get('/api/admin/delivery/orders').expect(200);
  assert.deepEqual(await adminBadges(), badges);

  // The page each badge opens lists the same orders.
  const greenfarm = '000000000000000000000001';
  assert.equal((await admin.get(`/api/admin/orders?stage=pending&vendor=${greenfarm}`).expect(200)).body.pagination.total, badges.ordersToConfirm);
  assert.equal((await admin.get('/api/admin/delivery/orders').expect(200)).body.pagination.total, badges.needsRider);

  // Given to Yaw: no longer waiting for a rider or for the office; Yaw has one to accept, Efua none.
  const assigned = (await admin.patch(`/api/admin/orders/${order._id}/partner`).set(header).send({ partnerId: yawId }).expect(200)).body.order;
  badges = await adminBadges();
  assert.equal(badges.needsRider, 0);
  assert.equal(badges.ordersToConfirm, 0);
  assert.deepEqual(await riderBadges(yaw), { toAccept: 1 });
  assert.deepEqual(await riderBadges(efua), { toAccept: 0 }, 'a rider never counts another rider\'s deliveries');
  // Looking at the delivery doesn't accept it.
  await yaw.get(`/api/delivery/deliveries/${assigned.assignment}`).expect(200);
  assert.deepEqual(await riderBadges(yaw), { toAccept: 1 });
  // Reassigned to Efua before Yaw accepted: the count moves with it.
  const moved = (await admin.patch(`/api/admin/orders/${order._id}/partner`).set(header).send({ partnerId: efuaId, notes: 'Closer to the customer' }).expect(200)).body.order;
  assert.deepEqual(await riderBadges(yaw), { toAccept: 0 });
  assert.deepEqual(await riderBadges(efua), { toAccept: 1 });
  await efua.patch(`/api/delivery/deliveries/${moved.assignment}/status`).set(header).send({ status: 'Accepted' }).expect(200);
  assert.deepEqual(await riderBadges(efua), { toAccept: 0 }, 'accepted: under way, no longer new');
  await browser(app).get('/api/delivery/badges').expect(401);

  // A mobile money payment waiting for the office's check, then not found, then found.
  await Order.updateOne({ _id: order._id }, { $set: { payment: { method: 'mobile-money', amount: order.total, reference: 'MP123456789', at: new Date(),
    partner: new mongoose.Types.ObjectId(efuaId), itemsChecked: true, check: { state: 'pending' } } } });
  assert.deepEqual((await adminBadges()).riderPayments, { toCheck: 1, problems: 0, missing: 0 });
  await admin.patch(`/api/admin/delivery/mobile-money/${order._id}`).set(header).send({ result: 'problem', note: 'Not on the statement yet' }).expect(200);
  assert.deepEqual((await adminBadges()).riderPayments, { toCheck: 0, problems: 1, missing: 0 });
  await admin.patch(`/api/admin/delivery/mobile-money/${order._id}`).set(header).send({ result: 'confirmed' }).expect(200);
  assert.deepEqual((await adminBadges()).riderPayments, { toCheck: 0, problems: 0, missing: 0 });

  // Cash missing from a hand-in counts until it is all repaid or let go.
  const shortage = await RiderShortage.create({ partner: efuaId, handIn: new mongoose.Types.ObjectId(), amount: 15, left: 15, reason: 'Short by GH₵15' });
  assert.equal((await adminBadges()).riderPayments.missing, 1);
  await RiderShortage.updateOne({ _id: shortage._id }, { left: 0 });
  assert.equal((await adminBadges()).riderPayments.missing, 0);
});

test('seller applications count while waiting or being looked at, and stop once decided', async () => {
  const application = await SellerApplication.create({ userId: new mongoose.Types.ObjectId(), status: 'pending', reference: 'GFS-2026-BADGE1', submittedAt: new Date() });
  const returned = await SellerApplication.create({ userId: new mongoose.Types.ObjectId(), status: 'changes_requested', reference: 'GFS-2026-BADGE2', submittedAt: new Date() });
  assert.deepEqual((await adminBadges()).vendorApplications, { waiting: 1, inReview: 0 }, 'one sent back to the applicant waits for them, not for GreenFarm');
  // Opening it doesn't start the review.
  await admin.get(`/api/admin/seller-applications/${application._id}`).expect(200);
  assert.deepEqual((await adminBadges()).vendorApplications, { waiting: 1, inReview: 0 });
  await admin.post(`/api/admin/seller-applications/${application._id}/start-review`).set(header).expect(200);
  assert.deepEqual((await adminBadges()).vendorApplications, { waiting: 0, inReview: 1 }, 'being looked at: in progress, still unresolved');
  // The queue's tab, which the badge opens, lists the same application.
  assert.deepEqual((await admin.get('/api/admin/seller-applications?status=under_review').expect(200)).body.applications.map((row: { _id: string }) => row._id), [String(application._id)]);
  await admin.post(`/api/admin/seller-applications/${application._id}/reject`).set(header).send({ reason: 'We could not verify the business address.' }).expect(200);
  assert.deepEqual((await adminBadges()).vendorApplications, { waiting: 0, inReview: 0 });
  await SellerApplication.deleteMany({ _id: { $in: [application._id, returned._id] } });
});

test('a seller\'s counts cover only their own business and what their role may see', async () => {
  const register = async (agent: Agent, name: string) => (await agent.post('/api/auth/register').set(header)
    .send({ fullName: `${name} Seller`, email: `${name}@example.test`, password: 'Vendor-user-123' }).expect(201)).body.user._id as string;
  const [alice, bob, carol] = [browser(app), browser(app), browser(app)];
  const [aliceId, bobId, carolId] = [await register(alice, 'alice'), await register(bob, 'bob'), await register(carol, 'carol')];
  const provision = async (slug: string) => {
    const vendor = (await admin.post('/api/admin/vendors').set(header).send({ name: slug, slug }).expect(201)).body.vendor;
    await admin.patch(`/api/admin/vendors/${vendor._id}/status`).set(header).send({ status: 'approved' }).expect(200);
    return vendor as { _id: string };
  };
  const [farmA, farmB] = [await provision('farm-a'), await provision('farm-b')];
  const grant = (vendorId: string, userId: string, body: object) =>
    admin.put(`/api/admin/vendors/${vendorId}/members/${userId}`).set(header).send({ active: true, ...body }).expect(200);
  await grant(farmA._id, aliceId, {});
  await grant(farmA._id, carolId, { role: 'catalog' });
  await grant(farmB._id, bobId, {});

  const fields = { description: 'Fresh produce', price: 20, category: 'fruit', unit: 'kg', image: 'https://example.com/fruit.webp' };
  const create = (agent: Agent, slug: string, name: string, stock: number) => agent.post(`/api/vendors/${slug}/products`).set(header).send({ ...fields, name, stock }).expect(201).then(r => r.body.product);
  const few = await create(alice, 'farm-a', 'Few mangoes', 2);
  await create(alice, 'farm-a', 'No pears', 0);
  await create(alice, 'farm-a', 'Many limes', 40);
  const gone = await create(alice, 'farm-a', 'Old plums', 0);
  await Product.updateOne({ _id: gone._id }, { publicationStatus: 'archived' });
  await create(bob, 'farm-b', 'Farm B kale', 1);

  const order = (vendorId: string, status: OrderStatus) => Order.create({
    user: aliceId, customer: { name: 'Ama Mensah', email: 'ama@example.test', phone: '0240000000' }, paymentMethod: 'cash', subtotal: 20, deliveryFee: 10,
    tax: 0, total: 30, deliveryOtp: '123456', status, vendorId, items: [{ product: few._id, name: 'Produce', image: fields.image, unit: 'kg', price: 20, quantity: 1 }],
  });
  await order(farmA._id, 'Order Placed');
  await order(farmA._id, 'Confirmed');
  await order(farmA._id, 'Delivered');
  await order(farmB._id, 'Order Placed');

  // One option on pre-order whose goods are late, with customers waiting; another on time.
  const preorder = (expected: Date, reserved: number) => ({ _id: new mongoose.Types.ObjectId(), label: '1 crate', unit: 'crate', price: 50, stock: 0, isActive: true,
    availability: 'pre-order', preorder: { round: new mongoose.Types.ObjectId(), expectedFrom: expected, closesAt: expected, limit: 10, perCustomer: 5, reserved, allocated: 0, held: 0, revision: 1 } });
  const lateProduct = await create(alice, 'farm-a', 'Avocado crates', 5);
  const week = 7 * 86_400_000;
  await Product.collection.updateOne({ _id: new mongoose.Types.ObjectId(lateProduct._id) },
    { $set: { variants: [preorder(new Date(Date.now() - week), 3), preorder(new Date(Date.now() + week), 2)] } });

  const sellerBadges = async (agent: Agent, slug = 'farm-a') => (await agent.get(`/api/vendors/${slug}/badges`).expect(200)).body.badges;
  const own = await sellerBadges(alice);
  assert.deepEqual(own, { orders: 2, latePreorders: 1, restock: { low: 1, out: 1 } }, 'farm-b\'s order and kale, the archived plums and the on-time pre-order are left out');
  // The pages the badges open list the same things.
  assert.equal((await alice.get('/api/vendors/farm-a/orders?stage=needs-action').expect(200)).body.orders.length, own.orders);
  assert.equal((await alice.get('/api/vendors/farm-a/products?stock=restock').expect(200)).body.pagination.total, own.restock.low + own.restock.out);
  assert.equal((await alice.get('/api/vendors/farm-a/preorders').expect(200)).body.options.filter((option: { overdue: boolean }) => option.overdue).length, own.latePreorders);

  // A catalogue-only member sees the stock count and nothing about orders.
  assert.deepEqual(await sellerBadges(carol), { restock: { low: 1, out: 1 } });
  assert.deepEqual(await sellerBadges(bob, 'farm-b'), { orders: 1, latePreorders: 0, restock: { low: 1, out: 0 } });
  // Another business's slug, a forged vendor ID, and no sign-in are refused.
  await bob.get('/api/vendors/farm-a/badges').expect(404);
  await alice.get('/api/vendors/farm-b/badges').set('X-Vendor-Id', farmA._id).expect(404);
  assert.deepEqual(await (async () => (await alice.get(`/api/vendors/farm-a/badges?vendorId=${farmB._id}`).expect(200)).body.badges)(), own);
  await browser(app).get('/api/vendors/farm-a/badges').expect(401);

  // Confirming and packing lower the order count; restocking lowers the stock count.
  const placed = (await alice.get('/api/vendors/farm-a/orders?stage=needs-action').expect(200)).body.orders.find((row: { status: string }) => row.status === 'Order Placed');
  await Order.updateOne({ _id: placed._id }, { status: 'Packed' });
  assert.equal((await sellerBadges(alice)).orders, 1);
  await Product.updateOne({ _id: few._id }, { stock: 30 });
  assert.deepEqual((await sellerBadges(alice)).restock, { low: 0, out: 1 });
  // A suspended business has no workspace, so no counts.
  await admin.patch(`/api/admin/vendors/${farmA._id}/status`).set(header).send({ status: 'suspended', reason: 'Checking documents.', openOrders: 'keep' }).expect(200);
  await alice.get('/api/vendors/farm-a/badges').expect(404);
});
