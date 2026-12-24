/**
 * The rider's Delivery History page: GET /api/delivery/deliveries?view=history and GET /api/delivery/history-totals
 * (services/riderHistory.ts). Covers: newest finished first, days, filters, search and pages; what a period adds up to;
 * the rider's own part on delivered orders only; another rider's work and payments stay hidden.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import DeliveryAssignment, { type DeliveryStatus } from '../models/DeliveryAssignment.js';
import Order from '../models/Order.js';
import { browser } from './agent.js';
import { becomePartner, header } from './partners.js';

const login = { email: 'owner@greenfarm.test', password: 'Static-admin-pass' };
const app = createApp({ jwtSecret: randomBytes(48).toString('hex'), authLimit: 1000, secureCookies: false, sameSite: 'lax', admin: login });
const admin = browser(app), yaw = browser(app), efua = browser(app);
let database: MongoMemoryReplSet, yawId: string, efuaId: string;

interface Ended { status: DeliveryStatus; ended: string; assigned?: string; order?: mongoose.Types.ObjectId; total?: number; share?: number; method?: 'cash' | 'mobile-money'; paid?: boolean }
/** A finished delivery as the database has it. `order`: another try at the same order. */
async function ended(rider: string, number: string, { status, ended: at, assigned = at, order, total = 50, share = 5, method = 'cash', paid = status === 'Delivered' }: Ended) {
  const id = order ?? new mongoose.Types.ObjectId();
  if (!order) await Order.collection.insertOne({
    _id: id, number, user: new mongoose.Types.ObjectId(), customer: { name: 'Ama Owusu', email: 'ama@example.com', phone: '0241234567' },
    shippingAddress: { fullName: 'Ama Owusu', phone: '0241234567', addressLine1: '4 Oxford Street', city: 'Accra', region: 'Greater Accra' },
    items: [{ product: new mongoose.Types.ObjectId(), name: 'Mango', unit: '1kg', image: 'https://example.com/item.png', price: total, quantity: 1 }],
    subtotal: total, tax: 0, deliveryFee: 0, total, riderShare: share, status: 'Delivered', statusHistory: [], paymentMethod: 'cash', isPaid: paid,
    ...(paid && { payment: { method, amount: total, ...(method !== 'cash' && { reference: `REF-${number}` }) } }), createdAt: new Date(assigned), updatedAt: new Date(at), __v: 0,
  } as never);
  await DeliveryAssignment.create({ order: id, deliveryPartner: rider, assignedBy: 'office', assignedAt: new Date(assigned), status, active: false, completedAt: new Date(at),
    failureReason: status === 'Failed Delivery' ? 'Customer unreachable' : '' });
  return id;
}
interface Row { status: string; order: { number: string; earned: number | null; payment: { method: string; reference: string } | null; recipient: { name: string } } }
const list = async (query = '', agent = yaw) => (await agent.get(`/api/delivery/deliveries?view=history${query}`).expect(200)).body as { deliveries: Row[]; pagination: { total: number; totalPages: number } };
const numbers = async (query = '') => (await list(query)).deliveries.map((row) => row.order.number);
const totals = async (query = '', agent = yaw) => (await agent.get(`/api/delivery/history-totals${query}`).expect(200)).body.totals;

before(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('greenfarm_rider_history_test'));
  await admin.post('/api/auth/admin/login').set(header).send(login).expect(200);
  yawId = await becomePartner(admin, yaw, 'yaw@example.com', 'Yaw Rider');
  efuaId = await becomePartner(admin, efua, 'efua@example.com', 'Efua Rider');
  // Given on the 1st and finished on the 3rd: it belongs to the 3rd, after the one given and finished on the 2nd.
  await ended(yawId, 'LATE0001', { status: 'Delivered', assigned: '2026-05-01T09:00:00Z', ended: '2026-05-03T00:00:00Z', total: 40.1, share: 4.1 });
  await ended(yawId, 'MOMO0002', { status: 'Delivered', ended: '2026-05-02T23:59:59Z', total: 60.2, share: 6.2, method: 'mobile-money' });
  await ended(yawId, 'CASH0003', { status: 'Delivered', ended: '2026-05-02T10:00:00Z', total: 30, share: 3 });
  await ended(yawId, 'AWAY0004', { status: 'Declined', ended: '2026-05-01T08:00:00Z' });
  await ended(yawId, 'MOVE0005', { status: 'Reassigned', ended: '2026-04-30T08:00:00Z' });
  // Yaw's try failed; Efua delivered the same order afterwards and took the money.
  const shared = await ended(yawId, 'TWICE006', { status: 'Failed Delivery', ended: '2026-05-02T12:00:00Z', total: 90, share: 9, method: 'mobile-money', paid: true });
  await ended(efuaId, 'TWICE006', { status: 'Delivered', ended: '2026-05-02T18:00:00Z', order: shared });
});
after(async () => { await mongoose.disconnect(); await database?.stop(); });

