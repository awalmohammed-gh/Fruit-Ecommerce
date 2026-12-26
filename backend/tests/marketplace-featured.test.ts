/**
 * Phase 10 step 4: featured sellers, tested against an isolated in-memory MongoDB replica set (never the real database).
 * Featured products were removed on 2026-12-22 (paid Sponsored Products replaced them, tests/product-boosts.test.ts).
 * Covers: only marketplace:manage can read or save the list (catalog-only operators, sellers and visitors can't);
 * input checks (limits, duplicates, unknown sellers); a new seller must be open, while one already listed may stay
 * hidden; shoppers get only open sellers, in the admin's order, and a hidden one drops out on its own and returns when
 * open again; a stale save is refused with 409; each save records its author; featuring never changes the seller's
 * record; the old featured-products address is gone, and the product list saved before stays in the database untouched.
 */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { openDatabase, prepareDatabase } from '../config/database.js';
import Vendor from '../models/Vendor.js';
import SiteContent from '../models/SiteContent.js';
import { siteContent } from '../services/content.js';
import { browser } from './agent.js';

const credentials = { email: 'platform@example.test', password: 'Vendor-admin-123' };
const app = createApp({ jwtSecret: randomBytes(48).toString('hex'), email: null, admin: credentials });
const header = { 'X-GreenFarm-Request': 'true' };
const admin = browser(app);
const catalogue = browser(app);
const seller = browser(app);
const visitor = browser(app);
let db: MongoMemoryReplSet | undefined;

before(async () => {
  db = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await openDatabase(db.getUri('greenfarm_featured_test'), undefined, { autoIndex: false });
  await prepareDatabase();
});
after(async () => { await mongoose.disconnect(); await db?.stop(); });

