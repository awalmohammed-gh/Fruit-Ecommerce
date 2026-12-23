/**
 * The admin dashboard's period (services/overviewTrends.ts and GET /api/admin/overview?days=). Covers: this period and
 * the one before are told apart; cancelled orders count as orders and never as sales; GreenFarm's revenue is its own
 * sales plus its percentage; the trend lines add up; customers and sellers grow to today's total; an order whose
 * delivery failed is counted until another rider has it; and only the periods on offer are accepted.
 * Isolated in-memory MongoDB, never the real database.
 */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import DeliveryAssignment from '../models/DeliveryAssignment.js';
import Order from '../models/Order.js';
import User from '../models/User.js';
import Vendor from '../models/Vendor.js';
import { growthTrend, periodDays, salesTrend, SLICES } from '../services/overviewTrends.js';
import { browser } from './agent.js';
import { header } from './partners.js';

const owner = { email: 'owner@greenfarm.test', password: 'Owner-password-123' };
const app = createApp({ jwtSecret: randomBytes(48).toString('hex'), email: null, authLimit: 1000, admin: owner });
const now = new Date(), admin = browser(app), seller = new mongoose.Types.ObjectId();
const ago = (days: number) => new Date(now.getTime() - days * 86_400_000);
const sum = (line: number[]) => Math.round(line.reduce((total, value) => total + value, 0) * 100) / 100;
let db: MongoMemoryReplSet, number = 0;

/** Written straight to the collection: only what these figures read. */
const order = async (days: number, total: number, fields: object = {}) => (await Order.collection.insertOne({
  number: `TREND${++number}`, vendorId: GREENFARM_VENDOR_ID, status: 'Delivered', total, createdAt: ago(days), updatedAt: ago(days), statusHistory: [], deliveryPartner: null, ...fields,
})).insertedId;

before(async () => {
  db = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(db.getUri('overview_trends_test'));
  await admin.post('/api/auth/admin/login').set(header).send(owner).expect(200);
  await order(0, 100);
  await order(10, 50.5);
  await order(29, 200, { vendorId: seller, commission: 20 });
  await order(5, 999, { status: 'Cancelled' });
  await order(31, 40);
  await order(45, 60, { vendorId: seller, commission: 6 });
  await order(61, 5000);
});
after(async () => { await mongoose.disconnect(); await db?.stop(); });

test('sales, revenue and orders: this period, the one before, and nothing older', async () => {
  const { grossSales, platformRevenue, orders, days } = await salesTrend(now, 30);
  assert.equal(days, 30);
  assert.deepEqual([grossSales.current, grossSales.previous], [350.5, 100]);
  assert.deepEqual([platformRevenue.current, platformRevenue.previous], [170.5, 46], 'its own sales, and its percentage of the seller\'s');
  assert.deepEqual([orders.current, orders.previous], [4, 2], 'the cancelled order was placed too');
  for (const figure of [grossSales, platformRevenue, orders]) {
    assert.equal(figure.line.length, SLICES);
    assert.equal(sum(figure.line), figure.current, 'the line adds up to the total');
  }
  assert.equal(grossSales.line.at(-1), 100, 'an order placed this moment is in the last piece');
  assert.equal(grossSales.line[0], 200, 'the oldest in the first');
});

test('a shorter period moves orders into the one before', async () => {
  const { grossSales } = await salesTrend(now, 7);
  assert.deepEqual([grossSales.current, grossSales.previous], [100, 50.5]);
});

test('a total grows to what it is now, and older records are its start', async () => {
  await User.collection.insertMany([40, 20, 1].map((days, index) => ({ email: `shopper${index}@example.com`, isActive: true, createdAt: ago(days) })));
  const { joined, line } = await growthTrend(User, {}, 3, now, 30);
  assert.equal(joined, 2);
  assert.deepEqual([line[0], line.at(-1)], [1, 3]);
  assert.ok(line.every((value, index) => index === 0 || value >= line[index - 1]!), 'it never goes down');
});

test('the overview answers for the chosen period, and refuses any other', async () => {
  await Vendor.collection.insertOne({ _id: seller, name: 'Ama Farm', slug: 'ama-farm', status: 'approved', operationalStatus: 'active', createdAt: ago(10), updatedAt: ago(10) } as never);
  const ask = async (query: string) => (await admin.get(`/api/admin/overview${query}`).expect(200)).body.overview;
  const month = await ask(''), week = await ask('?days=7');
  assert.deepEqual([month.sales.trend.days, month.delivery.windowDays, month.sellers.trend.joined], [30, 30, 1], '30 days unless asked otherwise');
  assert.deepEqual([week.sales.trend.days, week.delivery.windowDays, week.sellers.trend.joined], [7, 7, 0]);
  assert.equal(week.sales.allTime.grossSales, month.sales.allTime.grossSales, 'the figures since the start stay the same');
  assert.ok(week.delivery.delivered < month.delivery.delivered);
  for (const days of ['0', '31', '-7', 'abc', '7&days=30']) await admin.get(`/api/admin/overview?days=${days}`).expect(400);
  assert.throws(() => periodDays({ $gt: 0 }), /Choose 7, 30, 90, 365 days/);
});

test('an order whose delivery failed is counted until another rider has it', async () => {
  const counts = async () => { const { delivery } = (await admin.get('/api/admin/overview').expect(200)).body.overview; return [delivery.waiting, delivery.failedWaiting]; };
  const [failed] = [await order(1, 10, { status: 'Packed' }), await order(1, 10, { status: 'Confirmed' })];
  const attempt = () => DeliveryAssignment.collection.insertOne({ order: failed, deliveryPartner: new mongoose.Types.ObjectId(), status: 'Failed Delivery', createdAt: now, updatedAt: now } as never);
  assert.deepEqual(await counts(), [2, 0]);
  await attempt(); await attempt();
  assert.deepEqual(await counts(), [2, 1], 'one order, however many attempts');
  await Order.collection.updateOne({ _id: failed }, { $set: { deliveryPartner: new mongoose.Types.ObjectId() } });
  assert.deepEqual(await counts(), [1, 0]);
});
