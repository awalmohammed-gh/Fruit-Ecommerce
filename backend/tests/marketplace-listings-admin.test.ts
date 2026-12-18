/**
 * Phase 10 step 2: the platform's "Vendors Products" page and review queue, tested against an isolated in-memory
 * MongoDB replica set (never the real database).
 * Covers: only independent sellers' listings are listed (never GreenFarm's own catalogue), the review queue puts the
 * longest-waiting listing first, the state, seller, category and search filters, the per-state counts, a listing's
 * detail with its seller and review history (seller staff shown only as "Seller"), decisions through the existing
 * moderation endpoint using the revision the detail returned, and the server-side permission checks: catalog:read
 * can look, only catalog:write can decide, and nothing on these routes can edit a listing.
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
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import { browser } from './agent.js';

const credentials = { email: 'platform@example.test', password: 'Vendor-admin-123' };
const app = createApp({ jwtSecret: randomBytes(48).toString('hex'), email: null, admin: credentials });
const header = { 'X-GreenFarm-Request': 'true' };
const admin = browser(app);
const reader = browser(app);
const outsider = browser(app);
const ama = browser(app);
const kofi = browser(app);
let db: MongoMemoryReplSet | undefined;

before(async () => {
  db = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await openDatabase(db.getUri('greenfarm_marketplace_listings_test'), undefined, { autoIndex: false });
  await prepareDatabase();
  await Category.create([{ name: 'Fruit', slug: 'fruit' }, { name: 'Vegetables', slug: 'vegetables' }]);
});
after(async () => { await mongoose.disconnect(); await db?.stop(); });

const fields = { description: 'Fresh produce', price: 20, category: 'fruit', unit: 'kg', image: 'https://example.com/fruit.webp', stock: 9 };
type Row = { _id: string; name: string; moderationStatus: string; publicationStatus: string; seller: { name: string; slug: string; trustedSeller: boolean } | null };
type Detail = {
  product: Row & { description: string; updatedAt: string; price: number };
  seller: { _id: string; name: string; trustedSeller: boolean };
  history: { action: string; moderationStatus?: string; reason?: string; by: string }[];
};

/** A signed-in seller with an approved, active store. Returns the store's ID and workspace path. */
async function sellerWith(agent: ReturnType<typeof browser>, name: string, slug: string, email: string) {
  const userId = (await agent.post('/api/auth/register').set(header)
    .send({ fullName: `${name} Owner`, email, password: 'Vendor-user-123' }).expect(201)).body.user._id as string;
  const vendor = (await admin.post('/api/admin/vendors').set(header).send({ name, slug }).expect(201)).body.vendor as { _id: string };
  await admin.patch(`/api/admin/vendors/${vendor._id}/status`).set(header).send({ status: 'approved' }).expect(200);
  await admin.put(`/api/admin/vendors/${vendor._id}/members/${userId}`).set(header).send({ active: true }).expect(200);
  return { id: vendor._id, workspace: `/api/vendors/${slug}` };
}

/** Signs in a managed operator with the given permissions and replaces the temporary password. */
async function operator(agent: ReturnType<typeof browser>, email: string, permissions: string[]) {
  const temporaryPassword = 'Temporary-operator-123';
  await admin.post('/api/admin/administrators').set(header).send({ fullName: 'Catalogue Operator', email, temporaryPassword, permissions }).expect(201);
  await agent.post('/api/auth/admin/login').set(header).send({ email, password: temporaryPassword }).expect(200);
  const chosen = 'Chosen-operator-password-123';
  await agent.patch('/api/admin/account/password').set(header)
    .send({ currentPassword: temporaryPassword, newPassword: chosen, confirmPassword: chosen }).expect(200);
}

