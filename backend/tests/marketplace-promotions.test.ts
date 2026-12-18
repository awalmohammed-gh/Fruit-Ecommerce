/**
 * Phase 10 step 5: marketplace promotion campaigns, tested against an isolated in-memory MongoDB replica set (never
 * the real database).
 * Covers: only marketplace:manage can manage campaigns (catalogue-only operators, sellers and visitors can't); input
 * checks (dates, length, unknown category, a pick without its own discount or not live, a taken address); drafts
 * are private and tell no one; publishing shows the campaign to shoppers with only qualifying listings and tells
 * each seller once (a notice per business and an activity event per listing, naming the campaign), never for
 * GreenFarm's own listings; an admin's edit that drops a listing records it in the seller's activity; a listing that
 * loses its discount drops out on its own; category campaigns use the minimum discount; stale saves are 409; ending
 * hides the campaign and freezes it; drafts can be deleted, published campaigns can't; the history names each
 * admin; and no campaign ever changes a listing's price.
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
import Notification from '../models/Notification.js';
import VendorActivity from '../models/VendorActivity.js';
import PromotionCampaign from '../models/PromotionCampaign.js';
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
  await openDatabase(db.getUri('greenfarm_promotions_test'), undefined, { autoIndex: false });
  await prepareDatabase();
  await Category.create([{ name: 'Fruit', slug: 'fruit' }, { name: 'Dairy', slug: 'dairy' }]);
});
after(async () => { await mongoose.disconnect(); await db?.stop(); });

const fields = { description: 'Fresh produce', category: 'fruit', unit: 'kg', image: 'https://example.com/fruit.webp', stock: 9 };
const days = (count: number) => new Date(Date.now() + count * 86_400_000).toISOString();

test('admins run promotion campaigns over sellers’ own discounts without changing prices', async () => {
  await admin.post('/api/auth/admin/login').set(header).send(credentials).expect(200);
  const sellerId = (await seller.post('/api/auth/register').set(header)
    .send({ fullName: 'Ama Seller', email: 'ama@example.test', password: 'Vendor-user-123' }).expect(201)).body.user._id as string;
  const vendor = (await admin.post('/api/admin/vendors').set(header).send({ name: 'Ama Farm', slug: 'ama-farm' }).expect(201)).body.vendor as { _id: string };
  await admin.patch(`/api/admin/vendors/${vendor._id}/status`).set(header).send({ status: 'approved' }).expect(200);
  await admin.put(`/api/admin/vendors/${vendor._id}/members/${sellerId}`).set(header).send({ active: true }).expect(200);
  const create = async (name: string, price: number, originalPrice: number, extra: object = {}) =>
    (await seller.post('/api/vendors/ama-farm/products').set(header)
      .send({ ...fields, ...extra, name, price, originalPrice, publicationStatus: 'published' }).expect(201)).body.product as { _id: string };
  const approve = async (id: string) => {
    const { updatedAt } = (await Product.findById(id).select('updatedAt').lean())!;
    await admin.patch(`/api/admin/vendors/${vendor._id}/products/${id}/moderation`).set(header)
      .send({ updatedAt: updatedAt!.toISOString(), moderationStatus: 'approved' }).expect(200);
  };
  const mangoes = await create('Mangoes', 16, 20); // 20% off, set by the seller
  const pawpaw = await create('Pawpaw', 9, 10); // 10% off
  const pears = await create('Pears', 20, 20); // not on sale
  const pending = await create('Plums', 8, 10); // on sale but still waiting for review
  const milk = await create('Fresh Milk', 12, 15, { category: 'dairy' });
  for (const product of [mangoes, pawpaw, pears, milk]) await approve(product._id);
  const ours = await Product.create({ ...fields, name: 'GreenFarm Apples', price: 15, originalPrice: 20, vendorId: GREENFARM_VENDOR_ID });
  const prices = async () => (await Product.find().sort({ name: 1 }).select('name price originalPrice').lean())
    .map((product) => [product.name, product.price, product.originalPrice]);
  const pricesBefore = await prices();
  const notices = () => Notification.find({ audience: 'vendor', vendorId: vendor._id, type: 'vendor-promotion' }).sort({ sequence: 1 }).lean();
  const events = (action: 'promotion-included' | 'promotion-removed') => VendorActivity.find({ vendorId: vendor._id, action }).sort({ _id: 1 }).lean();

  // Only marketplace:manage; a catalogue operator, a seller and a visitor are all refused.
  const temporaryPassword = 'Temporary-operator-123';
  await admin.post('/api/admin/administrators').set(header)
    .send({ fullName: 'Catalogue Operator', email: 'catalogue@example.test', temporaryPassword, permissions: ['catalog:read', 'catalog:write'] }).expect(201);
  await catalogue.post('/api/auth/admin/login').set(header).send({ email: 'catalogue@example.test', password: temporaryPassword }).expect(200);
  const chosen = 'Chosen-operator-password-123';
  await catalogue.patch('/api/admin/account/password').set(header).send({ currentPassword: temporaryPassword, newPassword: chosen, confirmPassword: chosen }).expect(200);
  const form = { name: 'Harmattan Fruit Week', headline: 'Fresh fruit for less', banner: '', startsAt: days(-1), endsAt: days(6), mode: 'products', products: [mangoes._id, String(ours._id)] };
  await catalogue.get('/api/admin/marketplace/promotions').expect(403);
  await catalogue.post('/api/admin/marketplace/promotions').set(header).send(form).expect(403);
  await seller.post('/api/admin/marketplace/promotions').set(header).send(form).expect(401);
  await visitor.post('/api/admin/marketplace/promotions').set(header).send(form).expect(401);

  // Input checks.
  const draft = (input: object) => admin.post('/api/admin/marketplace/promotions').set(header).send({ ...form, ...input });
  await draft({ name: '' }).expect(400);
  await draft({ name: 'x'.repeat(81) }).expect(400);
  await draft({ endsAt: days(-2) }).expect(400);
  await draft({ startsAt: days(3), endsAt: days(2) }).expect(400);
  await draft({ startsAt: days(0), endsAt: days(93) }).expect(400);
  await draft({ banner: 'http://example.com/banner.jpg' }).expect(400);
  await draft({ mode: 'everything' }).expect(400);
  await draft({ mode: 'category', category: 'bakery', minDiscount: 10 }).expect(400);
  await draft({ mode: 'category', category: 'fruit', minDiscount: 95 }).expect(400);
  await draft({ products: [mangoes._id, mangoes._id] }).expect(400);
  await draft({ products: Array.from({ length: 25 }, () => new mongoose.Types.ObjectId().toHexString()) }).expect(400);
  await draft({ products: [new mongoose.Types.ObjectId().toHexString()] }).expect(400);
  assert.match((await draft({ products: [pears._id] }).expect(400)).body.message, /Pears has no discount/);
  assert.match((await draft({ products: [pending._id] }).expect(400)).body.message, /Plums isn't live/);

  // A draft is private and tells no one.
  const created = (await draft({}).expect(201)).body;
  assert.equal(created.campaign.slug, 'harmattan-fruit-week');
  assert.equal(created.campaign.state, 'draft');
  assert.deepEqual(created.campaign.history.map((entry: { action: string; actor: string }) => [entry.action, entry.actor]), [['created', credentials.email]]);
  assert.match((await draft({ name: 'Another', slug: 'harmattan-fruit-week' }).expect(409)).body.message, /already uses that address/);
  assert.deepEqual((await visitor.get('/api/content/promotions').expect(200)).body.campaigns, []);
  await visitor.get('/api/content/promotions/harmattan-fruit-week').expect(404);
  assert.equal((await notices()).length, 0);
  const id = created.campaign._id as string;

  // Publishing: shoppers see the campaign and its qualifying listings, as the store shows them.
  await admin.post(`/api/admin/marketplace/promotions/${id}/publish`).set(header).send({ updatedAt: '2020-01-01T00:00:00.000Z' }).expect(409);
  const published = (await admin.post(`/api/admin/marketplace/promotions/${id}/publish`).set(header).send({ updatedAt: created.campaign.updatedAt }).expect(200)).body;
  assert.equal(published.campaign.state, 'running');
  const running = (await visitor.get('/api/content/promotions').expect(200)).body.campaigns;
  assert.deepEqual(running.map((campaign: { slug: string; headline: string }) => [campaign.slug, campaign.headline]), [['harmattan-fruit-week', 'Fresh fruit for less']]);
  assert.doesNotMatch(JSON.stringify(running), /history|createdBy|products|notified/);
  const page = async () => (await visitor.get('/api/content/promotions/harmattan-fruit-week').expect(200)).body as
    { campaign: { name: string }; products: { name: string; price: number; originalPrice: number; vendorId?: string; moderationStatus?: string }[] };
  const shown = async () => (await page()).products.map((product) => product.name);
  assert.deepEqual(await shown(), ['Mangoes', 'GreenFarm Apples']);
  const card = (await page()).products[0]!;
  assert.deepEqual([card.price, card.originalPrice, card.vendorId, card.moderationStatus], [16, 20, undefined, undefined]);

  // The seller is told once, for their own listing only; GreenFarm's listing gets nothing.
  const [notice] = await notices();
  assert.equal((await notices()).length, 1);
  assert.match(notice!.message, /Mangoes is in GreenFarm's “Harmattan Fruit Week” promotion/);
  assert.match(notice!.message, /price and discount you set/);
  assert.equal(notice!.link, `/seller/ama-farm/products/${mangoes._id}`);
  const included = await events('promotion-included');
  assert.deepEqual(included.map((event) => [String(event.targetProductId), event.actor]), [[mangoes._id, credentials.email]]);
  assert.match(included[0]!.reason!, /Harmattan Fruit Week/);
  const overview = (await seller.get('/api/vendors/ama-farm/overview').expect(200)).body.activity as { action: string; productName?: string; reason?: string }[];
  assert.ok(overview.some((event) => event.action === 'promotion-included' && event.productName === 'Mangoes'));

  // Editing: adding a listing tells its seller; saving again tells no one twice; a stale save is refused.
  const save = (input: object, version: string) => admin.patch(`/api/admin/marketplace/promotions/${id}`).set(header).send({ ...form, ...input, updatedAt: version });
  const edited = (await save({ products: [mangoes._id, pawpaw._id, String(ours._id)] }, published.campaign.updatedAt).expect(200)).body;
  await save({ products: [mangoes._id] }, published.campaign.updatedAt).expect(409);
  const again = (await save({ products: [mangoes._id, pawpaw._id, String(ours._id)], headline: 'Fresh fruit, for less' }, edited.campaign.updatedAt).expect(200)).body;
  assert.equal((await notices()).length, 2);
  assert.equal((await events('promotion-included')).length, 2);
  assert.deepEqual(again.campaign.history.slice(0, 2).map((entry: { action: string; note?: string }) => [entry.action, entry.note]),
    [['edited', 'Headline'], ['edited', 'Products: 1 added']]);
  await save({ slug: 'new-address', products: [mangoes._id, pawpaw._id, String(ours._id)] }, again.campaign.updatedAt).expect(400);

  // A listing that loses its own discount drops out by itself, and isn't recorded as removed by the admin.
  const pawpawDoc = (await Product.findById(pawpaw._id))!;
  pawpawDoc.originalPrice = pawpawDoc.price;
  await pawpawDoc.save();
  assert.deepEqual(await shown(), ['Mangoes', 'GreenFarm Apples']);
  const adminView = (await admin.get(`/api/admin/marketplace/promotions/${id}`).expect(200)).body;
  assert.deepEqual(adminView.campaign.products.map((item: { name: string; onSale: boolean; live: boolean }) => [item.name, item.onSale, item.live]),
    [['Mangoes', true, true], ['Pawpaw', false, true], ['GreenFarm Apples', true, true]]);
  // The admin keeps it on the list without a discount (it was already there), then takes Mangoes out.
  const dropped = (await save({ products: [pawpaw._id, String(ours._id)] }, adminView.campaign.updatedAt).expect(200)).body;
  assert.deepEqual((await events('promotion-removed')).map((event) => String(event.targetProductId)), [mangoes._id]);
  assert.deepEqual(await shown(), ['GreenFarm Apples']);

  // A category campaign: every live fruit listing with at least 15% off, biggest discount first.
  const category = (await draft({ name: 'Fruit Sale', mode: 'category', category: 'fruit', minDiscount: 15, products: undefined }).expect(201)).body;
  const live = (await admin.post(`/api/admin/marketplace/promotions/${category.campaign._id}/publish`).set(header).send({ updatedAt: category.campaign.updatedAt }).expect(200)).body;
  assert.deepEqual((await visitor.get('/api/content/promotions/fruit-sale').expect(200)).body.products.map((item: { name: string }) => item.name),
    ['GreenFarm Apples', 'Mangoes']);
  assert.equal((await notices()).length, 3); // Mangoes, in this second campaign
  assert.equal(live.shown, 2);

  // Ending: the campaign leaves the store and can no longer change or be deleted; drafts can be deleted.
  const ended = (await admin.post(`/api/admin/marketplace/promotions/${id}/end`).set(header).send({ updatedAt: dropped.campaign.updatedAt }).expect(200)).body;
  assert.equal(ended.campaign.state, 'ended');
  assert.equal(ended.campaign.history[0].action, 'ended');
  await visitor.get('/api/content/promotions/harmattan-fruit-week').expect(404);
  assert.deepEqual((await visitor.get('/api/content/promotions').expect(200)).body.campaigns.map((item: { slug: string }) => item.slug), ['fruit-sale']);
  await save({}, ended.campaign.updatedAt).expect(409);
  await admin.delete(`/api/admin/marketplace/promotions/${id}`).set(header).send({ updatedAt: ended.campaign.updatedAt }).expect(409);
  const spare = (await draft({ name: 'Spare', products: [String(ours._id)] }).expect(201)).body;
  await admin.delete(`/api/admin/marketplace/promotions/${spare.campaign._id}`).set(header).send({ updatedAt: spare.campaign.updatedAt }).expect(200);
  assert.equal(await PromotionCampaign.countDocuments(), 2);
  const list = (await admin.get('/api/admin/marketplace/promotions').expect(200)).body.campaigns;
  assert.deepEqual(list.map((item: { slug: string; state: string }) => [item.slug, item.state]), [['fruit-sale', 'running'], ['harmattan-fruit-week', 'ended']]);

  // The page metadata follows the campaign: indexed while running, 404 once over.
  const meta = (await visitor.get('/api/seo').query({ path: '/promotions/fruit-sale' }).expect(200)).body;
  assert.match(meta.title, /Fruit Sale/);
  assert.equal((await visitor.get('/api/seo').query({ path: '/promotions/harmattan-fruit-week' }).expect(200)).body.status, 404);

  // No campaign changed a price, other than the seller's own Pawpaw change above.
  const expected = pricesBefore.map((row) => row[0] === 'Pawpaw' ? ['Pawpaw', 9, 9] : row);
  assert.deepEqual(await prices(), expected);
});
