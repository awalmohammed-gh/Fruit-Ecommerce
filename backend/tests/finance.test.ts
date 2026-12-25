/**
 * GreenFarm's percentage, tax, sellers' money, refunds and missing rider cash (services/finance.ts, commission.ts,
 * sellerEarnings.ts, refunds.ts; controllers/financeController.ts and sellerEarningsController.ts).
 * Covers: which percentage counts, with 0% as a real one; increases waiting for the promised notice; tax switched off and changed; sums fixed on the order; who may
 * change what, and what customers, riders and other sellers never see; money waiting, held, ready and paid once only;
 * payment details behind a password; refunds bit by bit and never more than was paid; the overview kept apart.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import { platformPermissions } from '../config/platformPermissions.js';
import CommissionRate from '../models/CommissionRate.js';
import FinanceSettings from '../models/FinanceSettings.js';
import Notification from '../models/Notification.js';
import Order from '../models/Order.js';
import PlatformOperation from '../models/PlatformOperation.js';
import Product from '../models/Product.js';
import Brand from '../models/Brand.js';
import BrandCampaign from '../models/BrandCampaign.js';
import ProductBoost from '../models/ProductBoost.js';
import StoreBoost from '../models/StoreBoost.js';
import RiderShortage from '../models/RiderShortage.js';
import SellerPayout from '../models/SellerPayout.js';
import Vendor from '../models/Vendor.js';
import VendorMembership from '../models/VendorMembership.js';
import { commissionOf, noticeDay, raises, rateFor, type RateRow, type RateSheet } from '../services/commission.js';
import { sellerBalances } from '../services/sellerEarnings.js';
import { refundSums } from '../services/refunds.js';
import type { OutgoingEmail } from '../services/smtp.js';
import { browser } from './agent.js';
import { becomePartner, header, paidCash, paidMomo, saveSettingsPage } from './partners.js';

const outbox: OutgoingEmail[] = [];
const adminLogin = { email: 'owner@greenfarm.test', password: 'Static-admin-pass' };
const app = createApp({
  jwtSecret: randomBytes(48).toString('hex'), authLimit: 1000, secureCookies: false, sameSite: 'lax', admin: adminLogin, origins: ['https://shop.greenfarm.test'],
  verifySignUps: false, email: { from: 'GreenFarm <orders@greenfarm.test>', transport: { name: 'memory', send: async (message: OutgoingEmail) => { outbox.push(message); } } }, marketplaceCheckout: true,
});
const admin = browser(app), ama = browser(app), yaw = browser(app), lakeOwner = browser(app), lakePacker = browser(app), hillOwner = browser(app);
type Agent = typeof admin;
/** Who buys in these tests. A customer can place only so many orders an hour, so the last test brings another one. */
let shopper = ama;
const password = 'Test-password-123';
const listing = { description: 'Fresh from the farm', image: 'https://example.com/item.png', unit: '1kg', category: 'fruits-vegetables' };
let database: MongoMemoryReplSet;
let lakeId: mongoose.Types.ObjectId, hillId: mongoose.Types.ObjectId;
let yam: string, avocado: string, honey: string, rice: string, pepper: string, addressId: string, yawId: string;
let small: string, large: string;
let globalReference = 100000;

const listed = async (vendorId: mongoose.Types.ObjectId, name: string, price: number, extra: object = {}) =>
  Product.create({ ...listing, vendorId, name, price, stock: 500, publicationStatus: 'published', moderationStatus: 'approved', ...extra });
async function member(agent: Agent, name: string, mail: string, vendorId: mongoose.Types.ObjectId, role: string) {
  const { user } = (await agent.post('/api/auth/register').set(header).send({ fullName: name, email: mail, password }).expect(201)).body;
  await VendorMembership.create({ vendorId, userId: user._id, role, status: 'active' });
  return user._id as string;
}
async function operator(mail: string, permissions: string[]) {
  const agent = browser(app), temporaryPassword = 'Temporary-pass-123';
  await admin.post('/api/admin/administrators').set(header).send({ fullName: 'Office Staff', email: mail, temporaryPassword, permissions }).expect(201);
  await agent.post('/api/auth/admin/login').set(header).send({ email: mail, password: temporaryPassword }).expect(200);
  await agent.patch('/api/admin/account/password').set(header).send({ currentPassword: temporaryPassword, newPassword: 'Permanent-pass-456', confirmPassword: 'Permanent-pass-456' }).expect(200);
  return agent;
}
const settings = { taxEnabled: true, taxRate: 10, riderShare: 0, commissionStartsAt: null as string | null, payoutsOpen: false, holdDays: 2 };
const saveSettings = (body: object, agent = admin) => saveSettingsPage(agent, 'finance/settings', body);
/** Saves a percentage as the page does, naming the version it was given; `body.version` pretends an older page. */
const saveRate = (path: string, body: object, agent = admin) => {
  const sent = CommissionRate.findById(path.replace('/', ':')).select('__v').lean().then((row) => agent.put(`/api/admin/finance/rates/${path}`).set(header).send({ version: row?.__v ?? null, ...body }));
  return Object.assign(sent, { expect: async (status: number) => { const response = await sent; assert.equal(response.status, status, JSON.stringify(response.body)); return response; } });
};
/** One place of a seller's percentages, as the product form gets it. */
const place = (rate: number | null, bands: object[] = []) => ({ rate, bands });
const quote = async (slug: string) => (await shopper.get(`/api/checkout/${slug}/quote?addressId=${addressId}`).expect(200)).body.quote;
/** The shopper buys from one seller; returns the saved order. */
async function buy(slug: string, ...lines: [product: string, quantity: number, variant?: string][]) {
  for (const [productId, quantity, variantId] of lines) await shopper.post('/api/cart').set(header).send({ productId, quantity, ...(variantId && { variantId }) }).expect(200);
  const { total } = await quote(slug);
  const sent = await shopper.post(`/api/checkout/${slug}/orders`).set(header).set('Idempotency-Key', `checkout-${randomBytes(8).toString('hex')}`).send({ addressId, deliveryInstructions: '', expectedTotal: total });
  assert.equal(sent.status, 201, JSON.stringify(sent.body));
  // Confirmed at once: a customer can have only three orders waiting.
  await admin.patch(`/api/admin/orders/${sent.body.order._id}/status`).set(header).send({ status: 'Confirmed' }).expect(200);
  return (await Order.findById(sent.body.order._id))!;
}
async function deliver(order: { _id: unknown }, paid: object = paidCash) {
  const { assignment } = (await admin.patch(`/api/admin/orders/${order._id}/partner`).set(header).send({ partnerId: yawId }).expect(200)).body.order;
  for (const status of ['Accepted', 'Picked Up', 'On The Way']) await yaw.patch(`/api/delivery/deliveries/${assignment}/status`).set(header).send({ status }).expect(200);
  const otp = (await shopper.get(`/api/orders/${order._id}`).expect(200)).body.order.deliveryOtp;
  const done = await yaw.post(`/api/delivery/deliveries/${assignment}/deliver`).set(header).send({ ...paid, otp });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  return done.body.delivery;
}
const handIn = (orders: unknown[], counted: number, reason = '') => admin.post(`/api/admin/delivery/cash/${yawId}/hand-in`).set(header).send({ orders: orders.map(String), counted, reason });
/** Pretends the customer paid `days` ago, so the waiting days are over. */
const paidAgo = (order: { _id: unknown }, days: number) => Order.updateOne({ _id: order._id }, { $set: { paidAt: new Date(Date.now() - days * 86_400_000) } });
const sellerMoney = async (id = lakeId, agent = admin) => (await agent.get(`/api/admin/finance/sellers/${id}`).expect(200)).body;
const earnings = async (agent = lakeOwner, slug = 'lake-farm') => (await agent.get(`/api/vendors/${slug}/earnings`).expect(200)).body;
const details = { method: 'mobile-money', network: 'mtn', number: '024 400 0222', name: 'Lake Farm Produce', password };
const saveDetails = (body: object, agent = lakeOwner) => agent.put('/api/vendors/lake-farm/payout-details').set(header).send(body);
async function pay() {
  const { next, details: to } = await sellerMoney();
  return admin.post(`/api/admin/finance/sellers/${lakeId}/payouts`).set(header).send({ expected: next.amount, detailsAt: to.changedAt });
}
const until = async (check: () => Promise<unknown>) => {
  for (const end = Date.now() + 5000; Date.now() < end; await new Promise((resolve) => setTimeout(resolve, 25))) if (await check()) return;
  assert.fail('It did not happen in time');
};

before(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('greenfarm_finance_test'));
  await admin.post('/api/auth/admin/login').set(header).send(adminLogin).expect(200);
  await admin.post('/api/categories').set(header).send({ name: 'Fruits & Vegetables', slug: 'fruits-vegetables' });
  yam = (await admin.post('/api/products').set(header).send({ ...listing, name: 'Yam', price: 100, stock: 500, isOrganic: false }).expect(201)).body.product._id;
  lakeId = (await Vendor.create({ name: 'Lake Farm Produce', slug: 'lake-farm', status: 'approved' }))._id;
  hillId = (await Vendor.create({ name: 'Hill Farm', slug: 'hill-farm', status: 'approved' }))._id;
  avocado = String((await listed(lakeId, 'Avocado', 20))._id);
  honey = String((await listed(lakeId, 'Honey', 33.33))._id);
  const sized = await listed(lakeId, 'Rice', 50, { variants: [
    { label: '5kg bag', price: 50, originalPrice: 50, stock: 250, sellingUnit: 'bag', packageQuantity: 5, measurementUnit: 'kg' },
    { label: '25kg bag', price: 200, originalPrice: 200, stock: 250, sellingUnit: 'bag', packageQuantity: 25, measurementUnit: 'kg' },
  ] });
  rice = String(sized._id);
  [small, large] = sized.variants!.map((option) => String(option._id)) as [string, string];
  pepper = String((await listed(hillId, 'Pepper', 10))._id);
  await ama.post('/api/auth/register').set(header).send({ fullName: 'Ama Owusu', email: 'ama@example.com', phone: '0241234567', password }).expect(201);
  addressId = (await ama.post('/api/addresses').set(header).send({ label: 'Home', fullName: 'Ama Owusu', phone: '0241234567', addressLine1: '4 Oxford Street', city: 'Accra', region: 'Greater Accra' }).expect(201)).body.addresses[0]._id;
  await member(lakeOwner, 'Esi Lake', 'esi@example.com', lakeId, 'owner');
  await member(lakePacker, 'Kojo Packer', 'kojo@example.com', lakeId, 'fulfilment');
  await member(hillOwner, 'Adwoa Hill', 'adwoa@example.com', hillId, 'owner');
  yawId = await becomePartner(admin, yaw, 'yaw@example.com', 'Yaw Rider');
});
after(async () => { await mongoose.disconnect(); await database?.stop(); });

