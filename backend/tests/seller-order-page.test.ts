/**
 * The seller's order page (services/sellerOrder.ts, controllers/vendorOrdersController.ts detail). Follows real orders
 * from the seller's packing to GreenFarm's payment. Covers: the rider's first name and times, the phone number only
 * while the rider has the order and only for members who hand goods over; attempts that failed are not shown; where the
 * money is at every step; what is left of each item; and that the customer's phone and address never leave the server.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import DeliveryPartner from '../models/DeliveryPartner.js';
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import SellerPayoutDetails from '../models/SellerPayoutDetails.js';
import Vendor from '../models/Vendor.js';
import VendorMembership from '../models/VendorMembership.js';
import { browser } from './agent.js';
import { becomePartner, header, paidCash, saveSettingsPage } from './partners.js';

const DAY = 86_400_000, password = 'Test-password-123', otp = '135790', adminLogin = { email: 'owner@greenfarm.test', password: 'Static-admin-pass' };
const app = createApp({ jwtSecret: randomBytes(48).toString('hex'), authLimit: 1000, secureCookies: false, sameSite: 'lax', admin: adminLogin, verifySignUps: false, marketplaceCheckout: true });
const admin = browser(app), owner = browser(app), packer = browser(app), reader = browser(app), kofi = browser(app), efua = browser(app);
type Agent = typeof admin;
type Id = mongoose.Types.ObjectId;
let database: MongoMemoryReplSet, shopId: Id, plantain: Id, honey: Id, kofiId: string, efuaId: string, buyer: string, kofiPhone: string;

async function member(agent: Agent, email: string, access: object) {
  const { user } = (await agent.post('/api/auth/register').set(header).send({ fullName: 'Shop Person', email, password }).expect(201)).body;
  await VendorMembership.create({ vendorId: shopId, userId: user._id, status: 'active', ...access });
  return user._id as string;
}
const image = 'https://example.com/item.png';
const place = async (extra: object = {}) => String((await Order.create({
  user: buyer, vendorId: shopId, status: 'Packed', paymentMethod: 'cash', subtotal: 60, commission: 4.8, deliveryFee: 10, tax: 0, total: 70, deliveryOtp: otp,
  customer: { name: 'Mohammed Awal', email: 'awal@example.test', phone: '0541234567' },
  shippingAddress: { fullName: 'Mohammed Awal', phone: '0541234567', addressLine1: '12 Palm Street', city: 'Accra', region: 'Greater Accra' },
  statusHistory: [{ status: 'Order Placed' }, { status: 'Confirmed' }, { status: 'Packed', note: 'Private staff note' }],
  items: [{ product: plantain, variant: plantain, name: 'Plantain', image, unit: '15 pieces', price: 30, quantity: 1, commissionRate: 8, commission: 2.4 },
    { product: honey, variant: honey, name: 'Honey', image, unit: '500ml', price: 30, quantity: 1, commissionRate: 8, commission: 2.4 }], ...extra,
}))._id);
const see = async (id: string, agent = owner) => (await agent.get(`/api/vendors/ama-shop/history/${id}`).expect(200)).body.order;
const assign = async (id: string, partnerId: string) => (await admin.patch(`/api/admin/orders/${id}/partner`).set(header).send({ partnerId }).expect(200)).body.order.assignment as string;
const step = (rider: Agent, delivery: string, body: object) => rider.patch(`/api/delivery/deliveries/${delivery}/status`).set(header).send(body).expect(200);
const payments = (payoutsOpen: boolean) => saveSettingsPage(admin, 'finance/settings', { taxEnabled: true, taxRate: 10, riderShare: 0, commissionStartsAt: null, payoutsOpen, holdDays: 2 }).expect(200);

before(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('greenfarm_seller_order_page_test'));
  await admin.post('/api/auth/admin/login').set(header).send(adminLogin).expect(200);
  shopId = (await Vendor.create({ name: "Ama's Shop", slug: 'ama-shop', status: 'approved', lowStockThreshold: 5 }))._id;
  buyer = await member(owner, 'ama@example.com', { role: 'owner' });
  await member(packer, 'kojo@example.com', { role: 'manager', permissions: ['orders:read', 'orders:write'] });
  await member(reader, 'esi@example.com', { role: 'manager', permissions: ['orders:read'] });
  const product = async (name: string, stock: number) => (await Product.create({ name, stock, price: 30, description: 'Fresh', image, unit: '1 pack',
    category: 'fruits-vegetables', isOrganic: false, vendorId: shopId, publicationStatus: 'published', moderationStatus: 'approved' }))._id;
  [plantain, honey] = [await product('Plantain', 40), await product('Honey', 3)];
  kofiId = await becomePartner(admin, kofi, 'kofi@example.com', 'Kofi Mensah');
  efuaId = await becomePartner(admin, efua, 'efua@example.com', 'Efua Sarpong');
  kofiPhone = (await DeliveryPartner.findById(kofiId))!.phone;
});
after(async () => { await mongoose.disconnect(); await database?.stop(); });

test('the seller sees the rider by first name, and the phone number only while that rider has the order', async () => {
  const id = await place();
  assert.deepEqual([(await see(id)).rider, (await see(id)).canUpdate], [null, true], 'no rider yet');

  // The first rider can't take it: nothing of that attempt is shown.
  await efua.post(`/api/delivery/deliveries/${await assign(id, efuaId)}/decline`).set(header).send({ reason: 'Too far today' }).expect(200);
  assert.equal((await see(id)).rider, null);

  const delivery = await assign(id, kofiId);
  const { rider, canUpdate, riderAssigned } = await see(id);
  assert.deepEqual(rider, { active: true, firstName: 'Kofi', transport: 'motorbike', phone: kofiPhone, pickedUpAt: null, deliveredAt: null });
  assert.deepEqual([canUpdate, riderAssigned], [false, true]);
  assert.equal((await see(id, packer)).rider.phone, kofiPhone, 'the packer hands the goods over');
  assert.deepEqual([(await see(id, reader)).rider.firstName, 'phone' in (await see(id, reader)).rider], ['Kofi', false], 'someone who only reads has no reason to call');

  for (const status of ['Accepted', 'Picked Up', 'On The Way']) await step(kofi, delivery, { status });
  const onTheWay = (await see(id)).rider;
  assert.ok(Math.abs(Date.now() - Date.parse(onTheWay.pickedUpAt)) < 60_000);
  assert.deepEqual([onTheWay.phone, onTheWay.deliveredAt], [kofiPhone, null]);

  await kofi.post(`/api/delivery/deliveries/${delivery}/deliver`).set(header).send({ ...paidCash, otp }).expect(200);
  const done = await see(id);
  assert.deepEqual([done.status, done.rider.firstName, done.rider.active, 'phone' in done.rider], ['Delivered', 'Kofi', false, false], 'the number is gone once it is delivered');
  assert.ok(Date.parse(done.rider.deliveredAt) >= Date.parse(done.rider.pickedUpAt));
  for (const secret of ['Mensah', kofiPhone, 'Awal', '0541234567', 'Palm Street', 'awal@', otp, 'Private staff note', 'Efua'])
    assert.ok(!JSON.stringify(done).includes(secret), `the page must not get ${secret}`);
});

test('the payout status follows the money from the door to the seller', async () => {
  await payments(true);
  const id = await place(), money = async (agent = owner) => (await see(id, agent)).payout;
  const none = { open: true, holdDays: 2, state: null, at: null };
  assert.deepEqual(await money(), none, 'nothing is earned before the delivery');
  const delivery = await assign(id, kofiId);
  for (const status of ['Accepted', 'Picked Up', 'On The Way']) await step(kofi, delivery, { status });
  await kofi.post(`/api/delivery/deliveries/${delivery}/deliver`).set(header).send({ ...paidCash, otp }).expect(200);
  assert.deepEqual(await money(), { ...none, state: 'waiting' }, 'the rider still holds the cash');

  await Order.updateOne({ _id: id }, { $set: { 'payment.handIn': new mongoose.Types.ObjectId() } });
  const holding = await money(), paidAt = (await Order.findById(id))!.paidAt!.getTime();
  assert.deepEqual([holding.state, Date.parse(holding.at)], ['holding', paidAt + 2 * DAY], 'and the day it ends');

  await Order.updateOne({ _id: id }, { $set: { paidAt: new Date(paidAt - 3 * DAY) } });
  assert.deepEqual(await money(), { ...none, state: 'ready' });
  await payments(false);
  assert.deepEqual(await money(), { ...none, open: false }, 'as on the Earnings page, no state while GreenFarm pays outside the app');
  await payments(true);

  await owner.put('/api/vendors/ama-shop/payout-details').set(header).send({ method: 'mobile-money', network: 'mtn', number: '0244000222', name: 'Ama Shop', password }).expect(200);
  await SellerPayoutDetails.updateMany({}, { $set: { changedAt: new Date(Date.now() - 49 * 3_600_000) } });
  const { next, details } = (await admin.get(`/api/admin/finance/sellers/${shopId}`).expect(200)).body;
  const { payout } = (await admin.post(`/api/admin/finance/sellers/${shopId}/payouts`).set(header).send({ expected: next.amount, detailsAt: details.changedAt }).expect(201)).body;
  assert.deepEqual(await money(), { ...none, state: 'sending' });
  await admin.post(`/api/admin/finance/payouts/${payout._id}/paid`).set(header).send({ reference: 'TX12345678' }).expect(200);
  const paid = await money();
  assert.equal(paid.state, 'paid');
  assert.ok(Math.abs(Date.now() - Date.parse(paid.at)) < 60_000);

  // Money is only for members who may see it.
  const seen = await see(id, packer);
  assert.deepEqual(['payout' in seen, 'earnings' in seen, 'commissionRate' in seen.items[0]], [false, false, false]);
  assert.deepEqual((await see(id)).earnings, { commission: 4.8, refunds: 0, receive: 55.2 });
});

test("each item says what is left in the shop now, for members who may see products", async () => {
  const id = await place(), left = async (agent = owner) => (await see(id, agent)).items.map((item: { stock?: unknown }) => item.stock);
  assert.deepEqual(await left(), [{ left: 40, lowBelow: 5 }, { left: 3, lowBelow: 5 }]);
  assert.deepEqual(await left(packer), [undefined, undefined]);
  await Product.updateOne({ _id: honey }, { $set: { publicationStatus: 'archived' } });
  assert.deepEqual(await left(), [{ left: 40, lowBelow: 5 }, null], 'an item taken off sale');
});

test("an order the customer's own rider collects shows no GreenFarm rider", async () => {
  const id = await place({ fulfilment: 'pickup', pickup: { riderName: 'Yaw Boateng', riderPhone: '0241112223' } });
  const order = await see(id);
  assert.deepEqual([order.rider, order.deliveryArea], [null, null]);
  assert.ok(!/Boateng|0241112223/.test(JSON.stringify(order)));
});
