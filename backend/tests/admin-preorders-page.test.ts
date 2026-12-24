/**
 * The admin Pre-orders page: one status per listing (so the tabs add up), the search and filters, whose listings the
 * figures are about, the two-week lines, who may read it, and stopping and reopening a GreenFarm pre-order through the
 * ordinary product route. Real requests against a database in memory.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, test } from 'node:test';
import mongoose, { Types } from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import Category from '../models/Category.js';
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import Vendor from '../models/Vendor.js';
import { LINE_DAYS } from '../services/preorderList.js';
import { browser } from './agent.js';
import { header } from './partners.js';

const boss = { email: 'owner@greenfarm.test', password: 'Static-admin-pass' };
const app = createApp({ jwtSecret: randomBytes(48).toString('hex'), authLimit: 1000, secureCookies: false, sameSite: 'lax', admin: boss, verifySignUps: false });
const admin = browser(app), visitor = browser(app);
const DAY = 86_400_000;
let database: MongoMemoryReplSet;
let farm: Types.ObjectId, shop: Types.ObjectId;

const inDays = (days: number) => new Date(Math.floor(Date.now() / DAY) * DAY + days * DAY);
interface Terms { from: number; to?: number; closes: number; opens?: number; limit?: number; reserved?: number; allocated?: number; paused?: boolean }
/** A size on pre-order, with days counted from today. */
const size = (label: string, { from, to, closes, opens, limit = 100, reserved = 0, allocated = 0, paused = false }: Terms, extra: object = {}) => ({
  _id: new Types.ObjectId(), label, sellingUnit: 'bag', price: 10, stock: 0, isActive: true, availability: 'pre-order',
  preorder: { round: new Types.ObjectId(), expectedFrom: inDays(from), ...(to !== undefined && { expectedTo: inDays(to) }), ...(opens !== undefined && { opensAt: inDays(opens) }), closesAt: new Date(inDays(closes + 1).getTime() - 1), limit, perCustomer: 5, reserved, allocated, held: 0, paused, revision: 1 },
  ...extra,
});
const product = (name: string, vendorId: Types.ObjectId, variants: object[], extra: object = {}) => Product.create({
  name, vendorId, variants, description: 'Fresh', image: 'https://example.com/item.png', price: 10, stock: 0, unit: '1 bag', category: 'grains', isOrganic: false, publicationStatus: 'published', moderationStatus: 'approved', ...extra,
});
/** A pre-order placed some days ago, written straight to the database (past dates can't be made through the site). */
async function placed(vendorId: Types.ObjectId, daysAgo: number, total: number, status = 'Pre-ordered', moved = false) {
  const lines = [{ product: new Types.ObjectId(), variant: new Types.ObjectId(), round: new Types.ObjectId(), quantity: 1, expectedFrom: inDays(9), revision: 1 }];
  await Order.collection.insertOne({
    number: `P${randomBytes(4).toString('hex')}`, user: new Types.ObjectId(), vendorId, status, items: [], subtotal: total, deliveryFee: 0, tax: 0, total, customer: { name: 'Ama Secret', email: 'ama@example.com', phone: '0241234567' },
    preorder: { agreedFrom: inDays(9), expectedFrom: inDays(moved ? 20 : 9), acceptedAt: new Date(), termsVersion: '2026-12', lines, changes: [] }, statusHistory: [], createdAt: new Date(Date.now() - daysAgo * DAY), updatedAt: new Date(),
  });
}
interface Listed { name: string; status: string; state: string; productId: string; variantId: string; seller: { name: string } }
const list = async (query = '') => (await admin.get(`/api/admin/preorders${query}`).expect(200)).body;
const names = (body: { options: Listed[] }) => body.options.map((option) => option.name);

