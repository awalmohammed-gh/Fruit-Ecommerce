/**
 * Audit step 7 (2026-12-24), page titles, search engines and the site map. Through HTTP against a temporary in-memory
 * replica set.
 *
 * Covers: a checkout page is named "Checkout", not "Page not found"; an odd address with a percent sign is a page that
 * doesn't exist, never a server error; a link shared with a tracking code (?fbclid=, ?utm_source=) stays in search
 * results while a filtered list does not; and the site map names every public page, shops and promotions included, and
 * no hidden shop.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import Category from '../models/Category.js';
import PromotionCampaign from '../models/PromotionCampaign.js';
import Vendor from '../models/Vendor.js';
import { browser } from './agent.js';

const siteUrl = 'https://greenfarm.test';
let database: MongoMemoryReplSet;
let visitor: ReturnType<typeof browser>;
const page = (path: string) => visitor.get('/api/seo').query({ path });
const robots = async (path: string) =>
  ((await page(path).expect(200)).body.tags as { attributes: Record<string, string> }[]).find(({ attributes }) => attributes.name === 'robots')!.attributes.content;

before(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('audit_step_7'));
  visitor = browser(createApp({
    jwtSecret: randomBytes(48).toString('hex'), authLimit: 1000, secureCookies: false, sameSite: 'lax', siteUrl,
    admin: { email: 'owner@greenfarm.test', password: 'Static-admin-pass' },
  }));
  await Category.create({ name: 'Snacks', slug: 'snacks', isActive: true });
  await Vendor.create([
    { name: 'Accra Fresh', slug: 'accra-fresh', status: 'approved' },
    { name: 'Closed Farm', slug: 'closed-farm', status: 'suspended' },
    { name: 'Resting Farm', slug: 'resting-farm', status: 'approved', operationalStatus: 'paused' },
  ]);
  const day = 86_400_000;
  const campaign = (name: string, slug: string, from: number, to: number) => ({
    name, slug, startsAt: new Date(Date.now() + from * day), endsAt: new Date(Date.now() + to * day), published: true, mode: 'products',
    createdBy: 'owner@greenfarm.test', updatedBy: 'owner@greenfarm.test',
  });
  await PromotionCampaign.collection.insertMany([campaign('Harvest Week', 'harvest-week', -1, 5), campaign('Old Sale', 'old-sale', -9, -2)]);
});
after(async () => { await mongoose.disconnect(); await database?.stop(); });

test('every checkout page is named Checkout and stays out of search results', async () => {
  for (const path of ['/checkout', '/checkout/accra-fresh', '/checkout/accra-fresh?mode=preorder']) {
    const { body } = await page(path).expect(200);
    assert.deepEqual([body.status, body.title], [200, 'Checkout | GreenFarm'], path);
    assert.equal(await robots(path), 'noindex,nofollow');
  }
  assert.equal((await page('/checkout/a/b').expect(200)).body.status, 404);
});

test('an address with a stray percent sign is a missing page, not a server error', async () => {
  for (const path of ['/products/100%25', '/products/100%', '/category/%E0%A4%A', '/promotions/50%25-off', '/vendors/%']) {
    assert.equal((await page(path).expect(200)).body.status, 404, path);
  }
  // An address that can't be read as one at all is refused.
  await page('/\\[').expect(400);
});

test('a tracking code on a shared link does not hide the page; a filter still does', async () => {
  for (const list of ['/products', '/category/snacks']) {
    assert.equal(await robots(`${list}?fbclid=abc`), 'index,follow', list);
    assert.equal(await robots(`${list}?utm_source=whatsapp&utm_medium=social`), 'index,follow', list);
    assert.equal(await robots(`${list}?minPrice=5`), 'noindex,follow', list);
    assert.equal(await robots(`${list}?sort=price_asc&fbclid=abc`), 'noindex,follow', list);
    // How the website itself says that filters are on (frontend/src/utils/pageMetadata.ts).
    assert.equal(await robots(`${list}?filtered=1`), 'noindex,follow', list);
  }
});

test('the site map names every public page, open shops and running promotions, and nothing hidden', async () => {
  const xml = (await visitor.get('/sitemap.xml').expect(200)).text;
  const paths = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]!.slice(siteUrl.length));
  for (const path of ['/sell/terms', '/promote-your-brand', '/vendors/greenfarm', '/vendors/accra-fresh', '/promotions/harvest-week', '/category/snacks']) {
    assert.ok(paths.includes(path), `${path} is missing`);
  }
  for (const path of ['/vendors/closed-farm', '/vendors/resting-farm', '/promotions/old-sale']) assert.ok(!paths.includes(path), `${path} is hidden`);
  // Each page the map names exists and may be indexed.
  for (const path of paths) {
    assert.equal((await page(path).expect(200)).body.status, 200, path);
    assert.equal(await robots(path), 'index,follow', path);
  }
});
