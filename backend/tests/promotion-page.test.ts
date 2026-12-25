/**
 * The admin Promotions page's own server parts (2026-12-25), against an in-memory MongoDB: the note for staff stays
 * private; a banner shows only in the places chosen for it, and a campaign saved before places existed shows in both; the
 * list is searched, filtered, sorted and paged, with the number in each state; a campaign says how many sellers take
 * part; and views, openings and product openings are counted only while it runs, never for robots, and without looking
 * like an edit. tests/marketplace-promotions.test.ts covers the campaigns themselves.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import Category from '../models/Category.js';
import Product, { slugify } from '../models/Product.js';
import PromotionCampaign from '../models/PromotionCampaign.js';
import Vendor from '../models/Vendor.js';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import { browser } from './agent.js';
import { header } from './partners.js';

const boss = { email: 'boss@greenfarm.test', password: 'Static-admin-pass' };
const app = createApp({ jwtSecret: randomBytes(48).toString('hex'), email: null, admin: boss });
const admin = browser(app), shopper = browser(app);
const base = '/api/admin/marketplace/promotions';
const PHONE = 'Mozilla/5.0 (Linux; Android 14) Chrome/130.0 Mobile Safari/537.36';
const days = (count: number) => new Date(Date.now() + count * 86_400_000);
let database: MongoMemoryReplSet | undefined;

before(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('greenfarm_promotion_page'));
  await admin.post('/api/auth/admin/login').set(header).send(boss).expect(200);
  await Category.create({ name: 'Fruit', slug: 'fruit' });
});
after(async () => { await mongoose.disconnect(); await database?.stop(); });

const by = { createdBy: boss.email, updatedBy: boss.email };
/** A campaign written straight into the database, as an older one would be. */
const saved = (name: string, start: number, end: number, extra: object = {}) =>
  PromotionCampaign.create({ name, slug: slugify(name), startsAt: days(start), endsAt: days(end), published: true, mode: 'products', products: [], ...by, ...extra });
const list = async (query: object = {}) => (await admin.get(base).query(query).expect(200)).body as {
  campaigns: { name: string; shown: number; sellers: number; counts: object; note: string; placements: string[] }[];
  counts: Record<string, number>; pagination: { page: number; total: number; totalPages: number };
};
const names = async (query: object = {}) => (await list(query)).campaigns.map((campaign) => campaign.name);
const shownAt = async (place?: string) => (await shopper.get('/api/content/promotions').query(place ? { place } : {}).expect(200)).body.campaigns.map((campaign: { slug: string }) => campaign.slug);

test('the note stays with the staff, and a banner shows only where it was asked to', async () => {
  const form = { name: 'Easter Baskets', headline: '', banner: '', note: 'Agreed with Ama Farm by phone', placements: ['deals'], startsAt: days(-1), endsAt: days(5), mode: 'products', products: [] };
  const create = (input: object) => admin.post(base).set(header).send({ ...form, ...input });
  assert.match((await create({ placements: [] }).expect(400)).body.message, /at least one place/);
  await create({ placements: ['checkout'] }).expect(400);
  await create({ placements: 'home' }).expect(400);
  await create({ note: 'x'.repeat(301) }).expect(400);

  const { campaign } = (await create({}).expect(201)).body;
  assert.deepEqual([campaign.note, campaign.placements], [form.note, ['deals']]);
  // A form from a page opened before the note and the places existed keeps both.
  const old = (await admin.patch(`${base}/${campaign._id}`).set(header).send({ ...form, note: undefined, placements: undefined, headline: 'For less', updatedAt: campaign.updatedAt }).expect(200)).body.campaign;
  assert.deepEqual([old.note, old.placements, old.history[0].note], [form.note, ['deals'], 'Headline']);
  const moved = (await admin.patch(`${base}/${campaign._id}`).set(header).send({ ...form, note: '', headline: 'For less', placements: ['deals', 'home'], updatedAt: old.updatedAt }).expect(200)).body.campaign;
  assert.deepEqual([moved.placements, moved.history[0].note], [['home', 'deals'], 'Internal note, shown on the home page and the deals page']);
  await PromotionCampaign.deleteOne({ _id: campaign._id });

  await saved('Home Only', -1, 5, { placements: ['home'], note: 'secret plan' });
  await saved('Deals Only', -1, 6, { placements: ['deals'] });
  await saved('Older One', -1, 7);
  assert.deepEqual(await shownAt('home'), ['home-only', 'older-one']);
  assert.deepEqual(await shownAt('deals'), ['deals-only', 'older-one']);
  assert.deepEqual(await shownAt(), ['home-only', 'deals-only', 'older-one']);
  assert.doesNotMatch(JSON.stringify([(await shopper.get('/api/content/promotions').expect(200)).body, (await shopper.get('/api/content/promotions/home-only').expect(200)).body]), /secret plan|placements|counts/);
  await PromotionCampaign.deleteMany();
});

