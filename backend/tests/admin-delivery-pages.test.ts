/** The admin delivery pages: filters and counts, giving several orders at once, the activity, the map and who may use them. */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import DeliveryPartner from '../models/DeliveryPartner.js';
import Order from '../models/Order.js';
import Vendor from '../models/Vendor.js';
import VendorActivity from '../models/VendorActivity.js';
import { browser } from './agent.js';
import { application, becomePartner, header } from './partners.js';

const adminLogin = { email: 'manager@greenfarm.test', password: 'Static-admin-pass' };
const app = createApp({ jwtSecret: randomBytes(48).toString('hex'), authLimit: 1000, secureCookies: false, sameSite: 'lax', admin: adminLogin });
const admin = browser(app), kwame = browser(app), esi = browser(app), reader = browser(app), packer = browser(app);
let database: MongoMemoryReplSet, kwameId: string, esiId: string, honey: mongoose.Types.ObjectId;
let serial = 0;
const DAY = 86_400_000;

/** An order straight into the database; what a test doesn't name is a confirmed GreenFarm order in Accra. */
async function order(fields: Record<string, unknown> = {}, area = 'Greater Accra', city = 'Accra') {
  serial += 1;
  const name = String(fields.name ?? 'Abena Mensah');
  delete fields.name;
  const _id = new mongoose.Types.ObjectId(), at = new Date(Date.now() - 1000 * (1000 - serial));
  await Order.collection.insertOne({
    _id, number: `AB${String(serial).padStart(4, '0')}`, user: new mongoose.Types.ObjectId(), customer: { name, email: 'abena@example.com', phone: '+233 24 555 6677' },
    items: [{ product: new mongoose.Types.ObjectId(), name: 'Yam', image: 'https://example.com/y.png', unit: '1 tuber', price: 20, quantity: 1 }],
    shippingAddress: { fullName: name, phone: '0245556677', addressLine1: '3 Palm Lane', city, region: area }, paymentMethod: 'cash', isPaid: false,
    subtotal: 20, deliveryFee: 0, tax: 0, total: 20, status: 'Packed', statusHistory: [{ status: 'Packed', timestamp: at, note: '' }], fulfilment: 'delivery',
    vendorId: GREENFARM_VENDOR_ID, vendorSnapshot: { name: 'GreenFarm', slug: 'greenfarm' }, deliveryPartner: null, assignment: null, deliveryStatus: null, deliveryOtp: '123456', createdAt: at, updatedAt: at, ...fields,
  });
  return String(_id);
}
const get = async (path: string, agent = admin) => (await agent.get(`/api/admin/delivery/${path}`).expect(200)).body;
const give = (orders: { orderId: string; partnerId: string }[], agent = admin) => agent.post('/api/admin/delivery/assign').set(header).send({ orders });
const numbers = (rows: { number: string }[]) => rows.map((row) => row.number);
/** The rider's own open delivery of an order. */
const deliveryOf = async (agent: typeof kwame, orderId: string) => (await agent.get('/api/delivery/deliveries').expect(200)).body.deliveries.find((row: { order: { _id: string } }) => row.order._id === orderId)._id as string;
async function staff(agent: typeof admin, email: string, permissions: string[]) {
  const temporaryPassword = 'Temporary-pass-123', own = 'Permanent-pass-456';
  await admin.post('/api/admin/administrators').set(header).send({ fullName: 'Staff', email, temporaryPassword, permissions }).expect(201);
  await agent.post('/api/auth/admin/login').set(header).send({ email, password: temporaryPassword }).expect(200);
  await agent.patch('/api/admin/account/password').set(header).send({ currentPassword: temporaryPassword, newPassword: own, confirmPassword: own }).expect(200);
}

