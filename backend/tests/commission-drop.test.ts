/**
 * A trusted seller's change that would lower GreenFarm's percentage is reviewed first (services/commissionDrop.ts).
 * Covers: a cheaper category, a different size, the product added again or renamed; an increase that is only announced;
 * what never waits (price, stock, text, a dearer category, no start date); that no later edit skips the review, also after
 * a rejection; and that shoppers never see the reason. Isolated in-memory MongoDB, never the real database.
 */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { openDatabase, prepareDatabase } from '../config/database.js';
import Category from '../models/Category.js';
import CommissionRate from '../models/CommissionRate.js';
import FinanceSettings from '../models/FinanceSettings.js';
import Product from '../models/Product.js';
import Vendor from '../models/Vendor.js';
import { browser } from './agent.js';

const credentials = { email: 'platform@example.test', password: 'Vendor-admin-123' };
const app = createApp({ jwtSecret: randomBytes(48).toString('hex'), email: null, admin: credentials });
const header = { 'X-GreenFarm-Request': 'true' };
const admin = browser(app), seller = browser(app), shopper = browser(app);
const workspace = '/api/vendors/ama-farm/products';
let db: MongoMemoryReplSet | undefined, vendorId = '';

type Size = { _id: string; label: string };
type Listing = { _id: string; moderationStatus: string; moderationNote?: string; variants: Size[] };
const DAY = 86_400_000;
const bag = (kilos: number, price = 100, extra: object = {}) => ({ sellingUnit: 'bag', packageQuantity: kilos, measurementUnit: 'kg', price, stock: 9, ...extra });
/** Creates straight in the database, so each test starts with an approved product. */
const made = async (name: string, category = 'fruit', sizes = [5, 25]) => {
  const product = await Product.create({ vendorId, name, category, description: 'Fresh', image: 'https://example.com/a.webp', price: 100, unit: 'bag', stock: 9, publicationStatus: 'published', moderationStatus: 'approved',
    variants: sizes.map((kilos) => ({ ...bag(kilos), label: `${kilos}kg bag` })) });
  return { id: String(product._id), sizes: product.variants!.map((size) => String(size._id)) };
};
const edit = async (id: string, body: object) => (await seller.patch(`${workspace}/${id}`).set(header).send(body).expect(200)).body.product as Listing;
const add = async (name: string, extra: object = {}) =>
  (await seller.post(workspace).set(header).send({ name, description: 'Fresh', category: 'fruit', image: 'https://example.com/a.webp', price: 100, unit: 'bag', stock: 9, publicationStatus: 'published', ...extra }).expect(201)).body.product as Listing;
const decide = async (id: string, body: object) => {
  const { updatedAt } = (await Product.findById(id).select('updatedAt').lean())!;
  await admin.patch(`/api/admin/vendors/${vendorId}/products/${id}/moderation`).set(header).send({ updatedAt: updatedAt!.toISOString(), ...body }).expect(200);
};
const ruleFor = (id: string, rate: number | null, sizes: { variant: string; rate: number }[] = []) =>
  CommissionRate.create({ _id: `product:${id}`, scope: 'product', product: id, vendorId, rate, sizes, updatedBy: 'owner' });
const live = (listing: Listing, why: string) => assert.deepEqual([listing.moderationStatus, listing.moderationNote], ['approved', undefined], why);
const waits = (listing: Listing, why: RegExp) => { assert.equal(listing.moderationStatus, 'pending'); assert.match(listing.moderationNote ?? '', why); };

before(async () => {
  db = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await openDatabase(db.getUri('greenfarm_drop_test'), undefined, { autoIndex: false });
  await prepareDatabase();
  await Category.create([{ name: 'Fruit', slug: 'fruit' }, { name: 'Vegetables', slug: 'vegetables' }, { name: 'Grains', slug: 'grains' }]);
  await admin.post('/api/auth/admin/login').set(header).send(credentials).expect(200);
  const userId = (await seller.post('/api/auth/register').set(header).send({ fullName: 'Ama Seller', email: 'ama@example.test', password: 'Vendor-user-123' }).expect(201)).body.user._id;
  vendorId = (await admin.post('/api/admin/vendors').set(header).send({ name: 'Ama Farm', slug: 'ama-farm' }).expect(201)).body.vendor._id;
  await admin.patch(`/api/admin/vendors/${vendorId}/status`).set(header).send({ status: 'approved' }).expect(200);
  await admin.put(`/api/admin/vendors/${vendorId}/members/${userId}`).set(header).send({ active: true }).expect(200);
  await admin.patch(`/api/admin/vendors/${vendorId}/trust`).set(header).send({ trusted: true, reason: 'Six good months.' }).expect(200);
  // Fruit 10%, or 4% from GH₵200. Vegetables 5%. Grains 10%.
  await CommissionRate.create([
    { _id: 'category:fruit', scope: 'category', category: 'fruit', rate: 10, bands: [{ from: 20_000, below: null, rate: 4 }], updatedBy: 'owner' },
    { _id: 'category:vegetables', scope: 'category', category: 'vegetables', rate: 5, updatedBy: 'owner' },
    { _id: 'category:grains', scope: 'category', category: 'grains', rate: 10, updatedBy: 'owner' },
  ]);
  await FinanceSettings.create({ _id: 'finance', commissionStartsAt: new Date(Date.now() - DAY), riderShare: 80, taxEnabled: false, taxRate: 0, holdDays: 2, payoutsOpen: false, updatedBy: 'owner' });
});
after(async () => { await mongoose.disconnect(); await db?.stop(); });

