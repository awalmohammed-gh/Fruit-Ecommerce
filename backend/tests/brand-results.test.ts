/**
 * A brand's private results page (services/brandResults.ts) and a campaign made for a company that contacts GreenFarm
 * directly (services/brandAdverts.ts createCampaign), against an isolated in-memory MongoDB. Emails are kept in a list.
 * Covers what the page shows and never shows, the link and replacing it, who may do that, the two emails, and saving a
 * new company together with its campaign.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import Brand from '../models/Brand.js';
import BrandCampaign from '../models/BrandCampaign.js';
import BrandCount from '../models/BrandCount.js';
import RateLimit from '../models/RateLimit.js';
import { payCode, resultsCode } from '../services/brandEmails.js';
import { mailResults } from '../services/brandResults.js';
import type { BrandPlace } from '../services/brandSettings.js';
import { browser } from './agent.js';
import { header } from './partners.js';

const DAY = 86_400_000, MINUTE = 60_000, SITE = 'https://shop.greenfarm.test';
const adminLogin = { email: 'owner@greenfarm.test', password: 'Static-admin-pass' };
const campaigns = '/api/admin/marketplace/brand-campaigns';
type Agent = ReturnType<typeof browser>;
let database: MongoMemoryReplSet, admin: Agent, marketing: Agent, finance: Agent, visitor: Agent;
const emails: { to: string; subject: string; text: string }[] = [];

const post = (agent: Agent, address: string, body: object = {}) => agent.post(address).set(header).send(body);
const open = (code: unknown) => post(visitor, '/api/content/brand-results', { code });
const ago = (days: number) => new Date(Date.now() - days * DAY);
const company = { name: 'Golden Oil', contactName: 'Ama Boateng', email: 'ama@goldenoil.test', phone: '0241234567' };
const picture = (name: string) => `https://res.cloudinary.com/demo/image/upload/${name}.jpg`;
/** A paid advert that started two days ago and runs five more, unless changed. */
async function advert(changes: object = {}, brandChanges: object = {}) {
  const brand = await Brand.create({ ...company, key: randomBytes(6).toString('hex'), createdBy: 'owner', ...brandChanges });
  return BrandCampaign.create({
    brand: brand._id, name: 'Secret staff name', places: ['home-banner', 'home-row'], wideImage: picture('wide'), phoneImage: picture('phone'), alt: 'Two litres for less', link: 'https://goldenoil.test',
    startsAt: ago(2), endsAt: ago(-5), price: 777, status: 'approved', createdBy: 'owner@greenfarm.test',
    payment: { method: 'bank', reference: `REF-${randomBytes(4).toString('hex')}`, amount: 777, receivedOn: ago(3), confirmedBy: 'finance@greenfarm.test', confirmedAt: ago(3) }, ...changes,
  });
}
const counted = (campaign: { _id: mongoose.Types.ObjectId }, day: string, place: BrandPlace, views: number, clicks: number) => BrandCount.create({ campaign: campaign._id, day: new Date(`${day}T00:00:00Z`), place, views, clicks });
async function mail(subject: RegExp) {
  for (let tries = 0; tries < 50; tries += 1) {
    const found = emails.findLast((entry) => subject.test(entry.subject));
    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`No email ${subject}`);
}

before(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('brand_results'));
  const app = createApp({
    jwtSecret: randomBytes(48).toString('hex'), origins: [SITE], siteUrl: SITE, authLimit: 10_000, secureCookies: false, sameSite: 'lax', admin: adminLogin, verifySignUps: false,
    email: { from: 'GreenFarm <hello@greenfarm.test>', transport: { name: 'memory', send: async ({ to, subject, text }) => { emails.push({ to, subject, text }); } } },
  });
  [admin, marketing, finance, visitor] = [browser(app), browser(app), browser(app), browser(app)];
  await admin.post('/api/auth/admin/login').set(header).send(adminLogin).expect(200);
  for (const [agent, name, permission] of [[marketing, 'marketing', 'marketplace:manage'], [finance, 'finance', 'finance:write']] as const) {
    const login = { email: `${name}@greenfarm.test`, password: 'Temporary-pass-123' };
    await admin.post('/api/admin/administrators').set(header).send({ fullName: 'Office Staff', email: login.email, temporaryPassword: login.password, permissions: [permission] }).expect(201);
    await agent.post('/api/auth/admin/login').set(header).send(login).expect(200);
    await agent.patch('/api/admin/account/password').set(header).send({ currentPassword: login.password, newPassword: 'Permanent-pass-456', confirmPassword: 'Permanent-pass-456' }).expect(200);
  }
});
after(async () => { await mongoose.disconnect(); await database?.stop(); });
beforeEach(async () => {
  await Promise.all([Brand, BrandCampaign, BrandCount, RateLimit].map((model) => (model as typeof Brand).deleteMany({})));
  emails.length = 0;
});

