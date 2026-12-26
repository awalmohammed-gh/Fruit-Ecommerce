/**
 * Paid Product Boosts and Sponsored Products (services/boosts.ts, controllers/boostController.ts), 2026-12-22.
 * Paystack is a small fake server here: no real key, no real phone and no real money. Through HTTP against a temporary
 * in-memory replica set.
 *
 * Covers: boosts off until the Super Admin saves packages (and only the Super Admin may); the price always from the
 * saved package; only the owner pays; only the seller's own live, in-stock products; one boost per product and the
 * per-seller limit; paying from earnings (only while seller payments are open, only up to what GreenFarm holds, recorded
 * once as a "boost" deduction); paying by mobile money (the exact amount to the seller's own number, kept masked;
 * started only when Paystack confirms, once however many notices come; one-time codes; wrong amounts held for the
 * office; not approved in 10 minutes; cancelling); the Sponsored row (paid, running, public, in stock, nothing else);
 * boosts ending by themselves; staff stopping one with a reason; other sellers never seeing or touching a boost.
 * Official Store adverts (the same payments, models/StoreBoost.ts): their own packages, one per seller, from earnings
 * and by mobile money, the home page's Official Store row (public, in-stock products only), stopping, and a store with
 * nothing in stock unable to buy one.
 * Buying (2026-12-23): a package changed after the page showed it is refused, nothing is sold while its home page row is
 * hidden, and a boost that has just ended doesn't count towards the limit.
 * Package Management (2026-12-23): the saved order, a description and at most one recommended package in each list, how
 * many of each were sold (old boosts without a package ID too), and an old page never undoing a newer change.
 * Reminders (services/boostReminders.ts, 2026-12-23): one day before the end and when it ended, each once however many
 * servers ask, for both kinds; not for stopped, removed, old or one-day boosts; tried again after a failure.
 * More places (2026-12-23): the Sponsored row of a category page and of a search, and the sponsored stores.
 * Places (2026-12-23): the Super Admin chooses them for each package, a boost keeps its own copy and is shown and counted
 * only there, and packages and boosts from before places existed keep the places they had.
 * Home page summary (2026-12-23): running boosts, the one ending first on top, and which kinds the seller could buy now.
 * Deleting: who may, what is erased, what only leaves a list, and that its money stays in the income report.
 */
import assert from 'node:assert/strict';
import { createHmac, randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import Product from '../models/Product.js';
import ProductBoost from '../models/ProductBoost.js';
import type { BoostPlace } from '../config/boostPlaces.js';
import RateLimit from '../models/RateLimit.js';
import SellerAdjustment from '../models/SellerAdjustment.js';
import Vendor from '../models/Vendor.js';
import VendorMembership from '../models/VendorMembership.js';
import { BOOST_PROMPT_MS, BOOST_REFERENCE, settleBoostPayment } from '../services/boosts.js';
import { remindBoosts } from '../services/boostReminders.js';
import Notification, { NotificationCounter } from '../models/Notification.js';
import StoreBoost from '../models/StoreBoost.js';
import BoostCount from '../models/BoostCount.js';
import { countBoosts, MAX_ITEMS } from '../services/boostCounts.js';
import { browser } from './agent.js';
import { header, saveSettingsPage } from './partners.js';

const SECRET = `sk_test_${randomBytes(16).toString('hex')}`;
const adminLogin = { email: 'owner@greenfarm.test', password: 'Static-admin-pass' };
const password = 'Test-password-123';

// ---------- A fake Paystack: charge, submit_otp and verify; the seller's phone is played by the test ----------
interface FakeTransaction { status: string; amount: number; currency: string }
const transactions = new Map<string, FakeTransaction>();
const charges: { email: string; amount: number; currency: string; reference: string; mobile_money: { phone: string; provider: string } }[] = [];
let nextCharge: 'pay_offline' | 'send_otp' | 'failed' = 'pay_offline';
const fake: Server = createServer((req, res) => {
  const answer = (status: number, body: object) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
  if (req.headers.authorization !== `Bearer ${SECRET}`) return answer(401, { status: false, message: 'Invalid key' });
  let raw = '';
  req.on('data', (chunk) => { raw += chunk; });
  req.on('end', () => {
    if (req.method === 'POST' && req.url === '/charge') {
      const body = JSON.parse(raw);
      charges.push(body);
      transactions.set(body.reference, { status: nextCharge === 'failed' ? 'failed' : 'ongoing', amount: body.amount, currency: body.currency });
      if (nextCharge === 'failed') return answer(400, { status: false, message: 'Charge attempted', data: { reference: body.reference, status: 'failed', message: 'Not enough money in the wallet' } });
      return answer(200, { status: true, message: 'Charge attempted', data: { reference: body.reference, status: nextCharge } });
    }
    if (req.method === 'POST' && req.url === '/charge/submit_otp') {
      const body = JSON.parse(raw);
      return answer(200, { status: true, message: 'Charge attempted', data: { reference: body.reference, status: body.otp === '123456' ? 'pay_offline' : 'send_otp' } });
    }
    const verify = /^\/transaction\/verify\/(.+)$/.exec(req.url ?? '');
    if (req.method === 'GET' && verify) {
      const reference = decodeURIComponent(verify[1]!);
      const found = transactions.get(reference);
      if (!found) return answer(400, { status: false, message: 'Transaction reference not found' });
      return answer(200, { status: true, data: { ...found, reference, channel: 'mobile_money' } });
    }
    answer(404, { status: false, message: 'Not found' });
  });
});
const paystackSays = (reference: string, change: Partial<FakeTransaction>) => transactions.set(reference, { ...transactions.get(reference)!, ...change });

let app: ReturnType<typeof createApp>;
type Agent = ReturnType<typeof browser>;
let admin: Agent, lakeOwner: Agent, lakeManager: Agent, lakePacker: Agent, hillOwner: Agent, visitor: Agent;
let database: MongoMemoryReplSet;
let lakeId: mongoose.Types.ObjectId;
const ids: Record<string, string> = {};
const listing = { description: 'Fresh from the farm', image: 'https://example.com/item.png', unit: '1kg', category: 'vegetables-herbs', publicationStatus: 'published', moderationStatus: 'approved' } as const;
const administration = (city: string) => ({ phone: '0201234567', address: '12 Market Road', city, region: 'Greater Accra', digitalAddress: 'GA-123-4567' });
const packages = [{ name: 'One week', days: 7, price: 40 }, { name: 'Two weeks', days: 14, price: 70 }, { name: 'Old offer', days: 3, price: 10, active: false }];

async function member(agent: Agent, name: string, mail: string, vendorId: mongoose.Types.ObjectId, role: string) {
  const { user } = (await agent.post('/api/auth/register').set(header).send({ fullName: name, email: mail, password }).expect(201)).body;
  await VendorMembership.create({ vendorId, userId: user._id, role, status: 'active' });
}
async function operator(mail: string, permissions: string[]) {
  const agent = browser(app), temporaryPassword = 'Temporary-pass-123';
  await admin.post('/api/admin/administrators').set(header).send({ fullName: 'Office Staff', email: mail, temporaryPassword, permissions }).expect(201);
  await agent.post('/api/auth/admin/login').set(header).send({ email: mail, password: temporaryPassword }).expect(200);
  await agent.patch('/api/admin/account/password').set(header).send({ currentPassword: temporaryPassword, newPassword: 'Permanent-pass-456', confirmPassword: 'Permanent-pass-456' }).expect(200);
  return agent;
}
const saveBoosts = (body: object, agent = admin) => agent.put('/api/admin/marketplace/boosts/settings').set(header).send(body);
const overview = async (agent = lakeOwner) => (await agent.get('/api/vendors/lake-farm/boosts').expect(200)).body;
const buy = (body: object, agent = lakeOwner, slug = 'lake-farm') => agent.post(`/api/vendors/${slug}/boosts`).set(header).send(body);
const sponsored = async () => ((await visitor.get('/api/home/sponsored').expect(200)).body.products as { _id: string; name: string }[]).map((card) => card.name).sort();
const packageId = async (name: string) => (await overview()).packages.find((entry: { name: string }) => entry.name === name)._id as string;
const sign = (body: string) => createHmac('sha512', SECRET).update(body).digest('hex');
function webhook(reference: string) {
  const body = JSON.stringify({ event: 'charge.success', data: { reference, status: 'success' } });
  return request(app).post('/api/payments/paystack/webhook').set('Content-Type', 'application/json').set('x-paystack-signature', sign(body)).send(body).expect(200);
}
const momo = { method: 'momo', phone: '024 123 4567', network: 'mtn' };
// Each test starts with no boosts and fresh request counts (sellers may try 20 payments in 15 minutes).
const clearBoosts = () => Promise.all([ProductBoost.deleteMany({}), RateLimit.deleteMany({})]);

before(async () => {
  await new Promise<void>((resolve) => fake.listen(0, '127.0.0.1', resolve));
  const apiUrl = `http://127.0.0.1:${(fake.address() as AddressInfo).port}`;
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('product_boosts'));
  app = createApp({
    jwtSecret: randomBytes(48).toString('hex'), origins: ['https://shop.greenfarm.test'], authLimit: 10_000,
    secureCookies: false, sameSite: 'lax', admin: adminLogin, verifySignUps: false, marketplaceCheckout: true,
    email: { from: 'GreenFarm <orders@greenfarm.test>', transport: { name: 'memory', send: async () => {} } },
    paystack: { secretKey: SECRET, apiUrl },
  });
  [admin, lakeOwner, lakeManager, lakePacker, hillOwner, visitor] = [browser(app), browser(app), browser(app), browser(app), browser(app), browser(app)];
  await admin.post('/api/auth/admin/login').set(header).send(adminLogin).expect(200);
  const [lake, hill] = await Vendor.create([
    { name: 'Lake Farm', slug: 'lake-farm', status: 'approved', administration: administration('Koforidua') },
    { name: 'Hill Farm', slug: 'hill-farm', status: 'approved', administration: administration('Accra') },
  ]);
  lakeId = lake!._id;
  for (const [name, vendorId, stock, extra] of [
    ['Kale', lake!._id, 20, {}], ['Okra', lake!._id, 15, {}], ['Garden egg', lake!._id, 9, {}], ['Pepper', lake!._id, 12, {}],
    ['Empty basket', lake!._id, 0, {}], ['Draft yam', lake!._id, 30, { publicationStatus: 'draft' }], ['Hill tomato', hill!._id, 40, {}],
  ] as const) ids[name] = String((await Product.create({ ...listing, name, vendorId, price: 10, stock, ...extra }))._id);
  await member(lakeOwner, 'Esi Lake', 'esi@example.com', lake!._id, 'owner');
  await member(lakeManager, 'Kwame Manager', 'kwame@example.com', lake!._id, 'manager');
  await member(lakePacker, 'Kojo Packer', 'kojo@example.com', lake!._id, 'fulfilment');
  await member(hillOwner, 'Adwoa Hill', 'adwoa@example.com', hill!._id, 'owner');
});
after(async () => { await mongoose.disconnect(); await database?.stop(); await new Promise((resolve) => fake.close(resolve)); });

