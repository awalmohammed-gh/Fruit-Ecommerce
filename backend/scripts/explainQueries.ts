/**
 * Phase 16 query measurement: how the app's important requests use MongoDB indexes, at realistic volumes.
 * Run: npx tsx scripts/explainQueries.ts [report.md]
 *
 * Never touches a real database: it starts a temporary in-memory replica set, seeds it (about 20,000 products,
 * 50,000 orders, 5,000 customers, 220 sellers and 30,000 delivery assignments), signs in as an administrator, a
 * seller, a shopper and a delivery partner through the real API, then calls each endpoint with MongoDB's profiler
 * recording every operation. For each operation it reports the plan MongoDB chose (planSummary: IXSCAN on which
 * index, or COLLSCAN for a full collection scan), the index keys and documents it examined, the documents it
 * returned, whether it sorted in memory and how long it took: the same figures as explain("executionStats").
 * Because the requests go through the real routes and controllers, running it before and after a change measures
 * exactly what the app does. Each request runs twice and only the second (warm) run is reported. "request ms" is the
 * whole HTTP request, including work the server does after MongoDB answers.
 * The optional argument writes the report as Markdown as well (backend/DATABASE_INDEXES.md quotes it). The report
 * ends with the size of every index on products, orders and delivery assignments.
 */
import fs from 'node:fs';
import { randomBytes } from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { openDatabase, prepareDatabase } from '../config/database.js';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import { mainCategories } from '../config/mainCategories.js';
import Category from '../models/Category.js';
import DeliveryAssignment from '../models/DeliveryAssignment.js';
import DeliveryPartner from '../models/DeliveryPartner.js';
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import User from '../models/User.js';
import Vendor from '../models/Vendor.js';

const reportPath = process.argv[2];
const header = { 'X-GreenFarm-Request': 'true' };
const admin = { email: 'platform@example.test', password: 'Measure-admin-123' };
const app = createApp({ jwtSecret: randomBytes(48).toString('hex'), email: null, admin, authLimit: 100_000 });

/** A seeded random number generator (mulberry32), so every run measures the same data. */
let seed = 16;
const random = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let value = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
  return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
};
const pick = <T,>(list: readonly T[]) => list[Math.floor(random() * list.length)]!;
const DAY = 86_400_000;
const daysAgo = (days: number) => new Date(Date.now() - days * DAY);

const db = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
await openDatabase(db.getUri('greenfarm_explain'), undefined, { autoIndex: false });
await prepareDatabase();

// ---- Accounts, through the API -------------------------------------------------------------------------------
const adminAgent = request.agent(app);
const sellerAgent = request.agent(app);
const shopperAgent = request.agent(app);
const riderAgent = request.agent(app);
await adminAgent.post('/api/auth/admin/login').set(header).send(admin).expect(200);
const sellerUser = (await sellerAgent.post('/api/auth/register').set(header)
  .send({ fullName: 'Ama Seller', email: 'ama.seller@example.test', password: 'Measure-seller-123' }).expect(201)).body.user._id as string;
const shopperId = new Types.ObjectId((await shopperAgent.post('/api/auth/register').set(header)
  .send({ fullName: 'Kofi Shopper', email: 'kofi.shopper@example.test', password: 'Measure-shopper-123' }).expect(201)).body.user._id as string);
const own = (await adminAgent.post('/api/admin/vendors').set(header).send({ name: 'Measure Farm', slug: 'measure-farm' }).expect(201)).body.vendor as { _id: string };
await adminAgent.patch(`/api/admin/vendors/${own._id}/status`).set(header).send({ status: 'approved' }).expect(200);
await adminAgent.put(`/api/admin/vendors/${own._id}/members/${sellerUser}`).set(header).send({ active: true, role: 'manager', permissions: ['catalog:read', 'orders:read', 'analytics:read', 'activity:read'] }).expect(200);
const ownId = new Types.ObjectId(own._id);
const rider = {
  fullName: 'Yaw Rider', email: 'yaw.rider@example.test', phone: '0201110001', dateOfBirth: '1994-03-12', region: 'Greater Accra',
  city: 'Accra', address: '7 Ring Road', digitalAddress: 'ga-123-4567', transportType: 'motorbike', vehicleType: 'Honda Ace 125',
  vehicleRegistration: 'gr 1234-20', licenseNumber: 'dl-55555', idType: 'ghana-card', idNumber: 'GHA-123456789-0',
  emergencyContactName: 'Akosua Rider', emergencyContactPhone: '0207654321', availability: 'full-time',
};
const applied = (await riderAgent.post('/api/delivery/application').set(header).send(rider).expect(201)).body;
await adminAgent.patch(`/api/admin/delivery/applications/${applied.application._id}/status`).set(header).send({ status: 'Approved' }).expect(200);
await riderAgent.post('/api/delivery/activate').set(header).send({ email: rider.email, reference: applied.reference, password: 'Measure-rider-123' }).expect(200);
const riderId = new Types.ObjectId(applied.application._id as string);