test('the page shows one advert and its numbers, and nothing private', async () => {
  const mine = await advert(), other = await advert({}, { name: 'Rival Rice' });
  await counted(mine, '2027-01-05', 'home-banner', 100, 4); await counted(mine, '2027-01-05', 'home-row', 20, 0); await counted(mine, '2027-01-06', 'home-banner', 30, 1);
  await counted(other, '2027-01-05', 'home-row', 999, 99);
  const answer = await open(resultsCode(mine._id, 1)).expect(200);
  assert.equal(answer.headers['cache-control'], 'no-store');
  assert.deepEqual(Object.keys(answer.body).sort(), ['alt', 'asOf', 'brand', 'endsAt', 'packageName', 'phoneImage', 'places', 'results', 'startsAt', 'state', 'wideImage']);
  assert.deepEqual([answer.body.brand, answer.body.state, answer.body.places], ['Golden Oil', 'running', ['home-banner', 'home-row']]);
  assert.deepEqual(answer.body.results, {
    total: { views: 150, clicks: 5 }, days: [{ day: '2027-01-05', views: 120, clicks: 4 }, { day: '2027-01-06', views: 30, clicks: 1 }],
    places: [{ place: 'home-banner', views: 130, clicks: 5 }, { place: 'home-row', views: 20, clicks: 0 }],
  });
  assert.doesNotMatch(JSON.stringify(answer.body), /@|024123|777|REF-|Secret|Rival|999/, 'no contact, price, payment, staff or other brand');
});

test('only the right link opens it, and the payment link and the results link never open each other', async () => {
  const mine = await advert(), other = await advert(), code = resultsCode(mine._id, 1);
  const wrong = [undefined, '', 5, {}, String(mine._id), payCode(mine._id), `${String(other._id)}${code.slice(24)}`, `${code.slice(0, -1)}${code.endsWith('A') ? 'B' : 'A'}`, resultsCode(mine._id, 2), resultsCode(new mongoose.Types.ObjectId(), 1)];
  for (const entry of wrong) assert.equal((await open(entry)).status, 404, String(entry));
  await post(visitor, '/api/content/brand-pay', { code }).expect(404);
  await BrandCampaign.collection.updateOne({ _id: mine._id }, { $unset: { resultsNumber: '' } });
  await open(code).expect(200); // saved before this page existed
  await BrandCampaign.updateOne({ _id: mine._id }, { $set: { hiddenAt: new Date() } });
  await open(code).expect(404);
});

test("the state is said in the brand's words", async () => {
  const cases: [object, string, object?][] = [
    [{ startsAt: ago(-1) }, 'waiting'], [{}, 'running'], [{ status: 'paused' }, 'paused'], [{ status: 'draft' }, 'paused'], [{}, 'paused', { status: 'suspended' }],
    [{ startsAt: ago(9), endsAt: ago(2) }, 'ended'], [{ status: 'cancelled' }, 'cancelled'],
  ];
  for (const [changes, state, brand] of cases) assert.equal((await open(resultsCode((await advert(changes, brand))._id, 1)).expect(200)).body.state, state);
});

