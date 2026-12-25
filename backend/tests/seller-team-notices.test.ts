/**
 * GreenFarm staff changing a seller's team (security audit GF-06), against an in-memory MongoDB. Emails are kept in a list.
 * Covers: the business is told about every grant, change and removal, in Seller Center (team managers only) and by
 * email to the owner, naming the person and the role; nothing when nothing changed; staff, the Super Admin included,
 * can't give their own account access.
 */
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import Notification from '../models/Notification.js';
import User from '../models/User.js';
import Vendor from '../models/Vendor.js';
import VendorMembership from '../models/VendorMembership.js';
import type { OutgoingEmail } from '../services/smtp.js';
import { browser } from './agent.js';
import { header } from './partners.js';

type Agent = ReturnType<typeof browser>;
const outbox: OutgoingEmail[] = [];
const adminLogin = { email: 'owner@greenfarm.test', password: 'Static-admin-pass' };
let app: ReturnType<typeof createApp>, admin: Agent, staff: Agent, database: MongoMemoryReplSet;
let vendorId: mongoose.Types.ObjectId, kofi: string;

const register = async (fullName: string, email: string) =>
  (await browser(app).post('/api/auth/register').set(header).send({ fullName, email, password: 'Customer-pass-123' }).expect(201)).body.user._id as string;
const grant = (agent: Agent, userId: string, body: object) => agent.put(`/api/admin/vendors/${vendorId}/members/${userId}`).set(header).send(body);
/** The business's team notices, once `count` of them were saved (they are written in the background). */
async function notices(count = 0) {
  const find = () => Notification.find({ audience: 'vendor', vendorId, type: 'vendor-team' }).sort({ createdAt: 1, _id: 1 }).lean();
  for (let tries = 0; tries < 100 && (await find()).length < count; tries += 1) await new Promise((resolve) => setTimeout(resolve, 20));
  return find();
}
/** A customer account with a staff member's email; the sign-up page refuses those, but older accounts can have one. */
const existing = async (fullName: string, email: string) => String((await User.create({ fullName, email, password: 'Customer-pass-123' }))._id);
async function mails(count: number) {
  for (let tries = 0; tries < 100 && outbox.length < count; tries += 1) await new Promise((resolve) => setTimeout(resolve, 20));
  return outbox;
}

before(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('greenfarm_seller_team_test'));
  app = createApp({
    jwtSecret: randomBytes(48).toString('hex'), authLimit: 1000, secureCookies: false, sameSite: 'lax', admin: adminLogin, origins: ['https://shop.greenfarm.test'], verifySignUps: false,
    siteUrl: 'https://shop.greenfarm.test',
    email: { from: 'GreenFarm <hello@greenfarm.test>', transport: { name: 'memory', send: async (message: OutgoingEmail) => { outbox.push(message); } } },
  });
  admin = browser(app);
  await admin.post('/api/auth/admin/login').set(header).send(adminLogin).expect(200);
  staff = browser(app);
  const login = { email: 'esi@greenfarm.test', password: 'Temporary-pass-123' };
  await admin.post('/api/admin/administrators').set(header).send({ fullName: 'Esi Staff', email: login.email, temporaryPassword: login.password, permissions: ['vendors:manage'] }).expect(201);
  await staff.post('/api/auth/admin/login').set(header).send(login).expect(200);
  await staff.patch('/api/admin/account/password').set(header).send({ currentPassword: login.password, newPassword: 'Permanent-pass-456', confirmPassword: 'Permanent-pass-456' }).expect(200);

  const ownerId = await register('Ama Lake', 'ama@example.com');
  vendorId = (await Vendor.create({ name: 'Lake Farm', slug: 'lake-farm', status: 'approved' }))._id;
  await VendorMembership.create({ vendorId, userId: ownerId, role: 'owner', status: 'active' });
  await Vendor.collection.updateOne({ _id: vendorId }, { $set: { ownerId: new mongoose.Types.ObjectId(ownerId) } });
  kofi = await register('Kofi Mensah', 'kofi@example.com');
});
beforeEach(async () => { outbox.length = 0; await Notification.collection.deleteMany({}); });
after(async () => { await mongoose.disconnect(); await database?.stop(); });

test('the business is told about every change GreenFarm makes to its team, and nothing when nothing changed', async () => {
  await grant(staff, kofi, { active: true, role: 'manager' }).expect(200);
  await grant(staff, kofi, { active: true, role: 'manager' }).expect(200); // the same again: no change
  await grant(admin, kofi, { active: true, role: 'catalog' }).expect(200);
  await grant(staff, kofi, { active: false }).expect(200);

  const said = (await notices(3)).map((notice) => [notice.title, notice.message, notice.permission, notice.link]);
  assert.deepEqual(said, [
    ['GreenFarm changed your team', 'GreenFarm gave Kofi Mensah (kofi@example.com) manager access to your business.', 'members:invite', '/seller/lake-farm/settings'],
    ['GreenFarm changed your team', 'GreenFarm changed the access of Kofi Mensah (kofi@example.com). Their role is now products.', 'members:invite', '/seller/lake-farm/settings'],
    ['GreenFarm changed your team', 'GreenFarm removed Kofi Mensah (kofi@example.com) from your team.', 'members:invite', '/seller/lake-farm/settings'],
  ]);
  const sent = await mails(3);
  assert.equal(sent.length, 3);
  assert.deepEqual(sent.map((mail) => mail.to), ['ama@example.com', 'ama@example.com', 'ama@example.com'], 'the owner, not the new member');
  assert.match(sent[0]!.text, /GreenFarm gave Kofi Mensah \(kofi@example\.com\) manager access/);
  assert.match(sent[0]!.text, /If you didn't ask for this, contact GreenFarm/);
  assert.match(sent[0]!.text, /https:\/\/shop\.greenfarm\.test\/seller\/lake-farm\/settings/);
});

test("staff can't give their own account access to a seller, the Super Admin included", async () => {
  const esi = await existing('Esi Customer', 'ESI@greenfarm.test');
  const refused = await grant(staff, esi, { active: true, role: 'manager' }).expect(403);
  assert.match(refused.body.message, /Someone else has to give your own account access/);
  const own = await existing('Owner Customer', adminLogin.email);
  await grant(admin, own, { active: true, role: 'fulfilment' }).expect(403);
  assert.equal(await VendorMembership.countDocuments({ vendorId, userId: { $in: [esi, own] } }), 0);
  assert.equal((await notices()).length, 0);

  await grant(admin, esi, { active: true, role: 'fulfilment' }).expect(200); // someone else may
  await grant(staff, esi, { active: false }).expect(200); // and removing your own access is always allowed
  assert.equal((await notices(2)).length, 2);
});