test('history lists what ended last first, by day, outcome and order number', async () => {
  assert.deepEqual(await numbers(), ['LATE0001', 'MOMO0002', 'TWICE006', 'CASH0003', 'AWAY0004', 'MOVE0005']);
  assert.deepEqual(await numbers('&from=2026-05-02&to=2026-05-02'), ['MOMO0002', 'TWICE006', 'CASH0003'], 'the whole day, and nothing of the next');
  assert.deepEqual(await numbers('&status=Delivered'), ['LATE0001', 'MOMO0002', 'CASH0003']);
  assert.deepEqual(await numbers('&status=Failed%20Delivery'), ['TWICE006']);
  assert.deepEqual(await numbers('&status=Closed'), ['AWAY0004', 'MOVE0005']);
  assert.deepEqual(await numbers('&q=%23momo'), ['MOMO0002']);
  assert.deepEqual(await numbers('&q=momo&from=2026-05-03'), []);
  for (const wrong of ['status=Assigned', 'status=Nothing', 'from=yesterday', 'to=2026-13-01']) await yaw.get(`/api/delivery/deliveries?view=history&${wrong}`).expect(400);
});

test('a period adds up its deliveries, the money taken and the rider\'s own part', async () => {
  assert.deepEqual(await totals(), {
    delivered: 3, failed: 1, closed: 2, earned: 13.3, cash: 70.1, mobileMoney: 60.2,
    days: [{ date: '2026-05-03', delivered: 1, earned: 4.1 }, { date: '2026-05-02', delivered: 2, earned: 9.2 }],
  });
  assert.deepEqual(await totals('?from=2026-05-02&to=2026-05-02'), {
    delivered: 2, failed: 1, closed: 0, earned: 9.2, cash: 30, mobileMoney: 60.2, days: [{ date: '2026-05-02', delivered: 2, earned: 9.2 }],
  });
  assert.deepEqual(await totals('?from=2027-01-01'), { delivered: 0, failed: 0, closed: 0, earned: 0, cash: 0, mobileMoney: 0, days: [] });
  await yaw.get('/api/delivery/history-totals?from=1-5-2026').expect(400);
  await browser(app).get('/api/delivery/history-totals').expect(401);
});

test('a rider sees their own part and payments only, and never the customer', async () => {
  const rows = (await list()).deliveries, row = (number: string) => rows.find(({ order }) => order.number === number)!;
  assert.deepEqual([row('MOMO0002').order.earned, row('MOMO0002').order.payment], [6.2, { method: 'mobile-money', reference: 'REF-MOMO0002' }]);
  assert.deepEqual([row('TWICE006').order.earned, row('TWICE006').order.payment], [null, null], 'another rider delivered it and took the money');
  assert.equal(rows.some(({ order }) => order.recipient.name), false);
  assert.doesNotMatch(JSON.stringify(rows), /Ama Owusu|0241234567|Oxford|riderShare|commission/);
  assert.deepEqual((await list('', efua)).deliveries.map(({ order }) => [order.number, order.earned]), [['TWICE006', 9]]);
  assert.equal((await totals('', efua)).earned, 9);
});

test('pages hold 20, and deliveries that ended together never repeat or go missing', async () => {
  for (let i = 0; i < 21; i++) await ended(efuaId, `PAGE${String(i).padStart(4, '0')}`, { status: 'Delivered', ended: '2026-06-01T10:00:00Z' });
  const first = await list('', efua), second = await list('&page=2', efua);
  assert.deepEqual([first.deliveries.length, second.deliveries.length, first.pagination.total, first.pagination.totalPages], [20, 2, 22, 2]);
  assert.equal(new Set([...first.deliveries, ...second.deliveries].map(({ order }) => order.number)).size, 22);
});