before(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('greenfarm_delivery_pages_test'));
  await admin.post('/api/auth/admin/login').set(header).send(adminLogin).expect(200);
  kwameId = await becomePartner(admin, kwame, 'kwame@example.com', 'Kwame Rider');
  esiId = await becomePartner(admin, esi, 'esi@example.com', 'Esi Rider');
  await DeliveryPartner.updateOne({ _id: esiId }, { region: 'Ashanti', city: 'Kumasi' });
  honey = (await Vendor.create({ name: 'Volta Honey House', slug: 'volta-honey', status: 'approved' }))._id;
  await staff(reader, 'reader@greenfarm.test', ['delivery:read']);
  await staff(packer, 'packer@greenfarm.test', ['orders:write']);
});
after(async () => { await mongoose.disconnect(); await database?.stop(); });

test('the filters narrow the orders that need a rider, and the counts follow them', async () => {
  await order();
  await order({ vendorId: honey, vendorSnapshot: { name: 'Volta Honey House', slug: 'volta-honey' }, name: 'Kojo Owusu' }, 'Ashanti', 'Kumasi');
  await order({ createdAt: new Date(Date.now() - 40 * DAY) });
  await order({ status: 'Order Placed' });
  const all = await get('orders');
  assert.equal(all.pagination.total, 3);
  assert.deepEqual([all.counts.waiting, all.counts.issues, all.counts.all], [3, 0, 0]);
  assert.equal(all.orders[0].number, 'AB0003', 'the longest waiting first');
  assert.equal(JSON.stringify(all).includes('123456'), false, 'the delivery code never leaves the server');

  assert.deepEqual(numbers((await get('orders?area=Ashanti')).orders), ['AB0002']);
  assert.deepEqual(numbers((await get('orders?days=30')).orders), ['AB0001', 'AB0002']);
  assert.deepEqual(numbers((await get(`orders?vendor=${honey}`)).orders), ['AB0002']);
  assert.equal(await VendorActivity.countDocuments({ vendorId: honey, action: 'platform-vendor-orders-viewed' }), 1, 'looking through a seller\'s orders is recorded');
  for (const search of ['%23ab0002', 'kojo', 'honey']) assert.deepEqual(numbers((await get(`orders?q=${search}`)).orders), ['AB0002'], search);
  assert.equal((await get('orders?q=0245556677')).pagination.total, 3, 'by the customer\'s phone');
  assert.equal((await get('orders?q=.*')).pagination.total, 0, 'the search is plain text');
  assert.equal((await get('orders?payment=paid')).pagination.total, 0);
  assert.equal((await get('orders?payment=collect')).pagination.total, 3);
  for (const wrong of ['area=Lagos', 'payment=all', 'days=5', 'vendor=x']) await admin.get(`/api/admin/delivery/orders?${wrong}`).expect(400);
  await admin.get(`/api/admin/delivery/orders?vendor=${new mongoose.Types.ObjectId()}`).expect(404);
});

test('several orders go to their riders at once; one that can\'t is reported and never stops the others', async () => {
  const [accra, kumasi, unconfirmed] = [await order(), await order({}, 'Ashanti', 'Kumasi'), await order({ status: 'Order Placed' })];
  const answer = (await give([{ orderId: accra, partnerId: kwameId }, { orderId: unconfirmed, partnerId: kwameId }, { orderId: kumasi, partnerId: esiId }]).expect(200)).body;
  assert.deepEqual(answer.given, [accra, kumasi]);
  assert.deepEqual(answer.refused.map((row: { id: string }) => row.id), [unconfirmed]);
  assert.match(answer.refused[0].reason, /Confirm the order/);
  assert.equal(String((await Order.findById(kumasi).lean())!.deliveryPartner), esiId);

  // Someone else gave it to Kwame meanwhile: he keeps it. Asking the same again changes nothing.
  assert.match((await give([{ orderId: accra, partnerId: esiId }]).expect(200)).body.refused[0].reason, /Another rider/);
  assert.deepEqual((await give([{ orderId: accra, partnerId: kwameId }]).expect(200)).body.given, [accra]);
  assert.equal((await kwame.get('/api/delivery/deliveries').expect(200)).body.deliveries.length, 1);

  await give([]).expect(400);
  await give(Array.from({ length: 21 }, () => ({ orderId: accra, partnerId: kwameId }))).expect(400);
  await admin.post('/api/admin/delivery/assign').set(header).send({ orders: [null] }).expect(400);
  await admin.post('/api/admin/delivery/assign').set(header).send({ orders: [{ orderId: accra }] }).expect(400);
});

