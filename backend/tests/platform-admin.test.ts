/**
 * Phase 14: platform administration (dashboard overview, seller performance, the seller filter on the admin orders
 * list, the audit log and the broadcast history), tested against an isolated in-memory MongoDB replica set (never
 * the real database).
 * Covers: the overview sends each block only to operators whose permissions cover it, counts sellers, listings,
 * customers, orders and delivery correctly, keeps gross marketplace sales apart from GreenFarm's own revenue (no
 * commission) and leaves cancelled orders out of sales; seller performance needs vendors:read, refuses GreenFarm's
 * reserved ID and unknown sellers, and records each viewing; the orders list's ?vendor filter is validated, narrows the
 * list and records the viewing; the audit log needs activity:read, lists operator actions (never a seller member's
 * own actions), and shows administrator account changes only to the super admin; broadcasts need
 * notifications:broadcast and name the sender.
 */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { openDatabase, prepareDatabase } from '../config/database.js';
import Category from '../models/Category.js';
import Product from '../models/Product.js';
import Order from '../models/Order.js';
import SellerApplication from '../models/SellerApplication.js';
import VendorActivity from '../models/VendorActivity.js';
import { GREENFARM_VENDOR_ID } from '../config/vendorOwnership.js';
import { browser } from './agent.js';

const credentials = { email: 'platform@example.test', password: 'Vendor-admin-123' };
const app = createApp({ jwtSecret: randomBytes(48).toString('hex'), email: null, admin: credentials });
const header = { 'X-GreenFarm-Request': 'true' };
const admin = browser(app);
const auditor = browser(app);
const catalogue = browser(app);
const reporter = browser(app);
const seller = browser(app);
const shopper = browser(app);
let db: MongoMemoryReplSet | undefined;

before(async () => {
  db = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await openDatabase(db.getUri('greenfarm_platform_admin_test'), undefined, { autoIndex: false });
  await prepareDatabase();
  await Category.create([{ name: 'Fruit', slug: 'fruit' }]);
});
after(async () => { await mongoose.disconnect(); await db?.stop(); });

const fields = { description: 'Fresh produce', category: 'fruit', unit: 'kg', image: 'https://example.com/fruit.webp', stock: 9 };

async function operator(agent: ReturnType<typeof browser>, email: string, permissions: string[]) {
  const temporaryPassword = 'Temporary-operator-123';
  await admin.post('/api/admin/administrators').set(header).send({ fullName: 'Operator', email, temporaryPassword, permissions }).expect(201);
  await agent.post('/api/auth/admin/login').set(header).send({ email, password: temporaryPassword }).expect(200);
  const chosen = 'Chosen-operator-password-123';
  await agent.patch('/api/admin/account/password').set(header).send({ currentPassword: temporaryPassword, newPassword: chosen, confirmPassword: chosen }).expect(200);
}

/** An order written straight to the collection: these tests only read orders back. */
let orderNumber = 0;
async function order(vendorId: mongoose.Types.ObjectId | null, userId: string, status: string, total: number, extra: { hoursToDeliver?: number; hoursToConfirm?: number; cancelReason?: string; daysAgo?: number } = {}) {
  const createdAt = new Date(Date.now() - (extra.daysAgo ?? 1) * 86_400_000);
  const at = (hours: number) => new Date(createdAt.getTime() + hours * 3_600_000);
  const statusHistory = [{ status: 'Order Placed', note: '', timestamp: createdAt }];
  if (extra.hoursToConfirm !== undefined) statusHistory.push({ status: 'Confirmed', note: '', timestamp: at(extra.hoursToConfirm) });
  if (status === 'Delivered') statusHistory.push({ status: 'Delivered', note: '', timestamp: at(extra.hoursToDeliver ?? 2) });
  if (status === 'Cancelled') statusHistory.push({ status: 'Cancelled', note: '', timestamp: at(1) });
  const { insertedId } = await Order.collection.insertOne({
    ...(vendorId && { vendorId }), user: new mongoose.Types.ObjectId(userId), number: `T${++orderNumber}`, status, total, subtotal: total,
    deliveryFee: 0, tax: 0, items: [], statusHistory, cancelReason: extra.cancelReason ?? '', isPaid: status === 'Delivered', createdAt, updatedAt: createdAt,
  });
  return insertedId;
}