test('admins curate featured sellers that shoppers see only while open', async () => {
  await admin.post('/api/auth/admin/login').set(header).send(credentials).expect(200);
  const sellerId = (await seller.post('/api/auth/register').set(header)
    .send({ fullName: 'Ama Seller', email: 'ama@example.test', password: 'Vendor-user-123' }).expect(201)).body.user._id as string;
  const vendor = (await admin.post('/api/admin/vendors').set(header).send({ name: 'Ama Farm', slug: 'ama-farm' }).expect(201)).body.vendor as { _id: string };
  await admin.patch(`/api/admin/vendors/${vendor._id}/status`).set(header).send({ status: 'approved' }).expect(200);
  await admin.put(`/api/admin/vendors/${vendor._id}/members/${sellerId}`).set(header).send({ active: true }).expect(200);
  await admin.post('/api/admin/vendors').set(header).send({ name: 'Quiet Farm', slug: 'quiet-farm' }).expect(201); // never approved

  // A product list saved before featured products were removed stays as it was.
  await siteContent();
  const oldProduct = new mongoose.Types.ObjectId();
  await SiteContent.updateOne({ key: 'site' }, { $set: { 'featured.products': [oldProduct] } });

  // Nothing featured yet; the old products address is gone.
  await visitor.get('/api/content/featured/products').expect(404);
  assert.deepEqual((await visitor.get('/api/content/featured/sellers').expect(200)).body.vendors, []);
  const empty = (await admin.get('/api/admin/marketplace/featured').expect(200)).body;
  assert.deepEqual([empty.products, empty.sellers, empty.updatedAt, empty.limits], [undefined, [], null, { sellers: 6 }]);

  // Only marketplace:manage; a catalogue operator, a seller and a visitor are all refused.
  const temporaryPassword = 'Temporary-operator-123';
  await admin.post('/api/admin/administrators').set(header)
    .send({ fullName: 'Catalogue Operator', email: 'catalogue@example.test', temporaryPassword, permissions: ['catalog:read', 'catalog:write'] }).expect(201);
  await catalogue.post('/api/auth/admin/login').set(header).send({ email: 'catalogue@example.test', password: temporaryPassword }).expect(200);
  const chosen = 'Chosen-operator-password-123';
  await catalogue.patch('/api/admin/account/password').set(header).send({ currentPassword: temporaryPassword, newPassword: chosen, confirmPassword: chosen }).expect(200);
  const body = { sellers: ['ama-farm'], updatedAt: null };
  await catalogue.get('/api/admin/marketplace/featured').expect(403);
  await catalogue.put('/api/admin/marketplace/featured').set(header).send(body).expect(403);
  await seller.put('/api/admin/marketplace/featured').set(header).send(body).expect(401);
  await visitor.put('/api/admin/marketplace/featured').set(header).send(body).expect(401);

  // Input checks: limits, duplicates, malformed and unknown sellers, and sellers the store doesn't show.
  const save = (input: object) => admin.put('/api/admin/marketplace/featured').set(header).send({ sellers: [], updatedAt: null, ...input });
  await save({ sellers: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] }).expect(400);
  await save({ sellers: ['ama-farm', 'ama-farm'] }).expect(400);
  await save({ sellers: ['Not A Slug!'] }).expect(400);
  await save({ sellers: 'ama-farm' }).expect(400);
  await save({ sellers: ['no-such-farm'] }).expect(400);
  assert.match((await save({ sellers: ['quiet-farm'] }).expect(400)).body.message, /Quiet Farm isn't open/);
  await save({ updatedAt: 'yesterday' }).expect(400);

  // A good save: GreenFarm's own store may be featured too. The author is recorded. A products field is ignored.
  const first = (await save({ sellers: ['ama-farm', 'greenfarm'], products: [String(new mongoose.Types.ObjectId())] }).expect(200)).body;
  assert.deepEqual(first.sellers.map((item: { slug: string }) => item.slug), ['ama-farm', 'greenfarm']);
  assert.equal(first.updatedBy, credentials.email);
  assert.equal(first.message, 'Featured sellers saved');
  assert.deepEqual((await SiteContent.findOne({ key: 'site' }).lean())!.featured!.products!.map(String), [String(oldProduct)], 'the old product list is left alone');

  // Shoppers see them in the admin's order, with public fields only.
  const shown = async () => ((await visitor.get('/api/content/featured/sellers').expect(200)).body.vendors as { slug: string }[]).map(item => item.slug);
  assert.deepEqual(await shown(), ['ama-farm', 'greenfarm']);
  const publicSellers = await visitor.get('/api/content/featured/sellers').expect(200);
  assert.doesNotMatch(JSON.stringify(publicSellers.body), new RegExp(`${vendor._id}|vendorId|contactEmail|status`));

  // A stale save is refused; the version from the last save works.
  await save({ sellers: ['greenfarm'] }).expect(409);
  const reordered = (await save({ sellers: ['greenfarm', 'ama-farm'], updatedAt: first.updatedAt }).expect(200)).body;
  assert.deepEqual(await shown(), ['greenfarm', 'ama-farm']);

  // Suspending the seller hides it from shoppers without touching the saved list.
  await admin.patch(`/api/admin/vendors/${vendor._id}/status`).set(header).send({ status: 'suspended', reason: 'Checking documents.', openOrders: 'keep' }).expect(200);
  assert.deepEqual(await shown(), ['greenfarm']);
  const adminView = (await admin.get('/api/admin/marketplace/featured').expect(200)).body;
  assert.deepEqual(adminView.sellers.map((item: { slug: string; live: boolean }) => [item.slug, item.live]), [['greenfarm', true], ['ama-farm', false]]);

  // A hidden seller already on the list may stay (the admin keeps its place), but can't be added back once removed.
  const kept = (await save({ sellers: ['ama-farm'], updatedAt: reordered.updatedAt }).expect(200)).body;
  const emptied = (await save({ sellers: [], updatedAt: kept.updatedAt }).expect(200)).body;
  assert.match((await save({ sellers: ['ama-farm'], updatedAt: emptied.updatedAt }).expect(400)).body.message, /Ama Farm isn't open/);

  // Back in the store: reinstating brings a featured seller back automatically.
  await save({ sellers: ['greenfarm'], updatedAt: emptied.updatedAt }).expect(200);
  await SiteContent.updateOne({ key: 'site' }, { $push: { 'featured.sellers': new mongoose.Types.ObjectId(vendor._id) } });
  await admin.patch(`/api/admin/vendors/${vendor._id}/status`).set(header).send({ status: 'approved' }).expect(200);
  assert.deepEqual(await shown(), ['greenfarm', 'ama-farm']);

  // Featuring never changed the seller's record.
  const record = await Vendor.findById(vendor._id).lean();
  assert.equal(record!.name, 'Ama Farm');
  assert.equal(JSON.stringify(record).includes('featured'), false);
});
