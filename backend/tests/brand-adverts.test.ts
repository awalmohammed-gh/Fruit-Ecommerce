/**
 * Brand advertising, step 1 (services/brandAdverts.ts) against an isolated in-memory MongoDB replica set, never the real
 * database: the public request form, brands, campaigns, who may approve, Finance's confirmation, states by date,
 * the audit log, and that nothing reaches shoppers.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import { requestLimits } from '../config/rateLimits.js';
import Brand from '../models/Brand.js';
import BrandCampaign from '../models/BrandCampaign.js';
import BrandEnquiry from '../models/BrandEnquiry.js';
import Category from '../models/Category.js';
import Notification from '../models/Notification.js';
import PlatformOperation from '../models/PlatformOperation.js';
import { campaignState } from '../services/brandAdverts.js';
import { browser } from './agent.js';
import { header } from './partners.js';

const adminLogin = { email: 'owner@greenfarm.test', password: 'Static-admin-pass' };
type Agent = ReturnType<typeof browser>;
let app: ReturnType<typeof createApp>, database: MongoMemoryReplSet, admin: Agent, marketing: Agent, finance: Agent, orders: Agent, visitor: Agent;
let brandId = '';

const DAY = 86_400_000;
const onDay = (offset: number) => new Date(Date.now() + offset * DAY).toISOString().slice(0, 10);
const picture = (name: string) => `https://res.cloudinary.com/demo/image/upload/${name}.jpg`;
const brand = { name: 'Golden Oil', contactName: 'Ama Boateng', email: 'ama@goldenoil.test', phone: '0241234567', website: 'https://goldenoil.test', business: 'Cooking oil', notes: 'Met at the fair' };
const campaign = (changes: object = {}) => ({
  brand: brandId, name: 'New year oil', places: ['home-banner', 'home-row'], startDay: onDay(-1), endDay: onDay(10), wideImage: picture('wide'), phoneImage: picture('phone'),
  alt: 'Golden Oil, two litres for less', link: 'https://goldenoil.test/offer', price: 500, ...changes,
});
const enquiry = (changes: object = {}) => ({ company: 'Fresh Milk Ltd', contactName: 'Yaw Osei', email: 'yaw@freshmilk.test', phone: '0201112223', places: ['home-row'], when: 'From March', budget: 'About GH₵1,000', message: 'We want to show our new milk.', ...changes });
const base = '/api/admin/marketplace/brand-campaigns', pay = '/api/admin/finance/brand-payments';
const post = (agent: Agent, address: string, body: object = {}) => agent.post(address).set(header).send(body);
const money = (changes: object = {}) => ({ method: 'bank', reference: 'GCB 778812', amount: 500, receivedOn: onDay(0), ...changes });
async function make(changes: object = {}) { return (await post(marketing, base, campaign(changes)).expect(201)).body.campaign as { _id: string; state: string }; }
async function approved(changes: object = {}) {
  const { _id } = await make(changes);
  await post(marketing, `${base}/${_id}/submit`).expect(200);
  await post(admin, `${base}/${_id}/approve`).expect(200);
  return _id;
}
const stateOf = async (id: string) => ((await marketing.get(base).expect(200)).body.campaigns as { _id: string; state: string }[]).find((row) => row._id === id)!.state;

async function operator(mail: string, permissions: string[]) {
  const agent = browser(app), temporaryPassword = 'Temporary-pass-123';
  await admin.post('/api/admin/administrators').set(header).send({ fullName: 'Office Staff', email: mail, temporaryPassword, permissions }).expect(201);
  await agent.post('/api/auth/admin/login').set(header).send({ email: mail, password: temporaryPassword }).expect(200);
  await agent.patch('/api/admin/account/password').set(header).send({ currentPassword: temporaryPassword, newPassword: 'Permanent-pass-456', confirmPassword: 'Permanent-pass-456' }).expect(200);
  return agent;
}

before(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('brand_adverts'));
  app = createApp({
    jwtSecret: randomBytes(48).toString('hex'), origins: ['https://shop.greenfarm.test'], authLimit: 10_000, secureCookies: false, sameSite: 'lax', admin: adminLogin,
    verifySignUps: false, requestLimits: { ...requestLimits, brandEnquiry: { max: 12, windowMs: 3_600_000 } },
  });
  [admin, visitor] = [browser(app), browser(app)];
  await admin.post('/api/auth/admin/login').set(header).send(adminLogin).expect(200);
  marketing = await operator('marketing@greenfarm.test', ['marketplace:manage']);
  finance = await operator('finance@greenfarm.test', ['finance:read', 'finance:write']);
  orders = await operator('orders@greenfarm.test', ['orders:read', 'orders:write']);
  await Category.create({ name: 'Oils', slug: 'oils' });
  brandId = (await post(marketing, '/api/admin/marketplace/brands', brand).expect(201)).body.brand._id;
});
after(async () => { await mongoose.disconnect(); await database?.stop(); });

test('a business can ask to advertise; it is only kept, and the owner is told', async () => {
  const sent = (await post(visitor, '/api/content/brand-enquiries', enquiry({ status: 'closed', handledBy: 'me' })).expect(201)).body;
  assert.deepEqual(Object.keys(sent), ['message'], 'nothing about the record goes back');
  const saved = await BrandEnquiry.findOne().lean();
  assert.deepEqual([saved!.company, saved!.status, saved!.handledBy], ['Fresh Milk Ltd', 'new', '']);
  assert.equal(await Notification.countDocuments({ recipient: 'admin', title: 'A brand wants to advertise' }), 1);
  assert.equal(await BrandCampaign.countDocuments(), 0);
  // A program that fills the hidden box gets the same answer, and nothing is kept.
  assert.deepEqual((await post(visitor, '/api/content/brand-enquiries', enquiry({ fax: '123' })).expect(201)).body, sent);
  assert.equal(await BrandEnquiry.countDocuments(), 1);
  for (const [bad, message] of [
    [{ company: '' }, /Company name is required/], [{ email: 'nope' }, /valid email/], [{ phone: 'abc' }, /valid phone/], [{ message: 'x'.repeat(1501) }, /at most 1500/],
    [{ website: 'javascript:alert(1)' }, /https:\/\//], [{ places: ['sidebar'] }, /where the advert goes/], [{ company: { $gt: '' } }, /isn't valid/],
  ] as const) assert.match((await post(visitor, '/api/content/brand-enquiries', enquiry(bad)).expect(400)).body.message, message);
  let status = 0;
  for (let tries = 0; tries < 8 && status !== 429; tries += 1) status = (await post(visitor, '/api/content/brand-enquiries', enquiry({ company: '' }))).status;
  assert.equal(status, 429, 'one address can only send a few');
});

test('staff read and close requests; others cannot', async () => {
  const [row] = (await marketing.get('/api/admin/marketplace/brand-enquiries').expect(200)).body.enquiries;
  const address = `/api/admin/marketplace/brand-enquiries/${row._id}`;
  assert.deepEqual((await admin.get('/api/admin/overview/badges')).body.badges.brandAdverts, { enquiries: 1, toApprove: 0 });
  await marketing.patch(address).set(header).send({ status: 'done' }).expect(400);
  assert.equal((await marketing.patch(address).set(header).send({ status: 'contacted' }).expect(200)).body.enquiry.handledBy, 'marketing@greenfarm.test');
  assert.equal((await admin.get('/api/admin/overview/badges')).body.badges.brandAdverts.enquiries, 0);
  for (const agent of [finance, orders]) await agent.get('/api/admin/marketplace/brand-enquiries').expect(403);
  await visitor.get('/api/admin/marketplace/brand-enquiries').expect(401);
});

test('brands: checked details, no doubles', async () => {
  const address = '/api/admin/marketplace/brands';
  assert.match((await post(marketing, address, { ...brand, name: ' golden   OIL ' }).expect(409)).body.message, /already there/);
  await post(marketing, address, { ...brand, name: 'Other', email: 'x' }).expect(400);
  await post(marketing, address, { ...brand, name: 'Other', website: 'http://plain.test' }).expect(400);
  await post(finance, address, { ...brand, name: 'Other' }).expect(403);
  const changed = (await marketing.put(`${address}/${brandId}`).set(header).send({ ...brand, notes: 'Called back', status: 'suspended', createdBy: 'x@y.z' }).expect(200)).body.brand;
  assert.deepEqual([changed.notes, changed.status, changed.createdBy, changed.key], ['Called back', 'active', 'marketing@greenfarm.test', undefined], 'only the form’s fields are taken');
});

test('a campaign is checked before it is saved', async () => {
  for (const [bad, message] of [
    [{ places: [] }, /where the advert goes/], [{ places: ['checkout'] }, /where the advert goes/], [{ brand: 'x' }, /Choose the brand/], [{ endDay: onDay(-2) }, /before the first day/],
    [{ endDay: onDay(800) }, /at most 366 days/], [{ startDay: '2026-02-31' }, /first day/], [{ price: 0 }, /price must be/], [{ price: 10.555 }, /price must be/], [{ price: '500' }, /price must be/],
    [{ link: 'javascript:alert(1)' }, /https:\/\//], [{ link: '//evil.test' }, /https:\/\//], [{ link: 'http://plain.test' }, /https:\/\//], [{ link: 'https://user:pw@evil.test' }, /https:\/\//],
    [{ wideImage: 'http://x.test/a.jpg' }, /HTTPS/], [{ places: ['category'], category: 'nope' }, /category from the list/],
  ] as const) assert.match((await post(marketing, base, campaign(bad)).expect(400)).body.message, message, JSON.stringify(bad));
  const own = await make({ places: ['category', 'home-row'], category: 'oils', link: '/products', status: 'approved', payment: money(), approvedBy: 'me' });
  const saved = (await BrandCampaign.findById(own._id).lean())!;
  assert.deepEqual([saved.status, saved.payment, saved.approvedBy, saved.category, saved.places.join()], ['draft', undefined, '', 'oils', 'home-row,category'], 'status and payment never come from the form');
  assert.equal(saved.endsAt.toISOString(), `${onDay(10)}T23:59:59.999Z`, 'to the end of the last day');
});

test('only the Super Admin approves, and only a finished draft is sent', async () => {
  const { _id } = await make({ wideImage: '', link: '' });
  assert.match((await post(marketing, `${base}/${_id}/submit`).expect(400)).body.message, /Add the wide picture, the link first/);
  await post(admin, `${base}/${_id}/approve`).expect(409);
  await marketing.put(`${base}/${_id}`).set(header).send(campaign()).expect(200);
  assert.equal((await post(marketing, `${base}/${_id}/submit`).expect(200)).body.campaign.state, 'submitted');
  assert.equal(await Notification.countDocuments({ recipient: 'admin', title: 'An advert needs your approval' }), 1);
  await marketing.put(`${base}/${_id}`).set(header).send(campaign()).expect(409);
  assert.match((await post(marketing, `${base}/${_id}/approve`).expect(403)).body.message, /super admin/i);
  await post(marketing, `${base}/${_id}/send-back`, { reason: 'No thank you' }).expect(403);
  await post(admin, `${base}/${_id}/send-back`, { reason: 'no' }).expect(400);
  const back = (await post(admin, `${base}/${_id}/send-back`, { reason: 'The picture is blurred' }).expect(200)).body.campaign;
  assert.deepEqual([back.state, back.history.at(-1).note], ['draft', 'The picture is blurred']);
  await post(marketing, `${base}/${_id}/submit`).expect(200);
  assert.equal((await admin.get('/api/admin/overview/badges')).body.badges.brandAdverts.toApprove, 1);
  assert.equal((await marketing.get('/api/admin/overview/badges')).body.badges.brandAdverts.toApprove, 0, 'only the Super Admin has it to do');
  assert.equal((await post(admin, `${base}/${_id}/approve`).expect(200)).body.campaign.state, 'awaiting-payment');
  await post(admin, `${base}/${_id}/approve`).expect(409);
});

test('it runs only once Finance has confirmed exactly the agreed money', async () => {
  const _id = await approved({ name: 'Paid one' }), confirm = `${pay}/${_id}/confirm`;
  await post(marketing, confirm, money()).expect(403);
  for (const [bad, message] of [
    [{ amount: 499.99 }, /agreed price is GH₵500.00/], [{ amount: 600 }, /agreed price/], [{ reference: 'a' }, /at least 3/], [{ method: 'iou' }, /how the money came/], [{ receivedOn: onDay(2) }, /future/],
  ] as const) assert.match((await post(finance, confirm, money(bad)).expect(400)).body.message, message);
  const draft = await make({ name: 'Not approved' });
  await post(finance, `${pay}/${draft._id}/confirm`, money()).expect(409);
  const paid = (await post(finance, confirm, money({ reference: 'gcb  778812' })).expect(200)).body.campaign;
  assert.deepEqual([paid.state, paid.payment.reference, paid.payment.confirmedBy], ['running', 'GCB 778812', 'finance@greenfarm.test']);
  await post(finance, confirm, money()).expect(409);
  const second = await approved({ name: 'Same number' });
  assert.match((await post(finance, `${pay}/${second}/confirm`, money()).expect(409)).body.message, /already used/);
  // Finance's list holds what they need, not the brand's contact details or the campaign's history.
  const rows = (await finance.get(pay).expect(200)).body.campaigns as Record<string, unknown>[];
  assert.ok(rows.some((row) => row._id === _id) && !rows.some((row) => row._id === draft._id));
  assert.ok(!JSON.stringify(rows).includes(brand.email) && !JSON.stringify(rows).includes(brand.phone) && rows.every((row) => !('history' in row)));
  for (const agent of [marketing, orders]) await agent.get(pay).expect(403);
  // Undone by mistake: stops until it is paid again, and the number can be used again.
  await post(finance, `${pay}/${_id}/undo`, { reason: '' }).expect(400);
  assert.equal((await post(finance, `${pay}/${_id}/undo`, { reason: 'Wrong customer' }).expect(200)).body.campaign.state, 'awaiting-payment');
  assert.equal((await post(finance, `${pay}/${second}/confirm`, money()).expect(200)).body.campaign.state, 'running');
});

test('two confirmations with the same number at once: one wins', async () => {
  const [one, two] = [await approved({ name: 'Race one' }), await approved({ name: 'Race two' })];
  const answers = await Promise.all([one, two].map((id) => post(finance, `${pay}/${id}/confirm`, money({ reference: 'RACE 1' }))));
  assert.deepEqual(answers.map((answer) => answer.status).sort(), [200, 409]);
});

test('changing an approved advert needs approval again, and a paid price is fixed', async () => {
  const id = await approved({ name: 'Change me' });
  await post(finance, `${pay}/${id}/confirm`, money({ reference: 'CHANGE 1' })).expect(200);
  assert.equal(await stateOf(id), 'running');
  await marketing.put(`${base}/${id}`).set(header).send(campaign({ link: 'https://other.test' })).expect(409);
  await post(marketing, `${base}/${id}/reopen`).expect(200);
  assert.equal(await stateOf(id), 'draft', 'it stops at once');
  assert.match((await marketing.put(`${base}/${id}`).set(header).send(campaign({ price: 600 })).expect(409)).body.message, /already paid/);
  await marketing.put(`${base}/${id}`).set(header).send(campaign({ link: 'https://other.test' })).expect(200);
  await post(marketing, `${base}/${id}/submit`).expect(200);
  assert.equal((await post(admin, `${base}/${id}/approve`).expect(200)).body.campaign.state, 'running', 'the payment is still there');
});

test('pausing, suspending the brand and cancelling stop an advert', async () => {
  const id = await approved({ name: 'Stop me' });
  await post(finance, `${pay}/${id}/confirm`, money({ reference: 'STOP 1' })).expect(200);
  await post(marketing, `${base}/${id}/resume`).expect(409);
  assert.equal((await post(marketing, `${base}/${id}/pause`).expect(200)).body.campaign.state, 'paused');
  assert.equal((await post(marketing, `${base}/${id}/resume`).expect(200)).body.campaign.state, 'running');
  const status = (value: string) => marketing.patch(`/api/admin/marketplace/brands/${brandId}/status`).set(header).send({ status: value }).expect(200);
  await status('suspended');
  assert.equal(await stateOf(id), 'brand-suspended');
  await post(marketing, base, campaign()).expect(409);
  await status('active');
  assert.equal(await stateOf(id), 'running');
  await post(marketing, `${base}/${id}/cancel`, { reason: 'The brand asked' }).expect(200);
  assert.equal(await stateOf(id), 'cancelled');
  for (const step of ['reopen', 'resume', 'pause', 'submit']) await post(marketing, `${base}/${id}/${step}`).expect(409);
  assert.ok((await BrandCampaign.findById(id).lean())!.payment, 'the money stays on record');
});

test('the dates start and stop an advert by themselves', () => {
  const now = new Date('2026-12-22T12:00:00Z'), row = { status: 'approved' as const, startsAt: new Date('2026-12-20T00:00:00Z'), endsAt: new Date('2026-12-25T23:59:59.999Z'), payment: {} };
  const at = (iso: string, change: object = {}, status = 'active') => campaignState({ ...row, ...change }, status, new Date(iso));
  assert.equal(campaignState(row, 'active', now), 'running');
  assert.deepEqual([at('2026-12-19T23:59:59Z'), at('2026-12-20T00:00:00Z'), at('2026-12-25T23:59:59Z'), at('2026-12-26T00:00:00Z')], ['scheduled', 'running', 'running', 'ended']);
  assert.deepEqual([at('2026-12-22T00:00:00Z', { payment: undefined }), at('2026-12-22T00:00:00Z', {}, 'suspended'), at('2026-12-26T00:00:00Z', { status: 'paused' }), at('2026-12-26T00:00:00Z', { status: 'submitted' })],
    ['awaiting-payment', 'brand-suspended', 'ended', 'ended']);
});

test('nothing reaches shoppers, and every step is in the audit log', async () => {
  for (const address of ['/api/content', '/api/home/sponsored', '/api/content/promotions']) {
    const text = JSON.stringify((await visitor.get(address).expect(200)).body);
    assert.ok(!/golden\s?oil|ama@|0241234567/i.test(text), address);
  }
  const actions = new Set(await PlatformOperation.distinct('action', { action: /^brand-/ }));
  assert.deepEqual([...actions].sort(), ['brand-campaign-saved', 'brand-campaign-status', 'brand-enquiry-updated', 'brand-payment-confirmed', 'brand-payment-undone', 'brand-saved', 'brand-status-changed']);
  const log = JSON.stringify(await PlatformOperation.find({ action: /^brand-/ }).lean());
  assert.ok(!log.includes(brand.phone) && !log.includes(brand.email), 'no contact details in the log');
  assert.equal(await Brand.countDocuments(), 1);
});
