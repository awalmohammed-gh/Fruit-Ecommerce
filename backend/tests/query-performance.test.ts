/**
 * Phase 16 (database indexing and query optimization): the faster reads still give the same answers, and the
 * important ones read only what they return.
 * - The shop: the open sellers are resolved first and the seller join runs after sorting and paging. Hidden sellers,
 *   unpublished listings and array owners stay out; independent sellers' stock stays masked, including for the
 *   stock filters and the stock sort; a page reads about as many listings as it returns (profiler).
 * - My Orders: pages of 20 by cursor, newest first, ties broken by ID, with the counts and totals of every order.
 * - Admin figures (order summary, revenue chart, Orders page counts, platform overview sales) are added up in
 *   MongoDB and match totals worked out here from the same orders.
 * Runs against an in-memory replica set; nothing here touches a real database.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import Category from '../models/Category.js';
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import Vendor from '../models/Vendor.js';
import { browser } from './agent.js';
import { header } from './partners.js';

const adminLogin = { email: 'indexes@greenfarm.test', password: 'Admin-indexes-password' };
const app = createApp({ jwtSecret: randomBytes(48).toString('hex'), admin: adminLogin, authLimit: 1000, secureCookies: false, sameSite: 'lax' });
const admin = browser(app), shopper = browser(app), other = browser(app), visitor = browser(app);
let database: MongoMemoryReplSet;
let shopperId: Types.ObjectId, otherId: Types.ObjectId;
const openSeller = new Types.ObjectId(), pausedSeller = new Types.ObjectId();
const DAY = 86_400_000;

interface Card { _id: string; name: string; stock: number; seller: { slug: string } }
const names = (products: Card[]) => products.map((product) => product.name);

/** A raw product row (inserted without the model, like older data). */
function listing(name: string, fields: Record<string, unknown>) {
  return {
    _id: new Types.ObjectId(), name, description: 'Fresh', price: 10, originalPrice: 10, discount: 0, image: 'https://example.com/p.webp',
    category: 'fresh-fruits', unit: '1 kg', stock: 5, isOrganic: false, rating: 0, reviewCount: 0,
    slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), createdAt: new Date(), updatedAt: new Date(), __v: 0, ...fields,
  };
}

/** A raw order row with everything the order screens read. */
function orderRow(user: Types.ObjectId, status: string, total: number, createdAt: Date, vendorId: Types.ObjectId = GREENFARM_VENDOR_ID) {
  const _id = new Types.ObjectId();
  return {
    _id, vendorId, vendorSnapshot: { name: 'Seller', slug: 'seller' }, number: String(_id).slice(-8).toUpperCase(), user,
    customer: { name: 'Customer', email: 'customer@example.test', phone: '' },
    items: [{ product: new Types.ObjectId(), name: 'Item', image: 'https://example.com/p.webp', unit: '1 kg', price: total, quantity: 1 }],
    shippingAddress: { city: 'Accra', region: 'Greater Accra' }, deliveryInstructions: '', paymentMethod: 'cash', isPaid: status === 'Delivered',
    paidAt: null, subtotal: total, deliveryFee: 0, tax: 0, total, status, statusHistory: [{ status: 'Order Placed', note: '', timestamp: createdAt }],
    cancelReason: '', deliveryPartner: null, deliveryStatus: null, fulfilment: 'delivery', deliveryOtp: '1234', createdAt, updatedAt: createdAt, __v: 0,
  };
}

before(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('greenfarm_query_performance_test'));
  await admin.post('/api/auth/admin/login').set(header).send(adminLogin).expect(200);
  shopperId = new Types.ObjectId((await shopper.post('/api/auth/register').set(header)
    .send({ fullName: 'Ama Pages', email: 'ama-pages@example.test', password: 'Customer-pass-123' }).expect(201)).body.user._id as string);
  otherId = new Types.ObjectId((await other.post('/api/auth/register').set(header)
    .send({ fullName: 'Kofi Other', email: 'kofi-other@example.test', password: 'Customer-pass-123' }).expect(201)).body.user._id as string);
  const seller = (_id: Types.ObjectId, slug: string, operationalStatus: string) => ({
    _id, slug, name: slug, status: 'approved', operationalStatus, location: 'Kumasi, Ashanti', businessCategory: 'Groceries',
    description: '', logo: '', coverImage: '', createdAt: new Date(), updatedAt: new Date(),
  });
  await Vendor.collection.insertMany([seller(openSeller, 'open-farm', 'active'), seller(pausedSeller, 'paused-farm', 'paused')]);
});

