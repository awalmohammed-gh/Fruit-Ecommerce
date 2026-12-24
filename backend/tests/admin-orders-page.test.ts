/**
 * The admin Orders page: the filters, the figures above the list, changing several orders at once, and placing an order
 * for a customer who phones. Real requests against a database in memory.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import Cart from '../models/Cart.js';
import Notification from '../models/Notification.js';
import Order, { type OrderStatus } from '../models/Order.js';
import PlatformOperation from '../models/PlatformOperation.js';
import Product from '../models/Product.js';
import User from '../models/User.js';
import Vendor from '../models/Vendor.js';
import VendorActivity from '../models/VendorActivity.js';
import { phonePattern } from '../services/orderList.js';
import { browser } from './agent.js';
import { becomePartner, header } from './partners.js';

const boss = { email: 'owner@greenfarm.test', password: 'Static-admin-pass' };
const app = createApp({ jwtSecret: randomBytes(48).toString('hex'), email: null, authLimit: 1000, secureCookies: false, sameSite: 'lax', admin: boss, marketplaceCheckout: true });
const admin = browser(app), ama = browser(app), rider = browser(app), packer = browser(app), driver = browser(app);
const password = 'Test-password-123', DAY = 86_400_000;
const home = { label: 'Home', fullName: 'Ama Owusu', phone: '0241234567', addressLine1: '4 Oxford Street', city: 'Accra', region: 'Greater Accra' };
let database: MongoMemoryReplSet, mango: string, amaId: string, amaAddress: string, riderId: string, seller: mongoose.Types.ObjectId, honey: string;

/** An order as it would be after some time: written straight to the database. */
const old = (status: OrderStatus, daysAgo: number, more: object = {}) => Order.create([{
  vendorId: GREENFARM_VENDOR_ID, user: amaId, customer: { name: 'Ama Owusu', email: 'ama@example.com', phone: '+233 24 123 4567' },
  items: [{ product: mango, name: 'Mango', image: 'https://example.com/m.png', unit: '1kg', price: 20, quantity: 1 }],
  shippingAddress: home, paymentMethod: 'cash', subtotal: 20, deliveryFee: 0, tax: 0, total: 20, deliveryOtp: '123456', status,
  createdAt: new Date(Date.now() - daysAgo * DAY), ...more,
}]).then(([order]) => order!);
const list = async (query: string, who = admin) => (await who.get(`/api/admin/orders?${query}`).expect(200)).body as
  { orders: { _id: string; number: string; status: string; statusOptions: string[] }[]; counts: Record<string, number>; pagination: { total: number } };
const overview = async () => (await admin.get('/api/admin/orders/overview').expect(200)).body.overview;
const staff = async (who: typeof admin, email: string, permissions: string[]) => {
  await admin.post('/api/admin/administrators').set(header).send({ fullName: 'Staff Member', email, temporaryPassword: 'Helper-pass-123', permissions }).expect(201);
  await who.post('/api/auth/admin/login').set(header).send({ email, password: 'Helper-pass-123' }).expect(200);
  await who.patch('/api/admin/account/password').set(header).send({ currentPassword: 'Helper-pass-123', newPassword: 'Helper-pass-456', confirmPassword: 'Helper-pass-456' }).expect(200);
};

before(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('greenfarm_admin_orders_page'));
  await admin.post('/api/auth/admin/login').set(header).send(boss).expect(200);
  const goods = { description: 'Fresh', image: 'https://example.com/item.png', unit: '1kg', category: 'fruits-vegetables', isOrganic: false };
  mango = (await admin.post('/api/products').set(header).send({ ...goods, name: 'Mango', price: 20, stock: 50 }).expect(201)).body.product._id;
  await ama.post('/api/auth/register').set(header).send({ fullName: 'Ama Owusu', email: 'ama@example.com', phone: '024 123 4567', password }).expect(201);
  amaAddress = (await ama.post('/api/addresses').set(header).send(home).expect(201)).body.addresses[0]._id;
  amaId = String((await User.findOne({ email: 'ama@example.com' }))!._id);
  riderId = await becomePartner(admin, rider, 'yaw@example.com', 'Yaw Rider');
  seller = (await Vendor.create({ name: 'Volta Honey House', slug: 'volta-honey', status: 'approved' }))._id;
  honey = String((await Product.create({ ...goods, name: 'Honey', price: 50, stock: 9, vendorId: seller, publicationStatus: 'published', moderationStatus: 'approved' }))._id);
});
after(async () => { await mongoose.disconnect(); await database?.stop(); });

