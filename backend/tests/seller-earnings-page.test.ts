/**
 * The seller's Earnings page: its chart, its orders and its payment totals (services/sellerEarningsReport.ts and
 * controllers/sellerEarningsController.ts). Covers: the columns add up to the totals and only paid, delivered orders
 * of this seller count; the dates a seller may choose; where each order's money is, filtered and page by page, the
 * same as what GreenFarm pays; the withdrawal totals; and that nobody else can read any of it.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import Order from '../models/Order.js';
import Vendor from '../models/Vendor.js';
import VendorMembership from '../models/VendorMembership.js';
import { splitPeriod } from '../services/income.js';
import { browser } from './agent.js';
import { header, saveSettingsPage } from './partners.js';

const DAY = 86_400_000, password = 'Test-password-123', adminLogin = { email: 'owner@greenfarm.test', password: 'Static-admin-pass' };
const app = createApp({
  jwtSecret: randomBytes(48).toString('hex'), authLimit: 1000, secureCookies: false, sameSite: 'lax', admin: adminLogin, origins: ['https://shop.greenfarm.test'],
  verifySignUps: false, email: { from: 'GreenFarm <orders@greenfarm.test>', transport: { name: 'memory', send: async () => {} } }, marketplaceCheckout: true,
});
const admin = browser(app), owner = browser(app), packer = browser(app), stranger = browser(app);
type Agent = typeof admin;
let database: MongoMemoryReplSet, lakeId: mongoose.Types.ObjectId, hillId: mongoose.Types.ObjectId;

async function member(agent: Agent, email: string, vendorId: mongoose.Types.ObjectId, role: string) {
  const { user } = (await agent.post('/api/auth/register').set(header).send({ fullName: 'Test Person', email, password }).expect(201)).body;
  await VendorMembership.create({ vendorId, userId: user._id, role, status: 'active' });
}
/** Noon, `days` days ago: never near midnight, so a slow test can't land on another day. */
const ago = (days: number) => new Date(Math.floor(Date.now() / DAY) * DAY - days * DAY + DAY / 2);
const add = async (number: string, days: number, subtotal: number, commission: number, extra: object = {}) => {
  await Order.collection.insertOne({ number, user: new mongoose.Types.ObjectId(), vendorId: lakeId, status: 'Delivered', isPaid: true, paidAt: ago(days), subtotal, commission, items: [], payout: null, createdAt: ago(days), updatedAt: ago(days), ...extra } as never);
};
const get = async (path: string, status = 200, agent = owner, slug = 'lake-farm') => (await agent.get(`/api/vendors/${slug}/earnings${path}`).expect(status)).body;
const numbers = async (query = '') => (await get(`/orders${query}`)).orders.map((order: { number: string }) => order.number);
const openPayments = (payoutsOpen: boolean) => saveSettingsPage(admin, 'finance/settings', { taxEnabled: true, taxRate: 10, riderShare: 0, commissionStartsAt: null, payoutsOpen, holdDays: 2 }).expect(200);
const sum = (rows: { earned: number }[]) => Math.round(rows.reduce((total, row) => total + row.earned, 0) * 100) / 100;

before(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('greenfarm_seller_earnings_page_test'));
  await admin.post('/api/auth/admin/login').set(header).send(adminLogin).expect(200);
  lakeId = (await Vendor.create({ name: 'Lake Farm', slug: 'lake-farm', status: 'approved' }))._id;
  hillId = (await Vendor.create({ name: 'Hill Farm', slug: 'hill-farm', status: 'approved' }))._id;
  await member(owner, 'esi@example.com', lakeId, 'owner');
  await member(packer, 'kojo@example.com', lakeId, 'fulfilment');
  await member(stranger, 'adwoa@example.com', hillId, 'owner');
  const cash = { method: 'cash', at: ago(1), amount: 1 };
  await add('READY10', 10, 100, 8.05);
  await add('READY05', 5, 40.1, 0, { payment: { method: 'mobile-money', at: ago(5), check: { state: 'confirmed', at: ago(5) } } });
  await add('CASH03', 3, 20, 1.6, { payment: cash });
  await add('HELD01', 1, 60, 0);
  await add('OLD40', 40, 50, 5);
  // None of these may count: another seller's, not delivered, not paid.
  await add('HILL', 2, 999, 0, { vendorId: hillId });
  await add('PACKED', 2, 999, 0, { status: 'Packed' });
  await add('UNPAID', 2, 999, 0, { isPaid: false });
});
after(async () => { await mongoose.disconnect(); await database?.stop(); });

