/**
 * The wishlist, tested against an isolated in-memory MongoDB replica set (never the real database): it needs a
 * sign-in; saving or removing twice changes nothing; each customer sees only their own; a hidden product leaves the
 * list and the count but can still be removed; no private product fields are sent; the limit holds.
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
import WishlistItem from '../models/WishlistItem.js';
import { MAX_WISHLIST } from '../services/wishlist.js';
import { browser } from './agent.js';

const credentials = { email: 'platform@example.test', password: 'Vendor-admin-123' };
const app = createApp({ jwtSecret: randomBytes(48).toString('hex'), email: null, admin: credentials });
const header = { 'X-GreenFarm-Request': 'true' };
const admin = browser(app), ama = browser(app), kojo = browser(app), visitor = browser(app);
let db: MongoMemoryReplSet | undefined;

before(async () => {
  db = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await openDatabase(db.getUri('greenfarm_wishlist_test'), undefined, { autoIndex: false });
  await prepareDatabase();
  await Category.create([{ name: 'Grains', slug: 'grains' }]);
});
after(async () => { await mongoose.disconnect(); await db?.stop(); });

const fields = { description: 'Long grain', price: 20, category: 'grains', unit: 'kg', image: 'https://example.com/rice.webp', stock: 9 };
const ids = async (agent: ReturnType<typeof browser>) => (await agent.get('/api/wishlist').expect(200)).body.ids as string[];

test('customers save products for later', async () => {
  await admin.post('/api/auth/admin/login').set(header).send(credentials).expect(200);
  const add = async (name: string) => (await admin.post('/api/products').set(header).send({ ...fields, name }).expect(201)).body.product._id as string;
  const rice = await add('Rice'), maize = await add('Maize');
  const amaId = (await ama.post('/api/auth/register').set(header).send({ fullName: 'Ama Owusu', email: 'ama@example.test', password: 'Customer-123' }).expect(201)).body.user._id as string;
  await kojo.post('/api/auth/register').set(header).send({ fullName: 'Kojo Mensah', email: 'kojo@example.test', password: 'Customer-123' }).expect(201);

  // Signed out: refused, reading and saving.
  await visitor.get('/api/wishlist').expect(401);
  await visitor.get('/api/wishlist/products').expect(401);
  await visitor.put(`/api/wishlist/${rice}`).set(header).expect(401);
  // Not a product: 404, never a server error.
  await ama.put('/api/wishlist/not-an-id').set(header).expect(404);
  await ama.put(`/api/wishlist/${new mongoose.Types.ObjectId()}`).set(header).expect(404);

  assert.deepEqual(await ids(ama), []);
  assert.deepEqual((await ama.get('/api/wishlist/products').expect(200)).body, { products: [] });
  await ama.put(`/api/wishlist/${rice}`).set(header).expect(200, { saved: true });
  await ama.put(`/api/wishlist/${maize}`).set(header).expect(200, { saved: true });
  await ama.put(`/api/wishlist/${rice}`).set(header).expect(200, { saved: true });
  assert.equal(await WishlistItem.countDocuments({ user: amaId }), 2);
  // Newest first; private to its owner.
  assert.deepEqual(await ids(ama), [maize, rice]);
  assert.deepEqual(await ids(kojo), []);

  const { products } = (await ama.get('/api/wishlist/products').expect(200)).body as { products: Record<string, unknown>[] };
  assert.deepEqual(products.map(({ name, price }) => [name, price]), [['Maize', 20], ['Rice', 20]]);
  assert.ok(products[0]!.seller);
  for (const key of ['vendorId', 'moderationStatus', 'publicationStatus', 'sku', 'variants']) assert.ok(!(key in products[0]!), key);

  // Hidden: out of the list and the count, back when it is sold again, and removable either way.
  await Product.updateOne({ _id: rice }, { $set: { publicationStatus: 'draft' } });
  assert.deepEqual(await ids(ama), [maize]);
  assert.equal((await ama.get('/api/wishlist/products').expect(200)).body.products.length, 1);
  await kojo.put(`/api/wishlist/${rice}`).set(header).expect(404);
  await Product.updateOne({ _id: rice }, { $set: { publicationStatus: 'published' } });
  assert.deepEqual(await ids(ama), [maize, rice]);
  await Product.updateOne({ _id: rice }, { $set: { publicationStatus: 'draft' } });
  await ama.delete(`/api/wishlist/${rice}`).set(header).expect(200, { saved: false });
  await ama.delete(`/api/wishlist/${rice}`).set(header).expect(200, { saved: false });
  assert.equal(await WishlistItem.countDocuments({ user: amaId }), 1);

  // The limit: one more is refused, one already saved is still fine.
  await WishlistItem.insertMany(Array.from({ length: MAX_WISHLIST - 1 }, () => ({ user: amaId, product: new mongoose.Types.ObjectId() })));
  await Product.updateOne({ _id: rice }, { $set: { publicationStatus: 'published' } });
  await ama.put(`/api/wishlist/${rice}`).set(header).expect(409);
  await ama.put(`/api/wishlist/${maize}`).set(header).expect(200);
});