// ---- Bulk data, straight into the collections ----------------------------------------------------------------
const started = Date.now();
await Category.insertMany(mainCategories.map(({ slug, name }) => ({ slug, name, description: name })));
const slugs = mainCategories.map((category) => category.slug);
const towns = ['Accra, Ghana', 'Kumasi, Ashanti', 'Tema, Greater Accra', 'Takoradi, Western', 'Tamale, Northern', 'Ho, Volta', 'Cape Coast, Central'];
const sellers = Array.from({ length: 220 }, (_, index) => ({
  _id: new Types.ObjectId(), name: `Seller ${index}`, slug: `seller-${index}`, location: pick(towns), businessCategory: 'Groceries',
  description: 'Fresh food from a local business.', logo: '', coverImage: '',
  // 200 open for business, 10 paused, 10 suspended: hidden sellers must not appear anywhere public.
  status: index < 210 ? 'approved' : 'suspended', operationalStatus: index >= 200 && index < 210 ? 'paused' : 'active',
  administration: { verificationStatus: index % 3 ? 'verified' : 'unverified' },
  createdAt: daysAgo(400 - index), updatedAt: daysAgo(10),
}));
await Vendor.collection.insertMany(sellers);
const owners = [GREENFARM_VENDOR_ID, ownId, ...sellers.map((seller) => seller._id)];
const productsOf = new Map<string, Types.ObjectId[]>();
const states = [
  ...Array(16).fill(['published', 'approved']), ['published', 'pending'], ['draft', 'pending'], ['published', 'rejected'], ['archived', 'approved'],
] as [string, string][];
let made = 0;
for (let batch = 0; batch < 4; batch++) {
  const rows = Array.from({ length: 5_000 }, () => {
    const index = made++;
    // GreenFarm 1,000 listings, the measured seller 400, the rest spread over the other sellers.
    const vendorId = index < 1_000 ? GREENFARM_VENDOR_ID : index < 1_400 ? ownId : pick(sellers)._id;
    const [publicationStatus, moderationStatus] = vendorId === GREENFARM_VENDOR_ID ? ['published', 'approved'] : pick(states);
    const price = Math.round((2 + random() * 400) * 100) / 100;
    const discount = random() < 0.3 ? Math.ceil(random() * 40) : 0;
    const createdAt = daysAgo(random() * 365);
    const id = new Types.ObjectId();
    productsOf.set(String(vendorId), [...(productsOf.get(String(vendorId)) ?? []), id]);
    return {
      _id: id, vendorId, publicationStatus, moderationStatus, name: `Product ${index} ${pick(['mango', 'rice', 'tomato', 'yam', 'milk', 'bread'])}`,
      description: 'Fresh from the farm', price, originalPrice: discount ? Math.round(price / (1 - discount / 100) * 100) / 100 : price, discount,
      image: 'https://example.com/p.webp', gallery: [], storage: '', category: pick(slugs), unit: '1 kg', stock: random() < 0.15 ? 0 : Math.floor(random() * 200),
      isOrganic: random() < 0.2, rating: random() < 0.4 ? Math.round((3 + random() * 2) * 10) / 10 : 0, reviewCount: random() < 0.4 ? Math.floor(random() * 80) : 0,
      slug: `product-${index}`, createdAt, updatedAt: new Date(createdAt.getTime() + random() * 30 * DAY), __v: 0,
    };
  });
  await Product.collection.insertMany(rows);
}
const customers = Array.from({ length: 5_000 }, (_, index) => ({
  _id: new Types.ObjectId(), fullName: `Customer ${index}`, email: `customer${index}@example.test`, password: 'not-used', role: 'user',
  isActive: index % 10 !== 0, phone: '', createdAt: daysAgo(random() * 500), updatedAt: daysAgo(1),
}));
await User.collection.insertMany(customers);
const partners = Array.from({ length: 49 }, (_, index) => ({
  _id: new Types.ObjectId(), fullName: `Rider ${index}`, email: `rider${index}@example.test`, phone: `02022${String(index).padStart(5, '0')}`,
  status: 'Approved', replaced: false, createdAt: daysAgo(300), updatedAt: daysAgo(3),
}));
await DeliveryPartner.collection.insertMany(partners);
const statuses = [...Array(11).fill('Delivered'), 'Cancelled', 'Cancelled', 'Order Placed', 'Order Placed', 'Confirmed', 'Packed', 'Assigned', 'Out for Delivery'];
const delivery: Record<string, string> = { Assigned: 'Assigned', 'Out for Delivery': 'On The Way', Delivered: 'Delivered' };
for (let batch = 0; batch < 10; batch++) {
  const orders: Record<string, unknown>[] = [];
  const assignments: Record<string, unknown>[] = [];
  for (let line = 0; line < 5_000; line++) {
    const index = batch * 5_000 + line;
    // 20% GreenFarm, 6% the measured seller, the rest spread; the measured shopper places 250 of them.
    const vendorId = index % 5 === 0 ? GREENFARM_VENDOR_ID : index % 17 === 0 ? ownId : pick(sellers.slice(0, 200))._id;
    const user = index % 200 === 0 ? shopperId : pick(customers)._id;
    const status = pick(statuses);
    const createdAt = daysAgo(random() * 365);
    const items = Array.from({ length: 1 + Math.floor(random() * 3) }, () => ({
      product: pick(productsOf.get(String(vendorId))!), name: 'Item', image: 'https://example.com/p.webp', unit: '1 kg',
      price: Math.round((2 + random() * 100) * 100) / 100, quantity: 1 + Math.floor(random() * 4),
    }));
    const subtotal = Math.round(items.reduce((sum, item) => sum + item.price * item.quantity, 0) * 100) / 100;
    const _id = new Types.ObjectId();
    const partner = delivery[status] ? (index % 20 === 0 ? riderId : pick(partners)._id) : null;
    const history = [{ status: 'Order Placed', note: '', timestamp: createdAt }];
    if (status !== 'Order Placed' && status !== 'Cancelled') history.push({ status: 'Confirmed', note: '', timestamp: new Date(createdAt.getTime() + 3_600_000) });
    if (status === 'Delivered') history.push({ status: 'Delivered', note: '', timestamp: new Date(createdAt.getTime() + 6 * 3_600_000) });
    if (status === 'Cancelled') history.push({ status: 'Cancelled', note: '', timestamp: new Date(createdAt.getTime() + 1_800_000) });
    orders.push({
      _id, vendorId, vendorSnapshot: { name: 'Seller', slug: 'seller' }, number: String(_id).slice(-8).toUpperCase(), user,
      customer: { name: 'Customer', email: 'customer@example.test', phone: '' }, items, shippingAddress: { city: 'Accra', region: 'Greater Accra' },
      deliveryInstructions: '', paymentMethod: 'cash', isPaid: status === 'Delivered', paidAt: status === 'Delivered' ? history.at(-1)!.timestamp : null,
      subtotal, deliveryFee: 10, tax: 0, total: subtotal + 10, status, statusHistory: history,
      cancelReason: status === 'Cancelled' ? pick(['Cancelled by vendor', 'Cancelled by customer']) : '', deliveryPartner: partner,
      deliveryStatus: delivery[status] ?? null, fulfilment: 'delivery', deliveryOtp: '1234', createdAt, updatedAt: history.at(-1)!.timestamp, __v: 0,
    });
    if (partner) assignments.push({
      order: _id, deliveryPartner: partner, assignedBy: 'admin', assignedAt: new Date(createdAt.getTime() + 2 * 3_600_000),
      status: delivery[status], active: status !== 'Delivered', notes: '', failureReason: '', history: [],
      completedAt: status === 'Delivered' ? history.at(-1)!.timestamp : null, createdAt, updatedAt: history.at(-1)!.timestamp, __v: 0,
    });
  }
  await Order.collection.insertMany(orders);
  await DeliveryAssignment.collection.insertMany(assignments);
}
console.log(`Seeded in ${Math.round((Date.now() - started) / 1000)} s: ${await Product.estimatedDocumentCount()} products, ${await Order.estimatedDocumentCount()} orders, `
  + `${await User.estimatedDocumentCount()} customers, ${await Vendor.estimatedDocumentCount()} sellers, ${await DeliveryAssignment.estimatedDocumentCount()} assignments`);