test('staff send the link again, or replace it so the old one stops working', async () => {
  const { _id } = await advert(), old = resultsCode(_id, 1), address = `${campaigns}/${_id}/results-link`;
  for (const agent of [visitor, finance]) for (const path of [address, `${address}/new`]) assert.ok([401, 403].includes((await post(agent, path)).status));
  const sent = (await post(marketing, address).expect(200)).body;
  assert.deepEqual([sent.link, sent.to, sent.emailed], [`${SITE}/promote-your-brand/results#${old}`, 'ama@goldenoil.test', true]);
  const letter = await mail(/how your GreenFarm advert/);
  assert.ok(letter.to === 'ama@goldenoil.test' && letter.text.includes(sent.link));

  emails.length = 0;
  const fresh = (await post(marketing, `${address}/new`).expect(200)).body, code = fresh.link.split('#')[1];
  assert.deepEqual([fresh.emailed, code === old], [false, false]);
  await open(old).expect(404);
  await open(code).expect(200);
  assert.equal(emails.length, 0, 'not sent by itself: the address may be the wrong one');
  assert.equal((await post(marketing, address).expect(200)).body.link, fresh.link);
  assert.deepEqual((await BrandCampaign.findById(_id).lean())!.history.map((event) => event.action), ['results-sent', 'results-replaced', 'results-sent']);

  const unpaid = await advert({ payment: undefined });
  await post(marketing, `${campaigns}/${unpaid._id}/results-link`).expect(409);
  await post(marketing, `${campaigns}/${unpaid._id}/results-link/new`).expect(409);
});

test('the brand is told once that its advert is live, and once how it went', async () => {
  const running = await advert();
  // None of these is live or has just ended.
  await advert({ startsAt: ago(-1) }); await advert({ status: 'paused' }); await advert({ payment: undefined }); await advert({}, { status: 'suspended' }); await advert({ hiddenAt: new Date() });
  await advert({ startsAt: ago(30), endsAt: ago(8) }); await advert({ status: 'cancelled', endsAt: ago(1) });
  await advert({ endsAt: new Date(Date.now() - 2 * MINUTE), liveMailAt: ago(2) }); // its last views are still arriving
  assert.equal((await Promise.all([mailResults(), mailResults()])).reduce((sum, count) => sum + count), 1);
  assert.equal(await mailResults(), 0);
  const live = await mail(/is live/);
  assert.ok(live.to === 'ama@goldenoil.test' && live.text.includes(`${SITE}/promote-your-brand/results#${resultsCode(running._id, 1)}`));

  await counted(running, '2027-01-05', 'home-row', 1240, 1);
  await BrandCampaign.updateOne({ _id: running._id }, { $set: { startsAt: ago(8), endsAt: ago(1), resultsNumber: 3 } });
  assert.equal(await mailResults(), 1);
  assert.equal(await mailResults(), 0);
  const ended = await mail(/has ended/);
  assert.match(ended.text, /seen 1,240 times and opened 1 time\./);
  assert.ok(ended.text.includes(resultsCode(running._id, 3)) && ended.text.includes(`Advertise again: ${SITE}/promote-your-brand/start`));
});

test('a campaign for a company that calls: both are saved together, or neither', async () => {
  const start = new Date(Date.now() + 4 * DAY).toISOString().slice(0, 16);
  const draft = { name: 'By phone', places: ['home-row'], start, days: 10, price: 60, wideImage: '', phoneImage: '', alt: '', link: '' };
  await post(finance, campaigns, { ...draft, newBrand: company }).expect(403);
  const { campaign } = (await post(marketing, campaigns, { ...draft, newBrand: company }).expect(201)).body;
  assert.deepEqual([campaign.state, campaign.brand.name], ['draft', 'Golden Oil']);
  const [saved] = await Brand.find().lean();
  assert.deepEqual([saved!.email, saved!.status, saved!.createdBy], ['ama@goldenoil.test', 'active', 'marketing@greenfarm.test']);

  assert.equal((await post(marketing, campaigns, { ...draft, newBrand: { ...company, name: ' golden  OIL ' } }).expect(409)).body.message, 'A brand with this name is already there');
  await post(marketing, campaigns, { ...draft, newBrand: { ...company, name: 'No Phone', phone: '' } }).expect(400);
  await post(marketing, campaigns, { ...draft, newBrand: { ...company, name: 'Bad days' }, days: 0 }).expect(400);
  await post(marketing, campaigns, { ...draft, newBrand: null }).expect(400);
  await post(marketing, campaigns, draft).expect(400);
  assert.deepEqual([await Brand.countDocuments(), await BrandCampaign.countDocuments()], [1, 1]);
  await post(marketing, campaigns, { ...draft, brand: campaign.brand._id }).expect(201);
});