test('the list is searched, filtered, sorted and paged', async () => {
  await saved('Yam Week', -2, 5, { placements: ['home'] });
  await saved('Christmas (big)', 10, 20, { headline: 'Feast for less' });
  await saved('Harvest', -80, -60, { counts: { views: 40 } });
  await saved('Easter', -200, -190, { note: 'worked well' });
  await saved('Plan B', 1, 2, { published: false });
  const all = await list();
  assert.deepEqual(all.campaigns.map(({ name }) => name), ['Plan B', 'Easter', 'Harvest', 'Christmas (big)', 'Yam Week']);
  assert.deepEqual(all.counts, { running: 1, scheduled: 1, draft: 1, ended: 2 });
  for (const [query, expected] of [
    [{ status: 'running' }, ['Yam Week']], [{ status: 'scheduled' }, ['Christmas (big)']], [{ status: 'draft' }, ['Plan B']], [{ status: 'ended' }, ['Easter', 'Harvest']],
    [{ q: 'FEAST' }, ['Christmas (big)']], [{ q: '(big)' }, ['Christmas (big)']], [{ q: 'worked' }, ['Easter']], [{ q: '.*' }, []],
    [{ placement: 'deals' }, ['Plan B', 'Easter', 'Harvest', 'Christmas (big)']],
    [{ range: 'past90', status: 'ended' }, ['Harvest']], [{ range: 'past30' }, ['Yam Week']], [{ range: 'next30' }, ['Plan B', 'Christmas (big)', 'Yam Week']],
    [{ sort: 'oldest', status: 'ended' }, ['Harvest', 'Easter']], [{ sort: 'name' }, ['Christmas (big)', 'Easter', 'Harvest', 'Plan B', 'Yam Week']],
    // What nobody offers is ignored, also names every object has.
    [{ status: 'nonsense', placement: 'x', range: 'constructor', sort: 'toString', page: 'abc' }, ['Plan B', 'Easter', 'Harvest', 'Christmas (big)', 'Yam Week']],
  ] as [object, string[]][]) assert.deepEqual(await names(query), expected, JSON.stringify(query));
  assert.equal((await names({ sort: 'views' }))[0], 'Harvest');
  // The counts at the top don't follow the filters.
  assert.deepEqual((await list({ status: 'draft' })).counts, all.counts);

  await Promise.all(Array.from({ length: 8 }, (_, index) => saved(`Extra ${index}`, -300, -299)));
  const second = await list({ page: 2 });
  assert.deepEqual([second.campaigns.length, second.pagination], [3, { page: 2, limit: 10, total: 13, totalPages: 2 }]);
  assert.equal((await list({ page: 99 })).pagination.page, 2);
  await PromotionCampaign.deleteMany();
});