test('the percentage: rounding to the pesewa, and which one counts', () => {
  assert.deepEqual([commissionOf(100, 8), commissionOf(33.33, 7.5), commissionOf(0.1, 5), commissionOf(19.99, 0), commissionOf(1.1, 50)], [8, 2.5, 0.01, 0, 0.55]);
  const place = (rate: number | null) => ({ rate, bands: [] });
  const sheet: RateSheet = { normal: place(10), categories: new Map([['rice', place(5)]]), products: new Map([['p1', { ...place(3), sizes: new Map([['s1', place(0)]]) }], ['p2', { ...place(null), sizes: new Map([['s9', place(1)]]) }], ['p3', { ...place(0), sizes: new Map() }]]) };
  const at = (product: string, size: string, category = 'rice') => rateFor(sheet, { _id: product, category }, size, 5000);
  assert.deepEqual(at('p1', 's1'), { rate: 0, from: 'size' }, '0% for a size is a percentage');
  assert.deepEqual(at('p1', 's2'), { rate: 3, from: 'product' });
  assert.deepEqual(at('p2', 's1'), { rate: 5, from: 'category' }, 'a product with only sizes set falls through');
  assert.deepEqual(at('p3', 's1'), { rate: 0, from: 'product' }, '0% for a product is a percentage');
  assert.deepEqual(at('p9', 's1', 'fish'), { rate: 10, from: 'normal' });
  assert.deepEqual(rateFor({ normal: place(null), categories: new Map(), products: new Map() }, { _id: 'p', category: 'x' }, 's', 5000), { rate: 0, from: 'none' });
});

test('refunds bit by bit give back exactly what one refund would', () => {
  const order = { items: [{ name: 'Honey', unit: 'jar', price: 33.33, quantity: 3, commission: 7.5 }, { name: 'Egg', unit: 'tray', price: 10.01, quantity: 1, commission: 0.75 }], subtotal: 110, tax: 11.01, deliveryFee: 23 };
  const whole = refundSums(order, [], [{ line: 0, quantity: 3 }, { line: 1, quantity: 1 }], true, 'seller');
  assert.deepEqual([whole.goods, whole.tax, whole.deliveryFee, whole.total, whole.commission], [110, 11.01, 23, 144.01, 8.25]);
  const past: ReturnType<typeof refundSums>[] = [];
  for (const pick of [{ line: 0, quantity: 1 }, { line: 1, quantity: 1 }, { line: 0, quantity: 1 }, { line: 0, quantity: 1 }]) past.push(refundSums(order, past, [pick], false, 'seller'));
  const sum = (key: 'goods' | 'tax' | 'commission') => Math.round(past.reduce((total, part) => total + part[key] * 100, 0)) / 100;
  assert.deepEqual([sum('goods'), sum('tax'), sum('commission')], [110, 11.01, 8.25]);
  assert.throws(() => refundSums(order, past, [{ line: 0, quantity: 1 }], false, 'seller'), /already refunded/);
  assert.throws(() => refundSums(order, [], [{ line: 0, quantity: 4 }], false, 'seller'), /Only 3 of Honey/);
  assert.throws(() => refundSums(order, [], [], false, 'seller'), /Choose what to refund/);
  assert.equal(refundSums(order, [], [{ line: 0, quantity: 3 }], false, 'greenfarm').commission, 0, 'GreenFarm pays: the seller keeps everything, so nothing is given back to them');
});

test('tax: only the Super Admin changes it, and it reaches the next quote but no placed order', async () => {
  assert.deepEqual((await admin.get('/api/admin/finance/settings').expect(200)).body.settings.taxRate, 10);
  const first = await buy('greenfarm', [yam, 1]);
  assert.deepEqual([first.subtotal, first.tax, first.taxRate, first.commission, first.riderShare], [100, 10, 10, 0, 0], 'nothing changes until an administrator changes it');
  const staff = await operator('finance@example.com', ['finance:read', 'finance:write']);
  assert.match((await saveSettings({ ...settings, taxEnabled: false }, staff).expect(403)).body.message, /super admin/);
  await saveRate('normal', { rate: 5 }, staff).expect(403);
  await staff.get('/api/admin/finance/overview').expect(200);
  const other = await operator('orders@example.com', ['orders:read', 'delivery:write']);
  for (const path of ['overview', 'settings', 'rates', 'sellers', `sellers/${lakeId}`, 'payouts', 'refunds']) await other.get(`/api/admin/finance/${path}`).expect(403);
  await request(app).get('/api/admin/finance/overview').expect(401);
  for (const bad of [{ taxRate: 51 }, { taxRate: -1 }, { taxRate: 1.234 }, { taxRate: '10' }, { riderShare: 101 }, { holdDays: 1.5 }, { taxEnabled: 'yes' }, { payoutsOpen: 1 }]) await saveSettings({ ...settings, ...bad }).expect(400);

  await saveSettings({ ...settings, taxEnabled: false, riderShare: 60 }).expect(200);
  assert.equal((await request(app).get('/api/orders/pricing').expect(200)).body.pricing.taxRate, 0);
  const untaxed = await buy('greenfarm', [yam, 1]);
  assert.deepEqual([untaxed.tax, untaxed.taxRate, untaxed.total, untaxed.riderShare], [0, 0, 123, 13.8], 'the rider gets 60% of the 23 cedi fee');
  await saveSettings({ ...settings, taxRate: 12.5, riderShare: 60 }).expect(200);
  await ama.post('/api/cart').set(header).send({ productId: yam, quantity: 1 }).expect(200);
  assert.equal((await quote('greenfarm')).tax, 12.5);
  await ama.delete('/api/cart').set(header);
  assert.equal((await Order.findById(first._id))!.tax, 10);
  const saved = (await saveSettings({ ...settings, riderShare: 60 }).expect(200)).body.settings;
  assert.deepEqual([saved.history.length, saved.updatedBy, saved.taxRate], [3, adminLogin.email, 10]);
  assert.equal((await saveSettings({ ...settings, riderShare: 60 }).expect(200)).body.message, 'Nothing changed');
  for (const order of [first, untaxed]) await deliver(order);
  await handIn([first._id, untaxed._id], first.total + untaxed.total).expect(201);
});