test('admins see every seller\'s listings and work the review queue without editing them', async () => {
  await admin.post('/api/auth/admin/login').set(header).send(credentials).expect(200);
  const amaFarm = await sellerWith(ama, 'Ama Farm', 'ama-farm', 'ama@example.test');
  const kofiGreens = await sellerWith(kofi, 'Kofi Greens', 'kofi-greens', 'kofi@example.test');
  const create = async (agent: ReturnType<typeof browser>, workspace: string, name: string, extra: object = {}) =>
    (await agent.post(`${workspace}/products`).set(header).send({ ...fields, name, publicationStatus: 'published', ...extra }).expect(201)).body.product as Row;

  // GreenFarm's own product never appears here.
  await Product.create({ ...fields, name: 'GreenFarm Apples', vendorId: GREENFARM_VENDOR_ID });
  const mangoes = await create(ama, amaFarm.workspace, 'Mangoes');
  const pawpaw = await create(kofi, kofiGreens.workspace, 'Pawpaw');
  const kale = await create(kofi, kofiGreens.workspace, 'Kale', { category: 'vegetables' });
  await create(ama, amaFarm.workspace, 'Guava draft', { publicationStatus: 'draft' });
  const limes = await create(ama, amaFarm.workspace, 'Limes');
  await ama.delete(`${amaFarm.workspace}/products/${limes._id}`).set(header).expect(200);

  // The queue holds published listings waiting for review, longest-waiting first, with their seller.
  const queue = (await admin.get('/api/admin/marketplace/products').expect(200)).body as { products: Row[]; pagination: { total: number } };
  assert.deepEqual(queue.products.map(row => row.name), ['Mangoes', 'Pawpaw', 'Kale']);
  assert.deepEqual(queue.products[0]!.seller, { ...queue.products[0]!.seller, name: 'Ama Farm', slug: 'ama-farm', trustedSeller: false });
  const all = (await admin.get('/api/admin/marketplace/products?state=all').expect(200)).body.products as Row[];
  assert.equal(all.length, 5);
  assert.ok(all.every(row => row.name !== 'GreenFarm Apples'));

  // Filters: seller, category, search and state; GreenFarm's own ID and bad input are refused.
  const kofis = (await admin.get(`/api/admin/marketplace/products?state=all&vendor=${kofiGreens.id}`).expect(200)).body.products as Row[];
  assert.deepEqual(kofis.map(row => row.name).sort(), ['Kale', 'Pawpaw']);
  assert.deepEqual((await admin.get('/api/admin/marketplace/products?category=vegetables').expect(200)).body.products.map((row: Row) => row.name), ['Kale']);
  assert.deepEqual((await admin.get('/api/admin/marketplace/products?state=all&q=guava').expect(200)).body.products.map((row: Row) => row.name), ['Guava draft']);
  assert.deepEqual((await admin.get('/api/admin/marketplace/products?state=archived').expect(200)).body.products.map((row: Row) => row.name), ['Limes']);
  await admin.get(`/api/admin/marketplace/products?vendor=${GREENFARM_VENDOR_ID}`).expect(400);
  await admin.get('/api/admin/marketplace/products?vendor=not-an-id').expect(400);
  await admin.get('/api/admin/marketplace/products?state=everything').expect(400);
  await admin.get('/api/admin/marketplace/products?q=(').expect(200);

  // Detail: the listing as shoppers see it, its seller, and its history.
  const detail = (await admin.get(`/api/admin/marketplace/products/${mangoes._id}`).expect(200)).body as Detail;
  assert.equal(detail.product.description, 'Fresh produce');
  assert.equal(detail.seller.name, 'Ama Farm');
  assert.deepEqual(detail.history.map(event => [event.action, event.by]), [['product-created', 'Seller']]);
  const greenFarmProduct = await Product.findOne({ vendorId: GREENFARM_VENDOR_ID }).lean();
  await admin.get(`/api/admin/marketplace/products/${greenFarmProduct!._id}`).expect(404);

  // Decisions use the existing moderation endpoint and the revision the detail returned.
  const decide = (id: string, vendorId: string, updatedAt: string, body: object) =>
    admin.patch(`/api/admin/vendors/${vendorId}/products/${id}/moderation`).set(header).send({ updatedAt, ...body });
  await decide(mangoes._id, amaFarm.id, detail.product.updatedAt, { moderationStatus: 'approved' }).expect(200);
  const pawpawDetail = (await admin.get(`/api/admin/marketplace/products/${pawpaw._id}`).expect(200)).body as Detail;
  await decide(pawpaw._id, kofiGreens.id, pawpawDetail.product.updatedAt, { moderationStatus: 'rejected', reason: 'Blurry photo.' }).expect(200);
  // A listing that changed after the admin opened it can't be decided on the old revision.
  const kaleDetail = (await admin.get(`/api/admin/marketplace/products/${kale._id}`).expect(200)).body as Detail;
  await kofi.patch(`${kofiGreens.workspace}/products/${kale._id}`).set(header).send({ description: 'Curly kale' }).expect(200);
  await decide(kale._id, kofiGreens.id, kaleDetail.product.updatedAt, { moderationStatus: 'approved' }).expect(409);

  const afterDecisions = (await admin.get(`/api/admin/marketplace/products/${pawpaw._id}`).expect(200)).body as Detail;
  assert.deepEqual(afterDecisions.history[0], { ...afterDecisions.history[0], action: 'product-moderated', moderationStatus: 'rejected', reason: 'Blurry photo.', by: credentials.email });

  // Counts per state, for everyone and for one seller; the seller list for the filter. (reported: open shopper reports, step 3)
  const summary = (await admin.get('/api/admin/marketplace/products/summary').expect(200)).body as { counts: Record<string, number>; sellers: { name: string }[] };
  assert.deepEqual(summary.counts, { all: 5, review: 1, live: 1, draft: 1, rejected: 1, removed: 0, archived: 1, reported: 0 });
  assert.deepEqual(summary.sellers.map(seller => seller.name), ['Ama Farm', 'Kofi Greens']);
  const kofiSummary = (await admin.get(`/api/admin/marketplace/products/summary?vendor=${kofiGreens.id}`).expect(200)).body;
  assert.deepEqual(kofiSummary.counts, { all: 2, review: 1, live: 0, draft: 0, rejected: 1, removed: 0, archived: 0, reported: 0 });

  // These routes only read: there is no way to edit or delete a seller's listing through them.
  await admin.patch(`/api/admin/marketplace/products/${mangoes._id}`).set(header).send({ price: 1 }).expect(404);
  await admin.delete(`/api/admin/marketplace/products/${mangoes._id}`).set(header).expect(404);
  assert.equal((await Product.findById(mangoes._id).lean())!.price, 20);

  // Permissions are checked by the server: catalog:read may look but not decide; others and sellers get nothing.
  await operator(reader, 'reader@example.test', ['catalog:read']);
  await reader.get('/api/admin/marketplace/products').expect(200);
  await reader.get(`/api/admin/marketplace/products/${kale._id}`).expect(200);
  const fresh = (await reader.get(`/api/admin/marketplace/products/${kale._id}`).expect(200)).body as Detail;
  await reader.patch(`/api/admin/vendors/${kofiGreens.id}/products/${kale._id}/moderation`).set(header)
    .send({ updatedAt: fresh.product.updatedAt, moderationStatus: 'approved' }).expect(403);
  await operator(outsider, 'outsider@example.test', ['vendors:read']);
  await outsider.get('/api/admin/marketplace/products').expect(403);
  await outsider.get('/api/admin/marketplace/products/summary').expect(403);
  await ama.get('/api/admin/marketplace/products').expect(401);
});