test('a campaign says how many sellers take part, and in what', async () => {
  const ama = await Vendor.create({ name: 'Ama Farm', slug: 'ama-farm', status: 'approved' });
  const product = (name: string, price: number, vendorId: mongoose.Types.ObjectId, extra: object = {}) =>
    Product.create({ name, description: 'Fresh', category: 'fruit', unit: 'kg', image: 'https://example.com/p.webp', stock: 5, price, originalPrice: 20, vendorId, publicationStatus: 'published', moderationStatus: 'approved', ...extra });
  const picks = [await product('Mango', 10, ama._id), await product('Pawpaw', 12, ama._id), await product('Apple', 15, GREENFARM_VENDOR_ID), await product('Grapes', 5, ama._id, { stock: 0 })];
  const campaign = await saved('Fruit Days', -1, 5, { products: picks.map(({ _id }) => _id) });
  await saved('Everything Fruit', -1, 5, { mode: 'category', category: 'fruit', minDiscount: 40 });
  const [category, picked] = (await list()).campaigns;
  assert.deepEqual([picked!.shown, picked!.sellers], [3, 2]);
  assert.deepEqual([category!.shown, category!.sellers], [2, 1]);
  const detail = (await admin.get(`${base}/${campaign._id}`).expect(200)).body;
  assert.deepEqual([detail.shown, detail.preview.length, detail.sellers], [3, 3, [{ name: 'Ama Farm', products: 2 }, { name: 'GreenFarm', products: 1 }]]);
});

test('seen, opened and product openings are counted only while it runs, and are no edit', async () => {
  const [running] = await PromotionCampaign.find({ slug: 'fruit-days' });
  const count = (slug: string, body: object, agent = PHONE) => shopper.post(`/api/content/promotions/${slug}/count`).set(header).set('User-Agent', agent).send(body);
  const totals = async (slug = 'fruit-days') => { const found = await PromotionCampaign.findOne({ slug }); return [found!.counts?.views ?? 0, found!.counts?.clicks ?? 0, found!.counts?.products ?? 0]; };
  for (const body of [{}, { events: [] }, { events: ['bought'] }, { events: ['toString'] }, { events: 'seen' }, { events: ['seen', 'seen', 'seen', 'seen'] }]) await count('fruit-days', body).expect(400);
  await count('Not%20A%20Slug', { events: ['seen'] }).expect(400);

  await Promise.all([count('fruit-days', { events: ['seen'] }).expect(204), count('fruit-days', { events: ['seen', 'opened'] }).expect(204), count('FRUIT-days', { events: ['product'] }).expect(204)]);
  // The same event twice in one request is one.
  await count('fruit-days', { events: ['product', 'product'] }).expect(204);
  await count('fruit-days', { events: ['seen'] }, 'Googlebot/2.1').expect(204);
  await count('fruit-days', { events: ['seen'] }, 'facebookexternalhit/1.1').expect(204);
  await count('nobody-knows', { events: ['seen'] }).expect(204);
  assert.deepEqual(await totals(), [2, 1, 2]);

  // An administrator who opened the campaign before those counts still saves it, and the save keeps them.
  assert.equal((await PromotionCampaign.findById(running!._id))!.updatedAt!.getTime(), running!.updatedAt!.getTime());
  const { campaign } = (await admin.get(`${base}/${running!._id}`).expect(200)).body;
  assert.deepEqual(campaign.counts, { views: 2, clicks: 1, products: 2 });
  await admin.patch(`${base}/${running!._id}`).set(header).send({ ...campaign, name: 'Fruit Festival', products: campaign.products.map((pick: { _id: string }) => pick._id), updatedAt: running!.updatedAt!.toISOString() }).expect(200);
  assert.deepEqual(await totals(), [2, 1, 2]);

  for (const [slug, start, end, expected] of [['later', 1, 2, 0], ['long-over', -5, -1, 0], ['just-over', -5, -1 / 1440, 1]] as const) {
    await saved(slug, start, end);
    await count(slug, { events: ['seen'] }).expect(204);
    assert.equal((await totals(slug))[0], expected, slug);
  }
  await saved('A Draft', -1, 5, { published: false });
  await count('a-draft', { events: ['seen'] }).expect(204);
  assert.deepEqual(await totals('a-draft'), [0, 0, 0]);
});