// ---- Profiling ----------------------------------------------------------------------------------------------
const database = mongoose.connection.db!;
await database.command({ profile: 0 });
await database.collection('system.profile').drop().catch(() => undefined);
await database.createCollection('system.profile', { capped: true, size: 64 * 1024 * 1024 });
await database.command({ profile: 2, slowms: 0 });
const ignored = /\.(sessions|ratelimits|system\.|notificationcounters|sitecontents|adminsettings|vendormemberships|notifications|notificationreceipts)/;

interface Operation { ns: string; op: string; planSummary?: string; keysExamined?: number; docsExamined?: number; nreturned?: number; millis: number; hasSortStage?: boolean; command?: Record<string, unknown> }
const lines: string[] = [];
const say = (text = '') => { console.log(text); lines.push(text); };

/** Calls one endpoint twice and reports every database operation of the second call. */
async function measure(name: string, agent: ReturnType<typeof request.agent>, path: string) {
  await agent.get(path).set(header).expect(200);
  const since = new Date();
  await new Promise((resolve) => setTimeout(resolve, 5));
  const sent = performance.now();
  const response = await agent.get(path).set(header).expect(200);
  const wall = Math.round(performance.now() - sent);
  await new Promise((resolve) => setTimeout(resolve, 50));
  const ops = (await database.collection<Operation>('system.profile').find({ ts: { $gt: since } }).sort({ ts: 1 }).toArray())
    .filter((op) => !ignored.test(op.ns) && op.op !== 'insert' && op.op !== 'update');
  const collscan = ops.some((op) => op.planSummary?.includes('COLLSCAN'));
  const sorted = ops.some((op) => op.hasSortStage);
  const totals = ops.reduce((sum, op) => ({ keys: sum.keys + (op.keysExamined ?? 0), docs: sum.docs + (op.docsExamined ?? 0), ms: sum.ms + op.millis }), { keys: 0, docs: 0, ms: 0 });
  say(`### ${name}`);
  say(`\`GET ${path}\` (${JSON.stringify(response.body).length.toLocaleString('en-GH')} bytes, ${wall} ms): ${ops.length} operations, `
    + `${totals.keys.toLocaleString('en-GH')} index keys and ${totals.docs.toLocaleString('en-GH')} documents examined, ${totals.ms} ms in MongoDB`
    + `${collscan ? ', **collection scan**' : ''}${sorted ? ', **in-memory sort**' : ''}`);
  say('');
  say('| collection | operation | plan | keys | docs | returned | ms | sort |');
  say('|---|---|---|---:|---:|---:|---:|---|');
  for (const op of ops) {
    const kind = op.command ? Object.keys(op.command)[0] : op.op;
    say(`| ${op.ns.split('.').pop()} | ${kind} | ${(op.planSummary ?? '-').replace(/\|/g, '/')} | ${op.keysExamined ?? 0} | ${op.docsExamined ?? 0} | ${op.nreturned ?? 0} | ${op.millis} | ${op.hasSortStage ? 'yes' : ''} |`);
  }
  say('');
  return { name, ...totals, wall, collscan, sorted };
}

