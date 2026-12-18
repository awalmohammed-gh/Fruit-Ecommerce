/**
 * Phase 10 step 3: shopper reports on seller listings, tested against an isolated in-memory MongoDB replica set
 * (never the real database).
 * Covers: only signed-in shoppers can report, only listings the store shows them, and never GreenFarm's own products;
 * reasons are checked; one open report per shopper per listing; the admin gets one notice per newly reported listing;
 * the Vendors Products page counts and lists reported listings; report details never include the reporter; dismissing
 * closes the reports (and lets the shopper report again later); rejecting or removing the listing closes them as
 * "actioned"; and sellers can't read reports.
 */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { openDatabase, prepareDatabase } from '../config/database.js';
import Category from '../models/Category.js';
import Product from '../models/Product.js';
import ListingReport from '../models/ListingReport.js';
import Notification from '../models/Notification.js';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import { browser } from './agent.js';

const credentials = { email: 'platform@example.test', password: 'Vendor-admin-123' };
const app = createApp({ jwtSecret: randomBytes(48).toString('hex'), email: null, admin: credentials });
const header = { 'X-GreenFarm-Request': 'true' };
const admin = browser(app);
const seller = browser(app);
const shopper = browser(app);
const neighbour = browser(app);
const visitor = browser(app);
let db: MongoMemoryReplSet | undefined;

before(async () => {
  db = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await openDatabase(db.getUri('greenfarm_reports_test'), undefined, { autoIndex: false });
  await prepareDatabase();
  await Category.create([{ name: 'Fruit', slug: 'fruit' }]);
});
after(async () => { await mongoose.disconnect(); await db?.stop(); });

const fields = { description: 'Fresh produce', price: 20, category: 'fruit', unit: 'kg', image: 'https://example.com/fruit.webp', stock: 9 };