before(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await connectDatabase(database.getUri('greenfarm-preorders-page'));
  await admin.post('/api/auth/admin/login').set(header).send(boss).expect(200);
  const sellers = await Vendor.create([{ name: 'Volta Farm', slug: 'volta-farm', status: 'approved' }, { name: 'Stopped Shop', slug: 'stopped-shop', status: 'approved', preordersSuspended: { reason: 'Late twice', by: 'owner', at: new Date() } }]);
  [farm, shop] = sellers.map((seller) => seller._id) as [Types.ObjectId, Types.ObjectId];
  await Category.create([{ name: 'Grains', slug: 'grains' }, { name: 'Fruits', slug: 'fruits' }]);
  await product('Rice', GREENFARM_VENDOR_ID, [size('5kg bag', { from: 20, to: 22, closes: 10, reserved: 40 }), size('25kg bag', { from: 3, closes: 2 })]);
  await product('Maize', farm, [size('50kg bag', { from: 5, closes: 1, limit: 30, reserved: 30, allocated: 10 })]);
  await product('Yam', farm, [size('1 tuber', { from: -3, closes: -5, reserved: 8 })], { category: 'fruits' });
  await product('Mango', farm, [size('1 box', { from: -8, closes: -9, reserved: 6, allocated: 6 })], { category: 'fruits' });
  await product('Cocoa', farm, [size('1 bag', { from: 60, closes: 50, opens: 5 })]);
  await product('Plantain', shop, [size('1 bunch', { from: 12, closes: 9, reserved: 2 })]);
  await product('Millet', GREENFARM_VENDOR_ID, [size('1 bag', { from: 15, closes: 9 })], { publicationStatus: 'draft' });
  // Ten days ago 1 pre-order; this week 3 and a cancelled one; an ordinary order is never counted.
  await placed(farm, 10, 50); await placed(farm, 2, 100); await placed(GREENFARM_VENDOR_ID, 1, 25.5, 'Pre-ordered', true); await placed(farm, 1, 70, 'Confirmed'); await placed(farm, 1, 900, 'Cancelled');
  await Order.collection.insertOne({ number: 'NOW1', user: new Types.ObjectId(), vendorId: farm, status: 'Order Placed', total: 500, createdAt: new Date(), updatedAt: new Date() });
});
after(async () => { await mongoose.disconnect(); await database.stop(); });

test('every listing has one status, so the tabs add up to all', async () => {
  const body = await list();
  const got = Object.fromEntries((body.options as (Listed & { label: string })[]).map((option) => [`${option.name} ${option.label}`, [option.status, option.state]]));
  assert.deepEqual(got, {
    'Yam 1 tuber': ['late', 'closed'], 'Rice 25kg bag': ['open', 'open'], 'Maize 50kg bag': ['waiting', 'full'], 'Plantain 1 bunch': ['waiting', 'stopped'],
    'Rice 5kg bag': ['open', 'open'], 'Cocoa 1 bag': ['open', 'upcoming'], 'Mango 1 box': ['closed', 'closed'], 'Millet 1 bag': ['closed', 'hidden'],
  });
  assert.deepEqual(body.counts, { all: 8, open: 3, waiting: 2, late: 1, closed: 2 });
  assert.equal(names(body)[0], 'Yam', 'late ones first');
  assert.deepEqual(names(body).slice(-2), ['Mango', 'Millet'], 'closed ones last');
  assert.deepEqual(names(await list('?state=waiting')).sort(), ['Maize', 'Plantain']);
  assert.deepEqual(names(await list('?state=overdue')), ['Yam'], 'the link in older notifications still works');
});