test('a cheaper category waits, and no later edit skips the review', async () => {
  const { id, sizes } = await made('Mangoes');
  waits(await edit(id, { category: 'vegetables' }), /^This would lower GreenFarm's percentage for 5kg bag from 10% to 5%, so GreenFarm checks it first\.$/);
  await shopper.get(`/api/products/${id}`).expect(404);
  waits(await edit(id, { description: 'Sweet' }), /from 10% to 5%/);
  waits(await edit(id, { variants: [{ _id: sizes[0], price: 90 }] }), /from 10% to 5%/);
  await decide(id, { moderationStatus: 'rejected', reason: 'Mangoes are fruit.' });
  waits(await edit(id, { description: 'Very sweet' }), /didn't approve the last version/);
  waits(await edit(id, { description: 'Very, very sweet' }), /didn't approve the last version/);
  await decide(id, { moderationStatus: 'approved' });
  assert.equal((await shopper.get(`/api/products/${id}`).expect(200)).body.product.moderationNote, undefined);
  live(await edit(id, { description: 'The sweetest' }), 'approved: the seller is trusted as before');
  live(await edit(id, { category: 'fruit' }), 'a higher percentage never waits');
  live(await edit(id, { category: 'grains' }), 'nor does the same one');
});

test('price, stock and text never wait, even in a cheaper price range', async () => {
  const { id, sizes } = await made('Oranges');
  live(await edit(id, { variants: [{ _id: sizes[0], price: 250, stock: 3 }] }), '10% becomes 4% by price alone');
  live(await edit(id, { name: 'Sweet oranges', description: 'Juicy' }), 'a new name nobody else has');
  // At GH₵250 fruit takes 4% and grains 10%; the other size, at GH₵100, takes 10% in both.
  live(await edit(id, { category: 'grains' }), 'compared at the price of each size');
  waits(await edit(id, { category: 'fruit' }), /for 5kg bag from 10% to 4%/);
});

test('a different size waits when it leaves the percentage of another size behind', async () => {
  const { id, sizes: [small, large] } = await made('Rice', 'vegetables');
  live(await edit(id, { variants: [bag(10)] }), 'no size has its own percentage');
  await ruleFor(id, null, [{ variant: large!, rate: 12 }]);
  live(await edit(id, { variants: [{ _id: small, price: 80 }, { _id: large, label: 'Big bag' }] }), 'no size changed, only a price and a name');
  waits(await edit(id, { variants: [bag(24)] }), /for .*24kg.* from 12% to 5%/);
  await decide(id, { moderationStatus: 'approved' });
  waits(await edit(id, { variants: [{ _id: small, packageQuantity: 26 }] }), /from 12% to 5%/);
});

test('a product added again, or renamed to match, waits when the first one has its own percentage', async () => {
  const { id } = await made('Palm oil (red)', 'vegetables');
  live(await add('Palm oil (red)', { category: 'vegetables' }), 'the first one has no percentage of its own');
  await ruleFor(id, 15);
  await Product.updateOne({ _id: id }, { $set: { publicationStatus: 'archived' } });
  waits(await add('  palm  OIL (red) ', { category: 'vegetables' }), /from 15% to 5%/);
  const other = await add('Cooking oil', { category: 'vegetables' });
  live(other, 'another name');
  waits(await edit(other._id, { name: 'Palm oil (red)' }), /from 15% to 5%/);
  // Another seller's product with that name has nothing to do with it.
  const stranger = await Vendor.create({ name: 'Kofi Farm', slug: 'kofi-farm', status: 'approved' });
  const theirs = await Product.create({ vendorId: stranger._id, name: 'Honey', category: 'vegetables', description: 'x', image: 'https://example.com/a.webp', price: 100, unit: 'jar', stock: 1 });
  await CommissionRate.create({ _id: `product:${String(theirs._id)}`, scope: 'product', product: theirs._id, vendorId: stranger._id, rate: 20, updatedBy: 'owner' });
  live(await add('Honey', { category: 'vegetables' }), "another seller's rule");
});

test('an announced increase counts, and nothing is checked before the percentages are announced', async () => {
  const from = new Date(Date.now() + 5 * DAY);
  await CommissionRate.updateOne({ _id: 'category:grains' }, { $set: { rate: 5, next: { rate: 10, sizes: [], from } } });
  const { id } = await made('Maize', 'grains');
  waits(await edit(id, { category: 'vegetables' }), new RegExp(`from 10% to 5% \\(from ${from.toISOString().slice(0, 10)}\\)`));
  await FinanceSettings.updateOne({ _id: 'finance' }, { $unset: { commissionStartsAt: 1 } });
  live(await edit((await made('Millet')).id, { category: 'vegetables' }), 'GreenFarm takes no percentage yet');
});
