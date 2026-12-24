/**
 * Money faults found in step 3 of the system audit (2026-12-24), each proved here before it was fixed:
 * - a refund in cash, a correction or a repayment sent again after a lost answer was recorded twice;
 * - an old settings page undid newer changes without a word (tax and percentages, GreenFarm's mobile money number, the
 *   delivery fee);
 * - a boost could be bought with earnings that were being paid out at that moment;
 * - a boost paid from earnings counted as new money received.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import ProductBoost from '../models/ProductBoost.js';
import Refund from '../models/Refund.js';
import RiderHandIn from '../models/RiderHandIn.js';
import RiderShortage from '../models/RiderShortage.js';
import SellerAdjustment from '../models/SellerAdjustment.js';
import SellerPayoutDetails from '../models/SellerPayoutDetails.js';
import User from '../models/User.js';
import Vendor from '../models/Vendor.js';
import { payFromEarnings } from '../services/boosts.js';
import { transaction } from '../services/orders.js';
import { startPayout } from '../services/sellerEarnings.js';
import { browser } from './agent.js';
import { header } from './partners.js';

const login = { email: 'owner@greenfarm.test', password: 'Static-admin-pass' };
const app = createApp({
  jwtSecret: randomBytes(48).toString('hex'), authLimit: 1000, secureCookies: false, sameSite: 'lax', admin: login, origins: ['https://shop.greenfarm.test'], verifySignUps: false, marketplaceCheckout: true,
});
const admin = browser(app);
const finance = { taxEnabled: true, taxRate: 10, riderShare: 0, commissionStartsAt: null as string | null, payoutsOpen: true, holdDays: 0 };
const partner = new mongoose.Types.ObjectId();
let database: MongoMemoryReplSet, lakeId: mongoose.Types.ObjectId, avocado: mongoose.Types.ObjectId;

/** A delivered order of Lake Farm for three avocados at 20, paid in cash the office has counted. */
async function delivered() {
  const id = new mongoose.Types.ObjectId(), at = new Date(Date.now() - 86_400_000);
  const customer = (await User.findOne().select('_id').lean())!;
  await Order.collection.insertOne({
    _id: id, number: String(id).slice(-8).toUpperCase(), user: customer._id, vendorId: lakeId, vendorSnapshot: { name: 'Lake Farm', slug: 'lake-farm' }, customer: { name: 'Ama Owusu', email: 'ama@example.com', phone: '0241234567' },
    items: [{ product: avocado, variant: avocado, name: 'Avocado', unit: '1kg', image: 'https://example.com/item.png', price: 20, quantity: 3, commissionRate: 0, commission: 0 }],
    subtotal: 60, tax: 6, deliveryFee: 23, total: 89, commission: 0, riderShare: 0, status: 'Delivered', statusHistory: [], paymentMethod: 'cash', isPaid: true, paidAt: at,
    payment: { method: 'cash', amount: 89, at, partner, itemsChecked: true, handIn: new mongoose.Types.ObjectId() }, payout: null, createdAt: at, updatedAt: at, __v: 0,
  } as never);
  return id;
}
const get = async (path: string) => (await admin.get(`/api/admin/${path}`).expect(200)).body;
const post = (path: string, body: object) => admin.post(`/api/admin/${path}`).set(header).send(body);
const put = (path: string, body: object) => admin.put(`/api/admin/${path}`).set(header).send(body);

before(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('greenfarm_audit3_test'));
  await admin.post('/api/auth/admin/login').set(header).send(login).expect(200);
  await browser(app).post('/api/auth/register').set(header).send({ fullName: 'Ama Owusu', email: 'ama@example.com', password: 'Test-password-123' }).expect(201);
  lakeId = (await Vendor.create({ name: 'Lake Farm', slug: 'lake-farm', status: 'approved' }))._id;
  avocado = (await Product.create({ vendorId: lakeId, name: 'Avocado', description: 'Fresh', image: 'https://example.com/item.png', unit: '1kg', category: 'fruits-vegetables', price: 20, stock: 50, publicationStatus: 'published', moderationStatus: 'approved' }))._id;
  await put('finance/settings', { ...finance, version: null }).expect(200);
});
after(async () => { await mongoose.disconnect(); await database?.stop(); });

test('a refund sent twice is recorded once, and a second refund needs a fresh look at the order', async () => {
  const id = await delivered(), number = (await Order.findById(id))!.number;
  const open = async () => (await get(`finance/refunds/order/${number}`)).order.refunded as number;
  const refund = (refunded?: number) => post('finance/refunds', { order: String(id), items: [{ line: 0, quantity: 1 }], deliveryFee: false, paidBy: 'greenfarm', method: 'cash', reference: '', reason: 'One was bad', expected: 22, refunded });
  const seen = await open();
  assert.equal(seen, 0);
  const answers = await Promise.all([refund(seen), refund(seen)]);
  assert.deepEqual(answers.map(({ status }) => status).sort(), [201, 409], 'two taps at the same moment');
  assert.match((await refund(seen).expect(409)).body.message, /GH₵22\.00 was already given back/);
  await refund().expect(400);
  assert.deepEqual([await Refund.countDocuments({ order: id }), await open()], [1, 22]);
  await refund(await open()).expect(201);
  assert.equal(await open(), 44);
});