test('the parts of one checkout go to one rider together, however they were asked for', async () => {
  const trip = new mongoose.Types.ObjectId(), parts = [await order({ trip }), await order({ trip, vendorId: honey })];
  const answer = (await give(parts.map((orderId) => ({ orderId, partnerId: esiId }))).expect(200)).body;
  assert.deepEqual(answer, { given: parts, refused: [] });
  assert.equal(await Order.countDocuments({ trip, deliveryPartner: esiId }), 2);
});

test('a failed delivery is an issue until it has a new rider, and says who tried and why', async () => {
  const back = await order({ name: 'Yaw Failed' });
  await give([{ orderId: back, partnerId: kwameId }]).expect(200);
  const delivery = await deliveryOf(kwame, back);
  for (const status of ['Accepted', 'Picked Up']) await kwame.patch(`/api/delivery/deliveries/${delivery}/status`).set(header).send({ status }).expect(200);
  await kwame.post(`/api/delivery/deliveries/${delivery}/fail`).set(header).send({ reason: 'Customer unreachable' }).expect(200);

  const issues = await get('orders?issues=true');
  assert.equal(issues.pagination.total, 1);
  assert.deepEqual([issues.orders[0].lastAttempt.rider, issues.orders[0].lastAttempt.reason, issues.orders[0].lastAttempt.riderId], ['Kwame Rider', 'Customer unreachable', kwameId]);
  assert.equal((await get('activity?limit=5')).events[0].note, 'Customer unreachable');

  await give([{ orderId: back, partnerId: esiId }]).expect(200);
  const { counts } = await get('orders');
  assert.deepEqual([counts.issues, counts.failed], [0, 1], 'solved, but the failed attempt stays on record');
});

test('deliveries can be searched and filtered by their order, seller and rider, page by page', async () => {
  const everything = await get('assignments?limit=2');
  assert.equal(everything.assignments.length, 2);
  assert.equal(everything.pagination.total, everything.counts.all);
  const second = await get('assignments?limit=2&page=2');
  assert.equal(second.assignments.some((row: { _id: string }) => everything.assignments.some((first: { _id: string }) => first._id === row._id)), false);
  const kumasi = await get('assignments?area=Ashanti');
  assert.ok(kumasi.assignments.length && kumasi.assignments.every((row: { order: { shippingAddress: { region: string } } }) => row.order.shippingAddress.region === 'Ashanti'));
  assert.equal(kumasi.pagination.total, kumasi.assignments.length);
  const honeyRows = await get(`assignments?vendor=${honey}`);
  assert.deepEqual(honeyRows.assignments.map((row: { pickupFrom: { name: string } }) => row.pickupFrom.name), ['Volta Honey House']);
  const byRider = await get('assignments?q=kwame&status=failed');
  assert.deepEqual([byRider.assignments.length, byRider.counts.failed, byRider.assignments[0].order.customer.name], [1, 1, 'Yaw Failed']);
  assert.equal((await get('assignments?q=yaw failed&status=open')).assignments[0].deliveryPartner.fullName, 'Esi Rider');
  await admin.get('/api/admin/delivery/assignments?status=constructor').expect(400);
});