after(async () => {
  await mongoose.disconnect();
  await database?.stop();
});

test('the shop sorts and pages on the indexes without changing which listings or stock shoppers see', async () => {
  const at = (minutes: number) => new Date(Date.now() - minutes * 60_000);
  const live = { publicationStatus: 'published', moderationStatus: 'approved' };
  await Product.collection.insertMany([
    // Older GreenFarm data: no owner and no statuses. Its quantity is shown.
    listing('Legacy Yam', { stock: 7, createdAt: at(50) }),
    listing('GreenFarm Kale', { vendorId: GREENFARM_VENDOR_ID, ...live, stock: 3, createdAt: at(40) }),
    // An independent seller: quantities are masked to 1 (in stock) or 0.
    listing('Open Mango', { vendorId: openSeller, ...live, stock: 40, discount: 20, createdAt: at(30) }),
    listing('Open Rice', { vendorId: openSeller, ...live, stock: 0, createdAt: at(20) }),
    listing('Open Milk', { vendorId: openSeller, ...live, stock: 5, createdAt: at(10) }),
    // Never shown: waiting for review, a draft, a paused seller's and an owner stored as an array.
    listing('Pending Pear', { vendorId: openSeller, publicationStatus: 'published', moderationStatus: 'pending', createdAt: at(5) }),
    listing('Draft Date', { vendorId: openSeller, publicationStatus: 'draft', moderationStatus: 'approved', createdAt: at(4) }),
    listing('Paused Plum', { vendorId: pausedSeller, ...live, createdAt: at(3) }),
    listing('Array Apple', { vendorId: [openSeller], ...live, createdAt: at(2) }),
  ]);
  const list = async (query: string) => (await visitor.get(`/api/products?view=card&${query}`).expect(200)).body as { products: Card[]; pagination: { total: number; totalPages: number } };

  const everything = await list('limit=100');
  assert.deepEqual(names(everything.products), ['Open Milk', 'Open Rice', 'Open Mango', 'GreenFarm Kale', 'Legacy Yam']);
  assert.equal(everything.pagination.total, 5);
  const stock = Object.fromEntries(everything.products.map((product) => [product.name, product.stock]));
  assert.deepEqual(stock, { 'Open Milk': 5, 'Open Rice': 0, 'Open Mango': 40, 'GreenFarm Kale': 3, 'Legacy Yam': 7 }, 'every seller\'s real stock (since 2026-12-22)');

  // Pages follow each other with no gap or repeat, and the total covers them all.
  const [first, second, third] = await Promise.all([list('limit=2&page=1'), list('limit=2&page=2'), list('limit=2&page=3')]);
  assert.deepEqual([...names(first.products), ...names(second.products), ...names(third.products)], names(everything.products));
  assert.deepEqual([first.pagination.totalPages, third.pagination.total], [3, 5]);

  // Stock filters and the stock sort work on the real stock (since 2026-12-22): "low" is 1 to 9, so 40 mangoes aren't.
  assert.deepEqual(names((await list('limit=100&stock=low')).products).sort(), ['GreenFarm Kale', 'Legacy Yam', 'Open Milk']);
  assert.deepEqual(names((await list('limit=100&inStock=true')).products).sort(), ['GreenFarm Kale', 'Legacy Yam', 'Open Mango', 'Open Milk']);
  assert.deepEqual(names((await list('limit=100&stock=out')).products), ['Open Rice']);
  const byStock = (await list('limit=100&sort=stock_asc')).products;
  assert.deepEqual(byStock.map((product) => product.stock), [0, 3, 5, 7, 40]);

  // A seller location keeps only that seller's listings; the deals summary counts what the deals page shows.
  assert.deepEqual(names((await list('limit=100&location=Kumasi')).products), ['Open Milk', 'Open Rice', 'Open Mango']);
  assert.equal((await list('limit=100&location=Kumasi')).pagination.total, 3);
  const deals = (await visitor.get('/api/products/offers/summary').expect(200)).body;
  assert.deepEqual([deals.total, deals.maxDiscount], [1, 20]);
  // Category counts skip the seller join but count the same listings; the cover is the newest visible listing's.
  await Category.updateOne({ slug: 'fresh-fruits' }, { $setOnInsert: { name: 'Fresh Fruits', description: 'Fruit' } }, { upsert: true });
  const categories = (await visitor.get('/api/categories').expect(200)).body.categories as { slug: string; productCount: number; cover: string }[];
  const fruit = categories.find((category) => category.slug === 'fresh-fruits');
  assert.deepEqual([fruit?.productCount, fruit?.cover], [5, 'https://example.com/p.webp']);
});