const results = [];
say(`# Query measurements (${new Date().toISOString().slice(0, 10)})`);
say('');
results.push(await measure('Shop: all products, newest first', shopperAgent, '/api/products?view=card&limit=12'));
results.push(await measure('Shop: all products, page 40', shopperAgent, '/api/products?view=card&limit=12&page=40'));
results.push(await measure('Shop: one category by price', shopperAgent, '/api/products?view=card&limit=12&category=fresh-fruits&sort=price_asc'));
results.push(await measure('Shop: price range, in stock', shopperAgent, '/api/products?view=card&limit=12&minPrice=20&maxPrice=50&inStock=true'));
results.push(await measure('Shop: search', shopperAgent, '/api/products?view=card&limit=12&q=mango'));
results.push(await measure('Shop: on sale, biggest discount', shopperAgent, '/api/products?view=card&limit=12&onSale=true&sort=discount'));
results.push(await measure('Deals: summary', shopperAgent, '/api/products/offers/summary'));
results.push(await measure('Seller shop page', shopperAgent, '/api/products?view=card&limit=8&vendor=seller-7'));
results.push(await measure('Vendor directory', shopperAgent, '/api/vendors?view=directory'));
results.push(await measure('My Orders', shopperAgent, '/api/orders'));
results.push(await measure('Seller: overview', sellerAgent, '/api/vendors/measure-farm/overview'));
results.push(await measure('Seller: products', sellerAgent, '/api/vendors/measure-farm/products?limit=20'));
results.push(await measure('Seller: inventory, needs restocking', sellerAgent, '/api/vendors/measure-farm/products?limit=20&stock=restock&lowStockBelow=10'));
results.push(await measure('Admin: stock, out of stock', adminAgent, '/api/products/manage/list?limit=20&stock=out'));
results.push(await measure('Seller: orders', sellerAgent, '/api/vendors/measure-farm/orders'));
results.push(await measure('Seller: analytics, 90 days', sellerAgent, '/api/vendors/measure-farm/analytics?days=90'));
results.push(await measure('Admin: platform overview', adminAgent, '/api/admin/overview'));
results.push(await measure('Admin: order summary', adminAgent, '/api/admin/orders/summary'));
results.push(await measure('Admin: revenue by month', adminAgent, '/api/admin/orders/revenue?granularity=monthly'));
results.push(await measure('Admin: orders, newest first', adminAgent, '/api/admin/orders'));
results.push(await measure('Admin: listings waiting for review', adminAgent, '/api/admin/marketplace/products?state=review'));
results.push(await measure('Admin: customers', adminAgent, '/api/admin/customers'));
results.push(await measure('Admin: delivery assignments', adminAgent, '/api/admin/delivery/assignments'));
results.push(await measure('Rider: delivery history', riderAgent, '/api/delivery/deliveries?view=history'));
results.push(await measure('Rider: summary', riderAgent, '/api/delivery/summary'));

