/**
 * Phase 10 moderation checks against an isolated in-memory MongoDB replica set (never the real database).
 * Covers: rejections and removals need a reason that the seller sees (shoppers never do); a removed listing leaves the
 * store and the seller can't edit or republish it, only archive it; approving reinstates it; the trusted-seller switch
 * needs a reason, is audited, and lets that seller's listings go live without review; and sellers must use an
 * existing category. Moderation never changes the seller's price or text.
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
import VendorActivity from '../models/VendorActivity.js';
import { browser } from './agent.js';

const credentials = { email: 'platform@example.test', password: 'Vendor-admin-123' };
const app = createApp({ jwtSecret: randomBytes(48).toString('hex'), email: null, admin: credentials });
const header = { 'X-GreenFarm-Request': 'true' };
const admin = browser(app);
const seller = browser(app);
const shopper = browser(app);
let db: MongoMemoryReplSet | undefined;

before(async () => {
  db = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await openDatabase(db.getUri('greenfarm_moderation_test'), undefined, { autoIndex: false });
  await prepareDatabase();
  await Category.create([{ name: 'Fruit', slug: 'fruit' }, { name: 'Vegetables', slug: 'vegetables' }]);
});
after(async () => { await mongoose.disconnect(); await db?.stop(); });

const fields = { description: 'Fresh produce', price: 20, category: 'fruit', unit: 'kg', image: 'https://example.com/fruit.webp', stock: 9 };
type Listing = { _id: string; moderationStatus: string; moderationNote?: string; publicationStatus: string; price: number; name: string };

test('moderation needs reasons, removal takes a listing down for good, and trusted sellers skip review', async () => {
  await admin.post('/api/auth/admin/login').set(header).send(credentials).expect(200);
  const sellerId = (await seller.post('/api/auth/register').set(header)
    .send({ fullName: 'Ama Seller', email: 'ama@example.test', password: 'Vendor-user-123' }).expect(201)).body.user._id as string;
  const vendor = (await admin.post('/api/admin/vendors').set(header).send({ name: 'Ama Farm', slug: 'ama-farm' }).expect(201)).body.vendor as { _id: string };
  await admin.patch(`/api/admin/vendors/${vendor._id}/status`).set(header).send({ status: 'approved' }).expect(200);
  await admin.put(`/api/admin/vendors/${vendor._id}/members/${sellerId}`).set(header).send({ active: true }).expect(200);
  const workspace = '/api/vendors/ama-farm';
  const create = async (name: string, extra: object = {}) =>
    (await seller.post(`${workspace}/products`).set(header).send({ ...fields, name, publicationStatus: 'published', ...extra }).expect(201)).body.product as Listing;
  const mine = async (id: string) => (await seller.get(`${workspace}/products/${id}`).expect(200)).body.product as Listing;
  const moderate = async (id: string, body: object, status = 200) => {
    const { updatedAt } = (await Product.findById(id).select('updatedAt').lean())!;
    return admin.patch(`/api/admin/vendors/${vendor._id}/products/${id}/moderation`).set(header)
      .send({ updatedAt: updatedAt!.toISOString(), ...body }).expect(status);
  };

  // Sellers must use one of GreenFarm's categories.
  await seller.post(`${workspace}/products`).set(header).send({ ...fields, name: 'Odd', category: 'made-up' }).expect(400);

  // A rejection needs a reason, which the seller sees and the public never does.
  const mangoes = await create('Mangoes');
  assert.equal(mangoes.moderationStatus, 'pending');
  await moderate(mangoes._id, { moderationStatus: 'rejected' }, 400);
  await moderate(mangoes._id, { moderationStatus: 'rejected', reason: '   ' }, 400);
  await moderate(mangoes._id, { moderationStatus: 'rejected', reason: 'The photo shows oranges.' });
  assert.equal((await mine(mangoes._id)).moderationNote, 'The photo shows oranges.');
  // Fixing the content resubmits it and clears the old note; a category that doesn't exist is refused.
  await seller.patch(`${workspace}/products/${mangoes._id}`).set(header).send({ category: 'made-up' }).expect(400);
  await seller.patch(`${workspace}/products/${mangoes._id}`).set(header).send({ image: 'https://example.com/mango.webp' }).expect(200);
  const resubmitted = await mine(mangoes._id);
  assert.equal(resubmitted.moderationStatus, 'pending');
  assert.equal(resubmitted.moderationNote, undefined);

  // Approval makes it public; removal takes it down with a reason and keeps the seller's price and text.
  await moderate(mangoes._id, { moderationStatus: 'approved' });
  await shopper.get(`/api/products/${mangoes._id}`).expect(200);
  await moderate(mangoes._id, { moderationStatus: 'removed' }, 400);
  await moderate(mangoes._id, { moderationStatus: 'removed', reason: 'Unlicensed import.' });
  await shopper.get(`/api/products/${mangoes._id}`).expect(404);
  const removed = await mine(mangoes._id);
  assert.deepEqual([removed.moderationStatus, removed.moderationNote, removed.price, removed.name], ['removed', 'Unlicensed import.', 20, 'Mangoes']);
  // The seller can't edit or republish it, even through a restore, but can archive it.
  const refused = await seller.patch(`${workspace}/products/${mangoes._id}`).set(header).send({ price: 18 }).expect(409);
  assert.match(refused.body.message, /GreenFarm removed this listing: Unlicensed import\./);
  await seller.patch(`${workspace}/products/${mangoes._id}`).set(header).send({ publicationStatus: 'published' }).expect(409);
  assert.deepEqual((await seller.get(`${workspace}/products?listing=removed`).expect(200)).body.products.map((item: Listing) => item.name), ['Mangoes']);
  await seller.delete(`${workspace}/products/${mangoes._id}`).set(header).expect(200);
  await seller.patch(`${workspace}/products/${mangoes._id}`).set(header).send({ publicationStatus: 'draft' }).expect(409);

  // Approving a removed listing reinstates it, and the seller is told.
  await moderate(mangoes._id, { moderationStatus: 'approved' });
  assert.equal((await mine(mangoes._id)).moderationNote, undefined);
  const notices = (await seller.get(`${workspace}/notifications`).expect(200)).body.notifications as { title: string; message: string }[];
  assert.deepEqual(notices.slice(0, 2).map(notice => notice.title), ['Listing reinstated', 'Listing removed']);
  assert.equal(notices[1]!.message, 'GreenFarm removed Mangoes from the store: Unlicensed import.');
  // Every decision is in the seller's audit trail, with the operator and reason.
  const audit = await VendorActivity.find({ vendorId: vendor._id, action: 'product-moderated' }).sort({ _id: 1 }).lean();
  assert.deepEqual(audit.map(event => [event.moderationStatus, event.reason ?? null]), [
    ['rejected', 'The photo shows oranges.'], ['approved', null], ['removed', 'Unlicensed import.'], ['approved', null],
  ]);
  assert.ok(audit.every(event => event.actor === credentials.email && event.platformActorId));
  const activity = (await seller.get(`${workspace}/activity`).expect(200)).body.activity as { reason?: string }[];
  assert.ok(activity.some(event => event.reason === 'Unlicensed import.'));

  // Trusted sellers: a reason is required, GreenFarm itself can't be changed, and the change is audited.
  await admin.patch(`/api/admin/vendors/${vendor._id}/trust`).set(header).send({ trusted: true }).expect(400);
  await admin.patch(`/api/admin/vendors/${vendor._id}/trust`).set(header).send({ trusted: 'yes', reason: 'x' }).expect(400);
  await admin.patch('/api/admin/vendors/000000000000000000000001/trust').set(header).send({ trusted: true, reason: 'x' }).expect(404);
  await seller.patch(`/api/admin/vendors/${vendor._id}/trust`).set(header).send({ trusted: true, reason: 'x' }).expect(401);
  const trusted = await admin.patch(`/api/admin/vendors/${vendor._id}/trust`).set(header).send({ trusted: true, reason: 'Six months without issues.' }).expect(200);
  assert.equal(trusted.body.vendor.trustedSeller, true);
  assert.equal((await seller.get('/api/vendors/mine').expect(200)).body.vendors[0].trustedSeller, true);
  const event = await VendorActivity.findOne({ vendorId: vendor._id, action: 'trust-changed' }).lean();
  assert.deepEqual([event?.trusted, event?.reason, event?.actor], [true, 'Six months without issues.', credentials.email]);

  // A trusted seller's new listing goes live straight away, and content edits stay live.
  const pears = await create('Pears');
  assert.equal(pears.moderationStatus, 'approved');
  await shopper.get(`/api/products/${pears._id}`).expect(200);
  await seller.patch(`${workspace}/products/${pears._id}`).set(header).send({ description: 'Sweet pears' }).expect(200);
  assert.equal((await mine(pears._id)).moderationStatus, 'approved');
  // Removal still applies to trusted sellers.
  await moderate(pears._id, { moderationStatus: 'removed', reason: 'Recalled batch.' });
  await seller.patch(`${workspace}/products/${pears._id}`).set(header).send({ description: 'Again' }).expect(409);

  // Taking trust away sends new listings back to review.
  await admin.patch(`/api/admin/vendors/${vendor._id}/trust`).set(header).send({ trusted: false, reason: 'Two removals this month.' }).expect(200);
  assert.equal((await create('Plums')).moderationStatus, 'pending');
  assert.equal(await VendorActivity.countDocuments({ vendorId: vendor._id, action: 'trust-changed' }), 2);

  // Public listings never include the moderation note.
  const publicList = await shopper.get('/api/products?vendor=ama-farm').expect(200);
  assert.doesNotMatch(JSON.stringify(publicList.body), /moderationNote|Unlicensed|Recalled/);
});