test('the overview counts every order by status, per day, and names the one waiting longest', async () => {
  const empty = await overview();
  assert.equal(empty.unconfirmed.count, 0);
  assert.equal(empty.unconfirmed.oldest, null);
  assert.deepEqual(empty.sellers.map((row: { name: string }) => row.name), ['GreenFarm'], 'GreenFarm can always be chosen');

  const waiting = await old('Order Placed', 0.5);
  await old('Order Placed', 0.1);
  await old('Confirmed', 2);
  await old('Packed', 3);
  await old('Out for Delivery', 8);
  await old('Delivered', 10, { isPaid: true, paidAt: new Date() });
  await old('Cancelled', 40);
  await old('Order Placed', 0.2, { vendorId: seller, vendorSnapshot: { name: 'Volta Honey House', slug: 'volta-honey' }, customer: { name: 'Kofi Mensah', email: 'kofi@example.com', phone: '' } });
  const shown = await overview();
  assert.equal(shown.byStatus['Order Placed'], 3);
  assert.equal(shown.unconfirmed.count, 3);
  assert.equal(shown.unconfirmed.oldest._id, String(waiting._id));
  assert.equal(shown.unconfirmed.cancelledAfterHours, 24);
  const sum = (line: number[]) => line.reduce((total, value) => total + value, 0);
  assert.equal(shown.lines.all.length, 14);
  assert.equal(sum(shown.lines.all), 7, 'the order placed 40 days ago is outside the line');
  assert.equal(sum(shown.lines.all.slice(7)), 5, 'five of them in the last seven days');
  assert.equal(shown.lines.pending[13], 3);
  assert.equal(sum(shown.lines.out), 1);
  assert.equal(sum(shown.lines.processing), 1, 'orders on the road are not counted as processing too');
  assert.deepEqual(shown.sellers.map((row: { name: string }) => row.name), ['GreenFarm', 'Volta Honey House']);
});

test('every filter narrows the list, and the tabs count what the filters find', async () => {
  const all = await list('');
  assert.equal(all.counts.all, 8);
  assert.deepEqual([all.counts.pending, all.counts.processing, all.counts.out, all.counts.completed, all.counts.cancelled], [4, 1, 1, 1, 1]);
  assert.equal(all.counts.pending! + all.counts.processing! + all.counts.out! + all.counts.completed! + all.counts.cancelled! + all.counts.preorders!, all.counts.all, 'each order is in one tab');
  assert.deepEqual((await list('stage=out')).orders.map((row) => row.status), ['Out for Delivery']);
  assert.deepEqual((await list('stage=processing')).orders.map((row) => row.status), ['Packed']);
  assert.equal((await list('stage=unconfirmed')).pagination.total, 3);
  assert.equal((await list('days=7')).pagination.total, 5);
  assert.equal((await list('days=30&stage=cancelled')).pagination.total, 0);
  assert.equal((await list('delivery=unassigned')).pagination.total, 3, 'confirmed, packed and on the road without a rider');
  assert.equal((await list('delivery=unassigned&stage=processing')).pagination.total, 1, 'the delivery filter and the tab both hold');
  assert.equal((await list('delivery=delivered')).pagination.total, 1);
  assert.equal((await list(`vendor=${seller}`)).pagination.total, 1);
  assert.equal((await list('payment=paid')).pagination.total, 1);
  for (const bad of ['stage=constructor', 'stage=lost', 'days=3', 'delivery=toString', 'delivery=lost', 'vendor=me']) await admin.get(`/api/admin/orders?${bad}`).expect(400);
});