say('## Summary');
say('');
say('| request | keys examined | docs examined | MongoDB ms | request ms | collection scan | in-memory sort |');
say('|---|---:|---:|---:|---:|---|---|');
for (const row of results) say(`| ${row.name} | ${row.keys.toLocaleString('en-GH')} | ${row.docs.toLocaleString('en-GH')} | ${row.ms} | ${row.wall} | ${row.collscan ? 'yes' : ''} | ${row.sorted ? 'yes' : ''} |`);
say('');
say('## Index sizes');
say('');
say('What each index costs in storage at these volumes (WiredTiger, compressed), next to the data it indexes.');
say('');
say('| collection | documents | data | index | size |');
say('|---|---:|---:|---|---:|');
// Sizes are file sizes: write a checkpoint first so they include everything inserted above.
await database.admin().command({ fsync: 1 });
const kb = (bytes: number) => `${Math.round(bytes / 1024).toLocaleString('en-GH')} KB`;
for (const name of ['products', 'orders', 'deliveryassignments']) {
  const stats = await database.command({ collStats: name });
  for (const [index, size] of Object.entries(stats.indexSizes as Record<string, number>)) say(`| ${name} | ${stats.count.toLocaleString('en-GH')} | ${kb(stats.size)} | ${index} | ${kb(size)} |`);
}
if (reportPath) fs.writeFileSync(reportPath, `${lines.join('\n')}\n`);

await mongoose.disconnect();
await db.stop();
