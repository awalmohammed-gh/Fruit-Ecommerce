/**
 * Brand advert packages from request to renewal (services/brandAdverts.ts approveEnquiry, brandPay.ts, brandEmails.ts),
 * against an isolated in-memory MongoDB, never the real database. Paystack is a small fake server: no real key and no
 * real money. Emails are kept in a list. Covers approving, the private link, paying once, wrong and double money, late
 * and unpaid adverts, sending back, renewing, the reminder, and deleting adverts, requests and brands.
 */
import assert from 'node:assert/strict';
import { createHmac, randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import Brand from '../models/Brand.js';
import BrandCampaign from '../models/BrandCampaign.js';
import BrandEnquiry from '../models/BrandEnquiry.js';
import { USUAL_PACKAGES } from '../models/BrandSettings.js';
import Notification from '../models/Notification.js';
import PlatformOperation from '../models/PlatformOperation.js';
import RateLimit from '../models/RateLimit.js';
import { payCode } from '../services/brandEmails.js';
import { remindBrands } from '../services/brandPay.js';
import { browser } from './agent.js';
import { header } from './partners.js';

const SECRET = 'sk_test_onlyForAutomatedTests', DAY = 86_400_000;
const adminLogin = { email: 'owner@greenfarm.test', password: 'Static-admin-pass' };
type Agent = ReturnType<typeof browser>;
let app: ReturnType<typeof createApp>, database: MongoMemoryReplSet, admin: Agent, marketing: Agent, visitor: Agent;
const emails: { to: string; subject: string; text: string }[] = [];

const transactions = new Map<string, { status: string; amount: number; currency: string }>();
const opened: { reference: string; amount: number; email: string; callback_url: string }[] = [];
let down = false;
const fake: Server = createServer((req, res) => {
  const answer = (status: number, body: object) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
  let raw = '';
  req.on('data', (chunk) => { raw += chunk; });
  req.on('end', () => {
    if (down) return answer(500, { status: false, message: 'Down' });
    if (req.headers.authorization !== `Bearer ${SECRET}`) return answer(401, { status: false, message: 'Invalid key' });
    if (req.url === '/transaction/initialize') {
      const body = JSON.parse(raw);
      opened.push(body);
      transactions.set(body.reference, { status: 'abandoned', amount: body.amount, currency: body.currency });
      return answer(200, { status: true, data: { authorization_url: `https://checkout.paystack.com/${body.reference}`, reference: body.reference } });
    }
    const reference = /^\/transaction\/verify\/(.+)$/.exec(req.url ?? '')?.[1], found = reference && transactions.get(reference);
    return found ? answer(200, { status: true, data: { ...found, reference } }) : answer(400, { status: false, message: 'Transaction reference not found' });
  });
});
const pays = (reference: string, change: object = {}) => transactions.set(reference, { ...transactions.get(reference)!, status: 'success', ...change });
function notice(reference: string) {
  const body = JSON.stringify({ event: 'charge.success', data: { reference, status: 'success' } });
  return request(app).post('/api/payments/paystack/webhook').set('Content-Type', 'application/json').set('x-paystack-signature', createHmac('sha512', SECRET).update(body).digest('hex')).send(body).expect(200);
}

const at = (days: number) => new Date(Date.now() + days * DAY).toISOString().slice(0, 16);
const picture = (name: string) => `https://res.cloudinary.com/demo/image/upload/${name}.jpg`;
const post = (agent: Agent, address: string, body: object = {}) => agent.post(address).set(header).send(body);
const requests = '/api/admin/marketplace/brand-enquiries', campaigns = '/api/admin/marketplace/brand-campaigns';
const PRICES: Record<string, number> = { starter: 100, standard: 250, premium: 0, full: 900 };
const save = (room = 5) => admin.put('/api/admin/marketplace/brand-settings').set(header).send({
  packages: USUAL_PACKAGES.map((entry) => ({ ...entry, price: PRICES[entry.key] })), designFee: 80, room: { 'home-banner': room, 'home-row': room, category: room },
}).expect(200);
/** A request as the public form keeps it, with its pictures already stored. */
const sent = (changes: object = {}) => BrandEnquiry.create({
  company: 'Golden Oil', contactName: 'Ama Boateng', email: 'ama@goldenoil.test', phone: '0241234567', website: 'https://goldenoil.test', message: 'Two litres for less',
  package: 'standard', packageName: 'Standard', places: ['home-row'], days: 14, price: 250, startsAt: new Date(`${at(5)}:00Z`), endsAt: new Date(`${at(19)}:00Z`), picture: picture('wide'), ...changes,
});
const approve = async (changes: object = {}, body: object = {}) => {
  const { _id } = await sent(changes);
  return (await post(admin, `${requests}/${_id}/approve`, body).expect(200)).body as { campaign: { _id: string; state: string; price: number }; link: string; emailed: boolean };
};
const page = async (id: string) => (await post(visitor, '/api/content/brand-pay', { code: payCode(id) }).expect(200)).body;
const start = (id: string) => post(visitor, '/api/content/brand-pay/start', { code: payCode(id) });
const last = () => opened.at(-1)!;
/** Emails go out in the background, just after the answer. */
async function mail(subject: RegExp) {
  for (let tries = 0; tries < 50; tries += 1) {
    const found = emails.findLast((entry) => subject.test(entry.subject));
    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`No email ${subject}`);
}

before(async () => {
  await new Promise<void>((resolve) => fake.listen(0, '127.0.0.1', resolve));
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('brand_packages'));
  app = createApp({
    jwtSecret: randomBytes(48).toString('hex'), origins: ['https://shop.greenfarm.test'], siteUrl: 'https://shop.greenfarm.test', authLimit: 10_000, secureCookies: false, sameSite: 'lax', admin: adminLogin, verifySignUps: false,
    email: { from: 'GreenFarm <hello@greenfarm.test>', transport: { name: 'memory', send: async ({ to, subject, text }) => { emails.push({ to, subject, text }); } } },
    paystack: { secretKey: SECRET, apiUrl: `http://127.0.0.1:${(fake.address() as AddressInfo).port}` },
  });
  [admin, marketing, visitor] = [browser(app), browser(app), browser(app)];
  await admin.post('/api/auth/admin/login').set(header).send(adminLogin).expect(200);
  const login = { email: 'marketing@greenfarm.test', password: 'Temporary-pass-123' };
  await admin.post('/api/admin/administrators').set(header).send({ fullName: 'Office Staff', email: login.email, temporaryPassword: login.password, permissions: ['marketplace:manage'] }).expect(201);
  await marketing.post('/api/auth/admin/login').set(header).send(login).expect(200);
  await marketing.patch('/api/admin/account/password').set(header).send({ currentPassword: login.password, newPassword: 'Permanent-pass-456', confirmPassword: 'Permanent-pass-456' }).expect(200);
});
after(async () => { await mongoose.disconnect(); await database?.stop(); await new Promise((resolve) => fake.close(resolve)); });
beforeEach(async () => {
  await Promise.all([Brand, BrandCampaign, BrandEnquiry, Notification, RateLimit].map((model) => (model as typeof Brand).deleteMany({})));
  [emails.length, opened.length, down] = [0, 0, false];
  await save();
});

