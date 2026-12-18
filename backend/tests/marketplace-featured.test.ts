/**
 * Phase 10 step 4: featured products and sellers, tested against an isolated in-memory MongoDB replica set (never
 * the real database).
 * Covers: only marketplace:manage can read or save the lists (catalog-only operators, sellers and visitors can't);
 * input checks (limits, duplicates, unknown items); a new item must be public, while an item already listed may
 * stay hidden; shoppers get only public items, in the admin's order, and a hidden item drops out on its own and
 * returns when public again; a stale save is refused with 409; each save records its author; and featuring never
 * changes the product or seller records.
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
import Vendor from '../models/Vendor.js';
import SiteContent from '../models/SiteContent.js';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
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
  await Category.create([{ name: 'Fruit', slug: 'fruit' }]);
});
after(async () => { await mongoose.disconnect(); await db?.stop(); });

const fields = { description: 'Fresh produce', price: 20, category: 'fruit', unit: 'kg', image: 'https://example.com/fruit.webp', stock: 9 };

test('admins curate featured products and sellers that shoppers see only while public', async () => {
  await admin.post('/api/auth/admin/login').set(header).send(credentials).expect(200);
  const sellerId = (await seller.post('/api/auth/register').set(header)
    .send({ fullName: 'Ama Seller', email: 'ama@example.test', password: 'Vendor-user-123' }).expect(201)).body.user._id as string;
  const vendor = (await admin.post('/api/admin/vendors').set(header).send({ name: 'Ama Farm', slug: 'ama-farm' }).expect(201)).body.vendor as { _id: string };
  await admin.patch(`/api/admin/vendors/${vendor._id}/status`).set(header).send({ status: 'approved' }).expect(200);
  await admin.put(`/api/admin/vendors/${vendor._id}/members/${sellerId}`).set(header).send({ active: true }).expect(200);
  await admin.post('/api/admin/vendors').set(header).send({ name: 'Quiet Farm', slug: 'quiet-farm' }).expect(201); // never approved
  const create = async (name: string) =>
    (await seller.post('/api/vendors/ama-farm/products').set(header).send({ ...fields, name, publicationStatus: 'published' }).expect(201)).body.product as { _id: string };
  const decide = async (id: string, body: object) => {
    const { updatedAt } = (await Product.findById(id).select('updatedAt').lean())!;
    await admin.patch(`/api/admin/vendors/${vendor._id}/products/${id}/moderation`).set(header).send({ updatedAt: updatedAt!.toISOString(), ...body }).expect(200);
  };
  const mangoes = await create('Mangoes');
  await decide(mangoes._id, { moderationStatus: 'approved' });
  const pears = await create('Pears'); // still waiting for review
  const ours = await Product.create({ ...fields, name: 'GreenFarm Apples', vendorId: GREENFARM_VENDOR_ID });
  const before = await Product.findById(mangoes._id).lean();

  // Nothing featured yet.
  assert.deepEqual((await visitor.get('/api/content/featured/products').expect(200)).body.products, []);
  assert.deepEqual((await visitor.get('/api/content/featured/sellers').expect(200)).body.vendors, []);
  const empty = (await admin.get('/api/admin/marketplace/featured').expect(200)).body;
  assert.deepEqual([empty.products, empty.sellers, empty.updatedAt, empty.limits], [[], [], null, { products: 8, sellers: 6 }]);

  // Only marketplace:manage; a catalogue operator, a seller and a visitor are all refused.
  const temporaryPassword = 'Temporary-operator-123';
  await admin.post('/api/admin/administrators').set(header)
    .send({ fullName: 'Catalogue Operator', email: 'catalogue@example.test', temporaryPassword, permissions: ['catalog:read', 'catalog:write'] }).expect(201);
  await catalogue.post('/api/auth/admin/login').set(header).send({ email: 'catalogue@example.test', password: temporaryPassword }).expect(200);
  const chosen = 'Chosen-operator-password-123';
  await catalogue.patch('/api/admin/account/password').set(header).send({ currentPassword: temporaryPassword, newPassword: chosen, confirmPassword: chosen }).expect(200);
  const body = { products: [mangoes._id], sellers: ['ama-farm'], updatedAt: null };
  await catalogue.get('/api/admin/marketplace/featured').expect(403);
  await catalogue.put('/api/admin/marketplace/featured').set(header).send(body).expect(403);
  await seller.put('/api/admin/marketplace/featured').set(header).send(body).expect(401);
  await visitor.put('/api/admin/marketplace/featured').set(header).send(body).expect(401);

  // Input checks: limits, duplicates, malformed and unknown items, and items the store doesn't show.
  const save = (input: object) => admin.put('/api/admin/marketplace/featured').set(header).send({ products: [], sellers: [], updatedAt: null, ...input });
  await save({ products: Array.from({ length: 9 }, () => new mongoose.Types.ObjectId().toHexString()) }).expect(400);
  await save({ sellers: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] }).expect(400);
  await save({ products: [mangoes._id, mangoes._id] }).expect(400);
  await save({ products: ['not-an-id'] }).expect(400);
  await save({ products: [new mongoose.Types.ObjectId().toHexString()] }).expect(400);
  await save({ sellers: ['no-such-farm'] }).expect(400);
  assert.match((await save({ products: [pears._id] }).expect(400)).body.message, /Pears isn't live/);
  assert.match((await save({ sellers: ['quiet-farm'] }).expect(400)).body.message, /Quiet Farm isn't open/);
  await save({ updatedAt: 'yesterday' }).expect(400);

  // A good save: GreenFarm's own product and store may be featured too. The author is recorded.
  const first = (await save({ products: [String(ours._id), mangoes._id], sellers: ['ama-farm', 'greenfarm'] }).expect(200)).body;
  assert.deepEqual(first.products.map((item: { name: string; live: boolean }) => [item.name, item.live]), [['GreenFarm Apples', true], ['Mangoes', true]]);
  assert.deepEqual(first.sellers.map((item: { slug: string }) => item.slug), ['ama-farm', 'greenfarm']);
  assert.equal(first.updatedBy, credentials.email);

  // Shoppers see them in the admin's order, with public fields only.
  const shown = async () => ({
    products: ((await visitor.get('/api/content/featured/products').expect(200)).body.products as { name: string }[]).map(item => item.name),
    sellers: ((await visitor.get('/api/content/featured/sellers').expect(200)).body.vendors as { slug: string }[]).map(item => item.slug),
  });
  assert.deepEqual(await shown(), { products: ['GreenFarm Apples', 'Mangoes'], sellers: ['ama-farm', 'greenfarm'] });
  const publicSellers = await visitor.get('/api/content/featured/sellers').expect(200);
  assert.doesNotMatch(JSON.stringify(publicSellers.body), new RegExp(`${vendor._id}|vendorId|contactEmail|status`));
  const card = (await visitor.get('/api/content/featured/products').expect(200)).body.products[1];
  assert.deepEqual([card.seller.slug, card.moderationStatus, card.vendorId], ['ama-farm', undefined, undefined]);

  // A stale save is refused; the version from the last save works.
  await save({ products: [mangoes._id] }).expect(409);
  const reordered = (await save({ products: [mangoes._id, String(ours._id)], sellers: ['greenfarm', 'ama-farm'], updatedAt: first.updatedAt }).expect(200)).body;
  assert.deepEqual(await shown(), { products: ['Mangoes', 'GreenFarm Apples'], sellers: ['greenfarm', 'ama-farm'] });

  // Taking the listing down and suspending the seller hide them from shoppers without touching the saved lists.
  await decide(mangoes._id, { moderationStatus: 'removed', reason: 'Wrong photos.' });
  await admin.patch(`/api/admin/vendors/${vendor._id}/status`).set(header).send({ status: 'suspended', reason: 'Checking documents.' }).expect(200);
  assert.deepEqual(await shown(), { products: ['GreenFarm Apples'], sellers: ['greenfarm'] });
  const adminView = (await admin.get('/api/admin/marketplace/featured').expect(200)).body;
  assert.deepEqual(adminView.products.map((item: { name: string; live: boolean }) => [item.name, item.live]), [['Mangoes', false], ['GreenFarm Apples', true]]);
  assert.deepEqual(adminView.sellers.map((item: { slug: string; live: boolean }) => [item.slug, item.live]), [['greenfarm', true], ['ama-farm', false]]);

  // Hidden items already on the list may stay (the admin keeps their place), but can't be added back once removed.
  const kept = (await save({ products: [mangoes._id], sellers: ['ama-farm'], updatedAt: reordered.updatedAt }).expect(200)).body;
  await save({ products: [mangoes._id, String(ours._id)], updatedAt: kept.updatedAt }).expect(200);
  await save({ products: [], sellers: [], updatedAt: (await admin.get('/api/admin/marketplace/featured')).body.updatedAt }).expect(200);
  const latest = (await admin.get('/api/admin/marketplace/featured')).body.updatedAt;
  assert.match((await save({ products: [mangoes._id], updatedAt: latest }).expect(400)).body.message, /Mangoes isn't live/);

  // Back in the store: re-approving and reinstating bring featured items back automatically.
  await save({ products: [String(ours._id)], sellers: ['greenfarm'], updatedAt: latest }).expect(200);
  await SiteContent.updateOne({ key: 'site' }, { $push: { 'featured.products': new mongoose.Types.ObjectId(mangoes._id), 'featured.sellers': new mongoose.Types.ObjectId(vendor._id) } });
  await decide(mangoes._id, { moderationStatus: 'approved' });
  await admin.patch(`/api/admin/vendors/${vendor._id}/status`).set(header).send({ status: 'approved' }).expect(200);
  assert.deepEqual(await shown(), { products: ['GreenFarm Apples', 'Mangoes'], sellers: ['greenfarm', 'ama-farm'] });

  // Featuring never changed the listing's price or text, nor the seller's record.
  const after = await Product.findById(mangoes._id).lean();
  assert.deepEqual([after!.price, after!.name, after!.description], [before!.price, before!.name, before!.description]);
  const record = await Vendor.findById(vendor._id).lean();
  assert.equal(record!.name, 'Ama Farm');
  assert.equal(JSON.stringify(record).includes('featured'), false);
});
