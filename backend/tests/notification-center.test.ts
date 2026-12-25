/**
 * The Notification Center's inbox, for a seller team and for management, against an in-memory MongoDB.
 * Covers: kinds and counts, the seller agreement as "Action required" for the owner only, search (with characters a
 * pattern would misread), the unread filter, Mark as unread, Delete selected (only for the person, only notices they
 * can see), Mark all as read, team members seeing only what their role allows, and management's own inbox.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import Vendor from '../models/Vendor.js';
import VendorMembership from '../models/VendorMembership.js';
import type { VendorPermission } from '../models/VendorMembership.js';
import { createNotification, notifyAdmin } from '../services/notifications.js';
import { browser } from './agent.js';
import { header } from './partners.js';

type Agent = ReturnType<typeof browser>;
type Row = { _id: string; title: string; kind: string; isRead: boolean; actionRequired?: boolean };
const adminLogin = { email: 'owner@greenfarm.test', password: 'Static-admin-pass' };
let app: ReturnType<typeof createApp>, database: MongoMemoryReplSet;
let vendorId: mongoose.Types.ObjectId;
const owner = () => browser(app);
let ama: Agent, kofi: Agent;

const signUp = async (agent: Agent, fullName: string, email: string) => {
  const id = (await agent.post('/api/auth/register').set(header).send({ fullName, email, password: 'Customer-pass-123' }).expect(201)).body.user._id as string;
  return new mongoose.Types.ObjectId(id);
};
const forSeller = (vendor: mongoose.Types.ObjectId, type: string, title: string, permission: VendorPermission | null, page: string) =>
  createNotification({ audience: 'vendor', vendorId: vendor, permission, type, title, message: `${title}. More words here.`, link: `/seller/lake-farm/${page}` });
const inbox = async (agent: Agent, query = '') => (await agent.get(`/api/vendors/lake-farm/notifications${query}`).expect(200)).body as {
  notifications: Row[]; unreadCount: number; counts: { all: number; unread: number; kinds: Record<string, { total: number; unread: number }> }; nextBefore: number | null;
};
const titles = (rows: Row[]) => rows.map((row) => row.title);

before(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('greenfarm_notification_center_test'));
  app = createApp({
    jwtSecret: randomBytes(48).toString('hex'), authLimit: 1000, secureCookies: false, sameSite: 'lax', admin: adminLogin,
    origins: ['https://shop.greenfarm.test'], verifySignUps: false, email: null,
  });
  ama = owner();
  kofi = browser(app);
  const amaId = await signUp(ama, 'Ama Lake', 'ama@example.com');
  const kofiId = await signUp(kofi, 'Kofi Mensah', 'kofi@example.com');
  vendorId = (await Vendor.create({ name: 'Lake Farm', slug: 'lake-farm', status: 'approved' }))._id;
  await VendorMembership.create({ vendorId, userId: amaId, role: 'owner', status: 'active' });
  await VendorMembership.create({ vendorId, userId: kofiId, role: 'catalog', status: 'active' });
  await Vendor.collection.updateOne({ _id: vendorId }, { $set: { ownerId: amaId } });

  // Oldest first, as they would arrive.
  await forSeller(vendorId, 'vendor-order', 'New order #1001', 'orders:read', 'orders/abc');
  await forSeller(vendorId, 'vendor-stock', 'Rice (5kg) is running low', 'catalog:read', 'products/p1');
  await forSeller(vendorId, 'vendor-money', 'GreenFarm paid you', 'earnings:read', 'earnings');
  await forSeller(vendorId, 'vendor-promotion', 'Boost started', 'catalog:read', 'boosts');
  await forSeller(vendorId, 'vendor-money', 'Please read the new seller agreement', 'payouts:write', 'agreements');
  // Another business's notice never shows here.
  await forSeller(new mongoose.Types.ObjectId(), 'vendor-order', 'Someone else\'s order', 'orders:read', 'orders/x');
});
after(async () => { await mongoose.disconnect(); await database?.stop(); });

test('the seller inbox sorts notices into kinds, counts them, and asks the owner to accept the agreement', async () => {
  const page = await inbox(ama);
  assert.deepEqual(titles(page.notifications), ['Please read the new seller agreement', 'Boost started', 'GreenFarm paid you', 'Rice (5kg) is running low', 'New order #1001']);
  assert.deepEqual([page.counts.all, page.counts.unread, page.unreadCount], [5, 5, 5]);
  assert.deepEqual(Object.fromEntries(Object.entries(page.counts.kinds).map(([kind, count]) => [kind, count.total])), { orders: 1, store: 1, earnings: 1, promotions: 1, system: 1 });
  const agreement = page.notifications[0]!;
  assert.deepEqual([agreement.kind, agreement.actionRequired], ['system', true], 'the agreement is GreenFarm\'s, and waits for the owner');
  assert.ok(page.notifications.slice(1).every((row) => row.actionRequired === false));

  // A kind, words (a pattern's special characters are only words), unread only.
  assert.deepEqual(titles((await inbox(ama, '?kind=earnings')).notifications), ['GreenFarm paid you']);
  assert.deepEqual(titles((await inbox(ama, '?q=RICE')).notifications), ['Rice (5kg) is running low']);
  assert.deepEqual(titles((await inbox(ama, `?q=${encodeURIComponent('(5kg)')}`)).notifications), ['Rice (5kg) is running low']);
  assert.deepEqual((await inbox(ama, `?q=${encodeURIComponent('.*')}`)).notifications, []);
  assert.equal((await inbox(ama, '?q=rice')).counts.all, 5, 'the chips always count everything');
  await ama.get('/api/vendors/lake-farm/notifications?kind=everything').expect(400);
  await ama.get(`/api/vendors/lake-farm/notifications?q=${'a'.repeat(81)}`).expect(400);
});

test('a team member only sees, reads and deletes what their role allows, and only for themself', async () => {
  // Kofi looks after products: stock and boosts only, and no agreement to act on.
  const his = await inbox(kofi);
  assert.deepEqual(titles(his.notifications), ['Boost started', 'Rice (5kg) is running low']);
  const theirs = await inbox(ama);
  const order = theirs.notifications.find((row) => row.kind === 'orders')!;
  const stock = theirs.notifications.find((row) => row.kind === 'store')!;
  await kofi.patch(`/api/vendors/lake-farm/notifications/${order._id}/read`).set(header).send({}).expect(404);
  // Deleting a notice he can't see does nothing; deleting the stock notice is his alone.
  assert.equal((await kofi.patch('/api/vendors/lake-farm/notifications/dismiss').set(header).send({ ids: [order._id, stock._id] }).expect(200)).body.deleted, 1);
  assert.deepEqual(titles((await inbox(kofi)).notifications), ['Boost started']);
  assert.ok(titles((await inbox(ama)).notifications).includes('Rice (5kg) is running low'), 'still in the owner\'s inbox');
  await kofi.patch('/api/vendors/lake-farm/notifications/dismiss').set(header).send({ ids: [] }).expect(400);
  await kofi.patch('/api/vendors/lake-farm/notifications/dismiss').set(header).send({ ids: Array.from({ length: 101 }, () => String(new mongoose.Types.ObjectId())) }).expect(400);
});

test('read, unread, delete and mark all as read change the counts', async () => {
  const first = await inbox(ama);
  const paid = first.notifications.find((row) => row.title === 'GreenFarm paid you')!;
  assert.equal((await ama.patch(`/api/vendors/lake-farm/notifications/${paid._id}/read`).set(header).send({}).expect(200)).body.unreadCount, 4);
  assert.equal((await inbox(ama, '?unread=1')).notifications.length, 4);
  assert.equal((await inbox(ama)).counts.kinds.earnings!.unread, 0);
  assert.equal((await ama.patch(`/api/vendors/lake-farm/notifications/${paid._id}/unread`).set(header).send({}).expect(200)).body.unreadCount, 5);
  const deleted = await ama.patch('/api/vendors/lake-farm/notifications/dismiss').set(header).send({ ids: [paid._id] }).expect(200);
  assert.deepEqual(deleted.body, { deleted: 1, unreadCount: 4 });
  assert.equal((await inbox(ama)).counts.all, 4);
  assert.equal((await ama.patch('/api/vendors/lake-farm/notifications/read-all').set(header).send({}).expect(200)).body.unreadCount, 0);
  assert.equal((await inbox(ama)).counts.unread, 0);
});

test('only the newest reminder about the agreement asks the owner to act', async () => {
  await forSeller(vendorId, 'vendor-money', 'Reminder: the seller agreement', 'payouts:write', 'agreements');
  const rows = (await inbox(ama, '?kind=system')).notifications;
  assert.deepEqual(rows.map((row) => [row.title, row.actionRequired]), [['Reminder: the seller agreement', true], ['Please read the new seller agreement', false]]);
});

test("management's inbox has its own kinds, and each administrator only their own notices", async () => {
  const admin = browser(app);
  await admin.post('/api/auth/admin/login').set(header).send(adminLogin).expect(200);
  await notifyAdmin('order', { title: 'New order #2001', message: 'GH₵ 40, Accra.', link: '/admin/orders' });
  await notifyAdmin('systemAlerts', { title: 'Payment not found', message: 'Check the order.', link: '/admin/orders' });
  await createNotification({ audience: 'all', type: 'system', title: 'Easter opening hours', message: 'We open late on Monday.' });
  await createNotification({ audience: 'customers', type: 'promotion', title: 'Mango week', message: 'For customers only.' });

  const page = (await admin.get('/api/admin/notifications/inbox').expect(200)).body;
  assert.deepEqual(page.notifications.map((row: Row) => [row.title, row.kind]), [
    ['Easter opening hours', 'system'], ['Payment not found', 'alerts'], ['New order #2001', 'orders'], ['New sign-in to your account', 'alerts'],
  ], 'signing in told the Super Admin too');
  assert.deepEqual([page.counts.all, page.counts.unread, page.counts.kinds.alerts.total], [4, 4, 2]);
  assert.deepEqual((await admin.get('/api/admin/notifications/inbox?kind=orders').expect(200)).body.notifications.map((row: Row) => row.title), ['New order #2001']);
  assert.deepEqual((await admin.get('/api/admin/notifications/inbox?q=payment').expect(200)).body.notifications.map((row: Row) => row.title), ['Payment not found']);
  await admin.get('/api/admin/notifications/inbox?kind=store').expect(400);

  const order = page.notifications.find((row: Row) => row.kind === 'orders') as Row;
  assert.equal((await admin.patch(`/api/admin/notifications/${order._id}/read`).set(header).send({}).expect(200)).body.unreadCount, 3);
  assert.equal((await admin.patch(`/api/admin/notifications/${order._id}/unread`).set(header).send({}).expect(200)).body.unreadCount, 4);
  assert.equal((await admin.patch('/api/admin/notifications/read-all').set(header).send({ all: true }).expect(200)).body.unreadCount, 0);
  await admin.patch('/api/admin/notifications/dismiss').set(header).send({ ids: [order._id] }).expect(200);
  assert.equal((await admin.get('/api/admin/notifications/inbox').expect(200)).body.counts.all, 3);

  // Another administrator: their own sign-in and the broadcast to everyone, never the Super Admin's own notices.
  const esi = browser(app);
  const login = { email: 'esi@greenfarm.test', password: 'Temporary-pass-123' };
  await admin.post('/api/admin/administrators').set(header).send({ fullName: 'Esi Staff', email: login.email, temporaryPassword: login.password, permissions: ['vendors:manage'] }).expect(201);
  await esi.post('/api/auth/admin/login').set(header).send(login).expect(200);
  await esi.patch('/api/admin/account/password').set(header).send({ currentPassword: login.password, newPassword: 'Permanent-pass-456', confirmPassword: 'Permanent-pass-456' }).expect(200);
  const hers = (await esi.get('/api/admin/notifications/inbox').expect(200)).body;
  assert.deepEqual(hers.notifications.map((row: Row) => row.title), ['New sign-in to your account', 'Easter opening hours']);
  await esi.patch(`/api/admin/notifications/${order._id}/unread`).set(header).send({}).expect(404);
  // Customers have no inbox address: their bell is enough.
  await ama.get('/api/notifications/inbox').expect(404);
});