test('shoppers report seller listings privately and admins dismiss or act on them', async () => {
  await admin.post('/api/auth/admin/login').set(header).send(credentials).expect(200);
  const sellerId = (await seller.post('/api/auth/register').set(header)
    .send({ fullName: 'Ama Seller', email: 'ama@example.test', password: 'Vendor-user-123' }).expect(201)).body.user._id as string;
  const vendor = (await admin.post('/api/admin/vendors').set(header).send({ name: 'Ama Farm', slug: 'ama-farm' }).expect(201)).body.vendor as { _id: string };
  await admin.patch(`/api/admin/vendors/${vendor._id}/status`).set(header).send({ status: 'approved' }).expect(200);
  await admin.put(`/api/admin/vendors/${vendor._id}/members/${sellerId}`).set(header).send({ active: true }).expect(200);
  const workspace = '/api/vendors/ama-farm';
  const create = async (name: string, extra: object = {}) =>
    (await seller.post(`${workspace}/products`).set(header).send({ ...fields, name, publicationStatus: 'published', ...extra }).expect(201)).body.product as { _id: string; slug: string };
  const decide = async (id: string, body: object) => {
    const { updatedAt } = (await Product.findById(id).select('updatedAt').lean())!;
    await admin.patch(`/api/admin/vendors/${vendor._id}/products/${id}/moderation`).set(header).send({ updatedAt: updatedAt!.toISOString(), ...body }).expect(200);
  };
  const mangoes = await create('Mangoes');
  await decide(mangoes._id, { moderationStatus: 'approved' });
  const waiting = await create('Pears');
  const ours = await Product.create({ ...fields, name: 'GreenFarm Apples', vendorId: GREENFARM_VENDOR_ID });
  const shopperEmail = 'kwesi@example.test';
  await shopper.post('/api/auth/register').set(header).send({ fullName: 'Kwesi Shopper', email: shopperEmail, password: 'Shopper-user-123' }).expect(201);
  await neighbour.post('/api/auth/register').set(header).send({ fullName: 'Efua Shopper', email: 'efua@example.test', password: 'Shopper-user-123' }).expect(201);
  const report = (agent: ReturnType<typeof browser>, id: string, body: object) => agent.post(`/api/products/${id}/reports`).set(header).send(body);

  // Signed-in shoppers only; a real reason; "other" needs a note; only seller listings the store shows.
  await report(visitor, mangoes._id, { reason: 'wrong-photo' }).expect(401);
  await report(shopper, mangoes._id, { reason: 'bad' }).expect(400);
  await report(shopper, mangoes._id, { reason: 'other' }).expect(400);
  await report(shopper, String(ours._id), { reason: 'wrong-photo' }).expect(404);
  await report(shopper, waiting._id, { reason: 'wrong-photo' }).expect(404);
  await report(shopper, mangoes.slug, { reason: 'unsafe-food', note: 'Mouldy when delivered.' }).expect(201);
  // One open report per shopper per listing; another shopper can add theirs.
  const again = await report(shopper, mangoes._id, { reason: 'wrong-photo' }).expect(409);
  assert.match(again.body.message, /already reported/);
  await report(neighbour, mangoes._id, { reason: 'wrong-photo' }).expect(201);
  // The admin hears once per newly reported listing, not once per report.
  assert.equal(await Notification.countDocuments({ title: 'Listing reported' }), 1);
  const stored = await ListingReport.findOne({ reason: 'unsafe-food' }).lean();
  assert.equal(String(stored!.vendorId), vendor._id);

  // Vendors Products: counts, the Reported tab, and per-row report counts.
  const summary = (await admin.get('/api/admin/marketplace/products/summary').expect(200)).body;
  assert.equal(summary.counts.reported, 1);
  const tab = (await admin.get('/api/admin/marketplace/products?state=reported').expect(200)).body.products as { name: string; openReports: number }[];
  assert.deepEqual(tab.map(row => [row.name, row.openReports]), [['Mangoes', 2]]);
  const live = (await admin.get('/api/admin/marketplace/products?state=live').expect(200)).body.products as { openReports: number }[];
  assert.equal(live[0]!.openReports, 2);

  // The details give reasons and notes, never who reported; sellers can't read them at all.
  const details = await admin.get(`/api/admin/marketplace/products/${mangoes._id}/reports`).expect(200);
  assert.deepEqual(details.body.reports.map((item: { reason: string }) => item.reason).sort(), ['unsafe-food', 'wrong-photo']);
  assert.doesNotMatch(JSON.stringify(details.body), /reporterId|kwesi|Kwesi|efua/i);
  await admin.get(`/api/admin/marketplace/products/${ours._id}/reports`).expect(404);
  await seller.get(`/api/admin/marketplace/products/${mangoes._id}/reports`).expect(401);
  const sellerNotices = (await seller.get(`${workspace}/notifications`).expect(200)).body.notifications as { title: string }[];
  assert.ok(sellerNotices.every(notice => !/report/i.test(notice.title)));

  // Dismissing closes every open report; a second dismissal has nothing left; the shopper may report again later.
  const dismissed = await admin.post(`/api/admin/marketplace/products/${mangoes._id}/reports/dismiss`).set(header).send({ note: 'Photo checked, matches.' }).expect(200);
  assert.equal(dismissed.body.dismissed, 2);
  await admin.post(`/api/admin/marketplace/products/${mangoes._id}/reports/dismiss`).set(header).send({}).expect(409);
  assert.equal((await admin.get('/api/admin/marketplace/products/summary').expect(200)).body.counts.reported, 0);
  const closed = await ListingReport.find({ productId: mangoes._id }).lean();
  assert.ok(closed.every(item => item.status === 'dismissed' && item.resolvedBy === credentials.email && item.resolution === 'Photo checked, matches.'));
  await report(shopper, mangoes._id, { reason: 'misleading-price', note: 'Charged more at the door.' }).expect(201);
  assert.equal(await Notification.countDocuments({ title: 'Listing reported' }), 2);

  // Removing the listing closes its open reports as actioned, with the admin's reason; it then can't be reported.
  await decide(mangoes._id, { moderationStatus: 'removed', reason: 'Repeated complaints about quality.' });
  const actioned = await ListingReport.findOne({ productId: mangoes._id, reason: 'misleading-price' }).lean();
  assert.deepEqual([actioned!.status, actioned!.resolution, actioned!.resolvedBy], ['actioned', 'Repeated complaints about quality.', credentials.email]);
  assert.equal((await admin.get('/api/admin/marketplace/products/summary').expect(200)).body.counts.reported, 0);
  await report(neighbour, mangoes._id, { reason: 'wrong-photo' }).expect(404);
});