test('the "Save up to" figure on the Deals page is worked out from the old and new prices', async () => {
  const figure = async () => ((await visitor.get('/api/products/offers/summary').expect(200)).body as { maxDiscount: number }).maxDiscount;
  // Saved through the model, as every product form does. The discount sent (90) is ignored: 80 down to 50 is 38%.
  const honey = await Product.create({
    vendorId: GREENFARM_VENDOR_ID, name: 'Forest Honey', description: 'Fresh', category: 'fresh-fruits', image: 'https://example.com/p.webp', unit: '1 kg', stock: 5,
    originalPrice: 80, price: 50, discount: 90,
  });
  assert.equal(await figure(), 38);
  honey.price = 40;
  await honey.save();
  assert.equal(await figure(), 50, 'a lower price raises it');
  honey.stock = 0;
  await honey.save();
  assert.equal(await figure(), 20, 'sold out: the next biggest deal in stock (Open Mango)');
  await honey.deleteOne();
});

test('a shop page reads about as many listings as it returns, in index order', async () => {
  await Product.collection.insertMany(Array.from({ length: 400 }, (_, index) => listing(`Bulk ${index}`, {
    vendorId: GREENFARM_VENDOR_ID, publicationStatus: 'published', moderationStatus: 'approved', createdAt: new Date(Date.now() - (index + 100) * 60_000),
  })));
  const db = mongoose.connection.db!;
  await db.command({ profile: 2, slowms: 0 });
  const since = new Date();
  await visitor.get('/api/products?view=card&limit=12&page=2').expect(200);
  await db.command({ profile: 0 });
  const operations = await db.collection('system.profile').find({ ts: { $gte: since }, ns: /\.products$/, op: 'command', 'command.aggregate': 'products' }).toArray();
  const page = operations.find((operation) => operation.nreturned === 12);
  assert.ok(page, 'the page aggregation was recorded');
  assert.match(String(page.planSummary), /createdAt: -1, _id: -1/);
  assert.notEqual(page.hasSortStage, true, 'no in-memory sort');
  // 24 listings up to the end of page 2, plus the few newer ones the earlier test added.
  assert.ok(page.docsExamined <= 40, `read ${page.docsExamined} listings for a page of 12`);
  await Product.deleteMany({ name: /^Bulk / });
});

test('My Orders comes 20 at a time by cursor, with counts and totals for every order', async () => {
  await Order.deleteMany({});
  const now = Date.now();
  const statuses = ['Order Placed', 'Confirmed', 'Out for Delivery', 'Delivered', 'Cancelled'];
  const mine = Array.from({ length: 25 }, (_, index) => orderRow(shopperId, statuses[index % 5]!, 10 + index, new Date(now - index * DAY)));
  // Two orders of one checkout share their creation time; the cursor still orders and separates them by ID.
  mine[19]!.createdAt = mine[20]!.createdAt = new Date(now - 19 * DAY);
  await Order.collection.insertMany([...mine, ...Array.from({ length: 3 }, (_, index) => orderRow(otherId, 'Delivered', 99, new Date(now - index * DAY)))]);

  const first = (await shopper.get('/api/orders').expect(200)).body;
  assert.equal(first.orders.length, 20);
  assert.equal(typeof first.next, 'string');
  const spent = mine.filter((order) => order.status !== 'Cancelled').reduce((sum, order) => sum + order.total, 0);
  assert.deepEqual(first.summary, { orders: 25, byStatus: { 'Order Placed': 5, Confirmed: 5, 'Out for Delivery': 5, Delivered: 5, Cancelled: 5 }, spent });

  const second = (await shopper.get(`/api/orders?before=${encodeURIComponent(first.next)}`).expect(200)).body;
  assert.equal(second.orders.length, 5);
  assert.equal(second.next, null);
  assert.equal(second.summary, undefined);
  const shown = [...first.orders, ...second.orders] as { _id: string; createdAt: string }[];
  const expected = [...mine].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || String(b._id).localeCompare(String(a._id)));
  assert.deepEqual(shown.map((order) => order._id), expected.map((order) => String(order._id)));

  const cancelled = (await shopper.get('/api/orders?status=cancelled').expect(200)).body;
  assert.equal(cancelled.orders.length, 5);
  assert.ok(cancelled.orders.every((order: { status: string }) => order.status === 'Cancelled'));
  assert.equal((await shopper.get('/api/orders?status=processing&limit=3').expect(200)).body.orders.length, 3);
  // The other customer's orders never appear; nonsense is refused.
  assert.equal((await other.get('/api/orders').expect(200)).body.summary.orders, 3);
  await shopper.get('/api/orders?before=yesterday').expect(400);
  await shopper.get('/api/orders?status=lost').expect(400);
  await shopper.get('/api/orders?limit=0').expect(400);
});