test('a correction sent twice counts once', async () => {
  const seller = async () => (await get(`finance/sellers/${lakeId}`)).balance.corrections as number;
  const correct = (corrections?: number) => post(`finance/sellers/${lakeId}/corrections`, { amount: 100, reason: 'Order counted wrong', corrections });
  const seen = await seller();
  const answers = await Promise.all([correct(seen), correct(seen)]);
  assert.deepEqual(answers.map(({ status }) => status).sort(), [201, 409], 'two taps at the same moment');
  assert.match((await correct(seen).expect(409)).body.message, /corrections changed/);
  await correct().expect(400);
  assert.equal(await seller(), 100);
  await correct(await seller()).expect(201);
  assert.equal(await seller(), 200);
  await SellerAdjustment.deleteMany();
});

test('a repayment of missing cash sent twice counts once', async () => {
  const handIn = await RiderHandIn.create({ partner, orders: [], expected: 89, counted: 69, difference: -20, reason: 'Short', by: 'office' });
  const shortage = await RiderShortage.create({ partner, handIn: handIn._id, amount: 20, left: 20, reason: 'Short' });
  const repay = (left?: number) => post(`delivery/shortages/${shortage._id}/settle`, { kind: 'repaid', amount: 5, left });
  await repay(20).expect(200);
  assert.match((await repay(20).expect(409)).body.message, /GH₵15\.00 is missing now/);
  await repay().expect(400);
  assert.equal((await RiderShortage.findById(shortage._id))!.left, 15);
  await repay(15).expect(200);
});

test('an old settings page never undoes a newer change', async () => {
  const start = new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10);
  const pages = [
    { path: 'finance/settings', read: async () => (await get('finance/settings')).settings, first: { ...finance, commissionStartsAt: start }, old: { ...finance, taxRate: 12 }, kept: { commissionStartsAt: `${start}T00:00:00.000Z`, taxRate: 10 } },
    { path: 'delivery/payment-settings', read: async () => (await get('delivery/cash')).settings, first: { cashLimit: 500, momoNetwork: 'mtn', momoNumber: '0244000999', momoName: 'GreenFarm' }, old: { cashLimit: 600, momoNetwork: 'mtn', momoNumber: '0244000111', momoName: 'GreenFarm' }, kept: { momoNumber: '0244000999', cashLimit: 500 } },
    { path: 'delivery/settings', read: async () => (await get('delivery/rates')).settings, first: { feeEnabled: true, deliveryFee: 30, freeDeliveryEnabled: false, freeDeliveryOver: 500, extraPickupFee: 5 }, old: { feeEnabled: true, deliveryFee: 23, freeDeliveryEnabled: true, freeDeliveryOver: 500, extraPickupFee: 0 }, kept: { deliveryFee: 30, extraPickupFee: 5 } },
  ];
  for (const { path, read, first, old, kept } of pages) {
    const { version } = await read();
    await put(path, { ...first, version }).expect(200);
    assert.match((await put(path, { ...old, version }).expect(409)).body.message, /changed .*just now\. Reload the page/, path);
    await put(path, old).expect(409);
    const now = await read();
    for (const [key, value] of Object.entries(kept)) assert.equal(now[key], value, `${path} ${key}`);
    await put(path, { ...old, version: now.version }).expect(200);
  }
  await put('finance/settings', { ...finance, version: (await get('finance/settings')).settings.version }).expect(200);
});

test('money that is being paid out cannot buy a boost at the same moment', async () => {
  await Order.deleteMany(); await SellerAdjustment.deleteMany();
  await delivered();
  const changedAt = new Date(Date.now() - 10 * 86_400_000), key = new mongoose.Types.ObjectId();
  await SellerPayoutDetails.create({ _id: lakeId, method: 'mobile-money', provider: 'MTN', number: '0244000222', name: 'Lake Farm', changedAt, changedBy: key });
  const boost = { kind: 'product' as const, vendorId: lakeId, by: 'esi@example.com', package: { name: 'One week', days: 7, price: 40, places: ['home' as const] }, fields: { product: avocado, productName: 'Avocado' } };
  let buying: Promise<unknown> | undefined;
  await transaction(async (session) => {
    await startPayout(lakeId, 60, changedAt.toISOString(), 'office', session);
    // The seller presses Buy while the payment is being saved.
    buying ??= payFromEarnings(boost).then(() => 'bought', (error: Error) => error.message);
    await new Promise((resolve) => setTimeout(resolve, 400));
  });
  assert.match(String(await buying), /holds GH₵0\.00 of your earnings/);
  assert.equal(await ProductBoost.countDocuments(), 0);
});

test('a boost paid from earnings moves money already received, it does not add any', async () => {
  await ProductBoost.deleteMany();
  const received = async () => (await get('finance/income?days=7')).received;
  const before = await received();
  const boost = { vendorId: lakeId, package: { name: 'One week', days: 7, price: 40 }, status: 'active' as const, open: true, by: 'esi@example.com', productName: 'Avocado' };
  await ProductBoost.create({ ...boost, product: avocado, payment: { method: 'earnings', paidAt: new Date() } });
  const moved = await received();
  assert.deepEqual([moved.total, moved.boosts, moved.fromEarnings], [before.total, 0, 40]);
  assert.deepEqual([moved.greenfarm, moved.sellers], [before.greenfarm + 40, before.sellers - 40]);
  // One paid by mobile money is new money.
  await ProductBoost.create({ ...boost, product: new mongoose.Types.ObjectId(), payment: { method: 'momo', reference: 'GF-BSTTEST-0123456789', paidAt: new Date() } });
  const added = await received();
  assert.deepEqual([added.total, added.boosts, added.sellers], [before.total + 40, 40, moved.sellers]);
  assert.equal(added.greenfarm + added.sellers + added.riders + added.tax, added.total);
});
