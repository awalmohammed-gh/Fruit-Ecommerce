/**
 * Placing an order with fewer database calls (2026-12-22). Every database call from the server to the database costs
 * a round trip, so the one checkout now reads what it can once for the whole basket, saves its notices together and
 * takes stock in the right form first. Against a temporary in-memory replica set (real MongoDB transactions).
 *
 * Covers: noticesTogether (numbered in order, one counter update, nothing saved on a rollback, notices made without the
 * session saved at once); deliveryFeesFrom giving the same fee as deliveryFeeFor, route by route; reserveStock taking
 * the right stock whatever its hint says, and refusing too little stock as before; and the quote's reads no longer
 * growing with each seller (one listing read for each extra seller, nothing else).
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import DeliveryRate from '../models/DeliveryRate.js';
import Notification, { NotificationCounter } from '../models/Notification.js';
import Product from '../models/Product.js';
import User from '../models/User.js';
import Vendor from '../models/Vendor.js';
import { deliveryCharges, deliveryFeeFor, deliveryFeesFrom, pickupOf } from '../services/deliveryFees.js';
import { createNotification, noticesTogether } from '../services/notifications.js';
import { quoteAll } from '../services/oneCheckout.js';
import { reserveStock } from '../services/orders.js';
import { browser } from './agent.js';
import { header } from './partners.js';

const adminLogin = { email: 'owner@greenfarm.test', password: 'Static-admin-pass' };
let database: MongoMemoryReplSet;
let admin: ReturnType<typeof browser>;
const administration = (city: string, region: string) => ({ phone: '0201234567', address: '12 Market Road', city, region, digitalAddress: 'GA-123-4567' });
const listing = { description: 'Fresh from the farm', image: 'https://example.com/item.png', unit: '1kg', category: 'fruits-vegetables' };

before(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('faster_place_order'));
  const app = createApp({
    jwtSecret: randomBytes(48).toString('hex'), origins: ['https://shop.greenfarm.test'], authLimit: 10_000,
    secureCookies: false, sameSite: 'lax', admin: adminLogin, verifySignUps: false, marketplaceCheckout: true,
    email: { from: 'GreenFarm <orders@greenfarm.test>', transport: { name: 'memory', send: async () => {} } },
  });
  admin = browser(app);
  await admin.post('/api/auth/admin/login').set(header).send(adminLogin).expect(200);
});

after(async () => {
  mongoose.set('debug', false);
  await mongoose.disconnect();
  await database.stop();
});

const feed = async () => (await NotificationCounter.findById('feed').lean())?.value ?? 0;
const notice = (title: string) => ({ audience: 'individual' as const, recipient: 'admin', recipientAccount: 'admin' as const, type: 'order', title, message: title });

test('notices made together are numbered in the order they were made, with one counter update', async () => {
  const start = await feed();
  const made = await mongoose.connection.transaction((session) => noticesTogether(session, async () => {
    const first = await createNotification(notice('Together 1'), session);
    const second = await createNotification(notice('Together 2'), session);
    // Nested: joins the same batch instead of saving on its own.
    const third = await noticesTogether(session, () => createNotification(notice('Together 3'), session));
    assert.equal(await Notification.countDocuments({ title: /^Together/ }).session(session), 0, 'nothing is saved before the work ends');
    return [first, second, third];
  }));
  assert.equal(await feed(), start + 3);
  const saved = await Notification.find({ title: /^Together/ }).sort({ sequence: 1 }).lean();
  assert.deepEqual(saved.map((entry) => entry.title), ['Together 1', 'Together 2', 'Together 3']);
  assert.deepEqual(saved.map((entry) => entry.sequence), [start + 1, start + 2, start + 3]);
  assert.deepEqual(saved.map((entry) => String(entry._id)), made.map((entry) => String(entry._id)), 'the notices returned are the ones saved');
});

test('a rolled-back transaction saves none of the notices made together', async () => {
  const start = await feed();
  await assert.rejects(mongoose.connection.transaction((session) => noticesTogether(session, async () => {
    await createNotification(notice('Rolled back'), session);
    throw new Error('stop');
  })), /stop/);
  assert.equal(await Notification.countDocuments({ title: 'Rolled back' }), 0);
  assert.equal(await feed(), start);
});

test('a notice made without the batch session is saved at once, as before', async () => {
  await mongoose.connection.transaction((session) => noticesTogether(session, async () => {
    await createNotification(notice('On its own'));
    assert.equal(await Notification.countDocuments({ title: 'On its own' }), 1);
  }));
});

test('deliveryFeesFrom gives the same fee as deliveryFeeFor on every route, with one read', async () => {
  await DeliveryRate.create([
    { fromRegion: 'Eastern', toRegion: 'Volta', fee: 41, active: true, updatedBy: 'admin' },
    { fromRegion: 'Ashanti', toRegion: 'Volta', fee: 55, active: false, updatedBy: 'admin' },
  ]);
  const charges = await deliveryCharges();
  const sellers = await Vendor.create([
    { name: 'Rate East', slug: 'rate-east', status: 'approved', administration: administration('Koforidua', 'Eastern') },
    { name: 'Rate Ashanti', slug: 'rate-ashanti', status: 'approved', administration: administration('Kumasi', 'Ashanti') },
    { name: 'Rate Central', slug: 'rate-central', status: 'approved', administration: administration('Cape Coast', 'Central') },
  ]);
  const one = await Promise.all(sellers.map((seller) => deliveryFeeFor(seller._id, { region: 'Volta' }, charges)));
  const reads: string[] = [];
  mongoose.set('debug', (collection: string) => { reads.push(collection); });
  const together = await deliveryFeesFrom([...sellers, null, sellers[0]!].map((seller) => pickupOf(seller?._id ?? new mongoose.Types.ObjectId(), seller)), { region: 'Volta' }, charges);
  mongoose.set('debug', false);
  assert.deepEqual(together.slice(0, 3), one);
  assert.deepEqual(together[3], { fee: charges.deliveryFee, available: true, to: 'Volta', fromRegion: null, route: null, km: null });
  assert.deepEqual(together[4], one[0]);
  assert.deepEqual([together[0]!.fee, together[1]!.available, together[2]!.fee], [41, false, charges.deliveryFee]);
  assert.deepEqual(reads, ['deliveryrates']);
});

test('reserveStock takes the right stock whatever its hint says, and still refuses too little', async () => {
  const seller = await Vendor.create({ name: 'Stock Farm', slug: 'stock-farm', status: 'approved', administration: administration('Accra', 'Greater Accra') });
  const plain = await Product.create({ ...listing, vendorId: seller._id, name: 'Plain okra', price: 5, stock: 10, publicationStatus: 'published', moderationStatus: 'approved' });
  const options = (await admin.post('/api/products').set(header).send({ ...listing, name: 'Rice', variants: [
    { sellingUnit: 'olonka', price: 45, stock: 8 }, { sellingUnit: 'bag', packageQuantity: 5, measurementUnit: 'kg', price: 110, stock: 6 },
  ] }).expect(201)).body.product as { _id: string; vendorId: string; variants: { _id: string }[] };
  const rice = new mongoose.Types.ObjectId(options.vendorId);
  const take = (vendorId: mongoose.Types.ObjectId, productId: string, variantId: string, quantity: number, hinted: string[]) =>
    mongoose.connection.transaction((session) => reserveStock(vendorId, [{ productId, variantId, quantity }], session, { plain: new Set(hinted) }));

  await take(seller._id, String(plain._id), String(plain._id), 2, [String(plain._id)]); // the right hint
  await take(seller._id, String(plain._id), String(plain._id), 1, []); // no hint
  assert.equal((await Product.findById(plain._id).lean())!.stock, 7);
  // A wrong hint on the first option (which has the product's own ID) and on another option.
  await take(rice, options._id, options.variants[0]!._id, 3, [options._id]);
  await take(rice, options._id, options.variants[1]!._id, 1, [options._id]);
  const taken = (await Product.findById(options._id).lean())!;
  assert.deepEqual([taken.variants?.[0]?.stock, taken.variants?.[1]?.stock, taken.stock], [5, 5, 10]);
  await assert.rejects(take(seller._id, String(plain._id), String(plain._id), 8, [String(plain._id)]), /Only 7 of/);
  assert.equal((await Product.findById(plain._id).lean())!.stock, 7, 'nothing is taken when there is too little');
});

test("the quote's reads no longer grow with each seller: one listing read for each extra seller", async () => {
  const user = await User.create({ fullName: 'Kofi Mensah', email: 'kofi@example.com', password: 'Test-password-123' });
  const sellers = await Vendor.create([
    { name: 'Count One', slug: 'count-one', status: 'approved', administration: administration('Accra', 'Greater Accra') },
    { name: 'Count Two', slug: 'count-two', status: 'approved', administration: administration('Koforidua', 'Eastern') },
    { name: 'Count Three', slug: 'count-three', status: 'approved', administration: administration('Kumasi', 'Ashanti') },
  ]);
  const products = await Promise.all(sellers.map((seller, index) => Product.create({ ...listing, vendorId: seller._id, name: `Count item ${index}`, price: 10, stock: 50, publicationStatus: 'published', moderationStatus: 'approved' })));
  const Cart = mongoose.model('Cart');
  const reads = async (count: number) => {
    await Cart.updateOne({ user: user._id }, { $set: { items: products.slice(0, count).map((product) => ({ product: product._id, quantity: 1 })) } }, { upsert: true });
    const calls: string[] = [];
    mongoose.set('debug', (collection: string, method: string) => { calls.push(`${collection}.${method}`); });
    const quote = await quoteAll(user._id, { region: 'Greater Accra' });
    mongoose.set('debug', false);
    assert.equal(quote.parts.length, count);
    assert.deepEqual(quote.problems, []);
    return calls;
  };
  const one = await reads(1);
  const three = await reads(3);
  const extra = three.filter((call) => !one.includes(call) || three.filter((entry) => entry === call).length > one.filter((entry) => entry === call).length);
  assert.equal(three.length - one.length, 2, `extra reads for two more sellers: ${three.join(', ')}`);
  assert.deepEqual([...new Set(extra)], ['products.find']);
});