test('approving a request is all there is to do: the brand is asked to pay, pays, and the advert is scheduled', async () => {
  const enquiry = await sent();
  await post(marketing, `${requests}/${enquiry._id}/approve`).expect(403);
  const { campaign, link, emailed } = (await post(admin, `${requests}/${enquiry._id}/approve`).expect(200)).body;
  assert.deepEqual([campaign.state, campaign.price, campaign.places, campaign.packageName, campaign.alt, campaign.link, campaign.tries], ['awaiting-payment', 250, ['home-row'], 'Standard', 'Two litres for less', 'https://goldenoil.test', undefined]);
  assert.deepEqual([campaign.wideImage, campaign.phoneImage], [picture('wide'), picture('wide')], 'one picture is enough');
  assert.equal(new Date(campaign.payBy).getTime() > Date.now() + 2.9 * DAY, true);
  await post(admin, `${requests}/${enquiry._id}/approve`).expect(409);
  assert.deepEqual([await Brand.countDocuments(), await BrandCampaign.countDocuments(), (await BrandEnquiry.findById(enquiry._id).lean())!.status], [1, 1, 'approved']);
  const asked = await mail(/approved/);
  assert.ok(emailed && asked.to === 'ama@goldenoil.test' && asked.text.includes('250.00') && asked.text.includes(link));
  assert.equal(link, `https://shop.greenfarm.test/promote-your-brand/pay#${payCode(campaign._id)}`);

  const shown = await page(campaign._id);
  assert.deepEqual([shown.state, shown.price, shown.paid, shown.online, shown.renew], ['awaiting-payment', 250, false, true, null]);
  assert.ok(!/@|024123/.test(JSON.stringify(shown)), 'no contact details');
  const { url } = (await start(campaign._id).expect(200)).body;
  assert.equal(url, `https://checkout.paystack.com/${last().reference}`);
  assert.deepEqual([last().amount, last().email, last().callback_url], [25_000, 'ama@goldenoil.test', 'https://shop.greenfarm.test/promote-your-brand/pay']);
  assert.equal((await start(campaign._id).expect(200)).body.url, url, 'the unfinished page is used again');
  assert.equal(opened.length, 1);
  assert.deepEqual([(await page(campaign._id)).paid, (await page(campaign._id)).started], [false, true]);

  pays(last().reference);
  await Promise.all([notice(last().reference), notice(last().reference)]);
  await notice(last().reference);
  const saved = (await BrandCampaign.findById(campaign._id).lean())!;
  assert.deepEqual([saved.payment!.method, saved.payment!.amount, saved.payment!.confirmedBy, saved.history.filter((event) => event.action === 'payment-confirmed').length], ['paystack', 250, 'Paystack', 1]);
  assert.equal((await page(campaign._id)).state, 'scheduled');
  await start(campaign._id).expect(409);
  assert.match((await mail(/Thank you/)).text, /250\.00/);
  assert.equal(await Notification.countDocuments({ title: 'A brand has paid' }), 1);
  assert.match((await post(admin, `/api/admin/finance/brand-payments/${campaign._id}/undo`, { reason: 'By mistake' }).expect(409)).body.message, /Paystack has this money/);
});