test('the map shows a rider only while they are out with an order', async () => {
  const [first] = (await get('orders?area=Greater Accra')).orders;
  await give([{ orderId: first._id, partnerId: kwameId }]).expect(200);
  const kwameOnMap = async () => (await get('map')).riders.find((rider: { fullName: string }) => rider.fullName === 'Kwame Rider');
  assert.equal((await kwameOnMap()).seen, null);
  const id = await deliveryOf(kwame, first._id);
  for (const status of ['Accepted', 'Picked Up']) await kwame.patch(`/api/delivery/deliveries/${id}/status`).set(header).send({ status }).expect(200);
  await kwame.patch(`/api/delivery/deliveries/${id}/location`).set(header).send({ lat: 5.6037, lng: -0.187 }).expect(200);
  const rider = await kwameOnMap();
  assert.deepEqual([rider.seen.lat, rider.seen.lng, rider.stops.length], [5.6037, -0.187, 2]);
  await kwame.post(`/api/delivery/deliveries/${id}/fail`).set(header).send({ reason: 'Vehicle problem' }).expect(200);
  assert.equal((await kwameOnMap()).seen, null, 'gone once the order is no longer with them');
});

test('the overview counts riders and waiting orders per region', async () => {
  const { overview } = await get('overview');
  const at = (region: string) => overview.areas.find((area: { region: string }) => area.region === region);
  assert.equal(overview.areas.length, 16);
  assert.deepEqual([at('Ashanti').riders, at('Greater Accra').riders, at('Ashanti').waiting], [1, 1, 1]);
  assert.deepEqual(overview.sellers.map((seller: { name: string }) => seller.name), ['Volta Honey House'].concat(overview.sellers.some((seller: { name: string }) => seller.name === 'GreenFarm') ? ['GreenFarm'] : []).sort());
  await order({ fulfilment: 'pickup', pickup: { riderName: 'Yaw', riderPhone: '0241112223', requestedAt: new Date() } }, 'Volta', 'Ho');
  assert.equal((await get('overview')).overview.areas.find((area: { region: string }) => area.region === 'Volta').waiting, 0, 'their own rider collects it');
});

test('applications can be narrowed to an area and a transport, and tell of an earlier refusal', async () => {
  const apply = async (fields: object) => (await browser(app).post('/api/delivery/application').set(header).send({ ...application('again@example.com', 'Again Rider'), phone: '0209998887', ...fields }).expect(201)).body.application._id as string;
  const first = await apply({});
  await admin.patch(`/api/admin/delivery/applications/${first}/status`).set(header).send({ status: 'Rejected', reason: 'The licence has expired' }).expect(200);
  const second = await apply({ region: 'Volta', city: 'Ho', transportType: 'bicycle' });
  assert.deepEqual((await get('applications?region=Volta&transport=bicycle')).applications.map((row: { _id: string }) => row._id), [second]);
  assert.equal((await get('applications?region=Volta&transport=van')).counts.all, 0);
  assert.equal((await get(`applications/${second}`)).application.before.reason, 'The licence has expired');
  assert.equal((await get(`applications/${first}`)).application.before, undefined);
  await admin.get('/api/admin/delivery/applications?region=Lagos').expect(400);
  await admin.get('/api/admin/delivery/applications?transport=boat').expect(400);
});

test('a rider\'s record says what they delivered and what failed', async () => {
  const kwameRow = (await get('partners')).partners.find((row: { fullName: string }) => row.fullName === 'Kwame Rider');
  assert.deepEqual([kwameRow.activeDeliveries, kwameRow.completedDeliveries, kwameRow.failedDeliveries, kwameRow.lastDeliveredAt], [1, 0, 2, null]);
});

test('reading staff can look but not give orders away, and other duties can\'t look', async () => {
  for (const path of ['overview', 'activity', 'map', 'orders', 'assignments']) {
    await reader.get(`/api/admin/delivery/${path}`).expect(200);
    await packer.get(`/api/admin/delivery/${path}`).expect(403);
  }
  const body = [{ orderId: String(new mongoose.Types.ObjectId()), partnerId: kwameId }];
  await give(body, reader).expect(403);
  await give(body, packer).expect(403);
  await admin.post('/api/admin/delivery/assign').send({ orders: body }).expect(403);
  assert.equal(JSON.stringify(await get('orders', reader)).includes('abena@example.com'), false, 'delivery staff never see the email');
});