test('search and filters narrow the list and the tab counts, and wrong ones are refused', async () => {
  assert.deepEqual(names(await list('?q=volta')).sort(), ['Cocoa', 'Maize', 'Mango', 'Yam']);
  assert.deepEqual(names(await list('?q=25KG')), ['Rice']);
  const [yam] = (await list('?q=yam')).options as Listed[];
  assert.deepEqual(names(await list(`?q=%23${yam!.variantId.slice(-8).toUpperCase()}`)), ['Yam'], 'the listing ID as the page shows it');
  assert.deepEqual(names(await list('?q=.*')), []);
  const fruits = await list('?category=fruits');
  assert.deepEqual([names(fruits), fruits.counts], [['Yam', 'Mango'], { all: 2, open: 0, waiting: 0, late: 1, closed: 1 }]);
  assert.deepEqual(names(await list('?dates=arrive-7')).sort(), ['Maize', 'Rice'], 'goods already late are not arriving');
  assert.deepEqual(names(await list('?dates=close-7')), ['Rice']);
  assert.deepEqual(names(await list(`?vendor=${shop}`)), ['Plantain']);
  const page = await list('?limit=3&page=3');
  assert.deepEqual([page.options.length, page.pagination], [2, { page: 3, limit: 3, total: 8, totalPages: 3 }]);
  for (const wrong of ['state=lost', 'dates=soon', 'vendor=x', 'page=0', 'limit=101', 'limit=1.5']) await admin.get(`/api/admin/preorders?${wrong}`).expect(400);
});

test("GreenFarm's own side has its own listings, choices and figures", async () => {
  const all = await list(), own = await list('?owner=own');
  assert.deepEqual([all.owners, own.owners], [{ all: 8, own: 3 }, { all: 8, own: 3 }]);
  assert.ok((own.options as Listed[]).every((option) => option.seller.name === 'GreenFarm'));
  assert.deepEqual(own.choices, { sellers: [{ _id: String(GREENFARM_VENDOR_ID), name: 'GreenFarm' }], categories: [{ slug: 'grains', name: 'Grains' }] });
  assert.deepEqual(all.choices.sellers.map((seller: { name: string }) => seller.name), ['GreenFarm', 'Stopped Shop', 'Volta Farm']);
  assert.deepEqual([own.figures.orders, own.figures.value, own.figures.delayed, own.figures.waiting, own.figures.overdue], [1, 25.5, 1, 0, 0]);
  assert.equal((await list(`?owner=own&vendor=${farm}`)).options.length, 3, "another seller can't be mixed in");
});

test('the figures are counted from real orders and listings, with a point for every day', async () => {
  const { figures } = await list('?q=nothing-like-this');
  assert.deepEqual([figures.orders, figures.value, figures.delayed, figures.waiting, figures.overdue], [3, 175.5, 1, 2, 1], 'searching never changes them');
  const sum = (line: number[]) => line.reduce((total, value) => total + value, 0);
  const { orders, value, arriving, late } = figures.lines as Record<string, number[]>;
  for (const line of [orders!, value!, arriving!, late!]) assert.equal(line.length, LINE_DAYS);
  assert.deepEqual([sum(orders!.slice(0, 7)), sum(orders!.slice(7))], [1, 3], 'cancelled and ordinary orders are left out');
  assert.deepEqual([sum(value!.slice(0, 7)), sum(value!.slice(7))], [50, 195.5]);
  assert.deepEqual([arriving![5], arriving![12], sum(arriving!)], [20, 2, 22]);
  assert.deepEqual(late!.slice(-4), [0, 1, 1, 1], 'expected three days ago, so late since the day after');
});

test('nobody else reads it, and it never names a customer', async () => {
  await visitor.get('/api/admin/preorders').expect(401);
  assert.doesNotMatch(JSON.stringify(await list()), /Ama Secret|ama@example|0241234567/);
});

test('a GreenFarm listing is stopped and opened again through the product route, keeping its numbers', async () => {
  const [rice] = ((await list('?owner=own&q=5kg bag')).options as Listed[]).filter((option) => option.state === 'open');
  const set = (paused: boolean) => admin.patch(`/api/products/${rice!.productId}`).set(header).send({ variants: [{ _id: rice!.variantId, preorder: { paused } }] });
  const now = async () => ((await list('?owner=own')).options as (Listed & { reserved: number })[]).find((option) => option.variantId === rice!.variantId)!;
  await set(true).expect(200);
  const stopped = await now();
  assert.deepEqual([stopped.state, stopped.status], ['paused', stopped.reserved ? 'waiting' : 'closed']);
  await set(false).expect(200);
  assert.deepEqual([(await now()).state, (await now()).reserved], ['open', stopped.reserved]);
});
