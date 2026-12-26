/** Integration coverage for platform grants and session invalidation, and seller staff ownership boundaries. */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import Order from '../models/Order.js';
import Session from '../models/Session.js';
import { browser, cookieFrom } from './agent.js';

const rootLogin = { email: 'root@example.test', password: 'Root-operator-123' };
const app = createApp({ jwtSecret: randomBytes(48).toString('hex'), email: null, admin: rootLogin });
const header = { 'X-GreenFarm-Request': 'true' };
const root = browser(app), operator = browser(app), replay = browser(app);
const owner = browser(app), staff = browser(app), otherOwner = browser(app);
let database: MongoMemoryReplSet | undefined;

before(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('greenfarm_marketplace_access'));
  const loggedIn = await root.post('/api/auth/admin/login').set(header).send(rootLogin).expect(200);
  assert.equal(loggedIn.body.admin.platformRole, 'super-admin');
});
after(async () => { await mongoose.disconnect(); await database?.stop(); });

test('only the super admin provisions operators and revocation cannot cross account types', async () => {
  const login = { email: 'operator@example.test', password: 'Temporary-operator-123' };
  const input = { fullName: 'Marketplace Operator', email: login.email, temporaryPassword: login.password, permissions: ['vendors:read'] };
  await root.post('/api/admin/administrators').set(header).send({ ...input, permissions: ['admins:manage'] }).expect(400);
  const created = (await root.post('/api/admin/administrators').set(header).send(input).expect(201)).body.administrator;
  assert.equal(created.passwordHash, undefined);
  assert.equal(created.mustChangePassword, true);
  const operatorPath = `/api/admin/administrators/${created._id}`;
  const loginResponse = await operator.post('/api/auth/admin/login').set(header).send(login).expect(200);
  assert.equal(loginResponse.body.admin.platformRole, 'platform-admin');
  assert.equal(loginResponse.body.admin._id, created._id);
  await operator.get('/api/admin/vendors').expect(403);
  await operator.get('/api/admin/notifications').expect(403);
  const personal = 'Chosen-operator-password-123';
  await operator.patch('/api/admin/account/password').set(header)
    .send({ currentPassword: login.password, newPassword: personal, confirmPassword: personal }).expect(200);
  await operator.get('/api/admin/vendors').expect(200);
  await operator.get('/api/products/manage/list').expect(403);
  await operator.get('/api/products/manage/report').expect(403);
  await operator.get('/api/admin/orders/summary').expect(403);
  await operator.get('/api/admin/administrators').expect(403);
  await operator.post('/api/admin/vendors').set(header).send({ name: 'Restricted', slug: 'restricted' }).expect(403);
  await operator.post('/api/admin/notifications/broadcast').set(header).send({ title: 'Denied', message: 'Denied' }).expect(403);
  await operator.post('/api/categories').set(header).send({ name: 'Training' }).expect(403);
  await operator.post('/api/admin/uploads/image?folder=content').set(header).expect(403);

  const sessionsBefore = await Session.countDocuments({ accountType: 'admin', accountId: created._id });
  assert.equal(sessionsBefore, 1);
  await root.patch(operatorPath).set(header).send({ permissions: ['categories:manage', 'reports:read'] }).expect(200);
  await operator.get('/api/admin/vendors').expect(401);
  assert.equal(await Session.countDocuments({ accountType: 'admin', accountId: created._id }), 0);
  await operator.post('/api/auth/admin/login').set(header).send({ email: login.email, password: personal }).expect(200);
  await operator.post('/api/categories').set(header).send({ name: 'Training' }).expect(201);
  await operator.get('/api/products/manage/report').expect(200);
  await operator.get('/api/products/manage/list').expect(403);
  await operator.get('/api/admin/vendors').expect(403);
  const oldSession = cookieFrom(await replay.post('/api/auth/admin/login').set(header)
    .send({ email: login.email, password: personal }).expect(200), 'adminToken');
  assert.ok(oldSession);
  await root.post(`${operatorPath}/revoke-sessions`).set(header).expect(200);
  await browser(app).get('/api/auth/admin/me').set('Cookie', `adminToken=${oldSession}`).expect(401);
  await root.get('/api/admin/administrators/activity').expect(200);
  await root.patch(operatorPath).set(header).send({ active: false }).expect(200);
  await operator.post('/api/auth/admin/login').set(header).send({ email: login.email, password: personal }).expect(401);
  await root.get('/api/auth/admin/me').expect(200);
});