test('boosts stay off until the Super Admin saves packages, and only the Super Admin may', async () => {
  const start = await overview();
  assert.deepEqual([start.enabled, start.packages, start.boosts], [false, [], []]);
  assert.equal((await buy({ productId: ids.Kale, packageId: new mongoose.Types.ObjectId().toString(), method: 'earnings' }).expect(403)).body.message, "GreenFarm isn't selling boosts right now");
  assert.deepEqual(await sponsored(), []);
  for (const bad of [
    { enabled: true, maxPerSeller: 3, packages: [] }, { enabled: 'yes', maxPerSeller: 3, packages },
    { enabled: true, maxPerSeller: 0, packages }, { enabled: true, maxPerSeller: 3, packages: [{ name: 'x', days: 1.5, price: 10 }] },
    { enabled: true, maxPerSeller: 3, packages: [{ name: 'x', days: 7, price: 0.5 }] }, { enabled: true, maxPerSeller: 3, packages: [{ name: '', days: 7, price: 10 }] },
    { enabled: true, maxPerSeller: 3, packages: [{ name: 'x', days: 7, price: 10.555 }] },
  ]) await saveBoosts(bad).expect(400);
  const office = await operator('marketing@greenfarm.test', ['marketplace:manage']);
  await saveBoosts({ enabled: true, maxPerSeller: 3, packages }, office).expect(403);
  await office.get('/api/admin/marketplace/boosts').expect(200);
  const saved = (await saveBoosts({ enabled: true, maxPerSeller: 3, packages }).expect(200)).body.settings;
  assert.deepEqual([saved.enabled, saved.packages.length, saved.updatedBy], [true, 3, adminLogin.email]);
  const now = await overview();
  assert.deepEqual(now.packages.map((entry: { name: string }) => entry.name), ['One week', 'Two weeks'], 'inactive packages are not for sale');
  assert.deepEqual(now.products.map((entry: { name: string }) => entry.name), ['Garden egg', 'Kale', 'Okra', 'Pepper'], 'only live, in-stock products of its own');
  assert.equal(now.payWith.momo, true);
  assert.equal(now.payWith.earnings, null, 'seller payments are not open yet');
  // Who may see and buy.
  await lakePacker.get('/api/vendors/lake-farm/boosts').expect(403);
  await overview(lakeManager);
  await buy({ productId: ids.Kale, packageId: await packageId('One week'), method: 'earnings' }, lakeManager).expect(403);
  await hillOwner.get('/api/vendors/lake-farm/boosts').expect(404);
});

