/**
 * A seller's own team can't review the seller's products (security audit GF-08), and what they buy from
 * their own shop counts for nothing in the shop's seller score or the home page's Popular row.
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
import Order from '../models/Order.js';
import { forgetPopular, popular } from '../services/homeDiscovery.js';
import { refreshStanding } from '../services/vendorStanding.js';
import { browser } from './agent.js';

const credentials = { email: 'platform@example.test', password: 'Vendor-admin-123' };
const app = createApp({ jwtSecret: randomBytes(48).toString('hex'), email: null, admin: credentials });
const header = { 'X-GreenFarm-Request': 'true' };
const admin = browser(app);
const owner = browser(app);
const ama = browser(app);
let db: MongoMemoryReplSet | undefined;

before(async () => {
  db = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await openDatabase(db.getUri('greenfarm_review_own_shop_test'), undefined, { autoIndex: false });
  await prepareDatabase();
  await Category.create([{ name: 'Grains', slug: 'grains' }]);
});
after(async () => { await mongoose.disconnect(); await db?.stop(); });

const fields = { description: 'Long grain', price: 20, category: 'grains', unit: 'kg', image: 'https://example.com/rice.webp', stock: 9 };
const register = async (agent: ReturnType<typeof browser>, fullName: string, email: string) =>
  new mongoose.Types.ObjectId((await agent.post('/api/auth/register').set(header)
    .send({ fullName, email, password: 'Customer-123' }).expect(201)).body.user._id as string);

test("the shop's own team can't review its products, and their orders don't count", async () => {
  await admin.post('/api/auth/admin/login').set(header).send(credentials).expect(200);
  const ownerId = await register(owner, 'Kofi Seller', 'kofi@example.test');
  const amaId = await register(ama, 'Ama Owusu', 'ama@example.test');
  const vendor = (await admin.post('/api/admin/vendors').set(header).send({ name: 'Nyame Ye Farms', slug: 'nyame-ye' }).expect(201)).body.vendor as { _id: string };
  const vendorId = new mongoose.Types.ObjectId(vendor._id);
  await admin.patch(`/api/admin/vendors/${vendor._id}/status`).set(header).send({ status: 'approved' }).expect(200);
  await admin.put(`/api/admin/vendors/${vendor._id}/members/${ownerId}`).set(header).send({ active: true }).expect(200);
  const listed = { vendorId, publicationStatus: 'published', moderationStatus: 'approved' } as const;
  const rice = await Product.create({ ...fields, ...listed, name: 'Rice' });
  const beans = await Product.create({ ...fields, ...listed, name: 'Beans' });

  // The owner buys a lot of rice from their own shop; Ama buys two bags of beans and one of rice.
  let n = 0;
  const delivered = (user: mongoose.Types.ObjectId, product: mongoose.Types.ObjectId, quantity: number) => ({
    _id: new mongoose.Types.ObjectId(), number: `T${++n}`, vendorId, user, status: 'Delivered', createdAt: new Date(Date.now() - 3_600_000),
    items: [{ product, quantity, name: 'Item', price: 20 }],
  });
  await Order.collection.insertMany([
    delivered(ownerId, rice._id, 40), delivered(ownerId, rice._id, 40), delivered(ownerId, rice._id, 40),
    delivered(amaId, beans._id, 2), delivered(amaId, rice._id, 1),
  ]);

  // The owner received the rice, but can't review it: refused on the server, and the page is told why.
  await owner.post('/api/auth/login').set(header).send({ email: 'kofi@example.test', password: 'Customer-123' }).expect(200);
  const theirs = (await owner.get(`/api/products/${rice._id}/reviews/mine`).expect(200)).body;
  assert.deepEqual([theirs.canReview, theirs.ownShop], [false, true]);
  const refused = await owner.post(`/api/products/${rice._id}/reviews`).set(header).send({ rating: 5, comment: 'Best rice' }).expect(403);
  assert.match(refused.body.message, /shop you work for/);
  assert.equal((await Product.findById(rice._id).lean())!.reviewCount, 0);

  // A customer who received it reviews it as before.
  const mine = (await ama.get(`/api/products/${rice._id}/reviews/mine`).expect(200)).body;
  assert.deepEqual([mine.canReview, mine.ownShop], [true, false]);
  await ama.post(`/api/products/${rice._id}/reviews`).set(header).send({ rating: 4 }).expect(200);

  // Seller score: only Ama's two orders count.
  assert.equal((await refreshStanding(vendorId)).finished, 2);

  // Popular: the owner's 120 bags of rice don't count, so Ama's two bags of beans come first.
  forgetPopular();
  assert.deepEqual((await popular(2)).products.map((card) => card.name), ['Beans', 'Rice']);

  // Once the owner leaves the team, they're a customer like any other.
  await admin.put(`/api/admin/vendors/${vendor._id}/members/${ownerId}`).set(header).send({ active: false }).expect(200);
  assert.equal((await owner.get(`/api/products/${rice._id}/reviews/mine`).expect(200)).body.canReview, true);
  assert.equal((await refreshStanding(vendorId)).finished, 5);
});