test('seller staff accept only their own invitations and lose vendor access without losing their customer session', async () => {
  async function customer(agent: typeof owner, name: string) {
    const response = await agent.post('/api/auth/register').set(header).send({
      fullName: `${name} Account`, email: `${name}@example.test`, password: 'Customer-phase5-123',
    }).expect(201);
    return response.body.user._id as string;
  }
  const ownerId = await customer(owner, 'owner');
  const staffId = await customer(staff, 'staff');
  const otherId = await customer(otherOwner, 'other');
  async function seller(slug: string, userId: string) {
    const vendorId = (await root.post('/api/admin/vendors').set(header)
      .send({ slug, name: slug, ownerId: userId }).expect(201)).body.vendor._id as string;
    await root.patch(`/api/admin/vendors/${vendorId}/status`).set(header).send({ status: 'approved' }).expect(200);
    return vendorId;
  }
  const ownVendor = await seller('owner-market', ownerId);
  const otherVendor = await seller('other-market', otherId);
  const base = '/api/vendors/owner-market';
  await staff.get(`${base}/orders`).expect(404);
  await owner.post(`${base}/members/invitations`).set(header)
    .send({ email: 'staff@example.test', role: 'owner' }).expect(400);
  await owner.post(`${base}/members/invitations`).set(header)
    .send({ email: 'staff@example.test', role: 'fulfilment', permissions: ['orders:read', 'orders:write'] }).expect(202);
  const invites = (await staff.get('/api/vendors/invitations').expect(200)).body.invitations;
  assert.equal(invites.length, 1);
  const invitationId = invites[0]._id;
  await otherOwner.post(`/api/vendors/invitations/${invitationId}/accept`).set(header).expect(404);
  await staff.get(`${base}/orders`).expect(404);
  await staff.post(`/api/vendors/invitations/${invitationId}/accept`).set(header).expect(200);
  await staff.post(`/api/vendors/invitations/${invitationId}/accept`).set(header).expect(404);
  await staff.get(`${base}/orders`).expect(200);
  await staff.get(`${base}/analytics`).expect(403);
  await staff.get(`${base}/members`).expect(403);
  await staff.post(`${base}/products`).set(header).send({}).expect(403);
  await otherOwner.patch(`/api/vendors/other-market/members/${invitationId}`).set(header).send({ status: 'revoked' }).expect(404);
  await staff.get('/api/admin/vendors').expect(401);

  const orderInput = {
    user: staffId, customer: { name: 'Buyer', email: 'staff@example.test' },
    items: [{ product: new mongoose.Types.ObjectId(), name: 'Produce', image: 'https://example.test/item.jpg', unit: 'kg', price: 20, quantity: 1 }],
    paymentMethod: 'cash' as const, subtotal: 20, tax: 2, deliveryFee: 23, total: 45, deliveryOtp: '123456',
  };
  const order = await Order.create({ ...orderInput, vendorId: ownVendor });
  const outside = await Order.create({ ...orderInput, vendorId: otherVendor });
  await staff.patch(`${base}/orders/${outside._id}/status`).set(header).send({ status: 'Confirmed' }).expect(404);
  await staff.patch(`${base}/orders/${order._id}/status`).set(header).send({ status: 'Packed' }).expect(409);
  const changed = (await staff.patch(`${base}/orders/${order._id}/status`).set(header).send({ status: 'Confirmed' }).expect(200)).body.order;
  assert.equal(changed.status, 'Confirmed');
  assert.equal(changed.customer, undefined);
  assert.equal((await owner.get(`${base}/analytics`).expect(200)).body.orders, 1);

  await root.patch(`/api/admin/vendors/${ownVendor}/status`).set(header).send({ status: 'suspended', reason: 'Checking documents.', openOrders: 'keep' }).expect(200);
  await staff.get(`${base}/history`).expect(200);
  await staff.patch(`${base}/orders/${order._id}/status`).set(header).send({ status: 'Packed' }).expect(404);
  await root.patch(`/api/admin/vendors/${ownVendor}/status`).set(header).send({ status: 'approved' }).expect(200);
  await owner.patch(`${base}/members/${invitationId}`).set(header).send({ status: 'revoked' }).expect(200);
  await staff.get(`${base}/history`).expect(404);
  assert.equal((await staff.get('/api/auth/me').expect(200)).body.user._id, staffId);
});