test('paying from earnings: only while seller payments are open, only up to what GreenFarm holds, once', async () => {
  const week = await packageId('One week');
  assert.match((await buy({ productId: ids.Kale, packageId: week, method: 'earnings' }).expect(409)).body.message, /isn't open yet/);
  const finance = { taxEnabled: false, taxRate: 0, riderShare: 0, commissionStartsAt: null, payoutsOpen: true, holdDays: 2 };
  await saveSettingsPage(admin, 'finance/settings', finance).expect(200);
  assert.equal((await overview()).payWith.earnings, 0);
  assert.match((await buy({ productId: ids.Kale, packageId: week, method: 'earnings' }).expect(409)).body.message, /holds GH₵0.00/);
  // GreenFarm owes Lake Farm 100 (a correction staff made), so 40 can be taken from it.
  await SellerAdjustment.create({ vendorId: lakeId, kind: 'correction', amount: 100, note: 'Money owed', by: adminLogin.email });
  // The price the request names is ignored: it always comes from the package.
  const before = Date.now();
  const paid = (await buy({ productId: ids.Kale, packageId: week, method: 'earnings', price: 1, amount: 1 }).expect(201)).body;
  assert.equal(paid.state, 'active');
  assert.match(paid.message, /Paid from your earnings\. Kale is now in Sponsored Products/);
  const boost = await ProductBoost.findById(paid.boost._id).lean();
  assert.deepEqual([boost!.status, boost!.open, boost!.package.price, boost!.payment.method], ['active', true, 40, 'earnings']);
  assert.ok(Math.abs(boost!.endsAt!.getTime() - before - 7 * 86_400_000) < 60_000, 'seven days from now');
  const deduction = await SellerAdjustment.findById(boost!.payment.adjustment).lean();
  assert.deepEqual([deduction!.kind, deduction!.amount, String(deduction!.boost)], ['boost', -40, String(boost!._id)]);
  assert.equal((await overview()).payWith.earnings, 60);
  assert.deepEqual(await sponsored(), ['Kale']);
  // Notified, as a money notice, to members who may see the catalogue.
  const notice = (await lakeOwner.get('/api/vendors/lake-farm/notifications').expect(200)).body.notifications.find((row: { title: string }) => row.title === 'Boost started');
  assert.match(notice.message, /Paid GH₵40\.00 from your earnings/);
  // One per product, and never more than GreenFarm holds.
  assert.match((await buy({ productId: ids.Kale, packageId: week, method: 'earnings' }).expect(409)).body.message, /already has a boost/);
  const twoWeeks = await packageId('Two weeks');
  assert.match((await buy({ productId: ids.Okra, packageId: twoWeeks, method: 'earnings' }).expect(409)).body.message, /holds GH₵60\.00 of your earnings, less than GH₵70\.00/);
  // Two at the same moment for the same product: one boost, one deduction.
  const answers = await Promise.all([1, 2].map(() => buy({ productId: ids.Okra, packageId: week, method: 'earnings' })));
  assert.deepEqual(answers.map((answer) => answer.status).sort(), [201, 409]);
  assert.equal(await SellerAdjustment.countDocuments({ kind: 'boost' }), 2);
  assert.equal((await overview()).payWith.earnings, 20);
});

test('only the seller\'s own live, in-stock products, and at most the per-seller limit', async () => {
  await RateLimit.deleteMany({});
  const week = await packageId('One week');
  for (const name of ['Empty basket', 'Draft yam', 'Hill tomato'])
    assert.match((await buy({ productId: ids[name], packageId: week, method: 'momo', phone: '0241234567', network: 'mtn' }).expect(409)).body.message, /out of stock|live in the store/);
  await buy({ productId: 'nope', packageId: week, method: 'earnings' }).expect(400);
  await buy({ productId: ids['Garden egg'], packageId: 'nope', method: 'earnings' }).expect(400);
  await buy({ productId: ids['Garden egg'], packageId: week, method: 'cash' }).expect(400);
  await buy({ productId: ids['Garden egg'], packageId: week, method: 'momo', phone: '12', network: 'mtn' }).expect(400);
  await buy({ productId: ids['Garden egg'], packageId: week, method: 'momo', phone: '0241234567', network: 'xyz' }).expect(400);
  // Kale and Okra are running: a third is allowed, a fourth is not (limit 3).
  assert.equal((await buy({ productId: ids['Garden egg'], packageId: week, ...momo }).expect(201)).body.state, 'pending');
  assert.match((await buy({ productId: ids.Pepper, packageId: week, ...momo }).expect(409)).body.message, /3 boosts running or waiting/);
  // One of them ends while the seller's page is still open: it no longer counts.
  await ProductBoost.updateOne({ product: ids.Kale! }, { endsAt: new Date(Date.now() - 1000) });
  assert.equal((await buy({ productId: ids.Pepper, packageId: week, ...momo }).expect(201)).body.state, 'pending');
  assert.equal((await ProductBoost.findOne({ product: ids.Kale! }).lean())!.status, 'ended');
  // So does a request that lapsed on the phone, when it was the one filling the last place.
  await ProductBoost.collection.updateOne({ product: new mongoose.Types.ObjectId(ids['Garden egg']) }, { $set: { createdAt: new Date(Date.now() - BOOST_PROMPT_MS - 1000) } });
  assert.equal((await buy({ productId: ids.Kale, packageId: week, ...momo }).expect(201)).body.state, 'pending');
  await clearBoosts();
});

test('a package changed after the seller saw it is refused, and nothing is sold while its home page row is hidden', async () => {
  await clearBoosts();
  const storePackages = [{ name: 'Store trial', days: 5, price: 30 }];
  await saveBoosts({ enabled: true, maxPerSeller: 3, packages, storePackages }).expect(200);
  const seen = await overview();
  const [week] = seen.packages, [trial] = seen.storePackages;
  assert.deepEqual(seen.onHome, { product: true, store: true });
  // The Super Admin raises the price and shortens the store plan while the seller is still reading.
  const saved = (await admin.get('/api/admin/marketplace/boosts').expect(200)).body.settings;
  await saveBoosts({
    enabled: true, maxPerSeller: 3,
    packages: saved.packages.map((entry: { _id: string; price: number }) => (entry._id === week._id ? { ...entry, price: 50 } : entry)),
    storePackages: saved.storePackages.map((entry: object) => ({ ...entry, days: 3 })),
  }).expect(200);
  charges.length = 0;
  const kale = { productId: ids.Kale, packageId: week._id, ...momo };
  assert.match((await buy({ ...kale, seenPrice: 40, seenDays: 7 }).expect(409)).body.message, /One week has changed\. It is now GH₵50\.00 for 7 days\. Nothing was taken/);
  assert.match((await buy({ kind: 'store', packageId: trial._id, ...momo, seenPrice: 30, seenDays: 5 }).expect(409)).body.message, /GH₵30\.00 for 3 days/);
  assert.equal((await buy({ ...kale, method: 'earnings', seenPrice: '50', seenDays: 7 }).expect(409)).body.boost, undefined, 'only the exact number counts');
  assert.deepEqual([charges.length, await ProductBoost.countDocuments({})], [0, 0], 'nobody was charged and nothing was saved');
  // Hidden rows: neither kind is sold, and both pages know.
  const { home } = (await admin.get('/api/admin/content').expect(200)).body.content;
  const hide = (hidden: string[]) => admin.put('/api/admin/content/home').set(header).send({ ...home, hidden }).expect(200);
  await hide(['sponsored', 'officialStore']);
  assert.deepEqual((await overview()).onHome, { product: false, store: false });
  assert.deepEqual((await admin.get('/api/admin/marketplace/boosts').expect(200)).body.onHome, { product: false, store: false });
  assert.match((await buy({ ...kale, seenPrice: 50, seenDays: 7 }).expect(409)).body.message, /Sponsored Products isn't on the home page/);
  assert.match((await buy({ kind: 'store', packageId: trial._id, ...momo }).expect(409)).body.message, /Official Store row isn't on the home page/);
  assert.equal(charges.length, 0);
  // Shown again, at the price the seller now sees: the exact amount is asked for, once.
  await hide([]);
  assert.equal((await buy({ ...kale, seenPrice: 50, seenDays: 7 }).expect(201)).body.state, 'pending');
  assert.deepEqual(charges.map((charge) => charge.amount), [5000]);
  await saveBoosts({ enabled: true, maxPerSeller: 3, packages }).expect(200);
  await clearBoosts();
});

test('mobile money: the exact price to the seller\'s own number, started only when Paystack confirms, once', async () => {
  const week = await packageId('One week');
  charges.length = 0;
  const sent = (await buy({ productId: ids.Pepper, packageId: week, ...momo }).expect(201)).body;
  assert.equal(sent.state, 'pending');
  assert.match(sent.message, /Approve the request on 024•••••67 with your mobile money PIN/);
  const [charge] = charges;
  assert.deepEqual([charge!.amount, charge!.currency, charge!.email, charge!.mobile_money], [4000, 'GHS', 'esi@example.com', { phone: '0241234567', provider: 'mtn' }]);
  assert.match(charge!.reference, BOOST_REFERENCE);
  const waiting = await ProductBoost.findById(sent.boost._id).lean();
  assert.deepEqual([waiting!.status, waiting!.payment.phone, waiting!.startsAt], ['awaiting-payment', '024•••••67', null], 'only the masked number is kept');
  assert.deepEqual(await sponsored(), [], 'not shown before it is paid');
  // Asking again before the seller approves changes nothing.
  assert.equal((await lakeOwner.post(`/api/vendors/lake-farm/boosts/${sent.boost._id}/check`).set(header).send({}).expect(200)).body.state, 'awaiting-payment');
  // Another seller can't see, check or cancel it.
  await hillOwner.post(`/api/vendors/hill-farm/boosts/${sent.boost._id}/check`).set(header).send({}).expect(404);
  paystackSays(charge!.reference, { status: 'success' });
  await webhook(charge!.reference);
  await webhook(charge!.reference);
  const started = await ProductBoost.findById(sent.boost._id).lean();
  assert.equal(started!.status, 'active');
  assert.ok(started!.payment.paidAt && started!.endsAt!.getTime() - started!.startsAt!.getTime() === 7 * 86_400_000);
  assert.deepEqual(await sponsored(), ['Pepper']);
  const notices = (await lakeOwner.get('/api/vendors/lake-farm/notifications').expect(200)).body.notifications.filter((row: { message: string }) => /Paid GH₵40\.00 by mobile money/.test(row.message));
  assert.equal(notices.length, 1, 'told once, however many notices Paystack sends');
  await clearBoosts();
});

test('mobile money: one-time codes, wrong amounts, refusals, lapsed prompts and cancelling', async () => {
  const week = await packageId('One week');
  // Telecel first sends a one-time code.
  nextCharge = 'send_otp';
  const coded = (await buy({ productId: ids.Kale, packageId: week, method: 'momo', phone: '0201234567', network: 'vod' }).expect(201)).body;
  assert.equal(coded.state, 'code');
  await lakeOwner.post(`/api/vendors/lake-farm/boosts/${coded.boost._id}/code`).set(header).send({ code: 'abc' }).expect(400);
  assert.equal((await lakeOwner.post(`/api/vendors/lake-farm/boosts/${coded.boost._id}/code`).set(header).send({ code: '123 456' }).expect(200)).body.state, 'pending');
  // Paystack reports less money than asked: held for the office, never shown.
  const reference = coded.boost.payment.reference;
  paystackSays(reference, { status: 'success', amount: 100 });
  await webhook(reference);
  const odd = await ProductBoost.findById(coded.boost._id).lean();
  assert.deepEqual([odd!.status, odd!.open], ['problem', undefined]);
  assert.deepEqual(await sponsored(), []);
  const office = (await admin.get('/api/admin/notifications').expect(200)).body.notifications.find((row: { title: string }) => row.title === 'Boost payment to check');
  assert.ok(office, 'the office is told');
  // A refused charge leaves nothing open.
  nextCharge = 'failed';
  const refused = (await buy({ productId: ids.Kale, packageId: week, ...momo }).expect(200)).body;
  assert.equal(refused.state, 'failed');
  assert.match(refused.message, /Not enough money in the wallet/);
  // Not approved within 10 minutes: failed, and the product is free for a new boost.
  nextCharge = 'pay_offline';
  const slow = (await buy({ productId: ids.Kale, packageId: week, ...momo }).expect(201)).body;
  assert.equal(await settleBoostPayment(slow.boost.payment.reference, new Date(Date.now() + BOOST_PROMPT_MS + 1000)), 'failed');
  assert.equal((await ProductBoost.findById(slow.boost._id).lean())!.open, undefined);
  // Cancelled by the seller before paying.
  const cancelled = (await buy({ productId: ids.Kale, packageId: week, ...momo }).expect(201)).body;
  assert.equal((await lakeOwner.post(`/api/vendors/lake-farm/boosts/${cancelled.boost._id}/cancel`).set(header).send({}).expect(200)).body.state, 'cancelled');
  await lakeOwner.post(`/api/vendors/lake-farm/boosts/${cancelled.boost._id}/cancel`).set(header).send({}).expect(409);
  // Money arriving after the cancel still starts it (the seller paid), when nothing else runs for the product.
  paystackSays(cancelled.boost.payment.reference, { status: 'success' });
  await webhook(cancelled.boost.payment.reference);
  assert.equal((await ProductBoost.findById(cancelled.boost._id).lean())!.status, 'active');
  await clearBoosts();
});

test('the Sponsored row: running, public and in stock only; boosts end by themselves; staff can stop one', async () => {
  const week = await packageId('One week');
  const paid = async (name: string) => {
    const sent = (await buy({ productId: ids[name], packageId: week, ...momo }).expect(201)).body;
    paystackSays(sent.boost.payment.reference, { status: 'success' });
    await webhook(sent.boost.payment.reference);
    return sent.boost._id as string;
  };
  const kale = await paid('Kale');
  const okra = await paid('Okra');
  const pepper = await paid('Pepper');
  assert.deepEqual(await sponsored(), ['Kale', 'Okra', 'Pepper']);
  // Sold out: left out until it is back in stock.
  await Product.updateOne({ _id: ids.Okra }, { stock: 0 });
  assert.deepEqual(await sponsored(), ['Kale', 'Pepper']);
  await Product.updateOne({ _id: ids.Okra }, { stock: 15 });
  // Its days are over: gone from the row, and "ended" when the seller next looks.
  await ProductBoost.updateOne({ _id: kale }, { endsAt: new Date(Date.now() - 1000) });
  assert.deepEqual(await sponsored(), ['Okra', 'Pepper']);
  const mine = (await overview()).boosts as { _id: string; status: string }[];
  assert.equal(mine.find((boost) => boost._id === kale)!.status, 'ended');
  // Staff stop one, with a reason the seller reads.
  await admin.post(`/api/admin/marketplace/boosts/${pepper}/stop`).set(header).send({ reason: 'no' }).expect(400);
  await admin.post(`/api/admin/marketplace/boosts/${pepper}/stop`).set(header).send({ reason: 'The photo shows a different product' }).expect(200);
  await admin.post(`/api/admin/marketplace/boosts/${pepper}/stop`).set(header).send({ reason: 'The photo shows a different product' }).expect(409);
  assert.deepEqual(await sponsored(), ['Okra']);
  const stopped = (await lakeOwner.get('/api/vendors/lake-farm/notifications').expect(200)).body.notifications.find((row: { title: string }) => row.title === 'Boost stopped');
  assert.match(stopped.message, /The photo shows a different product/);
  const list = (await admin.get('/api/admin/marketplace/boosts?status=active').expect(200)).body;
  assert.deepEqual(list.boosts.map((boost: { _id: string }) => boost._id), [okra]);
  assert.equal(list.boosts[0].vendorId.name, 'Lake Farm');
  // Boosts off: running ones keep running, new ones can't be bought.
  await saveBoosts({ enabled: false, maxPerSeller: 3, packages }).expect(200);
  assert.deepEqual(await sponsored(), ['Okra']);
  await buy({ productId: ids['Garden egg'], packageId: week, ...momo }).expect(403);
});

test('Official Store adverts: their own packages, one per seller, paid like boosts, and the home page row', async () => {
  await RateLimit.deleteMany({});
  const officialRow = async () => (await visitor.get('/api/home/official-store').expect(200)).body as { store: { name: string; slug: string } | null; products: { name: string }[] };
  assert.deepEqual(await officialRow(), { store: null, products: [] }, 'nothing while no store has paid');
  // Store packages are checked like product packages, and only the Super Admin saves them.
  await saveBoosts({ enabled: true, maxPerSeller: 3, packages, storePackages: [{ name: 'Store', days: 0, price: 10 }] }).expect(400);
  const storePackages = [{ name: 'Store day', days: 1, price: 15 }, { name: 'Store week', days: 7, price: 100 }];
  await saveBoosts({ enabled: true, maxPerSeller: 3, packages, storePackages }).expect(200);
  const start = await overview();
  assert.deepEqual(start.storePackages.map((entry: { name: string }) => entry.name), ['Store day', 'Store week']);
  assert.deepEqual(start.store, { advertised: false, hasProducts: true });
  const storeId = (name: string) => start.storePackages.find((entry: { name: string }) => entry.name === name)._id as string;
  // A product package can't buy a store advert, and only the owner buys.
  await buy({ kind: 'store', packageId: await packageId('One week'), method: 'earnings' }).expect(400);
  await buy({ kind: 'store', packageId: storeId('Store day'), method: 'earnings' }, lakeManager).expect(403);
  // From earnings (Lake Farm still has GH₵20 held): started at once, recorded once against the advert.
  const paid = (await buy({ kind: 'store', packageId: storeId('Store day'), method: 'earnings', price: 1 }).expect(201)).body;
  assert.equal(paid.state, 'active');
  assert.match(paid.message, /Your store is now in its own Official Store row on the home page/);
  const deduction = await SellerAdjustment.findOne({ storeBoost: paid.boost._id }).lean();
  assert.deepEqual([deduction!.kind, deduction!.amount], ['boost', -15]);
  const row = await officialRow();
  assert.deepEqual(row.store && [row.store.name, row.store.slug], ['Lake Farm', 'lake-farm']);
  assert.deepEqual(row.products.map((card) => card.name).sort(), ['Garden egg', 'Kale', 'Okra', 'Pepper'], 'only its public, in-stock products');
  // One per seller.
  assert.match((await buy({ kind: 'store', packageId: storeId('Store week'), ...momo }).expect(409)).body.message, /already has an advert/);
  assert.equal((await overview()).store.advertised, true);
  // Staff see it among the adverts and can stop it; the row empties and the seller is told.
  const listed = (await admin.get('/api/admin/marketplace/boosts?status=active').expect(200)).body.boosts.find((advert: { _id: string }) => advert._id === paid.boost._id);
  assert.deepEqual([listed.kind, listed.storeName, listed.vendorId.name], ['store', 'Lake Farm', 'Lake Farm']);
  await admin.post(`/api/admin/marketplace/boosts/${paid.boost._id}/stop`).set(header).send({ reason: 'Wrong logo on the store' }).expect(200);
  assert.deepEqual(await officialRow(), { store: null, products: [] });
  const stopped = (await lakeOwner.get('/api/vendors/lake-farm/notifications').expect(200)).body.notifications.find((notice: { message: string }) => /your Official Store advert: Wrong logo/.test(notice.message));
  assert.ok(stopped);
  // By mobile money: the exact price, started only when Paystack confirms; another seller can't touch it.
  charges.length = 0;
  const sent = (await buy({ kind: 'store', packageId: storeId('Store week'), ...momo }).expect(201)).body;
  assert.equal(sent.state, 'pending');
  assert.deepEqual([charges[0]!.amount, BOOST_REFERENCE.test(charges[0]!.reference)], [10_000, true]);
  assert.deepEqual(await officialRow(), { store: null, products: [] }, 'not shown before it is paid');
  await hillOwner.post(`/api/vendors/hill-farm/boosts/${sent.boost._id}/check`).set(header).send({}).expect(404);
  paystackSays(sent.boost.payment.reference, { status: 'success' });
  await webhook(sent.boost.payment.reference);
  await webhook(sent.boost.payment.reference);
  assert.equal((await lakeOwner.post(`/api/vendors/lake-farm/boosts/${sent.boost._id}/check`).set(header).send({}).expect(200)).body.boost.kind, 'store');
  assert.equal((await officialRow()).store?.name, 'Lake Farm');
  const mine = (await overview()).boosts as { _id: string; kind: string; status: string }[];
  assert.deepEqual(mine.filter((advert) => advert.kind === 'store').map((advert) => advert.status), ['active', 'stopped']);
  // Sold out everywhere: the row is left out, and a store with nothing in stock can't buy one.
  await Product.updateMany({ vendorId: lakeId }, { $set: { stock: 0 } });
  assert.deepEqual(await officialRow(), { store: null, products: [] });
  await Product.updateMany({ _id: ids['Hill tomato'] }, { $set: { stock: 0 } });
  assert.match((await buy({ kind: 'store', packageId: storeId('Store day'), ...momo }, hillOwner, 'hill-farm').expect(409)).body.message, /at least one live product in stock/);
});

test('deleting: running ones stay, paid ones only leave the list, unpaid ones are erased after a day; sellers tidy their own list', async () => {
  await clearBoosts();
  nextCharge = 'pay_offline';
  await Product.updateMany({ vendorId: lakeId }, { $set: { stock: 10 } }); // the test before leaves nothing in stock
  const marketing = await operator('adverts@greenfarm.test', ['marketplace:manage']);
  const remove = (id: string, agent = admin) => agent.delete(`/api/admin/marketplace/boosts/${id}`).set(header);
  const tidy = (id: string, agent = lakeOwner, slug = 'lake-farm') => agent.delete(`/api/vendors/${slug}/boosts/${id}`).set(header);
  const listed = async (status = '') => ((await admin.get(`/api/admin/marketplace/boosts${status}`).expect(200)).body.boosts as { _id: string; kind: string; deletion: string | null }[]).filter((entry) => entry.kind === 'product');
  const mine = async () => ((await overview()).boosts as { _id: string; kind: string }[]).filter((entry) => entry.kind === 'product').map((entry) => entry._id);
  const income = async () => (await admin.get('/api/admin/finance/income/payments?source=product-boosts&days=30').expect(200)).body;
  const week = await packageId('One week');
  const order = async () => (await buy({ productId: ids.Kale, packageId: week, ...momo }).expect(201)).body.boost as { _id: string; payment: { reference: string } };

  // Waiting for the seller's PIN, then running: neither can be deleted.
  const paid = await order();
  assert.match((await remove(paid._id).expect(409)).body.message, /still paying/);
  paystackSays(paid.payment.reference, { status: 'success' });
  assert.match((await remove(paid._id).expect(409)).body.message, /Stop it first/, 'money that has just arrived counts');
  await tidy(paid._id).expect(409);
  assert.equal((await listed())[0]!.deletion, null);

  // Stopped: gone from the staff list, still in the seller's and still income. The Super Admin only.
  await admin.post(`/api/admin/marketplace/boosts/${paid._id}/stop`).set(header).send({ reason: 'Wrong picture' }).expect(200);
  const before = await income();
  await remove(paid._id, marketing).expect(403);
  assert.equal((await remove(paid._id).expect(200)).body.result, 'hidden');
  await remove(paid._id).expect(404);
  assert.deepEqual([(await listed()).length, (await listed('?status=deleted')).map((entry) => entry._id), await mine()], [0, [paid._id], [paid._id]]);
  assert.deepEqual(await income(), before, 'the money stays in the income report');
  await marketing.post(`/api/admin/marketplace/boosts/${paid._id}/restore`).set(header).expect(403);
  await admin.post(`/api/admin/marketplace/boosts/${paid._id}/restore`).set(header).expect(200);
  assert.deepEqual((await listed()).map((entry) => entry._id), [paid._id]);

  // The owner takes it off their own list; staff keep it. Nobody else can.
  await tidy(paid._id, lakeManager).expect(403);
  await tidy(paid._id, hillOwner, 'hill-farm').expect(404);
  await tidy(paid._id).expect(200);
  assert.deepEqual([await mine(), (await listed()).length], [[], 1]);

  // Not paid: hidden for the first day. Money that still comes brings it back, running, in both lists.
  const late = await order();
  await lakeOwner.post(`/api/vendors/lake-farm/boosts/${late._id}/cancel`).set(header).send({}).expect(200);
  await tidy(late._id).expect(200);
  assert.equal((await remove(late._id).expect(200)).body.result, 'hidden');
  paystackSays(late.payment.reference, { status: 'success' });
  await webhook(late.payment.reference);
  assert.deepEqual([await mine(), (await listed('?status=active')).map((entry) => entry._id)], [[late._id], [late._id]]);

  // A day later an unpaid one is erased.
  await ProductBoost.updateOne({ _id: late._id }, { $set: { status: 'ended' }, $unset: { open: 1 } });
  const old = await order();
  await lakeOwner.post(`/api/vendors/lake-farm/boosts/${old._id}/cancel`).set(header).send({}).expect(200);
  await ProductBoost.collection.updateOne({ _id: new mongoose.Types.ObjectId(old._id) }, { $set: { createdAt: new Date(Date.now() - 25 * 3_600_000) } });
  assert.equal((await remove(old._id).expect(200)).body.result, 'erased');
  assert.equal(await ProductBoost.exists({ _id: old._id }), null);
  await clearBoosts();
});

test('the public page with all the plans: what sellers can buy now, in the saved order, and nothing about anyone', async () => {
  await clearBoosts();
  const plans = async () => (await request(app).get('/api/home/boost-plans').expect(200)).body as Record<'product' | 'store', { name: string; price: number; places: string[] }[]>;
  const names = async () => { const { product, store } = await plans(); return [product, store].map((list) => list.map((entry) => entry.name)); };
  const body = { enabled: true, maxPerSeller: 3, storePackages: [{ name: 'Store trial', days: 5, price: 30 }], packages: [
    { name: 'Searches', days: 14, price: 70, places: ['search'], recommended: true }, { name: 'One week', days: 7, price: 40 }, { name: 'Old', days: 3, price: 10, active: false }] };
  await saveBoosts(body).expect(200);
  const { product: [first, second] } = await plans();
  assert.deepEqual(Object.keys(first!).sort(), ['_id', 'days', 'description', 'name', 'places', 'price', 'recommended'], 'not who set them, and not whether one is off sale');
  assert.deepEqual([first!.price, first!.places, second!.places], [70, ['search'], ['home', 'category', 'search']], 'one from before places existed says where it is shown');
  assert.deepEqual(await names(), [['Searches', 'One week'], ['Store trial']]);
  // A plan the server would refuse isn't offered: its home page row is hidden, or boosts are off.
  const { home } = (await admin.get('/api/admin/content').expect(200)).body.content;
  const hide = (hidden: string[]) => admin.put('/api/admin/content/home').set(header).send({ ...home, hidden }).expect(200);
  await hide(['sponsored', 'officialStore']);
  assert.deepEqual(await names(), [['Searches'], []]);
  await hide([]);
  await saveBoosts({ ...body, enabled: false }).expect(200);
  assert.deepEqual(await names(), [[], []]);
  await saveBoosts({ enabled: true, maxPerSeller: 3, packages }).expect(200);
});
test('Package Management: order, description, one recommended, number sold, and an old page never undoes a newer change', async () => {
  await clearBoosts();
  type Saved = { _id: string; name: string; description?: string; recommended?: boolean };
  const list = [{ name: 'One week', days: 7, price: 40, description: '  Good for a new product ', recommended: true }, { name: 'Two weeks', days: 14, price: 70 }];
  const storePackages = [{ name: 'Store trial', days: 5, price: 30, recommended: true }];
  const body = { enabled: true, maxPerSeller: 3, packages: list, storePackages };
  assert.match((await saveBoosts({ ...body, packages: list.map((entry) => ({ ...entry, recommended: true })) }).expect(400)).body.message, /Only one package can be recommended/);
  assert.match((await saveBoosts({ ...body, storePackages: [...storePackages, ...storePackages] }).expect(400)).body.message, /Only one store package can be recommended/);
  assert.match((await saveBoosts({ ...body, packages: [{ ...list[0], description: 'x'.repeat(121) }] }).expect(400)).body.message, /at most 120 characters/);
  const saved = (await saveBoosts(body).expect(200)).body.settings as { packages: Saved[]; storePackages: Saved[]; updatedAt: string };
  assert.deepEqual(saved.storePackages.map((entry) => entry.recommended), [true], 'each list may have its own');
  // Sellers see the saved order, the description and the badge.
  await saveBoosts({ ...body, packages: [...saved.packages].reverse(), storePackages: saved.storePackages }).expect(200);
  const shown = (await overview()).packages as Saved[];
  assert.deepEqual(shown.map(({ name, description, recommended }) => [name, description, recommended]), [['Two weeks', '', false], ['One week', 'Good for a new product', true]]);
  assert.deepEqual(shown.map((entry) => entry._id).sort(), saved.packages.map((entry) => entry._id).sort(), 'moving a package keeps its ID');

  // Sold: only paid boosts count, by package ID; one from before 2026-12-23 counts by its name and days.
  const sold = async () => (await admin.get('/api/admin/marketplace/boosts').expect(200)).body.sold as Record<'product' | 'store', Record<string, number>>;
  const [week, two] = saved.packages, trial = saved.storePackages[0]!;
  charges.length = 0;
  for (const name of ['Kale', 'Okra']) await buy({ productId: ids[name], packageId: week!._id, ...momo }).expect(201);
  paystackSays(charges[0]!.reference, { status: 'success' });
  await webhook(charges[0]!.reference);
  assert.equal(String((await ProductBoost.findOne({ product: ids.Kale! }).lean())!.package.packageId), week!._id);
  assert.deepEqual(await sold(), { product: { [week!._id]: 1, [two!._id]: 0 }, store: { [trial._id]: 0 } }, 'the one still waiting is not sold');
  await ProductBoost.collection.updateOne({ 'payment.reference': charges[0]!.reference }, { $unset: { 'package.packageId': '' } });
  assert.equal((await sold()).product[week!._id], 1);

  // A page that showed older settings can't save over newer ones; pages opened before this check still can.
  const now = (await admin.get('/api/admin/marketplace/boosts').expect(200)).body.settings;
  const again = (await saveBoosts({ ...now, maxPerSeller: 4, seenUpdatedAt: now.updatedAt }).expect(200)).body.settings;
  for (const seenUpdatedAt of [now.updatedAt, null]) assert.match((await saveBoosts({ ...now, maxPerSeller: 9, seenUpdatedAt }).expect(409)).body.message, /changed somewhere else\. Nothing was saved/);
  await saveBoosts({ ...now, seenUpdatedAt: 'yesterday' }).expect(400);
  const kept = (await admin.get('/api/admin/marketplace/boosts').expect(200)).body.settings;
  assert.deepEqual([kept.maxPerSeller, kept.updatedAt], [4, again.updatedAt]);
  await saveBoosts({ enabled: true, maxPerSeller: 3, packages }).expect(200);
  await clearBoosts();
});

test('reminders: a day before the end and when it ended, once each, and never about stopped, removed, old or one-day boosts', async () => {
  await clearBoosts();
  await StoreBoost.deleteMany({});
  await Notification.deleteMany({ type: 'vendor-promotion' });
  const HOUR = 3_600_000, now = new Date('2026-06-15T12:00:00Z'), at = (hours: number) => new Date(now.getTime() + hours * HOUR);
  const base = (days: number, ends: number) => ({ vendorId: lakeId, package: { name: 'Plan', days, price: 40 }, status: 'active' as const, open: true, startsAt: at(ends - days * 24), endsAt: at(ends), payment: { method: 'momo' as const, paidAt: at(ends - days * 24) }, by: 'x' });
  const product = (name: string, days: number, ends: number, more: { status?: 'ended' | 'stopped'; open?: boolean; hiddenAt?: Date; sellerHidden?: boolean } = {}) => ({ ...base(days, ends), product: new mongoose.Types.ObjectId(), productName: name, ...more });
  const over = { status: 'ended' as const, open: false };
  await ProductBoost.create([
    product('Soon', 7, 20), product('Later', 7, 30), product('One day', 1, 20), product('Just over', 7, -1), product('Closed by a page', 3, -30, over), product('Long over', 7, -100, over),
    product('Stopped', 7, 20, { status: 'stopped', open: false }), product('Stopped, now over', 7, -1, { status: 'stopped', open: false }),
    product('Deleted', 7, -1, { ...over, hiddenAt: now }), product('Removed', 7, -1, { ...over, sellerHidden: true }),
  ]);
  await StoreBoost.create({ ...base(7, 10), storeName: 'Lake Farm' });
  const notices = async () => (await Notification.find({ type: 'vendor-promotion' }).sort({ sequence: 1 }).lean());
  const lines = async () => (await notices()).map((notice) => `${notice.title}: ${notice.message}`).sort();

  // A notice that can't be saved leaves no mark behind, so the next sweep sends it.
  const counter = await NotificationCounter.findById('feed').lean();
  await NotificationCounter.deleteOne({ _id: 'feed' });
  const log = console.error;
  console.error = () => undefined;
  try { assert.equal(await remindBoosts(now), 0); } finally { console.error = log; await NotificationCounter.create(counter!); }
  assert.deepEqual([await ProductBoost.countDocuments({ $or: [{ remindedAt: { $exists: true } }, { endNoticeAt: { $exists: true } }] }), (await notices()).length], [0, 0]);

  // Three servers at the same moment send each notice once.
  const sent = await Promise.all([remindBoosts(now), remindBoosts(now), remindBoosts(now)]);
  assert.equal(sent[0]! + sent[1]! + sent[2]!, 4);
  assert.deepEqual(await lines(), [
    "Boost ended: The boost of Closed by a page ended on 14 June at 06:00, after 3 days. To carry on, choose Boost Again: a new payment at today's price.",
    "Boost ended: The boost of Just over ended on 15 June at 11:00, after 7 days. To carry on, choose Boost Again: a new payment at today's price.",
    'Boost ends soon: The boost of Soon ends on 16 June at 08:00. Nothing is renewed or charged by itself. You can boost again when it is over.',
    'Boost ends soon: Your Official Store boost ends on 15 June at 22:00. Nothing is renewed or charged by itself. You can boost again when it is over.',
  ]);
  const [first] = await notices();
  assert.deepEqual([...new Set((await notices()).map((notice) => notice.link))].sort(), ['/seller/lake-farm/boosts', '/seller/lake-farm/boosts#boost-history']);
  assert.deepEqual([String(first!.vendorId), first!.permission, first!.audience], [String(lakeId), 'catalog:read', 'vendor']);
  const over1 = await ProductBoost.findOne({ productName: 'Just over' }).lean();
  assert.deepEqual([over1!.status, over1!.open], ['ended', undefined], 'the product is free for a new boost');
  assert.equal(await remindBoosts(now), 0);

  // Only its own team sees them.
  const seen = async (agent: Agent, slug: string) => (await agent.get(`/api/vendors/${slug}/notifications`).expect(200)).body.notifications.filter((notice: { type: string }) => notice.type === 'vendor-promotion').length;
  assert.equal(await seen(lakeOwner, 'lake-farm'), 4);
  assert.equal(await seen(hillOwner, 'hill-farm'), 0);

  // Later the same boosts end: one notice each. With boosts switched off, nobody is told to buy another.
  const { settings } = (await admin.get('/api/admin/marketplace/boosts').expect(200)).body;
  await saveBoosts({ ...settings, enabled: false }).expect(200);
  assert.equal(await remindBoosts(at(21)), 4); // Soon, One day and the store ended; Later ends in 9 hours
  assert.equal((await lines()).filter((line) => /^Boost ended: The boost of One day ended on 16 June at 08:00, after 1 day\.$/.test(line)).length, 1);
  assert.equal((await lines()).filter((line) => /^Boost ends soon: The boost of Later ends on 16 June at 18:00\. Nothing is renewed or charged by itself\.$/.test(line)).length, 1);
  assert.equal((await lines()).filter((line) => /Stopped|Deleted|Removed|Long over/.test(line)).length, 0);
  await saveBoosts({ enabled: true, maxPerSeller: 3, packages }).expect(200);
  await StoreBoost.deleteMany({});
  await clearBoosts();
});

test('more places: a category page and a search show only the paid products that belong there, and the Vendors page the paid stores', async () => {
  await clearBoosts();
  await StoreBoost.deleteMany({});
  await Product.updateMany({ _id: { $in: Object.values(ids) } }, { $set: { stock: 10 } });
  const HOUR = 3_600_000, base = (vendorId: mongoose.Types.ObjectId) => ({ vendorId, package: { name: 'Week', days: 7, price: 40 }, status: 'active' as const, open: true, startsAt: new Date(Date.now() - HOUR), endsAt: new Date(Date.now() + 24 * HOUR), payment: { method: 'momo' as const, paidAt: new Date() }, by: 'x' });
  const hill = (await Vendor.findOne({ slug: 'hill-farm' }).lean())!;
  await ProductBoost.create(['Kale', 'Okra', 'Pepper'].map((name) => ({ ...base(lakeId), product: new mongoose.Types.ObjectId(ids[name]!), productName: name })));
  assert.equal((await visitor.get('/api/home/sponsored?q=a&limit=4').expect(200)).body.products.length, 2, 'at most two in a search, whatever the page asks for');
  await Product.updateOne({ _id: ids.Pepper }, { $set: { category: 'fresh-fruits' } });
  await Product.updateOne({ _id: ids.Okra }, { $set: { description: 'Good with (kale) stew' } });
  const row = async (query: string) => {
    const answer = await visitor.get(`/api/home/sponsored${query}`).expect(200);
    return { names: answer.body.products.map((card: { name: string }) => card.name).sort() as string[], kept: String(answer.headers['cdn-cache-control'] ?? '') };
  };
  assert.deepEqual((await row('')).names, ['Kale', 'Okra', 'Pepper'], 'the home page has them all');
  const herbs = await row('?category=vegetables-herbs&limit=4');
  assert.deepEqual(herbs.names, ['Kale', 'Okra']);
  assert.match(herbs.kept, /max-age=30/);
  assert.deepEqual((await row('?category=fresh-fruits')).names, ['Pepper']);
  for (const none of ['?category=meat-poultry', '?category=vegetables-herbs&type=no-such-type', '?q=yam', '?q=.*']) assert.deepEqual((await row(none)).names, [], none);
  // A search finds them by name or description, like its results, and isn't kept by the CDN.
  const words = await row('?q=KALE');
  assert.deepEqual([words.names, words.kept], [['Kale', 'Okra'], '']);
  assert.deepEqual((await row('?q=(kale)')).names, ['Okra'], 'signs are words, not a pattern');
  const found = (await visitor.get('/api/products?q=KALE').expect(200)).body.products.map((card: { name: string }) => card.name);
  assert.ok(words.names.every((name) => found.includes(name)), 'only products the search itself finds');
  await visitor.get('/api/home/sponsored?category[$ne]=x&q[$gt]=').expect(200);
  // Sold out, or over: gone from there too.
  await Product.updateOne({ _id: ids.Kale }, { $set: { stock: 0 } });
  assert.deepEqual((await row('?category=vegetables-herbs')).names, ['Okra']);

  // The Vendors page: paid, open stores with something in stock, as public cards.
  const stores = async () => (await visitor.get('/api/home/sponsored-stores').expect(200)).body.vendors as Record<string, unknown>[];
  assert.deepEqual(await stores(), []);
  await StoreBoost.create([{ ...base(lakeId), storeName: 'Lake Farm' }, { ...base(hill._id), storeName: 'Hill Farm' }]);
  const cards = await stores();
  assert.deepEqual(cards.map((card) => card.slug).sort(), ['hill-farm', 'lake-farm']);
  const listed = (await visitor.get('/api/vendors?view=directory').expect(200)).body.vendors as Record<string, unknown>[];
  const allowed = new Set(listed.flatMap((card) => Object.keys(card)));
  assert.deepEqual(cards.flatMap((card) => Object.keys(card)).filter((key) => !allowed.has(key)), [], 'nothing the directory itself does not show');
  assert.equal(listed.filter((card) => card.slug === 'lake-farm').length, 1, 'the list below is unchanged');
  await Product.updateMany({ vendorId: hill._id }, { $set: { stock: 0 } });
  assert.deepEqual((await stores()).map((card) => card.slug), ['lake-farm']);
  await Vendor.updateOne({ _id: lakeId }, { $set: { status: 'suspended' } });
  assert.deepEqual([await stores(), (await row('')).names], [[], []], 'a suspended seller is shown nowhere');
  await Vendor.updateOne({ _id: lakeId }, { $set: { status: 'approved' } });
  await StoreBoost.updateMany({}, { $set: { endsAt: new Date() } });
  assert.deepEqual(await stores(), []);
  await StoreBoost.deleteMany({});
  await clearBoosts();
});

test('product pages and vendor searches: only boosts bought for them, only what belongs there', async () => {
  await Promise.all([clearBoosts(), StoreBoost.deleteMany({}), BoostCount.deleteMany({})]);
  await Product.updateMany({ _id: { $in: Object.values(ids) } }, { $set: { stock: 10, category: 'vegetables-herbs' } });
  const HOUR = 3_600_000, base = (vendorId: mongoose.Types.ObjectId, places?: BoostPlace[]) => ({ vendorId, package: { name: 'Week', days: 7, price: 40, ...(places && { places }) }, status: 'active' as const, open: true, counted: true, startsAt: new Date(Date.now() - HOUR), endsAt: new Date(Date.now() + 24 * HOUR), payment: { method: 'momo' as const, paidAt: new Date() }, by: 'x' });
  const boost = (name: string, places?: BoostPlace[]) => ProductBoost.create({ ...base(lakeId, places), product: new mongoose.Types.ObjectId(ids[name]!), productName: name });
  const beside = async (id: string, category = 'vegetables-herbs') => {
    const answer = await visitor.get(`/api/home/sponsored?beside=${id}&category=${category}&limit=4`).expect(200);
    return { names: answer.body.products.map((card: { name: string }) => card.name) as string[], kept: String(answer.headers['cdn-cache-control'] ?? '') };
  };
  // A boost from before places existed never gets the new ones.
  await boost('Pepper');
  assert.deepEqual((await beside(ids.Okra!)).names, []);
  await boost('Kale', ['detail']);
  const okra = await beside(ids.Okra!);
  assert.deepEqual(okra.names, ['Kale']);
  assert.match(okra.kept, /max-age=30/);
  assert.deepEqual((await beside(ids.Kale!)).names, [], 'never the product on the page');
  await boost('Garden egg', ['detail']);
  assert.equal((await beside(ids.Okra!)).names.length, 1, 'one at a time');
  assert.deepEqual((await beside(ids.Kale!)).names, ['Garden egg']);
  assert.deepEqual([(await beside(ids.Okra!, 'fresh-fruits')).names, (await beside(ids.Okra!, '')).names, (await beside('okra')).names], [[], [], []], 'only its own category');
  await Product.updateOne({ _id: ids['Garden egg'] }, { $set: { stock: 0 } });
  assert.deepEqual((await beside(ids.Kale!)).names, [], 'sold out');
  assert.deepEqual((await visitor.get('/api/home/sponsored').expect(200)).body.products.map((card: { name: string }) => card.name), ['Pepper'], 'not on the home page');

  const hill = (await Vendor.findOne({ slug: 'hill-farm' }).lean())!;
  await Product.updateMany({ vendorId: hill._id }, { $set: { stock: 10 } });
  const stores = async (query = '') => {
    const answer = await visitor.get(`/api/home/sponsored-stores${query}`).expect(200);
    return { slugs: (answer.body.vendors as { slug: string }[]).map((card) => card.slug).sort(), kept: String(answer.headers['cdn-cache-control'] ?? '') };
  };
  await StoreBoost.create([{ ...base(lakeId), storeName: 'Lake Farm' }, { ...base(hill._id, ['vendorsearch']), storeName: 'Hill Farm' }]);
  assert.deepEqual([(await stores('?q=lake')).slugs, (await stores()).slugs], [[], ['lake-farm']], 'an older boost stays on the Vendors page only');
  assert.deepEqual(await stores('?q=HILL'), { slugs: ['hill-farm'], kept: '' });
  assert.deepEqual((await stores('?q=farm')).slugs, ['hill-farm']);
  for (const none of ['?q=.*', '?q=mountain']) assert.deepEqual((await stores(none)).slugs, [], none);
  await visitor.get('/api/home/sponsored-stores?q[$ne]=x').expect(200);
  await StoreBoost.updateOne({ vendorId: lakeId }, { $set: { 'package.places': ['vendorsearch'] } });
  assert.deepEqual((await stores('?q=farm')).slugs, ['hill-farm', 'lake-farm']);
  await Vendor.updateOne({ _id: hill._id }, { $set: { status: 'suspended' } });
  assert.deepEqual((await stores('?q=farm')).slugs, ['lake-farm'], 'a suspended store is shown nowhere');
  await Vendor.updateOne({ _id: hill._id }, { $set: { status: 'approved' } });

  await countBoosts({ items: [{ what: 'seen', place: 'detail', product: ids.Kale }, { what: 'seen', place: 'detail', product: ids.Pepper }, { what: 'opened', place: 'vendorsearch', store: 'hill-farm' }, { what: 'seen', place: 'vendors', store: 'hill-farm' }] }, 'Mozilla/5.0 Chrome/140');
  assert.deepEqual((await BoostCount.find().lean()).map((entry) => `${entry.kind} ${entry.place} ${entry.views} ${entry.clicks}`).sort(), ['product detail 1 0', 'store vendorsearch 0 1']);
  await assert.rejects(countBoosts({ items: [{ what: 'seen', place: 'vendorsearch', product: ids.Kale }] }, 'Mozilla/5.0 Chrome/140'), 'a place of the other kind');
  await Promise.all([clearBoosts(), StoreBoost.deleteMany({}), BoostCount.deleteMany({})]);
});
test('places: chosen for each package, copied to each boost, and the only places where it is shown and counted', async () => {
  await Promise.all([clearBoosts(), StoreBoost.deleteMany({}), BoostCount.deleteMany({})]);
  await Product.updateMany({ _id: { $in: Object.values(ids) } }, { $set: { stock: 10, category: 'vegetables-herbs', description: 'Fresh from the farm' } });
  type Saved = { _id: string; name: string; places?: string[] };
  const list = [{ name: 'Everywhere', days: 7, price: 60, places: ['search', 'home', 'category'] }, { name: 'Searches', days: 7, price: 20, places: ['search', 'search'] }, { name: 'Before', days: 7, price: 40 }, { name: 'Search box', days: 7, price: 30, places: ['suggest'] }];
  const storePackages = [{ name: 'Vendors only', days: 7, price: 50, places: ['vendors'] }, { name: 'Store before', days: 7, price: 90 }];
  const body = { enabled: true, maxPerSeller: 9, packages: list, storePackages };
  // Only real places of that kind, and at least one.
  for (const places of [[], ['vendors'], ['home', 'moon'], 'home', null, [['home']], [{ $ne: 1 }]])
    assert.match((await saveBoosts({ ...body, packages: [{ ...list[0], places }] }).expect(400)).body.message, /Package 1: choose at least one place/, JSON.stringify(places));
  assert.match((await saveBoosts({ ...body, storePackages: [{ ...storePackages[0], places: ['search'] }] }).expect(400)).body.message, /Store package 1: choose at least one place/);
  const saved = (await saveBoosts(body).expect(200)).body.settings as { packages: Saved[]; storePackages: Saved[] };
  assert.deepEqual(saved.packages.map((entry) => entry.places), [['home', 'category', 'search'], ['search'], undefined, ['suggest']], 'in order, once, and not chosen for an older package');
  // Sellers always see places; an older package has the places boosts had before.
  const seen = await overview();
  assert.deepEqual([seen.packages, seen.storePackages].map((entries: Saved[]) => entries.map((entry) => entry.places)), [[['home', 'category', 'search'], ['search'], ['home', 'category', 'search'], ['suggest']], [['vendors'], ['home', 'vendors']]]);

  // What the seller saw must still be so. A page from before places existed promised all of them.
  const [everywhere, searches, before, searchBox] = saved.packages, [vendorsOnly, storeBefore] = saved.storePackages;
  charges.length = 0;
  const okra = { productId: ids.Okra, packageId: searches!._id, ...momo, seenPrice: 20, seenDays: 7 };
  for (const seenPlaces of [undefined, ['home', 'category', 'search'], ['category'], ['search', 'home'], 'search', null, []])
    assert.match((await buy({ ...okra, seenPlaces }).expect(409)).body.message, /Searches has changed\. It is now GH₵20\.00 for 7 days, shown in matching searches\. Nothing was taken/, JSON.stringify(seenPlaces));
  assert.deepEqual([charges.length, await ProductBoost.countDocuments({})], [0, 0]);

  // A package without the home page is sold even while the row there is hidden; one with it is not.
  const { home } = (await admin.get('/api/admin/content').expect(200)).body.content;
  const hide = (hidden: string[]) => admin.put('/api/admin/content/home').set(header).send({ ...home, hidden }).expect(200);
  await hide(['sponsored', 'officialStore']);
  assert.match((await buy({ productId: ids.Kale, packageId: everywhere!._id, ...momo }).expect(409)).body.message, /isn't on the home page right now, so Everywhere can't be bought/);
  assert.match((await buy({ kind: 'store', packageId: storeBefore!._id, ...momo }).expect(409)).body.message, /so Store before can't be bought/);
  const pay = async (choice: object) => {
    await buy(choice).expect(201);
    const { reference } = charges.at(-1)!;
    paystackSays(reference, { status: 'success' });
    await webhook(reference);
  };
  await pay({ ...okra, seenPlaces: ['search'] });
  await pay({ kind: 'store', packageId: vendorsOnly!._id, ...momo, seenPlaces: ['vendors'] });
  await hide([]);
  await pay({ productId: ids.Kale, packageId: everywhere!._id, ...momo });
  await pay({ productId: ids.Pepper, packageId: before!._id, ...momo });
  // The search box: shown there and in no row.
  await pay({ productId: ids['Garden egg'], packageId: searchBox!._id, ...momo, seenPlaces: ['suggest'] });
  assert.deepEqual((await visitor.get('/api/search/sponsored').expect(200)).body.sponsored.map((spot: { product: { name: string } }) => spot.product.name), ['Garden egg']);
  const notices = (await lakeOwner.get('/api/vendors/lake-farm/notifications').expect(200)).body.notifications.map((row: { message: string }) => row.message).join('\n');
  assert.match(notices, /Okra is now shown as Sponsored in matching searches until/);
  assert.match(notices, /Garden egg is now shown as Sponsored in the search box until/);
  assert.match(notices, /Your store is now shown as Sponsored on the Vendors page until/);

  // A boost from before places existed has none saved.
  await ProductBoost.collection.updateOne({ productName: 'Pepper' }, { $unset: { 'package.places': '' } });
  const row = async (query: string) => ((await visitor.get(`/api/home/sponsored${query}`).expect(200)).body.products as { name: string }[]).map((card) => card.name).sort();
  const everyRow = async () => [await row(''), await row('?category=vegetables-herbs'), await row('?q=kale'), await row('?q=okra'), await row('?category=vegetables-herbs&q=pepper'), await row('?q=garden'), await row(`?category=vegetables-herbs&beside=${ids.Okra}`)];
  const expected = [['Kale', 'Pepper'], ['Kale', 'Pepper'], ['Kale'], ['Okra'], ['Pepper'], [], []];
  assert.deepEqual(await everyRow(), expected);
  const stores = async () => [(await visitor.get('/api/home/official-store').expect(200)).body.store?.slug ?? null, ...((await visitor.get('/api/home/sponsored-stores').expect(200)).body.vendors as { slug: string }[]).map((card) => card.slug)];
  assert.deepEqual(await stores(), [null, 'lake-farm']);

  // Changing the packages changes nothing for boosts already bought.
  const now = (await admin.get('/api/admin/marketplace/boosts').expect(200)).body.settings;
  await saveBoosts({ ...now, packages: now.packages.map((entry: Saved) => ({ ...entry, places: ['category'] })), storePackages: now.storePackages.map((entry: Saved) => ({ ...entry, places: ['home'] })) }).expect(200);
  assert.deepEqual([await everyRow(), await stores()], [expected, [null, 'lake-farm']]);

  // Counted only in the places it was bought for.
  const item = (name: string, place: string) => ({ what: 'seen', place, product: ids[name] });
  await countBoosts({ items: [item('Okra', 'home'), item('Okra', 'category'), item('Okra', 'search'), item('Pepper', 'home'), item('Pepper', 'suggest'), item('Garden egg', 'home'), item('Garden egg', 'suggest'), { what: 'seen', place: 'home', store: 'lake-farm' }, { what: 'seen', place: 'vendors', store: 'lake-farm' }] }, 'Mozilla/5.0 Chrome/140');
  assert.deepEqual((await BoostCount.find().lean()).map((entry) => `${entry.kind} ${entry.place}`).sort(), ['product home', 'product search', 'product suggest', 'store vendors']);
  await saveBoosts({ enabled: true, maxPerSeller: 3, packages }).expect(200);
  await Promise.all([clearBoosts(), StoreBoost.deleteMany({}), BoostCount.deleteMany({})]);
});

test('the Home page summary: running boosts, and only what the seller could really buy now', async () => {
  await Promise.all([clearBoosts(), StoreBoost.deleteMany({}), BoostCount.deleteMany({})]);
  await Product.updateMany({ _id: { $in: Object.values(ids) } }, { $set: { stock: 10 } });
  const summary = async (agent = lakeOwner) => (await agent.get('/api/vendors/lake-farm/boosts/summary').expect(200)).body;
  const can = async () => (await summary()).canBoost;
  const storePackages = [{ name: 'Store week', days: 7, price: 90 }], both = { enabled: true, maxPerSeller: 3, packages, storePackages };
  await saveBoosts(both).expect(200);
  const { flyer, ...start } = await summary();
  assert.deepEqual(start, { canBoost: { product: true, store: true }, runningCount: 0, running: [] });
  assert.equal(flyer.version, 1, 'the flyer has its own tests: boost-flyer.test.ts');
  // Who may see it.
  await summary(lakeManager);
  await lakePacker.get('/api/vendors/lake-farm/boosts/summary').expect(403);
  await hillOwner.get('/api/vendors/lake-farm/boosts/summary').expect(404);
  await visitor.get('/api/vendors/lake-farm/boosts/summary').expect(401);

  // Off, nothing on sale, or only plans for a home page row that is hidden.
  await saveBoosts({ ...both, enabled: false }).expect(200);
  assert.deepEqual(await can(), { product: false, store: false });
  await saveBoosts({ ...both, storePackages: [{ ...storePackages[0], active: false }] }).expect(200);
  assert.deepEqual(await can(), { product: true, store: false });
  const { home } = (await admin.get('/api/admin/content').expect(200)).body.content;
  const hide = (hidden: string[]) => admin.put('/api/admin/content/home').set(header).send({ ...home, hidden }).expect(200);
  await hide(['sponsored', 'officialStore']);
  await saveBoosts({ ...both, storePackages: [{ ...storePackages[0], places: ['vendors'] }] }).expect(200);
  assert.deepEqual(await can(), { product: false, store: true });
  await hide([]);
  await saveBoosts(both).expect(200);

  // Running ones: ending first on top, two at most, with their numbers; one that is over is not running.
  const HOUR = 3_600_000, from = (hours: number) => new Date(Date.now() + hours * HOUR);
  const base = { vendorId: lakeId, package: { name: 'Week', days: 7, price: 40 }, status: 'active' as const, open: true, counted: true, startsAt: from(-24), payment: { method: 'momo' as const, paidAt: new Date() }, by: 'esi@example.com' };
  const boost = (name: string, change: object) => ProductBoost.create({ ...base, product: new mongoose.Types.ObjectId(ids[name]!), productName: name, ...change });
  await boost('Kale', { endsAt: from(50) });
  await boost('Okra', { endsAt: from(-1) });
  await StoreBoost.create({ ...base, storeName: 'Lake Farm', endsAt: from(20) });
  await countBoosts({ items: [{ what: 'opened', place: 'vendors', store: 'lake-farm' }, { what: 'seen', place: 'home', store: 'lake-farm' }] }, 'Mozilla/5.0 Chrome/140');
  const two = await summary();
  assert.deepEqual([two.runningCount, two.canBoost, two.running.map((entry: { storeName?: string; productName?: string }) => entry.storeName ?? entry.productName)], [2, { product: true, store: false }, ['Lake Farm', 'Kale']]);
  assert.deepEqual([two.running[0].results, two.running[1].results, two.running[0].package], [{ views: 1, clicks: 1 }, { views: 0, clicks: 0 }, { name: 'Week', days: 7 }]);
  assert.deepEqual(Object.keys(two.running[1]).sort(), ['_id', 'endsAt', 'kind', 'package', 'productName', 'results', 'startsAt'], 'nothing about the payment or who bought it');
  await boost('Pepper', { endsAt: from(90), counted: undefined });
  await boost('Garden egg', { status: 'awaiting-payment', endsAt: null, startsAt: null });
  const full = await summary();
  assert.deepEqual([full.runningCount, full.running.length, full.canBoost], [3, 2, { product: false, store: false }], 'three open boosts: the limit');
  assert.equal((await ProductBoost.findOne({ productName: 'Okra' }).lean())!.status, 'active', 'it only reads');

  // Nothing in stock: nothing to offer.
  await Promise.all([clearBoosts(), StoreBoost.deleteMany({}), BoostCount.deleteMany({})]);
  await Product.updateMany({ vendorId: lakeId }, { $set: { stock: 0 } });
  assert.deepEqual(await can(), { product: false, store: false });
  await Product.updateMany({ _id: { $in: Object.values(ids) } }, { $set: { stock: 10 } });
  await saveBoosts({ enabled: true, maxPerSeller: 3, packages }).expect(200);
});

test('views and openings: only of running, counted boosts, in their own places, and only the seller reads them', async () => {
  await Promise.all([clearBoosts(), StoreBoost.deleteMany({}), BoostCount.deleteMany({})]);
  await Product.updateMany({ _id: { $in: Object.values(ids) } }, { $set: { stock: 10 } });
  const HOUR = 3_600_000, now = new Date('2026-06-15T10:00:00Z'), at = (hours: number) => new Date(now.getTime() + hours * HOUR);
  const base = { vendorId: lakeId, package: { name: 'Week', days: 7, price: 40 }, status: 'active' as const, open: true, counted: true, startsAt: at(-24), endsAt: at(24), payment: { method: 'momo' as const, paidAt: now }, by: 'x' };
  const boost = (name: string, change = {}) => ProductBoost.create({ ...base, product: new mongoose.Types.ObjectId(ids[name]!), productName: name, ...change });
  const kale = await boost('Kale'), okra = await boost('Okra', { counted: undefined }), store = await StoreBoost.create({ ...base, storeName: 'Lake Farm' });
  const phone = 'Mozilla/5.0 (Linux; Android 14) Chrome/140';
  const item = (what: string, place: string, name = 'Kale') => ({ what, place, product: ids[name] });
  const shop = (what: string, place: string, slug = 'lake-farm') => ({ what, place, store: slug });
  const count = (items: unknown, agent = phone, when = now) => countBoosts({ items }, agent, when);
  const rows = async (id: mongoose.Types.ObjectId) => (await BoostCount.find({ boost: id }).sort({ day: 1, place: 1 }).lean()).map((row) => [row.day.toISOString().slice(0, 10), row.kind, row.place, row.views, row.clicks]);

  await count([item('seen', 'home'), item('seen', 'home'), item('opened', 'home'), item('seen', 'search'), shop('seen', 'vendors'), item('seen', 'home', 'Okra'), item('seen', 'home', 'Pepper'), shop('seen', 'home', 'hill-farm'), shop('seen', 'home', 'nobody')]);
  assert.deepEqual(await rows(kale._id), [['2026-06-15', 'product', 'home', 1, 1], ['2026-06-15', 'product', 'search', 1, 0]], 'the same thing twice in one request is one');
  assert.deepEqual(await rows(store._id), [['2026-06-15', 'store', 'vendors', 1, 0]]);
  assert.equal(await BoostCount.countDocuments(), 3, 'nothing for an uncounted boost, one without a boost, or an unknown store');

  // Many shoppers at once, on a day without a total yet.
  await Promise.all(Array.from({ length: 12 }, () => count([item('seen', 'home'), item('seen', 'category'), shop('seen', 'home')], phone, at(20))));
  assert.deepEqual((await rows(kale._id)).slice(2), [['2026-06-16', 'product', 'category', 12, 0], ['2026-06-16', 'product', 'home', 12, 0]]);
  assert.deepEqual((await rows(store._id))[1], ['2026-06-16', 'store', 'home', 12, 0]);

  // Robots, and moments outside the paid time.
  const total = async () => (await BoostCount.aggregate<{ all: number }>([{ $group: { _id: null, all: { $sum: { $add: ['$views', '$clicks'] } } } }]))[0]!.all;
  const before = await total();
  for (const robot of ['', 'Googlebot/2.1', 'facebookexternalhit/1.1', 'HeadlessChrome/140']) await count([item('seen', 'home')], robot);
  await count([item('seen', 'home')], phone, at(-25));
  await count([item('seen', 'home')], phone, at(24.2));
  assert.equal(await total(), before);
  // A page left open: a few minutes after the end still count on the last day, unless GreenFarm stopped it.
  await ProductBoost.updateOne({ _id: kale._id }, { $set: { status: 'ended', endsAt: new Date('2026-06-17T00:00:00Z') }, $unset: { open: 1 } });
  await count([item('opened', 'search')], phone, new Date('2026-06-17T00:04:00Z'));
  assert.deepEqual((await rows(kale._id)).at(-1), ['2026-06-16', 'product', 'search', 0, 1]);
  await ProductBoost.updateOne({ _id: kale._id }, { $set: { status: 'stopped' } });
  await count([item('seen', 'home')], phone, at(1));
  assert.equal(await total(), before + 1);

  // The public address: anyone, no answer, and nothing odd gets in.
  const say = (body: object) => visitor.post('/api/home/shown').set(header).set('User-Agent', phone).send(body);
  await StoreBoost.updateOne({ _id: store._id }, { $set: { startsAt: new Date(Date.now() - HOUR), endsAt: new Date(Date.now() + 48 * HOUR) } });
  const answer = await say({ items: [shop('opened', 'vendors')] }).expect(204);
  assert.equal(answer.text, '');
  assert.equal(await total(), before + 2);
  const bad: unknown[] = [undefined, [], 'x', [null], [{}], [item('bought', 'home')], [item('seen', 'vendors')], [shop('seen', 'search')], [item('seen', 'moon')], [{ what: 'seen', place: 'home', product: { $ne: '' } }], [{ what: 'seen', place: 'home', store: { $gt: '' } }],
    [item('seen', 'home'), { what: 'seen' }], Array.from({ length: MAX_ITEMS + 1 }, () => item('seen', 'home'))];
  for (const items of bad) await say({ items }).expect(400);
  assert.equal(await total(), before + 2);

  // The seller reads its own; boosts from before counting say null, and nobody else gets the numbers.
  const listed = (await overview()).boosts as { _id: string; results: unknown }[];
  const results = (id: unknown) => listed.find((entry) => entry._id === String(id))!.results;
  assert.deepEqual(results(kale._id), { views: 26, clicks: 2, places: [{ place: 'home', views: 13, clicks: 1 }, { place: 'category', views: 12, clicks: 0 }, { place: 'search', views: 1, clicks: 1 }] });
  assert.equal(results(okra._id), null);
  assert.deepEqual(results(store._id), { views: 13, clicks: 1, places: [{ place: 'home', views: 12, clicks: 0 }, { place: 'vendors', views: 1, clicks: 1 }] });
  await hillOwner.get('/api/vendors/lake-farm/boosts').expect(404);
  assert.ok((await visitor.get('/api/home/sponsored').expect(200)).body.products.every((card: object) => !('results' in card) && !('counted' in card)));

  // A new boost is counted from its first moment, and starts at nothing.
  await Promise.all([clearBoosts(), StoreBoost.deleteMany({}), BoostCount.deleteMany({})]);
  await buy({ productId: ids.Kale, packageId: await packageId('One week'), ...momo }).expect(201);
  const { payment } = (await ProductBoost.findOne({}).lean())!;
  const waiting = (await overview()).boosts[0];
  assert.equal(waiting.results, null, 'not started');
  paystackSays(payment.reference!, { status: 'success' });
  await settleBoostPayment(payment.reference!);
  assert.deepEqual((await overview()).boosts[0].results, { views: 0, clicks: 0, places: [] });
  await clearBoosts();
});