test('the chart adds up, and counts only what this seller earned', async () => {
  const month = await get('/chart?days=30');
  assert.deepEqual([month.unit, month.columns.length, month.totals], ['day', 30, { orders: 4, sales: 220.1, commission: 9.65, earned: 210.45 }]);
  assert.equal(sum(month.columns), month.totals.earned);
  assert.deepEqual([month.columns[29 - 10].earned, month.columns[29 - 1].earned, month.columns[29].earned], [91.95, 60, 0], 'each on the day it was paid');
  assert.deepEqual(await get('/chart'), month, '30 days when nothing is chosen');
  const quarter = await get('/chart?days=90');
  assert.deepEqual([quarter.unit, quarter.totals.earned, sum(quarter.columns)], ['week', 255.45, 255.45]);

  const { recent, totals } = await get('');
  assert.deepEqual([recent.sales, recent.before, recent.daily.length, totals.sales, totals.earned], [220.1, 50, 30, 270.1, 255.45]);
});

test('a seller can choose two dates, both included, and wrong ones are refused in plain words', async () => {
  const day = (days: number) => ago(days).toISOString().slice(0, 10);
  const chosen = await get(`/chart?from=${day(10)}&to=${day(5)}`);
  assert.deepEqual([chosen.columns.length, chosen.totals.orders, chosen.totals.earned], [6, 2, 132.05]);
  assert.equal((await get(`/chart?from=${day(5)}&to=${day(5)}`)).totals.earned, 40.1, 'one day');
  assert.equal((await get(`/chart?from=${day(365)}&to=${day(0)}`)).unit, 'month', 'a year');
  for (const [query, reason] of [
    [`from=${day(5)}&to=${day(10)}`, /before the first/], [`from=${day(5)}`, /first and the last/], [`from=${day(5)}&to=${day(-1)}`, /up to today/],
    [`from=${day(366)}&to=${day(0)}`, /a year or less/], ['from=2026-02-31&to=2026-03-01', /isn't a date/], ['days=31', /7, 30 or 90/], ['days=7&days=90', /7, 30 or 90/],
  ] as const) assert.match((await get(`/chart?${query}`, 400)).message, reason, query);
  // The columns of any period join up without a gap or an overlap.
  for (const length of [1, 31, 32, 92, 93, 366]) {
    const { boundaries, unit } = splitPeriod(Date.UTC(2026, 0, 15), Date.UTC(2026, 0, 15) + length * DAY);
    assert.ok(boundaries.every((date, index) => index === 0 || date > boundaries[index - 1]!), String(length));
    assert.equal(unit, length <= 31 ? 'day' : length <= 92 ? 'week' : 'month');
  }
});

test('while GreenFarm pays elsewhere, the page makes no promises about the money', async () => {
  const { orders, total } = await get('/orders');
  assert.deepEqual([total, orders.every((order: { state: unknown }) => order.state === null)], [5, true]);
  assert.match((await get('/orders?state=ready', 409)).message, /doesn't pay sellers/);
});

test('every order says where its money is, before, during and after a payment', async () => {
  await openPayments(true);
  const states = async () => Object.fromEntries((await get('/orders')).orders.map((order: { number: string; state: string }) => [order.number, order.state]));
  assert.deepEqual(await states(), { HELD01: 'holding', CASH03: 'waiting', READY05: 'ready', READY10: 'ready', OLD40: 'ready' });
  const [newest] = (await get('/orders')).orders;
  assert.deepEqual([newest.sales, newest.commission, newest.receive, newest.method], [60, 0, 60, null]);
  assert.deepEqual(await numbers('?state=ready'), ['READY05', 'READY10', 'OLD40'], 'the newest first');
  assert.deepEqual(await numbers('?state=ready&days=7'), ['READY05']);
  assert.deepEqual([await numbers('?state=sending'), await numbers('?state=paid')], [[], []]);

  // The ready orders are exactly what the balance promises.
  const { balance } = await get('');
  assert.deepEqual(balance.ready, { orders: 3, amount: 177.05 });

  await owner.put('/api/vendors/lake-farm/payout-details').set(header).send({ method: 'mobile-money', network: 'mtn', number: '0244000222', name: 'Lake Farm', password }).expect(200);
  const pay = async () => {
    const { next, details } = (await admin.get(`/api/admin/finance/sellers/${lakeId}`).expect(200)).body;
    return (await admin.post(`/api/admin/finance/sellers/${lakeId}/payouts`).set(header).send({ expected: next.amount, detailsAt: details.changedAt }).expect(201)).body.payout._id;
  };
  const first = await pay();
  assert.deepEqual([await numbers('?state=sending'), await numbers('?state=paid'), await numbers('?state=ready')], [['READY05', 'READY10', 'OLD40'], [], []]);
  assert.deepEqual((await get('')).payments, { paid: 0, sending: 177.05, paidCount: 0, failedCount: 0 });
  await admin.post(`/api/admin/finance/payouts/${first}/cancel`).set(header).send({ reason: 'Network was down' }).expect(200);
  assert.deepEqual(await numbers('?state=ready'), ['READY05', 'READY10', 'OLD40'], 'not sent: ready again');

  await admin.post(`/api/admin/finance/payouts/${await pay()}/paid`).set(header).send({ reference: 'TX12345678' }).expect(200);
  assert.deepEqual([await numbers('?state=paid'), await numbers('?state=sending')], [['READY05', 'READY10', 'OLD40'], []]);
  assert.deepEqual((await get('')).payments, { paid: 177.05, sending: 0, paidCount: 1, failedCount: 1 });

  await openPayments(false);
  assert.deepEqual(await states(), { HELD01: null, CASH03: null, READY05: 'paid', READY10: 'paid', OLD40: 'paid' }, 'what was paid stays paid');
  await openPayments(true);
});

test('the orders come page by page without losing or repeating one', async () => {
  const first = await get('/orders?size=2'), pages = [first, await get('/orders?size=2&page=2'), await get('/orders?size=2&page=3')];
  assert.deepEqual([first.total, first.pages], [5, 3]);
  assert.deepEqual(pages.flatMap(({ orders }) => orders.map((order: { number: string }) => order.number)), ['HELD01', 'CASH03', 'READY05', 'READY10', 'OLD40']);
  assert.deepEqual((await get('/orders?page=9')).orders, []);
  assert.equal((await get('/orders?size=5000')).size, 100, 'never everything at once');
  assert.equal((await get('/orders?size=-1&page=x')).size, 10);
  await get('/orders?state=other', 400); await get('/orders?state=paid&state=ready', 400); await get('/orders?days=8', 400);
});

test('only this business, and only members who may see its money', async () => {
  for (const path of ['', '/chart', '/orders']) {
    await get(path, 403, packer);
    await get(path, 404, stranger);
    await browser(app).get(`/api/vendors/lake-farm/earnings${path}`).expect(401);
  }
  assert.deepEqual(((await get('/orders', 200, stranger, 'hill-farm')).orders).map((order: { number: string }) => order.number), ['HILL']);
  const everything = JSON.stringify([await get(''), await get('/chart'), await get('/orders')]);
  assert.deepEqual([everything.includes('0244000222'), everything.includes(adminLogin.email), everything.includes('HILL')], [false, false, false]);
});
