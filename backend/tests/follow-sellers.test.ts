/**
 * Following stores and seller scores, tested against an isolated in-memory MongoDB replica set (never the real
 * database).
 * Covers:
 * - following needs a sign-in; unknown and hidden stores can't be followed, while a hidden one can still be unfollowed;
 *   following twice or unfollowing twice changes nothing; follower counts on the profile; the customer's own list;
 * - a new product is announced to followers only once it is public, only to followers who turned the switch on (it
 *   starts off), once per product and at most once every few hours per store; products from before the feature are
 *   never announced; the bell hides these notices when the switch is off;
 * - seller scores: "new seller" under five finished orders; quality, packing time and the seller score from orders,
 *   with customer and GreenFarm cancellations left out, seller cancellations and seller-paid refunds counted, and
 *   pre-orders left out of the packing time; the scores are refreshed when an order is delivered or cancelled.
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
import Refund from '../models/Refund.js';
import VendorFollow from '../models/VendorFollow.js';
import VendorStanding from '../models/VendorStanding.js';
import Notification from '../models/Notification.js';
import { announcementsIdle } from '../services/followers.js';
import { setStatus, transaction } from '../services/orders.js';
import { MIN_ORDERS, publicStanding, refreshStanding, speedScore } from '../services/vendorStanding.js';
import { browser } from './agent.js';

const credentials = { email: 'platform@example.test', password: 'Vendor-admin-123' };
const app = createApp({ jwtSecret: randomBytes(48).toString('hex'), email: null, admin: credentials });
const header = { 'X-GreenFarm-Request': 'true' };
const admin = browser(app);
const seller = browser(app);
const ama = browser(app);
const kojo = browser(app);
const visitor = browser(app);
let db: MongoMemoryReplSet | undefined;

before(async () => {
  db = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await openDatabase(db.getUri('greenfarm_follow_test'), undefined, { autoIndex: false });
  await prepareDatabase();
  await Category.create([{ name: 'Grains', slug: 'grains' }]);
});
after(async () => { await mongoose.disconnect(); await db?.stop(); });

const fields = { description: 'Long grain', price: 20, category: 'grains', unit: 'kg', image: 'https://example.com/rice.webp', stock: 9 };
const HOUR = 3_600_000;

async function openStore(name: string, slug: string, ownerEmail: string) {
  const ownerId = (await seller.post('/api/auth/register').set(header)
    .send({ fullName: 'Kofi Seller', email: ownerEmail, password: 'Vendor-user-123' }).expect(201)).body.user._id as string;
  const vendor = (await admin.post('/api/admin/vendors').set(header).send({ name, slug }).expect(201)).body.vendor as { _id: string };
  await admin.patch(`/api/admin/vendors/${vendor._id}/status`).set(header).send({ status: 'approved' }).expect(200);
  await admin.put(`/api/admin/vendors/${vendor._id}/members/${ownerId}`).set(header).send({ active: true }).expect(200);
  return vendor._id;
}
const bell = async (agent: ReturnType<typeof browser>) =>
  (await agent.get('/api/notifications').expect(200)).body.notifications as { type: string; title: string; message: string; link: string }[];

test('customers follow stores, and followers who asked hear about new products', async () => {
  await admin.post('/api/auth/admin/login').set(header).send(credentials).expect(200);
  const vendorId = await openStore('Nyame Ye Farms', 'nyame-ye', 'kofi@example.test');
  const amaId = (await ama.post('/api/auth/register').set(header).send({ fullName: 'Ama Owusu', email: 'ama@example.test', password: 'Customer-123' }).expect(201)).body.user as { _id: string; preferences: { notifications: Record<string, boolean> } };
  await kojo.post('/api/auth/register').set(header).send({ fullName: 'Kojo Mensah', email: 'kojo@example.test', password: 'Customer-123' }).expect(201);
  // The new switch starts off.
  assert.equal(amaId.preferences.notifications.followedStores, false);

  // Signed out: refused. Unknown store: 404.
  await visitor.put('/api/follows/nyame-ye').set(header).expect(401);
  await ama.put('/api/follows/no-such-store').set(header).expect(404);
  await ama.put('/api/follows/Not A Slug').set(header).expect(404);

  // Following, twice, changes the count once; a second customer adds one.
  assert.deepEqual((await ama.get('/api/follows/nyame-ye').expect(200)).body, { following: false, followers: 0 });
  assert.deepEqual((await ama.put('/api/follows/nyame-ye').set(header).expect(200)).body, { following: true, followers: 1 });
  assert.deepEqual((await ama.put('/api/follows/nyame-ye').set(header).expect(200)).body, { following: true, followers: 1 });
  assert.deepEqual((await kojo.put('/api/follows/nyame-ye').set(header).expect(200)).body, { following: true, followers: 2 });
  assert.equal(await VendorFollow.countDocuments({ vendorId }), 2);
  const profile = (await visitor.get('/api/vendors/nyame-ye/profile').expect(200)).body.vendor;
  assert.equal(profile.standing.followers, 2);
  assert.equal(profile.standing.newSeller, true);
  assert.equal(profile.standing.sellerScore, null);
  const listed = (await ama.get('/api/follows').expect(200)).body.stores as { slug: string; name: string; followers: number }[];
  assert.deepEqual(listed.map(({ slug, name, followers }) => [slug, name, followers]), [['nyame-ye', 'Nyame Ye Farms', 2]]);

  // Unfollowing twice changes the count once.
  assert.deepEqual((await kojo.delete('/api/follows/nyame-ye').set(header).expect(200)).body, { following: false, followers: 1 });
  assert.deepEqual((await kojo.delete('/api/follows/nyame-ye').set(header).expect(200)).body, { following: false, followers: 1 });
  await kojo.put('/api/follows/nyame-ye').set(header).expect(200);

  // Ama turns the switch on; Kojo leaves it off.
  const saved = (await ama.patch('/api/auth/preferences').set(header).send({ notifications: { followedStores: true } }).expect(200)).body.user;
  assert.equal(saved.preferences.notifications.followedStores, true);
  await ama.patch('/api/auth/preferences').set(header).send({ notifications: { followedStores: 'yes' } }).expect(400);

  // A product from before the feature (no mark) is never announced, even when edited.
  const workspace = '/api/vendors/nyame-ye';
  const old = await Product.create({ ...fields, name: 'Old beans', vendorId, publicationStatus: 'published', moderationStatus: 'approved' });
  await seller.post('/api/auth/login').set(header).send({ email: 'kofi@example.test', password: 'Vendor-user-123' }).expect(200);
  await seller.patch(`${workspace}/products/${old._id}`).set(header).send({ price: 21 }).expect(200);
  await announcementsIdle();
  assert.equal(await Notification.countDocuments({ type: 'followed-store' }), 0);

  // A new product waiting for review isn't announced; approval announces it, to Ama only.
  const rice = (await seller.post(`${workspace}/products`).set(header).send({ ...fields, name: 'Rice', publicationStatus: 'published' }).expect(201)).body.product as { _id: string; slug: string };
  await announcementsIdle();
  assert.equal(await Notification.countDocuments({ type: 'followed-store' }), 0);
  assert.equal((await Product.findById(rice._id).select('+followersNotice').lean())!.followersNotice, 'waiting');
  const approve = async (id: string) => {
    const { updatedAt } = (await Product.findById(id).select('updatedAt').lean())!;
    await admin.patch(`/api/admin/vendors/${vendorId}/products/${id}/moderation`).set(header)
      .send({ updatedAt: updatedAt!.toISOString(), moderationStatus: 'approved' }).expect(200);
    await announcementsIdle();
  };
  await approve(rice._id);
  const amaBell = (await bell(ama)).filter((notice) => notice.type === 'followed-store');
  assert.equal(amaBell.length, 1);
  assert.deepEqual([amaBell[0]!.title, amaBell[0]!.link], ['New from Nyame Ye Farms', `/products/${rice.slug}`]);
  assert.match(amaBell[0]!.message, /Rice is now in Nyame Ye Farms's store/);
  assert.equal((await bell(kojo)).filter((notice) => notice.type === 'followed-store').length, 0);
  assert.equal(await Notification.countDocuments({ type: 'followed-store' }), 1);
  assert.equal((await Product.findById(rice._id).select('+followersNotice').lean())!.followersNotice, 'sent');

  // Approving again, or editing it, doesn't announce it twice.
  await seller.patch(`${workspace}/products/${rice._id}`).set(header).send({ description: 'Long grain, washed' }).expect(200);
  await approve(rice._id);
  assert.equal(await Notification.countDocuments({ type: 'followed-store' }), 1);

  // A second new product within a few hours: no second message (and it isn't saved for later either).
  const beans = (await seller.post(`${workspace}/products`).set(header).send({ ...fields, name: 'Beans', publicationStatus: 'published' }).expect(201)).body.product as { _id: string };
  await approve(beans._id);
  assert.equal(await Notification.countDocuments({ type: 'followed-store' }), 1);
  // After the gap, the next new product is announced.
  await VendorStanding.updateOne({ _id: vendorId }, { $set: { announcedAt: new Date(Date.now() - 7 * HOUR) } });
  const maize = (await seller.post(`${workspace}/products`).set(header).send({ ...fields, name: 'Maize', publicationStatus: 'published' }).expect(201)).body.product as { _id: string };
  await approve(maize._id);
  assert.equal(await Notification.countDocuments({ type: 'followed-store' }), 2);

  // Turning the switch off hides them from the bell (they are kept, as for other switches).
  await ama.patch('/api/auth/preferences').set(header).send({ notifications: { followedStores: false } }).expect(200);
  assert.equal((await bell(ama)).filter((notice) => notice.type === 'followed-store').length, 0);
  await ama.patch('/api/auth/preferences').set(header).send({ notifications: { followedStores: true } }).expect(200);
  assert.equal((await bell(ama)).filter((notice) => notice.type === 'followed-store').length, 2);

  // A hidden store can't be followed, but can be unfollowed, and leaves the customer's list.
  await admin.patch(`/api/admin/vendors/${vendorId}/status`).set(header).send({ status: 'suspended', reason: 'Checking documents', openOrders: 'keep' }).expect(200);
  assert.deepEqual((await kojo.delete('/api/follows/nyame-ye').set(header).expect(200)).body, { following: false, followers: 1 });
  await kojo.put('/api/follows/nyame-ye').set(header).expect(404);
  assert.deepEqual((await ama.get('/api/follows').expect(200)).body.stores, []);
});

test('seller scores come from the store\'s own orders, fairly', async () => {
  // The pure parts.
  assert.deepEqual([1, 2, 3, 6, 20, 40, 72].map(speedScore), [100, 100, 90, 80, 65, 45, 25]);
  const reviews = { rating: 4.5, reviewCount: 10 };
  assert.equal(publicStanding(null, reviews).newSeller, true);
  const measured = publicStanding({ followers: 3, performance: { finished: 10, good: 9, timed: 8, readyHours: 3, measuredAt: new Date() } }, reviews);
  assert.equal(measured.cancellationRate, null, 'figures saved before cancellations were counted');
  assert.deepEqual([measured.quality, measured.speedScore, measured.sellerScore, measured.followers], [90, 90, 90, 3]); // (90 + 90 + 90) / 3

  // Orders written directly: only the fields the scores read matter here.
  const vendorId = new mongoose.Types.ObjectId();
  const now = Date.now();
  let n = 0;
  const order = (status: string, extra: object = {}, placedHoursAgo = 24, packedAfterHours: number | null = 2) => {
    const createdAt = new Date(now - placedHoursAgo * HOUR);
    const history = [{ status: 'Order Placed', timestamp: createdAt, note: '' }];
    if (packedAfterHours !== null) history.push({ status: 'Packed', timestamp: new Date(createdAt.getTime() + packedAfterHours * HOUR), note: '' });
    return { _id: new mongoose.Types.ObjectId(), number: `T${++n}`, vendorId, status, createdAt, statusHistory: history, ...extra };
  };
  const delivered = [order('Delivered', {}, 24, 1), order('Delivered', {}, 24, 3), order('Delivered', {}, 24, 5)];
  await Order.collection.insertMany([
    ...delivered,
    order('Cancelled', { cancelCode: 'customer' }, 24, null), // not the seller's doing: left out
    order('Cancelled', { cancelCode: 'greenfarm' }, 24, null), // left out
  ]);
  assert.equal((await refreshStanding(vendorId)).finished, 3);
  assert.equal(publicStanding(await VendorStanding.findById(vendorId).lean(), { rating: 0, reviewCount: 0 }).newSeller, true);

  await Order.collection.insertMany([
    order('Cancelled', { cancelCode: 'seller' }, 24, null), // counts against quality
    order('Cancelled', { cancelReason: 'Cancelled automatically: not confirmed within 24 hours' }, 24, null), // older record: counts
    order('Delivered', { preorder: { agreedFrom: new Date() } }, 24, 100), // a pre-order: quality yes, packing time no
    order('Delivered', {}, 24 * 120, 1), // too old
    { ...order('Delivered', {}, 24, 1), vendorId: new mongoose.Types.ObjectId() }, // another store
  ]);
  await Refund.collection.insertOne({ order: delivered[0]!._id, vendorId, paidBy: 'seller' });
  await Refund.collection.insertOne({ order: delivered[1]!._id, vendorId, paidBy: 'greenfarm' }); // not the seller's: still good

  const performance = await refreshStanding(vendorId);
  assert.deepEqual([performance.finished, performance.good, performance.timed, performance.readyHours], [6, 3, 3, 3]);
  assert.equal(performance.cancelled, 2, 'only the seller\'s own cancellations');
  assert.ok(performance.finished >= MIN_ORDERS);
  const standing = publicStanding(await VendorStanding.findById(vendorId).lean(), { rating: 4, reviewCount: 2 });
  assert.equal(standing.newSeller, false);
  assert.equal(standing.quality, 50); // 3 good of 6
  assert.equal(standing.cancellationRate, 33); // 2 of 6; the customer's and GreenFarm's cancellations left out
  assert.equal(standing.speedScore, 90); // middle time 3 hours
  assert.equal(standing.sellerScore, Math.round((50 + 90 + 80) / 3));

  // Cancelling (or delivering) an order through setStatus works the scores out again once the change is saved.
  const fresh = new mongoose.Types.ObjectId();
  const open = order('Order Placed', { vendorId: fresh }, 1, null);
  await Order.collection.insertOne(open);
  assert.equal(await VendorStanding.exists({ _id: fresh }), null);
  await transaction(async (session) => {
    const loaded = (await Order.findById(open._id).session(session))!;
    setStatus(loaded, 'Cancelled', 'Out of stock', 'seller');
    loaded.cancelCode = 'seller';
    await loaded.save({ session, validateBeforeSave: false });
  });
  let refreshed = null;
  for (let tries = 0; tries < 50 && !refreshed; tries++) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    refreshed = await VendorStanding.findById(fresh).lean();
  }
  assert.equal(refreshed?.performance?.finished, 1);
});