test('percentages wait for a start date that sellers are told about, then are fixed on each order', async () => {
  await saveRate('normal', { rate: 10 }).expect(200);
  await saveRate('category/fruits-vegetables', { rate: 8 }).expect(200);
  await saveRate(`product/${honey}`, { rate: 0 }).expect(200);
  await saveRate(`product/${rice}`, { rate: 5, sizes: [{ variant: large, rate: 2.5 }] }).expect(200);
  for (const [path, body] of [['normal', { rate: 51 }], ['normal', { rate: '5' }], ['normal', {}], ['category/nothing', { rate: 5 }], [`product/${yam}`, { rate: 5 }], [`product/${rice}`, { rate: 5, sizes: [{ variant: yam, rate: 1 }] }], ['other', { rate: 1 }]] as const)
    assert.ok([400, 404, 409].includes((await saveRate(path, body)).status), path);
  const early = await buy('lake-farm', [avocado, 1]);
  assert.deepEqual([early.commission, early.items[0]!.commissionRate], [0, 0], 'no start date: nothing is taken');
  assert.deepEqual((await lakeOwner.get('/api/vendors/lake-farm/commission').expect(200)).body.on, false);

  const soon = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10), later = new Date(Date.now() + 8 * 86_400_000).toISOString().slice(0, 10);
  assert.match((await saveSettings({ ...settings, riderShare: 60, commissionStartsAt: soon }).expect(400)).body.message, /7 days/);
  await saveSettings({ ...settings, riderShare: 60, commissionStartsAt: '2027-02-31' }).expect(400);
  outbox.length = 0;
  const planned = (await saveSettings({ ...settings, riderShare: 60, commissionStartsAt: later }).expect(200)).body.settings;
  assert.deepEqual([planned.commissionOn, planned.commissionStartsAt.slice(0, 10)], [false, later]);
  await until(async () => (await Notification.countDocuments({ type: 'vendor-money', title: /will keep a percentage/ })) === 2);
  const notices = (await lakeOwner.get('/api/vendors/lake-farm/notifications').expect(200)).body.notifications;
  assert.match(notices[0].message, /GreenFarm keeps a percentage/);
  assert.equal((await lakePacker.get('/api/vendors/lake-farm/notifications').expect(200)).body.notifications.some((row: { type: string }) => row.type === 'vendor-money'), false, 'money notices are for members who may see earnings');
  const info = (await lakeOwner.get(`/api/vendors/lake-farm/commission?product=${rice}`).expect(200)).body;
  assert.deepEqual([info.on, info.normal, info.categories, info.product], [false, place(10), { 'fruits-vegetables': place(8) }, { ...place(5), sizes: { [large]: place(2.5) } }]);
  assert.equal((await hillOwner.get(`/api/vendors/hill-farm/commission?product=${rice}`).expect(200)).body.product, null, "another seller's percentage isn't shown");
  assert.equal((await buy('lake-farm', [avocado, 1])).commission, 0, 'still nothing before the day');

  // The day comes.
  await FinanceSettings.updateOne({ _id: 'finance' }, { $set: { commissionStartsAt: new Date(Date.now() - 1000) } });
  const order = await buy('lake-farm', [avocado, 3], [honey, 1], [rice, 1, small], [rice, 1, large]);
  const lines = Object.fromEntries(order.items.map((item) => [`${item.name} ${item.unit}`, [item.commissionRate, item.commission]]));
  assert.deepEqual(lines, { 'Avocado 1kg': [8, 4.8], 'Honey 1kg': [0, 0], 'Rice 5kg bag': [5, 2.5], 'Rice 25kg bag': [2.5, 5] });
  assert.deepEqual([order.commission, order.subtotal, order.total], [12.3, 343.33, 377.66], "the customer's price is the listed price, with delivery free over 250");
  assert.equal((await buy('greenfarm', [yam, 1])).commission, 0, "GreenFarm's own goods have none");
  await saveRate('category/fruits-vegetables', { rate: 20 }).expect(200);
  await Order.updateOne({ _id: order._id }, { $set: { commission: 0, 'items.0.commission': 0 } });
  assert.equal((await Order.findById(order._id))!.commission, 12.3, 'a placed order never changes');
  await saveRate('category/fruits-vegetables', { rate: 8 }).expect(200);

  // Who sees it.
  for (const body of [(await ama.get(`/api/orders/${order._id}`).expect(200)).body, (await ama.get('/api/orders').expect(200)).body, (await admin.get(`/api/admin/orders/${order._id}`).expect(200)).body])
    assert.equal(/commission|riderShare|payout/.test(JSON.stringify(body)), false, "the percentage is never in an order's public data");
  const seen = (await lakeOwner.get(`/api/vendors/lake-farm/history/${order._id}`).expect(200)).body.order;
  assert.deepEqual(seen.earnings, { commission: 12.3, refunds: 0, receive: 331.03 });
  const packer = (await lakePacker.get(`/api/vendors/lake-farm/history/${order._id}`).expect(200)).body.order;
  assert.equal('earnings' in packer || 'commissionRate' in packer.items[0], false);
  const rates = (await admin.get('/api/admin/finance/rates').expect(200)).body;
  assert.deepEqual([rates.normal.rate, rates.on, rates.categories.find((row: { slug: string }) => row.slug === 'fruits-vegetables')?.rate], [10, true, 8]);
  const own = (await admin.get('/api/admin/finance/rates/products?own=products').expect(200)).body.products;
  assert.deepEqual(own.map((row: { name: string }) => row.name), ['Honey', 'Rice']);
  assert.deepEqual(own[1].sizes.map((size: { now: object }) => size.now), [{ rate: 5, from: 'product' }, { rate: 2.5, from: 'size' }]);
  assert.equal((await saveRate(`product/${honey}`, { rate: null }).expect(200)).body.message.startsWith('Honey: percentage removed. It starts on '), true, "0% taken away leaves the category's 8%, which is more");
  await saveRate(`product/${honey}`, { rate: 0 }).expect(200);
});