test('search finds an order by number, customer, phone (however it is typed) or seller', async () => {
  const { orders } = await list('stage=cancelled');
  assert.equal((await list(`q=${encodeURIComponent(`#${orders[0]!.number}`)}`)).pagination.total, 1);
  assert.equal((await list('q=kofi')).pagination.total, 1);
  for (const typed of ['0241234567', '024 123 4567', '+233-24-123-4567', '1234567']) assert.equal((await list(`q=${encodeURIComponent(typed)}`)).pagination.total, 8, typed);
  assert.equal((await list('q=volta honey')).pagination.total, 1);
  assert.equal((await list('q=greenfarm')).pagination.total, 7);
  assert.equal((await list('q=volta&stage=pending&delivery=unassigned')).pagination.total, 0, 'the search and the delivery filter both hold');
  assert.equal((await list(`q=${encodeURIComponent('.*')}`)).pagination.total, 0, 'the text is never a pattern');
  assert.equal(phonePattern('Order 12345'), null);
  assert.equal(phonePattern('02412', true), null, 'part of a number is not a whole one');
});

test('several orders change at once under the same rules as one, and the refused ones say why', async () => {
  const before = (await Product.findById(mango))!.stock;
  const [first, second, done] = [await old('Order Placed', 1), await old('Order Placed', 1), await old('Delivered', 1)];
  const change = (ids: unknown, status: string) => admin.patch('/api/admin/orders/status').set(header).send({ ids, status });
  const answer = (await change([first._id, second._id, done._id, first._id], 'Confirmed').expect(200)).body;
  assert.deepEqual(answer.changed, [String(first._id), String(second._id)], 'an order chosen twice changes once');
  assert.deepEqual(answer.refused, [{ id: String(done._id), reason: "This order is already delivered and can't change" }]);
  assert.equal(await PlatformOperation.countDocuments({ action: 'order-status-changed', 'subject.id': String(first._id) }), 1, 'each is in the audit log');
  assert.equal(await Notification.countDocuments({ recipient: amaId, link: `/my-orders/${first._id}` }), 1, 'and its customer is told');
  assert.equal((await change([first._id], 'Confirmed').expect(200)).body.changed.length, 1, 'pressed twice: nothing more happens');
  assert.equal(await Notification.countDocuments({ recipient: amaId, link: `/my-orders/${first._id}` }), 1);

  await change([first._id, second._id], 'Cancelled').expect(200);
  assert.equal((await Product.findById(mango))!.stock, before + 2, 'cancelled goods go back on sale');
  assert.match((await change([first._id], 'Packed').expect(200)).body.refused[0].reason, /already cancelled/);
  assert.equal((await change([new mongoose.Types.ObjectId()], 'Packed').expect(200)).body.refused[0].reason, 'Order not found');
  for (const status of ['Delivered', 'Assigned', 'Nonsense']) await change([second._id], status).expect(400);
  for (const ids of [[], 'all', ['x'], Array.from({ length: 21 }, () => new mongoose.Types.ObjectId())]) await change(ids, 'Confirmed').expect(400);
});

test('an order for a customer who phones goes through the normal checkout', async () => {
  const find = async (contact: string) => (await admin.get(`/api/admin/orders/new/customer?contact=${encodeURIComponent(contact)}`).expect(200)).body.customers;
  const [customer] = await find('+233 24 123 4567');
  assert.equal(customer.fullName, 'Ama Owusu');
  assert.equal(customer.addresses[0]._id, amaAddress);
  assert.deepEqual(Object.keys(customer).sort(), ['_id', 'addresses', 'email', 'fullName', 'phone'], 'nothing else of the account');
  assert.equal((await find('AMA@example.com')).length, 1);
  assert.equal((await find('nobody@example.com')).length, 0);
  assert.equal(await PlatformOperation.countDocuments({ action: 'customer-viewed', 'subject.id': amaId }), 2, 'each look-up is recorded');
  for (const part of ['ama', '024', '']) await admin.get(`/api/admin/orders/new/customer?contact=${part}`).expect(400);

  await Order.updateMany({ status: 'Order Placed' }, { status: 'Confirmed' });
  await ama.post('/api/cart/items').set(header).send({ productId: mango, quantity: 1 });
  const basket = JSON.stringify((await Cart.findOne({ user: amaId }).lean())?.items ?? null);
  const items = [{ productId: mango, quantity: 2, price: 1 }];
  const { quote } = (await admin.post('/api/admin/orders/new/quote').set(header).send({ seller: 'greenfarm', items, region: 'Greater Accra' }).expect(200)).body;
  assert.equal(quote.subtotal, 40, 'the price is the server\'s');
  const stock = (await Product.findById(mango))!.stock;
  const order = { customer: amaId, seller: 'greenfarm', items, addressId: amaAddress, deliveryInstructions: 'Blue gate', expectedTotal: quote.total };
  const place = (body: object, key: string | null = randomBytes(12).toString('hex')) => {
    const sent = admin.post('/api/admin/orders').set(header);
    return (key ? sent.set('Idempotency-Key', key) : sent).send(body);
  };
  await place(order, null).expect(400);
  assert.equal((await place({ ...order, expectedTotal: 1 }).expect(409)).body.code, 'total_changed');
  const key = randomBytes(12).toString('hex');
  const placed = (await place(order, key).expect(201)).body.order;
  assert.equal((await place(order, key).expect(200)).body.order._id, placed._id, 'pressed twice: one order');
  await place({ ...order, deliveryInstructions: 'Other' }, key).expect(422);
  assert.equal(placed.status, 'Order Placed');
  assert.equal(placed.total, quote.total);
  assert.equal(placed.statusHistory[0].note, 'Order placed by GreenFarm for the customer');
  assert.equal(placed.deliveryOtp, undefined, 'staff never see the delivery code');
  assert.equal((await Product.findById(mango))!.stock, stock - 2);
  assert.equal(JSON.stringify((await Cart.findOne({ user: amaId }).lean())?.items ?? null), basket, "the customer's basket is left alone");
  assert.ok((await ama.get('/api/orders').expect(200)).body.orders.some((row: { _id: string }) => row._id === placed._id), 'the customer has it in My Orders');
  assert.equal(await PlatformOperation.countDocuments({ action: 'order-created', 'subject.id': placed._id }), 1);

  // Another seller's goods, to an address given on the phone.
  const { label: _label, ...spoken } = { ...home, addressLine1: '9 Ring Road' };
  const honeyQuote = (await admin.post('/api/admin/orders/new/quote').set(header).send({ seller: 'volta-honey', items: [{ productId: honey, quantity: 1 }], region: 'Greater Accra' }).expect(200)).body.quote;
  const { addressId: _saved, ...phoned } = { ...order, seller: 'volta-honey', items: [{ productId: honey, quantity: 1 }], expectedTotal: honeyQuote.total };
  await place({ ...phoned, address: spoken }).expect(400);
  const theirs = (await place({ ...phoned, address: { ...spoken, label: 'Phone order' } }).expect(201)).body.order;
  assert.equal(theirs.shippingAddress.addressLine1, '9 Ring Road');
  assert.equal(theirs.vendorSnapshot.name, 'Volta Honey House');
  assert.equal((await ama.get('/api/addresses').expect(200)).body.addresses.length, 1, 'the address is not saved to the account');
  assert.equal(await VendorActivity.countDocuments({ action: 'platform-order-created', targetOrderId: theirs._id }), 1);

  // The usual limits hold: goods of another seller, too many units, an account that is off, a fourth waiting order.
  await place({ ...order, items: [{ productId: honey, quantity: 1 }] }).expect(409);
  await place({ ...order, items: [{ productId: mango, quantity: 21 }] }).expect(400);
  await place({ ...order, customer: String(new mongoose.Types.ObjectId()) }).expect(404);
  await place(order).expect(201);
  assert.match((await place(order).expect(409)).body.message, /^This customer already has 3 orders waiting/);
});

test('each duty reaches only its own part', async () => {
  await staff(packer, 'packer@greenfarm.test', ['orders:read']);
  await staff(driver, 'driver@greenfarm.test', ['delivery:read', 'delivery:write']);
  await packer.get('/api/admin/orders/overview').expect(200);
  const seen = await list('stage=pending', packer);
  assert.ok(seen.orders.length && seen.orders.every((row) => row.statusOptions.length === 1), 'someone who only reads is offered no change');
  assert.ok((await list('stage=unconfirmed')).orders.every((row) => row.statusOptions.join() === 'Order Placed,Confirmed,Cancelled'));
  const change = { ids: [seen.orders[0]!._id], status: 'Confirmed' };
  for (const who of [packer, driver]) {
    await who.patch('/api/admin/orders/status').set(header).send(change).expect(403);
    await who.get('/api/admin/orders/new/customer?contact=ama@example.com').expect(403);
    await who.post('/api/admin/orders/new/quote').set(header).send({}).expect(403);
    await who.post('/api/admin/orders').set(header).send({}).expect(403);
  }
  await driver.get('/api/admin/orders/overview').expect(403);
  await ama.get('/api/admin/orders/overview').expect(401);
  assert.ok(riderId);
});