test('platform administration: overview, seller performance, seller orders, audit log and broadcasts', async () => {
  await admin.post('/api/auth/admin/login').set(header).send(credentials).expect(200);
  const sellerId = (await seller.post('/api/auth/register').set(header)
    .send({ fullName: 'Ama Seller', email: 'ama@example.test', password: 'Vendor-user-123' }).expect(201)).body.user._id as string;
  const shopperId = (await shopper.post('/api/auth/register').set(header)
    .send({ fullName: 'Kofi Shopper', email: 'kofi@example.test', password: 'Shopper-user-123' }).expect(201)).body.user._id as string;

  // Sellers: Ama Farm live, Yaw Market suspended, Esi Foods waiting (made the older way).
  const create = async (name: string, slug: string) => (await admin.post('/api/admin/vendors').set(header).send({ name, slug }).expect(201)).body.vendor as { _id: string };
  const ama = await create('Ama Farm', 'ama-farm');
  const yaw = await create('Yaw Market', 'yaw-market');
  await create('Esi Foods', 'esi-foods');
  const status = (id: string, body: object) => admin.patch(`/api/admin/vendors/${id}/status`).set(header).send(body).expect(200);
  await status(ama._id, { status: 'approved' });
  await status(yaw._id, { status: 'approved' });
  await status(yaw._id, { status: 'suspended', reason: 'Repeated late deliveries.' });
  await admin.put(`/api/admin/vendors/${ama._id}/members/${sellerId}`).set(header).send({ active: true }).expect(200);
  // A seller member's own action is not an administrator's action.
  const mangoes = (await seller.post('/api/vendors/ama-farm/products').set(header)
    .send({ ...fields, name: 'Mangoes', price: 16, originalPrice: 20, publicationStatus: 'published' }).expect(201)).body.product as { _id: string };
  const { updatedAt } = (await Product.findById(mangoes._id).select('updatedAt').lean())!;
  await admin.patch(`/api/admin/vendors/${ama._id}/products/${mangoes._id}/moderation`).set(header)
    .send({ updatedAt: updatedAt!.toISOString(), moderationStatus: 'approved' }).expect(200);
  await seller.post('/api/vendors/ama-farm/products').set(header).send({ ...fields, name: 'Pears', price: 10, originalPrice: 12, publicationStatus: 'published' }).expect(201);
  await Product.create([
    { ...fields, name: 'GreenFarm Apples', price: 15, originalPrice: 20, vendorId: GREENFARM_VENDOR_ID },
    { ...fields, name: 'GreenFarm Kale', price: 9, originalPrice: 10, vendorId: GREENFARM_VENDOR_ID },
  ]);
  await shopper.post(`/api/products/${mangoes._id}/reports`).set(header).send({ reason: 'unsafe-food', note: 'Private note.' }).expect(201);
  // A seller application decided by an admin (its history entry).
  await SellerApplication.collection.insertOne({
    userId: new mongoose.Types.ObjectId(), status: 'rejected', reference: 'GFS-2026-TEST01', business: { name: 'Kwesi Greens' }, revision: 1,
    history: [{ action: 'rejected', from: 'under_review', to: 'rejected', actor: 'admin', actorEmail: credentials.email, reason: 'No address given.', at: new Date() }],
    createdAt: new Date(), updatedAt: new Date(),
  });
  await SellerApplication.collection.insertOne({ userId: new mongoose.Types.ObjectId(), status: 'pending', reference: 'GFS-2026-TEST02', business: { name: 'Abena Herbs' }, revision: 1, history: [] });

  // Orders: GreenFarm (one legacy without an owner), Ama Farm, and cancelled ones that never count as sales.
  const amaId = new mongoose.Types.ObjectId(ama._id);
  await order(GREENFARM_VENDOR_ID, shopperId, 'Delivered', 100, { hoursToDeliver: 4 });
  await order(null, shopperId, 'Delivered', 50, { hoursToDeliver: 2, daysAgo: 40 });
  await order(amaId, shopperId, 'Delivered', 80, { hoursToDeliver: 6, hoursToConfirm: 1 });
  await order(amaId, shopperId, 'Confirmed', 40, { hoursToConfirm: 3 });
  await order(amaId, shopperId, 'Cancelled', 30, { cancelReason: 'Cancelled by vendor' });
  await order(GREENFARM_VENDOR_ID, shopperId, 'Cancelled', 25, { cancelReason: 'Cancelled by customer' });

  // Overview: the super admin sees every block.
  const overview = (await admin.get('/api/admin/overview').expect(200)).body.overview;
  const { trend: sellerTrend, ...sellerCounts } = overview.sellers;
  assert.deepEqual(sellerCounts, { registered: 2, active: 1, paused: 0, suspended: 1, pendingApplications: 2, changesRequested: 0 });
  assert.deepEqual([sellerTrend.days, sellerTrend.joined, sellerTrend.line.at(-1)], [30, 1, 1]);
  assert.deepEqual(overview.catalogue, { live: 3, greenFarm: 2, sellers: 1, awaitingReview: 1, reported: 1 });
  assert.equal(overview.customers.total, 2);
  assert.equal(overview.sales.totalOrders, 6);
  assert.deepEqual(overview.sales.allTime, { grossSales: 270, orders: 4, greenFarmSales: 150, sellerSales: 120, commission: 0, platformRevenue: 150 });
  assert.equal(overview.sales.commissionRate, 0);
  assert.equal(overview.sales.thisMonth.grossSales <= 270, true);
  // Last 30 days: 2 delivered (4 h and 6 h), 2 cancelled; the 40-day-old order is outside the window.
  assert.equal(overview.delivery.delivered, 2);
  assert.equal(overview.delivery.cancelled, 2);
  assert.equal(overview.delivery.deliveredRate, 50);
  assert.equal(overview.delivery.averageDeliveryHours, 5);
  assert.equal(overview.delivery.waiting, 1, 'the confirmed order nobody carries');
  assert.equal(overview.delivery.failedWaiting, 0, 'nobody has tried to deliver it yet');
  assert.ok(Array.isArray(overview.recent) && overview.recent.length > 0);

  // A catalogue-only operator gets only the catalogue block.
  await operator(catalogue, 'catalogue@example.test', ['catalog:read']);
  const limited = (await catalogue.get('/api/admin/overview').expect(200)).body.overview;
  assert.deepEqual(Object.keys(limited).sort(), ['catalogue', 'generatedAt']);
  await seller.get('/api/admin/overview').expect(401);
  assert.deepEqual(overview.orders.stages, { preorders: 0, pending: 1, processing: 0, completed: 3, cancelled: 2 });
  // Each job's dashboard gets its own blocks and nothing else.
  const blocks = async (email: string, permissions: string[]) => {
    const agent = browser(app);
    await operator(agent, email, permissions);
    return Object.keys((await agent.get('/api/admin/overview').expect(200)).body.overview).sort();
  };
  assert.deepEqual(await blocks('money@example.test', ['finance:read', 'finance:write']), ['generatedAt']);
  assert.deepEqual(await blocks('rides@example.test', ['delivery:read', 'delivery:write']), ['delivery', 'generatedAt']);
  assert.deepEqual(await blocks('sums@example.test', ['reports:read']), ['generatedAt', 'sales']);

  // Seller performance: vendors:read; never GreenFarm's reserved ID or an unknown seller.
  await catalogue.get(`/api/admin/vendors/${ama._id}/performance`).expect(403);
  await admin.get(`/api/admin/vendors/${GREENFARM_VENDOR_ID}/performance`).expect(404);
  await admin.get(`/api/admin/vendors/${new mongoose.Types.ObjectId()}/performance`).expect(404);
  await admin.get('/api/admin/vendors/not-an-id/performance').expect(400);
  const performance = (await admin.get(`/api/admin/vendors/${ama._id}/performance`).expect(200)).body.performance;
  assert.equal(performance.orders.total, 3);
  assert.equal(performance.orders.open, 1);
  assert.deepEqual(performance.sales, { grossSales: 120, last30Days: 120, averageOrderValue: 60 });
  assert.deepEqual(performance.fulfilment, { finished: 2, deliveredRate: 50, cancellationRate: 50, cancelledBySeller: 1, averageConfirmHours: 2 });
  assert.equal(performance.catalogue.liveListings, 1);
  assert.equal(performance.catalogue.reportedListings, 1);
  assert.equal(performance.customers, 1);
  assert.ok(await VendorActivity.exists({ vendorId: amaId, action: 'platform-vendor-performance-viewed', actor: credentials.email }));

  // The orders list's seller filter: validated, narrows the list, and records the viewing for independent sellers.
  const listed = (await admin.get('/api/admin/orders').query({ vendor: ama._id }).expect(200)).body;
  assert.equal(listed.pagination.total, 3);
  assert.ok(await VendorActivity.exists({ vendorId: amaId, action: 'platform-vendor-orders-viewed' }));
  assert.equal((await admin.get('/api/admin/orders').query({ vendor: String(GREENFARM_VENDOR_ID) }).expect(200)).body.pagination.total, 3);
  await admin.get('/api/admin/orders').query({ vendor: 'nope' }).expect(400);
  await admin.get('/api/admin/orders').query({ vendor: String(new mongoose.Types.ObjectId()) }).expect(404);

  // Audit log: activity:read only; operator actions, never a seller member's own.
  await operator(auditor, 'auditor@example.test', ['activity:read']);
  await catalogue.get('/api/admin/audit-log').expect(403);
  await seller.get('/api/admin/audit-log').expect(401);
  const audit = await auditor.get('/api/admin/audit-log').expect(200);
  assert.equal(audit.headers['cache-control'], 'private, no-store');
  type Entry = { kind: string; action: string; actor: string; seller?: { slug: string } | null; reason?: string; application?: { reference: string } };
  const entries = audit.body.entries as Entry[];
  const actions = entries.map((entry) => entry.action);
  for (const action of ['created', 'status-changed', 'member-granted', 'product-moderated', 'platform-vendor-performance-viewed', 'platform-vendor-orders-viewed', 'application-rejected'])
    assert.ok(actions.includes(action), `missing ${action}`);
  assert.ok(!actions.includes('product-created'));
  assert.ok(entries.every((entry) => entry.actor.includes('@')));
  assert.ok(!entries.some((entry) => entry.kind === 'administrators'));
  assert.equal(entries.find((entry) => entry.action === 'application-rejected')!.application!.reference, 'GFS-2026-TEST01');
  assert.equal(entries.find((entry) => entry.reason === 'Repeated late deliveries.')!.seller!.slug, 'yaw-market');
  assert.doesNotMatch(JSON.stringify(entries), /Private note|kofi/);
  await auditor.get('/api/admin/audit-log').query({ kind: 'administrators' }).expect(403);
  await auditor.get('/api/admin/audit-log').query({ kind: 'everything' }).expect(400);
  await auditor.get('/api/admin/audit-log').query({ before: 'yesterday' }).expect(400);
  const access = (await auditor.get('/api/admin/audit-log').query({ kind: 'access' }).expect(200)).body.entries as Entry[];
  assert.ok(access.length > 0 && access.every((entry) => entry.kind === 'access'));
  // The super admin also sees administrator account changes.
  const administrators = (await admin.get('/api/admin/audit-log').query({ kind: 'administrators' }).expect(200)).body.entries as Entry[];
  assert.deepEqual(administrators.map((entry) => entry.action), Array(5).fill('administrator-created'));

  // Broadcasts: notifications:broadcast only, newest first, with the sender.
  await operator(reporter, 'news@example.test', ['notifications:broadcast']);
  await catalogue.get('/api/admin/notifications/broadcasts').expect(403);
  await reporter.post('/api/admin/notifications/broadcast').set(header).send({ title: 'Fresh mangoes', message: 'In season now.', type: 'system', audience: 'customers', link: '' }).expect(201);
  const sent = (await reporter.get('/api/admin/notifications/broadcasts').expect(200)).body.broadcasts as { title: string; sentBy: string }[];
  assert.deepEqual(sent.map((row) => [row.title, row.sentBy]), [['Fresh mangoes', 'news@example.test']]);
});