test('the private link opens only its own advert', async () => {
  const { campaign } = await approve(), other = await approve({ company: 'Fresh Milk' });
  const code = payCode(campaign._id);
  for (const wrong of ['', 'x', campaign._id, `${campaign._id}.${'a'.repeat(43)}`, `${other.campaign._id}.${code.slice(25)}`, payCode(new mongoose.Types.ObjectId()), { $gt: '' }])
    for (const address of ['', '/start', '/renew']) await post(visitor, `/api/content/brand-pay${address}`, { code: wrong }).expect(404);
  assert.equal((await post(visitor, '/api/content/brand-pay', { code })).headers['cache-control'], 'no-store');
});

test('staff add only what the brand left open', async () => {
  const open = await sent({ package: '', packageName: '', places: [], days: undefined, price: undefined, endsAt: undefined, website: '' }), address = `${requests}/${open._id}/approve`;
  for (const [body, message] of [
    [{}, /Choose the package/], [{ package: 'gold' }, /Choose the package/], [{ package: 'premium', link: '/products' }, /price must be/], [{ package: 'full' }, /where the advert leads/], [{ package: 'full', link: 'javascript:alert(1)' }, /https/],
    [{ package: 'full', link: '/products', start: at(-1) }, /start has passed/],
  ] as const) assert.match((await post(admin, address, body).expect(400)).body.message, message, JSON.stringify(body));
  const { campaign } = (await post(admin, address, { package: 'full', link: '/products', wideImage: picture('mine'), price: 1 }).expect(200)).body;
  assert.deepEqual([campaign.places.length, campaign.price, campaign.link, campaign.wideImage], [3, 900, '/products', picture('wide')], "its own picture and the package's price are used");

  const design = await sent({ company: 'Fresh Milk', design: true, price: 330 }), made = `${requests}/${design._id}/approve`;
  assert.match((await post(admin, made, {}).expect(400)).body.message, /Add the picture/);
  const done = (await post(admin, made, { wideImage: picture('made'), phoneImage: picture('made-phone') }).expect(200)).body.campaign;
  assert.deepEqual([done.wideImage, done.phoneImage, done.price], [picture('made'), picture('made-phone'), 330]);

  const priceless = await approve({ company: 'No price', package: 'premium', packageName: 'Premium', places: ['home-banner'], days: 30, price: undefined }, { price: 700 });
  assert.equal(priceless.campaign.price, 700);
  await Brand.updateOne({ name: 'Golden Oil' }, { status: 'suspended' });
  await post(admin, `${requests}/${(await sent())._id}/approve`).expect(409);
});

