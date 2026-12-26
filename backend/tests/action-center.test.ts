/**
 * "Needs Your Attention" (services/actionCenter.ts) against an isolated in-memory MongoDB replica set, never the real
 * database. Covers: each admin duty sees only its own work (the Super Admin all of it); items move from pending to in
 * progress to attended to with the real actions (reviewing an application, confirming and packing an order, assigning
 * and accepting a delivery, checking a mobile money payment, repaying missing cash, handling a report), with who did it;
 * opening pages or the list changes nothing; a repeated action doesn't count twice; unread notices are counted apart
 * from tasks; a seller sees only their own business and what their role covers; a rider only their own deliveries; bad
 * input is refused; and a large backlog returns only the page asked for while counting all of it.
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
import ListingReport from '../models/ListingReport.js';
import DeliveryAssignment from '../models/DeliveryAssignment.js';
import { browser } from './agent.js';
import { becomePartner, header } from './partners.js';

type Agent = ReturnType<typeof browser>;
interface Item { id: string; kind: string; status: string; urgent: boolean; title: string; description: string; reference: string; at: string; handledBy?: string; note?: string; action?: { label: string; to: string } }
interface List { status: string; counts: { pending: number; 'in-progress': number; resolved: number }; items: Item[]; unread: number; recentDays: number }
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
  await connectDatabase(database.getUri('greenfarm_action_center_test'));
  await Category.create({ name: 'Fruit', slug: 'fruit' });
  await admin.post('/api/auth/admin/login').set(header).send(adminLogin).expect(200);
  product = (await admin.post('/api/products').set(header).send({ description: 'Fresh', image: 'https://example.com/item.png', unit: '1kg',
    category: 'fruit', isOrganic: false, name: 'Mango', price: 20, stock: 5000 }).expect(201)).body.product._id;
  await ama.post('/api/auth/register').set(header).send({ fullName: 'Ama Owusu', email: 'ama@example.com', phone: '0241234567', password }).expect(201);
  addressId = (await ama.post('/api/addresses').set(header).send({ label: 'Home', fullName: 'Ama Owusu', phone: '0241234567', addressLine1: '4 Oxford Street', city: 'Accra', region: 'Greater Accra' }).expect(201)).body.addresses[0]._id;
  yawId = await becomePartner(admin, yaw, 'yaw@example.com', 'Yaw Rider');
  efuaId = await becomePartner(admin, efua, 'efua@example.com', 'Efua Rider');
});
after(async () => { await mongoose.disconnect(); await database?.stop(); });

const list = async (agent: Agent, path: string, status = 'pending', limit = 50): Promise<List> =>
  (await agent.get(`${path}?status=${status}&limit=${limit}`).expect(200)).body;
const adminList = (status?: string, agent: Agent = admin) => list(agent, '/api/admin/overview/attention', status);
const riderList = (agent: Agent, status?: string) => list(agent, '/api/delivery/attention', status);
const kinds = (result: List) => [...new Set(result.items.map((item) => item.kind))].sort();
const find = (result: List, id: string) => result.items.find((item) => item.id === id);
const place = async () => (await ama.post('/api/orders').set(header).send({ addressId, paymentMethod: 'cash', items: [{ productId: product, quantity: 1 }] }).expect(201)).body.order;

test('bad input is refused, signed-out requests too', async () => {
  await admin.get('/api/admin/overview/attention?status=done').expect(400);
  await admin.get('/api/admin/overview/attention?limit=0').expect(400);
  await admin.get('/api/admin/overview/attention?limit=51').expect(400);
  await admin.get('/api/admin/overview/attention?limit=2.5').expect(400);
  const empty = await adminList();
  // Nothing waits yet; the two riders approved while setting up are already "attended to", with who approved them.
  assert.deepEqual(empty.counts, { pending: 0, 'in-progress': 0, resolved: 2 });
  assert.deepEqual((await adminList('resolved')).items.map((item) => item.title), ['Rider application approved', 'Rider application approved']);
  assert.equal(empty.recentDays, 7);
  await browser(app).get('/api/admin/overview/attention').expect(401);
  await browser(app).get('/api/delivery/attention').expect(401);
  await browser(app).get('/api/vendors/anything/attention').expect(401);
});

test('orders and deliveries move from pending to in progress to attended to, and viewing changes nothing', async () => {
  const order = await place();
  let pending = await adminList();
  const placed = find(pending, `order:${order._id}`);
  assert.ok(placed, 'a new GreenFarm order is pending');
  assert.equal(placed.title, 'New order to confirm');
  assert.equal(placed.reference, `#${order.number}`);
  assert.equal(placed.action?.to, '/admin/orders?stage=pending&store=greenfarm');
  // No customer details in the list.
  assert.equal(JSON.stringify(pending).includes('Ama'), false);
  assert.equal(JSON.stringify(pending).includes('Oxford'), false);

  // Opening the orders page and the list again changes nothing.
  await admin.get('/api/admin/orders?stage=pending').expect(200);
  assert.deepEqual((await adminList()).counts, pending.counts);

  await admin.patch(`/api/admin/orders/${order._id}/status`).set(header).send({ status: 'Confirmed' }).expect(200);
  const before = await adminList();
  // Confirming again (a double click) doesn't count it twice.
  await admin.patch(`/api/admin/orders/${order._id}/status`).set(header).send({ status: 'Confirmed' });
  assert.deepEqual((await adminList()).counts, before.counts);
  assert.equal(find(before, `order:${order._id}`), undefined, 'confirmed: no longer pending for Orders');
  assert.equal(find(before, `needs-rider:${order._id}`)?.urgent, true, 'confirmed with nobody to carry it: urgent for Delivery');
  assert.equal(find(await adminList('in-progress'), `order:${order._id}`)?.title, 'Confirmed: to pack');

  // Given to Yaw: Delivery waits for him to accept; Yaw has it to accept, Efua doesn't.
  const { assignment } = (await admin.patch(`/api/admin/orders/${order._id}/partner`).set(header).send({ partnerId: yawId }).expect(200)).body.order;
  assert.equal(find(await adminList(), `needs-rider:${order._id}`), undefined);
  const waiting = find(await adminList('in-progress'), `assignment:${assignment}`);
  assert.equal(waiting?.description, "Given to Yaw Rider, who hasn't accepted it yet.");
  assert.equal(waiting?.handledBy !== undefined, true, 'who assigned it is kept');
  const yawPending = await riderList(yaw);
  assert.equal(find(yawPending, `delivery:${assignment}`)?.action?.to, `/delivery-partner/deliveries/${assignment}`);
  assert.equal((await riderList(efua)).items.length, 0, 'a rider never sees another rider\'s deliveries');
  // Opening the delivery doesn't accept it.
  await yaw.get(`/api/delivery/deliveries/${assignment}`).expect(200);
  assert.ok(find(await riderList(yaw), `delivery:${assignment}`));

  // Reassigned to Efua before Yaw accepted: it moves with it.
  const moved = (await admin.patch(`/api/admin/orders/${order._id}/partner`).set(header).send({ partnerId: efuaId, notes: 'Closer' }).expect(200)).body.order.assignment;
  assert.equal(find(await riderList(yaw), `delivery:${assignment}`), undefined);
  assert.ok(find(await riderList(efua), `delivery:${moved}`));
  await efua.patch(`/api/delivery/deliveries/${moved}/status`).set(header).send({ status: 'Accepted' }).expect(200);
  assert.equal((await riderList(efua)).counts.pending, 0);
  assert.equal(find(await riderList(efua, 'in-progress'), `delivery:${moved}`)?.title, 'Accepted: collect it');
  assert.equal(find(await adminList('in-progress'), `assignment:${moved}`), undefined, 'accepted: Delivery no longer waits on it');

  // Finished (the door steps are covered by the delivery tests): attended to for the rider, newest first.
  await DeliveryAssignment.updateOne({ _id: moved }, { status: 'Delivered', completedAt: new Date(), active: false });
  const done = await riderList(efua, 'resolved');
  assert.equal(find(done, `delivery:${moved}`)?.title, 'Delivered');
  assert.equal((await riderList(efua, 'in-progress')).counts['in-progress'], 0);

  // GreenFarm's own order packed: attended to for Orders.
  const second = await place();
  await admin.patch(`/api/admin/orders/${second._id}/status`).set(header).send({ status: 'Confirmed' }).expect(200);
  await admin.patch(`/api/admin/orders/${second._id}/status`).set(header).send({ status: 'Packed' }).expect(200);
  assert.equal(find(await adminList('resolved'), `order:${second._id}`)?.title, 'Order packed');
  await Order.deleteMany({ _id: { $in: [order._id, second._id] } });
  await DeliveryAssignment.deleteMany({});
});

test('seller applications, mobile money checks, missing cash and reports keep who handled them', async () => {
  const application = await SellerApplication.create({ userId: new mongoose.Types.ObjectId(), status: 'pending', reference: 'GFS-2026-ACT001', submittedAt: new Date(), business: { name: 'Kofi Farms' } });
  const id = `seller-application:${application._id}`;
  assert.equal(find(await adminList(), id)?.description, 'Kofi Farms wants to sell on GreenFarm.');
  await admin.get(`/api/admin/seller-applications/${application._id}`).expect(200);
  assert.ok(find(await adminList(), id), 'opening it doesn\'t start the review');
  await admin.post(`/api/admin/seller-applications/${application._id}/start-review`).set(header).expect(200);
  assert.equal(find(await adminList(), id), undefined);
  assert.equal(find(await adminList('in-progress'), id)?.title, 'Seller application being reviewed');
  await admin.post(`/api/admin/seller-applications/${application._id}/reject`).set(header).send({ reason: 'We could not verify the business address.' }).expect(200);
  const decided = find(await adminList('resolved'), id);
  assert.equal(decided?.title, 'Seller application turned down');
  assert.equal(decided?.note, 'We could not verify the business address.');
  assert.equal(find(await adminList('in-progress'), id), undefined);

  // Mobile money: to check, then not found (in progress, with the note and who checked), then found.
  const order = await place();
  await Order.updateOne({ _id: order._id }, { $set: { payment: { method: 'mobile-money', amount: order.total, reference: 'MP-ACT-1', at: new Date(),
    partner: new mongoose.Types.ObjectId(yawId), itemsChecked: true, check: { state: 'pending' } } } });
  const momo = `momo:${order._id}`;
  assert.equal(find(await adminList(), momo)?.title, 'Mobile money payment to check');
  await admin.patch(`/api/admin/delivery/mobile-money/${order._id}`).set(header).send({ result: 'problem', note: 'Not on the statement yet' }).expect(200);
  const problem = find(await adminList('in-progress'), momo);
  assert.equal(problem?.urgent, true);
  assert.equal(problem?.note, 'Not on the statement yet');
  assert.ok(problem?.handledBy);
  await admin.patch(`/api/admin/delivery/mobile-money/${order._id}`).set(header).send({ result: 'confirmed' }).expect(200);
  assert.equal(find(await adminList('resolved'), momo)?.title, 'Mobile money payment confirmed');
  assert.equal(find(await adminList('in-progress'), momo), undefined);
  // No amounts of money in the finance items.
  assert.equal(JSON.stringify(await adminList('resolved')).match(/GH₵|amount/), null);

  // Missing cash: pending for the office and for that rider only, in progress once partly repaid, settled when repaid.
  const shortage = await RiderShortage.create({ partner: yawId, handIn: new mongoose.Types.ObjectId(), amount: 20, left: 20, reason: 'Short by GH₵20' });
  const short = `shortage:${shortage._id}`;
  assert.equal(find(await adminList(), short)?.reference, 'Yaw Rider');
  assert.equal(find(await riderList(yaw), short)?.urgent, true);
  assert.equal(find(await riderList(efua), short), undefined);
  await RiderShortage.updateOne({ _id: shortage._id }, { left: 10, $push: { entries: { kind: 'repaid', amount: 10, by: 'finance@greenfarm.test', at: new Date() } } });
  assert.equal(find(await adminList('in-progress'), short)?.handledBy, 'finance@greenfarm.test');
  await RiderShortage.updateOne({ _id: shortage._id }, { left: 0, $push: { entries: { kind: 'repaid', amount: 10, by: 'finance@greenfarm.test', at: new Date() } } });
  assert.equal(find(await adminList('resolved'), short)?.description, 'Repaid in full.');
  assert.equal(find(await riderList(yaw), short), undefined);

  // A shopper's report on a listing: serious ones are urgent; handled ones show who handled them.
  const report = await ListingReport.create({ productId: product, vendorId: new mongoose.Types.ObjectId(), reporterId: new mongoose.Types.ObjectId(), reason: 'unsafe-food' });
  assert.equal(find(await adminList(), `report:${report._id}`)?.urgent, true);
  assert.equal(find(await adminList(), `report:${report._id}`)?.reference, 'Mango');
  await ListingReport.updateOne({ _id: report._id }, { status: 'actioned', resolvedBy: 'products@greenfarm.test', resolvedAt: new Date(), resolution: 'Listing removed' });
  const handled = find(await adminList('resolved'), `report:${report._id}`);
  assert.equal(handled?.handledBy, 'products@greenfarm.test');
  assert.equal(handled?.note, 'Listing removed');
  await Order.deleteOne({ _id: order._id });
});

test('each duty sees only its own work, and the Super Admin all of it', async () => {
  const { STAFF_JOBS } = await import(new URL('../../frontend/src/pages/admin/lib/staffJobs.ts', import.meta.url).href) as { STAFF_JOBS: { key: string; permissions: string[] }[] };
  // One of everything waiting.
  const order = await place();
  const ready = await place();
  await admin.patch(`/api/admin/orders/${ready._id}/status`).set(header).send({ status: 'Confirmed' }).expect(200);
  await SellerApplication.create({ userId: new mongoose.Types.ObjectId(), status: 'pending', reference: 'GFS-2026-ACT002', submittedAt: new Date() });
  await RiderShortage.create({ partner: efuaId, handIn: new mongoose.Types.ObjectId(), amount: 5, left: 5, reason: 'Short by GH₵5' });
  await ListingReport.create({ productId: product, vendorId: new mongoose.Types.ObjectId(), reporterId: new mongoose.Types.ObjectId(), reason: 'wrong-photo' });
  const expected: Record<string, string[]> = {
    vendors: ['seller-application'], delivery: ['needs-rider'], orders: ['order'], finance: ['shortage'], products: ['report'],
    customers: [], marketing: [], reports: [],
  };
  for (const { key, permissions } of STAFF_JOBS) {
    const agent = browser(app), email = `${key}-ac@greenfarm.test`, temporaryPassword = 'Temporary-pass-123', own = 'Permanent-pass-456';
    await admin.post('/api/admin/administrators').set(header).send({ fullName: key, email, temporaryPassword, permissions }).expect(201);
    await agent.post('/api/auth/admin/login').set(header).send({ email, password: temporaryPassword }).expect(200);
    assert.deepEqual((await adminList('pending', agent)).items, [], `${key} before changing the password works in no duty`);
    await agent.patch('/api/admin/account/password').set(header).send({ currentPassword: temporaryPassword, newPassword: own, confirmPassword: own }).expect(200);
    assert.deepEqual(kinds(await adminList('pending', agent)), expected[key], key);
  }
  assert.deepEqual(kinds(await adminList()), ['needs-rider', 'order', 'report', 'seller-application', 'shortage']);
  // Urgent first: no rider, missing cash.
  const items = (await adminList()).items;
  const firstCalm = items.findIndex((item) => !item.urgent);
  assert.ok(firstCalm > 0 && items.slice(firstCalm).every((item) => !item.urgent), 'urgent items come first');
  await Order.deleteMany({ _id: { $in: [order._id, ready._id] } });
  await SellerApplication.deleteMany({});
  await RiderShortage.deleteMany({});
  await ListingReport.deleteMany({});
});

test('unread notices are counted apart from tasks', async () => {
  const order = await place();
  await admin.patch(`/api/admin/orders/${order._id}/status`).set(header).send({ status: 'Confirmed' }).expect(200);
  const { assignment } = (await admin.patch(`/api/admin/orders/${order._id}/partner`).set(header).send({ partnerId: yawId }).expect(200)).body.order;
  const before = await riderList(yaw);
  assert.ok(find(before, `delivery:${assignment}`));
  assert.ok(before.unread > 0, 'being given a delivery also sends the rider a notice');
  const ids = (await yaw.get('/api/delivery/notifications').expect(200)).body.notifications.map((notice: { _id: string }) => notice._id);
  await yaw.patch('/api/delivery/notifications/read-all').set(header).send({ ids }).expect(200);
  const after = await riderList(yaw);
  assert.equal(after.unread, 0, 'reading the notices clears the unread count');
  assert.deepEqual(after.counts, before.counts, 'but not the delivery waiting to be accepted');
  await Order.deleteOne({ _id: order._id });
  await DeliveryAssignment.deleteMany({});
});

test('a seller sees only their own business, and only what their role covers', async () => {
  const register = async (agent: Agent, name: string) => (await agent.post('/api/auth/register').set(header)
    .send({ fullName: `${name} Seller`, email: `${name}-ac@example.test`, password: 'Vendor-user-123' }).expect(201)).body.user._id as string;
  const [alice, bob, carol] = [browser(app), browser(app), browser(app)];
  const [aliceId, bobId, carolId] = [await register(alice, 'alice'), await register(bob, 'bob'), await register(carol, 'carol')];
  const provision = async (slug: string) => {
    const vendor = (await admin.post('/api/admin/vendors').set(header).send({ name: slug, slug }).expect(201)).body.vendor;
    await admin.patch(`/api/admin/vendors/${vendor._id}/status`).set(header).send({ status: 'approved' }).expect(200);
    return vendor as { _id: string };
  };
  const [farmA, farmB] = [await provision('farm-ac-a'), await provision('farm-ac-b')];
  const grant = (vendorId: string, userId: string, body: object) => admin.put(`/api/admin/vendors/${vendorId}/members/${userId}`).set(header).send({ active: true, ...body }).expect(200);
  await grant(farmA._id, aliceId, {});
  await grant(farmA._id, carolId, { role: 'catalog' });
  await grant(farmB._id, bobId, {});
  const fields = { description: 'Fresh produce', price: 20, category: 'fruit', unit: 'kg', image: 'https://example.com/fruit.webp' };
  const create = (agent: Agent, slug: string, name: string, stock: number) => agent.post(`/api/vendors/${slug}/products`).set(header).send({ ...fields, name, stock }).expect(201).then(r => r.body.product);
  const few = await create(alice, 'farm-ac-a', 'Few mangoes', 2);
  await create(alice, 'farm-ac-a', 'No pears', 0);
  await create(bob, 'farm-ac-b', 'Farm B kale', 1);
  const order = (vendorId: string, status: OrderStatus, history: { status: OrderStatus; timestamp: Date }[] = []) => Order.create({
    user: aliceId, customer: { name: 'Kwame Mensah', email: 'kwame@example.test', phone: '0240000000' }, paymentMethod: 'cash', subtotal: 20, deliveryFee: 10,
    tax: 0, total: 30, deliveryOtp: '123456', status, statusHistory: history, vendorId, items: [{ product: few._id, name: 'Produce', image: fields.image, unit: 'kg', price: 20, quantity: 1 }],
  });
  const placed = await order(farmA._id, 'Order Placed');
  const confirmed = await order(farmA._id, 'Confirmed', [{ status: 'Confirmed', timestamp: new Date() }]);
  const packed = await order(farmA._id, 'Packed', [{ status: 'Packed', timestamp: new Date() }]);
  await order(farmA._id, 'Packed', [{ status: 'Packed', timestamp: new Date(Date.now() - 10 * 86_400_000) }]); // packed long ago: not recent
  const other = await order(farmB._id, 'Order Placed');
  // A late pre-order.
  const late = await create(alice, 'farm-ac-a', 'Avocado crates', 5);
  const expected = new Date(Date.now() - 3 * 86_400_000);
  await Product.collection.updateOne({ _id: new mongoose.Types.ObjectId(late._id) }, { $set: { variants: [{ _id: new mongoose.Types.ObjectId(), label: '1 crate', unit: 'crate', price: 50, stock: 0, isActive: true,
    availability: 'pre-order', preorder: { round: new mongoose.Types.ObjectId(), expectedFrom: expected, closesAt: expected, limit: 10, perCustomer: 5, reserved: 3, allocated: 0, held: 0, revision: 1 } }] } });

  const seller = (agent: Agent, slug: string, status = 'pending') => list(agent, `/api/vendors/${slug}/attention`, status);
  const own = await seller(alice, 'farm-ac-a');
  assert.deepEqual(kinds(own), ['order', 'preorder', 'restock']);
  assert.equal(find(own, `order:${placed._id}`)?.action?.to, `orders/${placed._id}`, 'links are relative to the workspace');
  assert.equal(find(own, `order:${other._id}`), undefined, 'never another business\'s order');
  assert.equal(own.items[0]!.urgent, true, 'the late pre-order and the sold-out stock come first');
  assert.equal(own.items.find((item) => item.kind === 'restock')?.title, '2 products need restocking');
  assert.equal(own.items.find((item) => item.kind === 'preorder')?.reference, 'Avocado crates · 1 crate');
  assert.equal(JSON.stringify(own).includes('Kwame'), false, 'no customer details');
  assert.equal(find(await seller(alice, 'farm-ac-a', 'in-progress'), `order:${confirmed._id}`)?.title, 'Confirmed: to pack');
  const resolved = await seller(alice, 'farm-ac-a', 'resolved');
  assert.deepEqual(resolved.items.map((item) => item.id), [`order:${packed._id}`], 'only what was packed in the last 7 days');
  assert.equal(typeof own.unread, 'number');

  // A catalogue-only member: stock, nothing about orders.
  assert.deepEqual(kinds(await seller(carol, 'farm-ac-a')), ['restock']);
  assert.deepEqual((await seller(carol, 'farm-ac-a', 'in-progress')).counts, { pending: 1, 'in-progress': 0, resolved: 0 });
  // Another business's address, a forged vendor ID, and a suspended business are refused.
  await bob.get('/api/vendors/farm-ac-a/attention').expect(404);
  await alice.get('/api/vendors/farm-ac-b/attention').set('X-Vendor-Id', farmA._id).expect(404);
  assert.deepEqual(kinds(await seller(bob, 'farm-ac-b')), ['order', 'restock']);
  await admin.patch(`/api/admin/vendors/${farmB._id}/status`).set(header).send({ status: 'suspended', reason: 'Checking the business documents.', openOrders: 'keep' }).expect(200);
  await bob.get('/api/vendors/farm-ac-b/attention').expect(404);
});

test('a large backlog returns only the page asked for, and counts all of it', async () => {
  const already = (await list(admin, '/api/admin/overview/attention', 'pending', 6)).counts.pending;
  const ids = Array.from({ length: 400 }, () => new mongoose.Types.ObjectId());
  await Order.collection.insertMany(ids.map((_id, n) => ({ _id, number: `BULK${n}`, user: new mongoose.Types.ObjectId(), vendorId: new mongoose.Types.ObjectId('000000000000000000000001'),
    status: 'Order Placed', statusHistory: [], items: [], subtotal: 1, total: 1, createdAt: new Date(Date.now() - n * 1000), updatedAt: new Date() })));
  const page = await list(admin, '/api/admin/overview/attention', 'pending', 6);
  assert.equal(page.items.length, 6);
  assert.equal(page.counts.pending, already + 400);
  // Urgent work (no rider for a confirmed seller order) stays on top; then the newest orders.
  const calm = page.items.filter((item) => !item.urgent).map((item) => item.reference);
  assert.deepEqual(calm, ['#BULK0', '#BULK1', '#BULK2', '#BULK3', '#BULK4', '#BULK5'].slice(0, calm.length), 'newest first');
  await Order.collection.deleteMany({ _id: { $in: ids } });
});
