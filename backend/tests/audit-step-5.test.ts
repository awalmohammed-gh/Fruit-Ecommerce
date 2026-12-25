/**
 * System audit, step 5 (the seller side): each test is a fault that was found and fixed. Through HTTP against a
 * temporary in-memory replica set (real MongoDB transactions).
 *
 * Covers: the listing limit when archived listings come back; correcting an invitation that was sent with the wrong
 * role; and shop addresses that GreenFarm's own pages use. The fourth fault (one account's application on screen
 * for the next account) is on the website: frontend/tests/resource-scope.test.ts.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import Category from '../models/Category.js';
import Product from '../models/Product.js';
import VendorActivity from '../models/VendorActivity.js';
import VendorMembership from '../models/VendorMembership.js';
import { browser } from './agent.js';
import { save, sectionData } from './sellerApplicationKit.js';

const header = { 'X-GreenFarm-Request': 'true' };
const adminLogin = { email: 'platform@example.test', password: 'Vendor-admin-123' };
// A seller may keep two listings here, instead of thousands.
const app = createApp({ jwtSecret: randomBytes(48).toString('hex'), email: null, authLimit: 1000, admin: adminLogin, vendorQuotas: { listings: 2 } });
const admin = browser(app), ama = browser(app), kofi = browser(app), esi = browser(app);
type Agent = typeof admin;
const shop = '/api/vendors/ama-farm';
const listing = { description: 'Fresh produce', price: 20, category: 'fruit', unit: 'kg', image: 'https://example.com/fruit.webp', stock: 5 };
let database: MongoMemoryReplSet;
let shopId: string, kofiId: string;

before(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('greenfarm_audit_5'));
  await Category.create({ name: 'Fruit', slug: 'fruit' });
  await admin.post('/api/auth/admin/login').set(header).send(adminLogin).expect(200);
  const amaId = await register(ama, 'ama');
  kofiId = await register(kofi, 'kofi');
  await register(esi, 'esi');
  shopId = (await admin.post('/api/admin/vendors').set(header).send({ name: 'Ama Farm', slug: 'ama-farm', ownerId: amaId }).expect(201)).body.vendor._id;
  await admin.patch(`/api/admin/vendors/${shopId}/status`).set(header).send({ status: 'approved' }).expect(200);
});
after(async () => { await mongoose.disconnect(); await database?.stop(); });

async function register(agent: Agent, name: string): Promise<string> {
  return (await agent.post('/api/auth/register').set(header)
    .send({ fullName: `${name} Account`, email: `${name}@example.test`, password: 'Seller-audit-123' }).expect(201)).body.user._id;
}

test("bringing an archived listing back counts towards the seller's limit, like adding a new one", async () => {
  const add = (name: string) => ama.post(`${shop}/products`).set(header).send({ ...listing, name });
  const change = (id: string, body: object) => ama.patch(`${shop}/products/${id}`).set(header).send(body);
  const live = () => Product.countDocuments({ vendorId: shopId, publicationStatus: { $ne: 'archived' } });

  const apples = (await add('Apples').expect(201)).body.product._id;
  const bananas = (await add('Bananas').expect(201)).body.product._id;
  await ama.delete(`${shop}/products/${apples}`).set(header).expect(200);
  await add('Cherries').expect(201);

  for (const publicationStatus of ['draft', 'published']) {
    const refused = await change(apples, { publicationStatus });
    assert.equal(refused.status, 409, `brought back as ${publicationStatus}`);
    assert.match(refused.body.message, /reached its limit of 2 listings/);
  }
  assert.equal(await live(), 2);

  // A seller at the limit still changes the listings they have, and can bring one back once there is room.
  await change(bananas, { price: 25, publicationStatus: 'published' }).expect(200);
  await ama.delete(`${shop}/products/${bananas}`).set(header).expect(200);
  await change(apples, { publicationStatus: 'draft' }).expect(200);
  assert.equal(await live(), 2);
});

test('inviting someone again with another role corrects the invitation they have not accepted yet', async () => {
  const invite = (body: object) => ama.post(`${shop}/members/invitations`).set(header).send({ email: 'kofi@example.test', ...body }).expect(202);
  const waiting = async () => (await kofi.get('/api/vendors/invitations').expect(200)).body.invitations as { _id: string; role: string }[];
  const invited = () => VendorActivity.countDocuments({ vendorId: shopId, action: 'member-invited' });

  // Meant to pack orders, invited as a manager by mistake.
  const first = await invite({ role: 'manager' });
  const second = await invite({ role: 'fulfilment', permissions: ['orders:read', 'orders:write'] });
  assert.deepEqual(second.body, first.body, 'the answer never says whether the email has an account');
  const [invitation, ...others] = await waiting();
  assert.deepEqual([invitation?.role, others.length], ['fulfilment', 0]);
  assert.equal(await invited(), 2);

  // The same invitation again changes nothing.
  await invite({ role: 'fulfilment', permissions: ['orders:write', 'orders:read'] });
  assert.equal(await invited(), 2);

  await kofi.post(`/api/vendors/invitations/${invitation!._id}/accept`).set(header).expect(200);
  await kofi.get(`${shop}/orders`).expect(200);
  await kofi.get(`${shop}/products`).expect(403);

  // Someone already in the team is not changed by an invitation.
  await invite({ role: 'manager' });
  const member = await VendorMembership.findOne({ vendorId: shopId, userId: kofiId }).lean();
  assert.deepEqual([member?.role, member?.status], ['fulfilment', 'active']);
});

test("a shop can't take an address that GreenFarm's own pages use", async () => {
  // /api/vendors/mine/changes and /api/vendors/application/agreements would answer in place of the shop's own pages.
  for (const slug of ['mine', 'application', 'invitations']) {
    await admin.post('/api/admin/vendors').set(header).send({ name: 'Odd shop', slug }).expect(400);
    const { body } = await esi.get(`/api/vendors/application/slug?slug=${slug}`).expect(200);
    assert.deepEqual([body.available, body.suggestion], [false, `${slug}-2`]);
  }
  const { account, business } = sectionData();
  await save(esi, 'account', account).expect(200);
  await save(esi, 'business', { ...business, slug: 'mine' }).expect(409);
  await save(esi, 'business', { ...business, slug: 'mine-2' }).expect(200);
});

test('an invitation nobody accepted yet can be cancelled, and the answer never says whether the email has an account', async () => {
  const invite = (body: object) => ama.post(`${shop}/members/invitations`).set(header).send({ email: 'esi@example.test', role: 'manager', ...body }).expect(202);
  const cancel = (agent: Agent, email: string) => agent.post(`${shop}/members/invitations/cancel`).set(header).send({ email });
  const waiting = async () => (await esi.get('/api/vendors/invitations').expect(200)).body.invitations as { _id: string }[];
  const cancelled = () => VendorActivity.countDocuments({ vendorId: shopId, action: 'member-invitation-cancelled' });

  await invite({});
  const [invitation] = await waiting();
  assert.ok(invitation);
  await cancel(esi, 'esi@example.test').expect(404);
  await cancel(kofi, 'esi@example.test').expect(403);
  await cancel(ama, 'not an email').expect(400);
  assert.equal((await waiting()).length, 1, 'only the owner can cancel it');

  const answers = await Promise.all(['Esi@Example.test', 'nobody@example.test'].map((email) => cancel(ama, email).expect(200)));
  assert.deepEqual(answers[0]!.body, answers[1]!.body);
  assert.equal((await waiting()).length, 0);
  await esi.post(`/api/vendors/invitations/${invitation._id}/accept`).set(header).expect(404);
  await cancel(ama, 'esi@example.test').expect(200);
  assert.equal(await cancelled(), 1, 'recorded once');
  const { members } = (await ama.get(`${shop}/members`).expect(200)).body as { members: { email: string }[] };
  assert.equal(members.some(({ email }) => email === 'esi@example.test'), false, 'the team list still does not show who has an account');

  // Someone who already joined is not touched, and a cancelled invitation can be sent again.
  await cancel(ama, 'kofi@example.test').expect(200);
  assert.equal((await VendorMembership.findOne({ vendorId: shopId, userId: kofiId }).lean())?.status, 'active');
  await invite({ role: 'catalog' });
  assert.equal((await waiting()).length, 1);
  await cancel(ama, 'esi@example.test').expect(200);
});