test('two approvals at once make one advert', async () => {
  const { _id } = await sent();
  const answers = await Promise.all([1, 2].map(() => post(admin, `${requests}/${_id}/approve`)));
  assert.deepEqual(answers.map(({ status }) => status).sort(), [200, 409]);
  assert.equal(await BrandCampaign.countDocuments(), 1);
});

test('sending back tells the brand why, and nothing runs', async () => {
  const { _id } = await sent();
  await post(marketing, `${requests}/${_id}/send-back`, { reason: 'The picture is blurred' }).expect(403);
  await post(admin, `${requests}/${_id}/send-back`, { reason: 'no' }).expect(400);
  assert.equal((await post(admin, `${requests}/${_id}/send-back`, { reason: 'The picture is blurred' }).expect(200)).body.enquiry.status, 'sent-back');
  assert.match((await mail(/needs a change/)).text, /The picture is blurred/);
  await post(admin, `${requests}/${_id}/approve`).expect(409);
  assert.equal(await BrandCampaign.countDocuments(), 0);
});

test('money that is wrong, comes twice or comes for a cancelled advert is never added', async () => {
  const { campaign } = await approve();
  await start(campaign._id).expect(200);
  pays(last().reference, { amount: 100 });
  await notice(last().reference);
  assert.equal((await page(campaign._id)).paid, false);
  assert.match((await Notification.findOne({ title: 'Advert payment to check' }).lean())!.message, /reported 1 GHS, the price is 250/);
  // A failed one lets the brand try again.
  await start(campaign._id).expect(200);
  const failed = last().reference;
  transactions.set(failed, { ...transactions.get(failed)!, status: 'failed' });
  await start(campaign._id).expect(200);
  assert.notEqual(last().reference, failed);
  // An old page, paid after a newer one.
  const newer = last().reference;
  await BrandCampaign.updateOne({ _id: campaign._id, 'tries.reference': newer }, { $set: { 'tries.$.at': new Date(Date.now() - 2 * DAY) } });
  await start(campaign._id).expect(200);
  pays(last().reference); await notice(last().reference);
  pays(newer); await notice(newer);
  assert.equal((await BrandCampaign.findById(campaign._id).lean())!.payment!.reference, last().reference);
  assert.equal(await Notification.countDocuments({ title: 'Advert payment to check' }), 2);

  const gone = await approve({ company: 'Fresh Milk' });
  await start(gone.campaign._id).expect(200);
  await post(marketing, `${campaigns}/${gone.campaign._id}/cancel`, { reason: 'The brand asked' }).expect(200);
  pays(last().reference); await notice(last().reference);
  assert.deepEqual([(await page(gone.campaign._id)).state, (await page(gone.campaign._id)).paid], ['cancelled', false]);
  await start(gone.campaign._id).expect(409);
  await notice('GF-BRD00000000-0123456789');
});