test('an increase waits for the notice sellers were promised; a decrease counts at once', async () => {
  // The rule itself.
  const now = new Date('2027-03-10T15:00:00Z'), soon = new Date('2027-03-13T00:00:00Z'), [p, s1, s2] = ['p1', 's1', 's2'];
  assert.equal(noticeDay(now).toISOString(), '2027-03-18T00:00:00.000Z', 'seven whole days, then the next midnight');
  const row = (scope: 'normal' | 'category' | 'product', rate: number | null, extra: object = {}) =>
    ({ _id: scope === 'normal' ? 'normal' : scope === 'category' ? 'category:rice' : 'product:p1', scope, category: 'rice', product: p, rate, sizes: [], ...extra }) as unknown as RateRow;
  const more = (rows: RateRow[], target: RateRow, rate: number | null, sizes: { variant: string; rate: number }[] = []) => raises(rows, target, { rate, sizes }, { _id: p, category: 'rice' }, [s1, s2], now);
  const normal = row('normal', 10), category = row('category', 5), product = row('product', 3);
  assert.deepEqual([more([normal], normal, 11), more([normal], normal, 10), more([normal], normal, 0), more([normal], normal, null)], [true, false, false, false]);
  assert.deepEqual([more([], normal, 0), more([], normal, 0.5)], [false, true], 'the first percentage is an increase from nothing');
  assert.deepEqual([more([normal, category], category, null), more([normal, category], category, 4)], [true, false], 'without its own 5% the category pays the normal 10%');
  assert.deepEqual([more([normal, category, product], product, null), more([normal, category, product], product, 3, [{ variant: s2, rate: 4 }]), more([normal, category, product], product, 3, [{ variant: s2, rate: 1 }])], [true, true, false]);
  const rising = row('normal', 10, { next: { rate: 20, sizes: [], from: soon } });
  assert.equal(more([rising, row('category', 12)], row('category', 12), null), true, 'lower today, but 20% in three days');
  assert.equal(more([rising], rising, 10), false, 'calling off a planned increase is not one');

  const category8 = () => admin.get('/api/admin/finance/rates').expect(200).then(({ body }) => ({ ...body.categories.find((entry: { slug: string }) => entry.slug === 'fruits-vegetables'), raisesFrom: body.raisesFrom }));
  const told = (title: RegExp) => Notification.countDocuments({ vendorId: lakeId, type: 'vendor-money', title });
  const before = await told(/will change/);
  assert.match((await saveRate('category/fruits-vegetables', { rate: 12 }).expect(200)).body.message, /saved\. It starts on .+, because sellers get 7 days' notice/);
  const shown = await category8();
  assert.deepEqual([shown.rate, shown.next.rate, shown.next.from, shown.history[0].from], [8, 12, shown.raisesFrom, shown.raisesFrom]);
  assert.ok(new Date(shown.next.from).getTime() - Date.now() >= 7 * 86_400_000);
  assert.equal((await saveRate('category/fruits-vegetables', { rate: 12 }).expect(200)).body.message, 'Nothing changed');
  await until(async () => (await told(/will change/)) === before + 1);
  const charged = async () => (await buy('lake-farm', [avocado, 1])).items[0]!.commissionRate;
  assert.equal(await charged(), 8, 'the old percentage until the day');
  // If the percentage itself starts later than that, the seller is told what counts on its first day.
  const { commissionStartsAt } = (await FinanceSettings.findById('finance').lean())!;
  await FinanceSettings.updateOne({ _id: 'finance' }, { $set: { commissionStartsAt: new Date(new Date(shown.next.from).getTime() + 86_400_000) } });
  const early = (await lakeOwner.get('/api/vendors/lake-farm/commission').expect(200)).body;
  assert.deepEqual([early.on, early.categories, early.upcoming], [false, { 'fruits-vegetables': place(12) }, []]);
  await FinanceSettings.updateOne({ _id: 'finance' }, { $set: { commissionStartsAt } });
  const info = (await lakeOwner.get(`/api/vendors/lake-farm/commission?product=${rice}`).expect(200)).body;
  assert.deepEqual([info.categories, info.upcoming.length, info.upcoming[0].categories, info.upcoming[0].product], [{ 'fruits-vegetables': place(8) }, 1, { 'fruits-vegetables': place(12) }, { ...place(5), sizes: { [large]: place(2.5) } }]);

  // The day comes without anything having to run.
  await CommissionRate.updateOne({ _id: 'category:fruits-vegetables' }, { $set: { 'next.from': new Date(Date.now() - 1000) } });
  assert.equal(await charged(), 12);
  assert.deepEqual([(await category8()).rate, (await category8()).next], [12, null]);
  assert.equal((await saveRate('category/fruits-vegetables', { rate: 12 }).expect(200)).body.message, 'Nothing changed');
  await saveRate('category/fruits-vegetables', { rate: 15 }).expect(200);
  assert.doesNotMatch((await saveRate('category/fruits-vegetables', { rate: 8 }).expect(200)).body.message, /starts on/);
  assert.deepEqual([await charged(), (await category8()).next], [8, null], 'a decrease counts at once and calls off the planned increase');
  await Order.updateMany({ vendorId: lakeId, status: 'Confirmed' }, { $set: { status: 'Cancelled' } });
});

test('price ranges: the price of one unit decides, and the order remembers which rule it was', async () => {
  const saved = await CommissionRate.find().lean();
  // Rice 5kg costs GH₵50 and 25kg GH₵200, avocado GH₵20, pepper (another seller) GH₵10.
  await CommissionRate.updateOne({ _id: 'category:fruits-vegetables' }, { $set: { bands: [{ from: 0, below: 1500, rate: 1 }, { from: 2000, below: 5000, rate: 4 }] } });
  await CommissionRate.updateOne({ _id: `product:${rice}` }, { $set: { rate: null, bands: [{ from: 5000, below: 20000, rate: 6 }], sizes: [{ variant: large, bands: [{ from: 20000, below: null, rate: 0 }] }] } }, { runValidators: true });
  const form = (await lakeOwner.get(`/api/vendors/lake-farm/commission?product=${rice}`).expect(200)).body;
  assert.deepEqual(form.categories['fruits-vegetables'].bands, [{ from: 0, below: 1500, rate: 1 }, { from: 2000, below: 5000, rate: 4 }], 'the seller sees the ranges before choosing a price');
  assert.deepEqual(form.product, { ...place(null, [{ from: 5000, below: 20000, rate: 6 }]), sizes: { [large]: place(null, [{ from: 20000, below: null, rate: 0 }]) } });
  assert.equal((await hillOwner.get(`/api/vendors/hill-farm/commission?product=${rice}`).expect(200)).body.product, null);
  const order = await buy('lake-farm', [avocado, 3], [rice, 2, small], [rice, 1, large]);
  const lines = Object.fromEntries(order.toObject().items.map((item) => [`${item.name} ${item.unit}`, [item.commissionRate, item.commission, item.commissionRule]]));
  const category = 'fruits-vegetables';
  assert.deepEqual(lines, {
    'Avocado 1kg': [4, 2.4, { from: 'category', category, band: { from: 2000, below: 5000 } }],
    'Rice 5kg bag': [6, 6, { from: 'product', category, band: { from: 5000, below: 20000 } }],
    'Rice 25kg bag': [0, 0, { from: 'size', category, band: { from: 20000, below: null } }],
  }, 'three avocados cost GH₵60 together, but one costs GH₵20: the quantity never changes the range');
  assert.deepEqual([order.commission, order.subtotal], [8.4, 360]);
  const other = await buy('hill-farm', [pepper, 1]);
  assert.deepEqual([other.items[0]!.commissionRate, other.commission], [1, 0.1], "the other seller's order is worked out on its own");
  // Later changes to the ranges, or to the order itself, leave the order as it was placed.
  await CommissionRate.updateOne({ _id: 'category:fruits-vegetables' }, { $set: { bands: [{ from: 0, below: null, rate: 50 }] } });
  await Order.updateOne({ _id: order._id }, { $set: { 'items.0.commissionRule': { from: 'none' }, 'items.1.commissionRule.band.from': 1 } });
  assert.deepEqual((await Order.findById(order._id))!.toObject().items.map((item) => item.commissionRule), order.toObject().items.map((item) => item.commissionRule));

  for (const body of [(await ama.get(`/api/orders/${order._id}`).expect(200)).body, (await admin.get(`/api/admin/orders/${order._id}`).expect(200)).body, (await lakePacker.get(`/api/vendors/lake-farm/history/${order._id}`).expect(200)).body])
    assert.equal(/commission/.test(JSON.stringify(body)), false, 'customers and packers never see the rule');
  assert.equal(/commissionRule/.test(JSON.stringify((await lakeOwner.get(`/api/vendors/lake-farm/history/${order._id}`).expect(200)).body)), false);

  await assert.rejects(CommissionRate.updateOne({ _id: 'normal' }, { $set: { bands: [{ from: 0, below: 5000, rate: 2 }, { from: 4000, below: null, rate: 3 }] } }, { runValidators: true }), /overlap/);
  for (const row of saved) await CommissionRate.replaceOne({ _id: row._id }, row);
  await Order.updateMany({ _id: { $in: [order._id, other._id] } }, { $set: { status: 'Cancelled' } });
});

test('the Super Admin saves price ranges, with notice, a reason and a history', async () => {
  const before = await CommissionRate.find().lean(), path = 'category/fruits-vegetables', key = 'category:fruits-vegetables';
  const range = (from: number, below: number | null, rate: number) => ({ from: from * 100, below: below === null ? null : below * 100, rate });
  const shown = async () => (await admin.get('/api/admin/finance/rates').expect(200)).body.categories.find((entry: { slug: string }) => entry.slug === 'fruits-vegetables');
  const told = (message: RegExp) => Notification.countDocuments({ vendorId: lakeId, type: 'vendor-money', message });
  const bought = async () => { const order = await buy('lake-farm', [avocado, 1]); await Order.updateOne({ _id: order._id }, { $set: { status: 'Cancelled' } }); return order.items[0]!; };
  const charged = async () => (await bought()).commissionRate;

  // Less in one range and the same elsewhere counts at once. It is 8% now, and avocado costs GH₵20.
  const cheaper = [range(0, 50, 2), range(50, 150, 4)];
  assert.equal((await saveRate(path, { rate: 8, bands: cheaper, reason: 'Help small sales' }).expect(200)).body.message, 'Fruits & Vegetables: percentage saved');
  assert.equal(await charged(), 2);
  const first = await shown();
  assert.deepEqual([first.rate, first.bands, first.next, first.history[0].bands, first.history[0].reason, first.history[0].by], [8, cheaper, null, cheaper, 'Help small sales', adminLogin.email]);
  const logged = await PlatformOperation.findOne({ action: 'commission-rate-saved' }).sort({ createdAt: -1, _id: -1 }).lean();
  assert.deepEqual([logged!.status, logged!.reason], ['8%, 2 ranges', 'Help small sales']);
  await until(() => told(/on Fruits & Vegetables\. The percentage depends on the price of one unit: GH₵0\.00 to below GH₵50\.00: 2%; GH₵50\.00 to below GH₵150\.00: 4%\. Other prices: 8%\. It counts for new orders/));
  assert.equal((await saveRate(path, { rate: 8, bands: cheaper }).expect(200)).body.message, 'Nothing changed');

  // More in any range waits, even one no product is in today.
  const dearer = [...cheaper, range(500, null, 9)];
  assert.match((await saveRate(path, { rate: 8, bands: dearer }).expect(200)).body.message, /It starts on .+ 7 days' notice/);
  const waiting = await shown();
  assert.deepEqual([waiting.bands, waiting.next.bands, waiting.next.from], [cheaper, dearer, waiting.history[0].from]);
  await until(() => told(/^From .+ GreenFarm changes its percentage on Fruits & Vegetables\. .+GH₵500\.00 and above: 9%/));
  assert.equal(await charged(), 2);

  // An older page, one that names no version, and two saves at once.
  for (const version of [first.version, null, undefined, String(waiting.version)])
    assert.match((await saveRate(path, { rate: 1, version }).expect(409)).body.message, /Someone else changed this/);
  const both = await Promise.all([saveRate(path, { rate: 7, version: waiting.version }), saveRate(path, { rate: 6, version: waiting.version })]);
  assert.deepEqual(both.map((response) => response.status).sort(), [200, 409], 'one of two saves at the same moment');
  assert.deepEqual([(await shown()).bands.length, (await shown()).next?.bands.length], [2, 0], 'without its cheaper ranges it costs more, so taking them away waits');

  // The planned rule's day passes and another is planned: ranges from before it must not come back.
  await CommissionRate.updateOne({ _id: key }, { $set: { 'next.from': new Date(Date.now() - 1000) } });
  const flat = await charged();
  assert.ok(flat === 6 || flat === 7);
  await saveRate(path, { rate: 20, bands: [range(0, 10, 0)] }).expect(200);
  const ordered = await bought(), next = (await shown()).next;
  assert.deepEqual([(await shown()).rate, (await shown()).bands, next.rate, ordered.commissionRate], [flat, [], 20, flat]);

  // A size with only ranges, and the product's own. A gap in them would let the category's higher percentage in, and wait.
  assert.match((await saveRate(`product/${rice}`, { rate: null, sizes: [{ variant: large, rate: null, bands: [range(200, null, 0)] }, { variant: small, rate: 1.5 }] }).expect(200)).body.message, /starts on/);
  const rules = { rate: null, bands: [range(0, 100, 1)], sizes: [{ variant: large, rate: null, bands: [range(0, 200, 1), range(200, null, 0)] }, { variant: small, rate: 1.5 }] };
  await saveRate(`product/${rice}`, rules).expect(200);
  assert.equal((await saveRate(`product/${rice}`, { ...rules, sizes: [...rules.sizes].reverse() }).expect(200)).body.message, 'Nothing changed', 'the order of the sizes means nothing');
  const { products } = (await admin.get('/api/admin/finance/rates/products?search=rice').expect(200)).body;
  assert.deepEqual([products[0].rate, products[0].bands, products[0].sizes.map((size: { own: number | null; now: object }) => [size.own, size.now])],
    [null, rules.bands, [[1.5, { rate: 1.5, from: 'size' }], [null, { rate: 0, from: 'size', band: range(200, null, 0) }]]]);

  // The test on a real product says what checkout would charge, and which places were asked.
  const tried = async (query: string, status = 200, product = rice) => (await admin.get(`/api/admin/finance/rates/test?product=${product}&${query}`).expect(status)).body;
  const same = await tried(`size=${ordered.variant}`, 200, avocado);
  assert.deepEqual([same.price, same.now.rate, same.now.commission], [ordered.price, ordered.commissionRate, ordered.commission], 'the same as the real order');
  assert.deepEqual(same.later.map((entry: { starts: string; rate: number }) => [entry.starts, entry.rate]), [[next.from, 20]]);
  const dear = await tried(`size=${large}&price=250.5&quantity=3`);
  assert.deepEqual([dear.total, dear.now], [751.5, { rate: 0, from: 'size', band: range(200, null, 0), commission: 0, receive: 751.5 }]);
  const cheap = await tried(`size=${small}&price=33.33&quantity=3`);
  assert.deepEqual([cheap.now.commission, cheap.now.receive, cheap.steps.map((step: { from: string; says: { rate: number } | null }) => [step.from, step.says?.rate ?? null])],
    [1.5, 98.49, [['size', 1.5], ['product', 1], ['category', flat], ['normal', cheap.steps[3].says?.rate ?? null]]]);
  assert.deepEqual([cheap.later, dear.later], [[], []], "the category's planned 20% doesn't reach sizes with their own");
  for (const query of ['size=x', '']) await tried(query, 404);
  for (const query of ['price=-1', 'price=1.234', 'price=abc', 'price=', 'quantity=0', 'quantity=1.5']) await tried(`size=${small}&${query}`, 400);
  for (const agent of [ama, lakeOwner]) assert.ok([401, 403].includes((await agent.get(`/api/admin/finance/rates/test?product=${rice}&size=${small}`)).status));

  // The page's counts and lists, and the history of every rule together.
  const { own } = (await admin.get('/api/admin/finance/rates').expect(200)).body;
  assert.deepEqual(own, { products: 2, sizes: 2 });
  for (const [kind, names] of [['products', ['Honey', 'Rice']], ['sizes', ['Rice']]] as const)
    assert.deepEqual((await admin.get(`/api/admin/finance/rates/products?own=${kind}`).expect(200)).body.products.map((product: { name: string }) => product.name), names);
  const log = (await admin.get('/api/admin/finance/rates/history').expect(200)).body;
  assert.deepEqual([log.changes[0].name, log.changes[0].scope, log.changes[0].entry.sizes.length, log.changes[0].sizes.map((size: { _id: string }) => size._id)], ['Rice', 'product', 2, [small, large]]);
  const mine = log.changes.filter((change: { scope: string }) => change.scope === 'category');
  const times = log.changes.map((change: { entry: { at: string } }) => change.entry.at);
  assert.deepEqual(times, [...times].sort().reverse(), 'newest first');
  assert.deepEqual(mine[0].before, mine[1].entry, 'each says what was there before');
  assert.equal(mine.find((change: { entry: { reason?: string } }) => change.entry.reason === 'Help small sales').entry.by, adminLogin.email);
  for (const agent of [ama, lakeOwner]) assert.ok([401, 403].includes((await agent.get('/api/admin/finance/rates/history')).status));

  // Refused in plain words, and nothing is saved.
  const version = (await shown()).version;
  for (const [body, message] of [
    [{ rate: 5, bands: [range(50, 150, 4), range(100, 200, 6)] }, /overlap: GH₵50\.00 to below GH₵150\.00, and GH₵100\.00 to below GH₵200\.00/], [{ rate: 5, bands: [range(50, 20, 4)] }, /higher than its start/],
    [{ rate: 5, bands: [range(-1, 20, 4)] }, /Enter prices/], [{ rate: 5, bands: [{ from: '0', below: 100, rate: 1 }] }, /Enter prices/], [{ rate: 5, bands: [{ from: { $gt: 0 }, rate: 1 }] }, /Enter prices/],
    [{ rate: 5, bands: [range(0, 20, 51)] }, /from 0 to 50%/], [{ rate: 5, bands: [{ from: 0, below: 100 }] }, /from 0 to 50%/], [{ rate: 5, bands: 'all' }, /price ranges again/], [{ bands: cheaper }, /from 0 to 50%/],
  ] as const) assert.match((await saveRate(path, body).expect(400)).body.message, message);
  for (const [sizes, message] of [
    [[{ variant: large, rate: null }], /percentage or price ranges for 25kg bag/], [[{ variant: small, rate: 1 }, { variant: small, rate: 2 }], /each size once/], [[{ variant: large, rate: null, bands: [range(9, 9, 1)] }], /^25kg bag: The end/],
  ] as const) assert.match((await saveRate(`product/${rice}`, { rate: 5, sizes }).expect(400)).body.message, message);
  assert.equal((await shown()).version, version);

  // Only the Super Admin, whatever else someone may do.
  const accountant = await operator('ranges@greenfarm.test', ['finance:read', 'finance:write']);
  for (const agent of [accountant, lakeOwner, ama, browser(app)]) assert.ok([401, 403].includes((await saveRate(path, { rate: 0 }, agent)).status));
  assert.equal((await accountant.get('/api/admin/finance/rates').expect(200)).body.categories.length > 0, true, 'finance staff can look');
  assert.equal((await shown()).version, version);
  await CommissionRate.deleteMany({});
  await CommissionRate.insertMany(before);
});

test("a seller's money waits for the cash, then for the waiting days, and is paid once", async () => {
  const start = await sellerMoney();
  assert.equal(start.balance.available, 0);
  const cash = await buy('lake-farm', [avocado, 2]); // 40, GreenFarm 3.2
  const momo = await buy('lake-farm', [avocado, 1]); // 20, GreenFarm 1.6
  await saveSettingsPage(admin, 'delivery/payment-settings', { cashLimit: 5000, momoNetwork: 'mtn', momoNumber: '0244000111', momoName: 'GreenFarm Ltd' }).expect(200);
  await deliver(cash);
  await deliver(momo, paidMomo('MM99887766'));
  assert.deepEqual((await sellerMoney()).balance.waiting, { orders: 2, amount: 55.2 }, 'GreenFarm has neither yet');
  // Cash short by 5: the seller still gets everything, and the rider owes GreenFarm.
  await handIn([cash._id], cash.total - 5, 'Said he lost a note').expect(201);
  await admin.patch(`/api/admin/delivery/mobile-money/${momo._id}`).set(header).send({ result: 'confirmed', note: '' }).expect(200);
  assert.deepEqual((await sellerMoney()).balance.holding, { orders: 2, amount: 55.2 });
  await paidAgo(cash, 3); await paidAgo(momo, 3);
  const ready = await sellerMoney();
  assert.deepEqual([ready.balance.ready, ready.next.amount, ready.details], [{ orders: 2, amount: 55.2 }, 55.2, null]);
  // Promised within 7 days of being ready. The waiting days ended yesterday, but GreenFarm got the money only now.
  assert.ok(Math.abs(new Date(ready.balance.payBy).getTime() - Date.now() - 7 * 86_400_000) < 60_000, ready.balance.payBy);
  const inDays = async (days: number) => (await sellerBalances(lakeId, new Date(Date.now() + days * 86_400_000))).get(String(lakeId))!.late;
  assert.deepEqual([ready.balance.late, await inDays(6.9), await inDays(7.1)], [false, false, true]);

  // Closed: the seller sees what was earned, without promises.
  const closed = await earnings();
  assert.deepEqual([closed.open, closed.balance, closed.totals], [false, null, { orders: 2, sales: 60, commission: 4.8, earned: 55.2 }]);
  await lakePacker.get('/api/vendors/lake-farm/earnings').expect(403);
  await hillOwner.get('/api/vendors/lake-farm/earnings').expect(404);

  // Where the money goes: the owner's password, and never shown back in full.
  await saveDetails(details, lakePacker).expect(403);
  assert.match((await saveDetails({ ...details, password: 'Wrong-password-1' }).expect(400)).body.message, /password/);
  for (const bad of [{ number: '12345' }, { network: 'other' }, { method: 'card' }, { name: '' }, { method: 'bank', bank: 'GCB', number: 'abc' }]) await saveDetails({ ...details, ...bad }).expect(400);
  const shown = (await saveDetails(details).expect(200)).body.details;
  assert.deepEqual([shown.provider, shown.number], ['MTN MoMo', '•••• 222']);
  assert.equal(JSON.stringify(await earnings()).includes('0244000222'), false);
  assert.equal((await sellerMoney()).details.number, '0244000222', 'staff who pay see it');
  const reader = await operator('reader@example.com', ['finance:read']);
  assert.equal((await sellerMoney(lakeId, reader)).details.number, '•••• 222', 'staff who only look do not');

  assert.match((await pay().then((sent) => sent)).body.message, /isn't open yet/);
  const { commissionStartsAt } = (await admin.get('/api/admin/finance/settings').expect(200)).body.settings;
  await saveSettings({ ...settings, riderShare: 60, commissionStartsAt: commissionStartsAt.slice(0, 10), payoutsOpen: true }).expect(200);
  const { next, details: to } = await sellerMoney();
  const start1 = (expected: number, detailsAt = to.changedAt, agent = admin) => agent.post(`/api/admin/finance/sellers/${lakeId}/payouts`).set(header).send({ expected, detailsAt });
  await start1(next.amount, to.changedAt, reader).expect(403);
  await start1(next.amount - 1).expect(409);
  await start1(next.amount, new Date(0).toISOString()).expect(409);
  // Two staff press Pay at the same moment.
  const both = await Promise.all([start1(next.amount), start1(next.amount)]);
  assert.deepEqual(both.map((sent) => sent.status).sort(), [201, 409], JSON.stringify(both.map((sent) => sent.body)));
  const { payout } = both.find((sent) => sent.status === 201)!.body;
  assert.deepEqual([payout.amount, payout.to.number, payout.orders.length, payout.status], [55.2, '0244000222', 2, 'sending']);
  assert.equal((await sellerMoney()).balance.available, 0);

  // Not sent after all: everything is ready again, for a new payment.
  await admin.post(`/api/admin/finance/payouts/${payout._id}/cancel`).set(header).send({ reason: '' }).expect(400);
  await admin.post(`/api/admin/finance/payouts/${payout._id}/cancel`).set(header).send({ reason: 'Network was down' }).expect(200);
  await admin.post(`/api/admin/finance/payouts/${payout._id}/paid`).set(header).send({ reference: 'TX12345678' }).expect(409);
  assert.equal((await sellerMoney()).next.amount, 55.2);
  const again = (await pay()).body.payout;
  const finish = (reference: string) => admin.post(`/api/admin/finance/payouts/${again._id}/paid`).set(header).send({ reference });
  await finish('no').expect(400);
  await finish('tx 1234 5678').expect(200);
  await finish('TX12345678').expect(200); // a second tap
  await finish('TX00000000').expect(409);
  await admin.post(`/api/admin/finance/payouts/${again._id}/cancel`).set(header).send({ reason: 'Mistake' }).expect(409);
  assert.match((await pay()).body.message, /nothing to pay/);
  assert.equal(await Order.countDocuments({ payout: again._id }), 2);
  await until(async () => (await Notification.countDocuments({ vendorId: lakeId, title: 'GreenFarm paid you' })) === 1);
  const paid = await earnings();
  assert.deepEqual([paid.open, paid.payouts.length, paid.payouts[0].reference, paid.payouts[0].to], [true, 1, 'TX12345678', 'MTN MoMo •••• 222'], 'a cancelled payment is not shown to the seller');
  assert.equal(JSON.stringify(paid).includes(adminLogin.email), false);
  assert.equal((await earnings(hillOwner, 'hill-farm')).totals.orders, 0);

  // The same reference can't stand for another payment.
  const third = await buy('lake-farm', [avocado, 1]);
  await deliver(third); await handIn([third._id], third.total).expect(201); await paidAgo(third, 3);
  const next3 = (await pay()).body.payout;
  assert.match((await admin.post(`/api/admin/finance/payouts/${next3._id}/paid`).set(header).send({ reference: 'TX12345678' }).expect(409)).body.message, /already on another/);
  await admin.post(`/api/admin/finance/payouts/${next3._id}/paid`).set(header).send({ reference: 'TX87654321' }).expect(200);
  assert.equal(await SellerPayout.countDocuments({ status: 'paid' }), 2);
  assert.ok(await PlatformOperation.exists({ action: 'seller-payout-paid', actorEmail: adminLogin.email }));
});

test('a refund takes the goods from the seller, gives tax back, and never exceeds what was paid', async () => {
  const order = await buy('lake-farm', [avocado, 2], [honey, 1]); // 40 at 8% and 33.33 at 0%
  const asked = (picks: object[], extra: object = {}) => ({ order: String(order._id), items: picks, deliveryFee: false, paidBy: 'seller', ...extra });
  const sums = async (picks: object[], extra: object = {}) => (await admin.post('/api/admin/finance/refunds/sums').set(header).send(asked(picks, extra)).expect(200)).body.sums;
  const refund = (body: object, refunded = 0) => admin.post('/api/admin/finance/refunds').set(header).send({ method: 'cash', reason: 'Two were bad', refunded, ...body });
  assert.match((await refund({ ...asked([{ line: 0, quantity: 1 }]), expected: 22 }).expect(409)).body.message, /delivered and paid/);
  await deliver(order);
  await handIn([order._id], order.total).expect(201);
  const view = (await admin.get(`/api/admin/finance/refunds/order/%23${order.number}`).expect(200)).body;
  assert.deepEqual([view.order.seller, view.problem, view.lines[0].left], ['Lake Farm Produce', null, 2]);

  const one = await sums([{ line: 0, quantity: 1 }]);
  assert.deepEqual(one, { items: [{ line: 0, name: 'Avocado', unit: '1kg', quantity: 1, amount: 20, commission: 1.6 }], goods: 20, tax: 2, deliveryFee: 0, total: 22, commission: 1.6 });
  await refund({ ...asked([{ line: 0, quantity: 1 }]), expected: 20 }).expect(409);
  await refund({ ...asked([{ line: 0, quantity: 1 }]), expected: 22, reason: '' }).expect(400);
  await refund({ ...asked([{ line: 0, quantity: 1 }]), expected: 22, method: 'mobile-money' }).expect(400);
  await refund({ ...asked([{ line: 0, quantity: 3 }]), expected: 66 }).expect(400);
  // Two staff refund the last two at the same moment: only one can win for each item.
  const both = await Promise.all([refund({ ...asked([{ line: 0, quantity: 2 }]), expected: 44 }), refund({ ...asked([{ line: 0, quantity: 2 }]), expected: 44 })]);
  assert.deepEqual(both.map((sent) => sent.status).sort(), [201, 409], JSON.stringify(both.map((sent) => sent.body)));
  assert.equal((await Order.findById(order._id))!.refunded, 44);
  const money = await sellerMoney();
  assert.equal(money.balance.corrections, -36.8, '40 less the 3.20 GreenFarm gives back');
  assert.match(money.next.corrections[0].note, /2 x Avocado/);
  assert.match((await pay()).body.message, /nothing to pay/, 'less than nothing is never paid');
  // GreenFarm pays for the honey and the delivery: nothing from the seller.
  const reference = `MR${++globalReference}X`;
  const rest = await sums([{ line: 1, quantity: 1 }], { deliveryFee: true, paidBy: 'greenfarm' });
  assert.equal(rest.total, order.total - 44);
  await refund({ ...asked([{ line: 1, quantity: 1 }], { deliveryFee: true, paidBy: 'greenfarm' }), method: 'mobile-money', reference, expected: rest.total }, 44).expect(201);
  assert.equal((await sellerMoney()).balance.corrections, -36.8);
  await refund({ ...asked([], { deliveryFee: true }), expected: 23 }, order.total).expect(400);
  const seen = (await ama.get(`/api/orders/${order._id}`).expect(200)).body.order;
  assert.equal(seen.refunded, order.total, 'everything came back, to the pesewa');
  const notice = (await ama.get('/api/notifications').expect(200)).body.notifications.find((row: { title: string }) => row.title === 'You got a refund');
  assert.match(notice.message, /Two were bad/);
  await until(async () => outbox.some((message) => /refund/i.test(message.subject) && message.to === 'ama@example.com'));
  const seller = (await lakeOwner.get(`/api/vendors/lake-farm/history/${order._id}`).expect(200)).body.order.earnings;
  assert.deepEqual(seller, { commission: 3.2, refunds: -36.8, receive: 33.33 });

  // The order's money covers the refund, so what is left is paid.
  await paidAgo(order, 3);
  await admin.post(`/api/admin/finance/sellers/${lakeId}/corrections`).set(header).send({ amount: 10, reason: '', corrections: -36.8 }).expect(400);
  await admin.post(`/api/admin/finance/sellers/${lakeId}/corrections`).set(header).send({ amount: 10, reason: 'Missed last month', corrections: -36.8 }).expect(201);
  const { next } = await sellerMoney();
  assert.equal(next.amount, 43.33, '70.13 less 36.80 plus 10');
  const payout = (await pay()).body.payout;
  assert.deepEqual([payout.amount, payout.corrections.length], [43.33, 2]);
  await admin.post(`/api/admin/finance/payouts/${payout._id}/paid`).set(header).send({ reference: 'TX555' }).expect(200);
  assert.equal((await sellerMoney()).balance.corrections, 0);
});

test("GreenFarm's own orders are refunded at its own cost, and unconfirmed mobile money can't be refunded", async () => {
  const order = await buy('greenfarm', [yam, 1]);
  await deliver(order, paidMomo('MM11223344'));
  const body = { order: String(order._id), items: [{ line: 0, quantity: 1 }], deliveryFee: false, paidBy: 'seller', method: 'cash', reason: 'Rotten', expected: 110, refunded: 0 };
  assert.match((await admin.post('/api/admin/finance/refunds').set(header).send(body).expect(409)).body.message, /mobile money payment first/);
  await admin.patch(`/api/admin/delivery/mobile-money/${order._id}`).set(header).send({ result: 'confirmed', note: '' }).expect(200);
  const { refund } = (await admin.post('/api/admin/finance/refunds').set(header).send(body).expect(201)).body;
  assert.deepEqual([refund.paidBy, refund.total, refund.commission], ['greenfarm', 110, 0]);
});

test('missing rider cash is tracked until it is repaid or let go', async () => {
  const [shortage] = await RiderShortage.find();
  assert.deepEqual([shortage!.amount, shortage!.left], [5, 5]);
  assert.equal((await yaw.get('/api/delivery/summary').expect(200)).body.summary.cash.missing, 5);
  assert.deepEqual((await admin.get('/api/admin/delivery/cash').expect(200)).body.shortages, { riders: 1, left: 5 });
  const settle = (body: object, agent = admin) => agent.post(`/api/admin/delivery/shortages/${shortage!._id}/settle`).set(header).send({ left: 3, ...body });
  await settle({ kind: 'repaid', amount: 6, left: 5 }).expect(400);
  await settle({ kind: 'repaid', amount: 0, left: 5 }).expect(400);
  await settle({ kind: 'repaid', amount: 2, left: 5 }).expect(200);
  const office = await operator('office@example.com', ['delivery:write']);
  await settle({ kind: 'let-go', amount: 3, note: 'Robbed' }, office).expect(403);
  await settle({ kind: 'let-go', amount: 3 }).expect(400);
  await settle({ kind: 'let-go', amount: 3, note: 'Robbed on the road' }).expect(200);
  await settle({ kind: 'repaid', amount: 1 }).expect(409);
  assert.equal((await admin.get('/api/admin/delivery/shortages').expect(200)).body.pagination.total, 0);
  assert.equal((await admin.get('/api/admin/delivery/shortages?state=settled').expect(200)).body.shortages[0].entries.length, 2);
});

test('the overview keeps every kind of money apart and adds up', async () => {
  const view = (await admin.get('/api/admin/finance/overview?days=30').expect(200)).body;
  const delivered = await Order.find({ status: 'Delivered' }).lean();
  const sum = (pick: (order: (typeof delivered)[number]) => number) => Math.round(delivered.reduce((total, order) => total + pick(order), 0) * 100) / 100;
  assert.equal(view.collected, sum((order) => order.total));
  assert.equal(Math.round((view.sellerGoods + view.ownGoods.sold + view.delivery.fees + view.tax.collected) * 100) / 100, view.collected);
  assert.deepEqual([view.ownGoods, view.commission], [{ sold: 300, refunded: 133.33 }, { taken: sum((order) => order.commission ?? 0), returned: 3.2 }]);
  assert.equal(view.delivery.riders, sum((order) => order.riderShare ?? 0));
  assert.equal(view.income, Math.round((300 - 133.33 + view.commission.taken - 3.2 + view.delivery.fees - view.delivery.riders - view.delivery.refunded) * 100) / 100);
  assert.deepEqual([view.paidToSellers.count, view.now.sellers.sending, view.now.shortages], [3, 0, 0]);
  await admin.get('/api/admin/finance/overview?days=12').expect(400);
  const { sales } = (await admin.get('/api/admin/overview').expect(200)).body.overview;
  const all = await Order.find({ status: { $nin: ['Pre-ordered', 'Cancelled'] } }).lean();
  assert.equal(sales.allTime.commission, Math.round(all.reduce((total, order) => total + (order.commission ?? 0), 0) * 100) / 100);
  assert.equal(sales.commissionRate, 10);
  assert.equal((await admin.get('/api/admin/finance/payouts').expect(200)).body.payouts.length, 4);
  assert.equal((await admin.get('/api/admin/finance/refunds').expect(200)).body.refunds.length, 3);
  const log = (await admin.get('/api/admin/audit-log').expect(200)).body.entries.map((entry: { action: string }) => entry.action);
  for (const action of ['rider-shortage-settled', 'seller-payout-paid', 'seller-correction-added', 'platform-order-refunded', 'order-refunded']) assert.ok(log.includes(action), action);
});

test('every source of GreenFarm money is counted, explained and charted', async () => {
  const now = new Date(), boost = (status: 'active' | 'awaiting-payment', paid: boolean, extra: object) => ({
    vendorId: lakeId, package: { name: 'One week', days: 7, price: 40 }, status, open: status === 'active' || status === 'awaiting-payment',
    payment: paid ? { method: 'earnings' as const, paidAt: now } : { method: 'momo' as const, reference: `boost-${randomBytes(6).toString('hex')}` }, by: 'owner@lake.test', ...extra,
  });
  await ProductBoost.create(boost('active', true, { product: avocado, productName: 'Avocado' }));
  // Not paid: never counted.
  await ProductBoost.create(boost('awaiting-payment', false, { product: honey, productName: 'Honey' }));
  await StoreBoost.create({ ...boost('active', true, { storeName: 'Lake Farm Produce' }), package: { name: 'Store week', days: 7, price: 60 } });

  // An outside brand's advert counts on the day its money arrived; an unpaid one, and older money, don't.
  const golden = await Brand.create({ name: 'Golden Oil', key: 'golden oil', contactName: 'Ama', email: 'ama@golden.test', phone: '0241234567', createdBy: 'owner' });
  const advert = (name: string, received: Date | null, status: 'approved' | 'cancelled' = 'approved') => ({
    brand: golden._id, name, places: ['home-row' as const], startsAt: now, endsAt: new Date(now.getTime() + 7 * 86_400_000), price: 500, status, createdBy: 'owner',
    ...(received && { payment: { method: 'bank' as const, reference: `GCB ${name}`, amount: 500, receivedOn: received, confirmedBy: 'finance', confirmedAt: now } }),
  });
  await BrandCampaign.create([advert('New year', new Date(new Date().toISOString().slice(0, 10)), 'cancelled'), advert('Unpaid', null), advert('Long ago', new Date(now.getTime() - 400 * 86_400_000))]);

  const view = (await admin.get('/api/admin/finance/overview?days=30').expect(200)).body;
  const income = (await admin.get('/api/admin/finance/income?days=30').expect(200)).body;
  const round = (value: number) => Math.round(value * 100) / 100;
  const amount = (key: string) => income.sources.find((source: { key: string }) => source.key === key).amount as number;
  assert.deepEqual(income.sources.map((source: { key: string }) => source.key), ['own-goods', 'commission', 'delivery', 'product-boosts', 'store-adverts', 'brand-adverts']);
  assert.deepEqual([amount('own-goods'), amount('commission'), amount('delivery'), amount('product-boosts'), amount('store-adverts'), amount('brand-adverts')],
    [view.ownGoods.sold, view.commission.taken, round(view.delivery.fees - view.delivery.riders), 40, 60, 500]);
  assert.deepEqual(view.brandAdverts, { amount: 500, count: 1 });
  // The overview counts paid boosts too, and both pages agree on GreenFarm's income.
  assert.deepEqual([view.boosts.products, view.boosts.stores], [{ amount: 40, count: 1 }, { amount: 60, count: 1 }]);
  assert.equal(income.income.net, view.income);
  assert.equal(income.income.refunds, round(view.ownGoods.refunded + view.commission.returned + view.delivery.refunded));
  // Everything received is accounted for: its four parts add up to it. Boosts paid from earnings bring no new money.
  const { received } = income;
  assert.deepEqual([received.customers, received.boosts, received.fromEarnings, received.brands, received.total], [view.collected, 0, 100, 500, round(view.collected + 500)]);
  assert.equal(round(received.greenfarm + received.sellers + received.riders + received.tax), received.total);
  assert.equal(received.tax, view.tax.collected);

  // The chart's columns add up to each source's total, for every period.
  for (const days of [7, 30, 90, 365]) {
    const shown = days === 30 ? income : (await admin.get(`/api/admin/finance/income?days=${days}`).expect(200)).body;
    assert.equal(shown.unit, days <= 30 ? 'day' : days <= 90 ? 'week' : 'month');
    if (days <= 30) assert.equal(shown.buckets.length, days);
    for (const { key, amount: total } of shown.sources) assert.equal(round(shown.buckets.reduce((sum: number, bucket: { values: Record<string, number> }) => sum + bucket.values[key]!, 0)), total, `${days} ${key}`);
    assert.equal(new Date(shown.buckets[0].start).getTime(), new Date(shown.since).getTime());
    assert.equal(new Date(shown.buckets.at(-1).end).getTime(), new Date(shown.until).getTime());
  }

  // The chart can be asked for by day, week or month, and says the same money each time.
  for (const [days, by] of [[7, 'month'], [30, 'week'], [90, 'day'], [365, 'week']] as const) {
    const shown = (await admin.get(`/api/admin/finance/income?days=${days}&by=${by}`).expect(200)).body;
    assert.equal(shown.unit, by);
    const added = (pick: (bucket: Record<string, number>) => number) => round(shown.buckets.reduce((sum: number, bucket: Record<string, number>) => sum + pick(bucket), 0));
    assert.deepEqual([added((bucket) => bucket.received!), added((bucket) => bucket.sellers!), added((bucket) => bucket.tax!), added((bucket) => bucket.refunds!)],
      [shown.received.total, shown.received.sellers, shown.received.tax, shown.income.refunds], `${days} by ${by}`);
  }
  await admin.get('/api/admin/finance/income?days=365&by=day').expect(400);
  await admin.get('/api/admin/finance/income?by=hour').expect(400);

  // What is in hand, and what sellers are owed, agree with the orders and the Money overview.
  const unsettled = await Order.find({ status: 'Delivered', $or: [{ 'payment.method': 'cash', 'payment.handIn': null }, { 'payment.method': 'mobile-money', 'payment.check.state': { $ne: 'confirmed' } }] }).lean();
  assert.equal(received.settled, round(received.total - unsettled.reduce((sum, order) => sum + order.total, 0)));
  assert.equal(income.owedToSellers, view.now.sellers.total);
  // Nothing was sold in the 30 days before; the advert paid for 400 days ago is before a year's figures, in the year before.
  assert.deepEqual(income.previous, { income: 0, received: 0, sellers: 0, tax: 0 });
  assert.deepEqual((await admin.get('/api/admin/finance/income?days=365').expect(200)).body.previous, { income: 500, received: 500, sellers: 0, tax: 0 });

  // Every payment is in one list; each source's add up to its total, page by page.
  type Payment = { _id: string; source: string; reference: string; order: string | null; from: string; detail: string; amount: number; paidBy: string | null; status: string; refunded: number; settlement: string };
  const payments = async (query: string) => (await admin.get(`/api/admin/finance/income/payments?days=30&${query}`).expect(200)).body as { payments: Payment[]; pagination: { total: number; totalPages: number } };
  const all: Payment[] = [];
  for (let page = 1, pages = 1; page <= pages; page += 1) {
    const list = await payments(`limit=3&page=${page}`);
    pages = list.pagination.totalPages;
    all.push(...list.payments);
  }
  assert.equal(new Set(all.map((row) => row._id)).size, all.length, 'no payment is listed twice');
  for (const { key, amount: total, count } of income.sources) {
    const mine = await payments(`source=${key}&limit=100`);
    assert.deepEqual([round(mine.payments.reduce((sum, row) => sum + row.amount, 0)), mine.pagination.total, all.filter((row) => row.source === key).length], [total, count, count], key);
  }
  const [boosted] = (await payments('source=product-boosts')).payments;
  assert.deepEqual([boosted!.from, boosted!.amount, boosted!.detail, boosted!.paidBy, boosted!.settlement, boosted!.order], ['Lake Farm Produce', 40, 'Avocado: One week, 7 days', "The seller's earnings", 'settled', null]);
  const [brandAdvert] = (await payments('source=brand-adverts')).payments;
  assert.deepEqual([brandAdvert!.from, brandAdvert!.detail, brandAdvert!.paidBy], ['Golden Oil', 'New year: 7 days, payment number GCB New year. Cancelled later', 'Bank transfer']);
  const [percentage] = (await payments('source=commission')).payments;
  assert.match(percentage!.detail, /GreenFarm's percentage of .*'s sale of GH₵/);

  // Searching: an order number, a seller, a product, an exact amount; symbols are only text.
  const found = async (q: string) => (await payments(`limit=100&q=${encodeURIComponent(q)}`)).payments;
  assert.ok((await found(`#${percentage!.reference.toLowerCase()}`)).every((row) => row.reference === percentage!.reference));
  assert.ok((await found('lake farm')).length > 1 && (await found('lake farm')).every((row) => row.from === 'Lake Farm Produce'));
  assert.deepEqual((await found('avocado')).map((row) => row.source), ['product-boosts']);
  assert.ok((await found('GH₵500.00')).some((row) => row.source === 'brand-adverts'));
  assert.deepEqual(await found('.*'), []);

  // Filters: what was given back, and what GreenFarm doesn't hold yet, one or the other for every payment.
  const [paid, refunded, settled, waiting] = await Promise.all(['paid', 'refunded', 'settled', 'waiting'].map(async (filter) => (await payments(`limit=100&filter=${filter}`)).payments));
  assert.equal(paid!.length + refunded!.length, all.length);
  assert.equal(settled!.length + waiting!.length, all.length);
  assert.ok(refunded!.length && refunded!.every((row) => row.refunded > 0) && paid!.every((row) => row.refunded === 0));
  assert.deepEqual(new Set(waiting!.map((row) => row.order)), new Set(unsettled.map((order) => order.number)));
  for (const order of await Order.find({ refunded: { $gt: 0 } }).lean()) {
    const back = all.filter((row) => row.order === order.number).reduce((sum, row) => sum + row.refunded, 0);
    if (all.some((row) => row.order === order.number && row.source !== 'delivery') && (all.some((row) => row.order === order.number && row.source === 'delivery') || !order.refundedDelivery)) assert.equal(round(back), order.refunded);
  }

  await admin.get('/api/admin/finance/income?days=12').expect(400);
  for (const wrong of ['source=tax', 'days=3', 'filter=lost', 'limit=0', 'limit=501', 'limit=many']) await admin.get(`/api/admin/finance/income/payments?${wrong}`).expect(400);
  // Only staff who may see money.
  const reporter = await operator('reports-only@greenfarm.test', ['reports:read']);
  await reporter.get('/api/admin/finance/income').expect(403);
  await reporter.get('/api/admin/finance/income/payments').expect(403);
  await request(app).get('/api/admin/finance/income').expect(401);
});

test('with price ranges, one order gives the same figures to the seller, the refund, the payment and every report', async () => {
  shopper = browser(app);
  await shopper.post('/api/auth/register').set(header).send({ fullName: 'Kofi Mensah', email: 'kofi@example.com', phone: '0241234568', password }).expect(201);
  addressId = (await shopper.post('/api/addresses').set(header).send({ label: 'Home', fullName: 'Kofi Mensah', phone: '0241234568', addressLine1: '5 Oxford Street', city: 'Accra', region: 'Greater Accra' }).expect(201)).body.addresses[0]._id;
  await CommissionRate.updateOne({ _id: 'category:fruits-vegetables' }, { $set: { rate: 9, bands: [{ from: 0, below: 2500, rate: 3.5 }] }, $unset: { next: 1 } }, { runValidators: true });
  await CommissionRate.updateOne({ _id: `product:${rice}` }, { $set: { rate: null, bands: [{ from: 5000, below: 20000, rate: 6.25 }], sizes: [] }, $unset: { next: 1 } }, { runValidators: true });
  const round = (value: number) => Math.round(value * 100) / 100;
  const figures = async () => {
    const [overview, income, mine, admins] = [(await admin.get('/api/admin/finance/overview?days=30').expect(200)).body, (await admin.get('/api/admin/finance/income?days=30').expect(200)).body, await earnings(), await sellerMoney()];
    const { sellerGoods, commission, refunds } = overview;
    return { sold: sellerGoods, taken: commission.taken, returned: commission.returned, refunded: refunds.total, income: income.sources.find((source: { key: string }) => source.key === 'commission').amount,
      total: mine.totals.commission, earned: mine.totals.earned, corrections: admins.balance.corrections };
  };
  const before = await figures();
  // Two sacks at GH₵50 (6.25%) and three avocados at GH₵20 (3.5%).
  const order = await buy('lake-farm', [rice, 2, small], [avocado, 3]);
  assert.deepEqual(order.items.map((item) => [item.name, item.commissionRate, item.commission]).sort(), [['Avocado', 3.5, 2.1], ['Rice', 6.25, 6.25]]);
  await deliver(order);
  await handIn([order._id], order.total).expect(201);
  // The percentages change before the refund: it still gives back what this order carries.
  await CommissionRate.updateOne({ _id: 'category:fruits-vegetables' }, { $set: { rate: 40, bands: [] } });
  const line = (name: string) => order.items.findIndex((item) => item.name === name);
  const refund = async (name: string, quantity: number) => {
    const body = { order: String(order._id), items: [{ line: line(name), quantity }], deliveryFee: false, paidBy: 'seller' };
    const { sums } = (await admin.post('/api/admin/finance/refunds/sums').set(header).send(body).expect(200)).body;
    await admin.post('/api/admin/finance/refunds').set(header).send({ ...body, method: 'cash', reason: 'Bad on arrival', expected: sums.total, refunded: (await Order.findById(order._id))!.refunded ?? 0 }).expect(201);
    return sums;
  };
  // 6.25 does not halve to the pesewa: one sack gives back 3.13, the other 3.12, together exactly 6.25.
  const sacks = [await refund('Rice', 1), await refund('Rice', 1)], fruit = await refund('Avocado', 1);
  assert.deepEqual([...sacks, fruit].map((sums) => [sums.goods, sums.commission]), [[50, 3.13], [50, 3.12], [20, 0.7]]);
  const after = await figures(), change = Object.fromEntries(Object.entries(after).map(([key, value]) => [key, round(value - before[key as keyof typeof before])]));
  const { refunded, income, ...rest } = change;
  assert.deepEqual(rest, { sold: 160, taken: 8.35, returned: 6.95, total: 8.35, earned: 151.65, corrections: -113.05 });
  assert.equal(refunded, round(sacks[0].total + sacks[1].total + fruit.total));
  assert.equal(income, 8.35, 'the income page counts what the order carried');
  const seen = (await lakeOwner.get(`/api/vendors/lake-farm/history/${order._id}`).expect(200)).body.order;
  assert.deepEqual(seen.earnings, { commission: 8.35, refunds: -113.05, receive: 38.6 }, 'two avocados at GH₵20, less 1.40');
  assert.deepEqual(seen.items.map((item: { commissionRate: number }) => item.commissionRate).sort(), [3.5, 6.25], 'the seller sees the percentage of each item');
  // Paid out once the waiting days are over, with the order at its own figures.
  await paidAgo(order, 3);
  const expected = (await sellerMoney()).next.amount, sent = await pay();
  assert.equal(sent.status, 201, JSON.stringify(sent.body));
  const payout = (await earnings()).payouts[0], paid = payout.orders.find((entry: { number: string }) => entry.number === order.number);
  assert.deepEqual([paid.sales, paid.commission, paid.receive], [160, 8.35, 151.65]);
  const sum = (rows: { receive?: number; amount?: number }[]) => rows.reduce((total, row) => total + (row.receive ?? row.amount ?? 0), 0);
  assert.deepEqual([payout.amount, round(sum(payout.orders) + sum(payout.corrections))], [expected, expected], 'the payment is its orders and corrections, to the pesewa');
});

test('commission rules: only the Super Admin changes them, and nobody sees what is not theirs', async () => {
  const before = await CommissionRate.find().sort({ _id: 1 }).lean(), logged = await PlatformOperation.countDocuments({ action: 'commission-rate-saved' });
  // Every permission there is, still not enough. Nor is a role sent along with the request.
  const everything = await operator('everything@greenfarm.test', [...platformPermissions]);
  const agents = { everything, seller: lakeOwner, shopper: ama, rider: yaw, visitor: browser(app) };
  for (const [name, agent] of Object.entries(agents)) {
    for (const path of ['normal', 'category/fruits-vegetables', `product/${rice}`])
      assert.ok([401, 403].includes((await saveRate(path, { rate: 0, platformRole: 'super-admin' }, agent)).status), `${name}: ${path}`);
    if (agent !== everything) for (const path of ['', '/products', '/history', `/test?product=${rice}&size=${small}`])
      assert.ok([401, 403].includes((await agent.get(`/api/admin/finance/rates${path}`)).status), `${name} reads ${path}`);
  }
  await admin.put('/api/admin/finance/rates/normal').send({ rate: 0, version: null }).expect(403);
  assert.deepEqual(await CommissionRate.find().sort({ _id: 1 }).lean(), before, 'nothing changed');
  assert.equal(await PlatformOperation.countDocuments({ action: 'commission-rate-saved' }), logged);
  // A seller asks only for their own business, and never gets who changed a rule, why, or its history.
  for (const agent of [hillOwner, ama, browser(app)]) assert.ok([401, 403, 404].includes((await agent.get('/api/vendors/lake-farm/commission')).status));
  assert.doesNotMatch(JSON.stringify((await lakeOwner.get(`/api/vendors/lake-farm/commission?product=${rice}`).expect(200)).body), /updatedBy|history|reason|@greenfarm/);
});

test('the commission page counts the rules of products and sizes that still exist', async () => {
  const own = async () => (await admin.get('/api/admin/finance/rates').expect(200)).body.own;
  const before = await own(), gone = new mongoose.Types.ObjectId();
  const archived = await listed(lakeId, 'Old stock', 5, { publicationStatus: 'archived' }), plums = await listed(lakeId, 'Plums', 5);
  const rule = (product: mongoose.Types.ObjectId, sizes: { variant: mongoose.Types.ObjectId; rate: number }[]) => ({ _id: `product:${String(product)}`, scope: 'product' as const, product, vendorId: lakeId, rate: 3, sizes, updatedBy: adminLogin.email });
  // One deleted, one archived, and one with a rule for its size and for a size it no longer has.
  await CommissionRate.create([rule(gone, [{ variant: gone, rate: 1 }]), rule(archived._id, []), rule(plums._id, [{ variant: plums._id, rate: 1 }, { variant: gone, rate: 2 }])]);
  assert.deepEqual(await own(), { products: before.products + 1, sizes: before.sizes + 1 });
  const { products } = (await admin.get('/api/admin/finance/rates/products?own=sizes').expect(200)).body;
  assert.ok(products.some((product: { name: string }) => product.name === 'Plums') && !products.some((product: { name: string }) => product.name === 'Old stock'));
  await CommissionRate.deleteMany({ product: { $in: [gone, archived._id, plums._id] } });
});