test('admin order figures are added up in MongoDB and match the orders', async () => {
  await Order.deleteMany({});
  const now = Date.now();
  const rows = [
    orderRow(shopperId, 'Delivered', 100, new Date(now - 1_000)),
    orderRow(shopperId, 'Confirmed', 50.25, new Date(now - 2_000), openSeller),
    orderRow(shopperId, 'Cancelled', 999, new Date(now - 3_000)),
    orderRow(otherId, 'Delivered', 20, new Date(now - 3 * DAY), openSeller),
    orderRow(otherId, 'Packed', 30, new Date(now - 40 * DAY)),
    orderRow(otherId, 'Order Placed', 5, new Date(now - 400 * DAY)),
  ];
  await Order.collection.insertMany(rows);
  const kept = rows.filter((row) => row.status !== 'Cancelled');
  const sum = (list: typeof rows) => Math.round(list.reduce((total, row) => total + row.total, 0) * 100) / 100;

  const { summary } = (await admin.get('/api/admin/orders/summary').expect(200)).body;
  assert.equal(summary.orders, 6);
  assert.deepEqual([summary.byStatus.Delivered, summary.byStatus.Cancelled, summary.stages.processing], [2, 1, 1]);
  assert.deepEqual(summary.allTime, { revenue: sum(kept), orders: 5 });
  assert.deepEqual(summary.periods.today, { revenue: 150.25, orders: 2 });

  // The daily chart (last 14 days) holds the three recent orders that count, in their days.
  const daily = (await admin.get('/api/admin/orders/revenue?granularity=daily').expect(200)).body.buckets as { revenue: number; orders: number }[];
  assert.equal(daily.length, 14);
  assert.deepEqual([daily.reduce((total, bucket) => total + bucket.orders, 0), Math.round(daily.reduce((total, bucket) => total + bucket.revenue, 0) * 100) / 100], [3, 170.25]);
  assert.deepEqual(daily.at(-1), { ...daily.at(-1)!, revenue: 150.25, orders: 2 });
  const monthly = (await admin.get('/api/admin/orders/revenue?granularity=monthly').expect(200)).body.buckets as { orders: number }[];
  assert.equal(monthly.reduce((total, bucket) => total + bucket.orders, 0), 4);

  // The Orders page: tab counts, and the total of the selected stage, from the same counts.
  const all = (await admin.get('/api/admin/orders').expect(200)).body;
  assert.deepEqual([all.counts.all, all.counts.completed, all.counts.pending, all.pagination.total], [6, 2, 2, 6]);
  assert.equal(all.orders[0]._id, String(rows[0]!._id));
  const completed = (await admin.get('/api/admin/orders?stage=completed').expect(200)).body;
  assert.deepEqual([completed.pagination.total, completed.orders.length, completed.counts.all], [2, 2, 6]);
  const seller = (await admin.get(`/api/admin/orders?vendor=${openSeller}`).expect(200)).body;
  assert.deepEqual([seller.counts.all, seller.pagination.total], [2, 2]);

  // Platform overview sales: GreenFarm's own and other sellers', cancelled orders left out of sales but counted as orders.
  const { sales } = (await admin.get('/api/admin/overview').expect(200)).body.overview;
  assert.equal(sales.totalOrders, 6);
  assert.deepEqual([sales.allTime.grossSales, sales.allTime.greenFarmSales, sales.allTime.sellerSales, sales.allTime.orders], [sum(kept), 135, 70.25, 5]);
});