test('when Paystack is down nothing breaks and the brand is told', async () => {
  const { campaign } = await approve();
  down = true;
  assert.match((await start(campaign._id).expect(502)).body.message, /isn't working right now.*call us/);
  assert.equal((await page(campaign._id)).state, 'awaiting-payment');
  down = false;
  await start(campaign._id).expect(200);
});

test('unpaid after three days leaves its place; it may still pay while there is room', async () => {
  await save(1);
  const { campaign } = await approve();
  assert.equal((await post(admin, `${requests}/${(await sent({ company: 'Fresh Milk' }))._id}/approve`).expect(409)).body.message.includes('full'), true, 'the place is kept meanwhile');
  const late = () => BrandCampaign.updateOne({ _id: campaign._id }, { $set: { payBy: new Date(Date.now() - 1000) } });
  await late();
  assert.equal((await page(campaign._id)).state, 'unpaid');
  await start(campaign._id).expect(200);
  assert.equal((await page(campaign._id)).state, 'awaiting-payment', 'the place is kept while it pays');
  await late();
  const other = (await post(admin, `${requests}/${(await BrandEnquiry.findOne({ company: 'Fresh Milk' }).lean())!._id}/approve`).expect(200)).body.campaign;
  assert.match((await start(campaign._id).expect(409)).body.message, /Another brand has taken this place/);
  await post(marketing, `${campaigns}/${campaign._id}/pay-link`).expect(409);
  // Money already on its way is never refused: the advert runs, and the office knows there is one more.
  pays(last().reference); await notice(last().reference);
  assert.equal((await page(campaign._id)).state, 'scheduled');
  assert.equal(await Notification.countDocuments({ title: 'One advert more than there is room for' }), 1);
  // Staff send a link again, with new days to pay when they were over.
  await BrandCampaign.updateOne({ _id: other._id }, { $set: { payBy: new Date(Date.now() - 1000) } });
  await save(5);
  emails.length = 0;
  assert.equal((await post(marketing, `${campaigns}/${other._id}/pay-link`).expect(200)).body.emailed, true);
  await mail(/approved/);
  assert.equal((await page(other._id)).state, 'awaiting-payment');
  await post(marketing, `${campaigns}/${campaign._id}/pay-link`).expect(409);
});

test('paid after its start, it starts then and keeps all its days', async () => {
  const { campaign } = await approve();
  const now = Date.now();
  await BrandCampaign.updateOne({ _id: campaign._id }, { $set: { startsAt: new Date(now - DAY), endsAt: new Date(now + 13 * DAY) } });
  await start(campaign._id).expect(200);
  pays(last().reference);
  const shown = await page(campaign._id); // the brand comes back before Paystack's notice
  assert.deepEqual([shown.state, shown.paid, Date.parse(shown.endsAt) - Date.parse(shown.startsAt)], ['running', true, 14 * DAY]);
  assert.ok(Math.abs(Date.parse(shown.startsAt) - Date.now()) < 60_000);
  assert.deepEqual((await visitor.get('/api/content/brand-pictures').expect(200)).body.pictures.map(({ id }: { id: string }) => id), [campaign._id], 'shoppers see it, nobody did anything');
});

test('a brand is reminded once and renews with one tap, then pays again', async () => {
  const { campaign } = await approve({ design: true, price: 330 }, { wideImage: picture('made') });
  await start(campaign._id).expect(200); pays(last().reference); await notice(last().reference);
  assert.equal((await page(campaign._id)).renew, null, 'not before it runs');
  await post(visitor, '/api/content/brand-pay/renew', { code: payCode(campaign._id) }).expect(409);
  const endsAt = new Date(Date.now() + 2 * DAY);
  await BrandCampaign.updateOne({ _id: campaign._id }, { $set: { startsAt: new Date(Date.now() - 12 * DAY), endsAt } });
  assert.deepEqual((await Promise.all([remindBrands(), remindBrands()])).reduce((sum, count) => sum + count), 1);
  assert.equal(await remindBrands(), 0);
  const reminder = await mail(/ends soon/);
  assert.ok(reminder.to === 'ama@goldenoil.test' && reminder.text.includes(payCode(campaign._id)) && /nothing is charged/.test(reminder.text));

  assert.deepEqual((await page(campaign._id)).renew, { price: 250, days: 14, startsAt: endsAt.toISOString() }, 'no design fee again');
  const taps = await Promise.all([1, 2].map(() => post(visitor, '/api/content/brand-pay/renew', { code: payCode(campaign._id) }).expect(200)));
  assert.equal(taps[0]!.body.code, taps[1]!.body.code);
  const next = (await BrandCampaign.findOne({ renews: campaign._id }).lean())!;
  assert.deepEqual([next.status, next.payment, next.price, next.wideImage, next.startsAt.getTime(), next.endsAt.getTime()], ['approved', undefined, 250, picture('made'), endsAt.getTime(), endsAt.getTime() + 14 * DAY]);
  const old = await page(campaign._id);
  assert.deepEqual([old.renew, old.next], [null, payCode(next._id)]);
  assert.equal((await page(String(next._id))).state, 'awaiting-payment', 'nothing is charged by itself');
  await start(String(next._id)).expect(200); pays(last().reference); await notice(last().reference);
  assert.equal((await page(String(next._id))).state, 'scheduled');
  // Agreed by hand, stopped or long over: not here.
  for (const change of [{ package: '' }, { status: 'cancelled' }, { endsAt: new Date(Date.now() - 31 * DAY), startsAt: new Date(Date.now() - 40 * DAY) }]) {
    await BrandCampaign.deleteMany({ renews: campaign._id });
    const before = (await BrandCampaign.findById(campaign._id).lean())!;
    await BrandCampaign.updateOne({ _id: campaign._id }, { $set: change });
    await post(visitor, '/api/content/brand-pay/renew', { code: payCode(campaign._id) }).expect(409);
    await BrandCampaign.updateOne({ _id: campaign._id }, { $set: { package: before.package, status: before.status } });
  }
});

test('an advert prepared by hand gets the same payment link when it is approved', async () => {
  const brand = (await post(admin, '/api/admin/marketplace/brands', { name: 'By hand', contactName: 'Kofi Mensah', email: 'kofi@hand.test', phone: '0241112223' }).expect(201)).body.brand;
  const { _id } = (await post(marketing, campaigns, { brand: brand._id, name: 'Special', places: ['home-row'], start: at(4), days: 10, wideImage: picture('a'), phoneImage: picture('b'), alt: 'A', link: '/products', price: 60 }).expect(201)).body.campaign;
  await post(marketing, `${campaigns}/${_id}/submit`).expect(200);
  assert.ok((await post(admin, `${campaigns}/${_id}/approve`).expect(200)).body.link.endsWith(payCode(_id)));
  assert.equal((await mail(/approved/)).to, 'kofi@hand.test');
  await post(marketing, `${campaigns}/${_id}/reopen`).expect(200);
  await start(_id).expect(409);
});

test('deleting: unpaid is erased, a started payment or a paid advert only leaves the list, a paid one must be over', async () => {
  const remove = (id: string, agent = admin) => agent.delete(`${campaigns}/${id}`).set(header);
  const listed = async (query = '') => ((await admin.get(`${campaigns}${query}`).expect(200)).body.campaigns as { _id: string; deletion: string | null; tries?: unknown }[]);
  const paidOnRecord = async () => ((await admin.get('/api/admin/finance/brand-payments').expect(200)).body.campaigns as { _id: string }[]).map((row) => row._id);

  // Never paid: gone, and its link with it. Only the Super Admin.
  const never = (await approve()).campaign._id;
  await remove(never, marketing).expect(403);
  assert.equal((await listed())[0]!.deletion, 'erased');
  assert.equal((await remove(never).expect(200)).body.result, 'erased');
  assert.equal(await BrandCampaign.countDocuments(), 0);
  await post(visitor, '/api/content/brand-pay', { code: payCode(never) }).expect(404);
  await remove(never).expect(404);

  // A payment was started: hidden and cancelled. The money that still comes brings it back for the office to look at.
  const started = (await approve({ company: 'Fresh Milk' })).campaign._id;
  await start(started).expect(200);
  const [row] = await listed();
  assert.deepEqual([row!.deletion, row!.tries], ['hidden', undefined]);
  assert.equal((await remove(started).expect(200)).body.result, 'hidden');
  assert.deepEqual([(await listed()).length, (await listed('?deleted=1')).map((entry) => entry._id)], [0, [started]]);
  await start(started).expect(409);
  await post(admin, `${campaigns}/${started}/cancel`, { reason: 'Not needed' }).expect(409);
  pays(last().reference); await notice(last().reference);
  assert.deepEqual([(await listed()).map((entry) => entry._id), await Notification.countDocuments({ title: 'Advert payment to check' })], [[started], 1]);

  // Money that arrived just before deleting counts: it is paid and has still to run, so it stays.
  const quick = (await approve({ company: 'Quick Rice' })).campaign._id;
  await start(quick).expect(200);
  pays(last().reference);
  assert.match((await remove(quick).expect(409)).body.message, /Cancel it first/);
  assert.ok((await BrandCampaign.findById(quick).lean())!.payment);

  // Cancelled: it leaves the list, its payment stays with Finance, and it can come back once.
  await post(marketing, `${campaigns}/${quick}/cancel`, { reason: 'The brand asked' }).expect(200);
  assert.equal((await remove(quick).expect(200)).body.result, 'hidden');
  assert.ok(!(await listed()).some((entry) => entry._id === quick) && (await paidOnRecord()).includes(quick));
  await post(marketing, `${campaigns}/${quick}/restore`).expect(403);
  await post(admin, `${campaigns}/${quick}/restore`).expect(200);
  await post(admin, `${campaigns}/${quick}/restore`).expect(404);
  assert.ok((await listed()).some((entry) => entry._id === quick));
  // Over: the same, and it can't be renewed from its link while it is deleted.
  const over = (await approve({ company: 'Old Tea' })).campaign._id;
  await start(over).expect(200); pays(last().reference); await notice(last().reference);
  await BrandCampaign.updateOne({ _id: over }, { $set: { startsAt: new Date(Date.now() - 15 * DAY), endsAt: new Date(Date.now() - DAY) } });
  assert.ok((await page(over)).renew);
  assert.equal((await remove(over).expect(200)).body.result, 'hidden');
  assert.equal((await page(over)).renew, null);

  const log = await PlatformOperation.find({ action: { $in: ['advert-deleted', 'advert-restored'] } }).sort({ _id: 1 }).lean();
  assert.deepEqual(log.map((entry) => [entry.action, entry.status, entry.actorEmail]), [
    ['advert-deleted', 'erased', adminLogin.email], ['advert-deleted', 'hidden', adminLogin.email], ['advert-deleted', 'hidden', adminLogin.email],
    ['advert-restored', undefined, adminLogin.email], ['advert-deleted', 'hidden', adminLogin.email],
  ]);
});

test('a campaign saved before online payment existed is listed and can be deleted', async () => {
  const { campaign } = await approve();
  await BrandCampaign.collection.updateOne({ _id: new mongoose.Types.ObjectId(campaign._id) }, { $unset: { tries: 1 } });
  assert.equal((await admin.get(campaigns).expect(200)).body.campaigns[0].deletion, 'erased');
  assert.equal((await page(campaign._id)).started, false);
  assert.equal((await admin.delete(`${campaigns}/${campaign._id}`).set(header).expect(200)).body.result, 'erased');
});

test('deleting requests that are over, and brands without campaigns', async () => {
  const open = await sent(), closed = await sent({ company: 'Fresh Milk', status: 'closed' });
  const drop = (address: string, agent = admin) => agent.delete(address).set(header);
  await drop(`${requests}/${closed._id}`, marketing).expect(403);
  await drop(`${requests}/${open._id}`).expect(409);
  await drop(`${requests}/${closed._id}`).expect(200);
  assert.equal(await BrandEnquiry.countDocuments(), 1);

  const { campaign } = (await post(admin, `${requests}/${open._id}/approve`).expect(200)).body;
  const brand = (await Brand.findOne().lean())!._id, address = `/api/admin/marketplace/brands/${brand}`;
  await drop(address, marketing).expect(403);
  await drop(address).expect(409);
  assert.equal(await Brand.countDocuments(), 1, 'a refused delete keeps the brand');
  await drop(`${campaigns}/${campaign._id}`).expect(200);
  await drop(address).expect(200);
  assert.equal(await Brand.countDocuments(), 0);
});
